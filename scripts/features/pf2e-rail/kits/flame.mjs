/**
 * PF2e HUD — class kits, Panache on the rail: its moments, the card the
 * gauge lifts, and the fencer's light.
 *
 * At rest Panache is the gauge's readout (kits/panache.mjs). A moment plays
 * the gauge's parts from the stylesheet at the fractions kits/panache.mjs
 * states, written on the gauge as `--gph-p<step>` with the moment as
 * `data-pan`. A big moment also lifts a card off the gauge's top edge
 * (kits/view.mjs PANACHE_HERO, RULES 12): what the flame gives, or the
 * finisher it was spent on, at the rail's own type; it folds back into the
 * gauge, or is cut in two as Panache is spent.
 *
 * The one effect is a WebGL2 canvas over the gauge and the card's box, drawn
 * only during a moment from `flameFrame`: the glyph's flame inside the press
 * (clipped to it) and its smoke; the flourish, a blade's arc of light that
 * curls into the wick and lights it, with the wick's bloom; the lunge, the
 * flame drawn out along the rail to strike past the finisher's card (a star
 * and a ring on the point) or to fall short and drop its embers. At rest it
 * is clear.
 *
 * Only for its own character's Panache, never another player's change, and
 * never while Critical's cut-in is up. Degrading through `SHED_ORDER`: the
 * flame shed, the card still lifts with no light; the card shed (`hero`),
 * the gauge still plays; a motion tier of none swaps the states and plays
 * the sounds. The canvas is registered with `Surfaces` and claims motion
 * only while it draws. Hairlines are device pixels. Pure DOM and core: no
 * `game`.
 */
import { Surfaces } from "../../../core/gl-surfaces.mjs";
import { Budget } from "../../../core/budget.mjs";
import { INK_SIGNAL, cssVar, hexToRgbFloat } from "../../../core/theme.mjs";
import { FEATURE_ID, SHED_ORDER } from "../const.mjs";
import { HERO_KINDS, LUNGE_REACH, PANACHE_BEATS, flameFrame, grazeOf } from "./panache.mjs";
import { PANACHE_HERO } from "./view.mjs";

const MAX_DPR = 2;
/** The hero's box over the gauge, px: it breaks out of the rail upward, and
 *  only over the gauge's own column (the vitals), so neither the card nor
 *  its light ever covers the strikes beside it, or the turn bar on them. */
export const HERO_BOX = Object.freeze({ w: 286, h: 130, left: -12 });
/** Where a lunge strikes when no card says (the card shed, or a miss): px
 *  from the wick, right and up: the finisher's card's foot, under its dice. */
export const LUNGE_TIP = Object.freeze({ x: 212, y: 14 });
/** How far inside the finisher card's right end the point strikes, px, so
 *  the star stays in the column. */
const TIP_IN = 44;

const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

/* Device pixels from the canvas's corner, y up. Every light is cel-banded
   like the rail (a paper core, a body, a tone edge) with one soft tone halo;
   edges and hairlines are one device pixel of antialiasing. Sizes are CSS px
   times uDpr. Three things draw: the glyph's flame inside the press (clipped
   to it), the fencer's light (the flourish, the lunge) and its embers, and
   the two marks a moment leaves (the wick's bloom, the strike's glint). */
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
uniform vec4 uPress;   // the flame press: x0, y0, x1, y1
uniform vec2 uWick;    // the glyph's wick
uniform float uArc;    // the flourish's clock (-1 none)
uniform float uArcSize;
uniform float uBloom;
uniform float uLunge;  // the lunge's clock (-1 none)
uniform float uReach;
uniform float uRetract;
uniform float uDroop;
uniform float uGlint;
uniform vec2 uTip;     // where the lunge strikes
uniform vec3 uTone;
uniform vec3 uPaper;
uniform vec3 uInk;
out vec4 oColor;

