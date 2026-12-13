/** A twenty-part engraving under the physical die. The directors provide
 * time and the revealed face. No private roll data or frame loop here. */
import { INK_SIGNAL, cssVar, onThemeChange } from "../../core/theme.mjs";
import { irisPalette } from "./iris.mjs";

const pi = Math.PI;
const clamp = (x) => Math.max(0, Math.min(1, x));
const ease = (x) => 1 - (1 - clamp(x)) ** 3;

export function rosePose(time, duration, impact, motion) {
  if (motion < 1) return { spin: 0, recoil: 0, flash: 0, travel: 1 };
  const t = clamp(time / Math.max(duration, 1));
  const k = clamp(impact / (470 * motion));
  const pre = clamp(1 + impact / (170 * motion));
  return {
    spin: (2 * t - t * t) * 360 + 36 * (pre - ease(k)),
    recoil: .17 * Math.sin(pi * k ** .55) - .09 * Math.sin(pre * pi),
    flash: impact < 0 ? 0 : (1 - k) ** 2,
    travel: ease(k),
  };
}

export function dieRose(canvas, isPC) {
  const c = canvas?.getContext("2d");
  if (!c) return null;
  let base, colors, previous;
  const off = onThemeChange(() => { base = previous = null; });
  canvas.width = canvas.height = 560;
  c.translate(280, 280);
  function arc(r, start, end, width, color) {
    c.beginPath();
    c.arc(0, 0, r, start, end);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
  }
  function blade(x, y, w, h, color) {
    c.beginPath();
    c.moveTo(x - w, y);
    c.lineTo(x, y + h);
    c.lineTo(x + w, y);
    c.lineTo(x, y - h);
    c.closePath();
    c.fillStyle = color;
    c.fill();
  }
  function seek(pose, face = 0, degree = null) {
    const { spin, recoil, flash, travel } = pose;
    const key = [spin.toFixed(2), recoil.toFixed(3), flash.toFixed(3), face, degree].join();
    if (key === previous) return;
    previous = key;
    if (!base) {
      base = irisPalette(canvas, isPC);
      colors = ["red","ember","green","amber"].map((name) => {
        const v = cssVar("--gl-is-" + name, INK_SIGNAL[name], canvas);
        return /^#[0-9a-f]{6}$/i.test(v) ? v : INK_SIGNAL[name];
      });
    }
    const { paper, ink, steel } = base;
    const tone = colors[degree] ?? base.tone;
    const a = spin * pi / 180;
    c.clearRect(-280,-280,560,560);
    c.save();
    c.scale(1 + recoil, 1 + recoil);
    const fill = c.createRadialGradient(0, 0, 32, 0, 0, 232);
    fill.addColorStop(0, ink);
    fill.addColorStop(.68, ink + "f4");
    fill.addColorStop(.89, tone + "44");
    fill.addColorStop(1, tone + "00");
    c.fillStyle = fill;
    c.fillRect(-232,-232,464,464);
    arc(186, 0, 2*pi, 35, ink);
    arc(165, 0, 2*pi, 1.5, paper + "84");
    arc(193, 0, 2*pi, 1.5, steel);
    arc(204, 0, 2*pi, 1.5, paper + "83");
    c.save();
    c.rotate(-a);
    // Each fifth cut is deeper. All twenty are visible and unlit until
    // a disclosed d20 makes contact.
    for (let j=0;j<20;j++) {
      const start = pi * (j / 10 - .5);
      const lit = j < face;
      arc(181, start+.015, start+.298, lit ? 13 : 9, lit ? tone : steel + "65");
      if (j%5 === 0) arc(171, start+.015, start+.298, 3, paper);
      if (j+1 === face) arc(181, start+.015, start+.298, 5, paper);
    }
    c.restore();
    c.save();
    c.rotate(a * .65);
    c.beginPath();
    for (let i=0;i<120;i++) {
      c.moveTo(0,196);
      c.lineTo(0, i%6 ? 201 : 211);
      c.rotate(pi / 60);
    }
    c.lineWidth = 1.55;
    c.strokeStyle = paper + "c0";
    c.stroke();
    c.restore();
    for (let i=0;i<4;i++) {
      c.rotate(pi / 2);
      arc(215,a+.13,a+.55,5,tone);
      arc(215,a+.58,a+.65,5,paper);
      arc(218,a+.83,a+1.45,1.5,steel);
      blade(0,209,17,25,ink);
      blade(0,209,13,19,paper);
      blade(0,209,10,15,ink);
      blade(0,209,6,9,tone);
      blade(0,185,4,6,paper);
    }
    c.restore();
    if (!flash) return;
    c.save();
    c.globalCompositeOperation = "lighter";
    c.globalAlpha = flash;
    arc(182 + 94*travel,0,pi*2,5,tone);
    arc(173 + 86*travel,0,pi*2,1.5,paper);
    for (let j=0;j<40;j++) {
      c.rotate(pi/20);
      const r = 175 + ((j*17)%55 + 48)*travel;
      blade(0,r, j%3 ? 1.5 : 4, 8 + (j*7)%24, j%3 ? tone : paper);
      if (j%10 === 0) blade(0,201,62,5,paper);
    }
    c.restore();
  }
  return { seek, destroy() { off(); canvas.width = canvas.height = 1; } };
}
