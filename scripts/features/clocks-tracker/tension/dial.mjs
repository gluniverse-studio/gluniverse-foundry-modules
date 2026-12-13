/**
 * The Tension Clock's dial, as SVG markup from a view model (model.mjs
 * `viewFor`). Pure: no `game`, no DOM, so a preview page and the check tool
 * draw exactly what the HUD draws.
 *
 * Six segments round a hub, each with a Socket on the rim where its Tension
 * Die seats. Compass degrees, noon at the top, clockwise; segment 0 (Dawn on
 * the Daily face, the first stretch on the Hourly face) is centred at 270°
 * (`FACE_START`), so noon falls between Morning and Afternoon.
 * The Daily face keeps each Watch's Light on its segment and carries the heat
 * on the rim: every seated die's stretch of the rim is lit, the Sockets cut
 * into it, so the clock filling reads round the edge as surely as the Hourly
 * face's passed segments read round the middle. The sixth is ominous: hatched
 * until it is filled.
 *
 * The heat is light (heat.mjs, docs/adr/0023-tension-heat-light.md): a seated
 * die lights its stretch, white-hot at its Socket and cooling to an ember at
 * the far side. With WebGL the HUD draws that live into the slot the dial
 * leaves for it (`heat: "gl"`, a <foreignObject> under the ticks and the
 * Sockets) and the lit stretches are left clear; without it the dial draws the
 * same plate itself, held still (`heat: "svg"`).
 *
 * Two geometries, both from the approved drafts (shape A+): the dial in the bar
 * (`GEO`, 180 px across its rim) and the disc the HUD collapses to
 * (`GEO_DISC`: wider, on a moat plate, with a hub large enough to carry the
 * Watch's Light). A seated die is 28 px in both, which is the size the 3D
 * Tension Dice are told (`dialLayout`).
 *
 * Every class is `gltn-`; colour comes from styles/clocks-tracker-tension.css.
 */

import { SOCKETS } from "./const.mjs";
import { segmentAngle, FACE_START } from "./model.mjs";
import { SEAL, faceGlyph } from "./dice/faces.mjs";

/** The dial's geometry (px in the SVG's own units; the box is ±BOX). */
export const GEO = Object.freeze({
  hub: 11, s0: 16, s1: 44, lip: 48, lipW: 3, sock: 67.5, pocket: 32, die: 28,
  edge: 90, mark: 16, gap: 2.75, slant: 3.5, box: 98, disc: false
});
/** The collapsed HUD: the clock alone, as a disc. */
export const GEO_DISC = Object.freeze({
  hub: 28, s0: 32, s1: 57, lip: 60.5, lipW: 3, sock: 77.5, pocket: 32, die: 28,
  edge: 101, mark: 16, gap: 3, slant: 3.5, box: 107, disc: true
});

/**
 * The heat's ramp out of a Socket, as fractions of its reach, and that reach
 * in dial units per face, measured from the edge of the Socket's well. It is a
 * black body: white only at the lip nearest the die, a short hot step, the
 * saturated body, then cooling through a deep ember to near black at the far
 * end, so the hub and the hand stand on dark metal. heat.mjs's shader and this
 * file's SVG plate read the same numbers, so the fallback is the live plate
 * held still. The colours are the dial box's --gltn-heat-white, --gltn-heat-hot
 * and --gltn-heat (styles/clocks-tracker-tension.css, one set per rung); deep
 * is the body HEAT_DEEP into ink-0, far is deep HEAT_FAR further into it.
 */
export const HEAT_RAMP = Object.freeze({ white: 0.02, hot: 0.12, tone: 0.34, deep: 0.72, far: 1 });
export const HEAT_REACH = Object.freeze({ hourly: 30, daily: 23 });
export const HEAT_DEEP = 0.67;
export const HEAT_FAR = 0.45;

/**
 * The machined grooves of an Hourly plate: each at a fraction `f` of the band,
 * running between two angles (degrees from the plate's swept centre line). They
 * start at one swept edge and stop short of the other, each shorter than the
 * one inside it, so six plates read as a turbine and never as a bullseye; and
 * they fade where the plate is hot (`HEAT_GROOVE`: no groove below `from` of
 * the ramp, the whole groove past `to`), and as the whole clock heats (`melt`:
 * between those two fills they lose that share, so five lit plates keep only a
 * trace of machining; the SVG plate states the same per rung in the sheet).
 */
