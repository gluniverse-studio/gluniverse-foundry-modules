/**
 * PF2e HUD — class kits, Panache on the gauge: its moments, and the flame
 * inside the press.
 *
 * Panache is a HUD instrument (kits/panache.mjs): the gauge's own parts
 * move, from the stylesheet, at the fractions kits/panache.mjs states, which
 * this file writes on the gauge as `--gph-p<step>` with the moment as
 * `data-pan`. The one effect is a WebGL2 canvas laid over the flame press
 * and clipped by it: a flame the size of the glyph standing on its wick, the
 * hairline on the 115° cut that strikes it, and the thread of smoke when the
 * cut snuffs it. It is drawn only during a moment, from `flameFrame`, so
 * the light lands where the slab moves; at rest the canvas is clear and the
 * press shows its glyph.
 *
 * It plays only for its own character's Panache, never for another
 * player's change, and stands down while Critical's cut-in is on the
 * screen (the gauge's short beat plays instead). Nothing here decides
 * anything: the beat came from PF2e's change (kits/moments.mjs).
 *
 * Degrading, through the shared budget (`SHED_ORDER`): with the flame shed,
 * or no WebGL2, the gauge's parts still move and the glyph catches; a motion
 * tier of none swaps the states and plays the sounds. The canvas is
 * registered with `Surfaces` and claims motion only while it draws.
 * Hairlines are device pixels. Pure DOM and core: no `game`.
 */
import { Surfaces } from "../../../core/gl-surfaces.mjs";
import { Budget } from "../../../core/budget.mjs";
import { INK_SIGNAL, cssVar, hexToRgbFloat } from "../../../core/theme.mjs";
import { FEATURE_ID, SHED_ORDER } from "../const.mjs";
import { PANACHE_BEATS, flameFrame } from "./panache.mjs";

const MAX_DPR = 2;

const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

/* Device pixels from the press's corner, y up. The flame is cel-banded like
   the rail (a hard core, a body, an edge); edges and hairlines are one
   device pixel of antialiasing. Sizes are px at the glyph's scale. */
