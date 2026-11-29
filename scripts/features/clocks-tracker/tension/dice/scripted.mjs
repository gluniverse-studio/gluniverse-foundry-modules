/**
 * Tension Dice — rolls written by hand. Pure: no DOM, no engine.
 *
 * The same frames `physics.mjs` records, composed instead of simulated: a hop
 * in a Socket, the single die on the hub, the Clearing throw. They are used
 * when Rapier has not loaded (or never will), when the library holds no hop of
 * the kind a roll needs, and when the frame budget has shed `physics` so the
 * pre-run cannot stall a frame. Every path ends exactly on the face it was
 * asked for, because the face is where the path is built from.
 */
import { Quaternion } from "./three.mjs";
import { GRAVITY, SIM_HZ } from "./const.mjs";
import { V3, UP, QY, smooth, smoother, rng, flatten, seatQuat, FACE_NORMAL, poseFace } from "./math.mjs";
import { throwStart, measureThrow } from "./physics.mjs";

const DT = 1 / SIM_HZ;
const spin = (axis, angle) => new Quaternion().setFromAxisAngle(axis, angle);
const HORIZ = [V3(1, 0, 0), V3(-1, 0, 0), V3(0, 0, 1), V3(0, 0, -1)];
/** A bounce: up at `v`, back down under gravity. */
const arc = (v, t) => v * t - 0.5 * GRAVITY * t * t;
const airtime = (v) => (2 * v) / GRAVITY;

/**
 * A hop for a die seated at `lq` that must land on `value`: it jumps, turns
 * once in the air about a level axis (and by whatever more brings the face
 * up), lands, rocks once and is still. Socket units, the Socket's centre at
 * the origin.
 */
export function scriptHop(lq, value, rnd) {
  const need = FACE_NORMAL[poseFace(value)].clone().applyQuaternion(lq).round();
  let axis, extra;
  if (need.y > 0.5) { axis = HORIZ[Math.floor(rnd() * 4)]; extra = 0; }
  else if (need.y < -0.5) { axis = HORIZ[Math.floor(rnd() * 4)]; extra = Math.PI; }
  else { axis = need.clone().cross(UP).normalize(); extra = Math.PI / 2; }
  const total = extra + 2 * Math.PI, tq = spin(axis, extra).multiply(lq).normalize();
  const v0 = 13.5 + rnd() * 3, T = airtime(v0), v1 = 2.6 + rnd() * 0.8, T1 = airtime(v1), still = 0.07;
  const drift = rnd() * 6.28, dr = 0.1 + rnd() * 0.08, rock = (rnd() < 0.5 ? -1 : 1) * (0.07 + rnd() * 0.05);
  const dur = T + T1 + still, n = Math.ceil(dur * SIM_HZ) + 1, frames = [];
  for (let i = 0; i < n; i++) {
    const t = Math.min(dur, i * DT);
    let y = 0.5, q, off = 0;
    if (t < T) { const u = t / T; y += arc(v0, t); q = spin(axis, total * u).multiply(lq); off = Math.sin(Math.PI * u); }
    else if (t < T + T1) { const u = (t - T) / T1; y += arc(v1, t - T); q = spin(axis, rock * Math.sin(Math.PI * u)).multiply(tq); }
    else q = tq.clone();
    frames.push({ p: V3(Math.cos(drift) * dr * off, y, Math.sin(drift) * dr * off), q });
  }
  frames[n - 1] = { p: V3(0, 0.5, 0), q: tq.clone() };
  return { frames, n, dur: (n - 1) / SIM_HZ, value, lq: tq, land: T, scripted: true };
}

