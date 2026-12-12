/**
 * The Tension Clock's heat, live: the layer the HUD seats in the dial's
 * `data-heatslot` (dial.mjs `heat: "gl"`), drawing heat.mjs's shader.
 *
 * It draws on the time HUD's ONE WebGL2 context, the weather's
 * (weather/effects.js `SharedFx`), into the corner of its detached canvas, and
 * copies that frame onto its own 2D canvas in the same task, so lighting the
 * clock costs the browser no context of its own. The 2D canvas keeps its
 * picture when the shared context is released.
 *
 * The rules it keeps:
 *   • One frame clock. Shedding is `Budget.ladder(LADDER_ID, SHED_ORDER)`: the
 *     full idle rate goes first, then the flow (the plate holds still), then
 *     resolution. A pour always runs at the full rate: it is the beat.
 *   • A registered surface: paused off screen, its claim on the shared context
 *     let go when idle.
 *   • Whole-turn loops: time reaches the shader as a phase of HEAT_LOOP, and
 *     every rate there is a whole number of turns.
 *   • It draws only while something moves: a pour or drain, the flow (while
 *     ambient motion is allowed), or the tone's glide after the dial changed.
 *   • Calm at rest. The loud motion is the stir (heat.mjs HEAT_STIR), one value
 *     a stretch: raised on the plate a pour or a drain runs on and settling
 *     after it, and on every plate by the last two rungs.
 *
 * The canvas is moved, not rebuilt, when the dial's SVG is replaced, so the
 * picture survives every repaint. If WebGL2 is unavailable, `create()` returns
 * null and the dial draws its SVG plate (`heat: "svg"`).
 */

import { Budget } from "../../../core/budget.mjs";
import { Surfaces } from "../../../core/gl-surfaces.mjs";
import { followAmbientTier } from "../ambient.mjs";
import { SharedFx } from "../weather/effects.js";
import { SOCKETS } from "./const.mjs";
import {
  HEAT_VERT, HEAT_FRAG, HEAT_UNIFORMS, HEAT_LOOP, HEAT_FPS, HEAT_DPR, HEAT_FOLLOW,
  SHED_ORDER, heatRing, heatTargets, heatOwned, heatLevel, heatStir, easingFn
} from "./heat.mjs";

export { SHED_ORDER } from "./heat.mjs";

const LADDER_ID = "clocks-tension-heat";
const PROGRAM = Object.freeze({ key: "tension-heat", vert: HEAT_VERT, frag: HEAT_FRAG, uniforms: HEAT_UNIFORMS });
/** Accept a frame a little early so the cadence locks to whole display frames. */
const FRAME_SLACK = 0.85;
/** How long past its end a tween waits for a frame before it lands on its own (ms). */
const LAND_SLACK = 50;

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

/** A CSS colour as 0..1 rgb, through a 1×1 canvas (any syntax the browser paints: oklab, color-mix, hex). */
let probe = null;
function rgbOf(css, fallback = [0, 0, 0]) {
  try {
    probe ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (!probe || !css) return fallback;
    probe.clearRect(0, 0, 1, 1);
    probe.fillStyle = "#000";
    probe.fillStyle = css;
    probe.fillRect(0, 0, 1, 1);
    const d = probe.getImageData(0, 0, 1, 1).data;
    return [d[0] / 255, d[1] / 255, d[2] / 255];
  } catch { return fallback; }
}

export class HeatLayer {
  /** A heat layer, or null where WebGL2 cannot be had (the dial then draws its SVG plate). */
  static create() {
    if (typeof document === "undefined" || !SharedFx.supported()) return null;
    try { return new HeatLayer(); }
    catch (err) { console.warn("gluniverse-foundry-modules | clocks-tracker | tension heat init failed", err); return null; }
  }

