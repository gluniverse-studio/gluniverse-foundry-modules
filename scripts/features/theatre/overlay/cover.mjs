/**
 * Theatre — the cover layer: the still a cut freezes, and Limbo.
 *
 * PURE DOM: no `game`, `canvas`, `foundry`, `ui` or `Hooks`. The caller hands
 * in the still as a ready canvas (main.mjs reads it off Foundry's renderer); the
 * preview page drives this exact file.
 *
 * One fixed layer, `#glth-cover`, laid directly over Foundry's canvas and UNDER
 * everything else: under Stage's cast (so Limbo is the room the cast stands in,
 * and a still never hides them) and under Foundry's interface (so a player can
 * still chat while the screen rests in Limbo). Film black, the bars and the
 * titles are the title overlay's, above all of it.
 *
 *   still  a copy of this client's view the moment a cut arrives, laid exactly
 *          over the canvas. The background is swapped under it (a full canvas
 *          redraw), then it is pushed, wiped or faded away (`reveal`).
 *   limbo  the living dark a Hold rests in: near-black, banks of smoke drifting
 *          very slowly in the hue of the Shot that was left, film grain, a
 *          vignette, and the line. It is a cover too: leaving it, the scene is
 *          redrawn under it and it is revealed off like a still.
 *   voice  Limbo's line, in its own thin layer (#glth-limbo-voice) just OVER
 *          Stage's cast and under the title overlay: a cast standing in Limbo
 *          must never hide the words. It goes with Limbo.
 *
 * Motion. Every duration comes from the caller's scaled half or from LIMBO and
 * TIMING (constants.mjs), times the motion scale the caller passes. Limbo's
 * drift periods are whole multiples of one loop, so nothing in it visibly
 * restarts, and it moves only transforms and opacity (composited, no paint).
 */

import { LIMBO, TIMING } from "../constants.mjs";
import { resolveFace, setVoice } from "./title-overlay.mjs";

export const COVER_ID = "glth-cover";
export const VOICE_ID = "glth-limbo-voice";

/** The outgoing cover slides clear along a soft, vertical edge. */
export const WIPE_MASK = "linear-gradient(90deg, transparent 0%, transparent 42%, #000 58%, #000 100%)";

/** Where each smoke bank sits and how far it drifts (vw/vh), and its size (vmax). */
const BANKS = Object.freeze([
  Object.freeze({ x: 18, y: 62, size: 95, dx: 14, dy: -8, scale: 1.18, alpha: 1 }),
  Object.freeze({ x: 78, y: 30, size: 80, dx: -12, dy: 10, scale: 1.12, alpha: 0.75 }),
  Object.freeze({ x: 52, y: 88, size: 110, dx: 8, dy: -12, scale: 1.1, alpha: 0.55 }),
]);

const now = () => performance.now();
const el = (tag, cls) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  return n;
};

let _grainUrl = null;
/** A small tile of film grain, drawn once per page (monochrome, mid-grey centred). */
function grainUrl() {
  if (_grainUrl) return _grainUrl;
  try {
    const n = 160;
    const c = document.createElement("canvas");
    c.width = n; c.height = n;
    const ctx = c.getContext("2d");
    const img = ctx.createImageData(n, n);
    let seed = 1337;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.round(128 + (rnd() + rnd() - 1) * 110);
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    _grainUrl = c.toDataURL("image/png");
  } catch { _grainUrl = ""; }
  return _grainUrl;
}

// One deterministic tile, in two sizes at different focal depths. The
// texture is never redrawn during the hold.
let dust;
function dustUrl() {
  if (dust !== undefined) return dust;
  try {
    const tile = document.createElement("canvas");
    tile.width = tile.height = 640;
    const ctx = tile.getContext("2d");
    ctx.fillStyle = "white";
    for (let i = 0; i < 122; i++) {
      ctx.globalAlpha = .2 + .8 * ((i * 59) % 87) / 87;
      ctx.beginPath();
      ctx.arc(3 + (i * 237) % 633, 3 + (i * i * 79) % 631, .5 + ((i * 37) % 17) / 12, 0, Math.PI * 2);
      ctx.fill();
    }
    dust = tile.toDataURL("image/png");
  } catch { dust = ""; }
  return dust;
}