export const HEAT_GROOVES = Object.freeze([
  Object.freeze({ f: 0.25, a0: -18, a1: 27 }),
  Object.freeze({ f: 0.5, a0: -27, a1: 9 }),
  Object.freeze({ f: 0.75, a0: -27, a1: -9 })
]);
export const HEAT_GROOVE = Object.freeze({ half: 0.45, from: 0.2, to: 0.5, dark: 0.36, melt: Object.freeze([0.5, 0.85, 0.7]) });
/** The white lip on the Socket edge of a lit Hourly plate: inset from the rim, half its width, its half span in degrees. */
export const HEAT_LIP = Object.freeze({ inset: 0.9, half: 0.6, span: 26 });

/**
 * Where a Socket's light starts, in dial units past its well: on the Hourly
 * face the plate begins across a strip of ground from the well, and its edge
 * nearest the die is where it is white-hot; on the Daily face the well is cut
 * into the plate.
 */
export function heatNear(geo, face) {
  return face === "daily" ? 0 : Math.max(0, geo.sock - geo.pocket / 2 - geo.s1);
}

const D2R = Math.PI / 180;
const r2 = (n) => Math.round(n * 100) / 100;
/** A point at radius r, compass angle a. */
export const pt = (r, a) => [r2(r * Math.sin(a * D2R)), r2(-r * Math.cos(a * D2R))];
const P = (r, a) => pt(r, a).join(",");

function sector(r0, r1, a0, a1, gap = 0, slant = 0) {
  const gi = gap ? Math.asin(gap / 2 / r0) / D2R : 0;
  const go = gap ? Math.asin(gap / 2 / r1) / D2R : 0;
  return `M${P(r1, a0 + go + slant)}A${r1},${r1} 0 0 1 ${P(r1, a1 - go + slant)}L${P(r0, a1 - gi - slant)}A${r0},${r0} 0 0 0 ${P(r0, a0 + gi - slant)}Z`;
}
const arcCW = (r, a0, a1) => `M${P(r, a0)}A${r},${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${P(r, a1)}`;

/** The lit band's radii on a face: the Hourly face's segments, the Daily face's rim. */
function heatBand(G, daily) {
  return daily ? [G.lip + G.lipW / 2 + 1.5, G.edge - 0.5] : [G.s0, G.s1];
}

/** How far the sweep has turned a plate at the fraction f of its band (degrees): -slant at the hub, +slant at the rim. */
const sweepAt = (G, f) => (G.slant ?? 0) * (2 * f - 1);

/** A plate's grooves as one path (the Hourly face only), following its sweep. */
function groovePath(G, a) {
  let d = "";
  for (const g of HEAT_GROOVES) { const r = r2(G.s0 + (G.s1 - G.s0) * g.f), sw = sweepAt(G, g.f); d += arcCW(r, a + g.a0 + sw, a + g.a1 + sw); }
  return d;
}

/** Stretch k's light, as a gradient centred on its Socket (the SVG plate and its pour share it). */
function heatGradient(gid, k, G, daily) {
  // a circle from the Socket's centre stands in for the distance from its well: the ramp starts at the well's edge
  const [x, y] = pt(G.sock, segmentAngle(k)), near = G.pocket / 2 + heatNear(G, daily ? "daily" : "hourly"), reach = daily ? HEAT_REACH.daily : HEAT_REACH.hourly;
  const at = (t) => r2((near + t * reach) / (near + reach));
  return `<radialGradient id="${gid}" gradientUnits="userSpaceOnUse" cx="${x}" cy="${y}" r="${near + reach}">`
    + `<stop offset="${at(HEAT_RAMP.white)}" class="gltn-hs-white"/><stop offset="${at(HEAT_RAMP.hot)}" class="gltn-hs-hot"/>`
    + `<stop offset="${at(HEAT_RAMP.tone)}" class="gltn-hs-tone"/><stop offset="${at(HEAT_RAMP.deep)}" class="gltn-hs-ember"/>`
    + `<stop offset="${at(HEAT_RAMP.far)}" class="gltn-hs-far"/></radialGradient>`;
}

