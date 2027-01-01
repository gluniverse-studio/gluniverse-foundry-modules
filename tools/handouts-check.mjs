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
const world = { now: 1000, players: [A.id, B.id], onScene: (_u, scene) => scene === "scene" };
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

/* ── what is under a bar, by every way out ─────────────────────────────── */
{
  const id = "SSSSSSSSSSSSSSSS";
  const hide = (s) => `||${s}||`;
  for (const handout of [
    { id, name: `Seal of ${hide(BAR)}`, pages: [{ front: { t: "letter" } }] },
    { id, name: "", pages: [{ front: { t: "letter", f: { body: `To ${hide(BAR)}` } } }] },
    { id, name: `${"x".repeat(LIMITS.name - 7)}||${BAR} and more||`, from: `${"x".repeat(LIMITS.from - 7)}||${BAR}||`, plain: `${"x".repeat(LIMITS.plain - 7)}||${BAR}||`, pages: [{ front: { t: "letter", f: { body: `${"x".repeat(LIMITS.body - 7)}||${BAR}||` } } }] },
  ]) {
    const s0 = step(M.emptyState(), { t: "save", handout }, GM).state;
    const given = step(s0, { t: "slip", id, users: [A.id] }, GM), lies = step(s0, { t: "leave", id, scene: "scene", x: 1, y: 1 }, GM).state;
    const hand = step(lies, { t: "pick", key: M.lyingView(lies)[0].key }, A);
    const party = step(s0, { t: "show", id }, GM);
    const ways = [given, hand, party, step(given.state, { t: "pass", id, to: "party" }, A), step(party.state, { t: "pass", id, to: "mine" }, A), step(hand.state, { t: "put", where: "party" }, A), step(hand.state, { t: "let-go", user: A.id }, GM)];
    for (const w of ways) for (const part of [BAR, BAR.slice(0, 3)]) ok(!JSON.stringify(w.news).includes(part) && !seen(w.state, A).includes(part) && !seen(w.state, B).includes(part), "what is under a bar leaves by no way, cut short or not");
  }
}

/* ── picking up, and things in a hand ──────────────────────────────────── */
{
  const far = step(made, { t: "leave", id: ID, scene: "elsewhere", x: 1, y: 1 }, GM).state;
  no(far, { t: "pick", key: M.lyingView(far)[0].key }, A, "picking up from a map they are not on");
  ok(Object.keys(M.lyingView(far)[0]).sort().join() === "key,kind,scene,x,y", "a mark carries a place and a kind, no more");
  const undo = step(picked.state, { t: "show", id: ID }, GM).undo;
  const back = step(step(picked.state, { t: "show", id: ID }, GM).state, { t: "restore", id: ID, was: undo }, GM).state;
  ok(!!back.lying[ID] && !back.party[ID] && !back.held[A.id], "undone while it was in a hand, it lies where it lay");
  const stream = (x) => x.news.some((n) => n.to === "stream" && n.t === "away");
  ok(stream(step(shown.state, { t: "take", id: ID }, GM)) && stream(step(shown.state, { t: "remove", id: ID }, GM)) && stream(step(shown.state, { t: "restore", id: ID, was: shown.undo }, GM)), "taken back, it leaves the stream too");
  ok(!stream(step(slipped.state, { t: "take", id: ID }, GM)), "the stream hears nothing of what was slipped");
}
for (const id of ["__proto__", "constructor", "toString"]) for (const desk of ["party", "own"]) no(slipped.state, { t: "move", desk, id, x: 0, y: 0 }, A, `moving "${id}"`);
no(slipped.state, { t: "aside", id: "constructor", on: true }, A, "putting aside what is no handout");

/* ── two GMs, and a player's own page ──────────────────────────────────── */
{
  const mine = { ...made.handouts[ID], name: "One" };
  const once = step(made, { t: "save", handout: mine }, GM);
  ok(once.rev === made.handouts[ID].rev + 1, "a save says which one it was");
  no(once.state, { t: "save", handout: { ...mine, name: "Two" } }, GM, "saving over what another GM has just saved");
  ok(!JSON.stringify(M.readable(once.state.handouts[ID])).includes('"rev"'), "players don't hear how often it was saved");
  const P = "PPPPPPPPPPPPPPPP";
  ok(M.isKept(page, page.handouts[P]) && !M.isKept(made, made.handouts[ID]), "a page a player keeps is theirs, the GM's own are not");
  const shared = step(page, { t: "pass", id: P, to: "party" }, A).state;
  ok(!M.isKept(shared, shared.handouts[P]), "on the party's Desk it is everybody's");
  no(shared, { t: "unwrite", id: P }, A, "throwing away what others have");
  const lies = step(page, { t: "leave", id: P, scene: "scene", x: 0, y: 0 }, GM).state;
  no(lies, { t: "unwrite", id: P }, A, "throwing away what lies on the map");
  ok(!step(page, { t: "unwrite", id: P }, A).state.handouts[P], "thrown away, it is gone");
  // A GM writes on a player's page, with words under a bar.
  const was = page.handouts[P];
  const edited = step(page, { t: "save", handout: { ...was, pages: [{ front: { ...was.pages[0].front, f: { body: `Seen. ||${BAR}||` } }, back: null }] } }, GM).state;
  ok(edited.handouts[P].by === A.id && !seen(edited, A).includes(BAR), "what a GM blacks out on a player's own page never reaches them");
  no(edited, { t: "write", handout: { ...was } }, A, "writing over what the GM wrote on it");
  ok(!seen(step(edited, { t: "save", handout: { ...edited.handouts[P], name: "Renamed", edited: false } }, GM).state, A).includes(BAR), "nor after the next save");
  const taken = step(page, { t: "take", id: P }, GM).state;
  ok(!M.isKept(taken, taken.handouts[P]), "a page the GM took back is in the GM's library, not lost to everybody");
}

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
