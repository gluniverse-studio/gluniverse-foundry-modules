// Tension Dice preview — a STAND-IN HUD. Not shipped, not loaded by Foundry.
// The approved look-dev draft's dial and bar, kept only so tools/tension-dice-preview.mjs has Sockets to hand the
// shipped dice module (tension/dice/) and a dial to recoil. The real HUD is apps/hud.js.
// It is DOM + SVG + CSS and reports its Sockets; the dice are placed by the module at the Sockets it reports.

export const WATCHES = [
  { name: "Dawn", light: "Twilight" }, { name: "Morning", light: "Daylight" }, { name: "Afternoon", light: "Daylight" },
  { name: "Dusk", light: "Twilight" }, { name: "Night", light: "Darkness" }, { name: "Midnight", light: "Darkness" },
];
/** Segment k (fill order, 0 = Dawn / first stretch) is centred here: compass degrees, noon at north, clockwise. */
export const segAngle = (k) => (270 + 60 * k) % 360;   // FACE_START in tension/model.mjs
export const ODDS = [16.7, 16.7, 30.6, 42.1, 51.8, 59.8, 66.5]; // a Risky roll now; an empty clock rolls one die

const D2R = Math.PI / 180;
const f = (n) => Math.round(n * 100) / 100;
export const pt = (r, a) => [f(r * Math.sin(a * D2R)), f(-r * Math.cos(a * D2R))];
const P = (r, a) => pt(r, a).join(",");
/** Annular sector from a0 clockwise to a1, with a constant gap (px) taken off both radial sides. */
function sector(r0, r1, a0, a1, gap = 0, slant = 0) {
  const gi = gap ? Math.asin(gap / 2 / r0) / D2R : 0, go = gap ? Math.asin(gap / 2 / r1) / D2R : 0;
  return `M${P(r1, a0 + go + slant)}A${r1},${r1} 0 0 1 ${P(r1, a1 - go + slant)}L${P(r0, a1 - gi - slant)}A${r0},${r0} 0 0 0 ${P(r0, a0 + gi - slant)}Z`;
}
const arcCW = (r, a0, a1) => `M${P(r, a0)}A${r},${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${P(r, a1)}`;
const arcCCW = (r, a0, a1) => `M${P(r, a0)}A${r},${r} 0 ${a0 - a1 > 180 ? 1 : 0} 0 ${P(r, a1)}`;

/** A Watch's Light as a mark: sun, half sun on the horizon, crescent. Drawn in currentColor, centred. */
export function lightMark(light, s) {
  const w = Math.max(1.3, s * 0.1);
  if (light === "Daylight") {
    let rays = "";
    for (let i = 0; i < 8; i++) { const a = i * 45; rays += `M${P(s * 0.4, a)}L${P(s * 0.52, a)}`; }
    return `<circle r="${f(s * 0.25)}" fill="currentColor"/><path d="${rays}" stroke="currentColor" stroke-width="${f(w)}" fill="none"/>`;
  }
  if (light === "Twilight") {
    const y = s * 0.1, r = s * 0.3;
    return `<path d="M${f(-r)},${f(y)}A${f(r)},${f(r)} 0 0 1 ${f(r)},${f(y)}Z" fill="currentColor"/>`
      + `<path d="M${f(-s * 0.5)},${f(y)}H${f(s * 0.5)}M${f(-s * 0.26)},${f(y + s * 0.24)}H${f(s * 0.26)}" stroke="currentColor" stroke-width="${f(w)}" fill="none"/>`;
  }
  const t = [s * 0.12, -s * 0.4], b = [s * 0.12, s * 0.4];
  return `<path d="M${f(t[0])},${f(t[1])}A${f(s * 0.42)},${f(s * 0.42)} 0 1 0 ${f(b[0])},${f(b[1])}A${f(s * 0.5)},${f(s * 0.5)} 0 0 1 ${f(t[0])},${f(t[1])}Z" fill="currentColor"/>`;
}

/* ───────── geometry per shape ───────── */
export const GEO = {
  A: { hub: 10, s0: 14, s1: 39, lip: 42.5, lipW: 3, sock: 60, pocket: 30, die: 25, edge: 80, mark: 15, gap: 2.5, box: 88 },
  Ap: { hub: 11, s0: 16, s1: 44, lip: 48, lipW: 3, sock: 67.5, pocket: 32, die: 28, edge: 90, mark: 16, gap: 2.75, box: 98 },
  B: { hub: 28, s0: 32, s1: 57, lip: 60.5, lipW: 3, sock: 77.5, pocket: 32, die: 28, edge: 101, mark: 16, gap: 3, bez: 120, col0: 125, col1: 152, box: 157 },
};

