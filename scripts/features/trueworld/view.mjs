/**
 * Trueworld PF2e v2.0 — every surface the feature draws, as markup strings. Pure.
 *
 * The Sandbox GM Cockpit (five tabs), the PC and NPC sheet panels, the strip at
 * the top of the combat tracker and the eleven chat cards are drawn here from
 * plain models; the glue modules (app.mjs, panel.mjs, combat.mjs, chat.mjs)
 * read the world into those models and bind the clicks. The pure model
 * builders below (`encounterModel`, `convertModel`, `expeditionModel`,
 * `chaseModel`) are shared by the window and the preview, so the preview draws
 * exactly the numbers the shipped window would.
 *
 * Rules of the file:
 *   • zero Foundry globals and zero DOM: plain Node imports it;
 *   • `t(key, data)` is the only way text reaches the markup, and every
 *     visible string (lang text and world text alike) goes through `escapeHTML`;
 *   • roots carry `gltw-root`, which the skin scopes to (styles/trueworld.css);
 *   • controls are `data-tw-action` (buttons) and `data-tw-field` (inputs); a
 *     row control adds `data-tw-row`.
 */

import { escapeHTML } from "../../core/util.mjs";
import {
  ARMOR_WEIGHTS,
  BAND_KEYS,
  OVERRIDE_MODES,
  PART_TEMPLATES,
  RANKS,
  RETAINER_CARDS,
  SIGNATURE_TEMPLATES,
  SITE_TYPES,
  TABS,
  TIER_KEYS,
  TOGGLE_KEYS,
} from "./constants.mjs";
import {
  WORLD_LADDER,
  assuranceResult,
  composeTroop,
  convertCoinHoard,
  convertDamage,
  convertItemPrice,
  dangerFlagsForParty,
  evaluateChaseState,
  moraleCheckDc,
  medianPcLevel,
  parseDiceFormula,
  powerRating,
  rateEncounter,
  retainerLevelCap,
  tierOfLevel,
} from "./rules.mjs";

const e = escapeHTML;

/* ── Vocabularies (the dynamic key families) ─────────────────────────────── */

/** Routes the damage preview offers (7-branch tree minus override/default). */
export const BRANCHES = Object.freeze(["pcSpell", "mobArea", "mobStrike", "hazard", "wall"]);
/** Branches whose Level/Rank field is a spell rank rather than a level. */
const RANK_BRANCHES = new Set(["pcSpell", "wall"]);
export const ADJUSTMENTS = Object.freeze(["none", "elite", "weak"]);
export const SOURCES = Object.freeze(["combat", "selected", "manual"]);
export const SURGERY_DEGREES = Object.freeze(["none", "success", "criticalSuccess"]);
export const CHASE_STATES = Object.freeze(["ready", "acted", "downed", "carried"]);
export const CHASE_STATUSES = Object.freeze([
  "inProgress",
  "escaped",
  "needsCarryNow",
  "forfeitOrLeave",
  "round3Terminal",
  "round3Shortfall",
]);
export const XP_TIERS = Object.freeze(["minor", "major", "decisive"]);
export const XP_BASE = Object.freeze({ minor: 30, major: 80, decisive: 120 });
export const TRAUMA_REASONS = Object.freeze(["droppedToZero", "severeBlow", "exposure", "overchannel"]);
export const REST_SITES = Object.freeze(["camp", "haven"]);
export const TENSION_OUTCOMES = Object.freeze({
  encounter: "GLTW.expedition.tensionEncounter",
  complication: "GLTW.expedition.tensionComplication",
  clear: "GLTW.expedition.tensionClear",
});
export const DANGER_KEYS = Object.freeze({
  strike50: "GLTW.encounter.dangerStrike",
  area50: "GLTW.encounter.dangerArea",
  crit25: "GLTW.encounter.dangerCrit",
  affliction: "GLTW.encounter.dangerAffliction",
});
const SURGERY_KEYS = Object.freeze({
  none: "GLTW.expedition.surgeryNone",
  success: "GLTW.expedition.surgerySuccess",
  criticalSuccess: "GLTW.expedition.surgeryCrit",
});
const ADJUST_KEYS = Object.freeze({
  none: "GLTW.encounter.adjustNone",
  elite: "GLTW.encounter.adjustElite",
  weak: "GLTW.encounter.adjustWeak",
});
const SOURCE_KEYS = Object.freeze({
  combat: "GLTW.encounter.sourceCombat",
  selected: "GLTW.encounter.sourceSelected",
  manual: "GLTW.encounter.sourceManual",
});
const SITE_ICONS = Object.freeze({ dungeon: "fa-solid fa-dungeon", wilderness: "fa-solid fa-tree", haven: "fa-solid fa-house-chimney" });
const TAB_ICONS = Object.freeze({
  encounter: "fa-solid fa-scale-unbalanced",
  convert: "fa-solid fa-arrows-rotate",
  expedition: "fa-solid fa-campground",
  chase: "fa-solid fa-person-running",
  setup: "fa-solid fa-sliders",
});

/** Chat cards: title key, icon and tone. Titles are a fixed map, not a built key. */
export const CARDS = Object.freeze({
  trauma: { title: "GLTW.card.traumaTitle", icon: "fa-solid fa-heart-crack", tone: "red" },
  rest: { title: "GLTW.card.restTitle", icon: "fa-solid fa-campground", tone: "green" },
  partBroken: { title: "GLTW.card.partBrokenTitle", icon: "fa-solid fa-burst", tone: "ember" },
  telegraph: { title: "GLTW.card.telegraphTitle", icon: "fa-solid fa-triangle-exclamation", tone: "amber" },
  telegraphResolve: { title: "GLTW.card.telegraphResolveTitle", icon: "fa-solid fa-explosion", tone: "red" },
  telegraphCancel: { title: "GLTW.card.telegraphCancelTitle", icon: "fa-solid fa-ban", tone: "steel" },
  morale: { title: "GLTW.card.moraleTitle", icon: "fa-solid fa-flag", tone: "amber" },
  xp: { title: "GLTW.card.xpTitle", icon: "fa-solid fa-star", tone: "green" },
  signalOpening: { title: "GLTW.card.signalTitle", icon: "fa-solid fa-bullseye", tone: "info" },
  undo: { title: "GLTW.card.undoTitle", icon: "fa-solid fa-clock-rotate-left", tone: "info" },
  soloCap: { title: "GLTW.card.soloCapTitle", icon: "fa-solid fa-shield-halved", tone: "steel" },
});

/** Every runtime-built `GLTW.*` key family; `tools/trueworld-check.mjs` resolves every member. */
export const DYNAMIC_KEYS = Object.freeze({
  tab: TABS.map((k) => `GLTW.tab.${k}`),
  band: BAND_KEYS.map((k) => `GLTW.band.${k}`),
  tier: TIER_KEYS.map((k) => `GLTW.tier.${k}`),
  site: SITE_TYPES.map((k) => `GLTW.site.${k}`),
  part: Object.keys(PART_TEMPLATES).map((k) => `GLTW.part.${k}`),
  partEffect: Object.keys(PART_TEMPLATES).map((k) => `GLTW.partEffect.${k}`),
  signature: Object.keys(SIGNATURE_TEMPLATES).map((k) => `GLTW.signature.${k}`),
  armor: ARMOR_WEIGHTS.map((k) => `GLTW.armor.${k}`),
  override: OVERRIDE_MODES.map((k) => `GLTW.override.${k}`),
  branch: BRANCHES.map((k) => `GLTW.convert.branch.${k}`),
  settingName: TOGGLE_KEYS.map((k) => `GLTW.settings.${k}.name`),
  settingHint: TOGGLE_KEYS.map((k) => `GLTW.settings.${k}.hint`),
  reason: TRAUMA_REASONS.map((k) => `GLTW.card.reason.${k}`),
  chaseStatus: CHASE_STATUSES.map((k) => `GLTW.chase.status.${k}`),
  chaseState: CHASE_STATES.map((k) => `GLTW.chase.${k}`),
  rank: RANKS.map((k) => `GLTW.rank.${k}`),
  retainer: RETAINER_CARDS.map((c) => `GLTW.retainer.${c.id}`),
  xpTier: XP_TIERS.map((k) => `GLTW.xp.${k}`),
  restSite: REST_SITES.map((k) => `GLTW.card.restSite.${k}`),
  tension: Object.values(TENSION_OUTCOMES),
  danger: Object.values(DANGER_KEYS),
  surgery: Object.values(SURGERY_KEYS),
  adjust: Object.values(ADJUST_KEYS),
  source: Object.values(SOURCE_KEYS),
  card: Object.values(CARDS).map((c) => c.title),
  restStep: [1, 2, 3, 4].map((n) => `GLTW.expedition.step${n}`),
  troopSize: ["small", "large"].map((k) => `GLTW.convert.troopSize.${k}`),
});

/* ── Number formatting ───────────────────────────────────────────────────── */

const finite = (n) => Number.isFinite(Number(n)) && n !== null && n !== "";
const int = (n) => (finite(n) ? String(Math.round(Number(n))) : "—");
const dec1 = (n) => (finite(n) ? (Math.round(Number(n) * 10) / 10).toFixed(1) : "—");
const pctText = (n) => (finite(n) ? `${dec1(n)}%` : "—");
const signed = (n) => (Number(n) < 0 ? `−${Math.abs(Number(n))}` : `+${Number(n)}`);
const clamp01 = (x) => Math.min(1, Math.max(0, Number(x) || 0));
const pad2 = (n) => String(Math.max(0, Math.trunc(Number(n) || 0))).padStart(2, "0");
const fillStyle = (name, frac) => `--gltw-${name}: ${clamp01(frac).toFixed(4)}`;

/** Gold-standard price as a readable coin amount: under 1 gp it reads in silver. */
export function coinText(gp, t) {
  const v = Number(gp) || 0;
  if (v > 0 && v < 1) return t("GLTW.convert.unitSp", { value: Math.round(v * 10) });
  const shown = v >= 10 ? Math.round(v) : Math.round(v * 10) / 10;
  return t("GLTW.convert.unitGp", { value: shown.toLocaleString("en-US") });
}

/** Threat-ratio → meter position. The scale runs to 150% so Mythic has room. */
export const BAND_STOPS = Object.freeze([25, 40, 60, 85, 125, 150]);
export const SCALE_MAX = 150;
export const threatFill = (pct) => clamp01((Number(pct) || 0) / SCALE_MAX);

/* ── Small parts ─────────────────────────────────────────────────────────── */

const icon = (cls) => `<i class="${e(cls)}" inert></i>`;

const opt = (value, label, selected) =>
  `<option value="${e(value)}"${String(value) === String(selected) ? " selected" : ""}>${e(label)}</option>`;