/** Where stretch k's grooves show: nowhere on the hot metal by the die, wholly on the cooled metal. */
function grooveGradient(gid, k, G) {
  const [x, y] = pt(G.sock, segmentAngle(k)), near = G.pocket / 2 + heatNear(G, "hourly"), reach = HEAT_REACH.hourly;
  const at = (t) => r2((near + t * reach) / (near + reach));
  return `<radialGradient id="${gid}" gradientUnits="userSpaceOnUse" cx="${x}" cy="${y}" r="${near + reach}">`
    + `<stop offset="${at(HEAT_GROOVE.from)}" class="gltn-hs-groove" stop-opacity="0"/><stop offset="${at(HEAT_GROOVE.to)}" class="gltn-hs-groove"/></radialGradient>`;
}

/**
 * The SVG plate over stretch k (`heat: "svg"`): the light, the cut's grain
 * tempered into it and a shade on the hub side; on the Hourly face the plate is
 * swept, with its machined grooves and the white lip on its Socket edge.
 */
function heatPlate(id, k, G, daily) {
  const a = segmentAngle(k), a0 = a - 30, a1 = a + 30, [r0, r1] = heatBand(G, daily), sl = daily ? 0 : G.slant ?? 0;
  const d = sector(r0, r1, a0, a1, G.gap, sl);
  let s = `<g class="gltn-heat" data-heat="${k}"><path d="${d}" fill="url(#${id}g${k})"/><path d="${d}" fill="url(#${id}t)" class="gltn-heat-grain"/>`;
  if (!daily) {
    s += `<path d="${groovePath(G, a)}" class="gltn-heat-groove" stroke="url(#${id}v${k})"/>`
      + `<path d="${arcCW(r0 + 1, a0 + 1 - sl, a1 - 1 - sl)}" class="gltn-heat-shade"/>`
      + `<path d="${arcCW(r1 - HEAT_LIP.inset, a - HEAT_LIP.span + sl, a + HEAT_LIP.span + sl)}" class="gltn-heat-key"/>`;
  }
  return s + `</g>`;
}

/** A Watch's Light as a mark: a sun, a half sun on the horizon, a crescent. */
export function lightMark(light, s) {
  const w = Math.max(1.3, s * 0.1);
  if (light === "daylight") {
    let rays = "";
    for (let i = 0; i < 8; i++) { const a = i * 45; rays += `M${P(s * 0.4, a)}L${P(s * 0.52, a)}`; }
    return `<circle r="${r2(s * 0.25)}" fill="currentColor"/><path d="${rays}" stroke="currentColor" stroke-width="${r2(w)}" fill="none"/>`;
  }
  if (light === "twilight") {
    const y = s * 0.1, r = s * 0.3;
    return `<path d="M${r2(-r)},${r2(y)}A${r2(r)},${r2(r)} 0 0 1 ${r2(r)},${r2(y)}Z" fill="currentColor"/>`
      + `<path d="M${r2(-s * 0.5)},${r2(y)}H${r2(s * 0.5)}M${r2(-s * 0.26)},${r2(y + s * 0.24)}H${r2(s * 0.26)}" stroke="currentColor" stroke-width="${r2(w)}" fill="none"/>`;
  }
  const t = [s * 0.12, -s * 0.4], b = [s * 0.12, s * 0.4];
  return `<path d="M${r2(t[0])},${r2(t[1])}A${r2(s * 0.42)},${r2(s * 0.42)} 0 1 0 ${r2(b[0])},${r2(b[1])}A${r2(s * 0.5)},${r2(s * 0.5)} 0 0 1 ${r2(t[0])},${r2(t[1])}Z" fill="currentColor"/>`;
}

/**
 * A 2D Tension Die: the dark block seen from above, with the 3D die's own
 * marks (dice/faces.mjs `faceGlyph`): cut pips for 2 to 6, and for the 1 the
 * hazard plate with its stroke. A face not known on this client wears the
 * seal (`SEAL`: no mark, a crosshatched shutter), as the 3D die does. A 1 at rest is never lit: its stroke is a dark red
 * and the HUD lights it only while a roll's call-out is up.
 */
