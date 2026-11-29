#!/usr/bin/env node
/**
 * tools/pf2e-kits-check.mjs — consistency check for the PF2e HUD's class kits
 * (`scripts/features/pf2e-rail/kits/`).
 *
 *   node tools/pf2e-kits-check.mjs
 *
 * Everything a kit gets wrong renders. A chamber read off PF2e's `remaining`
 * (the ROOM left, not the rounds) draws a loaded rifle as Empty and a fired
 * one as loaded. A `data-kit` verb with no branch in `kitPress` is a press
 * that does nothing. A runtime-built key (`GLRAIL.kit.<id>.label`, a seat's
 * title) prints itself. A form patch that carries the weapon's id or runes
 * makes a new weapon and loses every rule that points at the old one. A beat
 * read off the wrong field plays on every redraw, or never. None of it throws.
 *
 * The readers are driven with fake PF2e characters in the shapes PF2e 8.7
 * prepares, one per kit.
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as KR from "../scripts/features/pf2e-rail/kits/read.mjs";
import * as KV from "../scripts/features/pf2e-rail/kits/view.mjs";
import { KIT_BEATS, KIT_SOUNDS, KIT_STEPS, formChange, kitCues, kitMoments } from "../scripts/features/pf2e-rail/kits/moments.mjs";
import { DRUM, RELOAD, STAGES, drumIndex, drumOffset, drumPose, drumRest } from "../scripts/features/pf2e-rail/kits/breech.mjs";
import { KIT_SNIPER } from "./pf2e-rail-fixtures.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (p) => readFileSync(ROOT + p, "utf8").replace(/\r\n/g, "\n");
const problems = [];
let passed = 0;
const ok = (cond, msg) => { if (cond) passed++; else problems.push(msg); };
const section = async (title, fn) => {
  const before = problems.length;
  try { await fn(); } catch (e) { problems.push(`${title}: threw ${e?.stack ?? e}`); }
  console.log(`${problems.length === before ? "✓" : "✗"} ${title}`);
};
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const lang = JSON.parse(read("lang/pf2e-rail.en.json"));
const seen = new Set();
const t = (k, d) => { seen.add(k); let s = lang[k] ?? `‹${k}›`; if (d) for (const [a, b] of Object.entries(d)) s = s.replaceAll(`{${a}}`, String(b)); return s; };
const loc = (k) => `L:${k}`;
const DIR = "scripts/features/pf2e-rail/kits/";
const src = Object.fromEntries(["read.mjs", "view.mjs", "moments.mjs", "act.mjs", "breech.mjs"].map((f) => [f, read(DIR + f)]));
const host = read("scripts/features/pf2e-rail/host.mjs");

/* ══ fake characters ═══════════════════════════════════════════════════ */

const SUITE = KR.SUITE;
const act = (id, slug, extra = {}) => ({ id, slug, name: extra.name ?? slug, type: "action", system: { actionType: { value: "action" }, actions: { value: 1 }, traits: { value: [] }, ...(extra.system ?? {}) }, flags: extra.flags ?? {}, img: extra.img });
const fx = (id, slug, extra = {}) => ({ id, slug, name: extra.name ?? slug, type: "effect", system: { duration: { unit: "unlimited" }, rules: [], ...(extra.system ?? {}) }, flags: extra.flags ?? {} });
const char = ({ actions = [], feats = [], effects = [], ammo = [], treasure = [], toggles = {}, strikes = [], flags = {}, focus = null, swash = null } = {}) => ({
  type: "character", id: "pc", name: "PC", flags: { ...flags, ...(swash ? { pf2e: { swashbuckler: swash } } : {}) },
  itemTypes: { action: actions, feat: feats, effect: effects, ammo, treasure, equipment: [], weapon: [] },
  synthetics: { toggles }, system: { actions: strikes, resources: focus ? { focus } : {} },
});

/* Aaron: a reload-1 rifle under PF2e's own ammunition. */
const rifle = (loaded, room) => {
  const item = { id: "rifle", name: "Assassin Rifle", type: "weapon", img: "rifle.webp", system: { reload: { value: "1" }, ammo: { capacity: 1 } }, subitems: [] };
  return { type: "strike", ready: true, item, ammunition: { compatible: [{ id: "acc" }, { id: "fire" }], loaded, capacity: 1, remaining: room } };
};
const FIRE_ROUND = { id: "s1", name: "Elemental Ammunition (Moderate, Fire)", img: "fire.webp", quantity: 1, max: 1 };
const aaron = (strike, extra = {}) => char({
  strikes: [strike],
  actions: [act("aim", "aim", { system: { selfEffect: { uuid: "Compendium.x.Item.aim", name: "Aim" } } })],
  ammo: [{ id: "acc", name: "Accelerator Ammunition", img: "acc.webp", quantity: 10, system: {} }, { id: "fire", name: "Elemental Ammunition (Moderate, Fire)", quantity: 0, system: {} }],
  toggles: { "strike-damage": { "one-shot-one-kill": { itemId: "deed", label: "PF2E.Deed.OneShot", checked: false } } },
  ...extra,
});

/* Hangedman: a fencer with Panache and a finisher toggle. */
const hangedman = (lit, armed = false) => char({
  feats: [{ id: "pan", slug: "panache", name: "Panache", type: "feat", system: { traits: { value: [] }, actionType: { value: "passive" } } },
    { id: "cf", slug: "confident-finisher", name: "Confident Finisher", type: "feat", system: { traits: { value: ["finisher"] }, actionType: { value: "action" }, actions: { value: 1 } } }],
  effects: lit ? [fx("p", "effect-panache", { system: { duration: { unit: lit === "brief" ? "rounds" : "unlimited" } } })] : [],
  toggles: { all: { finisher: { itemId: "fin", label: "Finisher", checked: armed, enabled: !!lit, suboptions: [{ value: "confident", label: "Confident", selected: true }] } } },
  swash: { preciseStrike: 3 },
});

/* Reaper: an exemplar with three ikons and the spark on one. */
const reaper = (spark) => char({
  feats: ["barrows-edge", "scar-of-the-survivor", "victors-wreath"].map((s, i) => ({ id: `ik${i}`, slug: s, name: s, img: `${s}.webp`, type: "feat", system: { traits: { value: ["ikon"] } } })),
  actions: [act("shift", "shift-immanence", { system: { frequency: { value: 1, max: 1, per: "round" } } }),
    act("tr0", "drink-of-my-foes", { name: "Drink of my Foes", system: { traits: { value: ["transcendence"] } }, flags: { pf2e: { grantedBy: { id: "ik0" } } } })],
  toggles: { all: { "divine-spark": { itemId: "spark", label: "Divine Spark", checked: true, suboptions: ["barrows-edge", "scar-of-the-survivor", "victors-wreath"].map((v) => ({ value: v, label: v, selected: v === spark })) } } },
});

/* Spectre: a slayer with a quarry and the trophy case. */
const spectre = (marked) => char({
  actions: [act("mq", "mark-quarry", { system: { actionType: { value: "free" } } }), act("ct", "claim-trophy")],
  effects: marked ? [fx("q", "effect-quarry", { system: { rules: [{ key: "TokenMark", slug: "quarry", uuid: "Scene.s.Token.t" }] }, flags: { [SUITE]: { [KR.QUARRY_FLAG]: { name: "Unknown creature", img: "q.webp" } } } })] : [],
  treasure: [{ id: "tr", name: "Trophy: The Whispering Shard", type: "treasure", system: { description: { value: "<p><strong>Traits:</strong> Undead or Aberration</p><p><strong>Damage Type:</strong> Cold or Spirit</p><p><strong>Tradition:</strong> Occult</p>" } } }],
  toggles: { all: { "bloodseeking-blade-specialized-arsenal": { itemId: "bb", label: "Arsenal", checked: true, suboptions: [{ value: "fearsome", label: "PF2E.Rune.Fearsome", selected: true }, { value: "shifting", label: "Shifting", selected: false }] } } },
});

/* Vital: a monk in Tiger Stance, with qi and Battle Medicine. */
const vital = (inStance) => char({
  actions: [act("fl", "flurry-of-blows"), act("ti", "tiger-stance", { name: "Tiger Stance", system: { traits: { value: ["stance"] } } }), act("bm", "battle-medicine")],
  effects: inStance ? [fx("st", "stance-tiger-stance")] : [],
  focus: { value: 2, max: 3 },
  toggles: { damage: { "stunning-blows": { itemId: "sb", label: "Stunning Blows", checked: true } } },
});
const party = [{ id: "a", name: "Aaron", effects: [], itemTypes: { effect: [fx("i", "effect-battle-medicine-immunity")] } }, { id: "h", name: "Hangedman", itemTypes: { effect: [] } }];

/* ══ the readers ═══════════════════════════════════════════════════════ */

