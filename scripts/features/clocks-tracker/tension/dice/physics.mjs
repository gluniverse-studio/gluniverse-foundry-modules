/**
 * Tension Dice — the pre-runs (ADR 0015). Pure of the world and of the DOM.
 *
 * Nothing here is drawn. A fall is simulated in Rapier to its end, its frames
 * are recorded, and only then is the die relabelled so the face the GM rolled
 * is the one that ends up (`faceFix`). The stage replays the frames. So how a
 * die bounces is this client's own business, and which face it shows is not.
 *
 * Rapier is 4 MB and is loaded by `loadPhysics()` with a dynamic import, the
 * first time a die is on the clock. Until it resolves, and for good if it
 * fails, `scripted.mjs` writes frames of the same shape by hand.
 */
import { Vector3, Quaternion, Euler } from "./three.mjs";
import { GRAVITY, SIM_HZ, PHYS, TIMING } from "./const.mjs";
import { V3, UP, QY, rng, smoother, snapQuat, upOf, upAxis, flatten, faceFix, hitFrame, FACE_NORMAL, poseFace } from "./math.mjs";

/** The vendored engine, next to three. */
export const RAPIER_URL = new URL("../../../../vendor/rapier/rapier.mjs", import.meta.url).href;

let RAPIER = null, loading = null, failed = false;
/** Load and start the engine. Resolves true once it is usable; false if it cannot be had. Never throws. */
export function loadPhysics(url = RAPIER_URL) {
  if (RAPIER) return Promise.resolve(true);
  return (loading ??= import(url)
    .then(async (m) => {
      const R = m.default ?? m;
      await R.init();
      // A world's first step costs as much again as the init (about 35 ms each here), once. Paid in a task of its
      // own, it is one long frame while nothing moves; paid by the first hop looked for, it is two.
      await new Promise((r) => setTimeout(r, 0));
      prime(R);
      RAPIER = R;
      return true;
    })
    .catch((e) => { failed = true; console.warn("GLUniverse Suite | Tension Dice: physics unavailable, rolls take the scripted path", e); return false; }));
}
function prime(R) {
  const world = new R.World({ x: 0, y: -GRAVITY, z: 0 }), body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0, 2, 0));
  world.createCollider(R.ColliderDesc.roundCuboid(0.44, 0.44, 0.44, 0.06), body);
  world.createCollider(R.ColliderDesc.cuboid(4, 0.5, 4).setTranslation(0, -0.5, 0), world.createRigidBody(R.RigidBodyDesc.fixed()));
  world.step();
  world.free();
}
export const physicsReady = () => !!RAPIER;
export const physicsFailed = () => failed;

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
const snapFrame = (rb) => { const p = rb.translation(), q = rb.rotation(); return { p: V3(p.x, p.y, p.z), q: new Quaternion(q.x, q.y, q.z, q.w).normalize() }; }; // Rapier's rotations are float32: unit only to about 1e-7
const dieCollider = () => RAPIER.ColliderDesc.roundCuboid(0.44, 0.44, 0.44, 0.06).setRestitution(PHYS.restitution).setFriction(PHYS.friction).setDensity(PHYS.density);
const randomQuat = (rnd) => new Quaternion().setFromEuler(new Euler(rnd() * 6.28, rnd() * 6.28, rnd() * 6.28));

/* ───────── a die onto a Socket: the hop, and the open roll on the hub ─────────
   Local units: the die's edge is 1 and the Socket's centre is the origin. There are no rails: a die that lands askew
   on a rail never drops in. The seat is a magnet instead: near the floor a spring draws the die to the centre and,
   once it lies nearly flat, turns it square. The last quarter second eases what is left: the snap-assist. */
