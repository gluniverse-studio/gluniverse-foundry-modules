/**
 * GLUniverse Suite — face framing geometry. Pure: no DOM, no Foundry.
 *
 * `scripts/core/face-frame.mjs` finds the head in a piece of art and stores a compact
 * entry per image. The helpers here turn an entry into a crop for a given box, and a
 * crop into the CSS the suite's portraits already use (`object-fit: cover` plus
 * `object-position`, `transform-origin` and a `scale()`).
 */

import { computeCrop, PRESETS } from "../vendor/face-frame/face-frame.mjs";

export { PRESETS };

/**
 * A detection result, reduced to what framing needs, as stored in the caches.
 * `k`: "s" subject, "f" already framed (ring baked into the art), "n" nothing found.
 * `b`: the chosen head box, as fractions of the image width/height.
 * `t`: which edges the art touches (transparent art only), as "trbl" letters.
 * `e`: the eye line, `[x, y]` as fractions of the image: the midpoint between the
 *   subject's two eyes, or, when only one eye shows (a profile, an eye patch, hair over the
 *   other), that eye's centre. Present only when the eye pass was sure (see `pickEyes`).
 * `ep`: the eye pass version that analysed this entry (absent: the pass never ran, so
 *   a "s" entry without it is stale and gets analysed again). See EYE_PASS_VERSION.
 *
 * @typedef {{k: "s"|"f"|"n", w: number, h: number, a?: 1, t?: string, b?: number[], tier?: string, e?: number[], ep?: number}} FaceEntry
 */

/** @returns {FaceEntry} */
export function compactResult(result) {
  const { width: w, height: h, hasAlpha, touches } = result.image;
  const entry = { k: result.kind === "subject" ? "s" : result.kind === "already-framed" ? "f" : "n", w, h };
  if (hasAlpha) {
    entry.a = 1;
    if (touches) entry.t = ["top", "right", "bottom", "left"].filter(e => touches[e]).map(e => e[0]).join("");
  }
  if (result.kind === "subject") {
    const top = result.candidates[0];
    const { x, y, width, height } = top.box;
    entry.b = [x / w, y / h, width / w, height / h].map(round);
    entry.tier = top.tier;
  }
  return entry;
}

/** Bump when the eye pass changes enough that old results should be redone. */
export const EYE_PASS_VERSION = 1;

export function isFaceEntry(value) {
  return !!value && ["s", "f", "n"].includes(value.k) && value.w > 0 && value.h > 0
    && (value.k !== "s" || (Array.isArray(value.b) && value.b.length === 4 && value.b.every(Number.isFinite)))
    && (value.e === undefined || (Array.isArray(value.e) && value.e.length === 2 && value.e.every(Number.isFinite)));
}

/**
 * The eye line in image pixels (midpoint between the eyes), or null when the eye pass
 * found none. Callers fall back to the head box and a preset's `eyeInHead`.
 */
export function eyePoint(entry) {
  if (entry?.k !== "s" || !Array.isArray(entry.e)) return null;
  return { x: entry.e[0] * entry.w, y: entry.e[1] * entry.h };
}

/**
 * The eye pass (see face-frame-runtime.mjs) runs one eye detector on the chosen head box,
 * padded by `pad` of its larger side and clamped to the image, so it is cheap and every
 * eye it finds belongs to the subject. Whole pixels, so the crop and its offset agree.
 */
export const EYE_WINDOW_PAD = 0.5;

export function eyeWindow(head, imageW, imageH, pad = EYE_WINDOW_PAD) {
  const margin = Math.max(head.width, head.height) * pad;
  const x0 = Math.max(0, Math.floor(head.x - margin));
  const y0 = Math.max(0, Math.floor(head.y - margin));
  const x1 = Math.min(imageW, Math.ceil(head.x + head.width + margin));
  const y1 = Math.min(imageH, Math.ceil(head.y + head.height + margin));
  return { x: x0, y: y0, width: Math.max(1, x1 - x0), height: Math.max(1, y1 - y0) };
}

