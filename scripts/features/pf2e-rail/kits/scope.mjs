/**
 * PF2e HUD — class kits, the sniper's light (draft, 2026-11-30 rework).
 *
 * Two small WebGL2 effects that belong to Aaron's fiction and to nobody
 * else's, drawn over his mark card and gone well inside a second (RULES §3,
 * §12: light that belongs to that character, inside the instrument):
 *
 *   glint  Aim locks (kits/hold.mjs `lock`): a lens glint on the face, a
 *          thin anamorphic streak through the reticle's centre, and a ring
 *          that CONTRACTS onto the face (the opposite of a burst: the shot
 *          is being drawn in, not let out).
 *   seat   a round snaps home in the breech (kits/breech.mjs `lock`): the
 *          glint's core and streak without its ring, on the round's lit
 *          edge at its leading end: the light the lock catches.
 *   shot   the round crosses the card (the shot taken while aimed, and One
 *          Shot, One Kill's hero, kits/deed.mjs): a hairline tracer with a
 *          hot head and a cooling wake, then the impact on the face, a white
 *          core, a ring and sparks thrown out on the 115° cut.
 *
 * Flat light, no shading (an EFFECT, never a material). Hairlines are device
 * pixels. One canvas per HUD, kept as a child of the `.gph` root and laid over
 * the card for each play; registered with `Surfaces` (paused off-screen,
 * releasable), shed through the rail's shared ladder (`SHED_ORDER`, "burst":
 * a kit's hero light goes first), claims motion only while it draws, clear at
 * rest. Where WebGL2 is missing or the ladder has shed it, `play` answers
 * false and the card keeps its CSS line (`data-gl` absent). Pure DOM and
 * core: no `game`, so the preview plays the shipped scope.
 */
import { Surfaces } from "../../../core/gl-surfaces.mjs";
import { Budget } from "../../../core/budget.mjs";
import { scaledMs } from "../../../core/theme.mjs";
import { FEATURE_ID, SHED_ORDER } from "../const.mjs";

/** Each effect: its length (ms at tier 1, scaled by the motion tier), and
 *  for the shot the fraction of it the round takes to cross (`travel`: the
 *  impact lands there) and how far its sparks fly (CSS px). */
export const SCOPE_FX = Object.freeze({
  glint: Object.freeze({ ms: 320, mode: 0, travel: 0, reach: 46 }),
  shot: Object.freeze({ ms: 460, mode: 1, travel: 0.2, reach: 22 }),
  kill: Object.freeze({ ms: 560, mode: 1, travel: 0.12, reach: 52 }),
  /* the reload's lock: the glint without its ring, on the round's lit edge */
  seat: Object.freeze({ ms: 280, mode: 2, travel: 0, reach: 0 }),
});
/** Room kept around the card for the light to spill (CSS px). */
export const SCOPE_PAD = 64;
const MAX_DPR = 2;

const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
uniform float uDpr;
uniform float uT;       // 0..1 through the effect
uniform float uMode;    // 0 glint, 1 shot, 2 the glint without its ring
uniform float uTravel;  // the fraction the round takes to cross
uniform float uReach;   // device px the impact throws to
uniform vec2 uA;        // where the round leaves, device px
uniform vec2 uB;        // the face, device px
uniform vec3 uTone;
out vec4 oColor;

float ring(float r, float at, float w) { return exp(-pow((r - at) / w, 2.0)); }
float outc(float x) { x = clamp(x, 0.0, 1.0); return 1.0 - pow(1.0 - x, 3.0); }

