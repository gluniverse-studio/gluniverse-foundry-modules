/**
 * tools/map-drop-check.mjs: does Drop a Map In still find printed squares, and put the grid there?
 *
 *   node tools/map-drop-check.mjs                 made-up maps with known squares
 *   node tools/map-drop-check.mjs <folder>        also a folder of real maps with their size in the
 *                                                 name (`Crypt 30x20.jpg`); needs ImageMagick
 *
 * Zero problems required. A wrong grid that says it is sure is the failure that hurts: nobody
 * looks twice at it.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { execFile } from "node:child_process";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { findGrid } from "../scripts/features/map-drop/look/grid.mjs";
import { arePrinted, squaresFor } from "../scripts/features/map-drop/look/squares.mjs";
import { readName, titleOf } from "../scripts/features/map-drop/look/names.mjs";
import { floorsIn, sameMaps } from "../scripts/features/map-drop/look/together.mjs";
import { fitted, gridAcross, gridFromBox, sceneFor, squaresOfScene, squaresOn } from "../scripts/features/map-drop/look/lining.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const problems = [];
let passed = 0;
const ok = (c, msg) => { if (c) passed++; else problems.push(msg); };
const near = (a, b, by) => Math.abs(a - b) < by;

/* ── made-up maps ──────────────────────────────────────────────────────── */
function chance(at) { return () => { at = (at * 1664525 + 1013904223) % 4294967296; return at / 4294967296; }; }
/** A rough ground with furniture on it, and squares if there are any. */
function ground(width, height, printed = null, light = 120) {
  const next = chance(7);
  const values = new Float32Array(width * height);
  for (let i = 0; i < values.length; i++) values[i] = light + (next() - 0.5) * 40;
  if (printed) {
    const { side, first = [0, 0], by = 14, dashed = false } = printed;
    const line = (at, from) => { const away = Math.abs(((((at + 0.5 - from) / side) % 1) + 1.5) % 1) - 0.5; return Math.max(0, 1 - Math.abs(away * side) / 1.2); };
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) values[y * width + x] -= by * Math.max(dashed && y % 12 > 6 ? 0 : line(x, first[0]), dashed && x % 12 > 6 ? 0 : line(y, first[1]));
  }
  for (let i = 0; i < 40; i++) {
    const [l, t, w, h] = [Math.floor(next() * width), Math.floor(next() * height), 20 + next() * 90, 20 + next() * 90], own = next() * 255;
    for (let y = t; y < Math.min(height, t + h); y++) for (let x = l; x < Math.min(width, l + w); x++) values[y * width + x] = own;
  }
  return { width, height, data: Uint8Array.from(values, (v) => Math.max(0, Math.min(255, v))) };
}
for (const [what, printed, light] of [["no whole number of pixels", { side: 43.7 }], ["beginning away from the edge", { side: 52, first: [17, 31] }], ["faint", { side: 50, by: 7 }], ["dashed", { side: 50, by: 16, dashed: true }], ["dark on dark", { side: 50, by: 9 }, 30], ["light", { side: 50, by: -12 }, 90]]) {
  const f = findGrid(ground(1500, 1000, printed, light));
  ok(arePrinted(f) && near(f.square[0], printed.side, 0.06) && near(f.square[1], printed.side, 0.06), `squares that are ${what}: ${JSON.stringify(f?.square)}`);
  if (printed.first) ok(near(f.corner[0], 17, 0.6) && near(f.corner[1], 31, 0.6), `their corner: ${f.corner}`);
}
ok(!arePrinted(findGrid(ground(1200, 900))), "no squares on a ground without any");
{ const boards = ground(1200, 900); for (let y = 0; y < 900; y += 30) boards.data.fill(20, y * 1200, (y + 1) * 1200); ok(!arePrinted(findGrid(boards)), "floorboards are no squares"); }
{ const room = ground(1200, 900); for (let y = 200; y < 600; y++) for (let x = 300; x < 800; x++) if (x % 40 === 0 || y % 40 === 0) room.data[y * 1200 + x] = 10; ok(!arePrinted(findGrid(room)), "the tiles of one room are no squares of the map"); }
ok(findGrid({ width: 20, height: 20, data: new Uint8Array(400) }) === undefined && !arePrinted(findGrid({ width: 600, height: 400, data: new Uint8Array(240000) })), "an empty picture says nothing");

