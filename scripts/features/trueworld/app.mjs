/**
 * Trueworld PF2e v2.0 — the Sandbox GM Cockpit: Encounter, Convert & Troops,
 * Camp & Clock, Chase Retreat, Setup & Undo.
 *
 * The markup is `windowHTML` (view.mjs) from models built by view.mjs's pure
 * builders over what this file reads from the world. The class is built in a
 * memoised factory, never at module scope, so the modules the check tools
 * import never touch `foundry.applications` under plain Node.
 *
 * Where state lives:
 *   • `tw.worksheet` (client): the source, manual foes, retainers, manual levels;
 *   • `tw.expedition` / `tw.chase` (world): the clock and the chase, so every GM
 *     client and a reload see the same table;
 *   • the session: the calculators' inputs and the pickers.
 */

import { SUITE_ID, warn } from "../../core/const.mjs";
import { escapeHTML } from "../../core/util.mjs";
import { RANKS, RETAINER_CARDS, SETTINGS, SIGNATURE_TEMPLATES, TABS, TOGGLE_KEYS } from "./constants.mjs";
import { computeObjectiveXp, evaluateTensionRoll, medianPcLevel, parseDiceFormula } from "./rules.mjs";
import { getSetting, readDials } from "./settings.mjs";
import {
  actorLevel,
  convertActor,
  convertAllWorldNpcs,
  convertible,
  derivePcPrep,
  dyingOf,
  isApex,
  isTroopActor,
  PREP,
  readApex,
  revertActor,
  runOvernightRest,
  toggleApex,
} from "./actors.mjs";
import { undoEvent } from "./damage.mjs";
import { cancelSignature, isCombatSolo, telegraphSignature } from "./combat.mjs";
import { postMoraleCard, postXpCard } from "./chat.mjs";
import { enablePwl, setupModel } from "./setup.mjs";
import { XP_BASE, XP_TIERS, chaseModel, convertModel, encounterModel, expeditionModel, windowHTML } from "./view.mjs";

