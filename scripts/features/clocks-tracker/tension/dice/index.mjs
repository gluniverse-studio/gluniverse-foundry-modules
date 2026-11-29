/**
 * Tension Dice — the 3D dice of the Tension Clock (ADR 0015, docs/TENSION_CLOCK.md).
 *
 * A renderer the HUD hands geometry and faces to. It never reads `game`, a
 * setting, a socket or a hook: the HUD says where the Sockets are and what was
 * rolled, and this module shows it and says when each beat lands. That is what
 * lets `tools/tension-dice-preview.mjs` and `tools/tension-dice-check.mjs`
 * drive the shipped files with no world behind them.
 *
 *   import { createTensionDice, EVENTS } from "./tension/dice/index.mjs";
 *   const dice = createTensionDice({ host, motion: () => motionScale(hudRoot) });
 *
 * createTensionDice({ host, zIndex?, motion?, seed?, fx?, physics?, band? }) → stage
 *   host     Element the layer is appended to. The layer is `position: fixed`
 *            over the viewport, pointer-events none, and holds one transparent
 *            canvas and one SVG. Its stacking is the host's: put it above the
 *            HUD's dial and the Clearing band, below the call-out.
 *   motion   () => the suite's motion scale for this feature (1 default, 0 =
 *            no motion: every move lands at once, events still fire in order).
 *   fx       false to draw no rings, flashes or sparks here (the events and the
 *            recoil numbers are still sent).
 *   physics  false to never load Rapier (every roll takes the scripted path).
 *
 * CALL ORDER
 *   1. setSockets({ sockets, dial }) on every HUD render, resize and collapse.
 *        sockets  six { x, y, size, angle? }: a Socket's centre and a seated
 *                 die's edge in viewport CSS px, its turn on the dial in
 *                 degrees (omit: taken from the dial's centre).
 *        dial     { x, y, edge, pocket }: the dial's centre, its rim radius and
 *                 a Socket well's edge, CSS px.
 *   2. setSeated(values) for a state shown as it stands (first render, reload,
 *      late join, a scene change). values[k] is Socket k: 1-6 a die on that
 *      face, 0 a die whose face this viewer may not see, null an empty Socket.
 *      It finishes anything in flight and never animates.
 *   3. The moves, each returning a Promise that resolves when the move is over
 *      and the dice are at rest ({ action, id, interrupted, … }). The promise
 *      also carries `.settled`, a Promise for the moment the result can be
 *      read ({ faces, ones, points }), which is before the dice leave. Moves
 *      queue: a second call waits for the first.
 *        seat(index, value, { fill?, heavy? })   the slam into Socket `index`
 *        unseat(index)                           Take back last die
 *        risky(faces, { hold? })                 the seated dice hop; faces[k] is Socket k
 *        single(face, { hold? })                 one die on the hub, not kept
 *        clearing(faces, { hold? })              the six are thrown; Sockets empty after
 *        severity(faces, { hold?, red? })        a Complication's 2d6 thrown onto the band (no Socket's; never lit, red: the band reddens)
 *      `hold` is how long a result stays lit, in ms.
 *   setLook("normal" | "combat") dims the seated dice while a combat locks the clock.
 *   band() is where a Clearing lands, CSS px, for the HUD's band and call-out.
 *   flush() ends every move now; destroy() removes everything.
 *
 * WHAT THE HUD DOES ON EVENTS (`stage.on(EVENTS.X, fn)` returns an unsubscribe)
 *   CONTACT { kind: "seat", index, power, hold, heavy }
 *            strike Socket and segment `index` paper for `hold` ms (the
 *            hitstop), count the die as seated, play the hit.
 *   RECOIL  { scale, x, y, shakeX, shakeY, floorX, floorY }, per frame
 *            dial:  transform = translate(x px, y px) scale(scale), about its centre
 *            HUD:   transform = translate(shakeX px, shakeY px)
 *            band:  transform = translate(floorX px, floorY px)
 *            The dice already moved by the same amounts in this frame.
 *   LIFT     Clearing: mark the Sockets empty; bring the band in.
 *   THROW    the dice are over the band.
 *   SETTLED  { faces, ones, points }: show the call-out; `points` are where the
 *            1s (`ones`, indexes into `faces`) rest.
 *   EXIT     take the call-out and the band away.
 *   DONE     the move is over.
 *   PLAN     { action, id, schedule } at a move's start: when each of the
 *            above will land, ms from now, for anything that must be timed
 *            ahead (a sound's tail, a CSS transition).
 *   CONTEXT  { state }: "unavailable" means no WebGL (also `stage.available`
 *            false; announced a microtask after creation, so a listener
 *            added straight away hears it); the moves still resolve and fire
 *            their events, and the HUD's 2D dice are what is seen. "lost" and
 *            "restored" bracket a context rebuilt on a new canvas.
 *
 * The context is registered with `Surfaces`, sheds through
 * `Budget.ladder(DICE_ID, SHED_ORDER)`, and claims motion only while dice
 * move. Nothing is drawn while nothing changes.
 */
