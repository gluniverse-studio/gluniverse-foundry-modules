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
  normal:  Object.freeze({ w: 218, h: 34, strip: 36 }),
  next:    Object.freeze({ w: 250, h: 46, strip: 78 }),
  active:  Object.freeze({ w: 300, h: 102, strip: 264, foot: 36 }),
  boss:    Object.freeze({ w: 270, h: 58, strip: 104 }),
  delayed: Object.freeze({ w: 230, h: 40, strip: 86 }),
  down:    Object.freeze({ w: 218, h: 28, strip: 66 }),
  // A boss's other sizes: the Supreme tier, an extra turn (either tier), and
  // each of them on its turn. Rows of the same table so the eye band is
  // composed for the box the row is really drawn in.
  bossSupreme:       Object.freeze({ w: 284, h: 64, strip: 110 }),
  bossExtra:         Object.freeze({ w: 258, h: 52, strip: 98 }),
  activeBoss:        Object.freeze({ w: 300, h: 110, strip: 264, foot: 36 }),
  activeBossSupreme: Object.freeze({ w: 300, h: 116, strip: 264, foot: 36 }),
  activeBossExtra:   Object.freeze({ w: 300, h: 106, strip: 264, foot: 36 })
});

/** How far the eye strip runs past the slab's end, fading, toward the screen edge. */
export const STRIP_BLEED = 14;

/**
 * The eye band, in face-frame terms: the crop is `head height / headRatio` tall
 * and the eye line sits at `eyeLine` of it. Later turns need a small face,
 * the larger upcoming rows show a tighter band, the active one a panorama.
 */
