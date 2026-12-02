/**
 * The Tension Clock's heat as light (docs/TENSION_CLOCK.md "The heat is
 * light", docs/adr/0023-tension-heat-light.md). Pure: no `game`, no DOM, no
 * WebGL. This is the shader the HUD's heat layer runs (`heat-host.mjs`), the
 * uniforms it writes, and what each stretch should show for a view, so the
 * check tool and the preview hold exactly what ships.
 *
 * A seated die lights its own stretch, as a black body: white only at the lip
 * by its Socket, a hot step, the saturated body, then cooling to near black
 * at the far end, so the hub and the hand stand on dark metal. An Hourly plate
 * is swept and machined (dial.mjs: the slant, HEAT_GROOVES, HEAT_LIP), with the
 * cut's 25° grain tempered into the cooler metal; on the Hourly face a seated
 * die also lights the ground round its Socket.
 *
 * At rest it is calm: the heat drifts, two slow turns a loop, a few hundredths
 * of the ramp either way, with no filaments and no embers. The loud motion
 * belongs to moments, and arrives as the stir (`uStir`,
 * HEAT_STIR), stated per stretch: a pour or a drain stirs its own plate and it settles after;
 * one step from the Clearing it simmers and throbs; full, it burns.
 *
 * The layer is drawn in the dial's own SVG units (the box is ±box), into a
 * canvas the dial seats in a <foreignObject> under its ticks, Sockets and
 * hand, so everything structural is still the SVG's and stays crisp.
 */

import { SOCKETS } from "./const.mjs";
import { FACE_START } from "./model.mjs";
import { litStretches, heatNear, HEAT_RAMP, HEAT_REACH, HEAT_DEEP, HEAT_FAR, HEAT_GROOVES, HEAT_GROOVE, HEAT_LIP } from "./dial.mjs";

export { HEAT_RAMP, HEAT_REACH };

/** What the frame budget takes away first: the motion's full rate, the flow, then resolution. */
export const SHED_ORDER = Object.freeze(["fullRate", "flow", "resolution"]);

/** The idle loop, seconds. Every rate in the shader is a whole number of turns of it. */
export const HEAT_LOOP = 64;
/** Frames per second while the heat only flows (it is slow), and while a pour runs. */
export const HEAT_FPS = Object.freeze({ idle: 30, shed: 15, pour: 60 });
/** Device-pixel ratio cap: full, and once `resolution` is shed. */
export const HEAT_DPR = Object.freeze({ max: 2, shed: 1 });
/** After the dial changes, keep drawing this long so the heat's tone glide is followed (ms). */
export const HEAT_FOLLOW = 900;
/**
 * The stir, 0..1: how much of the loud motion shows (the fast flow, the
 * filaments, the sparks, a hotter plate). A clock at rest has none; one step
 * from the Clearing it simmers; full, it burns. A pour or a drain stirs the
 * one plate it runs on (the others keep their rung's), and that plate settles
 * over `settle` ms once it lands.
 */
export const HEAT_STIR = Object.freeze({ rest: 0, near: 0.4, full: 0.85, pour: 1, settle: 2600 });
/**
 * The flow, as [whole turns a loop, travel, how far it moves the ramp]: the
 * drift a resting clock keeps, and the run the stir adds.
 */
export const HEAT_FLOW = Object.freeze({ drift: [2, 1.2, 0.16], run: [5, 2.2, 0.42] });
/**
 * How far the heat burns out along the ramp, as the exponent it is bent by: a
 * cool clock's, a full one's, and how much a stirred plate adds. Bent, never
 * scaled, so the far end of the ramp (the hub side) is near black at every rung.
 */
export const HEAT_BURN = Object.freeze({ cool: 0.95, hot: 1.3, stir: 0.3 });
/** An ember: its core's radius in dial units, the device px it never goes under, and its warm halo as a multiple of the core. */
export const HEAT_EMBER = Object.freeze({ core: 0.8, px: 1.25, halo: 2.4 });