function seatWorld() {
  const world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 }); world.timestep = 1 / SIM_HZ;
  const fixed = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  world.createCollider(RAPIER.ColliderDesc.cuboid(12, 0.5, 12).setTranslation(0, -0.5, 0).setFriction(PHYS.friction).setRestitution(PHYS.restitution), fixed);
  return world;
}
const _q = new Quaternion(), _q2 = new Quaternion(), _up = new Vector3();
/** One try, a world step at a time: it yields after each step and returns the path, or null if the die never seated. */
function* seatSteps(world, kind, rnd, { height = 8, open = false } = {}) {
  const dt = 1 / SIM_HZ, mass = PHYS.density * 0.97, inertia = mass * 0.165, hop = kind === "hop";
  const KP = 190, CP = 22, KT = 420, CTQ = 30;
  const q = hop ? new Quaternion() : randomQuat(rnd);
  const sx = hop ? 0 : (rnd() - 0.5) * (open ? 0.7 : 0.4), sz = hop ? 0 : (rnd() - 0.5) * (open ? 0.7 : 0.4);
  const rb = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(sx, hop ? 0.5 : height, sz).setRotation(q).setCcdEnabled(true).setLinearDamping(0.05).setAngularDamping(0.12));
  world.createCollider(dieCollider(), rb);
  if (hop) {
    const a = rnd() * 6.28, w = 8 + rnd() * 18;
    rb.setLinvel({ x: (rnd() - 0.5) * 1.2, y: 12.5 + rnd() * 4.5, z: (rnd() - 0.5) * 1.2 }, true);
    rb.setAngvel({ x: Math.cos(a) * w, y: (rnd() - 0.5) * 10, z: Math.sin(a) * w }, true);
  } else {
    rb.setLinvel({ x: (rnd() - 0.5) * 0.8, y: -10 - rnd() * 4, z: (rnd() - 0.5) * 0.8 }, true);
    rb.setAngvel({ x: (rnd() - 0.5) * 18, y: (rnd() - 0.5) * 10, z: (rnd() - 0.5) * 18 }, true);
  }
  const frames = [snapFrame(rb)];
  let quiet = 0, apex = 0, top = -1, settled = false;
  for (let s = 0; s < 900; s++) {
    const p = rb.translation();
    if (!settled && p.y < 1.25) {
      // the magnet: draws the die to the centre and, once it lies flat, turns it square about the vertical. It lets a
      // die balanced on its edge fall, and lets go for good once the die is close, square and slow.
      const v = rb.linvel(), av = rb.angvel(), r = Math.hypot(p.x, p.z), rq = rb.rotation(); _q.set(rq.x, rq.y, rq.z, rq.w);
      const l = _up.set(0, 1, 0).applyQuaternion(_q2.copy(_q).invert()), flat = Math.max(Math.abs(l.x), Math.abs(l.y), Math.abs(l.z)) > 0.97;
      let yaw = 0;
      if (flat && !open) { const D = snapQuat(_q).multiply(_q2); if (D.w < 0) D.set(-D.x, -D.y, -D.z, -D.w); yaw = 2 * Math.atan2(D.y, D.w); }
      const slow = Math.hypot(v.x, v.y, v.z) < 0.3 && Math.hypot(av.x, av.y, av.z) < 0.7;
      if (flat && slow && p.y < 0.52 && r < (open ? 0.45 : 0.16) && Math.abs(yaw) < 0.16) settled = true;
      else {
        const kp = open ? 55 : KP, cp = open ? 10 : CP;
        if (flat || r > 0.22) rb.applyImpulse({ x: (-kp * p.x - cp * v.x) * mass * dt, y: 0, z: (-kp * p.z - cp * v.z) * mass * dt }, true);
        if (flat && !open && p.y < 0.56) rb.applyTorqueImpulse({ x: 0, y: (KT * yaw - CTQ * av.y) * inertia * dt, z: 0 }, true);
      }
    }
    world.step();
    const f = snapFrame(rb); frames.push(f);
    if (f.p.y > top) { top = f.p.y; apex = frames.length - 1; }
    const lv = rb.linvel(), av = rb.angvel(), sp = Math.hypot(lv.x, lv.y, lv.z) + 0.3 * Math.hypot(av.x, av.y, av.z);
    quiet = sp < 0.03 ? quiet + 1 : 0;
    if (quiet > 10 && s > 50) break;
    yield;
  }
  world.removeRigidBody(rb);
  const last = frames[frames.length - 1], up = upOf(last.q), lim = open ? 0.5 : 0.2;
  const off = last.q.clone().multiply(snapQuat(last.q).invert()), ang = 2 * Math.acos(Math.min(1, Math.abs(off.w)));
  const ok = quiet > 10 && up.dot > 0.9995 && Math.abs(last.p.x) < lim && Math.abs(last.p.z) < lim && last.p.y < 0.53 && (open || ang < 0.2) && (!hop || top > 1.2);
  if (!ok) return null;
  // snap-assist: ease the last frames onto the Socket's centre and axes. An open roll keeps its turn about the
  // vertical and has only its lean and its height trued, so it too ends exactly on a face.
  const N = frames.length;
  const tq = open ? flatten(last.q) : snapQuat(last.q);
  const D = tq.clone().multiply(last.q.clone().invert());
  const lp = open ? V3(last.p.x, 0.5, last.p.z) : V3(0, 0.5, 0), dp = lp.clone().sub(last.p), M = Math.min(N - 1, 62), I = new Quaternion();
  for (let i = N - M; i < N; i++) { const w = smoother((i - (N - M)) / (M - 1)), f = frames[i]; f.p.addScaledVector(dp, w); f.q.premultiply(I.clone().slerp(D, w)); }
  const land = hitFrame(frames.map((f) => f.p.y), hop ? Math.max(1, apex) : 1);
  return { frames, n: N, dur: (N - 1) / SIM_HZ, value: up.value, axis: upAxis(tq).axis, apex, lq: tq, lp, land: land < 0 ? -1 : land / SIM_HZ };
}