let uid = 0;
/** The dial: ground, ticks, six segments, lips, Sockets, marks. Returns { svg, over } strings. */
function dial(st, G) {
  const id = `tn${++uid}`, daily = st.face === "daily", n = st.n, cur = daily ? st.watch : n;
  let s = `<defs><pattern id="${id}h" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(25)"><rect width="1.6" height="5" class="tn-hatchline"/></pattern>`
    + `<pattern id="${id}c" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(25)"><rect width="2" height="6" class="tn-lockline"/></pattern></defs>`;
  s += `<circle r="${G.edge}" class="tn-ground"/><circle r="${G.edge}" class="tn-wash"/>`;
  // ticks: the day's 24 hours (Daily) or the hour's 60 minutes (Hourly); boundaries are longer
  let t1 = "", t2 = "";
  const steps = daily ? 24 : 60;
  for (let i = 0; i < steps; i++) {
    const a = 30 + (i * 360) / steps, major = i % (steps / 6) === 0;
    if (major) t2 += `M${P(G.edge - 6.5, a)}L${P(G.edge, a)}`; else if (daily || i % 2 === 0) t1 += `M${P(G.edge - 3, a)}L${P(G.edge, a)}`;
  }
  s += `<path d="${t1}" class="tn-tick"/><path d="${t2}" class="tn-tick tn-tick-major"/>`;
  s += `<circle r="${G.sock}" class="tn-track"/>`;
  s += `<circle r="${G.edge - 0.5}" class="tn-edge"/>`;
  // segments
  for (let k = 0; k < 6; k++) {
    const a = segAngle(k), a0 = a - 30, a1 = a + 30, w = WATCHES[k];
    const state = n >= 6 ? "full" : k < n ? "passed" : k === cur ? "current" : "future";
    const cls = `tn-seg is-${state}${daily ? ` l-${w.light.toLowerCase()}` : ""}${k === 5 ? " is-sixth" : ""}${st.hit === k ? " is-hit" : ""}`;
    const d = sector(G.s0, G.s1, a0, a1, G.gap);
    s += `<g class="${cls}"><path d="${d}" class="tn-body"/>`;
    if (k === 5 && state !== "full" && state !== "passed") s += `<path d="${d}" fill="url(#${id}h)" class="tn-hatch"/>`;
    if (state === "current") s += `<path d="${sector(G.s0 + 1, G.s1 - 1, a0, a1, G.gap + 2)}" class="tn-ring"/>`;
    if (daily) { const [x, y] = pt((G.s0 + G.s1) / 2 + 1, a); s += `<g transform="translate(${x},${y})" class="tn-mark">${lightMark(w.light, G.mark)}</g>`; }
    const go = Math.asin((G.gap / 2) / G.lip) / D2R;
    s += `<path d="${arcCW(G.lip, a0 + go, a1 - go)}" class="tn-lip" stroke-width="${G.lipW}"/></g>`;
  }
  // sockets
  for (let k = 0; k < 6; k++) {
    const a = segAngle(k), [x, y] = pt(G.sock, a), p = G.pocket, h = p / 2;
    const state = st.drained ? "empty" : k < n ? "seated" : k === n ? "next" : "empty";
    s += `<g transform="translate(${x},${y}) rotate(${a})" class="tn-socket is-${state}${k === 5 ? " is-sixth" : ""}${st.hit === k ? " is-hit" : ""}">`
      + `<rect x="${-h}" y="${-h}" width="${p}" height="${p}" class="tn-well"/>`;
    if (k === 5 && state !== "seated") s += `<rect x="${-h + 1}" y="${-h + 1}" width="${p - 2}" height="${p - 2}" fill="url(#${id}h)" class="tn-hatch"/>`;
    s += `<rect x="${-h + 0.5}" y="${-h + 0.5}" width="${p - 1}" height="${p - 1}" class="tn-wellline"/>`
      + `<path d="M${-h + 1},${-h + 1.5}H${h - 1}" class="tn-welldepth"/>`
      + (state !== "seated" && k !== 5 ? `<path d="M-3.5,0H3.5M0,-3.5V3.5" class="tn-seat"/>` : "");
    if (state === "next") { const c = h + 2.5, q = 6; s += `<path d="M${-c},${-c + q}V${-c}H${-c + q}M${c - q},${-c}H${c}V${-c + q}M${c},${c - q}V${c}H${c - q}M${-c + q},${c}H${-c}V${c - q}" class="tn-corners"/>`; }
    s += `</g>`;
  }
  // rim tabs: a calendar event (amber) or a mission deadline (red) marks the segment it falls in
  for (const m of st.marks ?? []) {
    const twin = (st.marks ?? []).some((o) => o !== m && o.seg === m.seg);
    const r0 = G.sock + G.pocket / 2 + 1.5, r1 = r0 + 5.5, half = (7 / r1) / D2R, a = segAngle(m.seg) + (twin ? (m.kind === "deadline" ? 1 : -1) * (half + 1) : 0);
    s += `<path d="${sector(r0, r1, a - half, a + half, 0, 1.4)}" class="tn-rimtab is-${m.kind}"/>`;
  }
  if (!daily) s += `<path d="M-4.5,${-G.edge}H4.5L0,${-G.edge + 8}Z" transform="rotate(240)" class="tn-north tn-start"/>`;
  // over layer: the hub cap, and for the GM the hand at the exact time
  let o = "";
  if (st.gm && st.handAngle != null && !st.collapsedHideHand) {
    const h0 = G.hub > 20 ? G.hub + 1.5 : 4, h1 = G.lip + G.lipW / 2;
    o += `<path d="M${P(h0, st.handAngle)}L${P(h1, st.handAngle)}" class="tn-hand-shade"/><path d="M${P(h0, st.handAngle)}L${P(h1, st.handAngle)}" class="tn-hand"/>`;
  }
  if (st.combat) o += `<circle r="${G.edge - 1}" fill="url(#${id}c)" class="tn-shutter"/>`;
  return { svg: s, over: o, id };
}

