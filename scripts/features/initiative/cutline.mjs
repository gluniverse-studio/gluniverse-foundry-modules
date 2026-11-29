/**
 * GLUniverse Suite — initiative rail: the Cutline card's pure half.
 *
 * Geometry, the eye band, who may read a creature's hit points, and the small
 * pieces of markup that depend on nothing but their arguments. No `game`, no
 * DOM, no Foundry: the rail (gluniverse-initiative.mjs), the previews and
 * tests/initiative-cutline.test.mjs all load this file.
 *
 * Three places state the card's sizes and must agree: `CARD_BOX` here,
 * styles/initiative.css (`--gluni-w`, `--gluni-h`, `--gluni-strip` per state)
 * and the Aegis skin, which restates none of them.
 */

import { coverPlacement, cropFor, headBox, projectCover } from "../../core/face-frame-math.mjs";

/**
 * The slab of each card state, in CSS px: its width, its height and how wide
 * the eye strip is. A card's footprint is the slab plus the numeral's overhang
 * on the inner side.
 */
export const CARD_BOX = Object.freeze({
  normal:  Object.freeze({ w: 284, h: 50, strip: 132 }),
  active:  Object.freeze({ w: 350, h: 96, strip: 166 }),
  boss:    Object.freeze({ w: 300, h: 64, strip: 134 }),
  delayed: Object.freeze({ w: 262, h: 40, strip: 118 }),
  down:    Object.freeze({ w: 236, h: 28, strip: 84 })
});

/** How far the eye strip runs past the slab's end, fading, toward the screen edge. */
export const STRIP_BLEED = 40;

/**
 * The eye band, in face-frame terms: the crop is `head height / headRatio` tall
 * and the eye line sits at `eyeLine` of it. Resting is brow to nose; the active
 * card opens to brow to mouth. The same two numbers on every row are what keep
 * the eye line level down the rail.
 */
export const EYE_FRAMES = Object.freeze({
  normal:   Object.freeze({ headRatio: 3.0, eyeLine: 0.48 }),
  expanded: Object.freeze({ headRatio: 1.55, eyeLine: 0.41 })
});

/** Where the eyes' midpoint sits across the strip (the slab's cut eats the left of it). */
export const EYE_X = 0.52;

/** No head found: fit the art's width and centre the band this far down it. */
export const NO_HEAD_BAND = 0.22;

/**
 * The most a source pixel may be enlarged, in device pixels, before the band is
 * widened instead. A 140px token cropped brow-to-nose is a few dozen pixels
 * tall; drawn at the band's full zoom it is a blur with a hard edge round it.
 */
export const MAX_UPSCALE = 2;

const STRIP_OF = Object.freeze({ normal: CARD_BOX.normal, expanded: CARD_BOX.active });
const round1 = n => Math.round(n * 10) / 10;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/**
 * The eye-band frame for one piece of art, in the rail's own terms
 * (`object-position` percent and a `scale()` per mode), plus where the head
 * lands in each box (a boss's portrait mask centres on it).
 *
 * `entry` is a face-frame entry. With an eye line (`e`) the band sits on the
 * eyes; a head box alone puts it where eyes usually are in a head; art that is
 * already a framed token (`k: "f"`) is treated as all head; and with nothing
 * found (`k: "n"`) the band is the top of the art. Null only when the entry has
 * no size, which leaves the stylesheet's default frame in charge.
 *
 * @param {object|null|undefined} entry
 * @param {{dpr?: number}} [options] device pixels per CSS px, for the upscale bound
 */
export function eyeFrames(entry, { dpr = 1 } = {}) {
  if (!entry || !(entry.w > 0) || !(entry.h > 0)) return null;
  const subject = entry.k === "s"
    ? entry
    : entry.k === "f"
      ? { ...entry, k: "s", b: [0, 0, 1, 1] }
      : null;
  const head = subject ? headBox(subject) : null;
  const frames = { mask: {} };
  for (const [mode, box] of Object.entries(STRIP_OF)) {
    const { strip: stripW, h: stripH } = box;
    const shot = EYE_FRAMES[mode];
    let crop = subject ? cropFor(subject, { aspect: stripW / stripH, ...shot }, { eyes: true }) : null;
    if (crop) crop = boundUpscale(crop, shot.eyeLine, entry, stripH * dpr);
    else crop = topBand(entry, stripW / stripH);
    const wrapW = stripW + STRIP_BLEED;
    const placement = coverPlacement(bleedCrop(crop, stripW), entry.w, entry.h, wrapW, stripH);
    frames[mode] = placement;
    const centre = head
      ? projectCover(placement, head.x + head.width / 2, head.y + head.height / 2, entry.w, entry.h, wrapW, stripH)
      : { x: stripW * EYE_X, y: stripH / 2 };
    frames.mask[mode] = { x: round1((centre.x / wrapW) * 100), y: round1((centre.y / stripH) * 100) };
  }
  return frames;
}

/** The whole width of the art, as a band centred NO_HEAD_BAND of the way down. */
function topBand(entry, aspect) {
  const height = Math.min(entry.h, entry.w / aspect);
  const width = height * aspect;
  return {
    x: (entry.w - width) / 2,
    y: clamp(entry.h * NO_HEAD_BAND - height / 2, 0, entry.h - height),
    width,
    height
  };
}

/**
 * Widens a crop that would enlarge the art past MAX_UPSCALE, about the eye
 * line, as far as the image allows. The eyes stay on their line; the band just
 * shows more face.
 */