export const HEAT_UNIFORMS = Object.freeze([
  "uRes", "uBox", "uRing", "uFace", "uGap", "uSlant", "uNear", "uReach", "uFill", "uOwn", "uHeat", "uPhase",
  "uTone", "uHot", "uWhite", "uInk", "uBed", "uFlow", "uThrob", "uStir"
]);

const F = (n) => (Number.isInteger(n) ? n.toFixed(1) : String(n));

export const HEAT_VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const GROOVES_GLSL = HEAT_GROOVES.map((g) =>
  `  gv = max(gv, grooveAt(r, localS, aa, mix(uRing.x, uRing.y, ${F(g.f)}), ${F(g.a0)}, ${F(g.a1)}));`).join("\n");

export const HEAT_FRAG = `#version 300 es
precision highp float;
out vec4 o;

uniform vec2 uRes;      // backing store, device px
uniform float uBox;     // half the dial's box, in dial units
uniform vec4 uRing;     // the lit band's inner and outer radius, the Sockets' radius, half a pocket
uniform float uFace;    // 0 the Hourly face, 1 the Daily face
uniform float uGap;     // the cut between two stretches, dial units
uniform float uSlant;   // the plates' sweep, degrees: the cuts lean this far at the rim, and back at the hub
uniform float uNear;    // how far past the well the light starts (dial.mjs heatNear)
uniform float uReach;   // how far a Socket's light reaches past its well, dial units
uniform float uFill[6]; // how much of each stretch is lit, 0..1, out from its Socket
uniform float uOwn[6];  // 1 where the dial left the stretch's body clear for this layer (Hourly: lit, pouring, draining)
uniform float uHeat;    // the clock's fill, 0..1
uniform float uPhase;   // 0..1 of the idle loop
uniform vec3 uTone;     // the plate's saturated body (the dial's --gltn-heat, as it glides)
uniform vec3 uHot;      // the step above it (--gltn-heat-hot)
uniform vec3 uWhite;    // the lip by the die (--gltn-heat-white)
uniform vec3 uInk;
uniform vec3 uBed;      // an unlit stretch's body, under a pour that has not reached it
uniform float uFlow;    // 1 while the heat may flow (shed: 0, held still)
uniform float uThrob;   // 1 one step from the Clearing: the heat throbs
uniform float uStir[6]; // per stretch, 0 at rest .. 1 in its pour: the loud motion (HEAT_STIR)

const float TAU = 6.2831853;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { v += a * noise(p); p = p * 2.07 + 5.3; a *= 0.5; }
  return v;
}
// Heat flowing outward (+s) from the Socket, k whole cycles a loop: two samples
// half a cycle apart, crossfaded, so the loop closes without a step.
float flowAt(vec2 q, float k, float travel) {
  float ph = uPhase * k;
  float a = fract(ph), b = fract(ph + 0.5);
  float w = abs(2.0 * a - 1.0);
  float na = fbm(q - vec2(a * travel, 0.0));
  float nb = fbm(q - vec2(b * travel, 0.0) + vec2(17.3, 4.1));
  return mix(na, nb, w);
}
float seg(float a, float b, float t) { return clamp((t - a) / (b - a), 0.0, 1.0); }
// the black body: white at the lip, the hot step, the body, a deep ember, near black (straight runs, as the SVG plate's stops)
vec3 ramp(float t) {
  vec3 deep = mix(uTone, uInk, ${F(HEAT_DEEP)});
  vec3 far = mix(deep, uInk, ${F(HEAT_FAR)});
  vec3 c = mix(uWhite, uHot, seg(${F(HEAT_RAMP.white)}, ${F(HEAT_RAMP.hot)}, t));
  c = mix(c, uTone, seg(${F(HEAT_RAMP.hot)}, ${F(HEAT_RAMP.tone)}, t));
  c = mix(c, deep, seg(${F(HEAT_RAMP.tone)}, ${F(HEAT_RAMP.deep)}, t));
  c = mix(c, far, seg(${F(HEAT_RAMP.deep)}, ${F(HEAT_RAMP.far)}, t));
  return c;
}
float fillOf(int k) { float f = 0.0; for (int i = 0; i < 6; i++) if (i == k) f = uFill[i]; return f; }
float ownOf(int k) { float f = 0.0; for (int i = 0; i < 6; i++) if (i == k) f = uOwn[i]; return f; }
float stirOf(int k) { float f = 0.0; for (int i = 0; i < 6; i++) if (i == k) f = uStir[i]; return f; }
vec2 pol(float r, float deg) { return r * vec2(sin(radians(deg)), cos(radians(deg))); }
// a machined groove: an arc at radius rg from a0 to a1 degrees of the plate's swept centre line
float grooveAt(float r, float a, float aa, float rg, float a0, float a1) {
  return (1.0 - smoothstep(${F(HEAT_GROOVE.half)} - aa * 0.5, ${F(HEAT_GROOVE.half)} + aa * 0.5, abs(r - rg)))
    * smoothstep(-aa, aa, rg * radians(a - a0)) * smoothstep(-aa, aa, rg * radians(a1 - a));
}

void main() {
  float u = 2.0 * uBox / uRes.x;                       // dial units per device px
  vec2 p = vec2(gl_FragCoord.x * u - uBox, uBox - gl_FragCoord.y * u);
  float r = length(p);
  float ang = degrees(atan(p.x, -p.y));                // compass, noon up, clockwise
  float rel = mod(ang - ${F(FACE_START - 30)}, 360.0);
  // the sweep: a plate's cuts lean +slant at the rim and -slant at the hub, so its centre line turns with the radius
  float bandT = (r - uRing.x) / (uRing.y - uRing.x);
  float sweep = uSlant * (2.0 * clamp(bandT, 0.0, 1.0) - 1.0);
  float relS = mod(rel - sweep, 360.0);
  int k = int(min(floor(relS / 60.0), 5.0));
  float localS = relS - float(k) * 60.0 - 30.0;        // degrees from the stretch's swept centre line
  float local = localS + sweep;                        // degrees from its true centre
  float f = fillOf(k), own = ownOf(k), stir = stirOf(k);
  if (f <= 0.001 && own < 0.5) { o = vec4(0.0); return; }

  float ca = radians(${F(FACE_START)} + 60.0 * float(k));
  vec2 sock = vec2(sin(ca), -cos(ca)) * uRing.z;
  // distance from the Socket's well (its square, turned with the stretch): the light starts at the die
  vec2 wq = abs(mat2(cos(ca), sin(ca), -sin(ca), cos(ca)) * (p - sock)) - vec2(uRing.w);
  float dW = max(length(max(wq, 0.0)) + min(max(wq.x, wq.y), 0.0), 0.0);
  // the light itself is measured round the Socket's centre, as the SVG plate's gradient is, so the white
  // stays a touch at the lip instead of a band along the well's whole side
  float dC = max(length(p - sock) - uRing.w, 0.0);
  float aa = u;                                        // one device px of antialiasing

  // the stretch as the dial cuts it (dial.mjs sector): between the two arcs, a straight cut each side, half the gap off the swept edge
  vec2 pl = pol(r, local);
  float go = degrees(asin(min(1.0, uGap * 0.5 / uRing.y))), gi = degrees(asin(min(1.0, uGap * 0.5 / uRing.x)));
  vec2 b0 = pol(uRing.x, -30.0 + gi - uSlant), d0 = normalize(pol(uRing.y, -30.0 + go + uSlant) - b0);
  vec2 b1 = pol(uRing.x, 30.0 - gi - uSlant), d1 = normalize(pol(uRing.y, 30.0 - go + uSlant) - b1);
  float e0 = d0.y * (pl.x - b0.x) - d0.x * (pl.y - b0.y);
  float e1 = d1.x * (pl.y - b1.y) - d1.y * (pl.x - b1.x);
  float inBand = smoothstep(-aa, aa, r - uRing.x) * smoothstep(-aa, aa, uRing.y - r);
  float shape = inBand * smoothstep(-aa, aa, min(e0, e1));
  // the pour: lit out from the Socket to 30 * fill degrees either side, a molten front leading it
  float front = r * radians(30.0 * f + 0.5 - abs(localS));
  float cov = f > 0.001 ? shape * smoothstep(-aa, aa, front) : 0.0;
  float bed = shape * own * (1.0 - uFace);
  float lit = f * smoothstep(-aa, aa, front);          // the light's reach across the stretch, without its shape

  // --- the plate: a black body, white at the die's lip, near black at the far end ---
  // a fuller clock burns further out, a stirred one further still, but the far end stays the far end:
  // the ramp is bent, never scaled, so the hub side is near black at every rung
  float t = pow(clamp((dC - uNear) / uReach, 0.0, 1.0), mix(${F(HEAT_BURN.cool)}, ${F(HEAT_BURN.hot)}, uHeat) * (1.0 + ${F(HEAT_BURN.stir)} * stir));
  // the heat drifts out of the die, slowly (HEAT_FLOW.drift); the stir adds a faster run over it
  vec2 q = vec2(dC * mix(0.11, 0.075, uFace), local * mix(0.075, 0.055, uFace) * (r / 40.0));
  float drift = mix(0.5, flowAt(q, ${F(HEAT_FLOW.drift[0])}, ${F(HEAT_FLOW.drift[1])}), uFlow);
  float run = mix(0.5, flowAt(q * 1.3 + 7.7, ${F(HEAT_FLOW.run[0])}, ${F(HEAT_FLOW.run[1])}), uFlow);
  // filaments: long soft streaks drawn out of the die along the flow (never a cell pattern across the grain)
  vec2 qf = vec2(dC * mix(0.045, 0.032, uFace), local * mix(0.2, 0.15, uFace) * (r / 40.0)) + 3.1;
  float fil = 1.0 - abs(2.0 * mix(0.5, flowAt(qf, ${F(HEAT_FLOW.run[0] + 1)}, 1.2), uFlow) - 1.0);
  fil = smoothstep(0.8, 1.0, fil) * stir;                // the ridge alone: the noise sits near its middle, so anything softer tints the whole plate
  float push = (0.5 - drift) * ${F(HEAT_FLOW.drift[2])} + (0.5 - run) * ${F(HEAT_FLOW.run[2])} * stir;
  float tt = clamp(t + push * mix(1.0, 0.7, uFace) * (1.0 - t * 0.4), 0.0, 1.0);
  vec3 col = ramp(tt);
  col = mix(col, uHot, fil * smoothstep(0.9, 0.2, tt) * 0.5);
  // the cut's own angle, tempered into the cooler metal: hairlines at 25°
  vec2 h = mat2(cos(radians(25.0)), -sin(radians(25.0)), sin(radians(25.0)), cos(radians(25.0))) * p;
  float dl = abs(fract(h.x / 3.5 + 0.5) - 0.5) * 3.5;
  float line = 1.0 - smoothstep(aa * 0.5, aa * 1.5, dl);
  // (a stirred plate is molten: its grain goes with its machining)
  col *= 1.0 - 0.14 * line * smoothstep(${F(HEAT_RAMP.hot)}, ${F(HEAT_RAMP.tone)}, tt) * (1.0 - 0.85 * stir);
  // the machining: grooves on the Hourly plate, gone where the metal is hot
  float gv = 0.0;
${GROOVES_GLSL}
  col *= 1.0 - ${F(HEAT_GROOVE.dark)} * gv * (1.0 - uFace) * seg(${F(HEAT_GROOVE.from)}, ${F(HEAT_GROOVE.to)}, tt)
    * (1.0 - ${F(HEAT_GROOVE.melt[2])} * smoothstep(${F(HEAT_GROOVE.melt[0])}, ${F(HEAT_GROOVE.melt[1])}, uHeat)) * (1.0 - 0.6 * stir);
  // the throb, one step from the Clearing: a heartbeat, 32 a loop, in the hot metal only
  float beat = fract(uPhase * 32.0);
  float throb = uThrob * (pow(max(0.0, 1.0 - beat * 5.0), 2.0) + 0.6 * pow(max(0.0, 1.0 - abs(beat - 0.26) * 6.0), 2.0));
  col = mix(col, uHot, throb * 0.45 * smoothstep(0.8, 0.1, tt));
  // the plate's edges: a shade on the hub side, a bevel on the cuts
  float dIn = r - uRing.x, dSide = min(e0, e1);
  col *= 1.0 - 0.5 * (1.0 - smoothstep(0.0, 3.0, dIn));
  col *= 1.0 - 0.25 * (1.0 - smoothstep(0.0, 1.6, dSide));
  // the white lip on the Hourly plate's Socket edge
  float lipR = abs(r - (uRing.y - ${F(HEAT_LIP.inset)}));
  float lip = (1.0 - smoothstep(${F(HEAT_LIP.half)} - aa * 0.5, ${F(HEAT_LIP.half)} + aa * 0.5, lipR))
    * smoothstep(-aa, aa, r * radians(${F(HEAT_LIP.span)} - abs(localS))) * (1.0 - uFace);
  col = mix(col, uWhite, lip * 0.9);
  // the pour's front runs white-hot
  float lead = (1.0 - smoothstep(0.0, 3.5, front)) * step(f, 0.999) * step(0.001, f);
  col = mix(col, uWhite, lead * 0.9);

  // embers carried out of the die by the run: a white core in a warm halo; a resting clock has none
  float cellsS = mix(14.0, 22.0, uFace);
  float axS = (local + 30.0) / 60.0 * cellsS, laneS = floor(axS);
  float rndS = hash(vec2(laneS, float(k) * 5.0 + uFace));
  float kS = 1.0 + floor(rndS * 2.0);                  // whole cycles a loop, so the loop closes
  float band = clamp(bandT, 0.0, 1.0);
  float away = mix(1.0 - band, band, uFace);           // 0 on the die's side of the band
  float sy = away - uPhase * kS * 6.0 - rndS;
  // the cell index wraps by the cells a loop crosses, so the seed is the same either side of the seam
  float cellS = hash(vec2(laneS, mod(floor(sy), kS * 6.0) + float(k)));
  float liveS = step(0.84 - 0.2 * uHeat, cellS) * uFlow * smoothstep(0.45, 0.8, stir);
  // each drifts off its lane's centre line, so they never march in rows
  vec2 cp = vec2((fract(axS) - 0.5 - (fract(cellS * 7.3) - 0.5) * 0.5) * (60.0 / cellsS) * radians(1.0) * r, (fract(sy) - 0.5) * (uRing.y - uRing.x));
  // sized in device px (never under ${F(HEAT_EMBER.px)} of them across the core), so one holds on an ordinary display
  float rc = max(${F(HEAT_EMBER.core)}, ${F(HEAT_EMBER.px)} * u) * mix(0.75, 1.25, fract(cellS * 3.7));
  float d2 = dot(cp, cp) / (rc * rc);
  // they kindle off the hot metal and burn out before the far end
  float lifeS = liveS * smoothstep(0.08, 0.3, away) * smoothstep(1.0, 0.7, away);
  col = mix(col, uHot, exp(-d2 / ${F(Math.round(HEAT_EMBER.halo * HEAT_EMBER.halo * 100) / 100)}) * 0.75 * lifeS);
  col = mix(col, uWhite, exp(-d2) * lifeS);

  // --- off the plate: the Hourly face's ground between the plate and the dice is lit by both ---
  float sa = 0.0;
  float side = smoothstep(-2.0, 1.0, min(e0, e1));      // only beside a lit stretch, never across a cut
  if (uFace < 0.5) {
    float beyond = r - uRing.y;
    float g = exp(-max(beyond, 0.0) / 6.0) * smoothstep(-0.5, 1.5, beyond) * 0.5 + exp(-dW / 4.5) * 0.75 * step(uRing.y + 1.0, r);
    sa = g * lit * side * mix(0.5, 1.0, uHeat) * (1.0 + 0.35 * stir + throb * 0.5);
  }
  vec3 spill = uTone * sa;

  vec3 c = col * cov + uBed * bed * (1.0 - cov);
  float a = cov + bed * (1.0 - cov);
  c += spill * (1.0 - a);
  a += clamp(sa, 0.0, 1.0) * (1.0 - a);
  o = vec4(c, clamp(a, 0.0, 1.0));
}`;

