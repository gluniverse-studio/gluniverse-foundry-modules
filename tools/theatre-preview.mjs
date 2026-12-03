/**
 * tools/theatre-preview.mjs — write a live preview page for Theatre's player side.
 *
 * A Theatre cut is two halves around a cover (timeline.mjs): the out-half
 * covers the screen, the scene's background is swapped (a canvas redraw), and
 * the in-half uncovers it and plays the title. A Hold rests the screen in
 * Limbo. None of it is visible in a diff, so the page drives the REAL modules —
 * never a lookalike, which would flatter whichever copy was touched last:
 *
 *   scripts/features/theatre/overlay/title-overlay.mjs   (black, bars, titles)
 *   scripts/features/theatre/overlay/cover.mjs           (the still and Limbo)
 *   scripts/features/theatre/timeline.mjs / constants.mjs / model.mjs / layout.mjs
 *   styles/gl-fonts.css, gl-tokens.css, gl-motion.css, theatre.css
 *
 * Foundry's canvas is stood in for by a 2D canvas (#board) that draws the
 * current picture cover-fitted with two "tokens" on it, and redraws after a
 * delay, as Foundry does. Pictures come from .preview/theatre/*.webp|png
 * (gitignored sample art); with none there, four are painted procedurally.
 *
 *   node tools/theatre-preview.mjs [--out=.preview/theatre.html]
 *   node tools/preview-server.mjs        # then /.preview/theatre.html
 *
 * SERVE it from the repository root: a file:// page does not execute its module
 * script, and a server rooted anywhere else cannot resolve the imports.
 *
 * Headless stills: `?scene=<cut|hold|return|limbo|rest>&style=<key>&t=<ms>`
 * plays the out-half instantly, then the in-half, and freezes every beat at
 * `t` ms into the in-half (`scene=limbo` and `rest` are the settled states;
 * `face=`, `tag=1`, `ui=1`, `stage=1`, `line=` also apply).
 *
 * Inspection hooks: window.__theatreFreeze(ms), window.__theatreCut(i),
 * window.__theatreHold(line), window.__theatreReturn(), window.__theatreLine(text).
 */
import { readdir, writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const outArg = process.argv.find((a) => a.startsWith("--out="));
const OUT = resolve(ROOT, outArg ? outArg.slice(6) : ".preview/theatre.html");

const ART_DIR = resolve(ROOT, ".preview/theatre");
let art = [];
try { art = (await readdir(ART_DIR)).filter((f) => /\.(webp|png|jpe?g)$/i.test(f)).sort(); } catch { /* none */ }

const COPY = [
  { eyebrow: "Act I", title: "Fane of the Wilds", subtitle: "Dusk · The old shrine road" },
  { eyebrow: "Three days later", title: "Night Ridge", subtitle: "The beacon at Varrow Keep" },
  { eyebrow: "Act II", title: "The Eclipse", subtitle: "When the sun went out" },
  { eyebrow: "Interlude", title: "Hollow Market", subtitle: "Midday · Lower Ward" },
];
const SHOTS = (art.length ? art : [null, null, null, null]).map((f, i) => ({
  id: `p${i}`, src: f ? `/.preview/theatre/${f}` : null, paint: i, ...COPY[i % COPY.length],
}));

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Theatre preview</title>
<link rel="stylesheet" href="/styles/gl-fonts.css">
<link rel="stylesheet" href="/styles/gl-tokens.css">
<link rel="stylesheet" href="/styles/gl-motion.css">
<link rel="stylesheet" href="/styles/theatre.css">
<style>
  /* Harness chrome only — none of this ships. */
  html, body { margin: 0; height: 100%; overflow: hidden; background: #050505; color: var(--gl-text); font-family: var(--gl-display); }
  #board { position: fixed; inset: 0; width: 100%; height: 100%; z-index: 0; display: block; }
  /* Stand-in for Stage's cast overlay, at its real z-index (1): over the cover layer, under the title overlay. */
  #stage-standin { position: fixed; inset: 0; z-index: 1; pointer-events: none; display: none; }
  #stage-standin i { position: absolute; bottom: 0; width: 15vw; height: 62vh; border-radius: 48% 48% 0 0;
    background: linear-gradient(#20242c, #0b0d11); box-shadow: 0 0 0 1px color-mix(in oklab, var(--rim, #9ab) 60%, transparent), 6px -2px 18px -6px var(--rim, #9ab); }
  #stage-standin i:nth-child(1) { left: 28vw; } #stage-standin i:nth-child(2) { left: 56vw; height: 56vh; }
  body.show-stage #stage-standin { display: block; }
  /* Stand-in for Foundry's UI column and chat sidebar at --z-index-ui (60). */
  #ui-standin { position: fixed; top: 0; right: 0; bottom: 0; width: 300px; z-index: 60; pointer-events: none; display: none;
    background: rgb(var(--gl-tint-dark) / 0.72); border-left: 1px solid var(--gl-hair); color: var(--gl-text-dim);
    font-family: var(--gl-tech); font-size: var(--gl-fs-xs); padding: 12px; box-sizing: border-box; }
  body.show-ui #ui-standin { display: block; }
  #dock { position: fixed; z-index: 200; left: 50%; top: 10px; translate: -50% 0; display: flex; flex-wrap: wrap; gap: 6px; align-items: center;
    max-width: calc(100vw - 32px); box-sizing: border-box; padding: 8px 10px; background: var(--gl-scrim); border: 1px solid var(--gl-hair);
    font-size: var(--gl-fs-sm); }
  body.still #dock { display: none; }
  #dock button, #dock select, #dock input[type=text] { font: inherit; font-size: var(--gl-fs-sm); color: var(--gl-text); background: rgb(var(--gl-tint-light) / 0.06);
    border: 1px solid rgb(var(--gl-tint-light) / 0.14); padding: 4px 8px; }
  #dock button { cursor: pointer; }
  #dock button.on { border-color: var(--gl-accent); background: color-mix(in srgb, var(--gl-accent) 28%, transparent); }
  #dock label { color: var(--gl-text-dim); display: flex; gap: 5px; align-items: center; }
  #dock .sep { width: 1px; height: 20px; background: rgb(var(--gl-tint-light) / 0.14); }
