/**
 * Tension Dice — the moves. Pure of the world and of the DOM.
 *
 * Each function here plans one move on a stage and returns a track:
 * `{ dur, apply(t), … }`, with t in seconds on the action's own clock. A track
 * is a function of time and nothing else, so it can be sought, slowed, flushed
 * to its end or stepped by a recorder, and every screen that plays it at t
 * shows the same thing.
 *
 * Two kinds of move. The seat is choreographed (docs/TENSION_CLOCK.md, "A die
 * arrives with weight"): nothing about it is simulated, because a die that
 * wanders on its way in reads as weightless. The rolls replay frames, from the
 * engine's pre-run or written by hand, and are relabelled to the face the GM
 * rolled (`faceFix`), so the face is exact whatever the path was.
 */
import { Quaternion } from "./three.mjs";
import { TIMING, SIM_HZ, TILT_DEG, BAND } from "./const.mjs";
import { V3, UP, QY, D2R, c01, lerp, smooth, smoother, backOut, cubicOut, cubicIn, warp, rng, isFace, faceFix, sampleFrames } from "./math.mjs";
import { hopFor, hubSim } from "./physics.mjs";
import { scriptHop, scriptHub } from "./scripted.mjs";
import { Die, seatTurn } from "./stage.mjs";

const SN = Math.sin(TILT_DEG * D2R);
const X = V3(1, 0, 0), Z = V3(0, 0, 1);
const _p = V3(), _q = new Quaternion();

/** Replay a recorded path in a Socket's frame. `lift` pulls the die towards the eye while it is in the air. */
function playSeat(stage, d, fr, sim, t, lift) {
  sampleFrames(sim.frames, t * SIM_HZ, _p, _q);
  const w = stage.toWorld(fr, _p, _q);
  d.place(w.p, w.q, w.size, 1 + lift * Math.min(18, Math.max(0, _p.y - 0.5)));
}

/**
 * Time Passes: a new die slams into Socket k. It appears large over its
 * Socket, cocked and winding up, drops with hard acceleration, and stands
 * still on contact (the hitstop) before one small bounce and the snap. `fill`
 * (0 first die … 1 sixth) lengthens the wind-up and the hitstop and hardens
 * the hit. Returns the contact (`impact`), the hitstop (`hold`) and the small
 * second contact (`land2`) for the 2D side.
 */
