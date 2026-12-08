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
 * The frame (Endfield): a 2.39:1 scope between film-black bars. The caption is
 * split: the eyebrow on a 115° paper tab and the title sit on the picture,
 * lower left, over a film-black shade; the line sits in the bottom bar.
 *
 * The motion (P3R): one hard gesture, repeated. A 115° slab train (a paper
 * wedge leading, film black behind it) crosses the frame and reveals the next
 * picture in its wake: on open, between panels, and in reverse on close, where
 * it takes the picture away to the live scene. The camera is linear and never
 * settles. Every duration is TIMING × the motion scale the caller passes.
 *
 * The overlay swallows the pointer and the wheel: with it up, a click would
 * otherwise drag a token the player cannot see.
 */

import { CAMERA, TIMING } from "../constants.mjs";
import { cameraFor, isVideo, polygon, wipeGeometry } from "../model.mjs";

export const OVERLAY_ID = "glcut-overlay";

/** The suite's easings (gl-tokens.css), read live; fallbacks are the shipped values. */
const EASE = {
  sharp: "cubic-bezier(0.7, 0, 0.1, 1)",
  out: "cubic-bezier(0.16, 1, 0.3, 1)",
  in: "cubic-bezier(0.7, 0, 0.84, 0)",
};
function ease(name) {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(`--gl-ease-${name}`).trim()
      || (name === "out" ? getComputedStyle(document.documentElement).getPropertyValue("--gl-ease").trim() : "");
    return v || EASE[name];
  } catch { return EASE[name]; }
}

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};
const pad2 = (n) => String(n).padStart(2, "0");
const wait = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const camT = (c) => `translate(${(c.tx * 100).toFixed(3)}%, ${(c.ty * 100).toFixed(3)}%) scale(${c.s.toFixed(4)})`;

