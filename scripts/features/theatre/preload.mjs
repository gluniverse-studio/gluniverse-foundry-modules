/**
 * Theatre — background preloading and the readiness gate.
 *
 * Every client preloads every Shot of the viewed Reel into Foundry's own
 * texture cache, so the canvas redraw a Cut causes finds its picture already
 * there and the cover is up as short a time as possible. A reveal waits for
 * its picture at most LOAD_TIMEOUT, so a broken path never holds a cut.
 */

import { warn } from "../../core/const.mjs";
import { LOAD_TIMEOUT } from "./constants.mjs";

/** src → Promise<boolean> (true = loaded). */
const _ready = new Map();

const loader = () => globalThis.foundry?.canvas?.loadTexture ?? globalThis.loadTexture ?? null;

function load(src) {
  if (!src) return Promise.resolve(false);
  let p = _ready.get(src);
  if (p) return p;
  const fn = loader();
  p = fn
    ? Promise.resolve().then(() => fn(src)).then((tex) => !!tex, (e) => { warn(`theatre | could not load ${src}`, e); return false; })
    : Promise.resolve(false);
  _ready.set(src, p);
  // A failure is not cached: the GM may fix the file and cut to it again.
  p.then((ok) => { if (!ok) _ready.delete(src); });
  return p;
}

/** Warm every src in the background (fire and forget). */
export function preloadAll(srcs) {
  for (const src of new Set((srcs ?? []).filter(Boolean))) load(src);
}

/** Resolves (never rejects) once `src` is ready or LOAD_TIMEOUT has passed. */
export function whenReady(src) {
  if (!src) return Promise.resolve(true);
  return Promise.race([
    load(src),
    new Promise((resolve) => setTimeout(() => resolve(false), LOAD_TIMEOUT)),
  ]);
}

export function clearPreloads() {
  _ready.clear();
}
