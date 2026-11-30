/**
 * PF2e HUD — class kits, Reaper's light (draft rework, 2026-11-30).
 *
 * The light of a soul, which is what the divine spark is in Reaper's
 * fiction: small, violet with a hot core, made of motes and wisps rather
 * than rings and slashes (RULES 12: light that belongs to that character).
 * It is an EFFECT, never a material (RULES 3), and it plays only inside the
 * instrument it belongs to, for one length:
 *
 *   travel     the move of the spark (kits/spark.mjs SEAT): motes are drawn
 *              into the old ikon, the spark tears out and arcs over the
 *              gauge on a hairline trail that sheds wisps, dives into the
 *              new ikon, a ring opens off it and a few motes are thrown up
 *              and fall back
 *   transcend  a transcendence (TRANSCEND): the spark draws in tight, a
 *              column of the soul's light goes up out of the ikon (a broad
 *              foot drawing in to a hot spine, two hairline wisps wound
 *              round it), embers rise off it, its head blooms once at the
 *              crest and throws a crown of motes, a hairline shock runs the
 *              gauge's top edge both ways, and the spark comes back down out
 *              of it to hang loose
 *   forge      a weapon's form re-forming (kits/shift.mjs SHIFT): a line of
 *              light rides the re-forming front from the socket to the tip
 *              on the 115° cut, throwing sparks that arc and fall
 *
 * Each is handed its table's fractions (`phases`), so the light lands on the
 * same steps as the instrument's CSS. One canvas per HUD, a child of the
 * `.gph` root, sized and placed over the instrument for each play.
 * Registered with `Surfaces` (paused off-screen, releasable), shed through
 * the rail's shared ladder (`SHED_ORDER`, "burst"), claims motion only while
 * it draws, clear at rest. Hairlines are device pixels. Where WebGL2 is
 * missing or the ladder has shed it, `play` answers false and the
 * instrument's CSS carries the moment alone (`data-gl` absent).
 * Pure DOM and core: no `game`, so the preview plays the shipped light.
 */
import { Surfaces } from "../../../core/gl-surfaces.mjs";
import { Budget } from "../../../core/budget.mjs";
import { scaledMs } from "../../../core/theme.mjs";
import { FEATURE_ID, SHED_ORDER } from "../const.mjs";
import { MORPH_LAG, NECK } from "./shift.mjs";

/** Each light: its program branch, and the room it needs around its
 *  anchors (CSS px), which the drive sizes the canvas from. */
export const BURSTS = Object.freeze({
  travel: Object.freeze({ kind: 0, pad: 40, rise: 64 }),
  transcend: Object.freeze({ kind: 1, pad: 170, rise: 300 }),
  forge: Object.freeze({ kind: 2, pad: 26, rise: 44 }),
});
/** The largest canvas side the light will take (CSS px). */
export const BURST_BOX = 420;
const MAX_DPR = 2;

const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
uniform float uDpr;    // device px per CSS px: every size below is CSS px times this
uniform float uT;      // 0..1 through the light
uniform float uKind;   // 0 travel, 1 transcend, 2 forge
uniform float uSeed;   // a different scatter each play
uniform vec2 uA;       // where it starts, device px
uniform vec2 uB;       // where it ends, device px
uniform float uArc;    // how high the flight's two handles stand over the ikons, device px
uniform vec4 uPh;      // the table's four fractions (see BURSTS)
uniform vec3 uTone;
out vec4 oColor;

float h1(float n) { return fract(sin(n * 127.1 + uSeed * 311.7) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
  float b = fract(sin(dot(i + vec2(1, 0), vec2(127.1, 311.7))) * 43758.5453);
  float c = fract(sin(dot(i + vec2(0, 1), vec2(127.1, 311.7))) * 43758.5453);
  float d = fract(sin(dot(i + vec2(1, 1), vec2(127.1, 311.7))) * 43758.5453);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) { return 0.55 * vnoise(p) + 0.3 * vnoise(p * 2.1 + 3.7) + 0.15 * vnoise(p * 4.3 + 7.1); }
float ease(float x) { x = clamp(x, 0.0, 1.0); return x < 0.5 ? 4.0 * x * x * x : 1.0 - pow(-2.0 * x + 2.0, 3.0) / 2.0; }
float eout(float x) { x = clamp(x, 0.0, 1.0); return 1.0 - pow(1.0 - x, 3.0); }
float win(float t, float a, float b) { return step(a, t) * (1.0 - step(b, t)); }
/* a dot of light, r its radius */
float dotl(vec2 p, vec2 c, float r) { vec2 q = p - c; return exp(-dot(q, q) / (r * r)); }
/* distance to a segment */
float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-4), 0.0, 1.0); return length(pa - ba * h); }
/* the flight: straight up out of A, over, straight down into B */
vec2 bez(float s) {
  vec2 c1 = uA + vec2((uB.x - uA.x) * 0.1, uArc), c2 = uB + vec2((uA.x - uB.x) * 0.1, uArc);
  float r = 1.0 - s;
  return r * r * r * uA + 3.0 * r * r * s * c1 + 3.0 * r * s * s * c2 + s * s * s * uB;
}