/**
 * Load and decode every panel's picture, so no wipe ever reveals a half-drawn
 * still. Resolves when the FIRST panel is ready (or failed, or `cap` ms passed)
 * with whether it loaded; the rest keep loading behind.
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
  return Promise.race([loads[0] ?? Promise.resolve(false), wait(cap).then(() => false)]);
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
    this._caption = null;    // the caption on screen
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
    const shade = el("div", "glcut-shade");
    const caption = el("div", "glcut-caption");
    const tabClip = el("div", "glcut-tab-clip");
    const tab = el("div", "glcut-tab");
    tabClip.append(tab);
    const title = el("div", "glcut-title");
    caption.append(tabClip, title);
    screen.append(...slots, shade, caption);
    const slabBlack = el("div", "glcut-slab glcut-slab--black");
    const slabPaper = el("div", "glcut-slab glcut-slab--paper");
    const barTop = el("div", "glcut-bar glcut-bar--top");
    const count = el("div", "glcut-count");
    barTop.append(count);
    const barBottom = el("div", "glcut-bar glcut-bar--bottom");
    const line = el("p", "glcut-line");
    barBottom.append(line);
    n.append(screen, slabBlack, slabPaper, barTop, barBottom);
    if (this.block) {
      n.classList.add("glcut-overlay--block");
      const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
      for (const type of ["wheel", "pointerdown", "mousedown", "contextmenu", "dblclick"]) n.addEventListener(type, stop, { passive: false });
    }
    host.append(n);
    this.node = n;
    this.$ = { screen, slots, shade, caption, tab, title, slabBlack, slabPaper, barTop, barBottom, count, line };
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
    this._caption = null;
  }

  get mounted() { return !!this.node?.isConnected; }

  /* ── what plays ────────────────────────────────────────────────────── */

  /**
   * Open on `panels[index]`: the bars slam in, a beat of film black, then the
   * slab train reveals the panel. `elapsed` is how far into the panel the
   * audience already is (the camera starts there).
   */
  async open(panels, index = 0, { scale = 1, elapsed = 0 } = {}) {
    this.mount();
    const mine = ++this._token;
    this._stopAll();
    this.k = scale;
    this.panels = panels;
    this.index = -1;
    this._clearSlots();
    this._setCount(index);
    const $ = this.$;
    $.screen.style.clipPath = "";
    $.screen.style.opacity = "0";
    this._hideCaptionNow();
    this._anim($.barTop, [{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], { duration: this._ms(TIMING.barsIn), easing: ease("out"), fill: "both" });
    this._anim($.barBottom, [{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], { duration: this._ms(TIMING.barsIn), delay: this._ms(TIMING.barsStagger), easing: ease("out"), fill: "both" });
    await wait(this._ms(TIMING.barsIn + TIMING.barsStagger));
    if (mine !== this._token) return;
    $.screen.style.opacity = "1";      // the hard cut to film black
    await wait(this._ms(TIMING.blackBeat));
    if (mine !== this._token) return;
    await this._wipeTo(index, { dir: 1, duration: TIMING.wipeOpen, elapsed, mine });
  }

  /** Go to `panels[index]` with the slab wipe (`dir` −1 wipes right to left: a step back). */
  async show(index, { dir = 1, scale = this.k, elapsed = 0 } = {}) {
    if (!this.mounted || !this.panels.length) return;
    if (index === this.index) return;
    const mine = ++this._token;
    this.k = scale;
    this._setCount(index);
    await this._captionOut(mine);
    if (mine !== this._token) return;
    await this._wipeTo(index, { dir, duration: TIMING.wipeStep, elapsed, mine });
  }

  /** Take the picture away to the live scene (the wipe in reverse), then the bars. Resolves when gone. */
  async close({ scale = this.k } = {}) {
    if (!this.mounted) return;
    const mine = ++this._token;
    this.k = scale;
    const $ = this.$;
    await this._captionOut(mine);
    if (mine !== this._token) return;
    this._lineOut();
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

  /** Jump straight to a panel with nothing animated but its camera (a late join, a still for the preview). */
  settle(panels, index, { elapsed = 0, scale = 1 } = {}) {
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
    this._setCount(index);
    const slot = $.slots[this.slot];
    this._fill(slot, panels[index], elapsed);
    slot.style.clipPath = "";
    slot.style.zIndex = "1";
    this.index = index;
    this._showCaptionNow(panels[index]);
  }

  /**
   * Hold every animation at `t` ms from now's position (the preview's stills).
   * Only the camera and anything still running are affected.
   */
  freeze() { for (const a of this._anims) { try { a.pause(); } catch { /* finished */ } } }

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
    const r = this.node.getBoundingClientRect();
    // the Monitor is scaled down by a transform: work in the root's own layout px
    const w = this.node.offsetWidth || r.width || 1920;
    const h = this.node.offsetHeight || r.height || 1080;
    return wipeGeometry(w, h);
  }

  _setCount(index) {
    const n = this.panels.length;
    this.$.count.textContent = n > 1 ? `${pad2(index + 1)} / ${pad2(n)}` : "";
  }

  _clearSlots() {
    for (const s of this.$.slots) { s.replaceChildren(); s.style.clipPath = ""; s.style.zIndex = "0"; }
  }

  /** Put a panel's picture in a slot and start its camera `elapsed` ms in. */
  _fill(slot, panel, elapsed = 0) {
    slot.replaceChildren();
    if (!panel) return;
    const video = isVideo(panel.src);
    const pic = video ? el("video", "glcut-pic") : el("img", "glcut-pic");
    if (video) {
      pic.muted = true; pic.loop = true; pic.autoplay = true; pic.playsInline = true;
      pic.setAttribute("muted", "");
    } else {
      pic.decoding = "async";
      pic.alt = "";
    }
    pic.src = panel.src;
    const fx = `${(panel.focus.x * 100).toFixed(2)}%`;
    const fy = `${(panel.focus.y * 100).toFixed(2)}%`;
    pic.style.objectPosition = `${fx} ${fy}`;
    pic.style.transformOrigin = `${fx} ${fy}`;
    slot.append(pic);
    if (video) pic.play?.().catch(() => {});
    const cam = cameraFor(panel, { video });
    pic.style.transform = camT(cam.from);
    if (cam.ms > 0) {
      // Linear, never eased: an eased move settles and reads frozen. Content
      // time, so not motion-scaled.
      const a = this._anim(pic, [{ transform: camT(cam.from) }, { transform: camT(cam.to) }], { duration: cam.ms, easing: "linear", fill: "both" });
      a.currentTime = Math.min(cam.ms, Math.max(0, elapsed));
    }
  }

  /** The slab train crossing the frame (forward on a reveal, `reveal`=false on the close). */
  _slabs(g, mirror, d, e) {
    const $ = this.$;
    // the black slab sits right ahead of the edge, the paper one ahead of that
    this._anim($.slabBlack, [{ clipPath: polygon(g.slab(0, g.black, g.e0), g.w, mirror) }, { clipPath: polygon(g.slab(0, g.black, g.e1), g.w, mirror) }], { duration: d, easing: e, fill: "both" });
    this._anim($.slabPaper, [{ clipPath: polygon(g.slab(g.black, g.paper, g.e0), g.w, mirror) }, { clipPath: polygon(g.slab(g.black, g.paper, g.e1), g.w, mirror) }], { duration: d, easing: e, fill: "both" });
  }

  async _wipeTo(index, { dir = 1, duration, elapsed = 0, mine }) {
    const $ = this.$;
    const panel = this.panels[index];
    const next = 1 - this.slot;
    const incoming = $.slots[next];
    const outgoing = $.slots[this.slot];
    this._fill(incoming, panel, elapsed);
    const g = this._geometry();
    const mirror = dir < 0;
    const d = this._ms(duration);
    const e = ease("sharp");
    incoming.style.zIndex = "2";
    outgoing.style.zIndex = "1";
    this._anim(incoming, [{ clipPath: polygon(g.reveal(g.e0), g.w, mirror) }, { clipPath: polygon(g.reveal(g.e1), g.w, mirror) }], { duration: d, easing: e, fill: "both" });
    this._slabs(g, mirror, d, e);
    this._lineOut();
    await wait(d);
    if (mine !== this._token) return;
    outgoing.replaceChildren();
    outgoing.style.zIndex = "0";
    incoming.style.zIndex = "1";
    this.slot = next;
    this.index = index;
    await wait(this._ms(TIMING.captionAfterWipe));
    if (mine !== this._token) return;
    this._captionIn(panel);
  }

  /* ── the caption ───────────────────────────────────────────────────── */

  _setCaption(panel) {
    const $ = this.$;
    $.tab.textContent = panel?.eyebrow ?? "";
    $.title.textContent = panel?.title ?? "";
    $.line.textContent = panel?.line ?? "";
    $.caption.classList.toggle("has-tab", !!panel?.eyebrow);
    $.caption.classList.toggle("has-title", !!panel?.title);
    $.shade.classList.toggle("is-on", !!(panel?.eyebrow || panel?.title));
    this._caption = panel ?? null;
  }

  _hideCaptionNow() {
    const $ = this.$;
    for (const n of [$.tab, $.title, $.line]) { n.style.opacity = "0"; n.style.transform = ""; }
    $.shade.style.opacity = "0";
    this._caption = null;
  }

  _showCaptionNow(panel) {
    this._setCaption(panel);
    const $ = this.$;
    for (const n of [$.tab, $.title, $.line]) { n.style.opacity = "1"; n.style.transform = "none"; }
    $.shade.style.opacity = "1";
  }

  _captionIn(panel) {
    this._setCaption(panel);
    const $ = this.$;
    const o = ease("out");
    $.shade.style.opacity = "1";
    if (panel?.eyebrow) {
      this._anim($.tab, [{ opacity: 1, transform: "translateX(-110%)" }, { opacity: 1, transform: "translateX(0)" }], { duration: this._ms(TIMING.tabIn), easing: ease("sharp"), fill: "both" });
    }
    if (panel?.title) {
      this._anim($.title, [{ opacity: 0, transform: `translateX(-${TIMING.titleSlide}px)` }, { opacity: 1, transform: "translateX(0)" }], { duration: this._ms(TIMING.titleIn), delay: this._ms(panel.eyebrow ? TIMING.tabIn * 0.5 : 0), easing: o, fill: "both" });
    }
    if (panel?.line) {
      this._anim($.line, [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "translateY(0)" }], { duration: this._ms(TIMING.lineIn), delay: this._ms(TIMING.lineDelay + (panel.title ? TIMING.tabIn * 0.5 : 0)), easing: o, fill: "both" });
    }
  }

  /** Stop whatever is animating on a node where it stands (a caption still arriving when Next is pressed). */
  _halt(node) {
    for (const a of node.getAnimations()) {
      try { a.commitStyles(); } catch { /* not rendered */ }
      a.cancel();
      this._anims.delete(a);
    }
  }

  /** The caption leaves (tab, title, line together), from wherever it has got to. */
  async _captionOut(mine) {
    const $ = this.$;
    for (const n of [$.tab, $.title, $.line, $.shade]) this._halt(n);
    this._caption = null;
    const d = this._ms(TIMING.captionOut);
    const i = ease("in");
    const live = [$.tab, $.title, $.line].filter((n) => parseFloat(getComputedStyle(n).opacity) > 0.01);
    if (!live.length) { $.shade.style.opacity = "0"; return; }
    for (const n of live) {
      const from = getComputedStyle(n).opacity;
      const slide = n === $.line ? "translateY(0)" : "translateX(-12px)";
      this._anim(n, [{ opacity: from }, { opacity: 0, transform: slide }], { duration: d, easing: i, fill: "forwards" });
    }
    this._anim($.shade, [{ opacity: getComputedStyle($.shade).opacity }, { opacity: 0.6 }], { duration: d, easing: i, fill: "forwards" });
    await wait(d);
    if (mine !== this._token) return;
  }

  _lineOut() {
    const $ = this.$;
    this._halt($.line);
    if (parseFloat(getComputedStyle($.line).opacity) <= 0.01) return;
    this._anim($.line, [{ opacity: getComputedStyle($.line).opacity }, { opacity: 0 }], { duration: this._ms(TIMING.captionOut), easing: ease("in"), fill: "forwards" });
  }
}

/** The Hold drift never ends inside a panel; how long a Hold push takes to reach its cap (ms). */
export const HOLD_PUSH_MS = ((CAMERA.holdCap - CAMERA.pushFrom) / CAMERA.holdRate) * 1000;
