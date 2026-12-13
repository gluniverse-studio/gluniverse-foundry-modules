#!/usr/bin/env node
/**
 * Initiative tracker — turn-change magic move preview.
 *
 * Writes a page that renders the rail with the REAL card markup
 * (`renderCombatantCard`) against the REAL stylesheets and advances turns
 * through the REAL `captureItemRects` / `animateTurnChange`. The move is the
 * feature, so a still cannot judge it: use the slow-motion tier and watch the
 * frame resize, the art rise out of it on its own path, and the type re-flow.
 *
 *   node tools/initiative-preview.mjs --out=.preview/initiative.html
 *   node tools/preview-server.mjs 8955
 *
 * SERVE IT. A file:// page does not execute its module script.
 *
 * The page exposes `__initiativeStep(delta)` and `__initiativeInterrupt()` for
 * headless drivers; the latter re-renders mid-move, which must continue from
 * where every layer is rather than snapping. `__initiativeReturn()` brings the
 * delayed card back as the acting one (with `?delayed=1`).
 *
 * States: `?states=1` starts with a guard break, a dying creature and a boss.
 * `?states=all` adds conditions, a delayed card, an ad hoc entry, a defeated
 * creature and a stable 5e death-save card. `?gm=1` draws the GM's rail (card
 * controls, visibility markers, turn controls). `?count=10` fills the order to
 * ten, for the fit on a short screen. Delayed cards dock under the stack.
 *
 * Art: the default cast is drawn figures with a face-frame entry each, so the
 * eye band is the real `eyeFrames`. `--cast=<file.json>` swaps in a cast kept
 * outside the repo (`[{id,name,initiative,disposition,portrait,entry,...}]`,
 * portraits as URLs the page can reach) for captures on real art.
 *
 * Skins: `?skin=aegis` (or the switcher) stamps `data-gl-skin` on the rail
 * root exactly as the feature does, so styles/initiative-aegis.css applies.
 *
 * Arrival: "Cinematic arrival" lays out stand-in intro cards across the screen,
 * then hands their rects to the REAL `playArrival` — the same call the rail
 * makes when combat-intro's handoff lands. `__initiativeArrival()` runs it
 * headless; `__initiativeSeek(f)` parks it like the turn change.
 */

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = new URL("../", import.meta.url);
const args = process.argv.slice(2);
const flag = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const out = new URL(flag("out") ?? ".preview/initiative.html", ROOT);

const figure = (bg, fg) =>
  "data:image/svg+xml," + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 160"><rect width="120" height="160" fill="${bg}"/>` +
    `<circle cx="62" cy="46" r="20" fill="${fg}"/><path d="M22 160c0-40 18-72 40-72s40 32 40 72z" fill="${fg}"/>` +
    `<rect x="50" y="40" width="7" height="4" fill="${bg}"/><rect x="67" y="40" width="7" height="4" fill="${bg}"/></svg>`
  );

// The drawn figure's head and eyes, as the face locator would report them.
const FIGURE_ENTRY = { k: "s", w: 120, h: 160, b: [42 / 120, 26 / 160, 40 / 120, 40 / 160], e: [62 / 120, 42 / 160] };
const drawn = (bg, fg) => ({ portrait: figure(bg, fg), entry: FIGURE_ENTRY });

