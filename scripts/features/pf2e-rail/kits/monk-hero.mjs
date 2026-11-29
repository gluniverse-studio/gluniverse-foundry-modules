/**
 * PF2e HUD — class kits, the hero beat (DRAFT; RULES section 11).
 *
 * At rest a kit is the HUD readout. The moment PF2e answers a big press is a
 * hero beat: for 400–900 ms it breaks out of the rail's bounds as the rail's
 * own parts scaled up (a tone band on the 115° cut, a big type slab, a
 * numeral, a tag, a slash), in Persona 3 Reload's snap-and-hold motion, then
 * collapses into the readout it lands as. Scaled to the moment:
 *
 *   stance   medium   the stance's name stamps on a band above the gauge
 *                     and shrinks into the stance slab
 *   slash    small    one Strike of a Flurry landed: a slash across the
 *                     gauge (a tone blade if it hit and this viewer may
 *                     see that, a paper hairline if only rolled)
 *   flurry   large    both Strikes hit: FLURRY and a big 2 over the press,
 *                     collapsing into its slots
 *   stun     largest  Stunning Blows landed: a wide band across the rail,
 *                     the words stamped on it, a shockwave ring and sparks
 *                     at the chip (WebGL, a CSS ring without it), collapsing
 *                     into the chip's LANDED
 *
 * Built like the rail's light (light.mjs): one layer and one WebGL2 canvas
 * owned here, re-attached to the `.gph` root after every render (a render
 * replaces the rail's markup; these nodes survive the move and each beat is
 * sought back to where it stood, so a redraw neither cuts nor replays it). The canvas is registered with `Surfaces`,
 * shed through the rail's `SHED_ORDER` ("burst"), claims motion only while
 * it draws, and its hairlines are device pixels. At rest the layer is empty
 * and the canvas clear. Pure DOM and core: no `game`, so the preview plays
 * the shipped beats; the caller hands the words in, already localised.
 */
import { Surfaces } from "../../../core/gl-surfaces.mjs";
import { Budget } from "../../../core/budget.mjs";
import { INK_SIGNAL, cssVar, hexToRgbFloat } from "../../../core/theme.mjs";
import { escapeHTML as esc } from "../../../core/util.mjs";
import { FEATURE_ID, SHED_ORDER } from "../const.mjs";
import { token, zoomOf } from "../drive.mjs";

/**
 * Each beat's length (a motion token, so the tier scales it) and, as
 * fractions of it, when the slab stamps (its overshoot lands) and when it
 * starts collapsing into the readout. The stylesheet's keyframes are written
 * at these percentages; the kits check holds the two together.
 */
export const HERO = Object.freeze({
  stance: Object.freeze({ length: "--gl-d-glide", fallback: 540, stamp: 0.22, collapse: 0.7 }),
  slash: Object.freeze({ length: "--gl-d-swift", fallback: 340 }),
  flurry: Object.freeze({ length: "--gl-d-reveal", fallback: 620, stamp: 0.2, collapse: 0.72 }),
  stun: Object.freeze({ length: "--gl-d-splash", fallback: 720, stamp: 0.18, collapse: 0.74 }),
});
/** The burst lasts this token, from the stamp. */
export const BURST = Object.freeze({ length: "--gl-d-move", fallback: 420 });
/** The piece of the gauge each beat lands in (and is placed over). */
export const HERO_ANCHOR = Object.freeze({ stance: ".is-sigil", slash: ".is-flurry", flurry: ".is-flurry", stun: ".is-stun" });

/** A beat's markup. `w` carries the words, localised by the caller. Pure. */
export function heroMarkup(beat, w = {}) {
  if (beat === "slash") return `<div class="gph-kmhero is-slash" data-n="${w.n === 2 ? 2 : 1}" data-hit="${w.hit ? 1 : 0}"><i class="gph-kmhslash"></i></div>`;
  const tag = w.tag ? `<em class="gph-kmhtag">${esc(w.tag)}</em>` : "";
  if (beat === "flurry") return `<div class="gph-kmhero is-flurry"><i class="gph-kmhband"></i><i class="gph-kmhecho"></i><b class="gph-kmhnum">2</b><b class="gph-kmhword">${esc(w.word ?? "")}</b>${tag}</div>`;
  if (beat === "stun") return `<div class="gph-kmhero is-stun"><i class="gph-kmhecho"></i><i class="gph-kmhband"></i><b class="gph-kmhword">${esc(w.word ?? "")}</b>${tag}<i class="gph-kmhring"></i></div>`;
  return `<div class="gph-kmhero is-stance"><i class="gph-kmhecho"></i><i class="gph-kmhband"></i><b class="gph-kmhword">${esc(w.word ?? "")}</b>${tag}</div>`;
}

const MAX_DPR = 2;
/* the burst's canvas, CSS px: centred on the chip */
const BOX = 320;

