/**
 * PF2e HUD — class kits, marking a quarry: its stages and its timing.
 *
 * Marking is the gauge's own quarry slot (kits/view.mjs QUARRY), never an
 * object beside the rail. The slot is an EYE WINDOW: the quarry's eyes in a
 * narrow band, held by four corner brackets in the tone (the reticle, drawn
 * as HUD parts). A press PRESENTS the target there: its eyes dim and grey,
 * the brackets open wide, the name dim. Only PF2e's answer (the effect
 * exists) commits it. A press with no single target says so in the slot; a
 * mark that never lands lets the presented target go.
 *
 * The commit of a mark the player pressed for is a HERO BEAT first (RULES
 * 11 and 12): the instrument itself transforms. The slot's window unfolds
 * into a quarry card the width of the gauge, standing on it (kits/view.mjs
 * QHERO); a band of the tone's light runs along the 115° cut and lights
 * the eyes; the brackets close in from the card's corners and lock on
 * them; a glint crosses the eye line; the name sits under it in the rail's
 * own type with the small QUARRY tag. Then the card folds back into the
 * window it came out of, and a spectral wisp of the tone (kits/scent.mjs,
 * WebGL; a CSS afterimage without it) trails the fold and thins away. The
 * slot's own commit plays as the fold lands: the brackets snap shut and
 * the tag stamps. No poster type, no slash.
 *
 * The steps are stated here once, because four files agree on them: the
 * stylesheet plays them (drive.mjs writes the fractions), kits/moments.mjs
 * times the sound, kits/act.mjs the slot's return and the wisp.
 *
 * Pure.
 */

import { cropFor } from "../../../core/face-frame-math.mjs";

/** The press: the target is presented in the slot (and a refusal lets it go)
 *  over one small state change. */
export const PRESENT = Object.freeze({ length: "--gl-d-brisk", fallback: 260 });

/**
 * The slot's commit, once PF2e has the mark (the `mark` beat):
 *
 *   stamp   the brackets have snapped shut on the eyes and the tag stamps
 *           (the sound lands here)
 *   land    done: the slot is the model's again
 */
export const MARK = Object.freeze({ length: "--gl-d-move", fallback: 420, stamp: 0.45, land: 1 });

/**
 * The hero beat, before the slot's commit (fractions of one --gl-d-cinematic):
 *
 *   open   the window has unfolded into the card, the eyes still unlit;
 *          the light starts along the cut and the name comes in, dim (the
 *          slot's own presented step)
 *   lock   the light has crossed the eyes, the brackets lock on them, the
 *          glint crosses the eye line, the name brightens and the tag stamps
 *          (the sound lands)
 *   fold   the hold ends: the card folds back into the slot's window, the
 *          wisp trailing it; the slot's own commit starts here
 *
 * The open and the lock keep the splash's pace (about 140 and 340 ms in);
 * the length goes to the hold, so the name is on the card for about 0.9 s,
 * long enough to be read, while everything before it stays quick.
 */
export const HERO = Object.freeze({ length: "--gl-d-cinematic", fallback: 1200, open: 0.12, lock: 0.28, fold: 0.85 });

/** The wisp the fold leaves (kits/scent.mjs): its length, from the fold. */
export const SCENT = Object.freeze({ length: "--gl-d-glide", fallback: 540 });

/** A press with no single target: the slot says "Target one creature" long
 *  enough to be read, then is the model's again. */
export const DENY = Object.freeze({ length: "--gl-d-cinematic", fallback: 1200 });

/** The stages the slot is drawn in while a mark stands (`data-stage`). */
export const MARK_STAGES = Object.freeze(["present", "pin", "deny", "refused"]);

/* ── the eyes: where the window and the band crop the quarry's art ──
   Aimed by the suite's face locator (core/face-frame.mjs, docs/FACE_FRAME.md)
   when it has the art: `cropFor(entry, frame, { eyes: true })` puts the crop
   on the eye line the locator found (else on the head box's usual eye line),
   scaled from the head. With no entry, or nothing found in the art, the
   stylesheet's own crop stands (50% 38%, cover). The host hands the entry in
   (`faceOf`); this file only measures, so the preview and the check run it. */

/**
 * The two boxes the eyes are drawn in, CSS px, and the shot in each, in
 * face-frame terms (the crop is `head height / headRatio` tall, the eye line
 * at `eyeLine` of it). The window is the slot's face (30 x 16 less its 1px
 * inset): the eyes and the bridge between them. The band is the card's
 * (the gauge's width by `--gph-qband`): brow to mouth, the eye line where the
 * locked brackets and the glint sit (48%).
 */
export const EYE_SHOT = Object.freeze({
  win: Object.freeze({ w: 28, h: 14, headRatio: 2.4, eyeLine: 0.5 }),
  band: Object.freeze({ w: 268, h: 84, headRatio: 1.7, eyeLine: 0.48 }),
});

