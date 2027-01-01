/** Everything that is found out about one map, from a copy of it and its name (pure). */
import { findGrid } from "./grid.mjs";
import { readName } from "./names.mjs";
import { arePrinted, squaresFor } from "./squares.mjs";

/** `copy` is ImageData: the picture itself, or smaller. Squares come back in the picture's own pixels. */
export function lookAt(size, copy, path) {
  const name = readName(path);
  const by = size.width / copy.width;
  const found = findGrid(greyOf(copy));
  const large = found && { ...found, square: found.square.map((n) => n * by), corner: found.corner.map((n) => n * by) };
  return { name, isPrinted: arePrinted(large), squares: squaresFor(size, large, name) };
}

/** A picture in shades of grey, on black where it is see-through. */
export function greyOf({ width, height, data }) {
  const grey = new Uint8Array(width * height);
  for (let i = 0, at = 0; i < grey.length; i++, at += 4) {
    const light = data[at] * 77 + data[at + 1] * 151 + data[at + 2] * 28;
    const solid = data[at + 3];
    grey[i] = solid === 255 ? light >> 8 : (light * solid) / 255 / 256;
  }
  return { width, height, data: grey };
}