const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
const moon = (ph = 0.62) => `<span class="tn-moon"><i style="left:${Math.round(-13 + ph * 26)}px"></i></span>`;
const lightSvg = (light, s) => `<svg class="tn-lm" width="${s}" height="${s}" viewBox="${-s / 2} ${-s / 2} ${s} ${s}">${lightMark(light, s * 0.92)}</svg>`;
const chip = (light) => `<span class="tn-chip l-${light.toLowerCase()}">${light}</span>`;

function tabs(st, kinds, max = 9) {
  const all = kinds.flatMap((k) => (st.marks ?? []).filter((m) => m.kind === k));
  return all.slice(0, max).map((m) => `<span class="tn-tab is-${m.kind}"><i></i><b>${esc(m.label)}</b><em>${esc(m.when)}</em></span>`).join("")
    + (all.length > max ? `<span class="tn-tab is-more is-${all[max].kind}"><i></i><b>+${all.length - max}</b></span>` : "");
}
function menu(st) {
  const unit = st.face === "daily" ? "Watch" : "stretch";
  return `<div class="tn-menu"><div class="tn-menu-h">Advance</div>
    <div class="tn-menu-steps"><button>Stretch</button><button>Hour</button><button>Watch</button><button>Day</button></div>
    <button class="tn-mi"><i class="fa-solid fa-forward-step"></i>Next Watch</button>
    <button class="tn-mi"><i class="fa-solid fa-backward"></i>Rewind one ${unit}</button>
    <button class="tn-mi"><i class="fa-solid fa-stopwatch"></i>Set time…</button>
    <div class="tn-menu-rule"></div>
    <button class="tn-mi"><i class="fa-solid fa-hourglass-half"></i>Mission…</button>
    <button class="tn-mi"><i class="fa-solid fa-calendar-days"></i>Calendar…</button>
    <div class="tn-menu-rule"></div>
    <button class="tn-mi is-warn" data-act="takeback"><i class="fa-solid fa-rotate-left"></i>Take back last die<kbd>−${st.face === "daily" ? "4 h" : "10 min"}</kbd></button></div>`;
}
const lockBand = () => `<div class="tn-lock"><i class="fa-solid fa-lock"></i><b>Combat</b><span>locked</span></div>`;

