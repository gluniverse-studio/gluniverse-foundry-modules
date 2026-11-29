/**
 * PF2e HUD — class kits, Panache on the rail: its moments, the hero beat,
 * and the flame.
 *
 * At rest Panache is the gauge's readout (kits/panache.mjs). A moment plays
 * the gauge's parts from the stylesheet at the fractions kits/panache.mjs
 * states, written on the gauge as `--gph-p<step>` with the moment as
 * `data-pan`. A big moment is also a hero beat (RULES 11): the hero layer
 * (kits/view.mjs PANACHE_HERO), the gauge's parts at size above it, stamps,
 * rolls and slashes for under a second and collapses back into the gauge.
 *
 * The one effect is a WebGL2 canvas over the gauge and the hero's box, drawn
 * only during a moment from `flameFrame`: the glyph's flame inside the
 * press (clipped to it), the hairline that strikes it and its smoke; on a
 * hero beat the same flame at size over the stamp, coming home to the
 * glyph's wick, a finisher's tongue flying from the gauge to the stamp, and
 * the stamp's shockwave ring. At rest it is clear.
 *
 * Only for its own character's Panache, never another player's change, and
 * never while Critical's cut-in is up. Degrading through `SHED_ORDER`: the
 * flame shed, the hero still stamps with no fire; the hero shed, the gauge
 * still plays; a motion tier of none swaps the states and plays the sounds.
 * The canvas is registered with `Surfaces` and claims motion only while it
 * draws. Hairlines are device pixels. Pure DOM and core: no `game`.
 */
import { Surfaces } from "../../../core/gl-surfaces.mjs";
import { Budget } from "../../../core/budget.mjs";
import { INK_SIGNAL, cssVar, hexToRgbFloat } from "../../../core/theme.mjs";
import { FEATURE_ID, SHED_ORDER } from "../const.mjs";
import { HERO_KINDS, PANACHE_BEATS, flameFrame } from "./panache.mjs";
import { PANACHE_HERO } from "./view.mjs";

const MAX_DPR = 2;
/** The hero's box over the gauge, px: it breaks out of the rail upward. */
export const HERO_BOX = Object.freeze({ w: 600, h: 210, left: -12 });

const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

/* Device pixels from the canvas's corner, y up. Every flame is cel-banded
   like the rail (a hard core, a body, an edge); edges and hairlines are one
   device pixel of antialiasing. Sizes are px at the glyph's scale; the
   hero's flame is the same flame scaled up (uBigScale). */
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
uniform vec4 uPress;   // the flame press: x0, y0, x1, y1
uniform vec2 uWick;    // the glyph's wick
uniform float uBig;
uniform vec2 uBigAt;   // where the hero's flame stands now
uniform float uBigScale;
uniform float uBigCut;
uniform float uTongue;
uniform vec2 uStamp;   // the stamp's wick, where the tongue lands
uniform float uRing;
uniform vec2 uRingAt;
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

/* one flame of height H on a wick at p = 0; cutLine is where the 115-degree
   cut stands (it comes down to put the flame out) */
vec4 flame(vec2 p, float H, float flare, float cutLine, float seed) {
  float d = uDpr;
  if (H < 0.5 * d) return vec4(0.0);
  float W = H * mix(0.42, 0.3, flare) + 1.0 * d;
  float base = 0.18 * H;
  float q = (p.y + base) / (H + base);
  vec4 col = vec4(0.0);
  if (q > 0.0 && q < 1.0) {
    float t = uTime + seed;
    float sway = (noise(vec2(q * 2.0 - t * 2.6, t * 0.7)) - 0.5) * pow(q, 1.5) * W * 1.1 * (1.0 - 0.7 * flare);
    float hw = W * 1.4 * sqrt(q) * pow(1.0 - q, 1.15);
    hw *= 0.86 + 0.26 * noise(vec2(q * 5.0 - t * 6.0, t));
    float f = 1.0 - abs(p.x - sway) / max(hw, 1e-3);
    float clip = smoothstep(0.0, d, cutLine - (p.y + p.x * CUT));
    float a = smoothstep(0.0, d / max(hw, d), f) * clip;
    float v = f * (1.0 - 0.7 * q) + 0.14 + 0.45 * flare;
    vec3 c = v > 0.6 ? uPaper : v > 0.32 ? mix(uTone, uPaper, 0.42) : uTone;
    col = vec4(c * a, a);
  }
  return col;
}