const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const randomId = () => foundry.utils.randomID(8);
const num = (v, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

/* ── Session state ───────────────────────────────────────────────────────── */

const session = {
  tab: "encounter",
  retainerPick: RETAINER_CARDS[1].id,
  sigTemplates: {},
  convert: {
    damage: { formula: "2d8+9", level: 7, branch: "mobStrike", hp: 40, hardness: 10 },
    troop: { count: 6, hp: 30, pr: 28, dmg: 8 },
    economy: { rawGp: 160, level: 5 },
  },
  rest: { target: "", degree: "none" },
};

/* ── Settings I/O ────────────────────────────────────────────────────────── */

function readWorksheet() {
  const ws = getSetting(SETTINGS.worksheet) ?? {};
  return {
    source: ["combat", "selected", "manual"].includes(ws.source) ? ws.source : "combat",
    manualEnemies: Array.isArray(ws.manualEnemies) ? ws.manualEnemies.map((r) => ({ ...r })) : [],
    retainers: Array.isArray(ws.retainers) ? ws.retainers.slice(0, 2).map((r) => ({ ...r })) : [],
    partyManual: String(ws.partyManual ?? ""),
  };
}

async function writeSetting(key, value) {
  try {
    await game.settings.set(SUITE_ID, key, value);
  } catch (error) {
    warn(`trueworld | could not save ${key}`, error);
  }
}

function readExpedition() {
  const x = getSetting(SETTINGS.expedition) ?? {};
  return { site: "dungeon", turns: 0, lastRoll: null, campExposed: false, ...x };
}

function readChase() {
  const c = getSetting(SETTINGS.chase) ?? {};
  return {
    active: !!c.active,
    round: num(c.round, 1),
    dc: num(c.dc, 14),
    cumulativeSuccesses: num(c.cumulativeSuccesses, 0),
    participants: Array.isArray(c.participants) ? c.participants.map((p) => ({ ...p })) : [],
  };
}

/* ── World readers ───────────────────────────────────────────────────────── */

const viewedCombat = () => game.combats?.viewed ?? game.combat ?? null;

const isPc = (a) => a?.type === "character" && a.hasPlayerOwner;

function uniqueActors(list) {
  const seen = new Set();
  return list.filter((a) => a && !seen.has(a.id) && seen.add(a.id));
}

/** The party: PCs in the viewed combat, else PF2e's party actor, else every player-owned character. */
function partyActors(combat = viewedCombat()) {
  const inCombat = uniqueActors((combat?.combatants?.contents ?? []).map((c) => c.actor).filter(isPc));
  if (inCombat.length) return inCombat;
  const members = (game.actors?.party?.members ?? []).filter((a) => a?.type === "character");
  if (members.length) return uniqueActors(members);
  return uniqueActors((game.actors?.contents ?? []).filter(isPc));
}

function pcEntry(actor) {
  const hp = actor.system?.attributes?.hp ?? {};
  return {
    id: actor.id,
    name: actor.name,
    level: actorLevel(actor),
    currentHp: num(hp.value, 1),
    maxHp: num(hp.max, 1),
    ac: num(actor.system?.attributes?.ac?.value, 15),
  };
}

const isHostileCombatant = (c) => {
  const disp = c?.token?.disposition ?? c?.actor?.prototypeToken?.disposition ?? -1;
  return !c?.actor?.hasPlayerOwner && disp < 0;
};

/** Extract real prepared strike/attack/area/affliction metrics from a live PF2e NPC or Hazard for Danger Flags (S17). */
export function extractFoeDangerMetrics(actor) {
  let attack = null;
  let avgStrike = null;
  let avgArea = 0;
  let disablingAffliction = false;

  const bumpAttack = (val) => {
    const n = Number(val);
    if (Number.isFinite(n)) attack = attack == null ? n : Math.max(attack, n);
  };
  const bumpStrike = (val) => {
    const n = Number(val);
    if (Number.isFinite(n) && n > 0) avgStrike = avgStrike == null ? n : Math.max(avgStrike, n);
  };

  // 1. Prepared Strikes in PF2e `actor.system.actions` (includes Elite/Weak, conditions & Rule Elements)
  let hasPreparedStrikes = false;
  for (const act of actor?.system?.actions ?? []) {
    if (!act || (act.type && act.type !== "strike")) continue;
    hasPreparedStrikes = true;
    bumpAttack(act.totalModifier ?? act.modifier);
    const dmgRolls = act.item?.system?.damageRolls;
    if (dmgRolls && typeof dmgRolls === "object") {
      let totalAvg = 0;
      for (const roll of Object.values(dmgRolls)) {
        if (roll?.damage) totalAvg += parseDiceFormula(roll.damage).average;
      }
      bumpStrike(totalAvg);
    }
  }

  // 2. Embedded `melee` items ONLY as fallback when prepared `system.actions` Strikes are absent
  // (prevents raw melee bonuses from overriding weaker prepared strikes under Weak/Frightened/etc., S17).
  if (!hasPreparedStrikes) {
    const melees = actor?.itemTypes?.melee ?? (actor?.items ?? []).filter((i) => i.type === "melee");
    for (const m of melees) {
      bumpAttack(m.system?.bonus?.value);
      let totalAvg = 0;
      for (const roll of Object.values(m.system?.damageRolls ?? {})) {
        if (roll?.damage) totalAvg += parseDiceFormula(roll.damage).average;
      }
      bumpStrike(totalAvg);
    }
  }

  const areaRe = /@Damage\[((?:[^[\]|]|\[[^\]]*\])+)/gi;
  const afflictionRe = /\b(paralyzed|petrified|stunned|confused|controlled|stage\s*2)\b/i;
  const enricherAvg = (rawExpr) => {
    const trimmed = String(rawExpr ?? "").trim();
    const parts = trimmed.startsWith("{") && trimmed.endsWith("}")
      ? trimmed.slice(1, -1).split(",")
      : [trimmed];
    return parts.reduce((sum, p) => {
      const f = p.replace(/\[[^\]]*\]/g, "").replace(/[()]/g, "").trim();
      return sum + (f ? parseDiceFormula(f).average : 0);
    }, 0);
  };

  // 3. Embedded actions & spells
  const actions = [
    ...(actor?.itemTypes?.action ?? []),
    ...(actor?.itemTypes?.spell ?? []),
  ];
  for (const item of actions) {
    const desc = String(item.system?.description?.value ?? "");
    const traits = item.system?.traits?.value ?? [];
    const isArea =
      traits.includes("area") ||
      /@Template\[/i.test(desc) ||
      Boolean(item.system?.area?.value) ||
      /\b(cone|burst|line|emanation|breath)\b/i.test(desc);
    if (isArea) {
      for (const m of desc.matchAll(areaRe)) {
        const avg = enricherAvg(m[1]);
        if (avg > avgArea) avgArea = avg;
      }
      for (const dmg of Object.values(item.system?.damage ?? {})) {
        const avg = parseDiceFormula(dmg?.formula ?? "").average;
        if (avg > avgArea) avgArea = avg;
      }
    }
    if (
      traits.includes("incapacitation") ||
      traits.includes("poison") ||
      traits.includes("disease") ||
      afflictionRe.test(desc)
    ) {
      disablingAffliction = true;
    }
  }

  // 4. Complex & Simple Hazard `system.details.routine` / `system.details.description`
  const areaClauseRe =
    /@Template\[|\b(cone|burst|line|emanation|all creatures|each creature|every creature|creatures in (?:the|an) area|creatures within)\b/i;
  const triggerClauseRe = /^\s*(?:<[^>]+>\s*)*trigger\b/i;
  const singleTargetCueRe = /\bthe triggering creature\b/i;
  const routineTexts = [
    actor?.system?.details?.routine,
    actor?.type === "hazard" ? actor?.system?.details?.description : null,
  ].filter((x) => typeof x === "string" && x.length > 0);
  for (const text of routineTexts) {
    // Carry explicit non-Trigger area context (e.g., `@Template[burst|distance:20]` in sentence 1) into the
    // immediately following damage sentence, while never letting Trigger wording ("enters the area") leak (S17).
    const clauses = text.split(/(?:[.!?;\n]+|<\/p>|<br\s*\/?>)/i).filter((c) => c.trim());
    let prevClauseWasArea = false;
    for (const clause of clauses) {
      if (triggerClauseRe.test(clause)) {
        prevClauseWasArea = false;
        continue;
      }
      const hasAreaCue = areaClauseRe.test(clause);
      if (clause.includes("@Damage[")) {
        const clauseIsArea = hasAreaCue || (prevClauseWasArea && !singleTargetCueRe.test(clause));
        for (const m of clause.matchAll(areaRe)) {
          const avg = enricherAvg(m[1]);
          if (clauseIsArea) {
            if (avg > avgArea) avgArea = avg;
          } else if (actor?.type === "hazard") {
            bumpStrike(avg);
          }
        }
      }
      prevClauseWasArea = hasAreaCue;
    }
    if (afflictionRe.test(text)) {
      disablingAffliction = true;
    }
  }

  // Respect explicit GM overrides if present on actor flags
  const overrides = actor?.flags?.[SUITE_ID]?.tw?.dangerOverrides ?? actor?.flags?.[SUITE_ID]?.["tw.dangerOverrides"] ?? {};
  return {
    attack: Number.isFinite(overrides.attack) ? overrides.attack : attack,
    avgStrike: Number.isFinite(overrides.avgStrike) ? overrides.avgStrike : avgStrike,
    avgArea: Number.isFinite(overrides.avgArea) ? overrides.avgArea : avgArea,
    disablingAffliction: overrides.disablingAffliction ?? disablingAffliction,
  };
}

function foeEntry(actor, id, combat = null) {
  const adj = String(actor.system?.attributes?.adjustment ?? actor.attributes?.adjustment ?? "none").toLowerCase();
  const metrics = extractFoeDangerMetrics(actor);
  return {
    id,
    uuid: actor.uuid,
    name: actor.name,
    level: actorLevel(actor),
    count: 1,
    adjustment: ["elite", "weak"].includes(adj) ? adj : "none",
    apex: isApex(actor),
    isTroop: isTroopActor(actor),
    kind: actor.type === "hazard" && !actor.system?.details?.isComplex ? "simpleHazard" : "creature",
    editable: false,
    solo: combat ? isCombatSolo(actor, combat) : false,
    queuedSignature: readApex(actor).queuedSignature,
    sigTemplate: session.sigTemplates[actor.uuid] ?? "breath",
    ...(metrics.attack != null ? { attack: metrics.attack } : {}),
    ...(metrics.avgStrike != null ? { avgStrike: metrics.avgStrike } : {}),
    avgArea: metrics.avgArea,
    disablingAffliction: metrics.disablingAffliction,
  };
}

function selectedConvertible() {
  return uniqueActors((globalThis.canvas?.tokens?.controlled ?? []).map((tk) => tk.actor).filter((a) => convertible(a)));
}

function highestIntimidation(actors) {
  const best = actors.reduce((m, a) => Math.max(m, num(a.skills?.intimidation?.rank ?? a.system?.skills?.intimidation?.rank, 0)), 0);
  return RANKS[Math.max(0, Math.min(4, best))] ?? "trained";
}

/* ── Models ──────────────────────────────────────────────────────────────── */

function encounterInputs() {
  const ws = readWorksheet();
  const combat = viewedCombat();
  let worldFoes = [];
  let sourceNote = null;
  if (ws.source === "combat") {
    if (!combat) sourceNote = "GLTW.encounter.sourceNoCombat";
    else {
      worldFoes = (combat.combatants?.contents ?? [])
        .filter((c) => c.actor && !c.defeated && isHostileCombatant(c))
        .map((c) => foeEntry(c.actor, c.id, combat));
    }
  } else if (ws.source === "selected") {
    worldFoes = (globalThis.canvas?.tokens?.controlled ?? [])
      .filter((tk) => convertible(tk.actor))
      .map((tk) => foeEntry(tk.actor, tk.document?.id ?? tk.id, combat));
    if (!worldFoes.length) sourceNote = "GLTW.encounter.sourceNoSelection";
  }
  const manual = ws.manualEnemies.map((r) => ({ ...r, editable: true, kind: "creature" }));

  const world = ws.source === "combat" ? partyActors(combat) : partyActors(null);
  const manualLevels = ws.partyManual
    .split(/[,\s]+/)
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
  let pcs = world.map(pcEntry);
  let partySource = "world";
  if ((ws.source === "manual" && manualLevels.length) || !pcs.length) {
    partySource = "manual";
    pcs = manualLevels.map((level, i) => ({ id: `pc${i}`, name: t("GLTW.encounter.pcN", { n: i + 1 }), level }));
  }
  return {
    ws,
    world,
    input: {
      source: ws.source,
      sourceNote,
      pcs,
      partySource,
      partyManual: ws.partyManual,
      retainers: ws.retainers,
      retainerPick: session.retainerPick,
      enemies: [...worldFoes, ...manual],
      intimidationRank: highestIntimidation(world),
      silverStandard: readDials().silverStandard,
    },
  };
}

function windowModel() {
  const setup = setupModel();
  const dials = readDials();
  const model = { tab: session.tab, setup: { ...setup, dials: null, events: [] } };
  switch (session.tab) {
    case "encounter":
      model.encounter = encounterModel(encounterInputs().input);
      break;
    case "convert":
      model.convert = convertModel({
        unconverted: setup.unconverted,
        selected: selectedConvertible().length,
        ...session.convert,
        silverStandard: dials.silverStandard,
      });
      break;
    case "expedition": {
      const x = readExpedition();
      const pcs = partyActors().map((a) => {
        const prep = PREP.get(a) ?? derivePcPrep(a);
        return { id: a.id, name: a.name, hp: num(a.system?.attributes?.hp?.value, 0), ceiling: prep.ceiling, baseMaxHp: prep.baseMaxHp, trauma: prep.trauma };
      });
      model.expedition = expeditionModel({ ...x, pcs, surgeryTarget: session.rest.target, surgeryDegree: session.rest.degree });
      break;
    }
    case "chase":
      model.chase = chaseModel(readChase());
      break;
    default:
      model.setup = {
        ...setup,
        dials,
        events: setup.events.map((ev) => ({
          ...ev,
          when: ev.timestamp ? new Date(ev.timestamp).toLocaleString(game.i18n?.lang ?? undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "",
        })),
      };
  }
  return model;
}

/* ── Actions ─────────────────────────────────────────────────────────────── */

async function updateWorksheet(fn) {
  const ws = readWorksheet();
  await fn(ws);
  await writeSetting(SETTINGS.worksheet, ws);
}

async function updateExpedition(fn) {
  const x = readExpedition();
  await fn(x);
  await writeSetting(SETTINGS.expedition, x);
}

async function updateChase(fn) {
  const c = readChase();
  await fn(c);
  await writeSetting(SETTINGS.chase, c);
}

async function awardXp(tier) {
  if (!XP_TIERS.includes(tier)) return;
  const { world, input } = encounterInputs();
  const actors = input.partySource === "world" ? world : [];
  const levels = (actors.length ? actors.map(actorLevel) : input.pcs.map((p) => p.level)).filter(Number.isFinite);
  const median = levels.length ? medianPcLevel(levels) : 1;
  const rows = actors.map((a) => ({ actor: a, name: a.name, xp: computeObjectiveXp(tier, { pcLevel: actorLevel(a), medianLevel: median }) }));
  if (rows.length) {
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: t("GLTW.card.xpTitle"), icon: "fa-solid fa-star" },
      classes: ["gltw-dialog-frame"],
      content: `<div class="gltw-dialog-note"><p>${escapeHTML(t("GLTW.encounter.awardConfirm", { tier: t(`GLTW.xp.${tier}`), list: rows.map((r) => `${r.name} +${r.xp}`).join(", ") }))}</p></div>`,
      rejectClose: false,
    });
    if (!ok) return;
    for (const row of rows) {
      const now = num(row.actor.system?.details?.xp?.value, 0);
      await row.actor.update({ "system.details.xp.value": now + row.xp });
    }
  }
  await postXpCard({ tier, base: XP_BASE[tier], rows: rows.map(({ name, xp }) => ({ name, xp })) });
}

