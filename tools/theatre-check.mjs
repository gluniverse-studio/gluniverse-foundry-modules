#!/usr/bin/env node
/**
 * GLUniverse Suite — Theatre consistency check.
 *
 *   node tools/theatre-check.mjs
 *
 * Nearly everything Theatre can get wrong fails SILENTLY (docs/THEATRE.md,
 * docs/adr/0028-theatre-cuts-the-scene-background.md):
 *
 *  - a normaliser that is not total lets a key a Reel lacked survive Foundry's
 *    flag merge, and a world saved by the old build (interlude cards, Black,
 *    Frame mode) reads as junk instead of as Prepared Holds and Limbo;
 *  - a half whose relight slips out from behind its cover relights the cast in
 *    full view of the table, and a reveal that does not wait for the GM's
 *    `drawn` mark shows the canvas redrawing;
 *  - a cue that is not one forced replacement keeps a field the GM cleared, and
 *    a cue stamped in a client's own clock plays early on another;
 *  - a Limbo light Stage does not read draws the departed picture behind a cast
 *    that is supposed to be standing in the dark;
 *  - the stream camera, left alone, chases tokens off the Shot the broadcast holds;
 *  - a dynamic i18n key that is missing prints the raw key on a player's screen,
 *    and a face whose family is not declared falls back to the browser's serif.
 *
 * This drives the pure modules (and the store, against a fake Scene that merges
 * like Foundry does) and reads the rest. Zero problems required; exits
 * non-zero otherwise.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FEAT = "scripts/features/theatre";
const SUITE = "gluniverse-foundry-modules";
const imp = (rel) => import(pathToFileURL(join(ROOT, rel)).href);
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
const stripCss = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "");

let problems = 0;
let passed = 0;
let section = "";
const ok = (name, cond, extra = "") => {
  if (cond) { passed++; return true; }
  console.log(`FAIL [${section}] ${name}${extra ? ` — ${extra}` : ""}`);
  problems++;
  return false;
};

function walk(dir, out = []) {
  if (!existsSync(join(ROOT, dir))) return out;
  for (const name of readdirSync(join(ROOT, dir))) {
    const rel = `${dir}/${name}`;
    if (statSync(join(ROOT, rel)).isDirectory()) walk(rel, out);
    else out.push(rel);
  }
  return out;
}

const C = await imp(`${FEAT}/constants.mjs`);
const M = await imp(`${FEAT}/model.mjs`);
const T = await imp(`${FEAT}/timeline.mjs`);
const LY = await imp(`${FEAT}/layout.mjs`);
const U = await imp("scripts/core/util.mjs");

/* ── Model: every normaliser is total, the old build reads as the new ─── */
section = "model";
{
  const junk = [undefined, null, 0, "x", [], { style: "nope", face: "nope", hold: "x", focus: 3, kind: "nope", grade: 4 }];
  const keys = Object.keys(M.normalizeShot({}));
  for (const j of junk) {
    const s = M.normalizeShot(j, 3);
    ok(`normalizeShot(${JSON.stringify(j)}) has every key`, keys.every((k) => k in s) && keys.length === Object.keys(s).length);
    ok(`normalizeShot(${JSON.stringify(j)}) id is a non-empty string`, typeof s.id === "string" && s.id.length > 0);
    ok(`normalizeShot(${JSON.stringify(j)}) kind is a kind`, C.ENTRY_KINDS.includes(s.kind));
    ok("normalizeConfig is total", Object.keys(M.DEFAULT_CONFIG).every((k) => k in M.normalizeConfig(j)));
    const st = M.normalizeState(j);
    ok("normalizeState is total", ["shotId", "limbo", "cue", "seq", "drawn"].every((k) => k in st) && Number.isInteger(st.seq));
  }
  ok("a junk style falls back to null (the Reel's default)", M.normalizeShot({ style: "nope" }).style === null);
  ok("a junk face falls back to null", M.normalizeShot({ face: "nope" }).face === null);
  ok("a face key off the prototype is refused", M.normalizeShot({ face: "toString" }).face === null && M.normalizeConfig({ face: "toString", v: 3 }).face === null);
  ok("hold is clamped", M.normalizeShot({ hold: 999999 }).hold === C.TIMING.holdMax);
  ok("a null focus is the centre, never 0", M.normalizeShot({ focus: { x: null, y: false } }).focus.x === 0.5);
  ok("a Shot keeps no line", M.normalizeShot({ kind: "shot", line: "x" }).line === "");
  ok("a Hold keeps no picture or title", (() => { const h = M.normalizeShot({ kind: "hold", src: "a.png", title: "T", line: "L" }); return h.src === "" && h.title === "" && h.line === "L"; })());
  // Retired: Frame mode's treatment, the shake, the letterbox.
  const old = M.normalizeShot({ id: "o", src: "a.png", treatment: { exposure: 1 }, shake: 0.4 });
  ok("a stored treatment and shake are dropped", !("treatment" in old) && !("shake" in old));

  // Legacy interlude cards are Prepared Holds whose line is the card's words.
  const card = M.normalizeShot({ id: "i", style: "interlude", title: "Three days later", subtitle: "x" });
  ok("an interlude card reads as a Prepared Hold", card.kind === "hold" && card.line === "Three days later");
  ok("an interlude card with only a subtitle keeps it as the line", M.normalizeShot({ style: "interlude", subtitle: "Meanwhile" }).line === "Meanwhile");
  ok("an interlude card's style is not carried (a Hold keeps a real style or none)", card.style === null);

  // Legacy Black became Limbo, left from the Shot it hid.
  const black = M.normalizeState({ shotId: null, cue: { seq: 7, at: 1, kind: "black", shotId: "s2" } });
  ok("a stored Black reads as Limbo left from its Shot", black.limbo?.from === "s2" && black.shotId === null && black.cue === null);
  ok("a retired cue keeps its seq so the next cue never repeats it", black.seq === 7);
  ok("a retired cue kind plays nothing", M.normalizeCue({ seq: 1, at: 1, kind: "card" }) === null && M.normalizeCue({ seq: 1, at: 1, kind: "clear" }) === null);
  for (const k of C.CUE_KINDS) ok(`cue kind ${k} survives`, M.normalizeCue({ seq: 1, at: 1, kind: k })?.kind === k);
  ok("seq is derived, never stored", !("seq" in M.storedState({ cue: { seq: 3, at: 1, kind: "shot" } })));
  ok("a state in Limbo has no Shot on air", M.normalizeState({ shotId: "a", limbo: { from: "a" } }).shotId === null);
  ok("a Limbo hue is a hex or null", M.normalizeLimbo({ hue: "red" }).hue === null && M.normalizeLimbo({ hue: "#AABBCC" }).hue === "#aabbcc");
  ok("anchorId: the Shot on air", M.anchorId(M.normalizeState({ shotId: "a" })) === "a");
  ok("anchorId: a Prepared Hold resting", M.anchorId(M.normalizeState({ limbo: { from: "a", holdId: "h" } })) === "h");
  ok("anchorId: an ad-hoc Hold anchors on the Shot it left", M.anchorId(M.normalizeState({ limbo: { from: "a" } })) === "a");

  // A v3 config: Frame mode and the resting letterbox are gone; v<2 faces still follow the GM.
  ok("an old config needs moving", M.configNeedsMigration({ mode: "frame" }) && M.configNeedsMigration({ v: 2 }) && !M.configNeedsMigration({ v: 3 }));
  ok("a v3 config keeps no mode or letterbox", !("mode" in M.normalizeConfig({ mode: "frame", letterbox: 0.1 })) && !("letterbox" in M.normalizeConfig({ letterbox: 0.1 })));
  ok("a pre-v2 scene on the old written default follows the GM's face", M.normalizeConfig({ face: C.DEFAULT_FACE }).face === null);
  ok("a pre-v2 scene that chose another face keeps it", M.normalizeConfig({ face: "cinzel" }).face === "cinzel");

  const dup = M.normalizeShots([{ id: "a" }, { id: "a" }, { src: "x.png" }]);
  ok("duplicate ids are re-minted unique", new Set(dup.map((x) => x.id)).size === 3);
  ok("minted ids are deterministic", M.normalizeShots([{ src: "x.png" }])[0].id === M.normalizeShots([{ src: "x.png" }])[0].id);
  ok("entryLabel names a Hold by its line", M.entryLabel(M.normalizeShot({ kind: "hold", line: "Later" })) === "Later");
  ok("entryLabel falls back for an untitled entry", M.entryLabel(M.normalizeShot({}), "U") === "U");
  ok("titleFromFilename de-slugs", M.titleFromFilename("maps/the-drowned-chapel_02.webp") === "The Drowned Chapel");
  ok("searchText finds a Hold by its line", M.matchesQuery(M.searchText(M.normalizeShot({ kind: "hold", line: "Three days later" })), "days"));

  const cut = M.cutLineMarkup({ eyebrow: "Act <I>", title: "Fane & Wilds", subtitle: "Dusk" });
  ok("the chat cut line escapes what the GM typed", cut.includes("Act &lt;I&gt;") && cut.includes("Fane &amp; Wilds"));
  ok("the chat cut line drops an empty line", !/glth-chat-eyebrow/.test(M.cutLineMarkup({ title: "Only" })));
  const holdLine = M.cutLineMarkup(M.normalizeShot({ kind: "hold", line: "<b>Later</b>" }));
  ok("a Prepared Hold posts its line, escaped", /glth-chat-cut--hold/.test(holdLine) && holdLine.includes("&lt;b&gt;Later"));
}

