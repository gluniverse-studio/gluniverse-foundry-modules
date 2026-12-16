/** Signal Iris, shared by the overlay, actor crop editor and browser study.
 * The caller owns time, the canvas and the optional WebGL print pass.
 * All drawing is in a level 1600 × 900 space. No fonts, names or scene art.
 */
import { clamp01 } from "../../core/util.mjs";
import { INK_SIGNAL, cssVar, mix } from "../../core/theme.mjs";
import { IRIS, irisFraming } from "./cut-in.mjs";

export function irisColor(value) {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : "";
}

export function irisPalette(root, isPC, color) {
  const read = (token, fallback) => {
    const value = cssVar(token, fallback, root);
    return /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
  };
  const ink = read("--gl-is-ink-0", INK_SIGNAL.ink0);
  const paper = read("--gl-is-paper", INK_SIGNAL.paper);
  const tone = irisColor(color) || (isPC === true ? read("--gl-is-green", INK_SIGNAL.green) : read("--gl-is-red", INK_SIGNAL.red));
  return {
    ink,
    paper,
    tone,
    steel: read("--gl-is-steel", INK_SIGNAL.steel),
    black: mix(ink, tone, 0.05),
    mint: mix(tone, paper, 0.77),
    shine: mix(tone, paper, 0.46)
  };
}