const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

/* A shockwave ring and spark streaks from the centre, in device pixels:
   the ring is a hairline that thickens as it leaves, the sparks are short
   streaks that run out and die. Everything is gone at uT = 1. */
const FRAG = `#version 300 es
precision highp float;
uniform float uDpr;
uniform float uT;
uniform vec2 uSize;
uniform vec3 uTone;
uniform vec3 uPaper;
out vec4 outColor;
float hash(float n) { return fract(sin(n * 91.345) * 47453.17); }
void main() {
  vec2 p = gl_FragCoord.xy - uSize * 0.5;
  float r = length(p) / uDpr;
  float a = atan(p.y, p.x);
  float e = 1.0 - pow(1.0 - uT, 3.0);
  float fade = 1.0 - uT;
  float R = mix(14.0, 150.0, e);
  float w = mix(1.0, 5.0, e);
  float ring = smoothstep(w + 1.0, w, abs(r - R)) * fade;
  float inner = smoothstep(w * 0.5 + 1.0, w * 0.5, abs(r - R * 0.72)) * fade * 0.6;
  float sparks = 0.0;
  for (int i = 0; i < 12; i++) {
    float fi = float(i);
    float ang = fi / 12.0 * 6.2831853 + hash(fi) * 0.4;
    float da = abs(mod(a - ang + 3.14159265, 6.2831853) - 3.14159265);
    float head = mix(18.0, 120.0 + 50.0 * hash(fi + 7.0), e);
    float len = mix(4.0, 26.0, 1.0 - uT);
    float along = smoothstep(head - len, head, r) * step(r, head);
    float across = smoothstep(1.6 / max(r, 1.0), 0.0, da * 0.5);
    sparks += along * across * fade;
  }
  float core = smoothstep(26.0 * (1.0 - e), 0.0, r) * (1.0 - smoothstep(0.0, 0.35, uT));
  vec3 col = uTone * (ring + sparks) + uPaper * (inner + core);
  float al = clamp(ring + sparks + inner + core, 0.0, 1.0);
  outColor = vec4(col, al);
}`;

const rgb = (el, name, fallback) => {
  const v = cssVar(name, "", el);
  return /^#[0-9a-f]{6}$/i.test(v) ? hexToRgbFloat(v) : hexToRgbFloat(fallback);
};
function loseContext(gl) { try { gl?.getExtension("WEBGL_lose_context")?.loseContext(); } catch { /* gone */ } }

export class MonkHero {
  constructor() {
    this.layer = null;
    this.canvas = null;
    this.gl = null; this.u = null;
    this.raf = 0; this.timer = 0; this.drawing = false;
    this.failed = false;
    this.ladder = Budget.ladder(FEATURE_ID, SHED_ORDER);
    this.surface = null;
  }

  /** Put the layer back on a freshly drawn `.gph` root. */
  attach(root) {
    if (!root) return;
    if (!this.layer) {
      const l = document.createElement("div");
      l.className = "gph-kmheroes";
      l.setAttribute("aria-hidden", "true");
      this.layer = l;
    }
    if (this.layer.parentNode === root) return;
    root.append(this.layer);
    /* a render replaced the rail's markup, and the layer went with it. Put
       back, its CSS animations would start again from 0 (the beat played
       twice), so each is sought back to where its beat stands. */
    const now = performance.now();
    for (const hero of this.layer.querySelectorAll(".gph-kmhero[data-t0]")) {
      const at = now - Number(hero.dataset.t0);
      for (const an of hero.getAnimations?.({ subtree: true }) ?? []) an.currentTime = at;
    }
  }

  canvasEl() {
    if (this.canvas || this.failed) return this.canvas;
    const c = document.createElement("canvas");
    c.className = "gph-kmhburst";
    this.canvas = c;
    this.surface = Surfaces.register({
      id: `${FEATURE_ID}.monkhero`,
      element: () => this.canvas,
      pause: () => { if (!this.canvas?.isConnected) this.stopBurst(); },
      release: () => this.drop(),
      holds: () => false,
    });
    return c;
  }

  ensure() {
    if (this.gl) return true;
    const c = this.canvasEl();
    if (!c) return false;
    const gl = c.getContext("webgl2", { alpha: true, premultipliedAlpha: false, antialias: false });
    if (!gl) { this.failed = true; return false; }
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.warn("PF2e HUD | the kit burst did not compile:", gl.getProgramInfoLog(p));
      loseContext(gl); this.failed = true; return false;
    }
    gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(p, "aPos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.u = Object.fromEntries(["uDpr", "uT", "uSize", "uTone", "uPaper"].map((n) => [n, gl.getUniformLocation(p, n)]));
    this.gl = gl;
    return true;
  }

