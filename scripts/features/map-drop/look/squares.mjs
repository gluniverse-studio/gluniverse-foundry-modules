/**
 * Which squares a map has, from what was found on it, its name and its size. From the studio's
 * own VTT (`apps/web/src/dropped/look/squares.ts`).
 *
 * { square, corner, across, down, from, isSure }: `from` is "lines" (printed), "tiles" (the edges
 * of a floor's tiles), "name", "size" (one that maps are often sold in) or "nothing". Only what
 * `isSure` needs no second look.
 */
/** How many pixels a square usually has in pictures that are sold as maps. */
const usual = [280, 200, 150, 140, 100, 70, 50];
const usualAcross = 30;
/** Finds weaker than this were chance on every map without squares that was tried. */
const weakest = 13;
const strong = 17;
/** Smaller squares than this are the picture's own grain. */
const fewestPixels = 18;
/** As many as a map can have. */
const mostSquares = 100;
/** Whether what was found are printed lines, and not tiles, boards or chance. */
export const arePrinted = (found) =>
  found !== undefined && found.strength >= strong && found.spread >= 0.93 && found.square[0] >= fewestPixels;
export function squaresFor(size, found, name) {
  const said = sideFromName(size, name);
  const usable = found && found.strength >= weakest && found.square[0] >= fewestPixels;
  if (usable) {
    const isPrinted = arePrinted(found);
    if (said) {
      const times = said / found.square[0];
      const whole = Math.round(times);
      // The name says how many of what was found are one square, as when tiles are half of one.
      const fits = whole >= 1 && whole <= 4 && Math.abs(times / whole - 1) < 0.015;
      if (fits) return wholeOnes(size, larger(found, whole), "lines", true);
      // Tiles in two colours look like squares twice as large.
      const isHalf = Math.abs(times * 2 - 1) < 0.015;
      if (!isPrinted || isHalf) return over(size, said, "name");
    }
    if (isPrinted) return wholeOnes(size, found, "lines", true);
    // Tiles are laid along the squares, but are often half as large.
    const times = found.spread < 0.93 && halves(size, found.square[0]) ? 2 : 1;
    return wholeOnes(size, larger(found, times), "tiles", false);
  }
  if (said) return over(size, said, "name");
  const side = usual.find((pixels) => {
    const counts = [size.width / pixels, size.height / pixels];
    return counts.every((count) => Number.isInteger(count) && count >= 10 && count <= 100);
  });
  if (side !== undefined) return over(size, side, "size");
  return over(size, Math.max(size.width, size.height) / usualAcross, "nothing");
}
function sideFromName({ width, height }, { size, pixels }) {
  if (size) {
    // `30x40` is often said of a picture that lies the other way.
    for (const [across, down] of [size, [size[1], size[0]]]) {
      const side = width / across;
      if (Math.abs(side / (height / down) - 1) < 0.02) return side;
    }
  }
  if (!pixels) return undefined;
  const isWhole = [width, height].every((side) => {
    const count = side / pixels;
    return count >= 5 && Math.abs(count - Math.round(count)) < 0.02;
  });
  return isWhole ? pixels : undefined;
}
/** Whether squares of twice this size are the ones maps usually have, and these aren't. */
function halves({ width, height }, side) {
  const isWhole = (by) => [width, height].every((all) => Math.abs(all / by - Math.round(all / by)) < 0.04);
  const near = (by) => usual.some((pixels) => Math.abs(by / pixels - 1) < 0.004);
  if (side < 80 && near(side * 2) && isWhole(side * 2)) return Math.max(width, height) / side > 30;
  return Math.max(width, height) / side > 60 && isWhole(side * 2);
}
/** The same lines with only every so many of them. The first one is the one nearest the edge. */
function larger({ square, corner }, times) {
  return { square: [square[0] * times, square[1] * times], corner };
}
const over = (size, side, from) => {
  const across = Math.max(1, Math.round(size.width / side));
  const down = Math.max(1, Math.round(size.height / side));
  return {
    square: [size.width / across, size.height / down],
    ...{ corner: [0, 0], across, down, from, isSure: false },
  };
};
/** The squares that are whole on the picture. Lines that are nearly at its edges are at them. */
function wholeOnes(size, { square, corner }, from, isSure) {
  const sides = [size.width, size.height];
  const ways = [0, 1].map((way) => {
    const [all, side, first] = [sides[way], square[way], corner[way]];
    const count = Math.round(all / side);
    const [start, end] = [first, first + count * side - all];
    const isExact = count > 0 && Math.max(Math.abs(start), Math.abs(end)) < Math.max(0.6, side * 0.008);
    if (isExact) return { side: all / count, first: 0, count };
    // A last square that is cut off by a hair is whole.
    return { side, first, count: Math.max(1, Math.floor((all - first) / side + 0.06)) };
  });
  return {
    square: [ways[0].side, ways[1].side],
    corner: [ways[0].first, ways[1].first],
    across: Math.min(mostSquares, ways[0].count),
    down: Math.min(mostSquares, ways[1].count),
    ...{ from, isSure },
  };
}