/**
 * What the heat layer is told of a dial geometry (`GEO` / `GEO_DISC`) and face:
 * the lit band's radii, the Sockets', half a pocket, the gap, the sweep (the
 * Hourly face's plates are swept; the Daily face's rim is not) and the reach.
 */
export function heatRing(geo, face) {
  const daily = face === "daily";
  return {
    ring: [daily ? geo.lip + geo.lipW / 2 + 1.5 : geo.s0, daily ? geo.edge - 0.5 : geo.s1, geo.sock, geo.pocket / 2],
    gap: geo.gap,
    slant: daily ? 0 : geo.slant ?? 0,
    near: heatNear(geo, face),
    reach: daily ? HEAT_REACH.daily : HEAT_REACH.hourly,
    box: geo.box
  };
}

/**
 * How much of each stretch should be lit for a view at rest: a lit stretch 1,
 * anything else 0. A stretch held for its pour starts at 0 (the pour raises
 * it); a drain leaves the lit ones where they are for the drain to lower.
 */
export function heatTargets(view, { pour = [] } = {}) {
  const lit = new Set(litStretches(view));
  return Array.from({ length: SOCKETS }, (_, k) => (lit.has(k) && !pour.includes(k) ? 1 : 0));
}

/** Which stretches' bodies the dial leaves clear for the layer: every lit one and every one held for its pour. */
export function heatOwned(view, { pour = [] } = {}) {
  const lit = new Set(litStretches(view));
  return Array.from({ length: SOCKETS }, (_, k) => (lit.has(k) || pour.includes(k) ? 1 : 0));
}

