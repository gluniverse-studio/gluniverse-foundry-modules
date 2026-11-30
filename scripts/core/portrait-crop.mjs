/**
 * Portrait crops: the one geometry the sheet's framing window edits in.
 *
 * A crop is the part of an image a surface shows, `{ x, y, w, h }` in the
 * image's own pixels, shaped like the surface's box. It is never held to the
 * image: a crop may run past any edge, or be larger than the picture (the
 * surface's bed shows there), which is what lets a GM place art anywhere.
 *
 * Every surface stores its frame in its own terms, so each has a pair here:
 * `xToCrop` reads a stored frame back as a crop, `cropToX` writes one. All
 * are exact inverses, and all are linear in position, so a drag moves the art
 * the same distance at any zoom and a zoom about a point keeps that point
 * still. Pure: no DOM, no Foundry.
 */

/** How far a crop may zoom, as the crop's width over the image's width. */
export const CROP_ZOOM = Object.freeze({ min: 1 / 40, max: 12 });

const finite = (n, d = 0) => (Number.isFinite(n) ? n : d);
const r4 = (n) => Math.round(n * 1e4) / 1e4;
/** Stored frames keep six places: at a wide zoom four put the crop's edge a pixel off. */
const r6 = (n) => Math.round(n * 1e6) / 1e6;