</style>
</head>
<body>
<canvas id="board"></canvas>
<div id="stage-standin"><i></i><i></i></div>
<div id="ui-standin">Foundry UI stand-in (z 60)</div>
<div id="dock">
  <span id="shots"></span><span class="sep"></span>
  <span id="styles"></span><span class="sep"></span>
  <button id="hold">Hold</button><button id="ret">Return</button>
  <input type="text" id="line" placeholder="Line over Limbo" size="18"><button id="setline">Set line</button><span class="sep"></span>
  <label>Face <select id="face"></select></label>
  <label>Motion <select id="ms"><option value="0.6">reduced</option><option value="1" selected>default</option><option value="1.4">cinematic</option></select></label>
  <label>Redraw <select id="rd"><option value="300">0.3 s</option><option value="900" selected>0.9 s</option><option value="2500">2.5 s</option></select></label>
  <label><input type="checkbox" id="tg"> Tag</label>
  <label><input type="checkbox" id="sg"> Stage cast</label>
  <label><input type="checkbox" id="ui"> UI</label>
</div>
<script type="module">
import { TitleOverlay } from "/scripts/features/theatre/overlay/title-overlay.mjs";
import { CoverLayer } from "/scripts/features/theatre/overlay/cover.mjs";
import { inHalf, outHalf, scaleHalf, coversWithStill } from "/scripts/features/theatre/timeline.mjs";
import { FACES, FACE_KEYS, STYLES } from "/scripts/features/theatre/constants.mjs";
import { averageLinear, limboHue } from "/scripts/features/theatre/layout.mjs";

const SHOTS = ${JSON.stringify(SHOTS)};
const q = new URLSearchParams(location.search);
const board = document.getElementById("board");
const ctx = board.getContext("2d");
const overlay = new TitleOverlay({ root: document.body });
const cover = new CoverLayer({ root: document.body });
overlay.mount(); cover.mount();

