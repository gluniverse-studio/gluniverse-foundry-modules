/**
 * Stage — a backdrop prepared off the main thread.
 *
 * A module worker, started by `prepareBackdropAway` (assets.mjs) for one picture
 * and ended by it. Never listed in module.json: loaded on the page it would run
 * there. It decodes the file itself, because the decode is most of the cost and
 * the page would pay for it twice, once to read the picture and once to upload it.
 *
 *   page -> worker  { url, picture }
 *   worker -> page  { maps, image }  |  { error }
 *
 * An ImageBitmap is not scaled the way an <img> is: drawn small at "high" it is
 * sampled without mips and comes out aliased. The two scalers here are the ones
 * that match what `prepareBackdrop` gets from the page's <img>.
 */

import { ART_MAX, prepareBackdrop } from "./assets.mjs";
import { backdropReadSize } from "../light/backdrop.mjs";

/** Straight alpha, as the page uploads an <img>. */
const STRAIGHT = { premultiplyAlpha: "none" };
const mipped = (bitmap, w, h) => createImageBitmap(bitmap, { ...STRAIGHT, resizeWidth: w, resizeHeight: h, resizeQuality: "medium" });

/** The picture to upload, capped at ART_MAX on its long side. */
function capped(bitmap) {
  const k = ART_MAX / Math.max(bitmap.width, bitmap.height);
  if (k >= 1) return bitmap;
  const w = Math.max(1, Math.round(bitmap.width * k)), h = Math.max(1, Math.round(bitmap.height * k));
  if (k < 0.5) return mipped(bitmap, w, h);
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "low";
  ctx.drawImage(bitmap, 0, 0, w, h);
  return canvas.transferToImageBitmap();
}

self.addEventListener("message", async ({ data: { url, picture } }) => {
  try {
    const response = await fetch(url, { mode: "cors" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bitmap = await createImageBitmap(await response.blob(), STRAIGHT);
    const size = backdropReadSize(bitmap.width / bitmap.height);
    const { maps } = prepareBackdrop(await mipped(bitmap, size.width, size.height), picture);
    const image = await capped(bitmap);
    self.postMessage({ maps, image }, [image, ...[maps.env, maps.mid, maps.soft, maps.glow].map((m) => m.data.buffer)]);
  } catch (error) {
    self.postMessage({ error: String(error?.message ?? error) });
  }
});