export function makeDrop(stage, k, value, { seed = 1, fill = k / 5 } = {}) {
  const fr = stage.sockets[k]; if (!fr) return null;
  const S = TIMING.seat, f = c01(fill), rnd = rng((seed * 7919 + 13) >>> 0), sgn = rnd() < 0.5 ? -1 : 1;
  stage.dice[k]?.dispose();
  const d = (stage.dice[k] = new Die(stage, { k, value })), lq = d.lq;
  d.busy = true; d.show(false);
  const tA = S.pop, tH = lerp(S.hold[0], S.hold[1], f), tF = S.fall, hold = Math.round(lerp(S.stopFrames[0], S.stopFrames[1], f)) / 60, tB = S.bounce, tS = S.snap;
  const t1 = tA + tH, tc = t1 + tF, tb = tc + hold, t2 = tb + tB, dur = t2 + tS;
  const K0 = 2.2 + 0.6 * f, sq0 = 0.78 - 0.06 * f, hb = 0.34 - 0.08 * f, tilt = 0.46, roll = 0.2 * sgn, yaw0 = (sgn * Math.PI) / 2, rise = 0.3;
  // how high it hovers: as high as the screen above the Socket allows (the HUD sits at the top edge)
  const px = fr.size * stage.U, [sx, sy] = stage.screenOf(stage.toWorld(fr, V3(0, 0.5, 0), lq).p);
  const H0 = Math.max(1.3, Math.min(2.4 + 0.5 * f, 0.5 + (sy - 0.5 * px * K0 * 1.07 - 6) / (px * SN) - rise));
  const qa = new Quaternion(), qb = new Quaternion();
  const pose = (t) => {
    let y = 0.5, K = 1, sq = 1, spin = 0, cock = 0, wob = 0;
    if (t < t1) {        // appear: a pop, a spin that locks, then the wind-up (up and towards the eye)
      const pop = backOut(t / tA), wind = cubicOut(t / t1), back = smooth((t - tA) / tH);
      y = H0 + rise * wind; K = K0 * (0.3 + 0.7 * pop) * (1 + 0.07 * wind); cock = 1 + 0.25 * back;
      spin = yaw0 + sgn * (2.6 * (1 - cubicOut(t / (tA + 0.05))) + 0.3 * back);
    } else if (t < tc) { // the fall: nearly nothing, then all of it
      const e = cubicIn((t - t1) / tF);
      y = lerp(H0 + rise, 0.5, e); K = lerp(K0 * 1.07, 1, e); cock = 1.25 * (1 - e); spin = (yaw0 + sgn * 0.3) * (1 - e);
    } else if (t < tb) { // contact: it stands still, pressed flat
      sq = sq0; y = 0.5 * sq; K = 0.95;
    } else if (t < t2) { // one small bounce
      const u = (t - tb) / tB, arc = 4 * u * (1 - u);
      sq = u < 0.3 ? lerp(sq0, 1.06, u / 0.3) : lerp(1.06, 1, (u - 0.3) / 0.7);
      y = 0.5 * sq + hb * arc; K = 0.95 + 0.05 * c01(u / 0.25) + 0.05 * arc; wob = 0.13 * sgn * Math.sin(Math.PI * u);
    } else if (t < dur) { // the snap
      const e = 1 - cubicOut((t - t2) / tS);
      sq = 1 - 0.07 * e; y = 0.5 * sq; K = 1 - 0.02 * e;
    }
    const w = stage.toWorld(fr, V3(0, y, 0), spin ? QY(spin).multiply(lq) : lq);
    if (cock || wob) w.q.premultiply(qa.setFromAxisAngle(X, tilt * cock + wob).multiply(qb.setFromAxisAngle(Z, roll * cock)));
    d.place(w.p, w.q, w.size, K, sq);
  };
  const hover = stage.toWorld(fr, V3(0, H0 + rise, 0), lq).p;
  return {
    dur, impact: tc, hold, land2: t2, fall: t1, power: f, value, die: d,
    /** Where it hung and how large, for the after-image the fall leaves. */
    ghost: { xy: stage.screenOf(hover), px: px * K0 * 1.07, to: [sx, sy] },
    apply: (t) => { d.show(t >= 0); if (t >= 0) pose(Math.min(t, dur)); },
    done: () => { d.busy = false; stage.rest(d); },
  };
}

/** Take back last die: it lifts out of its Socket and is gone. */
export function makeLeave(stage, k) {
  const d = stage.dice[k], fr = stage.sockets[k]; if (!d || !fr) return null;
  const dur = TIMING.unseat;
  d.busy = true;
  return {
    dur,
    apply: (t) => { const u = c01(t / dur), w = stage.toWorld(fr, V3(0, 0.5 + 3.5 * cubicIn(u), 0), d.lq.clone().premultiply(QY(u * 1.2))); d.place(w.p, w.q, w.size, (1 + 0.5 * u) * (1 - cubicIn(u))); },
    done: () => { d.dispose(); if (stage.dice[k] === d) stage.dice[k] = null; },
  };
}

/**
 * Risky: every seated die hops in its Socket and comes down on values[k].
 * `engine: false` writes every hop by hand. A die whose face this viewer may
 * not see (0) turns blank at the top of its hop.
 */
export function makeHops(stage, values, { seed = 1, engine = true } = {}) {
  const rnd = rng((seed * 31 + 5) >>> 0), used = new Set(), stop = TIMING.hopStopFrames / 60, settle = TIMING.hopSettle;
  const hops = [];
  stage.dice.forEach((d, k) => {
    if (!d || !stage.sockets[k]) return;
    const v = values[k], sim = (engine && hopFor(d.lq, v, rnd, used)) || scriptHop(d.lq, v, rnd);
    let top = 0, at = 0; sim.frames.forEach((f, i) => { if (f.p.y > top) { top = f.p.y; at = i; } });
    d.busy = true;
    hops.push({ d, k, v, sim, t0: hops.length * TIMING.hopStagger, hold: sim.land >= 0 ? stop : 0, apex: at / SIM_HZ, swapped: false });
  });
  const end = (h) => h.t0 + (h.hold ? h.sim.land + h.hold + (h.sim.dur - h.sim.land) / settle : h.sim.dur);
  return {
    dur: Math.max(0, ...hops.map(end)), count: hops.length, scripted: hops.filter((h) => h.sim.scripted).length,
    hits: hops.filter((h) => h.hold).map((h) => ({ t: h.t0 + h.sim.land, hold: h.hold, k: h.k })),
    apply: (t) => {
      for (const h of hops) {
        const tt = warp(Math.max(0, t - h.t0), h.sim.land, h.hold, settle);
        if (!h.swapped && tt >= h.apex) { h.swapped = true; reface(stage, h.d, h.v); }
        playSeat(stage, h.d, stage.sockets[h.k], h.sim, tt, 0.035);
      }
    },
    done: () => { for (const h of hops) { reface(stage, h.d, h.v); h.d.lq.copy(h.sim.lq); h.d.busy = false; stage.rest(h.d); } },
  };
}
/** The die now stands for `value`. Only a change between a face and a blank changes what is drawn. */
function reface(stage, d, value) {
  d.value = value;
  const blank = !isFace(value); if (blank === d.blank) return;
  const scene = stage.gl?.scene;
  if (scene && d.g) for (const v of Object.values(d.vars)) d.g.remove(v);
  d.blank = blank; d.vars = {};
  const look = d.look; d.look = null; d.setLook(look);
}

