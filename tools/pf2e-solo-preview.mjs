#!/usr/bin/env node
/**
 * Solo Monsters — preview. Draws the initiative rail with the REAL card markup
 * (the rail's own `renderMarkup`) and the solo's strip from the REAL view
 * (`railModel` / `railHTML`), plus the GM's console, the legendary-action
 * prompt and the profile window, all over the shipped stylesheets.
 *
 *   node tools/pf2e-solo-preview.mjs && node tools/preview-server.mjs
 *
 * then `/.preview/solo.html`. SERVE IT: a file:// page does not run modules.
 *
 *   ?as=player|gm|stream   whose rail (the stream login is a player here: no truth)
 *   ?edge=left             the left rail
 *   ?found=cold,...        found weak point ids (default: cold)
 *   ?phase=1               Second Bloom entered
 *   ?ribs=0                Open Ribs closed
 *   ?broken=1              the rail's Broken (the pool goes blocked)
 *   ?hit=cold              a weak point flashing from a fresh hit
 *   ?panel=console|prompt|profile|none   the window beside the rail (default console for gm)
 *   ?scale=1.3             the Interface Scale (global), to check the prompt docks when zoomed
 */

import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = new URL("../", import.meta.url);
const args = process.argv.slice(2);
const flag = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const out = new URL(flag("out") ?? ".preview/solo.html", ROOT);

const figure = (bg, fg) =>
  "data:image/svg+xml," + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 160"><rect width="120" height="160" fill="${bg}"/>` +
    `<circle cx="62" cy="46" r="20" fill="${fg}"/><path d="M22 160c0-40 18-72 40-72s40 32 40 72z" fill="${fg}"/>` +
    `<rect x="50" y="40" width="7" height="4" fill="${bg}"/><rect x="67" y="40" width="7" height="4" fill="${bg}"/></svg>`
  );
const ENTRY = { k: "s", w: 120, h: 160, b: [42 / 120, 26 / 160, 40 / 120, 40 / 160], e: [62 / 120, 42 / 160] };

const CAST = [
  { id: "a", name: "Aaron", initiative: 24, disposition: "friendly", hp: [96, 128], portrait: figure("#1d3246", "#6fa8d6") },
  { id: "s", name: "The Brother", initiative: 21, disposition: "hostile", solo: true, portrait: figure("#1f2a1d", "#8fd66f") },
  { id: "c", name: "Brakka", initiative: 17, disposition: "friendly", hp: [101, 140], portrait: figure("#3a311d", "#d6b46f") },
  { id: "d", name: "Ilsa", initiative: 12, disposition: "friendly", hp: [60, 104], portrait: figure("#2b1d3a", "#a98ad6") },
  { id: "e", name: "Vital", initiative: 9, disposition: "friendly", hp: [88, 112], portrait: figure("#1c2f33", "#7fd0d6") },
];

