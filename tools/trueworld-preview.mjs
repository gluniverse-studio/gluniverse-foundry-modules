#!/usr/bin/env node
/**
 * Trueworld PF2e v2.0 — a browser-backed look at everything the feature draws.
 *
 * The page IMPORTS the shipped constants (constants.mjs), rules (rules.mjs) and
 * markup plus model builders (view.mjs), reads the shipped lang file and links
 * the shipped stylesheets, so what you judge is what ships. Every number on it
 * comes from the real rules from plain inputs; nothing is typed into the markup
 * by hand.
 *
 * What it shows:
 *   • the Sandbox GM Cockpit at its real width (820px), one frame per tab
 *     (Encounter twice: a mixed fight and a lone non-Apex solo that raises the
 *     Apex advisory);
 *   • the Threat strip at the top of a combat tracker, one per Threat Band;
 *   • the PC Trauma / Ceiling / Armor strip (GM, player and stream-login views)
 *     and the Apex boss's Breakable Parts strip, on a PF2e parchment sheet and
 *     a dark one;
 *   • all eleven chat cards at a chat log's 14px, on parchment and a dark log.
 *
 * Serve it — a file:// page does not run its module script:
 *
 *   node tools/trueworld-preview.mjs && node tools/preview-server.mjs 8963
 *   → http://localhost:8963/.preview/trueworld.html
 *     ?view=window|tracker|sheet|chat
 *     &tab=encounter|convert|expedition|chase|setup
 *
 * The page sets `document.body.dataset.ready = "1"` once everything is drawn.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const outArg = process.argv.find((a) => a.startsWith("--out="));
const OUT = resolve(ROOT, outArg ? outArg.slice("--out=".length) : ".preview/trueworld.html");

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Trueworld PF2e — preview</title>
<!-- Foundry ships Font Awesome; the preview borrows the free build so the icons show. -->
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css">
<link rel="stylesheet" href="/styles/gl-fonts.css">
<link rel="stylesheet" href="/styles/gl-tokens.css">
<link rel="stylesheet" href="/styles/gl-motion.css">
<link rel="stylesheet" href="/styles/trueworld.css">
<style>
  body { margin: 0; background: #16171c; color: #ddd; font-family: Signika, "Segoe UI", sans-serif; }
  .pv { padding: 24px 28px; display: flex; flex-direction: column; gap: 28px; }
  .pv h2 { margin: 0 0 10px; font: 700 11px/1 "Segoe UI", sans-serif; letter-spacing: .16em; text-transform: uppercase; color: #8b8d99; }
  .row { display: flex; gap: 22px; flex-wrap: wrap; align-items: flex-start; }
  .cap { font: 12px/1.4 "Segoe UI", sans-serif; color: #8b8d99; margin-top: 6px; max-width: 320px; }
  /* A stand-in for Foundry's window frame. */
  .win { width: 820px; border: 1px solid #2a2b33; box-shadow: 0 12px 40px rgb(0 0 0 / .6); background: #000; }
  .win > header { display: flex; gap: 8px; align-items: center; padding: 7px 10px; font: 600 13px "Segoe UI", sans-serif; background: #15161c; border-bottom: 1px solid #2a2b33; color: #ddd; }
  .win .window-content { display: block; }
  /* A stand-in for Foundry's combat tracker sidebar. */
  .tracker { width: 300px; background: #0e0f13; border: 1px solid #2a2b33; padding: 2px 0 6px; font-size: 14px; }
  .tracker .combat-tracker { margin: 0; padding: 0; list-style: none; }
  .tracker .combat-tracker li { display: flex; gap: 8px; align-items: center; padding: 6px 10px; border-top: 1px solid #22232a; color: #ccc; }
  .tracker .combat-tracker li i { width: 26px; height: 26px; background: #2a2b33; }
  /* A stand-in for PF2e's chat log: 14px type, parchment cards. */
  .chat { width: 300px; font-size: 14px; display: flex; flex-direction: column; gap: 8px; }
  .msg { padding: 6px 8px 8px; background: #e9e3d2; color: #191813; border: 1px solid #7a6f5a; }
  .msg.dark { background: #23242b; color: #ddd; border-color: #3a3c46; }
  .msg header { display: flex; justify-content: space-between; font-weight: 700; margin-bottom: 4px; }
  .msg header small { font-weight: 400; opacity: .6; }
  /* A stand-in for a PF2e actor sheet's main tab: 16px host type, the 490px a live 8.7 sheet gives the strip. */
  .sheet { width: 490px; background: #e9e3d2; color: #191813; border: 1px solid #7a6f5a; padding: 10px; font-size: 16px; }
  .sheet.dark { background: #1d1e24; color: #ddd; border-color: #3a3c46; }
  .sheet h1 { margin: 6px 0 0; font: 700 22px Signika, sans-serif; }
  .sheet p { margin: 4px 0 0; font-size: 14px; opacity: .75; }
</style></head>
<body><div class="pv">
  <section data-view="window"><h2>The Sandbox GM Cockpit, at its real width</h2><div class="row" id="windows"></div></section>
  <section data-view="tracker"><h2>The Threat strip, top of the combat tracker — one per band</h2><div class="row" id="trackers"></div></section>
  <section data-view="sheet"><h2>Sheet strips — a PC at Trauma 3, an Apex boss with parts</h2><div class="row" id="sheets"></div></section>
  <section data-view="chat"><h2>Chat cards, at a chat log's 14px</h2><div class="row">
    <div class="chat" id="chat-parchment"></div>
    <div class="chat" id="chat-dark"></div>
  </div></section>
</div>
<script type="module">
import * as R from "/scripts/features/trueworld/rules.mjs";
import { PWOL, RANKS, BAND_KEYS, TOGGLE_KEYS } from "/scripts/features/trueworld/constants.mjs";
import * as V from "/scripts/features/trueworld/view.mjs";

const EN = await (await fetch("/lang/trueworld.en.json")).json();
const t = (k, d) => {
  let s = EN[k] ?? ("⟦" + k + "⟧");
  if (d) for (const [key, v] of Object.entries(d)) s = s.replaceAll("{" + key + "}", String(v));
  return s;
};
const q = new URLSearchParams(location.search);
const only = q.get("view");
if (only) document.querySelectorAll("[data-view]").forEach((el) => { if (el.dataset.view !== only) el.remove(); });
const onlyTab = q.get("tab");

/* ── A party, through the real PC chassis ─────────────────────────────── */

const PCS = [
  { id: "p1", name: "Seri", level: 8, anc: 8, cls: 10, con: 2, ac: 26, armor: "medium", potency: 1, trauma: 3, drained: 0 },
  { id: "p2", name: "Ezren", level: 8, anc: 6, cls: 6, con: 1, ac: 22, armor: "unarmored", potency: 0, trauma: 1, drained: 1 },
  { id: "p3", name: "Kyra", level: 7, anc: 8, cls: 8, con: 2, ac: 25, armor: "heavy", potency: 1, trauma: 0, drained: 0 },
  { id: "p4", name: "Valeros", level: 8, anc: 10, cls: 10, con: 3, ac: 27, armor: "light", potency: 1, trauma: 5, drained: 0 },
].map((p) => {
  const baseMaxHp = R.pcBaseMaxHp({ ancestryHp: p.anc, classHp: p.cls, conMod: p.con, level: p.level });
  const ceiling = R.computeRecoverableCeiling(baseMaxHp, { trauma: p.trauma, drained: p.drained, level: p.level });
  const hp = Math.round(ceiling * (p.trauma >= 3 ? 0.42 : 0.8));
  return { ...p, baseMaxHp, ceiling, hp, drainedMaxHp: R.computeDrainedMaxHp(baseMaxHp, p.drained, p.level) };
});
const pcRows = PCS.map((p) => ({ id: p.id, name: p.name, level: p.level, currentHp: p.hp, maxHp: p.ceiling, ac: p.ac }));

/* ── The window ────────────────────────────────────────────────────────── */

const encounter = V.encounterModel({
  source: "combat",
  pcs: pcRows,
  retainers: [{ id: "r1", card: "manAtArms", tier: 2 }, { id: "r2", card: "hedgeMage", tier: 2 }],
  retainerPick: "scout",
  enemies: [
    { id: "e1", uuid: "Actor.vex", name: "Vexarion the Ash Wyrm", level: 10, count: 1, adjustment: "none", apex: true, editable: false, avgStrike: 26, avgArea: 31, attack: 21, queuedSignature: null },
    { id: "e2", uuid: "Actor.kob", name: "Kobold Scale-Guard", level: 5, count: 3, adjustment: "elite", editable: false },
    { id: "m1", name: "Ash Cultist", level: 6, count: 2, adjustment: "weak", apex: false, editable: true },
  ],
  intimidationRank: "expert",
});
const encounterSolo = V.encounterModel({
  source: "selected",
  pcs: pcRows,
  enemies: [{ id: "e9", uuid: "Actor.troll", name: "Bog Troll Matriarch", level: 13, count: 1, adjustment: "elite", apex: false, editable: false }],
});
const convert = V.convertModel({
  unconverted: 14,
  selected: 2,
  damage: { formula: "2d8+9", level: 7, branch: "mobStrike" },
  troop: { count: 8, hp: 30, pr: 28, dmg: 8 },
  economy: { rawGp: 160, level: 5 },
});
const expedition = V.expeditionModel({
  site: "dungeon",
  turns: 9,
  lastRoll: { die: 2, outcome: "complication" },
  campExposed: true,
  pcs: PCS.map((p) => ({ id: p.id, name: p.name, hp: p.hp, ceiling: p.ceiling, baseMaxHp: p.baseMaxHp, trauma: p.trauma })),
  surgeryTarget: "p4",
  surgeryDegree: "success",
});
const chase = V.chaseModel({
  active: true,
  round: 2,
  dc: 18,
  cumulativeSuccesses: 3,
  participants: [
    { id: "p1", name: "Seri", state: "acted" },
    { id: "p2", name: "Ezren", state: "ready" },
    { id: "p3", name: "Kyra", state: "downed" },
    { id: "p4", name: "Valeros", state: "ready" },
  ],
});
const now = Date.UTC(2026, 10, 29, 20, 14);
const fmt = (ts) => new Date(ts).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
const setup = {
  pwol: { enabled: false, ok: false, modifiers: PWOL.modifiers.map(([key, want], i) => ({ key, rank: RANKS[i], value: i === 4 ? 6 : want, want, ok: i !== 4 })) },
  conflicts: [{ id: "level-ground", title: "Level Ground" }],
  unconverted: 14,
  problems: true,
  dials: Object.fromEntries(TOGGLE_KEYS.map((k) => [k, k !== "silverStandard"])),
  events: [
    { eventId: "ev3", timestamp: now, label: "Valeros (−48 HP, +1 Trauma)", reason: "severeBlow", snapshots: [{ documentUuid: "Actor.p4" }] },
    { eventId: "ev2", timestamp: now - 260000, label: "Kyra (−31 HP, +1 Trauma)", reason: "droppedToZero", snapshots: [{ documentUuid: "Actor.p3" }, { documentUuid: "Actor.vex" }] },
    { eventId: "ev1", timestamp: now - 900000, label: "Seri (−12 HP)", reason: null, snapshots: [{ documentUuid: "Actor.p1" }] },
  ].map((ev) => ({ ...ev, when: fmt(ev.timestamp) })),
};

const frames = [
  ["encounter", { tab: "encounter", encounter, setup }],
  ["encounter", { tab: "encounter", encounter: encounterSolo, setup }],
  ["convert", { tab: "convert", convert, setup }],
  ["expedition", { tab: "expedition", expedition, setup }],
  ["chase", { tab: "chase", chase, setup }],
  ["setup", { tab: "setup", setup }],
];
const windows = document.getElementById("windows");
if (windows) {
  windows.innerHTML = frames
    .filter(([k]) => !onlyTab || k === onlyTab)
    .map(([, m]) => '<div class="win gltw-app"><header><i class="fa-solid fa-compass"></i>' + t("GLTW.title") + '</header><div class="window-content">' + V.windowHTML(m, { t }) + "</div></div>")
    .join("");
}

/* ── Tracker strips: the real rating, searched until each band appears ── */

const party = pcRows.map((p) => ({ level: p.level }));
function fightFor(band) {
  for (let count = 1; count <= 8; count++) {
    for (let level = -1; level <= 16; level++) {
      const enemies = [{ level, count, kind: "creature" }];
      const r = R.rateEncounter({ pcs: party, enemies });
      if (r.band === band) return { r, label: count + "× Lv " + level };
    }
  }
  return null;
}
const trackers = document.getElementById("trackers");
if (trackers) {
  trackers.innerHTML = BAND_KEYS.map((band, i) => {
    const f = fightFor(band);
    if (!f) return "";
    const m = { ...f.r, soloActive: band === "severe", apexCount: band === "extreme" ? 1 : band === "mythic" ? 2 : 0, hasQueuedSignature: band === "mythic" };
    return '<div><div class="tracker">' + V.trackerStripHTML(m, { t }) + '<ol class="combat-tracker"><li><i></i>Seri</li><li><i></i>Vexarion</li></ol></div><div class="cap">' + t("GLTW.band." + band) + " · " + f.label + " vs 4 PCs</div></div>";
  }).join("");
}

/* ── Sheet strips ──────────────────────────────────────────────────────── */

// isGM: a GM who sees the truth. canEdit false: the stream login (or a non-owner).
function pcPanelModel(p, isGM, canEdit = true) {
  const identity = R.armorIdentity(p.armor, p.potency, { hasArmorSpec: false });
  return {
    actorId: p.id, isGM, canEdit, level: p.level, hp: p.hp, trauma: p.trauma, traumaDoomed: p.trauma >= 5 ? 1 : 0,
    effectiveDoomed: R.effectiveDoomed(0, p.trauma >= 5 ? 1 : 0), baseMaxHp: p.baseMaxHp, drainedMaxHp: p.drainedMaxHp,
    ceiling: p.ceiling, drained: p.drained, lvt: R.lvt(p.level), halfLvt: R.halfLvt(p.level),
    armorWeight: p.armor, armorPotency: p.potency, identity, overchannelRank: 1,
  };
}
const bossHp = R.convertMonsterHp(215, 12);
const wing = { uid: "pt1", ...R.buildBossPart("mobility", bossHp, 12) };
wing.damageTaken = Math.round(wing.threshold * 0.6);
const shell = { uid: "pt2", ...R.buildBossPart("carapace", bossHp, 12) };
shell.damageTaken = shell.threshold;
shell.broken = true;
const sigBudget = R.buildSignatureBudget(12, "breath");
const apexModel = {
  actorId: "vex", isGM: true, type: "npc", level: 12, converted: true, overrideMode: "auto", isTroop: false, canApex: true,
  apex: { enabled: true, parts: [wing, shell], queuedSignature: { templateId: "breath", area: sigBudget.area, formula: sigBudget.formula } },
  sigTemplate: "breath", sigLink: "", partPick: "weaponBreath",
};
const apexIdle = { ...apexModel, actorId: "vex2", apex: { enabled: true, parts: [wing], queuedSignature: null } };
const rawModel = { actorId: "gob", isGM: true, type: "npc", level: 3, converted: false, overrideMode: "auto", isTroop: false, canApex: true, apex: { enabled: false, parts: [], queuedSignature: null } };
const sheets = document.getElementById("sheets");
if (sheets) {
  const sheet = (dark, body, title, sub) => '<div class="sheet' + (dark ? " dark" : "") + '">' + body + "<h1>" + title + "</h1><p>" + sub + "</p></div>";
  sheets.innerHTML = [
    sheet(false, V.pcPanelHTML(pcPanelModel(PCS[0], true), { t }), "Seri", "Fighter 8 · medium armor, Trauma 3 (penalty zone)"),
    sheet(true, V.pcPanelHTML(pcPanelModel(PCS[1], false), { t }), "Ezren", "Wizard 8 · unarmored, Drained 1 · player view"),
    sheet(false, V.npcPanelHTML(apexModel, { t }), "Vexarion the Ash Wyrm", "Creature 12 · Apex, Signature queued, Carapace broken"),
    sheet(true, V.npcPanelHTML(apexIdle, { t }), "Vexarion the Ash Wyrm", "Creature 12 · Apex, ready to telegraph"),
    sheet(false, V.npcPanelHTML(rawModel, { t }), "Goblin Pyro", "Creature 3 · raw PF2e"),
    sheet(true, V.pcPanelHTML(pcPanelModel(PCS[3], true), { t }), "Valeros", "Fighter 8 · light armor, Trauma 5 + Trauma-Doomed"),
    sheet(false, V.pcPanelHTML(pcPanelModel(PCS[2], true), { t }), "Kyra", "Champion 7 · heavy armor, Trauma 0 · GM view"),
    sheet(true, V.pcPanelHTML(pcPanelModel(PCS[2], false, false), { t }), "Kyra", "Champion 7 · heavy armor, Trauma 0 · stream login: a readout, no controls"),
  ].join("");
}

/* ── Chat ─────────────────────────────────────────────────────────────── */

const xpRows = PCS.map((p) => ({ name: p.name, xp: R.computeObjectiveXp("major", { pcLevel: p.level, medianLevel: 8 }) }));
xpRows.push({ name: "Lem (joined late)", xp: R.computeObjectiveXp("major", { pcLevel: 5, medianLevel: 8 }) });
const cards = [
  V.cardHTML("trauma", { name: "Valeros", eventId: "ev3", reason: "severeBlow", trauma: 4, ceiling: R.computeRecoverableCeiling(PCS[3].baseMaxHp, { trauma: 4, level: 8 }), overflow: false, effectiveDoomed: 0 }, { t }),
  V.cardHTML("trauma", { name: "Valeros", eventId: "ev4", reason: "droppedToZero", trauma: 5, ceiling: R.computeRecoverableCeiling(PCS[3].baseMaxHp, { trauma: 5, level: 8 }), overflow: true, effectiveDoomed: 1 }, { t }),
  V.cardHTML("rest", { site: "camp", rows: PCS.map((p) => {
    const r = R.resolveOvernightRest({ site: "camp", baseMaxHp: p.baseMaxHp, currentHp: p.hp, trauma: p.trauma, drained: p.drained, level: p.level, campSurgeryDegree: p.id === "p4" ? "success" : "none" });
    return { name: p.name, hp: r.newHp, ceiling: r.ceiling, trauma: r.newTrauma, drained: r.newDrained };
  }) }, { t }),
  V.cardHTML("partBroken", { boss: "Vexarion the Ash Wyrm", partId: "carapace", resDrop: shell.carapaceResDrop }, { t }),
  V.cardHTML("telegraph", { boss: "Vexarion the Ash Wyrm", bossUuid: "Actor.vex", templateId: "breath", area: sigBudget.area, formula: sigBudget.formula }, { t }),
  V.cardHTML("telegraphResolve", { boss: "Vexarion the Ash Wyrm", templateId: "breath", area: sigBudget.area, formula: sigBudget.formula }, { t }),
  V.cardHTML("telegraphCancel", { boss: "Vexarion the Ash Wyrm", templateId: "breath", reason: "Linked Breakable Part Broken" }, { t }),
  V.cardHTML("morale", { dc: encounter.moraleDc }, { t }),
  V.cardHTML("xp", { tier: "major", base: 80, rows: xpRows }, { t }),
  V.cardHTML("signalOpening", { name: "Ezren", inline: "@Check[perception|dc:14]" }, { t }),
  V.cardHTML("undo", { label: "Kyra (−31 HP, +1 Trauma)", downstream: [{ eventId: "ev3", label: "Valeros (−48 HP, +1 Trauma)" }] }, { t }),
  V.cardHTML("soloCap", { name: "Bog Troll Matriarch", condition: "stunned" }, { t }),
];
const msg = (body, dark) => '<div class="msg' + (dark ? " dark" : "") + '"><header>' + t("GLTW.card.speaker") + '<small>now</small></header><div class="message-content">' + body + "</div></div>";
const cp = document.getElementById("chat-parchment");
const cd = document.getElementById("chat-dark");
if (cp) cp.innerHTML = cards.map((c) => msg(c, false)).join("");
if (cd) cd.innerHTML = cards.map((c) => msg(c, true)).join("");

const missing = document.body.innerHTML.match(/⟦GLTW\\.[^⟧]+⟧/g);
if (missing) console.warn("trueworld preview: missing keys", [...new Set(missing)]);
document.body.dataset.ready = "1";
</script></body></html>
`;

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, html);
console.log(`wrote ${OUT}`);