/** One die rolled from `height` onto the bare hub, landing on `value`: a fall, a bounce that turns it over, a tap. */
export function scriptHub(value, { seed = 1, height = 9 } = {}) {
  const rnd = rng((seed * 7919 + 13) >>> 0);
  const tq = QY(rnd() * 6.28).multiply(seatQuat(value, 0)).normalize();
  const vy = -(10 + rnd() * 4), t1 = (vy + Math.sqrt(vy * vy + 2 * GRAVITY * (height - 0.5))) / GRAVITY, vImp = -vy + GRAVITY * t1;
  const v1 = 0.34 * vImp, T1 = airtime(v1), v2 = 0.3 * v1, T2 = airtime(v2), still = 0.08, dur = t1 + T1 + T2 + still;
  const a = rnd() * 6.28, axis = V3(Math.cos(a), 0, Math.sin(a)), turn = (Math.PI / 2) * (1 + Math.floor(rnd() * 2)), rock = 0.09 * (rnd() < 0.5 ? -1 : 1);
  const wdir = V3(rnd() - 0.5, (rnd() - 0.5) * 0.5, rnd() - 0.5).normalize(), w = 12 + rnd() * 8;
  const qc = spin(axis, -turn).multiply(tq);                         // how it is turned as it first touches
  const x0 = (rnd() - 0.5) * 0.5, z0 = (rnd() - 0.5) * 0.5, x1 = x0 * 0.4, z1 = z0 * 0.4;
  const n = Math.ceil(dur * SIM_HZ) + 1, frames = [];
  for (let i = 0; i < n; i++) {
    const t = Math.min(dur, i * DT);
    let y = 0.5, q, s = 0;
    if (t < t1) { y = height + vy * t - 0.5 * GRAVITY * t * t; q = spin(wdir, w * (t - t1)).multiply(qc); }
    else if (t < t1 + T1) { const u = (t - t1) / T1; y += arc(v1, t - t1); q = spin(axis, -turn * (1 - smooth(u))).multiply(tq); s = u * 0.8; }
    else if (t < t1 + T1 + T2) { const u = (t - t1 - T1) / T2; y += arc(v2, t - t1 - T1); q = spin(axis, rock * Math.sin(Math.PI * u)).multiply(tq); s = 0.8 + 0.2 * u; }
    else { q = tq.clone(); s = 1; }
    frames.push({ p: V3(x0 + (x1 - x0) * s, y, z0 + (z1 - z0) * s), q });
  }
  frames[n - 1] = { p: V3(x1, 0.5, z1), q: tq.clone() };
  return { frames, n, dur: (n - 1) / SIM_HZ, value, lq: tq, lp: V3(x1, 0.5, z1), axis: FACE_NORMAL[poseFace(value)].clone(), land: t1, scripted: true };
}

/**
 * A Clearing throw with no engine: each die flies from the back of the band,
 * bounces twice, slides and stops in a place of its own. Raw frames, like the
 * simulated throw's: the faces are remapped to the roll afterwards. World
 * units; B is the dice's floor { xl, xr, zb, zf }.
 */
