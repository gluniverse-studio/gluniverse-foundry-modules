#!/usr/bin/env node
/**
 * Creature Scale — a page of every surface, drawn by the shipped modules.
 *
 * The fixtures go through the real judge (`judge.mjs`) and the real markup
 * (`view.mjs`, and the PF2e HUD's own `view.mjs` for the rail), localised from
 * the real lang files, over the shipped stylesheets. A stand-in NPC sheet (a
 * light and a dark one) carries the marks the sheet surface puts on PF2e's
 * elements; the tooltip is drawn open beside it.
 *
 * Usage: node tools/pf2e-scale-preview.mjs [--out=.preview/scale.html]
 *        node tools/preview-server.mjs
 *        /.preview/scale.html                      every frame
 *        /.preview/scale.html?only=sheet|dex|rail  one frame
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const outArg = process.argv.find((a) => a.startsWith("--out="));
const OUT = resolve(ROOT, outArg ? outArg.slice("--out=".length) : ".preview/scale.html");
const mod = (p) => import(pathToFileURL(join(ROOT, p)).href);

const { judge } = await mod("scripts/features/pf2e-scale/judge.mjs");
const SV = await mod("scripts/features/pf2e-scale/view.mjs");
const RV = await mod("scripts/features/pf2e-rail/view.mjs");
const FX = await mod("tools/fixtures/pf2e-scale/creatures.mjs");
const { STATES } = await mod("tools/pf2e-rail-fixtures.mjs");

const lang = (f) => JSON.parse(readFileSync(join(ROOT, f), "utf8"));
const LANG = { ...lang("lang/pf2e-rail.en.json"), ...lang("lang/pf2e-scale.en.json") };
const t = (k, d) => {
  let s = LANG[k] ?? k;
  if (d) for (const [a, b] of Object.entries(d)) s = s.replaceAll(`{${a}}`, String(b));
  return s;
};
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const vanilla = judge(FX.ASHFEN);
const trueworld = judge(await FX.ashfenTrueworld());

/* ── the stand-in sheet: PF2e's own containers, marked as sheet.mjs marks them ── */
const mark = (label, j, num, paper, { small = false } = {}) => `<div class="st glsc glsc-host${paper ? " gl-is-paper" : ""}" data-tone="${j.tone}" data-band="${j.word}"><label>${esc(label)}</label><b>${esc(num)}</b>${SV.RUNG(j, { size: small ? "sm" : "", extra: paper ? "gl-is-paper" : "" })}</div>`;
const btn = (text, j, paper) => `<button type="button" class="glsc glsc-host${paper ? " gl-is-paper" : ""}" data-tone="${j.tone}">${esc(text)}${SV.RUNG(j, { extra: paper ? "gl-is-paper" : "" })}</button>`;
function sheet(m, { paper = true, tip = null } = {}) {
  const v = SV.valueText;
  return `
<div class="sheet ${paper ? "is-paper" : "is-ink"}">
  <div class="bar"><span>${esc(m.name)}</span><span class="sp"></span><span class="hb is-on"><i class="fa">▮</i> ${esc(t("GLSC.button"))}</span><span class="hb">Sheet</span><span class="hb">Close</span></div>
  <div class="npc-body">
    <header class="name"><h3>${esc(m.name)}</h3><span>CREATURE ${m.level}</span></header>
    ${SV.READ(m, t, { open: true })}
    <div class="cols">
      <div class="side">
        <div class="grid2">${mark(t("GLSC.stat.ac"), m.ac, v(m.ac), paper)}${mark(t("GLSC.stat.hp"), m.hp, v(m.hp), paper)}</div>
        ${mark(t("GLSC.stat.perception"), m.perception, v(m.perception), paper)}
        <div class="grid3">${["fortitude", "reflex", "will"].map((s) => mark(t(`GLSC.stat.${s}`).slice(0, 4), m.saves[s], v(m.saves[s]), paper, { small: true })).join("")}</div>
        <div class="grid3">${Object.entries(m.abilities).map(([k, j]) => mark(k.toUpperCase(), j, v(j), paper, { small: true })).join("")}</div>
      </div>
      <div class="main">
        <div class="line">${m.skills.map((s) => `<span class="inl glsc glsc-host${paper ? " gl-is-paper" : ""}" data-tone="${s.j.tone}">${esc(s.label)} <b>${esc(v(s.j))}</b>${SV.RUNG(s.j, { extra: paper ? "gl-is-paper" : "" })}</span>`).join("")}</div>
        <div class="line">${m.weaknesses.map((w) => `<span class="inl glsc glsc-host${paper ? " gl-is-paper" : ""}" data-tone="${w.j.tone}">Weakness ${esc(w.label)} <b>${w.value}</b>${SV.RUNG(w.j, { extra: paper ? "gl-is-paper" : "" })}</span>`).join("")}${m.resistances.map((r) => `<span class="inl glsc glsc-host${paper ? " gl-is-paper" : ""}" data-tone="${r.j.tone}">Resistance ${esc(r.label)} <b>${r.value}</b>${SV.RUNG(r.j, { extra: paper ? "gl-is-paper" : "" })}</span>`).join("")}</div>
        ${m.strikes.map((s) => `<div class="stk"><span class="n">${esc(s.name)}${s.agile ? " <small>agile</small>" : ""}${s.ranged ? " <small>ranged</small>" : ""}</span>${btn(v(s.attack), s.attack, paper)}${s.damage ? btn(s.formula, s.damage, paper) : ""}</div>`).join("")}
      </div>
    </div>
  </div>
  ${tip ? `<div id="tooltip" class="glsc glsc-tip active">${tip}</div>` : ""}
</div>`;
}