  /**
   * Play `beat` over the gauge under `root`. `w` is the words (and, for a
   * slash, which Strike and whether it hit). Returns the beat's length in
   * ms, or 0 when there is nothing to play it on.
   */
  play(root, beat, w = {}) {
    if (!root || document.hidden || root.hasAttribute("data-folded")) return 0;
    this.attach(root);
    const gauge = root.querySelector("[data-kitbar]");
    const piece = gauge?.querySelector(HERO_ANCHOR[beat]) ?? gauge;
    if (!gauge || !this.layer) return 0;
    const z = zoomOf(root) || 1, rr = root.getBoundingClientRect(), gr = gauge.getBoundingClientRect(), pr = piece.getBoundingClientRect();
    const spec = HERO[beat] ?? HERO.stance, ms = token(root, spec.length, spec.fallback);
    const el = document.createElement("div");
    el.innerHTML = heroMarkup(beat, w);
    const hero = el.firstElementChild;
    const px = (v) => `${Math.round(v / z)}px`;
    hero.dataset.tone = gauge.dataset.tone ?? "";
    hero.style.setProperty("--gph-hx", px(gr.left - rr.left));
    hero.style.setProperty("--gph-hy", px(gr.top - rr.top));
    hero.style.setProperty("--gph-hw", px(gr.width));
    hero.style.setProperty("--gph-hax", px(pr.left + pr.width / 2 - rr.left));
    hero.style.setProperty("--gph-hay", px(pr.top + pr.height / 2 - rr.top));
    /* a beat of the same kind replaces the one still playing */
    this.layer.querySelectorAll(`.gph-kmhero.is-${beat}`).forEach((x) => x.remove());
    hero.dataset.t0 = String(performance.now());
    this.layer.append(hero);
    setTimeout(() => hero.remove(), ms + 40);
    if (beat === "stun") this.burst(root, pr, rr, z, ms * HERO.stun.stamp);
    return ms;
  }

  /** The shockwave at the chip, from `at` ms; none when shed or without
   *  WebGL2 (the CSS ring in the markup stands in). */
  burst(root, pr, rr, z, at) {
    if (!this.ladder.allows("burst")) return false;
    this.surface?.use();
    if (!this.ensure()) return false;
    const c = this.canvas, dpr = Math.min(MAX_DPR, globalThis.devicePixelRatio || 1);
    const W = Math.round(BOX * dpr);
    if (c.width !== W) { c.width = W; c.height = W; }
    Object.assign(c.style, { left: `${Math.round((pr.left + pr.width / 2 - rr.left) / z - BOX / 2)}px`, top: `${Math.round((pr.top + pr.height / 2 - rr.top) / z - BOX / 2)}px` });
    /* a burst still running gives way to this one */
    this.stopBurst();
    clearTimeout(this.timer);
    if (c.parentNode !== this.layer) this.layer.append(c);
    this.layer.classList.add("has-burst");
    const gl = this.gl, u = this.u, len = token(root, BURST.length, BURST.fallback);
    gl.viewport(0, 0, W, W);
    gl.uniform1f(u.uDpr, dpr);
    gl.uniform2f(u.uSize, W, W);
    const tone = root.querySelector("[data-kitbar]");
    gl.uniform3fv(u.uTone, rgb(tone, "--gph-kt", INK_SIGNAL.green));
    gl.uniform3fv(u.uPaper, rgb(root, "--gph-paper", INK_SIGNAL.paper));
    /* timers start it, frames draw it: a background tab never holds a beat */
    this.timer = setTimeout(() => {
      const t0 = performance.now();
      this.drawing = true;
      Budget.claimMotion(`${FEATURE_ID}.monkhero`, true);
      const frame = (now) => {
        const k = Math.min(1, (now - t0) / len);
        this.draw(k);
        if (k < 1) this.raf = requestAnimationFrame(frame); else this.stopBurst();
      };
      this.raf = requestAnimationFrame(frame);
      setTimeout(() => this.stopBurst(), len + 200);
    }, at);
    return true;
  }

  draw(k) {
    const gl = this.gl;
    if (!gl) return;
    this.surface?.use();
    gl.uniform1f(this.u.uT, k);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  stopBurst() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.drawing) {
      this.drawing = false;
      Budget.claimMotion(`${FEATURE_ID}.monkhero`, false);
      const gl = this.gl;
      if (gl) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    }
    this.layer?.classList.remove("has-burst");
  }

  /** Free the context; the next burst rebuilds it on a fresh canvas. */
  drop() {
    this.stopBurst();
    loseContext(this.gl);
    this.gl = null; this.u = null;
    this.canvas?.remove();
    this.canvas = null;
    this.surface?.dispose();
    this.surface = null;
  }

  dispose() {
    clearTimeout(this.timer);
    this.drop();
    this.layer?.remove();
    this.layer = null;
  }
}