export function irisPainter(c, art, framing, palette, print = null, drawShot = null) {
  const { x: fx, y: fy, zoom, tint: tintStrength } = irisFraming(framing, drawShot ? 1 : art.naturalWidth / art.naturalHeight);
  const { ink, tone, paper, steel, black, mint, shine } = palette;
  const { focusX, focusY, scale } = IRIS;
  let seed = 71;
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const go = (x, a, b) => clamp01((x - a) / (b - a)),
    ease = (x) => 1 - (1 - x) ** 4;
  const rect = (x, y, w, h, f) => {
    c.fillStyle = f;
    c.fillRect(x, y, w, h);
  };
  function poly(points, col) {
    c.fillStyle = col;
    c.beginPath();
    for (let j = 0; j < points.length; j += 2) c.lineTo(points[j], points[j + 1]);
    c.closePath();
    c.fill();
  }
  function line(x, y, a, b, col, w = 1) {
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(a, b);
    c.strokeStyle = col;
    c.lineWidth = w;
    c.stroke();
  }
  function disk(x, y, r, col, s, w = 1) {
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    if (col) {
      c.fillStyle = col;
      c.fill();
    }
    if (s) {
      c.strokeStyle = s;
      c.lineWidth = w;
      c.stroke();
    }
  }
  function gradient(x, y, u, v, stops) {
    let g = c.createLinearGradient(x, y, u, v);
    for (let [a, b] of stops) g.addColorStop(a, b);
    return g;
  }
  function glow(x, y, r, color) {
    let g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, "transparent");
    rect(x - r, y - r, r * 2, r * 2, g);
  }
  function star(x, y, w, h, col) {
    poly(
      [
        x - w,
        y,
        x - w * 0.09,
        y - h * 0.12,
        x,
        y - h,
        x + w * 0.09,
        y - h * 0.12,
        x + w,
        y,
        x + w * 0.09,
        y + h * 0.12,
        x,
        y + h,
        x - w * 0.09,
        y + h * 0.12
      ],
      col
    );
  }
  function paths(points) {
    c.beginPath();
    for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
    c.closePath();
  }
  function cross(x, y, size, col, width = 2) {
    line(x - size, y, x + size, y, col, width);
    line(x, y - size, x, y + size, col, width);
  }
  const slope = 0.4663;
  function windowRect(x, y, w, h) {
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
  }
  function slat(x, width, top, bottom, paint) {
    const a = x - slope * top,
      b = x - slope * bottom;
    poly([a, top, a + width, top, b + width, bottom, b, bottom], paint);
  }
  function shot(x, y, z, dx = 0) {
    if (drawShot) return drawShot(x, y, z, dx);
    const w = IRIS.width * zoom * z,
      h = (w * art.naturalHeight) / art.naturalWidth;
    c.drawImage(art, x - w * fx + dx, y - h * fy, w, h);
  }
  function diamond(x, y, r, fill) {
    poly([x - r, y, x, y - r, x + r, y, x, y + r], fill);
  }
  // A broken diamond made from four arrowheads. The same parts become the shutters.
  function aperture(x, y, r, gap, angle, color, core) {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.scale(r, r);
    for (let j = 0; j < 4; j++) {
      c.save();
      c.translate(0, -gap);
      poly([0, -1, 0.455, -0.545, 0.286, -0.376, 0, -0.662, -0.286, -0.376, -0.455, -0.545], color);
      c.restore();
      c.rotate(Math.PI / 2);
    }
    if (core) diamond(0, 0, 0.255, core);
    c.restore();
  }
  function lineScreen(cx, cy, n, r, angle, col) {
    c.save();
    c.translate(cx, cy);
    c.rotate(angle);
    c.beginPath();
    for (let i = 0; i < n; i++) {
      c.moveTo(0, -r);
      c.lineTo(0, -r - (i % 6 === 0 ? 19 : i % 3 === 0 ? 10 : 5));
      c.rotate((Math.PI * 2) / n);
    }
    c.strokeStyle = col;
    c.lineWidth = 2.5;
    c.stroke();
    c.restore();
  }

  // All positioning is in unrotated 1600 x 900 coordinates. The rings turn
  // independently and the image frame stays on the horizontal axis.

  const pi = Math.PI;

  function duotone(x, y, w, h, col) {
    c.save();
    c.globalCompositeOperation = "color";
    c.globalAlpha = 1;
    rect(x, y, w, h, paper);
    if (col === tone) {
      c.globalAlpha = tintStrength;
      rect(x, y, w, h, tone);
    }
    c.restore();
  }
  function ring(x, y, r, from, to, col, width) {
    c.beginPath();
    c.arc(x, y, r, from, to);
    c.strokeStyle = col;
    c.lineWidth = width;
    c.stroke();
  }
  function gleam(x, y, energy, length) {
    if (energy <= 0) return;
    c.save();
    c.translate(x, y);
    c.globalAlpha = energy;
    c.globalCompositeOperation = "lighter";
    c.save();
    c.scale(1, 0.16);
    glow(0, 0, length, shine + "55");
    c.restore();
    glow(0, 0, 50, shine + "60");
    star(0, 0, length * 0.87, 4.7, mint);
    star(0, 0, 22, 31, paper);
    disk(0, 0, 4, paper);
    c.restore();
  }
  function orbit(f) {
    const w = go(f, 0, 6),
      wind = go(f, 6, 16),
      fire = go(f, 16, 23),
      end = go(f, 29, 34);
    const open = ease(w);
    const radius = (82 + open * 231 + 34 * ease(wind) + 38 * Math.sin(pi * fire)) * (1 - 0.82 * end);
    const a = (1 - open) * 1.7 + 0.7 * wind + 0.52 * ease(fire) - 1.7 * end;
    c.save();
    c.translate(800, 0);
    c.globalAlpha = (0.48 + 0.37 * open) * (1 - end);
    c.scale(radius / 347, radius / 347);
    // A thin fixed chapter ring and two counter-rotating engraved discs.
    disk(0, 0, 318, null, ink + "cc", 68);
    disk(0, 0, 283, null, paper + "44", 1.6);
    disk(0, 0, 351, null, steel + "82", 1.8);
    disk(0, 0, 327, null, mint + "9c", 1.4);
    c.save();
    c.rotate(a);
    for (let j = 0; j < 12; j++) {
      c.rotate(pi / 6);
      ring(0, 0, 338, 0.016, 0.491, j % 3 === 0 ? tone : steel + "69", j % 3 === 0 ? 9 : 3);
      ring(0, 0, 300, 0.055, 0.46, j % 2 ? shine + "92" : paper + "85", 2);
      if (j % 3 === 1) ring(0, 0, 307, 0.12, 0.36, tone, 5);
      diamond(339, 0, 5, paper);
    }
    c.restore();
    lineScreen(0, 0, 168, 305, -a * 0.59, paper + "ca");
    for (const sign of [1, -1]) {
      c.save();
      c.scale(sign, sign);
      const offset = 0.12 + 0.76 * ease(fire);
      for (let j = 0; j < 3; j++) {
        ring(0, 0, 366 + j * 7, pi * 0.69 + offset * 0.32 + j * 0.06, pi * 0.88 + offset * 0.32, tone, 2.4 - j * 0.45);
      }
      c.rotate(-a * 0.16);
      for (let i = -2; i <= 2; i++) {
        c.save();
        c.rotate((i * pi) / 8);
        if (i === 0) {
          diamond(0, 350, 22, black);
          aperture(0, 350, 18, 0.03, 0, paper, tone);
          line(0, 374, 0, 390, mint, 2);
        } else {
          poly([-7, 357, 7, 357, 0, 346], i % 2 === 0 ? mint : tone);
        }
        c.restore();
      }
      c.restore();
    }
    c.restore();
    if (f >= 16 && f < 22) {
      const k = go(f, 16, 22);
      c.save();
      c.globalAlpha = 0.8 * (1 - k);
      disk(800, 0, 253 + ease(k) * 187, null, mint + "9c", 1.8);
      disk(800, 0, 244 + ease(k) * 182, null, tone + "88", 3);
      c.restore();
    }
  }
  function startMark(f, closing = false) {
    const u = closing ? 1 - go(f, 34, 36) : go(f, 0, 2);
    const k = ease(u),
      span = 820 * k;
    c.save();
    c.globalAlpha = k;
    line(800 - span, 0, 800 + span, 0, tone, 5);
    line(800 - span, 0, 800 + span, 0, paper, 1.6);
    const rad = 34 + 41 * k;
    c.translate(800, 0);
    diamond(0, 0, rad + 4, ink);
    diamond(0, 0, rad, paper);
    diamond(0, 0, rad - 3, ink);
    aperture(0, 0, rad * 0.74, 0.42 * (1 - k), (1 - k) * 0.78, paper, tone);
    for (let s of [1, -1]) {
      cross(s * (109 + 249 * (1 - k)), 0, 16, paper, 2);
      diamond(s * (135 + 249 * (1 - k)), 0, 5, tone);
    }
    c.restore();
    gleam(800 - span, 0, k, 128);
    gleam(800 + span, 0, k, 128);
  }
  // The outer plates are tinted crops of the same image. The only diagonals
  // in this layer are the 115-degree internal joints, never the top or bottom.
  function sidePlates(f, r, z, y, bound, kick) {
    for (let d of [-1, 1]) {
      c.save();
      c.translate(800, 0);
      c.scale(d, d);
      const edge = bound;
      c.save();
      paths([edge + slope * r, -r, 820, -r, 820, r, edge - slope * r, r]);
      c.clip();
      c.save();
      c.scale(d, d);
      c.translate(-800, 0);
      // Pan outward on the wide insert. Always fill the frame from the same
      // portrait so transparent edges cannot expose a second copy of the face.
      rect(0, -r, 1600, 2 * r, ink);
      if (f < 10) shot(focusX, y, 1.21 + 0.1 * kick, d * (8 + 42 * kick));
      else shot(focusX, y, z * 0.91, -d * (68 + 105 * kick));
      c.restore();
      duotone(0, -r, 840, 2 * r, tone);
      rect(0, -r, 840, 2 * r, black + "65");
      const wash = gradient(596, 0, 800, 0, [
        [0, black + "00"],
        [1, ink + "98"]
      ]);
      rect(596, -r, 205, 2 * r, wash);
      // Scribed arcs on smoked glass.
      ring(884, 0, 230, 0, pi * 2, mint + "59", 2);
      ring(884, 0, 248, 0, pi * 2, shine + "46", 1.5);
      lineScreen(884, 0, 112, 237, 0.6 * kick, paper + "99");
      for (let sign of [-1, 1]) {
        c.save();
        c.scale(1, sign);
        const needle = 0.67 + 0.42 * kick;
        ring(884, 0, 254, pi - needle, pi - needle + 0.26, mint + "ba", 3);
        diamond(884 - 254 * Math.cos(needle), 254 * Math.sin(needle), 6, paper);
        c.restore();
      }
      for (let j = 0; j < 4; j++) slat(edge + 53 + j * 17, 6, -r, r, ink + "5d");
      c.restore();
      slat(edge - 9, 17, -r, r, ink);
      slat(edge - 5, 5, -r, r, paper);
      slat(edge + 4, 9, -r, r, tone);
      slat(edge + 27, 2, -r, r, mint + "cc");
      slat(edge - 24, 7, -r, -r + 68, tone);
      slat(edge - 37, 5, -r, -r + 40, paper);
      for (let j = 0; j < 8; j++) {
        const v = r - 12 - j * 12;
        slat(edge + 16, j % 3 ? 8 : 18, v, v + 3, paper);
      }
      // The opening mark comes to rest on both sides of the eyes.
      if (f >= 6 && f < 30) {
        const x = Math.max(edge + 38, 710) + 17 * kick;
        const rad = 39 + 7 * kick;
        diamond(x, 0, rad + 7, ink);
        diamond(
          x,
          0,
          rad + 3,
          gradient(x, -rad, x, rad, [
            [0, mint],
            [0.5, paper],
            [1, tone]
          ])
        );
        diamond(x, 0, rad, ink);
        aperture(x, 0, rad * 0.74, kick * 0.14, kick * 0.785, paper, tone);
        diamond(x, 0, 4, mint);
        for (let j of [-1, 1]) {
          line(x, j * (rad + 12), x, j * (rad + 49), paper, 1.7);
          diamond(x, j * (rad + 56), 4, tone);
        }
      }
      c.restore();
    }
  }
  function peek(f, r) {
    const k = ease(go(f, 2, 5)),
      z = 2.01 - 0.315 * k;
    shot(focusX, focusY, z);
    if (f < 5) duotone(0, -r, 1600, 2 * r, paper);
    for (let s of [-1, 1]) {
      const h = r < 100 ? 6 : 14;
      c.save();
      windowRect(0, s * r * 0.76 - h, 1600, 2 * h);
      shot(focusX, focusY, z, s * (32 + 137 * (1 - k)));
      duotone(0, -r, 1600, 2 * r, tone);
      c.restore();
    }
    const edge = 130 + k * 550;
    for (let d of [-1, 1]) {
      c.save();
      c.translate(800, 0);
      c.scale(d, 1);
      poly([edge, 0, edge - r, -r, 870, -r, 870, r, edge - r, r], ink);
      poly([edge, 0, edge - r, -r, edge - r + 24, -r, edge + 24, 0, edge - r + 24, r, edge - r, r], tone);
      poly([edge - 9, 0, edge - r - 9, -r, edge - r - 6, -r, edge - 6, 0, edge - r - 6, r, edge - r - 9, r], paper);
      for (let i = 0; i < 5; i++) diamond(700 + i * 19, 0, 5, i === 0 ? tone : paper);
      c.restore();
    }
    cross(800, 0, 13, paper, 2);
  }
  function printShot(f, r, z) {
    const w = IRIS.width * zoom * z;
    if (print?.draw(f, r, tintStrength, [fx, fy, w, (w * art.naturalHeight) / art.naturalWidth])) return;
    // Canvas fallback when the GL context or CORS access is unavailable.
    for (const d of [-1, 1]) {
      c.save();
      c.translate(800, 0);
      c.scale(d, d);
      windowRect(0, -r, 800, 2 * r);
      for (let i = -1; i < 7; i++) {
        const k = ease(go(f, 9 + i * 0.14, 12.9)),
          left = 153 * i - 66 + (1 - k) * 53;
        c.save();
        paths([
          left + slope * r,
          -r,
          left + slope * r + 154 * k,
          -r,
          left - slope * r + 154 * k,
          r,
          left - slope * r,
          r
        ]);
        c.clip();
        c.save();
        c.scale(d, d);
        c.translate(-800, 0);
        shot(focusX, focusY, z);
        c.restore();
        duotone(0, -r, 800, 2 * r, f < 12 ? paper : tone);
        c.restore();
      }
      if (f >= 14) {
        const v = 75 + (f - 14) * 249;
        slat(v, 4, -r, r, paper);
        c.save();
        paths([-100, -r, v + r * slope, -r, v - r * slope, r, -100, r]);
        c.clip();
        c.scale(d, d);
        c.translate(-800, 0);
        shot(focusX, focusY, z);
        c.restore();
      }
      c.restore();
    }
  }
  function border(f, r) {
    const impact = f >= 16 ? 1 - go(f, 16, 23) : 0;
    const arrive = ease(go(f, 2, 8)),
      leave = go(f, 29, 33);
    const settle = 1 - arrive + leave;
    for (let d of [1, -1]) {
      c.save();
      c.translate(800, 0);
      c.scale(d, d);
      c.translate(-800, 0);
      // A continuous horizontal rule with separate sliding tabs and a center stop.
      rect(0, r, 1600, 12, ink);
      rect(0, r + 1, 1600, 2.6, paper);
      rect(0, r + 7, 1600, 2, tone + "a8");
      const offset = -135 * impact - 420 * settle;
      c.save();
      c.translate(offset, r);
      poly([12, 5, 376, 5, 351, 38, 10, 38], ink);
      poly([-20, 5, 289, 5, 270, 28, -20, 28], tone);
      for (let j = 0; j < 3; j++) {
        const x = 300 + j * 22;
        poly([x, 5, x + 13, 5, x - 4, 28, x - 17, 28], j === 2 ? paper : tone);
      }
      for (let j = 0; j < 21; j++) {
        const x = 387 + j * 10;
        line(x, 9, x - 4, j % 5 ? 19 : 28, j % 5 ? paper + "92" : paper, j % 5 ? 1.6 : 3);
      }
      line(367, 35, 500, 35, steel, 1.5);
      c.restore();
      c.save();
      c.translate(-offset, r);
      cross(1451, 25, 10, paper, 2.4);
      line(1261, 25, 1428, 25, steel, 2);
      for (let j = 0; j < 3; j++) diamond(1210 + j * 16, 25, 4, j === 0 ? tone : paper);
      rect(1483, 23, 162, 3, tone);
      c.restore();
      // Neither this inlay nor the impact flashes enter the central crop.
      poly([710, r + 3, 890, r + 3, 865, r + 27, 735, r + 27], ink);
      poly([725, r + 4, 875, r + 4, 863, r + 15, 737, r + 15], tone);
      diamond(800, r + 11, 17, ink);
      diamond(800, r + 11, 9, mint);
      if (impact > 0) {
        const phase = 1 - impact,
          travel = ease(phase * 0.8);
        const x = 790 - 687 * travel;
        gleam(x, r + 1, Math.sqrt(impact), 265);
        c.save();
        seed = d === 1 ? 716 : 941;
        for (let j = 0; j < 38; j++) {
          const u = rnd() * 1760 - 80,
            bias = (u - 800) * 0.51;
          const y = r + 9 + (12 + 97 * rnd()) * travel;
          const len = 4 + 140 * rnd() ** 4;
          c.globalAlpha = impact * (0.2 + rnd() * 0.75);
          rect(u + bias * travel, y, len, 1 + 6 * rnd() ** 3, j % 5 === 0 ? tone : paper);
        }
        c.restore();
      }
      c.restore();
    }
  }
  function finalShot(f, r) {
    const kick = 1 - ease(go(f, 16, 22)),
      release = go(f, 29, 32);
    const z = scale * (1 + kick * 0.134 + release * 0.09);
    shot(focusX, focusY, z);
    rect(
      0,
      -r,
      1600,
      2 * r,
      gradient(0, 0, 1600, 0, [
        [0, ink + "98"],
        [0.32, ink + "00"],
        [0.69, ink + "00"],
        [1, ink + "95"]
      ])
    );
    const edge = 628 - 118 * kick - release * 475;
    sidePlates(f, r, z, focusY, edge, kick);
    const light = 1 - go(f, 16, 21);
    if (light) {
      const y = r * (1 - 2 * go(f, 16, 21));
      for (let d of [-1, 1]) gleam(800 + (edge - y * slope) * d, y * d, light, 142);
    }
    if (release > 0) {
      for (let d of [1, -1]) {
        c.save();
        c.translate(800, 0);
        c.scale(d, d);
        slat(edge + 98, 780, -r, r, black);
        slat(edge + 97, 11, -r, r, tone);
        c.restore();
      }
    }
  }
  function collapse(f) {
    const t = ease(go(f, 32, 34)),
      r = 114 - 103 * t,
      w = 325 - 242 * t;
    rect(0, -r, 1600, r * 2, ink);
    for (let d of [-1, 1]) {
      line(800 + d * w, 0, 800 + d * 850, 0, tone, 3);
      cross(800 + d * (w + 52), 0, 11, paper, 2);
    }
    c.save();
    windowRect(800 - w, -r, 2 * w, 2 * r);
    shot(focusX, -3, 1);
    duotone(0, -r, 1600, 2 * r, tone);
    c.restore();
  }
  return function paint(f) {
    c.clearRect(0, 0, 1600, 900);
    if (f <= 0 || f >= 36) return;
    c.save();
    c.translate(0, 450);
    orbit(f);
    if (f < 2) startMark(f);
    else if (f < 32) {
      let r;
      if (f < 6) r = 46 + 135 * ease(go(f, 2, 5));
      else if (f < 10) r = 262 - 39 * ease(go(f, 6, 10));
      else
        r = 210 + 25 * (1 - ease(go(f, 10, 14))) + (f >= 16 ? 41 * (1 - ease(go(f, 16, 21))) : 0) - go(f, 29, 32) * 96;
      c.save();
      windowRect(0, -r, 1600, r * 2);
      rect(0, -r, 1600, r * 2, ink);
      if (f < 6) peek(f, r);
      else if (f < 10) {
        const k = ease(go(f, 6, 10)),
          z = 1.01 + 0.067 * k;
        shot(focusX, -47, z);
        if (f < 8) duotone(0, -r, 1600, 2 * r, paper);
        sidePlates(f, r, z, -47, 320 + k * 145, 1 - k);
      } else if (f < 16) printShot(f, r, scale * 1.134);
      else finalShot(f, r);
      c.restore();
      border(f, r);
    } else if (f < 34) collapse(f);
    else startMark(f, true);
    c.restore();
  };
}
