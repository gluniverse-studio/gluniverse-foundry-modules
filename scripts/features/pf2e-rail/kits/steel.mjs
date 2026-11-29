/**
 * PF2e HUD — class kits, the steel: the breech drawn as a lit object.
 *
 * The breech (kits/view.mjs AMMO) is DOM: buttons, a listbox, transforms and
 * keyframes timed from kits/breech.mjs. That DOM is the truth and the
 * skeleton. This module is a skin over it: one WebGL2 canvas that, on every
 * frame something moves, MEASURES the skeleton (where the bolt is, how far
 * its lock lever has turned, where each cartridge stands on the drum, what
 * the chamber holds) and draws those parts as steel and brass under one
 * light: a turned bolt with a softbox's reflection along it, a milled
 * chamber block with the chamber cut into it, brass cartridges with a rim,
 * a shoulder and an ogive that darken as the drum carries them round. It
 * adds the one thing CSS cannot: when the bolt locks, the steel catches the
 * light.
 *
 * It draws a breech and nothing else of a gun, and only a reload: a shot is
 * not staged anywhere (ADR 0013).
 *
 * Because it only measures, nothing about a reload is decided here: no
 * timing, no state, no press. A round the DOM does not draw seated is not
 * drawn seated. Where it cannot run (no WebGL2, a shader that will not
 * compile, a lost context, the frame budget shedding `steel`) the root never
 * takes `data-steel` and the stylesheet's own skin shows, which is the same
 * breech in ink and paper.
 *
 * The canvas sits under the drawer (so every label, stamp and icon stays
 * DOM text over it). It draws only while something moves: any change under
 * the breech wakes it for one reload's length and it stops on a still
 * picture. Registered with `Surfaces`, shed through the rail's ladder
 * (`steel`), claims motion while it draws. Hairlines are device pixels.
 * Pure DOM and core: no `game`, so the preview plays the shipped skin.
 */
import { Surfaces } from "../../../core/gl-surfaces.mjs";
import { Budget } from "../../../core/budget.mjs";
import { INK_SIGNAL, cssVar, hexToRgbFloat } from "../../../core/theme.mjs";
import { FEATURE_ID, SHED_ORDER } from "../const.mjs";
import { RELOAD } from "./breech.mjs";
import { token } from "../drive.mjs";

/** The canvas never renders above this device-pixel ratio. */
const MAX_DPR = 2;
/** The skeleton's own measures (styles/pf2e-rail.css), which the skin scales
 *  its details by: a cartridge's length and height, the bolt's length. */
export const BONES = Object.freeze({ shellW: 244, shellH: 38, boltW: 118, chamberH: 92, leverH: 40 });
/** How long the lock holds the light, in ms before the motion tier scales it. */
export const LOCK_GLINT = 320;
/** How long the skin keeps drawing after the pointer last moved over it, ms. */
const LEAN_WAKE = 260;
/** Brass is a material, not a signal: amber let down with steel until it
 *  reads as metal and cannot be taken for a Hero Point (ADR 0013). */
export const BRASS = Object.freeze({ amber: 0.34, steel: 0.66 });
/** What the fragment shader draws (`uKind`). */
export const KIND = Object.freeze({ pool: 0, cyl: 1, block: 2, round: 3, drum: 4, shade: 5 });

const VERT = `#version 300 es
in vec2 aPos;
uniform vec2 uCenter, uHalf, uCanvas;
uniform float uRot, uPad;
out vec2 vP;
out vec2 vW;
void main() {
  vec2 l = aPos * (uHalf + uPad);
  vP = l;
  float c = cos(uRot), s = sin(uRot);
  vec2 r = vec2(c * l.x - s * l.y, s * l.x + c * l.y);
  vW = uCenter + vec2(r.x, -r.y);
  gl_Position = vec4(vW.x / uCanvas.x * 2.0 - 1.0, 1.0 - vW.y / uCanvas.y * 2.0, 0.0, 1.0);
}`;

