#!/usr/bin/env node
/**
 * GLUniverse Suite — Tension Dice consistency check.
 *
 *   node tools/tension-dice-check.mjs
 *
 * The 3D dice of the Tension Clock (`scripts/features/clocks-tracker/tension/dice/`)
 * fail SILENTLY almost everywhere. A die that settles on a face the GM did not
 * roll is a perfectly good-looking die. An event spelled one way where it is
 * fired and another where it is heard is a HUD that never flashes. A shed name
 * nobody reads never degrades; a draw that skips `Surfaces.use()` paints a
 * canvas nobody can see; a motion claim switched on and never off keeps every
 * idle-rate drop in the suite from happening for the rest of the session. And a
 * module that reads the world cannot be previewed, so the preview then
 * flatters a copy nobody ships. And a face is a texture now: a pip that
 * bleeds into its neighbour's mips, a 1 that is told apart by nothing, or a
 * stroke bright enough to look lit at rest all draw without a word.
 *
 * This drives the shipped modules: the real Rapier engine for the pre-runs
 * and the relabel, and the real `createTensionDice` on a stepped clock with a
 * stand-in document that has no WebGL, which is exactly the "unavailable" path
 * the feature must survive anyway.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = "scripts/features/clocks-tracker/tension/dice";
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");
const load = (rel) => import(pathToFileURL(join(ROOT, rel)).href);
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/([^:"'`\\])\/\/[^\n"'`]*$/gm, "$1");

const problems = [];
let passed = 0;
const fail = (where, msg) => problems.push(`${where}: ${msg}`);
const ok = (cond, where, msg) => (cond ? passed++ : fail(where, msg));
const section = async (title, fn) => {
  const before = problems.length;
  try { await fn(); } catch (e) { fail(title, `threw: ${e?.stack ?? e}`); }
  console.log(`${problems.length === before ? "✓" : "✗"} ${title}`);
};

const FILES = readdirSync(join(ROOT, DIR)).filter((f) => f.endsWith(".mjs")).sort();
const SRC = Object.fromEntries(FILES.map((f) => [f, strip(read(`${DIR}/${f}`))]));
const ALL = Object.values(SRC).join("\n");

const HEADER = read(`${DIR}/index.mjs`).split("\nimport {")[0];

const C = await load(`${DIR}/const.mjs`);
const M = await load(`${DIR}/math.mjs`);
const P = await load(`${DIR}/physics.mjs`);
const S = await load(`${DIR}/scripted.mjs`);
const T = await load(`${DIR}/tracks.mjs`);
const ST = await load(`${DIR}/stage.mjs`);
const FX = await load(`${DIR}/fx.mjs`);
const { graphiteBlock } = await load(`${DIR}/block.mjs`);
const LOOK = await load(`${DIR}/look.mjs`);
const F = await load(`${DIR}/faces.mjs`);
const THREE = await load("scripts/vendor/three/three.module.min.js");
const INDEX = await load(`${DIR}/index.mjs`);
const { Budget } = await load("scripts/core/budget.mjs");
const { INK_SIGNAL } = await load("scripts/core/theme.mjs");

/* ══════════════════════════════════════════════════════════════════════ */

