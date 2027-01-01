/** Emotes: one that moves, as markup (pure). Its motion is styles/emotes.css, by `data-emote`. */
import { emoteName, emoteSrc } from "../../core/emotes.mjs";
import { escapeHTML as esc } from "../../core/util.mjs";
import { BITS, bitAfter } from "./model.mjs";

const SHAPES = Object.freeze({
  spark: '<path d="M32 2l8 22 22 8-22 8-8 22-8-22L2 32l22-8z" stroke-width="5"/>',
  drop: '<path d="M32 4q22 28 18 42a18 16 0 0 1-36 0Q10 32 32 4z" stroke-width="5"/>',
  heart: '<path d="M32 58L6 32a15 15 0 0 1 26-20 15 15 0 0 1 26 20z" stroke-width="5"/>',
  puff: '<path d="M18 50a14 14 0 1 1 4-27 16 16 0 0 1 29 7 11 11 0 0 1-3 20z" stroke-width="5"/>',
  dot: '<circle cx="32" cy="32" r="22" stroke-width="6"/>',
  ask: '<path d="M14 24Q14 6 32 6t18 16q0 10-12 16v6H26V34q12-6 12-12 0-5-6-5t-6 7z" stroke-width="4"/><circle cx="32" cy="54" r="6" stroke-width="4"/>',
});

/** `label` is what a screen reader hears; `moves`: once, with its own motion. */
export function movingHTML(slug, size, { moves = true, label = emoteName(slug) } = {}) {
  const [bit, ways] = (moves && BITS[slug]) || [];
  const bits = (ways ?? []).map(([x, y], i) => `<svg class="glem-bit is-${bit}" viewBox="0 0 64 64" aria-hidden="true" style="--x:${(x * size).toFixed(1)}px;--y:${(y * size).toFixed(1)}px;--after:${bitAfter(bit, i)}">${SHAPES[bit]}</svg>`).join("");
  return `<span class="glem-one${moves ? " moves" : ""}" data-emote="${slug}" style="--glem:${size}px"><img src="${emoteSrc(slug, size * 2)}" width="${size}" height="${size}" alt="${esc(label)}" draggable="false">${bits}</span>`;
}