export class CoverLayer {
  /**
   * @param {object} [o]
   * @param {HTMLElement} [o.root=document.body]
   */
  constructor({ root = null } = {}) {
    this.root = root;
    this.node = null;
    this.voice = null;
    this.still = null;
    this.limbo = null;
    this._k = 1;
    this._loops = [];        // Limbo's endless animations
    this._anims = [];        // reveals and line beats
    this._face = null;
  }

  mount() {
    if (this.node?.isConnected) return this.node;
    const host = this.root ?? document.body;
    document.getElementById(COVER_ID)?.remove();
    const n = el("div", "glth-cover gl-type");
    n.id = COVER_ID;
    n.setAttribute("aria-hidden", "true");
    // Straight after Foundry's board, so the canvas is the only thing under it.
    const board = host.querySelector?.(":scope > #board");
    if (board) board.after(n); else host.append(n);
    this.node = n;
    // The line's layer: after the cover, so the title overlay (mounted later at the same z) stays over it.
    document.getElementById(VOICE_ID)?.remove();
    const v = el("div", "glth-limbo-voice gl-type");
    v.id = VOICE_ID;
    v.setAttribute("aria-hidden", "true");
    n.after(v);
    this.voice = v;
    return n;
  }

  unmount() {
    this.clear();
    this.node?.remove();
    this.voice?.remove();
    this.node = null;
    this.voice = null;
  }

  /** Nothing covering: drop the still and Limbo at once. */
  clear() {
    this.dropStill();
    this.dropLimbo();
  }

  get hasStill() { return !!this.still?.isConnected; }
  get hasLimbo() { return !!this.limbo?.isConnected; }

  /* ── the still ─────────────────────────────────────────────────────── */

  /**
   * Lay a still of the outgoing view over the canvas. `source` is a canvas (or
   * image) already holding the picture; it is adopted, not copied. Over Limbo,
   * the still sits above it.
   */
  showStill(source) {
    if (!source) return false;
    if (!this.node) this.mount();
    this.dropStill();
    const s = source;
    s.classList?.add("glth-still");
    this.node.append(s);
    this.still = s;
    return true;
  }

  dropStill() {
    this._cancel((a) => a.el === this.still);
    this.still?.remove();
    this.still = null;
  }

  /* ── Limbo ─────────────────────────────────────────────────────────── */

  /**
   * Put Limbo up, under any still (so a still can be revealed off it).
   * @param {object} o
   * @param {string|null} [o.hue]   the hue of the Shot that was left ("#rrggbb")
   * @param {string} [o.line]       the line; shown at once only with `settle`
   * @param {object|string} [o.face] FACES entry or key: the line is set in its secondary voice
   * @param {boolean} [o.settle]    show it as it rests now (a late joiner), line and all
   * @param {number} [o.scale]      motion scale
   * @param {boolean} [o.fade]      fade it up (when nothing else covers the change)
   */
  showLimbo({ hue = null, line = "", face = null, settle = false, scale = 1, fade = false } = {}) {
    if (!this.node) this.mount();
    if (this.hasLimbo && this._k !== scale) {
      for (const a of this._loops) a.cancel();
      this._loops = [];
      this._k = scale;
      this._startLoops();
    }
    this._k = scale;
    this._face = resolveFace(face);
    const color = /^#[0-9a-f]{6}$/i.test(String(hue ?? "")) ? hue : LIMBO.fallbackHue;
    if (!this.limbo?.isConnected) {
      const L = el("div", "glth-limbo");
      const banks = BANKS.map(() => el("div", "glth-limbo-bank"));
      const grain = el("div", "glth-limbo-grain");
      const g = grainUrl();
      if (g) grain.style.backgroundImage = `url(${g})`;
      const vignette = el("div", "glth-limbo-vignette");
      const line = el("div", "glth-limbo-line");
      const motes = [el("div", "glth-limbo-dust"), el("div", "glth-limbo-dust")];
      const tile = dustUrl();
      if (tile) for (const m of motes) m.style.backgroundImage = `url(${tile})`;
      L.append(...banks, ...motes, grain, vignette);
      (this.voice?.isConnected ? this.voice : L).append(line);
      // Under a still, so a still is revealed off Limbo.
      this.node.prepend(L);
      this.limbo = L;
      this.$limbo = { banks, grain, line, motes };
      this._startLoops();
      if (fade) this._run(L, [{ opacity: 0 }, { opacity: 1 }], { duration: TIMING.limboIn * scale, easing: this._ease("ease") });
    }
    this.limbo.style.setProperty("--glth-limbo-hue", color);
    this.limbo.style.setProperty("--glth-limbo-glow", String(LIMBO.glow));
    this._setLineText(line ?? "");
    this.$limbo.line.style.opacity = settle && line ? "1" : "0";
  }