void main() {
  vec2 p = gl_FragCoord.xy;
  float d = uDpr, t = uT;
  float white = 0.0, tone = 0.0;
  vec2 q = p - uB;
  float r = length(q);
  if (uMode < 0.5 || uMode > 1.5) {
    /* the glint: a white core, gone in the first third */
    white += exp(-r / (5.0 * d)) * (1.0 - smoothstep(0.0, 0.4, t)) * 1.6;
    /* the anamorphic streak: a hairline that runs out fast and thins away */
    float L = mix(14.0, 70.0, outc(t / 0.3)) * d;
    float streak = exp(-abs(q.y) / (0.8 * d)) * exp(-abs(q.x) / L) * (1.0 - smoothstep(0.15, 0.8, t));
    white += streak * 0.85;
    tone += streak * 0.7;
    tone += exp(-abs(q.x) / (0.8 * d)) * exp(-abs(q.y) / (L * 0.22)) * (1.0 - smoothstep(0.08, 0.45, t)) * 0.6;
    /* the ring closes onto the face, lands, and goes */
    float k = outc(t / 0.34);
    tone += ring(r, mix(uReach, 13.0, k) * d, mix(3.2, 0.9, k) * d) * smoothstep(0.0, 0.04, t) * (1.0 - smoothstep(0.4, 0.75, t)) * step(uMode, 0.5);
  } else {
    float h = clamp(t / uTravel, 0.0, 1.0);
    vec2 ab = uB - uA, H = uA + ab * h;
    float len = max(length(ab), 1.0);
    vec2 dir = ab / len;
    float s = clamp(dot(p - uA, dir), 0.0, len * h);
    float dist = length(p - (uA + dir * s));
    float along = s / max(len * h, 1.0);
    /* the wake: hot at the head, cooling behind it, gone soon after */
    float cool = 1.0 - smoothstep(uTravel, uTravel + 0.5, t);
    float wake = pow(along, 3.0) * cool;
    white += exp(-dist / (0.6 * d)) * wake * 1.2;
    tone += exp(-dist / (2.6 * d)) * mix(pow(along, 2.0), 1.0, 0.25) * cool * 0.55 * step(0.001, h);
    /* the head */
    white += exp(-length(p - H) / (3.0 * d)) * step(h, 0.999) * step(0.001, t) * 1.3;
    /* the impact */
    float u = clamp((t - uTravel) / (1.0 - uTravel), 0.0, 1.0);
    float hit = step(uTravel, t);
    white += exp(-r / (9.0 * d)) * (1.0 - smoothstep(0.0, 0.2, u)) * 2.0 * hit;
    tone += ring(r, uReach * outc(u) * d, mix(4.0, 0.9, u) * d) * (1.0 - smoothstep(0.2, 0.7, u)) * hit;
    /* sparks, thrown back across the line of the shot and out on the cut */
    for (int i = 0; i < 9; i++) {
      float fi = float(i);
      float a = fi * 0.6981317 + 2.0071286 + sin(fi * 7.31) * 0.25;
      vec2 sd = vec2(cos(a), sin(a));
      float sp = (0.55 + 0.45 * fract(sin(fi * 12.9898) * 43758.5453));
      float head = (6.0 + uReach * 1.1 * sp * outc(u)) * d;
      float tail = head - mix(11.0, 2.0, u) * d;
      float pa = dot(q, sd), pc = abs(dot(q, vec2(-sd.y, sd.x)));
      float on = step(tail, pa) * step(pa, head);
      float k = exp(-pc / (0.6 * d)) * on * (1.0 - smoothstep(0.1, 0.7, u)) * hit;
      white += k * 0.45;
      tone += k * 0.8;
    }
  }
  vec3 col = uTone * tone + vec3(white);
  float al = clamp(max(max(col.r, col.g), col.b), 0.0, 1.0);
  oColor = vec4(min(col, vec3(1.0)), al);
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

export class KitScope {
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
      c.className = "gph-rscope";
      c.setAttribute("aria-hidden", "true");
      this.canvas = c;
      this.surface = Surfaces.register({
        id: `${FEATURE_ID}.scope`,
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
      console.warn("PF2e HUD | the sniper's scope did not compile:", gl.getProgramInfoLog(p));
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
    for (const n of ["uDpr", "uT", "uMode", "uTravel", "uReach", "uA", "uB", "uTone"]) u[n] = gl.getUniformLocation(p, n);
    this.gl = gl; this.u = u;
    return true;
  }

  /**
   * Play `kind` (`SCOPE_FX`) over `box`, an element's rect (the mark card or
   * the kill card), in the colour `tone` (any CSS colour). `from` and `to`
   * are viewport points (the round leaves `from`, the face is `to`; a glint
   * needs only `to`). `delay` ms before it starts, or `impactAt`: the ms
   * from now the round should land (the shot then leaves its travel before
   * it). False where it cannot
   * play: the caller keeps its CSS line.
   */
  play(root, kind, { box, from = null, to, tone, delay = 0, impactAt = null }) {
    const fx = SCOPE_FX[kind];
    if (!fx || !root || !box || !to || !this.canvas || document.hidden) return false;
    if (!this.ladder.allows("burst")) return false;
    this.surface?.use();
    if (!this.ensure()) return false;
    const c = this.canvas, dpr = Math.min(MAX_DPR, globalThis.devicePixelRatio || 1);
    const rr = root.getBoundingClientRect();
    const L = box.left - SCOPE_PAD, T = box.top - SCOPE_PAD, W = box.width + SCOPE_PAD * 2, Hh = box.height + SCOPE_PAD * 2;
    const w = Math.round(W * dpr), h = Math.round(Hh * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    c.style.left = `${Math.round(L - rr.left)}px`;
    c.style.top = `${Math.round(T - rr.top)}px`;
    c.style.width = `${Math.round(W)}px`;
    c.style.height = `${Math.round(Hh)}px`;
    /* viewport points to device px from the canvas's bottom-left */
    const dev = (pt) => [(pt.x - L) * dpr, (T + Hh - pt.y) * dpr];
    const gl = this.gl, u = this.u;
    gl.viewport(0, 0, w, h);
    gl.uniform1f(u.uDpr, dpr);
    gl.uniform1f(u.uMode, fx.mode);
    gl.uniform1f(u.uTravel, fx.travel || 0.0001);
    gl.uniform1f(u.uReach, fx.reach);
    gl.uniform2f(u.uB, ...dev(to));
    gl.uniform2f(u.uA, ...dev(from ?? to));
    gl.uniform3fv(u.uTone, rgbOf(tone));
    this.stop();
    const span = Math.max(1, scaledMs(fx.ms, root));
    this.span = span;
    this.playing = true;
    Budget.claimMotion(`${FEATURE_ID}.scope`, true);
    const t0 = this.t0 = performance.now() + (impactAt != null ? Math.max(0, impactAt - span * fx.travel) : delay);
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

  /** Hold the effect where it stands at `now` (a performance.now() time):
   *  for the preview's stills, which freeze a beat at one moment. */
  seekAt(now) { if (this.playing) this.seek((now - this.t0) / this.span); }

  /** Hold the effect at `k` (0..1): for the preview's stills. */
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
      Budget.claimMotion(`${FEATURE_ID}.scope`, false);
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