/** Risky on an empty clock: one die is rolled onto the hub and not kept. */
export function makeHubRoll(stage, value, { seed = 1, engine = true } = {}) {
  const fr = stage.hub; if (!fr) return null;
  const sim = (engine && hubSim(value, { seed: seed * 53 })) || scriptHub(value, { seed: seed * 53 });
  stage.extra?.dispose();
  const d = (stage.extra = new Die(stage, { value, lq: sim.lq, frame: fr }));
  d.busy = true; d.show(false);
  const hold = sim.land >= 0 ? TIMING.hubStopFrames / 60 : 0, at = sim.frames[Math.max(0, Math.round(sim.land * SIM_HZ))].p;
  return {
    dur: sim.dur + hold, value, die: d, scripted: !!sim.scripted,
    hit: hold ? { t: sim.land, hold, xy: stage.screenOf(stage.toWorld(fr, V3(at.x, 0, at.z), d.lq).p) } : null,
    /** Where it rests (CSS px). */
    restPx: () => stage.screenOf(stage.toWorld(fr, sim.lp, d.lq).p),
    apply: (t) => { d.show(t >= 0); if (t >= 0) playSeat(stage, d, fr, sim, warp(t, sim.land, hold), 0.05); },
    /** u 0..1: it lifts away and is gone. */
    leave: (u) => { const w = stage.toWorld(fr, V3(sim.lp.x, 0.5 + 2.2 * cubicIn(u), sim.lp.z), d.lq); d.place(w.p, w.q, w.size, 1 - cubicIn(u)); },
    done: () => { d.dispose(); if (stage.extra === d) stage.extra = null; },
  };
}

/**
 * The band a Clearing is thrown on. `px` is the HUD's band (CSS px: full
 * width, `top`/`height`) and the dice's floor inside it; `B` is that floor in
 * world units for the pre-run. It follows the dial's centre so the throw lands
 * under the clock, and keeps clear of the call-out on its left.
 */
export function bandOf(stage, over = null) {
  const K = stage.H / 1080, W = stage.W, cx = over?.cx ?? stage.hubPx?.x ?? W / 2, cy = over?.cy ?? BAND.centreY * stage.H;
  const halfW = Math.min(BAND.halfWidth * W, BAND.maxHalfUnits * stage.U), halfD = (over?.halfDepth ?? BAND.halfDepth) * K;
  const left = Math.max(cx - halfW, over?.left ?? Math.min(BAND.callOut * K, cx - 2.2 * stage.U)), right = cx + halfW, height = (over?.height ?? BAND.height) * K;
  const c = stage.ground2(cx, cy, 0), hd = halfD / stage.depthPx;
  return {
    B: { xl: (left - W / 2) / stage.U, xr: (right - W / 2) / stage.U, zb: c.z - hd, zf: c.z + hd },
    px: { top: cy - height / 2, height, centreY: cy, floorLeft: left, floorRight: right, floorTop: cy - halfD, floorBottom: cy + halfD, unit: stage.U },
  };
}
/**
 * Two dice of a recorded six-dice throw (the centre pair), re-measured as a
 * throw of their own: the frames, start motion, ends and first touches.
 */
export function pairOf(sim, ks = [2, 3]) {
  const pick = (a) => ks.map((k) => a[k]);
  const hits = pick(sim.hits), firsts = hits.filter((t) => t >= 0), hit0 = firsts.length ? Math.min(...firsts) : -1;
  return { ...sim, frames: sim.frames.map(pick), ups: pick(sim.ups), v0: pick(sim.v0), w0: pick(sim.w0), hits, hit0, hold: hit0 < 0 ? 0 : sim.hold, play: sim.dur + (hit0 < 0 ? 0 : sim.hold) };
}

