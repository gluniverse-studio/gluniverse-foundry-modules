/**
 * Trueworld PF2e v2.0 — the strips on actor sheets.
 *
 *   • a character sheet gets the Trauma / Recoverable Ceiling / LvT / Armor
 *     Weight Identity strip (`pcPanelHTML`), for its owners and the GM;
 *   • an NPC or Hazard sheet gets the conversion badge, override mode, Apex
 *     toggle, Signature queue and Breakable Parts (`npcPanelHTML`), GM only.
 *
 * "GM" here is `seesTruth()`, never `isGM`: the stream login holds GM rights
 * and the players watch it. It is drawn the PC strip as a readout with no
 * button on it, and no NPC strip at all; `panelPowers` is the one answer and
 * `act`/`change` ask it again, so a stale button does nothing either.
 *
 * pf2e's actor sheets are AppV1, so the render hook hands over jQuery; an AppV2
 * sheet hands over an element. Both are handled. The strip is prepended to the
 * sheet's main tab and wired by delegation on its own root; the sheet
 * re-renders on every actor update, which redraws it. Pickers that do not
 * change the actor (overchannel rank, signature template, part template) live
 * in a per-actor session map so a redraw keeps them.
 */

import { warn } from "../../core/const.mjs";
import { isStreamLogin, seesTruth } from "../../core/gm-authority.mjs";
import { PART_TEMPLATES, SIGNATURE_TEMPLATES } from "./constants.mjs";
import {
  PREP,
  actorLevel,
  addBossPart,
  adjustTrauma,
  applyOverchannel,
  convertActor,
  damageBossPart,
  derivePcPrep,
  isConverted,
  isTroopActor,
  overrideModeOf,
  readApex,
  removeBossPart,
  revertActor,
  setOverrideMode,
  toggleApex,
} from "./actors.mjs";
import { cancelSignature, telegraphSignature } from "./combat.mjs";
import { postSignalOpeningCard } from "./chat.mjs";
import { npcPanelHTML, pcPanelHTML } from "./view.mjs";

const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

let _active = () => false;

/** Per-actor pickers that are not actor data. */
const PICKS = new Map();
const picks = (actor) => {
  if (!PICKS.has(actor.id)) PICKS.set(actor.id, { overchannelRank: 1, sigTemplate: "breath", sigLink: "", partPick: "mobility" });
  return PICKS.get(actor.id);
};

/** Signal Opening is an Aid on the §2 World Ladder: the inline check says so. */
const SIGNAL_INLINE = "@Check[perception|dc:14|name:Signal Opening|options:trueworld:world-ladder,action:signal-opening]";

/* ── Models ──────────────────────────────────────────────────────────────── */

/**
 * What this user may do on this actor's strip. `isGM`: a GM who sees the
 * truth (Trauma by hand, every NPC control). `canEdit`: an owner's own
 * actions (Signal Opening, Overchannel), never the stream login's, which owns
 * every actor only through its GM rights.
 */
export function panelPowers(actor, user = game.user) {
  // `isOwner` is worked out for this client; ask for the user that was named.
  const owner = actor?.testUserPermission?.(user, "OWNER") ?? actor?.isOwner;
  return { isGM: seesTruth(user), canEdit: !isStreamLogin(user) && !!owner };
}

export function pcPanelModel(actor) {
  const prep = PREP.get(actor) ?? derivePcPrep(actor);
  const p = picks(actor);
  const { isGM, canEdit } = panelPowers(actor);
  return {
    actorId: actor.id,
    isGM,
    canEdit,
    level: prep.level,
    hp: Math.max(0, Number(actor.system?.attributes?.hp?.value) || 0),
    trauma: prep.trauma,
    traumaDoomed: prep.traumaDoomed,
    effectiveDoomed: prep.effectiveDoomed,
    baseMaxHp: prep.baseMaxHp,
    drainedMaxHp: prep.drainedMaxHp,
    ceiling: prep.ceiling,
    drained: prep.drained,
    lvt: prep.lvt,
    halfLvt: prep.halfLvt,
    armorWeight: prep.armorWeight,
    armorPotency: prep.armorPotency,
    hasArmorSpec: prep.hasArmorSpec,
    identity: prep.identity,
    overchannelRank: p.overchannelRank,
  };
}

export function npcPanelModel(actor) {
  const p = picks(actor);
  const apex = readApex(actor);
  const troop = isTroopActor(actor);
  return {
    actorId: actor.id,
    isGM: seesTruth(),
    type: actor.type,
    level: actorLevel(actor),
    converted: isConverted(actor),
    overrideMode: overrideModeOf(actor),
    isTroop: troop,
    canApex: actor.type === "npc" && !troop,
    apex,
    sigTemplate: p.sigTemplate,
    sigLink: apex.parts.some((x) => x.uid === p.sigLink) ? p.sigLink : "",
    partPick: p.partPick,
  };
}

/* ── Injection ───────────────────────────────────────────────────────────── */

const SLOTS = {
  character: ['.tab[data-tab="character"]', '.tab[data-tab="main"]', ".sheet-body", "section.window-content form", "form"],
  npc: ['.tab[data-tab="main"]', '.tab[data-tab="character"]', ".sheet-body", "section.window-content form", "form"],
};