const FRAG = `#version 300 es
precision highp float;
uniform float uDpr;
uniform float uTime;
uniform float uLit;
uniform float uTall;
uniform float uPush;
uniform float uFlare;
uniform float uCut;
uniform float uSmoke;
uniform float uSweep;
uniform vec2 uWick;   // the glyph's wick, device px
uniform vec2 uSize;   // the press, device px
uniform vec3 uTone;
uniform vec3 uPaper;
uniform vec3 uInk;
out vec4 oColor;

const float CUT = 0.4663; // tan(25deg): the 115-degree cut, leaning right

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
vec4 over(vec4 top, vec4 under) { return top + under * (1.0 - top.a); }

void main() {
  float d = uDpr;
  vec2 px = gl_FragCoord.xy;
  vec2 p = px - uWick;
  vec4 col = vec4(0.0);

  /* the flame on the glyph's wick */
  float H = (mix(6.0, 13.0, uTall) * uLit * (1.0 + 0.2 * uPush) + 6.0 * uFlare) * d;
  if (H > 0.5 * d) {
    float W = H * mix(0.42, 0.26, uFlare) + 1.0 * d;
    float base = 0.18 * H;
    float q = (p.y + base) / (H + base);
    if (q > 0.0 && q < 1.0) {
      float t = uTime;
      float sway = (noise(vec2(q * 2.0 - t * 2.6, t * 0.7)) - 0.5) * pow(q, 1.5) * W * 1.1 * (1.0 - 0.7 * uFlare);
      float hw = W * 1.4 * sqrt(q) * pow(1.0 - q, 1.15);
      hw *= 0.86 + 0.26 * noise(vec2(q * 5.0 - t * 6.0, t));
      float f = 1.0 - abs(p.x - sway) / max(hw, 1e-3);
      /* the snuffing cut comes down on the 115-degree line */
      float line = mix(H * 1.5 + 10.0 * d, -2.0 * d, uCut);
      float clip = smoothstep(0.0, d, line - (p.y + p.x * CUT));
      float a = smoothstep(0.0, d / max(hw, d), f) * clip;
      float v = f * (1.0 - 0.7 * q) + 0.14 + 0.3 * uFlare;
      vec3 c = v > 0.6 ? uPaper : v > 0.32 ? mix(uTone, uPaper, 0.42) : uTone;
      col = over(vec4(c * a, a), col);
    }
  }

  /* the strike: a paper hairline on the cut running in from the press's
     far end to the wick, three sparks trailing it */
  if (uSweep >= 0.0 && uSweep < 1.05) {
    float x0 = mix(uSize.x - 2.0 * d, uWick.x, uSweep);
    float e = abs((px.x - x0) + (px.y - uWick.y) * CUT);
    float a = (1.0 - smoothstep(0.5 * d, 1.5 * d, e)) * (1.0 - smoothstep(0.85, 1.05, uSweep));
    col = over(col, vec4(uPaper * a, a));
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float s = uSweep - 0.06 - fi * 0.05;
      if (s <= 0.0) continue;
      vec2 P = vec2(mix(uSize.x - 2.0 * d, uWick.x, s) + 3.0 * d * fi, uWick.y + (4.0 + 4.0 * fi) * d + sin(s * 9.0 + fi) * 2.0 * d);
      vec2 Q = P + vec2(3.0 * d, 0.6 * d);
      vec2 pa = px - P, ba = Q - P;
      float dist = length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
      float sa = (1.0 - smoothstep(0.4 * d, 1.2 * d, dist)) * (1.0 - smoothstep(0.7, 1.0, s));
      col = over(vec4(mix(uPaper, uTone, s) * sa, sa), col);
    }
  }

  /* the thread of smoke after the cut, inside the press */
  if (uSmoke > 0.0) {
    float y = p.y;
    float L = (4.0 + 14.0 * uSmoke) * d;
    if (y > 0.0 && y < L) {
      float k = y / (18.0 * d);
      float off = sin(y / (3.0 * d) - uTime * 4.0) * k * 2.0 * d;
      float dist = abs(p.x - off);
      float a = (1.0 - smoothstep(0.4 * d, 1.2 * d, dist)) * (1.0 - y / L) * (1.0 - uSmoke) * 0.7;
      col = over(col, vec4(mix(uPaper, uInk, 0.3) * a, a));
    }
  }
  oColor = col;
}`;

/** Every uniform the flame declares; `draw` and `place` write each one. */
export const FLAME_UNIFORMS = Object.freeze(["uDpr", "uTime", "uLit", "uTall", "uPush", "uFlare", "uCut", "uSmoke", "uSweep", "uWick", "uSize", "uTone", "uPaper", "uInk"]);
export { FRAG as FLAME_FRAG };

const rgb = (el, name, fallback) => {
  const v = cssVar(name, "", el);
  return /^#[0-9a-f]{6}$/i.test(v) ? hexToRgbFloat(v) : hexToRgbFloat(fallback);
};
function loseContext(gl) {
  try { gl?.getExtension("WEBGL_lose_context")?.loseContext(); } catch { /* already gone */ }
}
/* a motion token in ms, tier-scaled (the duration tokens compute to
   `calc(<ms> * <scale>)`, which parseFloat reads as NaN) */
function tokenMs(el, name, fallback) {
  const v = el ? getComputedStyle(el).getPropertyValue(name).trim() : "";
  const c = /^calc\(\s*([\d.]+)(ms|s)\s*\*\s*([\d.]+)\s*\)$/.exec(v);
  if (c) return +c[1] * (c[2] === "s" ? 1000 : 1) * +c[3];
  const n = parseFloat(v);
  return Number.isFinite(n) ? (v.endsWith("ms") ? n : n * 1000) : fallback;
}
const gaugeOf = (root) => root?.querySelector?.('[data-kitbar="panache"]') ?? null;