async function rollTension() {
  const x = readExpedition();
  const roll = await new Roll("1d6").evaluate();
  const res = evaluateTensionRoll(x.site, roll.total, { campExposed: x.campExposed });
  await updateExpedition((s) => {
    s.lastRoll = { die: res.die, outcome: res.outcome };
  });
}

async function runRest(site) {
  const actors = partyActors();
  if (!actors.length) return;
  await runOvernightRest(actors, {
    site,
    surgeryTargetId: site === "haven" ? null : session.rest.target || null,
    campSurgeryDegree: site === "haven" ? "none" : session.rest.degree,
  });
  session.rest.degree = "none";
}

function chaseParticipants() {
  return partyActors().map((a) => {
    const hp = num(a.system?.attributes?.hp?.value, 1);
    return { id: a.id, name: a.name, state: hp <= 0 || dyingOf(a) > 0 ? "downed" : "ready" };
  });
}

async function chaseRow(id, kind) {
  await updateChase((c) => {
    const p = c.participants.find((x) => String(x.id) === String(id));
    if (!p) return;
    if (kind === "downed") {
      if (p.state === "ready") p.state = "downed";
      else if (p.state === "downed") p.state = "ready";
      return;
    }
    if (p.state !== "ready") return;
    if (kind === "crit") c.cumulativeSuccesses += 2;
    else if (kind === "success") c.cumulativeSuccesses += 1;
    else if (kind === "carry") {
      const down = c.participants.find((x) => x.state === "downed");
      if (!down) return;
      down.state = "carried";
    }
    p.state = "acted";
  });
}