let COMBATANTS = [
  { id: "a", name: "Seri Valen", initiative: 24, disposition: "friendly", hp: [38, 52], ...drawn("#1d3246", "#6fa8d6") },
  { id: "b", name: "Hollow Knight", initiative: 21, disposition: "hostile", ...drawn("#3a1d24", "#d66f86") },
  { id: "c", name: "Brakka", initiative: 17, disposition: "friendly", hp: [44, 60], ...drawn("#1f3a2a", "#78d69a") },
  { id: "d", name: "Goblin Warrior", initiative: 12, disposition: "hostile", hp: [9, 46], ...drawn("#3a311d", "#d6b46f") },
  { id: "e", name: "Unnamed Shade", initiative: 9, disposition: "neutral", mystery: true, ...drawn("#24262e", "#8a8fa0") },
  { id: "f", name: "Ilsa", initiative: 5, disposition: "friendly", hp: [14, 40], ...drawn("#2b1d3a", "#a98ad6") },
  { id: "i", name: "Marsh Stalker", initiative: 4, disposition: "hostile", ...drawn("#22331f", "#9cc46a") },
  { id: "j", name: "Quartermaster Oru", initiative: 3, disposition: "friendly", hp: [27, 36], ...drawn("#33291c", "#d6a06f") },
  { id: "k", name: "Dock Bruiser", initiative: 2, disposition: "hostile", hp: [22, 58], ...drawn("#30202c", "#c98ab8") },
  { id: "l", name: "Lantern Wisp", initiative: 1, disposition: "neutral", ...drawn("#1c2f33", "#7fd0d6") }
];
let DELAYED_CAST = [{ id: "g", name: "Varro the Patient", initiative: 14, disposition: "friendly", hp: [31, 48], ...drawn("#1d2f3a", "#6fc7d6") }];
if (flag("cast")) {
  const cast = JSON.parse(await readFile(flag("cast"), "utf8"));
  COMBATANTS = cast.filter(c => !c.delayed);
  DELAYED_CAST = cast.filter(c => c.delayed);
}

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Initiative magic move</title>
<link rel="stylesheet" href="/styles/gl-fonts.css">
<link rel="stylesheet" href="/styles/gl-tokens.css">
<link rel="stylesheet" href="/styles/gl-motion.css">
<link rel="stylesheet" href="/styles/initiative.css">
<link rel="stylesheet" href="/styles/initiative-aegis.css">
<style>
  body { margin: 0; min-height: 100vh; background: radial-gradient(ellipse at 30% 20%, #26324a, var(--gl-ink-0) 70%); color: var(--gl-text); font-family: var(--gl-display); }
  .panel { position: fixed; left: 16px; top: 16px; display: grid; gap: 8px; max-width: 360px; }
  .panel button, .panel select { padding: 8px 10px; font: inherit; background: var(--gl-ink-2); color: var(--gl-text); border: 1px solid var(--gl-line); cursor: pointer; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; }
  .err { color: #f88; white-space: pre-wrap; font: 12px var(--gl-tech); }
  .intro-stand { position: fixed; z-index: calc(var(--gl-z-hud) + 2); display: grid; align-content: end; padding: 10px; box-sizing: border-box; background: var(--gl-ink-2) center / cover no-repeat; box-shadow: inset 0 0 0 1px var(--gl-line-strong); font: 700 13px var(--gl-tech); letter-spacing: 0.1em; text-transform: uppercase; color: var(--gl-text-bright); transition: opacity var(--gl-d-quick) var(--gl-ease); }
  .intro-stand b { font: 800 34px var(--gl-display); }
</style>
</head>
<body>
<div class="panel">
  <strong>INITIATIVE / MAGIC MOVE</strong>
  <div class="row">
    <button id="prev">Prev turn</button><button id="next">Next turn</button><button id="interrupt">Next + interrupt</button>
  </div>
  <div class="row">
    <select id="tier">
      <option value="1">Default speed</option>
      <option value="4">Slow motion (4x)</option>
      <option value="10">Very slow (10x)</option>
      <option value="0">Motion: none</option>
    </select>
    <select id="edge"><option value="right">Right rail</option><option value="left">Left rail</option></select>
    <select id="window"><option value="all">Whole order (card wraps to next round)</option><option value="4">Window of 4 (cards leave)</option></select>
    <select id="skin"><option value="etched">Cutline</option><option value="aegis">Aegis Fallen</option></select>
  </div>
  <div class="row">
    <button id="arrival">Cinematic arrival</button>
    <button id="break">Toggle guard break on #3</button>
    <button id="dying">Toggle dying on #4</button>
    <button id="boss">Toggle boss on #2</button>
  </div>
  <div class="err" id="err"></div>
</div>
<script type="module">
const err = document.querySelector("#err");
window.addEventListener("error", e => { err.textContent += (e.error?.stack ?? e.message) + "\\n"; });
const labels = {};
const manifest = await fetch("/module.json").then(r => r.json());
for (const lang of manifest.languages) Object.assign(labels, await fetch("/" + lang.path).then(r => r.ok ? r.json() : {}).catch(() => ({})));
const localize = key => labels[key] ?? key;
const format = (key, data = {}) => localize(key).replace(/{(\\w+)}/g, (_, k) => data[k] ?? "");
const params = new URLSearchParams(location.search);
const skinSelect = document.querySelector("#skin");
skinSelect.value = params.get("skin") === "aegis" ? "aegis" : "etched";
if (params.get("edge") === "left") document.querySelector("#edge").value = "left";
const isGM = params.get("gm") === "1";
const settingValues = { "init.skin": skinSelect.value };
globalThis.game = { user: { isGM, id: "preview" }, system: { id: "none" }, combat: null, modules: { get: () => null }, settings: { get: (_m, key) => settingValues[key] }, i18n: { localize, format } };
globalThis.Hooks = { on() {}, off() {}, callAll() {} };
globalThis.ui = { notifications: { warn: console.warn, error: console.error } };
globalThis.foundry = { applications: { api: {} } };

const { GLUniverseInitiativeOverlay } = await import("/scripts/features/initiative/gluniverse-initiative.mjs");
const { eyeFrames, hpTone, nextCandidate, stripBoxes } = await import("/scripts/features/initiative/cutline.mjs");
const COUNT = Math.max(2, Number(params.get("count")) || 6);
const COMBATANTS = ${JSON.stringify(COMBATANTS)}.slice(0, COUNT);
const DELAYED_CAST = ${JSON.stringify(DELAYED_CAST)};
// The eye band, exactly as the rail's autoPortraitFrame makes it from a
// face-frame entry; and a reading as hpReading hands it over.
// as: the card's own state (boss, delayed, defeated): the band is composed for
// the box that row draws in, on the edge the rail is on, as buildCombatantCard does.
const frameOf = (c, as = {}) => {
  const f = c.entry ? eyeFrames(c.entry, { dpr: devicePixelRatio || 1, edge: document.querySelector("#edge").value, boxes: stripBoxes(as) }) : null;
  return f ? { ...f, auto: true } : null;
};
const hpOf = (c, hidden) => !c.hp ? (c.hpHidden || hidden ? { hidden: true } : null)
  : { value: c.hp[0], max: c.hp[1], ratio: c.hp[0] / c.hp[1], tone: hpTone(c.hp[0] / c.hp[1]) };
const visible = () => { const v = document.querySelector("#window").value; return v === "all" ? COMBATANTS.length : Number(v); };
const overlay = new GLUniverseInitiativeOverlay();
const root = document.createElement("div");
root.id = "gluni-initiative";
document.body.append(root);
overlay.root = root;
const states = { break: new Set(), dying: new Set(), boss: new Set() };
// ?states=1 starts with guard break on #3, dying on #4 and a boss on #2, for
// headless contact sheets of the danger states.
const allStates = params.get("states") === "all";
if (params.get("states") === "1" || allStates) { states.break.add("c"); states.dying.add("d"); states.boss.add("b"); }
// The rest of ?states=all: what the view model hands the card for each.
const extras = !allStates ? {} : {
  a: { conditions: [{ name: "Frightened", value: 2, text: "Frightened 2" }, { name: "Off-Guard", value: null, text: "Off-Guard" }] },
  f: { dying: { kind: "deathsaves", successes: 3, failures: 1, max: 3, stable: true, severity: "low" } },
  e: { defeated: true }
};
const DELAYED = allStates || params.get("delayed") === "1" ? DELAYED_CAST : [];
const ADHOC = allStates ? { id: "h", name: "Collapsing Ceiling", initiative: 10, disposition: "neutral", adhoc: { type: "hazard", label: "Hazard", icon: "fa-solid fa-triangle-exclamation", oneShot: true, round: 2 } } : null;
// GM view: one combatant set to Hide and the shade shown as the GM sees it.
const gmModes = isGM ? { f: "hidden", e: "mystery" } : {};
// turn counts every turn taken, so the round falls out of it. Keys follow the
// tracker's own scheme (combatant:<id>:round:<offset>, separator:<round>:offset:<n>).
let turn = 0;
let tick = 0;
let lastRound = 0;
let N = COMBATANTS.length;

function railFor(total) {
  const current = total % N;
  const round = Math.floor(total / N) + 1;
  const list = [];
  let hasNext = false;
  const separators = new Set();
  for (let i = 0; i < visible(); i++) {
    const abs = current + i;
    const offset = Math.floor(abs / N);
    const c = COMBATANTS[abs % N];
    if (offset > 0 && !separators.has(offset)) {
      separators.add(offset);
      list.push({ type: "separator", key: "separator:" + (round + offset) + ":offset:" + offset, round: round + offset });
    }
    const mystery = Boolean(c.mystery) && !isGM;
    const boss = states.boss.has(c.id) || c.boss ? { tier: c.boss?.tier ?? "greater", turns: c.boss?.turns ?? 2 } : null;
    const defeated = Boolean(c.defeated ?? extras[c.id]?.defeated);
    const next = nextCandidate({ id: c.id, defeated }, COMBATANTS[current].id, hasNext);
    if (next) hasNext = true;
    list.push({
      type: "combatant", id: c.id, key: "combatant:" + c.id + ":round:" + offset, active: i === 0, next, delayed: false,
      roundOffset: offset, mystery, gmVisibilityMode: gmModes[c.id] ?? "auto", defeated: false,
      disposition: mystery ? "secret" : c.disposition, adhoc: null, guardBroken: states.break.has(c.id),
      breakGauge: allStates && c.id === "b" ? { value: 2, max: 3, mode: "segmented", ratio: 2 / 3 } : null,
      dying: states.dying.has(c.id) ? { kind: "pf2e", value: 2, max: 4, severity: "high", stable: false } : null,
      conditions: c.conditions ?? null, boss, bossTurn: null, name: mystery ? localize("GLUNI.Unknown") : c.name,
      initiative: c.initiative, portrait: mystery ? null : c.portrait,
      portraitFrame: mystery ? null : frameOf(c, { boss, defeated, next }), hp: mystery ? null : hpOf(c, c.disposition === "hostile" && !isGM),
      canEndTurn: i === 0 && c.disposition === "friendly",
      ...(c.dying ? { dying: c.dying } : {}), ...(c.guardBroken ? { guardBroken: true } : {}), ...(c.defeated ? { defeated: true } : {}),
      ...(extras[c.id] ?? {})
    });
    if (ADHOC && c.id === "d" && offset === 0) {
      const nextAdhoc = !hasNext;
      hasNext = true;
      list.push({ type: "combatant", id: ADHOC.id, next: nextAdhoc, key: "combatant:" + ADHOC.id + ":round:0", active: false, delayed: false, roundOffset: 0,
        mystery: false, gmVisibilityMode: "auto", defeated: false, disposition: ADHOC.disposition, adhoc: ADHOC.adhoc,
        guardBroken: false, breakGauge: null, dying: null, conditions: null, boss: null, bossTurn: null, name: ADHOC.name,
        initiative: ADHOC.initiative, portrait: null, portraitFrame: null, hp: null, canEndTurn: false });
    }
  }
  const delayed = DELAYED.map(c => ({ type: "combatant", id: c.id, key: "combatant:" + c.id + ":round:0", active: false, delayed: true,
    roundOffset: 0, mystery: false, gmVisibilityMode: "auto", defeated: false, disposition: c.disposition, adhoc: null,
    guardBroken: false, breakGauge: null, dying: null, conditions: null, boss: null, bossTurn: null, name: c.name,
    initiative: c.initiative, portrait: c.portrait, portraitFrame: frameOf(c, { delayed: true, boss: c.boss ?? null, defeated: Boolean(c.defeated) }), hp: hpOf(c, false), canEndTurn: false,
    ...(c.boss ? { boss: c.boss } : {}), ...(c.defeated ? { defeated: true } : {}) }));
  return { list, round, delayed, order: { index: current + 1, count: N } };
}

function render(animate, turnAdvanced = true) {
  const edge = document.querySelector("#edge").value;
  settingValues["init.skin"] = skinSelect.value;
  root.className = ["gluni-initiative", "gluni-initiative--" + edge, isGM ? "gluni-initiative--gm" : "gluni-initiative--player"].join(" ");
  root.style.top = (Number(params.get("top")) || 80) + "px";
  root.style.setProperty("--gl-motion-scale", document.querySelector("#tier").value);
  overlay.applySkin();
  const { list, round, delayed, order } = railFor(turn);
  // The real renderMarkup: header (round plate) + rail, as the feature draws it.
  const markup = overlay.renderMarkup({ round, started: true }, { normal: list, delayed, order }, {});
  const snapshots = animate ? overlay.captureItemRects() : new Map();
  overlay._railMotion.clear();
  root.innerHTML = markup;
  // The same read and write the feature's render makes after a rebuild.
  overlay.applyFloatingControls(overlay.measureFloatingControls());
  if (animate) overlay.animateTurnChange(snapshots, { edge, roundDelta: Math.max(0, round - lastRound), turnAdvanced });
  if (animate) overlay.playRoundTurn(lastRound, round);
  overlay.lastActiveKey = list.find(item => item.active)?.key ?? null;
  lastRound = round;
}

window.__initiativeStep = delta => { turn = Math.max(0, turn + delta); render(true, delta > 0); };
window.__initiativeInterrupt = () => { tick++; render(true); };
// A delayed card comes back as the acting one (the rail's Return): it leaves the
// dock through the screen edge and enters at the top, never across the stack.
window.__initiativeReturn = () => {
  const card = DELAYED.shift();
  if (!card) return false;
  COMBATANTS.splice(turn % N, 0, card);
  N = COMBATANTS.length;
  render(true, false);
  return true;
};
// Pause the live move and park it at a fraction of its length (0..1). The
// screen-edge exits run on their own timeline, so they are parked at the same
// moment in milliseconds.
window.__initiativeSeek = fraction => {
  const timeline = overlay._arrivalTimeline ?? overlay._magicTimeline;
  if (!timeline) return false;
  const ms = timeline.duration * fraction;
  const exits = overlay._leaveTimeline;
  if (exits && !exits.completed) {
    exits.pause();
    exits.seek(Math.min(ms, exits.duration));
  }
  timeline.pause();
  timeline.seek(ms);
  return true;
};
// For frame-by-frame capture: how long the live move is, and a way to let it settle.
window.__dur = () => (overlay._arrivalTimeline ?? overlay._magicTimeline)?.duration ?? 0;
window.__initiativeFinish = () => { for (const tl of [overlay._leaveTimeline, overlay._arrivalTimeline, overlay._magicTimeline]) tl?.complete?.(); };
document.querySelector("#next").onclick = () => window.__initiativeStep(1);
document.querySelector("#prev").onclick = () => window.__initiativeStep(-1);
document.querySelector("#interrupt").onclick = () => {
  window.__initiativeStep(1);
  const scale = Number(document.querySelector("#tier").value) || 1;
  setTimeout(() => window.__initiativeInterrupt(), 260 * scale);
};
// Stand-in intro cards: a row across the middle of the screen, sorted the way
// the intro leaves them, then handed to the real playArrival. The last one has
// no rect, so it shows the edge entry a card without one takes.
window.__initiativeArrival = ({ hold = false } = {}) => {
  document.querySelectorAll(".intro-stand").forEach(node => node.remove());
  turn = 0;
  lastRound = 1;
  const listed = COMBATANTS.slice(0, visible());
  const width = Math.min(150, (innerWidth - 120) / listed.length - 14);
  const height = width * 1.45;
  const left0 = (innerWidth - listed.length * (width + 14)) / 2;
  const cards = listed.map((c, i) => {
    const rect = { left: left0 + i * (width + 14), top: innerHeight / 2 - height / 2, width, height };
    const stand = document.createElement("div");
    stand.className = "intro-stand";
    Object.assign(stand.style, { left: rect.left + "px", top: rect.top + "px", width: width + "px", height: height + "px" });
    if (c.portrait) stand.style.backgroundImage = 'url("' + c.portrait + '")';
    stand.innerHTML = "<b>" + c.initiative + "</b>" + (c.mystery ? localize("GLUNI.Unknown") : c.name);
    document.body.append(stand);
    return { combatantId: c.id, rect: i === listed.length - 1 ? null : rect, stand };
  });
  const go = () => {
    cards.forEach(card => card.stand.remove());
    render(false);
    return overlay.playArrival(cards.map(({ combatantId, rect }) => ({ combatantId, rect })));
  };
  if (hold) return cards.length;
  return new Promise(resolve => setTimeout(() => resolve(go()), 700));
};
document.querySelector("#arrival").onclick = () => window.__initiativeArrival();
const toggle = (set, id) => { set.has(id) ? set.delete(id) : set.add(id); render(false); };
document.querySelector("#break").onclick = () => toggle(states.break, "c");
document.querySelector("#dying").onclick = () => toggle(states.dying, "d");
document.querySelector("#boss").onclick = () => toggle(states.boss, "b");
skinSelect.onchange = () => {
  const url = new URL(location.href);
  url.searchParams.set("skin", skinSelect.value);
  history.replaceState(null, "", url);
  render(false);
};
document.querySelector("#tier").onchange = () => root.style.setProperty("--gl-motion-scale", document.querySelector("#tier").value);
document.querySelector("#edge").onchange = () => render(false);
document.querySelector("#window").onchange = () => render(false);
render(false);
// ?step=1&seek=0.5 plays one turn change and parks it, for headless stills.
if (params.has("step")) {
  window.__initiativeStep(Number(params.get("step")) || 1);
  if (params.has("seek")) window.__initiativeSeek(Math.min(1, Math.max(0, Number(params.get("seek")) || 0)));
}
// The real overlay, for headless drivers (card drag, status ghosts, scale probes).
window.__initiativeOverlay = overlay;
window.__initiativeReady = true;
</script>
</body>
</html>
`;

await mkdir(dirname(fileURLToPath(out)), { recursive: true });
await writeFile(out, html);
console.log(`wrote ${fileURLToPath(out)}`);
