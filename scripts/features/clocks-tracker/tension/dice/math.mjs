/**
 * Tension Dice — the maths every other module shares. Pure: three's vector
 * classes and nothing else, so the check tool runs it under plain Node.
 *
 * The one thing here the feature cannot afford to get wrong is `faceFix`: the
 * rotation that relabels a die after its fall has been simulated, so the face
 * the GM rolled is the face that ends up (ADR 0015). It must be a symmetry of
 * the cube, or the die drawn and the body simulated stop being the same shape.
 */
import { Vector3, Quaternion } from "./three.mjs";

export const V3 = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
export const UP = Object.freeze(V3(0, 1, 0));
export const QY = (a) => new Quaternion().setFromAxisAngle(UP, a);
export const D2R = Math.PI / 180;

export const c01 = (u) => Math.max(0, Math.min(1, u));
export const lerp = (a, b, u) => a + (b - a) * u;
export const smooth = (u) => { u = c01(u); return u * u * (3 - 2 * u); };
export const smoother = (u) => { u = c01(u); return u * u * u * (u * (6 * u - 15) + 10); };
export const backOut = (u) => { u = c01(u); const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * (u - 1) ** 3 + c1 * (u - 1) ** 2; };
export const cubicOut = (u) => 1 - (1 - c01(u)) ** 3;
export const cubicIn = (u) => c01(u) ** 3;

/** A replay's clock with a hitstop in it: time stands still for `hold` at `at`. */
export const warp = (t, at, hold, after = 1) => (at < 0 || t < at ? t : t < at + hold ? at : at + (t - at - hold) * after);

/** A seeded generator (mulberry32). Every path a die takes comes from one of these, never from Math.random. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A 32-bit seed from a few integers. */
export function mixSeed(...parts) {
  let h = 0x811c9dc5;
  for (const p of parts) { h ^= (Number(p) || 0) >>> 0; h = Math.imul(h, 0x01000193); h ^= h >>> 15; }
  return h >>> 0;
}

/** A face's outward normal in the die's own frame. Opposite faces sum to seven. */
export const FACE_NORMAL = Object.freeze({
  1: Object.freeze(V3(0, 1, 0)), 6: Object.freeze(V3(0, -1, 0)),
  3: Object.freeze(V3(1, 0, 0)), 4: Object.freeze(V3(-1, 0, 0)),
  2: Object.freeze(V3(0, 0, 1)), 5: Object.freeze(V3(0, 0, -1)),
});
/** A legal face. 0 is a sealed die (a roll whose faces this viewer may not see): the seal on every side. */
export const isFace = (v) => Number.isInteger(v) && v >= 1 && v <= 6;
/** The face a die is modelled with when it is asked to show `v`: sealed dice are posed as a 2 (every side is alike). */
export const poseFace = (v) => (isFace(v) ? v : 2);

/** The cube's 24 rotations. */
export const ROT24 = (() => {
  const gens = [new Quaternion().setFromAxisAngle(V3(1, 0, 0), Math.PI / 2), new Quaternion().setFromAxisAngle(V3(0, 1, 0), Math.PI / 2)];
  const out = [new Quaternion()];
  for (let i = 0; i < out.length; i++) for (const g of gens) {
    const q = out[i].clone().multiply(g);
    if (!out.some((o) => Math.abs(o.dot(q)) > 0.999)) out.push(q);
  }
  return out;
})();

/** The axis-aligned orientation nearest to q (same hemisphere). */
export function snapQuat(q) {
  let best = ROT24[0], bd = -1;
  for (const r of ROT24) { const d = Math.abs(q.dot(r)); if (d > bd) { bd = d; best = r; } }
  const o = best.clone();
  if (o.dot(q) < 0) o.set(-o.x, -o.y, -o.z, -o.w);
  return o;
}

/** Which value is up under q, and how squarely (1 = flat). */
export function upOf(q) {
  let value = 1, dot = -2;
  const v = V3();
  for (let i = 1; i <= 6; i++) { const y = v.copy(FACE_NORMAL[i]).applyQuaternion(q).y; if (y > dot) { dot = y; value = i; } }
  return { value, dot };
}

/** The die's own axis that points up under q, rounded to the cube. */
export function upAxis(q) {
  const l = V3(0, 1, 0).applyQuaternion(q.clone().invert());
  const ax = Math.abs(l.x), ay = Math.abs(l.y), az = Math.abs(l.z), a = V3();
  if (ay >= ax && ay >= az) a.y = Math.sign(l.y) || 1; else if (ax >= az) a.x = Math.sign(l.x) || 1; else a.z = Math.sign(l.z) || 1;
  return { axis: a, dot: l.dot(a) };
}

/** q with its lean taken out: the nearest orientation that lies exactly on a face, its turn about the vertical kept. */
export function flatten(q) {
  const world = upAxis(q).axis.applyQuaternion(q);
  return new Quaternion().setFromUnitVectors(world, UP).multiply(q).normalize();
}

/** `value` up, turned by quarter turns: a seated die's orientation in its Socket's frame. */
export function seatQuat(value, turn = 0) {
  return QY((turn * Math.PI) / 2).multiply(new Quaternion().setFromUnitVectors(FACE_NORMAL[poseFace(value)], UP));
}

/**
 * The relabel (ADR 0015). A path was simulated and came to rest with the die's
 * own `axis` up; multiply every frame's rotation by this on the right and the
 * face `value` is the one up instead. It is one of ROT24, so the cube the
 * physics ran is still the cube that is drawn.
 */
export function faceFix(value, axis) {
  return new Quaternion().setFromUnitVectors(FACE_NORMAL[poseFace(value)], axis);
}

/**
 * The frame where a fall is broken: the first hard change of vertical speed on
 * the way down (-1: none). `ys` are heights sampled at the pre-run's rate.
 */
export function hitFrame(ys, from = 1) {
  for (let i = Math.max(1, from); i < ys.length - 1; i++) {
    const v0 = ys[i] - ys[i - 1], v1 = ys[i + 1] - ys[i];
    if (v0 < -0.008 && v1 - v0 > 0.015) return i;
  }
  return -1;
}

/** A pose between two recorded frames. */
export function sampleFrames(frames, f, outP, outQ) {
  const n = frames.length, x = Math.max(0, Math.min(n - 1, f)), i = Math.floor(x), j = Math.min(n - 1, i + 1), u = x - i;
  outP.copy(frames[i].p).lerp(frames[j].p, u);
  outQ.copy(frames[i].q).slerp(frames[j].q, u);
}