function btn(action, label, { icon: ic = null, attrs = "", cls = "", disabled = false, title = null } = {}) {
  const tip = title ? ` title="${e(title)}"` : "";
  return `<button type="button" class="gltw-btn${cls ? ` ${cls}` : ""}" data-tw-action="${e(action)}"${attrs}${tip}${disabled ? " disabled" : ""}>${ic ? icon(ic) : ""}<span>${e(label)}</span></button>`;
}

const iconBtn = (action, label, ic, attrs = "") =>
  `<button type="button" class="gltw-icon" data-tw-action="${e(action)}"${attrs} aria-label="${e(label)}" title="${e(label)}">${icon(ic)}</button>`;

const select = (field, options, selected, attrs = "") =>
  `<select data-tw-field="${e(field)}"${attrs}>${options.map(([v, l]) => opt(v, l, selected)).join("")}</select>`;

const numInput = (field, value, { min = null, max = null, step = 1, attrs = "", cls = "" } = {}) =>
  `<input type="number" class="gltw-num${cls ? ` ${cls}` : ""}" data-tw-field="${e(field)}" value="${e(value ?? "")}"${min !== null ? ` min="${e(min)}"` : ""}${max !== null ? ` max="${e(max)}"` : ""} step="${e(step)}"${attrs}>`;

const textInput = (field, value, { placeholder = "", attrs = "" } = {}) =>
  `<input type="text" data-tw-field="${e(field)}" value="${e(value ?? "")}" placeholder="${e(placeholder)}"${attrs}>`;

const field = (label, control, cls = "") => `<label class="gltw-field${cls ? ` ${cls}` : ""}"><span>${e(label)}</span>${control}</label>`;

const tag = (text, tone = "", extra = "") => `<span class="gltw-tag"${tone ? ` data-tone="${e(tone)}"` : ""}${extra}>${e(text)}</span>`;

/** A section plate: eyebrow on the left, optional meta on the right. */
const section = (title, body, { meta = "", cls = "", tone = "" } = {}) =>
  `<section class="gltw-sec${cls ? ` ${cls}` : ""}"${tone ? ` data-tone="${e(tone)}"` : ""}><header class="gltw-sec-head"><h3>${e(title)}</h3>${meta ? `<div class="gltw-sec-meta">${meta}</div>` : ""}</header><div class="gltw-sec-body">${body}</div></section>`;

/** A labelled readout cell: small label over a tabular number. */
const stat = (label, value, { cls = "", tone = "" } = {}) =>
  `<div class="gltw-stat${cls ? ` ${cls}` : ""}"${tone ? ` data-tone="${e(tone)}"` : ""}><span>${e(label)}</span><b class="gltw-n">${e(value)}</b></div>`;

const note = (text) => `<p class="gltw-note">${e(text)}</p>`;
const empty = (text) => `<p class="gltw-empty">${e(text)}</p>`;

function alert(text, tone = "amber", ic = "fa-solid fa-triangle-exclamation") {
  return `<div class="gltw-alert" data-tone="${e(tone)}">${icon(ic)}<span>${e(text)}</span></div>`;
}

/** Five Trauma pips; 3+ is the penalty zone. */
export function traumaTone(trauma) {
  const n = Math.max(0, Math.trunc(Number(trauma) || 0));
  if (n >= 5) return "red";
  if (n >= 3) return "ember";
  if (n >= 1) return "amber";
  return "steel";
}

function traumaPips(trauma, { small = false } = {}) {
  const n = Math.max(0, Math.min(5, Math.trunc(Number(trauma) || 0)));
  const pips = [1, 2, 3, 4, 5]
    .map((i) => `<i class="gltw-pip${i <= n ? " is-on" : ""}${i >= 3 ? " is-zone" : ""}"></i>`)
    .join("");
  return `<span class="gltw-pips${small ? " is-small" : ""}" data-tone="${traumaTone(n)}" role="img" aria-label="${n}/5">${pips}</span>`;
}

/** The six-band threat scale with a needle at the reading. */
function threatScale(band, pct, t, { labels = true } = {}) {
  let prev = 0;
  const segs = BAND_KEYS.map((k, i) => {
    const stop = BAND_STOPS[i];
    const grow = stop - prev;
    prev = stop;
    return `<span class="gltw-seg${k === band ? " is-active" : ""}" data-band="${k}" style="flex-grow: ${grow}">${labels ? `<em>${e(t(`GLTW.band.${k}`))}</em>` : ""}</span>`;
  }).join("");
  return `<div class="gltw-scale${labels ? "" : " is-compact"}" style="${fillStyle("fill", threatFill(pct))}"><div class="gltw-scale-track">${segs}</div><i class="gltw-needle"></i></div>`;
}

const bandPill = (band, t) => `<span class="gltw-pill" data-band="${e(band)}">${e(t(`GLTW.band.${band}`))}</span>`;

/* ═══ Pure model builders (shared by app.mjs and the preview) ═══════════════ */

const toLevel = (n, fallback = 1) => (finite(n) ? Math.trunc(Number(n)) : fallback);

/** Retainer card + tier → its level and daily wage. */
export function retainerRow(r) {
  const known = RETAINER_CARDS.find((c) => c.id === r?.card);
  if (!known && finite(r?.level)) {
    return { id: String(r?.id ?? "r"), card: null, name: String(r?.name ?? ""), tier: 1, hasTier2: false, level: Math.trunc(Number(r.level)), wageGp: null, nonCombat: false };
  }
  const card = known ?? RETAINER_CARDS[0];
  const tier = r?.tier === 2 && card.tier2Level != null ? 2 : 1;
  return {
    id: String(r?.id ?? card.id),
    card: card.id,
    tier,
    hasTier2: card.tier2Level != null,
    level: tier === 2 ? card.tier2Level : card.tier1Level,
    wageGp: tier === 2 ? card.tier2WageGp : card.tier1WageGp,
    nonCombat: !!card.nonCombat,
  };
}

/** One enemy row's own Power Rating, exactly as `rateEncounter` counts it. */
export function rowPr(en) {
  return rateEncounter({ pcs: [], retainers: [], enemies: [{ ...en, count: 1 }] }).enemyPr;
}

/**
 * The Encounter tab's model. Inputs are plain rows; everything derived comes
 * from rules.mjs. `pcs`: {id, name, level, currentHp, maxHp, ac}; `enemies`:
 * {id, name, level, count, adjustment, apex, isTroop, kind, editable, uuid,
 * queuedSignature, partOptions}; `retainers`: {id, card, tier}.
 */
export function encounterModel({
  source = "combat",
  sourceNote = null,
  pcs = [],
  partySource = "world",
  partyManual = "",
  retainers = [],
  retainerPick = RETAINER_CARDS[0].id,
  enemies = [],
  intimidationRank = "trained",
  silverStandard = false,
} = {}) {
  const pcRows = pcs.map((p) => ({ ...p, currentHp: p.currentHp ?? p.hp, level: toLevel(p.level, 1), pr: powerRating(toLevel(p.level, 1)) }));
  const levels = pcRows.map((p) => p.level);
  const cap = levels.length ? retainerLevelCap(levels) : null;
  const retRows = retainers.slice(0, 2).map((r) => {
    const row = retainerRow(r);
    const wage = row.wageGp == null ? null : silverStandard ? row.wageGp / 10 : row.wageGp;
    return { ...row, wageGp: wage, pr: Math.floor(powerRating(row.level) * 0.5 + 0.5), overCap: cap !== null && row.level > cap };
  });
  const foeRows = enemies.map((en) => {
    const row = {
      ...en,
      level: toLevel(en.level, 1),
      count: Math.max(1, toLevel(en.count, 1)),
      adjustment: ADJUSTMENTS.includes(en.adjustment) ? en.adjustment : "none",
      kind: en.kind === "simpleHazard" ? "simpleHazard" : "creature",
    };
    return { ...row, pr: rowPr(row) };
  });
  const rating = pcRows.length && foeRows.length ? rateEncounter({ pcs: pcRows, retainers: retRows, enemies: foeRows }) : null;
  const flags = dangerFlagsForParty(pcRows, foeRows);
  const topFoe = foeRows.reduce((m, r) => Math.max(m, r.level), -99);
  const morale = foeRows.length
    ? moraleCheckDc({
        highestIntimidationRank: intimidationRank,
        partyTier: tierOfLevel(levels.length ? medianPcLevel(levels) : 1),
        enemyTier: tierOfLevel(topFoe),
      })
    : null;
  const apexBosses = foeRows.filter((r) => r.apex && !r.isTroop && r.uuid);
  return {
    source: SOURCES.includes(source) ? source : "combat",
    sourceNote,
    pcs: pcRows,
    partySource,
    partyManual,
    retainers: retRows,
    retainerPick,
    retainerCap: cap,
    enemies: foeRows,
    rating,
    dangerFlags: flags,
    moraleDc: morale,
    apexBosses,
    medianLevel: levels.length ? medianPcLevel(levels) : null,
    built: true,
  };
}

/** The Convert tab's model: three live calculators over the shipped rules. */
export function convertModel({
  unconverted = 0,
  selected = 0,
  damage = {},
  troop = {},
  economy = {},
  silverStandard = false,
} = {}) {
  const d = {
    formula: String(damage.formula ?? "2d8+9"),
    level: toLevel(damage.level, 7),
    branch: BRANCHES.includes(damage.branch) ? damage.branch : "mobStrike",
    hp: finite(damage.hp) ? Number(damage.hp) : 40,
    hardness: finite(damage.hardness) ? Number(damage.hardness) : 10,
  };
  const entry = { branchHint: d.branch, formula: d.formula };
  if (RANK_BRANCHES.has(d.branch)) entry.rank = Math.max(1, Math.min(10, d.level));
  else entry.level = d.level;
  if (d.branch === "hazard") Object.assign(entry, { hazardHp: d.hp, hazardBt: Math.floor(d.hp / 2), hazardHardness: d.hardness });
  if (d.branch === "wall") Object.assign(entry, { wallHp: d.hp, wallHardness: d.hardness });
  let result = null;
  try {
    result = convertDamage(entry);
  } catch {
    result = null;
  }
  const rawAvg = parseDiceFormula(d.formula).average;
  const outAvg = result?.formula ? parseDiceFormula(result.formula).average : null;

  const tr = {
    count: Math.max(4, Math.min(12, toLevel(troop.count, 6))),
    hp: finite(troop.hp) ? Number(troop.hp) : 30,
    pr: finite(troop.pr) ? Number(troop.pr) : 28,
    dmg: finite(troop.dmg) ? Number(troop.dmg) : 8,
  };
  const troopResult = composeTroop({ indivHp: tr.hp, indivPr: tr.pr, indivAvgDmg: tr.dmg, count: tr.count });

  const ec = {
    rawGp: finite(economy.rawGp) ? Number(economy.rawGp) : 160,
    level: toLevel(economy.level, 5),
  };
  const opts = { silverStandard };
  return {
    built: true,
    unconverted,
    selected,
    silverStandard,
    damage: { ...d, isRank: RANK_BRANCHES.has(d.branch), result, rawAvg, outAvg },
    troop: { ...tr, result: troopResult },
    economy: {
      ...ec,
      permanent: convertItemPrice(ec.rawGp, "permanent", opts),
      consumable: convertItemPrice(ec.rawGp, "consumable", opts),
      hoard: convertCoinHoard(ec.rawGp, ec.level, opts),
    },
  };
}

