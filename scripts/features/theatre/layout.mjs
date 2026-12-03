/**
 * Theatre — how a Shot is laid out on its scene, and the colours read from it.
 *
 * A Cut makes the Shot's picture the scene background (docs/adr/0028). Every
 * picture keeps its own shape but is scaled to one area (`LAYOUT.area`), so a
 * token and the grid read the same in every Shot, and the scene is padded on a
 * Surround: near-black, carrying the picture's hue. The same reading gives
 * Limbo its glow, the hue of the Shot that was left.
 *
 * The maths here is pure (no `game`, no `canvas`), so the check tool imports it.
 * `measureSource` touches the DOM and Foundry's texture loader, and only on the
 * GM's client.
 */

import { LAYOUT, LIMBO, SURROUND } from "./constants.mjs";

/* ── OKLab (pure) ───────────────────────────────────────────────────────── */

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

/** Linear sRGB (0..1 each) → OKLab [L, a, b]. */
export function linearToOklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ];
}

/** OKLab [L, a, b] → linear sRGB (unclamped). */
export function oklabToLinear([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  ];
}

const hex2 = (v) => Math.round(Math.max(0, Math.min(1, toSrgb(Math.max(0, v)))) * 255).toString(16).padStart(2, "0");
const okHex = (lab) => `#${oklabToLinear(lab).map(hex2).join("")}`;
const validAvg = (avg) => Array.isArray(avg) && avg.length >= 3 && avg.every((v) => Number.isFinite(v));

/** The OKLab lightness of a "#rrggbb" colour (for the check). */
export function hexLightness(hexColor) {
  const v = parseInt(String(hexColor).slice(1), 16);
  if (!Number.isFinite(v)) return 0;
  const rgb = [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((c) => toLinear(c / 255));
  return linearToOklab(rgb)[0];
}

/**
 * The Surround for a picture whose average colour, in LINEAR sRGB, is `avg`:
 * near-black at a pinned lightness, keeping a fraction of the picture's hue so
 * a cold Shot's surround leans cold and a warm one warm. A missing or broken
 * average gives the fallback.
 * @param {number[]} avg  [r, g, b] linear, 0..1
 * @returns {string} "#rrggbb"
 */
export function surroundColor(avg) {
  if (!validAvg(avg)) return SURROUND.fallback;
  const [, a, b] = linearToOklab(avg.map((v) => Math.max(0, Math.min(1, v))));
  return okHex([SURROUND.lightness, a * SURROUND.chroma, b * SURROUND.chroma]);
}

/**
 * The hue Limbo glows in after leaving a picture whose average is `avg`: the
 * picture's own hue at a fixed mid lightness, its chroma raised enough to read
 * as a colour on near-black and capped so it never turns neon. A grey picture
 * gives a grey glow; a missing average gives steel.
 */
export function limboHue(avg) {
  if (!validAvg(avg)) return LIMBO.fallbackHue;
  const [, a, b] = linearToOklab(avg.map((v) => Math.max(0, Math.min(1, v))));
  const c = Math.hypot(a, b);
  const want = Math.min(0.13, c * 1.8);
  const k = c > 1e-6 ? want / c : 0;
  return okHex([0.62, a * k, b * k]);
}

/**
 * The average colour of RGBA pixel data, in linear sRGB, weighted by alpha.
 * @param {ArrayLike<number>} data  RGBA bytes
 * @returns {number[] | null}  null for fully transparent data
 */
export function averageLinear(data) {
  let r = 0, g = 0, b = 0, w = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    const a = data[i + 3] / 255;
    if (!(a > 0)) continue;
    r += toLinear(data[i] / 255) * a;
    g += toLinear(data[i + 1] / 255) * a;
    b += toLinear(data[i + 2] / 255) * a;
    w += a;
  }
  return w > 0 ? [r / w, g / w, b / w] : null;
}

/** The sRGB hex of a linear average (for a readout). */
export const linearToHex = (avg) => `#${avg.map(hex2).join("")}`;

/**
 * The scene size a picture `width` × `height` lays out at: its own shape,
 * scaled to cover LAYOUT.area world units, whole numbers, never a sliver.
 */
export function sceneSize({ width, height }) {
  const w = Number(width), h = Number(height);
  if (!(w > 0 && h > 0)) return { width: 3840, height: 2160 };
  const k = Math.sqrt(LAYOUT.area / (w * h));
  return {
    width: Math.max(LAYOUT.minSide, Math.round(w * k)),
    height: Math.max(LAYOUT.minSide, Math.round(h * k)),
  };
}

/**
 * The scene fields a Shot lays out (the background itself is written apart: it
 * lives on a Level in v14).
 */
export function shotLayout({ width, height }, color) {
  return { ...sceneSize({ width, height }), padding: LAYOUT.padding, backgroundColor: color || SURROUND.fallback };
}

/* ── Measuring a source (GM client, DOM) ────────────────────────────────── */

/** src → Promise<{ width, height, color, hue } | null> */
const _measured = new Map();

/**
 * The natural size of an image or video, its Surround and its Limbo hue.
 * Resolves to null when it cannot be loaded; a picture that loads but cannot be
 * read (a cross-origin image without CORS taints the canvas) keeps its size and
 * gets the fallback colours. Cached per source.
 * @param {string} src
 * @param {{ warn?: (...a:any[]) => void }} [o]
 */
export function measureSource(src, { warn = () => {} } = {}) {
  const key = String(src ?? "");
  if (!key) return Promise.resolve(null);
  let p = _measured.get(key);
  if (!p) {
    p = measure(key, warn).catch((e) => { warn(`could not measure ${key}`, e); return null; });
    _measured.set(key, p);
    p.then((r) => { if (!r) _measured.delete(key); });
  }
  return p;
}

async function measure(src, warn) {
  const load = globalThis.foundry?.canvas?.loadTexture ?? globalThis.loadTexture;
  if (typeof load !== "function") return null;
  const tex = await load(src);
  const bt = tex?.baseTexture;
  const el = bt?.resource?.source ?? null;
  const width = el?.videoWidth || el?.naturalWidth || bt?.realWidth || tex?.width || 0;
  const height = el?.videoHeight || el?.naturalHeight || bt?.realHeight || tex?.height || 0;
  if (!(width > 0 && height > 0)) return null;
  let avg = null;
  try {
    const n = SURROUND.thumb;
    const c = document.createElement("canvas");
    c.width = n; c.height = n;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(el, 0, 0, n, n);
    avg = averageLinear(ctx.getImageData(0, 0, n, n).data);
  } catch (e) {
    warn(`could not read the colours of ${src} (a cross-origin image needs CORS); the Surround falls back to black.`, e);
  }
  return { width, height, color: surroundColor(avg), hue: limboHue(avg) };
}
