/**
 * Theatre — the one statement of when everything in a transition happens.
 *
 * Pure. A cut writes the scene's background, and that redraws the whole canvas
 * (a flash and a stall of unknown length), so every transition is TWO halves
 * around a COVER (docs/adr/0028):
 *
 *   out — from the cue's start: the screen is covered. The cover is film black
 *         (centre), the closed letterbox bars (credits), a still of the
 *         outgoing view taken the moment the cue arrives (chapter, wipe, cut),
 *         or Limbo when the cue leaves a Hold. The GM swaps the background at
 *         `cover`, which every client is past by then.
 *   in  — from the moment this client's canvas has redrawn: the cover is taken
 *         away (black lifts, bars open, the still or Limbo is pushed, wiped or
 *         faded off) and the title plays. Into Limbo, the in-half reveals Limbo
 *         and the line eases in instead of a title.
 *
 * Three renderers read this — the title overlay (black, bars, title), the cover
 * (still and Limbo) and Stage (the relight) — and they agree only because each
 * one is handed the same halves. The relight is pinned to the cue's clock in the
 * out-half, so it always lands behind the cover (or, when the cover is a still
 * under Stage, as Stage's own cross-fade).
 *
 * Every time is ms at motion scale 1, from the half's own start. Callers multiply
 * by the motion scale (`scaleHalf`) — never a time here. Segments are
 * { at, dur, from, to } on a 0..1 value (black opacity, bar height as a fraction
 * of the screen height).
 */

import { TIMING } from "./constants.mjs";

const seg = (at, dur, from, to) => ({ at, dur, from, to });

/** How long the credits title takes to arrive, which depends on its length. */
export const CREDIT_LETTER_STAGGER = 48;

/** Bars closed over the middle of the screen (both bars overlap). */
export const BARS_CLOSED = 0.505;
/** Where the credits bars open to while the credit line is up (top, bottom). */
export const CREDITS_OPEN = Object.freeze({ top: 0.11, bottom: 0.15 });

/** The styles whose cover is a still of the outgoing view (or Limbo). */
export const STILL_STYLES = Object.freeze(["chapter", "wipe", "cut"]);
export const coversWithStill = (style) => STILL_STYLES.includes(style);

/**
 * The out-half: from the cue's start until the screen is covered.
 * @param {string} style  STYLES key
 * @param {object} [o]
 * @param {boolean} [o.fromLimbo]  the screen is resting in Limbo (Limbo is already a cover)
 * @returns {{ style, cover: number, black: object[], bars: object[], still: boolean, relight: {at:number,dur:number}, total: number }}
 */
export function outHalf(style, { fromLimbo = false } = {}) {
  const h = { style, cover: 0, black: [], bars: [], still: false, relight: { at: 0, dur: 240 }, total: 0 };
  switch (style) {
    case "credits":
      h.bars = [seg(0, 700, 0, BARS_CLOSED)];
      h.cover = 700;
      h.relight = { at: 720, dur: 240 };        // wholly inside the closed bars
      break;
    case "chapter":
      h.still = !fromLimbo;
      h.relight = { at: 0, dur: 1300 };         // under a still Stage covers anyway: Stage's own cross-fade
      break;
    case "wipe":
      h.still = !fromLimbo;
      h.relight = { at: 0, dur: 800 };
      break;
    case "cut":
      h.still = !fromLimbo;
      h.relight = { at: 0, dur: 120 };
      break;
    case "centre":
    default:
      h.black = [seg(0, 700, 0, 1)];
      h.cover = 700;
      h.relight = { at: 720, dur: 240 };        // wholly inside full black
      break;
  }
  h.total = Math.max(h.cover, h.relight.at + h.relight.dur);
  return h;
}

/**
 * The in-half: from the moment this client may reveal (the background is drawn
 * and its canvas has redrawn) until the title has gone.
 * @param {string} style  STYLES key
 * @param {object} [o]
 * @param {number} [o.hold]     title hold in ms (after the title has arrived)
 * @param {number} [o.letters]  title length, for the credits stagger
 * @param {boolean} [o.title]   false when the Shot has no title text (no title beats)
 * @param {boolean} [o.toLimbo] the half reveals Limbo: no title, the line eases in after
 * @returns {{ style, reveal: {mode:string,at:number,dur:number}, black: object[], bars: object[],
 *             creditsBars?: object, title: object|null, line: object|null, total: number }}
 */