export function dieGlyph(faceValue, size = GEO.die) {
  const h = size / 2, v = Number(faceValue), known = Number.isInteger(v) && v >= 1 && v <= 6;
  const g = faceGlyph(known ? v : SEAL, size);
  return `<rect x="${-h}" y="${-h}" width="${size}" height="${size}" rx="${r2(size * 0.14)}" class="gltn-die-body"/>`
    + `<rect x="${-h + 1.5}" y="${-h + 1.5}" width="${size - 3}" height="${size - 3}" rx="${r2(size * 0.1)}" class="gltn-die-rim"/>`
    + (g.paper ? `<path d="${g.paper}" fill-rule="evenodd" class="gltn-die-pips"/>` : "")
    + (g.seal ? `<path d="${g.seal}" fill-rule="evenodd" class="gltn-die-seal"/>
      <path d="${g.lattice}" class="gltn-die-lattice"/><path d="${g.band}" class="gltn-die-shutter"/>` : "")
    + (g.guards ? `<path d="${g.guards}" class="gltn-die-guards"/>` : "")
    + (g.danger ? `<path d="${g.danger}" class="gltn-die-danger"/>` : "");
}

let uid = 0;

/** The bezel is outside the play surface. Fine divisions sit between
 *  the face's actual hour/minute indices. Leave a break at each joint. */
function bezel(G, daily, seated) {
  let ticks = "", rim = "", joints = "", inlay = "";
  const divisions = daily ? 96 : 120;
  for (let i = 0; i < divisions; i++) {
    if (i % (divisions / SOCKETS) === 0) continue;
    const a = FACE_START - 30 + i * 360 / divisions;
    const length = i % 4 === 0 ? 3.1 : 1.6;
    ticks += `M${P(G.edge + .7, a)}L${P(G.edge + length, a)}`;
  }
  for (let k = 0; k < SOCKETS; k++) {
    const a = segmentAngle(k);
    rim += arcCW(G.edge + 4, a - 28, a + 28);
    const joint = a - 30, r = G.edge + 2.5;
    joints += `M${P(r - 2.5, joint)}L${P(r, joint - 1.5)} ${P(r + 2.5, joint)} ${P(r, joint + 1.5)}Z`;
    if (seated[k]?.state === "seated") inlay += arcCW(G.edge + 3.5, a - 19, a + 19);
  }
  return `<circle r="${G.edge + 5}" class="gltn-case"/>
    <path d="${rim}" class="gltn-bezel"/><path d="${ticks}" class="gltn-knurl"/>
    <path d="${joints}" class="gltn-joints"/><path d="${inlay}" class="gltn-inlay"/>`;
}

/** Signal Iris's four broken chevrons mark the axle and the next empty well. */
const iris = `<path class="gltn-iris" d="M-4,-5L0,-9 4,-5 2.5,-3.5 0,-6 -2.5,-3.5Z
  M5,-4L9,0 5,4 3.5,2.5 6,0 3.5,-2.5Z M4,5L0,9 -4,5 -2.5,3.5 0,6 2.5,3.5Z
  M-5,4L-9,0 -5,-4 -3.5,-2.5 -6,0 -3.5,2.5Z"/><path class="gltn-axle" d="M0,-3L3,0 0,3 -3,0Z"/>`;

/**
 * The dial's markup.
 *   lights     the six Watches' Light keys
 *   plain      the day alone, without sockets or the sixth die warning
 *   drawsDice  a 3D renderer seats its own dice: the Sockets get no 2D glyphs
 *   geo        GEO (the bar's dial) or GEO_DISC (the collapsed HUD)
 *   hit        the Socket a die has just struck: it and its segment are drawn
 *              struck paper for the hitstop (-1: none)
 *   drained    a Clearing has lifted the dice out: the Sockets are drawn empty
 *              while the clock still shows its full heat
 *   pour       the stretches whose heat is pouring in (`pourSvg` draws it over
 *              the dial): drawn unlit until the pour lands
 *   drain      the heat is draining out of every lit stretch (a Clearing): all
 *              drawn unlit while `pourSvg` retracts it
 *   heat       "svg": the dial draws the lit plates itself, held still;
 *              "gl": it leaves them clear and seats a slot (`data-heatslot`)
 *              under its ticks and Sockets for the HUD's live heat layer
 */