/* Everything is in CSS pixels in the part's own frame (x along it, y up);
   edges are antialiased over one DEVICE pixel (uDpr). One key light from
   the upper left, a softbox reflected along every cylinder, a dark floor.
   uGlint is the lock: for a moment every reflection is brighter. uLight is
   where the pointer is over the breech: the light leans with the hand, so
   the highlights move as a thing held under a lamp does. Output is
   premultiplied. */
const FRAG = `#version 300 es
precision highp float;
in vec2 vP;
in vec2 vW;
uniform int uKind;
uniform vec2 uHalf;
uniform float uRot, uDpr, uOpacity, uShade, uGlint;
uniform vec2 uLight;
uniform vec4 uA;
uniform vec3 uBase, uTone, uPaper, uInk, uSteel;
out vec4 oColor;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float aa(float d) { return clamp(0.5 - d * uDpr, 0.0, 1.0); }

vec3 lit(vec3 n, vec3 base, float gloss, float metal, float rough) {
  float c = cos(uRot), s = sin(uRot);
  n = normalize(vec3(c * n.x - s * n.y, s * n.x + c * n.y, n.z));
  const vec3 V = vec3(0.0, 0.0, 1.0);
  /* the key light leans with the hand over the breech (uLight, -1..1) */
  vec3 L = normalize(vec3(-0.34 + 0.55 * uLight.x, 0.78 + 0.12 * uLight.y, 0.52));
  float d = max(dot(n, L), 0.0);
  vec3 R = 2.0 * n.z * n - V;
  float lean = 0.1 * uLight.y + 0.06 * uLight.x * n.x;
  float box = smoothstep(0.28 + lean, 0.5 + lean, R.y) * (1.0 - smoothstep(0.78 + lean, 0.97, R.y));
  float sky = 0.20 * smoothstep(-0.25, 0.4, R.y);
  float bounce = 0.07 * smoothstep(-0.25, -0.8, R.y);
  float env = box * (1.0 - rough * 0.55) + sky + bounce;
  float sp = pow(max(dot(n, normalize(L + V)), 0.0), gloss);
  vec3 tint = mix(vec3(1.0), base / max(max(base.r, max(base.g, base.b)), 0.001), metal);
  vec3 col = base * (0.10 + 0.62 * d) + tint * (env * 0.42 + sp * 0.8) * (1.0 + 1.6 * uGlint);
  return col * uShade;
}

void main() {
  vec3 col = vec3(0.0);
  float a = 0.0;
  vec2 h = uHalf;

  if (uKind == ${KIND.pool}) {
    a = 0.74 * smoothstep(1.0, 0.2, length(vP / h));
    col = uInk * 0.6;
  } else if (uKind == ${KIND.cyl}) {
    /* a turned steel cylinder: uA.x the pitch of its machined rings (0 none),
       uA.y a bright face ring at its right end */
    float v = clamp(vP.y / h.y, -1.0, 1.0);
    float ex = h.x - abs(vP.x);
    vec3 n = vec3(sign(vP.x) * smoothstep(2.5, 0.0, ex) * 0.7, v, sqrt(max(1.0 - v * v, 0.0)));
    float brush = 0.9 + 0.2 * vnoise(vec2(vW.x * 1.1, 3.0));
    vec3 base = uBase * brush;
    if (uA.x > 0.0) base *= 1.0 - 0.45 * smoothstep(0.75, 1.0, abs(fract(vP.x / uA.x) - 0.5) * 2.0);
    col = lit(normalize(n), base, 46.0, 0.55, 0.35);
    if (uA.y > 0.0) col = mix(col, lit(normalize(n), uSteel, 70.0, 0.3, 0.15), step(ex, 5.0) * step(0.0, vP.x)) * (1.0 - 0.6 * smoothstep(1.2, 0.0, abs(ex - 6.0)) * step(0.0, vP.x));
    a = aa(abs(vP.y) - h.y) * aa(abs(vP.x) - h.x);
  } else if (uKind == ${KIND.block}) {
    /* the receiver: uA.x its chamfer, uA.y how far its cut stops short of
       the right end, uA.z the cut's half height */
    float dBox = max(abs(vP.x) - h.x, abs(vP.y) - h.y);
    float dCh = (vP.x + vP.y - (h.x + h.y - uA.x)) * 0.7071;
    float top = h.y - vP.y, bot = vP.y + h.y;
    vec3 n = vec3(0.0, 0.0, 1.0);
    n.y += smoothstep(6.0, 0.0, top) * 1.1 - smoothstep(8.0, 0.0, bot) * 1.1;
    n.xy += vec2(0.7071) * smoothstep(6.0, 0.0, -dCh) * 1.1;
    n.x += smoothstep(3.0, 0.0, h.x - vP.x) * 0.7 - smoothstep(3.0, 0.0, vP.x + h.x) * 0.7;
    float brush = 0.86 + 0.28 * vnoise(vec2(vW.x * 0.03, vW.y * 1.6));
    col = lit(normalize(n), uBase * brush, 22.0, 0.5, 0.75);
    col *= mix(0.74, 1.1, smoothstep(-h.y, h.y, vP.y));
    /* two screws, low on the block */
    for (int i = 0; i < 2; i++) {
      vec2 sc = vec2(i == 0 ? -(h.x - 14.0) : h.x - 14.0, -(h.y - 12.0));
      float sd = length(vP - sc);
      col = mix(col, lit(normalize(vec3((vP - sc) / 5.0, 1.0)), uSteel * 0.6, 60.0, 0.4, 0.2), aa(sd - 4.2));
      col *= 1.0 - 0.8 * aa(abs(vP.y - sc.y) - 0.7) * aa(sd - 3.4);
    }
    /* the chamber, cut in: dark under the upper lip, its floor catching light */
    float cx = h.x - uA.y;
    float inCut = aa(vP.x - cx) * aa(abs(vP.y) - uA.z);
    float lip = smoothstep(uA.z, uA.z - 14.0, vP.y);
    vec3 cut = uInk * (0.35 + 0.85 * lip) + uSteel * (0.05 * lip + 0.3 * smoothstep(2.5, 0.0, vP.y + uA.z) + 0.14 * smoothstep(5.0, 0.0, cx - vP.x));
    cut += uTone * uGlint * 0.35 * lip;
    col = mix(col, cut * uShade, inCut);
    col += uSteel * 0.4 * aa(abs(vP.y + uA.z + 0.8) - 0.8) * step(vP.x, cx) * uShade;
    a = aa(max(dBox, dCh));
  } else if (uKind == ${KIND.round}) {
    /* a cartridge along x: rim, groove, case, shoulder, bullet. uA.x the
       scale of its details, uA.y its tilt round the drum (radians), uA.z > 0
       lifts it into the hand's light. */
    float w = h.x * 2.0, x = vP.x + h.x, k = uA.x;
    float rim = 7.0 * k, gro = 3.0 * k, tip = 36.0 * k, sh = 12.0 * k;
    float xb = w - tip, xs = xb - sh;
    float r = 0.97, nx = 0.0, lead = 0.0, dim = 1.0;
    if (x < rim) { r = 1.0; nx = -0.25 * smoothstep(2.0, 0.0, x); }
    else if (x < rim + gro) { r = 0.78; dim = 0.55; }
    else if (x < xs) { r = 0.97; }
    else if (x < xb) { r = mix(0.97, 0.64, smoothstep(0.0, 1.0, (x - xs) / sh)); nx = 0.5; }
    else { float t = clamp((x - xb) / tip, 0.0, 1.0); r = 0.62 * pow(max(1.0 - pow(t, 2.4), 0.0), 0.62); nx = 0.2 + 0.75 * t * t; lead = 1.0; }
    float y = clamp(vP.y / max(r * h.y, 0.001), -1.0, 1.0);
    float th = asin(y) + uA.y;
    vec3 n = normalize(vec3(nx, sin(th), max(cos(th), 0.0) + 0.001));
    vec3 base = mix(uBase, uTone, lead) * dim * (0.94 + 0.12 * vnoise(vec2(vW.x * 1.7, 5.0)));
    col = lit(n, base, mix(64.0, 96.0, lead), mix(0.72, 0.55, lead), 0.2) * (1.0 + 0.18 * uA.z);
    /* the case mouth: a dark line where the bullet is crimped */
    col *= 1.0 - 0.7 * smoothstep(1.2, 0.0, abs(x - xb));
    a = aa(abs(vP.y) - r * h.y) * aa(-x) * aa(x - w);
  } else if (uKind == ${KIND.drum}) {
    /* the magazine's housing behind its cartridges, and its two end plates */
    float ex = max(14.0 - (h.x - abs(vP.x)), 0.0) / 14.0;
    float ylim = h.y * sqrt(max(1.0 - ex * ex, 0.0));
    float v = clamp(vP.y / h.y, -1.0, 1.0);
    col = mix(uInk * 0.45, uBase * 0.32, pow(1.0 - abs(v), 1.5)) * uShade;
    if (h.x - abs(vP.x) < 8.0) col = lit(normalize(vec3(sign(vP.x) * 0.25, v, sqrt(max(1.0 - v * v, 0.0)))), uBase * 1.15, 40.0, 0.55, 0.4);
    a = aa(abs(vP.y) - ylim) * aa(abs(vP.x) - h.x);
  } else {
    /* the housing's own shade over the cartridges, its shell at the top and
       bottom, and the feed way's two lips in the tone (uA.x: armed) */
    float ex = max(14.0 - (h.x - abs(vP.x)), 0.0) / 14.0;
    float ylim = h.y * sqrt(max(1.0 - ex * ex, 0.0));
    float v = clamp(vP.y / h.y, -1.0, 1.0);
    float dark = smoothstep(0.34, 0.98, abs(v)) * 0.94;
    col = uInk * 0.4; a = dark;
    float shell = smoothstep(0.86, 0.9, abs(v));
    vec3 sc = lit(normalize(vec3(0.0, v, sqrt(max(1.0 - v * v, 0.0)))), uBase, 40.0, 0.55, 0.4);
    col = mix(col, sc, shell); a = mix(a, 1.0, shell);
    float lx = h.x - abs(vP.x);
    float lipA = max(aa(abs(lx + 0.5) - 1.5) * aa(abs(vP.y) - 26.0), aa(abs(abs(vP.y) - 24.5) - 1.5) * aa(abs(lx - 3.5) - 5.0));
    col = mix(col, uTone * mix(0.6, 1.0, uA.x), lipA); a = max(a, lipA);
    a *= aa(abs(vP.y) - ylim) * aa(abs(vP.x) - h.x - 2.0);
  }
  a *= uOpacity;
  oColor = vec4(col * a, a);
}`;