/**
 * How eye detections become an eye line. A wrong eye point is worse than the head-box
 * guess, so anything ambiguous gives null.
 *  - `minScore`: every eye used scores at least this.
 *  - `margin`: an eye's centre must lie inside the head box grown by this share of its size.
 *  - A pair is side by side: centres at least `minGap` eye widths and at most `maxGap` of
 *    the head width apart, tilted at most `maxTilt` (dy/dx), heights within `maxSizeRatio`.
 *  - `single`: with no pair, one eye alone (a profile, or hair over the other eye) is used
 *    only when it is the only eye found and scores at least this.
 */
export const EYE_PICK = Object.freeze({ minScore: 0.3, margin: 0.05, minGap: 0.9, maxGap: 0.75, maxTilt: 0.4, maxSizeRatio: 2.5, single: 0.6 });

/**
 * Chooses the subject's eye line from eye detections (`{box, score}`, image pixels) for the
 * head box `head`: the midpoint of the best side-by-side pair, or one lone confident eye's
 * centre, or null. Returns `{x, y, pair}` in image pixels.
 */
export function pickEyes(detections, head, opts = EYE_PICK) {
  const o = { ...EYE_PICK, ...opts };
  const mx = head.width * o.margin;
  const my = head.height * o.margin;
  const eyes = detections
    .filter(d => d.score >= o.minScore)
    .map(d => ({ cx: d.box.x + d.box.width / 2, cy: d.box.y + d.box.height / 2, w: d.box.width, h: d.box.height, score: d.score }))
    .filter(e => e.cx >= head.x - mx && e.cx <= head.x + head.width + mx && e.cy >= head.y - my && e.cy <= head.y + head.height + my);
  let best = null;
  for (let i = 0; i < eyes.length; i++) {
    for (let j = i + 1; j < eyes.length; j++) {
      const a = eyes[i], b = eyes[j];
      const dx = Math.abs(a.cx - b.cx);
      const dy = Math.abs(a.cy - b.cy);
      if (dx < o.minGap * Math.max(a.w, b.w) || dx > o.maxGap * head.width) continue;
      if (dy > o.maxTilt * dx) continue;
      if (Math.max(a.h, b.h) > o.maxSizeRatio * Math.min(a.h, b.h)) continue;
      const score = a.score * b.score;
      if (!best || score > best.score) best = { score, x: (a.cx + b.cx) / 2, y: (a.cy + b.cy) / 2 };
    }
  }
  if (best) return { x: best.x, y: best.y, pair: true };
  if (eyes.length === 1 && eyes[0].score >= o.single) return { x: eyes[0].cx, y: eyes[0].cy, pair: false };
  return null;
}

/**
 * Records an eye pass on an entry: `ep` always, `e` when it found the eyes. Used by both
 * the worker and the main-thread fallback, like compactResult.
 * @returns {FaceEntry}
 */
export function withEyes(entry, eye) {
  const { e: _e, ep: _ep, ...rest } = entry;
  const next = { ...rest, ep: EYE_PASS_VERSION };
  if (eye) next.e = [round(eye.x / entry.w), round(eye.y / entry.h)];
  return next;
}

/** The head box in image pixels, or null. */
export function headBox(entry) {
  if (entry?.k !== "s") return null;
  const [x, y, bw, bh] = entry.b;
  return { x: x * entry.w, y: y * entry.h, width: bw * entry.w, height: bh * entry.h };
}

/**
 * Where to crop the image so the head sits in `frame` (a library preset name or
 * `{aspect, headRatio, eyeLine, eyeInHead}`), in image pixels. Null when no head was
 * found or the art is already framed: callers keep their default placement.
 * The crop never leaves the image, since DOM portraits cannot show padding.
 *
 * With `{ eyes: true }` and an entry that carries an eye line (`e`), the crop is placed
 * on the eyes themselves (horizontally centred on their midpoint, the eye line at the
 * frame's `eyeLine`) instead of on the head box and the `eyeInHead` guess; the head box
 * still sets the scale. Opt-in, so features framed on the head keep their look.
 */
