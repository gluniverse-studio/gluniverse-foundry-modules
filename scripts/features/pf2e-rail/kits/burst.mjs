/**
 * PF2e HUD — class kits, the hero beat's burst (draft, 2026-11-30).
 *
 * A small WebGL2 effect fired at a hero beat's anchor (kits/hero.mjs) and
 * gone well inside a second: a ring that opens and thins, hairline ticks
 * thrown out on the 115° cut, and for a transcendence a second, wider shock
 * ring. It is an EFFECT, never a material (RULES 3): flat tone light, no
 * shading.
 *
 * One canvas per HUD, kept as a child of the `.gph` root and moved to the
 * anchor for each burst. Registered with `Surfaces` (paused off-screen,
 * releasable), shed through the rail's shared ladder (`SHED_ORDER`, "burst"),
 * claims motion only while it draws, clear at rest. Hairlines are device
 * pixels. Where WebGL2 is missing or the ladder has shed it, `play` answers
 * false and the hero layer draws its CSS ring instead (`data-gl` absent).
 * Pure DOM and core: no `game`, so the preview plays the shipped burst.
 */
import { Surfaces } from "../../../core/gl-surfaces.mjs";
import { Budget } from "../../../core/budget.mjs";
import { scaledMs } from "../../../core/theme.mjs";
import { FEATURE_ID, SHED_ORDER } from "../const.mjs";

/** Each burst: its length (ms at tier 1, scaled by the motion tier), how far
 *  its ring opens (CSS px), its ticks, and whether a shock ring follows. */
export const BURSTS = Object.freeze({
  spark: Object.freeze({ ms: 520, reach: 46, ticks: 6, shock: 0 }),
  ring: Object.freeze({ ms: 600, reach: 74, ticks: 8, shock: 0 }),
  shock: Object.freeze({ ms: 760, reach: 92, ticks: 12, shock: 1 }),
});
/** The canvas's side (CSS px): room for the widest ring. */
export const BURST_BOX = 300;
const MAX_DPR = 2;

const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
uniform float uDpr;
uniform float uT;      // 0..1 through the burst
uniform float uReach;  // device px the ring opens to
uniform float uTicks;  // how many ticks it throws
uniform float uShock;  // 1: a second, wider ring follows
uniform vec2 uC;       // the anchor, device px
uniform vec3 uTone;
out vec4 oColor;

float ring(float r, float at, float w) { return exp(-pow((r - at) / w, 2.0)); }

void main() {
  vec2 p = gl_FragCoord.xy - uC;
  float d = uDpr, r = length(p), a = atan(p.y, p.x);
  float t = uT;
  float open = 1.0 - pow(1.0 - t, 3.0);
  float fade = 1.0 - smoothstep(0.35, 1.0, t);
  /* the ring: thick as it leaves, a 1px hairline by the end */
  float w = mix(5.0, 1.0, t) * d;
  float k = ring(r, uReach * open, w) * fade;
  /* the flash at the centre, gone in the first fifth */
  k += exp(-r / (10.0 * d)) * (1.0 - smoothstep(0.0, 0.2, t)) * 1.4;
  /* ticks on the 115° cut: short hairlines thrown out past the ring */
  float seg = 6.2831853 / uTicks;
  float ang = mod(a + 0.3490659, seg) - seg * 0.5;
  float along = r - uReach * (0.55 + 0.6 * open);
  float across = abs(ang) * r - (along * 0.466);
  float tick = (1.0 - smoothstep(0.6 * d, 1.4 * d, abs(across))) * (1.0 - smoothstep(0.0, 14.0 * d, abs(along - 6.0 * d)));
  k += tick * (1.0 - smoothstep(0.15, 0.75, t)) * step(0.0, along + 8.0 * d);
  /* the shock: a wider, later ring */
  float s = clamp((t - 0.12) / 0.88, 0.0, 1.0);
  k += uShock * ring(r, uReach * 1.25 * (1.0 - pow(1.0 - s, 2.0)), mix(9.0, 1.0, s) * d) * (1.0 - smoothstep(0.3, 1.0, s)) * 0.8;
  float al = clamp(k, 0.0, 1.0);
  oColor = vec4(uTone * al, al);
}`;

function loseContext(gl) {
  try { gl?.getExtension("WEBGL_lose_context")?.loseContext(); } catch { /* already gone */ }
}

/* a CSS colour (oklch and all) to linear 0..1 RGB, through the 2D canvas */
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

export class KitBurst {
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
      c.className = "gph-rburst";
      c.setAttribute("aria-hidden", "true");
      this.canvas = c;
      this.surface = Surfaces.register({
        id: `${FEATURE_ID}.burst`,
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
      console.warn("PF2e HUD | the kit burst did not compile:", gl.getProgramInfoLog(p));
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
    for (const n of ["uDpr", "uT", "uReach", "uTicks", "uShock", "uC", "uTone"]) u[n] = gl.getUniformLocation(p, n);
    this.gl = gl; this.u = u;
    return true;
  }

  /**
   * Fire `kind` (`BURSTS`) centred on (`x`, `y`), CSS px from the root's
   * bottom-left, in the colour `tone` (any CSS colour, read off the hero
   * layer). False where it cannot play: the caller keeps its CSS ring.
   */
  play(root, kind, { x, y, tone, delay = 0 }) {
    const b = BURSTS[kind];
    if (!b || !root || !this.canvas || document.hidden) return false;
    if (!this.ladder.allows("burst")) return false;
    this.surface?.use();
    if (!this.ensure()) return false;
    const c = this.canvas, dpr = Math.min(MAX_DPR, globalThis.devicePixelRatio || 1);
    const S = Math.round(BURST_BOX * dpr);
    if (c.width !== S || c.height !== S) { c.width = S; c.height = S; }
    c.style.left = `${Math.round(x - BURST_BOX / 2)}px`;
    c.style.bottom = `${Math.round(y - BURST_BOX / 2)}px`;
    const gl = this.gl, u = this.u;
    gl.viewport(0, 0, S, S);
    gl.uniform1f(u.uDpr, dpr);
    gl.uniform1f(u.uReach, b.reach * dpr);
    gl.uniform1f(u.uTicks, b.ticks);
    gl.uniform1f(u.uShock, b.shock);
    gl.uniform2f(u.uC, S / 2, S / 2);
    gl.uniform3fv(u.uTone, rgbOf(tone));
    this.stop();
    const span = Math.max(1, scaledMs(b.ms, root));
    this.span = span;
    this.playing = true;
    Budget.claimMotion(`${FEATURE_ID}.burst`, true);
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

  /** Hold the burst at `k` (0..1): for the preview's stills. */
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
      Budget.claimMotion(`${FEATURE_ID}.burst`, false);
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