function inject(app, html) {
  try {
    if (!_active()) return;
    const actor = app?.actor ?? app?.document;
    if (!actor) return;
    const isPc = actor.type === "character";
    const isNpc = actor.type === "npc" || actor.type === "hazard";
    if (!isPc && !isNpc) return;
    if (isNpc && !seesTruth()) return;
    const root = html instanceof HTMLElement ? html : html?.[0] ?? app.element?.[0] ?? app.element;
    if (!root?.querySelector) return;
    root.querySelectorAll(".gltw-panel").forEach((n) => n.remove());
    const markup = isPc ? pcPanelHTML(pcPanelModel(actor), { t }) : npcPanelHTML(npcPanelModel(actor), { t });
    if (!markup) return;
    const slot = SLOTS[isPc ? "character" : "npc"].map((s) => root.querySelector(s)).find(Boolean);
    if (!slot) return;
    slot.insertAdjacentHTML("afterbegin", markup);
    const panel = slot.querySelector(":scope > .gltw-panel");
    if (panel) wire(panel, actor);
  } catch (error) {
    warn("trueworld | could not draw the sheet panel", error);
  }
}

function wire(panel, actor) {
  panel.addEventListener("click", async (event) => {
    const btn = event.target.closest?.("[data-tw-action]");
    if (!btn || btn.disabled || !panel.contains(btn)) return;
    event.preventDefault();
    event.stopPropagation();
    btn.disabled = true;
    try {
      await act(actor, btn.dataset.twAction, btn, panel);
    } catch (error) {
      warn(`trueworld | panel action ${btn.dataset.twAction} failed`, error);
    } finally {
      if (btn.isConnected) btn.disabled = false;
    }
  });
  panel.addEventListener("change", async (event) => {
    const field = event.target?.dataset?.twField;
    if (!field) return;
    event.stopPropagation();
    try {
      await change(actor, field, event.target);
    } catch (error) {
      warn(`trueworld | panel field ${field} failed`, error);
    }
  });
  // A number typed into a part's damage box submits on Enter without submitting the sheet.
  panel.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.target?.dataset?.twField !== "partDamage") return;
    event.preventDefault();
    event.stopPropagation();
    const uid = event.target.dataset.twRow;
    panel.querySelector(`[data-tw-action="damagePart"][data-tw-row="${CSS.escape(uid)}"]`)?.click();
  });
}

/** A press on the strip. Exported for tools/trueworld-check.mjs, which drives it as the stream login. */
export async function act(actor, action, btn, panel) {
  const { isGM, canEdit } = panelPowers(actor);
  const p = picks(actor);
  const row = btn.dataset.twRow;
  switch (action) {
    /* PC */
    case "signalOpening":
      return canEdit ? postSignalOpeningCard({ name: actor.name, inline: SIGNAL_INLINE }) : null;
    case "overchannel":
      return canEdit ? applyOverchannel(actor, p.overchannelRank) : null;
    case "addTrauma":
      return isGM ? adjustTrauma(actor, 1, { reason: "exposure" }) : null;
    case "clearTrauma":
      return isGM ? adjustTrauma(actor, -1) : null;

    /* NPC / Hazard (GM only: the panel is never drawn for anyone else) */
    case "convertActor":
      return isGM ? convertActor(actor) : null;
    case "revertActor":
      return isGM ? revertActor(actor) : null;
    case "addPart":
      return isGM ? addBossPart(actor, PART_TEMPLATES[p.partPick] ? p.partPick : "mobility") : null;
    case "removePart":
      return isGM && row ? removeBossPart(actor, row) : null;
    case "damagePart": {
      if (!isGM || !row) return null;
      const input = panel.querySelector(`[data-tw-field="partDamage"][data-tw-row="${CSS.escape(row)}"]`);
      const amount = Math.trunc(Number(input?.value) || 0);
      return amount > 0 ? damageBossPart(actor, row, amount) : null;
    }
    case "telegraphSignature":
      return isGM ? telegraphSignature(actor, p.sigTemplate, { linkedPartUid: p.sigLink || null }) : null;
    case "cancelSignature":
      return isGM ? cancelSignature(actor, "GM Cancelled") : null;
    default:
      return null;
  }
}

async function change(actor, field, el) {
  const p = picks(actor);
  switch (field) {
    case "overchannelRank":
      p.overchannelRank = Math.max(1, Math.min(3, Math.trunc(Number(el.value) || 1)));
      return null;
    case "sigTemplate":
      p.sigTemplate = SIGNATURE_TEMPLATES[el.value] ? el.value : "breath";
      return null;
    case "sigLink":
      p.sigLink = String(el.value ?? "");
      return null;
    case "partPick":
      p.partPick = PART_TEMPLATES[el.value] ? el.value : "mobility";
      return null;
    case "partDamage":
      return null;
    case "overrideMode":
      return seesTruth() ? setOverrideMode(actor, el.value) : null;
    case "apex":
      return seesTruth() ? toggleApex(actor, !!el.checked) : null;
    default:
      return null;
  }
}

/** Install the sheet hooks. Called from the feature's onInit only. */
export function installPanel({ active } = {}) {
  _active = typeof active === "function" ? active : () => false;
  Hooks.on("renderActorSheet", inject);
  Hooks.on("renderActorSheetV2", inject);
}