/* ── pictures ── */
const PAINT = [
  ["#f2a65a", "#7a3b5e", "#1d1530", "#2c1d1a"],   // dusk shrine
  ["#0d1b33", "#24406d", "#0a0f1c", "#141c26"],   // night ridge
  ["#120d08", "#3a2412", "#e0a040", "#0b0806"],   // eclipse
  ["#c8d6c0", "#6f8f64", "#2e4630", "#3c3122"],   // market
];
function paint(i) {
  const c = document.createElement("canvas"); c.width = 1600; c.height = 900;
  const g = c.getContext("2d"); const [a, b, d, e] = PAINT[i % PAINT.length];
  const sky = g.createLinearGradient(0, 0, 0, 900); sky.addColorStop(0, a); sky.addColorStop(0.55, b); sky.addColorStop(1, d);
  g.fillStyle = sky; g.fillRect(0, 0, 1600, 900);
  if (i % 4 === 2) { g.fillStyle = "#000"; g.beginPath(); g.arc(1050, 300, 120, 0, 7); g.fill(); g.strokeStyle = "#ffd27a"; g.lineWidth = 6; g.stroke(); }
  else { g.fillStyle = "rgba(255,255,255,0.75)"; g.beginPath(); g.arc(1150, 230, 46, 0, 7); g.fill(); }
  g.fillStyle = e;
  g.beginPath(); g.moveTo(0, 900); for (let x = 0; x <= 1600; x += 80) g.lineTo(x, 610 + Math.sin(x / 140 + i) * 60 + Math.sin(x / 47) * 18); g.lineTo(1600, 900); g.fill();
  g.fillStyle = "rgba(0,0,0,0.35)";
  for (let k = 0; k < 7; k++) g.fillRect(180 + k * 190, 520 - (k % 3) * 40, 70, 380);
  return c;
}
const pictures = await Promise.all(SHOTS.map(async (s) => {
  if (!s.src) return paint(s.paint);
  const img = new Image(); img.src = s.src; await img.decode().catch(() => {}); return img;
}));
const hueOf = (i) => {
  const c = document.createElement("canvas"); c.width = c.height = 32; const g = c.getContext("2d");
  g.drawImage(pictures[i], 0, 0, 32, 32); return limboHue(averageLinear(g.getImageData(0, 0, 32, 32).data));
};

let onAir = 0, limbo = null, token = 0;
function drawBoard(i) {
  board.width = innerWidth * devicePixelRatio; board.height = innerHeight * devicePixelRatio;
  const p = pictures[i]; const W = board.width, H = board.height;
  const s = Math.max(W / (p.width || 1600), H / (p.height || 900));
  ctx.fillStyle = "#0b0c0f"; ctx.fillRect(0, 0, W, H);
  ctx.drawImage(p, (W - p.width * s) / 2, (H - p.height * s) / 2, p.width * s, p.height * s);
  // two tokens, so a still visibly freezes the scene
  for (const [x, y, c] of [[0.38, 0.72, "#d9b15b"], [0.6, 0.68, "#7fb0d9"]]) {
    ctx.beginPath(); ctx.arc(W * x, H * y, H * 0.045, 0, 7); ctx.fillStyle = c; ctx.fill(); ctx.lineWidth = 3 * devicePixelRatio; ctx.strokeStyle = "#111"; ctx.stroke();
  }
}
const capture = () => { const c = document.createElement("canvas"); c.width = board.width; c.height = board.height; c.getContext("2d").drawImage(board, 0, 0); return c; };
const k = () => Number(document.getElementById("ms").value) || 1;
const face = () => FACES[document.getElementById("face").value] ?? FACES.gsflex;
const tag = (i) => (document.getElementById("tg").checked ? SHOTS[i].title : null);
const redraw = () => Number(document.getElementById("rd").value) || 900;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* ── the same two halves main.mjs plays ── */
async function cut(i, style, { instantOut = false } = {}) {
  const mine = ++token; const fromLimbo = !!limbo; const s = k();
  let st = style; let still = null;
  if (!fromLimbo && coversWithStill(st)) { still = capture(); if (!still) st = "centre"; }
  const out = scaleHalf(outHalf(st, { fromLimbo }), s);
  if (still) cover.showStill(still);
  overlay.playOut(out, { startAt: instantOut ? performance.now() - out.total - 1 : performance.now(), scale: s });
  if (!instantOut) await wait(out.cover);
  if (!coversWithStill(st)) cover.dropLimbo();
  drawBoard(i);                                  // the redraw under the cover
  if (!instantOut) await wait(redraw());
  if (mine !== token) return;
  onAir = i; limbo = null;
  const inn = scaleHalf(inHalf(st, { letters: SHOTS[i].title.length }), s);
  const t0 = performance.now();
  overlay.playIn(inn, { style: st, title: SHOTS[i], face: face(), tag: tag(i) }, { startAt: t0, scale: s });
  if (cover.hasStill) cover.reveal("still", inn.reveal, { startAt: t0 });
  else if (cover.hasLimbo) cover.reveal("limbo", inn.reveal, { startAt: t0 });
  setStage();
}
async function hold(line = "", style = currentStyle, { instantOut = false } = {}) {
  if (limbo) { limbo.line = line; cover.setLine(line, { face: face(), scale: k() }); return; }
  const mine = ++token; const s = k();
  limbo = { from: onAir, line, hue: hueOf(onAir) };
  const out = scaleHalf(outHalf(style), s);
  const still = out.still ? capture() : null;
  if (still) cover.showStill(still);
  overlay.playOut(out, { startAt: performance.now(), scale: s });
  if (!instantOut) await wait(out.cover);
  if (mine !== token) return;
  cover.showLimbo({ hue: limbo.hue, line, face: face(), scale: s, fade: out.still && !still });
  const inn = scaleHalf(inHalf(style, { toLimbo: true }), s);
  const t0 = performance.now();
  overlay.playIn(inn, { style, title: null, tag: null }, { startAt: t0, scale: s });
  if (cover.hasStill) cover.reveal("still", inn.reveal, { startAt: t0 });
  if (inn.line) cover.showLine({ at: inn.line.at, dur: inn.line.dur, startAt: t0 });
  setStage();
}
function setStage() {
  document.getElementById("stage-standin").style.setProperty("--rim", limbo ? limbo.hue : "#c9d3de");
}