const float CUT = 0.4663; // tan(25deg): the 115-degree cut, leaning right

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float h1(float i, float s) { return hash(vec2(i * 1.731 + s, s * 3.17 + 0.5)); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
vec4 over(vec4 top, vec4 under) { return top + under * (1.0 - top.a); }
vec2 bez(vec2 a, vec2 b, vec2 c, vec2 d, float t) { float u = 1.0 - t; return u * u * u * a + 3.0 * u * u * t * b + 3.0 * u * t * t * c + t * t * t * d; }
float easeOut(float x) { x = clamp(x, 0.0, 1.0); return 1.0 - pow(1.0 - x, 4.0); }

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

/* a blade of light along a cubic from s0 (its tail) to s1 (its head): the
   width runs from w0 at the tail to w1 at the head; a paper core, a tone
   body, a soft tone halo. */
vec4 blade(vec2 px, vec2 A, vec2 B, vec2 C, vec2 D, float s0, float s1, float w0, float w1, float alpha) {
  float d = uDpr;
  if (alpha <= 0.0 || s1 - s0 < 1e-3) return vec4(0.0);
  float best = 1e9, along = 0.0, rr = 1.0;
  vec2 prev = bez(A, B, C, D, s0);
  for (int i = 1; i <= 28; i++) {
    float a = float(i) / 28.0;
    vec2 P = bez(A, B, C, D, mix(s0, s1, a));
    vec2 pa = px - prev, ba = P - prev;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-4), 0.0, 1.0);
    float t = (float(i - 1) + h) / 28.0;
    float r = mix(w0, w1, t) * d;
    float dist = length(pa - ba * h) - r;
    if (dist < best) { best = dist; along = t; rr = r; }
    prev = P;
  }
  float body = 1.0 - smoothstep(-0.5 * d, 0.5 * d, best);
  float core = 1.0 - smoothstep(-0.5 * d, 0.5 * d, best + rr * 0.55);
  float halo = exp(-max(best, 0.0) / (7.0 * d)) * 0.42 * (0.35 + 0.65 * along);
  vec3 c = mix(uTone, uPaper, core);
  vec4 col = vec4(c * body, body);
  col = over(col, vec4(uTone * halo, halo));
  return col * alpha;
}