function seatAttempt(...args) {
  const run = seatSteps(...args);
  let r; do r = run.next(); while (!r.done);
  return r.value;
}

/** A path that came to rest on one face, relabelled so `value` is the face up at rest. */
export function relabel(sim, value) {
  const fix = faceFix(value, sim.axis);
  for (const f of sim.frames) f.q.multiply(fix);
  sim.lq.multiply(fix); sim.value = value; sim.axis = FACE_NORMAL[poseFace(value)].clone();
  return sim;
}

/** One die rolled from `height` onto the bare hub, landing on `value`. Null if no try came to rest. */
export function hubSim(value, { seed = 1, height = 9, tries = 30 } = {}) {
  if (!RAPIER) return null;
  const world = seatWorld();
  let res = null;
  for (let i = 0; i < tries && !res; i++) res = seatAttempt(world, "drop", rng((seed * 7919 + i * 104729 + 13) >>> 0), { height, open: true });
  world.free();
  return res && relabel(res, value);
}

/* ───────── the hop library ─────────
   Every hop starts square on its Socket, so one canonical start (face 1 up, no turn) serves every die: a hop is filed
   by where that start face ends (same face up, the opposite one, or a side), and is replayed turned and relabelled so
   the die leaves on the face it shows and lands on the face the roll gave it. Nothing is simulated when Risky is
   called; the library grows in idle time. */
const HOP_WANT = 6;
const hops = { same: [], opp: [], side: [], tries: 0, i: 0 };
const hopClass = (axis) => (axis.y > 0.5 ? "same" : axis.y < -0.5 ? "opp" : "side");
/* The try under way. One try is a few hundred world steps, longer than a slice on a slow machine, so it is kept between
   slices with the world it runs in. Each try has a world of its own: its path is its seed's, however it was sliced. */
let hopRun = null;
function* hopTry() {
  const world = seatWorld();
  try { return yield* seatSteps(world, "hop", rng((hops.i++ * 2246822519 + 3266489917) >>> 0)); }
  finally { world.free(); }
}
/** Grow the library for at most `ms`. True when it is full (or has been tried enough). */
export function growHops(ms = 5, need = null) {
  if (!RAPIER) return false;
  const t0 = now(), full = () => (need ? hops[need].length > 0 : hops.same.length >= HOP_WANT && hops.opp.length >= HOP_WANT && hops.side.length >= HOP_WANT) || hops.tries > (need ? 900 : 420);
  while (!full() && now() - t0 < ms) {
    const step = (hopRun ??= hopTry()).next();
    if (!step.done) continue;
    hopRun = null;
    hops.tries++;
    const r = step.value;
    if (!r) continue;
    const c = hopClass(r.axis);
    if (hops[c].length < HOP_WANT * 2) hops[c].push(r);
  }
  return full();
}
/**
 * The frames of a hop for a die seated at `lq` that must land on `value`.
 * Null when the library holds no hop of the kind this roll needs and cannot
 * grow one in `ms`: the caller writes that die's hop by hand, so no face is
 * ever swapped in mid-air.
 */
