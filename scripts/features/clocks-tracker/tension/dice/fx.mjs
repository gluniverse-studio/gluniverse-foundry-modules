/**
 * Tension Dice — what a hit does to everything that is not the die. Pure: it
 * returns numbers and an SVG string and touches nothing.
 *
 * A contact is drawn from the time since it happened and nothing else, never
 * from a CSS animation, so a slowed, stepped or flushed action stays in step
 * with the die that caused it. `drawContacts` answers two things for one
 * instant: the marks over the dice (the struck-paper frame, the rings, the rim
 * shock, the sparks, the after-image of the fall, the cut across the band),
 * and how far the dial and the HUD are knocked (`recoil`), which the stage
 * applies to its own dice and announces so the HUD can move its DOM by the
 * same amount in the same frame.
 *
 * Lengths are CSS px. `ui` is the HUD's scale (1 at a 28 px seated die).
 */
import { INK_SIGNAL } from "../../../../core/theme.mjs";
import { CONTACTS, TIMING, TILT_DEG } from "./const.mjs";
import { c01, cubicOut, lerp, D2R } from "./math.mjs";

/** How long each kind of contact is drawn after its hitstop (s). */
export const FX_LIFE = Object.freeze({ [CONTACTS.SEAT]: 0.62, [CONTACTS.TAP]: 0.3, [CONTACTS.HOP]: 0.36, [CONTACTS.HUB]: 0.4, [CONTACTS.FLOOR]: 0.5 });
/** A seated die's edge at HUD scale 1, which the stroke widths were drawn against. */
export const UI_REF_PX = 28;

const TONE = Object.freeze({ p: INK_SIGNAL.paper, e: INK_SIGNAL.ember, r: INK_SIGNAL.red });
const r2 = (v) => Math.round(v * 100) / 100;
const CT = Math.cos(TILT_DEG * D2R);
/** Held at full for the hitstop, then one overshoot and gone. */
export const ringOut = (u) => 1 - (1 - c01(u)) ** 2.2;
export const recoil = (t, hold) => (t < 0 ? 0 : t < hold ? 1 : Math.exp(-(t - hold) / 0.06) * Math.cos(((t - hold) * 2 * Math.PI) / 0.15) * (1 - c01((t - hold) / TIMING.recoil.overshoot)));
export const rattle = (t, hold, ph = 0) => (t < 0 ? 0 : t < hold ? Math.cos(ph) : Math.exp(-(t - hold) / 0.085) * Math.cos((t - hold) * 2 * Math.PI * 16 + ph) * (1 - c01((t - hold) / TIMING.shake.decay)));

const stroke = (tone, w) => `fill="none" stroke="${TONE[tone]}" stroke-width="${r2(w)}"`;
const square = (c, q, ang, attrs) => `<rect x="${r2(-q)}" y="${r2(-q)}" width="${r2(q * 2)}" height="${r2(q * 2)}" transform="translate(${r2(c[0])},${r2(c[1])}) rotate(${r2(ang)})" ${attrs}/>`;

/** The tone of a seat's second ring and rim shock: paper, then the clock's heat, then red on the sixth. */
export const seatTone = (hit) => (hit.heavy ? "r" : hit.p >= 0.6 ? "e" : "p");

/**
 * Everything the live contacts do at fx-clock time `t`.
 *
 * hits: [{ kind, T, rate, hold, k?, p?, heavy?, first?, xy?, ghost?, jit }] — T is when it lands on the fx clock, rate
 *       the motion scale it plays at (its hold and its life stretch by it).
 * geo:  { ui, unit, width, sockets:[{x,y,angle}], dial:{x,y,edge,pocket}, floorLeft, sparks }
 * Returns { svg, recoil: { scale, x, y, shakeX, shakeY, floorX, floorY }, live } — live: any contact still drawn.
 */