/** The Expedition tab's model. `pcs`: {id, name, hp, ceiling, baseMaxHp, trauma}. */
export function expeditionModel({ site = "dungeon", turns = 0, lastRoll = null, campExposed = false, pcs = [], surgeryTarget = "", surgeryDegree = "none" } = {}) {
  const n = Math.max(0, Math.trunc(Number(turns) || 0));
  return {
    built: true,
    site: SITE_TYPES.includes(site) ? site : "dungeon",
    turns: n,
    minutes: n * 10,
    hourTurn: n % 6,
    lastRoll: lastRoll && finite(lastRoll.die) ? { die: Math.trunc(lastRoll.die), outcome: TENSION_OUTCOMES[lastRoll.outcome] ? lastRoll.outcome : "clear" } : null,
    campExposed: !!campExposed,
    pcs,
    surgeryTarget: pcs.some((p) => p.id === surgeryTarget) ? surgeryTarget : "",
    surgeryDegree: SURGERY_DEGREES.includes(surgeryDegree) ? surgeryDegree : "none",
    ladder: RANKS.map((rank) => ({
      rank,
      dc: WORLD_LADDER[rank].dc,
      assurance: WORLD_LADDER[rank].assurance,
      foeAssurance: rank === "untrained" ? null : assuranceResult(rank, { onWorldLadder: false }),
      earnGp: WORLD_LADDER[rank].earnGp,
    })),
  };
}

/** The Chase tab's model, from the `tw.chase` setting. */
export function chaseModel(state = {}) {
  const participants = (Array.isArray(state.participants) ? state.participants : []).map((p) => ({
    id: String(p.id),
    name: String(p.name ?? ""),
    state: CHASE_STATES.includes(p.state) ? p.state : p.carried ? "carried" : p.downed ? "downed" : p.acted ? "acted" : "ready",
  }));
  const round = Math.max(1, Math.min(3, Math.trunc(Number(state.round) || 1)));
  const have = Math.max(0, Math.trunc(Number(state.cumulativeSuccesses) || 0));
  const need = participants.length;
  const evaluated = state.active && need
    ? evaluateChaseState({
        round,
        totalPcs: need,
        cumulativeSuccesses: have,
        downedUncarried: participants.filter((p) => p.state === "downed").length,
        unactedConscious: participants.filter((p) => p.state === "ready").length,
      })
    : null;
  return {
    built: true,
    active: !!state.active && need > 0,
    round,
    dc: Math.max(1, Math.trunc(Number(state.dc) || 14)),
    have,
    need,
    status: evaluated?.status ?? null,
    participants,
    hasDowned: participants.some((p) => p.state === "downed"),
  };
}

/* ═══ The window ═════════════════════════════════════════════════════════════ */

/**
 * A tab model that did not come from its builder (a check tool, an older
 * caller) is run through it, so the window always draws derived numbers.
 */
function normalizeTab(tab, m) {
  if (!m || m.built) return m;
  switch (tab) {
    case "encounter":
      return encounterModel(m);
    case "convert":
      return convertModel({
        unconverted: m.unconverted ?? m.unconvertedCount ?? 0,
        selected: m.selected ?? 0,
        damage: m.damage ?? { formula: m.formula, level: m.level, branch: m.branch },
        troop: { count: m.troop?.count, hp: m.troop?.hp ?? m.troop?.indivHp, pr: m.troop?.pr ?? m.troop?.indivPr, dmg: m.troop?.dmg ?? m.troop?.indivAvgDmg },
        economy: { rawGp: m.economy?.rawGp, level: m.economy?.level ?? m.economy?.sourceLevel },
        silverStandard: !!(m.silverStandard ?? m.economy?.silverStandard),
      });
    case "expedition":
      return expeditionModel({ ...m, surgeryTarget: m.surgeryTarget ?? m.surgeryTargetId, surgeryDegree: m.surgeryDegree ?? m.campSurgeryDegree });
    case "chase":
      return chaseModel(m);
    default:
      return m;
  }
}

export function windowHTML(model, { t }) {
  const tab = TABS.includes(model?.tab) ? model.tab : "encounter";
  const problems = model?.setup?.problems ?? model?.setupProblems;
  const sub = normalizeTab(tab, model?.[tab]);
  const tabs = TABS.map((k, i) => {
    const dot = k === "setup" && problems ? `<b class="gltw-dot" title="${e(t("GLTW.setup.needsAttention"))}"></b>` : "";
    return `<button type="button" class="gltw-tab${k === tab ? " is-active" : ""}" data-tw-action="tab" data-tab="${k}" role="tab" aria-selected="${k === tab}"><span class="gltw-tab-no gltw-n">${pad2(i + 1)}</span>${icon(TAB_ICONS[k])}<span>${e(t(`GLTW.tab.${k}`))}</span>${dot}</button>`;
  }).join("");
  const body =
    tab === "encounter"
      ? encounterHTML(sub, { t })
      : tab === "convert"
        ? convertHTML(sub, { t })
        : tab === "expedition"
          ? expeditionHTML(sub, { t })
          : tab === "chase"
            ? chaseHTML(sub, { t })
            : setupHTML(sub, { t });
  return `<div class="gltw-root gltw-window" data-tab="${tab}"><nav class="gltw-tabs" role="tablist">${tabs}</nav><div class="gltw-body">${body}</div></div>`;
}

/* ── Tab 1 · Encounter ───────────────────────────────────────────────────── */

function verdictHTML(m, { t }) {
  const r = m.rating;
  if (!r) {
    return `<div class="gltw-verdict is-empty" data-band="trivial">${icon("fa-solid fa-scale-balanced")}<span>${e(t(m.pcs.length ? "GLTW.encounter.noEnemies" : "GLTW.encounter.noParty"))}</span></div>`;
  }
  const tier = m.medianLevel != null ? t(`GLTW.tier.T${tierOfLevel(m.medianLevel)}`) : "";
  return `<div class="gltw-verdict" data-band="${e(r.band)}">
<div class="gltw-verdict-main">
  <div class="gltw-readout"><span class="gltw-eyebrow">${e(t("GLTW.encounter.ratio"))}</span><b class="gltw-big gltw-n">${e(pctText(r.pct))}</b></div>
  <div class="gltw-verdict-band">${bandPill(r.band, t)}${tier ? `<span class="gltw-sub">${e(tier)}</span>` : ""}</div>
  <div class="gltw-verdict-pr">
    ${stat(t("GLTW.encounter.enemyPr"), int(r.enemyPr), { cls: "is-enemy" })}
    <i class="gltw-ratio-slash" aria-hidden="true"></i>
    ${stat(t("GLTW.encounter.partyPr"), int(r.previewPartyPr))}
  </div>
</div>
${threatScale(r.band, r.pct, t)}
${r.soloAdvisoryApex ? alert(t("GLTW.encounter.apexAdvisory"), "amber", "fa-solid fa-crown") : ""}
</div>`;
}

function partyHTML(m, { t }) {
  const pcs = m.pcs.length
    ? `<ul class="gltw-list">${m.pcs
        .map(
          (p) =>
            `<li class="gltw-li"><span class="gltw-li-name">${e(p.name)}</span><span class="gltw-li-meta gltw-n">${e(t("GLTW.encounter.levelShort", { level: p.level }))}</span><b class="gltw-li-val gltw-n">${e(int(p.pr))}</b></li>`,
        )
        .join("")}</ul>`
    : empty(t("GLTW.encounter.noParty"));
  const manual =
    m.partySource === "manual" || !m.pcs.length || m.source === "manual"
      ? field(t("GLTW.encounter.partyManual"), textInput("partyManual", m.partyManual, { placeholder: "5, 5, 4, 5" }))
      : "";

  const capText = m.retainerCap !== null ? t("GLTW.encounter.retainerCap", { cap: m.retainerCap }) : t("GLTW.encounter.retainerCap", { cap: "—" });
  const slots = m.retainers
    .map(
      (r) => `<li class="gltw-slot${r.overCap ? " is-over" : ""}" data-tw-row="${e(r.id)}">
<div class="gltw-slot-id"><span class="gltw-li-name">${e(r.card ? t(`GLTW.retainer.${r.card}`) : r.name || "—")}</span><span class="gltw-li-meta">${e(t("GLTW.encounter.levelShort", { level: r.level }))}${r.wageGp != null ? ` · ${e(t("GLTW.encounter.wage", { wage: dec1(r.wageGp) }))}` : ""}${r.overCap ? tag(t("GLTW.encounter.overCap"), "red") : ""}</span></div>
${r.hasTier2 ? select("retainer.tier", [["1", "T1"], ["2", "T2"]], String(r.tier), ` data-tw-row="${e(r.id)}" aria-label="${e(t("GLTW.encounter.tier"))}"`) : `<span class="gltw-li-meta">T1</span>`}
<b class="gltw-li-val gltw-n">${e(int(r.pr))}</b>
${iconBtn("removeRetainer", t("GLTW.encounter.remove"), "fa-solid fa-xmark", ` data-tw-row="${e(r.id)}"`)}
</li>`,
    )
    .join("");
  const free = Math.max(0, 2 - m.retainers.length);
  const ghosts = Array.from({ length: free }, () => `<li class="gltw-slot is-free"><span>${e(t("GLTW.encounter.emptySlot"))}</span></li>`).join("");
  const adder = free
    ? `<div class="gltw-bar">${select("retainerPick", RETAINER_CARDS.map((c) => [c.id, t(`GLTW.retainer.${c.id}`)]), m.retainerPick, ` aria-label="${e(t("GLTW.encounter.addRetainer"))}"`)}${btn("addRetainer", t("GLTW.encounter.addRetainer"), { icon: "fa-solid fa-plus", cls: "is-ghost" })}</div>`
    : "";
  const retainers = `<div class="gltw-subhead"><span>${e(t("GLTW.encounter.retainers"))}</span>${tag(capText, "info")}</div><ul class="gltw-slots">${slots}${ghosts}</ul>${adder}`;
  return section(t("GLTW.encounter.party"), `${pcs}${manual}${retainers}`, {
    meta: `<span class="gltw-n">${e(int(m.rating?.previewPartyPr ?? m.pcs.reduce((s, p) => s + p.pr, 0)))}</span> PR`,
  });
}