export function hopFor(lq, value, rnd, used, ms = 40) {
  if (!RAPIER) return null;
  const need = FACE_NORMAL[poseFace(value)].clone().applyQuaternion(lq).round(), c = hopClass(need); // in the start face's frame
  if (!hops[c].length) growHops(ms, c);
  const pool = hops[c];
  if (!pool.length) return null;
  const fresh = pool.filter((e) => !used.has(e)), e = (fresh.length ? fresh : pool)[Math.floor(rnd() * (fresh.length || pool.length))];
  used.add(e);
  let turn = Math.floor(rnd() * 4);
  if (c === "side") for (turn = 0; turn < 4; turn++) if (e.axis.clone().applyAxisAngle(UP, (turn * Math.PI) / 2).round().equals(need)) break;
  const Y = QY((turn * Math.PI) / 2), Yi = Y.clone().invert(), tail = Yi.clone().multiply(lq);
  const frames = e.frames.map((f) => ({ p: f.p.clone().applyQuaternion(Y), q: Y.clone().multiply(f.q).multiply(tail) }));
  return { frames, n: frames.length, dur: e.dur, value, lq: frames[frames.length - 1].q.clone(), land: e.land, scripted: false };
}
/** Test seam: how many hops of each kind are filed. */
export const hopCounts = () => ({ same: hops.same.length, opp: hops.opp.length, side: hops.side.length, tries: hops.tries });

/* ───────── the Clearing throw ─────────
   World units (a thrown die's edge is 1). B is the dice's floor: { xl, xr, zb, zf }. The frames are raw: the faces are
   remapped to the roll afterwards (`remapThrow`), which is why one throw can be found before the roll is known. */
class ThrowRun {
  constructor({ seed, B, steps = 1200 }) {
    const rnd = rng(seed), world = (this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 }));
    world.timestep = 1 / SIM_HZ;
    const fixed = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const wall = (hx, hy, hz, x, y, z) => world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(0.3).setRestitution(0.3), fixed);
    world.createCollider(RAPIER.ColliderDesc.cuboid(60, 0.5, 60).setTranslation(0, -0.5, 0).setFriction(PHYS.friction).setRestitution(PHYS.restitution), fixed);
    wall(0.5, 20, 30, B.xl - 0.5, 20, 0); wall(0.5, 20, 30, B.xr + 0.5, 20, 0); wall(30, 20, 0.5, 0, 20, B.zb - 0.5); wall(30, 20, 0.5, 0, 20, B.zf + 0.5);
    const start = throwStart(B, rnd);
    this.bodies = start.map((s) => {
      const rb = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(s.p.x, s.p.y, s.p.z).setRotation(s.q).setCcdEnabled(true).setLinearDamping(0.03).setAngularDamping(0.08));
      world.createCollider(dieCollider(), rb);
      rb.setLinvel({ x: s.v.x, y: s.v.y, z: s.v.z }, true); rb.setAngvel({ x: s.w.x, y: s.w.y, z: s.w.z }, true);
      return rb;
    });
    this.v0 = start.map((s) => s.v); this.w0 = start.map((s) => s.w);
    this.frames = [this.bodies.map(snapFrame)];
    this.seed = seed; this.steps = steps; this.i = 0; this.quiet = 0; this.result = null;
  }
  /** Step until done or `deadline` (a performance.now value). True when the run is over. */
  run(deadline) {
    while (!this.result) {
      this.world.step(); this.frames.push(this.bodies.map(snapFrame));
      let s = 0;
      for (const b of this.bodies) { const v = b.linvel(), w = b.angvel(); s = Math.max(s, Math.hypot(v.x, v.y, v.z) + 0.3 * Math.hypot(w.x, w.y, w.z)); }
      this.quiet = s < 0.02 ? this.quiet + 1 : 0;
      if ((this.quiet > 6 && this.i > 120) || ++this.i >= this.steps) { this.finish(); break; }
      if ((this.i & 15) === 0 && now() > deadline) return false;
    }
    return true;
  }
  finish() {
    const frames = this.frames;
    this.dispose();
    this.result = measureThrow({ frames, v0: this.v0, w0: this.w0, seed: this.seed, scripted: false });
  }
  dispose() { this.world?.free(); this.world = null; this.bodies = null; }
}