export function dialSvg(view, { lights = [], plain = false, drawsDice = false, id = `gltn${++uid}`, geo = GEO, hit = -1, drained = false, pour = [], drain = false, heat = "svg" } = {}) {
  const pouring = (k) => (drain ? " is-draining" : pour.includes(k) ? " is-pouring" : "");
  // With no dice the six Watches can extend into the socket band.
  const G = plain ? { ...geo, s1: geo.edge - 20, lip: geo.edge - 15, mark: 23 } : geo;
  const B = G.box;
  const daily = view.face === "daily", gl = heat === "gl";
  // the stretches the SVG plate lights: every lit one, bar those whose heat is pouring or draining
  const plates = gl ? [] : litStretches(view).filter((k) => !drain && !pour.includes(k));
  let s = `<svg class="gltn-svg${gl ? " is-glheat" : ""}" viewBox="${-B} ${-B} ${B * 2} ${B * 2}" width="${B * 2}" height="${B * 2}" aria-hidden="true">`;
  if (G.disc) s += `<circle r="${B - 0.5}" class="gltn-moat"/>`;
  s += `<defs><pattern id="${id}h" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(25)"><rect width="1.6" height="5" class="gltn-hatchline"/></pattern>`
    + `<pattern id="${id}c" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(25)"><rect width="2" height="6" class="gltn-lockline"/></pattern>`;
  if (plates.length) {
    s += `<pattern id="${id}t" width="3.5" height="3.5" patternUnits="userSpaceOnUse" patternTransform="rotate(25)"><rect width="0.7" height="3.5" class="gltn-heat-grainline"/></pattern>`
      + `<filter id="${id}b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3"/></filter>`;
    for (const k of plates) s += heatGradient(`${id}g${k}`, k, G, daily) + (daily ? "" : grooveGradient(`${id}v${k}`, k, G));
  }
  // the Daily face's lit lines (a lit Watch's lip, its stretch of the edge) carry the plate's own light, live heat or not
  const lines = daily ? litStretches(view).filter((k) => !drain && !pour.includes(k)) : [];
  for (const k of lines) s += heatGradient(`${id}e${k}`, k, G, true);
  s += `<radialGradient id="${id}steel"><stop offset="42%" class="gltn-core-stop"/><stop offset="83%" class="gltn-brush-stop"/><stop offset="100%" class="gltn-core-stop"/></radialGradient></defs>`;
  s += bezel(G, daily, plain || drained ? [] : view.sockets);
  s += `<circle r="${G.edge}" class="gltn-ground" fill="url(#${id}steel)"/><circle r="${G.edge}" class="gltn-wash"/>`;
  // the live heat layer's seat: over the ground, under everything the dial draws after it
  if (gl) s += `<foreignObject x="${-B}" y="${-B}" width="${B * 2}" height="${B * 2}" class="gltn-heatslot" data-heatslot></foreignObject>`;

  // the Daily face's heat: a slab of the rim behind each seated die (the dice a Clearing
  // is lifting out still count: the clock shows its full heat until it empties)
  if (daily) {
    const full = view.n >= SOCKETS, r0 = G.lip + G.lipW / 2 + 1.5;
    for (const sock of view.sockets) {
      if (!full && sock.state !== "seated") continue;
      const a = segmentAngle(sock.k);
      s += `<path d="${sector(r0, G.edge - 0.5, a - 30, a + 30, G.gap)}" class="gltn-rimheat${hit === sock.k ? " is-hit" : ""}${pouring(sock.k)}" data-rimheat="${sock.k}"/>`;
      if (plates.includes(sock.k)) s += heatPlate(id, sock.k, G, true);
    }
  }

  // ticks: the day's 24 hours on the Daily face, the hour's minutes on the Hourly
  let minor = "", major = "", onHot = "", onHeat = "";
  const steps = daily ? 24 : 60;
  for (let i = 0; i < steps; i++) {
    const a = FACE_START - 30 + (i * 360) / steps;
    if (i % (steps / SOCKETS) === 0) major += `M${P(G.edge - 6.5, a)}L${P(G.edge, a)}`;
    else {
      // over a lit Daily plate a tick is cut for its ground: dark on the hot metal behind the die, pale on the cooling metal beside it
      const off = (((a - FACE_START) % 60) + 60) % 60, k = Math.floor((((a - FACE_START + 30) % 360) + 360) % 360 / 60);
      const d = `M${P(G.edge - 3, a)}L${P(G.edge, a)}`;
      if (lines.includes(k) && off === 0) onHot += d; else if (lines.includes(k)) onHeat += d; else minor += d;
    }
  }
  s += `<path d="${minor}" class="gltn-tick"/><path d="${major}" class="gltn-tick gltn-tick-major"/>`;
  if (onHot) s += `<path d="${onHot}" class="gltn-tick is-onhot"/>`;
  if (onHeat) s += `<path d="${onHeat}" class="gltn-tick is-onheat"/>`;
  s += `<circle r="${G.sock}" class="gltn-track"/><circle r="${G.edge - 0.5}" class="gltn-edge"/>`;
  // the edge is lit only where the heat is: an arc behind each lit Daily stretch, in that plate's light
  for (const k of lines) { const a = segmentAngle(k); s += `<path d="${arcCW(G.edge - 0.5, a - 29, a + 29)}" class="gltn-edge-heat" style="stroke:url(#${id}e${k})"/>`; }

  for (const seg of view.segments) {
    const k = seg.k, a = segmentAngle(k), a0 = a - 30, a1 = a + 30;
    const light = lights[k] ?? "daylight";
    const full = view.n >= SOCKETS;
    const st = full ? "full" : seg.state;
    const hazard = !plain && seg.sixth;
    const cls = `gltn-seg is-${st}${daily ? ` l-${light}` : ""}${hazard ? " is-sixth" : ""}${hit === k ? " is-hit" : ""}${!daily && (st === "passed" || st === "full") ? pouring(k) : ""}`;
    // every plate is swept: its cuts lean `slant` degrees, an echo of the 115° cut
    const d = sector(G.s0, G.s1, a0, a1, G.gap, G.slant ?? 0);
    s += `<g class="${cls}" data-seg="${k}"><path d="${d}" class="gltn-body"/>`;
    // the machining shows faintly on an unlit Hourly plate (a lit one's is the heat's)
    if (!daily && st !== "passed" && st !== "full") s += `<path d="${groovePath(G, a)}" class="gltn-groove"/>`;
    if (!daily && plates.includes(k)) s += heatPlate(id, k, G, false);
    if (hazard && st !== "full" && st !== "passed") s += `<path d="${d}" fill="url(#${id}h)" class="gltn-hatch"/>`;
    if (st === "current") s += `<path d="${sector(G.s0 + 1, G.s1 - 1, a0, a1, G.gap + 2, G.slant ?? 0)}" class="gltn-ring"/>`;
    if (plain) {
      const band = sector(G.lip + 3, G.edge - 5, a0, a1, G.gap);
      s += `<path class="gltn-dayband" d="${band}"/>`;
    }
    if (daily) {
      const [x, y] = pt((G.s0 + G.s1) / 2 + 1, a);
      s += `<g transform="translate(${x},${y})" class="gltn-mark">${lightMark(light, G.mark)}</g>`;
    }
    const go = Math.asin(G.gap / 2 / G.lip) / D2R;
    s += `<path d="${arcCW(G.lip, a0 + go, a1 - go)}" class="gltn-lip" stroke-width="${G.lipW}"/>`;
    // a lit Watch's lip is lit by its die: hot beside it, cooling to its ends
    if (lines.includes(k)) s += `<path d="${arcCW(G.lip, a0 + go, a1 - go)}" class="gltn-lip-heat" stroke-width="${G.lipW}" style="stroke:url(#${id}e${k})"/>`;
    s += `</g>`;
  }

  // on the Hourly face a seated die lights the ground round its Socket (the live layer draws its own)
  if (!daily) {
    for (const k of plates) {
      const [x, y] = pt(G.sock, segmentAngle(k)), h = G.pocket / 2 + 3;
      s += `<rect x="${-h}" y="${-h}" width="${h * 2}" height="${h * 2}" transform="translate(${x},${y}) rotate(${segmentAngle(k)})" class="gltn-heat-halo" filter="url(#${id}b)" data-halo="${k}"/>`;
    }
  }

  for (const sock0 of plain ? [] : view.sockets) {
    const sock = drained ? { ...sock0, state: "empty", face: null } : sock0;
    const k = sock.k, a = segmentAngle(k), [x, y] = pt(G.sock, a), p = G.pocket, h = p / 2;
    // A pair of radial keys locates the socket between the plate and rim.
    s += `<path d="M${P(G.lip+5,a-23)}L${P(G.edge-9,a-18)}M${P(G.lip+5,a+23)}L${P(G.edge-9,a+18)}" class="gltn-keys"/>`;
    s += `<g transform="translate(${x},${y}) rotate(${a})" class="gltn-socket is-${sock.state}${sock.sixth ? " is-sixth" : ""}${hit === k ? " is-hit" : ""}" data-socket="${k}">`
      + `<rect x="${-h}" y="${-h}" width="${p}" height="${p}" class="gltn-well"/>`;
    if (sock.sixth && sock.state !== "seated") s += `<rect x="${-h + 1}" y="${-h + 1}" width="${p - 2}" height="${p - 2}" fill="url(#${id}h)" class="gltn-hatch"/>`;
    s += `<rect x="${-h + 0.5}" y="${-h + 0.5}" width="${p - 1}" height="${p - 1}" class="gltn-wellline"/>`
      + `<path d="M${-h + 1},${-h + 1.5}H${h - 1}" class="gltn-welldepth"/>`;
    if (sock.state === "empty" && !sock.sixth) {
      s += `<path d="M0,-4L4,0 0,4 -4,0Z M-11,0H-7 M7,0H11" class="gltn-seat"/>`;
    }
    if (sock.state === "next") {
      s += iris;
      const c = h + 2.5, q = 6;
      s += `<path d="M${-c},${-c + q}V${-c}H${-c + q}M${c - q},${-c}H${c}V${-c + q}M${c},${c - q}V${c}H${c - q}M${-c + q},${c}H${-c}V${c - q}" class="gltn-corners"/>`;
    }
    if (sock.state === "seated" && !drawsDice) s += `<g class="gltn-die" data-face="${sock.face ?? ""}">${dieGlyph(sock.face, G.die)}</g>`;
    s += `</g>`;
  }

  // rim tabs: an event (amber), a goal (green) or a deadline (red) marks its segment
  const marks = view.marks ?? [];
  marks.forEach((m, i) => {
    const twins = marks.filter((o) => o.seg === m.seg);
    const j = twins.indexOf(m);
    const r0 = G.sock + G.pocket / 2 + 2, r1 = r0 + 5.5, half = (6 / r1) / D2R;
    const a = segmentAngle(m.seg) + (twins.length > 1 ? (j - (twins.length - 1) / 2) * (half * 2 + 2) : 0);
    s += `<path d="${sector(r0, r1, a - half, a + half, 0, 1.4)}" class="gltn-rimtab is-${m.kind}" data-mark="${i}"/>`;
  });

  // where the face starts: noon on the Daily face, the clock's first stretch on the Hourly
  if (daily) s += G.disc ? `<path d="M-5,${-G.edge - 5}H5L0,${-G.edge + 3}Z" class="gltn-north"/>` : `<path d="M-5,${-G.edge - 6}H5L0,${-G.edge + 2.5}Z" class="gltn-north"/>`;
  else s += `<path d="M-4.5,${-G.edge}H4.5L0,${-G.edge + 8}Z" transform="rotate(${segmentAngle(0) - 30})" class="gltn-north gltn-start"/>`;

  s += `<circle r="${G.hub}" class="gltn-hubdisc"/>`;
  if (view.gm && Number.isFinite(view.gm.hand)) {
    const h0 = G.disc ? G.hub + 1.5 : 4, h1 = G.lip + G.lipW / 2;
    s += `<path d="M${P(h0, view.gm.hand)}L${P(h1, view.gm.hand)}" class="gltn-hand-shade"/><path d="M${P(h0, view.gm.hand)}L${P(h1, view.gm.hand)}" class="gltn-hand"/>`
      + `<path transform="rotate(${view.gm.hand})" d="M0,${-h1-2}l3,6 -3,3 -3,-3Z" class="gltn-hand-tip"/>`;
  }
  if (!G.disc) s += iris;
  if (view.locked) s += `<circle r="${G.edge - 1}" fill="url(#${id}c)" class="gltn-shutter"/>`;
  s += `</svg>`;
  return s;
}

