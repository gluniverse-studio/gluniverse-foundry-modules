#!/usr/bin/env node
/** Checks for the Emotes feature: node tools/emotes-check.mjs */
import { existsSync, readFileSync } from "node:fs";
import * as C from "../scripts/core/emotes.mjs";
import * as M from "../scripts/features/emotes/model.mjs";
import { movingHTML } from "../scripts/features/emotes/draw.mjs";

let n = 0;
const problems = [];
const ok = (c, what) => { n++; if (!c) problems.push(what); };
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const same = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}`);

/* ── the thirty ── */
ok(C.EMOTES.length === 30 && new Set(C.EMOTES).size === 30, "thirty, each once");
ok(new Set(C.EMOTE_ROWS.flat().map((e) => e.code)).size === 30, "each has a key of its own");
const lang = JSON.parse(read("lang/emotes.en.json")), css = read("styles/emotes.css");
for (const s of C.EMOTES) {
  ok(lang.GLEM.name[s], `GLEM.name.${s}`);
  for (const size of [48, 128]) ok(existsSync(new URL(`../assets/emotes/${size}/${s}.webp`, import.meta.url)), `assets/emotes/${size}/${s}.webp`);
  ok(css.includes(`[data-emote="${s}"] { --glem-motion: glem-${s};`) && css.includes(`@keyframes glem-${s} {`), `${s} has its own motion`);
}
ok(existsSync(new URL("../assets/emotes/CREDITS.md", import.meta.url)), "the drawings say whose they are");
same(C.findEmotes("la"), ["laughing"], "by name"); same(C.findEmotes("555"), ["laughing"], "by another word"); ok(C.findEmotes("ไหว้")[0] === "thanks", "in Thai"); same(C.findEmotes(""), [], "nothing for nothing");

/* ── in a line ── */
same(C.emoteRuns("a :joy: b"), [{ text: "a " }, { emote: "joy" }, { text: " b" }], "cut into words and emotes");
same(C.emoteRuns("10:30:45 :nope: a:b"), [{ text: "10:30:45 :nope: a:b" }], "what is no emote stays as typed");
ok(C.loneEmote(" :joy: ") === "joy" && C.loneEmote(":joy: :joy:") === null, "one alone");
const evil = '<img src=x onerror=1> :joy: "&';
ok(C.wordsHTML(evil) === "&lt;img src=x onerror=1&gt; :joy: &quot;&amp;", "off: as typed, escaped");
C.drawEmotes((s) => `"${s}`);
ok(!C.wordsHTML(evil).includes("<img src=x") && C.wordsHTML(evil).includes('data-emote="joy"') && C.wordsHTML(evil).includes('alt="&quot;joy"'), "on: everything but our own emotes is escaped");
ok(!C.wordsHTML(" :joy: ").includes("is-lone") && C.wordsHTML(" :joy: ", true).includes("is-lone"), "large only when it is the whole line");
ok(!movingHTML("joy", 54, { label: '"><b>' }).includes("<b>"), "a name is escaped in a label");
C.drawEmotes(null);

/* ── rules ── */
const recent = M.cleanRecent([{ s: "joy", at: 5 }, { s: "bad" }, { s: "joy", at: 9 }]);
ok(recent.length === 10 && new Set(recent.map((r) => r.s)).size === 10, "ten, each once");
const used = recent.map((r, i) => ({ ...r, at: i === 4 ? 1 : 10 + i }));
same(M.useRecent(used, "tired", 99).map((r) => r.s), used.map((r, i) => (i === 4 ? "tired" : r.s)), "a new one takes the oldest's place, the rest keep theirs");
same(M.useRecent(used, used[2].s, 99).map((r) => r.s), used.map((r) => r.s), "one that is there stays there");

const good = { t: "show", s: "joy", scene: "s1", token: "t1", actor: null };
same(M.cleanMessage({ ...good, more: 1 }), good, "a message keeps only what it should have");
for (const bad of [null, {}, { ...good, s: "x" }, { ...good, token: "<b>" }, { ...good, token: null }, { t: "answer", s: "joy", id: null, scene: null, token: null, actor: null }]) ok(M.cleanMessage(bad) === null, `refused: ${JSON.stringify(bad)}`);

const A = { id: "a", isGM: false }, GM = { id: "g", isGM: true };
ok(M.mayAnswer({ whisper: [], blind: false, authorId: "b" }, A), "a public line");
ok(!M.mayAnswer({ whisper: ["b"], blind: false, authorId: "g" }, A), "not another's whisper");
ok(M.mayAnswer({ whisper: ["a"], blind: false, authorId: "g" }, A) && M.mayAnswer({ whisper: ["g"], blind: false, authorId: "a" }, A), "one's own, either way");
ok(!M.mayAnswer({ whisper: ["g"], blind: true, authorId: "a" }, A) && M.mayAnswer({ whisper: ["g"], blind: true, authorId: "a" }, GM), "a blind roll is the GM's");

const flags = { "gluniverse-foundry-modules": { em: { a: { a: { s: "joy", token: "t" }, b: null, c: { s: "joy" }, d: { s: "no" }, e: { s: "zzz" } } } } };
same(M.grouped(M.answersOf(flags)).map((g) => [g.s, g.by.map((x) => x.user)]), [["joy", ["a", "c"]], ["no", ["d"]]], "answers, in the order they came; one taken back is gone");
same(M.answersOf({}), [], "none");

/* who can't be seen */
ok(M.placeOf({ visible: false, onScreen: false, hero: false, party: false }) === null, "one this viewer can't see shows nothing");
ok(M.placeOf({ visible: false, onScreen: false, hero: false, party: true }) === "foot", "one of the party who isn't there, at the foot");
ok(M.placeOf({ visible: true, onScreen: true, hero: true, party: true }) === "token" && M.placeOf({ visible: true, onScreen: false, hero: true, party: true }) === "hero", "at the token, else at the hero in the HUD");
const run = read("scripts/features/emotes/runtime.mjs");
ok(/const to = isHidden\(w\) \? truthGMIds\(\)/.test(run), "a hidden token's emote is sent to the GMs alone");
ok(!/isHidden/.test(read("scripts/features/emotes/who.mjs").split("export function mayBe")[1]), "a hidden hero's still reaches the GMs");
ok(/picker = await import/.test(read("scripts/features/emotes/index.mjs")), "the picker is there before the first key");
ok(/if \(isHidden\(w\)\) \{[^}]*hiddenAnswer/.test(run) && /if \(isHidden\(\{ scene, token \}\)\) return;/.test(run), "and never written on a line");
ok(/!mayBe\(msg, user\)/.test(run) && /attested \? game\.users\.get\(attested\)/.test(run), "who sent it is the server's word, and they are held to their own people");
ok(/isStreamLogin\(game\.user\) \|\| html\.querySelector/.test(read("scripts/features/emotes/chat.mjs")), "the stream's log has no answers");

/* ── strings and style ── */
const src = ["index", "runtime", "picker", "chat", "who", "at", "suggest"].map((f) => read(`scripts/features/emotes/${f}.mjs`)).join("\n") + read("scripts/features/roleplay-chat/composer.mjs");
const at = (k) => k.split(".").reduce((o, p) => o?.[p], lang);
for (const [, k] of src.matchAll(/"(GLEM\.[A-Za-z.]+)"/g)) ok(at(k), `missing string ${k}`);
const chrome = css.slice(0, css.indexOf("how each moves"));
ok(!/prefers-reduced-motion/.test(css), "no OS motion query");
ok(!/(?:transition|animation)[^;{]*\b\d*\.?\d+m?s\b(?!\s*\*)/.test(chrome.replace(/\* 1ms \*/g, "")), "every duration goes through the motion scale");
for (const [, px] of css.matchAll(/font(?:-size)?:[^;]*?(\d+)px/g)) ok(+px >= 11, `type of ${px}px`);

console.log(problems.map((p) => `✗ ${p}`).join("\n") + `${problems.length ? "\n" : ""}emotes-check: ${problems.length} problems, ${n} assertions passed.`);
process.exit(problems.length ? 1 : 0);