/** A cube's diagonal on the floor, and a little: two dice this far apart cannot overlap whatever their turn. */
const REST_APART = 1.45;
/** Push resting places apart inside the band. On a wide band nothing moves; on a narrow window's band the slots are closer than a die. */
function spread(slots, x0, x1, z0, z1) {
  for (let pass = 0; pass < 80; pass++) {
    let moved = false;
    for (let a = 0; a < slots.length; a++) for (let b = a + 1; b < slots.length; b++) {
      const A = slots[a], Bq = slots[b], dx = Bq.x - A.x, dz = Bq.z - A.z, d = Math.hypot(dx, dz);
      if (d >= REST_APART) continue;
      const push = (REST_APART - d) / 2 + 1e-3, nx = d > 1e-6 ? dx / d : 1, nz = d > 1e-6 ? dz / d : 0;
      A.x -= nx * push; A.z -= nz * push; Bq.x += nx * push; Bq.z += nz * push; moved = true;
    }
    for (const s of slots) { s.x = Math.max(x0, Math.min(x1, s.x)); s.z = Math.max(z0, Math.min(z1, s.z)); }
    if (!moved) break;
  }
}
export function scriptThrow({ seed = 1, B }) {
  const rnd = rng((seed * 101 + 3) >>> 0), start = throwStart(B, rnd);
  const width = B.xr - B.xl, zc = (B.zb + B.zf) / 2, zh = Math.max(0.2, (B.zf - B.zb) / 2 - 0.75), margin = 0.8, tracks = [];
  let end = 0;
  const slots = [];
  for (let k = 0; k < 6; k++) slots.push(V3(B.xl + margin + ((k + 0.5) * (width - 2 * margin)) / 6 + (rnd() - 0.5) * 0.24, 0.5, zc + Math.max(-zh, Math.min(zh, (k % 2 ? 0.5 : -0.5) + (rnd() - 0.5) * 0.5))));
  spread(slots, B.xl + margin, B.xr - margin, zc - zh, zc + zh);
  for (let k = 0; k < 6; k++) {
    const s = start[k], slot = slots[k];
    const vy = s.v.y, t1 = (vy + Math.sqrt(vy * vy + 2 * GRAVITY * (s.p.y - 0.5))) / GRAVITY, vImp = -vy + GRAVITY * t1;
    const v1 = (0.38 + rnd() * 0.08) * vImp, T1 = airtime(v1), v2 = 0.4 * v1, T2 = airtime(v2), Ts = 0.26 + rnd() * 0.1;
    const teff = t1 + T1 * 0.62 + T2 * 0.36 + Ts * 0.18, vh = V3((slot.x - s.p.x) / teff, 0, (slot.z - s.p.z) / teff);
    const w0 = s.w.clone().multiplyScalar(0.7), w1 = V3(w0.z, w0.y * 0.5, -w0.x).multiplyScalar(0.55), w2 = w1.clone().multiplyScalar(0.5);
    const qA = spin(w0.clone().normalize(), w0.length() * t1).multiply(s.q), qB1 = spin(w1.clone().normalize(), w1.length() * T1).multiply(qA);
    const qB2 = spin(w2.clone().normalize(), w2.length() * T2).multiply(qB1), qf = flatten(qB2), yaw = w2.y * Ts * 0.5;
    const tA = t1, tB = t1 + T1, tC = tB + T2, tD = tC + Ts, u0 = tA + 0.4 * T1;
    end = Math.max(end, tD);
    tracks.push((t) => {
      t = Math.min(t, tD);
      const p = V3(), q = new Quaternion();
      let travel;                                                    // seconds of full-speed travel so far
      if (t < tA) { travel = t; p.y = s.p.y + vy * t - 0.5 * GRAVITY * t * t; q.copy(spin(w0.clone().normalize(), w0.length() * t)).multiply(s.q); }
      else if (t < tB) { travel = tA + (t - tA) * 0.62; p.y = 0.5 + arc(v1, t - tA); q.copy(spin(w1.clone().normalize(), w1.length() * (t - tA))).multiply(qA); }
      else if (t < tC) { travel = tA + T1 * 0.62 + (t - tB) * 0.36; p.y = 0.5 + arc(v2, t - tB); q.copy(spin(w2.clone().normalize(), w2.length() * (t - tB))).multiply(qB1); }
      else { const x = (t - tC) / Ts; travel = tA + T1 * 0.62 + T2 * 0.36 + Ts * 0.36 * (x - 0.5 * x * x); p.y = 0.5; q.copy(QY(yaw * (2 * x - x * x))).multiply(qf); }
      if (t >= u0 && t < tC) q.slerp(qf, smoother((t - u0) / (tC - u0)));
      p.x = s.p.x + vh.x * travel; p.z = s.p.z + vh.z * travel;
      return { p, q };
    });
    start[k] = { v: V3(vh.x, vy, vh.z), w: w0 };
  }
  const n = Math.ceil((end + 0.05) * SIM_HZ) + 1, frames = [];
  for (let i = 0; i < n; i++) frames.push(tracks.map((at) => at(i * DT)));
  return measureThrow({ frames, v0: start.map((s) => s.v), w0: start.map((s) => s.w), seed, scripted: true });
}
/** Test seam: how level a pose is (1 = exactly on a face). */
export const levelOf = (q) => { const l = V3(0, 1, 0).applyQuaternion(q.clone().invert()); return Math.max(Math.abs(l.x), Math.abs(l.y), Math.abs(l.z)); };