void main() {
  float d = uDpr;
  vec2 px = gl_FragCoord.xy;
  vec4 col = vec4(0.0);
  float inPress = step(uPress.x, px.x) * step(px.x, uPress.z) * step(uPress.y, px.y) * step(px.y, uPress.w);

  /* the glyph's flame, inside the press only */
  vec2 p = px - uWick;
  float H = (mix(6.0, 13.0, uTall) * uLit * (1.0 + 0.2 * uPush) + 7.0 * uFlare) * d;
  vec4 small = flame(p, H, uFlare, mix(H * 1.5 + 10.0 * d, -2.0 * d, uCut), 0.0);
  if (uFlare > 0.0) {
    vec2 e = (p - vec2(0.0, 0.45 * H)) / vec2(9.0 * d, max(H, d) * 0.8);
    float glow = exp(-dot(e, e) * 1.4) * 0.55 * uFlare;
    small = over(small, vec4(mix(uPaper, uTone, 0.35) * glow, glow));
  }
  col = over(small * inPress, col);

  /* the strike: a paper hairline on the cut, three sparks behind it */
  if (uSweep >= 0.0 && uSweep < 1.05) {
    float x0 = mix(uPress.z - 2.0 * d, uWick.x, uSweep);
    float e = abs((px.x - x0) + (px.y - uWick.y) * CUT);
    float a = (1.0 - smoothstep(0.5 * d, 1.5 * d, e)) * (1.0 - smoothstep(0.85, 1.05, uSweep)) * inPress;
    col = over(col, vec4(uPaper * a, a));
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float s = uSweep - 0.06 - fi * 0.05;
      if (s <= 0.0) continue;
      vec2 P = vec2(mix(uPress.z - 2.0 * d, uWick.x, s) + 3.0 * d * fi, uWick.y + (4.0 + 4.0 * fi) * d + sin(s * 9.0 + fi) * 2.0 * d);
      vec2 Q = P + vec2(3.0 * d, 0.6 * d);
      vec2 pa = px - P, ba = Q - P;
      float dist = length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
      float sa = (1.0 - smoothstep(0.4 * d, 1.2 * d, dist)) * (1.0 - smoothstep(0.7, 1.0, s)) * inPress;
      col = over(vec4(mix(uPaper, uTone, s) * sa, sa), col);
    }
  }

  /* the thread of smoke after the cut, inside the press */
  if (uSmoke > 0.0) {
    float L = (4.0 + 14.0 * uSmoke) * d;
    if (p.y > 0.0 && p.y < L) {
      float k = p.y / (18.0 * d);
      float off = sin(p.y / (3.0 * d) - uTime * 4.0) * k * 2.0 * d;
      float a = (1.0 - smoothstep(0.4 * d, 1.2 * d, abs(p.x - off))) * (1.0 - p.y / L) * (1.0 - uSmoke) * 0.7 * inPress;
      col = over(col, vec4(mix(uPaper, uInk, 0.3) * a, a));
    }
  }

  /* the hero's flame: the glyph's flame at size, standing at the stamp and
     coming home to the wick */
  if (uBig > 0.0) {
    vec2 q = (px - uBigAt) / uBigScale;
    float bh = 13.0 * d * uBig;
    col = over(flame(q, bh, 0.25, mix(bh * 1.5 + 10.0 * d, -2.0 * d, uBigCut), 3.0), col);
  }

  /* a finisher's tongue: the flame torn from the gauge to the stamp on an
     arc that swings out along the slash, tapering behind its head */
  if (uTongue >= 0.0) {
    vec2 A = uWick, B = uStamp, C = vec2(max(A.x, B.x) + 150.0 * d, mix(A.y, B.y, 0.55));
    float best = 1e9, along = 0.0;
    vec2 prev = vec2(0.0);
    for (int i = 0; i <= 16; i++) {
      float s = max(uTongue - 0.45 * float(i) / 16.0, 0.0);
      vec2 P = mix(mix(A, C, s), mix(C, B, s), s);
      if (i > 0) {
        vec2 pa = px - P, ba = prev - P;
        float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-4), 0.0, 1.0);
        float w = (float(i) - h) / 16.0;
        float r = mix(7.0, 0.8, w) * d * (1.0 - 0.6 * smoothstep(0.85, 1.0, uTongue));
        float dist = length(pa - ba * h) - r;
        if (dist < best) { best = dist; along = w; }
      }
      prev = P;
    }
    float a = 1.0 - smoothstep(0.0, d, best);
    vec3 c = along < 0.25 ? uPaper : along < 0.6 ? mix(uTone, uPaper, 0.42) : uTone;
    col = over(vec4(c * a, a), col);
  }

  /* the stamp's shockwave: a tone ring, one device pixel and a half, gone
     in a fifth of the beat */
  if (uRing >= 0.0 && uRing < 1.0) {
    vec2 e = (px - uRingAt) / vec2(1.0, 0.42);
    float R = mix(20.0, 190.0, 1.0 - pow(1.0 - uRing, 3.0)) * d;
    float a = (1.0 - smoothstep(0.6 * d, 1.6 * d, abs(length(e) - R))) * (1.0 - uRing);
    col = over(col, vec4(mix(uTone, uPaper, 0.3) * a, a));
  }
  oColor = col;
}`;

/** Every uniform the flame declares; `draw` and `place` write each one. */
export const FLAME_UNIFORMS = Object.freeze(["uDpr", "uTime", "uLit", "uTall", "uPush", "uFlare", "uCut", "uSmoke", "uSweep", "uPress", "uWick", "uBig", "uBigAt", "uBigScale", "uBigCut", "uTongue", "uStamp", "uRing", "uRingAt", "uTone", "uPaper", "uInk"]);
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
const ease = (x) => 1 - (1 - x) ** 3;
/** An element's layout box inside `host`, px, untouched by transforms. */
function offsetIn(el, host) {
  if (!el?.offsetParent) return null;
  let x = 0, y = 0;
  for (let n = el; n && n !== host; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; if (!host.contains(n.offsetParent)) break; }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}

export class PanacheFlame {
  constructor() {
    this.canvas = null;
    this.gl = null;
    this.u = null;
    this.hero = null;
    this.raf = 0;
    this.timer = 0;
    this.playing = null;
    this.failed = false;
    this.ladder = Budget.ladder(`${FEATURE_ID}.kit`, SHED_ORDER);
    this.surface = null;
  }

  /** A render replaced the rail mid-moment: carry the moment on in the new
   *  gauge from where it had got to (the hero, the canvas and its context
   *  survive the move). */
  attach(root) {
    const p = this.playing, bar = gaugeOf(root);
    if (!p || !bar || bar === p.bar) return;
    p.bar = bar;
    this.dress(bar, p);
    const at = performance.now() - p.t0;
    for (const a of bar.getAnimations({ subtree: true })) a.currentTime = at;
    if (this.hero && this.hero.parentNode !== root) root.append(this.hero);
    if (p.gl) this.place(root, bar);
  }

  /** May a moment play on the gauge now? Otherwise its short beat does. */
  allowed(root, kind) {
    const b = PANACHE_BEATS[kind], bar = gaugeOf(root);
    if (!b || !bar || document.hidden || root.hasAttribute("data-folded") || root.hasAttribute("data-down")) return false;
    if (document.querySelector("#gls-critical-overlay > *")) return false;
    return tokenMs(bar, b.length, b.fallback) > 0;
  }

  dress(el, p) {
    const b = PANACHE_BEATS[p.kind];
    el.style.setProperty("--gph-plen", `${Math.round(p.ms)}ms`);
    for (const [k, v] of Object.entries(b)) if (typeof v === "number" && k !== "fallback") el.style.setProperty(`--gph-p${k}`, String(v));
    el.dataset.pan = p.kind;
    el.dataset.from = p.from;
    el.toggleAttribute("data-flame", !!p.gl);
    el.toggleAttribute("data-hero", !!p.hero);
  }

  /**
   * Play a Panache moment. `kit` is the kit now drawn, `was` the one before
   * (it names the finisher that was armed), `t` the localizer. Returns
   * `{ ms }`, the moment's length (the sounds are timed against it), or
   * null when it did not play.
   */
  play(root, kind, { kit = null, was = null, t = (k) => k } = {}) {
    if (!this.allowed(root, kind)) return null;
    const bar = gaugeOf(root), b = PANACHE_BEATS[kind], ms = tokenMs(bar, b.length, b.fallback);
    this.stop();
    const p = { kind, ms, bar, t0: performance.now(), gl: false, hero: false, from: was?.brief ? "brief" : "full" };
    this.playing = p;
    /* the hero: the gauge's parts at size, over the gauge */
    if (HERO_KINDS.includes(kind) && this.ladder.allows("hero")) {
      this.hero ??= Object.assign(document.createElement("div"), { className: "gph-panhost" });
      this.hero.innerHTML = PANACHE_HERO(kind, kit, t, { was });
      root.append(this.hero);
      const g = bar.getBoundingClientRect(), r = root.getBoundingClientRect(), z = root.offsetWidth ? r.width / root.offsetWidth : 1;
      this.hero.style.left = `${Math.round((g.left - r.left) / z + HERO_BOX.left)}px`;
      this.hero.style.top = `${Math.round((g.top - r.top) / z - HERO_BOX.h - 4)}px`;
      this.dress(this.hero, p);
      p.hero = true;
    }
    p.gl = this.ladder.allows("flame") && this.place(root, bar);
    if (!p.gl && this.canvas) this.canvas.hidden = true;
    /* restart every keyframe from its first frame */
    delete bar.dataset.pan; void bar.offsetWidth;
    this.dress(bar, p);
    if (p.hero) this.dress(this.hero, p);
    if (this.hero) { this.hero.classList.remove("is-on"); void this.hero.offsetWidth; this.hero.classList.toggle("is-on", p.hero); }
    if (p.gl) {
      Budget.claimMotion(`${FEATURE_ID}.flame`, true);
      const frame = (now) => {
        if (this.playing !== p) return;
        const k = Math.min(1, (now - p.t0) / ms);
        this.draw(p, k, (now - p.t0) / 1000);
        if (k < 1) this.raf = requestAnimationFrame(frame);
      };
      this.raf = requestAnimationFrame(frame);
    }
    /* timers, never frames: a background tab still comes to rest */
    this.timer = setTimeout(() => { if (this.playing === p) this.stop(); }, ms);
    return { ms };
  }

  /** Lay the canvas over the gauge and the hero's box, and aim it at the
   *  glyph's wick and the stamp; false where the flame cannot draw. */
  place(root, bar) {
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
    const c = this.canvas;
    if (c.parentNode !== root) root.append(c);
    c.hidden = false;
    this.surface?.use();
    if (!this.ensure()) return false;
    const g = bar.getBoundingClientRect(), r = root.getBoundingClientRect(), z = root.offsetWidth ? r.width / root.offsetWidth : 1;
    const cw = HERO_BOX.w, ch = HERO_BOX.h + 4 + bar.offsetHeight + 6;
    Object.assign(c.style, { left: `${Math.round((g.left - r.left) / z + HERO_BOX.left)}px`, top: `${Math.round((g.top - r.top) / z - HERO_BOX.h - 4)}px`, width: `${cw}px`, height: `${ch}px` });
    const dpr = Math.min(MAX_DPR, globalThis.devicePixelRatio || 1);
    const W = Math.round(cw * dpr), H = Math.round(ch * dpr);
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    /* screen to canvas device px, y up */
    const cr = c.getBoundingClientRect();
    const X = (x) => ((x - cr.left) / cr.width) * W, Y = (y) => H - ((y - cr.top) / cr.height) * H;
    const pr = press.getBoundingClientRect(), gr = glyph.getBoundingClientRect();
    const wick = [X(gr.left + gr.width / 2), Y(gr.bottom - gr.height * 0.12)];
    /* the hero's parts are placed at rest (their keyframes transform them),
       from the layout, which no transform moves; the canvas and the hero
       share their corner */
    const hero = this.playing?.hero ? this.hero : null;
    const hw = hero && offsetIn(hero.querySelector(".gph-panhwick"), hero), slab = hero && offsetIn(hero.querySelector(".gph-panhslab"), hero);
    const stamp = hw ? [(hw.x + hw.w / 2) * dpr, H - (hw.y + hw.h) * dpr] : wick;
    this.geom = { wick, stamp, scale: hw ? Math.max(1, hw.h / 13) : 1 };
    const gl = this.gl, u = this.u;
    gl.viewport(0, 0, W, H);
    gl.uniform1f(u.uDpr, dpr);
    gl.uniform4f(u.uPress, X(pr.left), Y(pr.bottom), X(pr.right), Y(pr.top));
    gl.uniform2f(u.uWick, ...wick);
    gl.uniform2f(u.uStamp, ...stamp);
    gl.uniform2f(u.uRingAt, slab ? (slab.x + slab.w * 0.45) * dpr : stamp[0], slab ? H - (slab.y + slab.h / 2) * dpr : stamp[1]);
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

  /** One frame of the moment `p` at `k`. */
  draw(p, k, seconds) {
    const gl = this.gl, u = this.u, g = this.geom;
    if (!gl || !g) return;
    this.surface?.use();
    const f = flameFrame(p.kind, k);
    const h = ease(f.home), big = p.hero ? f.big : 0;
    gl.uniform1f(u.uTime, seconds);
    gl.uniform1f(u.uLit, f.lit);
    gl.uniform1f(u.uTall, f.tall);
    gl.uniform1f(u.uPush, f.push);
    gl.uniform1f(u.uFlare, f.flare);
    gl.uniform1f(u.uCut, f.cut);
    gl.uniform1f(u.uSmoke, f.smoke);
    gl.uniform1f(u.uSweep, f.sweep);
    gl.uniform1f(u.uBig, big);
    gl.uniform2f(u.uBigAt, g.stamp[0] + (g.wick[0] - g.stamp[0]) * h, g.stamp[1] + (g.wick[1] - g.stamp[1]) * h);
    gl.uniform1f(u.uBigScale, g.scale + (1 - g.scale) * h);
    gl.uniform1f(u.uBigCut, f.bigCut);
    gl.uniform1f(u.uTongue, p.hero ? f.tongue : -1);
    gl.uniform1f(u.uRing, p.hero ? f.ring : -1);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Hold the moment at `k` (0..1), the gauge's and the hero's keyframes
   *  and the flame: for the preview's stills and frame strips. */
  seek(k) {
    const p = this.playing;
    if (!p) return;
    clearTimeout(this.timer); this.timer = 0;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    k = Math.max(0, Math.min(1, k));
    for (const el of [p.bar, p.hero ? this.hero : null].filter(Boolean)) for (const a of el.getAnimations({ subtree: true })) { a.pause(); a.currentTime = k * p.ms; }
    if (p.gl) this.draw(p, k, (k * p.ms) / 1000);
  }

  /** End a moment: the gauge at rest, the hero gone, the canvas clear. */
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
    if (this.canvas) this.canvas.hidden = true;
    for (const a of ["data-pan", "data-from", "data-flame", "data-hero"]) { p.bar.removeAttribute(a); this.hero?.removeAttribute(a); }
    this.hero?.classList.remove("is-on");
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
    this.hero?.remove();
    this.canvas = null; this.hero = null;
  }
}
