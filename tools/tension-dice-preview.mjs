#!/usr/bin/env node
/**
 * Tension Dice — preview generator.
 *
 * Writes a page that mounts the SHIPPED dice module
 * (`scripts/features/clocks-tracker/tension/dice/index.mjs`) over a stand-in
 * HUD on a map. The module is handed six Socket centres and the dial, exactly
 * as the real HUD will hand them, and the page does with its events what the
 * HUD will do: strikes the Socket paper on contact, recoils the dial, shakes,
 * brings in the Clearing's band and the call-outs. Nothing about the dice is
 * restated here.
 *
 *   node tools/tension-dice-preview.mjs [--out=.preview/tension-dice.html] [--map=<image>[,<image>…]]
 *   node tools/preview-server.mjs 8937
 *   → http://localhost:8937/.preview/tension-dice.html
 *
 * SERVE IT, from the repository root: a file:// page does not run its module
 * script. `--map` copies images beside the page (the folder is git-ignored;
 * the repository is public and ships no maps) for `?map=<file name>`.
 *
 * Query parameters:
 *   n=0..6            dice seated at the start (default 3)
 *   vals=516243       the faces they show, Socket 1 to 6 (0 = a sealed die: the seal on every side)
 *   act=seat|seat6|risky|single|clearing|unseat   a call to make on load (comma-separated: queued)
 *   faces=161234      what the roll comes to (default: a seeded roll)
 *   seek=<seconds>    step a paused clock this far into the call, for a still
 *   clock=manual      the same stepped clock without seeking: drive window.__step(ms)
 *   combat=1          the dimmed, locked look
 *   motion=<scale>    the motion tier (1 default, 0 = no motion, 1.4 cinematic)
 *   shed=0..5         start the frame budget's ladder this many rungs down
 *   physics=0         never load Rapier: every roll takes the scripted path
 *   fx=0              the dice alone: no rings, flashes or sparks from the module
 *   ui=<scale>        the HUD's scale (1.25 at 1440p, 2 at 4K)
 *   gm=1, col=1       the GM's HUD; the collapsed disc
 *   map=dark|bright|<file>   the floor; mapy=<percent> its vertical position
 *   hold=<ms>         how long a result stays lit
 *   seed=<n>          the paths the dice take
 *   panel=0           hide the controls
 *
 * `window.__td` exposes { dice, S, start(kind), reset(n), stats(), busy } and
 * `window.__ready`; `window.__errors` collects anything thrown.
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const OUT = resolve(ROOT, arg("out") ?? ".preview/tension-dice.html");

const rel = relative(dirname(OUT), ROOT).replaceAll("\\", "/") || ".";
if (relative(ROOT, OUT).startsWith("..")) {
  console.warn("warning: --out is outside the repository; the page's imports only resolve when served from the repo root.");
}
const MAPS = "tension-dice-maps";
mkdirSync(join(dirname(OUT), MAPS), { recursive: true });
const maps = (arg("map") ?? "").split(",").filter(Boolean).map((file) => {
  copyFileSync(resolve(file), join(dirname(OUT), MAPS, basename(file)));
  return basename(file);
});

const template = readFileSync(join(ROOT, "tools/templates/tension-dice-preview.html"), "utf8");
writeFileSync(OUT, template.replaceAll("__ROOT__", rel).replaceAll("__MAPS__", `./${MAPS}`));
const page = relative(ROOT, OUT).replaceAll("\\", "/");
console.log(`wrote ${page} — serve with: node tools/preview-server.mjs 8937, then /${page}`);
if (maps.length) console.log(`maps: ${maps.map((m) => `?map=${m}`).join("  ")}`);