/* ── what it makes of it ───────────────────────────────────────────────── */
const size = { width: 3000, height: 2000 }, found = { strength: 25, spread: 1, slack: 0.001 }, none = { size: undefined, pixels: undefined };
ok(squaresFor(size, { ...found, square: [99.98, 100.01], corner: [0.2, -0.1] }, none).across === 30, "lines that end at the edge fit exactly");
ok(squaresFor(size, { ...found, spread: 0.7, square: [50, 50], corner: [0, 0] }, readName("Crypt 30x20.jpg")).across === 30, "the name decides when tiles are half a square");
for (const [name, from] of [["Crypt 20x30.jpg", "name"], ["Crypt.jpg", "size"]]) { const s = squaresFor(size, undefined, readName(name)); ok(s.from === from && !s.isSure, `${name}: from the ${from}, and only a guess`); }
ok(squaresFor({ width: 1919, height: 1080 }, undefined, none).from === "nothing", "nothing at all is a guess");
ok(titleOf("x/MW18 - Old_Warehouse 40x30 Grid H-res.jpg") === "MW18 Old Warehouse", "the name without how the file was made");
{
  const one = (id, path, isPrinted, k = 1) => ({ id, width: 3000 * k, height: 2000 * k, name: readName(path), isPrinted });
  const all = [one(1, "Crypt grid.jpg", true), one(2, "Crypt no grid.jpg", false, 0.5), one(3, "Keep level 2.jpg", false), one(4, "Keep level 1.jpg", false)];
  const maps = sameMaps(all);
  ok(maps.length === 3 && maps[0].best === 2 && maps[0].squaresFrom === 1, "the copy without squares is played on, and the other says where they are");
  ok(floorsIn(all, maps)[0]?.ids.join() === "4,3", "floors, from the lowest up");
}

/* ── where Foundry draws it ────────────────────────────────────────────── */
/** Foundry's own sum (grid/square.mjs calculateDimensions and Scene#getDimensions). */
function drawn(s) {
  const x = Math.ceil(s.padding * s.width * (1 / s.grid)) * s.grid, y = Math.ceil(s.padding * s.height * (1 / s.grid)) * s.grid;
  return { left: x - s.shiftX, top: y - s.shiftY, room: [x, y] };
}
for (const [W, H, square, corner] of [[3000, 2000, [100, 100], [0, 0]], [2505, 1670, [83.5, 83.5], [31, 17]], [1400, 1400, [35, 35], [10, 34]], [8400, 5600, [280, 280], [0, 0]], [4096, 4096, [136.5333, 136.5333], [0, 0]], [3000, 2000, [70.4, 69.1], [60, 2]]]) {
  const s = sceneFor({ width: W, height: H }, { square, corner });
  const d = drawn(s);
  ok(Number.isInteger(s.grid) && s.grid >= 20 && Number.isInteger(s.width) && Number.isInteger(s.shiftX), "Foundry takes it");
  ok(d.left >= 0 && d.top >= 0, `${W}×${H}: nothing of the picture is cut off`);
  // The first line of the picture and its last have to be on a line of the grid.
  for (const [i, lead, all, px] of [[0, d.left, s.width, W], [1, d.top, s.height, H]]) {
    const n = Math.floor((px - corner[i]) / square[i]);
    for (const k of [0, n]) { const at = (lead + ((corner[i] + k * square[i]) * all) / px) / s.grid; ok(near(at, Math.round(at), 1.2 / s.grid), `${W}×${H}: line ${k} is ${((at - Math.round(at)) * s.grid).toFixed(2)} px off`); }
  }
  const back = squaresOfScene({ width: W, height: H }, s);
  ok(near(back.square[0], square[0], 0.05) && near(back.corner[0], corner[0], 0.6), "and it reads back the same");
}
ok(near(gridFromBox([103, 99, 297, 303], [3, 3]).square[0], 100, 0.01), "a box over three squares");
ok(fitted(size, { square: [99.2, 99.2], corner: [1.5, 2] }).square[0] === 100, "a box drawn by hand is right to the pixel");
for (const px of [3040, 3060]) ok(fitted({ width: px, height: px }, { square: [100, 100], corner: [0, 0] }).square[0] === 100, `a picture of ${px} px that ends inside a square keeps the box that was drawn`);
ok(squaresOn(size, gridAcross(size, 30)).down === 20, "so many squares across");