function enemyRowHTML(r, { t }) {
  const id = e(r.id);
  const ro = r.editable ? "" : " disabled";
  const rowAttr = ` data-tw-row="${id}"`;
  const tags = [
    r.apex && !r.isTroop ? tag(t("GLTW.encounter.apexTag"), "amber") : "",
    r.isTroop ? tag(t("GLTW.encounter.troopTag"), "info") : "",
    r.kind === "simpleHazard" ? tag(t("GLTW.encounter.hazardTag"), "steel") : "",
    r.solo ? tag(t("GLTW.encounter.soloTag"), "ember") : "",
  ].join("");
  const nameCell = r.editable
    ? textInput("name", r.name, { attrs: `${rowAttr} aria-label="${e(t("GLTW.encounter.name"))}"` })
    : `<span class="gltw-li-name">${e(r.name)}</span>`;
  return `<tr class="gltw-row${r.apex ? " is-apex" : ""}"${rowAttr}>
<td class="gltw-cell-name"><div class="gltw-cell-stack">${nameCell}${tags ? `<div class="gltw-tags">${tags}</div>` : ""}</div></td>
<td>${numInput("level", r.level, { min: -1, max: 25, attrs: `${rowAttr}${ro} aria-label="${e(t("GLTW.encounter.level"))}"` })}</td>
<td>${numInput("count", r.count, { min: 1, max: 30, attrs: `${rowAttr}${ro} aria-label="${e(t("GLTW.encounter.count"))}"` })}</td>
<td>${select("adjustment", ADJUSTMENTS.map((k) => [k, t(ADJUST_KEYS[k])]), r.adjustment, `${rowAttr}${ro} aria-label="${e(t("GLTW.encounter.adjust"))}"`)}</td>
<td class="gltw-c"><input type="checkbox" class="gltw-toggle" data-tw-field="apex"${rowAttr}${r.apex ? " checked" : ""}${r.isTroop || (!r.editable && !r.uuid) ? " disabled" : ""} aria-label="${e(t("GLTW.encounter.apexTag"))}"></td>
<td class="gltw-r"><b class="gltw-n">${e(int(r.pr * r.count))}</b>${r.count > 1 ? `<small class="gltw-n">${e(int(r.pr))}×${e(r.count)}</small>` : ""}</td>
<td class="gltw-c">${r.editable ? iconBtn("removeEnemy", t("GLTW.encounter.remove"), "fa-solid fa-xmark", rowAttr) : ""}</td>
</tr>`;
}

function hostilesHTML(m, { t }) {
  const body = m.enemies.length
    ? `<div class="gltw-table-wrap"><table class="gltw-table"><thead><tr>
<th>${e(t("GLTW.encounter.name"))}</th><th>${e(t("GLTW.encounter.level"))}</th><th>${e(t("GLTW.encounter.count"))}</th><th>${e(t("GLTW.encounter.adjust"))}</th><th class="gltw-c">${e(t("GLTW.encounter.apex"))}</th><th class="gltw-r">${e(t("GLTW.encounter.pr"))}</th><th></th>
</tr></thead><tbody>${m.enemies.map((r) => enemyRowHTML(r, { t })).join("")}</tbody></table></div>`
    : empty(t("GLTW.encounter.noEnemies"));
  const add = `<div class="gltw-bar">${btn("addEnemy", t("GLTW.encounter.addEnemy"), { icon: "fa-solid fa-plus", cls: "is-ghost" })}</div>`;
  return section(t("GLTW.encounter.roster"), `${body}${add}`, {
    meta: `<span class="gltw-n">${e(int(m.rating?.enemyPr ?? m.enemies.reduce((s, r) => s + r.pr * r.count, 0)))}</span> PR`,
  });
}

function dangerHTML(m, { t }) {
  if (!m.dangerFlags.length) return section(t("GLTW.encounter.dangerFlags"), empty(t("GLTW.encounter.noDangerFlags")));
  const rows = m.dangerFlags
    .map((f) => {
      const seen = new Map();
      for (const r of f.reasons) {
        const k = r.type === "crit25" ? `crit25:${r.critOn}` : r.type;
        if (!seen.has(k)) seen.set(k, { ...r, enemies: [] });
        if (r.enemy) seen.get(k).enemies.push(r.enemy);
      }
      const chips = [...seen.values()]
        .map((r) => {
          const label = t(DANGER_KEYS[r.type] ?? DANGER_KEYS.strike50, { critOn: r.critOn });
          const who = [...new Set(r.enemies)].join(", ");
          return `<span class="gltw-flag" data-type="${e(r.type)}"><b>${e(label)}</b>${who ? `<small>${e(who)}</small>` : ""}</span>`;
        })
        .join("");
      return `<li class="gltw-danger"><div class="gltw-danger-who"><span class="gltw-li-name">${e(f.name)}</span><span class="gltw-li-meta gltw-n">${e(t("GLTW.encounter.levelShort", { level: f.level }))} · ${e(int(f.hp))} ${e(t("GLTW.panel.hp"))}</span></div><div class="gltw-flags">${chips}</div></li>`;
    })
    .join("");
  return section(t("GLTW.encounter.dangerFlags"), `<ul class="gltw-dangers">${rows}</ul>`, {
    meta: `<span class="gltw-n">${e(m.dangerFlags.length)}</span>`,
  });
}

function sigOptions(t) {
  return Object.keys(SIGNATURE_TEMPLATES).map((k) => [k, t(`GLTW.signature.${k}`)]);
}

function encounterActionsHTML(m, { t }) {
  const hasFoes = m.enemies.length > 0;
  const morale = `<div class="gltw-act-group"><span class="gltw-eyebrow">${e(t("GLTW.card.moraleTitle"))}</span><div class="gltw-bar">${btn("rollMorale", t("GLTW.encounter.moraleBtn"), { icon: "fa-solid fa-flag", disabled: !hasFoes })}${m.moraleDc != null ? `<span class="gltw-dc gltw-n">${e(t("GLTW.encounter.moraleDc", { dc: m.moraleDc }))}</span>` : ""}</div></div>`;
  const xp = `<div class="gltw-act-group"><span class="gltw-eyebrow">${e(t("GLTW.encounter.xpHeader"))}</span><div class="gltw-bar">${btn("awardXp", t("GLTW.encounter.xpMinor"), { cls: "is-ghost", attrs: ' data-tier="minor"', disabled: !m.pcs.length })}${btn("awardXp", t("GLTW.encounter.xpMajor"), { cls: "is-ghost", attrs: ' data-tier="major"', disabled: !m.pcs.length })}${btn("awardXp", t("GLTW.encounter.xpDecisive"), { attrs: ' data-tier="decisive"', disabled: !m.pcs.length })}</div></div>`;
  const apex = m.apexBosses.length
    ? `<div class="gltw-act-group is-wide"><span class="gltw-eyebrow">${e(t("GLTW.encounter.apexHeader"))}</span><ul class="gltw-apex-list">${m.apexBosses
        .map((b) => {
          const uuid = ` data-boss-uuid="${e(b.uuid)}"`;
          const ctrl = b.queuedSignature
            ? `<span class="gltw-queued">${icon("fa-solid fa-hourglass-half")}<span>${e(t(`GLTW.signature.${b.queuedSignature.templateId}`))}</span></span>${btn("cancelSignature", t("GLTW.encounter.cancelSignature"), { cls: "is-ghost", attrs: uuid })}`
            : `${select("sigTemplate", sigOptions(t), b.sigTemplate ?? "breath", `${uuid} aria-label="${e(t("GLTW.panel.signature"))}"`)}${btn("telegraph", t("GLTW.encounter.telegraphBtn"), { icon: "fa-solid fa-triangle-exclamation", cls: "is-amber", attrs: uuid })}`;
          return `<li class="gltw-apex${b.queuedSignature ? " is-queued" : ""}"><span class="gltw-li-name">${e(b.name)}</span><span class="gltw-li-meta gltw-n">${e(t("GLTW.encounter.levelShort", { level: b.level }))}</span><div class="gltw-bar">${ctrl}</div></li>`;
        })
        .join("")}</ul></div>`
    : "";
  return `<div class="gltw-actions">${morale}${xp}${apex}</div>`;
}

function encounterHTML(m, { t }) {
  if (!m) return "";
  const sources = SOURCES.map(
    (k) => `<button type="button" class="gltw-segbtn${k === m.source ? " is-active" : ""}" data-tw-action="source" data-source="${k}" aria-pressed="${k === m.source}">${e(t(SOURCE_KEYS[k]))}</button>`,
  ).join("");
  const top = `<div class="gltw-bar gltw-topbar"><div class="gltw-segs" role="group">${sources}</div>${m.sourceNote ? `<span class="gltw-note">${e(t(m.sourceNote))}</span>` : ""}<span class="gltw-grow"></span>${btn("refresh", t("GLTW.encounter.refresh"), { icon: "fa-solid fa-rotate", cls: "is-ghost" })}</div>`;
  return `${top}${verdictHTML(m, { t })}<div class="gltw-grid gltw-grid-enc"><div class="gltw-col">${partyHTML(m, { t })}</div><div class="gltw-col">${hostilesHTML(m, { t })}</div></div>${dangerHTML(m, { t })}${encounterActionsHTML(m, { t })}`;
}

/* ── Tab 2 · Convert & Troops ────────────────────────────────────────────── */

function damageOutHTML(d, { t }) {
  const r = d.result;
  if (!r) return `<div class="gltw-out">${empty("—")}</div>`;
  const scalar = finite(r.scalar) ? `×${Number(r.scalar).toFixed(3)}` : "";
  const formula = r.formula ?? (Array.isArray(r.instances) ? r.instances.map((i) => `${i.formula}${i.type ? ` ${i.type}` : ""}`).join(" + ") : null);
  const extras = [
    finite(r.hp) ? stat(t("GLTW.convert.outHp"), int(r.hp)) : "",
    finite(r.bt) ? stat(t("GLTW.convert.outBt"), int(r.bt)) : "",
    finite(r.hardness) ? stat(t("GLTW.convert.outHardness"), int(r.hardness)) : "",
  ].join("");
  const avg = finite(d.outAvg) && formula
    ? `<span class="gltw-sub gltw-n">${e(t("GLTW.convert.avgLine", { from: dec1(d.rawAvg), to: dec1(d.outAvg) }))}</span>`
    : "";
  return `<div class="gltw-out">
<div class="gltw-out-head"><span class="gltw-eyebrow">${e(t("GLTW.convert.resultLabel"))}</span><span class="gltw-branch gltw-n">${e(t("GLTW.convert.branchNo", { n: r.branch }))}</span>${scalar ? `<span class="gltw-scalar gltw-n">${e(scalar)}</span>` : ""}</div>
${formula ? `<div class="gltw-formula gltw-n"><span class="gltw-formula-raw">${e(d.formula)}</span>${icon("fa-solid fa-arrow-right-long")}<b>${e(formula)}</b></div>${avg}` : ""}
${extras ? `<div class="gltw-stats">${extras}</div>` : ""}
</div>`;
}