export function drawContacts(hits, t, geo) {
  let s = 1, px = 0, py = 0, shx = 0, shy = 0, bx = 0, by = 0, svg = "", live = false;
  const ui = geo.ui, K = geo.unit / 116, R = TIMING.recoil, SH = TIMING.shake;
  for (const h of hits) {
    const rate = h.rate || 1, tt = (t - h.T) / rate, hold = h.hold ?? 0;
    if (tt > FX_LIFE[h.kind] + hold) continue;
    live = true;
    if (tt < -0.06) continue;
    if (h.kind === CONTACTS.FLOOR) { // a thrown die touches the band: a mark on the floor, and the first one shakes it
      if (tt < 0) continue;
      const u = c01(tt / 0.15), rx = (0.42 + 0.4 * ringOut(u)) * geo.unit, a = (h.first ? 7 : 1.6) * K, gy = h.xy[1] + 0.2 * geo.unit * CT;
      if (!h.first && u < 0.82) svg += `<path d="M${r2(h.xy[0] - rx)},${r2(gy)}H${r2(h.xy[0] + rx)}" ${stroke("p", 7 * K * (1 - u))}/>`;
      if (h.first) { // the cut across the band
        const uL = c01(tt / (hold + 0.2)), eL = ringOut(uL), x0 = Math.max(geo.floorLeft, h.xy[0] - 0.62 * geo.width * eL), x1 = Math.min(geo.width, h.xy[0] + 0.62 * geo.width * eL);
        if (uL < 0.82) svg += `<path d="M${r2(x0)},${r2(h.xy[1])}H${r2(x1)}" ${stroke("p", 8 * K * (1 - uL))}/>`;
      }
      by += a * rattle(tt, hold); bx += a * 0.3 * rattle(tt, hold, 1.3);
      continue;
    }
    const sock = h.kind === CONTACTS.HUB ? null : geo.sockets[h.k], D = geo.dial;
    if (!D || (!sock && h.kind !== CONTACTS.HUB)) continue;
    const P = D.pocket, p = h.p ?? 0, c = sock ? [sock.x, sock.y] : h.xy, C = [D.x, D.y];
    const ang = sock ? sock.angle ?? 0 : 0, rad = ang * D2R, out = [Math.sin(rad), -Math.cos(rad)];
    if (h.kind === CONTACTS.SEAT) {
      // the after-image of where it hung, as it leaves
      if (h.ghost && tt > -0.035 && tt < 0.07) {
        const g = h.ghost, u = c01((tt + 0.035) / 0.105), e = cubicOut(u), q = 0.5 * (g.px + (P * 1.1 - g.px) * e);
        svg += square([g.xy[0] + (g.to[0] - g.xy[0]) * e, g.xy[1] + (g.to[1] - g.xy[1]) * e], q, ang, `${stroke("p", (1.5 + 2.5 * u) * ui)} opacity="${r2(0.85 * (1 - u * u))}"`);
      }
      if (tt < 0) continue;
      const e = recoil(tt, hold), dir = [out[0] * 0.6, out[1] * 0.6 + 0.4], dl = Math.hypot(dir[0], dir[1]) || 1, shove = lerp(R.shove[0], R.shove[1], p) * ui;
      s -= lerp(R.squash[0], R.squash[1], p) * e; px += (dir[0] / dl) * shove * e; py += (dir[1] / dl) * shove * e;
      const sh = (SH.px[0] + (SH.px[1] - SH.px[0]) * p ** 1.6) * ui; shy += sh * rattle(tt, hold); shx += sh * 0.35 * rattle(tt, hold, 1.3);
      const tone = seatTone(h);
      // the impact frame: the Socket struck paper, over the die
      const fo = tt < 0.034 ? 1 : 1 - c01((tt - 0.034) / (hold + 0.03));
      if (fo > 0) svg += square(c, P * (0.62 + 0.1 * p), ang, `fill="${TONE.p}" opacity="${r2(fo)}"`);
      // a ring off the Socket, and behind it one in the clock's heat
      const dA = 0.2 + 0.08 * p, uA = c01(tt / dA);
      if (uA < 0.82) svg += `<circle cx="${r2(c[0])}" cy="${r2(c[1])}" r="${r2(P * (0.6 + (1.1 + 1.2 * p) * ringOut(uA)))}" ${stroke("p", (5 + 6 * p) * ui * (1 - uA))}/>`;
      const uB = c01((tt - 0.05) / (dA + 0.02));
      if (geo.sparks && tone !== "p" && tt > 0.05 && uB < 0.82) svg += `<circle cx="${r2(c[0])}" cy="${r2(c[1])}" r="${r2(P * (0.6 + (1.6 + 1.7 * p) * ringOut(uB)))}" ${stroke(tone, (3 + 4 * p) * ui * (1 - uB))}/>`;
      // the shock runs round the rim from the Socket; the sixth closes the circle
      const dR = 0.26 + 0.12 * p, uR = c01(tt / dR), span = Math.min(180, 16 + (46 + 140 * p * p) * ringOut(uR)), Rr = D.edge + 2.5 * ui, w = (3 + 4 * p) * ui * (1 - uR);
      if (uR < 0.82) {
        if (span >= 179.5) svg += `<circle cx="${r2(C[0])}" cy="${r2(C[1])}" r="${r2(Rr)}" ${stroke(tone, w)}/>`;
        else {
          const a0 = (ang - span) * D2R, a1 = (ang + span) * D2R;
          svg += `<path d="M${r2(C[0] + Rr * Math.sin(a0))},${r2(C[1] - Rr * Math.cos(a0))}A${r2(Rr)},${r2(Rr)} 0 ${span > 90 ? 1 : 0} 1 ${r2(C[0] + Rr * Math.sin(a1))},${r2(C[1] - Rr * Math.cos(a1))}" ${stroke(tone, w)}/>`;
        }
      }
      // sparks thrown outward, off the rim
      const n = 3 + Math.round(3 * p), dS = 0.2 + 0.06 * p, uS = c01(tt / dS), uT = c01((tt - 0.045) / dS);
      if (geo.sparks && uT < 1) for (let i = 0; i < n; i++) {
        const j = h.jit[i], a = rad + ((i - (n - 1) / 2) * 24 + (j - 0.5) * 12) * D2R, L = (22 + 44 * p) * ui * (0.65 + 0.7 * j), d0 = P * 0.75 + L * cubicOut(uT), d1 = P * 0.75 + L * cubicOut(uS);
        svg += `<path d="M${r2(c[0] + Math.sin(a) * d0)},${r2(c[1] - Math.cos(a) * d0)}L${r2(c[0] + Math.sin(a) * d1)},${r2(c[1] - Math.cos(a) * d1)}" ${stroke("p", 2.4 * ui * (1 - uS * 0.6))}/>`;
      }
    } else if (tt >= 0) { // a hop lands, the hub roll lands, or the small second contact of a seating die
      const e = recoil(tt, hold);
      s -= (h.kind === CONTACTS.TAP ? 0.012 + 0.008 * p : h.kind === CONTACTS.HUB ? 0.03 : 0.014) * e;
      if (h.kind === CONTACTS.TAP) { py += (0.6 + 0.8 * p) * ui * e; continue; }
      const fo = tt < 0.018 ? 0.85 : 0.85 * (1 - c01((tt - 0.018) / (hold + 0.05))), uA = c01(tt / 0.24);
      if (fo > 0) svg += square(c, P * 0.56, ang, `fill="${TONE.p}" opacity="${r2(fo)}"`);
      if (h.kind === CONTACTS.HUB) { if (uA < 0.82) svg += `<circle cx="${r2(c[0])}" cy="${r2(c[1])}" r="${r2(P * (0.6 + 1.3 * ringOut(uA)))}" ${stroke("p", 5 * ui * (1 - uA))}/>`; }
      else { const uQ = c01(tt / 0.17); if (uQ < 0.82) svg += square(c, P * (0.56 + 0.3 * ringOut(uQ)), ang, stroke("p", 3.2 * ui * (1 - uQ))); }
    }
  }
  return { svg, live, recoil: { scale: r2(s * 100) / 100, x: r2(px), y: r2(py), shakeX: r2(shx), shakeY: r2(shy), floorX: r2(bx), floorY: r2(by) } };
}
/** The recoil of nothing: what the HUD returns to. */
export const STILL = Object.freeze({ scale: 1, x: 0, y: 0, shakeX: 0, shakeY: 0, floorX: 0, floorY: 0 });
export const sameRecoil = (a, b) => a.scale === b.scale && a.x === b.x && a.y === b.y && a.shakeX === b.shakeX && a.shakeY === b.shakeY && a.floorX === b.floorX && a.floorY === b.floorY;