const UNIFORMS = ["uCenter", "uHalf", "uCanvas", "uRot", "uPad", "uKind", "uDpr", "uOpacity", "uShade", "uGlint", "uLight", "uA", "uBase", "uTone", "uPaper", "uInk", "uSteel"];

const rgb = (el, name, fallback) => {
  const v = cssVar(name, "", el);
  return /^#[0-9a-f]{6}$/i.test(v) ? hexToRgbFloat(v) : hexToRgbFloat(fallback);
};
const mix3 = (a, b, k) => a.map((v, i) => v * (1 - k) + b[i] * k);

function loseContext(gl) {
  try { gl?.getExtension("WEBGL_lose_context")?.loseContext(); } catch { /* already gone */ }
}

/** The angle (degrees, clockwise as CSS turns) of an element's own transform. */
function turnOf(el) {
  const m = /matrix\(([^)]+)\)/.exec(getComputedStyle(el).transform);
  if (!m) return 0;
  const [a, b] = m[1].split(",").map(Number);
  return (Math.atan2(b, a) * 180) / Math.PI;
}
const opacityOf = (el) => (el ? +getComputedStyle(el).opacity : 0);

export class BreechSteel {
  /** `ladder` is the rail's own (light.mjs), so one shed order rules both. */
  constructor({ ladder = null } = {}) {
    this.canvas = null;
    this.gl = null;
    this.u = null;
    this.raf = 0;
    this.failed = false;
    this.ladder = ladder ?? Budget.ladder(FEATURE_ID, SHED_ORDER);
    this.surface = null;
    this.root = null;
    this.watch = null;
    this.until = 0;
    this.on = false;
    /* the lock, read off the skeleton's class */
    this.lockAt = -1e9; this.wasLoad = false;
    /* where the light leans (the pointer over the breech), and where it is going */
    this.lean = [0, 0]; this.leanTo = [0, 0];
    this.moveH = (e) => this.point(e);
    this.pal = null;
  }