function convertHTML(m, { t }) {
  if (!m) return "";
  const conv = section(
    t("GLTW.convert.npcHeader"),
    `<div class="gltw-bar">
${btn("convertSelected", t("GLTW.convert.convertSelected"), { icon: "fa-solid fa-wand-magic-sparkles", disabled: !m.selected })}
${btn("revertSelected", t("GLTW.convert.revertSelected"), { icon: "fa-solid fa-rotate-left", cls: "is-ghost", disabled: !m.selected })}
<span class="gltw-count gltw-n" title="${e(t("GLTW.convert.selectedCount", { count: m.selected }))}">${e(t("GLTW.convert.selectedCount", { count: m.selected }))}</span>
<span class="gltw-grow"></span>
${btn("convertWorld", t("GLTW.convert.convertAllWorld"), { icon: "fa-solid fa-globe", cls: "is-ghost", disabled: !m.unconverted })}
</div>
${m.unconverted ? alert(t("GLTW.convert.unconvertedCount", { count: m.unconverted }), "info", "fa-solid fa-circle-info") : note(t("GLTW.convert.allConverted"))}`,
  );

  const d = m.damage;
  const levelLabel = d.isRank ? t("GLTW.convert.rankLabel") : t("GLTW.convert.levelLabel");
  const dmgControls = `<div class="gltw-form gltw-form-3">
${field(t("GLTW.convert.formulaLabel"), textInput("damage.formula", d.formula, { placeholder: "2d8+9" }))}
${field(levelLabel, numInput("damage.level", d.level, { min: d.isRank ? 1 : -1, max: d.isRank ? 10 : 25 }))}
${field(t("GLTW.convert.branchLabel"), select("damage.branch", BRANCHES.map((k) => [k, t(`GLTW.convert.branch.${k}`)]), d.branch), "is-span")}
${d.branch === "hazard" || d.branch === "wall" ? `${field(t("GLTW.convert.rawHp"), numInput("damage.hp", d.hp, { min: 1 }))}${field(t("GLTW.convert.rawHardness"), numInput("damage.hardness", d.hardness, { min: 0 }))}` : ""}
</div>${damageOutHTML(d, { t })}`;
  const dmg = section(t("GLTW.convert.damagePreview"), dmgControls);

  const tr = m.troop;
  const res = tr.result;
  const thresholds = res.thresholds;
  const marks = thresholds.map((h) => `<i class="gltw-mark" style="${fillStyle("at", h / res.hp)}"></i>`).join("");
  const troopBar = `<div class="gltw-troopbar" data-size="${e(res.size)}">${Array.from({ length: res.segments }, () => "<span></span>").join("")}${marks}</div>`;
  const troopBody = `<div class="gltw-form gltw-form-4">
${field(t("GLTW.convert.troopCount"), numInput("troop.count", tr.count, { min: 4, max: 12 }))}
${field(t("GLTW.convert.troopIndivHp"), numInput("troop.hp", tr.hp, { min: 1 }))}
${field(t("GLTW.convert.troopIndivPr"), numInput("troop.pr", tr.pr, { min: 1 }))}
${field(t("GLTW.convert.troopIndivDmg"), numInput("troop.dmg", tr.dmg, { min: 1, step: 0.5 }))}
</div>
<div class="gltw-out">
<div class="gltw-stats">
${stat(t("GLTW.convert.troopHp"), int(res.hp), { cls: "is-lead" })}
${stat(t("GLTW.convert.troopPr"), int(res.pr), { cls: "is-lead" })}
${stat(t("GLTW.convert.troopThresholds"), thresholds.map(int).join(" / "))}
</div>
${troopBar}
<div class="gltw-sub">${e(t("GLTW.convert.troopSegments", { segments: res.segments }))}</div>
<div class="gltw-volley"><span class="gltw-eyebrow">${e(t("GLTW.convert.troopVolley"))}</span>
<dl class="gltw-dl">
<dt>${e(t("GLTW.convert.volleyFull"))}</dt><dd class="gltw-n"><b>${e(res.volleyFullFormula)}</b><small>${e(dec1(res.volleyFull))}</small></dd>
<dt>${e(t("GLTW.convert.volleyReduced"))}</dt><dd class="gltw-n"><b>${e(res.volleyReduced1Formula)}</b><small>${e(dec1(res.volleyReduced1))}</small></dd>
${res.volleyReduced2Formula ? `<dt>${e(t("GLTW.convert.volleyReduced"))} ²</dt><dd class="gltw-n"><b>${e(res.volleyReduced2Formula)}</b><small>${e(dec1(res.volleyReduced2))}</small></dd>` : ""}
</dl></div>
</div>`;
  const troop = section(t("GLTW.convert.troopHeader"), troopBody, { meta: tag(t(`GLTW.convert.troopSize.${res.size}`), "info") });

  const ec = m.economy;
  const econ = section(
    t("GLTW.convert.economyHeader"),
    `<div class="gltw-econ">
<div class="gltw-form gltw-form-2">${field(t("GLTW.convert.rawGp"), numInput("economy.rawGp", ec.rawGp, { min: 0, step: 0.1 }))}${field(t("GLTW.convert.sourceLevel"), numInput("economy.level", ec.level, { min: -1, max: 25 }))}</div>
<div class="gltw-stats gltw-stats-3">
${stat(t("GLTW.convert.permPrice"), coinText(ec.permanent, t), { cls: "is-lead" })}
${stat(t("GLTW.convert.consPrice"), coinText(ec.consumable, t), { cls: "is-lead" })}
${stat(t("GLTW.convert.hoardCoins"), coinText(ec.hoard, t), { cls: "is-lead" })}
</div></div>`,
    { meta: tag(t(m.silverStandard ? "GLTW.convert.silverOn" : "GLTW.convert.silverOff"), m.silverStandard ? "amber" : "steel") },
  );

  return `${conv}<div class="gltw-grid gltw-grid-2"><div class="gltw-col">${dmg}${econ}</div><div class="gltw-col">${troop}</div></div>`;
}

/* ── Tab 3 · Camp & Clock ────────────────────────────────────────────────── */

function expeditionHTML(m, { t }) {
  if (!m) return "";
  const sites = SITE_TYPES.map(
    (k) => `<button type="button" class="gltw-segbtn${k === m.site ? " is-active" : ""}" data-tw-action="site" data-site="${k}" aria-pressed="${k === m.site}">${icon(SITE_ICONS[k])}<span>${e(t(`GLTW.site.${k}`))}</span></button>`,
  ).join("");
  const hour = Array.from({ length: 6 }, (_, i) => `<i class="gltw-tick${i < m.hourTurn ? " is-on" : ""}"></i>`).join("");
  const roll = m.lastRoll
    ? `<div class="gltw-die" data-outcome="${e(m.lastRoll.outcome)}"><b class="gltw-n">${e(m.lastRoll.die)}</b><span>${e(t("GLTW.expedition.lastRoll", { die: m.lastRoll.die, outcome: t(TENSION_OUTCOMES[m.lastRoll.outcome]) }))}</span></div>`
    : `<div class="gltw-die is-idle"><b class="gltw-n">–</b><span>${e(t("GLTW.expedition.noRoll"))}</span></div>`;
  const clock = section(
    t("GLTW.expedition.clockHeader"),
    `<div class="gltw-field"><span>${e(t("GLTW.expedition.siteLabel"))}</span><div class="gltw-segs is-full" role="group">${sites}</div></div>
${m.site === "dungeon" ? `<label class="gltw-check"><input type="checkbox" class="gltw-toggle" data-tw-field="campExposed"${m.campExposed ? " checked" : ""}><span>${e(t("GLTW.expedition.campExposed"))}</span></label>` : ""}
<div class="gltw-clock">
  <div class="gltw-readout"><span class="gltw-eyebrow">${e(t("GLTW.expedition.dungeonTurns"))}</span><b class="gltw-big gltw-n">${e(pad2(m.turns))}</b><span class="gltw-sub gltw-n">${e(t("GLTW.expedition.elapsed", { minutes: m.minutes }))}</span></div>
  <div class="gltw-hour"><span class="gltw-eyebrow">${e(t("GLTW.expedition.hourTrack"))}</span><div class="gltw-ticks">${hour}</div></div>
</div>
${roll}
<div class="gltw-bar">${btn("advanceTurn", t("GLTW.expedition.advanceTurn"), { icon: "fa-solid fa-forward-step" })}${btn("rollTension", t("GLTW.expedition.rollTension"), { icon: "fa-solid fa-dice-six", cls: "is-amber" })}<span class="gltw-grow"></span>${btn("resetClock", t("GLTW.expedition.resetClock"), { icon: "fa-solid fa-rotate-left", cls: "is-ghost" })}</div>`,
    { meta: tag(t(`GLTW.site.${m.site}`), m.site === "haven" ? "green" : m.site === "dungeon" ? "red" : "amber") },
  );

  const roster = m.pcs.length
    ? `<ul class="gltw-list">${m.pcs
        .map(
          (p) => `<li class="gltw-li gltw-rest-pc"><span class="gltw-li-name">${e(p.name)}</span>${traumaPips(p.trauma, { small: true })}<span class="gltw-hp gltw-n"><b>${e(int(p.hp))}</b>/${e(int(p.ceiling))}<small>${e(int(p.baseMaxHp))}</small></span></li>`,
        )
        .join("")}</ul>`
    : empty(t("GLTW.expedition.noPcs"));
  const rest = section(
    t("GLTW.expedition.restHeader"),
    `<ol class="gltw-steps">${[1, 2, 3, 4].map((n) => `<li><b class="gltw-n">${n}</b><span>${e(t(`GLTW.expedition.step${n}`))}</span></li>`).join("")}</ol>
${roster}
<div class="gltw-subhead"><span>${e(t("GLTW.expedition.campSurgery"))}</span></div>
<div class="gltw-form gltw-form-2">
${field(t("GLTW.expedition.surgeryTarget"), select("rest.target", [["", "—"], ...m.pcs.map((p) => [p.id, p.name])], m.surgeryTarget, m.pcs.length ? "" : " disabled"))}
${field(t("GLTW.expedition.surgeryDegree"), select("rest.degree", SURGERY_DEGREES.map((k) => [k, t(SURGERY_KEYS[k])]), m.surgeryDegree))}
</div>
<div class="gltw-bar">${btn("runCampRest", t("GLTW.expedition.runCampRest"), { icon: "fa-solid fa-campground", disabled: !m.pcs.length })}${btn("runHavenRest", t("GLTW.expedition.runHavenRest"), { icon: "fa-solid fa-house-chimney", cls: "is-ghost", disabled: !m.pcs.length })}</div>`,
  );

  const ladder = section(
    t("GLTW.expedition.worldLadder"),
    `<div class="gltw-table-wrap"><table class="gltw-table gltw-ladder"><thead><tr>
<th>${e(t("GLTW.ladder.rank"))}</th><th class="gltw-r">${e(t("GLTW.ladder.dc"))}</th><th class="gltw-r">${e(t("GLTW.ladder.assurance"))}</th><th class="gltw-r">${e(t("GLTW.ladder.foeAssurance"))}</th><th class="gltw-r">${e(t("GLTW.ladder.earn"))}</th>
</tr></thead><tbody>${m.ladder
      .map(
        (r, i) =>
          `<tr data-rank="${e(r.rank)}"><td><span class="gltw-rank"><span class="gltw-rankbar" style="${fillStyle("fill", (i + 1) / 5)}"></span>${e(t(`GLTW.rank.${r.rank}`))}</span></td><td class="gltw-r"><b class="gltw-n">${e(r.dc)}</b></td><td class="gltw-r gltw-n">${e(r.assurance ?? "—")}</td><td class="gltw-r gltw-n">${e(r.foeAssurance ?? "—")}</td><td class="gltw-r gltw-n">${e(coinText(r.earnGp, t))}</td></tr>`,
      )
      .join("")}</tbody></table></div>`,
  );

  return `<div class="gltw-grid gltw-grid-2"><div class="gltw-col">${clock}</div><div class="gltw-col">${rest}</div></div>${ladder}`;
}