/* ── Folders: play order is folder order ─────────────────────────────── */
section = "folders";
{
  for (const j of [undefined, null, 0, "x", [], { id: 4, name: 7, color: "red" }]) {
    const fo = M.normalizeFolder(j, 2);
    ok(`normalizeFolder(${JSON.stringify(j)}) is total`, ["id", "name", "color"].every((k) => k in fo) && typeof fo.id === "string" && fo.id.length > 0);
  }
  ok("a junk folder colour is null", M.normalizeFolder({ color: "red" }).color === null);
  const folders = M.normalizeFolders([{ id: "fA", name: "Act I" }, { id: "fB", name: "Act II" }, { id: "fE", name: "Empty" }]);
  const shots = M.normalizeShots([
    { id: "u1" }, { id: "b1", folder: "fB" }, { id: "a1", folder: "fA" }, { id: "x1", folder: "gone" }, { id: "b2", folder: "fB", kind: "hold" }, { id: "a2", folder: "fA" },
  ]);
  const ordered = M.orderShots(shots, folders);
  ok("play order is folder order, unfiled last, stored order within", ordered.map((x) => x.id).join() === "a1,a2,b1,b2,u1,x1", ordered.map((x) => x.id).join());
  ok("Holds sit in the play order like Shots", ordered.find((x) => x.id === "b2")?.kind === "hold");
  ok("a Shot filed in a deleted folder reads unfiled", ordered.find((x) => x.id === "x1").folder === null);
  ok("orderShots is idempotent", M.orderShots(ordered, folders).map((x) => x.id).join() === ordered.map((x) => x.id).join());
  const groups = M.groupShots(shots, folders);
  ok("every folder has a group, empty ones included, then unfiled", groups.map((g) => g.folder?.id ?? "-").join() === "fA,fB,fE,-");
  ok("group indices are play-order indices", groups.flatMap((g) => g.shots).every(({ shot, index }) => ordered[index].id === shot.id));
}

