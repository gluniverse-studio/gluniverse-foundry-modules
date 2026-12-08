/**
 * Cutscene — the player: the overlay the audience sees.
 *
 * PURE DOM: no `game`, `canvas`, `foundry`, `ui` or `Hooks`. The preview page
 * (tools/cutscene-preview.mjs) and the GM's Monitor drive this exact file, so the
 * Monitor's miniature is what the audience sees, not a lookalike.
 *
 * Mounted full screen (`#glcut-overlay`, fixed) or `contained` in a box (the
 * Monitor's 1920×1080 stage, scaled down). Every length in the sheet is in
 * container units of the root (`container-type: size`), never vh/vw, so both
 * read the same.
 *
 * Pictures only (the owner, 2026-12-08): a 2.39:1 scope between film-black
 * bars, the picture still, cropped about its focus point. No caption, no
 * counter, no camera move.
 *
 * The one gesture (P3R): a 115° slab train (a paper wedge leading, film black
 * behind it) crosses the frame and reveals the next picture in its wake: on
 * open, between panels, and in reverse on close, where it takes the picture
 * away to the live scene. Every duration is TIMING × the motion scale the
 * caller passes.
 *
 * The overlay swallows the pointer and the wheel: with it up, a click would
 * otherwise drag a token the player cannot see.
 */

import { TIMING } from "../constants.mjs";
import { isVideo, polygon, wipeGeometry } from "../model.mjs";

export const OVERLAY_ID = "glcut-overlay";

/** The suite's easings (gl-tokens.css), read live; fallbacks are the shipped values. */
const EASE = {
  sharp: "cubic-bezier(0.7, 0, 0.1, 1)",
  out: "cubic-bezier(0.16, 1, 0.3, 1)",
  in: "cubic-bezier(0.7, 0, 0.84, 0)",
};
function ease(name) {
  try {
    const css = getComputedStyle(document.documentElement);
    const v = css.getPropertyValue(`--gl-ease-${name}`).trim() || (name === "out" ? css.getPropertyValue("--gl-ease").trim() : "");
    return v || EASE[name];
  } catch { return EASE[name]; }
}

const el = (tag, cls) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  return n;
};
const wait = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

/**
 * Load and decode every panel's picture, so no wipe ever reveals a half-drawn
 * still. Resolves when the FIRST panel is ready, failed, or `cap` ms passed:
 * false only on a real load error (a slow picture still arrives), true
 * otherwise. The rest keep loading behind.
 */
export function preloadPanels(panels, cap = TIMING.decodeCap) {
  const loads = (panels ?? []).map((p) => {
    if (!p?.src) return Promise.resolve(false);
    if (isVideo(p.src)) {
      return new Promise((resolve) => {
        const v = document.createElement("video");
        v.muted = true; v.preload = "auto";
        v.addEventListener("loadeddata", () => resolve(true), { once: true });
        v.addEventListener("error", () => resolve(false), { once: true });
        v.src = p.src;
      });
    }
    const img = new Image();
    img.decoding = "async";
    img.src = p.src;
    return (img.decode ? img.decode() : new Promise((res, rej) => { img.onload = res; img.onerror = rej; }))
      .then(() => true, () => false);
  });
  return Promise.race([loads[0] ?? Promise.resolve(false), wait(cap).then(() => true)]);
}

export class CutscenePlayer {
  /**
   * @param {object} [o]
   * @param {HTMLElement} [o.root=document.body]  where the overlay mounts
   * @param {boolean} [o.contained=false]  mount inside `root` (the Monitor) instead of fixed full screen
   * @param {boolean} [o.block=true]  swallow pointer and wheel (the audience's full screen)
   */
  constructor({ root = null, contained = false, block = true } = {}) {
    this.root = root;
    this.contained = contained;
    this.block = block;
    this.node = null;
    this.$ = null;
    this.panels = [];
    this.index = -1;
    this.slot = 0;           // which of the two panel slots is on top
    this.k = 1;              // motion scale
    this._anims = new Set();
    this._token = 0;         // bumped by every transition so an overtaken one stops
  }

  /* ── lifecycle ─────────────────────────────────────────────────────── */