/* ── Tab 4 · Chase Retreat ───────────────────────────────────────────────── */

const CHASE_TONES = Object.freeze({
  inProgress: "info",
  escaped: "green",
  needsCarryNow: "amber",
  forfeitOrLeave: "amber",
  round3Terminal: "red",
  round3Shortfall: "red",
});

function chaseHTML(m, { t }) {
  if (!m) return "";
  const dcField = field(t("GLTW.chase.dcLabel"), numInput("chase.dc", m.dc, { min: 1, max: 60 }), "is-inline");
  if (!m.active) {
    return section(
      t("GLTW.chase.header"),
      `<div class="gltw-chase-idle">${icon("fa-solid fa-person-running")}<p>${e(t("GLTW.chase.empty"))}</p><div class="gltw-bar">${dcField}${btn("chaseStart", t("GLTW.chase.start"), { icon: "fa-solid fa-flag-checkered" })}</div></div>`,
    );
  }
  const rounds = [1, 2, 3].map((n) => `<i class="gltw-round${n < m.round ? " is-past" : n === m.round ? " is-now" : ""}"><b class="gltw-n">${n}</b></i>`).join("");
  const cells = Array.from({ length: Math.max(1, m.need) }, (_, i) => `<span class="gltw-cell${i < m.have ? " is-on" : ""}"></span>`).join("");
  const status = m.status ? alert(t(`GLTW.chase.status.${m.status}`), CHASE_TONES[m.status] ?? "info", m.status === "escaped" ? "fa-solid fa-door-open" : "fa-solid fa-person-running") : "";
  const canAct = m.status === "inProgress" || m.status === "needsCarryNow";
  const rows = m.participants
    .map((p) => {
      const row = ` data-tw-row="${e(p.id)}"`;
      const ready = p.state === "ready";
      const buttons = ready
        ? `${btn("chaseCrit", t("GLTW.chase.critSuccess"), { cls: "is-green", attrs: row, disabled: !canAct })}${btn("chaseSuccess", t("GLTW.chase.success"), { cls: "is-ghost", attrs: row, disabled: !canAct })}${btn("chaseFail", t("GLTW.chase.fail"), { cls: "is-ghost is-bad", attrs: row, disabled: !canAct })}${btn("chaseCarry", t("GLTW.chase.carry"), { cls: "is-ghost", icon: "fa-solid fa-people-carry-box", attrs: row, disabled: !m.hasDowned })}`
        : "";
      const downToggle = p.state === "ready" || p.state === "downed"
        ? iconBtn("chaseDowned", t("GLTW.chase.markDowned"), p.state === "downed" ? "fa-solid fa-heart-pulse" : "fa-solid fa-skull", row)
        : "";
      return `<li class="gltw-runner" data-state="${e(p.state)}"><span class="gltw-li-name">${e(p.name)}</span><span class="gltw-state" data-state="${e(p.state)}">${e(t(`GLTW.chase.${p.state}`))}</span><div class="gltw-bar">${buttons}</div>${downToggle}</li>`;
    })
    .join("");
  const head = `<div class="gltw-chase-head">
<div class="gltw-readout"><span class="gltw-eyebrow">${e(t("GLTW.chase.round", { round: m.round }))}</span><div class="gltw-rounds">${rounds}</div></div>
<div class="gltw-quota"><div class="gltw-quota-top"><span class="gltw-eyebrow">${e(t("GLTW.chase.progress", { have: m.have, need: m.need }))}</span><b class="gltw-n">${e(m.have)}<small>/${e(m.need)}</small></b></div><div class="gltw-cells${m.have >= m.need ? " is-met" : ""}">${cells}</div></div>
${dcField}
</div>`;
  return section(
    t("GLTW.chase.header"),
    `${head}${status}<ul class="gltw-runners">${rows}</ul><div class="gltw-bar gltw-footbar">${btn("chaseNext", t("GLTW.chase.nextRound"), { icon: "fa-solid fa-forward", disabled: m.round >= 3 || m.status === "escaped" })}<span class="gltw-grow"></span>${btn("chaseStart", t("GLTW.chase.restart"), { icon: "fa-solid fa-rotate-left", cls: "is-ghost" })}${btn("chaseEnd", t("GLTW.chase.endChase"), { icon: "fa-solid fa-stop", cls: "is-ghost is-bad" })}</div>`,
    { tone: m.status ? CHASE_TONES[m.status] : "", meta: tag(t("GLTW.chase.dcShort", { dc: m.dc }), "steel") },
  );
}

/* ── Tab 5 · Setup & Undo ────────────────────────────────────────────────── */

function setupHTML(m, { t }) {
  if (!m) return "";
  const pw = m.pwol ?? { ok: false, enabled: false, modifiers: [] };
  const status = pw.ok
    ? `<span class="gltw-status" data-tone="green">${e(t("GLTW.setup.ok"))}</span>`
    : `<span class="gltw-status" data-tone="red">${e(t("GLTW.setup.off"))}</span>`;
  const mods = `<ul class="gltw-mods">${(pw.modifiers ?? [])
    .map(
      (mod) =>
        `<li class="${mod.ok ? "is-ok" : "is-bad"}"><span>${e(t(`GLTW.rank.${mod.rank}`))}</span><b class="gltw-n">${e(finite(mod.value) ? signed(mod.value) : "—")}</b>${mod.ok ? icon("fa-solid fa-check") : `<small class="gltw-n">${e(t("GLTW.setup.modWant", { want: signed(mod.want) }))}</small>`}</li>`,
    )
    .join("")}</ul>`;
  const pwRow = `<div class="gltw-setup-row" data-tone="${pw.ok ? "green" : "red"}"><div><b>${e(t("GLTW.setup.pwlTitle"))}</b><p class="gltw-note">${e(t(pw.ok ? "GLTW.setup.pwlOk" : "GLTW.setup.pwlOff"))}</p></div>${status}${pw.ok ? "" : btn("enablePwl", t("GLTW.setup.enablePwl"), { icon: "fa-solid fa-wrench" })}</div>${mods}`;
  const conflicts = (m.conflicts ?? []).length
    ? m.conflicts.map((c) => alert(`${t("GLTW.setup.conflictWarn", { feature: c.title })}${c.detail ? ` ${c.detail}` : ""}`, "red", "fa-solid fa-code-merge")).join("")
    : `<div class="gltw-okline">${icon("fa-solid fa-check")}<span>${e(t("GLTW.setup.noConflicts"))}</span></div>`;
  const readiness = section(t("GLTW.setup.readinessHeader"), `${pwRow}${conflicts}`, { tone: m.problems ? "red" : "green" });

  const dials = m.dials
    ? section(
        t("GLTW.setup.dialsHeader"),
        `<ul class="gltw-dials">${TOGGLE_KEYS.map(
          (k) => `<li><label class="gltw-check"><input type="checkbox" class="gltw-toggle" data-tw-field="dial" data-tw-key="${e(k)}"${m.dials[k] ? " checked" : ""}><span><b>${e(t(`GLTW.settings.${k}.name`))}</b><small>${e(t(`GLTW.settings.${k}.hint`))}</small></span></label></li>`,
        ).join("")}</ul>`,
      )
    : "";

  const events = (m.events ?? []).length
    ? `<ul class="gltw-events">${m.events
        .map((ev) => {
          const reason = TRAUMA_REASONS.includes(ev.reason) ? tag(t(`GLTW.card.reason.${ev.reason}`), ev.reason === "droppedToZero" || ev.reason === "severeBlow" ? "red" : "amber") : "";
          return `<li class="gltw-event"><span class="gltw-li-name">${e(ev.label ?? ev.eventId)}</span><div class="gltw-event-meta">${ev.when ? `<span class="gltw-when gltw-n">${e(ev.when)}</span>` : ""}<span class="gltw-li-meta gltw-n">${e(t("GLTW.setup.docs", { count: (ev.snapshots ?? []).length }))}</span>${reason}</div>${btn("restoreSnapshot", t("GLTW.setup.undoBtn"), { icon: "fa-solid fa-clock-rotate-left", cls: "is-ghost", attrs: ` data-event-id="${e(ev.eventId)}"` })}</li>`;
        })
        .join("")}</ul>`
    : empty(t("GLTW.setup.noEvents"));
  const undo = section(t("GLTW.setup.undoHeader"), events, { meta: `<span class="gltw-n">${e((m.events ?? []).length)}</span>` });

  return `${readiness}<div class="gltw-grid gltw-grid-2"><div class="gltw-col">${dials}</div><div class="gltw-col">${undo}</div></div>`;
}

/* ═══ Sheet panels ═══════════════════════════════════════════════════════════ */

/** The armor identity's one-line label, with its numbers filled in. */
function armorLabel(m, t) {
  const id = m.identity ?? {};
  return t(`GLTW.armor.${ARMOR_WEIGHTS.includes(m.armorWeight) ? m.armorWeight : "unarmored"}`, {
    bonus: id.initBonus ?? 1,
    buffer: id.critBuffer ?? m.mediumCritBuffer ?? 0,
    res: id.spResistance ?? m.heavySpRes ?? 0,
  });
}

/**
 * PC sheet strip, three short rows (two for a viewer with no button). Model:
 * {actorId, isGM, canEdit, level, hp, trauma, traumaDoomed, effectiveDoomed,
 * baseMaxHp, drainedMaxHp, ceiling, drained, lvt, halfLvt, armorWeight,
 * armorPotency, hasArmorSpec, identity}.
 *
 *   • head: the title, LvT and ½ LvT as reference text, the armor identity;
 *   • readout: Trauma pips (with the GM's −1/+1 beside them: it edits that
 *     reading, and the button row then stays one line on a 490px sheet), the
 *     ceiling as a thin bar, then a tag for each thing that is actually on
 *     (the penalty zone, Drained, Doomed, Trauma-Doomed): none is drawn at 0;
 *   • actions: the owner's buttons, one row of small ones.
 *
 * `isGM` is "a GM who sees the truth" and `canEdit` already leaves the stream
 * login out (panel.mjs `panelPowers`): that login is watched by the players and
 * draws the readout with no button on it.
 */