  constructor() {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas unavailable");
    canvas.className = "gltn-heatcanvas";
    canvas.setAttribute("aria-hidden", "true");
    this.canvas = canvas; this.ctx = ctx;
    this.box = null;            // the dial box the slot sits in (its classes carry the tone)
    this.fill = new Array(SOCKETS).fill(0);
    this.own = new Array(SOCKETS).fill(0);
    this.anims = new Map();     // k → { from, to, start, dur, delay, ease, done }
    this.ring = null;
    this.face = 0;
    this.level = { heat: 0, throb: 0, stir: 0, still: false };
    this.colors = { tone: [0, 0, 0], hot: [0, 0, 0], white: [1, 1, 1], ink: [0, 0, 0], bed: [0, 0, 0] };
    this._landed = new Array(SOCKETS).fill(null); // when each stretch's last pour or drain landed: its stir settles from then
    this.stir = new Array(SOCKETS).fill(0);
    this._t = 0;                // seconds of heat time; held while the flow may not run
    this._last = null;
    this._lastTick = -Infinity;
    this._follow = 0;           // draw until then, so the tone's glide is followed
    this._raf = 0;
    this._paused = false;
    this._claim = false;
    this._failed = false;
    this._ladder = Budget.ladder(LADDER_ID, SHED_ORDER);
    // a ladder that recovers must start the flow again, not only resize
    this._offBudget = Budget.onChange(() => { if (this._fit()) this._draw(); this._kick(); });
    this._frame = Budget.measure(LADDER_ID, () => this._draw());
    this.surface = Surfaces.register({
      id: LADDER_ID,
      element: () => this.canvas,
      pause: () => { this._paused = true; this._stop(); },
      resume: () => { this._paused = false; this._draw(); this._kick(); },
      release: () => this._unclaim(),
      restore: () => this._reclaimNow()
    });
  }

  /** Whether the layer can draw: a context was had and the program compiled. */
  get live() { return !!this.canvas && !this._failed; }

  /**
   * Seat the layer in a freshly painted dial and tell it what the dial shows.
   *   slot   the dial's `[data-heatslot]`
   *   box    the `.gltn-dialbox` it sits in
   *   view   the dial's view model; geo its geometry; pour the stretches held for a pour
   */
  mount(slot, box, view, geo, { pour = [] } = {}) {
    if (!this.canvas) return;
    const moved = !!slot && this.canvas.parentNode !== slot;
    if (moved) slot.append(this.canvas);
    if (box && box !== this.box) {
      this.box = box;
      this._offTier?.();
      this._offTier = followAmbientTier(box, rate => {
        this._rate = rate;
        this._kick();
      });
    }
    const target = heatTargets(view, { pour });
    // the HUD repaints on every tick of the world's time: only a change of what the dial shows is drawn
    const owned = heatOwned(view, { pour });
    const sig = [view.face, geo.box, view.heat, view.locked ? 1 : 0, target.join(""), owned.join(""), box?.className ?? ""].join("|");
    if (!moved && sig === this._sig && !this.anims.size) return;
    this._sig = sig;
    this.ring = heatRing(geo, view.face);
    this.face = view.face === "daily" ? 1 : 0;
    this.level = heatLevel(view);
    for (let k = 0; k < SOCKETS; k++) {
      if (this.anims.has(k) || this._draining) continue;
      this.fill[k] = target[k];
      this.own[k] = owned[k];
    }
    this._readColors(true);
    this._follow = now() + HEAT_FOLLOW;
    this._fit();
    this._draw();
    this._kick();
  }

  /** Pour stretch k's heat out from its Socket. Resolves when it has landed. */
  pour(k, ms, easing) {
    return this._tween(k, 0, 1, ms, 0, easing);
  }

  /**
   * Drain the lit stretches back into their Sockets, each after its own delay
   * (the sixth first). Resolves when every one is out; the stretches stay
   * unlit until the dial says otherwise.
   */
  async drain(ks, ms, delayOf, easing) {
    this._draining = true;
    try { await Promise.all(ks.map((k) => this._tween(k, this.fill[k], 0, ms, delayOf(k), easing))); }
    finally { this._draining = false; }
  }