await section("the module is pure of the world and its vendored engine resolves", () => {
  for (const [f, src] of Object.entries(SRC)) {
    for (const [re, what] of [
      [/\bgame\s*\./, "reads `game`"], [/\bfoundry\s*\./, "reads `foundry`"], [/\bui\s*\.(notifications|windows|chat|sidebar)/, "reads `ui`"],
      [/\bHooks\s*\./, "touches Hooks"], [/\bCONFIG\s*\./, "reads CONFIG"], [/\bcanvas\s*\.(scene|stage|app|tokens|grid|primary|interface|dimensions|ready|perception)\b/, "reads Foundry's canvas"],
      [/\bMath\.random\b/, "calls Math.random: a die's path and its face must come from a seed"],
      [/prefers-reduced-motion/, "reads the OS motion preference (the suite does not honour it)"],
      [/\blocalStorage\b|\bfetch\s*\(/, "reaches outside itself"],
    ]) ok(!re.test(src), `${DIR}/${f}`, what);
    for (const m of src.matchAll(/(?:^|\n)\s*(?:import|export)[^;'"]*?from\s*["']([^"']+)["']/g)) {
      const spec = m[1];
      const fine = /^\.\/[\w-]+\.mjs$/.test(spec) || /^\.\.\/\.\.\/\.\.\/\.\.\/core\/(budget|gl-surfaces|theme)\.mjs$/.test(spec) || (f === "three.mjs" && spec === "../../../../vendor/three/three.module.min.js");
      ok(fine, `${DIR}/${f}`, `imports "${spec}": only its own files, core/budget, core/gl-surfaces, core/theme and (through three.mjs) three are allowed`);
    }
    ok(f === "three.mjs" || !/vendor\/three/.test(src), `${DIR}/${f}`, "imports three from the vendor path; go through ./three.mjs");
  }
  for (const rel of ["scripts/vendor/three/three.module.min.js", "scripts/vendor/rapier/rapier.mjs", "scripts/vendor/rapier/LICENSE", "scripts/vendor/rapier/README.md"]) ok(existsSync(join(ROOT, rel)), rel, "missing");
  ok(fileURLToPath(P.RAPIER_URL) === join(ROOT, "scripts/vendor/rapier/rapier.mjs"), "physics.mjs", `RAPIER_URL points at ${P.RAPIER_URL}, not the vendored engine`);
  ok(/Apache License/.test(read("scripts/vendor/rapier/LICENSE")), "scripts/vendor/rapier/LICENSE", "is not the Apache licence the package ships");
  ok(/0\.21\.0/.test(read("scripts/vendor/rapier/README.md")), "scripts/vendor/rapier/README.md", "does not name the vendored version");
  // the map is not shipped: left in, every client with developer tools open logs a 404 for it
  ok(!/sourceMappingURL/.test(read("scripts/vendor/rapier/rapier.mjs").slice(-400)), "scripts/vendor/rapier/rapier.mjs", "ends in a sourceMappingURL comment for a map that is not shipped");
  ok(/sourceMappingURL/.test(read("scripts/vendor/rapier/README.md")), "scripts/vendor/rapier/README.md", "does not record the one line removed from the upstream file");
  // the engine is 4 MB: it is loaded by a dynamic import, the first time a die is on the clock, and by nothing else
  ok(/import\(url\)/.test(SRC["physics.mjs"]) && !/from\s*["'][^"']*rapier/.test(ALL), "physics.mjs", "Rapier must be loaded with a dynamic import only");
  const walk = (dir, out = []) => { for (const n of readdirSync(join(ROOT, dir))) { const rel = `${dir}/${n}`; if (statSync(join(ROOT, rel)).isDirectory()) { if (!rel.startsWith("scripts/vendor")) walk(rel, out); } else if (/\.m?js$/.test(n)) out.push(rel); } return out; };
  for (const f of walk("scripts")) if (!f.startsWith(DIR)) ok(!/vendor\/rapier/.test(read(f)), f, "reaches for the vendored Rapier; only tension/dice/physics.mjs may load it");
  const manifest = JSON.parse(read("module.json"));
  ok(![...manifest.esmodules, ...(manifest.scripts ?? [])].some((p) => /rapier/.test(p)), "module.json", "lists Rapier as a module: every world would download 4 MB at load");
});

await section("every name is spelled once: events, actions, contacts", () => {
  const idx = SRC["index.mjs"];
  for (const [key, name] of Object.entries(C.EVENTS)) {
    ok(new RegExp(`emit\\(\\s*EVENTS\\.${key}\\b`).test(idx), "index.mjs", `EVENTS.${key} ("${name}") is never emitted`);
    ok(new RegExp(`\\b${key}\\b`).test(HEADER), "index.mjs", `the header does not tell the HUD what to do on ${key}`);
  }
  for (const m of idx.matchAll(/EVENTS\.([A-Z_]+)/g)) ok(m[1] in C.EVENTS, "index.mjs", `uses EVENTS.${m[1]}, which const.mjs does not define`);
  ok(!/\bemit\(\s*["'`]/.test(ALL), DIR, "an event is emitted by a string literal; use EVENTS");
  ok(new Set(Object.values(C.EVENTS)).size === Object.keys(C.EVENTS).length, "const.mjs", "two events share a name");
  for (const src of [idx, SRC["tracks.mjs"], SRC["fx.mjs"]]) {
    for (const m of src.matchAll(/ACTIONS\.([A-Z_]+)/g)) ok(m[1] in C.ACTIONS, DIR, `uses ACTIONS.${m[1]}, which const.mjs does not define`);
    for (const m of src.matchAll(/CONTACTS\.([A-Z_]+)/g)) ok(m[1] in C.CONTACTS, DIR, `uses CONTACTS.${m[1]}, which const.mjs does not define`);
    ok(!/kind:\s*["'`]/.test(src), DIR, "a contact's kind is a string literal; use CONTACTS");
  }
  for (const [key, kind] of Object.entries(C.CONTACTS)) {
    ok(Number.isFinite(FX.FX_LIFE[kind]), "fx.mjs", `CONTACTS.${key} has no life in FX_LIFE: it would never be pruned, and the stage would claim motion for ever`);
    ok(new RegExp(`CONTACTS\\.${key}\\b`).test(idx), "index.mjs", `CONTACTS.${key} is never announced`);
  }
  for (const key of Object.keys(C.ACTIONS)) ok(new RegExp(`enqueue\\(\\s*ACTIONS\\.${key}\\b`).test(idx), "index.mjs", `ACTIONS.${key} has no move behind it`);
  for (const name of ["on", "setSockets", "setSeated", "setLook", "seat", "unseat", "risky", "single", "clearing", "flush", "destroy", "band"]) ok(new RegExp(`\\b${name}\\b`).test(HEADER), "index.mjs", `the header does not document ${name}()`);
});

await section("it sheds on the shared clock, draws through its surface, and pairs its motion claim", () => {
  const idx = SRC["index.mjs"];
  ok(Object.isFrozen(C.SHED_ORDER) && C.SHED_ORDER.length >= 3 && new Set(C.SHED_ORDER).size === C.SHED_ORDER.length, "const.mjs", "SHED_ORDER must be a frozen list of distinct names");
  ok(/Budget\.ladder\(\s*DICE_ID\s*,\s*SHED_ORDER\s*\)/.test(idx), "index.mjs", "SHED_ORDER is not bound with Budget.ladder(DICE_ID, SHED_ORDER)");
  for (const name of C.SHED_ORDER) ok(new RegExp(`ladder\\.allows\\(\\s*"${name}"\\s*\\)`).test(idx), "index.mjs", `nothing reads ladder.allows("${name}"): that rung never degrades`);
  for (const m of idx.matchAll(/ladder\.allows\(\s*"([^"]+)"\s*\)/g)) ok(C.SHED_ORDER.includes(m[1]), "index.mjs", `reads ladder.allows("${m[1]}"), which SHED_ORDER does not list (it always answers yes)`);
  ok(/Budget\.onChange\(/.test(idx) && /offBudget\(\)/.test(idx) && /ladder\.dispose\(\)/.test(idx), "index.mjs", "the ladder must follow Budget.onChange and be released on destroy()");
  ok(!/(\b[\w.]+)\s*=\s*\1\s*\*\s*0?\.\d+\s*\+\s*\w*(?:dt|ms|frame|delta)\w*\s*\*\s*0?\.\d+/i.test(ALL), DIR, "keeps a private frame-time average; shed through the budget");
  // the surface
  const reg = /Surfaces\.register\(\{([\s\S]*?)\}\);/.exec(idx)?.[1] ?? "";
  for (const k of ["id", "element", "resume", "release", "restore", "holds"]) ok(new RegExp(`\\b${k}\\s*:`).test(reg), "index.mjs", `the surface is registered without \`${k}\``);
  ok(/surface\.dispose\(\)/.test(idx), "index.mjs", "the surface is never disposed");
  ok((idx.match(/stage\.render\(\)/g) ?? []).length === 1, "index.mjs", "stage.render() must be called from exactly one place");
  const draw = /function draw\(\)\s*\{([\s\S]*?)\n  \}/.exec(idx)?.[1] ?? "";
  ok(/surface\.use\(\)/.test(draw) && draw.indexOf("surface.use()") < draw.indexOf("stage.render()") && draw.indexOf("stage.render()") > 0, "index.mjs", "draw() must ask surface.use() before stage.render()");
  ok((ALL.match(/renderer\.render\(/g) ?? []).length === 1 && /renderer\.render\(/.test(SRC["stage.mjs"]), DIR, "the renderer draws from one place only (DiceStage#render)");
  ok(/new THREE\.WebGLRenderer\(/.test(SRC["stage.mjs"]) && !/WebGLRenderer\(/.test(ALL.replace(SRC["stage.mjs"], "")), DIR, "one renderer, made in stage.mjs");
  // a lost context stays lost on its canvas
  ok(/addEventListener\(\s*"webglcontextlost"/.test(idx), "index.mjs", "nothing listens for a lost context");
  const mount = /function mountContext\(\)\s*\{([\s\S]*?)\n  \}/.exec(idx)?.[1] ?? "";
  ok(/createElement\(\s*"canvas"\s*\)/.test(mount) && /stage\.build\(/.test(mount), "index.mjs", "mountContext() must build on a NEW canvas: a lost context stays lost on its own");
  ok(/teardown\(\)/.test(idx) && /forceContextLoss\(\)/.test(SRC["stage.mjs"]), DIR, "a dropped context is not given back");
  // the motion claim
  const claims = [...idx.matchAll(/Budget\.claimMotion\(([^)]*)\)/g)];
  ok(claims.length === 1 && /DICE_ID/.test(claims[0][1]), "index.mjs", "Budget.claimMotion must be called from one place (setMoving), with DICE_ID");
  ok(/setMoving\(busy\(\)\)/.test(idx) && /setMoving\(false\)/.test(idx), "index.mjs", "the motion claim is not released when the dice stop");
  ok(!/setInterval\(/.test(ALL), DIR, "runs a timer loop; the dice draw only while something moves");
  // nothing of the engine's may hold a frame: the budget's clock is every feature's, and one 80 ms search sheds them all
  const phys = SRC["physics.mjs"];
  ok((idx.match(/\.step\(\s*\)/g) ?? []).length === 1 && /function throwFor\(B\)\s*\{[^}]*s\.step\(\)/.test(idx), "index.mjs", "the throw search may run to its end in one place only (throwFor, after the slices)");
  ok(/function ready\(job\)[\s\S]{0,700}\.step\(SEARCH_SLICE_MS\)[\s\S]{0,80}win\.setTimeout\(go/.test(idx) && (idx.match(/\bready\(job\)/g) ?? []).length === 3, "index.mjs", "a Clearing whose throw is not found yet must wait for the search in slices (ready), on both roads out of pump()");
  ok(/growHops\(5\)/.test(idx) && /\.step\(5\)/.test(idx) && /\.step\(AHEAD_MS\)/.test(idx), "index.mjs", "the idle warm-up must work in slices");
  const seatFn = /function seat\(index[\s\S]*?\n  \}/.exec(idx)?.[0] ?? "";
  ok(/wantEngine\(\{ idle: true \}\)/.test(seatFn) && !/wantEngine\(\)/.test(seatFn) && /if \(wanted\) wantEngine\(\)/.test(idx), "index.mjs", "a seat must not start the engine: its init is a long frame inside the slam. It is asked for when the stage is at rest");
  ok(/await R\.init\(\);[\s\S]{0,400}setTimeout\(r, 0\)[\s\S]{0,40}prime\(R\)/.test(phys) && /function prime\(R\)[\s\S]{0,500}world\.step\(\)/.test(phys), "physics.mjs", "the engine's first world step must be paid in a task of its own, apart from its init");
});

await section("the look: every material carries its own environment, every uniform is written, the two suite colours are the tokens'", () => {
  const src = SRC["look.mjs"];
  ok(!/\.environment\s*=/.test(ALL), DIR, "sets scene.environment: in three r169 a material's envMapIntensity is then ignored. Give each material its own envMap");
  const made = [...src.matchAll(/new THREE\.Mesh(?:Physical|Standard)Material\(\{([^}]*)\}/g)];
  ok(made.length >= 1 && made.every((m) => /envMap\s*:/.test(m[1])), "look.mjs", "a PBR material is made without its own envMap");
  ok(!/Mesh(?:Physical|Standard)Material\(/.test(ALL.replace(src, "")), DIR, "a PBR material is made outside look.mjs (and so outside the envMap rule)");
  ok(/INK_SIGNAL\.paper/.test(src) && /INK_SIGNAL\.red/.test(src), "look.mjs", "paper and red must come from core/theme.mjs");
  const tokens = Object.values(INK_SIGNAL).map((h) => h.toLowerCase());
  for (const [f, s] of Object.entries(SRC)) for (const m of s.matchAll(/#[0-9a-fA-F]{6}\b/g)) ok(!tokens.includes(m[0].toLowerCase()), `${DIR}/${f}`, `hardcodes ${m[0]}, a suite colour; read it from INK_SIGNAL`);
  ok(/"lit"/.test(SRC["stage.mjs"]) && C.LOOKS.NORMAL === "normal" && C.LOOKS.COMBAT === "combat" && !Object.values(C.LOOKS).includes("lit"), "const.mjs", "a lit die must never be a resting look");
  ok(!/glShard|uSteps/.test(src) && !C.SHED_ORDER.includes("interior"), "look.mjs", "graphite has no interior pass");
  ok((src.match(/new THREE\.Mesh\(geo,/g) ?? []).length === 1 && /lit && !blank/.test(src), "look.mjs", "one shell per die, with a halo only on a revealed lit result");
});

await section("the casting: closed, outward, inside the rounded physics body", () => {
  const g = graphiteBlock(), { position, normal, finish } = g.attributes;
  ok(g.index && normal.count === position.count && finish.count === position.count && finish.itemSize === 2, "block.mjs", "missing indexed surface data");
  const vertices = [], edges = new Map();
  let outside = 0, flipped = 0, polished = 0, recessed = 0;
  for (let i = 0; i < position.count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(position, i);
    vertices.push(p);
    if (p.distanceTo(p.clone().clampScalar(-0.44, 0.44)) > 0.060001) outside++;
    if (finish.getX(i) > 0.5) polished++;
    if (finish.getY(i) < 0.3) recessed++;
  }
  const labels = vertices.map(p => p.toArray().map(v => Math.round(v * 1e6)).join(","));
  for (let i = 0; i < g.index.count; i += 3) {
    const ids = [0, 1, 2].map(k => g.index.getX(i + k));
    const [a, b, c] = ids.map(j => vertices[j]);
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    // A concave groove can face away from the origin. Compare the winding to the local surface normals.
    if (ids.some(j => n.dot(new THREE.Vector3().fromBufferAttribute(normal, j)) <= 0)) flipped++;
    for (let k = 0; k < 3; k++) {
      const key = [labels[ids[k]], labels[ids[(k + 1) % 3]]].sort().join("|");
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  ok(outside === 0 && polished && recessed, "block.mjs", "shell must fit the collider and have both shoulders and a milled groove");
  ok(flipped === 0, "block.mjs", `${flipped} triangles are degenerate or face inward`);
  ok([...edges.values()].every(count => count === 2), "block.mjs", "open seam or overlapping faces");
  g.dispose();
});

await section("the faces: cut pips, a hazard plate on the 1, and a stroke that is dark until the roll lights it", () => {
  const B = F.bakeFaces(), S = B.cell, W = B.width, A = F.FACE_ATLAS;
  ok(B.map.length === W * B.height * 4 && B.nrm.length === B.map.length && W === S * A.cols && B.height === S * A.rows, "faces.mjs", "the two atlases are not the size FACE_ATLAS says");
  const cellOf = (v) => [F.cellOf(v) % A.cols, Math.floor(F.cellOf(v) / A.cols)];
  ok(new Set([1, 2, 3, 4, 5, 6, F.SEAL].map(F.cellOf)).size === 7 && [1, 2, 3, 4, 5, 6, F.SEAL].every((v) => F.cellOf(v) < A.cols * A.rows), "faces.mjs", "every face and the seal must have a cell of their own in the atlas");
  const px = (arr, v, x, y, c) => { const [cx, cy] = cellOf(v); return arr[((cy * S + y) * W + cx * S + x) * 4 + c]; };
  const area = {}, blobs = {};
  for (let v = 1; v <= 6; v++) {
    let ink = 0, danger = 0, out = 0, lit = 0, n = 0;
    const seen = new Uint8Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const p = px(B.map, v, x, y, 0), d = px(B.map, v, x, y, 1), l = px(B.nrm, v, x, y, 3), fx = (x + 0.5) / S - 0.5, fy = (y + 0.5) / S - 0.5;
      ink += p / 255; danger += d / 255; lit += l / 255;
      if ((p > 0 || d > 0 || l > 0) && Math.max(Math.abs(fx), Math.abs(fy)) > F.FACE.safe) out++;
    }
    const on = (x, y) => px(B.map, v, x, y, 0) > 127;   // connected paper blobs are the pip count
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (on(x, y) && !seen[y * S + x]) {
      n++; const st = [[x, y]]; seen[y * S + x] = 1;
      while (st.length) { const [a, b] = st.pop(); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = a + dx, yy = b + dy; if (xx >= 0 && yy >= 0 && xx < S && yy < S && !seen[yy * S + xx] && on(xx, yy)) { seen[yy * S + xx] = 1; st.push([xx, yy]); } } }
    }
    area[v] = ink / (S * S); blobs[v] = n;
    ok(out === 0, "faces.mjs", `face ${v}: a mark reaches past FACE.safe (${out} texels): it would bleed into its neighbour's mips`);
    if (v !== 1) { ok(n === v, "faces.mjs", `face ${v} draws ${n} pips`); ok(danger === 0 && lit === 0, "faces.mjs", `face ${v} carries the stroke that burns or a lit-only layer: only the 1 may`); }
    else ok(danger > 0 && lit > 0, "faces.mjs", "the 1 has no stroke or no lit-only hatch");
  }
  const pip = area[2] / 2;
  ok(area[1] > 4 * pip, "faces.mjs", `the 1's plate is ${(area[1] / pip).toFixed(1)} pips of paper: it must be told apart by mass (at least four)`);
  ok(blobs[1] <= 2, "faces.mjs", `the 1 is one plate (plus its keyline rim), never a pip pattern: ${blobs[1]} blobs`);
  // the seal (a face this viewer may not see): no mark, one crosshatched shutter over the whole face, the same on every side
  {
    const v = F.SEAL, seen = new Uint8Array(S * S), boxes = [];
    let danger = 0, lit = 0, out = 0;
    const on = (x, y) => px(B.map, v, x, y, 0) > 127;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const p = px(B.map, v, x, y, 0), fx = (x + 0.5) / S - 0.5, fy = (y + 0.5) / S - 0.5;
      danger += px(B.map, v, x, y, 1); lit += px(B.nrm, v, x, y, 3);
      if (p > 0 && Math.max(Math.abs(fx), Math.abs(fy)) > F.FACE.safe) out++;
      if (!on(x, y) || seen[y * S + x]) continue;
      const st = [[x, y]], bb = [x, y, x, y]; seen[y * S + x] = 1;
      while (st.length) { const [a, b] = st.pop(); bb[0] = Math.min(bb[0], a); bb[1] = Math.min(bb[1], b); bb[2] = Math.max(bb[2], a); bb[3] = Math.max(bb[3], b); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = a + dx, yy = b + dy; if (xx >= 0 && yy >= 0 && xx < S && yy < S && !seen[yy * S + xx] && on(xx, yy)) { seen[yy * S + xx] = 1; st.push([xx, yy]); } } }
      boxes.push(bb);
    }
    ok(out === 0, "faces.mjs", `the seal reaches past FACE.safe (${out} texels)`);
    const shine = (x, y) => px(B.map, v, Math.floor((x + 0.5) * S), Math.floor((y + 0.5) * S), 2);
    const texture = Array.from({length: 24}, (_, i) => shine(i / S, 0.2));
    ok(Math.max(...texture) - Math.min(...texture) > 45 && shine(0, 0) < 30 && shine(0, 0) === shine(0.22, 0), "faces.mjs", "the seal needs a machined field and unmarked central band");
    ok(danger === 0 && lit === 0, "faces.mjs", "the seal carries the stroke that burns or a lit-only layer: it must never pass for the 1");
    ok(boxes.length === 1, "faces.mjs", `the seal is one pane: ${boxes.length} marks`);
    const pipH = F.FACE.pip.h * S;
    ok(boxes.every((b) => b[3] - b[1] > 2.5 * pipH && b[2] - b[0] > 2.5 * pipH), "faces.mjs", "the seal is pip-sized: a sealed die must never read as a face");
    ok(boxes.length && Math.min(...boxes.map((b) => Math.min(b[3] - b[1], b[2] - b[0]))) / S > 0.6, "faces.mjs", "the seal's pane must span the face");
    ok(F.FACE_LOOK.seal > 0 && F.FACE_LOOK.seal <= 0.15, "faces.mjs", `the seal's pane covers ${F.FACE_LOOK.seal} of paper: it is a frost, never a mark (0 < cover <= 0.15)`);
  }
  const warning = F.faceField(1);
  for (const [x, y] of [[0.038, 0.09], [0.034, -0.04], [0.033, -0.15]]) {
    const left = warning(-x, y)[1], right = warning(x, y)[1];
    ok(left < 0 && Math.abs(left - right) < 1e-6, "faces.mjs", "the warning stem and dot must be upright and centred");
  }
  ok(warning(0, -0.09)[1] > 0, "faces.mjs", "the lamp needs a gap between stem and dot");
  const pip5 = F.faceField(5);
  ok(pip5(-0.073, 0.073)[0] > 0 && pip5(0.073, -0.073)[0] > 0 && pip5(0.073, 0.073)[0] < 0 && pip5(-0.073, -0.073)[0] < 0, "faces.mjs", "opposite corners must be clipped on each enamel pip");
  ok(px(B.map, 5, S/2, S/2, 3) > 180 && px(B.map, 5, 0, 0, 3) === 0, "faces.mjs", "missing depth inside the pip or a cut on its shoulder");
  ok(F.faceGlyph(1, 28).guards && !F.faceGlyph(F.SEAL, 28).guards, "faces.mjs", "guard marks belong only to the 1");
  // Use the pinned shader and the same material callback the renderer uses.
  const faces = F.createFaces(THREE, { paper: INK_SIGNAL.paper, red: INK_SIGNAL.red });
  const env = new THREE.Texture();
  const make = (state) => LOOK.graphiteMaterial(env, faces, state).material;
  const normal = make({}), blank = make({ blank: true });
  ok(blank.roughness > normal.roughness && blank.roughness === LOOK.FROST.rough && blank.color.r > normal.color.r && blank.envMapIntensity <= normal.envMapIntensity, "look.mjs", "the seal should be lighter and more matte than graphite");
  const sh = { ...THREE.ShaderLib.standard, uniforms: {} };
  normal.onBeforeCompile(sh);
  ok(normal.envMap === env && normal.customProgramCacheKey() === faces.key && sh.vertexShader.includes("vFinish = finish;") && sh.fragmentShader.includes("glfSample();"), "look.mjs", "graphite shader did not bind the casting and atlas");
  for (const u of F.FACE_UNIFORMS) {
    ok(new RegExp(`uniform [a-z0-9D]+ [^;]*\\b${u}\\b`).test(sh.fragmentShader) && sh.uniforms[u], "faces.mjs", `the material does not bind ${u}`);
    ok((sh.fragmentShader.match(new RegExp(`\\b${u}\\b`, "g")) ?? []).length >= 2, "faces.mjs", `${u} is declared and never read`);
  }
  let threw = false;
  try { F.patchFaceShader({ ...THREE.ShaderLib.standard, fragmentShader: "void main() {}" }); } catch { threw = true; }
  ok(threw, "faces.mjs", "a shader without the required hooks must be refused");
  normal.dispose(); blank.dispose(); env.dispose();
  for (const st of [{}, ...Object.values(LOOK.DIE_STATES), { blank: true }, { blank: true, dim: 0.42 }]) {
    const U = faces.uniforms(st);
    for (const u of F.FACE_UNIFORMS) ok(U[u] && U[u].value != null, "faces.mjs", `uniforms(${JSON.stringify(st)}) does not write ${u}`);
    ok(Object.keys(U).length === F.FACE_UNIFORMS.length, "faces.mjs", "uniforms() writes a uniform FACE_UNIFORMS does not list");
  }
  ok(faces.uniforms({ blank: true }).uGlfL.value.z === 1 && faces.uniforms({}).uGlfL.value.z === 0 && faces.uniforms({ blank: true }).uGlfK.value.x === 1, "faces.mjs", "a sealed die (a face this viewer may not see) must wear the seal, and only it");
  ok(faces.uniforms({ blank: true, lit: true }).uGlfK.value.y === 0, "faces.mjs", "a sealed die must never light");
  ok(/if \(uGlfL\.z > 0\.5\) \{ cell = vec2\(0\.0, 2\.0\); glfIsOne = 0\.0; \}/.test(sh.fragmentShader) && F.cellOf(F.SEAL) === 6 && A.cols === 3 && A.rows === 3 && (sh.fragmentShader.match(/vec2\(1\.0 \/ 3\.0\)/g) ?? []).length === 2, "faces.mjs", "the shader's atlas (3 x 3, the seal in cell 6 on every side) no longer matches FACE_ATLAS");
  ok(faces.uniforms({}).uGlfK.value.y === 0 && faces.uniforms({ dim: 0.42 }).uGlfK.value.y === 0 && faces.uniforms({ lit: true }).uGlfK.value.y === 1, "faces.mjs", "only the lit state lights the plate: a 1 at rest never looks lit");
  const rest = faces.uniforms({}).uGlfOne.value, pap = faces.uniforms({}).uGlfPaper.value, lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  ok(lum(rest) < 0.06 * lum(pap), "faces.mjs", `the stroke at rest is ${((lum(rest) / lum(pap)) * 100).toFixed(1)} % of paper's luminance: it must read as an unlit lamp (under 6 %)`);
  faces.dispose();
  // the HUD's 2D die draws the same marks
  for (let v = 1; v <= 6; v++) { const g = F.faceGlyph(v, 28); ok(g.paper.startsWith("M") && (v === 1) === !!g.danger, "faces.mjs", `faceGlyph(${v}) does not give the 2D die its marks`); }
  { const g = F.faceGlyph(F.SEAL, 28); ok(!g.paper && !g.danger && g.lattice && g.band && (g.seal.match(/M/g) ?? []).length === 1, "faces.mjs", "faceGlyph(SEAL): the 2D die wears the seal (one crosshatched shutter), and no face"); }
  ok((F.faceGlyph(5, 28).paper.match(/M/g) ?? []).length === 5 && (F.faceGlyph(1, 28).paper.match(/M/g) ?? []).length === 3, "faces.mjs", "faceGlyph: five pips for a 5; the plate and its two cut-outs for the 1");
});

await section("the approved timings are the ones played", () => {
  const t = C.TIMING, s = t.seat, near = (a, b) => Math.abs(a - b) < 1e-9;
  ok(s.pop === 0.09 && s.hold[0] === 0.13 && s.hold[1] === 0.22 && s.fall === 0.085 && s.stopFrames[0] === 3 && s.stopFrames[1] === 6 && s.bounce === 0.15 && s.snap === 0.1,
    "const.mjs", "the seat is not the approved one (pop 90 ms, hold 130-220, fall 85, hitstop 50-100, bounce 150, snap 100)");
  ok(t.clearAfterSeat === 0.12 && t.hopStopFrames === 2 && t.throwStopFrames === 4, "const.mjs", "the Clearing lifts 120 ms after the sixth; Risky lands on a 2-frame hitstop, the throw on 4");
  ok(t.recoil.squash[0] === 0.035 && t.recoil.squash[1] === 0.075 && t.recoil.shove[0] === 1.5 && t.recoil.shove[1] === 4 && t.recoil.overshoot === 0.3 && t.shake.px[0] === 1.4 && t.shake.px[1] === 7.6 && t.shake.decay === 0.32,
    "const.mjs", "the recoil and shake are not the approved ones");
  const stage = bareStage();
  for (const [k, impact, hold] of [[0, 0.305, 3 / 60], [5, 0.395, 6 / 60]]) {
    const d = T.makeDrop(stage, k, 4, { seed: 9 });
    ok(near(d.impact, impact) && near(d.hold, hold) && near(d.land2, impact + hold + 0.15) && near(d.dur, impact + hold + 0.25), "tracks.mjs", `die ${k + 1} does not land on the approved beats (impact ${d.impact}, hold ${d.hold})`);
    d.apply(d.dur); d.done();
    const pose = stage.dice[k].pose, at = stage.toWorld(stage.sockets[k], M.V3(0, 0.5, 0), stage.dice[k].lq);
    ok(pose.p.distanceTo(at.p) < 1e-9 && pose.q.angleTo(at.q) < 1e-6 && pose.k === 1 && pose.sq === 1, "tracks.mjs", `die ${k + 1} does not end seated square in its Socket`);
    ok(M.upOf(stage.dice[k].lq).value === 4, "tracks.mjs", "a seated die does not show the value it was given");
    // it comes in from above and never dips under its seat
    let top = 0, low = 9;
    for (let i = 0; i <= 200; i++) { d.apply((d.dur * i) / 200); top = Math.max(top, stage.dice[k].pose.p.y); low = Math.min(low, stage.dice[k].pose.p.y / stage.dice[k].pose.size); }
    ok(top > at.p.y * 2 && low > 0.3, "tracks.mjs", `die ${k + 1} does not drop in from above`);
  }
  // the contact: the dial compresses and shoves by the approved amounts, first die to sixth
  const geo = { ui: 1, unit: 116, width: 1920, sockets: stage.socketPx, dial: { x: 960, y: 102, edge: 90, pocket: 32 }, floorLeft: 600, sparks: true };
  for (const [k, p, squash, shake] of [[0, 0, 0.035, 1.4], [5, 1, 0.075, 7.6]]) {
    const hit = { kind: C.CONTACTS.SEAT, T: 0, rate: 1, hold: 0.05, k, p, heavy: k === 5, jit: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6] };
    const out = FX.drawContacts([hit], 0.02, geo);
    ok(near(out.recoil.scale, 1 - squash) && near(out.recoil.shakeY, shake), "fx.mjs", `the hitstop of die ${k + 1} recoils ${out.recoil.scale} and shakes ${out.recoil.shakeY}`);
    ok(out.svg.includes(INK_SIGNAL.paper) && (k === 5 ? out.svg.includes(INK_SIGNAL.red) || FX.seatTone(hit) === "r" : true), "fx.mjs", "the struck-paper frame is missing");
    const late = FX.drawContacts([hit], 5, geo);
    ok(!late.live && late.svg === "" && FX.sameRecoil(late.recoil, FX.STILL), "fx.mjs", "a contact outlives its life");
    const slow = FX.drawContacts([{ ...hit, rate: 2 }], 0.04, geo);
    ok(near(slow.recoil.scale, 1 - squash), "fx.mjs", "a contact played at half speed must still be in its hitstop at twice the time");
  }
  ok(FX.seatTone({ p: 0.4 }) === "p" && FX.seatTone({ p: 0.6 }) === "e" && FX.seatTone({ p: 1, heavy: true }) === "r", "fx.mjs", "the second ring takes the clock's heat from the fourth die and red on the sixth");
});

await section("faces are exact: the relabel lands on the roll for every face, seed and path", async () => {
  // the maths first, so it is proven even where the engine cannot load
  for (let v = 1; v <= 6; v++) for (const r of M.ROT24) {
    const { axis } = M.upAxis(r), fix = M.faceFix(v, axis), q = r.clone().multiply(fix);
    ok(M.upOf(q).value === v && M.upOf(q).dot > 0.999999, "math.mjs", `faceFix(${v}) does not bring ${v} up`);
    ok(M.ROT24.some((s) => Math.abs(s.dot(fix)) > 0.999999), "math.mjs", `faceFix(${v}) is not a symmetry of the cube: the drawn die and the simulated body would differ`);
  }
  ok(M.ROT24.length === 24, "math.mjs", "the cube has 24 rotations");
  for (let v = 1; v <= 6; v++) for (let turn = 0; turn < 4; turn++) ok(M.upOf(M.seatQuat(v, turn)).value === v, "math.mjs", `seatQuat(${v}, ${turn}) does not show ${v}`);
  for (let v = 1; v <= 6; v++) ok(M.FACE_NORMAL[v].clone().add(M.FACE_NORMAL[7 - v]).length() < 1e-9, "math.mjs", "opposite faces must sum to seven");

  const engine = await P.loadPhysics();
  ok(engine, "physics.mjs", "Rapier did not load under Node (the scripted path is still checked below)");
  const bands = [{ xl: -3.2, xr: 7.2, zb: -1.2, zf: 1.3 }, { xl: -5.0, xr: 5.0, zb: -1.24, zf: 1.24 }, { xl: -2.4, xr: 4.4, zb: -0.4, zf: 2.1 }];
  const checkThrow = (sim, where) => {
    ok(sim.flat && sim.frames.length === sim.n && sim.ups.length === 6, where, "a throw that is not flat at rest was accepted");
    for (let rot = 0; rot < 6; rot++) {
      const values = [0, 1, 2, 3, 4, 5].map((k) => 1 + ((k + rot) % 6)), fixes = P.remapThrow(sim, values);
      for (let k = 0; k < 6; k++) { const r = P.restingFace(sim, fixes, k); ok(r.value === values[k] && r.dot > 0.9995, where, `die ${k} rests on ${r.value} (${r.dot.toFixed(4)}), the roll was ${values[k]}`); }
    }
    // through the track, where a HUD would see it: lift, leap, throw, rest
    const stage = bareStage(); stage.setSeated([1, 2, 3, 4, 5, 6]);
    const values = [1, 1, 6, 3, 0, 4], thr = T.makeThrow(stage, sim, values);
    for (let i = 0; i <= 40; i++) thr.apply(((thr.T2 + sim.play) * i) / 40);
    thr.settle();
    stage.dice.forEach((d, k) => {
      const up = M.upOf(d.pose.q);
      ok((values[k] === 0 ? d.blank : up.value === values[k]) && up.dot > 0.9995 && Math.abs(d.pose.p.y - 0.5) < 0.03 && d.pose.size === 1, where, `the thrown die ${k} does not rest on ${values[k]}`);
    });
    ok(JSON.stringify(thr.ones) === "[0,1]", where, "the 1s are not reported");
    const floor = T.throwHits(stage, sim);
    ok(floor.filter((h) => h.first).length === 1 && floor.every((h) => (h.first ? h.hold === sim.hold : h.hold === 0)), where, "exactly one die takes the throw's hitstop, even when two touch on one frame");
    thr.result(true);
    ok(stage.dice.every((d, k) => d.look === (values[k] === 1 ? "lit" : "dim")), where, "only the 1s light; a blank die never does");
    thr.done();
    ok(stage.count() === 0, where, "the Sockets are not empty after a Clearing");
  };
  if (engine) {
    let found = 0, tried = 0;
    for (const B of bands) for (let seed = 1; seed <= 12; seed++) {
      const s = new P.ThrowSearch({ seed, B }); s.step(); tried++;
      if (!s.result) continue;
      found++; checkThrow(s.result, `physics.mjs throw seed ${seed}`);
      ok(s.result.minD > 0.95 && s.result.hit0 > 0, `physics.mjs throw seed ${seed}`, "the dice rest inside each other, or never touch the band");
      for (const f of s.result.frames[s.result.n - 1]) ok(f.p.x > B.xl - 0.01 && f.p.x < B.xr + 0.01 && f.p.z > B.zb - 0.01 && f.p.z < B.zf + 0.01, `physics.mjs throw seed ${seed}`, "a die comes to rest off the band");
    }
    ok(found >= tried * 0.9, "physics.mjs", `only ${found} of ${tried} searches found a flat throw`);
    // a search in slices finds the throw a search in one go finds
    const a = new P.ThrowSearch({ seed: 3, B: bands[0] }); a.step();
    const b = new P.ThrowSearch({ seed: 3, B: bands[0] }); let n = 0; while (!b.step(1) && n++ < 5000);
    ok(a.result && b.result && a.result.seed === b.result.seed && a.result.n === b.result.n, "physics.mjs", "the resumable search is not the same search");
    // in slices, on the real clock: no slice may hold a frame (this is what a cold Clearing and the idle warm-up run)
    { const s = new P.ThrowSearch({ seed: 77, B: bands[0] }); let slices = 0, worst = 0, done = false;
      while (!done && slices < 400) { const t0 = performance.now(); done = s.step(4); worst = Math.max(worst, performance.now() - t0); slices++; }
      ok(done && slices > 3 && worst < 14, "physics.mjs", `the throw search does not yield: ${slices} slice(s) of 4 ms, the longest ${worst.toFixed(1)} ms`); }
    // the hop library too: a try is kept between slices, so a slice may end in the middle of one
    { let slices = 0, worst = 0, first = P.hopCounts().tries;
      while (P.hopCounts().tries < first + 3 && slices < 4000) { const t0 = performance.now(); P.growHops(0.5); worst = Math.max(worst, performance.now() - t0); slices++; }
      const tried = P.hopCounts().tries - first;
      ok(tried === 3 && slices > tried, "physics.mjs", `the hop library does not yield inside a try: ${tried} tries in ${slices} slice(s) of 0.5 ms, the longest ${worst.toFixed(1)} ms`); }
    while (!P.growHops(50));
    const c = P.hopCounts();
    ok(c.same > 0 && c.opp > 0 && c.side > 0, "physics.mjs", `the hop library is missing a kind (${JSON.stringify(c)})`);
  }
  for (const B of bands) for (let seed = 1; seed <= 12; seed++) {
    const s = S.scriptThrow({ seed, B });
    checkThrow(s, `scripted.mjs throw seed ${seed}`);
    ok(s.scripted && s.minD > 1.3 && s.hit0 > 0, `scripted.mjs throw seed ${seed}`, `the scripted throw rests dice ${s.minD.toFixed(2)} apart (two dice closer than 1.3 can sit inside each other), or has no first contact`);
  }
  // hops: from every seated pose to every face, by the engine and by hand
  const rnd = M.rng(5);
  for (let from = 1; from <= 6; from++) for (let turn = 0; turn < 4; turn++) for (let to = 1; to <= 6; to++) {
    const lq = M.seatQuat(from, turn);
    for (const [name, h] of [["physics.mjs", engine ? P.hopFor(lq, to, rnd, new Set()) : null], ["scripted.mjs", S.scriptHop(lq, to, rnd)]]) {
      if (!h) { ok(!engine, name, `no hop from ${from} to ${to}`); continue; }
      const first = h.frames[0], last = h.frames[h.n - 1], up = M.upOf(last.q);
      ok(up.value === to && up.dot > 0.99999, name, `a hop from ${from} to ${to} lands on ${up.value}`);
      ok(first.q.angleTo(lq) < 1e-4 && first.p.distanceTo(M.V3(0, 0.5, 0)) < 1e-6, name, "a hop does not start where the die sits: it would pop");
      ok(last.p.distanceTo(M.V3(0, 0.5, 0)) < 1e-6 && last.q.angleTo(M.snapQuat(last.q)) < 1e-4 && h.lq.angleTo(last.q) < 1e-6, name, "a hop does not end square in its Socket");
      ok(h.land > 0 && h.land < h.dur && Math.max(...h.frames.map((f) => f.p.y)) > 1.2, name, "a hop does not leave the Socket, or has no landing");
    }
  }
  for (let v = 1; v <= 6; v++) for (let seed = 1; seed <= 10; seed++) for (const [name, s] of [["physics.mjs", engine ? P.hubSim(v, { seed }) : null], ["scripted.mjs", S.scriptHub(v, { seed })]]) {
    if (!s) { ok(!engine, name, `the hub roll for ${v} never came to rest`); continue; }
    const up = M.upOf(s.frames[s.n - 1].q);
    ok(up.value === v && up.dot > 0.99999 && Math.abs(s.frames[s.n - 1].p.y - 0.5) < 1e-6 && s.land > 0, name, `the single die shows ${up.value}, the roll was ${v}`);
  }
  // through the tracks, where the faces are drawn: the single die shows its roll at rest AND as it leaves, and
  // every hopped die sits square in its Socket on its face, with a face the viewer may not see left blank
  for (const eng of engine ? [true, false] : [false]) {
    for (let v = 1; v <= 6; v++) {
      const stage = bareStage(), roll = T.makeHubRoll(stage, v, { seed: 20 + v, engine: eng });
      roll.apply(roll.dur); const rest = M.upOf(roll.die.pose.q);
      roll.leave(0.4); const leaving = M.upOf(roll.die.pose.q);
      ok(rest.value === v && rest.dot > 0.9999 && leaving.value === v && leaving.dot > 0.9999, "tracks.mjs", `the single die rests on ${rest.value} and leaves on ${leaving.value}; the roll was ${v}`);
      roll.done();
      ok(stage.count() === 0 && !stage.extra, "tracks.mjs", "the single die is kept");
    }
    const stage = bareStage(); stage.setSeated([3, 1, 4, 6, 2]);
    const values = [1, 5, 4, 0, 6, 3], hops = T.makeHops(stage, values, { seed: 4, engine: eng });
    ok(hops.count === 5 && hops.hits.length === 5 && (eng || hops.scripted === 5), "tracks.mjs", "every seated die hops once, and an empty Socket does not");
    for (let i = 0; i <= 60; i++) hops.apply((hops.dur * i) / 60);
    hops.done();
    ok(JSON.stringify(stage.values()) === "[1,5,4,0,6,null]", "tracks.mjs", `after the hops the dice show ${JSON.stringify(stage.values())}`);
    stage.dice.forEach((d, k) => {
      if (!d) return;
      const at = stage.toWorld(stage.sockets[k], M.V3(0, 0.5, 0), d.lq), up = M.upOf(d.lq);
      ok(d.pose.p.distanceTo(at.p) < 1e-9 && d.pose.q.angleTo(at.q) < 1e-6 && (values[k] === 0 ? d.blank : up.value === values[k] && up.dot > 0.99999) && !d.busy, "tracks.mjs", `after its hop die ${k} is not square in its Socket on ${values[k]}`);
    });
  }
});

await section("the stage as the HUD drives it: order, promises, exact faces, motion claim, nothing drawn at rest", async () => {
  const env = fakeWindow();
  const log = [], said = [], warn = console.warn, error = console.error;
  console.warn = console.error = (...a) => said.push(String(a[0]));
  const dice = INDEX.createTensionDice({ host: env.host, seed: 7, motion: () => env.motion });
  console.warn = warn; console.error = error;
  for (const name of Object.values(C.EVENTS)) dice.on(name, (p) => { if (name !== C.EVENTS.RECOIL) log.push([name, p]); else log.recoil = (log.recoil ?? 0) + 1; });
  await null; await null;
  ok(said.filter((m) => /Tension Dice: no WebGL/.test(m)).length === 1, "index.mjs", "a missing context must be said once in the console");
  ok(dice.available === false && log.some((e) => e[0] === C.EVENTS.CONTEXT && e[1].state === "unavailable"), "index.mjs", "with no WebGL the stage must say so (CONTEXT unavailable) and carry on");
  const sockets = [0, 1, 2, 3, 4, 5].map((k) => { const a = ((270 + 60 * k) * Math.PI) / 180; return { x: 960 + 67.5 * Math.sin(a), y: 102 - 67.5 * Math.cos(a), size: 28 }; });
  dice.setSockets({ sockets, dial: { x: 960, y: 102, edge: 90, pocket: 32 } });
  dice.setSeated([5, 1, 6]);
  ok(JSON.stringify(dice.values()) === "[5,1,6,null,null,null]" && log.every((e) => e[0] === C.EVENTS.CONTEXT), "index.mjs", "setSeated must show the state as it stands and announce nothing");
  await env.run(0.5);
  ok(!Budget.motionClaimed && !dice.stats().pending && !dice.busy, "index.mjs", "at rest the stage still claims motion or still asks for frames");
  const band = dice.band();
  ok(band.height > 0 && band.floorLeft < band.floorRight && band.floorTop < band.floorBottom && band.top < band.floorTop, "index.mjs", "band() does not describe a band");

  // a seat: contact, then the tap, then done; the promise resolves after DONE
  log.length = 0; log.recoil = 0;
  let seated = null; const pSeat = dice.seat(3, 2); pSeat.then((r) => { seated = r; });
  ok(Budget.motionClaimed, "index.mjs", "a moving die does not claim motion");
  await env.run(1.5);
  await 0;
  const names = () => log.map((e) => (e[0] === C.EVENTS.CONTACT ? `contact:${e[1].kind}` : e[0])).join(" ");
  ok(names() === "plan contact:seat contact:tap done", "index.mjs", `a seat announced "${names()}"`);
  const plan = log[0][1].schedule, contact = log[1][1];
  ok(plan.contact === 359 && plan.done > plan.tap && plan.tap > plan.release, "index.mjs", `the fourth die's contact is planned at ${plan.contact} ms (approved: 359)`);
  ok(contact.index === 3 && contact.hold === 83 && !contact.heavy && Math.abs(contact.x - sockets[3].x) < 1e-6 && contact.power === 0.6, "index.mjs", "the contact does not say which Socket, how hard, and for how long to hold the flash");
  ok(log.recoil > 5, "index.mjs", "a seat sent no recoil for the HUD to follow");
  ok(seated?.action === C.ACTIONS.SEAT && seated.index === 3 && !seated.interrupted && dice.values()[3] === 2, "index.mjs", "seat() did not resolve with what it seated");
  ok(!Budget.motionClaimed && !dice.stats().pending, "index.mjs", "the motion claim outlived the seat");

  // Risky: the faces given are the faces shown; the 1s light for the hold and are dark at rest
  log.length = 0;
  let settledAt = -1, doneAt = -1; const pR = dice.risky([1, 4, 1, 6]);
  pR.settled.then(() => { settledAt = env.now(); }); pR.then(() => { doneAt = env.now(); });
  await env.run(0.2); ok(dice.busy, "index.mjs", "a roll is over at once");
  let lit = null; dice.on(C.EVENTS.SETTLED, () => { lit = dice.stats().looks.slice(); });
  await env.run(6); await 0; await 0;
  ok(names() === `plan ${"contact:hop ".repeat(4)}settled exit done`, "index.mjs", `Risky announced "${names()}"`);
  const res = log.find((e) => e[0] === C.EVENTS.SETTLED)[1];
  ok(JSON.stringify(res.faces) === "[1,4,1,6]" && JSON.stringify(res.ones) === "[0,2]" && res.points.length === 4, "index.mjs", "SETTLED does not carry the faces and the 1s");
  ok(JSON.stringify(dice.values()) === "[1,4,1,6,null,null]", "index.mjs", `after Risky the dice show ${JSON.stringify(dice.values())}`);
  ok(lit && lit[0] === "lit" && lit[2] === "lit" && lit[1] === "normal", "index.mjs", "the 1s do not light when the roll settles");
  ok(dice.stats().looks.every((l) => l !== "lit"), "index.mjs", "a 1 at rest looks lit");
  ok(settledAt > 0 && doneAt - settledAt > 2.2 && doneAt - settledAt < 2.5, "index.mjs", `.settled must resolve when the result can be read, a hold before the move is done (${(doneAt - settledAt).toFixed(2)} s)`);

  // an empty clock rolls one die and keeps none
  dice.setSeated([]); log.length = 0;
  dice.single(1); await env.run(6); await 0;
  ok(names() === "plan contact:hub settled exit done" && dice.values().every((v) => v === null), "index.mjs", `the single die announced "${names()}" or was kept`);

  // the sixth die, then the Clearing 120 ms after it settles; the Sockets are empty after
  dice.setSeated([5, 1, 6, 2, 4]); log.length = 0;
  const times = {}; for (const n of [C.EVENTS.DONE, C.EVENTS.LIFT, C.EVENTS.THROW, C.EVENTS.SETTLED, C.EVENTS.EXIT]) dice.on(n, () => { times[n] ??= []; times[n].push(env.now()); });
  dice.seat(5, 3); const pC = dice.clearing([4, 1, 6, 1, 2, 5]); let cleared = null; pC.then((r) => { cleared = r; });
  await env.run(12); await 0; await 0;
  const seq = log.map((e) => (e[0] === C.EVENTS.CONTACT ? `contact:${e[1].kind}` : e[0])).filter((n, i, a) => n !== "contact:floor" || a[i - 1] !== "contact:floor").join(" ");
  ok(seq === "plan contact:seat contact:tap done plan lift throw contact:floor settled exit done", "index.mjs", `the sixth die and its Clearing announced "${seq}"`);
  ok(log.find((e) => e[0] === C.EVENTS.CONTACT)[1].heavy === true, "index.mjs", "the sixth die is not heavy");
  ok(log.filter((e) => e[0] === C.EVENTS.CONTACT && e[1].kind === C.CONTACTS.FLOOR && e[1].first).length === 1, "index.mjs", "exactly one die takes the throw's hitstop");
  const gap = times[C.EVENTS.LIFT][0] - times[C.EVENTS.DONE][0];
  ok(gap >= 0.12 - 1e-6 && gap < 0.12 + 2 / 60, "index.mjs", `the lift starts ${(gap * 1000).toFixed(0)} ms after the sixth settles (approved: 120)`);
  const cs = log.filter((e) => e[0] === C.EVENTS.SETTLED).pop()[1];
  ok(JSON.stringify(cs.faces) === "[4,1,6,1,2,5]" && JSON.stringify(cs.ones) === "[1,3]", "index.mjs", "the Clearing's result is not the roll");
  ok(Math.abs(times[C.EVENTS.EXIT][0] - times[C.EVENTS.SETTLED][0] - C.TIMING.clearingHold) < 2 / 60, "index.mjs", "the Clearing's result does not stay for its hold");
  ok(cleared?.action === C.ACTIONS.CLEARING && dice.values().every((v) => v === null) && !Budget.motionClaimed, "index.mjs", "after a Clearing the Sockets must be empty and the motion claim released");

  // no motion: everything lands at once, in order; a result still stays to be read
  dice.setSeated([5, 1]); env.motion = 0; log.length = 0;
  dice.seat(2, 6); await env.run(1 / 60); await 0;
  ok(names() === "plan contact:seat contact:tap done" && dice.values()[2] === 6, "index.mjs", "with no motion a seat must land at once and still announce its contact");
  log.length = 0; const t0 = env.now(); let rd = -1; dice.risky([2, 1, 3]).then(() => { rd = env.now(); }); await env.run(4); await 0; await 0;
  ok(Math.abs(rd - t0 - C.TIMING.riskyHold) < 3 / 60, "index.mjs", `with no motion a Risky result must still stay for its hold (${(rd - t0).toFixed(2)} s)`);
  env.motion = 2; log.length = 0;
  dice.seat(3, 4); await env.run(3); await 0;
  ok(log[0][1].schedule.contact === 718 && log[1][1].hold === 167, "index.mjs", "a motion scale must stretch a move's beats and its hitstop alike");
  env.motion = 1;

  // flush and setSeated end what is in flight, in order, with every promise resolved
  dice.setSeated([5, 1, 6, 2, 4, 3]); log.length = 0;
  const pending = [dice.risky([1, 1, 1, 1, 1, 1]), dice.clearing([6, 6, 6, 6, 6, 6])]; let resolved = 0; for (const p of pending) p.then((r) => { resolved += r.interrupted ? 1 : 0; });
  await env.run(0.3);
  dice.setSeated([2, 2]);
  await 0; await 0;
  ok(resolved === 2 && JSON.stringify(dice.values()) === "[2,2,null,null,null,null]" && !dice.busy, "index.mjs", "setSeated must finish every move in flight (never replay) and show the state given");
  ok(log.filter((e) => e[0] === C.EVENTS.DONE).length === 2 && log.filter((e) => e[0] === C.EVENTS.SETTLED).length === 2, "index.mjs", "a flushed move must still announce its result and its end");
  ok(dice.stats().looks.every((l) => l !== "lit"), "index.mjs", "a flushed roll left a 1 lit");

  // a starved tab: no animation frames, and the move still ends on wall time
  dice.setSeated([5]); await env.run(0.1); let starvedDone = false;
  dice.seat(1, 3).then(() => { starvedDone = true; });
  await env.starve(1.2); await 0;
  ok(starvedDone, "index.mjs", "with no animation frames (a hidden tab) a move never ends: its promise would hang the clock");

  // the hand-over is checked, the layer is the stage's own, and destroy leaves nothing
  ok(env.host.children.length === 1 && env.host.children[0].className === "gltn-dice" && env.host.children[0].style.pointerEvents === "none" && env.host.children[0].style.position === "fixed", "index.mjs", "the layer must be one fixed, click-through element");
  const ladders = Budget.ladders().filter((l) => l.id === C.DICE_ID).length;
  dice.destroy(); await env.run(1);
  ok(ladders === 1 && Budget.ladders().every((l) => l.id !== C.DICE_ID) && !Budget.motionClaimed && env.host.children.length === 0 && env.listeners() === 0 && env.timers() === 0, "index.mjs", "destroy() left a ladder, a claim, an element, a listener or a timer behind");
  let late = null; dice.seat(0, 1).then((r) => { late = r; }); await 0; await 0;
  ok(late?.interrupted === true, "index.mjs", "a move asked of a destroyed stage must resolve at once, not hang");
});

/* ══════════════════════════════════════════════════════════════════════
   Stand-ins
   ══════════════════════════════════════════════════════════════════════ */

/** A stage with Sockets and no context: everything a track needs. */
function bareStage() {
  const stage = new ST.DiceStage();
  stage.layout(1920, 1080, 1);
  const sockets = [0, 1, 2, 3, 4, 5].map((k) => { const deg = (270 + 60 * k) % 360, a = (deg * Math.PI) / 180; return { x: 960 + 67.5 * Math.sin(a), y: 102 - 67.5 * Math.cos(a), size: 28, angle: deg }; });
  stage.setSockets(sockets, { x: 960, y: 102, size: 28 });
  return stage;
}

/** A window with a stepped clock and no WebGL: enough DOM for the layer, and a count of what is left behind. */
function fakeWindow() {
  let t = 0, id = 0, rafs = [], timers = [], listening = 0;
  const realNow = performance.now.bind(performance);
  performance.now = () => t * 1000;
  const el = (tag) => ({
    tag, style: {}, children: [], className: "", parent: null,
    setAttribute() {}, addEventListener() {}, removeEventListener() {},
    appendChild(c) { c.parent = this; this.children.push(c); return c; },
    insertBefore(c) { c.parent = this; this.children.unshift(c); return c; },
    remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; },
    getContext: () => null,
    set innerHTML(v) { this._html = v; }, get innerHTML() { return this._html ?? ""; },
  });
  const win = {
    innerWidth: 1920, innerHeight: 1080, devicePixelRatio: 1,
    requestAnimationFrame: (f) => { rafs.push([++id, f]); return id; },
    cancelAnimationFrame: (i) => { rafs = rafs.filter((r) => r[0] !== i); },
    setTimeout: (f, ms = 0) => { timers.push([++id, t + ms / 1000, f]); return id; },
    clearTimeout: (i) => { timers = timers.filter((x) => x[0] !== i); },
    addEventListener: () => { listening++; }, removeEventListener: () => { listening--; },
  };
  const doc = { defaultView: win, createElement: el, createElementNS: (_, tag) => el(tag) };
  const host = el("div"); host.ownerDocument = doc;
  const tick = async () => { for (let i = 0; i < 4; i++) await null; };
  const fire = () => { const due = timers.filter((x) => x[1] <= t + 1e-9); timers = timers.filter((x) => !due.includes(x)); for (const d of due) d[2](); };
  return {
    host, motion: 1, now: () => t, realNow,
    /** Step `seconds` of 60 Hz frames. */
    async run(seconds) { for (let i = 0, n = Math.round(seconds * 60); i < n; i++) { t += 1 / 60; fire(); const run = rafs; rafs = []; for (const [, f] of run) f(t * 1000); await tick(); } },
    /** Let time pass with timers and no animation frames. */
    async starve(seconds) { for (let i = 0, n = Math.round(seconds * 20); i < n; i++) { t += 1 / 20; fire(); await tick(); } },
    listeners: () => listening, timers: () => timers.length,
  };
}

/* ══════════════════════════════════════════════════════════════════════ */

console.log("");
if (problems.length) {
  for (const p of problems) console.log(`  ✗ ${p}`);
  console.log(`\n${problems.length} problem(s), ${passed} assertion(s) passed.`);
  process.exit(1);
}
console.log(`tension-dice-check: 0 problems, ${passed} assertions passed.`);
process.exit(0);