export function pcPanelHTML(m, { t }) {
  if (!m) return "";
  const base = Math.max(1, Number(m.baseMaxHp) || 1);
  const hp = Math.max(0, Number(m.hp ?? m.currentHp) || 0);
  const ceil = Math.max(0, Number(m.ceiling) || 0);
  const drainedMax = Math.max(0, Number(m.drainedMaxHp ?? base) || 0);
  const trauma = Math.max(0, Math.trunc(Number(m.trauma) || 0));
  const tone = traumaTone(trauma);
  const hpTip = `${t("GLTW.panel.ceiling")} ${int(hp)}/${int(ceil)} · ${t("GLTW.panel.baseMax")} ${int(base)}`;
  const meter = `<div class="gltw-hpbar" style="${fillStyle("hp", hp / base)}; ${fillStyle("ceil", ceil / base)}; ${fillStyle("drain", drainedMax / base)}" role="img" aria-label="${e(`${hp}/${ceil}/${base}`)}"><i class="gltw-hp-fill"></i><i class="gltw-hp-lost"></i><i class="gltw-hp-drain"></i><i class="gltw-hp-ceil"></i></div>`;
  // The base maximum is only news when the ceiling sits under it (it is always in the tooltip).
  const baseNote = ceil < base ? `<small>${e(t("GLTW.panel.baseMax"))} ${e(int(base))}</small>` : "";

  const head = `<div class="gltw-pc-row gltw-pc-head">
<span class="gltw-eyebrow gltw-pc-title">${icon("fa-solid fa-compass")}${e(t("GLTW.panel.title"))}</span>
<span class="gltw-pc-refs gltw-n"><span>${e(t("GLTW.panel.lvt"))} <b>${e(int(m.lvt))}</b></span><span>${e(t("GLTW.panel.halfLvt"))} <b>${e(int(m.halfLvt))}</b></span></span>
<span class="gltw-armor" data-weight="${e(m.armorWeight ?? "unarmored")}">${icon("fa-solid fa-shield")}<span>${e(armorLabel(m, t))}</span>${m.armorPotency ? `<b class="gltw-n">+${e(m.armorPotency)}</b>` : ""}</span>
</div>`;

  const flags = [
    trauma >= 3 ? tag(t("GLTW.panel.penalty"), "ember") : "",
    Number(m.drained) > 0 ? tag(`${t("GLTW.panel.drained")} ${m.drained} · −${int(base - drainedMax)}`, "info") : "",
    Number(m.effectiveDoomed) > 0 ? tag(`${t("GLTW.panel.effDoomed")} ${int(m.effectiveDoomed)}`, "red") : "",
    Number(m.traumaDoomed) > 0 ? tag(`${t("GLTW.panel.td")} ${int(m.traumaDoomed)}`, "red") : "",
  ].join("");
  // Trauma by hand: a −1/+1 pair beside the pips; each button names itself in full.
  const stepAttrs = (key) => ` aria-label="${e(t(key))}"`;
  const gm = m.isGM
    ? `<span class="gltw-split gltw-pc-step">${btn("clearTrauma", "−1", { cls: "is-ghost", disabled: !trauma, title: t("GLTW.panel.clearTrauma"), attrs: stepAttrs("GLTW.panel.clearTrauma") })}${btn("addTrauma", "+1", { cls: "is-ghost is-bad", title: t("GLTW.panel.addTrauma"), attrs: stepAttrs("GLTW.panel.addTrauma") })}</span>`
    : "";
  const readout = `<div class="gltw-pc-row gltw-pc-read">
<span class="gltw-pc-trauma" title="${e(`${t("GLTW.panel.trauma")} ${trauma}/5`)}"><span class="gltw-pc-k">${e(t("GLTW.panel.trauma"))}</span>${traumaPips(trauma, { small: true })}<b class="gltw-n">${e(int(trauma))}<small>/5</small></b>${gm}</span>
<span class="gltw-pc-hp" title="${e(hpTip)}"><span class="gltw-pc-k">${e(t("GLTW.panel.ceiling"))}</span>${meter}<span class="gltw-hp gltw-n"><b>${e(int(hp))}</b>/${e(int(ceil))}${baseNote}</span></span>
${flags}
</div>`;

  const ranks = [1, 2, 3].map((r) => [String(r), t("GLTW.panel.rank", { rank: r })]);
  const own = m.canEdit
    ? `${btn("signalOpening", t("GLTW.panel.signalOpening"), { icon: "fa-solid fa-bullseye" })}<span class="gltw-split">${select("overchannelRank", ranks, String(m.overchannelRank ?? 1), ` aria-label="${e(t("GLTW.panel.overchannel"))}"`)}${btn("overchannel", t("GLTW.panel.overchannel"), { icon: "fa-solid fa-bolt", cls: "is-amber", disabled: trauma >= 5 })}</span>`
    : "";
  const actions = own ? `<div class="gltw-pc-row gltw-pc-actions">${own}</div>` : "";

  return `<section class="gltw-root gltw-panel gltw-pc-panel" data-actor-id="${e(m.actorId)}" data-tone="${tone}">
${head}
${readout}
${actions}
</section>`;
}

/**
 * NPC / Hazard sheet strip. Model: {actorId, isGM, type, level, converted,
 * overrideMode, isTroop, canApex, apex: {enabled, parts, queuedSignature},
 * sigTemplate, sigLink, partPick}.
 */
export function npcPanelHTML(m, { t }) {
  if (!m) return "";
  const converted = !!m.converted;
  const badge = `<span class="gltw-conv" data-state="${converted ? "converted" : "raw"}">${icon(converted ? "fa-solid fa-circle-check" : "fa-regular fa-circle")}<span>${e(t(converted ? "GLTW.panel.converted" : "GLTW.panel.raw"))}</span></span>`;
  const mode = select("overrideMode", OVERRIDE_MODES.map((k) => [k, t(`GLTW.override.${k}`)]), m.overrideMode ?? "auto", ` aria-label="${e(t("GLTW.panel.overrideMode"))}"`);
  const convBtns = converted
    ? btn("revertActor", t("GLTW.panel.revertBtn"), { icon: "fa-solid fa-rotate-left", cls: "is-ghost" })
    : btn("convertActor", t("GLTW.panel.convertBtn"), { icon: "fa-solid fa-wand-magic-sparkles", disabled: m.overrideMode === "manual" });
  /* One row: the title, where the creature stands, the mode, the Apex switch and the one button.
     The sheet already prints the level beside the name, so the strip does not repeat it. */
  const canApex = m.canApex ?? (m.type !== "hazard" && !m.isTroop);
  const apex =
    m.apex && typeof m.apex === "object"
      ? { enabled: !!m.apex.enabled, parts: m.apex.parts ?? [], queuedSignature: m.apex.queuedSignature ?? null }
      : { enabled: !!m.apex, parts: m.parts ?? [], queuedSignature: m.queuedSignature ?? null };
  const toggle = canApex
    ? `<label class="gltw-check gltw-apex-toggle"><input type="checkbox" class="gltw-toggle" data-tw-field="apex"${apex.enabled ? " checked" : ""}><span><b>${e(t("GLTW.panel.apexToggle"))}</b></span></label>`
    : "";
  const head = `<div class="gltw-npc-row"><span class="gltw-eyebrow gltw-npc-title">${icon("fa-solid fa-compass")}${e(t("GLTW.panel.title"))}</span>${badge}${m.isTroop ? tag(t("GLTW.encounter.troopTag"), "info") : ""}<label class="gltw-npc-mode" data-tooltip="${e(t("GLTW.panel.overrideMode"))}">${mode}</label>${toggle}<span class="gltw-grow"></span>${convBtns}</div>`;

  if (!canApex) {
    return `<section class="gltw-root gltw-panel gltw-npc-panel" data-actor-id="${e(m.actorId)}" data-tone="${converted ? "green" : "steel"}">${head}</section>`;
  }
  const q = apex.queuedSignature;
  const parts = apex.parts ?? [];
  const sig = !apex.enabled
    ? ""
    : q
      ? `<div class="gltw-queued-slab">${icon("fa-solid fa-hourglass-half")}<div><span class="gltw-eyebrow">${e(t("GLTW.panel.apexReady"))}</span><b>${e(t(`GLTW.signature.${q.templateId}`))}</b><small class="gltw-n">${e(q.area ?? "")} · ${e(q.formula ?? "")}</small></div>${btn("cancelSignature", t("GLTW.encounter.cancelSignature"), { cls: "is-ghost is-bad" })}</div>`
      : `<div class="gltw-bar">${select("sigTemplate", sigOptions(t), m.sigTemplate ?? "breath", ` aria-label="${e(t("GLTW.panel.signature"))}"`)}${parts.length ? select("sigLink", [["", t("GLTW.panel.noLink")], ...parts.map((p) => [p.uid, t(`GLTW.part.${p.id}`)])], m.sigLink ?? "", ` aria-label="${e(t("GLTW.panel.linkPart"))}"`) : ""}${btn("telegraphSignature", t("GLTW.encounter.telegraphBtn"), { icon: "fa-solid fa-triangle-exclamation", cls: "is-amber" })}</div>`;

  const partRows = parts
    .map((p) => {
      const uid = ` data-tw-row="${e(p.uid)}"`;
      const taken = Math.max(0, Number(p.damageTaken) || 0);
      const thr = Math.max(1, Number(p.threshold) || 1);
      const effect = t(`GLTW.partEffect.${p.id}`, { resDrop: p.carapaceResDrop ?? 0 });
      const ctrl = p.broken
        ? `<span class="gltw-stamp">${e(t("GLTW.panel.broken"))}</span>`
        : `<span class="gltw-split">${numInput("partDamage", "", { min: 1, attrs: `${uid} placeholder="0" aria-label="${e(t("GLTW.panel.damagePart"))}"`, cls: "is-short" })}${btn("damagePart", t("GLTW.panel.damagePart"), { cls: "is-ghost is-bad", attrs: uid })}</span>`;
      return `<li class="gltw-part${p.broken ? " is-broken" : ""}" data-part="${e(p.id)}">
<div class="gltw-part-id">${icon(PART_TEMPLATES[p.id]?.icon ?? "fa-solid fa-gem")}<span class="gltw-li-name">${e(t(`GLTW.part.${p.id}`))}</span><span class="gltw-hp gltw-n"><b>${e(int(taken))}</b>/${e(int(thr))}</span></div>
<div class="gltw-partbar" style="${fillStyle("fill", taken / thr)}"><i></i></div>
<div class="gltw-part-foot"><span class="gltw-effect">${icon(p.broken ? "fa-solid fa-link-slash" : "fa-solid fa-link")}${e(effect)}</span>${ctrl}${iconBtn("removePart", t("GLTW.panel.removePart"), "fa-solid fa-xmark", uid)}</div>
</li>`;
    })
    .join("");
  const adder =
    parts.length < 2
      ? `<div class="gltw-bar">${select("partPick", Object.keys(PART_TEMPLATES).map((k) => [k, t(`GLTW.part.${k}`)]), m.partPick ?? "mobility", ` aria-label="${e(t("GLTW.panel.addPart"))}"`)}${btn("addPart", t("GLTW.panel.addPart"), { icon: "fa-solid fa-plus", cls: "is-ghost" })}</div>`
      : "";
  const partsBlock = `<div class="gltw-subhead"><span>${e(t("GLTW.panel.parts"))}</span><span class="gltw-n">${e(parts.length)}/2</span></div>${parts.length ? `<ul class="gltw-parts">${partRows}</ul>` : empty(t("GLTW.panel.noParts"))}${adder}`;

  return `<section class="gltw-root gltw-panel gltw-npc-panel${apex.enabled ? " is-apex" : ""}" data-actor-id="${e(m.actorId)}" data-tone="${apex.enabled ? "amber" : converted ? "green" : "steel"}">${head}${apex.enabled ? `<div class="gltw-apex-block">${sig}${partsBlock}</div>` : ""}</section>`;
}