/** Which stretches carry heat: the Hourly face's passed segments, the Daily face's seated rim; all six when full. */
export function litStretches(view) {
  if (view.n >= SOCKETS) return Array.from({ length: SOCKETS }, (_, k) => k);
  return view.face === "daily"
    ? view.sockets.filter((x) => x.state === "seated").map((x) => x.k)
    : view.segments.filter((x) => x.state === "passed").map((x) => x.k);
}

/**
 * The heat pouring into (or draining out of) stretches `ks`, drawn over the
 * dial in its own box: per stretch, two arcs of the heat running from its
 * Socket out to either end, clipped to the very sector the dial draws, so the
 * pour lands exactly on the slab that replaces it. Each arc has pathLength 1:
 * a stroke-dashoffset of 1 is empty, 0 is the whole stretch (`data-pour` names
 * the stretch, for the stagger). The arcs carry the stretch's own light (the
 * plate's gradient), so the pour lands as the plate it becomes. On the Daily
 * face the Socket's well is cut out and the ticks ride the pour as they ride
 * the plate.
 */
export function pourSvg(view, ks, { geo = GEO, id = `gltnp${++uid}` } = {}) {
  const G = geo, B = G.box, daily = view.face === "daily";
  const r0 = daily ? G.lip + G.lipW / 2 + 1.5 : G.s0, r1 = daily ? G.edge - 0.5 : G.s1;
  const rm = r2((r0 + r1) / 2), w = r2(r1 - r0 + 2);
  let ticks = "", major = "";
  if (daily) {
    for (let i = 0; i < 24; i++) {
      const a = FACE_START - 30 + i * 15;
      if (i % 4 === 0) major += `M${P(G.edge - 6.5, a)}L${P(G.edge, a)}`; else ticks += `M${P(G.edge - 3, a)}L${P(G.edge, a)}`;
    }
  }
  let defs = "", body = "";
  for (const k of ks) {
    const a = segmentAngle(k), a0 = a - 30, a1 = a + 30;
    let hole = "";
    if (daily) {
      const [x, y] = pt(G.sock, a), h = G.pocket / 2;
      hole = `<rect x="${-h}" y="${-h}" width="${G.pocket}" height="${G.pocket}" transform="translate(${x},${y}) rotate(${a})" fill="black"/>`;
    }
    defs += heatGradient(`${id}g${k}`, k, G, daily);
    defs += `<mask id="${id}m${k}" maskUnits="userSpaceOnUse" x="${-B}" y="${-B}" width="${B * 2}" height="${B * 2}"><path d="${sector(r0, r1, a0, a1, G.gap, daily ? 0 : G.slant ?? 0)}" fill="white"/>${hole}</mask>`;
    body += `<g mask="url(#${id}m${k})" data-pour="${k}">`
      + `<path d="M${P(rm, a)}A${rm},${rm} 0 0 1 ${P(rm, a1 + 2)}" pathLength="1" class="gltn-pour-arc" style="stroke:url(#${id}g${k})" stroke-width="${w}"/>`
      + `<path d="M${P(rm, a)}A${rm},${rm} 0 0 0 ${P(rm, a0 - 2)}" pathLength="1" class="gltn-pour-arc" style="stroke:url(#${id}g${k})" stroke-width="${w}"/>`
      + (daily ? `<path d="${ticks}" class="gltn-tick"/><path d="${major}" class="gltn-tick gltn-tick-major"/>` : "")
      + `</g>`;
  }
  return `<svg class="gltn-svg gltn-pour" viewBox="${-B} ${-B} ${B * 2} ${B * 2}" width="${B * 2}" height="${B * 2}" aria-hidden="true"><defs>${defs}</defs>${body}</svg>`;
}