export class PanacheFlame {
  constructor() {
    this.canvas = null;
    this.gl = null;
    this.u = null;
    this.raf = 0;
    this.timer = 0;
    this.playing = null;
    this.failed = false;
    this.ladder = Budget.ladder(`${FEATURE_ID}.kit`, SHED_ORDER);
    this.surface = null;
  }

  /** A render replaced the gauge mid-moment: carry the moment on in the new
   *  one from where it had got to (the canvas and its context survive). */
  attach(root) {
    const p = this.playing, bar = gaugeOf(root);
    if (!p || !bar || bar === p.bar) return;
    p.bar = bar;
    this.dress(bar, p);
    const at = performance.now() - p.t0;
    for (const a of bar.getAnimations({ subtree: true })) a.currentTime = at;
    if (p.gl) this.place(bar);
  }

  /** May a moment play on the gauge now? Otherwise its short beat does. */
  allowed(root, kind) {
    const b = PANACHE_BEATS[kind], bar = gaugeOf(root);
    if (!b || !bar || document.hidden || root.hasAttribute("data-folded") || root.hasAttribute("data-down")) return false;
    if (document.querySelector("#gls-critical-overlay > *")) return false;
    return tokenMs(bar, b.length, b.fallback) > 0;
  }

  dress(bar, p) {
    const b = PANACHE_BEATS[p.kind];
    bar.style.setProperty("--gph-plen", `${Math.round(p.ms)}ms`);
    for (const [k, v] of Object.entries(b)) if (typeof v === "number" && k !== "fallback") bar.style.setProperty(`--gph-p${k}`, String(v));
    bar.dataset.pan = p.kind;
    bar.toggleAttribute("data-flame", !!p.gl);
  }

  /** Play a Panache moment on the drawn gauge. Returns `{ ms }`, its length
   *  (the sounds are timed against it), or null when it did not play. */
  play(root, kind) {
    if (!this.allowed(root, kind)) return null;
    const bar = gaugeOf(root), b = PANACHE_BEATS[kind], ms = tokenMs(bar, b.length, b.fallback);
    this.stop();
    const p = { kind, ms, bar, t0: performance.now(), gl: false };
    this.playing = p;
    p.gl = this.ladder.allows("flame") && this.place(bar);
    /* restart every keyframe from its first frame */
    delete bar.dataset.pan; void bar.offsetWidth;
    this.dress(bar, p);
    if (p.gl) {
      Budget.claimMotion(`${FEATURE_ID}.flame`, true);
      const frame = (now) => {
        if (this.playing !== p) return;
        const k = Math.min(1, (now - p.t0) / ms);
        this.draw(kind, k, (now - p.t0) / 1000);
        if (k < 1) this.raf = requestAnimationFrame(frame);
      };
      this.raf = requestAnimationFrame(frame);
    }
    /* timers, never frames: a background tab still comes to rest */
    this.timer = setTimeout(() => { if (this.playing === p) this.stop(); }, ms);
    return { ms };
  }