/* ── dock ── */
let currentStyle = q.get("style") && STYLES.includes(q.get("style")) ? q.get("style") : "centre";
const fsel = document.getElementById("face");
for (const kf of FACE_KEYS) fsel.append(new Option(kf, kf, false, kf === (q.get("face") ?? "gsflex")));
const shotsEl = document.getElementById("shots");
SHOTS.forEach((s, i) => { const b = document.createElement("button"); b.textContent = String(i + 1); b.title = s.title; b.onclick = () => cut(i, currentStyle); shotsEl.append(b); });
const stylesEl = document.getElementById("styles");
for (const st of STYLES) {
  const b = document.createElement("button"); b.textContent = st; b.classList.toggle("on", st === currentStyle);
  b.onclick = () => { currentStyle = st; for (const x of stylesEl.children) x.classList.toggle("on", x === b); };
  stylesEl.append(b);
}
document.getElementById("hold").onclick = () => hold(document.getElementById("line").value, currentStyle);
document.getElementById("ret").onclick = () => { if (limbo) cut(limbo.from, currentStyle); };
document.getElementById("setline").onclick = () => { if (limbo) hold(document.getElementById("line").value); };
document.getElementById("line").onkeydown = (e) => { if (e.key === "Enter" && limbo) hold(e.target.value); };
const tog = (id, cls) => { const el = document.getElementById(id); el.checked = q.get(id === "sg" ? "stage" : id === "ui" ? "ui" : "tag") === "1"; document.body.classList.toggle(cls, el.checked); el.onchange = () => document.body.classList.toggle(cls, el.checked); };
tog("sg", "show-stage"); tog("ui", "show-ui"); tog("tg", "show-tag");
addEventListener("resize", () => drawBoard(onAir));

/* ── inspection ── */
window.__theatreFreeze = (ms) => {
  for (const a of document.getAnimations()) {
    if (a.effect?.getComputedTiming?.().iterations === Infinity) { a.pause(); a.currentTime = 4000; continue; }
    a.pause(); a.currentTime = Math.max(0, ms);
  }
};
window.__theatreCut = (i) => cut(i, currentStyle);
window.__theatreHold = (line) => hold(line ?? "", currentStyle);
window.__theatreReturn = () => limbo && cut(limbo.from, currentStyle);
window.__theatreLine = (text) => limbo && hold(text);

drawBoard(0);
const scene = q.get("scene");
const t = Number(q.get("t") ?? 1800);
const line = q.get("line") ?? "Three days later";
if (scene) {
  document.body.classList.add("still");
  if (scene === "rest") { overlay.settle({ tag: tag(0) }); }
  else if (scene === "limbo") { limbo = { from: 0, line, hue: hueOf(0) }; cover.showLimbo({ hue: limbo.hue, line, face: face(), settle: true }); setStage(); }
  else if (scene === "cut") { await cut(1, currentStyle, { instantOut: true }); window.__theatreFreeze(t); }
  else if (scene === "hold") { await hold(line, currentStyle, { instantOut: true }); window.__theatreFreeze(t); }
  else if (scene === "return") {
    limbo = { from: 0, line, hue: hueOf(0) }; cover.showLimbo({ hue: limbo.hue, line, face: face(), settle: true });
    await cut(2, currentStyle, { instantOut: true }); window.__theatreFreeze(t);
  }
  document.body.dataset.ready = "1";
}
</script>
</body>
</html>
`;

await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, html);
console.log(`theatre-preview: wrote ${OUT} (${SHOTS.length} pictures${art.length ? "" : ", painted"})`);