  /** Put the canvas under a freshly drawn `.gph` root and draw the scene it
   *  holds, in this task: a render replaces the rail's markup, and a frame
   *  later would show the skeleton's own skin for a frame. */
  attach(root) {
    if (!root || this.failed) return;
    const has = root.querySelector("[data-breech]");
    if (!this.canvas) {
      if (!has) return;
      const c = document.createElement("canvas");
      c.className = "gph-steel";
      c.setAttribute("aria-hidden", "true");
      this.canvas = c;
      this.listen(c);
      this.surface = Surfaces.register({
        id: `${FEATURE_ID}.steel`,
        element: () => this.canvas,
        /* hidden tab, off screen or the budget asked: stop the loop and the claim */
        pause: () => this.halt(),
        resume: () => this.wake(),
        release: () => this.drop(),
        /* an open breech is a still picture a release would wipe */
        holds: () => this.on,
      });
      /* a shed rung that changes while the breech rests swaps the skin at once */
      this.offBudget = Budget.onChange(() => { if (this.scene()) this.sync(performance.now()); });
      /* compiled in idle time, so the first reload never pays for it */
      const idle = globalThis.requestIdleCallback ?? ((fn) => setTimeout(fn, 200));
      idle(() => { if (this.ensure()) this.wake(); });
    }
    if (this.canvas.parentNode !== root) root.prepend(this.canvas);
    if (this.root !== root) {
      this.root = root;
      this.watch?.disconnect();
      this.watch = new MutationObserver((list) => {
        for (const m of list) if (m.target.closest?.(".gph-drawer.is-bare")) return this.wake();
      });
      root.addEventListener("pointermove", this.moveH, { passive: true });
      this.watch.observe(root, { subtree: true, attributes: true, attributeFilter: ["class", "style", "data-stage", "data-armed", "data-drag"] });
      this.pal = null;
    }
    /* the skin is on from this task if it can be; otherwise the stylesheet's shows */
    this.sync(performance.now());
    this.wake();
  }