/**
 * The clock's fill, whether it throbs, how much it stirs at rest, and whether
 * it is held still: a clock locked by combat keeps its heat but stops flowing,
 * as it keeps its dice.
 */
export function heatLevel(view) {
  const n = Math.max(0, Math.min(SOCKETS, Number(view?.heat ?? 0)));
  const stir = n >= SOCKETS ? HEAT_STIR.full : n === SOCKETS - 1 ? HEAT_STIR.near : HEAT_STIR.rest;
  return { heat: n / SOCKETS, throb: n === SOCKETS - 1 ? 1 : 0, stir, still: !!view?.locked };
}

/**
 * The stir at a moment: the level's own, or a pour's while one runs and as it
 * settles (`since`: ms since the last pour or drain landed; null if none has).
 */
export function heatStir(level, { pouring = false, since = null } = {}) {
  const base = Number(level?.stir ?? 0);
  if (pouring) return Math.max(base, HEAT_STIR.pour);
  if (since == null || since >= HEAT_STIR.settle) return base;
  const x = 1 - Math.max(0, since) / HEAT_STIR.settle;
  return Math.max(base, HEAT_STIR.pour * x * x);
}

/**
 * A CSS easing as a function of 0..1, for the pour's tween (the heat layer
 * moves its fill on its own clock, so it cannot hand the easing to WAAPI).
 * Understands `cubic-bezier(...)` and `linear`; anything else is the suite's
 * in-out (`--gl-ease-inout`).
 */
export function easingFn(css) {
  if (/^\s*linear\s*$/.test(String(css ?? ""))) return (t) => t;
  const m = /cubic-bezier\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)/.exec(String(css ?? ""));
  const [x1, y1, x2, y2] = m ? m.slice(1).map(Number) : [0.4, 0, 0.2, 1];
  const bx = (t) => 3 * (1 - t) * (1 - t) * t * x1 + 3 * (1 - t) * t * t * x2 + t * t * t;
  const by = (t) => 3 * (1 - t) * (1 - t) * t * y1 + 3 * (1 - t) * t * t * y2 + t * t * t;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0, hi = 1, t = x;
    for (let i = 0; i < 24; i++) { t = (lo + hi) / 2; if (bx(t) < x) lo = t; else hi = t; }
    return by(t);
  };
}