/** A crop of `aspect` (w / h) whose width is `w`, centred on (cx, cy). */
export function cropAround(cx, cy, w, aspect) {
  const h = w / aspect;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/** The crop's width held to CROP_ZOOM, about its own centre. */
export function holdZoom(crop, img) {
  const iw = img?.w > 0 ? img.w : 1;
  const w = Math.min(iw * CROP_ZOOM.max, Math.max(iw * CROP_ZOOM.min, crop.w));
  if (w === crop.w) return crop;
  const aspect = crop.w / crop.h;
  return cropAround(crop.x + crop.w / 2, crop.y + crop.h / 2, w, aspect);
}

/**
 * Zoom by `factor` (above 1 zooms in) about the image point (u, v): that
 * point stays where it is on screen. The anchor is the cursor, or the crop's
 * centre from a slider, so a zoom never slides the subject away.
 */
export function zoomAbout(crop, factor, u, v, img) {
  if (!(factor > 0)) return crop;
  const iw = img?.w > 0 ? img.w : 1;
  const w = Math.min(iw * CROP_ZOOM.max, Math.max(iw * CROP_ZOOM.min, crop.w / factor));
  const k = crop.w / w;
  return { x: u - (u - crop.x) / k, y: v - (v - crop.y) / k, w, h: crop.h / k };
}

/** Move the crop by (du, dv) image pixels. */
export const panBy = (crop, du, dv) => ({ ...crop, x: crop.x + du, y: crop.y + dv });

/** The smallest crop of `aspect` that shows the whole picture, centred. */
export function fitCrop(img, aspect) {
  const w = Math.max(img.w, img.h * aspect);
  return cropAround(img.w / 2, img.h / 2, w, aspect);
}

/** The largest crop of `aspect` the picture fills, centred (a cover fit). */
export function fillCrop(img, aspect) {
  const w = Math.min(img.w, img.h * aspect);
  return cropAround(img.w / 2, img.h / 2, w, aspect);
}

/**
 * Move a crop so the image point (u, v) lands at (gx, gy), fractions of the
 * crop: the eyes onto a surface's eye line, at the zoom the crop already has.
 */
export function placePoint(crop, u, v, gx, gy) {
  return { ...crop, x: u - gx * crop.w, y: v - gy * crop.h };
}

/** Same crop, within a hair (what a save that changed nothing looks like). */
export function sameCrop(a, b, img) {
  if (!a || !b) return a === b;
  const tol = Math.max(1e-6, (img?.w > 0 ? img.w : 1) * 1e-4);
  return ["x", "y", "w"].every((k) => Math.abs(a[k] - b[k]) <= tol);
}

/* ── the initiative rail: an <img> fitted into the strip ───────────────────
   `object-position` p and `transform-origin` p (percent), then
   `translate(t) scale(S)`: image point u lands on screen at
   B·p + t·B + S·(u·s0 − D·p), where s0 is the fit's scale and D the drawn
   size. The eye frames the locator writes are a cover fit with p and no
   translate. A frame written here is a contain fit with p at 50%: the whole
   picture is inside the element, so nothing is cut away however far it is
   moved or zoomed out (a cover fit clips the art to the element's box), and
   position is the translate alone, with no zoom at which it stops meaning
   anything. `contain` picks the fit. */

const coverAxes = (img, box, contain = false) => {
  const s0 = (contain ? Math.min : Math.max)(box.w / img.w, box.h / img.h);
  return { s0, dw: img.w * s0, dh: img.h * s0 };
};

export function coverToCrop(frame, img, box, { contain = false } = {}) {
  const { s0, dw, dh } = coverAxes(img, box, contain);
  const S = finite(+frame?.scale, 1) > 0 ? +frame.scale : 1;
  const px = finite(+frame?.x, 50) / 100, py = finite(+frame?.y, 50) / 100;
  const tx = finite(+frame?.tx) / 100, ty = finite(+frame?.ty) / 100;
  const edge = (p, t, B, D) => (D * p - (B * p + t * B) / S) / s0;
  return { x: edge(px, tx, box.w, dw), y: edge(py, ty, box.h, dh), w: box.w / (S * s0), h: box.h / (S * s0) };
}

export function cropToCover(crop, img, box, { contain = false } = {}) {
  const { s0, dw, dh } = coverAxes(img, box, contain);
  const S = box.w / (crop.w * s0);
  const t = (L, B, D) => (-0.5 - (S * (L * s0 - D / 2)) / B) * 100;
  return { x: 50, y: 50, scale: r6(S), tx: r6(t(crop.x, box.w, dw)), ty: r6(t(crop.y, box.h, dh)) };
}

/* ── the PF2e HUD's plinth: a contained background, standing on the foot ──
   `background-size: contain` at 50% 100%, `transform-origin: 50% 100%`,
   then `translate(dx%, dy%) scale(z)` (styles/pf2e-rail.css `.gph-img`). */

const containAxes = (img, box) => {
  const s0 = Math.min(box.w / img.w, box.h / img.h);
  return { s0, dw: img.w * s0, dh: img.h * s0 };
};

export function containToCrop(frame, img, box) {
  const { s0, dw, dh } = containAxes(img, box);
  const z = finite(+frame?.scale, 1) > 0 ? +frame.scale : 1;
  const dx = finite(+frame?.x) / 100, dy = finite(+frame?.y) / 100;
  const X = box.w / 2 - (box.w / 2 + dx * box.w) / z;
  const Y = box.h - (box.h + dy * box.h) / z;
  return { x: (X - (box.w - dw) / 2) / s0, y: (Y - (box.h - dh)) / s0, w: box.w / (z * s0), h: box.h / (z * s0) };
}

export function cropToContain(crop, img, box) {
  const { s0, dw, dh } = containAxes(img, box);
  const z = box.w / (crop.w * s0);
  const X = (box.w - dw) / 2 + crop.x * s0;
  const Y = box.h - dh + crop.y * s0;
  return {
    x: r4((-100 * (box.w / 2 + z * (X - box.w / 2))) / box.w),
    y: r4((-100 * (box.h + z * (Y - box.h))) / box.h),
    scale: r4(z),
  };
}

/* ── the stream's roll card: a focus in image widths ───────────────────── */

export const focusToCrop = (focus, img, aspect) => ({ x: focus.x * img.w, y: focus.y * img.w, w: focus.w * img.w, h: (focus.w * img.w) / aspect });

export const cropToFocus = (crop, img) => ({ x: r4(crop.x / img.w), y: r4(crop.y / img.w), w: r4(crop.w / img.w) });