/** The dial's root classes for a view (the heat ladder, the face, the lock). */
export function dialClasses(view) {
  return `gltn-dial n${Math.min(SOCKETS, view.heat)} face-${view.face}${view.locked ? " is-locked" : ""}${view.gm ? " is-gm" : ""}`;
}

/** Where Socket k sits, in the dial's own px (the box's top left is 0,0). */
export function socketPoint(k, geo = GEO) {
  const [x, y] = pt(geo.sock, segmentAngle(k));
  return { x: geo.box + x, y: geo.box + y, angle: segmentAngle(k) };
}

/**
 * What the 3D Tension Dice are told of a dial drawn in the box `rect`
 * ({ left, top, width }, viewport CSS px): six Socket centres with a seated
 * die's edge and its turn, and the dial's centre, rim and well. This is the
 * whole hand-over to `createTensionDice().setSockets`.
 */
export function dialLayout(rect, geo = GEO) {
  const k = rect.width / (geo.box * 2), cx = rect.left + geo.box * k, cy = rect.top + geo.box * k;
  return {
    scale: k,
    sockets: Array.from({ length: SOCKETS }, (_, i) => { const p = socketPoint(i, geo); return { x: rect.left + p.x * k, y: rect.top + p.y * k, size: geo.die * k, angle: p.angle }; }),
    dial: { x: cx, y: cy, edge: geo.edge * k, pocket: geo.pocket * k }
  };
}