/* ── Timeline: every half is in range; the relight is always covered ─── */
section = "timeline";
{
  const ease = (x) => x;
  const covered = (out, at) => T.segmentValue(out.black, at, ease) >= 0.999 || T.segmentValue(out.bars, at, ease) >= 0.5;
  for (const style of C.STYLES) {
    for (const fromLimbo of [false, true]) {
      const out = T.outHalf(style, { fromLimbo });
      ok(`${style}${fromLimbo ? " from Limbo" : ""}: out-half has no negative time`, out.cover >= 0 && out.relight.at >= 0 && out.relight.dur >= 0
        && [...out.black, ...out.bars].every((s) => s.at >= 0 && s.dur >= 0));
      ok(`${style}: out-half total covers the cover and the relight`, out.total >= out.cover && out.total >= out.relight.at + out.relight.dur);
      ok(`${style}: the still is captured only where it is the cover`, out.still === (T.coversWithStill(style) && !fromLimbo));
      // Where the relight is hidden: behind black or closed bars, or (still styles) Stage cross-fades under a frozen picture.
      const r0 = out.relight.at, r1 = out.relight.at + out.relight.dur;
      if (!T.coversWithStill(style)) {
        ok(`${style}: the relight lands behind the cover`, covered(out, r0) && covered(out, r1), `${r0}→${r1}`);
        ok(`${style}: the screen is covered at the cover time`, covered(out, out.cover));
      } else {
        ok(`${style}: a still-covered style covers at once`, out.cover === 0);
      }
    }
    for (const toLimbo of [false, true]) {
      for (const title of [true, false]) {
        const inn = T.inHalf(style, { letters: 18, title, toLimbo });
        const beats = [inn.reveal, inn.title, inn.line].filter(Boolean);
        ok(`${style}${toLimbo ? " → Limbo" : ""}: in-half has no negative time`, beats.every((b) => Object.entries(b).every(([k, v]) => k === "mode" || v >= 0))
          && [...inn.black, ...inn.bars].every((s) => s.at >= 0 && s.dur >= 0));
        ok(`${style}: in-half total covers every beat`, inn.total >= inn.reveal.at + inn.reveal.dur && (!inn.title || inn.total >= inn.title.outAt + inn.title.outDur)
          && (!inn.line || inn.total >= inn.line.at + inn.line.dur));
        if (inn.title) ok(`${style}: the title leaves after it arrives`, inn.title.outAt >= inn.title.at + inn.title.arrive);
        ok(`${style}: Limbo carries no title`, !toLimbo || inn.title === null);
        ok(`${style}: no title beats for a Shot with no title`, title || toLimbo || inn.title === null);
        ok(`${style}: the Limbo line eases in only into Limbo`, !!inn.line === toLimbo);
        if (toLimbo) {
          const uncovered = Math.max(inn.reveal.at + inn.reveal.dur, ...inn.black.map((s) => s.at + s.dur), ...inn.bars.map((s) => s.at + s.dur));
          ok(`${style}: the line waits for Limbo to be uncovered`, inn.line.at >= uncovered);
        }
        // Every half ends with the screen clear: no resting black, no resting letterbox.
        const end = inn.total + 1;
        ok(`${style}: nothing rests over the scene after the half`, T.segmentValue(inn.black, end, ease) <= 1e-9 && T.segmentValue(inn.bars, end, ease) <= 1e-9);
      }
    }
    const out = T.outHalf(style), out2 = T.scaleHalf(out, 2);
    ok(`${style}: scaleHalf scales the cover and total`, Math.abs(out2.cover - out.cover * 2) < 1e-9 && Math.abs(out2.total - out.total * 2) < 1e-9);
    const inn = T.inHalf(style), inn2 = T.scaleHalf(inn, 2);
    ok(`${style}: scaleHalf keeps the reveal mode and the bar values`, inn2.reveal.mode === inn.reveal.mode && JSON.stringify(inn2.bars.map((b) => [b.from, b.to])) === JSON.stringify(inn.bars.map((b) => [b.from, b.to])));
  }
  ok("credits close to the half-screen", Math.abs(T.outHalf("credits").bars.at(-1).to - T.BARS_CLOSED) < 1e-9 && T.BARS_CLOSED >= 0.5);
  ok("the still styles are chapter, wipe and cut", T.STILL_STYLES.join() === "chapter,wipe,cut");
}

