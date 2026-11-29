/**
 * The Tension Clock's dial, as SVG markup from a view model (model.mjs
 * `viewFor`). Pure: no `game`, no DOM, so a preview page and the check tool
 * draw exactly what the HUD draws.
 *
 * Six segments round a hub, each with a Socket on the rim where its Tension
 * Die seats. Compass degrees, noon at the top, clockwise; segment 0 (Dawn on
 * the Daily face, the first stretch on the Hourly face) is centred at 240°.
 * The Daily face keeps each Watch's Light on its segment and warms only at the
 * rim; the Hourly face warms its passed segments. The sixth is ominous: hatched
 * until it is filled.
 *
 * Every class is `gltn-`; colour comes from styles/clocks-tracker-tension.css.
 */

import { SOCKETS } from "./const.mjs";
import { segmentAngle } from "./model.mjs";

/** The dial's geometry (px in the SVG's own units; the box is ±BOX). */
export const GEO = Object.freeze({
  hub: 11, s0: 16, s1: 44, lip: 48, lipW: 3, sock: 67.5, pocket: 30, die: 24,
  edge: 90, mark: 16, gap: 2.75, box: 98
});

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

/** Pip positions per face, in a unit box (−1..1). */
const PIPS = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]]
};

/**
 * A 2D Tension Die: a dark square with its face's pips, or — when the face is
 * not known on this client — a die with one solid diamond. A 1 at rest is never
 * lit; the HUD lights it only while a roll's call-out is up.
 */
export function dieGlyph(faceValue, size = GEO.die) {
  const h = size / 2, k = size * 0.27, pr = size * 0.085;
  let pips = "";
  if (PIPS[faceValue]) for (const [x, y] of PIPS[faceValue]) pips += `<circle cx="${r2(x * k)}" cy="${r2(y * k)}" r="${r2(pr)}"/>`;
  else pips = `<path d="M0,${r2(-size * 0.17)}L${r2(size * 0.17)},0L0,${r2(size * 0.17)}L${r2(-size * 0.17)},0Z"/>`;
  return `<rect x="${-h}" y="${-h}" width="${size}" height="${size}" rx="${r2(size * 0.16)}" class="gltn-die-body"/>`
    + `<rect x="${-h + 1.5}" y="${-h + 1.5}" width="${size - 3}" height="${size - 3}" rx="${r2(size * 0.12)}" class="gltn-die-rim"/>`
    + `<g class="gltn-die-pips">${pips}</g>`;
}

let uid = 0;

/**
 * The dial's markup. `opts.drawsDice` (a 3D renderer seats its own dice) leaves
 * the Sockets empty of 2D glyphs; `opts.lights` is the six Watches' Light keys.
 */
