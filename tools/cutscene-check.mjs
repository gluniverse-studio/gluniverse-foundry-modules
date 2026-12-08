/**
 * tools/cutscene-check.mjs — the Cutscene feature's consistency check.
 *
 *   node tools/cutscene-check.mjs
 *
 * Zero problems required. Almost everything it covers fails silently:
 *
 *   - a private vision reaching the wrong screen: an audience that lets a GM, the
 *     stream login or a player who was not chosen in; a socket emit without
 *     `recipients`; authority read from `isGM` (the stream login is a GM);
 *   - a Hold that stops holding, or a timed panel that never ends;
 *   - a pan that shows the picture's edge for some focus point;
 *   - a wipe whose shapes change point count (WAAPI then snaps instead of
 *     interpolating) or that leans against the brand's 115° cut;
 *   - a `data-action` with no handler (a dead button), a runtime-built i18n key
 *     with no string, a lang key that is also the head of another (Foundry drops
 *     the whole file);
 *   - the skin leaking onto :root, a raw colour, a viewport unit in the overlay
 *     (the Monitor's miniature would size for the GM's screen), a
 *     prefers-reduced-motion block;
 *   - the overlay sorting under the stream overlay or the crit cut-in.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (p) => readFileSync(resolve(ROOT, p), "utf8");
const problems = [];
const fail = (msg) => problems.push(msg);
const ok = (cond, msg) => { if (!cond) fail(msg); };

const C = await import("../scripts/features/cutscene/constants.mjs");
const M = await import("../scripts/features/cutscene/model.mjs");
const V = await import("../scripts/features/cutscene/apps/builder-view.mjs");
const MON = await import("../scripts/features/cutscene/overlay/monitor.mjs");

/* ── the model is total ─────────────────────────────────────────────────── */

for (const junk of [null, undefined, 3, "x", [], { panels: "no" }, { panels: [null, 5, { src: 7 }] }, { audience: { users: [1, "", "a", "a"] } }]) {
  let c;
  try { c = M.normaliseCutscene(junk); } catch (e) { fail(`normaliseCutscene threw on ${JSON.stringify(junk)}: ${e.message}`); continue; }
  ok(typeof c.id === "string" && c.id.length > 0, "a Cutscene always has an id");
  ok(Array.isArray(c.panels), "panels is always an array");
  ok(Array.isArray(c.audience.users) && c.audience.users.every((u) => typeof u === "string" && u), "audience users are non-empty strings");
}
{
  const c = M.normaliseCutscene({ panels: [{ src: "a.webp" }] });
  ok(c.panels[0].seconds === 0, "a new panel is a Hold (seconds 0): a vision must never end mid-sentence");
  ok(M.isEmptyAudience(c.audience), "a new Cutscene reaches nobody until the GM chooses");
  ok(c.panels[0].focus.x === 0.5 && c.panels[0].focus.y === 0.5, "a new panel's focus is the centre");
  const dup = M.normaliseCutscene({ panels: [{ id: "sameIdSameId0001", src: "a" }, { id: "sameIdSameId0001", src: "b" }] });
  ok(dup.panels[0].id !== dup.panels[1].id, "duplicate panel ids are repaired (every control resolves its panel by id)");
  const lib = M.normaliseLibrary([{ id: "sameIdSameId0002" }, { id: "sameIdSameId0002" }]);
  ok(lib[0].id !== lib[1].id, "duplicate Cutscene ids are repaired");
  ok(M.normalisePanel({ seconds: 9999 }).seconds === C.SECONDS_MAX, "seconds are clamped");
  ok(M.normalisePanel({ move: { kind: "zoom", dir: "sideways" } }).move.kind === "push", "an unknown move reads as push");
  ok(M.normaliseRun({ id: "bad id!", panels: [{ src: "a" }] }) === null, "a Run with a malformed id is refused");
  ok(M.normaliseRun({ id: "goodRunIdAAAAAAA", panels: [{ src: "" }] }) === null, "a Run with nothing to show is refused");
}

/* ── the audience ───────────────────────────────────────────────────────── */