await section("the readers are pure", () => {
  for (const f of ["read.mjs", "view.mjs", "moments.mjs", "breech.mjs"]) {
    const code = strip(src[f]);
    for (const g of ["game", "canvas", "ui", "CONFIG", "Hooks", "foundry", "document", "window", "fromUuid"]) ok(!new RegExp(`(?<![.\\w"'\`/-])${g}\\b(?!\\s*:)`).test(code), `kits/${f} reaches ${g}; this check drives it under Node`);
  }
});

await section("the chamber reads rounds, never PF2e's room", () => {
  const full = KR.kitOf(aaron(rifle([FIRE_ROUND], 0)), { loc });
  ok(full?.id === "chamber" && full.tone === "info", `a reload weapon is the chamber (got ${full?.id})`);
  ok(full.remaining === 1 && full.capacity === 1 && full.loaded?.short === "Elemental Fire", `a loaded rifle (room 0) holds one Elemental Fire (got ${JSON.stringify([full.remaining, full.loaded])})`);
  const fired = KR.kitOf(aaron(rifle([{ ...FIRE_ROUND, quantity: 0 }], 1)), { loc });
  ok(fired.remaining === 0 && !fired.loaded, `a fired round stays attached at quantity 0 and the chamber is empty (got ${JSON.stringify([fired.remaining, fired.loaded])})`);
  const empty = KR.kitOf(aaron(rifle([], 1)), { loc });
  ok(empty.remaining === 0 && !empty.loaded, "an empty chamber (room 1) is Empty");
  const two = aaron(rifle([FIRE_ROUND], 0)); const pistol = rifle([], 1); pistol.item = { ...pistol.item, id: "pistol", name: "Dueling Pistol" }; pistol.ready = false; two.system.actions.push(pistol);
  ok(KR.chamberOf(two, "1")?.weapon === "Dueling Pistol" && KR.chamberOf(two)?.weapon === "Assassin Rifle" && KR.chamberOf(two, "7") === null, "a row's Reload opens that weapon's chamber, held or not; the gauge's is the first held one");
  ok(/chamberOf\(actor, host\.kitPanel\?\.strike \?\? null\)/.test(strip(src["act.mjs"])) && /chamberOf\(actor, p\.strike\)/.test(host), "the ammo panel and its presses load the weapon whose Reload was pressed");
  ok(full.reserve.map((r) => r.id).join() === "acc,fire" && full.reserve[0].qty === 10 && full.reserve.find((r) => r.id === "fire").on, "the reserve lists PF2e's compatible rounds, stocked first, and marks the kind in the slot");
  ok(full.aim?.id === "aim" && full.aim.cost === 1 && full.aim.on === false, "Aim is the aim action, at its cost");
  ok(full.deed?.label === "L:PF2E.Deed.OneShot", "a toggle label PF2e hands over as an i18n key is localised");
  ok(KR.ammoShort("Elemental Ammunition (Moderate, Fire)") === "Elemental Fire" && KR.ammoShort("Life Shot (Lesser)") === "Life Shot" && KR.ammoShort("Projectile Ammo") === "Projectile", "ammoShort drops the grade and the word ammunition");
  const a = strip(src["act.mjs"]);
  const load = a.slice(a.indexOf("export async function loadRound("), a.indexOf("export async function setPanache("));
  ok(/room = strike\?\.ammunition\?\.remaining/.test(load) && /room <= 0/.test(load) && !/remaining >= capacity/.test(load), "loadRound empties the chamber when PF2e says there is no room left, not when `remaining` reaches capacity");
  ok(/weapon\.attach\(ammo, \{ quantity: 1, stack: true \}\)/.test(load) && /detach\(\{ skipConfirm: true \}\)/.test(load), "a round is loaded and unloaded through PF2e's own attach/detach");
});

await section("panache, ikons, quarry and monk", () => {
  const off = KR.kitOf(hangedman(false), { loc }), lit = KR.kitOf(hangedman(true, true), { loc }), brief = KR.kitOf(hangedman("brief"), { loc });
  ok(off.id === "panache" && off.on === false && lit.on === true && brief.brief === true && !lit.brief, "Panache is effect-panache; a failed bravado's one-round flame is brief");
  ok(lit.precise === 3 && lit.finisher?.id === "all|finisher|fin" && lit.finisher.list[0].name === "Confident Finisher" && lit.finisher.list[0].armed && !off.finisher.list[0].armed, "the finisher toggle arms its suboption, named after the character's own finisher");
  const r = KR.kitOf(reaper("scar-of-the-survivor"), { loc });
  ok(r.id === "ikons" && r.spark === "scar-of-the-survivor" && r.ikons.length === 3 && r.toggle === "all|divine-spark|spark", "the spark is the divine-spark toggle's selected suboption");
  ok(r.ikons[0].transcend?.id === "tr0" && !r.ikons[1].transcend, "an ikon's transcendence is the action its own feat granted");
  ok(r.shift?.freq?.left === 1 && r.shift.freq.per === "round", "Shift Immanence carries its once-a-round frequency");
  const q0 = KR.kitOf(spectre(false), { loc }), q1 = KR.kitOf(spectre(true), { loc });
  ok(q0.id === "quarry" && !q0.quarry && q1.quarry?.name === "Unknown creature" && q1.quarry.uuid === "Scene.s.Token.t", "the quarry is the TokenMark effect, named as the player was allowed to name it");
  ok(/nameOf\(tk\) \|\| t\("GLRAIL\.skill\.target"\)/.test(src["act.mjs"]) && /catch \{ return ""; \}/.test(host), "a quarry the player may not name is marked as the target, never by its token's name");
  ok(q1.mark.cost === "f" && q1.claim?.id === "ct", "Mark Quarry and Claim Trophy are the slayer's own actions");
  const tro = q1.trophies[0];
  ok(tro.name === "The Whispering Shard" && tro.traits === "Undead or Aberration" && tro.damage === "Cold or Spirit" && tro.tradition === "Occult", `a trophy's facts are read off its description (got ${JSON.stringify(tro)})`);
  ok(q1.blade?.chosen === "fearsome" && q1.blade.choices[0].label === "L:PF2E.Rune.Fearsome" && q1.blade.choices[0].on, "the Bloodseeking Blade's arsenal is the toggle's chosen suboption");
  const m0 = KR.kitOf(vital(false), { loc, party }), m1 = KR.kitOf(vital(true), { loc, party });
  ok(m0.id === "monk" && m0.stance?.name === "Tiger" && !m0.stance.on && m1.stance.on, "the stance is lit by its stance-<slug> effect");
  ok(JSON.stringify(m1.qi) === "[2,3]" && m1.stun?.on && m1.flurry.id === "fl", "qi is the focus pool; Stunning Blows the character's toggle");
  ok(m1.medic?.list.map((p) => `${p.name}:${p.immune}`).join() === "Aaron:true,Hangedman:false", "the medic list marks who is immune to Battle Medicine today");
  ok(KR.kitOf({ ...vital(true), type: "npc" }) === null, "only characters carry a kit");
  const own = KR.kitOf(char({ ...aaronParts(), flags: { [SUITE]: { [KR.TONE_FLAG]: "ember" } } }));
  ok(own.tone === "ember", "a character's own tone (ph.kitTone) wins over the kit's");
  const bad = KR.kitOf(char({ ...aaronParts(), flags: { [SUITE]: { [KR.TONE_FLAG]: "#ff0000" } } }));
  ok(bad.tone === "info", "a tone that is not one of TONES falls back to the kit's");
  ok(KR.KIT_IDS.every((id) => KR.KIT_TONE[id] && KR.TONES.includes(KR.KIT_TONE[id])), "every kit has a tone, and every tone is one of TONES");
});
function aaronParts() { const a = aaron(rifle([FIRE_ROUND], 0)); return { strikes: a.system.actions, actions: a.itemTypes.action, ammo: a.itemTypes.ammo }; }

await section("the seat says one glyph, never a name or a number", () => {
  const seats = [KR.kitOf(aaron(rifle([FIRE_ROUND], 0))), KR.kitOf(hangedman(true)), KR.kitOf(reaper("victors-wreath")), KR.kitOf(spectre(true)), KR.kitOf(vital(true, ))].map(KR.seatKitOf);
  ok(seats.every((s) => s.on), "every lit kit lights its seat");
  ok(seats[0].word === "Elemental Fire" && seats[2].word === "victors-wreath" && seats[4].word === "Tiger", "the seat's word is the round, the ikon, the stance");
  ok(!seats[3].word, "a quarry's seat never names the creature");
  ok(KR.seatKitOf(null) === null && KR.seatKitOf(KR.kitOf(spectre(false))).on === false, "no kit, no seat glyph; no quarry, an unlit one");
});

/* ══ forms ═════════════════════════════════════════════════════════════ */

