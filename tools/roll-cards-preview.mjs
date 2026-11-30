#!/usr/bin/env node
/**
 * Roll Cards — every state the stream's roll card and status card can be in, side by side.
 *
 * The overlay preview (`tools/stream-preview.mjs`) shows a capture frame with a handful of cards in
 * their stacks. This page is the card gallery behind it: one cell per state, each the shipped card
 * over the shipped stylesheets, on a stand-in map. The cells are `tools/roll-cards-cells.mjs`: Chat
 * Cards' captured PF2e world read as the stream login by the shipped reader, plus the typed-line and
 * Daggerheart models.
 *
 * URL parameters:
 *   scale=<n>   the card scale, as `ChatOverlay#applySettings` writes it for a 1920px frame
 *               (default 0.5, the shipped `cardScale`)
 *   play        play every entrance (pending, then the dice landing) instead of the settled cards
 *   only=<ids>  comma-separated cell ids to draw (the `data-cell` on each cell)
 *   floor=light a light map under the cards instead of the dark one
 *   sound       play the cards' sounds out loud while `play` runs (they are always logged)
 *
 * Serve it; a file:// page does not run its module script:
 *
 *   node tools/roll-cards-preview.mjs && node tools/preview-server.mjs 8979
 *   → http://localhost:8979/.preview/roll-cards.html
 *
 * `document.body.dataset.done` is set once every card has settled; `window.__cards` holds every card
 * (`{ id, card }`), for probes that re-render one (a name-fit measurement, say), and `window.__sounds`
 * every sound a card asked for, with where its peak was placed (`{ name, delay, offset, volume }`).
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { galleryCells } from "./roll-cards-cells.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const outArg = process.argv.find((a) => a.startsWith("--out="));
const OUT = resolve(ROOT, outArg ? outArg.slice("--out=".length) : ".preview/roll-cards.html");
const CELLS = JSON.stringify(galleryCells()).replace(/</g, "\\u003c");

const html = String.raw`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Roll Cards preview</title>
<link rel="stylesheet" href="/styles/gl-fonts.css">
<link rel="stylesheet" href="/styles/gl-tokens.css">
<link rel="stylesheet" href="/styles/gl-motion.css">
<link rel="stylesheet" href="/styles/stream.css">
<link rel="stylesheet" href="/styles/stream-cards.css">
<link rel="stylesheet" href="/styles/stream-cards-daggerheart.css">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css">
<script src="https://cdnjs.cloudflare.com/ajax/libs/pixi.js/7.4.2/pixi.min.js"></script>
<style>
  /* Page chrome only: none of this ships. */
  /* PF2e's action glyphs, from the linked system install (a live world has them from PF2e). */
  @font-face { font-family: "Pathfinder2eActions"; src: url("/.preview/systems/pf2e/fonts/pathfinder-2e-actions.woff2") format("woff2"); }
  html, body { margin: 0; }
  html { background: #121710; }
  body {
    min-height: 100vh; color: #ddd; font: 12px/1.4 system-ui, sans-serif;
    background:
      radial-gradient(40% 38% at 30% 62%, rgb(110 84 50 / .55), transparent 70%),
      radial-gradient(50% 45% at 72% 30%, #3a5230, transparent 75%),
      radial-gradient(90% 80% at 50% 50%, #2c3a24, #121710);
  }
  body.pv-light { background: radial-gradient(90% 80% at 50% 50%, #d9cba8, #b7a57c); color: #222; }
  .pv-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(var(--pv-col, 380px), 1fr)); gap: 22px 26px; padding: 22px; align-items: start; }
  .pv-cell { min-width: 0; }
  .pv-cap { margin: 0 0 6px; font-size: 11px; letter-spacing: .1em; text-transform: uppercase; opacity: .75; }
  .pv-stack { display: grid; gap: 6px; justify-items: start; }
</style></head>
<body>
<script type="module">
import { RollCard } from "/scripts/features/stream-cards/cards/roll-card.js";
import { StatusCard } from "/scripts/features/stream-cards/cards/status-card.js";
import { defaultLabel } from "/scripts/features/stream-cards/cards/labels.mjs";
import { sealPending } from "/scripts/features/stream-cards/cards/view-model.mjs";
import { cardSoundPlayer } from "/scripts/features/stream-cards/cards/sound.mjs";
import { DAMAGE_ONLY_COLORS, MATERIAL_COLORS } from "/scripts/features/pf2e-aoe/render/look.mjs";

const CELLS = ${CELLS};
const COLORS = { ...MATERIAL_COLORS, ...DAMAGE_ONLY_COLORS };

const qs = new URLSearchParams(location.search);
const scale = Number(qs.get("scale")) || 0.5;
const play = qs.has("play");
const only = qs.get("only")?.split(",").filter(Boolean) ?? null;
if (qs.get("floor") === "light") document.body.classList.add("pv-light");
// The shipped player over a stand-in engine: every sound is logged, and heard only with ?sound.
const sound = cardSoundPlayer({
  volume: () => 1,
  log: (window.__sounds = []),
  audio: () => ({
    interface: null,
    play(src, { volume, delay, offset }) {
      if (!qs.has("sound")) return;
      const a = new Audio("/" + src.replace(/^modules\/[^/]+\//, ""));
      a.volume = volume;
      setTimeout(() => { a.currentTime = offset; a.play().catch(() => {}); }, delay * 1000);
    }
  })
});
document.body.style.setProperty("--glus-rc-scale", String(scale));
document.body.style.setProperty("--pv-col", Math.max(240, 38 * 19.2 * scale + 24) + "px");

const grid = document.createElement("div");
grid.className = "pv-grid";
document.body.append(grid);

await Promise.all(CELLS.filter((c) => !only || only.includes(c.id)).map(async (c) => {
  const cell = document.createElement("section");
  cell.className = "pv-cell";
  cell.dataset.cell = c.id;
  cell.innerHTML = '<p class="pv-cap"></p><div class="pv-stack"></div>';
  cell.querySelector(".pv-cap").textContent = c.caption;
  grid.append(cell);
  const rolled = !c.status && !!c.view.plate?.die;
  const card = c.status
    ? new StatusCard(c.status, { label: () => null })
    : new RollCard(play && rolled ? sealPending(c.view) : c.view, { label: defaultLabel, colors: COLORS, sound });
  cell.querySelector(".pv-stack").append(card.element);
  (window.__cards ??= []).push({ id: c.id, card });
  if (c.status) return play ? card.enter() : card.fitName();
  if (!play) return card.settle();
  await card.enter();
  // The dice "land" a moment after the post, as diceSettled reports them on a live stream.
  if (rolled) {
    await new Promise((r) => setTimeout(r, 1400));
    await card.land(c.view);
  }
}));
document.body.dataset.done = "";
</script>
</body></html>
`;

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, html);
console.log("wrote " + OUT);