{
  const users = [
    { id: "gm", isGM: true, isStream: false },
    { id: "gm2", isGM: true, isStream: false },
    { id: "stream", isGM: true, isStream: true },
    { id: "p1", isGM: false, isStream: false },
    { id: "p2", isGM: false, isStream: false },
  ];
  const eq = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
  ok(eq(M.resolveAudience({ everyone: true }, users), ["p1", "p2"]), "Everyone is every player: never a GM, never the stream login");
  ok(eq(M.resolveAudience({ stream: true }, users), ["stream"]), "Stream reaches the stream login alone");
  ok(eq(M.resolveAudience({ users: ["p1", "gm", "stream"] }, users), ["p1"]), "a chosen user must be a player (a GM or the stream cannot be smuggled in by id)");
  ok(eq(M.resolveAudience({ actors: ["a1"] }, users, (id) => (id === "a1" ? ["p2", "gm"] : [])), ["p2"]), "an actor's owners are its player owners");
  ok(M.resolveAudience({}, users).length === 0, "an empty audience reaches nobody");
}

/* ── the clock ──────────────────────────────────────────────────────────── */

{
  const P = (...s) => s.map((x) => ({ seconds: x }));
  let c = M.clockAt(P(4, 0, 6), 0, 1000, 1000 + 3999);
  ok(c.index === 0 && !c.ended, "a timed panel holds for its length");
  c = M.clockAt(P(4, 0, 6), 0, 1000, 1000 + 4000);
  ok(c.index === 1 && c.at === 5000 && !c.ended, "a timed panel hands on to the next at exactly its end");
  c = M.clockAt(P(4, 0, 6), 0, 1000, 1000 + 999999);
  ok(c.index === 1 && !c.ended, "a Hold stops the clock however long it waits");
  c = M.clockAt(P(4, 0, 6), 2, 0, 6000);
  ok(c.ended, "a timed last panel ends the Run");
  c = M.clockAt(P(4, 6, 0), 0, 0, 7000);
  ok(c.index === 1 && c.at === 4000, "a late client lands on the right panel at the right time");
  c = M.clockAt(P(0), 0, 0, 1e9);
  ok(!c.ended, "a Run whose last panel is a Hold never ends on its own");
  ok(M.msToNext(P(4, 0), 0, 0, 1000) === 3000 && M.msToNext(P(4, 0), 1, 0, 1000) === null, "msToNext counts down a timed panel and is null on a Hold");
}

/* ── the camera ─────────────────────────────────────────────────────────── */

{
  const edgeFree = (cam, focus) => {
    for (const k of [cam.from, cam.to]) {
      for (const axis of ["x", "y"]) {
        const o = focus[axis];
        const t = axis === "x" ? k.tx : k.ty;
        // the scaled picture spans [o(1-s)+t, o(1-s)+s+t] in frame units: it must cover [0, 1]
        const lo = o * (1 - k.s) + t;
        const hi = lo + k.s;
        if (lo > 1e-9 || hi < 1 - 1e-9) return false;
      }
    }
    return true;
  };
  for (const kind of C.MOVES) for (const dir of C.DIRS) for (const fx of [0, 0.1, 0.5, 0.9, 1]) for (const fy of [0, 0.5, 1]) for (const seconds of [0, 6]) {
    const p = M.normalisePanel({ src: "a", seconds, move: { kind, dir }, focus: { x: fx, y: fy } });
    const cam = M.cameraFor(p);
    if (!edgeFree(cam, p.focus)) { fail(`the camera shows an edge: ${kind} ${dir} focus ${fx},${fy} ${seconds}s`); break; }
    if (kind !== "none" && !(cam.ms > 0)) fail(`a ${kind} move has no length (${seconds}s)`);
  }
  const hold = M.cameraFor(M.normalisePanel({ src: "a", seconds: 0, move: { kind: "push" } }));
  ok(Math.abs(hold.to.s - C.CAMERA.holdCap) < 1e-9 && Math.abs(hold.ms - ((C.CAMERA.holdCap - C.CAMERA.pushFrom) / C.CAMERA.holdRate) * 1000) < 1, "a Hold keeps pushing at holdRate up to holdCap");
  ok(M.cameraFor(M.normalisePanel({ src: "a.webm", move: { kind: "push" } }), { video: true }).ms === 0, "a video panel does not move");
  const player = read("scripts/features/cutscene/overlay/player.mjs");
  ok(/easing:\s*"linear"/.test(player), "the camera runs linear (an eased move settles and reads frozen)");
}