/** The most a source pixel is enlarged, in device pixels, before the crop
 *  widens instead (the initiative rail's bound: a small token cropped to the
 *  eyes is otherwise a blur). */
export const EYE_UPSCALE = 2;

const clampN = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const r2 = (n) => Math.round(n * 100) / 100;

/** Widen `crop` about its eye line until no source pixel is drawn larger
 *  than EYE_UPSCALE device pixels, as far as the image allows. */
function bound(crop, shot, entry, dpr) {
  const up = (shot.h * dpr) / crop.height;
  const grow = Math.min(up / EYE_UPSCALE, entry.w / crop.width, entry.h / crop.height);
  if (!(up > EYE_UPSCALE) || !(grow > 1)) return crop;
  const width = crop.width * grow, height = crop.height * grow;
  const ex = crop.x + crop.width / 2, ey = crop.y + crop.height * shot.eyeLine;
  return { x: clampN(ex - width / 2, 0, entry.w - width), y: clampN(ey - height * shot.eyeLine, 0, entry.h - height), width, height };
}

/**
 * The background that shows `crop` of a `W` x `H` image in a `bw` x `bh`
 * box: the crop fills the box (its tighter axis) and its centre lands on the
 * box's, as far as the image covers the box. As inline CSS, in percent of
 * the box, so it holds at any zoom.
 */
export function backgroundFor(crop, W, H, bw, bh) {
  const s = Math.max(bw / crop.width, bh / crop.height, bw / W, bh / H);
  const dw = W * s, dh = H * s;
  const pos = (box, drawn, centre) => {
    const free = box - drawn;
    if (Math.abs(free) < 1e-6) return 50;
    return clampN(box / 2 - centre * s, free, 0) / free * 100;
  };
  const x = pos(bw, dw, crop.x + crop.width / 2), y = pos(bh, dh, crop.y + crop.height / 2);
  return `background-size:${r2((dw / bw) * 100)}% ${r2((dh / bh) * 100)}%;background-position:${r2(x)}% ${r2(y)}%`;
}

/**
 * The eye crops for one piece of art, `{ win, band }` as inline CSS, from a
 * face-locator entry. A framed token (`k: "f"`, its ring baked in) is all
 * head; art where nothing was found (`k: "n"`), or no entry yet, gives null,
 * and the stylesheet's crop stands.
 */
export function eyeCrops(entry, { dpr = 1 } = {}) {
  if (!entry || !(entry.w > 0) || !(entry.h > 0)) return null;
  const subject = entry.k === "s" ? entry : entry.k === "f" ? { ...entry, k: "s", b: [0, 0, 1, 1] } : null;
  if (!subject) return null;
  const out = {};
  for (const [key, shot] of Object.entries(EYE_SHOT)) {
    let crop = null;
    try { crop = cropFor(subject, { aspect: shot.w / shot.h, headRatio: shot.headRatio, eyeLine: shot.eyeLine }, { eyes: true }); } catch { crop = null; }
    if (!crop || !(crop.width > 0) || !(crop.height > 0)) return null;
    out[key] = backgroundFor(bound(crop, shot, entry, Math.max(1, dpr)), entry.w, entry.h, shot.w, shot.h);
  }
  return out;
}

/**
 * The quarry kit with its eye crops: the quarry in the slot (`quarry.eyes`)
 * and the card of a mark standing (`marking.card.eyes`), each from
 * `faceOf(src)`, which answers the locator's entry for an image or nothing.
 * Pure; the kit is copied, never changed.
 */
export function withEyes(kit, faceOf, opts) {
  if (typeof faceOf !== "function") return kit;
  const of = (img) => (img ? eyeCrops(faceOf(img), opts) : null);
  /* the thaumaturge's EV slot is the same window (kits/exploit.mjs): the
     mark's eyes at rest, the presented card's while an exploit stands */
  if (kit?.id === "thaum") {
    let out = kit;
    const u = kit.up?.at, c = kit.exploiting?.card;
    const ue = u ? of(u.img) : null, ce = c ? of(c.img) : null;
    if (ue) out = { ...out, up: { ...kit.up, eyes: ue } };
    if (ce) out = { ...out, exploiting: { ...kit.exploiting, card: { ...c, eyes: ce } } };
    return out;
  }
  if (kit?.id !== "quarry") return kit;
  let out = kit;
  const q = kit.quarry, c = kit.marking?.card;
  const qe = q ? of(q.img) : null, ce = c ? of(c.img) : null;
  if (qe) out = { ...out, quarry: { ...q, eyes: qe } };
  if (ce) out = { ...out, marking: { ...kit.marking, card: { ...c, eyes: ce } } };
  return out;
}
