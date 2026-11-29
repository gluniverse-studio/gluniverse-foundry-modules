/**
 * PF2e HUD — class kits, a weapon's form shift: its glyph and its timing
 * (draft, 2026-11-30).
 *
 * A shifting weapon's forms are a rail drawer (kits/view.mjs FORMSHIFT): a
 * slab that reads the form in hand, and one row per captured form. The
 * moment of a shift is the slab's: the name is cut on the 115° and closes
 * to a black bar, and the new form's name opens out of it as the die rolls
 * over and the lock hairline snaps. Nothing of a weapon is drawn beside the
 * rail (owner, 2026-11-30: a kit is a HUD instrument, never a prop).
 *
 * Each form carries one GLYPH, built from its own PF2e fields (group,
 * damage type, die, reach) so it cannot disagree with the sheet (owner,
 * 2026-11-30): the profile of an edge, a hanging bit, a point, a mass or a
 * plain staff, its weight from the die, its length from reach. It is drawn
 * at glyph size, in plates split on 115° seams, so the slab can fold it and
 * draw the next one plate by plate.
 *
 * Two things are stated here once, because two files have to agree on each:
 *
 *   the glyph  its plates. The view draws them; the stylesheet folds and
 *              draws them by index (`--i`, `--n`) and start (`--x`).
 *   the shift  when each step lands, as fractions of one length
 *              (`SHIFT.length`, a motion token, so the tier scales it). The
 *              stylesheet plays the steps from `--gph-kshift`;
 *              kits/moments.mjs times the sounds from it and kits/act.mjs
 *              the drawer's close.
 *
 * Pure.
 */

/** The glyph's frame (in its own units; the view scales it to the slab):
 *  the centre line, the socket, how far reach carries the head out, and the
 *  pitch of the 115° seams; `span` is how far above and below the centre
 *  line a glyph is framed (the deepest head reaches it). */
export const HEAD = Object.freeze({ cy: 66, socket: 14, reach: 52, pitch: 30, width: 250, height: 132, span: 54 });
/* the seam's lean: a line at 115° to the haft, through the centre line */
const LEAN = -1 / Math.tan((115 * Math.PI) / 180);

const BIT_GROUPS = new Set(["axe", "polearm"]);
const STAFF_GROUPS = new Set(["club", "staff"]);
const dieOf = (f) => { const m = /d(\d+)/.exec(String(f?.die ?? f?.damage?.die ?? "")); return m ? +m[1] : 6; };

/**
 * A form's glyph, from its own PF2e fields: the profile from its damage
 * type and weapon group, the weight from its die, the length from reach.
 */
export function headOf(form) {
  const type = String(form?.type ?? form?.damage?.damageType ?? ""), group = String(form?.group ?? "");
  const traits = new Set(form?.traits ?? []);
  const reach = traits.has("reach") || form?.reach === true;
  const mass = Math.max(0, Math.min(1, (dieOf(form) - 4) / 8));
  const profile = type === "slashing" ? (BIT_GROUPS.has(group) ? "bit" : "edge")
    : type === "piercing" ? "point"
    : STAFF_GROUPS.has(group) && reach ? "staff" : "mass";
  return { profile, mass, reach };
}

const mirror = (pts) => pts.map(([x, y]) => [x, 2 * HEAD.cy - y]);

/** The glyph's silhouette: its top and bottom edges as x-ordered points
 *  (a vertical step is two points at one x), and its length. */
