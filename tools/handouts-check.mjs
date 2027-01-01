/**
 * tools/handouts-check.mjs: the Handouts feature's consistency check.
 *
 *   node tools/handouts-check.mjs
 *
 * Zero problems required. Almost everything it covers fails silently:
 *   - a word that was not given reaching a player: in a projection, under a black bar, in the
 *     marks on the map, or in news sent to somebody it is not for;
 *   - a player doing what only the GM may, or to a handout that is not theirs;
 *   - a template with no name, no sample, no look, or art that is not in the folder;
 *   - a runtime-built i18n key with no string;
 *   - the chrome leaking onto :root or the things taking the chrome's colours.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (p) => readFileSync(resolve(ROOT, p), "utf8");
const problems = [];
let passed = 0;
const ok = (cond, msg) => { if (cond) passed++; else problems.push(msg); };

const T = await import("../scripts/features/handouts/templates.mjs");
const M = await import("../scripts/features/handouts/model.mjs");
const D = await import("../scripts/features/handouts/desk-math.mjs");
const { LIMITS, KINDS, SETTINGS } = await import("../scripts/features/handouts/constants.mjs");

/* ── the model is total ────────────────────────────────────────────────── */
for (const junk of [null, 3, "x", [], { pages: "no" }, { pages: [null, 5, { front: { t: "nope", f: { a: 1 } } }] }, { id: 7, name: {}, pages: [{ front: { t: "letter", v: "__proto__", pic: { file: "../../secret.json" } } }] }]) {
  let h;
  try { h = M.cleanHandout(junk); } catch (e) { ok(false, `cleanHandout threw on ${JSON.stringify(junk)}: ${e.message}`); continue; }
  ok(typeof h.id === "string" && h.pages.length >= 1, "a Handout always has an id and a page");
  ok(!JSON.stringify(h).includes(".."), "a picture's file is never a path");
  try { M.cleanState({ handouts: { a: junk }, own: junk, party: junk, lying: junk }); ok(true); } catch (e) { ok(false, `cleanState threw: ${e.message}`); }
}

/* ── who may do what, and who is told ──────────────────────────────────── */
const GM = { id: "GMGMGMGMGMGMGMGM", gm: true }, A = { id: "AAAAAAAAAAAAAAAA", gm: false }, B = { id: "BBBBBBBBBBBBBBBB", gm: false };
const world = { now: 1000, players: [A.id, B.id] };
const ID = "HHHHHHHHHHHHHHHH";
const SECRET = "Quillfeather", BAR = "Ravensgate";
const step = (s, op, who) => { const r = M.apply(s, op, who, world); ok(!r.error, `${op.t} by ${who.gm ? "GM" : "player"}: ${r.error}`); return r; };
const no = (s, op, who, why) => { const before = JSON.stringify(s); const r = M.apply(s, op, who, world); ok(!!r.error, `refused: ${why}`); ok(JSON.stringify(s) === before, `a refused ${op.t} changes nothing`); };
const made = step(M.emptyState(), { t: "save", handout: { id: ID, name: `From ${SECRET}`, plain: `||${BAR}||`, pages: [{ front: { t: "letter", v: "fine", f: { body: `${SECRET} at ||${BAR}||` } } }] } }, GM).state;
const seen = (s, u) => JSON.stringify([M.partyView(s), M.layoutView(s), M.lyingView(s), M.ownView(s, u.id)]);

for (const u of [A, B]) ok(!seen(made, u).includes(SECRET) && !seen(made, u).includes(ID), "nothing of a handout nobody has been given, not even its id");
for (const t of ["save", "remove", "show", "slip", "leave", "take", "restore", "away", "let-go"]) no(made, { t, id: ID, handout: { id: ID }, users: [A.id], scene: "s", x: 1, y: 1, was: { id: ID }, user: B.id }, A, `a player's ${t}`);
no(made, { t: "pass", id: ID, to: "show" }, A, "showing what isn't theirs");
no(made, { t: "read", id: ID, page: 0 }, A, "having read what isn't theirs");
no(made, { t: "write", handout: { id: ID, pages: [{ front: { t: "note" } }] } }, A, "writing over the GM's handout");
no(made, { t: "nonsense" }, GM, "an unknown operation");

