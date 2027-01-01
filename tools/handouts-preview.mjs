/**
 * tools/handouts-preview.mjs: every Handout template and variation, drawn by the shipped
 * renderer and stylesheets with the shipped sample words.
 *
 *   node tools/handouts-preview.mjs && node tools/preview-server.mjs   # /.preview/handouts.html
 *
 *   ?family=fantasy|diesel|any   one family        &t=letter,order   only these templates
 *   &w=260                       width of a piece  &wear=0|1|2       how worn
 *   &edit=1                      as the maker draws an empty one     &thai=1   Thai words in it
 *   &bg=dark|bright              the ground behind
 *
 * `window.__ready` is true once every face is loaded and every word fitted; `window.__over`
 * lists the places whose words did not fit.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const OUT = resolve(ROOT, ".preview/handouts.html");
const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>Handouts preview</title>
<link rel="stylesheet" href="/styles/gl-fonts.css">
<link rel="stylesheet" href="/styles/gl-tokens.css">
<link rel="stylesheet" href="/styles/handouts-things.css">
<style>
  body { margin: 0; padding: 26px; background: #15171f; color: #f4f4f7; font: 600 13px var(--gl-is-font); }
  body.bright { background: #b9a67e; }
  #g { display: flex; flex-wrap: wrap; gap: 30px 26px; align-items: flex-start; }
  figure { margin: 0; } figcaption { margin-top: 9px; color: #b3b5c2; font-size: 12px; } .bright figcaption { color: #1d1f27; }
  .glho-scaled { filter: drop-shadow(0 6px 10px rgb(0 0 0 / .5)); }
</style></head><body><div id="g"></div>
<script type="module">
import { TEMPLATES } from "/scripts/features/handouts/templates.mjs";
import { cleanSide } from "/scripts/features/handouts/model.mjs";
import { sideEl, scaled, settle } from "/scripts/features/handouts/thing.mjs";
const L = (await (await fetch("/lang/handouts.en.json")).json()).GLHO;
const q = new URLSearchParams(location.search);
document.body.classList.toggle("bright", q.get("bg") === "bright");
const fams = q.get("family")?.split(","), only = q.get("t")?.split(","), width = Number(q.get("w")) || 250;
const thai = { line: "ถึงหน่วยลาดตระเวนที่เก้า", text: "ไฟบนกำแพงดับตั้งแต่เที่ยงคืน ได้ยินเสียงเครื่องยนต์จากทางเหนือ แต่ไม่มีรถสักคัน ส่งคนที่ปีนเก่งมาด้วย", rows: "เชือก | 1.00\\nน้ำมันตะเกียง | 0.40" };
const g = document.getElementById("g"); const jobs = []; window.__over = [];
for (const t of TEMPLATES) {
  if (fams && !fams.includes(t.family)) continue;
  if (only && !only.includes(t.id)) continue;
  for (const v of t.variants) {
    const f = q.get("thai") ? Object.fromEntries(Object.entries(t.slots).filter(([, s]) => s.kind !== "pic").map(([k, s]) => [k, thai[s.kind]])) : {};
    const side = cleanSide({ t: t.id, v, f, wear: Number(q.get("wear")) || 0, ...(t.own ? { pic: { own: "harbour", w: 3, h: 2 } } : {}) });
    const edit = q.get("edit") === "1";
    const s = sideEl(side, { edit, sample: edit ? null : (a, b, v) => L.tpl[a].sample[`${b}_${v}`] ?? L.tpl[a].sample[b], def: (a, b) => L.tpl[a].def[b], hint: (a, b) => L.slot[b], label: (k) => L.label[k] });
    if (edit) s.classList.add("is-typed");
    const fig = document.createElement("figure"); const cap = document.createElement("figcaption");
    cap.textContent = L.tpl[t.id].name + " / " + L.tpl[t.id].v[v];
    fig.append(scaled(s, width * Math.min(1.5, Math.max(0.8, parseFloat(s.style.width) / 440))), cap); g.append(fig);
    jobs.push(settle(s).then((over) => { if (over.length) window.__over.push(t.id + "/" + v + ": " + over.join()); }));
  }
}
await Promise.all(jobs);
await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
window.__ready = true;
</script></body></html>`;
await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, html);
console.log("wrote", OUT);