await section("a weapon's forms change only the form's own fields", () => {
  const scythe = { name: "Black Scythe", img: "s.webp", system: { baseItem: "scythe", group: "polearm", category: "martial", damage: { dice: 1, die: "d10", damageType: "slashing" }, traits: { value: ["deadly-d10", "trip", "magical"] }, range: null, runes: { potency: 1 } } };
  const sword = { name: "Black Greatsword", img: "g.webp", system: { baseItem: "greatsword", group: "sword", category: "martial", damage: { dice: 1, die: "d12", damageType: "slashing" }, traits: { value: ["versatile-p"] }, range: null } };
  const fs = KR.formOfSource(scythe), fg = KR.formOfSource(sword);
  ok(fs.key === "scythe" && fg.key === "greatsword" && !fs.traits.includes("magical"), "a form is keyed by its base item and never carries magical (the runes' trait)");
  const p = KR.formPatch(fg, { traits: ["deadly-d10", "trip", "magical"] });
  ok(p.name === "Black Greatsword" && p["system.baseItem"] === "greatsword" && p["system.damage.die"] === "d12" && p[`flags.${SUITE}.${KR.FORM_FLAG}`] === "greatsword", "the patch puts the weapon in the form and records it");
  ok(JSON.stringify(p["system.traits.value"]) === JSON.stringify(["versatile-p", "magical"]), `the form's traits replace the old form's, keeping magical (got ${p["system.traits.value"]})`);
  ok(!Object.keys(p).some((k) => /_id|runes|rules|usage|bulk|equipped/.test(k)), "the patch never touches the weapon's id, runes, rules, hands or bulk");
  ok(Object.keys(p).every((k) => k === "name" || k === "img" || k.startsWith("flags.") || KR.FORM_FIELDS.includes(k.split(".")[1])), "the patch writes FORM_FIELDS only");
  const w = { id: "w", flags: { [SUITE]: { [KR.FORMS_FLAG]: [fs, fg], [KR.FORM_FLAG]: "greatsword" } } };
  const f = KR.formsOf(w);
  ok(f?.key === "greatsword" && f.list.length === 2 && f.list[1].on && f.list[1].die === "1d12", "formsOf reads the captured table and the form the weapon is in");
  ok(KR.formsOf({ flags: { [SUITE]: { [KR.FORMS_FLAG]: [fs] } } }) === null, "one form is no wheel");
  const copies = KR.formCopies({ itemTypes: { weapon: [
    { id: "w", system: { usage: { value: "held-in-two-hands" }, baseItem: "scythe" } },
    { id: "c1", sort: 2, system: { usage: { value: "held-in-two-hands" }, baseItem: "greatsword" } },
    { id: "c2", sort: 1, system: { usage: { value: "held-in-two-hands" }, baseItem: "maul" } },
    { id: "d", system: { usage: { value: "held-in-one-hand" }, baseItem: "dagger" } },
    { id: "r", system: { usage: { value: "held-in-two-hands" }, baseItem: "longbow", range: 100 } },
    { id: "same", system: { usage: { value: "held-in-two-hands" }, baseItem: "scythe" } },
  ] } }, { id: "w", system: { usage: { value: "held-in-two-hands" }, baseItem: "scythe" } });
  ok(copies.map((c) => c.id).join() === "c2,c1", `the copies are the same-handed melee weapons of another base item, in sheet order (got ${copies.map((c) => c.id)})`);
  const a = strip(src["act.mjs"]);
  ok(/captureForms,/.test(read("scripts/features/pf2e-rail/index.mjs")), "a GM captures forms through the suite api (api.captureForms), never only from the console");
  ok(/archive = game\.user\.isGM/.test(a) && /Folder\.create/.test(a) && /deleteEmbeddedDocuments\("Item", copies/.test(a), "a GM's capture files the copies in a world folder before taking them off the character");
  ok(a.indexOf("Item.createDocuments(copies") < a.indexOf('deleteEmbeddedDocuments("Item", copies'), "the copies are archived before they are deleted");
});

/* ══ the markup ════════════════════════════════════════════════════════ */

const KITS = { chamber: KR.kitOf(aaron(rifle([FIRE_ROUND], 0)), { loc }), panache: KR.kitOf(hangedman(true, true), { loc }), ikons: KR.kitOf(reaper("barrows-edge"), { loc }), quarry: KR.kitOf(spectre(true), { loc }), monk: KR.kitOf(vital(true), { loc, party }) };
const EMPTY = { chamber: KR.kitOf(aaron(rifle([], 1)), { loc }), panache: KR.kitOf(hangedman(false), { loc }), quarry: KR.kitOf(spectre(false), { loc }), monk: KR.kitOf(vital(false), { loc, party }) };

await section("every kit draws, and every press it draws is answered", () => {
  const forms = { weapon: "w", key: "scythe", list: [{ key: "scythe", name: "Black Scythe", die: "1d10", type: "slashing", traits: ["trip"], on: true }, { key: "maul", name: "Black Maul", die: "1d12", type: "bludgeoning", traits: [], on: false }] };
  const marks = [];
  for (const k of [...Object.values(KITS), ...Object.values(EMPTY)]) {
    const bar = KV.KITBAR(k, t);
    ok(bar.includes(`data-kitbar="${k.id}"`) && bar.includes(`data-tone="${k.tone}"`), `${k.id}: the gauge carries its kit and its tone`);
    marks.push(bar, KV.SEATKIT(KR.seatKitOf(k), t));
    for (const panel of ["ammo", "trophies", "medic"]) { const p = KV.KITPANEL(k, panel, t); if (p) marks.push(p.body, p.title, String(p.note ?? "")); }
  }
  ok(KV.KITPANEL(KITS.chamber, "ammo", t) && KV.KITPANEL(KITS.quarry, "trophies", t) && KV.KITPANEL(KITS.monk, "medic", t), "the ammo, trophy and medic panels open on their kits");
  ok(KV.KITPANEL(KITS.panache, "ammo", t) === null, "a panel never opens on another kit");
  const fp = KV.KITPANEL(null, "forms", t, { forms });
  marks.push(fp.body, KV.FORMCELL({ id: "0", form: { key: "scythe", n: 2 } }, t));
  ok(/data-kit="noop"/.test(fp.body) && /data-kit="form:maul"/.test(fp.body), "the wheel's current form is not a press; the others are");
  const html = marks.join("\n");
  ok(!/undefined|NaN|\[object Object\]/.test(html), "the kits print undefined/NaN/[object Object]");
  ok(!/‹GLRAIL/.test(html), `the kits print a missing key: ${(html.match(/‹GLRAIL[^›]*›/g) ?? []).join(", ")}`);
  const kp = strip(src["act.mjs"]);
  const press = kp.slice(kp.indexOf("export async function kitPress("), kp.indexOf("async function flurry("));
  const verbs = new Set([...html.matchAll(/data-kit="([^"]*)"/g)].map((m) => m[1].split(":")[0]));
  for (const v of ["load", "pick", "unload", "aim", "panache", "spark", "use", "form", "mark", "unmark", "stance", "flurry", "tog", "open"]) ok(verbs.has(v), `no fixture draws the "${v}" press`);
  for (const v of verbs) ok(v === "noop" ? /verb === "noop"/.test(press) : press.includes(`v === "${v}"`), `the view draws data-kit="${v}:…", which kitPress never answers`);
  for (const [, v] of press.matchAll(/v === "([a-z]+)"/g)) ok(verbs.has(v), `kitPress answers "${v}", which no kit draws`);
  const opens = new Set([...html.matchAll(/data-kit="open:([a-z]+)/g)].map((m) => m[1]));
  for (const o of opens) ok(o === "forms" || new RegExp(`panel === "${o}"`).test(src["view.mjs"]), `the view opens a "${o}" panel KITPANEL never builds`);
  { const ix = read("scripts/features/pf2e-rail/index.mjs");
    ok(/import \{[^}]*\bSUITE_ID\b[^}]*\} from "..\/..\/core\/const\.mjs"/.test(ix) && /onInit\(\) \{[\s\S]*?game\.keybindings\.register\(SUITE_ID, "ph\.openBreech"/.test(ix) && /onDown: \(\) => !!host\?\.openBreech\(\)/.test(ix),
      "the open-breech key is registered in onInit under the suite id, and falls through when there is no chamber");
    ok(/openBreech\(\) \{/.test(host) && lang["GLRAIL.kit.chamber.keyName"] && lang["GLRAIL.kit.chamber.keyHint"], "the open-breech key has a host handler and its words"); }
  ok(/if \(d\.kit\) return kitPress\(this, d\.kit, b, e\);/.test(host), "the host hands every data-kit press to kitPress");
  ok(/kind === "kit"\) return this\.kitDrawer\(\)/.test(host), "the kit drawer is a host drawer");
  const dry = KV.KITPANEL(KITS.chamber, "ammo", t, { breech: { sel: "fire" } }).body;
  ok(/data-round="fire" data-kit="load:fire" aria-disabled="true"/.test(dry) && /data-kit="load:fire"[^>]*aria-disabled="true"[^>]*>(?!.*data-round)/s.test(dry) && /getAttribute\("aria-disabled"\) === "true"\) return deny\(\)/.test(kp), "an empty stack in the feed way is drawn disabled, on the round and on Load, and kitPress refuses a disabled press");
});

/* ══ the moments ═══════════════════════════════════════════════════════ */

await section("a beat plays once, for the change that caused it", () => {
  const c = (loaded, aim = false, spent = false) => ({ ...KITS.chamber, ...(loaded ? {} : { loaded: undefined }), ...(spent ? { spent: true } : {}), remaining: loaded ? 1 : 0, aim: { ...KITS.chamber.aim, on: aim } });
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  ok(eq(kitMoments(c(false), c(true)), ["load"]) && eq(kitMoments(c(true), c(false, false, true)), ["fire"]) && eq(kitMoments(c(true), c(true)), []), "the chamber loads and fires once");
  ok(eq(kitMoments(c(true), c(false)), ["unload"]), "a round that left the chamber unspent was taken out, not fired: no casing, no shot");
  ok(eq(kitMoments(c(true), { ...c(true), loaded: { ...KITS.chamber.loaded, name: "Accelerator Ammunition" } }), ["load"]), "another kind of round in a chamber that stayed full is a load");
  ok(eq(kitMoments(c(false, false, true), c(true)), ["load"]), "a load over a spent casing is a load");
  ok(eq(kitMoments(c(true), c(true, true)), ["aim"]), "Aim draws the lens in");
  ok(eq(kitMoments(EMPTY.panache, KITS.panache), ["ignite"]) && eq(kitMoments(KITS.panache, EMPTY.panache), ["spend"]), "Panache ignites and is spent");
  ok(eq(kitMoments(KR.kitOf(reaper("victors-wreath")), KITS.ikons), ["spark"]) && eq(kitMoments(KITS.ikons, KITS.ikons), []), "the spark travels only when it moves");
  ok(eq(kitMoments(EMPTY.quarry, KITS.quarry), ["mark"]) && eq(kitMoments(KITS.quarry, EMPTY.quarry), []), "marking plays; letting go does not");
  ok(eq(kitMoments(EMPTY.monk, KITS.monk), ["stance"]), "a stance strikes its sigil");
  ok(eq(kitMoments(KITS.chamber, KITS.panache), []) && eq(kitMoments(null, KITS.chamber), []), "a different kit (another character) plays nothing");
  const rail = (key) => ({ strikes: { list: [{ id: "0", form: { key, n: 8 } }] } });
  ok(eq(kitMoments(null, null, formChange(rail("scythe"), rail("maul"))), ["morph"]) && eq(formChange(rail("scythe"), rail("scythe")), {}), "a form change turns the wheel, once");
  for (const b of [...KIT_BEATS, ...KIT_STEPS]) {
    ok(existsSync(ROOT + KIT_SOUNDS[b]) && readFileSync(ROOT + KIT_SOUNDS[b]).subarray(0, 4).toString() === "RIFF", `the ${b} sound ${KIT_SOUNDS[b]} is missing or not a WAV`);
  }
  for (const b of KIT_BEATS) for (const long of [false, true]) for (const [id, at] of kitCues(b, { long })) ok(KIT_SOUNDS[id] && at >= 0, `the ${b} beat cues "${id}", which has no sound`);
  ok(eq(kitCues("load", { long: true }), [["load", RELOAD.lock], ["settle", RELOAD.land]]) && eq(kitCues("load"), [["load", 0]]) && eq(kitCues("fire"), [["fire", 0]]), "the reload's sounds are timed from kits/breech.mjs, the table the motion reads; a shot is one quiet sound on the gauge");
  ok(/kitCues\(beat, \{ long, kind \}\)/.test(read("scripts/features/pf2e-rail/moments.mjs")) && /setTimeout\(\(\) => sound\?\.\(id\), wait \+ at \* ms\)/.test(read("scripts/features/pf2e-rail/moments.mjs")), "a beat's steps sound on timers (a background tab starves frames), after whatever the feed still had to run");
  ok(/sound: playKitSound/.test(host), "the host plays the kits' sounds through playKitSound");
  const css = read("styles/pf2e-rail.css");
  for (const b of KIT_BEATS) ok(css.includes(`.is-${b}`), `no rule plays the ${b} beat (.is-${b})`);
});

/* ══ the breech ════════════════════════════════════════════════════════ */

await section("the breech: one drum, one feed way, and nothing seated that PF2e has not seated", async () => {
  /* the drum */
  const p0 = drumPose(2, 2, 6), p1 = drumPose(3, 2, 6), far = drumPose(5, 2, 6);
  ok(/translate3d\(0, 0\.0px, 0\) scale\(1\.000, 1\.000\)/.test(p0.transform) && p0.opacity === 1, `the round in the feed way stands square and whole (got ${p0.transform})`);
  ok(p1.opacity < 1 && p1.opacity > 0.4 && p1.d === 1 && far.opacity === 0 && Math.abs(far.d * DRUM.step) >= 90, "a neighbour is turned away and dimmer; one past the drum's edge is not drawn");
  ok(drumOffset(0, 5, 6) === 1 && drumOffset(5, 0, 6) === -1 && drumOffset(0, 3, 4) === -3, "a drum of five or more is a ring (the shortest way round); fewer are a strip");
  ok(drumIndex(7, 6) === 1 && drumIndex(-1, 6) === 5 && drumIndex(9, 3) === 2 && drumRest(-2, 3) === 0 && drumRest(7, 6) === 7, "a ring rests on any place; a strip stops at its ends");
  for (const pose of [p0, p1, far]) ok(/^translate3d\([^)]*\) scale\([^)]*\)$/.test(pose.transform), "a pose is a transform (and an opacity), nothing that lays out");
  /* the markup */
  const k = KR.kitOf(KIT_SNIPER().actor, { loc });
  const panel = KV.KITPANEL(k, "ammo", t, { breech: { sel: "ooze" } });
  const loads = [...panel.body.matchAll(/data-round="([^"]+)" data-kit="load:/g)].map((m) => m[1]);
  const picks = [...panel.body.matchAll(/data-round="([^"]+)" data-kit="pick:/g)].map((m) => m[1]);
  ok(panel.bare === true && /data-breech/.test(panel.body), "the chamber's panel is the breech: an object over the gauge (bare), not a window");
  ok(loads.join() === "ooze" && picks.length === k.reserve.length - 1 && /data-sel="ooze"/.test(panel.body) && /data-loadpress[^>]*data-kit="load:ooze"|data-kit="load:ooze"[^>]*data-loadpress/.test(panel.body.replace(/class="[^"]*"/g, "")), `one round is in the feed way and it is the one a press loads; every other round is brought round (load: ${loads}, pick: ${picks.length})`);
  for (const r of k.reserve) ok(panel.body.includes(`data-round="${r.id}"`) && panel.body.includes(`data-for="${r.id}"`) && panel.body.includes(`×${r.qty}`), `the drum carries ${r.short} with its count, and its readout`);
  ok(KV.breechSel(k) === "fire" && KV.breechSel({ ...k, reserve: k.reserve.map((r) => ({ ...r, on: false })) }) === k.reserve.find((r) => r.qty > 0).id && KV.breechSel(k, "acc") === "acc", "the breech opens on the round asked for, else the kind in the chamber, else the first stocked");
  const fed = KV.KITPANEL(k, "ammo", t, { breech: { sel: "acc", stage: "feed", fed: 120.4 } }).body;
  ok(/data-stage="feed"/.test(fed) && /is-fed/.test(fed) && /--gph-bfed:-120ms/.test(fed) && !/is-fed/.test(panel.body), "a redraw mid-feed draws the stage and how long ago the round was presented, so the travel carries on");
  ok(!/is-rising/.test(panel.body) && /is-rising/.test(KV.KITPANEL(k, "ammo", t, { breech: { fresh: true } }).body), "the breech rises once, on the draw that opened it");
  /* reload only, chamber only (the owner's scope, ADR 0013): no shot is staged and no gun is drawn */
  {
    const cssAll = read("styles/pf2e-rail.css"), viewSrc = read("scripts/features/pf2e-rail/kits/view.mjs");
    ok(!/data-kitshot|gph-kshot/.test(KV.KITBAR(k, t) + cssAll + viewSrc + read("scripts/features/pf2e-rail/drive.mjs")), "no action stands up on a shot: the gauge has no shot overlay");
    for (const gone of ["gph-bbore", "gph-bmuzzle", "gph-brail", "gph-bcasing"]) ok(!cssAll.includes(gone) && !viewSrc.includes(gone), `the breech draws no barrel, muzzle, raceway or spent case (${gone})`);
    ok(!existsSync(ROOT + "assets/pf2e-rail/kits/casing.wav") && !KIT_SOUNDS.casing, "no casing sound ships");
    ok(/\.gph-kit\.is-fire \{ animation: gph-krecoil[^}]*\}\s*@keyframes gph-krecoil \{ 0% \{ translate: -3px 0; \}/.test(cssAll) && ![...cssAll.matchAll(/\.gph-(?:breech|drawer)[^{]*\.is-fire[^{]*\{/g)].length, "a shot is the gauge's shipped 3px nudge and nothing on the breech");
  }
  /* the object is the interface: no title bar, no footer slab; the seated round is the press that draws it out */
  const emptyBody = KV.KITPANEL(KR.kitOf(KIT_SNIPER(() => null, { loaded: "none" }).actor, { loc }), "ammo", t).body;
  ok(!/gph-bhead|gph-bfoot|<header|<footer/.test(panel.body) && panel.body.includes(`class="gph-bstamp">${k.weapon}<`), "the breech has no title bar and no footer; the weapon's name is stamped on its receiver");
  ok(/<button type="button" class="gph-bseat" data-kit="unload"/.test(panel.body) && !/data-kit="unload"/.test(emptyBody), "the round in the chamber is the press that unloads it, and an empty chamber offers none");
  ok(/class="gph-bsaid[^"]*" data-refused="[^"]+"/.test(panel.body) && /\.gph-breech\.is-refused \.gph-bsaid::after \{ display: inline/.test(read("styles/pf2e-rail.css")) && /restart\(panel, "is-refused"/.test(read("scripts/features/pf2e-rail/drive.mjs")), "a refused load is said on the chamber");
  ok([...panel.body.matchAll(/class="gph-bround[^"]*" role="option" tabindex="-1"/g)].length === k.reserve.length, "the drum is one stop for the keys: no round takes Tab");
  /* the mix */
  const { KIT_LEVELS } = await import("../scripts/features/pf2e-rail/kits/moments.mjs");
  for (const id of Object.keys(KIT_LEVELS)) ok(KIT_SOUNDS[id], `KIT_LEVELS levels "${id}", which has no sound`);
  ok(Object.entries(KIT_LEVELS).every(([id, v]) => id === "load" || v < KIT_LEVELS.load) && Object.entries(KIT_LEVELS).every(([id, v]) => id === "detent" || v > KIT_LEVELS.detent) && !("fire" in KIT_LEVELS), "the lock is the loudest thing a reload does and one place of the drum the quietest; the shot is not in the mix");
  ok(/\.gph:has\(\.gph-breech\[data-stage\]\) \.gph-kslot > \* \{ opacity: 0/.test(read("styles/pf2e-rail.css")), "while a load stands on the breech the gauge's slot is silent: it takes the round's name when the breech lands");
  ok(RELOAD.lock < RELOAD.sink && RELOAD.sink < RELOAD.land && RELOAD.land <= 1, "the reload's steps are in order and done within one length");
  /* a pushed round stops where a fed one stops: drive.mjs reads the skin's own measures */
  ok(/px\("--gph-bfeed", \d+\)/.test(read("scripts/features/pf2e-rail/drive.mjs")) && /px\("--gph-bgap", \d+\)/.test(read("scripts/features/pf2e-rail/drive.mjs")) && /--gph-bfeed: \d+px; --gph-bhome: \d+px; --gph-bgap: \d+px/.test(read("styles/pf2e-rail.css")), "the push's travel and the bolt's run behind it are the skin's --gph-bfeed and --gph-bgap");
  { const m = /--gph-bfeed: (\d+)px; --gph-bhome: (\d+)px/.exec(read("styles/pf2e-rail.css")); ok(m && +m[2] === 2 * +m[1], "the chamber's mouth is half way home (the feed stage presents the round there)"); }
  ok(/\.gph-drawer\.is-bare \{[^}]*background: none; box-shadow: none; clip-path: none/.test(read("styles/pf2e-rail.css")), "the breech is an object with no plate under it");
  /* form, not material: the rail's inks in hard bands; the feel comes from motion and sound (the owner, 2026-11-30) */
  {
    const cssAll = read("styles/pf2e-rail.css");
    const breechCss = cssAll.slice(cssAll.indexOf("/* ── the breech ──"), cssAll.indexOf("/* under the action:"));
    ok(!existsSync(ROOT + "scripts/features/pf2e-rail/kits/steel.mjs") && !/data-steel|\.gph-steel\b/.test(cssAll + read("scripts/features/pf2e-rail/host.mjs")), "no lit WebGL skin: the breech is the stylesheet's, in the rail's inks");
    ok(!/radial-gradient\(circle/.test(breechCss), "no machined details (screws) on the breech");
    for (const [g] of breechCss.matchAll(/linear-gradient\(to (?:bottom|right),[^;]*?\)(?=;| \}|,\s*var|$)/gm)) ok(!/, (?:var|color-mix)\([^,]*?\) \d+%?(?=,)(?! )/.test(g.replace(/color-mix\([^)]*\)\)/g, "C")) || /\d+(?:px|%) \d+(?:px|%)/.test(g), `the breech is shaded in hard bands, never a ramp: ${g.slice(0, 80)}`);
    /* the push peaks on the lock */
    const push = /@keyframes gph-bpush \{[\s\S]*?\n\s*(\d+)% \{ transform: scale/.exec(cssAll);
    ok(push && +push[1] === Math.round(RELOAD.lock * 100), `the push peaks at the lock (${push?.[1]}% against RELOAD.lock ${RELOAD.lock})`);
  }
  const FL = await import("../scripts/features/pf2e-rail/kits/flame.mjs"), FL0 = FL;
  const { SHED_ORDER: SHED_ORDER0 } = await import("../scripts/features/pf2e-rail/const.mjs");
  /* the skin agrees with the table */
  const css = read("styles/pf2e-rail.css"), drv = read("scripts/features/pf2e-rail/drive.mjs");
  ok(new RegExp(`var\\(--gph-klock, ${RELOAD.lock}\\)`).test(css) && !/var\(--gph-klock, (?!0\.42\))/.test(css.replaceAll(String(RELOAD.lock), "0.42")), "the stylesheet's fallback for the lock is RELOAD.lock");
  ok(/setProperty\("--gph-klock", String\(RELOAD\.lock\)\)/.test(drv), "drive.mjs writes the lock from the table");
  ok(new RegExp(`gph-bsink calc\\(var\\(--gl-d-slow\\) \\* ${(RELOAD.land - RELOAD.sink).toFixed(2)}\\)`).test(css) && RELOAD.length === "--gl-d-slow", "the breech sinks over land − sink of the reload's length");
  for (const s of STAGES) ok(css.includes(`[data-stage="${s}"]`), `the ${s} stage has no pose in the skin`);
  ok(/\.gph-breech\[data-stage="feed"\] \.gph-bseat \.gph-bshell \{[^}]*opacity: 0/.test(css) && /@keyframes gph-bhome \{ 0% \{ opacity: 0/.test(css), "while a round is only presented, nothing is drawn seated: the chamber's round is hidden until the load beat brings it in");
  const breechCss = css.slice(css.indexOf("/* ── the breech ──"), css.indexOf(".gph-kit.is-aim"));
  const frames = [...breechCss.matchAll(/@keyframes (gph-[a-z]+) \{((?:[^{}]*\{[^}]*\})*)\s*\}/g)];
  ok(frames.length > 8 && !/transition:[^;]*\b(width|height|left|top|margin|padding)\b/.test(breechCss), "the breech's transitions move transforms and opacity only");
  for (const [, name, body] of frames) for (const [, prop] of body.matchAll(/([a-z-]+)\s*:/g)) ok(["transform", "opacity", "animation-timing-function", "translate", "scale", "rotate"].includes(prop), `@keyframes ${name} animates ${prop}; the breech moves by transform and opacity`);
  ok(!/\b\d+m?s\b(?![^;]*\*)/.test(breechCss.replace(/\/\*[\s\S]*?\*\//g, "").replace(/var\(--gph-(bfed|kwait), -?\d+m?s\)/g, "")), "a raw duration in the breech's rules (every length is a --gl-d-* token)");
  ok(/if \(panel\._gphWait == null\)/.test(drv) && /wait \+ ms \* RELOAD\.sink/.test(src["act.mjs"]), "the seat waits for what is left of the feed, and the breech's return is timed after it");
  ok(/addEventListener\("wheel"[\s\S]{0,120}preventDefault\(\); e\.stopPropagation\(\)/.test(drv), "the wheel over the breech turns the drum and never reaches the canvas");
  /* the press, driven: PF2e answers, refuses, is asked twice */
  const A = await import("../scripts/features/pf2e-rail/kits/act.mjs");
  const quiet = { settings: { get: () => 0 } };
  globalThis.game = { ...quiet, combat: null, i18n: { localize: (x) => x, format: (x) => x } };
  const stand = (opts = {}) => {
    const sn = KIT_SNIPER(() => null, { loaded: "none", ...opts }), log = [];
    const host = { subj: { actor: sn.actor }, root: null, kitPanel: { panel: "ammo", strike: null }, kitBusy: false, lastRound: new Map(), spent: [], denied: 0, closed: 0,
      get model() { return { kit: KR.kitOf(sn.actor) }; }, get breechOpen() { return this.kitPanel; },
      deny() { this.denied++; }, spendCtx: () => ({}), spend(cost) { this.spent.push(cost); }, closeKit() { this.closed++; }, openKit() {} };
    return { sn, host, log, btn: { getAttribute: () => null } };
  };
  {
    const { sn, host, btn } = stand({ lag: 5 });
    const going = A.kitPress(host, "load:acc", btn, {});
    ok(host.kitPanel.stage === "feed" && host.kitBusy && !KR.kitOf(sn.actor).loaded, "a press presents the round (the feed stage) before PF2e has answered, and seats nothing");
    await A.kitPress(host, "load:ooze", btn, {});
    await going;
    const after = KR.kitOf(sn.actor);
    ok(after.loaded?.short === "Accelerator" && after.reserve.find((r) => r.id === "acc").qty === 9 && after.reserve.find((r) => r.id === "ooze").qty === 4, "a second press mid-load is refused: one round is loaded, and it is the first one asked for");
    ok(host.kitPanel.stage === "seat" && host.lastRound.get("pc") === "acc" && host.spent.join() === "1" && !host.kitBusy, "PF2e's answer to the press seats that round (the seat stage), remembers it and spends the Reload");
    await A.kitPress(host, "load:ooze", btn, {});
    ok(KR.kitOf(sn.actor).loaded?.short === "Accelerator" && host.spent.join() === "1", "a press while the round is still going home is ignored");
  }
  {
    const { sn, host, btn } = stand({ fail: true });
    const say = console.warn; console.warn = () => {};
    try { await A.kitPress(host, "load:acc", btn, {}); } finally { console.warn = say; }
    const after = KR.kitOf(sn.actor);
    ok(!after.loaded && after.reserve.find((r) => r.id === "acc").qty === 10 && host.kitPanel.stage === null && host.denied === 1 && !host.spent.length && !host.kitBusy, `a load PF2e refuses backs out: no stage, no round, no action spent, the press denied (stage ${host.kitPanel.stage}, denied ${host.denied})`);
  }
  {
    const { sn, host, btn } = stand();
    await A.kitPress(host, "load:paint", btn, {});
    ok(!KR.kitOf(sn.actor).loaded && host.kitPanel.stage === null && host.denied === 1, "an empty stack loads nothing and backs out");
    await A.kitPress(host, "load:fire", btn, {});
    host.kitPanel.stage = null;
    const was = KR.kitOf(sn.actor);
    sn.fire();
    const shot = KR.kitOf(sn.actor);
    ok(shot.spent && !shot.loaded && JSON.stringify(kitMoments(was, shot)) === '["fire"]', "PF2e spends the round and leaves it attached at 0: the chamber reads empty and spent, and that is a shot");
    await A.kitPress(host, "load:ooze", btn, {});
    host.kitPanel.stage = null;
    const again = KR.kitOf(sn.actor);
    ok(again.loaded?.short === "Ooze" && !again.spent && JSON.stringify(kitMoments(shot, again)) === '["load"]', "another kind loads over the spent case");
    await A.kitPress(host, "unload", btn, {});
    const out = KR.kitOf(sn.actor);
    ok(!out.loaded && !out.spent && out.reserve.find((r) => r.id === "ooze").qty === 4 && JSON.stringify(kitMoments(again, out)) === '["unload"]', "Unload puts the round back in the pack, and plays no shot");
  }
  const a = strip(src["act.mjs"]);
  ok(/playKitSound\("load"\);\s*D\.breechHand\(host\.root\);\s*const r = D\.kitBeat\(host\.root, "load"\);/.test(a), "the seat takes the presented round before the bolt drives it home (the rail's redraw is held while a load is in flight)");
  ok(/const p = host\.breechOpen;\s*if \(host\.kitBusy \|\| p\?\.stage\) return null;/.test(a) && /const here = !!p && host\.breechOpen === p;/.test(a) && /if \(here\) seatBreech\(host, p\);/.test(a) && /if \(!ok\) \{ if \(here\) \{ breechStage\(host, null\); D\.breechRefused\(host\.root\); \}/.test(a), "the answer belongs to the panel that asked: it seats or backs out only that breech, and a second press waits for the first to land");
  ok(/took === false \|\| !loadedOf\(now\)\.some/.test(a) && /catch \(e\) \{ warn\("PF2e HUD \| reload line"/.test(a), "seated is what the weapon holds after PF2e's attach, and the chat line failing cannot unseat it");
  ok(/if \(this\.breechBusy && mo\.kit\?\.length\) mo\.kit = mo\.kit\.filter/.test(host) && !/breechSeated/.test(host), "a diff never seats the breech (it cannot say whose round it was): only PF2e's answer to the press does");
  ok(/\} else if \(this\.breechBusy\) \{[\s\S]{0,200}this\.held = true;/.test(host) && /if \(!stage\) host\.flushHeld\?\.\(\);/.test(a), "a redraw is held while a round is in flight (its stack may be deleted under it) and drawn once it lands or backs out");
  ok(/this\.model\?\.folded/.test(host.slice(host.indexOf("openBreech() {"), host.indexOf("openBreech() {") + 400)), "the open-breech key falls through while the rail is folded");
  ok(/panel\?\.dataset\.stage === "feed"/.test(drv), "a load that finds no breech presenting plays the gauge's short form (the sheet, a macro, another client)");
});

/* ══ Panache's instrument ═════════════════════════════════════════════ */

await section("Panache is the gauge's readout at rest and a hero beat when PF2e answers: one table, never another's", async () => {
  const P = await import("../scripts/features/pf2e-rail/kits/panache.mjs");
  const { PANACHE_BEATS: PB, PANACHE_KINDS, HERO_KINDS, panacheCues, flameFrame, panacheKind, spendCause } = P;
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  /* one table: every step in order, done within one --gl-d-* length */
  for (const k of PANACHE_KINDS) {
    const b = PB[k], steps = ["strike", "stoke", "flare", "catch", "slash", "stamp", "push", "snuff", "collapse", "land"].filter((s) => s in b).map((s) => b[s]);
    ok(steps.every((v, i) => i === 0 || v > steps[i - 1]) && b.land <= 1 && /^--gl-d-/.test(b.length), `the ${k} moment's steps are in order, within one --gl-d-* length`);
    if (HERO_KINDS.includes(k)) ok(b.fallback >= 400 && b.fallback <= 920, `the ${k} moment is a hero beat, 400 to 920 ms (RULES 11)`);
    else ok(b.fallback <= 620, `the ${k} moment stays on the gauge, brief (the rail's motion)`);
  }
  /* no prop: nothing rises off the gauge */
  const viewSrc = read("scripts/features/pf2e-rail/kits/view.mjs"), css = read("styles/pf2e-rail.css"), flSrc = read("scripts/features/pf2e-rail/kits/flame.mjs");
  ok(!/gph-burner|gph-hb|BURNER|kits\/burner/.test(viewSrc + css + flSrc + host + read("scripts/features/pf2e-rail/moments.mjs")) && !existsSync(ROOT + "scripts/features/pf2e-rail/kits/burner.mjs"), "no burner: Panache is the gauge's own parts (the owner, 2026-11-30)");
  const lit = KV.KITBAR(KITS.panache, t), brief = KV.KITBAR(KR.kitOf(hangedman("brief"), { loc }), t), out = KV.KITBAR(EMPTY.panache, t);
  ok(/class="gph-kfill"/.test(lit) && /class="gph-kroll"><span>\+3<\/span>/.test(lit) && !/gph-kbrief/.test(lit) && !/gph-kbrief/.test(out), "the press carries its tone slab and Precise Strike its rolling numeral");
  ok(/is-flame is-brief/.test(brief) && /class="gph-kbrief">1</.test(brief), "a brief Panache is a stub with its turn stamped on it, apart from a full one at rest");
  ok(/\.gph-kfill \{[^}]*skewX\(-25deg\)/.test(css), "the slab is cut on the 115° line");
  /* the kinds and the cause */
  ok(panacheKind("ignite", { brief: true }) === "brief" && panacheKind("ignite", {}) === "full" && panacheKind("stoke", {}) === "stoke", "a failed bravado catches low; a success catches full; a brief flame made full stokes");
  ok(panacheKind("spend", {}, "release") === "release" && panacheKind("spend", {}, "lost") === "lost" && panacheKind("spend", {}, "x") === "gutter" && panacheKind("load", {}) === null, "a spend is a release, a loss or a gutter, nothing else");
  ok(eq(kitMoments({ ...KITS.panache, brief: true }, { ...KITS.panache }), ["stoke"]) && eq(kitMoments(KITS.panache, KITS.panache), []), "a brief flame made full is a stoke, once");
  const now = 1e6, msg = (context, actor = "pc", at = now - 500) => ({ timestamp: at, speaker: { actor }, flags: { pf2e: { context } } });
  const dmg = { type: "damage-roll", domains: ["strike-damage"], options: ["finisher"] }, miss = { type: "attack-roll", outcome: "failure", options: ["item:trait:finisher"] };
  ok(spendCause([msg(dmg)], "pc", { now }) === "release" && spendCause([msg(miss)], "pc", { now }) === "lost", "a finisher's damage is a release, its miss a loss (read from its own chat message)");
  ok(spendCause([], "pc", { now }) === "gutter" && spendCause([msg(dmg, "npc")], "pc", { now }) === "gutter" && spendCause([msg(dmg, "pc", now - 60000)], "pc", { now }) === "gutter", "no finisher of this character's, just now: the flame guttered");
  ok(spendCause([msg({ type: "saving-throw", outcome: "failure", options: ["finisher"] })], "pc", { now }) === "gutter", "the finisher toggle rides every roll while armed: only a Strike's attack or damage is the finisher");
  /* the frame the shader is handed */
  const F = flameFrame;
  ok(F("full", 0).lit === 0 && F("full", 1).lit === 1 && F("brief", 1).lit < 1 && F("brief", 1).tall === 0, "the full flame stands up; the brief one stays low");
  ok(F("full", 0.1).sweep > 0 && F("full", 0.9).sweep === -1 && F("release", 0.5).sweep === -1, "the strike's hairline runs only before the catch");
  ok(F("release", 0.14).flare > 0.9 && F("lost", 0.05).flare === 0 && F("release", 1).cut === 1 && F("release", 1).smoke > 0 && F("release", 0.05).smoke === 0, "a landed finisher jets; a miss does not; the cut takes the flame and the smoke comes after");
  ok(F("stoke", 0).tall === 0 && F("stoke", 1).tall === 1, "a stoke grows the flame from low to full");
  /* the sounds come from the same rows */
  for (const k of PANACHE_KINDS) for (const [id, at] of panacheCues(k)) ok(KIT_SOUNDS[id] && at >= 0 && at <= 1, `the ${k} moment cues "${id}", which has no sound`);
  ok(eq(kitCues("ignite", { long: true, kind: "full" }), [["strike", 0], ["catch", PB.full.catch], ["panache-stamp", PB.full.stamp]]) && eq(kitCues("spend", { long: true, kind: "release" }), [["flare", 0], ["finisher", PB.release.slash], ["snuff", PB.release.snuff]]), "the sounds are timed from kits/panache.mjs, the table the motion reads");
  ok(eq(kitCues("ignite", { kind: "brief" }), [["catch-low", 0]]) && eq(kitCues("spend", { kind: "lost" }), [["snuff", 0]]) && eq(kitCues("spend", { kind: "gutter" }), [["spend", 0]]), "the gauge's short form still says which flame it was");
  ok(existsSync(ROOT + "tools/fixtures/pf2e-kit-sounds/snuff.json") && !/sword|swing/.test(read("tools/fixtures/pf2e-kit-sounds/gutter.json")), "the spend is a flame going out, not a sword swish (the recipes ship)");
  const FL = await import("../scripts/features/pf2e-rail/kits/flame.mjs"), FL0 = FL;
  const { SHED_ORDER: SHED_ORDER0 } = await import("../scripts/features/pf2e-rail/const.mjs");
  /* the skin agrees with the table */
  const pc = css.slice(css.indexOf("/* ── Panache's instrument ──"), css.indexOf("/* the gauge's short form for a stoke"));
  for (const k of PANACHE_KINDS) ok(pc.includes(`[data-pan="${k}"]`), `the ${k} moment has no pose on the gauge`);
  for (const k of PANACHE_KINDS) for (const s of Object.keys(PB[k]).filter((x) => !["length", "fallback", "land"].includes(x))) ok(pc.includes(`var(--gph-p${s})`), `the gauge never reads the ${s} step (--gph-p${s})`);
  ok(!/\b\d+m?s\b/.test(pc.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--gph-plen, \d+ms/g, "")) && !/gph-void|violet/.test(pc), "no raw duration and no violet in Panache's instrument");
  for (const [, name, body] of pc.matchAll(/@keyframes (gph-p[a-z]+) \{((?:[^{}]*\{[^}]*\})*)\s*\}/g)) for (const [, prop] of body.matchAll(/([a-z-]+)\s*:/g)) ok(["transform", "opacity", "color", "box-shadow"].includes(prop), `@keyframes ${name} animates ${prop}`);
  ok(/\.gph-kflame\[hidden\] \{ display: none; \}/.test(pc) && /\.gph-kflame \{[^}]*pointer-events: none/.test(pc) && /stop\(\) \{[\s\S]{0,700}this\.canvas\.hidden = true/.test(flSrc) && /inPress/.test(read("scripts/features/pf2e-rail/kits/flame.mjs")), "the flame's canvas is clear and hidden at rest, takes no press, and the gauge's flame is clipped to the press");
  /* the hero beat (RULES 11): scaled to the moment, the rail's own parts at size, then home */
  ok(eq([...HERO_KINDS], ["full", "brief", "release"]) && PB.release.fallback > PB.full.fallback && PB.full.fallback > PB.brief.fallback, "the hero beats are the catch and the finisher that hits, the finisher the biggest; a stoke, a miss and a gutter stay on the gauge");
  {
    const swash = { ...KITS.panache, precise: 3, finisher: { id: "all|finisher|fin", list: [{ value: "bleeding", name: "Bleeding Finisher", armed: true }] } };
    const rel = KV.PANACHE_HERO("release", { ...KITS.panache, on: false }, t, { was: swash }), full = KV.PANACHE_HERO("full", swash, t), br = KV.PANACHE_HERO("brief", { ...swash, brief: true }, t);
    ok((rel.match(/class="gph-panhslash/g) ?? []).length === 2 && /class="gph-panhword">Finisher</.test(rel) && /class="gph-panhname">Bleeding Finisher</.test(rel), "a finisher that hits stamps FINISHER with the finisher's full name, under two slashes across the rail");
    ok(/class="gph-panhwick"/.test(full) && /class="gph-panhnum">[\s\S]*\+3/.test(full) && !/gph-panhslash|gph-panhname/.test(full) && /class="gph-panhturn"><b>1<\/b>/.test(br) && !/gph-panhnum/.test(br), "the catch stamps Panache with its wick and Precise at size; the brief one stamps its one turn");
    ok([rel, full, br].every((h) => /aria-hidden="true"/.test(h) && !/data-kit=|<button/.test(h)), "the hero is a picture: hidden from the reader, no press in it");
  }
  ok(/\.gph-panhost \{[^}]*pointer-events: none[^}]*\}/.test(pc) && /\.gph-panhost \{[^}]*width: 600px; height: 210px/.test(pc) && FL0.HERO_BOX.w === 600 && FL0.HERO_BOX.h === 210, "the hero breaks out of the rail: a box wider than the gauge above it (CSS and flame.mjs agree), and takes no press");
  ok(/\.gph-panhslab \{[^}]*clip-path: polygon\(0 0, 100% 0, calc\(100% - 34px\) 100%, 0 100%\)/.test(pc) && /gph-panhstamp[^;]*var\(--gl-pop\)/.test(pc) && /gph-panhcollapse[^;]*var\(--gph-pcollapse\)/.test(pc), "the hero stamps a slab cut at 115° with one overshoot and collapses back into the gauge on the table's step");
  ok(/\.gph-panhost\.is-on:not\(\[data-flame\]\) \.gph-panhwick::before/.test(pc), "with the flame shed the hero's wick wears a flat flame of its own");
  ok(F("release", PB.release.slash + 0.05).tongue > 0 && F("release", PB.release.stamp + 0.1).big === 1 && F("release", PB.release.stamp + 0.1).ring > 0 && F("release", PB.release.stamp).ring === -1 && F("release", 0.05).tongue === -1, "a finisher's tongue flies from the gauge to the stamp, the flame stands there at size and the stamp rings");
  ok(F("full", PB.full.catch + 0.15).big === 1 && F("full", PB.full.collapse - 0.01).home === 0 && F("full", PB.full.land).home === 1 && F("full", 1).big === 0 && F("full", 1).lit === 1, "the hero's flame catches at size and comes home to the glyph's wick, where the press's flame takes over");
  ok(SHED_ORDER0.indexOf("flame") < SHED_ORDER0.indexOf("hero") && /this\.ladder\.allows\("hero"\)/.test(flSrc), "the hero is shed after the flame (the gauge still plays its moment)");
  ok(/panache\.play\(root, kind, \{ kit, was: mo\.kitWas \?\? null, t \}\)/.test(read("scripts/features/pf2e-rail/moments.mjs")) && /out\.kitWas = was\.kit/.test(read("scripts/features/pf2e-rail/moments.mjs")), "the hero names what was armed from the kit before the spend");
  /* the flame: every uniform declared and written; shed, registered, claimed */
  for (const u of FL.FLAME_UNIFORMS) ok(new RegExp(`uniform \\w+ ${u};`).test(FL.FLAME_FRAG) && new RegExp(`u\\.${u}\\b`).test(flSrc), `the flame's ${u} is not both declared and written`);
  const { SHED_ORDER } = await import("../scripts/features/pf2e-rail/const.mjs");
  ok(SHED_ORDER.indexOf("light") < SHED_ORDER.indexOf("flame") && /this\.ladder\.allows\("flame"\)/.test(flSrc), "the flame is shed through the rail's SHED_ORDER (the gauge's parts still move)");
  ok(/Surfaces\.register\(/.test(flSrc) && /claimMotion\(`\$\{FEATURE_ID\}\.flame`, true\)/.test(flSrc) && /claimMotion\(`\$\{FEATURE_ID\}\.flame`, false\)/.test(flSrc), "the flame's context is registered with Surfaces and claims motion only while it draws");
  ok(/#gls-critical-overlay > \*/.test(flSrc) && /tokenMs\(bar, b\.length, b\.fallback\) > 0/.test(flSrc), "it stands down while Critical's cut-in plays, and at a motion tier of none");
  /* no truncated finisher: full names on the HUD, 1080p and 900p (the owner) */
  {
    const two = { ...KITS.panache, finisher: { id: "all|finisher|fin", list: [{ value: "confident", name: "Confident Finisher", armed: true }, { value: "bleeding", name: "Bleeding Finisher", armed: false }, { value: "unbalancing", name: "Unbalancing Finisher", armed: false }] } };
    const bar = KV.KITBAR(two, t), drawer = KV.KITPANEL(two, "finishers", t);
    ok(!/Finisher|Confident|Bleeding|…/.test(bar.replace(/(?:title|aria-label)="[^"]*"/g, "")) && /class="gph-kp is-chip is-fincount on"[^>]*data-kit="open:finishers"|data-kit="open:finishers"[^>]*class="gph-kp is-chip is-fincount on"/.test(bar.replace(/ title="[^"]*"| aria-label="[^"]*"/g, "")) && /<b>3<\/b>/.test(bar), "the gauge names no finisher (it would be cut short): it holds their count, lit while one is armed, and opens their drawer");
    ok(drawer && two.finisher.list.every((x) => drawer.body.includes(`<b>${x.name}</b>`)) && (drawer.body.match(/data-kit="tog:all\|finisher\|fin:/g) ?? []).length === 3, "the finishers' drawer names every finisher in full, each one press that arms it");
    const finCss = [...css.matchAll(/\.gph-kp\.is-(?:fin|fincount)\b[^{]*\{[^}]*\}/g)].map((m) => m[0]).join("\n");
    const nameCss = finCss + "\n" + [...css.matchAll(/\.gph-panhname\b[^{]*\{[^}]*\}/g)].map((m) => m[0]).join("\n");
    ok(finCss && /\.gph-kp\.is-fin \{[^}]*white-space: normal/.test(finCss) && !/text-overflow|ellipsis|nowrap|max-height: 30px/.test(nameCss) && !/is-fin\b[^"]*is-chip|is-chip[^"]*is-fin\b/.test(drawer.body), "no ellipsis and no nowrap on a finisher's name, in the drawer or the hero: a long name wraps");
    ok(!/replace\(\/\\s\+finisher\$\/i/.test(viewSrc), "a finisher's name is never trimmed");
  }
  /* the jet reads: it holds most of the way to the cut, inside the press */
  ok(PB.release.snuff - PB.release.flare >= 0.4 && F("release", PB.release.snuff - 0.15).flare > 0.9 && /uFlare > 0\.0/.test(FL.FLAME_FRAG) && /gph-pjet/.test(pc), "the hit's jet is held, bright and long, and still inside the press");
  ok(/panacheFor\(model\) \{[\s\S]{0,200}this\.subj\?\.role === "gm" \|\| !actor\?\.isOwner/.test(host), "the instrument plays only on the character's own rail (never the GM's, never another player's)");
});

/* ══ the watcher ═══════════════════════════════════════════════════════ */

await section("Panache follows bravado and finishers, on one client, after the dice", () => {
  const a = strip(src["act.mjs"]);
  const w = a.slice(a.indexOf("export function watchKits("));
  ok(/if \(stream\) return;/.test(w), "the stream login never writes Panache");
  ok(/!writesFor\(actor\)/.test(w) && /u\.active && !u\.isGM/.test(a) && /activeGM/.test(a), "one client writes: the first active player owner, else the active GM");
  ok(/diceSettled\(message\)\.then/.test(w), "the flame changes after the dice land");
  ok(/ctx\.outcome === "success" \|\| ctx\.outcome === "criticalSuccess"\) await setPanache\(actor, true\)/.test(w), "a successful bravado lights Panache");
  ok(/ctx\.outcome === "failure" && !kit\.on\) await setPanache\(actor, true, \{ brief: true \}\)/.test(w), "a failed (not critically failed) bravado lights it until the end of the next turn");
  ok(/ctx\.type === "damage-roll" \|\| \["failure", "criticalFailure"\]\.includes\(ctx\.outcome\)/.test(w), "a finisher spends Panache on its damage, or on a miss that rolls none");
  ok(/const strike = ctx\.type === "attack-roll" \|\| \(ctx\.type === "damage-roll" && list\(ctx\.domains\)\.includes\("strike-damage"\)\)/.test(w) && /const finisher = strike &&/.test(w),
    "the finisher toggle rides every roll while armed (an `all` option), so only a Strike's attack or damage spends Panache; a failed save does not");
  ok(/expiry: "turn-end"/.test(a) && /value: 1, unit: "rounds"/.test(a), "the brief flame lasts until the end of the character's next turn");
});

/* ══ keys, settings, skin ══════════════════════════════════════════════ */

await section("every key resolves, including the runtime-built ones", () => {
  for (const id of KR.KIT_IDS) {
    ok(lang[`GLRAIL.kit.${id}.label`], `GLRAIL.kit.${id}.label is built at runtime (KITBAR) and missing`);
    for (const s of ["on", "off"]) ok(lang[`GLRAIL.kit.seat.${id}.${s}`], `GLRAIL.kit.seat.${id}.${s} is built at runtime (SEATKIT) and missing`);
  }
  const all = [...Object.values(src), host].join("\n");
  for (const [, k] of all.matchAll(/["'`](GLRAIL\.kit\.[A-Za-z0-9.]+)["'`]/g)) ok(lang[k], `${k} is used and missing from lang/pf2e-rail.en.json`);
  ok(lang["GLRAIL.settings.kitVolume.name"] && lang["GLRAIL.settings.kitVolume.hint"], "the kit volume setting has its words");
  for (const k of Object.keys(lang)) if (k.startsWith("GLRAIL.kit.")) ok(!Object.keys(lang).some((o) => o.startsWith(`${k}.`)), `${k} is both a key and the head of another; Foundry drops the whole file`);
});

await section("the kits' skin is scoped and tokenised", () => {
  const css = read("styles/pf2e-rail.css");
  const at = css.indexOf("CLASS KITS"), kit = css.slice(css.indexOf("*/", at) + 2);
  /* top-level commas only: :is(a, b) is one selector */
  const parts = (s) => { const out = []; let depth = 0, cur = ""; for (const ch of s) { if (ch === "(") depth++; if (ch === ")") depth--; if (ch === "," && !depth) { out.push(cur); cur = ""; } else cur += ch; } return [...out, cur]; };
  ok(kit.length > 1000, "the CLASS KITS section is where the kits' rules live");
  for (const [, name] of kit.matchAll(/@keyframes\s+([A-Za-z0-9_-]+)/g)) ok(name.startsWith("gph-"), `@keyframes ${name} is a bare global name; prefix it gph-`);
  for (const sel of kit.replace(/@keyframes[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").match(/(^|\})\s*([^{}@]+)\{/g) ?? []) {
    const s = sel.replace(/^\}?\s*/, "").replace(/\{$/, "").trim();
    if (!s || /^(from|to|\d+%)/.test(s)) continue;
    for (const part of parts(s)) ok(/^\s*\.gph\b/.test(part), `kit rule "${part.trim()}" is not under .gph`);
  }
  ok(!/rgba\(255,\s*255,\s*255/.test(kit), "a raw white veil in the kits' rules");
  for (const tone of KR.TONES) ok(css.includes(`[data-tone="${tone}"]`), `the ${tone} tone has no mapping in the skin`);
  ok(/prefers-reduced-motion/.test(kit) === false, "the suite never honours the OS reduced-motion preference");
});

console.log(problems.length ? `\n${problems.length} problem(s):\n  ${problems.join("\n  ")}` : `\nall ${passed} assertions pass`);
process.exit(problems.length ? 1 : 0);