  listen(c) {
    c.addEventListener("webglcontextlost", (e) => {
      /* a retired canvas's late loss is not ours */
      if (e.target !== this.canvas) return;
      e.preventDefault();
      this.halt(); this.skin(false);
      this.gl = null; this.u = null;
      /* a lost context stays lost on its canvas: the next draw builds on a new one */
      this.fresh();
      this.wake();
    });
  }

  /** Swap in a new canvas where the old one stood (a lost or released
   *  context cannot be rebuilt on its own canvas). */
  fresh() {
    const old = this.canvas;
    if (!old) return;
    const c = document.createElement("canvas");
    c.className = old.className;
    c.setAttribute("aria-hidden", "true");
    this.listen(c);
    if (old.parentNode) old.replaceWith(c);
    this.canvas = c;
    this.surface?.observe();
  }

  /** Build the context and the program; false where WebGL2 is unavailable. */
  ensure() {
    if (this.gl) return true;
    if (this.failed || !this.canvas) return false;
    const gl = this.canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true });
    if (!gl) { this.failed = true; return false; }
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.warn("PF2e HUD | the breech's steel did not compile:", gl.getProgramInfoLog(p));
      loseContext(gl); this.failed = true; return false;
    }
    gl.useProgram(p);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(p, "aPos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const u = {};
    for (const n of UNIFORMS) u[n] = gl.getUniformLocation(p, n);
    this.gl = gl; this.u = u;
    return true;
  }

  /** The scene the skeleton holds now: the open breech, or nothing. */
  scene() {
    const root = this.root;
    if (!root?.isConnected || root.hasAttribute("data-folded")) return null;
    const panel = root.querySelector("[data-breech]");
    return panel ? { el: panel, box: panel.closest(".gph-drawer") ?? panel } : null;
  }

  /** Whether the skin shows (`data-steel`); the stylesheet's own otherwise. */
  skin(on) {
    this.on = on;
    if (this.root) { if (on) this.root.dataset.steel = "1"; else delete this.root.dataset.steel; }
  }

  /** The pointer over the open breech leans the light toward it. */
  point(e) {
    if (!this.on) return;
    const box = e.target?.closest?.(".gph-drawer.is-bare")?.getBoundingClientRect();
    this.leanTo = box?.width ? [Math.max(-1, Math.min(1, ((e.clientX - box.left) / box.width) * 2 - 1)), Math.max(-1, Math.min(1, 1 - ((e.clientY - box.top) / box.height) * 2))] : [0, 0];
    this.wake(LEAN_WAKE);
  }

  /** Draw for a while: called on any change under the breech (one reload's
   *  length, the longest thing that can follow), or for `span` ms. */
  wake(span = token(this.root, RELOAD.length, RELOAD.fallback) * 1.7 + 200) {
    if (this.failed || !this.canvas) return;
    this.until = Math.max(this.until, performance.now() + span);
    if (this.raf || document.hidden) return;
    Budget.claimMotion(`${FEATURE_ID}.steel`, true);
    const frame = (now) => {
      this.raf = 0;
      const more = this.sync(now);
      if (more || now < this.until) this.raf = requestAnimationFrame(frame);
      else Budget.claimMotion(`${FEATURE_ID}.steel`, false);
    };
    this.raf = requestAnimationFrame(frame);
  }

  halt() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    Budget.claimMotion(`${FEATURE_ID}.steel`, false);
  }

  /** Measure the skeleton and draw it. Returns true while the lock still
   *  holds the light. */
  sync(now) {
    const sc = this.scene(), ms = (n) => n * Math.max(0.0001, token(this.root, RELOAD.length, RELOAD.fallback) / RELOAD.fallback);
    if (!this.ladder.allows("steel") || !sc) {
      if (this.on || !sc) this.clear();
      this.skin(false);
      if (!sc) this.wasLoad = false;
      return false;
    }
    /* not drawing to a canvas nobody can see (the surface says when) */
    if (this.surface && !this.surface.use()) return false;
    /* built lazily on the current canvas: after a release or a loss this is a new one */
    if (!this.ensure()) { this.skin(false); return false; }
    const c = this.canvas, box = c.getBoundingClientRect();
    if (!box.width || !box.height) { this.skin(false); return false; }
    const dpr = Math.min(MAX_DPR, globalThis.devicePixelRatio || 1);
    const W = Math.round(box.width * dpr), H = Math.round(box.height * dpr);
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const gl = this.gl, u = this.u, root = this.root;
    if (!this.pal) {
      const steel = rgb(root, "--gl-is-steel", INK_SIGNAL.steel), amber = rgb(root, "--gl-is-amber", INK_SIGNAL.amber);
      this.pal = {
        ink: rgb(root, "--gl-is-ink-0", INK_SIGNAL.ink0), steel, paper: rgb(root, "--gl-is-paper", INK_SIGNAL.paper),
        gun: mix3(rgb(root, "--gl-is-ink-6", INK_SIGNAL.ink6), steel, 0.3),
        brass: amber.map((v, i) => v * BRASS.amber + steel[i] * BRASS.steel),
      };
    }
    const pal = this.pal;
    const tone = rgb(sc.el, "--gph-kt", INK_SIGNAL.info);

    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(u.uCanvas, box.width, box.height);
    gl.uniform1f(u.uDpr, dpr);
    gl.uniform3fv(u.uTone, tone);
    gl.uniform3fv(u.uPaper, pal.paper);
    gl.uniform3fv(u.uInk, pal.ink);
    gl.uniform3fv(u.uSteel, pal.steel);

    /* the lock, timed from the frame the skeleton takes the load */
    const load = sc.el.classList.contains("is-load");
    if (load && !this.wasLoad) this.lockAt = now + (parseFloat(sc.el.style.getPropertyValue("--gph-kwait")) || 0) + token(root, RELOAD.length, RELOAD.fallback) * RELOAD.lock;
    this.wasLoad = load;
    const lAge = now - this.lockAt;
    const glint = lAge >= 0 && lAge < ms(LOCK_GLINT) ? (1 - lAge / ms(LOCK_GLINT)) ** 2 : 0;
    gl.uniform1f(u.uGlint, glint);
    /* the light follows the hand, eased: a lamp, not a cursor */
    this.lean = this.lean.map((v, i) => v + (this.leanTo[i] - v) * 0.16);
    const leaning = Math.abs(this.lean[0] - this.leanTo[0]) + Math.abs(this.lean[1] - this.leanTo[1]) > 0.01;
    gl.uniform2f(u.uLight, this.lean[0], this.lean[1]);

    const rel = (el) => { const r = el.getBoundingClientRect(); return { x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height, cx: r.left - box.left + r.width / 2, cy: r.top - box.top + r.height / 2 }; };
    let alpha = 1;
    const part = (kind, cx, cy, hw, hh, { rot = 0, base = pal.gun, shade = 1, op = 1, a = [0, 0, 0, 0], pad = 1.5 } = {}) => {
      if (!(hw > 0.2) || !(hh > 0.2) || !(op * alpha > 0.01)) return;
      gl.uniform1i(u.uKind, kind);
      gl.uniform2f(u.uCenter, cx, cy);
      gl.uniform2f(u.uHalf, hw, hh);
      gl.uniform1f(u.uRot, rot);
      gl.uniform1f(u.uPad, pad);
      gl.uniform1f(u.uOpacity, op * alpha);
      gl.uniform1f(u.uShade, shade);
      gl.uniform4f(u.uA, a[0], a[1], a[2], a[3]);
      gl.uniform3fv(u.uBase, base);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    const rectPart = (kind, r, o) => part(kind, r.cx, r.cy, r.w / 2, r.h / 2, o);

    alpha = opacityOf(sc.box);
    const q = (s) => sc.el.querySelector(s);
    const bolt = q(".gph-bbolt"), chamber = q(".gph-bchamber"), drum = q("[data-drum]");
    const bt = bolt ? rel(bolt) : null, ch = chamber ? rel(chamber) : null;
    const s = bt ? bt.w / BONES.boltW : 1;

    /* the pool of shade the breech stands over */
    const all = rel(q(".gph-baction") ?? sc.el);
    part(KIND.pool, all.cx + 10 * s, all.cy + 6 * s, all.w / 2 + 50 * s, all.h / 2 + 34 * s, { pad: 0 });

    /* the drum: housing, the cartridges waiting, its shade and lips */
    let hand = null;
    if (drum) {
      const dr = rel(drum);
      rectPart(KIND.drum, dr, {});
      const rounds = [...drum.querySelectorAll(".gph-bround")].map((el) => {
        const shell = el.querySelector(".gph-bshell");
        return { shell, r: rel(shell), o: +el.style.opacity || 0, sel: el.classList.contains("is-sel"), out: el.classList.contains("is-out") };
      }).filter((x) => x.o > 0.02 && !x.out);
      rounds.sort((p, n) => p.r.h - n.r.h);
      for (const x of rounds) {
        const so = opacityOf(x.shell);
        if (so < 0.02) continue;
        const k = x.r.w / BONES.shellW, turn = Math.max(0, Math.min(1, (x.r.h * BONES.shellW) / (BONES.shellH * x.r.w)));
        const tilt = Math.acos(turn) * (x.r.cy < dr.cy ? 1 : -1) * 0.9;
        const o = { base: pal.brass, a: [k, x.sel ? 0 : tilt, x.sel ? 1 : 0, 0], op: Math.min(1, so * 1.4), shade: x.sel ? 1 : 0.2 + 0.24 * turn };
        if (x.sel) hand = [x.r, o]; else rectPart(KIND.round, x.r, o);
      }
      rectPart(KIND.shade, dr, { a: [sc.el.hasAttribute("data-armed") || drum.matches(":focus-visible") ? 1 : 0, 0, 0, 0], pad: 4 });
    }
    if (ch) rectPart(KIND.block, ch, { a: [18 * s, 18 * s, (ch.h / BONES.chamberH) * 22, 0] });
    /* the round in hand goes over the chamber's mouth as it is fed */
    if (hand) rectPart(KIND.round, ...hand);
    /* what the chamber holds, and a round being drawn back out of it */
    const seat = q(".gph-bseat .gph-bshell"), ghost = q(".gph-bghost");
    if (seat) { const r = rel(seat); rectPart(KIND.round, r, { base: pal.brass, a: [r.w / BONES.shellW, 0, 1, 0], op: opacityOf(seat) }); }
    if (ghost) { const go = opacityOf(ghost); if (go > 0.02) { const r = rel(ghost.querySelector(".gph-bshell")); rectPart(KIND.round, r, { base: pal.brass, a: [r.w / BONES.shellW, 0, 0, 0], op: go, shade: 0.8 }); } }
    /* the bolt and its lock lever */
    if (bt) {
      rectPart(KIND.cyl, bt, { a: [9 * s, 1, 0, 0] });
      const lever = q(".gph-bhandle");
      if (lever) {
        const th = (turnOf(lever) * Math.PI) / 180, px = bt.x + 29 * s, py = bt.cy, half = (BONES.leverH / 2) * s;
        part(KIND.cyl, px + Math.sin(th) * half, py - Math.cos(th) * half, half, 7 * s, { rot: Math.PI / 2 - th, base: pal.steel, shade: 0.95 });
      }
    }
    this.skin(true);
    return glint > 0 || leaning;
  }

  clear() {
    const gl = this.gl;
    if (gl) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
  }

  /** Free the context; the next scene rebuilds it on a fresh canvas. */
  drop() {
    this.halt();
    this.skin(false);
    const gl = this.gl;
    this.gl = null; this.u = null;
    /* retire the canvas before losing its context, so its loss event is ignored */
    this.fresh();
    loseContext(gl);
  }

  dispose() {
    this.halt();
    this.skin(false);
    this.watch?.disconnect();
    this.watch = null;
    this.offBudget?.(); this.offBudget = null;
    this.root?.removeEventListener("pointermove", this.moveH);
    loseContext(this.gl);
    this.gl = null; this.u = null;
    this.surface?.dispose();
    this.surface = null;
    this.canvas?.remove();
    this.canvas = null;
    this.root = null;
  }
}
