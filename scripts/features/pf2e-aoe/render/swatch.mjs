/** A compact material sample with the function motif for the GM editor. */
import { INK_SIGNAL } from "../../../core/theme.mjs";
import { INK_HEX, SIZES } from "./look.mjs";
import { paintPattern } from "./patterns.mjs";

const RIM_DASH = Object.freeze({ dashed: [3, 2], dotted: [0.2, 1.4], chain: [2.4, 1.2], tape: [2, 2] });

/** The pattern tile tinted to `color`, on a scratch canvas from `doc`. */
function tinted(doc, id, size, color) {
  const off = doc.createElement("canvas");
  off.width = off.height = size;
  const ctx = off.getContext("2d");
  paintPattern(ctx, id, size);
  ctx.globalCompositeOperation = "source-in";
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, size, size);
  return off;
}

/**
 * Paint `look` (composeLook() output) into a 2D context `ctx` of `size`
 * device pixels square. `doc` makes the scratch canvases (a Document).
 */
export function paintSwatch(ctx, look, size, doc = globalThis.document) {
  const S = Math.max(16, Math.round(size));
  const u = S / 64; // one swatch unit: the drawing is laid out on a 64 grid
  ctx.save();
  ctx.clearRect(0, 0, S, S);

  /* The floor: the suite's raised ink, so the veil and tint read as they do
     on a dark map. */
  ctx.globalAlpha = 1;
  ctx.fillStyle = INK_SIGNAL.ink3;
  ctx.fillRect(0, 0, S, S);
  ctx.globalAlpha = look.veil;
  ctx.fillStyle = INK_HEX;
  ctx.fillRect(0, 0, S, S);
  ctx.globalAlpha = Math.min(0.9, look.fill * 1.8);
  ctx.fillStyle = look.body;
  ctx.fillRect(0, 0, S, S);

  // Show a single function sample in the profile palette.
  const motif = tinted(doc, look.pattern, S, look.hot);
  ctx.globalAlpha = 0.35;
  ctx.drawImage(motif, 0, 0);

  /* The inner edge light and the rim, inset so the swatch has a floor
     outside it like the area has on the map. */
  const inset = 7 * u;
  const w = S - inset * 2;
  ctx.globalAlpha = Math.min(1, SIZES.edgeAlpha.at(-1) * look.glow * 1.4);
  ctx.strokeStyle = look.body;
  ctx.lineWidth = 6 * u;
  ctx.strokeRect(inset + 3 * u, inset + 3 * u, w - 6 * u, w - 6 * u);

  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = INK_HEX;
  ctx.lineWidth = (look.rimPx + SIZES.keylinePx * 2) * u * 0.9;
  ctx.strokeRect(inset, inset, w, w);
  ctx.globalAlpha = look.rimAlpha;
  ctx.strokeStyle = look.rim === "tape" ? look.accent : look.hot;
  ctx.lineWidth = look.rimPx * u * 0.9;
  const dash = RIM_DASH[look.rim];
  if (dash && typeof ctx.setLineDash === "function") {
    ctx.lineCap = look.rim === "dotted" ? "round" : "butt";
    ctx.setLineDash(dash.map((d) => d * look.rimPx * u));
  }
  ctx.strokeRect(inset, inset, w, w);
  if (typeof ctx.setLineDash === "function") ctx.setLineDash([]);
  if (look.rim === "double") {
    ctx.strokeStyle = INK_HEX;
    ctx.lineWidth = look.rimPx * u * 0.35;
    ctx.strokeRect(inset, inset, w, w);
  }

  ctx.restore();
}

/** Size a <canvas> element for its CSS box and the display, then paint. */
export function paintSwatchElement(element, look) {
  if (!element?.getContext || !look) return;
  const css = Number(element.dataset?.size) || element.clientWidth || 64;
  const size = Math.round(css * Math.min(3, Math.max(1, globalThis.devicePixelRatio || 1)));
  if (element.width !== size) element.width = size;
  if (element.height !== size) element.height = size;
  // Typing a name does not change the picture. Skip the tile bake on
  // those input events as well as duplicate input/change notifications.
  const signature = JSON.stringify([size, look]);
  if (element.glAoeSwatch === signature) return;
  const ctx = element.getContext("2d");
  if (!ctx) return;
  paintSwatch(ctx, look, size, element.ownerDocument ?? globalThis.document);
  element.glAoeSwatch = signature;
  element.dataset.fn = look.fn;
  element.dataset.material = look.material;
}