import { Budget } from "../../../../core/budget.mjs";
import { Surfaces } from "../../../../core/gl-surfaces.mjs";
import { DICE_ID, EVENTS, ACTIONS, CONTACTS, LOOKS, SHED_ORDER, SOCKETS, TIMING, PHYSICS_WAIT_MS } from "./const.mjs";
import { c01, rng, mixSeed, isFace } from "./math.mjs";
import { loadPhysics, physicsReady, physicsFailed, growHops, ThrowSearch } from "./physics.mjs";
import { scriptThrow } from "./scripted.mjs";
import { DiceStage, Die } from "./stage.mjs";
import { makeDrop, makeLeave, makeHops, makeHubRoll, makeThrow, makePair, pairOf, bandOf, throwHits } from "./tracks.mjs";
import { drawContacts, FX_LIFE, UI_REF_PX, STILL, sameRecoil } from "./fx.mjs";

export { DICE_ID, EVENTS, ACTIONS, CONTACTS, LOOKS, SHED_ORDER, TIMING } from "./const.mjs";

/** The drawing buffer never holds more pixels than a 4K screen, whatever the display's scale. */
const MAX_BUFFER_PX = 3840 * 2160, MAX_RATIO = 2;
/** A frame longer than this is a stall, not motion: the action clock does not jump across it. */
const MAX_STEP_S = 0.05;
/** If no animation frame arrives for this long (an occluded or background tab), a timer carries the action on. */
const STARVED_MS = 300;
/** A Clearing's throw is looked for once this many dice are seated. */
const WARM_THROW_AT = 4;
/** Milliseconds of a seat's frame the search for that throw may take. */
const AHEAD_MS = 3;
/**
 * A Clearing asked for before its throw is found (a reload at six dice, a resize just before) waits for the search a
 * slice at a time, this long at most. Found in one go it holds the main thread for 80 ms and more, and the suite's
 * frame budget is shared: every feature would shed for it, the Clearing itself first.
 */
const SEARCH_SLICE_MS = 6, SEARCH_WAIT_MS = 400;
const SVG_NS = "http://www.w3.org/2000/svg";
const now = () => performance.now();
const ms = (s) => Math.round(s * 1000);

/** An action's clock: events and spans in action seconds, sorted, with stretches the motion scale does not touch. */
class Timeline {
  constructor() { this.items = []; this.holds = []; this.dur = 0; }
  at(t, fn) { this.items.push({ t0: t, t1: t, fn, ev: true }); this.dur = Math.max(this.dur, t); return this; }
  span(t0, t1, fn) { this.items.push({ t0, t1, fn }); this.dur = Math.max(this.dur, t1); return this; }
  /** [t0, t1] is reading time, not motion: it lasts as long at any motion scale. */
  hold(t0, t1) { this.holds.push([t0, t1]); this.dur = Math.max(this.dur, t1); return this; }
  seal() { this.items = this.items.map((it, i) => [it, i]).sort((a, b) => a[0].t0 - b[0].t0 || a[1] - b[1]).map((e) => e[0]); this.holds.sort((a, b) => a[0] - b[0]); return this; }
  run(t) {
    for (const it of this.items) {
      if (it.done || t < it.t0) continue;
      if (it.ev) { it.done = true; it.fn(); continue; }
      it.fn(Math.min(1, (t - it.t0) / Math.max(1e-6, it.t1 - it.t0)), Math.min(t, it.t1) - it.t0);
      if (t >= it.t1) it.done = true;
    }
  }
  /** Real seconds from the start to action time t, at motion scale k. */
  real(t, k) { let held = 0; for (const [a, b] of this.holds) held += Math.max(0, Math.min(t, b) - a); return (t - held) * k + held; }
  /** Action time after `dt` real seconds from action time t. */
  step(t, dt, k) {
    while (dt > 1e-9 && t < this.dur) {
      const h = this.holds.find(([a, b]) => t >= a && t < b);
      if (h) { const d = Math.min(dt, h[1] - t); t += d; dt -= d; continue; }
      const next = this.holds.find(([a]) => a > t)?.[0] ?? this.dur, span = Math.min(next, this.dur) - t;
      if (k <= 0 || dt >= span * k) { t += span; dt -= span * k; } else { t += dt / k; dt = 0; }
    }
    return Math.min(t, this.dur);
  }
}

/**
 * Make the dice for one HUD. See the top of this file for the whole surface.
 * @param {{ host: Element, zIndex?: number|string|null, motion?: (() => number)|null, seed?: number, fx?: boolean, physics?: boolean, band?: object|null }} opts
 */
