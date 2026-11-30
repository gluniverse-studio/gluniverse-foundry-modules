/**
 * PF2e HUD — class kits, the quarry's scent (draft, 2026-11-30).
 *
 * The one WebGL effect of a mark (kits/mark.mjs SCENT): as the quarry card
 * folds back into the slot's eye window, a spectral wisp in the kit's tone
 * trails it. Its head is a hairline that runs from the card down into the
 * window and flares once where it lands; behind it the trail softens,
 * breaks into wisps and rises like breath in the cold, a few embers lift
 * off it, and all of it is gone inside the glide. It is the hunter taking
 * the quarry's scent: an EFFECT in the character's own fiction, never a
 * material (RULES 3), flat tone light, no shading.
 *
 * One canvas per HUD, kept as a child of the `.gph` root and fitted to the
 * two points for each play. Registered with `Surfaces` (paused off-screen,
 * releasable), shed through the rail's shared ladder (`SHED_ORDER`,
 * "burst", with the kits' other effects), claims motion only while it
 * draws, clear at rest. Hairlines are device pixels. Where WebGL2 is missing
 * or the ladder has shed it, `play` answers false and the hero keeps its CSS
 * afterimage (`data-gl` absent). Pure DOM and core: no `game`, so the
 * preview plays the shipped wisp.
 */
import { Surfaces } from "../../../core/gl-surfaces.mjs";
import { Budget } from "../../../core/budget.mjs";
import { scaledMs } from "../../../core/theme.mjs";
import { FEATURE_ID, SHED_ORDER } from "../const.mjs";

/** How far the wisp may bow off the straight line and rise (CSS px): the
 *  canvas is the two points' box grown by this on every side. */
export const SCENT_ROOM = 64;
/** The bow of the path, sideways (CSS px), and how far the trail rises. */
export const SCENT_BOW = 22;
export const SCENT_RISE = 26;
const MAX_DPR = 2;
/** The embers lifted off the trail. */
const EMBERS = 9;

const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
uniform float uDpr;   // device px per CSS px
uniform float uT;     // 0..1 through the wisp
uniform vec2 uA;      // the card's band, device px from the canvas's bottom-left
uniform vec2 uB;      // the slot's window, the same
uniform float uBow;   // CSS px
uniform float uRise;  // CSS px
uniform vec3 uTone;
out vec4 oColor;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return v; }