function classes(st) {
  return `tn ${st.shape === "Ap" ? "tn-A tn-Ap" : "tn-" + st.shape} heat-${st.heat ?? "slab"} n${st.n} face-${st.face}${st.gm ? " is-gm" : ""}${st.collapsed ? " is-collapsed" : ""}${st.combat ? " is-combat" : ""}${st.wx?.ominous ? " wx-ominous" : ""}${st.flash ? " is-flash" : ""}${st.strike ? " is-strike" : ""}`;
}

/* ───────── shape A: the bar, with the dial as its centrepiece ───────── */
const BAR = { A: { W: 796, cx: 398, cy: 92, bite: 86, wingR: 486, under: 494 }, Ap: { W: 816, cx: 408, cy: 102, bite: 96, wingR: 506, under: 514 } };
function buildA(st) {
  if (st.shape === "Ap" && st.collapsed) { const h = buildB({ ...st, shape: "B" }); h.el.classList.add("tn-from-Ap"); return h; }
  const A = BAR[st.shape] ?? BAR.A, G = GEO[st.shape] ?? GEO.A, d = dial(st, G), w = WATCHES[st.watch], next = WATCHES[(st.watch + 1) % 6];
  const root = document.createElement("div");
  root.className = classes(st);
  const B = G.box, dialHtml = `<div class="tn-dial" style="left:${A.cx - B}px;top:${A.cy - B}px;width:${B * 2}px;height:${B * 2}px">
      <svg viewBox="${-B} ${-B} ${B * 2} ${B * 2}" width="${B * 2}" height="${B * 2}">${st.collapsed ? `<circle r="${A.bite - 0.5}" class="tn-moatplate"/>` : ""}${d.svg}
        <circle r="${G.hub}" class="tn-hubdisc"/>${d.over}<circle r="3" class="tn-axle"/>
        ${st.face === "daily" ? `<path d="M-5,${-G.edge - 6}H5L0,${-G.edge + 2.5}Z" class="tn-north"/>` : ""}</svg>
      ${st.combat ? lockBand() : ""}</div>`;
  if (st.collapsed) {
    root.style.cssText = `width:${B * 2}px;height:${B * 2}px`; root.dataset.act = "collapse";
    root.innerHTML = dialHtml.replace(`left:${A.cx - B}px;top:${A.cy - B}px`, "left:0;top:0");
    return { el: root, anchor: [B, 4], center: [B, B], G, w: B * 2, h: B * 2 };
  }
  const gmBlock = st.gm
    ? `<div class="tn-sep"></div><div class="tn-gmread"><span class="tn-time">${st.time}</span><span class="tn-odds"><b>${Math.max(1, st.n)} ${Math.max(1, st.n) === 1 ? "die" : "dice"}</b><i>·</i><b>${Math.round(ODDS[st.n])}%</b></span></div>`
    : `<div class="tn-sep"></div><div class="tn-then"><span class="tn-k">Then</span><span class="tn-thenrow">${lightSvg(next.light, 15)}<b>${next.name}</b></span></div>`;
  root.style.cssText = `width:${A.W}px;height:${A.cy + B}px;--tn-w:${A.W}px;--tn-cx:${A.cx}px;--tn-cy:${A.cy}px;--tn-bite:${A.bite}px;--tn-wingr:${A.wingR}px;--tn-under:${A.under}px`;
  root.innerHTML = `
    <div class="tn-bar">
      <div class="tn-wx" data-wx></div><div class="tn-wx-scrim"></div>
      <div class="tn-wing tn-left">
        <div class="tn-grip" data-act="collapse" title="Collapse"><i></i><i></i><i></i></div>
        <div class="tn-date"><span class="tn-k">${st.date.weekday}</span><span class="tn-d">${st.date.day}<sup>${st.date.ord}</sup> ${st.date.month}</span><span class="tn-sub">${moon()}${st.date.season}</span></div>
        ${st.wx ? `<div class="tn-sep"></div><div class="tn-wxblock"><span class="tn-wxico"><i class="${st.wx.icon}"></i></span><span class="tn-wxtext"><b>${st.wx.label}</b><em>${st.wx.temperature}${st.wx.ominous ? ` <i class="fa-solid fa-skull"></i>` : ""}</em></span></div>` : ""}
      </div>
      <div class="tn-wing tn-right">
        <div class="tn-watch"><span class="tn-watchmark l-${w.light.toLowerCase()}">${lightSvg(w.light, 24)}</span><span class="tn-watchtext"><b>${w.name}</b>${chip(w.light)}</span></div>
        ${gmBlock}
      </div>
      <div class="tn-rail"></div><div class="tn-biteline"></div>
    </div>
    ${dialHtml}
    <div class="tn-under tn-under-l">${st.gm
      ? `<button class="tn-btn is-primary" data-act="time"${st.combat ? " disabled" : ""}><i class="fa-solid fa-hourglass-end"></i>Time Passes</button><button class="tn-btn" data-act="risky"${st.combat ? " disabled" : ""}>Risky</button><button class="tn-btn" data-act="dangerous"${st.combat ? " disabled" : ""}>Dangerous</button>`
      : tabs(st, ["event"])}</div>
    <div class="tn-under tn-under-r">${st.gm
      ? `<span class="tn-toggle"><button data-act="face:hourly" class="${st.face === "hourly" ? "on" : ""}">Delve</button><button data-act="face:daily" class="${st.face === "daily" ? "on" : ""}">Day</button></span><button data-act="menu" class="tn-btn is-ico${st.menu ? " on" : ""}"><i class="fa-solid fa-ellipsis"></i></button>${tabs(st, ["deadline", "event"], 1)}`
      : tabs(st, ["deadline"])}${st.menu ? menu(st) : ""}</div>`;
  return { el: root, anchor: [A.cx, 0], center: [A.cx, A.cy], G, w: A.W, h: A.cy + B, wxHost: root.querySelector("[data-wx]") };
}