export function inHalf(style, { hold = TIMING.hold, letters = 12, title = true, toLimbo = false } = {}) {
  const h = { style, reveal: { mode: "none", at: 0, dur: 0 }, black: [], bars: [], title: null, line: null, total: 0 };
  switch (style) {
    case "credits":
      if (toLimbo) h.bars = [seg(200, 1400, BARS_CLOSED, 0)];
      else {
        h.bars = [seg(300, 1600, BARS_CLOSED, CREDITS_OPEN.top)];
        h.creditsBars = { ...CREDITS_OPEN };
        h.title = { at: 1000, arrive: 800 + Math.max(1, letters) * CREDIT_LETTER_STAGGER + 1000 };
      }
      break;
    case "chapter":
      h.reveal = { mode: "push", at: 0, dur: 1900 };
      h.title = { at: 600, arrive: 1900 };
      break;
    case "wipe":
      h.reveal = { mode: "wipe", at: 0, dur: 1500 };
      h.title = { at: 800, arrive: 1700 };
      break;
    case "cut":
      h.reveal = { mode: "fade", at: 0, dur: 120 };
      h.title = { at: 250, arrive: 2400 };
      break;
    case "centre":
    default:
      h.black = [seg(0, 1600, 1, 0)];
      h.title = { at: 500, arrive: 2400 };
      break;
  }
  if (toLimbo || !title) h.title = null;
  if (h.title) { h.title.outAt = h.title.at + h.title.arrive + hold; h.title.outDur = 1300; }
  // Credits hand the bars back once the title has gone.
  if (style === "credits" && h.creditsBars) {
    const back = (h.title?.outAt ?? 2600) + 400;
    h.bars.push(seg(back, 1200, CREDITS_OPEN.top, 0));
  }
  const revealEnd = Math.max(
    h.reveal.at + h.reveal.dur,
    ...h.black.map((s) => s.at + s.dur),
    ...(toLimbo ? h.bars.map((s) => s.at + s.dur) : [0]),
  );
  if (toLimbo) h.line = { at: revealEnd + 200, dur: TIMING.lineIn };
  h.total = Math.max(
    revealEnd,
    ...h.bars.map((s) => s.at + s.dur),
    h.title ? h.title.outAt + h.title.outDur : 0,
    h.line ? h.line.at + h.line.dur : 0,
  );
  return h;
}

/** Multiply every time in a half by the motion scale. Values (from/to, bar fractions) are never scaled. */
export function scaleHalf(h, k = 1) {
  if (!h || k === 1) return h;
  const s = (x) => (typeof x === "number" ? x * k : x);
  const segs = (list) => (list ?? []).map((g) => ({ ...g, at: s(g.at), dur: s(g.dur) }));
  const beat = (b) => (b ? Object.fromEntries(Object.entries(b).map(([key, v]) => [key, key === "mode" ? v : s(v)])) : b);
  const out = { ...h, black: segs(h.black), bars: segs(h.bars), total: s(h.total) };
  if ("cover" in h) out.cover = s(h.cover);
  if (h.relight) out.relight = beat(h.relight);
  if (h.reveal) out.reveal = beat(h.reveal);
  if ("title" in h) out.title = beat(h.title);
  if ("line" in h) out.line = beat(h.line);
  return out;
}

/** The value of a segment list at time `ms` (the last segment that has started wins). */
export function segmentValue(list, ms, ease = (x) => x) {
  let v = null;
  for (const g of list) {
    if (ms < g.at) { if (v === null) v = g.from; break; }
    const p = g.dur > 0 ? Math.min(1, (ms - g.at) / g.dur) : 1;
    v = g.from + (g.to - g.from) * ease(p);
  }
  return v ?? (list[0]?.from ?? 0);
}