  mount() {
    if (this.node?.isConnected) return this.node;
    const host = this.root ?? document.body;
    if (!this.contained) document.getElementById(OVERLAY_ID)?.remove();
    const n = el("div", `glcut-overlay gl-type${this.contained ? " glcut-overlay--contained" : ""}`);
    if (!this.contained) n.id = OVERLAY_ID;
    n.setAttribute("aria-hidden", "true");
    const screen = el("div", "glcut-screen");
    const slots = [el("div", "glcut-panel"), el("div", "glcut-panel")];
    screen.append(...slots);
    const slabBlack = el("div", "glcut-slab glcut-slab--black");
    const slabPaper = el("div", "glcut-slab glcut-slab--paper");
    const barTop = el("div", "glcut-bar glcut-bar--top");
    const barBottom = el("div", "glcut-bar glcut-bar--bottom");
    n.append(screen, slabBlack, slabPaper, barTop, barBottom);
    if (this.block) {
      n.classList.add("glcut-overlay--block");
      const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
      for (const type of ["wheel", "pointerdown", "mousedown", "contextmenu", "dblclick"]) n.addEventListener(type, stop, { passive: false });
    }
    host.append(n);
    this.node = n;
    this.$ = { screen, slots, slabBlack, slabPaper, barTop, barBottom };
    return n;
  }

  unmount() {
    this._token++;
    this._stopAll();
    this.node?.remove();
    this.node = null;
    this.$ = null;
    this.index = -1;
    this.panels = [];
  }

  get mounted() { return !!this.node?.isConnected; }

  /* ── what plays ────────────────────────────────────────────────────── */