/** Where a throw starts: six dice in a row over the back of the band, already moving. Shared with the scripted path. */
export function throwStart(B, rnd) {
  const cx = (B.xl + B.xr) / 2, pitch = Math.min(1.5, (B.xr - B.xl - 1.6) / 5), out = [];
  for (let k = 0; k < 6; k++) {
    const q = randomQuat(rnd);
    const p = V3(cx + (k - 2.5) * pitch + (rnd() - 0.5) * 0.2, 4.6 + rnd() * 2.0, B.zb + 0.7 + rnd() * 0.5);
    const v = V3((rnd() - 0.5) * 8 + (k - 2.5) * 0.7, -2 - rnd() * 3, 3.0 + rnd() * 4.0), w = V3((rnd() - 0.5) * 34, (rnd() - 0.5) * 30, (rnd() - 0.5) * 34);
    out.push({ p, q, v, w });
  }
  return out;
}

/** What a recorded throw came to: which axis each die ends on, whether every die lies flat, the room between them. */
export function measureThrow({ frames, v0, w0, seed, scripted }) {
  const last = frames[frames.length - 1];
  let flat = true, minD = 99;
  const ups = last.map((d) => { const u = upAxis(d.q); if (u.dot < 0.9995 || d.p.y > 0.52) flat = false; return u.axis; });
  for (let a = 0; a < last.length; a++) for (let b = a + 1; b < last.length; b++) minD = Math.min(minD, last[a].p.distanceTo(last[b].p));
  const n = frames.length, dur = (n - 1) / SIM_HZ;
  const hits = last.map((_, k) => { const i = hitFrame(frames.map((f) => f[k].p.y)); return i < 0 ? -1 : i / SIM_HZ; });
  const firsts = hits.filter((t) => t >= 0), hit0 = firsts.length ? Math.min(...firsts) : -1, hold = hit0 < 0 ? 0 : TIMING.throwStopFrames / 60;
  return { frames, n, dur, ups, v0, w0, flat, minD, seed, hits, hit0, hold, play: dur + hold, scripted };
}

/**
 * The search for a throw worth showing: flat, with room between the dice, of a
 * sensible length. Resumable, so it can be found a few milliseconds at a time
 * while nothing moves and the Clearing itself starts without a hitch.
 */
export class ThrowSearch {
  constructor({ seed = 1, B, tries = 14 }) {
    this.seed = seed; this.B = B; this.tries = tries; this.k = 0; this.cur = null; this.best = null; this.done = !RAPIER; this.result = null;
  }
  /** Work for at most `ms` (omit to finish). True when `result` is final (null: no flat throw was found). */
  step(ms = Infinity) {
    if (this.done) return true;
    const deadline = now() + ms;
    while (!this.done) {
      this.cur ??= new ThrowRun({ seed: (this.seed * 101 + this.k * 17 + 3) >>> 0, B: this.B });
      if (!this.cur.run(deadline)) return false;
      const s = this.cur.result; this.cur = null; this.k++;
      const score = (s.flat ? 10 : 0) + Math.min(s.minD, 1.5) - Math.abs(s.dur - 1.5) * 0.6;
      if (!this.best || score > this.best.score) { this.best = s; s.score = score; }
      if ((s.flat && s.minD > 1.25 && s.dur > 1.05 && s.dur < 2.4) || this.k >= this.tries) this.done = true;
    }
    this.result = this.best?.flat ? this.best : null;
    return true;
  }
  dispose() { this.cur?.dispose(); this.cur = null; this.done = true; }
}

/**
 * The remap (ADR 0015): one rotation per die, applied to every frame, that
 * makes `values[k]` the face up when die k comes to rest. Returns the fixes;
 * the throw's raw frames are left alone, so a throw found ahead of time serves
 * whatever the roll turns out to be.
 */
export function remapThrow(sim, values) {
  return sim.ups.map((axis, k) => faceFix(values[k], axis));
}
/** The face die k of a recorded throw shows at rest once `fixes` are applied. */
export function restingFace(sim, fixes, k) {
  return upOf(sim.frames[sim.n - 1][k].q.clone().multiply(fixes[k]));
}
