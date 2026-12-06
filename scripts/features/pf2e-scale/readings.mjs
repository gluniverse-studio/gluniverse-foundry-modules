/**
 * Creature Scale — which ruler a creature is measured with. Pure.
 *
 * One ruler today: `vanilla`, the book's own marks. pf2e-flatten keeps a
 * creature's numbers un-flattened on disk and takes the level off at roll
 * time, so a flattened creature reads on it too (the tip says so). The
 * reading stays a field of the model so a second ruler has somewhere to go.
 */

/** @param {object} _snapshot */
export function readingOf(_snapshot) {
  return "vanilla";
}