export function createTensionDice({ host, zIndex = null, motion = null, seed = 1, fx = true, physics = true, band = null } = {}) {
  if (!host) throw new Error("Tension Dice: a host element is required");
  const doc = host.ownerDocument, win = doc.defaultView;
  const stage = new DiceStage(), listeners = new Map(), queue = [], hits = [], jitter = rng(mixSeed(seed, 977));
  let destroyed = false, available = false, canvas = null, raf = 0, dog = 0, last = 0, fxT = 0, moving = false;
  let act = null, starting = null, prevAction = null, idleT = 1e3, ids = 0, rolls = 0, clears = 0, severities = 0;
  let base = LOOKS.NORMAL, geo = null, sig = "", search = null, warmT = 0, asked = false, wanted = false, rebuilds = 0;
  let recoilNow = STILL, svgNow = "";
  const perf = { action: null, frames: 0, sum: 0, worst: 0, drawn: 0, scripted: false };

  /* ── the layer ── */
  const root = doc.createElement("div");
  root.className = "gltn-dice";
  Object.assign(root.style, { position: "fixed", inset: "0", pointerEvents: "none", overflow: "hidden", contain: "strict" });
  if (zIndex != null) root.style.zIndex = String(zIndex);
  const fxEl = doc.createElementNS(SVG_NS, "svg");
  fxEl.setAttribute("class", "gltn-dice-fx"); fxEl.setAttribute("aria-hidden", "true");
  Object.assign(fxEl.style, { position: "absolute", left: "0", top: "0", width: "100%", height: "100%", overflow: "visible" });
  root.appendChild(fxEl);
  host.appendChild(root);

  /* ── events ── */
  function on(event, fn) {
    if (typeof fn !== "function") return () => {};
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return () => listeners.get(event)?.delete(fn);
  }
  function emit(event, payload) {
    for (const fn of listeners.get(event) ?? []) {
      try { fn(payload); } catch (e) { console.error(`GLUniverse Suite | Tension Dice: a "${event}" listener failed`, e); }
    }
  }

  /* ── the frame budget and the surface ── */
  const ladder = Budget.ladder(DICE_ID, SHED_ORDER);
  const offBudget = Budget.onChange(() => applyShed());
  const surface = Surfaces.register({
    id: DICE_ID,
    element: () => canvas,
    resume: () => kick(),
    release: () => dropContext(),
    restore: () => mountContext(),
    holds: () => stage.count() > 0 || !!stage.extra || stage.pair.length > 0 || !!act,   // drawn on demand: a release would wipe dice at rest
  });
  const pixelRatio = () => {
    const cap = ladder.allows("resolution") ? MAX_RATIO : 1;
    return Math.max(0.5, Math.min(win.devicePixelRatio || 1, cap, Math.sqrt(MAX_BUFFER_PX / Math.max(1, stage.W * stage.H))));
  };
  function applyShed() {
    if (destroyed) return;
    stage.setShadowDetail(ladder.allows("shadowDetail"));
    stage.setShadows(ladder.allows("shadows"));
    const r = pixelRatio();
    if (r !== stage.ratio) stage.layout(stage.W, stage.H, r);
    if (geo) geo.sparks = ladder.allows("sparks");
    if (stage.dirty) kick();
  }
  /** Rolls run the engine's pre-run unless it is off, not loaded, or shed. */
  const engine = () => physics && physicsReady() && ladder.allows("physics");
  function setMoving(on_) { if (on_ === moving) return; moving = on_; Budget.claimMotion(DICE_ID, on_); }

  /* ── the context: built on a canvas, and rebuilt on a new one when it is lost ── */
  function onLost(e) {
    e.preventDefault();
    if (destroyed || e.target !== canvas) return;
    flush();
    dropContext();
    emit(EVENTS.CONTEXT, { state: "lost" });
    win.setTimeout(() => { if (!destroyed && !stage.gl && mountContext()) emit(EVENTS.CONTEXT, { state: "restored" }); }, 250 * Math.min(8, 2 ** rebuilds++));
  }
  function mountContext() {
    if (destroyed || stage.gl) return !!stage.gl;
    const c = doc.createElement("canvas");
    c.className = "gltn-dice-canvas";
    Object.assign(c.style, { position: "absolute", left: "0", top: "0", width: "100%", height: "100%", display: "block" });
    try { stage.build(c); } catch (e) {
      available = false;
      console.warn("GLUniverse Suite | Tension Dice: no WebGL context; the dice are not drawn", e);
      emit(EVENTS.CONTEXT, { state: "unavailable" });
      return false;
    }
    canvas = c; available = true;
    c.addEventListener("webglcontextlost", onLost);
    root.insertBefore(c, fxEl);
    surface.observe();
    applyShed();
    kick();
    return true;
  }
  function dropContext() {
    const c = canvas; canvas = null;
    c?.removeEventListener("webglcontextlost", onLost);
    stage.teardown();
    c?.remove();
  }

  /* ── the loop: it runs only while something moves ── */
  const busy = () => !!(act || starting || queue.length || hits.length);
  function kick() {
    if (destroyed || raf) return;
    setMoving(busy());
    last ||= now();                 // so the first frame of a move already carries its time
    raf = win.requestAnimationFrame(frame);
    win.clearTimeout(dog);
    dog = win.setTimeout(starved, STARVED_MS + 50);
  }
  function frame(t) { raf = 0; step(t, false); }
  /** No animation frame came: the tab is hidden or occluded. The action goes on, on wall time, undrawn. */
  function starved() {
    if (destroyed || !raf) return;
    if (now() - last < STARVED_MS) { dog = win.setTimeout(starved, STARVED_MS + 50); return; }
    win.cancelAnimationFrame(raf); raf = 0;
    step(now(), true);
  }
  function step(t, wall) {
    const real = last ? Math.max(0, (t - last) / 1000) : 0;
    last = t;
    const dt = wall ? real : Math.min(real, MAX_STEP_S);
    // a move's first interval is the wait for its first frame, not a frame: it is not counted
    if (act) { if (act.seen) { perf.frames++; perf.sum += real; perf.worst = Math.max(perf.worst, real); } act.seen = true; }
    tick(dt);
    draw();
    if (busy()) kick(); else { last = 0; setMoving(false); win.clearTimeout(dog); if (wanted) wantEngine(); }
  }
  function tick(dt) {
    // the contacts first, so the dial's recoil is in place before the dice are posed in the same frame
    if (hits.length) { fxT += dt; contacts(); }
    if (act) {
      act.t = act.tl.step(act.t, dt, act.k);
      act.tl.run(act.t);
      if (act && act.t >= act.tl.dur) finish(false);
    } else if (!starting) { idleT += dt; pump(); }
    if (!act || act.job.action === ACTIONS.SEAT) ahead();
  }
  /** A seat is choreographed and costs nothing, so its frames have room: the coming Clearing's throw is found in them. */
  function ahead() {
    if (!engine() || ladder.level > 0 || !stage.hub) return;
    if (stage.count() < WARM_THROW_AT && !queue.some((j) => j.action === ACTIONS.CLEARING)) return;
    searchFor(bandOf(stage, band).B).step(AHEAD_MS);
  }
  /** The one place a frame is drawn. A released context is rebuilt by `use()`; an unseen canvas is not drawn to. */
  function draw() {
    if (!stage.dirty) return;
    if (!surface.use()) return;
    if (stage.render()) perf.drawn++;
  }

  /* ── contacts: marks over the dice, and the recoil ── */
  function contacts() {
    const out = geo ? drawContacts(hits, fxT, geo) : { svg: "", recoil: STILL, live: false };
    for (let i = hits.length - 1; i >= 0; i--) { const h = hits[i]; if ((fxT - h.T) / h.rate > FX_LIFE[h.kind] + (h.hold ?? 0)) hits.splice(i, 1); }
    setRecoil(hits.length ? out.recoil : STILL, hits.length && fx ? out.svg : "");
  }
  function setRecoil(r, svg) {
    if (svg !== svgNow) { svgNow = svg; fxEl.innerHTML = svg; }
    if (sameRecoil(r, recoilNow)) return;
    recoilNow = r;
    stage.setPunch(r.scale, r.x, r.y);
    stage.setShake(r.shakeX + r.floorX, r.shakeY + r.floorY);
    fxEl.style.transform = r.shakeX || r.shakeY || r.floorX || r.floorY ? `translate(${r.shakeX + r.floorX}px,${r.shakeY + r.floorY}px)` : "";
    emit(EVENTS.RECOIL, { ...r });
  }

  /* ── the queue ── */
  const scale = () => { let k = 1; try { k = Number(motion?.() ?? 1); } catch { k = 1; } return Number.isFinite(k) ? Math.max(0, Math.min(4, k)) : 1; };
  const nextSeed = () => mixSeed(seed, 31, ++rolls);
  function enqueue(action, plan, { roll = false } = {}) {
    let resolveDone, resolveSettled;
    const done = new Promise((r) => { resolveDone = r; });
    done.settled = new Promise((r) => { resolveSettled = r; });
    if (destroyed) { const r = { action, id: 0, interrupted: true }; resolveSettled(r); resolveDone(r); return done; }
    queue.push({ action, plan, roll, id: ++ids, resolveDone, resolveSettled, settled: false });
    pump(); kick();
    return done;
  }
  /** What must pass between two moves: a beat between dice seated by one advance, and the breath before a Clearing lifts. */
  const gapAfter = (prev, next) => (prev !== ACTIONS.SEAT ? 0 : next === ACTIONS.SEAT ? TIMING.seat.gap : next === ACTIONS.CLEARING ? TIMING.clearAfterSeat : 0);
  function pump() {
    if (destroyed || act || starting || !queue.length) return;
    if (idleT < gapAfter(prevAction, queue[0].action) * scale()) return;
    const job = queue.shift();
    // a roll waits a moment for the engine if it is still loading; past that it is written by hand
    if (job.roll && physics && !physicsReady() && !physicsFailed()) {
      starting = job;
      Promise.race([loadPhysics(), new Promise((r) => win.setTimeout(r, PHYSICS_WAIT_MS))]).then(() => { if (starting === job) ready(job); });
      return;
    }
    ready(job);
  }
  /** Begin a move; a Clearing whose throw is still being looked for is held while the search runs in slices. */
  function ready(job) {
    starting = job;
    const until = now() + SEARCH_WAIT_MS;
    const go = () => {
      if (starting !== job) return;                       // flushed or destroyed meanwhile: it was begun there
      const searching = job.action === ACTIONS.CLEARING && engine() && stage.sockets.length >= SOCKETS && now() < until;
      if (searching && !searchFor(bandOf(stage, band).B).step(SEARCH_SLICE_MS)) { win.setTimeout(go, 4); return; }
      starting = null; begin(job, scale()); kick();
    };
    go();
  }
  function begin(job, k) {
    const tl = new Timeline(), ctx = { tl, k, job, result: {}, schedule: {} };
    /** A contact: drawn by the fx clock, announced on the action's. */
    ctx.hit = (h) => {
      const sock = h.k != null ? geo?.sockets[h.k] : null, xy = h.xy ?? (sock ? [sock.x, sock.y] : [0, 0]);
      if (k > 0) hits.push({ ...h, T: fxT + tl.real(h.t, k), rate: k, jit: Array.from({ length: 6 }, () => jitter()) });
      tl.at(h.t, () => emit(EVENTS.CONTACT, { action: job.action, kind: h.kind, index: h.k ?? -1, power: h.p ?? 0, hold: ms((h.hold ?? 0) * k), heavy: !!h.heavy, first: !!h.first, x: xy[0], y: xy[1] }));
    };
    ctx.settle = (payload) => { if (job.settled) return; job.settled = true; const p = { action: job.action, ...payload }; Object.assign(ctx.result, payload); emit(EVENTS.SETTLED, p); job.resolveSettled(p); };
    let ok = false;
    try { ok = job.plan(ctx) !== false; } catch (e) { console.error(`GLUniverse Suite | Tension Dice: "${job.action}" could not be planned`, e); }
    if (!ok) { settleJob(job, { action: job.action, id: job.id, interrupted: false, skipped: true }); prevAction = null; pump(); return; }
    tl.seal();
    act = { job, tl, t: 0, k, ctx };
    Object.assign(perf, { action: job.action, frames: 0, sum: 0, worst: 0, scripted: !!ctx.result.scripted });
    const schedule = {}; for (const [name, t] of Object.entries({ ...ctx.schedule, done: tl.dur })) schedule[name] = ms(tl.real(t, k));
    emit(EVENTS.PLAN, { action: job.action, id: job.id, schedule });
    tl.run(0);
    if (tl.dur <= 0) finish(false);
  }
  function settleJob(job, result) { if (!job.settled) { job.settled = true; job.resolveSettled(result); } job.resolveDone(result); }
  function finish(interrupted) {
    const a = act; if (!a) return;
    act = null;
    try { a.tl.run(Infinity); } catch (e) { console.error("GLUniverse Suite | Tension Dice: a move failed while finishing", e); }
    const result = { action: a.job.action, id: a.job.id, interrupted, ...a.ctx.result };
    prevAction = a.job.action; idleT = 0;
    emit(EVENTS.DONE, result);
    settleJob(a.job, result);
    warm();
  }
  /** End everything now: each move lands where it was going, every event fires in order, every promise resolves. */
  function flush() {
    let guard = 0;
    while ((act || starting || queue.length) && guard++ < 64) {
      if (act) finish(true);
      else if (starting) { const job = starting; starting = null; begin(job, 0); }
      else begin(queue.shift(), 0);
    }
    hits.length = 0; setRecoil(STILL, "");
    idleT = 1e3; prevAction = null;
    kick();
  }

  /* ── warm-up, in idle time: the engine, the hop library, the next Clearing's throw ── */
  /**
   * Ask for the engine. A roll needs it now. A seat does not need it at all (it is choreographed) and must not pay
   * for it: the engine's start is a long frame, so `idle: true` leaves the asking to the moment the stage is at rest.
   */
  function wantEngine({ idle = false } = {}) {
    if (!physics || asked) return;
    if (idle) { wanted = true; kick(); return; }          // asked for when the loop next finds the stage at rest
    asked = true; wanted = false;
    loadPhysics().then((ok) => { if (ok && !destroyed) warm(); });
  }
  const bandKey = (B) => `${B.xl.toFixed(2)},${B.xr.toFixed(2)},${B.zb.toFixed(2)},${B.zf.toFixed(2)}`;
  const throwSeed = () => mixSeed(seed, 101, clears);
  function searchFor(B) {
    const key = bandKey(B), s = throwSeed();
    if (search && (search.key !== key || search.seed !== s)) { search.dispose(); search = null; }
    if (!search) { search = new ThrowSearch({ seed: s, B }); search.key = key; }
    return search;
  }
  function warm() {
    win.clearTimeout(warmT);
    if (destroyed) return;
    warmT = win.setTimeout(warmStep, 300);
  }
  function warmStep() {
    if (destroyed || busy() || !engine()) return;
    if (!growHops(5)) { warmT = win.setTimeout(warmStep, 24); return; }
    if (stage.count() >= WARM_THROW_AT && stage.hub && !searchFor(bandOf(stage, band).B).step(5)) warmT = win.setTimeout(warmStep, 24);
  }
  /** The throw a Clearing plays: the engine's, found ahead of time if there was any; otherwise written by hand. */
  function throwFor(B) {
    let sim = null;
    if (engine()) { const s = searchFor(B); s.step(); sim = s.result; }
    search?.dispose(); search = null;
    sim ??= scriptThrow({ seed: throwSeed(), B });
    clears++;
    return sim;
  }

  /* ── geometry from the HUD ── */
  function setSockets(input) {
    const list = (Array.isArray(input) ? input : input?.sockets ?? []).slice(0, SOCKETS).map((s) => ({ x: Number(s.x), y: Number(s.y), size: Number(s.size ?? s.width ?? UI_REF_PX), angle: s.angle }));
    if (!list.length) return;
    let dial = Array.isArray(input) ? null : input?.dial ?? null;
    const size = list[0].size;
    if (!dial) { // the centre of the Sockets, and a rim in the approved dial's proportion to it
      const x = list.reduce((a, s) => a + s.x, 0) / list.length, y = list.reduce((a, s) => a + s.y, 0) / list.length;
      dial = { x, y, edge: (list.reduce((a, s) => a + Math.hypot(s.x - x, s.y - y), 0) / list.length) * (90 / 67.5) };
    }
    dial = { x: Number(dial.x), y: Number(dial.y), edge: Number(dial.edge), pocket: Number(dial.pocket ?? size * (32 / 28)) };
    for (const s of list) if (!Number.isFinite(s.angle)) s.angle = (Math.atan2(s.x - dial.x, -(s.y - dial.y)) * 180) / Math.PI;
    const next = JSON.stringify([list, dial, stage.W, stage.H]);
    if (next === sig) return;
    sig = next;
    geo = { ui: size / UI_REF_PX, unit: stage.U, width: stage.W, sockets: list, dial, floorLeft: 0, sparks: ladder.allows("sparks") };
    stage.setSockets(list, { x: dial.x, y: dial.y, size });
    geo.floorLeft = bandOf(stage, band).px.floorLeft;
    warm(); kick();
  }
  function resize() {
    if (destroyed) return;
    stage.W = win.innerWidth; stage.H = win.innerHeight;
    stage.layout(stage.W, stage.H, pixelRatio());
    sig = "";
    if (geo) setSockets({ sockets: geo.sockets, dial: geo.dial });
    kick();
  }
  function setSeated(values = []) {
    flush();
    stage.setSeated(Array.from({ length: SOCKETS }, (_, k) => values[k] ?? null), base);
    if (stage.count()) wantEngine();
    warm(); kick();
  }
  function setLook(look) {
    base = look === LOOKS.COMBAT ? LOOKS.COMBAT : LOOKS.NORMAL;
    stage.setLook(base, (d) => !d.loose && d.look !== "lit");
    kick();
  }

  /* ── the moves ── */
  function seat(index, value, { fill = null, heavy = null } = {}) {
    wantEngine({ idle: true });
    return enqueue(ACTIONS.SEAT, (c) => {
      const f = c01(fill ?? index / (SOCKETS - 1)), hard = heavy ?? index === SOCKETS - 1;
      const drop = makeDrop(stage, index, value, { seed: nextSeed(), fill: f });
      if (!drop) return false;
      drop.die.setLook(base);
      c.tl.span(0, drop.dur, (u, t) => drop.apply(t));
      c.tl.at(drop.dur, () => drop.done());
      c.hit({ kind: CONTACTS.SEAT, t: drop.impact, hold: drop.hold, k: index, p: drop.power, heavy: hard, ghost: drop.ghost });
      c.hit({ kind: CONTACTS.TAP, t: drop.land2, k: index, p: drop.power });
      c.schedule = { contact: drop.impact, release: drop.impact + drop.hold, tap: drop.land2 };
      c.result = { index, value, heavy: hard };
    });
  }
  function unseat(index) {
    return enqueue(ACTIONS.UNSEAT, (c) => {
      const leave = makeLeave(stage, index);
      if (!leave) return false;
      c.tl.span(0, leave.dur, (u, t) => leave.apply(t));
      c.tl.at(leave.dur, () => leave.done());
      c.result = { index };
    });
  }
  const holdOf = (opt, fallback) => (Number.isFinite(opt) ? Math.max(0, opt / 1000) : fallback);
  function risky(faces = [], { hold = null } = {}) {
    wantEngine();
    return enqueue(ACTIONS.RISKY, (c) => {
      const values = Array.from({ length: SOCKETS }, (_, k) => faces[k] ?? 0);
      const hops = makeHops(stage, values, { seed: nextSeed(), engine: engine() });
      if (!hops.count) return false;
      const TR = hops.dur + TIMING.rollResultAfter, TX = TR + holdOf(hold, TIMING.riskyHold);
      c.tl.span(0, hops.dur, (u, t) => hops.apply(t));
      c.tl.at(hops.dur, () => hops.done());
      for (const h of hops.hits) c.hit({ kind: CONTACTS.HOP, t: h.t, hold: h.hold, k: h.k });
      c.tl.at(TR, () => {
        stage.setLook("lit", (d) => d.value === 1);
        const seated = stage.dice.map((d, k) => (d ? k : -1)).filter((k) => k >= 0);
        c.settle({ faces: seated.map((k) => values[k]), ones: seated.map((k, i) => (values[k] === 1 ? i : -1)).filter((i) => i >= 0), points: seated.map((k) => [geo.sockets[k].x, geo.sockets[k].y]), sockets: seated });
      });
      c.tl.hold(TR, TX);
      c.tl.at(TX, () => { stage.setLook(base, (d) => !d.loose); emit(EVENTS.EXIT, { action: ACTIONS.RISKY }); });
      c.schedule = { contact: hops.hits[0]?.t ?? hops.dur, settled: TR, exit: TX };
      c.result = { scripted: hops.scripted > 0 };
    }, { roll: true });
  }
  function single(face, { hold = null } = {}) {
    wantEngine();
    return enqueue(ACTIONS.SINGLE, (c) => {
      const roll = makeHubRoll(stage, face, { seed: nextSeed(), engine: engine() });
      if (!roll) return false;
      const TR = roll.dur + TIMING.rollResultAfter, TX = TR + holdOf(hold, TIMING.singleHold), end = TX + TIMING.singleExit;
      c.tl.span(0, roll.dur, (u, t) => roll.apply(t));
      if (roll.hit) c.hit({ kind: CONTACTS.HUB, t: roll.hit.t, hold: roll.hit.hold, xy: roll.hit.xy });
      c.tl.at(TR, () => { roll.die.setLook(face === 1 ? "lit" : base); c.settle({ faces: [face], ones: face === 1 ? [0] : [], points: [roll.restPx()] }); });
      c.tl.hold(TR, TX);
      c.tl.at(TX, () => emit(EVENTS.EXIT, { action: ACTIONS.SINGLE }));
      c.tl.span(TX, end, (u) => roll.leave(u));
      c.tl.at(end, () => roll.done());
      c.schedule = { contact: roll.hit?.t ?? roll.dur, settled: TR, exit: TX };
      c.result = { scripted: roll.scripted };
    }, { roll: true });
  }
  function clearing(faces = [], { hold = null } = {}) {
    wantEngine();
    return enqueue(ACTIONS.CLEARING, (c) => {
      if (stage.sockets.length < SOCKETS) return false;
      const values = Array.from({ length: SOCKETS }, (_, k) => (isFace(faces[k]) ? faces[k] : 0));
      // all six are lifted out: a Socket this client never saw filled gets its die now
      for (let k = 0; k < SOCKETS; k++) if (!stage.dice[k]) { stage.dice[k] = new Die(stage, { k, value: values[k], look: base }); stage.rest(stage.dice[k]); }
      const where = bandOf(stage, band), sim = throwFor(where.B), thr = makeThrow(stage, sim, values);
      const T2 = thr.T2, rest = T2 + sim.play + 0.03, TR = T2 + sim.play + TIMING.resultAfter, TX = TR + holdOf(hold, TIMING.clearingHold), end = TX + TIMING.exit + 0.02;
      c.tl.at(0, () => { stage.fitShadow("screen"); emit(EVENTS.LIFT, { action: ACTIONS.CLEARING }); });
      c.tl.span(0, rest, (u, t) => thr.apply(t));
      c.tl.at(rest, () => thr.settle());
      c.tl.at(T2, () => emit(EVENTS.THROW, { action: ACTIONS.CLEARING }));
      for (const h of throwHits(stage, sim)) c.hit({ kind: CONTACTS.FLOOR, t: T2 + h.t, hold: h.hold, first: h.first, xy: h.xy, k: h.k });
      c.tl.at(TR, () => { thr.result(true); c.settle({ faces: values, ones: thr.ones, points: thr.points() }); });
      c.tl.hold(TR, TX);
      c.tl.at(TX, () => emit(EVENTS.EXIT, { action: ACTIONS.CLEARING }));
      c.tl.span(TX, TX + TIMING.exit, (u) => thr.exit(u));
      c.tl.at(end, () => { thr.done(); stage.fitShadow("hud"); });
      c.schedule = { lift: 0, band: thr.lift, throw: T2, contact: T2 + Math.max(0, sim.hit0), settled: TR, exit: TX };
      c.result = { scripted: thr.scripted };
    }, { roll: true });
  }

  /**
   * A Complication's Severity: two dice thrown onto the band (2d6, `faces`).
   * They are no Socket's, so the clock's dice stay where they are. Always the
   * hand-written throw: the engine's search is kept for the next Clearing.
   */
  function severity(faces = [], { hold = null, red = false } = {}) {
    return enqueue(ACTIONS.SEVERITY, (c) => {
      if (!stage.sockets.length) return false;
      const values = [0, 1].map((k) => (isFace(faces[k]) ? faces[k] : 0));
      const where = bandOf(stage, band), sim = pairOf(scriptThrow({ seed: mixSeed(seed, 211, ++severities), B: where.B })), pair = makePair(stage, sim, values);
      const T2 = pair.T2, rest = T2 + sim.play + 0.03, TR = T2 + sim.play + TIMING.severityResultAfter, TX = TR + holdOf(hold, TIMING.severityHold), end = TX + TIMING.exit + 0.02;
      c.tl.at(0, () => stage.fitShadow("screen"));
      c.tl.span(0, rest, (u, t) => pair.apply(t));
      c.tl.at(rest, () => pair.settle());
      c.tl.at(T2, () => emit(EVENTS.THROW, { action: ACTIONS.SEVERITY }));
      for (const h of throwHits(stage, sim)) c.hit({ kind: CONTACTS.FLOOR, t: T2 + h.t, hold: h.hold, first: h.first, xy: h.xy, k: h.k });
      c.tl.at(TR, () => { pair.result(red); c.settle({ faces: values, ones: [], points: pair.points() }); });
      c.tl.hold(TR, TX);
      c.tl.at(TX, () => emit(EVENTS.EXIT, { action: ACTIONS.SEVERITY }));
      c.tl.span(TX, TX + TIMING.exit, (u) => pair.exit(u));
      c.tl.at(end, () => { pair.done(); stage.fitShadow("hud"); });
      c.schedule = { throw: T2, contact: T2 + Math.max(0, sim.hit0), settled: TR, exit: TX };
      c.result = { scripted: true };
    });
  }

  function destroy() {
    if (destroyed) return;
    flush();
    destroyed = true;
    win.cancelAnimationFrame(raf); win.clearTimeout(dog); win.clearTimeout(warmT); raf = 0;
    win.removeEventListener("resize", resize);
    search?.dispose(); search = null;
    offBudget(); ladder.dispose(); surface.dispose();
    setMoving(false);
    dropContext();
    root.remove(); listeners.clear();
  }

  stage.W = win.innerWidth; stage.H = win.innerHeight; stage.ratio = pixelRatio();
  win.addEventListener("resize", resize);
  // the first answer comes before anyone can listen: say it again once the caller has subscribed
  if (!mountContext()) Promise.resolve().then(() => { if (!destroyed && !available) emit(EVENTS.CONTEXT, { state: "unavailable" }); });

  return {
    on, setSockets, setSeated, setLook, seat, unseat, risky, single, clearing, severity, flush, destroy,
    /** Where a Clearing lands (CSS px): the HUD's band and the dice's floor inside it. */
    band: () => bandOf(stage, band).px,
    /** False when no WebGL context could be had; the moves still resolve and announce. */
    get available() { return available; },
    get busy() { return busy(); },
    /** The faces seated now, by Socket (null: empty). */
    values: () => stage.values(),
    /** For the preview and the checks: what was drawn and how. */
    stats: () => ({ ...perf, avg: perf.frames ? perf.sum / perf.frames : 0, level: ladder.level, engine: engine(), loaded: physicsReady(), ratio: stage.ratio, buffer: canvas ? [canvas.width, canvas.height] : null, moving, queued: queue.length, pending: !!raf, looks: stage.dice.map((d) => d?.look ?? null) }),
    /** The layer's root element. */
    element: root,
  };
}