const slipped = step(made, { t: "slip", id: ID, users: [A.id, "nobody"] }, GM);
ok(slipped.news.every((n) => Array.isArray(n.to) && n.to.length === 1 && n.to[0] === A.id), "slipping tells that player only, never the stream");
ok(seen(slipped.state, A).includes(SECRET) && !seen(slipped.state, A).includes(BAR), "who has it reads it, without what is under the bar");
ok(!seen(slipped.state, B).includes(SECRET) && !seen(slipped.state, B).includes(ID), "nobody else does");
no(slipped.state, { t: "pass", id: ID, to: A.id }, B, "taking it out of another's hands");
const passed_ = step(slipped.state, { t: "pass", id: ID, to: B.id }, A);
ok(!seen(passed_.state, A).includes(SECRET) && seen(passed_.state, B).includes(SECRET), "passed on, it is the other's");
ok(JSON.stringify(step(slipped.state, { t: "restore", id: ID, was: slipped.undo }, GM).state.own) === "{}", "undo takes it back");

const left = step(made, { t: "leave", id: ID, scene: "scene", x: 5, y: 6 }, GM);
ok(left.news.length === 0, "leaving something on the map tells nobody");
ok(!seen(left.state, A).includes(SECRET) && !seen(left.state, A).includes(ID), "a mark on the map gives away neither its words nor its id");
const key = M.lyingView(left.state)[0].key;
no(left.state, { t: "pick", key }, GM, "the GM picking up their own");
const picked = step(left.state, { t: "pick", key }, A);
no(picked.state, { t: "pick", key }, B, "picking up what is gone");
ok(picked.news.filter((n) => !(Array.isArray(n.to) && n.to[0] === A.id)).every((n) => !n.id && !n.name), "the others hear that somebody picks something up, not what");
ok(!seen(picked.state, B).includes(SECRET), "nor can they read it");
const kept = step(picked.state, { t: "put", where: "own" }, A);
ok(!JSON.stringify(kept.news).includes(SECRET) && !seen(kept.state, B).includes(SECRET), "kept, it stays unnamed");
ok(M.lyingView(step(picked.state, { t: "put", where: "back" }, A).state).length === 1, "put back, it lies there again");

const shown = step(made, { t: "show", id: ID }, GM);
ok(seen(shown.state, B).includes(SECRET) && !seen(shown.state, B).includes(BAR), "shown, all read it, without what is under the bar");
ok(!seen(step(shown.state, { t: "take", id: ID }, GM).state, B).includes(SECRET), "taken back, nobody does");

const page = step(made, { t: "write", handout: { id: "PPPPPPPPPPPPPPPP", by: B.id, name: "x", pages: [{ front: { t: "note", f: { body: "mine" }, pic: { file: "a".repeat(32), w: 1, h: 1 } } }] } }, A).state;
ok(page.handouts.PPPPPPPPPPPPPPPP.by === A.id, "a page's author is who the server says sent it");
ok(!JSON.stringify(page.handouts.PPPPPPPPPPPPPPPP).includes('"file"'), "a player's page can't carry a picture file");
ok(!seen(page, B).includes("mine"), "a page of your own is yours");
const edited = step(shown.state, { t: "save", handout: { ...shown.state.handouts[ID], plain: "new" } }, GM).state;
ok(edited.handouts[ID].ver > shown.state.handouts[ID].ver, "changed after it was given, it is new again");
{ let s = made; for (let i = 0; i <= LIMITS.lying; i++) { const id = `L${String(i).padStart(15, "0")}`; s = step(s, { t: "save", handout: { id, pages: [{ front: { t: "note" } }] } }, GM).state; if (i < LIMITS.lying) s = step(s, { t: "leave", id, scene: "s", x: i, y: 0 }, GM).state; else no(s, { t: "leave", id, scene: "s", x: 0, y: 0 }, GM, "a thirteenth on the map"); } }