async function withActor(uuid, fn) {
  if (!uuid) return;
  const actor = await fromUuid(uuid);
  if (actor) await fn(actor);
}

/* ── The class ───────────────────────────────────────────────────────────── */

let _cls = null;
let _app = null;
let _hooked = false;
let _refreshTimer = null;

function appClass() {
  if (_cls) return _cls;
  const { ApplicationV2 } = foundry.applications.api;
  _cls = class TrueworldCockpit extends ApplicationV2 {
    static DEFAULT_OPTIONS = {
      // A feature-prefixed frame class only: a positioned utility on the frame
      // (.gl-glass) would demote Foundry's absolutely positioned window.
      id: "gltw-window",
      classes: ["gltw-app"],
      window: { title: "GLTW.title", icon: "fa-solid fa-compass", resizable: true },
      position: { width: 820, height: "auto" },
    };

    async _prepareContext() {
      return windowModel();
    }

    async _renderHTML(context) {
      return windowHTML(context, { t });
    }

    _replaceHTML(result, content) {
      const body = content.querySelector(".gltw-body");
      const top = body?.scrollTop ?? 0;
      content.innerHTML = result;
      const next = content.querySelector(".gltw-body");
      if (next) next.scrollTop = top;
    }

    _onFirstRender(context, options) {
      super._onFirstRender?.(context, options);
      const el = this.element;
      el.addEventListener("click", (event) => this.#onClick(event));
      el.addEventListener("change", (event) => this.#onChange(event));
    }

    #queue = Promise.resolve();

    #run(fn) {
      this.#queue = this.#queue
        .then(async () => {
          await fn();
          if (this.rendered) await this.render();
        })
        .catch((error) => warn("trueworld | cockpit action failed", error));
      return this.#queue;
    }

    #onClick(event) {
      const button = event.target.closest?.("[data-tw-action]");
      if (!button || button.disabled || !this.element.contains(button)) return undefined;
      event.preventDefault();
      const action = button.dataset.twAction;
      const row = button.dataset.twRow;
      const boss = button.dataset.bossUuid;
      const run = (fn) => this.#run(fn);
      switch (action) {
        case "tab":
          session.tab = TABS.includes(button.dataset.tab) ? button.dataset.tab : "encounter";
          return run(async () => {});
        case "refresh":
          return run(async () => {});

        /* Encounter */
        case "source":
          return run(() => updateWorksheet((ws) => void (ws.source = button.dataset.source)));
        case "addEnemy":
          return run(() =>
            updateWorksheet((ws) => {
              const levels = encounterInputs().input.pcs.map((p) => p.level);
              const level = levels.length ? medianPcLevel(levels) : 1;
              ws.manualEnemies.push({ id: `m${randomId()}`, name: t("GLTW.encounter.newEnemy", { n: ws.manualEnemies.length + 1 }), level, count: 1, adjustment: "none", apex: false });
            }),
          );
        case "removeEnemy":
          return run(() => updateWorksheet((ws) => void (ws.manualEnemies = ws.manualEnemies.filter((r) => r.id !== row))));
        case "addRetainer":
          return run(() =>
            updateWorksheet((ws) => {
              if (ws.retainers.length >= 2) return;
              ws.retainers.push({ id: `r${randomId()}`, card: session.retainerPick, tier: 1 });
            }),
          );
        case "removeRetainer":
          return run(() => updateWorksheet((ws) => void (ws.retainers = ws.retainers.filter((r) => r.id !== row))));
        case "rollMorale":
          return run(async () => {
            const m = encounterModel(encounterInputs().input);
            if (m.moraleDc != null) await postMoraleCard({ dc: m.moraleDc });
          });
        case "awardXp":
          return run(() => awardXp(button.dataset.tier));
        case "telegraph":
          return run(() => withActor(boss, (a) => telegraphSignature(a, session.sigTemplates[boss] ?? "breath")));
        case "cancelSignature":
          return run(() => withActor(boss, (a) => cancelSignature(a, "GM Cancelled")));

        /* Convert */
        case "convertSelected":
          return run(async () => {
            for (const a of selectedConvertible()) await convertActor(a);
          });
        case "revertSelected":
          return run(async () => {
            for (const a of selectedConvertible()) await revertActor(a);
          });
        case "convertWorld":
          return run(convertAllWorldNpcs);

        /* Expedition */
        case "site":
          return run(() => updateExpedition((x) => void (x.site = button.dataset.site)));
        case "advanceTurn":
          return run(() => updateExpedition((x) => void (x.turns = num(x.turns, 0) + 1)));
        case "rollTension":
          return run(rollTension);
        case "resetClock":
          return run(() =>
            updateExpedition((x) => {
              x.turns = 0;
              x.lastRoll = null;
            }),
          );
        case "runCampRest":
          return run(() => runRest("camp"));
        case "runHavenRest":
          return run(() => runRest("haven"));

        /* Chase */
        case "chaseStart":
          return run(() =>
            updateChase((c) => {
              c.active = true;
              c.round = 1;
              c.cumulativeSuccesses = 0;
              c.participants = chaseParticipants();
            }),
          );
        case "chaseNext":
          return run(() =>
            updateChase((c) => {
              c.round = Math.min(3, c.round + 1);
              for (const p of c.participants) if (p.state === "acted") p.state = "ready";
            }),
          );
        case "chaseEnd":
          return run(() => updateChase((c) => void (c.active = false)));
        case "chaseCrit":
          return run(() => chaseRow(row, "crit"));
        case "chaseSuccess":
          return run(() => chaseRow(row, "success"));
        case "chaseFail":
          return run(() => chaseRow(row, "fail"));
        case "chaseCarry":
          return run(() => chaseRow(row, "carry"));
        case "chaseDowned":
          return run(() => chaseRow(row, "downed"));

        /* Setup */
        case "enablePwl":
          return run(enablePwl);
        case "restoreSnapshot":
          return run(() => undoEvent(button.dataset.eventId));
        default:
          return undefined;
      }
    }

    #onChange(event) {
      const el = event.target;
      const field = el?.dataset?.twField;
      if (!field) return;
      const value = el.type === "checkbox" ? el.checked : el.value;
      const row = el.dataset.twRow;
      const boss = el.dataset.bossUuid;
      this.#run(async () => {
        if (field === "retainerPick") session.retainerPick = value;
        else if (field === "sigTemplate" && boss) session.sigTemplates[boss] = SIGNATURE_TEMPLATES[value] ? value : "breath";
        else if (field === "partyManual") await updateWorksheet((ws) => void (ws.partyManual = String(value)));
        else if (field === "retainer.tier") {
          await updateWorksheet((ws) => {
            const r = ws.retainers.find((x) => x.id === row);
            if (r) r.tier = Number(value) === 2 ? 2 : 1;
          });
        } else if (row && ["name", "level", "count", "adjustment", "apex"].includes(field)) await this.#changeEnemy(row, field, value);
        else if (field.startsWith("damage.") || field.startsWith("troop.") || field.startsWith("economy.")) {
          const [group, key] = field.split(".");
          session.convert[group][key] = key === "formula" || key === "branch" ? String(value) : num(value, session.convert[group][key]);
        } else if (field === "campExposed") await updateExpedition((x) => void (x.campExposed = !!value));
        else if (field === "rest.target") session.rest.target = String(value);
        else if (field === "rest.degree") session.rest.degree = String(value);
        else if (field === "chase.dc") await updateChase((c) => void (c.dc = Math.max(1, Math.trunc(num(value, 14)))));
        else if (field === "dial") {
          const key = el.dataset.twKey;
          if (TOGGLE_KEYS.includes(key)) await writeSetting(SETTINGS[key], !!value);
        }
      });
    }

    async #changeEnemy(id, field, value) {
      const ws = readWorksheet();
      const manual = ws.manualEnemies.find((r) => r.id === id);
      if (manual) {
        if (field === "level") manual.level = Math.max(-1, Math.min(25, Math.trunc(num(value, 1))));
        else if (field === "count") manual.count = Math.max(1, Math.trunc(num(value, 1)));
        else if (field === "apex") manual.apex = !!value;
        else if (field === "adjustment") manual.adjustment = ["elite", "weak"].includes(value) ? value : "none";
        else manual.name = String(value);
        await writeSetting(SETTINGS.worksheet, ws);
        return;
      }
      // A world row: only the Apex mark is the cockpit's to change, and it lives on the actor.
      if (field !== "apex") return;
      const row = encounterInputs().input.enemies.find((r) => r.id === id);
      await withActor(row?.uuid, (a) => toggleApex(a, !!value));
    }
  };
  return _cls;
}

/** Selection drives the Convert tab and the Selected source; redraw on it. */
function hookSelection() {
  if (_hooked) return;
  _hooked = true;
  Hooks.on("controlToken", () => {
    if (!_app?.rendered) return;
    if (session.tab !== "convert" && !(session.tab === "encounter" && readWorksheet().source === "selected")) return;
    clearTimeout(_refreshTimer);
    _refreshTimer = setTimeout(() => refreshWindow(), 60);
  });
  Hooks.on("updateSetting", (setting) => {
    const key = String(setting?.key ?? "");
    if (key === `${SUITE_ID}.${SETTINGS.chase}` || key === `${SUITE_ID}.${SETTINGS.expedition}`) refreshWindow();
  });
}

/** Open (or bring forward) the cockpit on a tab. GM only. */
export function openWindow(tab = null) {
  if (!game.user?.isGM) return null;
  if (tab) session.tab = TABS.includes(tab) ? tab : "encounter";
  hookSelection();
  const Cls = appClass();
  _app ??= new Cls();
  _app.render({ force: true });
  return _app;
}

/** Redraw an open cockpit (the world it reads changed). */
export function refreshWindow() {
  if (_app?.rendered) _app.render();
}
