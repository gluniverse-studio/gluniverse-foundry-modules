/**
 * GLUniverse Suite — shared pure helpers.
 *
 * Small, framework-light utilities that several features had each re-declared
 * (clamp / integer-coercion / hex validation / ranged random). Consolidated here
 * so the behaviour stays identical everywhere and there is one place to fix.
 * Keep this module dependency-free and side-effect-free.
 */

/** Clamp `n` into the inclusive range [lo, hi]. */
export const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

/** Finite numeric coercion followed by clamp; fallback when coercion fails. */
export const clampNumber = (value, lo, hi, fallback = lo) => {
  const number = Number(value);
  return Number.isFinite(number) ? clamp(number, lo, hi) : fallback;
};

/** Clamp to [0, 1], coercing non-finite input to 0. */
export const clamp01 = (n) => Math.max(0, Math.min(1, Number.isFinite(+n) ? +n : 0));

/** Truncating integer coercion with a fallback for non-finite input. */
export const toInt = (v, fallback = 0) => {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) ? n : fallback;
};

/** Return `v` if it is a `#rrggbb` colour string, else `fallback`. */
export const hex6 = (v, fallback) => (/^#[0-9a-f]{6}$/i.test(String(v)) ? String(v) : fallback);

/** Uniform random float in [a, b). */
export const randRange = (a, b) => a + Math.random() * (b - a);

const HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** Escape the five HTML-significant characters for safe interpolation into markup. */
export const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);

/** HTML escaping is sufficient for values interpolated inside quoted attributes. */
export const escapeAttr = escapeHTML;

/* ── Search ─────────────────────────────────────────────────────────────── */

/** Lower-case, accent-free, single-spaced text for searching. */
export function foldText(v) {
  return String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/** True when every word of `query` appears somewhere in `text`. An empty query matches all. */
export function matchesQuery(text, query) {
  const words = foldText(query).split(" ").filter(Boolean);
  const hay = foldText(text);
  return words.every((w) => hay.includes(w));
}

/**
 * How well `query` matches: 0 = no match (or an empty query), higher is better.
 * Every word must appear in `text`; a word found in `name` scores above one
 * found only in the rest, a word starting a word of `name` higher still, and
 * `name` starting with the whole query highest. Used to put the row a GM is
 * typing towards first.
 */
export function matchScore(name, text, query) {
  const q = foldText(query);
  const words = q.split(" ").filter(Boolean);
  if (!words.length) return 0;
  const n = foldText(name);
  const hay = `${n} ${foldText(text)}`;
  let score = 1;
  for (const w of words) {
    if (!hay.includes(w)) return 0;
    if (n.startsWith(w) || n.includes(` ${w}`)) score += 3;
    else if (n.includes(w)) score += 2;
  }
  if (n === q) score += 8;
  else if (n.startsWith(q)) score += 5;
  return score;
}

/** The CSS zoom `el` is drawn at: the Interface Scale (`--gl-ui-scale`, a
 *  `zoom` on the suite's HUD roots) times anything above it. Rects and pointer
 *  coordinates are screen pixels, while a length written into a zoomed
 *  element's style is read in its own (zoomed) pixels — so a position measured
 *  on screen is divided by this before it is written back. */
export const cssZoom = (el) => {
  const z = el?.currentCSSZoom;
  if (Number.isFinite(z) && z > 0) return z;
  const w = el?.offsetWidth, r = w ? el.getBoundingClientRect?.() : null;
  return r?.width && w ? r.width / w : 1;
};

/**
 * The view that makes a rectangle cover a viewport: the world point to centre
 * and the scale, with `focus` (0..1 across the rectangle) as near the middle of
 * the screen as the crop allows and no edge of the rectangle ever showing.
 * Theatre frames a Shot with it after a cut; the stream's Shot framing holds it.
 * @param {{x:number,y:number,width:number,height:number}} rect  world units
 * @param {{width:number,height:number}} viewport               screen px
 * @param {{x?:number,y?:number}} [focus]
 * @returns {{x:number,y:number,scale:number}|null}
 */
export function coverView(rect, viewport, focus = {}) {
  const rw = Number(rect?.width), rh = Number(rect?.height);
  const vw = Number(viewport?.width), vh = Number(viewport?.height);
  if (!(rw > 0 && rh > 0 && vw > 0 && vh > 0)) return null;
  const scale = Math.max(vw / rw, vh / rh);
  const halfW = vw / scale / 2, halfH = vh / scale / 2;
  const fx = clamp01(focus?.x ?? 0.5), fy = clamp01(focus?.y ?? 0.5);
  const x0 = Number(rect.x) || 0, y0 = Number(rect.y) || 0;
  const x = clamp(x0 + fx * rw, x0 + halfW, x0 + rw - halfW);
  const y = clamp(y0 + fy * rh, y0 + halfH, y0 + rh - halfH);
  return { x, y, scale };
}