/* ── the wipe ───────────────────────────────────────────────────────────── */

{
  const g = M.wipeGeometry(1920, 1080);
  ok(g.s > 0, "the edge's top sits AHEAD of its foot, leaning like the brand's tags (/)");
  ok(Math.abs(Math.atan2(1080, g.s) * 180 / Math.PI - (180 - C.WIPE.slant)) < 0.01, "the edge is at 115°");
  const shapes = [g.reveal, g.remain, (e) => g.slab(0, g.black, e), (e) => g.slab(g.black, g.paper, e)];
  for (const f of shapes) ok(f(g.e0).length === f(g.e1).length, "a wipe shape keeps its point count (WAAPI interpolates, never snaps)");
  const maxX = (pts) => Math.max(...pts.map(([x]) => x));
  const minX = (pts) => Math.min(...pts.map(([x]) => x));
  ok(maxX(g.slab(g.black, g.paper, g.e0)) <= 0.5, "the slab train starts off the left edge");
  ok(minX(g.slab(0, g.black, g.e1)) >= 1920 - 0.5, "the slab train ends off the right edge");
  ok(maxX(g.reveal(g.e0)) <= 0.5 && minX([g.reveal(g.e1)[2]]) >= 1920 - 0.5 && g.reveal(g.e1)[1][0] >= 1920, "the reveal goes from nothing to the whole frame");
  ok(M.polygon([[0, 0], [10, 5]], 100, true) === "polygon(100.0px 0.0px, 90.0px 5.0px)", "a step back mirrors the wipe");
}

/* ── i18n ───────────────────────────────────────────────────────────────── */

const lang = JSON.parse(read("lang/cutscene.en.json"));
{
  const keys = Object.keys(lang);
  for (const k of keys) if (keys.some((o) => o.startsWith(`${k}.`))) fail(`lang key ${k} is also the head of another: Foundry drops the whole file`);
  const src = ["index.mjs", "runtime.mjs", "store.mjs", "overlay/monitor.mjs", "overlay/player.mjs", "apps/builder.mjs", "apps/builder-view.mjs"]
    .map((f) => read(`scripts/features/cutscene/${f}`)).join("\n");
  for (const m of src.matchAll(/"(GLCUT\.[A-Za-z0-9_.]+|GLS\.feature\.cutscene\.[a-z]+)"/g)) ok(m[1] in lang, `missing lang key ${m[1]}`);
  for (const m of C.MOVES) ok(`GLCUT.move.${m}` in lang, `missing GLCUT.move.${m}`);
  for (const d of C.DIRS) ok(`GLCUT.dir.${d}` in lang, `missing GLCUT.dir.${d}`);
  for (const s of ["ok", "wait", "off", "fail"]) ok(`GLCUT.monitor.state.${s}` in lang, `missing GLCUT.monitor.state.${s}`);
  for (const k of ["next", "prev", "end", "panic", "builder"]) ok(`GLCUT.keys.${k}Hint` in lang, `missing GLCUT.keys.${k}Hint`);
}
const t = (k, d) => { let s = lang[k] ?? `!!${k}`; if (d) for (const [a, b] of Object.entries(d)) s = s.replaceAll(`{${a}}`, b); return s; };

/* ── every action has a handler ─────────────────────────────────────────── */