/**
 * A Complication's Severity: two dice that belong to no Socket come out of the
 * dark above the band, growing, already tumbling, and are thrown onto it.
 * `sim` is a two-dice throw (`pairOf`), `values` the 2d6. t = 0 is when they
 * first show; the throw proper starts at `T2`.
 */
export function makePair(stage, sim, values, { inT = TIMING.severityIn } = {}) {
  for (const d of stage.pair) d.dispose();
  const dice = (stage.pair = values.map((v) => new Die(stage, { value: v, look: "normal" })));
  for (const d of dice) { d.loose = true; d.busy = true; d.show(false); }
  const T2 = inT, fixes = sim.ups.map((axis, k) => faceFix(values[k], axis));
  const rest = sim.frames[sim.n - 1].map((f, k) => ({ p: f.p.clone(), q: f.q.clone().multiply(fixes[k]) }));
  const pose = (k, t) => {
    if (t >= T2) {
      const f = Math.min(sim.n - 1, warp(t - T2, sim.hit0, sim.hold) * SIM_HZ), i = Math.floor(f), j = Math.min(sim.n - 1, i + 1), u = f - i, a = sim.frames[i][k], b = sim.frames[j][k];
      const p = a.p.clone().lerp(b.p, u), q = a.q.clone().slerp(b.q, u).multiply(fixes[k]);
      return { p, q, size: 1, k: 1 + 0.045 * Math.min(8, Math.max(0, p.y - 0.5)) };
    }
    // before the throw: its first frame run backwards (higher, further back), speed and spin already matched
    const tb = t - T2, f0 = sim.frames[0][k], wv = sim.w0[k], wl = wv.length();
    const p = f0.p.clone().addScaledVector(sim.v0[k], tb * 1.6);
    const q = new Quaternion().setFromAxisAngle(wv.clone().multiplyScalar(1 / (wl || 1)), wl * tb).multiply(f0.q).multiply(fixes[k]);
    const g = cubicOut(c01(t / T2));
    return { p, q, size: 0.25 + 0.75 * g, k: 1 + 0.045 * Math.min(8, Math.max(0, p.y - 0.5)) };
  };
  return {
    sim, values, T2, play: sim.play, restT: T2 + sim.play, scripted: !!sim.scripted,
    apply: (t) => dice.forEach((d, k) => { d.show(t >= 0); if (t >= 0) { const o = pose(k, t); d.place(o.p, o.q, o.size, o.k); } }),
    settle: () => dice.forEach((d, k) => d.place(rest[k].p, rest[k].q, 1, 1)),
    /**
     * The 2d6 is not the clock's dice: red on a die means a 1 came up, so these never light.
     * Only a Severe result reddens the band under them.
     */
    result: (red) => stage.setUnderRed(!!red),
    exit: (u) => dice.forEach((d, k) => { const e = cubicIn(c01(u * 1.6 - k * 0.12)); d.place(rest[k].p, rest[k].q, 1, Math.max(1e-4, 1 - e)); if (e >= 1) d.show(false); }),
    done: () => { for (const d of dice) d.dispose(); if (stage.pair === dice) stage.pair = []; stage.setUnderRed(false); },
    points: () => rest.map((r) => stage.screenOf(r.p)),
  };
}

/** Where and when (on the throw's own clock, hitstop included) each die first touches the band. */
export function throwHits(stage, sim) {
  let taken = false; // two dice can touch on one frame: one of them takes the hitstop, or the band is shaken twice
  return sim.hits.map((th, k) => {
    if (th < 0) return null;
    const p = sim.frames[Math.round(th * SIM_HZ)][k].p, early = th <= sim.hit0, first = early && !taken;
    if (first) taken = true;
    return { t: early ? th : th + sim.hold, first, hold: first ? sim.hold : 0, xy: stage.screenOf(V3(p.x, 0, p.z)), k };
  }).filter(Boolean);
}

/**
 * The Clearing: lift, leap out of the HUD, the throw, the result. t = 0 is the
 * lift. `sim` is a recorded throw (engine or scripted), raw; `values` are the
 * roll. The six dice stop being the Sockets' and become the band's.
 */
