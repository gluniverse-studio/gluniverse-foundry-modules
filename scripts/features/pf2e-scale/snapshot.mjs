/**
 * Creature Scale — the ONLY reader of a PF2e actor (8.7.2).
 *
 * Returns plain data, so the pure modules and the check never see a document.
 * Numbers are the creature's PRINTED values plus its Elite/Weak step, never
 * the prepared totals: a frightened creature must not drop a band.
 *
 *   AC, Perception, saves, skills, strike and spell bonuses: `_source` + 2a
 *   Hit Points: `_source` max + PF2e's own HP step (Trueworld's step on a
 *     converted creature, the one Trueworld puts PF2e's step on at prepare time)
 *   Strike damage: PF2e's own `damage({ getFormula: true })`, averaged; the
 *     stored rolls when that cannot be read
 *   Attributes, resistances, weaknesses: `_source`, unadjusted
 *
 * The level is `actor.level`: PF2e's prepared level, Elite/Weak included.
 */

import { FLAGS as TW_FLAGS, readFlag as twFlag } from "../trueworld/constants.mjs";
import { twHpStep } from "../trueworld/rules.mjs";
import { FLAGS as LVG_FLAGS, readFlag as lvgFlag } from "../level-ground/constants.mjs";
import { ABILITIES, SAVES, hpStep } from "./const.mjs";
import { formulaAverage, formulaText, storedAverage } from "./damage.mjs";

const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : (Number.isFinite(Number(x)) && x !== null && x !== "" ? Number(x) : null));
const list = (x) => (Array.isArray(x) ? x : x ? [...x] : []);
const loc = (k) => (typeof k === "string" && k ? game.i18n.localize(k) : "");