export const EYE_FRAMES = Object.freeze({
  face:     Object.freeze({ headRatio: 1.26, eyeLine: 0.43 }),
  normal:   Object.freeze({ headRatio: 3.0, eyeLine: 0.43 }),
  expanded: Object.freeze({ headRatio: 1.75, eyeLine: 0.45 })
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

/** Walk visible rows starting at the active combatant. Consume NEXT only
 * after the host accepts the row, so a hidden actor never takes the slot. */
export function nextCandidate(row, activeId, hasNext) {
  return !hasNext && !row.defeated && row.id !== activeId;
}

/** The active portrait gets its own line above the name and health. */
export const portraitHeight = box => box.h - (box.foot ?? 0);

const STRIP_OF = Object.freeze({ normal: CARD_BOX.normal, expanded: CARD_BOX.active });

/**
 * The two boxes one card's eye band is composed for: the row it rests in and
 * the row it takes on its turn. The order is `cardKind`'s: down, then delayed,
 * then a boss by tier. Without it every row was framed for the ordinary box,
 * and the eye line sat high on a boss and low in the dock.
 */
export function stripBoxes(card = {}) {
  const tier = !card.boss ? "" : card.bossTurn ? "Extra" : card.boss.tier === "supreme" ? "Supreme" : "";
  const expanded = card.boss ? CARD_BOX[`activeBoss${tier}`] : CARD_BOX.active;
  const normal = card.defeated ? CARD_BOX.down
    : card.delayed ? CARD_BOX.delayed
    : card.boss ? CARD_BOX[`boss${tier}`]
    : card.next ? CARD_BOX.next : CARD_BOX.normal;
  return { normal, expanded };
}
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
 * The mask centre is stated where the stylesheet applies it: on the portrait's
 * own box, BEFORE its `scale()`. The head's place on screen is taken back
 * through that scale about the crop point, or the mask lands `scale` times too
 * far from it and fades the face it was centred for.
 *
 * @param {object|null|undefined} entry
 * @param {{dpr?: number, edge?: "left"|"right", boxes?: {normal: object, expanded: object}}} [options]
 *   device pixels per CSS px, for the upscale bound; the rail's edge (the bleed
 *   and the cut swap sides on a left rail, and the art is never mirrored, so the
 *   crop moves instead); and the card's two boxes (`stripBoxes`).
 */
export function eyeFrames(entry, { dpr = 1, edge = "right", boxes = STRIP_OF } = {}) {
  if (!entry || !(entry.w > 0) || !(entry.h > 0)) return null;
  const subject = entry.k === "s"
    ? entry
    : entry.k === "f"
      ? { ...entry, k: "s", b: [0, 0, 1, 1] }
      : null;
  const head = subject ? headBox(subject) : null;
  const frames = { mask: {} };
  for (const mode of ["normal", "expanded"]) {
    const box = boxes[mode] ?? STRIP_OF[mode];
    const stripW = box.strip, stripH = portraitHeight(box);
    const shot = box === CARD_BOX.normal ? EYE_FRAMES.face : EYE_FRAMES[mode];
    let crop = subject ? cropFor(subject, { aspect: stripW / stripH, ...shot }, { eyes: true }) : null;
    if (crop) crop = boundUpscale(crop, shot.eyeLine, entry, stripH * dpr);
    else crop = topBand(entry, stripW / stripH);
    const wrapW = stripW + STRIP_BLEED;
    const placement = coverPlacement(bleedCrop(crop, stripW, edge, entry.w), entry.w, entry.h, wrapW, stripH);
    frames[mode] = placement;
    const centre = head
      ? projectCover(placement, head.x + head.width / 2, head.y + head.height / 2, entry.w, entry.h, wrapW, stripH)
      : { x: eyeOffset(stripW, edge), y: stripH / 2 };
    const local = (drawn, origin) => origin + (drawn - origin) / (placement.scale || 1);
    frames.mask[mode] = {
      x: round1(local((centre.x / wrapW) * 100, placement.x)),
      y: round1(local((centre.y / stripH) * 100, placement.y))
    };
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
 * How far into the wrap (strip plus bleed) the eyes' midpoint sits, in CSS px
 * from the wrap's left. On a right rail the strip leads and the bleed trails;
 * on a left rail the bleed is on the left and the cut eats the strip's right,
 * so the eyes sit the same distance from the cut, measured the other way.
 */
function eyeOffset(stripW, edge) {
  return edge === "left" ? STRIP_BLEED + (1 - EYE_X) * stripW : EYE_X * stripW;
}

/**
 * The strip's crop, carried on into the bleed: the eyes move from the crop's
 * centre to their place in the wrap, and the crop runs on to the wrap's faded
 * end. The art is never mirrored; only where the window sits on it changes.
 */
function bleedCrop(crop, stripW, edge = "right", imageW = Infinity) {
  const perPx = crop.width / stripW;
  const width = (stripW + STRIP_BLEED) * perPx;
  const x = crop.x + crop.width / 2 - eyeOffset(stripW, edge) * perPx;
  // Held inside the art on the cut's side only; the far end may run out under
  // the bleed's fade, where the strip's bed shows instead.
  return { x: edge === "left" ? Math.min(imageW - width, x) : Math.max(0, x), y: crop.y, width, height: crop.height };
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

/** The side glyph seals the join between initiative and name. The broken
 * diamond keeps its shape on either edge of the screen. */
export function medallion(kind) {
  const glyph = MEDAL_GLYPH[kind] ?? MEDAL_GLYPH.neutral;
  return '<svg viewBox="0 0 40 40" aria-hidden="true" focusable="false">'
    + '<path class="gluni-card-medal-disc" d="M20 0 40 20 20 40 0 20Z"/>'
    + '<path class="gluni-card-medal-ring" d="M17 5 2 20 17 35M23 35 38 20 23 5"/>'
    + glyph + "</svg>";
}

/** A notch per listed turn, starting at noon. Beyond 24, adjacent marks
 * merge at HUD scale so the dial becomes continuous. The text stays exact.
 * Use only the order already filtered for this viewer. */
export function roundDial(order) {
  const count = order?.count ?? 0;
  if (!Number.isInteger(count) || count < 1 || !Number.isInteger(order.index)) return "";
  const index = clamp(order.index, 1, count);
  const notch = count <= 24 ? 0.025 * count : 0;
  const ring = (part, dash) => `<circle class="gluni-dial-${part}" cx="30" cy="30" r="26" pathLength="${count}" stroke-dasharray="${dash}"/>`;
  const ticks = `${1 - notch} ${notch}`;
  return '<svg class="gluni-round-dial" viewBox="0 0 60 60" aria-hidden="true" focusable="false">'
    + '<g transform="rotate(-90 30 30)">'
    + '<circle class="gluni-dial-index" cx="30" cy="30" r="21" pathLength="36" stroke-dasharray="0.22 0.78"/>'
    + '<circle class="gluni-dial-quarter" cx="30" cy="30" r="21" pathLength="4" stroke-dasharray="0.046 0.954"/>'
    + ring("track", ticks)
    + (index > 1 ? ring("spent", `${index - 1 - notch} ${count}`) : "")
    + `<g transform="rotate(${360 * (index - 1) / count} 30 30)">`
    + ring("now", `${1 - notch} ${count}`)
    + '<path class="gluni-dial-hand" d="M47 30l5 -2.4v4.8Z"/>'
    + '</g></g></svg>';
}

/**
 * One reusable engraving on the acting portrait. The margins carry the
 * arcs, two rulers and the closing shutters. Nothing covers the gaze at rest.
 * ViewBox in the active portrait's coordinates, mirrored as a unit on the left.
 */
export const TURN_ENGRAVING = `
  <div class="gluni-turn-art" aria-hidden="true">
    <svg viewBox="0 0 300 66" preserveAspectRatio="none" focusable="false">
      <path class="gluni-art-bed" d="M44 0h80L93 66H44ZM300 0h-16l-31 66h47Z"/>
      <g class="gluni-art-arc">
        <circle cx="14" cy="33" r="76" stroke-width="10" stroke-dasharray="41 2 8 2 3 13" opacity=".3"/>
        <circle cx="14" cy="33" r="76" pathLength="120" stroke-width="6" stroke-dasharray=".23 .77"/>
        <circle cx="14" cy="33" r="83" stroke-width=".8" stroke-dasharray="47 3 12 2 5 3"/>
      </g>
      <g class="gluni-art-arc gluni-art-arc--outer">
        <circle cx="14" cy="33" r="88" stroke-width="2.5" stroke-dasharray="24 5 6 2 2 4"/>
        <circle cx="14" cy="33" r="69" stroke-width="3" pathLength="48" stroke-dasharray=".2 .8"/>
      </g>
      <path class="gluni-art-accent" d="M68 0h5L55 66h-5ZM298 0h2l-31 66h-2Z"/>
      <path class="gluni-art-rule" d="M77 0 59 66m237-66-31 66m-121-60h45m11 0h66m-148 54h26m116-24 6-13"/>
      <path class="gluni-art-rule" stroke-width="3" stroke-dasharray="1 3" d="M152 5h37m18 0h45M180 61h57"/>
      <path class="gluni-art-spark" d="M189 6l6-1 1-4 1 4 6 1-6 1-1 4-1-4Z"/>
      <path class="gluni-art-accent" d="M278 6h8l-2 4h-8Zm-4 7h8l-2 4h-8Zm-4 7h8l-2 4h-8Z"/>
      <path class="gluni-art-slit" d="M-70 -5H102L66 71H-70ZM370 -5H289L253 71H370Z"/>
    </svg>
    <i></i>
  </div>`;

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
  // A row another feature draws at a boss's size (core/rail-decor.mjs) is that box.
  if (card.boss || card.decor?.size === "boss") return "boss";
  return "normal";
}

/** How many condition chips hang under the active card before the rest fold into a count. */
export const CONDITION_CHIP_MAX = 4;