export function cropFor(entry, frame, { eyes = false } = {}) {
  const box = headBox(entry);
  if (!box) return null;
  const preset = typeof frame === "string" ? PRESETS[frame] : { eyeInHead: 0.55, ...frame };
  const touches = entry.t ?? "";
  const image = {
    width: entry.w,
    height: entry.h,
    hasAlpha: !!entry.a,
    touches: { top: touches.includes("t"), right: touches.includes("r"), bottom: touches.includes("b"), left: touches.includes("l") }
  };
  const result = { kind: "subject", image, candidates: [{ box, confidence: 1, tier: entry.tier ?? "detector", source: "cache" }] };
  const eye = eyes ? eyePoint(entry) : null;
  const { x, y, width, height } = computeCrop(result, preset, { allowPadding: false, ...(eye ? { override: eye } : {}) });
  return { x, y, width, height };
}

/**
 * The `object-position` (percent, also used as `transform-origin`) and `scale()` that
 * show `crop` in a `boxW` x `boxH` element with `object-fit: cover`. The crop's centre
 * lands on the box centre, and the crop fills the box on its tighter axis.
 *
 * With cover, the image is drawn at s0 = max(boxW/W, boxH/H) and offset by
 * (box - drawn) * p. Scaling by S about the point box * p moves image point u to
 * box*p + S * (offset + u*s0 - box*p). Solving for the crop centre landing at box/2
 * gives p = (box/2 - S*c*s0) / (box - S*drawn); when S*drawn equals the box, p has no
 * effect and 50% is as good as any.
 *
 * Only the box's aspect matters. With `zoom: false` the scale stays 1 and the position is
 * kept within 0–100%, for elements that cannot be scaled: the crop is then only centred
 * as far as the cover fit allows.
 */
export function coverPlacement(crop, imageW, imageH, boxW, boxH, { zoom = true } = {}) {
  const s0 = Math.max(boxW / imageW, boxH / imageH);
  const scale = zoom ? Math.max(1, Math.min(boxW / (s0 * crop.width), boxH / (s0 * crop.height))) : 1;
  const axis = (box, drawn, centre) => {
    const denominator = box - scale * drawn;
    if (Math.abs(denominator) < 1e-6) return 50;
    const p = ((box / 2 - scale * centre * s0) / denominator) * 100;
    return zoom ? p : Math.max(0, Math.min(100, p));
  };
  return {
    x: round2(axis(boxW, imageW * s0, crop.x + crop.width / 2)),
    y: round2(axis(boxH, imageH * s0, crop.y + crop.height / 2)),
    scale: round2(scale)
  };
}

/** Screen position of image point (u, v) under a cover placement, for tests and previews. */
export function projectCover(placement, u, v, imageW, imageH, boxW, boxH) {
  const s0 = Math.max(boxW / imageW, boxH / imageH);
  const project = (p, box, drawn, point) => {
    const origin = box * p;
    return origin + placement.scale * ((box - drawn) * p + point * s0 - origin);
  };
  return {
    x: project(placement.x / 100, boxW, imageW * s0, u),
    y: project(placement.y / 100, boxH, imageH * s0, v)
  };
}

/** Inline style for a plain `<img>` with `object-fit: cover` whose parent clips it. */
export function coverStyle(placement) {
  const position = `${placement.x}% ${placement.y}%`;
  return { objectFit: "cover", objectPosition: position, transformOrigin: position, transform: `scale(${placement.scale})` };
}

/**
 * Inline style for an `<img>` whose parent does not clip (thumbnails, chat avatars):
 * `object-view-box` crops inside the element. Where it is unsupported (Firefox) the
 * caller falls back to `coverPlacement` without the scale.
 */
export function viewBoxStyle(crop, imageW, imageH) {
  const pct = n => `${round2(Math.max(0, n) * 100)}%`;
  const inset = [
    crop.y / imageH,
    1 - (crop.x + crop.width) / imageW,
    1 - (crop.y + crop.height) / imageH,
    crop.x / imageW
  ].map(pct).join(" ");
  return { objectFit: "cover", objectViewBox: `inset(${inset})` };
}

function round(n) {
  return Math.round(n * 10000) / 10000;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}
