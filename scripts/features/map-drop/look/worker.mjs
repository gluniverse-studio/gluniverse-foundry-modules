/**
 * Looks at maps away from the page, one after the other. In: { id, file | bitmap, path }.
 * Out: { id, size, name, isPrinted, squares, picture } (`picture`: a small copy) or { id, broken }.
 */
import { lookAt } from "./look.mjs";

const SIDE = 2400, SHOWN = 360;
let last = Promise.resolve();
self.onmessage = ({ data }) => { last = last.then(() => look(data)); };

const sized = ({ width, height }, most) => { const by = Math.min(1, most / Math.max(width, height)); return [Math.max(1, Math.round(width * by)), Math.max(1, Math.round(height * by))]; };

async function look({ id, file, bitmap, path }) {
  try {
    bitmap ??= await createImageBitmap(file);
    const size = { width: bitmap.width, height: bitmap.height };
    const [w, h] = sized(size, SIDE);
    const canvas = new OffscreenCanvas(w, h);
    const cx = canvas.getContext("2d", { willReadFrequently: true });
    cx.imageSmoothingQuality = "high";
    cx.drawImage(bitmap, 0, 0, w, h);
    const small = new OffscreenCanvas(...sized(size, SHOWN));
    small.getContext("2d").drawImage(canvas, 0, 0, small.width, small.height);
    bitmap.close();
    const picture = await small.convertToBlob({ type: "image/webp", quality: 0.8 });
    self.postMessage({ id, size, picture, ...lookAt(size, cx.getImageData(0, 0, w, h), path) });
  } catch (e) { self.postMessage({ id, broken: String(e?.message ?? e) }); }
}