  /** Ease the line in (it is already set) on the half's clock. */
  showLine({ at = 0, dur = TIMING.lineIn, startAt = now() } = {}) {
    const n = this.$limbo?.line;
    if (!n || !n.textContent) return;
    this._cancel((a) => a.el === n);
    this._run(n, this._k < .8 ? [{ opacity: 0 }, { opacity: 1 }] : [
      { opacity: 0, transform: "translateY(9px)", clipPath: "inset(0 49%)" },
      { opacity: 1, transform: "translateY(0)", clipPath: "inset(0 0)" },
    ], { delay: at, duration: Math.max(1, dur), easing: this._ease("ease") }, startAt);
  }

  /** Change the line over a resting Limbo: the old one fades, the new one rises. */
  setLine(text, { face = null, scale = this._k, settle = false } = {}) {
    if (!this.hasLimbo) return;
    if (face) this._face = resolveFace(face);
    const n = this.$limbo.line;
    const next = String(text ?? "");
    if (next === n.textContent && n.style.opacity !== "0") return;
    this._cancel((a) => a.el === n);
    if (settle) { this._setLineText(next); n.style.opacity = next ? "1" : "0"; return; }
    const half = (TIMING.lineCross * scale) / 2;
    const out = this._run(n, [{ opacity: Number(getComputedStyle(n).opacity) || 0 }, { opacity: 0 }], { duration: Math.max(1, half), easing: this._ease("exit") });
    const swap = () => {
      if (!this.hasLimbo) return;
      this._setLineText(next);
      if (!next) { n.style.opacity = "0"; return; }
      this._run(n, [
        { opacity: 0, transform: "translateY(6px)", filter: "blur(4px)" },
        { opacity: 1, transform: "none", filter: "blur(0px)" },
      ], { duration: Math.max(1, half * 2), easing: this._ease("ease") });
    };
    if (out?.finished) out.finished.then(swap, () => {}); else swap();
  }

  dropLimbo() {
    for (const a of this._loops) a.cancel();
    this._loops = [];
    const line = this.$limbo?.line;
    this._cancel((a) => a.el === this.limbo || a.el === line || this.limbo?.contains(a.el));
    line?.remove();
    this.limbo?.remove();
    this.limbo = null;
    this.$limbo = null;
  }

  _setLineText(text) {
    const n = this.$limbo?.line;
    if (!n) return;
    n.textContent = text;
    setVoice(n, this._face?.secondary ?? resolveFace(null).secondary);
    n.classList.toggle("glth-limbo-line--serif", !(this._face?.secondary?.upper ?? true));
  }

  /**
   * Limbo's drift: each smoke bank breathes and wanders on its own whole number
   * of loops, and the grain steps at its own frame rate. Endless; cancelled with
   * Limbo. Quiet motion tiers hold the painted layers still.
   */
  _startLoops() {
    const ease = this._ease("inout");
    this.$limbo.motes.forEach((m, i) => {
      if (this._k < .8) return;
      this._loops.push(m.animate([
        { transform: "translate3d(0,5%,0)" },
        { transform: `translate3d(${i ? -3 : 6}%,-7%,0)` },
      ], { duration: LIMBO.loop * 1000 * (i + 1) * this._k, iterations: Infinity, direction: "alternate", easing: ease }));
    });
    this.$limbo.banks.forEach((b, i) => {
      const B = BANKS[i];
      b.style.left = `${B.x}vw`;
      b.style.top = `${B.y}vh`;
      b.style.width = b.style.height = `${B.size}vmax`;
      b.style.setProperty("--glth-limbo-bank", String(B.alpha));
      if (this._k < .8) return;
      const period = LIMBO.loop * LIMBO.drift[i % LIMBO.drift.length] * 1000 * this._k;
      this._loops.push(b.animate([
        { transform: "translate(-50%, -50%) scale(1)", opacity: 0.75 },
        { transform: `translate(calc(-50% + ${B.dx}vw), calc(-50% + ${B.dy}vh)) scale(${B.scale})`, opacity: 1 },
      ], { duration: period / 2, iterations: Infinity, direction: "alternate", easing: ease }));
    });
    // Grain: jump between offsets at LIMBO.grainFps, a cycle of whole frames.
    if (this._k < .8) return;
    const frames = 8;
    const offsets = Array.from({ length: frames }, (_, i) => `translate(${((i * 37) % 100) - 50}px, ${((i * 61) % 100) - 50}px)`);
    this._loops.push(this.$limbo.grain.animate(offsets.map((transform) => ({ transform })), {
      duration: (frames / LIMBO.grainFps) * 1000, iterations: Infinity, easing: `steps(${frames}, jump-none)`,
    }));
  }