/* ── words ─────────────────────────────────────────────────────────────── */
const lang = JSON.parse(readFileSync(resolve(ROOT, "lang/map-drop.en.json"), "utf8")).GLMD;
const dir = resolve(ROOT, "scripts/features/map-drop");
for (const f of readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith(".mjs"))) for (const m of readFileSync(join(dir, f), "utf8").matchAll(/["'`]GLMD\.([A-Za-z0-9.]+)["'`]/g)) ok(m[1].split(".").reduce((o, k) => o?.[k], lang) !== undefined, `${f}: GLMD.${m[1]}`);
for (const k of ["tiles", "name", "size", "nothing"]) ok(lang.row.guess[k], `row.guess.${k}`);

/* ── real maps ─────────────────────────────────────────────────────────── */
if (process.argv[2]) {
  const run = promisify(execFile);
  const files = readdirSync(process.argv[2], { recursive: true }).map((f) => join(process.argv[2], String(f))).filter((f) => /\.(jpe?g|png|webp)$/i.test(f) && statSync(f).isFile());
  const count = { printed: 0, right: 0, wrong: 0, silent: 0 };
  const jobs = files.map((f) => async () => {
    const name = readName(f);
    if (!name.size) return;
    const { stdout: dims } = await run("magick", ["identify", "-format", "%w %h\n", f]);
    const [width, height] = dims.split("\n")[0].split(" ").map(Number);
    const k = Math.min(1, 2400 / Math.max(width, height)), w = Math.round(width * k), h = Math.round(height * k);
    const { stdout } = await run("magick", [`${f}[0]`, "-resize", `${w}x${h}!`, "-colorspace", "Gray", "-depth", "8", "gray:-"], { encoding: "buffer", maxBuffer: 1e8 });
    const g = findGrid({ width: w, height: h, data: new Uint8Array(stdout) });
    if (!arePrinted(g)) { count.silent++; return; }
    count.printed++;
    const s = squaresFor({ width: w, height: h }, g, none);
    const fits = [name.size, [...name.size].reverse()].some(([a, b]) => Math.abs(w / s.square[0] - a) < 1.05 && Math.abs(h / s.square[1] - b) < 1.05);
    if (fits) count.right++; else { count.wrong++; console.log(`  not as its name says: ${f} ${s.across}×${s.down}`); }
  });
  await Promise.all(Array.from({ length: 6 }, async () => { while (jobs.length) await jobs.pop()().catch((e) => console.log("  unreadable:", e.message.slice(0, 90))); }));
  console.log(`real maps: ${count.printed} with printed squares, ${count.right} as the name says, ${count.wrong} not; ${count.silent} without.`);
}

if (problems.length) { console.error(problems.map((p) => `✗ ${p}`).join("\n")); console.error(`\nmap-drop-check: ${problems.length} problems`); process.exit(1); }
console.log(`map-drop-check: 0 problems, ${passed} assertions passed.`);