/* ───────── shape B: one round instrument ───────── */
function buildB(st) {
  const G = GEO.B, d = dial(st, G), w = WATCHES[st.watch], Bx = G.box, R = G.bez, id = d.id;
  const root = document.createElement("div");
  root.className = classes(st);
  const hubHtml = `<div class="tn-hub" data-act="collapse" title="Collapse / expand" style="width:${G.hub * 2}px;height:${G.hub * 2}px"><div class="tn-wx" data-wx></div><div class="tn-wx-scrim"></div>
      <span class="tn-hubmark l-${w.light.toLowerCase()}">${lightSvg(w.light, st.gm && !st.collapsed ? 20 : 26)}</span>${st.gm && !st.collapsed ? `<span class="tn-time">${st.time}</span>` : ""}</div>`;
  if (st.collapsed) {
    const C = G.edge + 6;
    root.style.cssText = `width:${C * 2}px;height:${C * 2}px`;
    root.innerHTML = `<div class="tn-dial" style="left:0;top:0;width:${C * 2}px;height:${C * 2}px"><svg viewBox="${-C} ${-C} ${C * 2} ${C * 2}" width="${C * 2}" height="${C * 2}"><circle r="${C - 0.5}" class="tn-moatplate"/>${d.svg}
      ${st.face === "daily" ? `<path d="M-5,${-G.edge - 5}H5L0,${-G.edge + 3}Z" class="tn-north"/>` : ""}</svg>${hubHtml}<svg class="tn-over" viewBox="${-C} ${-C} ${C * 2} ${C * 2}" width="${C * 2}" height="${C * 2}">${d.over}</svg>${st.combat ? lockBand() : ""}</div>`;
    return { el: root, anchor: [C, 4], center: [C, C], G, w: C * 2, h: C * 2, wxHost: root.querySelector("[data-wx]") };
  }
  // bezel: ticks are the dial's; the band carries the date, the weather and the Watch on arcs
  const dateTxt = `${st.date.day} ${st.date.month}`;
  let bezel = `<circle r="${R - 0.5}" class="tn-bezel"/><circle r="${R - 0.5}" class="tn-bezel-line"/>`
    + `<path id="${id}d" d="${arcCW(G.edge + 6.2, 270, 350)}" fill="none"/><path id="${id}w" d="${arcCW(G.edge + 6.2, 10, 96)}" fill="none"/><path id="${id}n" d="${arcCCW(R - 5.4, 262, 98)}" fill="none"/>`
    + `<text class="tn-arc"><textPath href="#${id}d" startOffset="100%" text-anchor="end">${esc(dateTxt)}</textPath></text>`
    + (st.wx ? `<text class="tn-arc${st.wx.ominous ? " is-ominous" : ""}"><textPath href="#${id}w" startOffset="0" text-anchor="start"><tspan class="tn-arcico">${st.wx.glyph}</tspan> ${esc(st.wx.label)}</textPath></text>` : "")
    + `<text class="tn-arc tn-arc-name"><textPath href="#${id}n" startOffset="50%" text-anchor="middle">${esc(w.name)}<tspan class="tn-arc-light" dx="7">${esc(w.light)}</tspan></textPath></text>`
    + `<path d="M-6,${-R - 1}H6L0,${-R + 9}Z" class="tn-north"/>`;
  // GM collar: the four calls on arcs under the dial
  let collar = "";
  if (st.gm) {
    const cells = [["Time Passes", 44, "is-primary", "time"], ["Risky", 24, "", "risky"], ["Dangerous", 39, "", "dangerous"]];
    let a = 180 + (44 + 24 + 39 + 2.4) / 2;
    cells.forEach(([label, span, cls, act], i) => {
      const hi = a, lo = a - span; a = lo - 1.2;
      collar += `<g class="tn-cbtn ${cls}${st.combat ? " is-disabled" : ""}" data-act="${act}"><path d="${sector(G.col0, G.col1, lo, hi, 0, 1.3)}" class="tn-cplate"/>`
        + `<path id="${id}c${i}" d="${arcCCW((G.col0 + G.col1) / 2 + 4.2, hi, lo)}" fill="none"/><text class="tn-ctext"><textPath href="#${id}c${i}" startOffset="50%" text-anchor="middle">${label}</textPath></text></g>`;
    });
  }
  const H = st.gm ? Bx + G.col1 + 4 : Bx + R + 4;
  root.style.cssText = `width:${Bx * 2}px;height:${H}px`;
  root.innerHTML = `
    ${st.gm ? `<div class="tn-flag" style="left:${Bx + 62}px"><span class="tn-odds"><b>${Math.max(1, st.n)} ${Math.max(1, st.n) === 1 ? "die" : "dice"}</b><i>·</i><b>${Math.round(ODDS[st.n])}%</b></span><span class="tn-k">Risky now</span></div>
      <div class="tn-flag tn-flag2" style="left:${Bx + 70}px"><span class="tn-toggle"><button data-act="face:hourly" class="${st.face === "hourly" ? "on" : ""}">Delve</button><button data-act="face:daily" class="${st.face === "daily" ? "on" : ""}">Day</button></span><button data-act="menu" class="tn-btn is-ico${st.menu ? " on" : ""}"><i class="fa-solid fa-ellipsis"></i></button></div>` : ""}
    <div class="tn-dial" style="left:0;top:0;width:${Bx * 2}px;height:${Bx * 2}px">
      <svg viewBox="${-Bx} ${-Bx} ${Bx * 2} ${Bx * 2}" width="${Bx * 2}" height="${Bx * 2}">${collar}${bezel}${d.svg}</svg>
      ${hubHtml}
      <svg class="tn-over" viewBox="${-Bx} ${-Bx} ${Bx * 2} ${Bx * 2}" width="${Bx * 2}" height="${Bx * 2}">${d.over}</svg>
      ${st.combat ? lockBand() : ""}
    </div>
    <div class="tn-tabs" style="top:${H + 6}px">${tabs(st, ["event", "deadline"])}</div>
    ${st.menu ? menu(st) : ""}`;
  return { el: root, anchor: [Bx, Bx - R - 2], center: [Bx, Bx], G, w: Bx * 2, h: H, wxHost: root.querySelector("[data-wx]") };
}

/** Build a HUD. Returns { el, anchor, center, G, w, h, sockets:[{x,y,angle}] } in the element's own px. */
export function buildHud(state) {
  const st = { shape: "A", face: "hourly", n: 0, watch: 3, gm: false, time: "14:40", date: { weekday: "Moonday", day: 14, ord: "th", month: "Harvestide", season: "Autumn · Year 312" }, ...state };
  if (st.face === "daily" && state.watch == null) st.watch = Math.min(5, st.n);
  const h = st.shape === "B" ? buildB(st) : buildA(st);
  if (st.shape === "Ap" && st.collapsed) st.shape = "Ap";
  h.state = st;
  h.sockets = [0, 1, 2, 3, 4, 5].map((k) => { const [x, y] = pt(h.G.sock, segAngle(k)); return { x: h.center[0] + x, y: h.center[1] + y, angle: segAngle(k) }; });
  return h;
}
