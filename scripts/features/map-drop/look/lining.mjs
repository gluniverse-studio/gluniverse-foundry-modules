/**
 * Lining a grid up by hand, and what a Scene needs so that Foundry draws it there (pure).
 */

/** The grid out of a box dragged over a block of printed squares. */
export function gridFromBox([x, y, wide, high], [across, down], isStretched = false) {
  const sides = [Math.max(4, wide / across), Math.max(4, high / down)];
  const even = (sides[0] + sides[1]) / 2;
  const square = isStretched ? sides : [even, even];
  // From the middle of the box, so that a hand that shakes counts half.
  const first = (start, size, count, side) => into(start + size / 2 - (count * side) / 2, side);
  return { square, corner: [first(x, wide, across, square[0]), first(y, high, down, square[1])] };
}
/** Where the first line is. A hair outside the picture is its first line, not one a square further in. */
export function into(from, side) {
  const inside = ((from % side) + side) % side;
  return inside > side * 0.94 ? inside - side : inside;
}

export const gridOver = ({ width, height }, { across, down }) => ({ square: [width / across, height / down], corner: [0, 0] });

/** A picture `across` squares wide, with even squares. */
export function gridAcross(size, across) {
  const side = size.width / across;
  const down = Math.round(size.height / side);
  return Math.abs(size.height / down / side - 1) < 0.01 ? gridOver(size, { across, down }) : { square: [side, side], corner: [0, 0] };
}

/**
 * A grid that is nearly one that fits the picture exactly becomes that one. `slack` is how far off
 * the hand that drew it may be, as a part of a square; a picture that ends in the middle of a
 * square keeps what was drawn.
 */
export function fitted(size, grid, slack = 0.03) {
  const { square, corner } = grid;
  const across = Math.round(size.width / square[0]), down = Math.round(size.height / square[1]);
  if (across < 1 || down < 1) return grid;
  const whole = gridOver(size, { across, down });
  const count = [across, down];
  const near = [0, 1].every((i) => Math.abs(whole.square[i] / square[i] - 1) < slack && Math.abs(whole.square[i] - square[i]) * count[i] < square[i] * 0.3 && Math.abs(corner[i]) < square[i] * 0.12);
  const even = ([w, h]) => Math.abs(w / h - 1) < 0.002;
  return near && (even(whole.square) || !even(square)) ? whole : grid;
}

/** How many whole squares there are on a picture. */
export function squaresOn(size, { square, corner }) {
  // A last square that is cut off by a hair is whole.
  const count = (all, side, first) => Math.max(1, Math.floor((all - Math.max(0, first)) / side + 0.06));
  return { across: count(size.width, square[0], corner[0]), down: count(size.height, square[1], corner[1]) };
}

/**
 * The Scene for a picture and its squares. Foundry's squares are a whole number of pixels, so the
 * picture is drawn larger or smaller until its own are; the picture file is never changed.
 */
export function sceneFor(size, { square, corner }) {
  const side = (square[0] + square[1]) / 2;
  const grid = side < 70 ? 100 : side > 150 ? 140 : Math.round(side);
  const by = [grid / square[0], grid / square[1]];
  const shift = [0, 1].map((i) => Math.round(corner[i] * by[i]) % grid);
  return {
    grid, width: Math.max(1, Math.round(size.width * by[0])), height: Math.max(1, Math.round(size.height * by[1])),
    shiftX: shift[0] || 0, shiftY: shift[1] || 0,
    // Lines that begin inside the picture need a square of room around it, or its edge is cut off.
    padding: shift[0] || shift[1] ? 0.05 : 0,
  };
}

/** The other way round: the squares a Scene has now, in the picture's own pixels. */
export function squaresOfScene(size, { grid, width, height, shiftX = 0, shiftY = 0 }) {
  const by = [size.width / width, size.height / height];
  const square = [grid * by[0], grid * by[1]];
  return { square, corner: [into(shiftX * by[0], square[0]), into(shiftY * by[1], square[1])] };
}