/* ── the rail: the HUD's own creature panel with the GM fixture's bands ── */
const gm = STATES.gm((p) => `/assets/${p}`);
const railCreature = RV.CREATURE(gm.creature, t) + RV.STATBAR(gm.creature, t);
const peek = SV.scalePeek(vanilla, { t });
const peekTw = SV.scalePeek(trueworld, { t });

const frames = [
  ["sheet", "NPC sheet · vanilla · paper", sheet(vanilla, { paper: true, tip: SV.TIP(vanilla.strikes[2].damage, { t, stat: "damage", name: "Claw", formula: "2d8+9", extra: t("GLSC.tip.agile") }) })],
  ["sheet", "NPC sheet · Trueworld · paper", sheet(trueworld, { paper: true, tip: SV.TIP(trueworld.hp, { t, stat: "hp" }) })],
  ["sheet", "NPC sheet · vanilla · ink", sheet(vanilla, { paper: false, tip: SV.TIP(vanilla.saves.will, { t, stat: "will" }) })],
  ["dex", "Creaturedex · GM view", `<div class="dexwrap"><div class="dexhead"><span class="art"></span><div><h3>${esc(vanilla.name)}</h3><p>Large beast · earth</p></div></div>${SV.DEX(vanilla, t, { open: true })}<div class="dsec"><b>Defense</b><p>AC 22 · Fort +18 · Ref +12 · Will +9 · HP 150</p></div></div>`],
  ["rail", "PF2e HUD · GM creature panel", `<div class="railwrap"><div class="gph"><div class="gph-body">${railCreature}</div></div></div>`],
  ["rail", "PF2e HUD · target peek (vanilla, Trueworld)", `<div class="railwrap is-peeks"><div class="gph">${RV.PEEK(peek, t).replace('class="gph-peek"', 'class="gph-peek is-static"')}${RV.PEEK(peekTw, t).replace('class="gph-peek"', 'class="gph-peek is-static"')}</div></div>`],
  ["roles", "Every road map", `<div class="roles">${Object.entries(FX.ROLE_FIXTURES).map(([, s]) => SV.READ(judge(s), t, { open: true })).join("")}</div>`],
];

