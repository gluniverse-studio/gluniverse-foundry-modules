/**
 * Fitting a name to the room it has. A card's names are never cut while a smaller size would hold
 * them: the type steps down, through a factor the stylesheet multiplies the size by, to the
 * legibility floor (`--glus-t-min`, 1.25u, 12px at 1080p) and only then ellipses.
 *
 * DOM, but no Foundry: measured, so it runs only on a card that is in the document.
 */

/** Steps a one-line text's type down until it is at most `free` px wide, never below `min` of its size. */
export function fitType(node, free, min, prop) {
  node.style.removeProperty(prop);
  let k = 1;
  let width = node.scrollWidth;
  // The face has an optical-size axis, so its width is not linear in its size: fit, measure, refit.
  for (let pass = 0; pass < 4 && width > free && k > min; pass++) {
    k = Math.max(min, (k * (free - 1)) / width);
    node.style.setProperty(prop, k.toFixed(3));
    width = node.scrollWidth;
  }
  return width;
}

/** The floor as a share of a size given in card units: a 1.9u name may step down to 1.25 / 1.9 of it. */
export const floorOf = (sizeU) => Math.min(1, 1.25 / sizeU);