/* ── Layout: the scene size, the Surround, the Limbo hue ─────────────── */
section = "layout";
{
  for (const [w, h] of [[1920, 1080], [4000, 1000], [800, 3000], [3840, 2160], [10, 10]]) {
    const s = LY.sceneSize({ width: w, height: h });
    const area = s.width * s.height;
    ok(`${w}×${h}: keeps the aspect`, Math.abs(s.width / s.height - w / h) < 0.02 || Math.min(s.width, s.height) >= C.LAYOUT.minSide, `${s.width}×${s.height}`);
    ok(`${w}×${h}: whole numbers`, Number.isInteger(s.width) && Number.isInteger(s.height));
    ok(`${w}×${h}: about the fixed area, never below the minimum side`, (Math.abs(area / C.LAYOUT.area - 1) < 0.05 || Math.min(s.width, s.height) === C.LAYOUT.minSide) && Math.min(s.width, s.height) >= C.LAYOUT.minSide);
  }
  const lay = LY.shotLayout({ width: 1920, height: 1080 }, "#123456");
  ok("a Shot's layout carries the padding and its Surround", lay.padding === C.LAYOUT.padding && lay.backgroundColor === "#123456");
  ok("no colour: the fallback Surround", LY.shotLayout({ width: 10, height: 10 }, null).backgroundColor === C.SURROUND.fallback);
  const bright = LY.surroundColor([0.9, 0.6, 0.2]);
  ok("the Surround of a bright picture is near-black", LY.hexLightness(bright) <= C.SURROUND.lightness + 0.01, bright);
  ok("the Surround keeps the picture's hue", (() => { const [r, , b] = [1, 3, 5].map((i) => parseInt(bright.slice(i, i + 2), 16)); return r > b; })(), bright);
  ok("no colour read: the fallback Surround", LY.surroundColor(null) === C.SURROUND.fallback);
  ok("the Limbo hue is a hex", /^#[0-9a-f]{6}$/.test(LY.limboHue([0.2, 0.1, 0.05])));
  ok("no colour read: the steel fallback hue", LY.limboHue(null) === C.LIMBO.fallbackHue);
  // coverView: the rectangle always covers the viewport, focus moves it inside the rectangle.
  let fits = true, worst = "";
  for (const r of [{ x: 100, y: 50, width: 3840, height: 2160 }, { x: 0, y: 0, width: 1000, height: 3000 }, { x: 10, y: 10, width: 5000, height: 1000 }]) {
    for (const vp of [{ width: 1920, height: 1080 }, { width: 1280, height: 1024 }, { width: 800, height: 1400 }]) {
      for (const f of [{ x: 0, y: 0 }, { x: 0.5, y: 0.5 }, { x: 1, y: 1 }, {}]) {
        const v = U.coverView(r, vp, f);
        const hw = vp.width / v.scale / 2, hh = vp.height / v.scale / 2;
        if (!(v.x - hw >= r.x - 1e-6 && v.x + hw <= r.x + r.width + 1e-6 && v.y - hh >= r.y - 1e-6 && v.y + hh <= r.y + r.height + 1e-6)) { fits = false; worst = JSON.stringify({ r, vp, f }); }
      }
    }
  }
  ok("coverView never shows an edge of the scene", fits, worst);
  ok("coverView refuses a degenerate rectangle", U.coverView({ width: 0, height: 5 }, { width: 10, height: 10 }) === null);
}

/* ── The store: every cue is one forced write, stamped in server time ── */
section = "store";
{
  const SB = await imp(`${FEAT}/stage-bridge.mjs`);
  let stageOn = false;
  const registry = await imp("scripts/core/registry.mjs");
  const realEnabled = registry.Suite.enabled;
  registry.Suite.enabled = (id) => (id === "stage" ? stageOn : realEnabled.call(registry.Suite, id));
  const chats = [];
  globalThis.game = {
    user: { isGM: true, id: "gm" },
    users: { activeGM: { isSelf: true } },
    time: { serverTime: 1_000_000 },
    settings: { get: (_s, k) => (k === "th.chatOnCut" ? true : undefined) },
  };
  // motionScale() reads --gl-motion-scale off the page: a page with none reads 1.
  globalThis.document = { body: {} };
  const merge = (a, b) => { const o = structuredClone(a); for (const [k, v] of Object.entries(b ?? {})) o[k] = v && typeof v === "object" && !Array.isArray(v) && o[k] && typeof o[k] === "object" ? merge(o[k], v) : structuredClone(v); return o; };
  globalThis.foundry = { utils: { deepClone: (v) => structuredClone(v), mergeObject: (a, b) => merge(a, b) } };
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => "" });
  globalThis.ChatMessage = { create: (d) => { chats.push(d); return Promise.resolve(d); } };
  // A Scene that merges nested updates the way Foundry does, and honours `==` forced replacement.
  const scene = {
    id: "sc",
    name: "Test",
    width: 4000, height: 3000, padding: 0.1, tokenVision: true, grid: { type: 1 },
    background: { src: "maps/tavern.webp" },
    backgroundColor: "#999999",
    flags: {},
    writes: [],
    getFlag(scope, key) { return key.split(".").reduce((o, k) => o?.[k], this.flags[scope]); },
    async update(upd, options = {}) {
      this.writes.push({ upd: structuredClone(upd), options });
      for (const [path, v] of Object.entries(upd)) {
        if (!path.startsWith("flags.")) {
          const parts = path.split(".");
          let o = this;
          for (const k of parts.slice(0, -1)) o = o[k] ??= {};
          o[parts.at(-1)] = v;
          continue;
        }
        const forced = /\.==|\.-=/.test(path);
        const del = /\.-=/.test(path);
        const parts = path.replace(/\.==|\.-=/g, ".").split(".").slice(1);
        let o = this.flags;
        for (const k of parts.slice(0, -1)) o = o[k] ??= {};
        const last = parts.at(-1);
        if (del) { delete o[last]; continue; }
        if (forced || v === null || typeof v !== "object" || Array.isArray(v)) o[last] = structuredClone(v);
        else o[last] = { ...(o[last] ?? {}), ...structuredClone(v) };
      }
    },
  };
  // Stage's real light writer stands in for its api, so the fragment a cue writes is the one Stage reads.
  const STS = await imp("scripts/features/stage/store.mjs");
  const STT = await imp("scripts/features/stage/timing.mjs");
  globalThis.GLUniverseStage = { gradeUpdateData: (g) => STS.lightUpdateData(g), readSceneGrade: (sc) => STS.readLight(sc), tweenUpdateOptions: (o) => STS.tweenUpdateOptions(o), TWEEN_OPTION: STT.TWEEN_OPTION };
  const lightOf = () => { try { return STS.readLight(scene); } catch { return null; } };
  const bgSrcOf = (sc) => sc.background?.src ?? null;
  const S = await imp(`${FEAT}/store.mjs`);
  const SS = await imp(`${FEAT}/scene-setup.mjs`);
  try {
    ok("Start adopts the scene", await S.TheatreStore.start(scene));
    const store = S.TheatreStore.for(scene);
    ok("Start makes the picture on screen Shot 1, on air", store.shots.length === 1 && store.onAir?.src === "maps/tavern.webp" && store.state.cue === null);
    ok("Start goes gridless and turns token vision off", scene.grid.type === 0 && scene.tokenVision === false);
    ok("Start keeps the scene's size until the first cut", scene.width === 4000 && scene.height === 3000);
    ok("Start keeps what it changed to give back", scene.getFlag(SUITE, "th.restore")?.background === "maps/tavern.webp" && scene.getFlag(SUITE, "th.restore")?.tokenVision === true);
    ok("Start is refused on a running scene", !(await S.TheatreStore.start(scene)));

    const [a, b] = await store.addShots([{ src: "maps/a.webp", title: "Ridge" }, { src: "maps/b.webp" }]);
    const [h] = [await store.addHold({ line: "Three days later" })].flat();
    ok("a Prepared Hold is an entry of the Reel", store.shot(h)?.kind === "hold" && store.shot(h)?.line === "Three days later");

    scene.writes.length = 0;
    const cue = await store.play(a);
    ok("a cut is one scene update", scene.writes.length === 1, String(scene.writes.length));
    ok("the cue is stamped in server time with the lead", cue?.at === 1_000_000 + C.TIMING.cueLead);
    ok("the cut is a forced replacement of the state", Object.keys(scene.writes[0].upd).some((k) => /\.==state$|th\.==state|==state/.test(k)), Object.keys(scene.writes[0].upd).join());
    ok("a cut onto a new picture waits to be drawn", cue?.draws === true && store.state.drawn !== cue.seq && store.state.shotId === a);
    ok("a cut with a title posts its chat line", chats.length === 1 && /Ridge/.test(chats[0].content));
    ok("Stage off: the cut writes no light", !Object.keys(scene.writes[0].upd).some((k) => k.includes("stage")));
    ok("the same Shot again is refused", (await store.play(a)) === null);
    ok("a title again waits while the cut is still being drawn", store.state.drawn !== store.state.seq && (await store.reannounce()) === null);
    // The GM draws the cut (the layout under Node writes the background only).
    await SS.writeShotLayout(scene, store.shot(a));
    await scene.update({ [`flags.${SUITE}.th.==state`]: { ...S.readState(scene), drawn: S.readState(scene).seq } });

    stageOn = true;
    // The GM's own light on the Shot on air, before the Hold.
    const gmDials = { key: 0.7, rim: 0.6, mood: "night" };
    await scene.update(STS.lightUpdateData({ ...gmDials, src: "maps/a.webp" }));
    scene.writes.length = 0;
    const holdCue = await store.hold();
    ok("Hold rests in Limbo, left from the Shot on air", store.inLimbo && store.limbo.from === a && store.state.shotId === null && holdCue?.kind === "hold");
    ok("Hold is one update carrying the Limbo light", scene.writes.length === 1 && Object.keys(scene.writes[0].upd).some((k) => k.includes("stage")), Object.keys(scene.writes[0]?.upd ?? {}).join());
    ok("Stage reads the Limbo light: no picture, a hue", (() => { const l = lightOf(); return !!l?.limbo && !l.src; })());
    const tween = Object.values(scene.writes[0].options ?? {})[0];
    ok("the Limbo light is tweened in the update options", !!tween && typeof tween === "object");
    ok("a Hold never changes the background", scene.background.src === "maps/a.webp");
    ok("an ad-hoc Hold draws at once", store.state.drawn === holdCue.seq && holdCue.draws === false);
    ok("a Hold remembers the GM's dials on the Shot it left", !!store.limbo.dials && store.limbo.dials.key === gmDials.key && !("src" in store.limbo.dials));

    const lineCue = await store.line("Meanwhile");
    ok("a live line is a line cue over the Limbo resting", lineCue?.kind === "line" && store.limbo.line === "Meanwhile" && store.limbo.from === a);
    const toHold = await store.play(h);
    ok("Hold to a Prepared Hold keeps Limbo and changes the line", toHold?.kind === "hold" && toHold.fromLimbo && store.limbo.holdId === h && store.limbo.line === "Three days later" && store.limbo.from === a);
    ok("a Prepared Hold posts its line", chats.some((c) => /Three days later/.test(c.content)));
    ok("next from a Prepared Hold walks the Reel", store.indexOf(M.anchorId(store.state)) === store.indexOf(h));

    // The Shot left has a stored light of its own: Return still gives back what the GM had on it.
    await store.updateShot(a, { grade: { key: 0.1, rim: 0.2 } });
    const back = await store.ret();
    ok("Return gives the Shot the GM's dials back, not Limbo's", lightOf()?.key === gmDials.key && lightOf()?.rim === gmDials.rim && lightOf()?.limbo === null && lightOf()?.src === "maps/a.webp");
    ok("Return cuts back to the Shot left", back?.kind === "shot" && back.shotId === a && back.fromLimbo && store.state.shotId === a && !store.inLimbo);
    ok("a line outside Limbo is refused", (await store.line("x")) === null);
    ok("a title again re-announces the Shot on air", (await store.reannounce())?.kind === "title");
    const seqs = [];
    await Promise.all([store.next(), store.next()].map((p) => p.then((c) => seqs.push(c?.seq))));
    ok("two quick Nexts are two cues, each reading the other's write", new Set(seqs).size === 2 && seqs.every(Number.isFinite), seqs.join());
    ok("Next walks from a Shot into the Prepared Hold after it", store.limbo?.holdId === h && store.limbo?.from === b);
    const t1 = await store.toggleHold(), t2 = await store.toggleHold();
    ok("the Hold key returns from Limbo, then holds again on the spot", t1?.kind === "shot" && t1.shotId === b && t2?.kind === "hold" && store.limbo?.holdId === null && store.limbo?.from === b);

    // A new picture on the Shot on air: Stage keeps the one that is up, and playing the Shot puts it up.
    if (store.inLimbo) await store.ret();
    // The GM draws it.
    await SS.writeShotLayout(scene, store.onAir);
    await scene.update({ [`flags.${SUITE}.th.==state`]: { ...S.readState(scene), drawn: S.readState(scene).seq } });
    const air = store.onAir;
    await store.updateShot(air.id, { src: "maps/new.webp", focus: { x: 0.3, y: 0.5 } });
    ok("an edited picture waits for its Cut on Stage", lightOf()?.src === bgSrcOf(scene));
    const redo = await store.play(air.id);
    ok("playing the Shot on air with a new picture cuts to it", redo?.kind === "shot" && redo.draws === true);
    // A Shot whose picture never measures (no loader under Node) still goes up when the GM draws it.
    await SS.writeShotLayout(scene, store.shot(a));
    ok("an unmeasured picture still becomes the background, on the plain Surround", scene.background.src === store.shot(a).src && scene.backgroundColor === C.SURROUND.fallback);

    ok("Stop is accepted", await store.stop());
    ok("Stop gives the scene back as Start found it", scene.background.src === "maps/tavern.webp" && scene.width === 4000 && scene.grid.type === 1 && scene.tokenVision === true && scene.backgroundColor === "#999999");
    ok("Stop keeps the Reel", S.readShots(scene).length === 4 && !SS.isTheatreScene(scene));
    ok("Stop leaves nothing on air and no Limbo", S.readState(scene).shotId === null && S.readState(scene).limbo === null);

    // A world saved by the old build is moved once, by the active GM.
    const legacy = {
      ...scene, flags: { [SUITE]: { th: {
        enabled: true,
        config: { mode: "frame", style: "centre", letterbox: 0.1 },
        shots: [{ id: "s1", src: "a.png", treatment: { exposure: 1 }, shake: 0.2 }, { id: "c1", style: "interlude", title: "Later" }],
        state: { shotId: null, cue: { seq: 4, at: 1, kind: "black", shotId: "s1" } },
      } } },
      writes: [],
    };
    ok("an old world needs moving", SS.needsMigration(legacy));
    await SS.migrateScene(legacy);
    const moved = legacy.flags[SUITE].th;
    ok("the move writes the new shapes", moved.config.v === M.CONFIG_VERSION && moved.shots.every((s) => "kind" in s && !("treatment" in s)) && moved.shots[1].kind === "hold");
    ok("the move turns Black into Limbo", moved.state.limbo?.from === "s1");
    ok("a moved world needs nothing more", !SS.needsMigration(legacy));
    const onCard = { ...scene, flags: { [SUITE]: { th: { enabled: true, config: { mode: "frame" }, shots: [{ id: "c1", style: "interlude", title: "Later" }], state: { shotId: "c1", cue: { seq: 2, at: 1, kind: "shot", shotId: "c1" } } } } }, writes: [] };
    await SS.migrateScene(onCard);
    const cs = onCard.flags[SUITE].th.state;
    ok("a Reel saved on an interlude card rests in Limbo on its Prepared Hold", cs.shotId === null && cs.limbo?.holdId === "c1" && cs.limbo?.line === "Later");
    globalThis.game.users.activeGM = { isSelf: false };
    const other = { ...legacy, flags: { [SUITE]: { th: { enabled: true, config: { mode: "frame" } } } }, writes: [] };
    await SS.migrateScene(other);
    ok("only the active GM moves a world", other.writes.length === 0);
  } catch (e) {
    ok("the store's operations run", false, e.stack);
  } finally {
    registry.Suite.enabled = realEnabled;
    delete globalThis.game;
    delete globalThis.ChatMessage;
    delete globalThis.document;
    delete globalThis.foundry;
    delete globalThis.getComputedStyle;
    delete globalThis.GLUniverseStage;
  }
  const src = stripComments(read(`${FEAT}/store.mjs`));
  ok("the store writes shots by forced replacement", /forceSet\(upd, PATHS\.shots/.test(src));
  ok("the store writes config by forced replacement", /forceSet\(upd, PATHS\.config/.test(src));
  ok("the store writes state by forced replacement", /forceSet\(upd, PATHS\.state/.test(src));
  ok("the store reads shots in play order", /get shots\(\)\s*\{\s*return orderShots\(/.test(src));
  ok("the GM marks the cue drawn only after laying the Shot out", /writeShotLayout\(this\.scene, shot\)[\s\S]{0,400}drawn: cue\.seq/.test(src));
  ok("the Stage sync is written by the active GM alone", /activeGM[\s\S]{0,80}isSelf/.test(src.slice(src.indexOf("async syncStageLight"))));
}

/* ── The player side: the reveal waits for the drawn mark and the canvas ── */
section = "reveal";
{
  const main = stripComments(read(`${FEAT}/main.mjs`));
  ok("a pending cut is revealed only once drawn, on a ready canvas", /if \(!p\.drawn\) return;/.test(main) && /if \(!canvas\?\.ready \|\| canvas\.loading\)/.test(main));
  ok("a pending cut has a safety timer", /timer: setTimeout\(revealPending/.test(main));
  ok("a reveal looks again while the canvas is still loading (v14 fires canvasReady first)", /canvas\.loading\) \{ atTime\(now\(\) \+ 50/.test(main));
  ok("a cue that arrived during the redraw wins over the waiting cut", /pending && store\.state\.cue\?\.seq !== pending\.seq\)/.test(main));
  ok("the still is captured from the canvas itself", /renderer\.render\(/.test(main) && /drawImage\(/.test(main));
  ok("a client without a still dips to black instead", /if \(!still\) style = "centre"/.test(main));
  ok("a cut frames the Shot about its focus point", /coverView\(rect,/.test(main) && /canvas\.pan\(v\)/.test(main));
  ok("Theatre never locks the camera (no pan guard, no lockView)", !/lockView|panCanvas\s*=|animatePan\s*=/.test(main));
  for (const gone of ["host.mjs", "camera.mjs", "canvas-mode.mjs", "render/shot-renderer.mjs", "render/backdrop-blur.mjs", "apps/filmstrip.mjs", "apps/editor.mjs", "apps/filmstrip-view.mjs", "apps/editor-view.mjs"]) {
    ok(`${gone} is gone`, !existsSync(join(ROOT, FEAT, gone)));
  }
  const refs = walk("scripts").concat(walk("tools")).filter((f) => /\.(mjs|js)$/.test(f) && f !== "tools/theatre-check.mjs")
    .filter((f) => /theatre\/(host|camera|canvas-mode|render\/|apps\/(filmstrip|editor))/.test(read(f)));
  ok("nothing imports a removed Theatre file", refs.length === 0, refs.join(", "));
}

/* ── i18n: every literal key and every dynamic family resolves ───────── */
section = "i18n";
{
  const lang = {};
  for (const f of ["lang/theatre.en.json", "lang/theatre-apps.en.json"]) {
    if (!ok(`${f} exists`, existsSync(join(ROOT, f)))) continue;
    let json = {};
    try { json = JSON.parse(read(f)); } catch (e) { ok(`${f} parses`, false, e.message); }
    // Foundry expands each file with expandObject: a key that heads another drops the whole file.
    const ks = Object.keys(json);
    const heads = ks.filter((k) => ks.some((o) => o.startsWith(`${k}.`)));
    ok(`${f}: no key is the head of another`, heads.length === 0, heads.join(", "));
    Object.assign(lang, json);
  }
  for (const k of C.STYLES) { ok(`GLTH.style.${k}.name`, `GLTH.style.${k}.name` in lang); ok(`GLTH.style.${k}.hint`, `GLTH.style.${k}.hint` in lang); }
  for (const k of C.FACE_KEYS) ok(`GLTH.face.${k}`, `GLTH.face.${k}` in lang);
  for (const k of C.CUE_KINDS) ok(`GLTH.cue.${k}`, `GLTH.cue.${k}` in lang);
  for (const k of C.ENTRY_KINDS) ok(`GLTH.kind.${k}`, `GLTH.kind.${k}` in lang);
  for (const k of Object.keys(C.SETTINGS)) { ok(`GLTH.settings.${k}.name`, `GLTH.settings.${k}.name` in lang); ok(`GLTH.settings.${k}.hint`, `GLTH.settings.${k}.hint` in lang); }
  ok("GLS.feature.theatre.title", "GLS.feature.theatre.title" in lang);
  ok("GLS.feature.theatre.hint", "GLS.feature.theatre.hint" in lang);

  const sources = walk(FEAT).filter((f) => /\.mjs$/.test(f));
  const missing = new Set();
  for (const f of sources) {
    for (const m of read(f).matchAll(/["'`](GLTH\.[A-Za-z0-9_.]+[A-Za-z0-9_])["'`]/g)) if (!(m[1] in lang)) missing.add(`${m[1]} (${f})`);
  }
  ok("every literal GLTH key resolves", missing.size === 0, [...missing].slice(0, 12).join(", "));
}

/* ── Type: every face's families are declared and bundled ────────────── */
section = "fonts";
{
  const css = read("styles/gl-fonts.css");
  const declared = new Set([...css.matchAll(/font-family:\s*"([^"]+)"/g)].map((m) => m[1]));
  const families = new Set();
  for (const f of Object.values(C.FACES)) for (const v of [f, f.secondary]) families.add(v.family.match(/"([^"]+)"/)?.[1]);
  for (const fam of families) ok(`"${fam}" is declared in gl-fonts.css`, declared.has(fam));
}

/* ── Wiring ───────────────────────────────────────────────────────────── */
section = "wiring";
{
  const mod = JSON.parse(read("module.json"));
  for (const p of ["styles/theatre.css", "styles/theatre-apps.css"]) ok(`module.json lists ${p}`, mod.styles.includes(p));
  for (const p of ["lang/theatre.en.json", "lang/theatre-apps.en.json"]) ok(`module.json lists ${p}`, mod.languages.some((l) => l.path === p));
  ok("the roster imports theatre", /import "\.\/theatre\/index\.mjs";/.test(read("scripts/features/index.mjs")));
  const adapter = read(`${FEAT}/index.mjs`);
  ok("the adapter claims the th. prefix", /settingPrefix:\s*PREFIX/.test(adapter) && C.PREFIX === "th.");
  ok("the adapter ships off", /defaultEnabled:\s*false/.test(adapter));
  for (const k of Object.values(C.SETTINGS)) ok(`setting ${k} carries the prefix`, k.startsWith(C.PREFIX));
  for (const k of Object.values(C.FLAGS)) ok(`flag ${k} carries the prefix`, k.startsWith(C.PREFIX));
  const ctrl = stripComments(read(`${FEAT}/controls.mjs`));
  ok("one Theatre tool, on every scene", (ctrl.match(/group\.tools\[/g) ?? []).length === 1 && !/isTheatreScene/.test(ctrl));
  ok("PageDown and PageUp cut directly", /editable: \[\{ key: "PageDown" \}\]/.test(ctrl) && /editable: \[\{ key: "PageUp" \}\]/.test(ctrl));
  ok("a play key hands itself on outside Theatre", /if \(!game\.user\.isGM \|\| !store\) return false/.test(ctrl));
  ok("the window loads lazily", /await import\("\.\/apps\/window\.mjs"\)/.test(ctrl));
  ok("the palette offers Go, Cue and Edit", /actions:\s*\[/.test(read(`${FEAT}/quick.mjs`)));
}

/* ── Purity: the pure modules never read the world ───────────────────── */
section = "purity";
{
  const pure = [...walk(`${FEAT}/overlay`), `${FEAT}/constants.mjs`, `${FEAT}/model.mjs`, `${FEAT}/timeline.mjs`, `${FEAT}/layout.mjs`, `${FEAT}/apps/window-view.mjs`];
  for (const f of pure) {
    if (!ok(`${f} exists`, existsSync(join(ROOT, f)))) continue;
    let src = stripComments(read(f));
    // layout.mjs measures on the GM's client: only measureSource's loader may touch the world.
    if (f.endsWith("layout.mjs")) src = src.replace(/globalThis\.foundry\?\.canvas\?\.loadTexture/g, "");
    const hit = src.match(/\b(game|canvas|foundry|ui|Hooks)\s*[.?[]/);
    ok(`${f} reads nothing from the world`, !hit, hit?.[0]);
    try { await imp(f); passed++; } catch (e) { ok(`${f} imports under plain Node`, false, e.message); }
  }
  try { await imp(`${FEAT}/apps/index.mjs`); passed++; } catch (e) { ok("the apps import under plain Node", false, e.message); }
  const overlay = stripComments(read(`${FEAT}/overlay/title-overlay.mjs`));
  const clear = /_clearTitleDom\(\)\s*\{([\s\S]*?)\n  \}/.exec(overlay)?.[1] ?? "";
  ok("a new cue wipes the title node's committed inline styles", /\$\.title\.style\.cssText\s*=\s*""/.test(clear));
  ok("a credits space survives as a letter", /ch === " " \? "\\u00a0"/.test(overlay));
}

/* ── The Theatre window: one view, every control wired ───────────────── */
section = "window";
{
  const viewFile = `${FEAT}/apps/window-view.mjs`, appFile = `${FEAT}/apps/window.mjs`;
  if (ok("the window and its view exist", existsSync(join(ROOT, viewFile)) && existsSync(join(ROOT, appFile)))) {
    const { windowModel, renderWindow } = await imp(viewFile);
    const L = (key) => key;
    const shots = M.normalizeShots([
      { id: "live", title: "Daybreak", src: "day.mp4" },
      { id: "next", title: "Dark <Gate>", src: "gate.webp", notes: "Ask <who> enters." },
    ]);
    const deck = (options = {}) => renderWindow(windowModel({
      running: true, shots, selectedId: "next", state: { shotId: "live" },
      config: M.normalizeConfig({}), ...options,
    }, L), L);
    const full = deck(), line = deck({ collapsed: true }), same = deck({ selectedId: "live" });
    ok("the two live controls sit between the program and the cue", full.indexOf("glth-w-program") < full.indexOf("glth-w-transport")
      && full.indexOf("glth-w-transport") < full.indexOf("glth-w-monitor"));
    ok("the line shows both names without opening the Reel", line.includes("Daybreak") && line.includes("Dark &lt;Gate&gt;") && !line.includes("data-reel"));
    ok("the GM's note is escaped and only takes space for that selection", full.includes("Ask &lt;who&gt; enters.") && !same.includes("glth-w-notes"));
    ok("Go is unavailable on the live selection", /data-action="go" disabled/.test(same));
    ok("program playback never adds audio", /<video[^>]* muted loop autoplay playsinline/.test(full));
    ok("the prepared shot is a preview until Go", !/data-action="go" disabled/.test(full));
    const held = deck({ state: { limbo: { from: "live", line: "Wait" } } });
    ok("the held deck can return and edit the live line", held.includes('data-action="ret"') && held.includes("data-limbo-line"));
    const view = stripComments(read(viewFile));
    const app = stripComments(read(appFile));
    const actions = new Set([...view.matchAll(/data-action="([A-Za-z]+)"/g)].map((m) => m[1]));
    ok("the view draws actions", actions.size > 0);
    for (const a of actions) ok(`data-action="${a}" has a handler`, new RegExp(`\\b${a}\\s*:`).test(app));
    ok("the window writes only through the store", !/scene\.update\(|\.setFlag\(|\.unsetFlag\(/.test(app));
    ok("the window renders no template", !/HandlebarsApplicationMixin|\.hbs/.test(app + view) && !existsSync(join(ROOT, "templates/theatre")));
    for (const w of ["openWindow", "toggleWindow"]) ok(`apps/window.mjs exports ${w}`, new RegExp(`export (async )?function ${w}\\b`).test(app));
  }
}

/* ── Writes: one path ────────────────────────────────────────────────── */
section = "writes";
{
  for (const f of walk(FEAT).filter((x) => x.endsWith(".mjs"))) {
    const src = stripComments(read(f));
    ok(`${f} never calls setFlag/unsetFlag`, !/\.(setFlag|unsetFlag)\(/.test(src));
    if (f.includes("/apps/") || f.includes("/overlay/")) ok(`${f} never updates the scene directly`, !/scene\.update\(/.test(src));
  }
}

/* ── Seams: Stage's Limbo light, the stream's Shot framing ────────────── */
section = "seams";
{
  const RIG = await imp("scripts/features/stage/light/rig.mjs");
  const SB = await imp(`${FEAT}/stage-bridge.mjs`);
  ok("Stage's light carries a limbo field, null by default", RIG.DEFAULT_LIGHT.limbo === null);
  ok("Stage keeps a Limbo hue", RIG.normalizeLight({ limbo: "#112233" }).limbo === "#112233" && RIG.normalizeLight({ limbo: "nope" }).limbo === null);
  ok("Stage's room in Limbo comes from the hue", typeof RIG.limboRoom === "function" && !!RIG.limboRoom("#334455"));
  const overlay = stripComments(read("scripts/features/stage/overlay.mjs"));
  ok("Stage draws no backdrop in Limbo", /limbo/.test(overlay.slice(overlay.indexOf("_sceneSrc"), overlay.indexOf("_sceneSrc") + 600)));
  const L = SB.limboLight("#445566");
  ok("the Limbo light has no picture", L.src === null && L.picture === null && L.limbo === "#445566");
  ok("a Limbo light with no hue still names Limbo", SB.limboLight(null).limbo === C.LIMBO.fallbackHue);
  const hold = M.normalizeShot({ kind: "hold", line: "x", grade: { mood: "night", rim: 2, src: "x.png" } });
  const HL = SB.limboLight("#445566", hold);
  ok("a Prepared Hold carries its own dials into Limbo", HL.mood === "night" && HL.rim === 2 && HL.src === null && HL.limbo === "#445566");
  const shot = M.normalizeShot({ id: "a", src: "new.png", focus: { x: 0.2, y: 0.7 }, grade: { mood: "night", src: "old.png", limbo: "#000000" } });
  const SL = SB.shotLight(shot, null);
  ok("a cut's light takes the Shot's src, never the stored grade's", SL.src === "new.png" && SL.limbo === null && SL.mood === "night");
  ok("a stored grade keeps the dials only", !("src" in SB.dialsOf(shot.grade)) && !("limbo" in SB.dialsOf(shot.grade)));
  ok("a Limbo light is not a Shot's", !SB.showsPicture(L, SL) && SB.showsPicture(SL, SL));
  ok("theatre never imports the stage feature statically", walk(FEAT).every((f) => !/from\s+["'][^"']*features\/stage\//.test(read(f)) && !/from\s+["']\.\.\/stage\//.test(read(f))));

  const ctrl = stripComments(read("scripts/features/stream/camera/controller.js"));
  ok("the stream holds the Shot framing while Theatre runs", /Suite\.enabled\(THEATRE_FEATURE\)/.test(ctrl) && /if \(theatreHoldsCamera\(\)\) return this\.streamMode\.active \? this\.frameTheatreShot\(\)/.test(ctrl));
  ok("the stream keeps the outgoing framing while a cut is still being drawn", /state\.cue\?\.draws && state\.drawn !== state\.cue\.seq\) return false/.test(ctrl));
  ok("the stream reframes on every Theatre cue (a Hold or Return redraws nothing)", /theatreCueChange\(changes\)\)\) this\.scheduleReframe/.test(ctrl));
  ok("a director who takes the camera releases the hold until the next cue", /explicit\) theatreReleased = \{ sceneId: canvas\.scene\.id, seq: theatreCueSeq\(\) \}/.test(ctrl));
  ok("the stream frames the Shot with the same cover maths", /coverView\(rect,/.test(ctrl));
  ok("stream never imports theatre", walk("scripts/features/stream").every((f) => !/features\/theatre|\.\.\/theatre\//.test(read(f))));
}

/* ── CSS: the design system's rules, and the stacking ────────────────── */
section = "css";
{
  const all = [...walk(FEAT), "styles/theatre.css", "styles/theatre-apps.css"].filter((f) => existsSync(join(ROOT, f)));
  ok("no prefers-reduced-motion anywhere in Theatre", all.every((f) => !/prefers-reduced-motion/.test(read(f))));
  for (const f of ["styles/theatre.css", "styles/theatre-apps.css"]) {
    if (!existsSync(join(ROOT, f))) continue;
    const css = stripCss(read(f));
    ok(`${f}: no raw white rgba veil`, !/rgba?\(\s*255\s*,\s*255\s*,\s*255/.test(css));
    ok(`${f}: controls and titles stay upright`, !/skew[XY]?\(|\bitalic\b/.test(css));
    ok(`${f}: no network @import`, !/@import\s+url\(\s*['"]?http/.test(css));
    ok(`${f}: no @font-face`, !/@font-face/.test(css));
    const bad = [...css.matchAll(/@keyframes\s+([A-Za-z0-9_-]+)/g)].map((m) => m[1]).filter((n) => !n.startsWith("glth-"));
    ok(`${f}: every keyframe is glth- prefixed`, bad.length === 0, bad.join(", "));
    const vars = [...css.matchAll(/(--[A-Za-z0-9-]+)\s*:\s*var\(\s*\1\s*[,)]/g)].map((m) => m[1]);
    ok(`${f}: no self-referential custom property`, vars.length === 0, vars.join(", "));
    const redeclared = [...css.matchAll(/(^|[;{\s])(--gl-[A-Za-z0-9-]+)\s*:/g)].map((m) => m[2]).filter((v) => v !== "--gl-accent");
    ok(`${f}: redeclares no foundation token`, redeclared.length === 0, [...new Set(redeclared)].join(", "));
    ok(`${f}: the skin is never written on :root`, !/(^|[},\s]):root\b[^{]*\{[^}]*--glth-/.test(css));
    const raw = [...css.matchAll(/(?:transition|animation)[^;]*\b\d+(?:\.\d+)?m?s\b/g)].map((m) => m[0]);
    ok(`${f}: no raw durations`, raw.length === 0, raw.slice(0, 3).join(" | "));
  }
  for (const face of Object.values(C.FACES)) {
    ok("the title face and secondary stay upright", (face.style ?? "normal") === "normal" && face.secondary.style === "normal");
  }
  const ov = stripCss(read("styles/theatre.css"));
  const rule = (sel) => ov.match(new RegExp(`(^|\\n)\\s*\\.${sel}\\s*\\{([^}]*)\\}`))?.[2] ?? "";
  const cover = rule("glth-cover"), overlay = rule("glth-overlay");
  ok("the cover sits under Stage's cast (z-index below 1)", /z-index:\s*calc\(var\(--gl-z-base\)\s*-\s*1\)/.test(cover));
  ok("the overlay sits over Stage's cast", /z-index:\s*calc\(var\(--gl-z-base\)\s*\+\s*1\)/.test(overlay));
  ok("neither takes the pointer", /pointer-events:\s*none/.test(cover) && /pointer-events:\s*none/.test(overlay));
  const O = await imp(`${FEAT}/overlay/title-overlay.mjs`);
  const live = ov.match(new RegExp(`\\.${O.LIVE_CLASS}\\s*\\{([^}]*)\\}`));
  ok("a playing cue raises the overlay over Foundry's UI", !!live && /z-index:\s*calc\(var\(--gl-z-splash\)/.test(live[1]));
  const CV = await imp(`${FEAT}/overlay/cover.mjs`);
  ok("the cover layer's id is styled", CV.COVER_ID === "glth-cover");
  for (const c of ["glth-still", "glth-limbo", "glth-limbo-bank", "glth-limbo-grain", "glth-limbo-line"]) ok(`.${c} is styled`, new RegExp(`\\.${c}\\b[^{]*\\{`).test(ov));
  ok("Limbo is never flat black: its ground reads the Limbo hue", /--glth-limbo-hue/.test(rule("glth-limbo")));
  const voice = rule("glth-limbo-voice");
  ok("Limbo's line sits over Stage's cast, in its own layer", CV.VOICE_ID === "glth-limbo-voice" && /z-index:\s*calc\(var\(--gl-z-base\)\s*\+\s*1\)/.test(voice) && /pointer-events:\s*none/.test(voice));
  const coverSrc = stripComments(read(`${FEAT}/overlay/cover.mjs`));
  ok("the line's layer is placed before the title overlay (the overlay's black covers it)", /n\.after\(v\)/.test(coverSrc));
  ok("the line goes with Limbo when Limbo is revealed off", /which === "limbo" \? this\.\$limbo\?\.line/.test(coverSrc));
  ok("no resting letterbox or card is left in the sheet", !/glth-card\b|--glth-lb\b|glth-inset/.test(ov));
  const legacy = [...new Set([...ov.matchAll(/var\(\s*(--gl-(?!is-|tint-|z-|d-|ease|exit|motion|lift|stagger|thai\b|tech\b)[a-z0-9-]+)/g)].map((m) => m[1]))];
  ok("theatre.css reads no Etched Glass token", legacy.length === 0, legacy.join(", "));
}

console.log(problems ? `\ntheatre-check: ${problems} problem(s), ${passed} assertion(s) passed.` : `\ntheatre-check: 0 problems, ${passed} assertion(s) passed.`);
process.exit(problems ? 1 : 0);
