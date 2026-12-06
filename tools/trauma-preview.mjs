#!/usr/bin/env node
/**
 * Trauma — a preview page of every surface the feature draws, from the
 * shipped pure view (scripts/features/trauma/view.mjs) over the shipped
 * stylesheets: the sheet strip (on parchment, as PF2e's sheet; for a player
 * and for a GM), the chat cards, and the rest window at its real width.
 *
 *   node tools/trauma-preview.mjs && node tools/preview-server.mjs
 *   then /.preview/trauma.html
 *
 * The characters are the stand-ins of tools/trauma-fixtures.mjs, read through
 * the shipped reader, so every number on the page is the feature's own.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fakePc } from "./trauma-fixtures.mjs";
import { pcVitality } from "../scripts/features/trauma/vitality.mjs";
import { restCardHTML, restHTML, stripHTML, traumaCardHTML } from "../scripts/features/trauma/view.mjs";
import { restModel } from "../scripts/features/trauma/rest-app.mjs";
import { ceilingOf } from "../scripts/features/trauma/rules.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const lang = JSON.parse(readFileSync(ROOT + "lang/trauma.en.json", "utf8"));
const t = (key, data) => {
  let s = lang[key] ?? key;
  for (const [k, v] of Object.entries(data ?? {})) s = s.replaceAll(`{${k}}`, String(v));
  return s;
};

const strip = (spec, controls) => {
  const a = fakePc(spec), v = pcVitality(a);
  return stripHTML({ actorId: a.id, controls, trauma: v.trauma, traumaDoomed: v.traumaDoomed, penalty: v.penalty, base: v.base, ceiling: v.ceiling }, t);
};
const party = [
  fakePc({ name: "Valeros", trauma: 3, hp: 20 }),
  fakePc({ name: "Kyra", trauma: 1, hp: 44 }),
  fakePc({ name: "Ezren", trauma: 5, traumaDoomed: 1, hp: 12 }),
  fakePc({ name: "Merisiel", hp: 49 }),
];
const camp = restModel({ site: "camp", patient: party[0].id, degree: "criticalSuccess" }, party);
const haven = restModel({ site: "haven" }, party);

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Trauma preview</title>
<link rel="stylesheet" href="/styles/gl-fonts.css"><link rel="stylesheet" href="/styles/gl-tokens.css"><link rel="stylesheet" href="/styles/gl-motion.css"><link rel="stylesheet" href="/styles/trauma.css">
<style>
  body { margin: 0; padding: 24px; display: grid; grid-template-columns: 520px 320px 460px; gap: 28px; align-items: start; background: #1a1b22; font-family: sans-serif; }
  h2 { grid-column: auto; margin: 0 0 8px; font: 600 12px sans-serif; color: #aaa; letter-spacing: .08em; text-transform: uppercase; }
  .sheet { padding: 14px; background: #e9e1cf; color: #222; }
  .sheet p { margin: 4px 0 12px; font: 12px sans-serif; color: #555; }
  .chat { display: grid; gap: 10px; padding: 8px; background: #23242c; }
  .window { background: #0a0b11; box-shadow: 0 0 0 1px #333; }
  .window header { padding: 6px 10px; font: 600 13px sans-serif; color: #ddd; background: #15171f; }
</style></head><body>
<section><h2>Sheet strip</h2><div class="sheet">
<p>Player, Trauma 1</p>${strip({ trauma: 1, hp: 40 }, false)}
<p>GM, Trauma 3 (penalty zone)</p>${strip({ trauma: 3, hp: 30 }, true)}
<p>GM, Trauma 5 + Trauma-Doomed 1</p>${strip({ trauma: 5, traumaDoomed: 1, hp: 12 }, true)}
<p>GM, no Trauma</p>${strip({}, true)}
</div></section>
<section><h2>Chat cards</h2><div class="chat">
${traumaCardHTML({ name: "Valeros", reason: "severeBlow", trauma: 2, ceiling: 39, base: 49 }, t)}
${traumaCardHTML({ name: "Kyra", reason: "droppedToZero", trauma: 3, ceiling: 34, base: 49 }, t)}
${traumaCardHTML({ name: "Ezren", reason: "droppedToZero", trauma: 5, traumaDoomed: 1, overflow: true, effectiveDoomed: 1, ceiling: 24, base: 49 }, t)}
${traumaCardHTML({ name: "Valeros", reason: "gm", trauma: 1, cleared: true, ceiling: 44, base: 49 }, t)}
${restCardHTML({ site: "camp", rows: camp.pcs.map((p) => ({ name: p.name, from: p.trauma, to: p.after.trauma, tdFrom: p.traumaDoomed, tdTo: p.after.traumaDoomed, hp: ceilingOf(pcVitality(party.find((a) => a.id === p.id)).drainedMax, p.after.trauma), ceiling: ceilingOf(pcVitality(party.find((a) => a.id === p.id)).drainedMax, p.after.trauma), surgery: p.id === camp.patient ? camp.degree : "none" })) }, t)}
</div></section>
<section><h2>Rest window</h2>
<form class="window" id="gltr-rest"><header>${t("GLTR.rest.title")}</header><div class="window-content">${restHTML(camp, t)}</div></form>
<form class="window" style="margin-top:20px"><header>${t("GLTR.rest.title")} · Safe Haven</header><div class="window-content">${restHTML(haven, t)}</div></form>
</section>
</body></html>`;

mkdirSync(ROOT + ".preview", { recursive: true });
writeFileSync(ROOT + ".preview/trauma.html", html);
console.log("wrote .preview/trauma.html");
