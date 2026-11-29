/**
 * Creature Scale — which ruler a creature is measured with. Pure.
 *
 * Chosen per ACTOR from the actor's own record, never from a world setting:
 * an unconverted creature in a Trueworld world still reads as the book prints
 * it, and a converted one stays converted whether or not Trueworld is on.
 *
 * - `trueworld`: Trueworld converted it (`tw.state.sourceState`).
 * - `flat`:      Level Ground stripped it (`lvg.strip`).
 * - `vanilla`:   everything else, pf2e-flatten included (it keeps numbers
 *                un-flattened on disk and takes the level off at roll time).
 *
 * A conversion still in progress has no reading: its numbers are half moved.
 */

export const CONVERTING = "converting";

/** @param {{ tw?: string|null, stripped?: boolean }} snapshot */
export function readingOf(snapshot) {
  const tw = snapshot?.tw ?? null;
  if (tw === "converted") return "trueworld";
  if (tw === "converting") return CONVERTING;
  if (snapshot?.stripped) return "flat";
  return "vanilla";
}