  /* ── revealing a cover ─────────────────────────────────────────────── */

  /**
   * Take a cover away the way the style says, on the half's clock, and remove
   * it when it has gone. `which` is "still" or "limbo".
   * @param {"still"|"limbo"} which
   * @param {{ mode: string, at: number, dur: number }} reveal   from a scaled in-half
   * @param {{ startAt?: number }} [o]
   * @returns {Promise<void>} resolves once it is gone
   */
  reveal(which, reveal, { startAt = now() } = {}) {
    const node = which === "limbo" ? this.limbo : this.still;
    if (!node?.isConnected) return Promise.resolve();
    const drop = () => (which === "limbo" ? this.dropLimbo() : this.dropStill());
    const { mode = "fade", at = 0, dur = 0 } = reveal ?? {};
    let anim = null;
    const opts = { delay: at, duration: Math.max(1, dur), easing: this._ease(mode === "wipe" ? "inout" : "ease"), fill: "forwards" };
    if (mode === "push") {
      // The outgoing view eases back and dissolves; the new scene is already under it.
      anim = this._run(node, [
        { transform: "scale(1)", opacity: 1, filter: "brightness(1)" },
        { transform: "scale(0.96)", opacity: 0, filter: "brightness(1.25)" },
      ], opts, startAt);
    } else if (mode === "wipe") {
      node.style.maskImage = WIPE_MASK;
      node.style.webkitMaskImage = WIPE_MASK;
      node.style.maskSize = node.style.webkitMaskSize = "300% 100%";
      node.style.maskRepeat = node.style.webkitMaskRepeat = "no-repeat";
      anim = this._run(node, [
        { maskPosition: "100% 0", webkitMaskPosition: "100% 0" },
        { maskPosition: "0% 0", webkitMaskPosition: "0% 0" },
      ], opts, startAt);
    } else if (mode === "none") {
      drop();
      return Promise.resolve();
    } else {
      anim = this._run(node, [{ opacity: 1 }, { opacity: 0 }], opts, startAt);
    }
    // Limbo's line lives in its own layer: it goes with Limbo, over the same beat.
    const line = which === "limbo" ? this.$limbo?.line : null;
    if (line?.isConnected) {
      this._cancel((a) => a.el === line);
      this._run(line, [{ opacity: Number(getComputedStyle(line).opacity) || 0 }, { opacity: 0 }], { ...opts, duration: Math.max(1, Math.min(dur, TIMING.lineCross)) }, startAt);
    }
    return (anim?.finished ?? Promise.resolve()).then(() => { if ((which === "limbo" ? this.limbo : this.still) === node) drop(); }, () => {});
  }

  /* ── plumbing ──────────────────────────────────────────────────────── */

  _run(node, frames, options, startAt = null) {
    const anim = node.animate(frames, { fill: "both", ...options, delay: options.delay ?? 0 });
    if (Number.isFinite(startAt)) anim.currentTime = now() - startAt;
    const entry = { anim, el: node };
    this._anims.push(entry);
    anim.finished?.then(() => { this._anims = this._anims.filter((a) => a !== entry); }, () => {});
    return anim;
  }

  _cancel(pred) {
    const hit = this._anims.filter(pred);
    for (const a of hit) a.anim.cancel();
    this._anims = this._anims.filter((a) => !hit.includes(a));
  }

  /** Freeze every reveal and line beat at `ms` (inspection); Limbo's drift keeps its own time. */
  seek(ms) {
    for (const { anim } of this._anims) { anim.pause(); anim.currentTime = Math.max(0, ms); }
  }

  _ease(kind) {
    const name = { ease: "--gl-ease", exit: "--gl-exit", sharp: "--gl-ease-sharp", inout: "--gl-ease-inout" }[kind] ?? "--gl-ease";
    const v = getComputedStyle(this.node ?? document.documentElement).getPropertyValue(name).trim();
    return v || (kind === "exit" ? "ease-in" : kind === "inout" ? "ease-in-out" : "ease-out");
  }
}