function boundUpscale(crop, eyeLine, entry, devicePx) {
  const upscale = devicePx / crop.height;
  if (!(upscale > MAX_UPSCALE)) return crop;
  const grow = Math.min(upscale / MAX_UPSCALE, entry.w / crop.width, entry.h / crop.height);
  if (!(grow > 1)) return crop;
  const width = crop.width * grow;
  const height = crop.height * grow;
  const eyeX = crop.x + crop.width / 2;
  const eyeY = crop.y + crop.height * eyeLine;
  return {
    x: clamp(eyeX - width / 2, 0, entry.w - width),
    y: clamp(eyeY - height * eyeLine, 0, entry.h - height),
    width,
    height
  };
}

/**
 * The strip's crop, carried on into the bleed: the eyes move from the crop's
 * centre to EYE_X of the strip, and the crop runs on to the wrap's faded end.
 */
function bleedCrop(crop, stripW) {
  return {
    x: Math.max(0, crop.x - (EYE_X - 0.5) * crop.width),
    y: crop.y,
    width: crop.width * (stripW + STRIP_BLEED) / stripW,
    height: crop.height
  };
}

/* ── Hit points ──────────────────────────────────────────────────────────── */

/**
 * Where the reading changes colour: Resource Bars' ramp, stepped. Low is that
 * feature's own low-health line (anim.mjs `LOW_AT`).
 */
export const HP_STEPS = Object.freeze({ low: 0.25, mid: 0.5 });

export function hpTone(ratio) {
  return ratio <= HP_STEPS.low ? "low" : ratio <= HP_STEPS.mid ? "mid" : "ok";
}

/**
 * What this viewer may read of a combatant's hit points on the rail.
 *
 *   null              nothing to read (no bar attribute, no maximum)
 *   { hidden: true }  there is a value and this viewer may not have it
 *   { value, max, ratio, tone }
 *
 * The rail never shows more than Foundry already lets this user read: a GM
 * reads everything; a user with Observer or better on the actor can open its
 * sheet; anyone else reads it only while the token's Display Bars would draw it
 * for them without their owning it (Always, or Hovered by Anyone) and the token
 * is one they can see. A hidden reading carries NO number: nothing downstream
 * can print, measure or colour by a value it was never given.
 *
 * `view` is `{ isGM, observer, tokenVisible, modes }`; the rail resolves it.
 */
export function hpReading(bar, tokenDoc, view) {
  const max = Number(bar?.max);
  if (!bar || bar.type !== "bar" || !(max > 0)) return null;
  if (!mayReadHp(tokenDoc, view)) return { hidden: true };
  const value = clamp(Number(bar.value) || 0, 0, max);
  const ratio = value / max;
  return { value: Math.round(value), max: Math.round(max), ratio, tone: hpTone(ratio) };
}

export function mayReadHp(tokenDoc, { isGM = false, observer = false, tokenVisible = false, modes = {} } = {}) {
  if (isGM) return true;
  if (!tokenDoc || tokenDoc.isSecret) return false;
  if (observer) return true;
  if (tokenDoc.hidden || !tokenVisible) return false;
  const mode = tokenDoc.displayBars;
  return mode !== undefined && (mode === modes.ALWAYS || mode === modes.HOVER);
}

/* ── Medallion ───────────────────────────────────────────────────────────── */

const MEDAL_GLYPH = Object.freeze({
  friendly: '<path d="M20 9 22.6 17.4 31 20 22.6 22.6 20 31 17.4 22.6 9 20 17.4 17.4Z" fill="currentColor"/>',
  hostile: '<path d="M12 14H28L24 18 20 28 16 18Z" fill="currentColor"/>',
  neutral: '<path d="M20 10 30 20 20 30 10 20Z" fill="none" stroke="currentColor" stroke-width="2.4"/>',
  boss: '<path d="M10 27V14L15.5 20 20 12 24.5 20 30 14V27Z" fill="currentColor"/>',
  secret: '<path d="M15.2 16.2a4.9 4.9 0 1 1 7.5 4.1c-1.6 1-2.1 1.7-2.1 3.3h-2.9c0-2.7 1-4 2.9-5.2a2.1 2.1 0 1 0-2.6-2.2Zm2.3 9.6h3.2v3.2h-3.2Z" fill="currentColor"/>'
});

/**
 * The disposition medallion: an ink disc, a paper ring, a dashed ring in the
 * card's tone, and one glyph. Drawn, never a font icon, so it stays crisp at
 * every size the turn change tweens it through.
 */
export function medallion(kind) {
  const glyph = MEDAL_GLYPH[kind] ?? MEDAL_GLYPH.neutral;
  return '<svg viewBox="0 0 40 40" aria-hidden="true" focusable="false">'
    + '<circle class="gluni-card-medal-disc" cx="20" cy="20" r="18.5"/>'
    + '<circle class="gluni-card-medal-ring" cx="20" cy="20" r="15"/>'
    + glyph + "</svg>";
}

export function medallionKind(card) {
  if (card.mystery) return "secret";
  if (card.boss) return "boss";
  return MEDAL_GLYPH[card.disposition] ? card.disposition : "neutral";
}

/** Which CARD_BOX row a card model draws at. */
export function cardKind(card) {
  if (card.defeated && !card.active) return "down";
  if (card.active) return "active";
  if (card.delayed) return "delayed";
  if (card.boss) return "boss";
  return "normal";
}

/** How many condition chips hang under the active card before the rest fold into a count. */
export const CONDITION_CHIP_MAX = 4;
