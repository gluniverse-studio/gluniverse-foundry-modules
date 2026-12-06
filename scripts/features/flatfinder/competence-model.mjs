/**
 * Competence checks — which message is one, and its band. Pure: no `game`, no DOM.
 *
 * A PF2e skill check under Proficiency without Level maps straight onto
 * Flatfinder's Competence Check table, so the band is read off the roll PF2e
 * stored: its total, the d20 it kept, and whether it was a Lore check. The
 * band itself is rules.mjs `competence()`.
 *
 * Two surfaces draw it and both read it here. With Chat Cards off the badge
 * (competence.js) is bolted onto PF2e's card; with Chat Cards on, its reader
 * (chat-cards/read.mjs) puts `competenceModel()` in the card model, for the
 * viewers it shows the total to and nobody else, and the card draws it as a
 * section (view.mjs `competenceSectionHTML`).
 */

import { competence } from "./rules.mjs";

/** The badge setting's values that draw anything. */
export const COMPETENCE_MODES = Object.freeze(["skills", "all"]);

/**
 * The natural d20 a check landed on: the kept result of the first d20 term
 * (fortune and misfortune roll 2d20 and keep one), or null.
 */
export function naturalD20(roll) {
  const die = roll?.dice?.find((d) => d.faces === 20);
  if (!die) return null;
  const active = die.results?.find((r) => r.active) ?? die.results?.[0];
  const face = active?.result ?? die.total;
  return typeof face === "number" ? face : null;
}

/** True when the check's domains identify it as a Lore skill. */
export function isLoreCheck(context) {
  const domains = context?.domains ?? [];
  return domains.some((d) => typeof d === "string" && d.endsWith("-lore"));
}

/** Whether a check of this PF2e context type is a competence check under this badge mode. */
export function competenceApplies(type, mode) {
  if (!COMPETENCE_MODES.includes(mode)) return false;
  return type === "skill-check" || (mode === "all" && type === "perception-check");
}

/**
 * The band of a check PF2e stored, or null when it is not a competence check.
 * `total` and `natural` are the roll's own (the natural is the d20 it kept).
 */
export function competenceOf({ context, total, natural = null }, mode) {
  const type = context?.type;
  if (!competenceApplies(type, mode)) return null;
  if (typeof total !== "number" || !Number.isFinite(total)) return null;
  return competence({ total, natural, lore: type === "skill-check" && isLoreCheck(context) });
}

/**
 * The band as a card model carries it: plain data, no total in it.
 * `naturalShown` is whether this viewer may read the d20: without it a natural's
 * chip is left off (the band itself is the result, and stays what it is).
 */
export function competenceModel(result, { naturalShown = true } = {}) {
  if (!result?.band) return null;
  return {
    key: result.band.key,
    label: result.band.label,
    index: result.index,
    shifts: result.shifts.filter((s) => s === "lore" || naturalShown),
  };
}