export function makeThrow(stage, sim, values, { lift = TIMING.lift, leap = TIMING.leap } = {}) {
  const dice = stage.dice.slice(0, 6), T2 = lift + leap;
  const fixes = sim.ups.map((axis, k) => faceFix(values[k], axis));
  for (const d of dice) { d.loose = true; d.busy = true; }
  const start = dice.map((d) => ({ p: d.pose.p.clone(), q: d.pose.q.clone(), size: d.pose.size }));
  const tmpQ = new Quaternion(), swapped = dice.map(() => false);
  const rest = sim.frames[sim.n - 1].map((f, k) => ({ p: f.p.clone(), q: f.q.clone().multiply(fixes[k]) }));
  const pose = (k, t) => {
    const s = start[k];
    if (t >= T2) { // the throw itself
      const f = Math.min(sim.n - 1, warp(t - T2, sim.hit0, sim.hold) * SIM_HZ), i = Math.floor(f), j = Math.min(sim.n - 1, i + 1), u = f - i, a = sim.frames[i][k], b = sim.frames[j][k];
      const p = a.p.clone().lerp(b.p, u), q = a.q.clone().slerp(b.q, u).multiply(fixes[k]);
      return { p, q, size: 1, k: 1 + 0.045 * Math.min(8, Math.max(0, p.y - 0.5)) };
    }
    // the lift: out of the Socket, a little larger, a little turned
    const t0 = k * 0.03, e = backOut((t - t0) / (lift - 0.06)), hov = t < t0 ? 0 : e;
    const sizeA = s.size * (1 + 0.32 * hov), pA = s.p.clone().addScaledVector(UP, s.size * (0.75 * hov + 0.1 * Math.sin(Math.max(0, t - t0) * 9) * hov));
    const qA = tmpQ.setFromAxisAngle(X, 0.22 * hov * Math.sin(k * 2.1 + 1)).multiply(_q.setFromAxisAngle(UP, 0.3 * hov * Math.cos(k * 1.3))).multiply(_q.setFromAxisAngle(Z, 0.2 * hov * Math.sin(k * 0.7 + 2))).clone().multiply(s.q);
    const tl = lift + k * 0.022;
    if (t <= tl) return { p: pA, q: qA, size: sizeA, k: 1 };
    // the leap: blend into the throw run backwards from its first frame, so speed and spin are already matched
    const w = smoother((t - tl) / (T2 - tl)), tb = t - T2, f0 = sim.frames[0][k];
    const pPre = f0.p.clone().addScaledVector(sim.v0[k], tb), wv = sim.w0[k], wl = wv.length();
    const qPre = new Quaternion().setFromAxisAngle(wv.clone().multiplyScalar(1 / (wl || 1)), wl * tb).multiply(f0.q).multiply(fixes[k]);
    const p = pA.clone().lerp(pPre, w), size = sizeA + (1 - sizeA) * smooth((t - tl) / (T2 - tl));
    return { p, q: qA.clone().slerp(qPre, w), size, k: 1 + 0.045 * Math.min(8, Math.max(0, p.y / size - 0.5)) * w };
  };
  const ones = values.map((v, k) => (v === 1 ? k : -1)).filter((k) => k >= 0);
  return {
    sim, values, ones, lift, leap, T2, play: sim.play, restT: T2 + sim.play, scripted: !!sim.scripted,
    apply: (t) => {
      dice.forEach((d, k) => {
        if (!swapped[k] && t >= lift + k * 0.022) { swapped[k] = true; reface(stage, d, values[k]); }
        const o = pose(k, t); d.place(o.p, o.q, o.size, o.k);
      });
    },
    /** The dice exactly at rest (the end of `apply`, whatever t it was last given). */
    settle: () => { dice.forEach((d, k) => { reface(stage, d, values[k]); d.place(rest[k].p, rest[k].q, 1, 1); }); },
    /** The 1s light and the rest go dim; or back. */
    result: (on) => { dice.forEach((d, k) => d.setLook(!on ? "normal" : values[k] === 1 ? "lit" : "dim")); stage.setUnderRed(on && ones.length > 0); },
    /** u 0..1: the dice sink away, one after the other. */
    exit: (u) => { dice.forEach((d, k) => { const e = cubicIn(c01(u * 1.6 - k * 0.1)); d.place(rest[k].p, rest[k].q, 1, Math.max(1e-4, 1 - e)); if (e >= 1) d.show(false); }); },
    done: () => { for (const d of dice) d.dispose(); stage.dice = []; stage.setUnderRed(false); },
    /** Where each die rests, and which of them are 1s (CSS px). */
    points: () => rest.map((r) => stage.screenOf(r.p)),
  };
}