  /** Open on `panels[index]`: the bars slam in, a beat of film black, then the slab train reveals the panel. */
  async open(panels, index = 0, { scale = 1 } = {}) {
    this.mount();
    const mine = ++this._token;
    this._stopAll();
    this.k = scale;
    this.panels = panels;
    this.index = -1;
    this._clearSlots();
    const $ = this.$;
    $.screen.style.clipPath = "";
    $.screen.style.opacity = "0";
    this._anim($.barTop, [{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], { duration: this._ms(TIMING.barsIn), easing: ease("out"), fill: "both" });
    this._anim($.barBottom, [{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], { duration: this._ms(TIMING.barsIn), delay: this._ms(TIMING.barsStagger), easing: ease("out"), fill: "both" });
    await wait(this._ms(TIMING.barsIn + TIMING.barsStagger));
    if (mine !== this._token) return;
    $.screen.style.opacity = "1";      // the hard cut to film black
    await wait(this._ms(TIMING.blackBeat));
    if (mine !== this._token) return;
    await this._wipeTo(index, { dir: 1, duration: TIMING.wipeOpen, mine });
  }

  /** Go to `panels[index]` with the slab wipe (`dir` −1 wipes right to left: a step back). */
  async show(index, { dir = 1, scale = this.k } = {}) {
    if (!this.mounted || !this.panels.length || index === this.index) return;
    const mine = ++this._token;
    this.k = scale;
    await this._wipeTo(index, { dir, duration: TIMING.wipeStep, mine });
  }

  /** Take the picture away to the live scene (the wipe in reverse), then the bars. Resolves when gone. */
  async close({ scale = this.k } = {}) {
    if (!this.mounted) return;
    const mine = ++this._token;
    this.k = scale;
    const $ = this.$;
    const g = this._geometry();
    const d = this._ms(TIMING.wipeClose);
    const e = ease("sharp");
    this._anim($.screen, [{ clipPath: polygon(g.remain(g.e0), g.w) }, { clipPath: polygon(g.remain(g.e1), g.w) }], { duration: d, easing: e, fill: "both" });
    this._slabs(g, false, d, e);
    await wait(d);
    if (mine !== this._token) return;
    this._anim($.barTop, [{ transform: "scaleY(1)" }, { transform: "scaleY(0)" }], { duration: this._ms(TIMING.barsOut), easing: ease("in"), fill: "both" });
    this._anim($.barBottom, [{ transform: "scaleY(1)" }, { transform: "scaleY(0)" }], { duration: this._ms(TIMING.barsOut), easing: ease("in"), fill: "both" });
    await wait(this._ms(TIMING.barsOut));
    if (mine !== this._token) return;
    this.unmount();
  }

  /** Jump straight to a panel with nothing animated (a still for the preview). */
  settle(panels, index, { scale = 1 } = {}) {
    this.mount();
    ++this._token;
    this._stopAll();
    this.k = scale;
    this.panels = panels;
    const $ = this.$;
    for (const b of [$.barTop, $.barBottom]) b.style.transform = "scaleY(1)";
    $.screen.style.opacity = "1";
    $.screen.style.clipPath = "";
    this._clearSlots();
    const slot = $.slots[this.slot];
    this._fill(slot, panels[index]);
    slot.style.zIndex = "1";
    this.index = index;
  }

  /* ── internals ─────────────────────────────────────────────────────── */

  _ms(v) { return Math.max(0, v * this.k); }

  _anim(node, frames, opts) {
    const a = node.animate(frames, opts);
    this._anims.add(a);
    const drop = () => this._anims.delete(a);
    a.finished.then(drop, drop);
    return a;
  }

  _stopAll() {
    for (const a of this._anims) { try { a.commitStyles?.(); } catch { /* detached */ } try { a.cancel(); } catch { /* gone */ } }
    this._anims.clear();
  }

  _geometry() {
    // the Monitor is scaled down by a transform: work in the root's own layout px
    return wipeGeometry(this.node.offsetWidth || 1920, this.node.offsetHeight || 1080);
  }

  _clearSlots() {
    for (const s of this.$.slots) { s.replaceChildren(); s.style.clipPath = ""; s.style.zIndex = "0"; }
  }

  /** Put a panel's picture in a slot, cropped about its focus point. */
  _fill(slot, panel) {
    slot.replaceChildren();
    if (!panel) return;
    const video = isVideo(panel.src);
    const pic = el(video ? "video" : "img", "glcut-pic");
    if (video) {
      pic.muted = true; pic.loop = true; pic.autoplay = true; pic.playsInline = true;
      pic.setAttribute("muted", "");
    } else {
      pic.decoding = "async";
      pic.alt = "";
    }
    pic.src = panel.src;
    pic.style.objectPosition = `${(panel.focus.x * 100).toFixed(2)}% ${(panel.focus.y * 100).toFixed(2)}%`;
    slot.append(pic);
    if (video) pic.play?.().catch(() => {});
  }

  /** The slab train crossing the frame. */
  _slabs(g, mirror, d, e) {
    const $ = this.$;
    // the black slab sits right ahead of the edge, the paper one ahead of that
    this._anim($.slabBlack, [{ clipPath: polygon(g.slab(0, g.black, g.e0), g.w, mirror) }, { clipPath: polygon(g.slab(0, g.black, g.e1), g.w, mirror) }], { duration: d, easing: e, fill: "both" });
    this._anim($.slabPaper, [{ clipPath: polygon(g.slab(g.black, g.paper, g.e0), g.w, mirror) }, { clipPath: polygon(g.slab(g.black, g.paper, g.e1), g.w, mirror) }], { duration: d, easing: e, fill: "both" });
  }

  async _wipeTo(index, { dir = 1, duration, mine }) {
    const $ = this.$;
    const next = 1 - this.slot;
    const incoming = $.slots[next];
    const outgoing = $.slots[this.slot];
    this._fill(incoming, this.panels[index]);
    // a step that overtook the open's bars still needs the screen up
    $.screen.style.opacity = "1";
    const g = this._geometry();
    const mirror = dir < 0;
    const d = this._ms(duration);
    const e = ease("sharp");
    incoming.style.zIndex = "2";
    outgoing.style.zIndex = "1";
    this._anim(incoming, [{ clipPath: polygon(g.reveal(g.e0), g.w, mirror) }, { clipPath: polygon(g.reveal(g.e1), g.w, mirror) }], { duration: d, easing: e, fill: "both" });
    this._slabs(g, mirror, d, e);
    await wait(d);
    if (mine !== this._token) return;
    outgoing.replaceChildren();
    outgoing.style.zIndex = "0";
    incoming.style.zIndex = "1";
    this.slot = next;
    this.index = index;
  }
}