/* an ember: a small round mark, paper as it leaves, tone, then ink */
vec4 ember(vec2 px, vec2 P, float r, float life, float dull) {
  float d = uDpr;
  float a = (1.0 - smoothstep(r - 0.5 * d, r + 0.5 * d, length(px - P))) * pow(1.0 - life, 1.4);
  vec3 c = life < 0.25 && dull < 0.5 ? mix(uPaper, uTone, life * 4.0) : mix(uTone, uInk, smoothstep(0.4, 1.0, life) * 0.6 + dull * 0.3);
  return vec4(c * a, a);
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

  /* the flourish: a fencer's arc drawn over the press, out to the right and
     up and over, curling down into the wick; it folds into the wick once it
     arrives, and its embers rise and die after it */
  if (uArc >= 0.0) {
    float S = uArcSize * d;
    vec2 A = uWick + vec2(118.0, 6.0) * S, B = uWick + vec2(104.0, 96.0) * S, C = uWick + vec2(-70.0, 88.0) * S, D = uWick + vec2(0.0, 3.0) * d;
    float u = clamp(uArc, 0.0, 1.0);
    float s1 = u * u * (3.0 - 2.0 * u);
    float s0 = mix(max(0.0, s1 - 0.55), 1.0, smoothstep(1.0, 1.55, uArc));
    float fade = 1.0 - smoothstep(1.35, 1.6, uArc);
    col = over(blade(px, A, B, C, D, s0, s1, 0.5, mix(1.8, 3.0, uArcSize), fade * (0.6 + 0.4 * uArcSize)), col);
    for (int i = 0; i < 18; i++) {
      float fi = float(i);
      float born = 0.06 + 0.92 * (fi + h1(fi, 1.0) * 0.6) / 18.0;
      float age = uArc - born;
      float life = age / (0.6 + 0.7 * h1(fi, 2.0));
      if (age < 0.0 || life >= 1.0) continue;
      float sb = born * born * (3.0 - 2.0 * born);
      vec2 P0 = bez(A, B, C, D, sb);
      vec2 v = vec2((h1(fi, 3.0) - 0.5) * 30.0, 10.0 + 26.0 * h1(fi, 4.0)) * S;
      vec2 P = P0 + v * age + vec2(sin(age * 7.0 + fi) * 2.0 * d, 0.0);
      col = over(ember(px, P, (0.9 + 0.9 * h1(fi, 5.0)) * d, life, 0.0), col);
    }
  }

  /* the wick taking: a tight ring and a breath of light, gone at once */
  if (uBloom >= 0.0 && uBloom < 1.0) {
    float e = 1.0 - pow(1.0 - uBloom, 3.0);
    vec2 q = (px - uWick - vec2(0.0, 5.0 * d)) / vec2(1.0, 0.8);
    float R = mix(3.0, 22.0, e) * d;
    float ring = (1.0 - smoothstep(0.5 * d, 1.4 * d, abs(length(q) - R))) * (1.0 - uBloom) * 0.85;
    float glow = exp(-dot(q, q) / (60.0 * d * d)) * (1.0 - uBloom) * 0.5;
    col = over(vec4(mix(uTone, uPaper, 0.35) * ring, ring), col);
    col = over(col, vec4(mix(uPaper, uTone, 0.5) * glow, glow));
  }

  /* the lunge: the flame drawn out of the press along the rail to the tip,
     thick at the hilt and keen at the point. A hit holds, then draws back
     into its tip; a miss stops short, sags and falls away in embers. */
  if (uLunge >= 0.0) {
    vec2 A = uWick + vec2(0.0, 4.0 * d);
    vec2 T = uTip - vec2(20.0, 30.0) * d * uDroop;
    vec2 B = A + vec2(14.0, 30.0) * d;
    vec2 C = vec2(mix(A.x, uTip.x, 0.2), uTip.y - 10.0 * d * uDroop);
    float s1 = uReach * easeOut(uLunge);
    float s0 = uRetract * s1;
    float a = (1.0 - smoothstep(0.65, 1.0, uRetract)) * (1.0 - 0.55 * uDroop);
    float shake = uDroop > 0.0 ? sin(uTime * 38.0) * 1.2 * d * uDroop : 0.0;
    col = over(blade(px + vec2(0.0, shake), A, B, C, T, s0, s1, 3.4, 1.3, a), col);
    vec2 head = bez(A, B, C, T, s1);
    float hd = length(px - head);
    float ha = (1.0 - smoothstep(2.0 * d, 3.2 * d, hd)) * a * (1.0 - uDroop);
    col = over(vec4(uPaper * ha, ha), col);
    /* embers: a hit throws them forward off the point; a miss lets them fall */
    float spray = uReach >= 1.0 ? 1.0 : 0.0;
    for (int i = 0; i < 22; i++) {
      float fi = float(i);
      float born = spray > 0.5 ? 1.0 : 0.75 + 0.9 * h1(fi, 6.0);
      float age = uLunge - born;
      float life = age / (spray > 0.5 ? 1.6 + 1.8 * h1(fi, 7.0) : 1.2 + 1.2 * h1(fi, 7.0));
      if (age < 0.0 || life >= 1.0) continue;
      vec2 P0 = spray > 0.5 ? uTip : bez(A, B, C, T, uReach * (0.6 + 0.4 * h1(fi, 8.0)));
      float ang = spray > 0.5 ? mix(-1.25, 1.25, h1(fi, 9.0)) + (h1(fi, 10.0) < 0.2 ? 3.14159 : 0.0) : -1.57 + (h1(fi, 9.0) - 0.4) * 1.2;
      float sp = spray > 0.5 ? 14.0 + 46.0 * h1(fi, 11.0) : 3.0 + 6.0 * h1(fi, 11.0);
      vec2 v = vec2(cos(ang), sin(ang)) * sp * d;
      float g = spray > 0.5 ? 3.0 : 9.0;
      vec2 P = P0 + v * (1.0 - exp(-age * 1.6)) * 1.6 - vec2(0.0, g * d * age * age);
      col = over(ember(px, P, (0.7 + 0.8 * h1(fi, 12.0)) * d, life, 1.0 - spray), col);
    }
  }

  /* the strike: a four-point star on the tip and one ring, a fifth of the
     beat; paper, with the ring in the tone */
  if (uGlint >= 0.0 && uGlint < 1.0) {
    float e = 1.0 - pow(1.0 - uGlint, 3.0);
    vec2 q = px - uTip;
    float L = mix(10.0, 42.0, e) * d, Lv = L * 0.46;
    float w = mix(1.6, 0.7, e) * d;
    float rh = (1.0 - smoothstep(0.0, w, abs(q.y))) * max(0.0, 1.0 - abs(q.x) / L);
    float rv = (1.0 - smoothstep(0.0, w, abs(q.x))) * max(0.0, 1.0 - abs(q.y) / Lv);
    float core = 1.0 - smoothstep(mix(4.0, 0.5, e) * d, mix(4.0, 0.5, e) * d + d, length(q));
    float sa = clamp(max(max(rh, rv), core), 0.0, 1.0) * pow(1.0 - uGlint, 1.3);
    float R = mix(5.0, 32.0, e) * d;
    float ring = (1.0 - smoothstep(0.5 * d, 1.4 * d, abs(length(q / vec2(1.0, 0.7)) - R))) * (1.0 - uGlint) * 0.8;
    col = over(vec4(uPaper * sa, sa), col);
    col = over(col, vec4(mix(uTone, uPaper, 0.3) * ring, ring));
  }
  oColor = col;
}`;

/** Every uniform the flame declares; `draw` and `place` write each one. */
export const FLAME_UNIFORMS = Object.freeze(["uDpr", "uTime", "uLit", "uTall", "uPush", "uFlare", "uCut", "uSmoke", "uPress", "uWick", "uArc", "uArcSize", "uBloom", "uLunge", "uReach", "uRetract", "uDroop", "uGlint", "uTip", "uTone", "uPaper", "uInk"]);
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
  play(root, kind, { kit = null, was = null, t = (k) => k, cause = null } = {}) {
    if (!this.allowed(root, kind)) return null;
    const bar = gaugeOf(root), b = PANACHE_BEATS[kind], ms = tokenMs(bar, b.length, b.fallback);
    this.stop();
    /* a miss that still deals half Precise Strike leaves its dim ½ (no card) */
    const graze = kind === "lost" ? grazeOf(was, cause) : null;
    const p = { kind, ms, bar, t0: performance.now(), gl: false, hero: false, graze: false, from: was?.brief ? "brief" : "full" };
    this.playing = p;
    /* the hero: the gauge's parts at size, over the gauge */
    if ((HERO_KINDS.includes(kind) || graze) && this.ladder.allows("hero")) {
      this.hero ??= Object.assign(document.createElement("div"), { className: "gph-panhost" });
      this.hero.innerHTML = PANACHE_HERO(kind, kit, t, { was, graze });
      p.graze = !!graze;
      root.append(this.hero);
      const g = bar.getBoundingClientRect(), r = root.getBoundingClientRect(), z = root.offsetWidth ? r.width / root.offsetWidth : 1;
      this.hero.style.left = `${Math.round((g.left - r.left) / z + HERO_BOX.left)}px`;
      this.hero.style.top = `${Math.round((g.top - r.top) / z - HERO_BOX.h - 4)}px`;
      this.dress(this.hero, p);
      p.hero = true;
    }
    p.gl = this.ladder.allows("flame") && this.place(root, bar);
    if (p.graze) this.aimGraze(root, bar);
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
    /* the card is placed at rest (its keyframes transform it), from the
       layout, which no transform moves; the canvas and the card's host share
       their corner. The lunge runs along the card's foot and strikes under
       its dice, inside the gauge's column, so the line writes the card. */
    const hero = this.playing?.hero ? this.hero : null;
    const card = hero && offsetIn(hero.querySelector(".gph-pcard.is-finisher"), hero);
    const tip = card ? [(card.x + card.w - TIP_IN) * dpr, H - (card.y + card.h - 1) * dpr] : [wick[0] + LUNGE_TIP.x * dpr, wick[1] + LUNGE_TIP.y * dpr];
    this.geom = { wick, tip };
    const gl = this.gl, u = this.u;
    gl.viewport(0, 0, W, H);
    gl.uniform1f(u.uDpr, dpr);
    gl.uniform4f(u.uPress, X(pr.left), Y(pr.bottom), X(pr.right), Y(pr.top));
    gl.uniform2f(u.uWick, ...wick);
    gl.uniform2f(u.uTip, ...tip);
    gl.uniform3fv(u.uTone, rgb(bar, "--gph-kt", INK_SIGNAL.ember));
    gl.uniform3fv(u.uPaper, rgb(bar, "--gl-is-paper", INK_SIGNAL.paper));
    gl.uniform3fv(u.uInk, rgb(bar, "--gl-is-ink-0", INK_SIGNAL.ink0));
    return true;
  }

  /** Stand the miss's ½ where the lunge falls short: the shader's own path
   *  (A wick, B, C, T the tip) at its reach, in the host's px. Without the
   *  flame's geometry it keeps its place in the stylesheet. */
  aimGraze(root, bar) {
    const el = this.hero?.querySelector(".gph-pc-graze");
    if (!el) return;
    let at = null;
    if (this.geom && this.playing?.gl && this.canvas) {
      const dpr = this.canvas.width / (parseFloat(this.canvas.style.width) || HERO_BOX.w), H = this.canvas.height;
      const [wx, wy] = this.geom.wick, [tx, ty] = this.geom.tip;
      const A = [wx, wy + 4 * dpr], B = [A[0] + 14 * dpr, A[1] + 30 * dpr], C = [A[0] + (tx - A[0]) * 0.2, ty], T = [tx, ty];
      const s = LUNGE_REACH.lost, u = 1 - s;
      const P = [0, 1].map((i) => u * u * u * A[i] + 3 * u * u * s * B[i] + 3 * u * s * s * C[i] + s * s * s * T[i]);
      at = [P[0] / dpr, (H - P[1]) / dpr];
    }
    if (at) { el.style.left = `${Math.round(at[0] + 6)}px`; el.style.top = `${Math.round(at[1] - 26)}px`; }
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
    gl.uniform1f(u.uTime, seconds);
    gl.uniform1f(u.uLit, f.lit);
    gl.uniform1f(u.uTall, f.tall);
    gl.uniform1f(u.uPush, f.push);
    gl.uniform1f(u.uFlare, f.flare);
    gl.uniform1f(u.uCut, f.cut);
    gl.uniform1f(u.uSmoke, f.smoke);
    gl.uniform1f(u.uArc, f.arc);
    gl.uniform1f(u.uArcSize, f.arcSize);
    gl.uniform1f(u.uBloom, f.bloom);
    gl.uniform1f(u.uLunge, f.lunge);
    gl.uniform1f(u.uReach, f.reach);
    gl.uniform1f(u.uRetract, f.retract);
    gl.uniform1f(u.uDroop, f.droop);
    gl.uniform1f(u.uGlint, f.glint);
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