void main() {
  float d = uDpr, t = uT;
  vec2 ab = uB - uA;
  float L = max(length(ab), 1.0);
  vec2 dir = ab / L, nrm = vec2(-dir.y, dir.x);
  /* the head runs from the card to the window in the first 45%, fast out of
     the card and settling into the slot */
  float head = 1.0 - pow(1.0 - clamp(t / 0.45, 0.0, 1.0), 3.0);
  /* the trail rises as it ages, more where it left the card */
  vec2 p = gl_FragCoord.xy;
  float s0 = clamp(dot(p - uA, dir) / L, 0.0, 1.0);
  p -= vec2(0.0, uRise * d * t * (1.0 - 0.6 * s0));
  vec2 q = p - uA;
  float s = dot(q, dir) / L, side = dot(q, nrm);
  float bow = sin(clamp(s, 0.0, 1.0) * 3.14159) * uBow * d;
  float age = clamp((head - s) * 1.4 + t * 0.5, 0.0, 1.0);
  float turb = fbm(vec2(s * 5.0 - t * 2.2, t * 1.3 + side / (30.0 * d))) - 0.5;
  /* a hairline at the head, soft and wide behind it */
  float w = mix(0.9, 8.0, age) * d;
  float off = side - bow - turb * mix(2.0, 18.0, age) * d;
  float core = exp(-pow(off / w, 2.0));
  float wisp = smoothstep(0.22, 0.7, fbm(vec2(s * 7.0 - t * 3.0, off / (16.0 * d) + t * 1.2)));
  float body = core * mix(1.0, 0.35 + 0.65 * wisp, smoothstep(0.0, 0.5, age));
  float inRange = smoothstep(-0.02, 0.04, s) * (1.0 - smoothstep(head - 0.005, head + 0.015, s));
  float fade = (1.0 - smoothstep(0.55, 1.0, t)) * (1.0 - 0.55 * age);
  float k = body * inRange * fade;
  /* the head, a point of light until it lands */
  vec2 hp = uA + ab * head + nrm * sin(head * 3.14159) * uBow * d;
  float hk = exp(-length(gl_FragCoord.xy - hp) / (3.0 * d)) * (1.0 - smoothstep(0.38, 0.5, t));
  /* where it lands: one short flare on the window */
  float land = exp(-length(gl_FragCoord.xy - uB) / (9.0 * d)) * smoothstep(0.36, 0.45, t) * (1.0 - smoothstep(0.45, 0.72, t));
  /* embers lifted off the trail, one device px or two */
  float em = 0.0;
  for (int i = 0; i < ${EMBERS}; i++) {
    float fi = float(i), si = (fi + 0.5) / ${EMBERS}.0;
    float a = clamp((t - si * 0.42) / 0.55, 0.0, 1.0);
    if (a <= 0.0 || a >= 1.0) continue;
    vec2 base = uA + ab * si + nrm * sin(si * 3.14159) * uBow * d;
    vec2 drift = vec2((hash(vec2(fi, 1.0)) - 0.5) * 28.0, 8.0 + hash(vec2(fi, 2.0)) * 30.0) * d * a;
    float r = length(gl_FragCoord.xy - base - drift);
    em += (1.0 - smoothstep(0.6 * d, 1.6 * d, r)) * (1.0 - a) * step(0.35, hash(vec2(fi, 3.0)));
  }
  float tone = clamp(k * 0.85 + land * 0.9 + em * 0.8, 0.0, 1.0);
  float lit = clamp(hk, 0.0, 1.0);
  /* premultiplied: the tone, and the head's core leaning to paper */
  vec3 col = uTone * tone + mix(uTone, vec3(1.0), 0.55) * lit;
  float al = clamp(tone + lit, 0.0, 1.0);
  oColor = vec4(min(col, vec3(al)), al);
}`;

function loseContext(gl) {
  try { gl?.getExtension("WEBGL_lose_context")?.loseContext(); } catch { /* already gone */ }
}

/* a CSS colour (oklch and all) to 0..1 RGB, through the 2D canvas */
let probe = null;
function rgbOf(css) {
  probe ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!probe) return [1, 1, 1];
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = "#000"; probe.fillStyle = css;
  probe.fillRect(0, 0, 1, 1);
  const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
  return [r / 255, g / 255, b / 255];
}

export class QuarryScent {
  constructor() {
    this.canvas = null; this.gl = null; this.u = null;
    this.raf = 0; this.playing = false; this.failed = false;
    this.ladder = Budget.ladder(FEATURE_ID, SHED_ORDER);
    this.surface = null;
  }

  /** Keep the canvas under a freshly drawn `.gph` root. */
  attach(root) {
    if (!root || this.failed) return;
    if (!this.canvas) {
      const c = document.createElement("canvas");
      c.className = "gph-kscent";
      c.setAttribute("aria-hidden", "true");
      this.canvas = c;
      this.surface = Surfaces.register({
        id: `${FEATURE_ID}.scent`,
        element: () => this.canvas,
        pause: () => this.stop(),
        release: () => this.drop(),
        holds: () => false,
      });
    }
    if (this.canvas.parentNode !== root) root.append(this.canvas);
  }

  ensure() {
    if (this.gl) return true;
    if (this.failed || !this.canvas) return false;
    const gl = this.canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: false });
    if (!gl) { this.failed = true; return false; }
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.warn("PF2e HUD | the quarry's scent did not compile:", gl.getProgramInfoLog(p));
      loseContext(gl); this.failed = true; return false;
    }
    gl.useProgram(p);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(p, "aPos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const u = {};
    for (const n of ["uDpr", "uT", "uA", "uB", "uBow", "uRise", "uTone"]) u[n] = gl.getUniformLocation(p, n);
    this.gl = gl; this.u = u;
    return true;
  }

  /**
   * Run the wisp from `from` (the card's band) to `to` (the slot's window),
   * both `{ x, y }` in CSS px from the root's top-left, in the colour `tone`
   * (any CSS colour, read off the hero layer), for `ms` (already scaled by
   * the motion tier) after `delay`. False where it cannot play: the caller
   * keeps its CSS afterimage.
   */
  play(root, { from, to, tone, ms, delay = 0 }) {
    if (!root || !this.canvas || !from || !to || document.hidden) return false;
    if (!this.ladder.allows("burst")) return false;
    this.surface?.use();
    if (!this.ensure()) return false;
    const c = this.canvas, dpr = Math.min(MAX_DPR, globalThis.devicePixelRatio || 1);
    const left = Math.min(from.x, to.x) - SCENT_ROOM, top = Math.min(from.y, to.y) - SCENT_ROOM;
    const w = Math.abs(from.x - to.x) + SCENT_ROOM * 2, h = Math.abs(from.y - to.y) + SCENT_ROOM * 2;
    const W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    Object.assign(c.style, { left: `${Math.round(left)}px`, top: `${Math.round(top)}px`, width: `${Math.round(w)}px`, height: `${Math.round(h)}px` });
    /* the canvas's own device px, from its bottom-left */
    const dev = (pt) => [(pt.x - left) * dpr, (top + h - pt.y) * dpr];
    const gl = this.gl, u = this.u;
    gl.viewport(0, 0, W, H);
    gl.uniform1f(u.uDpr, dpr);
    gl.uniform2f(u.uA, ...dev(from));
    gl.uniform2f(u.uB, ...dev(to));
    gl.uniform1f(u.uBow, SCENT_BOW * Math.sign(to.x - from.x || 1));
    gl.uniform1f(u.uRise, SCENT_RISE);
    gl.uniform3fv(u.uTone, rgbOf(tone));
    this.stop();
    const span = Math.max(1, ms ?? scaledMs(540, root));
    this.playing = true;
    Budget.claimMotion(`${FEATURE_ID}.scent`, true);
    const t0 = performance.now() + delay;
    const frame = (now) => {
      const k = (now - t0) / span;
      if (k >= 0) this.draw(Math.min(1, k));
      if (k < 1) this.raf = requestAnimationFrame(frame);
      else this.stop();
    };
    this.raf = requestAnimationFrame(frame);
    return true;
  }

  draw(k) {
    const gl = this.gl, u = this.u;
    if (!gl) return;
    this.surface?.use();
    gl.uniform1f(u.uT, k);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Hold the wisp at `k` (0..1): for the preview's stills. */
  seek(k) {
    if (!this.playing) return;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.draw(Math.max(0, Math.min(1, k)));
  }

  stop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.playing) {
      this.playing = false;
      Budget.claimMotion(`${FEATURE_ID}.scent`, false);
      const gl = this.gl;
      if (gl) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    }
  }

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