  /** Copy the picture into a cloned dial's canvas (the Active Clock's old face, turning out). */
  copyInto(svg) {
    const c = svg?.querySelector?.("canvas.gltn-heatcanvas");
    if (!c || !this.canvas) return;
    c.width = this.canvas.width; c.height = this.canvas.height;
    try { c.getContext("2d")?.drawImage(this.canvas, 0, 0); } catch { /* nothing to copy */ }
  }

  destroy() {
    this._stop();
    for (const a of this.anims.values()) { clearTimeout(a.timer); a.done?.(); }
    this.anims.clear();
    this._offBudget?.();
    this._offTier?.();
    this._ladder?.dispose?.();
    this.surface?.dispose();
    this._unclaim();
    this.canvas?.remove();
    this.canvas = null; this.ctx = null; this.surface = null; this.box = null;
  }

  /* ------------------------------ internals ------------------------------ */

  _tween(k, from, to, ms, delay, easing) {
    return new Promise((resolve) => {
      const prev = this.anims.get(k);
      if (prev) { clearTimeout(prev.timer); prev.done?.(); }
      const ease = easingFn(easing);
      this.fill[k] = from;
      this.own[k] = 1;
      const a = { from, to, start: now() + Math.max(0, delay), dur: Math.max(1, ms), ease, done: resolve, timer: 0 };
      // a paused surface draws no frames, so a tween also lands at its wall-clock deadline: the playback queue waits on it
      a.timer = setTimeout(() => { if (this.anims.get(k) === a) { this._land(k, a, now()); this._draw(); } }, Math.max(0, delay) + a.dur + LAND_SLACK);
      this.anims.set(k, a);
      this._kick();
    });
  }

  /** A tween reaches its end: the stretch holds its value and its stir settles from now. */
  _land(k, a, t) {
    clearTimeout(a.timer);
    this.fill[k] = a.to;
    this.anims.delete(k);
    this._landed[k] = t;
    a.done();
  }

  _readColors(all) {
    if (!this.box) return;
    let cs;
    try { cs = getComputedStyle(this.box); } catch { return; }
    // the black body's three colours glide with the rung, so they are followed together
    this.colors.tone = rgbOf(cs.getPropertyValue("--gltn-heat").trim(), this.colors.tone);
    this.colors.hot = rgbOf(cs.getPropertyValue("--gltn-heat-hot").trim(), this.colors.hot);
    this.colors.white = rgbOf(cs.getPropertyValue("--gltn-heat-white").trim(), this.colors.white);
    if (all) {
      this.colors.ink = rgbOf(cs.getPropertyValue("--gltn-ink-0").trim(), this.colors.ink);
      this.colors.bed = rgbOf(cs.getPropertyValue("--gltn-ink-4").trim(), this.colors.bed);
    }
  }

  /** Size the backing store to the dial at this density. True if it changed (which clears it). */
  _fit() {
    if (!this.canvas || !this.box) return false;
    const css = Math.max(8, this.box.clientWidth || 196);
    const cap = this._ladder.allows("resolution") ? HEAT_DPR.max : HEAT_DPR.shed;
    const px = Math.max(8, Math.round(css * Math.min(globalThis.devicePixelRatio || 1, cap)));
    if (this.canvas.width === px && this.canvas.height === px) return false;
    this.canvas.width = px; this.canvas.height = px;
    return true;
  }

  get _flowing() {
    return this._rate > 0 && Budget.ambientAllowed && this._ladder.allows("flow") && !this.level.still && this.fill.some((f) => f > 0);
  }

  _kick() {
    if (this._raf || this._paused || !this.canvas || typeof requestAnimationFrame !== "function") return;
    this._raf = requestAnimationFrame((t) => this._loop(t));
  }

