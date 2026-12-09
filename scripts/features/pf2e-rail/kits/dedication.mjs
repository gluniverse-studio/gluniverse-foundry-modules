/**
 * PF2e HUD — dedication tabs: the seam for an archetype's
 * own mechanic on the rail, beside the class kit, never merged into it.
 *
 * A class kit is the one mechanic a character's CLASS plays every turn (the
 * vitals' top edge, kits/read.mjs). A dedication is a second, smaller one a
 * character took on (Reaper's necromancer thralls), so it gets its own tab,
 * stacked on the kit's gauge at the vitals' left edge, with a drawer for its
 * presses (kits/dedication-view.mjs DEDTABS, DEDPANEL). Several may stand at
 * once, in `DEDICATIONS` order, each in its own tone.
 *
 * A dedication is keyed on what the character HAS (a feat, a spell), never
 * on who they are. To add one:
 *   1. a reader here: (actor, ctx) → its model { id, tone, ... } or null
 *      (pure; `ctx[id]` is whatever the host gathers for it);
 *   2. its tab body and panel in kits/dedication-view.mjs (`TAB`, `PANEL`);
 *   3. its presses in kits/dedication-act.mjs (`data-ded="<id>.<verb>:…"`),
 *      every verb listed in `DED_VERBS` so the check can hold the markup to it;
 *   4. its lang keys under GLRAIL.ded.<id>.*.
 *
 * Pure.
 */
import { thrallsAt, thrallsOf } from "./thralls.mjs";

export const DEDICATIONS = Object.freeze([
  ["thralls", (actor, ctx) => thrallsOf(actor, ctx?.thralls ?? {})],
]);
export const DED_IDS = Object.freeze(DEDICATIONS.map(([id]) => id));

/** Every press a dedication tab or panel draws (`data-ded`), by verb. The
 *  check refuses a drawn verb missing here or from kits/dedication-act.mjs. */
export const DED_VERBS = Object.freeze({
  thralls: ["open", "raise", "create", "command", "damage", "dtype", "barrier", "self", "pick", "cancel"],
});

/** The dedications a character has, as models (possibly none). */
export function dedicationsOf(actor, ctx = {}) {
  if (actor?.type !== "character") return [];
  const out = [];
  for (const [, read] of DEDICATIONS) { const m = read(actor, ctx); if (m) out.push(m); }
  return out;
}

/** The models at this moment: what the host drives between reads (the turn
 *  bar's MAP step, a damage type picked), applied to each dedication. */
export function dedicationsAt(deds, { map = 0, stages = {} } = {}) {
  return (deds ?? []).map((d) => (d.id === "thralls" ? thrallsAt(d, { map, dtype: stages.thralls?.dtype ?? null }) : d));
}

/** A `data-ded` value split: "thralls.raise:1" → { ded, verb, arg }. */
export function dedVerb(v) {
  const [head, ...rest] = String(v ?? "").split(":");
  const [ded, verb] = head.split(".");
  return { ded: ded ?? "", verb: verb ?? "", arg: rest.join(":") || null };
}