export function dialSvg(view, { lights = [], drawsDice = false, id = `gltn${++uid}` } = {}) {
  const G = GEO, B = G.box;
  const daily = view.face === "daily";
  let s = `<svg class="gltn-svg" viewBox="${-B} ${-B} ${B * 2} ${B * 2}" width="${B * 2}" height="${B * 2}" aria-hidden="true">`;
  s += `<defs><pattern id="${id}h" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(25)"><rect width="1.6" height="5" class="gltn-hatchline"/></pattern>`
    + `<pattern id="${id}c" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(25)"><rect width="2" height="6" class="gltn-lockline"/></pattern></defs>`;
  s += `<circle r="${G.edge}" class="gltn-ground"/><circle r="${G.edge}" class="gltn-wash"/>`;

  // ticks: the day's 24 hours on the Daily face, the hour's minutes on the Hourly
  let minor = "", major = "";
  const steps = daily ? 24 : 60;
  for (let i = 0; i < steps; i++) {
    const a = 210 + (i * 360) / steps;
    if (i % (steps / SOCKETS) === 0) major += `M${P(G.edge - 6.5, a)}L${P(G.edge, a)}`;
    else if (daily || i % 2 === 0) minor += `M${P(G.edge - 3, a)}L${P(G.edge, a)}`;
  }
  s += `<path d="${minor}" class="gltn-tick"/><path d="${major}" class="gltn-tick gltn-tick-major"/>`;
  s += `<circle r="${G.sock}" class="gltn-track"/><circle r="${G.edge - 0.5}" class="gltn-edge"/>`;

  for (const seg of view.segments) {
    const k = seg.k, a = segmentAngle(k), a0 = a - 30, a1 = a + 30;
    const light = lights[k] ?? "daylight";
    const full = view.n >= SOCKETS;
    const st = full ? "full" : seg.state;
    const cls = `gltn-seg is-${st}${daily ? ` l-${light}` : ""}${seg.sixth ? " is-sixth" : ""}`;
    const d = sector(G.s0, G.s1, a0, a1, G.gap);
    s += `<g class="${cls}" data-seg="${k}"><path d="${d}" class="gltn-body"/>`;
    if (seg.sixth && st !== "full" && st !== "passed") s += `<path d="${d}" fill="url(#${id}h)" class="gltn-hatch"/>`;
    if (st === "current") s += `<path d="${sector(G.s0 + 1, G.s1 - 1, a0, a1, G.gap + 2)}" class="gltn-ring"/>`;
    if (daily) {
      const [x, y] = pt((G.s0 + G.s1) / 2 + 1, a);
      s += `<g transform="translate(${x},${y})" class="gltn-mark">${lightMark(light, G.mark)}</g>`;
    }
    const go = Math.asin(G.gap / 2 / G.lip) / D2R;
    s += `<path d="${arcCW(G.lip, a0 + go, a1 - go)}" class="gltn-lip" stroke-width="${G.lipW}"/></g>`;
  }

  for (const sock of view.sockets) {
    const k = sock.k, a = segmentAngle(k), [x, y] = pt(G.sock, a), p = G.pocket, h = p / 2;
    s += `<g transform="translate(${x},${y}) rotate(${a})" class="gltn-socket is-${sock.state}${sock.sixth ? " is-sixth" : ""}" data-socket="${k}">`
      + `<rect x="${-h}" y="${-h}" width="${p}" height="${p}" class="gltn-well"/>`;
    if (sock.sixth && sock.state !== "seated") s += `<rect x="${-h + 1}" y="${-h + 1}" width="${p - 2}" height="${p - 2}" fill="url(#${id}h)" class="gltn-hatch"/>`;
    s += `<rect x="${-h + 0.5}" y="${-h + 0.5}" width="${p - 1}" height="${p - 1}" class="gltn-wellline"/>`
      + `<path d="M${-h + 1},${-h + 1.5}H${h - 1}" class="gltn-welldepth"/>`;
    if (sock.state !== "seated" && !sock.sixth) s += `<path d="M-3.5,0H3.5M0,-3.5V3.5" class="gltn-seat"/>`;
    if (sock.state === "next") {
      const c = h + 2.5, q = 6;
      s += `<path d="M${-c},${-c + q}V${-c}H${-c + q}M${c - q},${-c}H${c}V${-c + q}M${c},${c - q}V${c}H${c - q}M${-c + q},${c}H${-c}V${c - q}" class="gltn-corners"/>`;
    }
    if (sock.state === "seated" && !drawsDice) s += `<g class="gltn-die" data-face="${sock.face ?? ""}">${dieGlyph(sock.face)}</g>`;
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
  if (daily) s += `<path d="M-5,${-G.edge - 6}H5L0,${-G.edge + 2.5}Z" class="gltn-north"/>`;
  else s += `<path d="M-4.5,${-G.edge}H4.5L0,${-G.edge + 8}Z" transform="rotate(${segmentAngle(0) - 30})" class="gltn-north gltn-start"/>`;

  s += `<circle r="${G.hub}" class="gltn-hubdisc"/>`;
  if (view.gm && Number.isFinite(view.gm.hand)) {
    const h0 = 4, h1 = G.lip + G.lipW / 2;
    s += `<path d="M${P(h0, view.gm.hand)}L${P(h1, view.gm.hand)}" class="gltn-hand-shade"/><path d="M${P(h0, view.gm.hand)}L${P(h1, view.gm.hand)}" class="gltn-hand"/>`;
  }
  s += `<circle r="3" class="gltn-axle"/>`;
  if (view.locked) s += `<circle r="${G.edge - 1}" fill="url(#${id}c)" class="gltn-shutter"/>`;
  s += `</svg>`;
  return s;
}

/** The dial's root classes for a view (the heat ladder, the face, the lock). */
export function dialClasses(view) {
  return `gltn-dial n${Math.min(SOCKETS, view.heat)} face-${view.face}${view.locked ? " is-locked" : ""}${view.gm ? " is-gm" : ""}`;
}

/** Where Socket k sits, in the dial's own px (the box's top left is 0,0). */
export function socketPoint(k) {
  const [x, y] = pt(GEO.sock, segmentAngle(k));
  return { x: GEO.box + x, y: GEO.box + y, angle: segmentAngle(k) };
}