{
  const people = [{ id: "p1", label: "Leng · Reaper", short: "Leng" }, { id: "st", label: "Stream", stream: true }];
  const c = M.normaliseCutscene({ name: "x", audience: { users: ["p1"] }, panels: [{ src: "a.webp", move: { kind: "pan" } }, { src: "b.webp" }] });
  const html = [
    V.builderView({ list: [{ id: c.id, name: c.name, count: 2, who: "Leng" }], selected: c, panelId: c.panels[0].id, people, playing: { cutsceneId: c.id, ended: false }, t }),
    V.builderView({ list: [], selected: null, panelId: null, people, playing: null, t }),
  ].join("");
  ok(!html.includes("!!GLCUT"), "the builder draws a key with no string");
  const builder = read("scripts/features/cutscene/apps/builder.mjs");
  for (const a of new Set([...html.matchAll(/data-action="([^"]+)"/g)].map((m) => m[1]))) ok(builder.includes(`case "${a}"`), `builder action "${a}" has no handler`);
  for (const f of ["name", "sound", "src", "eyebrow", "title", "line", "seconds"]) ok(html.includes(`name="${f}"`) && builder.includes(`"${f}"`), `builder field ${f} is drawn and saved`);
  ok(html.includes("disabled") && /data-action="play"[^>]*>/.test(html), "the Play button exists");
  const none = V.builderView({ list: [], selected: M.normaliseCutscene({ panels: [{ src: "a" }] }), panelId: null, people, playing: null, t });
  ok(/data-action="play" disabled/.test(none), "Play is disabled while nobody is chosen");

  const runtime = read("scripts/features/cutscene/runtime.mjs");
  for (const ended of [false, true]) {
    const chrome = MON.monitorChrome({ name: "x", index: 0, count: 2, hold: true, ended, preview: false, watching: false, audience: [{ id: "p", label: "P", state: "ok" }] }, t);
    const all = Object.values(chrome).join("");
    ok(!all.includes("!!GLCUT"), "the Monitor draws a key with no string");
    for (const m of all.matchAll(/data-action="([^"]+)"/g)) ok(runtime.includes(`case "${m[1]}"`), `Monitor action "${m[1]}" has no handler`);
  }
}

/* ── authority and recipients ───────────────────────────────────────────── */

{
  const runtime = read("scripts/features/cutscene/runtime.mjs");
  const code = runtime.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  ok(/function fromTruth[\s\S]*?seesTruth\(/.test(code), "socket authority is seesTruth on the attested sender");
  ok(/const isTruth = \(\) => seesTruth\(/.test(code), "this client's authority is seesTruth");
  // isGM appears only where users are described for the audience (a GM is never in it)
  const gm = [...code.matchAll(/\.isGM\b/g)].length;
  ok(gm <= 2, `runtime reads isGM ${gm} times: authority must be seesTruth (the stream login is a GM)`);
  for (const m of code.matchAll(/emitSocket\(([^;]*?)\);/gs)) {
    const call = m[1];
    if (/all:\s*true/.test(call)) continue; // the panic reaches everyone on purpose
    ok(/recipients/.test(call), `an emit without recipients: emitSocket(${call.slice(0, 60)}…)`);
  }
  for (const type of ["run", "step", "end"]) ok(new RegExp(`case MSG\\.${type}:[\\s\\S]{0,80}fromTruth\\(meta\\)`).test(code), `${type} is honoured only from a truth GM`);
  ok(/sessionStorage\.setItem\(PERSIST_KEY/.test(code) && /function restore\(/.test(code), "the Run's owner keeps it across a reload");
  ok(/SAFETY\.noGmGrace/.test(code), "an audience client ends on its own when no GM is left");
  ok(/runPayload\(run\)/.test(code) && /forGM: true/.test(code), "players get the Run without the audience list; GMs with it");
  const model = read("scripts/features/cutscene/model.mjs");
  ok(/if \(forGM\) \{[\s\S]*?out\.audience/.test(model), "the audience list is in the payload for GMs only");
}

/* ── purity ─────────────────────────────────────────────────────────────── */

for (const f of ["constants.mjs", "model.mjs", "overlay/player.mjs", "overlay/monitor.mjs", "apps/builder-view.mjs"]) {
  const code = read(`scripts/features/cutscene/${f}`).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  for (const g of ["game.", "canvas.", "foundry.", "ui.", "Hooks."]) ok(!code.includes(g), `${f} must stay pure: it reaches ${g}`);
}

/* ── the sheets ─────────────────────────────────────────────────────────── */

for (const f of ["styles/cutscene.css", "styles/cutscene-apps.css"]) {
  const css = read(f).replace(/\/\*[\s\S]*?\*\//g, "");
  ok(!/:root/.test(css), `${f}: nothing on :root`);
  ok(!/#[0-9a-f]{3,8}\b/i.test(css), `${f}: a raw hex colour (alias --gl-is-*)`);
  ok(!/rgba?\(\s*255/.test(css), `${f}: a raw white veil (use a tint channel)`);
  ok(!/prefers-reduced-motion/.test(css), `${f}: the suite does not honour prefers-reduced-motion`);
  ok(!/@font-face|@import/.test(css), `${f}: no @font-face or @import`);
  for (const m of css.matchAll(/@keyframes\s+([\w-]+)/g)) ok(m[1].startsWith("glcut-"), `${f}: keyframes ${m[1]} must carry the feature prefix`);
  for (const m of css.matchAll(/(--glcut-[\w-]+)\s*:\s*([^;]+);/g)) {
    const [, name, value] = m;
    if (/^--glcut-(bar|gutter|lib|tone)$/.test(name)) continue; // layout and the one-tone variable
    ok(/var\(--gl-is-|var\(--gl-tint-|var\(--glcut-/.test(value), `${f}: ${name} restates a value instead of aliasing core (${value.trim()})`);
  }
  for (const m of css.matchAll(/(--gl-(?!is-)[\w-]+)\s*:/g)) fail(`${f}: redeclares a foundation token ${m[1]}`);
  ok(!/var\(--gl-(accent|glass|glow|bloom|surface)/.test(css), `${f}: an Etched Glass token in an Ink and Signal skin`);
  ok(!/\b\d+(\.\d+)?m?s\b(?![\w-])/.test(css.replace(/var\([^)]*\)/g, "")), `${f}: a literal duration (use --gl-d-*)`);
}
{
  const css = read("styles/cutscene.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const overlay = css.slice(0, css.indexOf(".glcut-monitor {"));
  ok(!/\d(vh|vw|vmin|vmax)\b/.test(overlay), "the overlay sizes in container units, never vh/vw (the Monitor mounts it in a box)");
  ok(/container-type:\s*size/.test(overlay), "the overlay root is a size container");
  const z = (sel, src) => Number((src.match(new RegExp(`${sel}\\s*\\{[^}]*?z-index:\\s*(\\d+)`)) ?? [])[1]);
  const zo = z("\\.glcut-overlay", css);
  const zm = z("\\.glcut-monitor", css);
  const zs = z("\\.gluniverse-stream-overlay-root", read("styles/stream.css"));
  const zc = z("#gls-critical-overlay", read("styles/critical.css"));
  ok(zo > zs && zo > zc, `the cutscene (${zo}) sorts over the stream overlay (${zs}) and the crit cut-in (${zc})`);
  ok(zm > zo, `the Monitor (${zm}) sorts over the overlay (${zo}), so a GM watching keeps the transport`);
}

/* ── registration ───────────────────────────────────────────────────────── */

{
  const mod = JSON.parse(read("module.json"));
  ok(mod.styles.includes("styles/cutscene.css") && mod.styles.includes("styles/cutscene-apps.css"), "module.json loads both sheets");
  ok(mod.languages.some((l) => l.path === "lang/cutscene.en.json"), "module.json loads the strings");
  ok(read("scripts/features/index.mjs").includes('import "./cutscene/index.mjs";'), "the adapter is imported");
  const idx = read("scripts/features/cutscene/index.mjs");
  ok(/settingPrefix:\s*PREFIX/.test(idx) && C.PREFIX === "cut.", "the settings prefix is cut.");
  for (const k of Object.values(C.SETTINGS)) ok(k.startsWith(C.PREFIX), `setting ${k} carries the prefix`);
}

if (problems.length) {
  console.log(problems.map((p) => `✗ ${p}`).join("\n"));
  console.log(`\n${problems.length} problem(s)`);
  process.exit(1);
}
console.log("cutscene-check: 0 problems");