  _stop() {
    if (this._raf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(this._raf);
    this._raf = 0;
    this._last = null;
  }

  _loop(t) {
    this._raf = 0;
    if (!this.canvas || this._paused) return;
    const pouring = this.anims.size > 0, following = t < this._follow, flowing = this._flowing;
    if (!pouring && !following && !flowing) { this._last = null; return; }
    this._now = t;
    const fps = pouring ? HEAT_FPS.pour : this._ladder.allows("fullRate") ? HEAT_FPS.idle : HEAT_FPS.shed;
    if (t - this._lastTick >= (1000 / fps) * FRAME_SLACK) {
      this._lastTick = t;
      // a gap (a hidden tab, a paused surface) is not motion: never jump the flow
      const dt = this._last == null ? 0 : Math.min(0.1, (t - this._last) / 1000);
      this._last = t;
      if (flowing) this._t = (this._t + dt * this._rate) % (HEAT_LOOP * 1024);
      this._step(t);
      if (following) this._readColors(false);
      this._frame();
    }
    this._kick();
  }

  /** Advance every tween to wall-clock time t; a finished one lands and resolves. */
  _step(t) {
    for (const [k, a] of this.anims) {
      const x = (t - a.start) / a.dur;
      if (x < 0) { this.fill[k] = a.from; continue; }
      this.fill[k] = a.from + (a.to - a.from) * a.ease(Math.min(1, x));
      if (x >= 1) this._land(k, a, t);
    }
  }

  _reclaimNow() {
    if (this._claim) return;
    this._claim = true;
    SharedFx.claim();
  }

  _unclaim() {
    if (!this._claim) return;
    this._claim = false;
    SharedFx.unclaim();
  }

  _draw() {
    if (!this.canvas || !this.ring || this._paused || this._failed) return;
    if (!this.surface.use()) return;
    this._reclaimNow();
    const w = this.canvas.width, h = this.canvas.height;
    const { ring, gap, slant, near, reach, box } = this.ring, C = this.colors, L = this.level;
    const flow = this._flowing ? 1 : 0;
    // the stir is motion, so a plate held still shows none of it; and it is each plate's own: a pour stirs the stretch it runs on
    const at = this._now ?? now();
    for (let k = 0; k < SOCKETS; k++) this.stir[k] = flow ? heatStir(L, { pouring: this.anims.has(k), since: this._landed[k] == null ? null : at - this._landed[k] }) : 0;
    const phase = (this._t % HEAT_LOOP) / HEAT_LOOP;
    const src = SharedFx.renderer().drawProgram(PROGRAM, (gl, loc) => {
      gl.uniform2f(loc.uRes, w, h);
      gl.uniform1f(loc.uBox, box);
      gl.uniform4f(loc.uRing, ring[0], ring[1], ring[2], ring[3]);
      gl.uniform1f(loc.uFace, this.face);
      gl.uniform1f(loc.uGap, gap);
      gl.uniform1f(loc.uSlant, slant);
      gl.uniform1f(loc.uNear, near);
      gl.uniform1f(loc.uReach, reach);
      gl.uniform1fv(loc.uFill, this.fill);
      gl.uniform1fv(loc.uOwn, this.own);
      gl.uniform1f(loc.uHeat, L.heat);
      gl.uniform1f(loc.uPhase, phase);
      gl.uniform3fv(loc.uTone, C.tone);
      gl.uniform3fv(loc.uHot, C.hot);
      gl.uniform3fv(loc.uWhite, C.white);
      gl.uniform3fv(loc.uInk, C.ink);
      gl.uniform3fv(loc.uBed, C.bed);
      gl.uniform1f(loc.uFlow, flow);
      gl.uniform1f(loc.uThrob, L.throb && flow ? 1 : 0);
      gl.uniform1fv(loc.uStir, this.stir);
    }, w, h);
    if (!src) {
      // no context, or the program would not compile: hand the dial back its SVG plate
      this._failed = true;
      this.onFail?.();
      return;
    }
    this.ctx.clearRect(0, 0, w, h);
    this.ctx.drawImage(src.canvas, src.sx, src.sy, src.w, src.h, 0, 0, w, h);
  }
}