const css = (p) => `<link rel="stylesheet" href="/${p}">`;
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Creature Scale · preview</title>
${css("styles/gl-fonts.css")}${css("styles/gl-tokens.css")}${css("styles/gl-motion.css")}${css("styles/pf2e-rail.css")}${css("styles/pf2e-scale.css")}
<style>
  body { margin: 0; padding: 28px; background: var(--gl-is-ink-0); color: var(--gl-is-text); font-family: var(--gl-is-font); }
  body.only .frame:not(.is-only) { display: none; }
  .frame { margin: 0 0 34px; }
  .frame > p { font: 600 11px/1 var(--gl-is-num); letter-spacing: .12em; text-transform: uppercase; color: var(--gl-is-faint); margin: 0 0 10px; }
  .sheet { position: relative; width: 1000px; }
  .sheet.is-paper { background: var(--gl-is-paper); color: var(--gl-is-ink-1); }
  .sheet.is-ink { background: var(--gl-is-ink-2); }
  .bar { display: flex; gap: 10px; padding: 7px 12px; background: var(--gl-is-ink-3); color: var(--gl-is-dim); font-size: 12px; }
  .bar .sp { flex: 1; } .bar .is-on { color: var(--gl-is-amber); }
  .npc-body { padding: 0 14px 14px; }
  .name { display: flex; align-items: baseline; gap: 14px; padding: 12px 0 8px; border-bottom: 2px solid currentColor; }
  .name h3 { margin: 0; font-size: 22px; flex: 1; text-transform: uppercase; }
  .cols { display: grid; grid-template-columns: 300px 1fr; gap: 18px; margin-top: 12px; }
  .side { display: grid; gap: 6px; align-content: start; }
  .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; } .grid3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
  .st { display: grid; gap: 2px; padding: 5px 8px 7px; }
  .st label { font-size: 11px; text-transform: uppercase; letter-spacing: .08em; opacity: .7; }
  .st b { font-size: 15px; font-family: var(--gl-is-num); }
  .st .glsc-rung { margin: 0 !important; }
  .main { display: grid; gap: 10px; align-content: start; }
  .line { font-size: 13px; display: flex; flex-wrap: wrap; gap: 6px 14px; }
  .inl { padding: 2px 6px; }
  .stk { display: grid; grid-template-columns: 1fr auto auto; gap: 8px; align-items: center; }
  .stk button { font: 600 13px var(--gl-is-num); padding: 5px 10px; border: 1px solid currentColor; background-color: transparent; color: inherit; }
  #tooltip.glsc-tip { position: absolute; right: -390px; top: 120px; width: 370px; display: block; }
  .dexwrap { width: 820px; background: var(--gl-is-ink-1); padding: 16px; display: grid; gap: 10px; }
  .dexhead { display: flex; gap: 12px; align-items: center; } .dexhead .art { width: 56px; height: 56px; background: var(--gl-is-ink-4); }
  .dexhead h3 { margin: 0; font-size: 22px; } .dexhead p { margin: 0; color: var(--gl-is-dim); font-size: 12px; }
  .dsec { background: var(--gl-is-ink-2); padding: 9px 12px; font-size: 12px; } .dsec p { margin: 4px 0 0; color: var(--gl-is-dim); }
  .railwrap { width: 1100px; background: var(--gl-is-ink-3); padding: 18px; }
  .railwrap .gph { position: relative; }
  .railwrap.is-peeks .gph { display: flex; gap: 18px; align-items: flex-start; }
  .gph-peek.is-static { position: relative; left: auto; bottom: auto; animation: none; }
  .roles { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; width: 1400px; }
</style></head>
<body>
${frames.map(([id, label, body]) => `<section class="frame" data-id="${id}"><p>${esc(label)}</p>${body}</section>`).join("\n")}
<script>
  const q = new URLSearchParams(location.search);
  const only = q.get("only");
  if (only) { document.body.classList.add("only"); document.querySelectorAll('.frame[data-id="' + only + '"]').forEach((f) => f.classList.add("is-only")); }
</script>
</body></html>`;

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, html);
console.log(`wrote ${OUT}`);