/* ── the Desk ──────────────────────────────────────────────────────────── */
for (const n of [0, 1, 8, 60]) {
  const sizes = Array.from({ length: n }, (_, i) => ({ w: 300 + (i % 4) * 90, h: 600 - (i % 3) * 120 }));
  const { s, spots } = D.fitScale(sizes, 1500, 520);
  ok(spots.length === n && s > 0 && spots.every((p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1), `${n} pieces each have a place`);
}

/* ── templates, words, art ─────────────────────────────────────────────── */
const lang = JSON.parse(read("lang/handouts.en.json")).GLHO;
const css = read("styles/handouts-things.css"), chrome = read("styles/handouts.css"), fonts = read("styles/gl-fonts.css");
const at = (path) => path.split(".").reduce((o, k) => o?.[k], lang);
ok(new Set(T.TEMPLATES.map((t) => t.id)).size === T.TEMPLATES.length, "template ids are unique");
for (const f of T.FAMILIES) { ok(lang.family[f], `family.${f}`); ok(T.TEMPLATES.filter((t) => t.family === f).length >= 8, `${f}: at least eight templates`); }
for (const k of KINDS) ok(lang.kind[k], `kind.${k}`);
for (const t of T.TEMPLATES) {
  const L = lang.tpl[t.id];
  ok(L?.name && (t.own || L.hint), `tpl.${t.id}: a name and a hint`);
  ok(KINDS.includes(t.kind), `${t.id}: kind ${t.kind}`);
  ok(css.includes(`.glho-t-${t.id}`), `${t.id}: has a look`);
  for (const v of t.variants) ok(L?.v?.[v], `tpl.${t.id}.v.${v}`);
  for (const [slot, def] of Object.entries(t.slots)) {
    ok(lang.slot[slot], `slot.${slot}`);
    if (def.kind !== "pic") ok(t.own || L.sample?.[slot] !== undefined || L.def?.[slot], `${t.id}: a sample for ${slot}`);
    for (const p of def.kind === "pic" ? [def.fallback, ...Object.values(def.also ?? {})].filter(Boolean) : []) ok(existsSync(resolve(ROOT, `assets/handouts/pics/${p.replace("@", "poster-")}.webp`)), `${t.id}: picture ${p}`);
  }
}
for (const m of T.MARKS) { ok(lang.markName[m], `markName.${m}`); ok(existsSync(resolve(ROOT, `assets/handouts/mark/${m}.webp`)), `mark ${m}`); }
for (const p of [...T.PICTURES, ...T.POSTERS]) { ok(lang.pic[p], `pic.${p}`); }
for (const [f, family] of Object.entries(T.FACES)) { ok(lang.face[f], `face.${f}`); ok(fonts.includes(`"${family}"`), `${family} is declared`); }
for (const m of `${css}${fonts}`.matchAll(/url\("\.\.\/(assets\/handouts\/[^"]+)"\)/g)) ok(existsSync(resolve(ROOT, m[1])), `${m[1]} exists`);
for (const e of ["gone", "gotThere", "notYours", "nobody", "nowhere", "manyLying", "manyPages", "full", "noGM", "unknown", "vault"]) ok(lang.error[e], `error.${e}`);

const dir = resolve(ROOT, "scripts/features/handouts");
const files = [...readdirSync(dir), ...readdirSync(resolve(dir, "ui")).map((f) => `ui/${f}`)].filter((f) => f.endsWith(".mjs"));
for (const f of files) {
  const src = read(`scripts/features/handouts/${f}`);
  for (const m of src.matchAll(/["'`]GLHO\.([A-Za-z0-9.]+)["'`]/g)) ok(at(m[1]) !== undefined, `${f}: GLHO.${m[1]} has a string`);
  ok(!/prefers-reduced-motion/.test(src), `${f}: motion is an in-app setting`);
  // Every message names who it is for: one without recipients goes to every browser.
  for (const m of src.matchAll(/emitSocket\((?!\))[\s\S]*?\);/g)) ok(/recipients/.test(m[0]), `${f}: a socket message without recipients`);
}
ok(!/:root|prefers-reduced-motion/.test(chrome + css), "styles stay on the feature's own roots");
ok(!/--gl-is-|--ho-/.test(css), "a thing never takes the interface's colours");
ok(Object.values(SETTINGS).every((k) => k.startsWith("ho.")), "settings keep the prefix");

if (problems.length) { console.error([...new Set(problems)].map((p) => `✗ ${p}`).join("\n")); console.error(`\nhandouts-check: ${problems.length} problems`); process.exit(1); }
console.log(`handouts-check: 0 problems, ${passed} assertions passed.`);
