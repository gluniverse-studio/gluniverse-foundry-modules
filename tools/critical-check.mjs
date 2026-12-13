#!/usr/bin/env node
/**
 * Critical: consistency check.
 *
 * What it covers fails silently. A canvas backdrop that hardcodes its colour
 * keeps the old black while every DOM surface moved to the skin's ink; a class
 * the runtime or a template emits with no rule behind it is a bare Foundry
 * control in an Ink and Signal window; a skin that restates a value drifts from
 * core the next time core is retuned; a missing `GLUC.*` key prints itself; a
 * video edge that stops being capped turns a 20s clip's fade-in into three
 * seconds. This drives the pure cut-in module and the real motion under Node
 * and reads the glue for what cannot be driven.
 *
 * It cannot show you the cut-in: `node tools/critical-preview.mjs` does.
 *
 *   node tools/critical-check.mjs
 */

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const FEATURE = "scripts/features/critical";
const problems = [];
let checks = 0;
const fail = (msg) => problems.push(msg);
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/([^:"'`\\])\/\/.*$/gm, "$1");
const ok = (cond, what) => {
  checks++;
  if (!cond) fail(what);
};
const eq = (actual, expected, what) => {
  checks++;
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) fail(`${what}: expected ${e}, got ${a}`);
};
const near = (a, b, what, eps = 1e-6) => ok(Math.abs(a - b) < eps, `${what}: ${a} != ${b}`);

const C = await import(new URL(`../${FEATURE}/cut-in.mjs`, import.meta.url));
const { engine } = await import(new URL("../scripts/vendor/animejs/engine/engine.js", import.meta.url));
engine.useDefaultMainLoop = false;
const { createCinematicMotion } = await import(new URL(`../${FEATURE}/motion.mjs`, import.meta.url));

const sources = Object.fromEntries(
  readdirSync(join(ROOT, FEATURE)).filter((f) => /\.m?js$/.test(f)).map((f) => [f, strip(read(`${FEATURE}/${f}`))])
);
const templates = Object.fromEntries(
  readdirSync(join(ROOT, "templates/critical")).map((f) => [f, read(`templates/critical/${f}`)])
);
const css = read("styles/critical.css");
const cssBare = css.replace(/\/\*[\s\S]*?\*\//g, "");
const tokens = read("styles/gl-tokens.css");
const lang = JSON.parse(read("lang/critical.en.json"));
const coreLang = JSON.parse(read("lang/en.json"));

/* ── purity ──────────────────────────────────────────────────────────────── */
// cut-in.mjs is what the preview draws through. The moment it reads the world,
// the preview restates it and flatters whichever copy was touched last.
for (const file of ["cut-in.mjs", "motion.mjs"]) {
  ok(!/\b(game|canvas|ui|foundry|Hooks|document|window|PIXI|CONFIG)\s*[.?[]/.test(sources[file]), `${file}: reads the world, the DOM or PIXI; it must stay pure`);
}

/* ── what counts as a video ──────────────────────────────────────────────── */
for (const [path, want] of [
  ["worlds/x/crit.webm", true],
  ["https://cdn.example/a/B.MP4?token=1#t=2", true],
  ["clip.mov", true],
  ["portrait.webp", false],
  ["art/some.webm.png", false],
  ["noext", false],
  ["", false],
  [null, false],
]) eq(C.isVideoPath(path), want, `isVideoPath(${JSON.stringify(path)})`);

/* ── aspect fit ──────────────────────────────────────────────────────────── */
{
  const wide = C.fitBox(1920, 1080, 1280, 720);
  near(wide.scale, 2 / 3, "16:9 art on a 16:9 screen fits by width");
  near(wide.x, 0, "16:9 fit has no side bars");
  const tall = C.fitBox(1000, 2000, 1600, 900);
  near(tall.h, 900, "a portrait fits the screen height");
  near(tall.x, (1600 - 450) / 2, "a portrait is centred");
  const unknown = C.fitBox(0, 0, 800, 600);
  eq(unknown.scale, 1, "an unknown source fits at scale 1");
}

/* ── video edges: fractions while short, real-time caps once long ─────────── */
{
  const short = C.videoEdges(1000);
  for (const key of Object.keys(C.EDGE_FRACTIONS)) near(short[key], C.EDGE_FRACTIONS[key], `a 1s clip keeps the ${key} fraction`);
  const long = C.videoEdges(20000);
  for (const key of Object.keys(C.VIDEO_EDGE_MS)) near(long[key] * 20000, C.VIDEO_EDGE_MS[key], `a 20s clip caps ${key} at ${C.VIDEO_EDGE_MS[key]}ms`);
  ok(Number.isFinite(C.videoEdges(0).easeIn), "a zero-length clip still yields finite edges");
}

/* ── the chrome: what the cut-in says, and to whom ───────────────────────── */
{
  for (const isPC of [false, true]) {
    const model = C.cutInModel({ isPC, actorName: "<img src=x>Hidden" });
    eq(model, {tone: isPC ? "pc" : "npc"}, "only side reaches the chrome");
    const html = C.cutInHTML(model);
    ok(!html.replace(/<\/?(div|i)\b[^>]*>/g, "") && !/name|plate|Hidden|<img/.test(html), "video rules have neither text nor actor identity");
  }
  eq(C.cutInModel({}).tone, "npc", "no side defaults to NPC");
  for (const tone of ["pc", "npc"]) ok(new RegExp(`\\.gluc-cut\\[data-tone="${tone}"\\]\\s*\\{[^}]*--gluc-tone:`).test(cssBare), `critical.css gives data-tone="${tone}" its tone`);
  ok(/--gluc-good:\s*var\(--gl-is-green\)/.test(cssBare) && /--gluc-bad:\s*var\(--gl-is-red\)/.test(cssBare), "a PC critical is green and an NPC critical red (the Signal Rule)");

  // The band, the video's clip and the chrome agree on every frame.
  const motion = createCinematicMotion(1000);
  const box = C.fitBox(1600, 900, 1920, 1200);
  for (const ms of [0, 40, 120, 500, 850, 990]) {
    const f = motion.sample(ms);
    const band = C.bandOf(f, box, 1200);
    const inset = Number(/inset\(([\d.]+)%/.exec(C.mediaStyle(f).clipPath)[1]) / 100;
    const cy = 600 + f.lift;
    const half = (box.h / 2) * f.scaleMul;
    near(band.top, cy - half + 2 * inset * half, `${ms}ms: the band's top is the video clip's top`, 1e-6);
    near(band.bottom, cy + half - 2 * inset * half, `${ms}ms: the band's bottom is the video clip's bottom`, 1e-6);
    const s = C.chromeStyle(f, box, 1200);
    near(Number(/translate3d\(0, ([-\d.]+)px/.exec(s.top.transform)[1]), band.top - 1, `${ms}ms: the top rule rides the band`, 0.06);
    near(Number(/translate3d\(0, ([-\d.]+)px/.exec(s.bottom.transform)[1]), band.bottom - 1, `${ms}ms: the bottom rule rides the band`, 0.06);
    eq(s.root.opacity, String(f.imgAlpha), `${ms}ms: the chrome fades with the art`);
  }
  // Through the hold nothing but the drift moves: the writer re-writes nothing else.
  const writes = [];
  const node = (name) => ({ style: new Proxy({}, { set: (o, p, v) => { writes.push(`${name}.${String(p)}`); o[p] = v; return true; } }) });
  const nodes = { root: node("root"), top: node("top"), bottom: node("bottom"), video: node("video"), backdrop: node("backdrop") };
  const writeChrome = C.styleWriter(nodes);
  const writeMedia = C.styleWriter(nodes);
  const full = C.fitBox(1920, 1080, 1920, 1080);
  for (let ms = 300; ms <= 700; ms += 1000 / 60) {
    const f = motion.sample(ms);
    writeMedia({ backdrop: { opacity: String(f.bgAlpha) }, video: C.mediaStyle(f) });
    writeChrome(C.chromeStyle(f, full, 1080));
  }
  const held = new Set(writes.filter((w, i) => writes.indexOf(w) !== i));
  for (const still of ["video.clipPath", "video.opacity", "backdrop.opacity", "root.opacity"]) {
    ok(!held.has(still), `${still} is re-written through the hold though it does not change`);
  }
  ok(held.has("video.transform"), "the drift still moves through the hold");
  motion.destroy();
  const mod = sources["module.js"];
  ok(/styleWriter\(\{ backdrop, video \}\)/.test(mod) && /styleWriter\(\{ root, top, bottom/.test(mod), "module.js: both the media and the chrome write through styleWriter");
  ok(/chrome\.apply\(frame\)/.test(mod) && /chrome\?\.remove\(\)/.test(mod), "video edge rules are driven and cleaned up");
}

/* ── Signal Iris: normalized framing, tiers, time and the real canvas score ── */
{
  const { irisPalette, irisPainter } = await import("../scripts/features/critical/iris.mjs");
  const { INK_SIGNAL } = await import("../scripts/core/theme.mjs");
  const frame = C.irisFraming();
  eq(C.irisFraming({ x: 1e6, y: -1e6, zoom: 5, tint: "bad" }, 2), { x: 13, y: -24, zoom: 5, tint: frame.tint }, "untrusted socket framing stays bounded");
  ok(C.irisFraming({ zoom: 1e6 }).zoom < 20, "extreme zoom is bounded");
  const auto = C.irisAuto({ k:"s", b:[0.2,0.1,0.38,0.45], e:[0.44,0.31] });
  near(auto.x, 0.44, "detected eye X");
  near(auto.y, 0.31, "detected eye Y");
  near(C.irisAuto({ k:"s", b:[0.1,0.1,0.5,0.4] }).y, 0.32, "head-only eye estimate");
  eq(C.irisAuto({k:"n"}), frame, "no detection falls back predictably");
  const moved = C.panIris(auto, 16, -20, 0.6);
  near((auto.x - moved.x) * C.IRIS.width * C.IRIS.scale * auto.zoom, 16, "pixel-linear drag X");
  near((moved.y - auto.y) * C.IRIS.width * C.IRIS.scale * auto.zoom / 0.6, 20, "portrait-aspect drag Y");
  near(C.irisBeat(1200 * 16/36,1200).frame, 16, "impact on frame 16");
  for (const duration of [600, 1000, 1200, 3000]) {
    for (const scale of [0, 0.6, 1, 1.4]) {
      const sample = ms => C.irisBeat(ms, duration, scale);
      eq(sample(duration), {frame:36, opacity:0, backdrop:0}, "every tier clears on time");
      eq(sample(0).backdrop, scale ? 0 : 0.78, "only zero motion opens on a still");
      near(sample(duration*.72).frame, C.IRIS.hold, "seek straight to the hold");
      if (scale < 1) eq(sample(duration*.05).frame, C.IRIS.hold, "no shutters or flashes at reduced motion");
    }
  }
  const module = sources["module.js"];
  ok(/framing,/.test(module) && !/actorName:/.test(module), "broadcast carries framing without leaking names");
  ok(!/fillText|strokeText|actorName/.test(sources["iris.mjs"]), "the portrait drawing pass is text-free");
  ok(!/#[0-9a-f]{6}\b/i.test(sources["iris.mjs"]), "the painter derives ink and accents from the theme");
  for (const pc of [true,false]) {
    const palette = irisPalette(null, pc);
    eq(palette.tone, pc ? INK_SIGNAL.green : INK_SIGNAL.red, "portrait uses the correct side's signal");
    const art = {naturalWidth: 1100, naturalHeight: 1400};
    let depth = 0, photos = 0;
    const gradient = { addColorStop(){} };
    const ctx = new Proxy({
      save(){depth++}, restore(){depth--}, createRadialGradient(){return gradient}, createLinearGradient(){return gradient},
      drawImage(source,...args){if(source!==art || !args.every(Number.isFinite)) fail("wrong portrait or invalid crop");photos++}
    }, {get:(obj,key)=>obj[key] ?? (()=>{})});
    const paint = irisPainter(ctx, art, auto, palette);
    for (let f=0; f<=36; f++){
      photos=0;
      paint(f);
      eq(depth, 0, "canvas save stack balanced at frame "+f);
      if(f>=2 && f<34) ok(photos>0, "portrait visible on fallback frame "+f);
    }
    const calls = [];
    const print = { draw(f){calls.push(f);return true;} };
    const accelerated = irisPainter(ctx, art, auto, palette, print);
    for(let f=0; f<=36; f++)accelerated(f);
    eq(calls,[10,11,12,13,14,15],"only six frames require the WebGL texture");
  }
}

/* ── the duration readout ────────────────────────────────────────────────── */
eq(C.durationLabel(1250), "1250 ms", "durationLabel");
eq(C.durationLabel("800"), "800 ms", "durationLabel reads the slider's string value");
eq(C.durationLabel(undefined), "0 ms", "durationLabel never prints NaN");
ok(/addEventListener\("input"[^;]*durationLabel\(/.test(sources["module.js"]), "module.js: the slider readout must follow input, not the last save");
ok(/if \(treatFollowupOf\(message\)\) return;/.test(sources["module.js"]), "module.js: a Treat Wounds healing roll (the check's flags copied on) plays no second cut-in");
ok(/\{\{durationLabel\}\}/.test(templates["gm-config.html"]), "gm-config.html: the readout must render durationLabel");

/* ── the DOM frame and the motion agree ──────────────────────────────────── */
{
  const motion = createCinematicMotion(1000);
  const open = C.mediaStyle(motion.sample(500));
  eq(open.clipPath, "inset(0% 0% 0% 0%)", "the wipe is fully open mid-beat");
  ok(Number(open.opacity) === 1, "the art is opaque mid-beat");
  const shut = C.mediaStyle({ ...motion.sample(0), wipe: -2 });
  eq(shut.clipPath, "inset(50% 0% 50% 0%)", "a wipe below 0 is clamped shut");
  const end = motion.sample(1000);
  near(end.bgAlpha, 0, "the backdrop is gone at the end of the beat");
  near(end.imgAlpha, 0, "the art is gone at the end of the beat");
  motion.destroy();
  ok(/EDGE_FRACTIONS\.easeIn/.test(sources["motion.mjs"]), "motion.mjs reads its edges from cut-in.mjs, not a second copy");
}

/* ── the runtime goes through the seam ───────────────────────────────────── */
{
  const mod = sources["module.js"];
  const imagePath = mod.slice(mod.indexOf("async function runImageCinematic"), mod.indexOf("async function runVideoCinematic"));
  ok(/iris\.play\(/.test(imagePath) && /mountIris\(/.test(sources["iris-overlay.mjs"]), "the real portrait uses Signal Iris");
  ok(/background:\s*var\(--gluc-backdrop\)/.test(cssBare), "the backdrop reads the skin");
  ok(!/VIDEO_EXTENSIONS\s*=/.test(mod) && !/function (isVideoPath|videoEdges|aspectFitScale)\b/.test(mod), "module.js restates a cut-in.mjs helper");
  ok(/mediaStyle\(frame\)/.test(mod), "module.js: the video tick must style through mediaStyle()");
  ok(css.includes(`${C.BACKDROP_VAR}:`), `critical.css must declare ${C.BACKDROP_VAR}`);
}

/* ── the skin ────────────────────────────────────────────────────────────── */
ok(!/:root\b/.test(cssBare), "critical.css writes on :root");
ok(!/#[0-9a-f]{3,8}\b/i.test(cssBare), "critical.css states a hex: alias a --gl-is-* token instead");
ok(!/rgba?\(\s*255\s*,\s*255\s*,\s*255/.test(cssBare), "critical.css has a raw white veil");
ok(!/prefers-reduced-motion/.test(cssBare), "critical.css honours prefers-reduced-motion; the suite does not");
ok(!/@font-face|@import/.test(cssBare), "critical.css declares a font or an import");
for (const m of cssBare.matchAll(/@keyframes\s+([\w-]+)/g)) ok(m[1].startsWith("gluc-"), `@keyframes ${m[1]} is not prefixed gluc-`);
for (const m of cssBare.matchAll(/(transition|animation)(-duration|-delay)?\s*:[^;]*?\b\d+(\.\d+)?m?s\b/g)) fail(`raw duration in critical.css: ${m[0].slice(0, 80)}`);
for (const m of cssBare.matchAll(/cubic-bezier\(/g)) fail("raw easing in critical.css; use --gl-ease*");
{
  const declared = new Set([...cssBare.matchAll(/(--gluc-[\w-]+)\s*:/g)].map((m) => m[1]));
  for (const m of new Set([...cssBare.matchAll(/var\((--gluc-[\w-]+)/g)].map((m) => m[1]))) ok(declared.has(m), `${m} is read but never declared`);
  const core = new Set([...tokens.matchAll(/(--gl-[\w-]+)\s*:/g)].map((m) => m[1]));
  for (const m of new Set([...cssBare.matchAll(/var\((--gl-[\w-]+)/g)].map((m) => m[1]))) ok(core.has(m), `${m} is not a core token`);
  // An alias is `--gluc-x: var(--gl-is-y | --gluc-z)` and nothing else.
  for (const m of cssBare.matchAll(/(--gluc-[\w-]+)\s*:\s*([^;]+);/g)) {
    ok(/^var\(--(gl-is|gluc)-[\w-]+\)$/.test(m[2].trim()), `${m[1]} restates a value (${m[2].trim()}); alias core instead`);
  }
}

/* ── every class the runtime and the templates emit has a rule ───────────── */
{
  const emitted = new Set();
  for (const src of [...Object.values(sources), ...Object.values(templates)]) {
    for (const m of src.matchAll(/(?<![\w-])gluc-[a-z][\w-]*/g)) emitted.add(m[0]);
  }
  for (const tpl of Object.values(templates)) {
    for (const m of tpl.matchAll(/class="([^"{]+)"/g)) for (const c of m[1].split(/\s+/)) if (c) emitted.add(c);
  }
  // Icon glyphs and Foundry's own layout helper are not the skin's to style.
  const skip = (cls) => /^fa[srb]?$|^fa-/.test(cls) || cls === "flexrow";
  for (const cls of emitted) {
    if (skip(cls)) continue;
    ok(new RegExp(`\\.${cls}(?![\\w-])`).test(cssBare), `class "${cls}" is emitted but has no rule in critical.css`);
  }
  for (const cls of [...cssBare.matchAll(/\.(gluc-[\w-]+)/g)].map((m) => m[1])) ok(emitted.has(cls), `critical.css styles .${cls}, which nothing emits`);
}

/* ── i18n: every literal key resolves ────────────────────────────────────── */
{
  const get = (key) => key.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), lang);
  const keys = new Set();
  for (const src of [...Object.values(sources), ...Object.values(templates)]) {
    for (const m of src.matchAll(/["'`](GLUC\.[\w.]+)["'`]/g)) keys.add(m[1]);
  }
  ok(keys.size > 20, `only ${keys.size} GLUC keys found; the scan is broken`);
  for (const key of keys) ok(typeof get(key) === "string", `${key} does not resolve in lang/critical.en.json`);
  for (const key of ["GLS.feature.critical.title", "GLS.feature.critical.hint"]) ok(typeof coreLang[key] === "string", `${key} missing from lang/en.json`);
}

/* ── nothing at import ───────────────────────────────────────────────────── */
{
  const index = sources["index.mjs"];
  ok(!/^\s*Hooks\.(on|once)/m.test(index) && !/^\s*Hooks\.(on|once)/m.test(sources["module.js"].split("\n").filter((l) => !/^\s{2,}/.test(l)).join("\n")), "a hook is registered at import time");
}

if (problems.length) {
  console.error(`critical-check: ${problems.length} problem(s) in ${checks} checks`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`critical-check: ${checks} checks, 0 problems`);
process.exit(0);