export function silhouette({ profile, mass: m, reach }) {
  const s = HEAD.socket + (reach ? HEAD.reach : 0), cy = HEAD.cy;
  const neck = [[0, 58], [HEAD.socket, 58], [HEAD.socket, 60], [s, 60]];
  let top, bot;
  if (profile === "edge") {
    const L = 120 + 50 * m, hw = 7 + 3 * m, g = 18 + 6 * m;
    top = [...neck, [s, cy - g], [s + 8, cy - g], [s + 8, cy - hw], [s + 8 + L * 0.78, cy - hw], [s + 8 + L, cy]];
    bot = mirror(top);
  } else if (profile === "bit") {
    const B = 76 + 36 * m, H = 34 + 16 * m;
    top = [...neck, [s + 14, 60], [s + 14 + B, cy + H]];
    bot = [...mirror(neck), [s + 14, 72], [s + 18, cy + H * 0.72], [s + 14 + B * 0.5, cy + H * 1.02], [s + 14 + B, cy + H]];
  } else if (profile === "point") {
    const L = 72 + 48 * m, w = 8 + 6 * m;
    top = [...neck, [s + 16, 60], [s + 22, cy - w], [s + 16 + L * 0.45, cy - w - 2], [s + 16 + L, cy]];
    bot = mirror(top);
  } else if (profile === "staff") {
    const L = 118;
    top = [...neck, [s + L - 16, 60], [s + L - 16, 57], [s + L, 57]];
    bot = mirror(top);
  } else {
    const W = 34 + 30 * m, h = 14 + 16 * m;
    top = [...neck, [s + 10, 60], [s + 10, cy - h + 6], [s + 16, cy - h], [s + 4 + W, cy - h], [s + 10 + W, cy - h + 6]];
    bot = mirror(top);
  }
  return { top, bot, len: Math.max(top.at(-1)[0], bot.at(-1)[0]) };
}

/* the edge's height at x: the first sloped run that holds x */
function at(pts, x) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
    if (x1 > x0 && x >= x0 && x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return x < pts[0][0] ? pts[0][1] : pts.at(-1)[1];
}
/* where a seam through (xs, cy) meets an edge */
function cross(pts, xs, len) {
  let x = xs;
  for (let k = 0; k < 6; k++) x = Math.max(0, Math.min(len, xs + LEAN * (at(pts, x) - HEAD.cy)));
  return [x, at(pts, x)];
}
const r1 = (v) => Math.round(v * 10) / 10;
const path = (pts) => `M${pts.map(([x, y]) => `${r1(x)} ${r1(y)}`).join("L")}Z`;

/**
 * The glyph's plates: slices of the silhouette between 115° seams, from
 * the socket out to the tip, each with its path and where it starts (`x`,
 * what the fold runs back to), and the whole outline.
 */
export function headPlates(head) {
  const { top, bot, len } = silhouette(head);
  const seams = [0, HEAD.socket];
  for (let x = HEAD.socket + HEAD.pitch; x < len - HEAD.pitch * 0.5; x += HEAD.pitch) seams.push(x);
  seams.push(len + 40);
  const plates = [];
  for (let i = 0; i < seams.length - 1; i++) {
    const a = i === 0 ? [[0, top[0][1]], [0, bot[0][1]]] : [cross(top, seams[i], len), cross(bot, seams[i], len)];
    const b = i === seams.length - 2 ? [[len, at(top, len)], [len, at(bot, len)]] : [cross(top, seams[i + 1], len), cross(bot, seams[i + 1], len)];
    const inner = (pts, lo, hi) => pts.filter(([x]) => x > lo && x < hi);
    const t = [a[0], ...inner(top, a[0][0], b[0][0]), b[0]];
    const u = [b[1], ...inner(bot, a[1][0], b[1][0]).reverse(), a[1]];
    plates.push({ i, x: r1(Math.min(a[0][0], a[1][0])), d: path([...t, ...u]) });
  }
  return { plates, len: r1(len), outline: path([...top, ...[...bot].reverse()]) };
}

/**
 * The shift, once PF2e has changed the weapon. `length` is the token one
 * length is read from; the rest are fractions of it:
 *
 *   merge  the old name is cut and the slab has closed to a black bar: for
 *          a moment there is no form (its glyph folds back to the socket)
 *   draw   the new name has opened out of the bar, its die rolled over and
 *          its glyph drawn plate by plate
 *   lock   the lock hairline snaps under the slab, a glint runs it
 *   sink   the drawer starts to close
 *   land   the strike row has the new name
 *
 * Before any of it the form is only PRESENTED (the `present` stage): the
 * row is held in paper and the slab shows it as a hairline ghost. Nothing
 * changes until PF2e says the weapon is in the new form; a change PF2e
 * refuses backs out from there.
 */
export const SHIFT = Object.freeze({ length: "--gl-d-slow", fallback: 920, merge: 0.4, draw: 0.8, lock: 0.82, sink: 0.88, land: 0.96 });

/** The stages the forms drawer is drawn in (`data-stage`). */
export const STAGES = Object.freeze(["present", "shift"]);