  /** Lay the canvas over the flame press and aim it at the glyph's wick;
   *  false where the flame cannot draw (the glyph alone catches). */
  place(bar) {
    if (this.failed) return false;
    const press = bar.querySelector(".gph-kp.is-flame"), glyph = press?.querySelector(".gph-ic");
    if (!press || !glyph) return false;
    if (!this.canvas) {
      const c = document.createElement("canvas");
      c.className = "gph-kflame";
      c.setAttribute("aria-hidden", "true");
      this.canvas = c;
      this.surface = Surfaces.register({
        id: `${FEATURE_ID}.flame`,
        element: () => this.canvas,
        pause: () => { if (!this.canvas?.isConnected) this.stop(); },
        release: () => this.drop(),
        holds: () => !!this.playing,
      });
    }
    if (this.canvas.parentNode !== press) press.prepend(this.canvas);
    this.surface?.use();
    if (!this.ensure()) return false;
    const dpr = Math.min(MAX_DPR, globalThis.devicePixelRatio || 1);
    const w = press.offsetWidth, h = press.offsetHeight;
    const W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
    /* the wick is the foot of the glyph's flame (its box, untransformed) */
    const pr = press.getBoundingClientRect(), gr = glyph.getBoundingClientRect();
    const sx = pr.width ? w / pr.width : 1;
    const wx = (gr.left + gr.width / 2 - pr.left) * sx, wy = h - (gr.bottom - pr.top) * sx + gr.height * sx * 0.12;
    const gl = this.gl, u = this.u;
    gl.viewport(0, 0, W, H);
    gl.uniform1f(u.uDpr, dpr);
    gl.uniform2f(u.uWick, wx * dpr, wy * dpr);
    gl.uniform2f(u.uSize, W, H);
    gl.uniform3fv(u.uTone, rgb(bar, "--gph-kt", INK_SIGNAL.ember));
    gl.uniform3fv(u.uPaper, rgb(bar, "--gl-is-paper", INK_SIGNAL.paper));
    gl.uniform3fv(u.uInk, rgb(bar, "--gl-is-ink-0", INK_SIGNAL.ink0));
    return true;
  }

  ensure() {
    if (this.gl) return true;
    if (this.failed || !this.canvas) return false;
    const gl = this.canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: false });
    if (!gl) { this.failed = true; return false; }
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn("PF2e HUD | the Panache flame did not compile:", gl.getProgramInfoLog(prog));
      loseContext(gl); this.failed = true; return false;
    }
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "aPos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const u = {};
    for (const name of FLAME_UNIFORMS) u[name] = gl.getUniformLocation(prog, name);
    this.gl = gl; this.u = u;
    return true;
  }

  /** One frame of the flame at `k` through the moment. */
  draw(kind, k, seconds) {
    const gl = this.gl, u = this.u;
    if (!gl) return;
    this.surface?.use();
    const f = flameFrame(kind, k);
    gl.uniform1f(u.uTime, seconds);
    gl.uniform1f(u.uLit, f.lit);
    gl.uniform1f(u.uTall, f.tall);
    gl.uniform1f(u.uPush, f.push);
    gl.uniform1f(u.uFlare, f.flare);
    gl.uniform1f(u.uCut, f.cut);
    gl.uniform1f(u.uSmoke, f.smoke);
    gl.uniform1f(u.uSweep, f.sweep);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Hold the moment at `k` (0..1), the gauge's keyframes and the flame:
   *  for the preview's stills and frame strips. */
  seek(k) {
    const p = this.playing;
    if (!p) return;
    clearTimeout(this.timer); this.timer = 0;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    k = Math.max(0, Math.min(1, k));
    for (const a of p.bar.getAnimations({ subtree: true })) { a.pause(); a.currentTime = k * p.ms; }
    if (p.gl) this.draw(p.kind, k, (k * p.ms) / 1000);
  }

  /** End a moment: the gauge at rest, the canvas clear. */
  stop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    clearTimeout(this.timer);
    this.raf = 0; this.timer = 0;
    const p = this.playing;
    if (!p) return;
    this.playing = null;
    if (p.gl) Budget.claimMotion(`${FEATURE_ID}.flame`, false);
    const gl = this.gl;
    if (gl) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    delete p.bar.dataset.pan;
    p.bar.removeAttribute("data-flame");
  }

  /** Free the context; the next moment rebuilds it on a fresh canvas. */
  drop() {
    this.stop();
    loseContext(this.gl);
    this.gl = null; this.u = null;
    const old = this.canvas;
    if (old) {
      const c = document.createElement("canvas");
      c.className = old.className;
      c.setAttribute("aria-hidden", "true");
      old.replaceWith(c);
      this.canvas = c;
    }
  }

  dispose() {
    this.stop();
    loseContext(this.gl);
    this.gl = null; this.u = null;
    this.surface?.dispose();
    this.surface = null;
    this.canvas?.remove();
    this.canvas = null;
  }
}