/* motes drawn in to c over [0, until], from a ring of radius r0 */
float gather(vec2 p, vec2 c, float t, float until, float r0, float n) {
  float k = 0.0, g = clamp(t / until, 0.0, 1.0);
  for (float i = 0.0; i < 16.0; i++) {
    if (i >= n) break;
    float a = h1(i) * 6.2831 + g * (1.2 + h1(i + 9.0));
    float r = r0 * (0.55 + 0.45 * h1(i + 3.0)) * (1.0 - pow(g, 1.6));
    vec2 q = c + vec2(cos(a), sin(a) * 0.7) * r;
    k += dotl(p, q, 1.5 * uDpr) * smoothstep(0.0, 0.3, g) * (1.0 - smoothstep(0.92, 1.0, g)) * 1.2;
  }
  return k + exp(-length(p - c) / (7.0 * uDpr)) * g * g * 1.2;
}

void main() {
  vec2 p = gl_FragCoord.xy;
  float d = uDpr, t = uT;
  float k = 0.0;     // light
  float hot = 0.0;   // how much of it is the hot core
  if (uKind < 0.5) {
    /* ── travel ── */
    float gEnd = uPh.y, arr = uPh.z, fill = uPh.w;
    k += gather(p, uA, t, gEnd, 24.0 * d, 14.0) * (1.0 - step(gEnd + 0.02, t));
    float f = ease((t - gEnd) / (arr - gEnd));
    float flying = win(t, gEnd, arr);
    vec2 head = bez(f);
    float hd = length(p - head);
    hot += exp(-pow(hd / (3.2 * d), 2.0)) * 2.2 * flying;
    k += exp(-hd / (13.0 * d)) * 0.85 * flying;
    /* the trail: a hairline behind the head, tapering, lingering a moment
       after the arrival */
    float tail = 0.46, live = 1.0 - smoothstep(arr, arr + 0.1, t);
    float tr = 0.0, glow = 0.0;
    for (float i = 0.0; i < 20.0; i++) {
      float s0 = f - tail * i / 20.0, s1 = f - tail * (i + 1.0) / 20.0;
      if (s1 < 0.0) break;
      float w = mix(2.4, 0.45, i / 20.0) * d;
      float e = seg(p, bez(s0), bez(s1)), fall = 1.0 - i / 20.0;
      tr = max(tr, (1.0 - smoothstep(w * 0.35, w, e)) * fall);
      glow = max(glow, exp(-e / (6.0 * d)) * fall * fall);
    }
    k += (tr + glow * 0.45) * live * step(gEnd, t);
    hot += tr * live * step(gEnd, t) * 0.35;
    /* wisps shed along the way: each leaves the path as the head passes,
       drifts up and curls, and is gone in a fifth of the flight */
    for (float i = 0.0; i < 28.0; i++) {
      float sp = h1(i + 20.0) * 0.97;
      float born = gEnd + sp * (arr - gEnd);
      float age = (t - born) / 0.22;
      if (age < 0.0 || age > 1.0) continue;
      vec2 q = bez(sp) + vec2((h1(i + 40.0) - 0.5) * 22.0, 8.0 + 22.0 * h1(i + 60.0)) * d * age + vec2(sin(age * 6.0 + i), 0.0) * 4.0 * d * age;
      k += dotl(p, q, (1.2 + 0.9 * h1(i + 80.0)) * d) * (1.0 - age) * 1.1;
    }
    /* the arrival: a flash, a hairline ring opening off the ikon, motes thrown up and falling */
    float at = t - arr, after = step(0.0, at);
    float rB = length(p - uB);
    hot += exp(-rB / (6.0 * d)) * (1.0 - smoothstep(0.0, 0.08, at)) * 2.4 * after;
    float R = 34.0 * d * eout(at / (fill - arr + 0.08));
    k += exp(-pow((rB - R) / (1.1 * d), 2.0)) * (1.0 - smoothstep(0.0, fill - arr + 0.12, at)) * after;
    for (float i = 0.0; i < 14.0; i++) {
      float a = 0.35 + 2.45 * h1(i + 100.0);
      float tau = at / (0.26 + 0.1 * h1(i + 120.0));
      if (tau < 0.0 || tau > 1.0) continue;
      vec2 v = vec2(cos(a), sin(a)) * (34.0 + 34.0 * h1(i + 110.0)) * d;
      vec2 q = uB + v * tau + vec2(0.0, -56.0 * d) * tau * tau;
      k += dotl(p, q, 1.3 * d) * (1.0 - tau) * 1.2;
    }
    k += exp(-rB / (11.0 * d)) * 0.4 * after * (1.0 - smoothstep(arr, fill + 0.1, t));
  } else if (uKind < 1.5) {
    /* ── transcend ── */
    float gEnd = uPh.x, erupt = uPh.y, crest = uPh.z, loose = uPh.w;
    k += gather(p, uA, t, erupt, 26.0 * d, 16.0) * (1.0 - step(erupt + 0.02, t));
    float up = eout((t - erupt) / (crest - erupt)) * step(erupt, t);
    /* after the crest the column lets go of the ikon: its foot rises after
       its head and it thins out upward, the soul going */
    float rel = clamp((t - crest) / (loose + 0.18 - crest), 0.0, 1.0);
    float H = 236.0 * d * up + 60.0 * d * rel;
    float foot = H * eout(rel) * 0.95;
    vec2 q = p - uA;
    float y = q.y + 4.0 * d;
    if (y > foot && H > 0.0) {
      float yy = (y - foot) / max(H - foot, 1.0);
      float hy = clamp(y / max(H, 1.0), 0.0, 1.0);
      float n = fbm(vec2(q.x / (10.0 * d), y / (16.0 * d) - t * 10.0));
      float sway = (n - 0.5) * 9.0 * d * (y / (70.0 * d));
      /* a broad foot that draws in to a hot spine: the column, then the
         sheath of light it stands in */
      float w = mix(30.0, 4.0, pow(hy, 0.7)) * d * (0.72 + 0.56 * n);
      float x = abs(q.x + sway);
      float body = 1.0 - smoothstep(w * 0.25, w, x);
      float ends = (1.0 - smoothstep(0.72, 1.0, yy)) * smoothstep(0.0, 0.12, yy + step(rel, 0.0));
      float life = 1.0 - smoothstep(0.55, 1.0, rel);
      k += body * ends * life * (0.62 + 0.7 * n);
      k += exp(-x / (mix(30.0, 12.0, hy) * d)) * ends * life * 0.42;
      hot += body * ends * life * (1.0 - smoothstep(0.0, w * 0.32, x)) * 1.05;
      /* two hairline wisps wound round it, climbing: the soul's light
         twisting up out of the vessel */
      for (float s = 0.0; s < 2.0; s++) {
        float ph = y / (34.0 * d) - t * 9.0 + s * 3.1416;
        float wx = sin(ph) * w * 1.15 + sway;
        float front = step(0.0, sin(ph + 1.5708));
        float wl = 1.0 - smoothstep(0.5 * d, 1.4 * d, abs(q.x - wx));
        k += wl * ends * life * (0.45 + 0.45 * front) * smoothstep(0.04, 0.2, hy);
      }
    }
    /* the crest: the column's head blooms once and throws a crown of
       motes out and up, as the soul goes */
    float cr = (t - crest) / 0.22;
    if (cr > 0.0 && cr < 1.0) {
      vec2 top = uA + vec2(0.0, 236.0 * d);
      hot += dotl(p, top, (4.0 + 10.0 * eout(cr)) * d) * (1.0 - cr) * 0.9;
      k += exp(-length(p - top) / (18.0 * d)) * (1.0 - cr) * 0.5;
      for (float i = 0.0; i < 14.0; i++) {
        float a = 0.25 + 2.64 * (i + h1(i + 400.0) * 0.6) / 14.0;
        vec2 v = vec2(cos(a), sin(a)) * (30.0 + 26.0 * h1(i + 410.0)) * d;
        vec2 e = top + v * eout(cr) + vec2(0.0, -22.0 * d) * cr * cr;
        k += dotl(p, e, 1.3 * d) * (1.0 - cr) * 1.2;
      }
    }
    /* the shock: a hairline running the gauge's top edge both ways */
    float sh = (t - erupt) / 0.4;
    if (sh > 0.0 && sh < 1.0) {
      float L = 210.0 * d * eout(sh);
      float e = abs(q.y - 15.0 * d);
      k += (1.0 - smoothstep(0.5 * d, 1.3 * d, e)) * (1.0 - smoothstep(L * 0.6, L, abs(q.x))) * smoothstep(0.0, 18.0 * d, abs(q.x) + 6.0 * d) * (1.0 - sh);
    }
    /* a flattened ring at the ikon's foot, on the rail's plane */
    float rr = length(q * vec2(1.0, 2.6));
    float RR = 52.0 * d * eout((t - erupt) / 0.3), R2 = 30.0 * d * eout((t - erupt - 0.05) / 0.3);
    k += exp(-pow((rr - RR) / (1.2 * d), 2.0)) * (1.0 - smoothstep(erupt, erupt + 0.34, t)) * step(erupt, t);
    k += exp(-pow((rr - R2) / (1.0 * d), 2.0)) * 0.6 * (1.0 - smoothstep(erupt + 0.05, erupt + 0.36, t)) * step(erupt + 0.05, t);
    hot += exp(-length(q) / (5.0 * d)) * (1.0 - smoothstep(erupt, erupt + 0.1, t)) * step(erupt, t) * 2.0;
    /* embers off the column */
    for (float i = 0.0; i < 56.0; i++) {
      float born = erupt + h1(i + 200.0) * (loose - erupt);
      float age = (t - born) / (0.3 + 0.14 * h1(i + 250.0));
      if (age < 0.0 || age > 1.0) continue;
      float x0 = (h1(i + 210.0) - 0.5) * 34.0 * d;
      vec2 e = uA + vec2(x0 + sin(age * 5.0 + i * 1.7) * 9.0 * d * age + (h1(i + 230.0) - 0.5) * 56.0 * d * age, (16.0 + 210.0 * h1(i + 220.0)) * d * eout(age));
      k += dotl(p, e, (1.0 + 1.0 * h1(i + 240.0)) * d) * (1.0 - age) * 1.1;
    }
    /* the spark itself: carried up in the column, back down to hang loose */
    float sDown = clamp((t - crest) / (loose - crest), 0.0, 1.0);
    vec2 sp = uA + vec2(0.0, mix(120.0 * d * up, 21.0 * d, eout(sDown)));
    float sv = step(erupt, t) * (1.0 - smoothstep(loose, 1.0, t));
    hot += dotl(p, sp, 2.2 * d) * sv * 1.4;
    k += exp(-length(p - sp) / (7.0 * d)) * sv * 0.5;
  } else {
    /* ── forge ── the front stands where the morph's does (kits/shift.mjs
       morphFrame): station uf, read on the new shape (uArc is where its
       neck ends, past the socket uA) */
    float wave = uPh.y, formed = uPh.z, lock = uPh.w;
    float W = (t - wave) / (formed - wave);
    float uf = (W - 0.5 * (1.0 - ${MORPH_LAG})) / ${MORPH_LAG};
    float on = step(0.0, uf) * (1.0 - step(1.0, uf));
    float xf = uf < ${NECK} ? uA.x + uArc * clamp(uf / ${NECK}, 0.0, 1.0) : mix(uA.x + uArc, uB.x, clamp((uf - ${NECK}) / (1.0 - ${NECK}), 0.0, 1.0));
    vec2 fr = vec2(xf, uA.y);
    /* the front: a hairline on the 115° cut through the centre line, a soft
       glow round it */
    vec2 dir = normalize(vec2(-0.4226, 0.9063));
    float along = dot(p - fr, dir), across = abs(dot(p - fr, vec2(dir.y, -dir.x)));
    float line = (1.0 - smoothstep(0.5 * d, 1.3 * d, across)) * (1.0 - smoothstep(11.0 * d, 18.0 * d, abs(along)));
    k += line * on + exp(-across / (4.0 * d)) * (1.0 - smoothstep(5.0 * d, 18.0 * d, abs(along))) * on * 0.5;
    hot += line * on * 0.8;
    /* sparks thrown off the front as it passes, arcing back and falling */
    for (float i = 0.0; i < 28.0; i++) {
      float su = h1(i + 300.0);
      float bornW = 0.5 * (1.0 - ${MORPH_LAG}) + ${MORPH_LAG} * su;
      float age = (W - bornW) * (formed - wave) / (0.22 + 0.12 * h1(i + 340.0));
      if (age < 0.0 || age > 1.0) continue;
      float sx = su < ${NECK} ? uA.x + uArc * su / ${NECK} : mix(uA.x + uArc, uB.x, (su - ${NECK}) / (1.0 - ${NECK}));
      vec2 o = vec2(sx, uA.y + (h1(i + 310.0) - 0.5) * 12.0 * d);
      vec2 v = vec2(-6.0 - 20.0 * h1(i + 320.0), 14.0 + 28.0 * h1(i + 330.0)) * d;
      vec2 e = o + v * age + vec2(0.0, -46.0 * d) * age * age;
      float sz = (0.8 + 0.5 * h1(i + 350.0)) * d;
      k += dotl(p, e, sz) * (1.0 - age) * 1.3;
      hot += dotl(p, e, sz * 0.6) * (1.0 - age) * 0.6;
    }
    /* the lock: one breath of light along the whole edge */
    float lk = (t - lock) / 0.12;
    if (lk > 0.0 && lk < 1.0) k += (1.0 - smoothstep(0.6 * d, 1.6 * d, seg(p, uA, uB))) * (1.0 - lk) * 0.5;
  }
  float al = clamp(k + hot, 0.0, 1.0);
  vec3 hotc = mix(uTone, vec3(1.0), 0.72);
  vec3 col = mix(uTone, hotc, clamp(hot / max(k + hot, 1e-3), 0.0, 1.0));
  oColor = vec4(col * al, al);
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

export class KitBurst {
  constructor() {
    this.canvas = null; this.gl = null; this.u = null;
    this.raf = 0; this.playing = false; this.failed = false;
    this.ladder = Budget.ladder(FEATURE_ID, SHED_ORDER);
    this.surface = null;
    this.seed = 0;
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
    const vs = sh(gl.VERTEX_SHADER, VERT), fs = sh(gl.FRAGMENT_SHADER, FRAG);
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.warn("PF2e HUD | the kit light did not compile:", gl.getShaderInfoLog(fs) || gl.getProgramInfoLog(p));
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
    for (const n of ["uDpr", "uT", "uKind", "uSeed", "uA", "uB", "uArc", "uPh", "uTone"]) u[n] = gl.getUniformLocation(p, n);
    this.gl = gl; this.u = u;
    return true;
  }

  /**
   * Play `kind` (`BURSTS`) for `ms` (a token already read, so the tier is in
   * it; `scaledMs` scales a bare number). `box` is where the canvas stands,
   * CSS px from the root's bottom-left `{ x, y, w, h }`; `a` and `b` are the
   * anchors inside it, CSS px from its bottom-left; `arc` how high a travel
   * rises; `phases` the table's four fractions; `tone` any CSS colour.
   * False where it cannot play: the instrument's CSS carries the moment.
   */
  play(root, kind, { box, a, b = a, arc = 0, phases = [0, 0, 0, 0], ms = null, tone, delay = 0 }) {
    const L = BURSTS[kind];
    if (!L || !root || !this.canvas || !box || document.hidden) return false;
    if (!this.ladder.allows("burst")) return false;
    this.surface?.use();
    if (!this.ensure()) return false;
    const c = this.canvas, dpr = Math.min(MAX_DPR, globalThis.devicePixelRatio || 1);
    const w = Math.min(BURST_BOX * 2, Math.round(box.w)), h = Math.min(BURST_BOX, Math.round(box.h));
    const W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    c.style.width = `${w}px`; c.style.height = `${h}px`;
    c.style.left = `${Math.round(box.x)}px`;
    c.style.bottom = `${Math.round(box.y)}px`;
    const gl = this.gl, u = this.u;
    gl.viewport(0, 0, W, H);
    gl.uniform1f(u.uDpr, dpr);
    gl.uniform1f(u.uKind, L.kind);
    gl.uniform1f(u.uSeed, (this.seed = (this.seed + 1) % 97) * 0.173);
    gl.uniform2f(u.uA, a[0] * dpr, a[1] * dpr);
    gl.uniform2f(u.uB, b[0] * dpr, b[1] * dpr);
    gl.uniform1f(u.uArc, arc * dpr);
    gl.uniform4f(u.uPh, ...phases);
    gl.uniform3fv(u.uTone, rgbOf(tone));
    this.stop();
    const span = Math.max(1, ms ?? scaledMs(1200, root));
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

  /** Hold the light at `k` (0..1): for the preview's stills. */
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