/* ═══ Combat tracker strip ═══════════════════════════════════════════════════ */

/** Model: `combatThreatModel()` in combat.mjs (rateEncounter + soloActive, apexCount, hasQueuedSignature). */
export function trackerStripHTML(m, { t }) {
  if (!m) return "";
  const band = BAND_KEYS.includes(m.band) ? m.band : "trivial";
  const badges = [
    m.soloActive ? tag(t("GLTW.encounter.soloTag"), "ember") : "",
    m.apexCount ? tag(`${t("GLTW.encounter.apexTag")}${m.apexCount > 1 ? ` · ${m.apexCount}` : ""}`, "amber") : "",
    m.hasQueuedSignature ? `<span class="gltw-tag gltw-beacon" data-tone="red">${e(t("GLTW.panel.apexReady"))}</span>` : "",
  ].join("");
  return `<div class="gltw-root gltw-strip" data-band="${band}">
<button type="button" class="gltw-strip-btn" data-tw-action="openEncounter" title="${e(t("GLTW.encounter.openCockpit"))}">
<span class="gltw-strip-top">${icon("fa-solid fa-scale-unbalanced")}<b class="gltw-strip-pct gltw-n" title="${e(t("GLTW.encounter.ratio"))}">${e(pctText(m.pct))}</b>${bandPill(band, t)}<span class="gltw-grow"></span><span class="gltw-strip-pr gltw-n"><b>${e(int(m.enemyPr))}</b>/${e(int(m.previewPartyPr))} ${e(t("GLTW.encounter.pr"))}</span></span>
${threatScale(band, m.pct, t, { labels: false })}
${badges ? `<span class="gltw-tags">${badges}</span>` : ""}
</button></div>`;
}

/* ═══ Chat cards ═════════════════════════════════════════════════════════════ */

const line = (text) => `<p class="gltw-card-line">${e(text)}</p>`;
const small = (text) => `<p class="gltw-card-small">${e(text)}</p>`;
const sig = (m, t) => t(`GLTW.signature.${SIGNATURE_TEMPLATES[m?.templateId] ? m.templateId : "breath"}`);

function cardBody(kind, m, t) {
  switch (kind) {
    case "trauma": {
      const reason = t(`GLTW.card.reason.${TRAUMA_REASONS.includes(m.reason) ? m.reason : "exposure"}`);
      const undo = m.eventId
        ? `<div class="gltw-card-actions">${btn("undoSnapshot", t("GLTW.card.undoBtn"), { icon: "fa-solid fa-clock-rotate-left", cls: "is-ghost", attrs: ` data-event-id="${e(m.eventId)}"` })}</div>`
        : "";
      return `<div class="gltw-card-hero"><span class="gltw-card-name">${e(m.name)}</span>${tag(reason, "red")}</div>
<div class="gltw-card-meter">${traumaPips(m.trauma)}<b class="gltw-n">${e(t("GLTW.card.traumaCount", { trauma: m.trauma ?? 0 }))}</b><span class="gltw-chip gltw-n">${e(t("GLTW.card.ceilingChip", { ceiling: m.ceiling ?? "—" }))}</span></div>
${m.overflow ? `<p class="gltw-card-line is-bad">${e(t("GLTW.card.traumaOverflow", { name: m.name, reason, doomed: m.effectiveDoomed ?? 0 }))}</p>` : line(t("GLTW.card.traumaBody", { name: m.name, reason, trauma: m.trauma ?? 0, ceiling: m.ceiling ?? "—" }))}
${Number(m.trauma) >= 3 ? small(t("GLTW.panel.penalty")) : ""}${undo}`;
    }
    case "rest": {
      const rows = (m.rows ?? [])
        .map(
          (r) => `<li class="gltw-card-row"><span class="gltw-card-who">${e(r.name)}</span>${traumaPips(r.trauma, { small: true })}<span class="gltw-hp gltw-n"><b>${e(int(r.hp))}</b>/${e(int(r.ceiling))}</span>${Number(r.drained) > 0 ? `<small class="gltw-n">${e(t("GLTW.panel.drained"))} ${e(r.drained)}</small>` : ""}</li>`,
        )
        .join("");
      return `<ul class="gltw-card-rows">${rows}</ul>`;
    }
    case "partBroken": {
      const part = t(`GLTW.part.${PART_TEMPLATES[m.partId] ? m.partId : "mobility"}`);
      return `<div class="gltw-card-hero"><span class="gltw-card-name">${e(part)}</span><span class="gltw-stamp">${e(t("GLTW.panel.broken"))}</span></div>
${line(t("GLTW.card.partBrokenBody", { boss: m.boss, part }))}
<p class="gltw-card-effect">${icon("fa-solid fa-link-slash")}<span>${e(t(`GLTW.partEffect.${PART_TEMPLATES[m.partId] ? m.partId : "mobility"}`, { resDrop: m.resDrop ?? 0 }))}</span></p>`;
    }
    case "telegraph": {
      const cancel = m.bossUuid
        ? `<div class="gltw-card-actions">${btn("cancelSignature", t("GLTW.encounter.cancelSignature"), { icon: "fa-solid fa-ban", cls: "is-ghost", attrs: ` data-boss-uuid="${e(m.bossUuid)}"` })}</div>`
        : "";
      return `<div class="gltw-card-hero"><span class="gltw-card-name">${e(sig(m, t))}</span><span class="gltw-chip">${e(m.area ?? "")}</span></div>
${m.formula ? `<div class="gltw-card-formula gltw-n"><span>${e(t("GLTW.card.formula"))}</span><b>${e(m.formula)}</b></div>` : ""}
${line(t("GLTW.card.telegraphBody", { boss: m.boss, signature: sig(m, t), area: m.area ?? "" }))}
<p class="gltw-card-countdown">${icon("fa-solid fa-hourglass-half")}<span>${e(t("GLTW.card.resolvesNext"))}</span></p>${cancel}`;
    }
    case "telegraphResolve":
      return `<div class="gltw-card-hero"><span class="gltw-card-name">${e(sig(m, t))}</span><span class="gltw-chip">${e(m.area ?? "")}</span></div>
${m.formula ? `<div class="gltw-card-formula gltw-n"><span>${e(t("GLTW.card.formula"))}</span><b>${e(m.formula)}</b></div>` : ""}
${line(t("GLTW.card.telegraphResolveBody", { boss: m.boss, signature: sig(m, t), area: m.area ?? "", formula: m.formula ?? "" }))}`;
    case "telegraphCancel":
      return `<div class="gltw-card-hero"><span class="gltw-card-name is-struck">${e(sig(m, t))}</span>${tag(String(m.reason ?? ""), "steel")}</div>
${line(t("GLTW.card.telegraphCancelBody", { boss: m.boss, signature: sig(m, t), reason: m.reason ?? "" }))}`;
    case "morale":
      return `<div class="gltw-card-dc"><span>${e(t("GLTW.card.dcLabel"))}</span><b class="gltw-n">${e(m.dc ?? "—")}</b><small>${e(t("GLTW.card.willSave"))}</small></div>
${line(t("GLTW.card.moraleBody", { dc: m.dc ?? "—" }))}`;
    case "xp": {
      const tier = XP_TIERS.includes(m.tier) ? m.tier : "major";
      const base = m.base ?? XP_BASE[tier];
      const rows = (m.rows ?? [])
        .map((r) => `<li class="gltw-card-row"><span class="gltw-card-who">${e(r.name)}</span><b class="gltw-n">+${e(int(r.xp))}</b>${Number(r.xp) > base ? `<small>${e(t("GLTW.card.catchUp"))}</small>` : ""}</li>`)
        .join("");
      return `<div class="gltw-card-dc"><span>${e(t(`GLTW.xp.${tier}`))}</span><b class="gltw-n">${e(base)}</b><small>XP</small></div>
${line(t("GLTW.card.xpBody", { tier: t(`GLTW.xp.${tier}`), base }))}${rows ? `<ul class="gltw-card-rows">${rows}</ul>` : ""}`;
    }
    case "signalOpening":
      return `<div class="gltw-card-hero"><span class="gltw-card-name">${e(m.name)}</span><span class="gltw-chip gltw-n">DC 14</span></div>
${line(t("GLTW.card.signalBody", { name: m.name }))}${m.inline ? `<p class="gltw-card-check">${e(m.inline)}</p>` : ""}`;
    case "undo": {
      const later = (m.downstream ?? []).map((d) => `<li>${e(d.label ?? d.eventId)}</li>`).join("");
      return `${line(t("GLTW.card.undoBody", { label: m.label ?? "" }))}${later ? `${small(t("GLTW.card.downstream"))}<ul class="gltw-card-list">${later}</ul>` : ""}`;
    }
    case "soloCap":
      return `<div class="gltw-card-hero"><span class="gltw-card-name">${e(m.name)}</span>${tag(String(m.condition ?? ""), "steel")}</div>
${line(t("GLTW.card.soloCapBody", { name: m.name, condition: m.condition ?? "" }))}`;
    default:
      return "";
  }
}

export function cardHTML(kind, model, { t }) {
  const meta = CARDS[kind];
  if (!meta) return "";
  const m = model ?? {};
  const title =
    kind === "rest" ? t(meta.title, { site: t(`GLTW.card.restSite.${REST_SITES.includes(m.site) ? m.site : "camp"}`) }) : t(meta.title);
  return `<div class="gltw-root gltw-card" data-card="${kind}" data-tone="${meta.tone}"><header class="gltw-card-head">${icon(meta.icon)}<span>${e(title)}</span></header><div class="gltw-card-body">${cardBody(kind, m, t)}</div></div>`;
}