// The Brother's solo sections, as the importer reads them (docs/SOLO.md).
const BROTHER = `# The Brother
## Actions
### Stolen Voice
Sets: Open Ribs

### Bloom Burst
Recharge: 1d4
Sets: Open Ribs

## Break Gauge
Pips: 6

### Cold
On: damage cold
Icon: cold
Hint: Cold slows it.

### The hive panics
On: damage sonic
On: action demoralize
On: condition frightened
Icon: fear
Hint: Loud noise and real threats make the hive flinch.

### Open Ribs
On: strike ranged
While: Open Ribs
Icon: heart
Hint: The bloom in its chest, exposed only while the ribs are open.

### The Seed
On: manual
Icon: seed
Hint: Vital's Voice, or cutting a Seed out of an ally.

## States
### Open Ribs
Public: yes
Ends: start of its turn
Hint: The green goes bright and the petals spread.

## Legendary Actions
Pool: 3
Blocked: broken, grabbed, restrained
XP: ×2
Option: Stride
Option: Step
Option: Climb
Option: Strike Root-Hand -5
Option: Strike Cord Lash -4
Option: Strike Spore Spit -5
Option: Stolen Voice

## Phases
### Second Bloom
At: HP 107
Speed: 40 feet
Reach: Root-Hand 15
Recharge: Bloom Burst 1d2
Gauge: 8, refill

### Not Yet
At: manual
HP: 60
`;

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Solo Monsters</title>
<link rel="stylesheet" href="/styles/gl-fonts.css">
<link rel="stylesheet" href="/styles/gl-tokens.css">
<link rel="stylesheet" href="/styles/gl-motion.css">
<link rel="stylesheet" href="/styles/initiative.css">
<link rel="stylesheet" href="/styles/pf2e-solo.css">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css">
<style>
  body { margin: 0; min-height: 100vh; background: radial-gradient(ellipse at 30% 20%, #2a3326, #0d0f0c 70%); color: #eee; font-family: system-ui; }
  .win { position: fixed; left: 24px; top: 24px; width: 460px; height: calc(100vh - 48px); display: flex; flex-direction: column; box-shadow: 0 20px 60px #000a; }
  .win.profile { width: 560px; }
  .win-title { padding: 6px 10px; background: #111; font: 600 13px system-ui; }
  .win .window-content { flex: 1; overflow: auto; display: flex; flex-direction: column; }
  .win .window-content > .glsolo { flex: 1; }
  .err { position: fixed; bottom: 8px; left: 8px; color: #f88; white-space: pre-wrap; font: 12px monospace; }
</style>
</head>
<body>
<div class="err" id="err"></div>
<script type="module">
const err = document.querySelector("#err");
window.addEventListener("error", e => { err.textContent += (e.error?.stack ?? e.message) + "\\n"; });
const labels = {};
const manifest = await fetch("/module.json").then(r => r.json());
for (const lang of manifest.languages) Object.assign(labels, await fetch("/" + lang.path).then(r => r.ok ? r.json() : {}).catch(() => ({})));
const localize = key => labels[key] ?? key;
const format = (key, data = {}) => localize(key).replace(/{(\\w+)}/g, (_, k) => data[k] ?? "");
const t = (key, data) => data ? format(key, data) : localize(key);
const params = new URLSearchParams(location.search);
const as = params.get("as") ?? "player";
const truth = as === "gm";
const edge = params.get("edge") === "left" ? "left" : "right";
if (params.get("scale")) document.documentElement.style.setProperty("--gl-ui-scale-global", params.get("scale"));
globalThis.game = { user: { isGM: as !== "player", id: "preview" }, system: { id: "pf2e" }, combat: null, modules: { get: () => null }, settings: { get: () => undefined }, i18n: { localize, format } };
globalThis.Hooks = { on() {}, off() {}, callAll() {} };
globalThis.ui = { notifications: { warn: console.warn, error: console.error } };
globalThis.foundry = { applications: { api: {} } };

const { GLUniverseInitiativeOverlay } = await import("/scripts/features/initiative/gluniverse-initiative.mjs");
const { eyeFrames, hpTone, stripBoxes } = await import("/scripts/features/initiative/cutline.mjs");
const { parseSolo } = await import("/scripts/features/pf2e-solo/grammar.mjs");
const { emptyLive } = await import("/scripts/features/pf2e-solo/live.mjs");
const R = await import("/scripts/features/pf2e-solo/rules.mjs");
const V = await import("/scripts/features/pf2e-solo/view.mjs");

const ENTRY = ${JSON.stringify(ENTRY)};
const CAST = ${JSON.stringify(CAST)};
const { profile, warnings } = parseSolo(${JSON.stringify(BROTHER)});
if (warnings.length) err.textContent += "grammar: " + warnings.join("; ") + "\\n";
const now = Date.now();
const phase = params.get("phase") === "1";
const broken = params.get("broken") === "1";
const applied = phase ? [{ phase: "second-bloom" }] : [];
let live = emptyLive();
if (params.get("ribs") !== "0") live = R.statesAfterUse(profile, live, "Bloom Burst", "1:s");
live = R.startRecharge(live, "bloom-burst", { round: 1, rolled: 3, die: "1d4" });
live = R.spendLegendary(profile, live, { endedKey: "1:a" });
const hit = params.get("hit");
if (hit) live = R.applyHits(live, R.gmHit(profile, hit, 1), { now });
const known = new Set((params.get("found") ?? "cold").split(",").filter(Boolean));
if (hit) known.add(hit);
const pips = R.effectivePips(profile, applied);
const gauge = { max: pips, value: broken ? 0 : pips - 2 };
const strip = V.railHTML(V.railModel({ profile, live, known, applied, truth, showLegendary: true, broken, conditions: [], round: 2, now }), t);
const decor = { size: "boss", classes: ["glsolo-card"], kicker: "", strip };

const frameOf = (c, boss) => eyeFrames(ENTRY, { dpr: devicePixelRatio || 1, edge, boxes: stripBoxes({ boss }) });
const list = CAST.map((c, i) => {
  const sizedAs = c.solo ? { tier: "greater" } : null;
  const f = frameOf(c, sizedAs);
  return {
    type: "combatant", id: c.id, key: "combatant:" + c.id + ":round:0", active: i === 1, next: i === 2, delayed: false, roundOffset: 0,
    mystery: false, gmVisibilityMode: "auto", defeated: false, disposition: c.disposition, adhoc: null,
    guardBroken: c.solo && broken, breakGauge: c.solo ? { ...gauge, mode: "segmented", ratio: gauge.value / gauge.max } : null,
    dying: null, conditions: null, boss: null, bossTurn: null, name: c.name, initiative: c.initiative, portrait: c.portrait,
    portraitFrame: f ? { ...f, auto: true } : null,
    hp: c.hp ? { value: c.hp[0], max: c.hp[1], ratio: c.hp[0] / c.hp[1], tone: hpTone(c.hp[0] / c.hp[1]) } : (truth ? { value: phase ? 98 : 150, max: 215, ratio: (phase ? 98 : 150) / 215, tone: hpTone(0.6) } : { hidden: true }),
    canEndTurn: false, decor: c.solo ? decor : null,
  };
});

const overlay = new GLUniverseInitiativeOverlay();
const root = document.createElement("div");
root.id = "gluni-initiative";
root.className = ["gluni-initiative", "gluni-initiative--" + edge, truth ? "gluni-initiative--gm" : "gluni-initiative--player"].join(" ");
root.style.top = "60px";
document.body.append(root);
overlay.root = root;
overlay.applySkin();
root.innerHTML = overlay.renderMarkup({ round: 2, started: true }, { normal: list, delayed: [], order: { index: 2, count: list.length } }, {});
overlay.applyFloatingControls(overlay.measureFloatingControls());

const panel = params.get("panel") ?? (truth ? "console" : "none");
const win = (cls, title, body) => {
  const el = document.createElement("section");
  el.className = "win glsolo-app " + cls;
  el.innerHTML = '<div class="win-title">' + title + '</div><div class="window-content">' + body + "</div>";
  if (edge === "left") { el.style.left = "auto"; el.style.right = "24px"; }
  document.body.append(el);
};
const actor = { name: "The Brother", img: CAST[1].portrait, hp: { value: phase ? 98 : 150, max: 215 } };
if (panel === "console") {
  const m = V.consoleModel({ actor, combatant: { id: "s" }, profile, live, known, applied, gauge, broken, conditions: [], round: 2, inCombat: true });
  win("console", "The Brother: Solo console", V.consoleHTML(m, t));
} else if (panel === "profile") {
  const { soloMarkdown } = await import("/scripts/features/pf2e-solo/grammar.mjs");
  win("profile", "The Brother: Solo profile", V.profileHTML({ name: "The Brother", text: soloMarkdown(profile), profile, warnings: [], hasImport: true }, t));
} else if (panel === "prompt") {
  // The shipped host and its placement beside the rail (prompt.mjs).
  const { showPrompts } = await import("/scripts/features/pf2e-solo/prompt.mjs");
  const check = R.canSpendLegendary(profile, live, { endedKey: "2:c", broken });
  showPrompts([V.promptModel({ combatantId: "s", name: "The Brother", img: CAST[1].portrait, profile, check, endedName: "Brakka", endedKey: "2:c" })]);
}
window.__soloReady = true;
</script>
</body>
</html>
`;

await mkdir(dirname(fileURLToPath(out)), { recursive: true });
await writeFile(out, html);
console.log(`wrote ${fileURLToPath(out)}`);