const sluggify = (s) => {
  try { return game.pf2e.system.sluggify(s); } catch { return String(s ?? "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
};

/** Is the actor a boss, by either rule set that makes one? Fails closed. */
async function bossOf(actor) {
  try {
    if (twFlag(actor.flags, TW_FLAGS.apex)?.enabled) return true;
  } catch { /* no Trueworld record */ }
  try {
    const { isBoss } = await import("../pf2e-variant-rules/boss/profile.mjs");
    return !!isBoss(actor);
  } catch { return false; }
}

/**
 * The Elite/Weak Hit Point step the sheet shows: the step's own modifier on the
 * prepared Hit Points (PF2e's, or Trueworld's on a converted creature while
 * Trueworld is on). Worked out the same way when it cannot be read.
 */
function hpStepOf(actor, adjustment, twState, baseLevel) {
  if (adjustment !== "elite" && adjustment !== "weak") return 0;
  const label = loc(adjustment === "elite" ? "PF2E.NPC.Adjustment.EliteLabel" : "PF2E.NPC.Adjustment.WeakLabel");
  const shown = list(actor.system?.attributes?.hp?.modifiers).find((m) => m?.label === label && m?.enabled !== false);
  if (shown && num(shown.modifier) != null) return num(shown.modifier);
  const raw = num(twState?.rawBackup?.hp?.max);
  return twState && raw ? twHpStep(raw, baseLevel, adjustment) : hpStep(baseLevel, adjustment);
}

/** The average of one Strike's damage, by PF2e's own formula where it can be read. */
async function damageOf(actor, item, action, a) {
  let formula = "";
  if (action?.damage) {
    try { formula = String((await action.damage({ getFormula: true, target: { document: null } })) ?? ""); } catch { formula = ""; }
  }
  const avg = formula ? formulaAverage(formula) : null;
  if (avg != null && avg > 0) return { average: avg, formula: formulaText(formula) };
  const rolls = item?._source?.system?.damageRolls ?? item?.system?.damageRolls ?? {};
  const stored = storedAverage(rolls, a);
  const text = Object.values(rolls).map((r) => r?.damage).filter(Boolean).join(" + ");
  return stored != null ? { average: stored, formula: text } : { average: null, formula: "" };
}

const iwrList = (xs, config) => list(xs).map((x) => ({
  type: String(x?.type ?? ""),
  label: loc(config?.[x?.type]) || String(x?.type ?? "").replace(/-/g, " "),
  value: num(x?.value),
})).filter((x) => x.type);

/**
 * @param {Actor} actor  a PF2e NPC
 * @returns {Promise<object|null>}
 */
export async function snapshotOf(actor) {
  if (!actor || actor.type !== "npc") return null;
  const src = actor._source?.system ?? {};
  const adjustment = actor.system?.attributes?.adjustment ?? null;
  const a = adjustment === "elite" ? 1 : adjustment === "weak" ? -1 : 0;
  const d20 = (x) => (num(x) == null ? null : num(x) + 2 * a);
  const baseLevel = num(src.details?.level?.value) ?? 0;
  const twState = twFlag(actor.flags, TW_FLAGS.state) ?? null;
  const tw = twState?.sourceState ?? null;
  const stripped = !!lvgFlag(actor.flags, LVG_FLAGS.strip);
  const cfg = CONFIG.PF2E ?? {};

  const skills = [];
  for (const [slug, s] of Object.entries(src.skills ?? {})) {
    const base = num(s?.base);
    if (base == null || base === 0) continue;
    const label = actor.skills?.[slug]?.label || loc(cfg.skills?.[slug]?.label) || slug;
    skills.push({ slug, label, value: base + 2 * a });
  }
  for (const item of list(actor.itemTypes?.lore)) {
    const v = num(item._source?.system?.mod?.value);
    if (v == null) continue;
    skills.push({ slug: sluggify(item.name), label: item.name, value: v + 2 * a, lore: true });
  }

  const actions = list(actor.system?.actions);
  const strikes = [];
  // A Strike PF2e builds from held gear (a torch, a shield) is a synthetic
  // melee item that lives only on its action, never in `itemTypes.melee`.
  /* a copy: itemTypes is Foundry's own cached array, shared with every other reader */
  const melee = [...list(actor.itemTypes?.melee)];
  for (const s of actions) {
    if (s?.item?.type === "melee" && !melee.some((i) => i.id === s.item.id)) melee.push(s.item);
  }
  for (const item of melee) {
    const action = actions.find((s) => s?.item?.id === item.id) ?? null;
    const traits = list(item.system?.traits?.value);
    const dmg = await damageOf(actor, item, action, a);
    strikes.push({
      id: item.id, name: item.name,
      index: action ? actions.indexOf(action) : null,
      ranged: !!(item.isRanged ?? traits.some((t) => String(t).startsWith("range"))),
      agile: traits.includes("agile"),
      attack: d20(item._source?.system?.bonus?.value ?? item.system?.bonus?.value),
      average: dmg.average, formula: dmg.formula,
    });
  }

  const spells = [];
  for (const entry of list(actor.itemTypes?.spellcastingEntry)) {
    const sd = entry._source?.system?.spelldc ?? {};
    if (!num(sd.dc)) continue;
    spells.push({ id: entry.id, name: entry.name, dc: d20(sd.dc), attack: num(sd.value) ? d20(sd.value) : null });
  }

  const attrs = src.attributes ?? {};
  const speeds = actor.system?.movement?.speeds ?? {};
  return {
    type: "npc", uuid: actor.uuid, name: actor.name,
    level: num(actor.level) ?? baseLevel, baseLevel, adjustment: a ? adjustment : null,
    tw, stripped,
    flatten: !!game.modules?.get?.("pf2e-flatten")?.active,
    ac: d20(attrs.ac?.value),
    hp: num(attrs.hp?.max) == null ? null : num(attrs.hp.max) + hpStepOf(actor, adjustment, tw === "converted" ? twState : null, baseLevel),
    perception: d20(src.perception?.mod),
    saves: Object.fromEntries(SAVES.map((s) => [s, d20(src.saves?.[s]?.value)])),
    abilities: Object.fromEntries(ABILITIES.map((k) => [k, num(src.abilities?.[k]?.mod)])),
    skills, strikes, spells,
    resistances: iwrList(attrs.resistances, cfg.resistanceTypes),
    weaknesses: iwrList(attrs.weaknesses, cfg.weaknessTypes),
    immunities: list(attrs.immunities).map((x) => String(x?.type ?? x)),
    traits: list(src.traits?.value).map(String),
    speeds: { land: num(speeds.land?.value) ?? num(attrs.speed?.value) ?? 0, fly: num(speeds.fly?.value) ?? 0 },
    remaster: actor.system?.details?.publication?.remaster !== false,
    boss: await bossOf(actor),
    hasReaction: list(actor.itemTypes?.action).some((i) => i.system?.actionType?.value === "reaction"),
  };
}
