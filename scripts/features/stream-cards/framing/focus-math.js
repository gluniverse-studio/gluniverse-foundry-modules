/**
 * Portrait framing geometry. Pure: no DOM, no Foundry.
 *
 * A focus is the part of an image the roll card shows, as `{x, y, w}`: the crop's left edge, top edge
 * and width, all in units of the image's own width. The crop's height follows from the card's art
 * aspect, so one focus fits every card size.
 */

import { CROP_ZOOM } from "../../../core/portrait-crop.mjs";

/** The persisted 13:6 eye crop. Display slots expand about this centre as the card changes height. */
export const ART_ASPECT = 13 / 6;

/**
 * How the card frames a head from the suite locator (a head box, hair included): an eye band, the
 * Cutline rail's shot opened up for a taller strip (initiative/cutline.mjs EYE_FRAMES). The head
 * runs past the band top and bottom (headRatio over 1), the eyes sit on eyeLine, and the eyes are
 * the locator's own eye point (`cropFor(..., { eyes: true })`). headX is where the eyes sit across
 * the band: left of centre, since the 115° cut eats the band's right side.
 */
export const CARD_HEAD_FRAME = Object.freeze({ aspect: ART_ASPECT, headRatio: 1.45, eyeLine: 0.46, eyeInHead: 0.55, headX: 0.44 });

/** A MediaPipe face box (brow to chin) spans this many face heights of the band. */
export const FACE_SPAN = 1.75;
/** Where the face box's centre (about the nose) sits down the band. */
export const FACE_LINE = 0.55;

/** Zoomed detection windows, as fractions of the image's short side. */
export const TILE_FRACTIONS = [0.6, 0.4];
/** Windows only cover this much of the image from the top: faces in character art sit high. */
export const TILE_COVERAGE = 0.75;

/** The detection windows for an image, each overlapping its neighbours by half. */
export function tileWindows(width, height) {
  const windows = [];
  for (const fraction of TILE_FRACTIONS) {
    const size = Math.min(width, height) * fraction;
    const step = size / 2;
    for (let y = 0; y + size <= height * TILE_COVERAGE + 1; y += step) {
      for (let x = 0; x + size <= width + 1; x += step) windows.push({ x, y, size });
    }
  }
  return windows;
}

/**
 * Picks the face to frame from every detection across the whole image and its windows.
 * Overlapping hits merge into one face with a vote per window that saw it. A face needs a confident
 * score, or several windows agreeing on a fair one, and in tall art it must sit in the top half:
 * low hits there are nearly always armour, hands or chest plates.
 *
 * @param {{score: number, box: {x: number, y: number, width: number, height: number}}[]} detections  image pixels
 * @returns {{score: number, votes: number, box: object}|null}
 */
export function pickFace(detections, width, height) {
  const merged = [];
  for (const d of [...detections].sort((a, b) => b.score - a.score)) {
    const cx = d.box.x + d.box.width / 2;
    const cy = d.box.y + d.box.height / 2;
    const same = merged.find(m => Math.abs(m.cx - cx) < m.box.width * 0.5 && Math.abs(m.cy - cy) < m.box.height * 0.5);
    if (same) same.votes++;
    else merged.push({ score: d.score, box: d.box, cx, cy, votes: 1 });
  }
  const tall = height > width * 1.15;
  const floor = height * (tall ? 0.5 : 0.75);
  const accepted = merged.filter(m => (m.score >= 0.75 || (m.votes >= 3 && m.score >= 0.45)) && m.cy <= floor);
  accepted.sort((a, b) => b.score + 0.08 * (b.votes - 1) - (a.score + 0.08 * (a.votes - 1)));
  const best = accepted[0];
  return best ? { score: best.score, votes: best.votes, box: best.box } : null;
}

/** A crop that frames a face as an eye band: brow to mouth, a little left of centre. */
export function cropForFace(box, width, height, aspect = ART_ASPECT) {
  let h = Math.min(height, box.height * FACE_SPAN);
  let w = h * aspect;
  if (w > width) {
    w = width;
    h = w / aspect;
  }
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  return clampCrop({ x: cx - w * CARD_HEAD_FRAME.headX, y: cy - h * FACE_LINE, width: w, height: h }, width, height);
}

/** The card's framing when nothing better is known: full width, near the top. */
export function defaultCrop(width, height, aspect = ART_ASPECT) {
  let w = width;
  let h = w / aspect;
  if (h > height) {
    h = height;
    w = h * aspect;
  }
  return { x: (width - w) / 2, y: Math.min(height - h, height * 0.12), width: w, height: h };
}

export function clampCrop(crop, width, height) {
  const w = Math.min(crop.width, width);
  const h = Math.min(crop.height, height);
  return {
    x: Math.max(0, Math.min(width - w, crop.x)),
    y: Math.max(0, Math.min(height - h, crop.y)),
    width: w,
    height: h
  };
}

/** Pixel crop -> focus. */
export function toFocus(crop, width) {
  return { x: round(crop.x / width), y: round(crop.y / width), w: round(crop.width / width) };
}

/** Focus -> pixel crop, clamped to the image. */
export function fromFocus(focus, width, height, aspect = ART_ASPECT) {
  const w = focus.w * width;
  return clampCrop({ x: focus.x * width, y: focus.y * width, width: w, height: w / aspect }, width, height);
}

/**
 * The same framing, as a square: what the status card's thumbnail shows.
 *
 * A card focus is an eye band (13:6), so handing it straight to a square thumbnail would show a
 * slot of forehead and eyes pushed left. The eyes sit at a known place inside that band —
 * `CARD_HEAD_FRAME.headX` across it, `eyeLine` down it — so the square is re-struck about that
 * point instead, its side THUMB_SPAN band heights (the whole face), the eyes a little above centre.
 *
 * Still in image widths, so `placement()` takes it unchanged. `y` may exceed 1 on tall art: it is
 * measured in widths, like the focus it came from.
 */
export const THUMB_SPAN = 1.8;

export function squareFocus(focus) {
  const height = focus.w / ART_ASPECT;
  const side = Math.min(1, height * THUMB_SPAN);
  const cx = focus.x + focus.w * CARD_HEAD_FRAME.headX;
  const cy = focus.y + height * CARD_HEAD_FRAME.eyeLine;
  return {
    x: round(Math.max(0, Math.min(1 - side, cx - side / 2))),
    y: round(Math.max(0, cy - side * 0.42)),
    w: round(side)
  };
}

/**
 * A usable focus. It is not held to the picture: a GM may place the art anywhere and zoom out past
 * its edges (the sheet's Portrait Framing window, core/portrait-crop.mjs CROP_ZOOM), and the card's
 * bed shows where the art does not reach.
 */
export function isFocus(value) {
  return !!value && [value.x, value.y, value.w].every(Number.isFinite) && value.w > 0 && value.w <= CROP_ZOOM.max + 1e-4;
}

/**
 * How to place the `<img>` inside the art box for a focus, as multiples of the box width:
 * the image is `scale` box-widths wide and shifted by `left` and `top` box-widths.
 */
export function placement(focus) {
  return { scale: 1 / focus.w, left: -focus.x / focus.w, top: -focus.y / focus.w };
}

function round(n) {
  return Math.round(n * 10000) / 10000;
}
