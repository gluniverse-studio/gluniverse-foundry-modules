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
import { KIT_BEATS, KIT_SOUNDS, KIT_STEPS, formChange, heroCues, kitCues, kitMoments } from "../scripts/features/pf2e-rail/kits/moments.mjs";
import { RACK, RELOAD, STAGES, rackAfter, rackBack, rackPage, rackStep } from "../scripts/features/pf2e-rail/kits/breech.mjs";
import { DENY, EYE_SHOT, EYE_UPSCALE, HERO, MARK, MARK_STAGES, PRESENT, SCENT, eyeCrops, withEyes } from "../scripts/features/pf2e-rail/kits/mark.mjs";
import { KIT_SLAYER, KIT_SNIPER } from "./pf2e-rail-fixtures.mjs";
import { FLURRY_STEPS, MONK, STANCE_STAGES, STUN_STATES, STUN_WATCH } from "../scripts/features/pf2e-rail/kits/monk.mjs";
import { SHIFT, HEAD, SEAMS, MORPH_LAG, NECK, headOf, headPlates, morphStations, morphFrame, restFrame, stationAt } from "../scripts/features/pf2e-rail/kits/shift.mjs";
import { SEAT, TRANSCEND } from "../scripts/features/pf2e-rail/kits/spark.mjs";
import { CARD, CARD_KINDS, cardModel, cardMarkup } from "../scripts/features/pf2e-rail/kits/card.mjs";
import { BURSTS, BURST_BOX } from "../scripts/features/pf2e-rail/kits/burst.mjs";
import { actionText, ikonText, plainText, ruleWords, traitWord } from "../scripts/features/pf2e-rail/kits/text.mjs";
import { KIT_REAPER, REAPER_IKON_TEXT, REAPER_TRANSCEND_TEXT, KIT_THAUM } from "./pf2e-rail-fixtures.mjs";
import { exploitDC, exploitEffect, readingFor } from "../scripts/features/pf2e-rail/kits/ev-rules.mjs";
import { choiceHTML } from "../scripts/features/pf2e-rail/kits/ev-choice.mjs";
import * as EX from "../scripts/features/pf2e-rail/kits/exploit.mjs";
import { traitsIn } from "../scripts/features/chat-cards/working.mjs";
import { SHED_ORDER } from "../scripts/features/pf2e-rail/const.mjs";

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
const src = Object.fromEntries(["read.mjs", "view.mjs", "moments.mjs", "act.mjs", "breech.mjs", "mark.mjs", "monk.mjs", "shift.mjs", "spark.mjs", "card.mjs", "burst.mjs", "text.mjs", "scent.mjs", "exploit.mjs", "ev-rules.mjs", "ev-choice.mjs"].map((f) => [f, read(DIR + f)]));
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
  actions: [act("fl", "flurry-of-blows"), act("ti", "tiger-stance", { name: "Tiger Stance", system: { traits: { value: ["stance"] } } }), act("cr", "crane-stance", { name: "Crane Stance", system: { traits: { value: ["stance"] } } }), act("bm", "battle-medicine")],
  effects: inStance ? [fx("st", "stance-tiger-stance")] : [],
  focus: { value: 2, max: 3 },
  toggles: { damage: { "stunning-blows": { itemId: "sb", label: "Stunning Blows", checked: true } } },
});
const party = [{ id: "a", name: "Aaron", effects: [], itemTypes: { effect: [fx("i", "effect-battle-medicine-immunity")] } }, { id: "h", name: "Hangedman", itemTypes: { effect: [] } }];

/* ══ the readers ═══════════════════════════════════════════════════════ */

await section("the readers are pure", () => {
  for (const f of ["read.mjs", "view.mjs", "moments.mjs", "breech.mjs", "mark.mjs"]) {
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
  ok(!("medic" in m1), "Battle Medicine is no kit's: the monk kit carries no medic (pf2e-rail/medic.mjs is every healer's)");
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

const KITS = { chamber: KR.kitOf(aaron(rifle([FIRE_ROUND], 0)), { loc }), panache: KR.kitOf(hangedman(true, true), { loc }), ikons: KR.kitOf(reaper("barrows-edge"), { loc }), quarry: KR.kitOf(spectre(true), { loc }), monk: KR.kitOf(vital(true), { loc, party }),
  /* the thaumaturge: exploited, the mirror in hand, level 9 */
  thaum: EX.exploited(KR.kitOf(KIT_THAUM(() => null, { up: "mortal", held: "mirror", level: 9 }).actor, { loc }), { markOf: () => ({ name: "Ghoul Stalker", img: "g.webp" }) }) };
const EMPTY = { chamber: KR.kitOf(aaron(rifle([], 1)), { loc }), panache: KR.kitOf(hangedman(false), { loc }), quarry: KR.kitOf(spectre(false), { loc }), monk: KR.kitOf(vital(false), { loc, party }),
  /* nothing exploited, the mirror reflected (Shatter answers its cell) */
  thaum: KR.kitOf(KIT_THAUM(() => null, { held: "mirror", reflected: true }).actor, { loc }) };

await section("every kit draws, and every press it draws is answered", () => {
  const forms = { weapon: "w", key: "scythe", list: [{ key: "scythe", name: "Black Scythe", die: "1d10", type: "slashing", traits: ["trip"], on: true }, { key: "maul", name: "Black Maul", die: "1d12", type: "bludgeoning", traits: [], on: false }] };
  const marks = [];
  for (const k of [...Object.values(KITS), ...Object.values(EMPTY)]) {
    const bar = KV.KITBAR(k, t);
    ok(bar.includes(`data-kitbar="${k.id}"`) && bar.includes(`data-tone="${k.tone}"`), `${k.id}: the gauge carries its kit and its tone`);
    marks.push(bar, KV.SEATKIT(KR.seatKitOf(k), t));
    for (const panel of ["ammo", "trophies", "stances"]) { const p = KV.KITPANEL(k, panel, t); if (p) marks.push(p.body, p.title, String(p.note ?? "")); }
  }
  ok(KV.KITPANEL(KITS.chamber, "ammo", t) && KV.KITPANEL(KITS.quarry, "trophies", t) && !KV.KITPANEL(KITS.monk, "medic", t), "the ammo and trophy panels open on their kits, and no kit has a medic panel");
  ok(KV.KITPANEL(KITS.panache, "ammo", t) === null, "a panel never opens on another kit");
  const fp = KV.KITPANEL(null, "forms", t, { forms }), fs2 = KV.KITPANEL(null, "forms", t, { forms, shift: { sel: "maul" } });
  marks.push(fp.body, fs2.body, KV.FORMCELL({ id: "0", form: { key: "scythe", n: 2 } }, t));
  ok(/data-kit="noop"/.test(fp.body) && /data-kit="pick:maul"/.test(fp.body) && !/data-kit="form:/.test(fp.body), "the forms drawer opens on the current form, which is no press; the others are picks");
  ok(/data-kit="form:maul"/.test(fs2.body) && /data-kit="pick:scythe"/.test(fs2.body), "the selected form is the drawer's one commit; the rest stay picks");
  const html = marks.join("\n");
  ok(!/undefined|NaN|\[object Object\]/.test(html), "the kits print undefined/NaN/[object Object]");
  ok(!/‹GLRAIL/.test(html), `the kits print a missing key: ${(html.match(/‹GLRAIL[^›]*›/g) ?? []).join(", ")}`);
  const kp = strip(src["act.mjs"]);
  const press = kp.slice(kp.indexOf("export async function kitPress("), kp.indexOf("async function flurry("));
  const verbs = new Set([...html.matchAll(/data-kit="([^"]*)"/g)].map((m) => m[1].split(":")[0]));
  for (const v of ["load", "pick", "unload", "aim", "panache", "spark", "use", "form", "mark", "unmark", "stance", "flurry", "tog", "open", "exploit", "draw", "reflect", "shatter", "intensify"]) ok(verbs.has(v), `no fixture draws the "${v}" press`);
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
  ok(eq(kitMoments(EMPTY.quarry, KITS.quarry), ["mark"]) && eq(kitMoments(KITS.quarry, EMPTY.quarry), ["unmark"]) && eq(kitMoments(KITS.quarry, KITS.quarry), []), "marking plays the pin, letting go the unpin, and a quarry that stays plays nothing");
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

await section("the breech: a rail drawer, one chosen row, and nothing seated that PF2e has not seated", async () => {
  /* the rack */
  ok(rackStep(2, 1, 6) === 3 && rackStep(2, -1, 6) === 1 && rackStep(5, 1, 6) === 5 && rackStep(0, -1, 6) === 0 && rackStep(0, 1, 0) === 0, "a step moves the choice one row, and the rack has ends (no wrap)");
  /* the markup */
  const k = KR.kitOf(KIT_SNIPER().actor, { loc });
  const panel = KV.KITPANEL(k, "ammo", t, { breech: { sel: "ooze" } });
  const loads = [...panel.body.matchAll(/data-round="([^"]+)" data-kit="load:/g)].map((m) => m[1]);
  const picks = [...panel.body.matchAll(/data-round="([^"]+)" data-kit="pick:/g)].map((m) => m[1]);
  ok(!panel.bare && panel.title === k.weapon && /data-breech/.test(panel.body) && panel.close, "the chamber's panel is a rail drawer like the deck's and the party's, headed by the weapon's name, with the drawer's own close");
  ok(loads.join() === "ooze" && picks.length === k.reserve.length - 1 && /data-sel="ooze"/.test(panel.body) && /data-loadpress[^>]*data-kit="load:ooze"|data-kit="load:ooze"[^>]*data-loadpress/.test(panel.body.replace(/class="[^"]*"/g, "")), `one row is chosen and it is the one a press loads; every other row is chosen by a press (load: ${loads}, pick: ${picks.length})`);
  for (const r of k.reserve) ok(panel.body.includes(`data-round="${r.id}"`) && panel.body.includes(`data-for="${r.id}"`) && panel.body.includes(`×${r.qty}`) && ((seg) => (rackAfter(k, r) === r.qty ? !/data-next=/.test(seg) : seg.includes(`data-next="×${rackAfter(k, r)}"`)))(panel.body.slice(panel.body.indexOf(`data-round="${r.id}"`)).split("</button>")[0]), `the rack carries ${r.short} as a row with its count, the count it rolls to (only where it moves), and its readout`);
  { const at = k.reserve.findIndex((r) => r.id === "ooze");
    ok(new RegExp(`style="--gph-bat:${at};--gph-bpage:0"`).test(panel.body) && k.reserve.every((r, i) => new RegExp(`data-round="${r.id}"[^>]*style="--i:${i}"`).test(panel.body)), "the gate stands on the chosen row (--gph-bat) and every row knows its place (--i), which the round's lift is measured from"); }
  ok(KV.breechSel(k) === "fire" && KV.breechSel({ ...k, reserve: k.reserve.map((r) => ({ ...r, on: false })) }) === k.reserve.find((r) => r.qty > 0).id && KV.breechSel(k, "acc") === "acc", "the breech opens on the round asked for, else the kind in the chamber, else the first stocked");
  const fed = KV.KITPANEL(k, "ammo", t, { breech: { sel: "acc", stage: "feed", fed: 120.4 } }).body;
  ok(/data-stage="feed"/.test(fed) && /is-fed/.test(fed) && /--gph-bfed:-120ms/.test(fed) && !/is-fed/.test(panel.body), "a redraw mid-feed draws the stage and how long ago the round was presented, so the travel carries on");
  ok(!/is-rising/.test(panel.body) && /is-rising/.test(KV.KITPANEL(k, "ammo", t, { breech: { fresh: true } }).body), "the rows deal in once, on the draw that opened the drawer");
  /* reload only, chamber only (the owner's scope, ADR 0013): no shot is staged and no gun is drawn */
  {
    const cssAll = read("styles/pf2e-rail.css"), viewSrc = read("scripts/features/pf2e-rail/kits/view.mjs");
    ok(!/data-kitshot|gph-kshot/.test(KV.KITBAR(k, t) + cssAll + viewSrc + read("scripts/features/pf2e-rail/drive.mjs")), "no action stands up on a shot: the gauge has no shot overlay");
    for (const gone of ["gph-bbore", "gph-bmuzzle", "gph-brail", "gph-bcasing"]) ok(!cssAll.includes(gone) && !viewSrc.includes(gone), `the breech draws no barrel, muzzle, raceway or spent case (${gone})`);
    ok(!existsSync(ROOT + "assets/pf2e-rail/kits/casing.wav") && !KIT_SOUNDS.casing, "no casing sound ships");
    ok(/\.gph-kit\.is-fire \{ animation: gph-krecoil[^}]*\}\s*@keyframes gph-krecoil \{ 0% \{ translate: -3px 0; \}/.test(cssAll) && ![...cssAll.matchAll(/\.gph-(?:breech|drawer)[^{]*\.is-fire[^{]*\{/g)].length, "a shot is the gauge's shipped 3px nudge and nothing on the breech");
  }
  /* a HUD instrument, not a prop (the owner, 2026-11-30): no drum, no bolt,
     no lever, no plate-less object over the map */
  {
    const cssAll = read("styles/pf2e-rail.css"), all = cssAll + read("scripts/features/pf2e-rail/kits/view.mjs") + read("scripts/features/pf2e-rail/drive.mjs") + read("scripts/features/pf2e-rail/view.mjs");
    for (const gone of ["gph-bdrum", "gph-bbolt", "gph-bhandle", "gph-brim", "gph-btip", "gph-bneck", "data-drum", "is-bare", "drumPose"]) ok(!all.includes(gone), `the breech is built from the rail's parts: ${gone} is gone`);
    ok(!/\bbare\b/.test(read("scripts/features/pf2e-rail/view.mjs").match(/export const DRAWER = [^\n]*/)?.[0] ?? "bare"), "DRAWER draws every drawer with its plate and header");
    ok(/\.gph-drawer:has\(\.gph-breech\) \{[^}]*left: calc\(var\(--gph-pw\) \+ 6px\)/.test(cssAll), "the drawer rises over the gauge, on the vitals' left edge");
  }
  /* the seated round is the press that draws it out; the state is said on the slab */
  const emptyBody = KV.KITPANEL(KR.kitOf(KIT_SNIPER(() => null, { loaded: "none" }).actor, { loc }), "ammo", t).body;
  ok(/<button type="button" class="gph-bseat" data-kit="unload"/.test(panel.body) && !/data-kit="unload"/.test(emptyBody), "the round in the chamber is the press that unloads it, and an empty chamber offers none");
  ok(/class="gph-bsaid is-empty"/.test(emptyBody) && emptyBody.includes(`<span>${t("GLRAIL.kit.chamber.empty")}</span>`), "an empty chamber says Empty in its own well");
  ok(/class="gph-bsaid[^"]*" data-refused="[^"]+" data-seated="[^"]+"/.test(panel.body) && /\.gph-breech\.is-refused \.gph-bsaid::after \{ display: flex/.test(read("styles/pf2e-rail.css")) && /restart\(panel, "is-refused"/.test(read("scripts/features/pf2e-rail/drive.mjs")), "a refused load is stamped on the chamber, and a seated one too");
  ok([...panel.body.matchAll(/class="gph-bround[^"]*" role="option" tabindex="-1"/g)].length === k.reserve.length, "the rack is one stop for the keys: no row takes Tab");
  {
    /* every part of the breech says what it is on hover, laid out a line per fact (gph-ktip), a row with its round's own rules */
    const ruled = { ...k, reserve: k.reserve.map((r, i) => (i === 0 ? { ...r, rule: "Ruled round." } : r)) };
    const body = KV.KITPANEL({ ...ruled, loaded: ruled.loaded ?? { name: ruled.reserve[0].name, short: "x" }, remaining: Math.max(1, ruled.remaining) }, "ammo", t, { breech: { sel: ruled.reserve[0].id } }).body;
    const rows = [...body.matchAll(/<button type="button" class="gph-bround[^>]*>/g)].map((m) => m[0]);
    const tag = (cls) => body.match(new RegExp(`<button type="button" class="${cls}"[^>]*>`))?.[0] ?? "";
    ok(rows.length === k.reserve.length && rows.every((r) => /data-tooltip-class="gph-ktip"/.test(r) && /title="[^"]*\n[^"]*"/.test(r)) && /title="[^"]*Ruled round\.[^"]*"/.test(rows[0])
      && /data-tooltip-class="gph-ktip"/.test(tag("gph-bload")) && /data-tooltip-class="gph-ktip"/.test(tag("gph-bseat")),
      "every round in the rack, Load and Unload carry the kits' hover, and a round's says its count and its own rules");
  }
  /* the mix */
  const { KIT_LEVELS } = await import("../scripts/features/pf2e-rail/kits/moments.mjs");
  for (const id of Object.keys(KIT_LEVELS)) ok(KIT_SOUNDS[id], `KIT_LEVELS levels "${id}", which has no sound`);
  const MARK_MIX = ["card", "pin", "mark", "unpin", "unmark", "deny", "slash"];
  ok(MARK_MIX.every((id) => KIT_LEVELS[id] > 0) && MARK_MIX.every((id) => ["pin", "mark"].includes(id) || KIT_LEVELS[id] < KIT_LEVELS.pin), "in the quarry slot the stamp is the loudest thing a mark does");
  ok(Object.entries(KIT_LEVELS).every(([id, v]) => id === "load" || v < KIT_LEVELS.load) && Object.entries(KIT_LEVELS).every(([id, v]) => id === "detent" || v > KIT_LEVELS.detent) && !("fire" in KIT_LEVELS), "the snap is the loudest thing a reload does and one row of the rack the quietest; the shot is not in the mix");
  ok(/\.gph:has\(\.gph-breech\[data-stage\]\) \.gph-kslot > \* \{ opacity: 0/.test(read("styles/pf2e-rail.css")), "while a load stands on the breech the gauge's slot is silent: it takes the round's name when the drawer lands");
  ok(RELOAD.lock < RELOAD.sink && RELOAD.sink < RELOAD.land && RELOAD.land <= 1, "the reload's steps are in order and done within one length");
  /* the rack's measures: the stylesheet's pitch is the table's, and the presented round stops half inside the slab */
  {
    const css = read("styles/pf2e-rail.css");
    const m = /\.gph-breech \{ --gph-bpitch: (\d+)px; --gph-brow0: (\d+)px; --gph-bmouth: (\d+)px;/.exec(css);
    ok(m && +m[1] === RACK.pitch, `the stylesheet's row pitch is RACK.pitch (${m?.[1]} against ${RACK.pitch})`);
    ok(m && +m[3] > 0 && +m[3] < 28 && +m[3] < +m[2], "the mouth is under the seat by less than a row, above row 0: a presented round is half inside the chamber, never seated");
    ok(/--gph-blift: calc\(var\(--gph-bmouth\) - var\(--gph-brow0\) - \(var\(--i, 0\) - var\(--gph-bpage, 0\) \* var\(--gph-bpagen\)\) \* var\(--gph-bpitch\)\)/.test(css) && /transform: translate3d\(0, calc\(var\(--gph-bat, 0\) \* var\(--gph-bpitch\)\), 0\)/.test(css), "a row's lift and the gate's place are measured from the same pitch");
    ok(/panel\.style\.setProperty\("--gph-bat", String\(i\)\)/.test(read("scripts/features/pf2e-rail/drive.mjs")), "drive.mjs moves the gate by the one variable");
  }
  /* form, not material: the rail's inks in hard bands; the feel comes from motion and sound (the owner, 2026-11-30) */
  {
    const cssAll = read("styles/pf2e-rail.css");
    const breechCss = cssAll.slice(cssAll.indexOf("/* ── the breech ──"), cssAll.indexOf("/* under the rack:"));
    ok(!existsSync(ROOT + "scripts/features/pf2e-rail/kits/steel.mjs") && !/data-steel|\.gph-steel\b/.test(cssAll + read("scripts/features/pf2e-rail/host.mjs")), "no lit WebGL skin: the breech is the stylesheet's, in the rail's inks");
    ok(!/radial-gradient/.test(breechCss), "no machined details and no pool of shade: the drawer is a plate");
    for (const [g] of breechCss.matchAll(/linear-gradient\(to (?:bottom|right),[^;]*?\)(?=;| \}|,\s*var|$)/gm)) ok(!/, (?:var|color-mix)\([^,]*?\) \d+%?(?=,)(?! )/.test(g.replace(/color-mix\([^)]*\)\)/g, "C")) || /\d+(?:px|%) \d+(?:px|%)/.test(g), `the breech is shaded in hard bands, never a ramp: ${g.slice(0, 80)}`);
    /* the knock peaks on the snap */
    const push = /@keyframes gph-bpush \{[\s\S]*?\n\s*(\d+)% \{ transform: scale/.exec(cssAll);
    ok(push && +push[1] === Math.round(RELOAD.lock * 100), `the knock peaks at the snap (${push?.[1]}% against RELOAD.lock ${RELOAD.lock})`);
    /* the round arrives on the lock, and everything the lock does starts there */
    ok(/\.gph-breech\.is-load \.gph-bseat \.gph-bshell \{ animation: gph-bhome var\(--gph-kpush\)/.test(cssAll), "the round's snap home ends on the lock (it runs --gph-kpush)");
    for (const part of ["gph-bflash", "gph-bstamp", "gph-broll", "gph-brollin"]) ok(new RegExp(`animation: ${part} [^;]*var\\(--gph-kat\\)`).test(cssAll), `${part} starts on the lock (--gph-kat)`);
  }
  /* the count a load leaves (polish, 2026-11-30): a round of the kind already
     in a full chamber empties it into the pack first, so on a one-round
     chamber its count does not move; another kind drops one and the kind
     the chamber held comes back up */
  {
    const fire = k.reserve.find((r) => r.id === "fire"), ooze = k.reserve.find((r) => r.id === "ooze");
    ok(k.loaded && k.capacity === 1 && fire.on && rackAfter(k, fire) === fire.qty && rackBack(k, fire) === fire.qty + 1 && rackAfter(k, ooze) === ooze.qty - 1 && rackBack(k, ooze) === ooze.qty, "a one-round chamber: the same kind reloaded keeps its count, another kind drops one and the old kind comes back up one");
    const three = { ...k, capacity: 3, remaining: 1 };
    ok(rackAfter(three, fire) === fire.qty - 1 && rackAfter({ ...k, capacity: 3, remaining: 3 }, fire) === fire.qty + 3 - 1 && rackAfter({ ...k, loaded: undefined, remaining: 0 }, fire) === fire.qty - 1, "a chamber with room takes one more of its kind; a full one is emptied first; an empty one takes one");
    const fireRow = panel.body.slice(panel.body.indexOf('data-round="fire"')).split("</button>")[0];
    ok(!/data-next=/.test(fireRow) && new RegExp(`data-back="×${fire.qty + 1}"`).test(fireRow) && !/data-back=/.test(panel.body.slice(panel.body.indexOf('data-round="ooze"')).split("</button>")[0]), "the view writes a roll only where the number moves: none on a same-kind reload, a roll back up on the kind the chamber held");
    const cssAll = read("styles/pf2e-rail.css");
    ok(/\.gph-bn\[data-next\]::after \{ content: attr\(data-next\)/.test(cssAll) && /\.gph-bround\.is-sel \.gph-bn\[data-next\] span \{ animation: gph-broll/.test(cssAll) && /\.gph-bround\.on:not\(\.is-sel\) \.gph-bn\[data-back\] span \{ animation: gph-brollup/.test(cssAll), "a count rolls only when it has somewhere to go");
  }
  /* past one page the rack pages by whole pages, on the same pitch */
  {
    const big = KR.kitOf(KIT_SNIPER(() => null, { kinds: 11 }).actor, { loc });
    ok(big.reserve.length === 11 && RACK.page === 7 && rackPage(6) === 0 && rackPage(7) === 1 && rackPage(10) === 1, "eleven kinds are two pages of seven");
    const p0 = KV.KITPANEL(big, "ammo", t, { breech: { sel: big.reserve[1].id } }).body, p1 = KV.KITPANEL(big, "ammo", t, { breech: { sel: big.reserve[9].id } }).body;
    const offIn = (body) => big.reserve.filter((r) => new RegExp(`class="gph-bround[^"]*is-off[^"]*"[^>]*data-round="${r.id}"`).test(body)).length;
    ok(/data-paged/.test(p0) && /--gph-bpage:0/.test(p0) && offIn(p0) === 4 && /--gph-bpage:1/.test(p1) && offIn(p1) === 7, "a rack past one page draws one page: the rest are off, and the chosen row's page is the one standing");
    ok((p0.match(/<span class="gph-bpages"[^]*?<\/span>/)?.[0].match(/<i/g) ?? []).length === 2 && !/data-paged|gph-bpages/.test(panel.body), "a pip per page, and none for a rack that fits");
    const cssAll = read("styles/pf2e-rail.css"), drvAll = read("scripts/features/pf2e-rail/drive.mjs");
    ok(new RegExp(`--gph-bpagen: ${RACK.page};`).test(cssAll) && /\.gph-brows \{[^}]*transform: translate3d\(0, calc\(var\(--gph-bpage, 0\) \* var\(--gph-bpagen\) \* var\(--gph-bpitch\) \* -1\), 0\)/.test(cssAll), "the rows slide a whole page on the pitch (--gph-bpagen is RACK.page)");
    ok(/\.gph-breech\[data-paged\] \.gph-brack \{ height: calc\(var\(--gph-bpagen\) \* var\(--gph-bpitch\)/.test(cssAll) && !/\.gph-b(rack|rows)[^{]*\{[^}]*overflow/.test(cssAll), "the window is one page tall and clips nothing (a presented round rises out of it)");
    ok(/PageUp: -RACK\.page, PageDown: RACK\.page/.test(drvAll) && /panel\.style\.setProperty\("--gph-bpage", String\(page\)\)/.test(drvAll) && /r\.classList\.toggle\("is-off", rackPage\(j\) !== page\)/.test(drvAll), "the arrows and the wheel page through as the choice crosses a page; Page Up / Page Down step a page");
  }
  /* full names on the HUD (the owner): the strip under the rack wraps, never ellipsis */
  {
    const cssAll = read("styles/pf2e-rail.css");
    const bread = [...cssAll.matchAll(/\.gph-bread[^{]*\{[^}]*\}/g)].map((m) => m[0]).join("\n");
    ok(bread && !/text-overflow|white-space: nowrap|-webkit-line-clamp/.test(bread) && /\.gph-bread li \{ grid-area: 1 \/ 1;/.test(cssAll) && !/\.gph-bkeys \{[^}]*[^-]height: 28px/.test(cssAll), "the round's full name is said whole, on two lines where it needs them");
    for (const r of k.reserve) ok(panel.body.includes(`<li data-for="${r.id}"`) && panel.body.includes(`<b>${r.name.replace(/&/g, "&amp;")}</b></li>`), `the strip carries ${r.short}'s full name`);
  }
  /* the seat (RULES §12): the instrument moves on PF2e's answer, never a poster */
  {
    const cssAll = read("styles/pf2e-rail.css"), drvAll = read("scripts/features/pf2e-rail/drive.mjs"), actAll = read("scripts/features/pf2e-rail/kits/act.mjs"), scopeAll = read("scripts/features/pf2e-rail/kits/scope.mjs");
    const kb = drvAll.slice(drvAll.indexOf("export function kitBeat("));
    const hero = drvAll.slice(drvAll.indexOf("export function breechHero("), drvAll.indexOf("\n}", drvAll.indexOf("export function breechHero(")));
    ok(/panel\?\.dataset\.stage === "feed"\) \{[\s\S]*?breechHero\(root, \{ wait, ms \}\);\s*return \{ long: true/.test(kb) && (kb.match(/breechHero\(/g) ?? []).length === 1, "the hand-off plays only on PF2e's answer to a press on the open breech (the long load), never for a load from the sheet, a macro or another client");
    ok(/root\.append\(hero\)/.test(hero) && !/innerHTML/.test(hero) && /textContent = shell\.querySelector\("b"\)/.test(hero), "the round that drops into the gauge is mounted on the rail's root, outside the drawer's clip, its name set as text");
    ok(/setTimeout\(\(\) => hero\.remove\(\), wait \+ ms \* 1\.2\)/.test(hero), "the hand-off layer takes itself away");
    for (const k of ["lock", "sink", "land"]) ok(new RegExp(`set\\("--gph-k${k}", String\\(RELOAD\\.${k}\\)\\)`).test(hero), `the hand-off's ${k} is written from RELOAD.${k}`);
    ok(/panel\.style\.setProperty\("--gph-ksink", String\(RELOAD\.sink\)\)/.test(kb), "the chamber empties on RELOAD.sink, as the round leaves it");
    const beat = RELOAD.land * RELOAD.fallback;
    ok(beat >= 400 && beat <= 900, `the seat runs 400–900 ms at the shipped tier (${beat} ms to land)`);
    const heroCss = cssAll.slice(cssAll.indexOf("/* the lock, felt"), cssAll.indexOf("/* under the rack:"));
    ok(/\.gph-breech\.is-load \.gph-bseat \{ animation: gph-bdetent [^;]*var\(--gph-kat\) forwards, gph-bgone [^;]*var\(--gph-ksink, 0\.62\)\)/.test(heroCss) && /gph-blip [^;]*var\(--gph-kat\)/.test(heroCss), "on the lock the round runs past its seat and the detent takes it back, and a light runs the chamber's lip; the chamber empties on sink");
    ok(/gph-hdrop var\(--gph-hcol\) var\(--gl-exit\) var\(--gph-hsink\)/.test(heroCss) && /translate3d\(var\(--gph-hdx, 0px\), var\(--gph-hdy, 0px\), 0\) scale\(var\(--gph-hs/.test(heroCss) && /--gph-hdx/.test(hero) && /--gph-hdy/.test(hero), "from sink to land the round drops into the gauge's slot, measured, falling with the drawer");
    ok(!/<img|<svg|url\(/.test(heroCss) && !/gph-bh-(?!round)[a-z]+/.test(heroCss + hero) && !/gph-h(slash|lines|stamp|drive|knock|collapse)\b/.test(cssAll), "no poster: no slash, speed lines or big stamp; the round at its own size is the only thing that leaves the drawer");
    ok(!/font-size: calc\(var\(--gl-is-t-display\)/.test(heroCss) && /\.gph-bh-round \{[^}]*font-size: var\(--gl-is-t-body\)/.test(heroCss), "the round that leaves is set in the chamber's own type");
    for (const [, name, body] of heroCss.matchAll(/@keyframes (gph-[a-z]+) \{((?:[^{}]*\{[^}]*\})*)\s*\}/g)) for (const [, prop] of body.matchAll(/([a-z-]+)\s*:/g)) ok(["transform", "opacity", "animation-timing-function"].includes(prop), `@keyframes ${name} animates ${prop}; the seat moves by transform and opacity`);
    ok(/seat: Object\.freeze\(\{ ms: \d+, mode: 2/.test(scopeAll) && /step\(uMode, 0\.5\)/.test(scopeAll), "the seat's glint is the scope's, without its ring (no flash ring on a reload)");
    ok(/setTimeout\(\(\) => \{\s*if \(host\.breechOpen !== p\) return;\s*const tip = D\.breechTip\(host\.root\)[\s\S]{0,160}host\.scope\?\.play\(host\.root, "seat"[\s\S]{0,80}\}, wait \+ ms \* RELOAD\.lock\);/.test(actAll), "the glint lands on RELOAD.lock, measured on the round as it stands then, only while that breech is still up; the CSS lip light stands in where WebGL cannot play");
    ok(!("slash" in RELOAD), "the reload has no slash step any more");
  }
  const FL = await import("../scripts/features/pf2e-rail/kits/flame.mjs"), FL0 = FL;
  const { SHED_ORDER: SHED_ORDER0 } = await import("../scripts/features/pf2e-rail/const.mjs");
  /* the skin agrees with the table */
  const css = read("styles/pf2e-rail.css"), drv = read("scripts/features/pf2e-rail/drive.mjs");
  ok(new RegExp(`var\\(--gph-klock, ${RELOAD.lock}\\)`).test(css) && !/var\(--gph-klock, (?!0\.42\))/.test(css.replaceAll(String(RELOAD.lock), "0.42")), "the stylesheet's fallback for the lock is RELOAD.lock");
  ok(/setProperty\("--gph-klock", String\(RELOAD\.lock\)\)/.test(drv), "drive.mjs writes the lock from the table");
  ok(new RegExp(`gph-bsink calc\\(var\\(--gl-d-slow\\) \\* ${(RELOAD.land - RELOAD.sink).toFixed(2)}\\)`).test(css) && RELOAD.length === "--gl-d-slow", "the drawer sinks over land − sink of the reload's length");
  for (const s of STAGES) ok(css.includes(`[data-stage="${s}"]`), `the ${s} stage has no pose in the skin`);
  ok(/\.gph-breech\[data-stage="feed"\] \.gph-bseat \.gph-bshell \{[^}]*opacity: 0/.test(css) && /@keyframes gph-bhome \{\s*0% \{ opacity: 0/.test(css), "while a round is only presented, nothing is drawn seated: the chamber's round is hidden until the load beat brings it in");
  const breechCss = css.slice(css.indexOf("/* ── the breech ──"), css.indexOf("/* ── Aim's mark card"));
  const frames = [...breechCss.matchAll(/@keyframes (gph-[a-z]+) \{((?:[^{}]*\{[^}]*\})*)\s*\}/g)];
  ok(frames.length > 8 && !/transition:[^;]*\b(width|height|left|top|margin|padding)\b/.test(breechCss), "the breech's transitions move transforms and opacity only");
  for (const [, name, body] of frames) for (const [, prop] of body.matchAll(/([a-z-]+)\s*:/g)) ok(["transform", "opacity", "animation-timing-function", "translate", "scale", "rotate"].includes(prop), `@keyframes ${name} animates ${prop}; the breech moves by transform and opacity`);
  ok(!/\b\d+m?s\b(?![^;]*\*)/.test(breechCss.replace(/\/\*[\s\S]*?\*\//g, "").replace(/var\(--gph-(bfed|kwait), -?\d+m?s\)/g, "")), "a raw duration in the breech's rules (every length is a --gl-d-* token)");
  ok(/if \(panel\._gphWait == null\)/.test(drv) && /wait \+ ms \* RELOAD\.sink/.test(src["act.mjs"]), "the seat waits for what is left of the feed, and the drawer's return is timed after it");
  ok(/addEventListener\("wheel"[\s\S]{0,120}preventDefault\(\); e\.stopPropagation\(\)/.test(drv), "the wheel over the breech steps the rack and never reaches the canvas");
  ok(/rackStep\(at, dir, n\)/.test(drv), "drive.mjs steps the rack by kits/breech.mjs rackStep");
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
  ok(/D\.breechHand\(host\.root\);\s*const r = D\.kitBeat\(host\.root, "load"\), wait = r\?\.wait \?\? 0, ms = r\?\.ms \?\? reloadMs\(host\);\s*const cue = [^\n]*\n[\s\S]*?for \(const \[id, at\] of kitCues\("load", \{ long: true \}\)\)/.test(a), "the seat takes the presented round before it snaps home (the rail's redraw is held while a load is in flight)");
  ok(/const p = host\.breechOpen;\s*if \(host\.kitBusy \|\| p\?\.stage\) return null;/.test(a) && /const here = !!p && host\.breechOpen === p;/.test(a) && /if \(here\) seatBreech\(host, p\);/.test(a) && /if \(!ok\) \{ if \(here\) \{ breechStage\(host, null\); D\.breechRefused\(host\.root\); \}/.test(a), "the answer belongs to the panel that asked: it seats or backs out only that breech, and a second press waits for the first to land");
  ok(/took === false \|\| !loadedOf\(now\)\.some/.test(a) && /catch \(e\) \{ warn\("PF2e HUD \| reload line"/.test(a), "seated is what the weapon holds after PF2e's attach, and the chat line failing cannot unseat it");
  ok(/if \(this\.breechBusy && mo\.kit\?\.length\) \{ const own = this\.busyBeats\(\); mo\.kit = mo\.kit\.filter\(\(b\) => !own\.has\(b\)\); \}/.test(host) && !/breechSeated/.test(host), "a diff never seats the breech (it cannot say whose round it was): only PF2e's answer to the press does");
  ok(/\} else if \(this\.breechBusy \|\| this\.aimHold \|\| Date\.now\(\) < this\.heroUntil\) \{[\s\S]{0,200}this\.held = true;/.test(host) && /if \(!stage\) host\.flushHeld\?\.\(\);/.test(a), "a redraw is held while a round is in flight (its stack may be deleted under it) and drawn once it lands or backs out");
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
  ok(/\.gph-kfill \{[^}]*translate3d\(-102%, 0, 0\);/.test(css) && !/skewX\(/.test(css), "the charge moves level, from clear of the gauge");
  /* the kinds and the cause */
  ok(panacheKind("ignite", { brief: true }) === "brief" && panacheKind("ignite", {}) === "full" && panacheKind("stoke", {}) === "stoke", "a failed bravado catches low; a success catches full; a brief flame made full stokes");
  ok(panacheKind("spend", {}, "release") === "release" && panacheKind("spend", {}, "lost") === "lost" && panacheKind("spend", {}, "x") === "gutter" && panacheKind("load", {}) === null, "a spend is a release, a loss or a gutter, nothing else");
  ok(eq(kitMoments({ ...KITS.panache, brief: true }, { ...KITS.panache }), ["stoke"]) && eq(kitMoments(KITS.panache, KITS.panache), []), "a brief flame made full is a stoke, once");
  const now = 1e6, msg = (context, actor = "pc", at = now - 500) => ({ timestamp: at, speaker: { actor }, flags: { pf2e: { context } } });
  const dmg = { type: "damage-roll", domains: ["strike-damage"], options: ["finisher"] }, miss = { type: "attack-roll", outcome: "failure", options: ["item:trait:finisher"] };
  ok(spendCause([msg(dmg)], "pc", { now }) === "release" && spendCause([msg(miss)], "pc", { now }) === "lost", "a finisher's damage is a release, its miss a loss (read from its own chat message)");
  ok(spendCause([], "pc", { now }) === "gutter" && spendCause([msg(dmg, "npc")], "pc", { now }) === "gutter" && spendCause([msg(dmg, "pc", now - 60000)], "pc", { now }) === "gutter", "no finisher of this character's, just now: the flame guttered");
  ok(spendCause([msg({ type: "saving-throw", outcome: "failure", options: ["finisher"] })], "pc", { now }) === "gutter", "the finisher toggle rides every roll while armed: only a Strike's attack or damage is the finisher");
  ok(spendCause([msg(miss)], "pc", { now, degreeShown: () => false }) === "gutter" && spendCause([msg({ ...miss, outcome: "criticalFailure" })], "pc", { now, degreeShown: () => false }) === "gutter" && spendCause([msg(dmg)], "pc", { now, degreeShown: () => false }) === "release" && /degreeShown: \(m\) => this\.degreeShown\(m\)/.test(host), "a finisher's miss whose degree this viewer is not shown is a gutter, never lost or fumble (which the ½ tells apart)");
  ok(spendCause([msg({ ...miss, outcome: "criticalFailure" })], "pc", { now }) === "fumble" && panacheKind("spend", {}, "fumble") === "lost", "a critical miss is a fumble, which lunges short like any miss");
  {
    const was = { precise: 3, finisher: { list: [{ name: "Confident Finisher", armed: true, half: true }, { name: "Bleeding Finisher", armed: false }] } };
    ok(P.grazeOf(was, "lost") === "3d6" && P.grazeOf(was, "fumble") === null && P.grazeOf(was, "release") === null && P.grazeOf({ ...was, finisher: { list: [{ name: "Bleeding Finisher", armed: true }] } }, "lost") === null && P.grazeOf({ ...was, precise: null }, "lost") === null,
      "the ½ shows only on a plain miss with a half-on-a-miss finisher armed (Confident Finisher), never on a critical miss");
    const KRd0 = await import("../scripts/features/pf2e-rail/kits/read.mjs");
    const half = (html) => !!KRd0.KITS.find(([id]) => id === "panache")?.[1]({ itemTypes: { feat: [{ slug: "panache", name: "Panache", type: "feat", system: { traits: { value: [] }, actionType: { value: "passive" } } }, { id: "f", slug: "x-finisher", name: "X Finisher", type: "feat", system: { traits: { value: ["finisher"] }, actionType: { value: "action" }, actions: { value: 1 }, description: { value: html } } }], effect: [] }, flags: {}, synthetics: { toggles: {} } })?.finisher?.list?.[0]?.half;
    ok(half("<p>Make a Strike.</p><hr /><p><strong>Failure</strong> You deal half your precise strike damage to the target.</p>") && half("<p>If it misses, you deal half your precise strike damage to the target.</p>") && !half("<p>If you hit, the target takes persistent bleed damage equal to your precise strike damage.</p>"), "a finisher that deals half Precise Strike on a failure is read from its own rules (Player Core 2 and legacy wording)");
    const hero = KV.PANACHE_HERO("lost", null, t, { was, graze: "3d6" });
    ok(/class="gph-pc-graze"><b>½<\/b><em>3d6<\/em>/.test(hero) && /aria-hidden="true"/.test(hero) && !/gph-pcard/.test(hero) && KV.PANACHE_HERO("lost", null, t, { was }) === "", "a graze is a dim ½ and its dice, no plate; any other miss draws nothing");
    ok(/\.gph-pc-graze \{[^}]*color: color-mix\(in srgb, var\(--gph-kt\) 62%, var\(--gph-dim\)\)/.test(css) && /gph-pcgraze[^;]*var\(--gph-pfalter\)/.test(css) && /const graze = kind === "lost" \? grazeOf\(was, cause\) : null/.test(flSrc), "the ½ is dim, comes in as the lunge falters, and plays only for its graze");
  }
  ok(spendCause([msg(miss)], "pc", { now, visible: () => false }) === "gutter" && spendCause([msg(dmg, "pc", now - 5000), msg(miss)], "pc", { now, visible: (m) => m.flags.pf2e.context.type === "damage-roll" }) === "gutter", "a finisher this viewer may not see says nothing, and an older visible one never answers for it");
  /* the frame the shader is handed */
  const F = flameFrame;
  ok(F("full", 0).lit === 0 && F("full", 1).lit === 1 && F("brief", 1).lit < 1 && F("brief", 1).tall === 0, "the full flame stands up; the brief one stays low");
  ok(F("full", 0.02).arc === -1 && F("full", PB.full.arc + 0.1).arc > 0 && F("full", PB.full.catch).arc === 1 && F("release", 0.5).arc === -1 && F("brief", 0.2).arcSize < F("full", 0.2).arcSize, "the flourish is drawn only on a catch, reaches the wick on the catch, and a failed bravado's is the short flick");
  ok(F("release", 0.14).flare > 0.9 && F("lost", 0.05).flare === 0 && F("release", 1).cut === 1 && F("release", 1).smoke > 0 && F("release", 0.05).smoke === 0, "a landed finisher jets; a miss does not; the cut takes the flame and the smoke comes after");
  ok(F("stoke", 0).tall === 0 && F("stoke", 1).tall === 1, "a stoke grows the flame from low to full");
  /* the sounds come from the same rows */
  for (const k of PANACHE_KINDS) for (const [id, at] of panacheCues(k)) ok(KIT_SOUNDS[id] && at >= 0 && at <= 1, `the ${k} moment cues "${id}", which has no sound`);
  ok(eq(kitCues("ignite", { long: true, kind: "full" }), [["strike", 0], ["catch", PB.full.catch], ["panache-stamp", PB.full.lift]]) && eq(kitCues("spend", { long: true, kind: "release" }), [["flare", 0], ["finisher", PB.release.thrust], ["snuff", PB.release.snuff]]), "the sounds are timed from kits/panache.mjs, the table the motion reads");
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
    ok((rel.match(/class="gph-pc-half is-[ab]"/g) ?? []).length === 2 && (rel.match(/class="gph-pc-name">Bleeding Finisher</g) ?? []).length === 2 && /class="gph-pc-slice"/.test(rel) && /\+\d+d6/.test(rel) && !/gph-panh(?:slab|word|slash)/.test(rel), "a finisher that hits is one card, its full name and its dice, drawn twice so the cut can part it; no stamped slab");
    ok(/class="gph-pcard is-panache"/.test(full) && /Precise Strike[\s\S]*\+3[\s\S]*\+3d6/.test(full) && /GLRAIL\.kit\.panache\.untilSpent|Until spent/.test(full) && !/3d6/.test(br) && /untilNext|next turn/i.test(br), "the catch lifts a card saying what the flame gives and for how long; the brief one is the short card, until the next turn ends");
    ok([rel, full, br].every((h) => /aria-hidden="true"/.test(h) && !/data-kit=|<button/.test(h)), "the card is a picture: hidden from the reader, no press in it");
  }
  ok(/\.gph-panhost \{[^}]*pointer-events: none[^}]*\}/.test(pc) && /\.gph-panhost \{[^}]*width: 286px; height: 130px/.test(pc) && FL0.HERO_BOX.w === 286 && FL0.HERO_BOX.h === 130, "the card's box sits over the gauge (CSS and flame.mjs agree), and takes no press");
  /* the footprint: over the gauge's own column only (the strikes and their turn bar start 6px right of it), and under the party list (55px above the gauge) */
  ok(FL0.HERO_BOX.left + FL0.HERO_BOX.w <= 268 + 6 && /\.gph-pcard\.is-finisher \{[^}]*left: 12px; bottom: 0; width: var\(--gph-vw/.test(pc) && /\.gph-pcard\.is-panache \{[^}]*left: 12px; bottom: 0; width: var\(--gph-vw/.test(pc)
    && /\.gph-pc-half \{[^}]*min-height: 46px/.test(pc) && /\.gph-pcard\.is-panache header \{[^}]*height: 24px/.test(pc) && /\.gph-pc-rows > div \{[^}]*height: 21px/.test(pc)
    && FL0.LUNGE_TIP.x + 30 <= 268 && /card\.x \+ card\.w - TIP_IN/.test(flSrc) && /const TIP_IN = (\d+);/.exec(flSrc)?.[1] >= 42 && /float L = mix\(10\.0, 42\.0, e\)/.test(FL.FLAME_FRAG ?? flSrc), "the cards and the lunge stay over the gauge's column, the gauge's width and at most 50px tall: never over the strikes or the turn bar, never under the party list");
  ok(/\.gph-pcard\.is-panache \{[^}]*font-size|\.gph-pcard\.is-panache \.gph-pc-name \{[^}]*font-size: var\(--gl-is-t-title\)/.test(pc) && !/--gl-is-t-display\) \* [2-9]/.test(pc), "the card speaks at the rail's own type (RULES 12): no word set at poster size");
  ok(/gph-pcrise[^;]*var\(--gph-plift\)/.test(pc) && /gph-pcfold[^;]*var\(--gph-pcollapse\)/.test(pc) && /gph-pcpart[ab][^;]*var\(--gph-psnuff\)/.test(pc) && /gph-pcwrite[^;]*var\(--gph-pthrust\)/.test(pc), "the card lifts on the table's step and folds home on collapse; the finisher's is written on the lunge and parted on the snuff");
  ok(!/data-flame\][^{]*gph-pc|gph-pc[^{]*\[data-flame\]/.test(pc), "with the light shed the card still lifts and parts: it needs no canvas");
  ok(F("release", PB.release.thrust + 0.05).lunge > 0 && F("release", PB.release.hit).lunge === 1 && F("release", PB.release.hit + 0.1).glint > 0 && F("release", PB.release.hit - 0.01).glint === -1 && F("lost", PB.lost.falter + 0.1).glint === -1 && F("lost", 0.5).reach < F("release", 0.5).reach && F("lost", PB.lost.snuff).droop > 0, "a finisher lunges and strikes (a star on the point); a miss lunges short, sags and never strikes");
  ok(F("full", PB.full.catch + 0.05).bloom > 0 && F("full", PB.full.catch + 0.05).lit > 0.5 && F("full", 1).lit === 1 && F("release", 1).retract === 1, "the flourish lights the wick where it lands; a lunge draws back into its point");
  ok(SHED_ORDER0.indexOf("flame") < SHED_ORDER0.indexOf("hero") && /this\.ladder\.allows\("hero"\)/.test(flSrc), "the hero is shed after the flame (the gauge still plays its moment)");
  ok(/panache\.play\(root, kind, \{ kit, was: mo\.kitWas \?\? null, t, cause: why \}\)/.test(read("scripts/features/pf2e-rail/moments.mjs")) && /out\.kitWas = was\.kit/.test(read("scripts/features/pf2e-rail/moments.mjs")), "the hero names what was armed from the kit before the spend");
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
  /* hover reveals the rules (RULES 12): every part of the kit says what it is, what it gives, what it costs and what a press does */
  {
    const KRd = await import("../scripts/features/pf2e-rail/kits/read.mjs");
    const html = "<p><strong>Requirements</strong> You have panache.</p><hr /><p>You make an incredibly graceful attack. Make a Strike. If it misses, you deal half your @UUID[Compendium.pf2e.x]{precise strike} damage to the target.</p>";
    ok(KRd.gistOf(html) === "If it misses, you deal half your precise strike damage to the target." && !/@UUID|<|Requirements/.test(KRd.rulesText(html).replace(/^Requirements/, "")), "a finisher's row line is what it does (not its requirement, its flavour or the bare Strike), and its rules are plain words");
    const k = { ...KITS.panache, precise: 3, finisher: { id: "all|finisher|fin", list: [{ value: "confident", name: "Confident Finisher", armed: false, cost: 1, gist: "If it misses, half damage.", text: "Requirements: You have panache. Make a Strike." }] } };
    const bar = KV.KITBAR(k, t), out = KV.KITBAR({ ...k, on: false }, t), drawer = KV.KITPANEL(k, "finishers", t);
    const tip = (h, sel) => (new RegExp(`<[^>]*${sel}[^>]*title="([^"]*)"|<[^>]*title="([^"]*)"[^>]*${sel}`).exec(h) ?? []).slice(1).find(Boolean) ?? "";
    ok(/\+3d6/.test(tip(bar, "is-flame")) && /Press/.test(tip(bar, "is-flame")) && /bravado/.test(tip(out, "is-flame")), "the flame's tooltip says what it gives (Precise Strike, the finisher's dice), how it is gained and what a press does");
    ok(/agile or finesse/.test(tip(bar, "gph-kv")) && /3d6/.test(tip(bar, "gph-kv")) && /attack actions/.test(tip(bar, "is-fincount")) && /\+3d6/.test(tip(bar, "is-fincount")), "Precise Strike's and the finishers' tooltips carry their rules and costs");
    ok(drawer && /class="gph-klead">[^<]*\+3d6/.test(drawer.body) && /class="gph-kfin-g">If it misses/.test(drawer.body) && /title="Confident Finisher · 1 action\nRequirements: You have panache[^"]*\+3d6[^"]*attack actions[^"]*arm Confident Finisher/.test(drawer.body) && /class="gph-kc"/.test(drawer.body), "each finisher in the drawer carries its cost, the line of rules it plays by, and the whole of them with what a press does on hover");
    ok(!/data-tooltip=/.test(bar + drawer.body), "tooltips ride `title` (the host makes them Foundry's data-tooltip-text), never data-tooltip");
    /* every part in the kits' tooltip class, its first line the head (gph-ktip, a line per fact) */
    const titled = [...(bar + drawer.body + out).matchAll(/<(?:button|span)\b[^>]*\btitle="[^"]*"[^>]*>/g)].map((m) => m[0]);
    ok(titled.length === 3 + 3 + 1 && titled.every((h) => /data-tooltip-class="gph-ktip"/.test(h)), "every Panache part (the flame, Precise Strike, the finishers' count, each finisher) is Foundry's tooltip in the kits' class");
    ok(/^Panache · until spent\n/.test(tip(bar, "is-flame")) && /^Panache · out\n/.test(tip(out, "is-flame")) && /^Panache · ends next turn\n/.test(tip(KV.KITBAR({ ...k, brief: true }, t), "is-flame")), "the flame's hover heads with its state: until spent, ends next turn, out");
    const lvl = { ...k, level: 5, finisher: { ...k.finisher, list: [{ ...k.finisher.list[0], half: true, armed: true }, { value: "bleeding", name: "Bleeding Finisher", armed: false, cost: 1, gist: "Persistent bleed.", text: "Make a Strike." }] } };
    const lbar = KV.KITBAR(lvl, t), ldrawer = KV.KITPANEL(lvl, "finishers", t).body;
    ok(/^Precise Strike \+3 · level 5\n/.test(tip(lbar, "gph-kv")) && /Confident Finisher still deals half of it on a miss \(half of 3d6\)/.test(tip(lbar, "gph-kv")) && !/half/.test(tip(bar, "gph-kv")), "Precise Strike's hover gives its number at the character's level, and a half-on-a-miss finisher's share");
    ok(/Confident Finisher · 1 action · Armed/.test(tip(lbar, "is-fincount")) && /Bleeding Finisher · 1 action · Persistent bleed\./.test(tip(lbar, "is-fincount")), "the finishers' count lists each finisher, its cost, which is armed and what it does");
    ok(/title="Confident Finisher · 1 action · Armed\n[^"]*On a miss it deals half your Precise Strike damage \(half of 3d6\)/.test(ldrawer) && !/title="Bleeding Finisher[^"]*On a miss/.test(ldrawer), "Confident Finisher's row says the half it deals on a miss; the others do not");
  }
  ok(/panacheFor\(model\) \{[\s\S]{0,200}this\.subj\?\.role === "gm" \|\| !actor\?\.isOwner/.test(host), "the instrument plays only on the character's own rail (never the GM's, never another player's)");
});

/* ══ the watcher ═══════════════════════════════════════════════════════ */

await section("Aim's card and the deed: presented, locked on PF2e's answer, let go by the shot", async () => {
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const { HOLD, HOLD_STAGES, CARD } = await import("../scripts/features/pf2e-rail/kits/hold.mjs");
  ok(/^--gl-d-/.test(HOLD.length) && 0 < HOLD.focus && HOLD.focus < HOLD.lock && HOLD.lock < HOLD.settle && HOLD.settle < HOLD.land && HOLD.land <= 1, "Aim's steps are in order (focus, lock, settle, land), within one motion-token length");
  ok(["--gl-d-quick", "--gl-d-brisk", "--gl-d-swift", "--gl-d-move", "--gl-d-glide", "--gl-d-reveal"].includes(HOLD.length), `Aim's answer is brief (${HOLD.length}): an instrument's answer, never a splash`);
  ok(HOLD_STAGES.join() === "present,hold", "a press is presented, then held");
  const css = read("styles/pf2e-rail.css");
  const pct = (name) => [...(css.match(new RegExp(`@keyframes ${name} \\{[\\s\\S]*?\\} \\}`))?.[0] ?? "").matchAll(/(\d+)%/g)].map((m) => +m[1]);
  const P = (x) => Math.round(x * 100);
  for (const [kf, at] of [["gph-mcface", "focus"], ["gph-mcface", "lock"], ["gph-mcret", "focus"], ["gph-mcret", "lock"], ["gph-mcret", "settle"], ["gph-mchold", "lock"], ["gph-mchold", "settle"], ["gph-mcview", "settle"], ["gph-mcimg", "settle"], ["gph-mcx", "lock"], ["gph-mctag", "lock"]])
    ok(pct(kf).includes(P(HOLD[at])), `${kf} stops on HOLD.${at} (${pct(kf)})`);
  ok(css.includes(`.gph-kmc { --gph-hlen: var(${HOLD.length}); --gph-mc-h: ${CARD.rest}px; --gph-mc-hx: ${CARD.scope}px;`) && /100% \{ height: 22px; box-shadow:/.test(css) && css.includes(`var(--gph-mc-lock, ${HOLD.lock})`)
    && /setProperty\("--gph-mc-lock", String\(HOLD\.lock\)\)/.test(read("scripts/features/pf2e-rail/drive.mjs")), "the card's length and its two sizes are HOLD's and CARD's, and the drive writes the lock from the table");
  ok(eq(kitCues("aim", { long: true }), [["hold", HOLD.lock]]) && eq(kitCues("aim"), [["aim", 0]]), "the card locks on the mark, heard; from the sheet the gauge clicks");
  ok(!/gph-h(?:b|ring|plate|tick|flash)\b/.test(css) && !/\.gph-khold\b/.test(css), "no object rises for Aim: the card is the rail's strip, grown");
  for (const s of ["draw", "hold", "loose", "deed", "cut"]) ok(existsSync(ROOT + `assets/pf2e-rail/kits/${s}.wav`) && existsSync(ROOT + `tools/fixtures/pf2e-kit-sounds/${s}.json`), `the ${s} sound ships with its recipe`);

  /* the reader: SF2e's Effect: Aim and its TokenMark */
  const aimFx = (id, uuid) => fx(id, "aim", { system: { rules: [{ key: "TokenMark", slug: "aim", ...(uuid ? { uuid } : {}) }] } });
  const withAim = (e) => { const a = aaron(rifle([FIRE_ROUND], 0), { effects: e ? [e] : [] }); a.itemTypes.effect.forEach((x) => { x.sourceId = "Compendium.x.Item.aim"; }); return KR.kitOf(a, { loc }); };
  const k0 = withAim(null), k1 = withAim(aimFx("e1", "Scene.s.Token.t1"));
  ok(!k0.aim.on && !k0.aim.at && k1.aim.on && k1.aim.effect === "e1" && k1.aim.at?.uuid === "Scene.s.Token.t1", "Aim is on while Effect: Aim stands, and its mark is the token its TokenMark names");
  const markOf = (u) => (u === "Scene.s.Token.t1" ? { name: "Ogre", img: "ogre.webp" } : null);
  const v = KR.aimed(k1, { markOf, loose: "e1" }), w = KR.aimed(k1, { markOf, loose: "e0" });
  ok(v.aim.at.name === "Ogre" && v.aim.at.img === "ogre.webp" && v.aim.loosed && !w.aim.loosed, "the mark's face and name are the host's to resolve; the breath is let go only for the Aim it was let go on");
  ok(KR.aimed(KITS.panache, { markOf }) === KITS.panache && KR.aimed(k1, { hold: { stage: "present" } }).hold?.stage === "present", "only the chamber is aimed, and a press in flight rides the kit to the view");
  ok(KR.ruleOf({ system: { description: { value: "<p>Mark <strong>one</strong> foe.</p><p>See @UUID[Compendium.x.Item.y]{Effect: Aim}; deal [[/r 1d6]]{1d6 precision} &amp; more @Check[stealth].</p>" } } }) === "Mark one foe. See Effect: Aim; deal 1d6 precision & more ."
    && KR.ruleOf({ system: { description: { value: "" } } }) === null && KR.ruleOf(null) === null && KR.ruleOf({ system: { description: { value: `<p>${"word ".repeat(200)}</p>` } } }).length <= 321, "an item's rules text is read as plain words: tags dropped, links and rolls by their labels, cut near its limit");
  const sn0 = KR.kitOf(KIT_SNIPER().actor, { loc });
  ok(/^You steady/.test(sn0.aim.rule ?? "") && /^One Shot, One Kill When you roll Stealth/.test(sn0.deed.rule ?? "") && sn0.deed.from === "Way of the Sniper", "Aim's and the deed's hover tips read the items' own rules text (the deed's from the feat that grants its toggle)");

  /* the beats */
  const shot = (k, extra = {}) => ({ ...k, loaded: undefined, remaining: 0, spent: true, aim: { ...k.aim, ...extra } });
  const loaded = { ...k1, loaded: { name: "x", short: "x" }, remaining: 1 };
  ok(eq(kitMoments(loaded, shot(k1)), ["fire", "loose"]), "the shot taken while aimed lets the held breath go");
  ok(eq(kitMoments({ ...loaded, aim: { ...loaded.aim, loosed: true } }, shot(k1, { loosed: true })), ["fire"]), "a second shot on the same Aim lets nothing go");
  ok(eq(kitMoments(k0, k1), ["aim"]) && eq(kitMoments(k1, { ...k1, aim: { ...k1.aim, effect: "e2" } }), ["aim"]) && eq(kitMoments(k1, k0), ["unaim"]) && eq(kitMoments({ ...k1, aim: { ...k1.aim, loosed: true } }, k0), ["unaim"]), "a new Aim, or a new mark, settles the hold; its end lets the card go (unaim), quietly");
  const dk = (on) => ({ ...k0, deed: { ...k0.deed, on } });
  ok(eq(kitMoments(dk(false), dk(true)), ["deed"]) && eq(kitMoments(dk(true), dk(false)), ["cut"]), "the deed armed is struck in, spent is cut");
  ok(KR.deedSpends({ type: "damage-roll", domains: ["strike-damage"], options: ["one-shot-one-kill"] }) && !KR.deedSpends({ type: "attack-roll", domains: ["strike-attack-roll"], options: ["one-shot-one-kill"] })
    && !KR.deedSpends({ type: "damage-roll", domains: ["strike-damage"], options: [] }) && !KR.deedSpends(null), "the deed is spent by a hit's damage carrying it, never by the attack roll or a Strike without it");
  const a = strip(src["act.mjs"]);
  ok(/!deedSpends\(ctx\)\) return;[\s\S]{0,160}diceSettled\(message\)\.then\(async \(\) => \{[\s\S]{0,120}onDeedSpent\?\.\(actor, message\)[\s\S]{0,120}if \(writesFor\(actor\)\) await setToggle\(actor, deed\.id, false\);/.test(a), "the deed's spend is heard after the dice land, and turned off by one client");
  ok(/export function watchKits\(\{ stream = false, onDeedSpent = null, onSave = null \} = \{\}\) \{\s*if \(stream\) return;/.test(a) && /deedSpent\(actor, message = null\) \{\s*if \(this\.stream \|\| !actor \|\| this\.subj\?\.role === "gm" \|\| this\.subj\?\.actor\?\.id !== actor\.id\) return;/.test(host), "the hero plays on the character's own rail, never on the stream login");
  ok(/if \(message && !echoVisible\(message, \{ userId: game\.user\.id, stream: this\.stream \}\)\) return;\s*playDeedHero\(this, this\.model\?\.kit, message\);/.test(host) && /onDeedSpent: \(actor, message\) => host\?\.deedSpent\(actor, message\)/.test(read("scripts/features/pf2e-rail/index.mjs")) && /spendCause\(game\.messages[^\n]*visible: \(m\) => echoVisible\(m,/.test(host), "a damage roll or a finisher this viewer may not see never decides a hero beat, and the hero is handed the message it may see");
  ok(/if \(mo\.kit\?\.includes\("loose"\)\) playLoose\(this\);/.test(host), "the shot taken while aimed sends its tracer down Aim's card");

  /* the view */
  const lens = KV.KITBAR(KR.aimed(k1, { markOf }), t), held = KV.KITBAR(KR.aimed(k1, { markOf, hold: { stage: "present", name: "<Ogre>", img: "ogre.webp" } }), t);
  ok(/<button type="button" class="gph-kp is-lens is-aim on"[^>]*>(?:(?!<img)[\s\S])*?gph-kticks/.test(lens) && /class="gph-kmc" data-hold data-stage="on" title="[^"]*" data-tooltip-class="gph-ktip">[\s\S]*?<img src="ogre\.webp"[\s\S]*?gph-kmc-ret[\s\S]*?<b>Ogre<\/b>/.test(lens), "the lens holds the scope in its ticks; the card holds the mark's face in the reticle and names it while Aim stands");
  const loosedTag = KV.KITBAR(KR.aimed(k1, { markOf, loose: "e1" }), t);
  ok(/class="gph-kmc" data-hold data-stage="loosed"[\s\S]*?<b>Ogre<\/b>/.test(loosedTag) && !/gph-kmc/.test(KV.KITBAR(k0, t)), "the shot leaves the name in hairline; with no Aim there is no card");
  const hold = held.slice(held.indexOf('class="gph-kmc"') - 20, held.indexOf('class="gph-kmc-trace"'));
  ok(!/<button/.test(hold) && /&lt;Ogre&gt;/.test(hold) && /data-stage="present">/.test(hold), "the card in flight names the mark, escaped, with nothing to press and no tip (it is a press being answered)");

  /* the hover (RULES §12, one rule for the suite): every part says its whole rule in Foundry's tooltip */
  const pk = KV.KITBAR({ ...KR.aimed(k1, { markOf }), deed: { id: "d", label: "One Shot, One Kill", on: true, rule: "Deal <more>." }, aim: { ...KR.aimed(k1, { markOf }).aim, rule: "Mark <one>." } }, t);
  const tipOf = (re) => (pk.match(new RegExp(`<(?:button|div) [^>]*class="${re}[^"]*"[^>]*>`))?.[0] ?? "");
  const parts = [tipOf("gph-kp is-lens is-aim"), tipOf("gph-kslot"), tipOf("gph-kp is-lens is-reload"), tipOf("gph-kp is-lens is-deed"), tipOf("gph-kmc")];
  ok(parts.every((b) => / title="[^"]+"/.test(b) && /data-tooltip-class="gph-ktip"/.test(b) && !/data-tooltip=/.test(b)), "the lens, the slot, Reload, the deed and Aim's card each say their rule through Foundry's tooltip (title, made data-tooltip-text by the host, in gph-ktip)");
  ok(/Mark &lt;one&gt;\./.test(parts[0]) && /Mark &lt;one&gt;\./.test(parts[4]) && /Deal &lt;more&gt;\./.test(parts[3]) && !/<one>|<more>/.test(pk), "the tips carry the items' rules text, escaped");
  ok(/Ogre/.test(parts[0]) && /Until your next turn/.test(parts[0]) && /Held for your next shot/.test(parts[0]) && /In the chamber: /.test(parts[1]) && /Reserve: \d+ rounds/.test(parts[1]) && parts[1].match(/title="[^"]*"/)[0] === parts[2].match(/title="[^"]*"/)[0] && /Spent by: /.test(parts[3]) && parts.every((b) => /Press: /.test(b)), "each tip says the part's numbers (mark, how long, breath, round, reserve, reload cost) and what a press does");
  ok(!/gph-kpk|gph-kpeeks|data-kpk/.test(pk + css) && !/KPEEK/.test(src["view.mjs"]), "no custom hover panel: the kit's hover is Foundry's tooltip alone");
  for (const k of Object.keys(lang).filter((x) => x.startsWith("GLRAIL.kit.chamber.pk"))) ok(!Object.keys(lang).some((y) => y.startsWith(`${k}.`)), `${k} heads no other key (the lang file dies whole)`);

  /* the press, driven */
  const A = await import("../scripts/features/pf2e-rail/kits/act.mjs");
  const say = console.warn; console.warn = () => {};
  const stand = (opts = {}, targets = 1) => {
    const sn = KIT_SNIPER(() => null, { loaded: "fire", lag: 5, ...opts });
    globalThis.game = { settings: { get: () => 0 }, combat: null, i18n: { localize: (x) => x, format: (x) => x }, user: { targets: new Set(targets ? [sn.mark] : []) }, pf2e: { rollItemMacro: async () => null } };
    globalThis.ui = { notifications: { info() {} } };
    globalThis.fromUuid = async () => sn.aimSource();
    const host = { subj: { actor: sn.actor }, root: null, kitBusy: false, aimHold: null, held: false, spent: [], denied: 0, renders: 0, stages: [],
      get model() { return { kit: KR.kitOf(sn.actor) }; }, nameOf: (tk) => tk.name, render() { this.renders++; this.stages.push(this.aimHold?.stage ?? null); },
      deny() { this.denied++; }, spendCtx: () => ({}), spend(cost) { this.spent.push(cost); } };
    return { sn, host, btn: { getAttribute: () => null } };
  };
  try {
    {
      const { sn, host, btn } = stand();
      const going = A.kitPress(host, "aim", btn, {});
      ok(host.aimHold?.stage === "present" && host.stages[0] === "present" && !KR.kitOf(sn.actor).aim.on, "a press presents the hold before PF2e has answered, and marks nothing");
      await going;
      const k = KR.kitOf(sn.actor);
      ok(k.aim.on && k.aim.at?.uuid === sn.mark.document.uuid && host.aimHold?.stage === "hold" && host.spent.join() === "1", "PF2e's answer settles the hold on the creature targeted, and Aim's action is spent");
    }
    {
      /* a token the GM hid from this viewer: the press presents a faceless card, never its art */
      const { sn, host, btn } = stand();
      host.markOf = () => null;
      sn.mark.document.texture = { src: "ogre.webp" };
      const going = A.kitPress(host, "aim", btn, {});
      ok(host.aimHold?.stage === "present" && host.aimHold.name === "" && host.aimHold.img === null, "Aim at a token hidden from this viewer presents a faceless card (host.markOf's rule), never the token's art or name");
      await going;
    }
    {
      const { host, btn } = stand({}, 0);
      await A.kitPress(host, "aim", btn, {});
      ok(host.denied === 1 && !host.aimHold && !host.spent.length, "no target, or several: nothing rises, the press is denied");
    }
    {
      const { sn, host, btn } = stand({ failAim: true });
      await A.kitPress(host, "aim", btn, {});
      ok(host.denied === 1 && !host.spent.length && !KR.kitOf(sn.actor).aim.on, "PF2e marks nothing: the hold backs off, no action spent");
    }
  } finally { console.warn = say; }
  ok(/if \(this\.aimHold && mo\.kit\?\.length\) mo\.kit = mo\.kit\.filter\(\(b\) => b !== "aim"\)/.test(host), "a diff never settles the hold: only PF2e's answer to the press does");
  ok(/setTimeout\(\(\) => \{\s*if \(host\.aimHold !== hold\) return;\s*playKitSound\("hold"\);[\s\S]{0,200}host\.scope\?\.play\(host\.root, "glint"[\s\S]{0,200}\}, ms \* HOLD\.lock\);/.test(a), "the glint fires on HOLD.lock, measured on the card as it stands then, and only while that press still stands");

  ok(/const at = deedTarget\(message\);\s*const face = \(at \? host\.markOf\?\.\(at\) : kit\.aim\?\.on \? kit\.aim\.at : null\) \?\? null;/.test(a),
    "the kill card shows the creature the hit names as this viewer may see it, faceless when it is hidden from them; Aim's mark stands in only for a hit that names no creature");
  /* the deed's hero beat: the kill card (RULES §12) */
  const { DEED_HERO, deedDamage, deedTarget } = await import("../scripts/features/pf2e-rail/kits/deed.mjs");
  const { KIT_HEROES } = await import("../scripts/features/pf2e-rail/kits/moments.mjs");
  const steps = ["rise", "still", "shot", "impact", "tally", "fold"].map((x) => DEED_HERO[x]);
  ok(steps.every((x, i) => x > 0 && x < 1 && (!i || x > steps[i - 1])), "the hero's steps are in order inside one length");
  ok(DEED_HERO.length === "--gl-d-splash" && css.includes(".gph-kkc { --gph-dhlen: var(--gl-d-splash);"), "the hero is one splash length (720 ms, tier-scaled): 400-900 ms, and the stylesheet plays it from the same token");
  for (const [kf, at] of [["gph-kkall", "rise"], ["gph-kkall", "impact"], ["gph-kkall", "fold"], ["gph-kkface", "rise"], ["gph-kkface", "still"], ["gph-kkface", "impact"], ["gph-kkret", "rise"], ["gph-kkret", "still"], ["gph-kkret", "impact"],
    ["gph-kkx", "impact"], ["gph-kktrace", "shot"], ["gph-kktrace", "impact"], ["gph-kkn", "impact"], ["gph-kkn", "tally"]])
    ok(pct(kf).includes(P(DEED_HERO[at])), `${kf} stops on DEED_HERO.${at} (${pct(kf)})`);
  ok(eq(kitCues("kill"), [["hold", DEED_HERO.still], ["slam", DEED_HERO.impact], ["stamp", DEED_HERO.tally]]) && KIT_HEROES.includes("kill") && !KIT_BEATS.includes("kill"), "the hero is heard on its steps, and is never a beat a diff could play");
  ok(deedDamage({ rolls: [{ total: 26.6 }] }) === 27 && deedDamage({ rolls: [] }) === null && deedDamage(null) === null && deedTarget({ flags: { pf2e: { context: { target: { token: "Scene.s.Token.t" } } } } }) === "Scene.s.Token.t" && deedTarget({}) === null, "the hero reads the damage dealt and the token hit off the message, or nothing");
  const { deedPrecision } = await import("../scripts/features/pf2e-rail/kits/deed.mjs");
  ok(deedPrecision({ rolls: [{ formula: "{(3d8 + 1d6[precision] + 4)[piercing]}" }] }) === "1d6" && deedPrecision({ rolls: [{ formula: "{(1d6[precision] + 1d6[precision] + 2d8)[piercing]}" }] }) === "2d6" && deedPrecision({ rolls: [{ formula: "2d8+4" }] }) === null && deedPrecision(null) === null, "the kill card notes the deed's own precision dice from the damage formula, or nothing");
  const precCard = KV.KILLCARD({ label: "x", dmg: 27, prec: "<1d6>" }, "info", t);
  ok(/class="gph-kkc-n"><b><\/b><em>damage<\/em><\/span><span class="gph-kkc-p">incl\. &lt;1d6&gt; precision<\/span>/.test(precCard) && !/gph-kkc-p/.test(KV.KILLCARD({ label: "x", dmg: 27 }, "info", t)) && /prec: deedPrecision\(message\)/.test(a), "the card shows the hit's total, rolled up, with the precision dice noted small under it (escaped)");
  ok(/\.gph-kkc-p \{[^}]*font-size: var\(--gl-is-t-meta\)/.test(css), "the precision note is the rail's meta type (never under 11px)");
  /* Aim ending: a short beat, no slab */
  ok(/const was = this\.model, aimCard = this\.root\?\.querySelector\("\.gph-kholdw"\) \?\? null;/.test(host) && /if \(mo\.kit\?\.includes\("unaim"\)\) D\.aimEnds\(this\.root, aimCard\);/.test(host), "when Aim ends, the card drawn before the redraw lets go of the mark");
  const drvA = read("scripts/features/pf2e-rail/drive.mjs"), ends = drvA.slice(drvA.indexOf("export function aimEnds("), drvA.indexOf("\n}", drvA.indexOf("export function aimEnds(")));
  ok(/old\.isConnected/.test(ends) && /removeAttribute\("data-tooltip-text"\)/.test(ends) && /setTimeout\(\(\) => old\.remove\(\), token\(root, "--gl-d-move"/.test(ends), "the leaving card carries no tooltip and takes itself away after one beat");
  const endCss = css.slice(css.indexOf("/* Aim ended (drive.mjs aimEnds"), css.indexOf("/* One Shot, One Kill: one slab topped"));
  ok(/gph-mcend var\(--gl-d-move\)/.test(endCss) && !/font-size|background: var\(--gph-kt\)/.test(endCss) && [...endCss.matchAll(/@keyframes [a-z-]+ \{((?:[^{}]*\{[^}]*\})*)\s*\}/g)].every(([, b]) => [...b.matchAll(/([a-z-]+)\s*:/g)].every(([, p]) => ["clip-path", "opacity", "filter", "transform", "scale"].includes(p))), "Aim's end is quiet: the strip wipes off on the cut, the corners spring open, by clip, opacity and transform; no slab");
  ok(/@keyframes gph-mcrise \{ from \{ opacity: 0; clip-path:/.test(css) && /@keyframes gph-mcopen \{ from \{ clip-path:/.test(css) && !/@keyframes gph-mc(rise|open) \{[^}]*(height|width):/.test(css), "Aim's card rises by its clip, never its box");
  const hero = KV.KILLCARD({ label: "One <Shot>", name: "<Ogre>", img: "ogre.webp", dmg: 27 }, "info", t);
  ok(/class="gph-kherow" data-tone="info" aria-hidden="true"/.test(hero) && /One &lt;Shot&gt;/.test(hero) && /&lt;Ogre&gt;/.test(hero) && /--gph-kdmg: 27/.test(hero) && !/<button/.test(hero) && !/gph-kkc-n/.test(KV.KILLCARD({ label: "x" }, "info", t)), "the kill card is the deed's name, the face and the damage, escaped, nothing to press; no damage, no numeral");
  const heroCss = css.slice(css.indexOf("/* ── the deed's hero (kits/deed.mjs"), css.indexOf("/* the sniper's light (kits/scope.mjs)"));
  const sizes = [...heroCss.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/font-size: ([^;]+);/g)].map((m) => m[1]);
  ok(heroCss.length > 1000 && !/#[0-9a-f]{3,6}\b/i.test(heroCss) && !/font-style: italic/.test(heroCss) && sizes.filter((x) => !/^var\(--gl-is-t-/.test(x)).join() === "34px", `no poster (RULES §12): the hero's words are the rail's type sizes, the damage numeral the one exception, and it paints in tokens only (${sizes})`);
  ok(/Date\.now\(\) - this\.deedAt < 3000 && mo\.kit\?\.length\) mo\.kit = mo\.kit\.filter\(\(b\) => b !== "cut"\)/.test(host) && /this\.aimHold \|\| Date\.now\(\) < this\.heroUntil\) \{/.test(host), "the rail's redraw waits for the hero, and the deed it spent is not cut twice");
  ok(!/(this|host)\.heroAt\s*=[^=>]/.test(host + src["act.mjs"]), "the deed's time is its own field: never written over the host's heroAt(), which a Hero Point's light reads");
  ok(/card\.style\.setProperty\("--gph-kox"/.test(read("scripts/features/pf2e-rail/drive.mjs")) && /transform-origin: var\(--gph-kox, 50%\) var\(--gph-koy, 100%\)/.test(css), "the card folds into the deed's own press, measured");

  /* the sniper's light (kits/scope.mjs) */
  const sc = read("scripts/features/pf2e-rail/kits/scope.mjs"), scs = strip(sc);
  const declared = [...sc.matchAll(/uniform \w+ (u[A-Z]\w*);/g)].map((m) => m[1]);
  ok(declared.length === 8 && declared.every((u) => new RegExp(`"${u}"`).test(scs) && new RegExp(`u\\.${u}\\b`).test(scs)), `every uniform the scope declares is looked up and written (${declared})`);
  ok(/Surfaces\.register\(/.test(scs) && /this\.ladder\.allows\("burst"\)/.test(scs) && /Budget\.claimMotion\(`\$\{FEATURE_ID\}\.scope`, true\)/.test(scs) && /Budget\.claimMotion\(`\$\{FEATURE_ID\}\.scope`, false\)/.test(scs) && /this\.surface\?\.use\(\);\s*gl\.uniform1f\(u\.uT, k\)/.test(scs),
    "the scope is registered with Surfaces, shed with the kits' hero light, claims motion only while it draws, and is used before each draw");
  ok(!/(?<![.\w])(?:game|ui|Hooks|foundry|canvas)\./.test(scs), "the scope reaches no world: the preview plays the shipped one");
  ok(/exp\(-abs\(q\.y\) \/ \(0\.8 \* d\)\)/.test(sc) && /exp\(-dist \/ \(0\.6 \* d\)\)/.test(sc), "the streak and the tracer are device-pixel hairlines");
  ok(/\.gph-kkc:not\(\[data-gl\]\) \.gph-kkc-trace/.test(css) && /\.gph-kmc:not\(\[data-gl\]\) \.gph-kmc-trace/.test(css) && /\.gph\[data-folded\] \.gph-rscope \{ display: none; \}/.test(css), "where WebGL cannot play, the cards keep their CSS line; nothing of the scope on a folded rail");
});

/* ══ the monk's instrument (DRAFT) ═════════════════════════════════════ */

await section("the monk's instrument: rail parts, press and answer, and nothing of the target", async () => {
  const m = KR.kitOf(vital(true), { loc, party });
  ok(m.stances?.length === 2 && m.stances[0].on && !m.stances[1].on && m.stance.id === "ti", "the drawer has a slab for every stance the character knows, the held one lit");
  const d = KV.KITPANEL(m, "stances", t, { stances: {} });
  ok(d && !d.bare && d.title === lang["GLRAIL.kit.monk.label"], "the stances open in a rail drawer (a title bar, a close), never an object");
  ok(/data-stance="ti" data-kit="noop"[^>]*aria-current="true"/.test(d.body) && /data-stance="cr" data-kit="stance:cr"/.test(d.body), "the held stance is no press; another stance's slab is the press that takes it");
  const bar = KV.KITBAR(m, t);
  ok(bar.includes('data-kit="open:stances"') && /class="gph-kp is-lens is-stun on" data-kit="tog:damage\|stunning-blows\|sb:0" data-stun=""/.test(bar) && /class="gph-kp is-chip is-stun on"[^>]*data-stun=""/.test(d.body), "the gauge's stance slab opens the drawer; Stunning Blows is a lens on the gauge and a worded chip in the drawer, the toggle, lit while armed");
  ok(/data-stun="wait"/.test(KV.KITBAR({ ...m, stunAt: "wait" }, t)) && STUN_STATES.join() === "wait", "the chip is drawn waiting on its save from where the host says it stands");
  for (const at of [null, ...FLURRY_STEPS]) ok(KV.KITBAR({ ...m, flurryAt: at }, t).includes(`data-flurry="${at ?? ""}"`) && lang[`GLRAIL.kit.monk.slots.${at ?? "rest"}`], `Flurry's slots are drawn where they stand (${at ?? "rest"}), with their words`);
  /* the stamp's timing is one table */
  const css = read("styles/pf2e-rail.css"), at = Math.round(MONK.stamp.stamp * 100);
  const m0 = css.indexOf("/* ── the monk's instrument (DRAFT"), mcss = css.slice(m0, css.indexOf("@container gph (max-width: 1080px)", m0));
  for (const k of ["gph-kmwipe", "gph-kheld", "gph-kmark"]) ok(new RegExp(`@keyframes ${k} \\{[\\s\\S]*?\\b${at}% \\{`).test(mcss), `@keyframes ${k} stamps at ${at}% (MONK.stamp.stamp)`);
  ok(JSON.stringify(kitCues("stance", { long: true })) === JSON.stringify([["stance-stamp", MONK.stamp.stamp]]) && JSON.stringify(kitCues("stance")) === '[["stance-stamp",0]]', "the stamp is heard when the tag stamps");
  for (const st of STANCE_STAGES) ok(mcss.includes(`[data-stage="${st}"]`), `the stances' ${st} stage has no pose`);
  for (const st of FLURRY_STEPS) ok(mcss.includes(`[data-flurry="${st}"]`), `Flurry's ${st} step has no pose`);
  const frames = [...mcss.matchAll(/@keyframes (gph-[a-z0-9]+) \{((?:[^{}]*\{[^}]*\})*)\s*\}/g)];
  ok(frames.length >= 8, "the instrument's motion is keyframes in its own section");
  for (const [, name, body] of frames) for (const [, prop] of body.matchAll(/([a-z-]+)\s*:/g)) ok(["transform", "opacity", "animation-timing-function", "translate", "scale", "rotate"].includes(prop), `@keyframes ${name} animates ${prop}; the instrument moves by transform and opacity`);
  const bare = mcss.replace(/\/\*[\s\S]*?\*\//g, "");
  ok(!/\b\d+m?s\b/.test(bare), "a raw duration in the instrument's rules (every length is a --gl-d-* token)");
  ok(!/#[0-9a-f]{3,8}\b|rgba?\(/i.test(bare), "the instrument is the rail's inks: no raw colour");
  ok(!/mallet|board|seal|disc|(?<!gph-rk)bead|cord/i.test(bare + strip(src["view.mjs"]) + strip(src["monk.mjs"])), "no props: no board, mallet, seal, disc or bead is drawn (owner, rule 10)");
  /* the target: never read, never drawn */
  for (const f of ["read.mjs", "view.mjs", "act.mjs", "monk.mjs"]) ok(!/\bstunned\b/i.test(strip(src[f])) && !/condition/i.test(strip(src[f])), `kits/${f} reads a creature's condition: the HUD shows the monk's own state only`);
  const a = strip(src["act.mjs"]), fl = a.slice(a.indexOf("async function flurry("));
  ok(/slots\(host, "arm"\);[\s\S]*?const first = await strikeMessage[\s\S]*?await diceSettled\(first\);\s*host\.spend\([^\n]*\);\s*slots\(host, "one"\);[\s\S]*?const second = await strikeMessage[\s\S]*?await diceSettled\(second\);\s*slots\(host, "two"\);/.test(fl), "the press arms both slots; each fills only after its own Strike's message has posted and its dice have landed");
  ok(/if \(p\) \{ p\.stage = "present";[\s\S]*?fx = await applySelfEffect\(actor, item\);[\s\S]*?if \(here\) stampStance\(host, p\);/.test(a), "a press only presents the stance; it stamps HELD once PF2e has applied it");
  ok(/if \(this\.stancesBusy && mo\.kit\?\.length\) mo\.kit = mo\.kit\.filter\(\(b\) => b !== "stance"\)/.test(host) && /\} else if \(this\.stancesBusy\) \{[\s\S]{0,200}this\.held = true;/.test(host), "a diff never stamps a stance, and the drawer is not redrawn under the stamp");
  ok(/if \(o\.kit\?\.id === "monk"\) o\.kit = \{ \.\.\.o\.kit, flurryAt: this\.kitFlurry \?\? null, stunAt: this\.kitStun \?\? null \};/.test(host), "the host draws Flurry's slots from where they stand, so a redraw mid-Flurry keeps them");
  /* the Flurry, driven */
  const A = await import("../scripts/features/pf2e-rail/kits/act.mjs");
  globalThis.game = { settings: { get: () => 0 }, combat: null, i18n: { localize: (x) => x, format: (x) => x }, pf2e: { rollItemMacro: async () => null } };
  const run = async ({ outcomes = ["success", "success"], letGo = null, shown = true, armed = true, targets = ["T1", "T1"], ctx = null } = {}) => {
    const steps = [], beats = [], heroes = [], waits = [];
    const msg = (i) => ({ rolls: [{}], flags: { pf2e: { context: { outcome: outcomes[i], target: { token: targets[i] } } } } });
    let n = 0;
    const variant = { roll: async ({ callback }) => { const i = n++; if (letGo === i) return null; const mm = msg(i); callback?.({}, outcomes[i], mm); return {}; } };
    const actor = { id: "pc", uuid: "Actor.pc", items: { get: (id) => (id === "fl" ? { id: "fl", uuid: "x" } : null) }, system: { actions: [{ type: "strike", ready: true, item: { category: "unarmed", system: { traits: { value: [] } } }, variants: [variant, variant, variant] }] } };
    const h = { subj: { actor }, model: { kit: { ...m, stun: { ...m.stun, on: armed, dc: 21 } } }, root: null, kitBusy: false, _f: null, stunWatch: null,
      get kitFlurry() { return this._f; }, set kitFlurry(v) { this._f = v; steps.push(v ?? "rest"); },
      deny() { beats.push("deny"); }, spend() {}, spendCtx: () => ctx, beat: (x) => beats.push(x), degreeShown: () => shown,
      monkHero: (b, w) => heroes.push([b, w?.hit ?? null]), kitStunWait: (on) => waits.push(on) };
    await A.kitPress(h, "flurry", { getAttribute: () => null }, {});
    clearTimeout(h.stunWatch?.timer);
    return { steps, beats, n, heroes, waits, watch: h.stunWatch, h };
  };
  const two = await run();
  ok(two.steps.join() === "arm,one,two,rest" && two.n === 2, `a Flurry arms both slots, fills one per Strike, then clears (${two.steps})`);
  ok(two.heroes.map((x) => x.join(":")).join() === "strike:true,strike:true,flurry:", `each Strike plays its strike, and two shown hits fuse the slots (${two.heroes.map((x) => x.join(":"))})`);
  const gone = await run({ letGo: 1 });
  ok(gone.steps.join() === "arm,one,rest" && !gone.watch, `a second Strike let go clears the slots quietly and arms no watch (${gone.steps})`);
  const none = await run({ letGo: 0 });
  ok(none.steps.join() === "arm,rest" && none.n === 1, "a first Strike let go never rolls the second");
  /* Stunning Blows, PF2e's rule: both Strikes at one creature, EITHER hits; the save is the answer */
  const C = (o, tk) => ({ flags: { pf2e: { context: { outcome: o, ...(tk ? { target: { token: tk } } : {}) } } } });
  const H1 = { degreeShown: () => true };
  ok(A.stunThreat(H1, C("success", "a"), C("failure", "a"))?.shown && A.stunThreat(H1, C("failure", "a"), C("criticalSuccess", "a")) && !A.stunThreat(H1, C("failure", "a"), C("criticalFailure", "a"))
    && !A.stunThreat(H1, C("success", "a"), C("success", "b")) && A.stunThreat({ degreeShown: () => false }, C("success", "a"), C("success", "a"))?.shown === false
    && !A.stunThreat(H1, C("success"), C("success")) && !A.stunThreat(H1, C("success", "a"), C("success")) && !A.stunThreat(H1, C("success"), C("failure", "a")),
    "Stunning Blows threatens when both Strikes name one creature and either hits (a Strike with no target threatens nothing); a hit this viewer may not see still waits for the save, quietly");
  const one = await run({ outcomes: ["failure", "success"] });
  ok(one.watch?.actor === "Actor.pc" && one.watch.target === "T1" && one.watch.dc === 21 && one.watch.ttl === STUN_WATCH && one.waits.join() === "true" && !one.heroes.some(([b]) => b === "stun" || b === "flurry"),
    "one hit is enough: the chip waits for the save (the monk, the creature struck, his class DC); nothing lands from the Flurry itself");
  ok(!(await run({ armed: false })).watch && !(await run({ outcomes: ["failure", "failure"] })).watch && !(await run({ targets: ["T1", "T2"] })).watch, "no watch when Stunning Blows is down, both Strikes miss, or they struck two creatures");
  const hidden = await run({ shown: false });
  ok(hidden.watch && hidden.waits.length === 0, "a Flurry whose degrees this viewer may not see waits for the save without lighting the chip");
  /* the save: matched by origin and the stock note's `against:monk` (PF2e stores it as the save's DC slug), for the creature struck */
  const W = { actor: "Actor.pc", target: "Scene.s.Token.T1", dc: 21, at: 1000, ttl: STUN_WATCH };
  const SV = (o = {}) => ({ speaker: {}, flags: { pf2e: { context: { type: "saving-throw", domains: ["fortitude", "saving-throw"], origin: { actor: "Actor.pc" }, dc: { slug: "monk", value: 21 }, target: { token: "Scene.s.Token.T1" }, options: ["incapacitation", "item:trait:incapacitation", "self:type:npc"], outcome: "failure", ...o } } } });
  ok(A.isStunSave(W, SV(), 2000) && !A.isStunSave(W, SV({ domains: ["reflex", "saving-throw"] }), 2000) && !A.isStunSave(W, SV({ origin: { actor: "Actor.other" } }), 2000)
    && !A.isStunSave(W, SV({ dc: { value: 19 } }), 2000) && !A.isStunSave(W, SV({ target: { token: "Scene.s.Token.T9" } }), 2000) && !A.isStunSave(W, SV(), 1000 + STUN_WATCH + 1)
    && !A.isStunSave(null, SV(), 2000) && !A.isStunSave(W, { flags: { pf2e: { context: { type: "attack-roll" } } } }, 2000)
    && !A.isStunSave(W, SV({ options: ["self:type:npc"] }), 2000) && !A.isStunSave(W, SV({ target: null }), 2000) && !A.isStunSave({ ...W, target: null }, SV(), 2000),
    "the save Stunning Blows waits for is a Fortitude save from the note (incapacitation in its roll options), from the monk, against his class DC, by the creature struck, inside the watch; nothing else is (another Fortitude save against his DC, a save naming no creature)");
  ok(!A.isStunSave(W, SV({ dc: { value: 21 } }), 2000) && !A.isStunSave(W, SV({ dc: { slug: "class", value: 21 } }), 2000)
    && !A.isStunSave(W, { ...SV({ target: null }), speaker: { token: "T1" } }, 2000) && !A.isStunSave(W, SV({ target: { token: "Scene.other.Token.T1" } }), 2000)
    && !A.isStunSave({ ...W, target: "T1" }, SV({ target: { token: "Scene.other.Token.T1" } }), 2000),
    "an incapacitation Fortitude save from the monk whose DC only equals his class DC in number (no `against:monk`) is not the note's; the creature struck is matched by full token uuid, never by a token id another scene can share");
  /* what the chip says is what PF2e would show this viewer: the DC only
     where it shows DCs, the result only where it shows results, else only
     that a save was rolled */
  for (const [outcome, shown, dcs, beat, said] of [
    ["failure", true, true, "stun", "GLRAIL.kit.monk.stunLine"], ["criticalFailure", true, true, "stun", "GLRAIL.kit.monk.stunLineCrit"],
    ["failure", true, false, "stun", ""], ["criticalFailure", true, false, "stun", ""],
    ["success", true, true, "resist", "GLRAIL.kit.monk.stunResisted"], ["criticalSuccess", true, false, "resist", "GLRAIL.kit.monk.stunResisted"],
    ["failure", false, true, "resist", "GLRAIL.kit.monk.stunRolled"], ["success", false, false, "resist", "GLRAIL.kit.monk.stunRolled"]]) {
    const heroes = [], waits = [];
    const h = { stunWatch: { ...W, at: Date.now() }, model: { kit: { stun: { label: "Stunning Blows" } } }, root: null, rollShown: () => true, degreeShown: () => shown, dcShown: () => dcs, monkHero: (b, w) => heroes.push([b, w]), kitStunWait: (on) => waits.push(on) };
    const D0 = globalThis.document; globalThis.document = undefined;
    await A.stunSave(h, SV({ outcome }));
    globalThis.document = D0;
    const w = heroes[0]?.[1] ?? {}, text = beat === "stun" ? w.line : w.tag;
    ok(heroes.length === 1 && heroes[0][0] === beat && text === said && !h.stunWatch && waits.join() === "false" && (beat !== "stun" || (w.crit === (outcome === "criticalFailure") && w.word === "GLRAIL.kit.monk.stunLanded")),
      `a ${outcome} save, ${shown ? (dcs ? "result and DC shown" : "result shown, DC hidden") : "result hidden"}: ${beat} "${said}", and the watch is spent`);
  }
  {
    const heroes = [], h = { stunWatch: { ...W, at: Date.now() }, rollShown: () => false, degreeShown: () => false, monkHero: (b) => heroes.push(b), kitStunWait: () => heroes.push("wait") };
    ok(await A.stunSave(h, SV()) === false && !!h.stunWatch && heroes.length === 0 && /rollShown\(message\) \{ return !this\.stream && message\?\.isContentVisible === true; \}/.test(host),
      "a save this viewer may not see (blind, or a whisper not to them) says nothing, not even \"Save rolled\", and the watch keeps waiting");
  }
  {
    /* Foundry decides who sees a roll (isContentVisible): a GM sees a blind save Foundry shows them, so the watch answers it there */
    const body = /rollShown\(message\) \{ (return [^}]*) \}/.exec(host)?.[1];
    let shows = () => null;
    try { if (body) shows = new Function("message", body); } catch { /* not a method body: the pin below fails */ }
    ok(shows.call({ stream: false }, { blind: true, isContentVisible: true }) === true && shows.call({ stream: false }, { blind: true, isContentVisible: false }) === false && shows.call({ stream: true }, { isContentVisible: true }) === false
      && /degreeShown\(message\) \{ return this\.rollShown\(message\) && \(seesTruth\(\) \|\| metagame\("results"\)\); \}/.test(host),
      "a save's visibility is Foundry's isContentVisible (a GM's blind save is heard; the stream login never), and its degree adds the truth or \"show results\" on top");
  }
  /* in an encounter the wait ends with the Flurry's turn, not after a time */
  const inFight = await run({ outcomes: ["success", "failure"], ctx: { combat: { id: "c1", round: 2, turn: 3 }, key: "c1:2:3" } });
  ok(!(await run({ outcomes: ["success", "failure"], ctx: { combat: { id: "c1", round: 2, turn: 4 }, key: "c1:2:3" } })).watch, "a Flurry whose turn ended while its second Strike was up arms no watch for that turn");
  ok(inFight.watch?.ttl === Infinity && inFight.watch.combat === "c1" && inFight.watch.key === "c1:2:3" && !inFight.watch.timer, "in an encounter the chip waits for the save until the turn ends, with no time limit");
  {
    const waits = [], h = { stunWatch: { ...inFight.watch }, kitStunWait: (on) => waits.push(on) };
    const same = A.stunTurnEnded(h, { id: "c1", round: 2, turn: 3 }), other = A.stunTurnEnded(h, { id: "c9", round: 1, turn: 0 });
    const stillWaits = !!h.stunWatch, ended = A.stunTurnEnded(h, { id: "c1", round: 2, turn: 4 });
    const h2 = { stunWatch: { ...inFight.watch }, kitStunWait: () => {} }, h3 = { stunWatch: { ...one.watch }, kitStunWait: () => {} };
    ok(!same && !other && stillWaits && ended && !h.stunWatch && waits.join() === "false" && A.stunTurnEnded(h2, { id: "c1", round: 2, turn: 3 }, true) && !h2.stunWatch
      && !A.stunTurnEnded(h3, { id: "c1", round: 9, turn: 9 }) && !!h3.stunWatch,
      "the wait ends when the turn moves on or the encounter is gone; another encounter, the same turn, or a watch armed outside one leave it");
    ok(/for \(const h of \["updateCombat", "deleteCombat"\]\) this\.on\(h, \(c\) => \{ if \(this\.stunWatch\) stunTurnEnded\(this, c, h === "deleteCombat"\); \}\);/.test(strip(host)), "the host ends the wait on the combat's own updates");
  }
  ok(/onSave: \(message\) => host\?\.stunSave\(message\)/.test(read("scripts/features/pf2e-rail/index.mjs")) && /stunSave\(message\) \{ if \(this\.stream \|\| !this\.stunWatch\) return;/.test(strip(host)), "the save is heard on the rail whose own Flurry armed the watch, never on the stream login");
  /* the drawer rises once: a redraw of the same drawer stands still */
  const drv = read("scripts/features/pf2e-rail/drive.mjs");
  ok(/export function drawerAgain\(root, key, was\)[\s\S]{0,260}if \(key && key === was\) d\.classList\.add\("is-again"\)/.test(drv) && /\.gph-drawer\.is-again:not\(\.is-closing\) \{ animation: none; \}/.test(css)
    && /this\.drawnDrawer = D\.drawerAgain\(root, /.test(host), "a drawer redrawn in place (a stance stamping, PF2e answering under it) does not replay its rise");
  /* Signal Rule: at rest only the held stance is a filled tone */
  const rule = (sel) => { const i = css.indexOf(`${sel} {`); return i < 0 ? "" : css.slice(i + sel.length + 2, css.indexOf("}", i)); };
  ok(!/background: var\(--gph-kt\)/.test(rule(".gph-kp.is-stun.on")) && /--gph-kt-line/.test(rule(".gph-kp.is-stun.on")), "Stunning Blows armed is a tone outline, not a fill");
  ok(/background: var\(--gph-kt\)/.test(rule(".gph-kmhedge")) && !/background/.test(rule('.gph-kp.is-stun[data-stun="wait"]')) && /--gph-kt\)/.test(rule('.gph-kp.is-stun[data-stun="wait"]')), "Stunning Blows waiting is the full tone outline, never a fill; the tone fills only the card's edge when it lands");
  ok(!/var\(--gph-kt\)/.test(rule(".gph-kp.is-flurry:hover")) && !/background/.test(rule(".gph-kp.is-flurry")) && /background: var\(--gph-kt\)/.test(rule('.gph-kp.is-flurry:has(.gph-kslots:not([data-flurry=""]))')), "Flurry fills in the tone only while its Strikes are in flight, ink at rest and on hover");
  { const lit = (h) => (h.match(/class="gph-kp[^"]* on"/g) ?? []).join(" ");
    const g = lit(KV.KITBAR(m, t)), dr = lit(KV.KITPANEL(m, "stances", t, { stances: {} }).body);
    ok(g.split(" on\"").length - 1 === 2 && /is-sigil on/.test(g) && /is-stun on/.test(g) && dr.split(" on\"").length - 1 === 1 && /is-stun on/.test(dr), "at rest the lit presses are the held stance and the armed chip (outlined), nothing else"); }
});

/* ══ the hero beat (DRAFT; RULES 11) ═══════════════════════════════════ */
await section("the monk's beats: the instrument re-forms on the answer, qi in its light, shed and claimed, never on the stream", async () => {
  const H = await import("../scripts/features/pf2e-rail/kits/monk-hero.mjs");
  const { SHED_ORDER } = await import("../scripts/features/pf2e-rail/const.mjs");
  const css = read("styles/pf2e-rail.css"), tok = read("styles/gl-tokens.css");
  const hero = read(DIR + "monk-hero.mjs"), hs = strip(hero), a = strip(src["act.mjs"]);
  const msOf = (name) => { const m = tok.match(new RegExp(`${name}:\\s*calc\\((\\d+)ms`)) ?? tok.match(new RegExp(`${name}:\\s*(\\d+)ms`)); return m ? +m[1] : NaN; };
  const h0 = css.indexOf("/* ── the monk's beats (DRAFT"), hcss = css.slice(h0, css.indexOf("@container gph (max-width: 1080px)", h0));
  ok(h0 > 0, "the beats' stylesheet section exists");
  ok(H.HERO_BEATS.join() === "resist,strike,stance,flurry,stun" && H.HERO_BEATS.every((b) => H.HERO[b] && H.HERO_ANCHOR[b]), "every beat has a length and a part of the gauge it stands on");
  /* each beat's length is a token, scaled to the moment (RULES 11): a strike and a quiet tag small, the stun the largest */
  const len = Object.fromEntries(Object.entries(H.HERO).map(([b, s]) => [b, msOf(s.length)]));
  for (const [beat, spec] of Object.entries(H.HERO)) {
    ok(Number.isFinite(len[beat]) && Math.abs(len[beat] - spec.fallback) < 1, `beat ${beat}: ${spec.length} is a motion token and the fallback equals it (${spec.fallback} vs ${len[beat]})`);
    if (beat === "strike") ok(len[beat] >= 200 && len[beat] < 400, `a strike is a small beat (${len[beat]} ms)`);
    else ok(len[beat] >= 400 && len[beat] <= 900, `beat ${beat} lasts 400–900 ms (${len[beat]} ms)`);
    ok(new RegExp(`\\.gph-km[a-z]+[^{]*\\{[^}]*animation: [\\w-]+ var\\(${spec.length}\\)`).test(hcss.slice(hcss.indexOf(`.gph-kmhero.is-${beat}`))), `beat ${beat}: the stylesheet plays it on ${spec.length}`);
  }
  ok(len.strike < len.resist && len.resist < len.stance && len.flurry <= len.stance && len.stance < len.stun, `the beats are scaled to the moment (strike ${len.strike} < resist ${len.resist} < flurry ${len.flurry} ≤ stance ${len.stance} < stun ${len.stun})`);
  /* the fractions are the keyframes' stops */
  const P = (x) => `${Math.round(x * 100)}%`;
  const stops = (kf) => { const m = hcss.match(new RegExp(`@keyframes ${kf}\\s*\\{([\\s\\S]*?\\})\\s*\\}`)); return m ? [...m[1].matchAll(/(\d+)%/g)].map((x) => `${x[1]}%`) : []; };
  for (const [kf, at] of [["gph-kmhs-fill", H.HERO.stance.turn], ["gph-kmhs-sig", H.HERO.stance.turn], ["gph-kmhs-name", H.HERO.stance.turn], ["gph-kmhs-rule", H.HERO.stance.turn], ["gph-kmhs-hand", H.HERO.stance.fade],
    ["gph-kmhshot", H.HERO.strike.tip], ["gph-kmhf-sheen", H.HERO.flurry.fuse], ["gph-kmhf-tag", H.HERO.flurry.fuse], ["gph-kmhf-tag", H.HERO.flurry.fade],
    ["gph-kmhx-card", H.HERO.stun.open], ["gph-kmhx-card", H.HERO.stun.fold], ["gph-kmhx-ring", H.HERO.stun.open], ["gph-kmhr-tag", H.HERO.resist.fade]]) ok(stops(kf).includes(P(at)), `@keyframes ${kf} stops on ${P(at)} (kits/monk-hero.mjs HERO)`);
  ok(H.QI.strike.at === H.HERO.strike.tip && H.QI.stun.at === H.HERO.stun.open && H.QI.stance.at === 0, "the qi starts on its beat's step: the inhale with the stance, the sparks at the strike's tip, the rupture as the card opens");
  /* the stance's ghost is the gauge's own slab at its own size: no poster type */
  ok(/\.gph-kmhero \{[^}]*left: var\(--gph-hx\); top: var\(--gph-hy\); width: var\(--gph-hw\); height: var\(--gph-hh\)/.test(hcss) && /--gph-hw", px\(pr\.width\)/.test(hs) && /--gph-hh", px\(pr\.height\)/.test(hs), "a ghost stands on its part's own box, measured");
  const sizes = [...hcss.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/font-size: ([^;]+);/g)].map((x) => x[1].trim());
  ok(sizes.every((s) => /^var\(--gl-is-t-(meta|body|title|display)\)$/.test(s)) && !/calc\(var\(--gl-is-t-[a-z]+\) \*/.test(hcss), `the words are the rail's own type at its sizes, never scaled up (${[...new Set(sizes)]})`);
  /* keyframes move transform and opacity only, tokens only */
  for (const [, name, body] of hcss.matchAll(/@keyframes\s+([\w-]+)\s*\{([\s\S]*?\})\s*\}/g)) {
    const props = [...body.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]).filter((p) => p !== "animation-timing-function");
    ok(props.every((p) => p === "transform" || p === "opacity"), `@keyframes ${name} moves only transform and opacity (${[...new Set(props)]})`);
  }
  ok(!/\b\d+(\.\d+)?m?s\b(?![^(]*\))/.test(hcss.replace(/\/\*[\s\S]*?\*\//g, "").replace(/var\([^)]*\)/g, "")), "the beats' stylesheet writes no raw duration");
  ok(!/#[0-9a-f]{3,8}\b(?![\w-]*\s*\{)|rgba?\(/i.test(hcss.replace(/\/\*[\s\S]*?\*\//g, "").replace(/#tooltip/g, "")), "the beats' stylesheet writes no raw colour");
  const m0 = css.indexOf("/* ── the monk's instrument (DRAFT"), names = css.slice(m0, css.indexOf("@container gph (max-width: 1080px)", m0)).replace(/\/\*[\s\S]*?\*\//g, "");
  ok(!/text-overflow|white-space:\s*nowrap/.test(names), "a name in the monk's beats and drawer is printed whole: no ellipsis, no nowrap");
  ok(/\.gph-kmhero\.is-stance \{[^}]*width: max-content; min-width: var\(--gph-hw\)/.test(hcss) && /\.gph-kmhcard \{[^}]*width: max-content/.test(hcss), "the stance's ghost and the stun's card grow to their words rather than cutting them");
  ok(!/mallet|board|seal|disc|fist|cord/i.test(hcss + hs), "the beats are the rail's parts and the suite's card, never a prop");
  /* the qi: registered, shed, claimed only while drawing */
  ok(SHED_ORDER.includes("burst") && SHED_ORDER.includes("light"), "the rail sheds the qi (SHED_ORDER keeps light and burst)");
  ok(/Surfaces\.register\(/.test(hs), "the qi's context is registered with Surfaces");
  ok(/Budget\.ladder\(FEATURE_ID, SHED_ORDER\)/.test(hs) && /\.allows\("burst"\)/.test(hs), "the qi asks the rail's ladder before it draws");
  ok(/claimMotion\([^)]*true\)/.test(hs) && /claimMotion\([^)]*false\)/.test(hs), "the qi claims motion while it draws and lets go after");
  ok(/\.use\(\)/.test(hs), "the qi calls use() before it draws");
  ok(/this\.stopQi\(\);\s*clearTimeout\(this\.timer\); clearTimeout\(this\.stopTimer\);/.test(hs) && /this\.stopTimer = setTimeout\(/.test(hs), "a second beat mid-qi clears the first qi's fallback stop, so it never cuts the new qi short");
  ok(/const reformed = st \? host\.monkHero\?\.\("stance"[\s\S]*?if \(!reformed\) D\.kitBeat\(host\.root, "stance"\);/.test(a), "when the gauge's slab re-forms, the gauge's short form does not play again under it");
  ok(/\.gph-kit:is\(\.is-stance, \.is-flurry, \.is-stun\)::after \{ animation: none; \}/.test(css), "the gauge's shared sweep does not run under the monk's beats");
  const frag = hero.slice(hero.indexOf("const FRAG"), hero.indexOf("}`;", hero.indexOf("const FRAG")));
  for (const u of ["uDpr", "uT", "uMode", "uPow", "uSize", "uDir", "uBox", "uRule", "uTone", "uPaper"]) ok(frag.includes(`uniform `) && new RegExp(`uniform \\w+ ${u};`).test(frag) && new RegExp(`u\\.${u}|this\\.u\\.${u}`).test(hs), `the qi's ${u} is declared and written`);
  ok(/\/ uDpr/.test(frag), "the qi is drawn in device pixels (hairlines stay hairlines)");
  ok(!/\bgame\b|\bcanvas\.(?!width|height|getContext|remove|style|classList)|\bfoundry\b/.test(hs.replace(/["'`][^"'`]*["'`]/g, "")), "monk-hero.mjs reaches no world");
  ok(/has-qi/.test(hs) && /\.gph-kmheroes\.has-qi \.gph-kmhring \{ display: none; \}/.test(hcss), "without the qi (shed, no WebGL) the stun's rupture is the CSS ring");
  /* who plays it, and when */
  ok(/monkHero\(beat, words\) \{ if \(this\.stream \|\| !this\.root\) return 0;/.test(strip(host)), "host.monkHero plays nothing on the stream login");
  ok(/hero\.dataset\.t0 = /.test(hs) && /an\.currentTime = at/.test(hs), "a redraw seeks a playing beat back to where it stood, never replays it");
  ok(/monkHeroes\?\.attach\(/.test(host) && /monkHeroes\?\.dispose\(/.test(host), "the host re-attaches the beats' layer after a render and disposes it");
  const fl = a.slice(a.indexOf("async function flurry"), a.indexOf("/* ── the watcher"));
  ok(/await diceSettled\(first\);[\s\S]*?monkHero\?\.\("strike", \{ n: 1/.test(fl) && /await diceSettled\(second\);[\s\S]*?monkHero\?\.\("strike", \{ n: 2/.test(fl), "each strike plays after its own Strike's dice have landed");
  ok(/hit: shownHit\(host, first\)/.test(fl) && /hit: shownHit\(host, second\)/.test(fl), "a strike bursts only where this viewer may see that it hit");
  ok(/shownHit\(host, first\) && shownHit\(host, second\)\)[\s\S]*?monkHero\?\.\("flurry"/.test(fl), "the slots fuse only when both Strikes are shown hits");
  ok(!/monkHero\?\.\("stun"/.test(fl) && /export async function stunSave[\s\S]*?await diceSettled\(message\);[\s\S]*?if \(!host\.degreeShown\?\.\(message\)\) \{ host\.monkHero\?\.\("resist", \{ tag: t\("GLRAIL\.kit\.monk\.stunRolled"\) \}\); return true; \}[\s\S]*?host\.dcShown\?\.\(message\)[\s\S]*?monkHero\?\.\("stun"/.test(a), "the stun beat plays from the save PF2e rolled, once its dice land, only where this viewer may see its degree (else only \"Save rolled\"), naming the DC only where PF2e shows it; never from the Flurry");
  ok(/dcShown\(message\) \{ return !this\.stream && \(seesTruth\(\) \|\| metagame\("dcs"\)/.test(strip(host)), "the host shows the DC under seesTruth or PF2e's own \"show DCs\"");
  ok((a.match(/monkHero\?\.\("stance"/g) ?? []).length === 1 && /function stampStance[\s\S]*?monkHero\?\.\("stance"/.test(a), "the stance beat plays from PF2e's answer to the press, alone");
  ok(!/qi/.test(H.HERO_BEATS.join()), "a qi pip stays small: no beat of its own");
  ok(!/target|condition|stunned/i.test(hs.replace(/e\.target|event\.target/g, "")), "the beats read nothing of a creature");
  /* the markup */
  const st = H.heroMarkup("stun", { eyebrow: "<b>x</b>", word: "Landed", line: "Fortitude failed", crit: true });
  ok(!st.includes("<b>x</b>") && st.includes("&lt;b&gt;") && /data-crit="1"/.test(st) && /gph-kmhcard/.test(st) && /gph-kmhring/.test(st), "the stun's card escapes the words it is handed and carries the critical failure and the ring");
  ok(/data-hit="0"/.test(H.heroMarkup("strike", { n: 2, hit: false })) && /data-n="2"/.test(H.heroMarkup("strike", { n: 2 })), "a strike carries which Strike it is and whether it showed a hit");
  ok(/gph-kmhsig/.test(H.heroMarkup("stance", { word: "Crane", icon: "<svg></svg>" })) && !/<button|data-kit=/.test(H.HERO_BEATS.map((b) => H.heroMarkup(b, { word: "w", tag: "t" })).join("")), "the beats are pictures: nothing to press");
  ok(KIT_STEPS.includes("strike-slash") && KIT_STEPS.includes("flurry-hit"), "the beats' sounds are kit steps");
});

await section("Panache follows bravado and finishers, on one client, after the dice", async () => {
  const a = strip(src["act.mjs"]);
  const w = a.slice(a.indexOf("export function watchKits("));
  ok(/if \(stream\) return;/.test(w), "the stream login never writes Panache");
  ok(/!writesFor\(actor\)/.test(w) && /u\.active && !u\.isGM/.test(a) && /activeGM/.test(a), "one client writes: the first active player owner, else the active GM");
  ok(/markOf\(uuid\) \{[\s\S]{0,120}if \(!doc \|\| \(doc\.hidden && !seesTruth\(\)\)\) return null;\s*return \{ name: nameFor\(doc, doc\.actor\), img: doc\.texture\?\.src/.test(strip(host)), "the mark and the kill card show a token the GM hid to nobody short of the truth, and otherwise its name and token art as the target plate does");
  {
    /* the stream login holds GM rights and its watcher is off: chosen, nothing is written */
    const A = await import("../scripts/features/pf2e-rail/kits/act.mjs");
    const G0 = globalThis.game, stream = { id: "a", active: true, isGM: true }, gm = { id: "b", active: true, isGM: true };
    const users = [stream, gm]; users.activeGM = stream;
    globalThis.game = { users, user: gm, settings: { get: (_s, k) => (/streamUserId$/.test(k) ? "a" : undefined) } };
    const noOwner = { testUserPermission: () => false };
    const gmWrites = A.writesFor(noOwner);
    globalThis.game.user = stream;
    const streamWrites = A.writesFor(noOwner);
    globalThis.game = G0;
    ok(gmWrites && !streamWrites, "with no player owner online, the writer is a GM who is not the stream login, even when Foundry's active GM is the stream login");
  }
  ok(/diceSettled\(message\)\.then/.test(w), "the flame changes after the dice land");
  /* a success over the brief flame makes it full in one write: a delete and a
     create are two documents, and a redraw between them reads spend, ignite */
  {
    const A = await import("../scripts/features/pf2e-rail/kits/act.mjs");
    const writes = [];
    const lit = { slug: "effect-panache", system: { duration: { value: 1, unit: "rounds" } }, delete: async () => writes.push("delete"), update: async (d) => writes.push(["update", d]) };
    const actor = { itemTypes: { effect: [lit] }, createEmbeddedDocuments: async () => { writes.push("create"); return []; } };
    const was = globalThis.fromUuid;
    globalThis.fromUuid = async () => ({ toObject: () => ({ _id: "x", type: "effect", system: { slug: "effect-panache", duration: { value: -1, unit: "unlimited", expiry: null, sustained: false } } }) });
    const out = await A.setPanache(actor, true);
    globalThis.fromUuid = was;
    ok(out === lit && writes.length === 1 && writes[0][0] === "update" && writes[0][1]["system.duration"].unit === "unlimited", "a success upgrades the brief flame in one write (a stoke, never a spend and an ignite)");
  }
  ok(/ctx\.outcome === "success" \|\| ctx\.outcome === "criticalSuccess"\) await setPanache\(actor, true\)/.test(w), "a successful bravado lights Panache");
  ok(/ctx\.outcome === "failure" && !kit\.on\) await setPanache\(actor, true, \{ brief: true \}\)/.test(w), "a failed (not critically failed) bravado lights it until the end of the next turn");
  ok(/ctx\.type === "damage-roll" \|\| \["failure", "criticalFailure"\]\.includes\(ctx\.outcome\)/.test(w), "a finisher spends Panache on its damage, or on a miss that rolls none");
  ok(/const strike = ctx\.type === "attack-roll" \|\| \(ctx\.type === "damage-roll" && list\(ctx\.domains\)\.includes\("strike-damage"\)\)/.test(w) && /const finisher = strike &&/.test(w),
    "the finisher toggle rides every roll while armed (an `all` option), so only a Strike's attack or damage spends Panache; a failed save does not");
  ok(/expiry: "turn-end"/.test(a) && /value: 1, unit: "rounds"/.test(a), "the brief flame lasts until the end of the character's next turn");
});

/* ══ marking a quarry ══════════════════════════════════════════════════ */

await section("marking: the slot presents the target, and only PF2e's answer stamps it", async () => {
  /* the table */
  ok(MARK.stamp > 0 && MARK.stamp < MARK.land && MARK.land <= 1, "the commit's steps are in order and done within one length");
  ok([PRESENT, MARK, DENY].every((T) => /^--gl-d-[a-z]+$/.test(T.length) && T.fallback > 0), "every length of a mark is a --gl-d-* token");
  ok(HERO.length === "--gl-d-cinematic" && HERO.fallback === 1200 && 0 < HERO.open && HERO.open < HERO.lock && HERO.lock < HERO.fold && HERO.fold < 1, "the hero beat is one --gl-d-cinematic: the window unfolds, the brackets lock, the card folds back");
  ok(HERO.open * HERO.fallback <= 160 && HERO.lock * HERO.fallback <= 360 && (1 - HERO.fold) * HERO.fallback <= 220, "the open, the lock and the fold keep the splash's pace (the length goes to the hold, never to a slow open)");
  ok((HERO.fold - HERO.open) * HERO.fallback >= 820 && (HERO.fold - HERO.open) * HERO.fallback <= 1000, "the name is on the card from the open to the fold, about 0.9 s, long enough to be read");
  ok(/^--gl-d-[a-z]+$/.test(SCENT.length) && SCENT.fallback < 1000, "the wisp is a motion token, gone inside a second");
  ok(JSON.stringify(heroCues()) === JSON.stringify([["card", 0], ["pin", HERO.lock], ["whoosh", HERO.fold]]) && ["card", "pin", "whoosh"].every((x) => existsSync(ROOT + `assets/pf2e-rail/kits/${x}.wav`)), "the hero sounds the card as it unfolds, the pin as the brackets lock, the whoosh as it folds, timed from kits/mark.mjs");
  ok(MARK_STAGES.join() === "present,pin,deny,refused", "a mark's stages are present, pin, deny and refused");
  ok(JSON.stringify(kitCues("mark", { long: true })) === JSON.stringify([["pin", MARK.stamp]]) && JSON.stringify(kitCues("mark")) === JSON.stringify([["pin", MARK.stamp]]) && JSON.stringify(kitCues("unmark")) === '[["unmark",0]]',
    "a mark sounds once, as the tag stamps, timed from kits/mark.mjs, the table the motion reads");
  ok(/pin\.wav$/.test(KIT_SOUNDS.mark) && /unpin\.wav$/.test(KIT_SOUNDS.unmark) && !existsSync(ROOT + "assets/pf2e-rail/kits/mark.wav"), "a mark sounds as the stamp (the shipped low ping is gone), letting go as its release");
  ok(!existsSync(ROOT + "scripts/features/pf2e-rail/kits/lid.mjs") && !/gph-l(?:id|card|arm|pin|spool|reel|thread|frame)\b/.test(read("styles/pf2e-rail.css") + src["view.mjs"]), "no prop: marking draws no lid, card, pin, arm or spool");
  ok(!/gph-kqh-(?:slash|stamp|ring|slab)/.test(read("styles/pf2e-rail.css") + src["view.mjs"]), "not cheesy (RULES 12): no poster stamp, no slash, no ring, no slab on the mark");

  /* the markup: the gauge's own slot */
  const k = KITS.quarry, e = EMPTY.quarry;
  const bar = (kit) => KV.KITBAR(kit, t);
  const present = bar({ ...e, marking: { stage: "present", card: { name: "<b>Goblin</b>", img: "g.webp" } } });
  ok(/class="gph-kq is-marking" data-kit="mark" data-stage="present"/.test(present) && present.includes("&lt;b&gt;Goblin&lt;/b&gt;") && !present.includes("<b>Goblin"), "a press presents the target in the gauge's own slot, by the name it was given, escaped");
  ok(!/<img/.test(present) && /class="gph-kface" style="background-image:url\('g\.webp'\)"/.test(present) && /gph-kface[^]*?<svg/.test(present), "the face is a background over the reticle glyph: an image that fails leaves the reticle, never a broken picture");
  ok(/class="gph-kqhero" data-tone[^>]*aria-hidden="true"/.test(present) && /class="gph-kqc-face" style="background-image:url\('g\.webp'\)"/.test(present) && /class="gph-kqc-dark"><span class="gph-kqc-face is-dark" style="background-image:url\('g\.webp'\)"/.test(present) && /<div class="gph-kqc-foot"><i class="gph-kqtag">/.test(present) && present.includes(">" + t("GLRAIL.kit.quarry.label") + "<") && !/class="gph-kqhero/.test(bar(k)) && !/class="gph-kqhero/.test(bar(e)), "the hero is drawn only while a press's mark stands (never at rest): the eyes lit, the unlit sleeve over them, the slot's own QUARRY tag in the foot");
  ok(/class="gph-kbr is-lock"/.test(present) && /gph-kret[^]*?gph-kbr/.test(present) && !/gph-kqc-face/.test(KV.KITBAR({ ...e, marking: { stage: "present", card: { name: "x", img: null } } }, t)), "the card's brackets are the slot's own, and a target with no image draws the ink band and the reticle");
  /* the eyes: aimed by the face locator where it has the art, the stylesheet's crop where not */
  const goblin = { k: "s", w: 512, h: 512, b: [0.42, 0.29, 0.38, 0.35], e: [0.654, 0.445], ep: 1 };
  const eyeAt = (css, shot, entry) => {
    const [, sw, sh, px, py] = /background-size:([\d.]+)% ([\d.]+)%;background-position:([\d.-]+)% ([\d.-]+)%/.exec(css) ?? [];
    const dw = (+sw / 100) * shot.w, dh = (+sh / 100) * shot.h;
    return { x: (shot.w - dw) * (+px / 100) + entry.e[0] * dw, y: (shot.h - dh) * (+py / 100) + entry.e[1] * dh, perPx: dw / entry.w };
  };
  const ec = eyeCrops(goblin);
  const atBand = ec && eyeAt(ec.band, EYE_SHOT.band, goblin), atWin = ec && eyeAt(ec.win, EYE_SHOT.win, goblin);
  ok(atBand && Math.abs(atBand.x - EYE_SHOT.band.w / 2) < 1 && Math.abs(atBand.y - EYE_SHOT.band.h * EYE_SHOT.band.eyeLine) < 1 && Math.abs(atWin.x - EYE_SHOT.win.w / 2) < 0.5 && Math.abs(atWin.y - EYE_SHOT.win.h * EYE_SHOT.win.eyeLine) < 0.5,
    `the face locator's eye line lands on the band's eye line, centred, where the brackets lock and the glint runs, and on the window's (band ${atBand?.x.toFixed(1)},${atBand?.y.toFixed(1)})`);
  ok(EYE_SHOT.band.eyeLine === 0.48 && /\.gph-kbr\.is-lock \{ inset: 20% 31% 24% 31%;/.test(read("styles/pf2e-rail.css")) && /\.gph-kqc-glint \{[^}]*top: 47%;/.test(read("styles/pf2e-rail.css")), "the band's eye line is the locked brackets' centre (48%) and the glint's line");
  ok(eyeCrops(null) === null && eyeCrops(undefined) === null && eyeCrops({ k: "n", w: 512, h: 512 }) === null && eyeCrops({ k: "s", w: 0, h: 0, b: [0, 0, 1, 1] }) === null && !!eyeCrops({ k: "f", w: 512, h: 512 }) && !!eyeCrops({ ...goblin, e: undefined }),
    "no entry, or nothing found, keeps the stylesheet's crop; a framed token is all head; a head with no eye line is cropped on the head's usual eye line");
  const tiny = { k: "s", w: 256, h: 256, b: [0.3, 0.2, 0.4, 0.4], e: [0.5, 0.4] }, tc = eyeCrops(tiny, { dpr: 2 });
  const capped = (css, shot) => eyeAt(css, shot, tiny).perPx * 2 <= Math.max(EYE_UPSCALE, 2 * Math.max(shot.w / tiny.w, shot.h / tiny.h)) + 0.01;
  ok(tc && capped(tc.band, EYE_SHOT.band) && capped(tc.win, EYE_SHOT.win) && eyeAt(eyeCrops(tiny).band, EYE_SHOT.band, tiny).perPx > eyeAt(tc.band, EYE_SHOT.band, tiny).perPx, "a small token is never enlarged past two device pixels a source pixel: the crop widens instead");
  const kin = { ...e, marking: { stage: "present", card: { name: "G", img: "g.webp" } } }, kout = withEyes(kin, (src) => (src === "g.webp" ? goblin : undefined));
  const other = { id: "chamber" };
  ok(kout !== kin && !kin.marking.card.eyes && kout.marking.card.eyes?.band === ec.band && withEyes(kin, () => null) === kin && withEyes(other, () => goblin) === other, "withEyes copies the kit, adds the card's eyes from the locator's entry, and leaves a kit with no entry, or any other kit, as it was");
  const aimed = bar(kout), atRest = bar(withEyes(k, () => goblin));
  ok(aimed.includes(`style="background-image:url('g.webp');${ec.band}"`) && aimed.includes(`class="gph-kface" style="background-image:url('g.webp');${ec.win}"`) && atRest.includes(ec.win) && !bar(k).includes("background-size"),
    "the card's band, its unlit sleeve and the slot's window draw the locator's crop inline, at rest too; without an entry the stylesheet's crop stands");
  ok(/if \(o\.kit\?\.id === "quarry"(?: \|\| o\.kit\?\.id === "thaum")?\) o\.kit = withEyes\(o\.kit, \(src\) => this\.faceOf\(src\)/.test(src["host.mjs"] ?? read("scripts/features/pf2e-rail/host.mjs")) && /faceOf\(src\) \{\s*const e = src \? faceLocator\.peek\(src\) : null;/.test(read("scripts/features/pf2e-rail/host.mjs")) && !/from "[^"]*face-frame\.mjs"/.test(read("scripts/features/pf2e-rail/kits/mark.mjs")),
    "the host aims the eyes from the face locator's cache (a miss asks once and keeps the stylesheet's crop); kits/mark.mjs stays pure");
  const deny = bar({ ...e, marking: { stage: "deny" } });
  ok(/data-stage="deny"/.test(deny) && deny.includes(t("GLRAIL.kit.quarry.oneTarget")) && !/gph-kface|gph-kqtag|gph-kqhero/.test(deny), "a press with no single target says so in the slot, with no face and no tag");
  ok(/gph-kq on" data-kit="unmark"/.test(bar(k)) && /class="gph-kqtag"/.test(bar(k)) && !/gph-kqtag/.test(bar(e)), "the quarry wears the tag; no quarry, no tag");
  ok(!/data-stage/.test(bar(k)) && !/is-marking/.test(bar(k)), "at rest the slot is the model's, with nothing standing in it");
  /* every part says its whole rule on hover (RULES 12): plain text in lines,
     in the kit's tooltip class; Foundry's data-tooltip would render markup */
  const said = (html, cls) => { const m = new RegExp(`class="[^"]*${cls}[^"]*"[^>]*title="([^"]*)"[^>]*data-tooltip-class="gph-ktip"`).exec(html); return m ? m[1] : null; };
  const kk = { ...k, mark: { ...k.mark, name: "Mark Quarry", cost: "f", rule: "You single out <one> creature." }, claim: { id: "ct", name: "Claim Trophy", cost: 1, rule: "Take a trophy." }, reinforce: { id: "ra", name: "Reinforce Arsenal", cost: 2, rule: "Tune it.", freq: { left: 1, max: 1, per: "day" } } };
  const tipOn = said(bar(kk), "gph-kq on"), tipOff = said(bar({ ...kk, quarry: undefined }), "gph-kq"), tipCase = said(bar(kk), "is-case");
  ok(tipOn && tipOn.includes(t("GLRAIL.kit.quarry.marked", { name: k.quarry.name })) && tipOn.includes("&lt;one&gt;") && tipOn.includes(t("GLRAIL.cost.f")) && tipOn.includes(t("GLRAIL.kit.quarry.pressUnmark")), "the quarry's hover names it, gives Mark Quarry's rule and cost (escaped), and says a press lets it go");
  ok(tipOff && tipOff.includes(t("GLRAIL.kit.quarry.mark")) && tipOff.includes("Mark Quarry") && !tipOff.includes(t("GLRAIL.kit.quarry.pressUnmark")), "the empty window's hover gives the rule and says what a press marks");
  ok(tipCase && tipCase.includes(t("GLRAIL.kit.quarry.pressCase")), "the trophy chip's hover says what it holds and what a press opens");
  const panel = KV.KITPANEL(kk, "trophies", t)?.body ?? "";
  const useTip = said(panel, "is-chip") ?? "";
  ok(/Reinforce Arsenal · 2 actions · 1\/1 per day/.test(panel.replace(/&#39;|&amp;/g, "")) && panel.includes(t("GLRAIL.kit.quarry.pressUse")) && useTip.length > 0, "Claim Trophy and Reinforce Arsenal say their rule, cost, frequency and what a press does");
  ok((panel.match(/data-tooltip-class="gph-ktip"/g) ?? []).length >= kk.trophies.length + 2 && !/data-tooltip="/.test(panel + bar(kk)), "every trophy, choice and action in the case has its hover, and none is Foundry's markup tooltip");
  ok(KR.ruleText({ system: { description: { value: "<p>Strike @UUID[Compendium.pf2e.x.Item.y]{your quarry} for [[/r 1d6]]{1d6} damage.</p><p>Then rest.</p>" } } }) === "Strike your quarry for 1d6 damage. Then rest." && KR.ruleText({ system: { description: { value: "a ".repeat(400) } } }).endsWith("…"), "a rule is read as plain text: enrichers become their labels, tags go, a long one is cut");

  /* the stylesheet */
  const css = read("styles/pf2e-rail.css");
  const kitCss = css.slice(css.indexOf("CLASS KITS"));
  ok(new RegExp(`var\\(--gph-kstamp, ${MARK.stamp}\\)`).test(kitCss) && !/var\(--gph-kstamp, (?!0\.45\))/.test(kitCss), "the stylesheet's fallback for the stamp is MARK.stamp");
  const drv = read("scripts/features/pf2e-rail/drive.mjs");
  ok(/setProperty\("--gph-kstamp", String\(MARK\.stamp\)\)/.test(drv) && /\.gph-kit \{ --gph-kmark: var\(--gl-d-move\);/.test(kitCss) && MARK.length === "--gl-d-move", "drive.mjs writes the stamp from the table, and the commit's length is MARK's");
  const heroRule = /\.gph-kqhero \{[^}]*\}/.exec(kitCss)?.[0] ?? "";
  ok(/\.gph-kqhero:not\(\.is-mark\) \{ display: none; \}/.test(kitCss) && /--gph-hlen: var\(--gl-d-cinematic\);/.test(heroRule) && /bottom: calc\(100% \+ 39px\)/.test(heroRule) && /width: var\(--gph-vw\)/.test(heroRule), "the hero is hidden until PF2e's answer plays it, lasts HERO's length and stands on the gauge, the gauge's width (inside the HUD, not a poster beside it)");
  for (const k of ["open", "lock", "fold"]) ok(new RegExp(`var\\(--gph-h${k}, ${HERO[k]}\\)`).test(kitCss) && !new RegExp(`var\\(--gph-h${k}, (?!${HERO[k]}\\))`).test(kitCss), `the stylesheet's fallback for the hero's ${k} is HERO.${k}`);
  ok(/for \(const k of \["open", "lock", "fold"\]\) hero\.style\.setProperty\(`--gph-h\$\{k\}`, String\(HERO\[k\]\)\)/.test(drv) && /scent = foldQuarryCard\(root, hero, slot\)/.test(drv), "drive.mjs writes the hero's steps from the table and measures the window the card unfolds from");
  ok(/@keyframes gph-qhopen \{ 0% \{[^}]*transform: translate\(var\(--gph-qx[^}]*scale\(var\(--gph-qsx/.test(kitCss) && /@keyframes gph-qhfold \{[^@]*100% \{[^}]*transform: translate\(var\(--gph-qx[^}]*scale\(var\(--gph-qsx/.test(kitCss), "the card unfolds out of the slot's window and folds back into it: the instrument transforms");
  ok(/gph-qhopen [^;]*? backwards,/.test(kitCss) && /gph-qhfold [^;]*? forwards;/.test(kitCss), "the open fills only before it plays and the fold only after, so neither overrides the other's hold");
  ok(/\.gph-kqc-foot b \{ animation: gph-qhname [^;]*?var\(--gph-hat-open\)[^;]*?both, gph-qhset [^;]*?var\(--gph-hat-lock\) forwards;/.test(kitCss) && /@keyframes gph-qhname \{[^}]*\}\s*100% \{ opacity: 0\.6;/.test(kitCss), "the name comes in dim with the open and is set as the brackets lock; the set never fills back over the open");
  ok(/\.gph-kqhero\[data-gl\] \.gph-kqc-ghost \{ display: none; \}/.test(kitCss) && /if \(played\) hero\.dataset\.gl = ""/.test(src["act.mjs"]), "the CSS afterimage stands in for the wisp, and only where the wisp did not play");
  ok(/\.gph-kqc-dark, \.gph-kqhero\.is-mark \.gph-kqc-light \{ animation: gph-qhsweep/.test(kitCss) && /\.gph-kqc-dark \.gph-kqc-face \{ animation: gph-qhhold/.test(kitCss) && /linear-gradient\(90deg/.test(/\.gph-kqc-light \{[^}]*\}/.exec(kitCss)?.[0] ?? ""), "the light runs across the gauge, carrying the unlit sleeve off while its face is held still");
  for (const name of ["gph-kwipe", "gph-kwin", "gph-kclose", "gph-kface", "gph-kstamp", "gph-knudge", "gph-qhopen", "gph-qhdrift", "gph-qhfold", "gph-qhpush", "gph-qhsweep", "gph-qhhold", "gph-qhlock", "gph-qhglint", "gph-qhname", "gph-qhset", "gph-qhghost"]) {
    const body = new RegExp(`@keyframes ${name} \\{((?:[^{}]*\\{[^}]*\\})*)\\s*\\}`).exec(kitCss)?.[1];
    ok(body, `@keyframes ${name} is defined`);
    for (const [, prop] of (body ?? "").matchAll(/([a-z-]+)\s*:/g)) ok(["transform", "opacity", "translate", "scale", "rotate"].includes(prop), `@keyframes ${name} animates ${prop}; a mark moves by transform and opacity`);
  }
  ok(/linear-gradient\(90deg/.test(/\.gph-kwipe \{[^}]*\}/.exec(kitCss)?.[0] ?? ""), "the wipe travels horizontally");

  /* the press, driven on a stand-in slayer */
  const A = await import("../scripts/features/pf2e-rail/kits/act.mjs");
  const stand = (opts = {}, n = 1) => {
    const sl = KIT_SLAYER(() => null, opts);
    sl.target(n);
    globalThis.game = { settings: { get: () => 0 }, combat: null, i18n: { localize: (x) => x, format: (x) => x }, user: { get targets() { return new Set(sl.targets); } }, pf2e: { rollItemMacro: async () => null } };
    const host = { subj: { actor: sl.actor }, root: null, marking: null, kitBusy: false, spent: [], denied: 0, ended: 0, presented: [], hidden: !!opts.hidden,
      get model() { return { kit: KR.kitOf(sl.actor) }; },
      presentMark(o) { this.presented.push(o.stage); this.marking = { at: Date.now(), ...o }; return this.marking; },
      endMark(p) { if (this.marking === p) { this.marking = null; this.ended++; } },
      nameOf(tk) { return this.hidden ? "" : tk.name; },
      deny() { this.denied++; }, spendCtx: () => ({}), spend(cost) { this.spent.push(cost); } };
    return { sl, host, btn: { getAttribute: () => null } };
  };
  {
    const { sl, host, btn } = stand({ lag: 5 });
    const going = A.kitPress(host, "mark", btn, {});
    ok(host.marking?.stage === "present" && host.marking.card?.name === "Goblin Warrior" && host.kitBusy && !KR.kitOf(sl.actor).quarry, "a press presents the target before PF2e has answered, and marks nothing");
    await A.kitPress(host, "mark", btn, {});
    await going;
    const after = KR.kitOf(sl.actor);
    ok(after.quarry?.name === "Goblin Warrior" && sl.actor.itemTypes.effect.length === 1 && host.presented.join() === "present", "a second press while a mark stands is ignored: one mark");
    ok(host.marking?.stage === "pin" && !host.kitBusy && host.spent.join() === "f" && host.denied === 0, "PF2e's answer commits the target it presented and spends Mark Quarry's free action");
    await new Promise((r) => setTimeout(r, MARK.fallback + PRESENT.fallback + 50));
    ok(host.marking === null && host.ended === 1, "the slot is the model's again once the commit has landed");
    const was = after;
    await A.kitPress(host, "unmark", btn, {});
    ok(!KR.kitOf(sl.actor).quarry && JSON.stringify(kitMoments(was, KR.kitOf(sl.actor))) === '["unmark"]', "letting go deletes the effect, and that is the unmark beat");
  }
  for (const n of [0, 2]) {
    const { sl, host, btn } = stand({}, n);
    await A.kitPress(host, "mark", btn, {});
    ok(host.presented.join() === "deny" && host.denied === 1 && !sl.actor.itemTypes.effect.length && !host.spent.length, `with ${n} creatures targeted the slot says to target one, and nothing is marked`);
  }
  {
    const { sl, host, btn } = stand({ fail: true });
    const say = console.warn; console.warn = () => {};
    try { await A.kitPress(host, "mark", btn, {}); } finally { console.warn = say; }
    ok(host.marking?.stage === "refused" && host.denied === 1 && !sl.actor.itemTypes.effect.length && !host.spent.length && !host.kitBusy, `a mark PF2e refuses lets the target go: no effect, nothing spent, the press denied (stage ${host.marking?.stage})`);
  }
  {
    const { sl, host, btn } = stand({ hidden: true });
    await A.kitPress(host, "mark", btn, {});
    const fx = sl.actor.itemTypes.effect[0];
    ok(host.marking.card.name === "GLRAIL.skill.target" && fx?.flags?.[SUITE]?.[KR.QUARRY_FLAG]?.name === "GLRAIL.skill.target" && !JSON.stringify([host.marking.card, fx.name]).includes("Goblin"), "a target whose name is hidden is presented and marked as the target, never by its token's name");
  }
  const a = strip(src["act.mjs"]);
  ok(/const here = !!p && host\.marking === p;\s*if \(!fx\) \{ if \(here\) refuseMark\(host, p\); return deny\(\); \}\s*if \(here\) commitMark\(host, p\);/.test(a), "the answer belongs to the mark that asked: it commits or refuses only that mark");
  ok(/setTimeout\(\(\) => host\.endMark\(p\), at0 \+ ms \* MARK\.land\)/.test(a) && /const cues = r\.heroMs \? heroCues\(\)/.test(a), "the slot goes back to the model when the commit lands, timed from the table");
  ok(/host\.scent\?\.play\(host\.root, \{ \.\.\.r\.scent, tone: [^}]*ms: markMs\(host, SCENT\), delay: r\.heroWait \+ r\.heroMs \* HERO\.fold \}\)/.test(a), "the wisp leaves with the fold, for SCENT's length, only after a hero beat (the press's own)");
  /* the wisp: registered, shed, claimed only while drawing, every uniform written */
  const sc = strip(src["scent.mjs"]);
  ok(/Surfaces\.register\(/.test(sc) && /this\.surface\?\.use\(\)/.test(sc) && /Budget\.ladder\(FEATURE_ID, SHED_ORDER\)/.test(sc) && /this\.ladder\.allows\("burst"\)/.test(sc), "the wisp's context is registered with Surfaces, used before each draw, and shed with the kits' effects");
  ok(/claimMotion\(`\$\{FEATURE_ID\}\.scent`, true\)/.test(sc) && /claimMotion\(`\$\{FEATURE_ID\}\.scent`, false\)/.test(sc) && /uDpr/.test(sc), "the wisp claims motion only while it draws, and its hairlines are device px");
  for (const [, u] of src["scent.mjs"].matchAll(/uniform \w+ (u\w+);/g)) ok(new RegExp(`u\\.${u}\\b`).test(sc), `the wisp's uniform ${u} is declared and written`);
  ok(!/(?<![.\w])(game|canvas|foundry|ui|Hooks)\./.test(sc), "kits/scent.mjs is pure: the preview plays the shipped wisp");
  ok(/this\.scent\.attach\(root\)/.test(host) && /this\.scent\.dispose\(\)/.test(host), "the host keeps the wisp under the rail and frees it");
  ok(/if \(this\.markBusy && mo\.kit\?\.length\) mo\.kit = mo\.kit\.filter\(\(b\) => b !== "mark"\)/.test(host) && /\} else if \(this\.markBusy(?: \|\| this\.exploiting)?\) \{[\s\S]{0,160}this\.held = true;/.test(host) && /if \(this\.marking && o\.kit\?\.id === "quarry"\) o\.kit = \{ \.\.\.o\.kit, marking: this\.marking \}/.test(host), "a diff never commits a mark, the rail's redraw is held while one stands, and the slot is drawn from the host's mark");
});

/* ══ keys, settings, skin ══════════════════════════════════════════════ */


/* Reaper (draft rework): the move of the spark, the transcendence, the form
   morph, the card and the hover. Each fails silently: a step out of order
   plays a light before what it belongs to, a keyframe stop off its table
   lands the instrument off its light, a morph that does not share stations
   pops instead of re-forming, a glyph that ignores the form's data shows a
   sword for a maul, a light that is not registered and shed keeps a context
   and the frame budget busy, and a part with no hover leaves a player
   unable to play the character from the HUD. */
await section("Reaper: the move, the transcendence, the morph, the card, the hover", async () => {
  const css = read("styles/pf2e-rail.css"), tokens = read("styles/gl-tokens.css"), drive = strip(read("scripts/features/pf2e-rail/drive.mjs"));
  const inc = (o, keys) => keys.every((k, i) => i === 0 || o[keys[i - 1]] < o[k]) && keys.every((k) => o[k] > 0 && o[k] <= 1);
  ok(inc(SHIFT, ["unlock", "wave", "formed", "lock", "sink", "land"]), "the shift's steps land in order, inside one length");
  ok(inc(SEAT, ["gather", "leave", "arrive", "fill", "land"]), "the move's steps land in order, inside one length");
  ok(inc(TRANSCEND, ["gather", "erupt", "crest", "loose", "land"]), "the transcendence's steps land in order, inside one length");
  ok(inc(CARD, ["rise", "words", "sink", "gone"]), "the card's steps land in order, inside one length");
  const ms = (tok) => { const m = new RegExp(tok.replace(/-/g, "\\-") + ":\\s*calc\\((\\d+)ms").exec(tokens); return m ? +m[1] : NaN; };
  for (const [n, T] of Object.entries({ SHIFT, SEAT, TRANSCEND, CARD })) ok(ms(T.length) === T.fallback, `${n} reads a motion token, so the tier scales it (${T.length})`);
  ok(TRANSCEND.erupt - TRANSCEND.gather > 0 && SEAT.leave > SEAT.gather, "each moment draws in before it lets go (anticipation)");
  /* the stylesheet's stops are the tables' */
  const frame = (name) => (css.match(new RegExp(`@keyframes ${name} \\{([\\s\\S]*?)\\} \\}`)) ?? [])[1] ?? "";
  const pct = (x) => `${Math.round(x * 100)}%`;
  const stops = (name, ...xs) => ok(frame(name) && xs.every((x) => frame(name).includes(pct(x))), `@keyframes ${name} stops on its table (${xs.map(pct).join(", ")})`);
  stops("gph-rksfrom", SEAT.gather, SEAT.leave); stops("gph-rksfromimg", SEAT.gather, SEAT.leave); stops("gph-rksto", SEAT.arrive, SEAT.fill, SEAT.land);
  stops("gph-rksfill", SEAT.arrive, SEAT.fill, SEAT.land); stops("gph-rkline", SEAT.arrive, SEAT.fill, SEAT.land); stops("gph-rkpip", SEAT.arrive, SEAT.fill);
  stops("gph-rktlit", TRANSCEND.gather, TRANSCEND.erupt, TRANSCEND.crest); stops("gph-rktspark", TRANSCEND.gather, TRANSCEND.erupt, TRANSCEND.crest, TRANSCEND.loose);
  stops("gph-rktsparkgl", TRANSCEND.gather, TRANSCEND.erupt, TRANSCEND.loose); stops("gph-rktimm", TRANSCEND.gather, TRANSCEND.erupt, TRANSCEND.crest);
  stops("gph-rfseam", SHIFT.unlock, SHIFT.formed, SHIFT.lock); stops("gph-rffront", SHIFT.wave); stops("gph-rfclack", SHIFT.unlock, SHIFT.formed, SHIFT.lock);
  stops("gph-rfglint", SHIFT.lock); stops("gph-rfsnap", SHIFT.lock);
  stops("gph-rcrise", CARD.rise, CARD.sink); stops("gph-rcrule", CARD.rise, CARD.sink); stops("gph-rcword", CARD.rise, CARD.words, CARD.sink);
  ok(/morphForms\(root, to \?\? forms\.dataset\.sel, \{ wait, ms, light \}\)/.test(drive) && /SHIFT\.formed - SHIFT\.wave/.test(drive), "the morph's path is driven over the shift's own wave, from the same answer as its CSS");
  ok(/phases: \[SEAT\.gather, SEAT\.leave, SEAT\.arrive, SEAT\.fill\]/.test(drive) && /phases: \[TRANSCEND\.gather, TRANSCEND\.erupt, TRANSCEND\.crest, TRANSCEND\.loose\]/.test(drive) && /phases: \[SHIFT\.unlock, SHIFT\.wave, SHIFT\.formed, SHIFT\.lock\]/.test(drive), "each light is handed its own table's fractions, so it lands on the instrument's steps");

  /* the morph: one shape becoming another, not a cross-fade */
  const scythe = headOf({ type: "slashing", group: "polearm", die: "d10" }), maul = headOf({ type: "bludgeoning", group: "hammer", die: "d12" }), lance = headOf({ type: "piercing", group: "spear", die: "d8", traits: ["reach"] });
  for (const [x, y] of [[scythe, maul], [maul, lance], [lance, scythe]]) {
    const m = morphStations(x, y), f0 = morphFrame(m, 0), f1 = morphFrame(m, 1), fm = morphFrame(m, 0.5);
    const pts = (d) => (d.match(/[ML]/g) ?? []).length;
    ok(m.a.length === m.b.length && m.a.length === m.st.length, "both shapes are read at the same stations");
    ok(pts(f0.d) === pts(f1.d) && pts(fm.d) === pts(f0.d), "one path re-forms: the same points at every frame of the morph");
    const ext = (d) => { const p = [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((q) => [+q[1], +q[2]]); return [Math.max(...p.map((v) => v[0])), Math.min(...p.map((v) => v[1])), Math.max(...p.map((v) => v[1]))].join(","); };
    ok(ext(f0.d) === ext(restFrame(x).d) && ext(f1.d) === ext(restFrame(y).d), "the morph starts on the shape in hand and ends on the new one");
    ok(fm.d !== f0.d && fm.d !== f1.d, "halfway through, the shape is neither form: it is re-forming");
    ok(f0.front === null && f1.front === null && fm.front !== null, "the front stands only while the shape re-forms");
    ok(f0.seams.length === SEAMS.length && fm.seams.length === SEAMS.length, "every seam is carried through the morph");
    ok(/^M0 /.test(f0.d) && /^M0 /.test(fm.d) && /^M0 /.test(f1.d), "the socket never moves while the head re-forms");
  }
  ok(stationAt(0, 0.3) > stationAt(1, 0.3) && stationAt(1, 1) === 1 && stationAt(0, 0) === 0, "the re-forming runs from the socket to the tip");
  ok(MORPH_LAG > 0 && MORPH_LAG < 1 && NECK > 0 && NECK < 0.5, "the lag and the neck are fractions");
  {
    const rs = restFrame(maul), m = morphStations(scythe, maul), f1 = morphFrame(m, 1);
    const span = (d) => { const xs = [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((q) => +q[1]); return Math.max(...xs); };
    ok(Math.abs(span(rs.d) - span(f1.d)) < 0.5, "a morph ends exactly on the new form's own shape");
  }

  /* the light */
  const b = strip(src["burst.mjs"]);
  const declared = [...b.matchAll(/uniform \w+ (u\w+)/g)].map((m) => m[1]);
  for (const u of declared) ok(new RegExp(`u\\.${u}\\b`).test(b), `the light's uniform ${u} is declared and never written`);
  ok(SHED_ORDER[0] === "burst" && /this\.ladder\.allows\("burst"\)/.test(b) && /Budget\.ladder\(FEATURE_ID, SHED_ORDER\)/.test(b), "the light is shed first, through the rail's ladder");
  ok(/Surfaces\.register\(/.test(b) && /this\.surface\?\.use\(\)/.test(b), "the light's context is registered and used before each draw");
  ok(/claimMotion\(`\$\{FEATURE_ID\}\.burst`, true\)/.test(b) && /claimMotion\(`\$\{FEATURE_ID\}\.burst`, false\)/.test(b), "the light claims motion only while it draws");
  ok(/scaledMs\(/.test(b) && /uDpr/.test(b), "the light follows the motion tier and draws its hairlines in device px");
  ok(Object.values(BURSTS).every((x) => x.rise + 40 <= BURST_BOX) && new Set(Object.values(BURSTS).map((x) => x.kind)).size === Object.keys(BURSTS).length, "every light has its own branch and fits its canvas");
  ok(/\$\{MORPH_LAG\}/.test(src["burst.mjs"]) && /\$\{NECK\}/.test(src["burst.mjs"]) && /import \{ MORPH_LAG, NECK \} from "\.\/shift\.mjs"/.test(b), "the forge's front reads the morph's own lag and neck, never a copy");
  ok(/\.gph-kit\[data-stage="seat"\]:not\(\[data-gl\]\) \.gph-rkbead/.test(css) && /toggleAttribute\("data-gl", !!gl\)/.test(drive), "without WebGL the spark still runs the gauge (the CSS diamond)");
  ok(/this\.burst\.attach\(root\)/.test(host) && /this\.burst\.dispose\(\)/.test(host), "the host keeps the light under the rail and frees it");
  for (const f of ["burst.mjs", "card.mjs", "shift.mjs", "spark.mjs", "text.mjs"]) ok(!/(?<![.\w])(game|canvas|foundry|ui|Hooks)\./.test(strip(src[f])), `kits/${f} is pure: the preview plays the shipped one`);

  /* the card: the rail's card language, never a poster */
  ok(cardModel("immanence", { name: " " }) === null && cardModel("nope", { name: "x" }) === null, "a card with nothing to say, or of no kind, draws nothing");
  const mk = cardMarkup(cardModel("transcend", { name: "<img src=x>", tag: "T", text: "You regain Hit Points equal to half the damage dealt.", foot: "F" }));
  ok(!/<img src=x>/.test(mk) && /&lt;img/.test(mk), "the card escapes what it prints");
  for (const c of ["gph-rcard", "gph-rcbody", "gph-rcart", "gph-rcwords", "gph-rctag", "gph-rcname", "gph-rctext", "gph-rcfoot", "gph-rcrule"]) ok(mk.includes(c) && css.includes(`.${c}`), `the card's ${c} is drawn and styled`);
  const rule = (sel) => (css.match(new RegExp(sel.replace(/[.[\]()*>"=]/g, (c) => "\\" + c) + " \\{[^}]*\\}")) ?? [""])[0];
  ok(/font-size: var\(--gl-is-t-lead\)/.test(rule(".gph-rcname")) && !/gph-rhero|--gph-hk/.test(css), "the card's name is the rail's lead type, and no poster slab is left (RULES 12)");
  ok(Object.values(CARD_KINDS).every((k) => k.width <= 420), "a card is the HUD's size");
  ok(ruleWords("You inspire your allies to greater glory. You and all your allies in a 15-foot emanation gain a +1 status bonus to attack rolls.") === "You and all your allies in a 15-foot emanation gain a +1 status bonus to attack rolls.", "a card leads with the rule, not the colour");
  const a = strip(src["act.mjs"]);
  const fn = (name) => a.slice(a.indexOf(`export function ${name}(`), a.indexOf("\n}", a.indexOf(`export function ${name}(`)));
  ok(/kitCard\(host\.root, cardModel\("immanence"/.test(fn("seatSpark")) && /kitBeat\(host\.root, "spark", \{ light: host\.burst \}\)/.test(fn("seatSpark")), "the move and its card play only from PF2e's answer (seatSpark)");
  ok(/kitBeat\(host\.root, "morph", \{ light: host\.burst/.test(fn("shiftForms")), "the morph plays only from PF2e's answer (shiftForms)");
  ok(/cardModel\("transcend"/.test(a) && a.indexOf('cardModel("transcend"') > a.indexOf("await useItem(item, event)", a.indexOf('if (v === "use")')) && /sparkTranscend\(host\.root/.test(a), "a transcendence plays after PF2e has used it");
  ok(/querySelectorAll\(":scope > \.gph-rcard"\)/.test(host) && /carryKitCard/.test(host), "a redraw carries the card over, sought back to where it stands");
  {
    const { carryKitCard } = await import("../scripts/features/pf2e-rail/drive.mjs");
    const now = performance.now(), got = [];
    const el = (t0) => { const props = {}; return { dataset: { t0: String(t0) }, style: { setProperty: (k, v) => { props[k] = v; } }, props }; };
    const due = el(now + 300), playing = el(now - 200);
    carryKitCard({ querySelectorAll: () => [due, playing] }, { append: (x) => got.push(x) });
    const w = (e) => parseFloat(e.props["--gph-cwait"]);
    ok(got.length === 2 && Math.abs(w(due) - 300) < 40 && Math.abs(w(playing) + 200) < 40, `a carried card resumes where it stands (${w(due)}, ${w(playing)})`);
  }

  /* the hover: every part says what it does, in PF2e's own words */
  const reaperKit = KR.kitOf(KIT_REAPER().actor, { loc });
  const bar = KV.KITBAR ? KV.KITBAR(reaperKit, t) : "";
  const gauge = bar || "";
  for (const x of reaperKit.ikons) {
    ok(x.immanence && x.usage && x.transcend?.text, `${x.name}: the reader has its Usage, Immanence and its transcendence's text`);
    const tip = KV.ikonTip(reaperKit, x, t, {});
    ok(tip.includes(x.immanence) && tip.includes(x.transcend.text) && tip.split("\n").length >= 4, `${x.name}'s hover says its immanence, its transcendence and what a press does`);
  }
  ok(/3d8/.test(reaperKit.ikons[1].transcend.text) && !/@|\[|\{/.test(reaperKit.ikons[1].transcend.text), "an inline roll is read at the actor's level (No Scar but This: 3d8 at 5th)");
  ok(!/Effect: One Moment till Glory/.test(reaperKit.ikons[2].transcend.text), "a paragraph that is only an effect link is left off");
  ok(reaperKit.ikons[0].transcend.req === "Your last action was a successful Strike with the Barrow's Edge", "a transcendence's Requirements are read apart from its effect");
  ok(reaperKit.ikons[2].traits === "aura, emotion, mental" && !reaperKit.ikons[2].immanence.startsWith("("), "an immanence's traits are read apart from its text");
  ok(plainText("<p>@UUID[Compendium.x]{Label} and @Check[fortitude|dc:20] [[/r 2d6]]{2d6 fire}</p>") === "Label and fortitude 2d6 fire", "inline syntax reads as its words");
  ok(traitWord("versatile-p") === "versatile P" && traitWord("deadly-d10") === "deadly d10", "a trait slug reads as words");
  ok(ikonText({ system: { description: { value: REAPER_IKON_TEXT["barrows-edge"] } } }).immanence.startsWith("The barrow's edge deals") && actionText({ system: { description: { value: REAPER_TRANSCEND_TEXT[0] } } }).text.startsWith("Your blade glows"), "PF2e's own ikon and transcendence texts are read");
  const tipSpark = KV.sparkTip(reaperKit, t, {});
  ok(/Shift Immanence/.test(tipSpark) && /1 action/.test(tipSpark) && /once a round/.test(tipSpark), "the spark's hover says Shift Immanence's cost and frequency");
  const forms = KR.formsOf(KIT_REAPER().weapon);
  for (const x of forms.list) {
    const tip = KV.formTip(x, t);
    ok(tip.includes(x.die) && tip.includes(x.name) && (!x.traits.length || /Traits:/.test(tip)) && (!x.reach || /reach 10 ft/.test(tip)), `${x.name}'s hover says its damage, traits and reach`);
  }
  const panel = KV.KITPANEL(reaperKit, "forms", t, { forms }).body;
  ok((panel.match(/class="gph-rfrow[^"]*"[^>]*title="/g) ?? []).length === forms.list.length && /class="gph-rfslab gph-rfstage" data-tooltip-class="gph-ktip" title="/.test(panel), "every form row and the stage carry their hover");
  ok((panel.match(/class="gph-rfgp/g) ?? []).length === forms.list.length - 1 && /data-head="/.test(panel), "every other form's shape is on the stage as a ghost, for the selection and the morph");
  ok(/\.gph-rfslab \{[^}]*height: 52px/.test(css) && !/gph-rfcel|gph-rfhaftlit/.test(css + panel) && /preserveAspectRatio="xMinYMid meet"/.test(panel) && /ox = 0, oy/.test(drive), "the forms stage is one slim slab with a flat silhouette at its cut end, and the forge's light is placed on it as drawn (owner, 2026-11-30)");
  ok(/querySelectorAll\("\[data-turnbar\]"\)/.test(drive) && /querySelectorAll\("\.gph-seat"\)/.test(drive) && CARD.span * CARD.fallback < 2000, "Reaper's card stands clear of the party's seats and the turn bar, and is gone in under two seconds");
  const spark = KV.KITPANEL(reaperKit, "spark", t, {}).body;
  ok(/data-tooltip-class="gph-ktip"/.test(spark) && (spark.match(/title="/g) ?? []).length >= reaperKit.ikons.length * 2, "the spark's list carries every ikon's and transcendence's hover");
  {
    /* a transcendence let the spark loose: no ikon holds it, so none transcends until it is moved */
    const lit = reaperKit.ikons.find((x) => x.on && x.transcend);
    const chip = (body) => body.match(new RegExp(`<button[^>]*data-kit="use:${lit.transcend.id}"[^>]*>`))?.[0] ?? "";
    const A = await import("../scripts/features/pf2e-rail/kits/act.mjs");
    const G0 = globalThis.game, rolled = [];
    globalThis.game = { ...(G0 ?? {}), pf2e: { rollItemMacro: async (u) => rolled.push(u) } };
    const actor = { id: "rp", items: { get: (id) => (id === lit.transcend.id ? { uuid: "Item.tr", system: { traits: { value: ["transcendence"] } } } : null) } };
    const h = { subj: { actor }, model: { kit: reaperKit }, root: null, sparkLoose: new Set(["rp"]), spendCtx: () => null, deny() {} };
    const out = await A.kitPress(h, `use:${lit.transcend.id}`, { getAttribute: () => null }, {});
    globalThis.game = G0;
    ok(!/aria-disabled/.test(chip(KV.KITPANEL(reaperKit, "spark", t, { spark: { loose: false } }).body)) && /aria-disabled="true"/.test(chip(KV.KITPANEL(reaperKit, "spark", t, { spark: { loose: true } }).body))
      && out === null && rolled.length === 0, "while the spark is loose the lit ikon's Transcend waits in the drawer, and a press on it (the gauge's too) is refused");
  }
  ok(!/data-tooltip="/.test(src["view.mjs"]), "a hover is plain text (data-tooltip-text via title), never data-tooltip's HTML");
  ok(/\.gph-ktip#tooltip \{[^}]*white-space: pre-line/.test(css), "the kits' hover is laid out a line per fact");
  ok(/data-tooltip-class="gph-ktip" title=/.test(KV.FORMCELL({ id: "0", name: "Black Scythe", form: { n: 8 } }, t)), "the strike row's form cell says what it opens");

  ok(KR.KIT_TONE.ikons === "void" && /--gph-void:/.test(css), "Reaper keeps violet (RULES 4)");
  for (const sel of [".gph-rfline b", ".gph-rfrow b", ".gph-stk .gph-stn > b"]) ok(/white-space: normal/.test(rule(sel)) && !/ellipsis/.test(rule(sel)), `${sel} names a form whole: it wraps, never ends in an ellipsis`);
  /* the glyph is the form's own data */
  ok(headOf({ type: "slashing", group: "axe", die: "d12" }).profile === "bit" && headOf({ type: "slashing", group: "sword" }).profile === "edge"
    && headOf({ type: "piercing", group: "spear" }).profile === "point" && headOf({ type: "bludgeoning", group: "staff", traits: ["reach"] }).profile === "staff"
    && headOf({ type: "bludgeoning", group: "hammer" }).profile === "mass", "a form's glyph follows its damage type and group");
  ok(headOf({ type: "bludgeoning", die: "d12" }).mass > headOf({ type: "bludgeoning", die: "d6" }).mass, "a heavier die draws a heavier head");
  ok(headPlates(headOf({ type: "slashing", traits: ["reach"] })).len - headPlates(headOf({ type: "slashing" })).len === HEAD.reach, "reach carries the head out by HEAD.reach");
  for (const id of KIT_STEPS) ok(existsSync(ROOT + KIT_SOUNDS[id]), `the ${id} sound is missing (${KIT_SOUNDS[id]})`);
});

/* ══ the thaumaturge ═══════════════════════════════════════════════════
   The native engine and pf2e-thaum-vuln share the gauge. A guard out of order asks the
   module into a half-written state (no GM: its flags set and no effect), a
   frequency never spent lets a once-a-round action fire every action, an
   implement keyed on a generic slug lights a bag mirror as the implement, a
   hero played from a diff plays on another player's change, and a name read
   off the token says what the GM hid. */
await section("the thaumaturge: native and module exploits, the reading, the implement in hand", async () => {
  const k8 = (o) => KR.kitOf(KIT_THAUM(() => null, o).actor, { loc });
  const up = k8({ up: "mortal" }), anti = k8({ up: "anti", held: "both" }), none = k8({ held: "none" });
  ok(up.id === "thaum" && up.up?.mode === "mortal-weakness" && up.up.value === 10 && up.up.type === "fire" && up.up.at?.uuid === "Scene.s.Token.gh", `Mortal Weakness is the module's self effect: its mark from the TokenMark, the value from EVValue, the type from its AdjustStrike (got ${JSON.stringify(up.up)})`);
  ok(anti.up?.mode === "personal-antithesis" && anti.up.value === 6 && !anti.up.type, "Personal Antithesis carries 2 + half the level and no type");
  const hidden = KR.kitOf(KIT_THAUM(() => null, { up: "mortal" }).actor, { evHideValues: true });
  ok(hidden.up.type === "fire" && !("value" in hidden.up), "the external module's mystified weakness stays hidden in the gauge and tooltip");
  ok(!("name" in (up.up.at ?? {})) && !("img" in (up.up.at ?? {})), "the reader carries the mark's uuid only: its face and name are the host's (markOf, the target plate's rule)");
  ok(KR.KIT_IDS.indexOf("thaum") >= 0 && KR.KIT_IDS.indexOf("thaum") < KR.KIT_IDS.indexOf("chamber"), "the thaumaturge's kit is keyed on the mechanic and comes before the chamber");
  ok(KR.kitOf(char({ actions: [act("ev2", "mark-quarry")] }))?.id !== "thaum" && KR.kitOf({ ...char(), itemTypes: { ...char().itemTypes, feat: [{ id: "f", slug: "exploit-vulnerability", type: "feat", system: {} }] } }) === null, "the kit is keyed on the action, never the class feature alone");
  ok(up.implements.map((x) => x.key).join() === "mirror,weapon" && up.implements[0].held && !up.implements[1].held && up.implements[1].conjure?.id === "sdf", "the implements: the mirror by its RollOption, the weapon by PF2e's weaponImplement flag, conjured by the action that granted it");
  { const th = KIT_THAUM(() => null, {}); th.actor.itemTypes.equipment.push({ id: "bag", slug: "mirror", name: "Mirror", type: "equipment", system: { equipped: { carryType: "held" }, traits: { value: [] }, rules: [] }, flags: {} });
    ok(KR.kitOf(th.actor).implements.filter((x) => x.key === "mirror").length === 1 && KR.kitOf(th.actor).implements[0].id === "mir", "a plain mirror in the pack is not the implement: implements are keyed on their own roll option or the implement tag"); }
  ok(none.empower && !none.empower.held && up.empower.held && up.empower.on, "Implement's Empowerment is PF2e's toggle, lit only while an implement is in hand");
  ok(k8({ reflected: true }).reflection?.up && k8({ reflected: true }).reflection.shatter?.dmg === 6 && !up.reflection.up, "the reflection stands while its self effect does; Shatter is the adept benefit, 2 + half the level");
  ok(!up.intensify && k8({ level: 9, intense: "mirror", up: "mortal" }).intensify?.on === "mirror" && k8({ level: 9, intense: "weapon" }).intensify?.on === "weapon", "Intensify Vulnerability appears at level 9; the mirror's is the kit's own effect, the weapon's the module's");
  ok(KR.kitOf(KIT_THAUM(() => null, { up: "mortal" }).actor, { evModule: false }).ev.module === false, "the reader distinguishes the native engine");
  ok(KR.seatKitOf(up).on && !/Ghoul/.test(KR.seatKitOf(up).word ?? "") && KR.seatKitOf(up).word === "Mirror Implement", "the seat says the implement in hand, never the creature or the value");

  /* the gauge and the hover */
  const bar = KV.KITBAR(KITS.thaum, t), rest = KV.KITBAR(EMPTY.thaum, t);
  ok(/class="gph-tv on"[^>]*data-kit="exploit"/.test(bar) && /<\/span>\s*<em class="gph-tvval">10</.test(bar) && /Ghoul Stalker/.test(bar.match(/class="gph-tv on"[^>]*title="([^"]*)"/)?.[1] ?? ""), "the EV slot holds the mark's face and the value Spectre learned; the name, never cut short, is the hover's");
  {
    /* the mode's FULL name, hung off the gauge's top edge (owner, 2026-12-10): never in the slot, where at level 9 it crowded the value */
    const slot = bar.slice(bar.indexOf('class="gph-tv'), bar.indexOf("</button>", bar.indexOf('class="gph-tv')));
    const kitEnd = bar.indexOf("</div>", bar.indexOf('class="gph-kit"'));
    const tab = bar.match(/<i class="gph-tvtag gph-tvmode" data-tone="[^"]*" data-mode="mortal-weakness" aria-hidden="true">([^<]*)<\/i>/);
    ok(tab?.[1] === t("GLRAIL.kit.thaum.mode.mortal") && tab[1] === "Mortal Weakness" && bar.indexOf("gph-tvmode") > kitEnd && !/gph-tvtag/.test(slot), "the mode's full name hangs above the slot, outside the gauge's clip, and never in the slot");
    const anti = KV.KITBAR(k8({ up: "anti", held: "both", level: 9 }), t);
    ok(anti.includes(`>${t("GLRAIL.kit.thaum.mode.antithesis")}</i>`) && t("GLRAIL.kit.thaum.mode.antithesis") === "Personal Antithesis", "Personal Antithesis is named in full too");
    ok(!/gph-tvmode/.test(KV.KITBAR({ ...KITS.thaum, exploiting: { stage: "present", card: { name: "x" } } }, t)) && /gph-tvmode/.test(KV.KITBAR({ ...KITS.thaum, exploiting: { stage: "read", card: { name: "x" }, reading: { mode: "personal-antithesis", value: 6 } } }, t)), "the hung name is not drawn for a target only presented; it is there to stamp once the answer is read");
    ok(!/"GLRAIL\.kit\.thaum\.tag\./.test(read("lang/pf2e-rail.en.json")), "no shortened mode word is left in the lang file");
  }
  ok(/data-imp="mirror"[^>]*data-kit="reflect"|data-kit="reflect"[^>]*data-imp="mirror"/.test(bar) && /data-kit="draw:weapon"/.test(bar) && /data-kit="intensify"/.test(bar) && /data-kit="tog:all\|implements-empowerment\|ime:0"/.test(bar), "the held mirror reflects, the dagger draws by its action, Intensify and Empowerment are presses");
  ok(/data-kit="shatter"/.test(rest) && /is-twofold/.test(rest) && /<span class="gph-tvtwin is-real">/.test(rest) && /<i class="gph-tvcut"/.test(rest) && /<span class="gph-tvtwin is-copy"/.test(rest), "while the reflection stands the mirror's cell is split on the cut into the mirror and its reflection, and its press is Shatter");
  ok(/Shift/.test(rest.match(/data-kit="shatter"[^>]*title="([^"]*)"|title="([^"]*)"[^>]*data-kit="shatter"/)?.slice(1).join("") ?? ""), "Shatter's hover says what the Shift-press does");
  {
    const both = KV.KITBAR(k8({ up: "mortal", held: "both", level: 9 }), t), one = KV.KITBAR(k8({ up: "mortal", held: "mirror", level: 9 }), t);
    ok(/data-kit="intensify:weapon"/.test(both) && /data-kit="intensify:mirror"/.test(both) && !/data-kit="intensify"/.test(both) && /data-kit="intensify"/.test(one) && !/data-kit="intensify:/.test(one), "Intensify is a chip per implement while both are in hand, one lens otherwise");
  }
  for (const html of [bar, rest]) for (const [, tag] of html.matchAll(/<button([^>]*)>/g)) ok(/data-tooltip-class="gph-ktip"/.test(tag) && /title="[^"]+"/.test(tag) && !/data-tooltip="/.test(tag), `every kit part says its whole rule on hover, as text: ${tag.slice(0, 80)}`);
  ok(!/gph-tvhero/.test(bar) && !/gph-tvhero/.test(rest), "the hero card is never drawn at rest");
  const reading = { ...KITS.thaum, exploiting: { stage: "read", card: { name: "Ghoul Stalker", img: "g.webp" }, reading: { mode: "mortal-weakness", value: 10, type: "fire" } } };
  const hero = KV.KITBAR(reading, t);
  ok(/class="gph-tvhero"[^>]*aria-hidden="true"/.test(hero) && /gph-tvhalf is-true/.test(hero) && /gph-tvhalf is-mirror/.test(hero) && /class="gph-tvroll"><b>10</.test(hero) && hero.includes(t("GLRAIL.kit.thaum.mode.mortal")), "the reading card: the face and its reflection either side of the cut, the mode in words, the value rolled into its window");
  ok(!/gph-tvhero/.test(KV.KITBAR({ ...reading, exploiting: { ...reading.exploiting, stage: "present" } }, t)), "the card is drawn only once the module has answered (read), never for a target only presented");
  for (const why of EX.DENY_WHY) { const d = KV.KITBAR({ ...KITS.thaum, exploiting: { stage: "deny", why } }, t); ok(d.includes(t(`GLRAIL.kit.thaum.short.${why}`)) && !/‹/.test(d), `a refusal for "${why}" says so in the slot`); }
  ok(/is-due/.test(KV.KITBAR({ ...k8({ held: "none" }), exploiting: { stage: "deny", why: "held" } }, t)), "refused for want of an implement, the implement cells ask for the draw");

  /* the beats */
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  ok(eq(kitMoments(k8({}), up), ["exploit"]) && eq(kitMoments(up, k8({})), ["lapse"]) && eq(kitMoments(up, up), []), "an exploit plays once; its end lapses");
  ok(eq(kitMoments(k8({ held: "none" }), k8({ held: "mirror" })), ["wield"]) && eq(kitMoments(k8({}), k8({ reflected: true })), ["reflect"]) && eq(kitMoments(k8({ reflected: true }), k8({})), ["shatter"]), "drawing, reflecting and the reflection's end are beats");
  ok(eq(kitMoments(k8({}), { ...k8({}), botched: { effect: "x" } }), ["botch"]), "a critical failure is a beat (the slot shakes)");

  /* the module's road, driven on the stand-in */
  const A = await import("../scripts/features/pf2e-rail/kits/act.mjs");
  const stand = (opts = {}, { gm = true, module = true, n = 1 } = {}) => {
    const th = KIT_THAUM(() => null, opts);
    th.target(n);
    let asked = 0;
    const api = { ...th.api, exploitVuln: async () => { asked++; return th.api.exploitVuln(); } };
    globalThis.game = { settings: { get: () => true }, combat: null, i18n: { localize: (x) => x, format: (x) => x }, user: { id: "pl", get targets() { return new Set(th.targets); } },
      users: { activeGM: gm ? { id: "gm", active: true, isGM: true } : null, filter: () => [], get: () => null }, get messages() { return th.messages; },
      ...(module ? { pf2eThaumVuln: api } : {}), pf2e: { rollItemMacro: async () => null } };
    globalThis.foundry = { applications: { instances: { get: (id) => (id === "ev-dialog" && th.dialog ? {} : undefined) } } };
    globalThis.ui = { notifications: { info: () => {} } };
    const host = { subj: { actor: th.actor }, root: null, exploiting: null, kitBusy: false, spent: [], denied: 0, ended: 0, presented: [],
      get model() { return { kit: KR.kitOf(th.actor) }; },
      presentExploit(o) { this.presented.push(o.why ? `${o.stage}:${o.why}` : o.stage); this.exploiting = { at: Date.now(), ...o }; return this.exploiting; },
      endExploit(p) { if (this.exploiting === p) { this.exploiting = null; this.ended++; } },
      nameOf(tk) { return tk.name; }, deny() { this.denied++; }, spendCtx: () => ({}), spend(c) { this.spent.push(c); } };
    return { th, host, btn: { getAttribute: () => null }, asked: () => asked };
  };
  const say = console.warn; console.warn = () => {};
  try {
    for (const [why, opts, env] of [["target", {}, { n: 2 }], ["target", {}, { n: 0 }], ["held", { held: "none" }, {}], ["gm", {}, { gm: false }], ["spent", { spent: true }, {}]]) {
      const { host, btn, asked, th } = stand(opts, env);
      await A.kitPress(host, "exploit", btn, {});
      ok(host.presented.join() === `deny:${why}` && asked() === 0 && !host.spent.length && host.denied === 1 && (th.ev.system.frequency.value === (opts.spent ? 0 : 1)), `refused for "${why}" before the module is asked, spending nothing (got ${host.presented}, asked ${asked()})`);
    }
    const prior = globalThis.CONFIG;
    try {
      const damageTypes = { piercing: "", fire: "" };
      globalThis.CONFIG = { PF2E: { damageTypes } };
      const native = (opts) => stand(opts, { module: false, gm: false });
      ok(exploitDC(-1, true) === 13 && exploitDC(8, false) === 24 && exploitDC(8, true) === 16 && exploitDC(25) === 50 && exploitDC(undefined) == null, "EV uses a level DC, with PwL and no rarity adjustment");
      for (const result of ["success", "critical", "failure", "crit", "cancel"]) {
        const { th, host, btn } = native({ result, up: "mortal" });
        let reading = null;
        host.chooseExploit = async (r) => {
          reading = r;
          ok(host.exploiting.stage === "choose" && th.ev.system.frequency.value === 0, "the check spends its use before choosing");
          th.target(3);
          return { weak: result === "success" ? r.mortal[0] : null };
        };
        await A.kitPress(host, "exploit", btn, {});
        const k = KR.kitOf(th.actor);
        ok(th.lastRoll.target === th.creatures.ghoul.actor && th.lastRoll.dc.value === 24 && th.lastRoll.dc.slug === EX.EV_MARK, "native roll targets the original creature without a GM");
        if (result === "cancel") {
          ok(!host.spent.length && th.ev.system.frequency.value === 1 && k.up?.value === 10 && host.exploiting.stage === "refused", "cancelled roll keeps the old mark and spends nothing");
          continue;
        }
        ok(host.spent.join() === "1" && th.ev.system.frequency.value === 0 && !host.kitBusy, "one rolled check, one action and one frequency");
        const effect = th.actor.itemTypes.effect.find((e) => e.getFlag(SUITE, EX.EV_FLAG));
        if (result === "crit") {
          ok(!reading && k.botched && !k.up && effect.system.rules[0].key === "GrantItem" && effect.system.duration.expiry === "turn-start", "critical failure replaces the mark with temporary Off-Guard");
          continue;
        }
        ok(k.up?.at?.uuid === th.creatures.ghoul.document.uuid && host.exploiting.stage === "read" && k.up.value === (result === "success" ? 10 : 6), "the original token and the native value survive retargeting and stale module flags");
        const rules = effect.system.rules;
        ok(rules.some(r => r.key === "AdjustStrike" && r.value === "magical") && rules.some(r => r.key === "EphemeralEffect" && r.selectors.includes("damage-received") && r.predicate.includes("action:strike")) && rules.some(r => r.key === "Weakness" && r.value === k.up.value && r.predicate.includes("origin:signature:th")), "magical Strikes and PF2e weakness only from this actor");
        if (result === "failure") ok(!reading && k.up.mode === "personal-antithesis", "failure does not open a choice or reveal defences");
        else {
          const html = choiceHTML({ ...reading, name: "<unsafe>" }, t);
          ok(html.includes("&lt;unsafe&gt;") && !html.includes("<unsafe>") && html.includes("fire") && html.includes("Personal Antithesis"), "choice escapes names and offers both available modes");
          ok(result === "critical" ? ["cold", "poison", "physical"].every(w => html.includes(w)) : !/cold|poison|physical/.test(JSON.stringify(reading)), "only a critical success discloses all IWR");
        }
      }
      for (const result of ["critical", "failure", "crit"]) {
        const { th, host, btn } = native({ result, up: "anti" });
        th.blind = true;
        let opened = false, notice;
        host.chooseExploit = async () => { opened = true; };
        globalThis.ui.notifications.info = (text) => { notice = text; };
        await A.kitPress(host, "exploit", btn, {});
        const k = KR.kitOf(th.actor);
        ok(!opened && !k.up && !k.botched && notice === "GLRAIL.kit.thaum.blind" && host.spent.join() === "1" && th.ev.system.frequency.value === 0, `blind ${result} spends the check and ends the old mark without disclosing the outcome`);
      }
      { const { th, host, btn } = native({ up: "anti" });
        th.creatures.ghoul.actor.attributes.weaknesses = [];
        host.chooseExploit = async r => { ok(!choiceHTML(r, t).includes("data-weak"), "no Mortal Weakness button without a weakness"); return null; };
        await A.kitPress(host, "exploit", btn, {});
        ok(!KR.kitOf(th.actor).up && host.spent.length === 1 && host.exploiting.stage === "refused", "closing after the roll ends the previous exploit"); }
      { const { th, host, btn } = native({});
        delete th.actor.skills["esoteric-lore"];
        await A.kitPress(host, "exploit", btn, {});
        ok(host.exploiting.why === "lore" && !host.spent.length, "a missing Lore statistic is explained without spending"); }
      { const { th, host, btn } = native({ level: 9, held: "weapon", up: "mortal" });
        await A.kitPress(host, "intensify", btn, {});
        const benefit = th.actor.itemTypes.effect.find(e => e.getFlag(SUITE, EX.INTENSIFY_FLAG) === "weapon");
        const bonus = benefit?.system.rules[0];
        ok(bonus?.value === 2 && bonus.type === "status" && bonus.predicate.includes("target:mark:exploit-vulnerability") && benefit.system.duration.expiry === "turn-start", "native Weapon Intensify is scoped to the mark for one round"); }
      { const { th } = native({});
        const token = th.creatures.ghoul, actor = th.actor;
        token.actor.sourceId = "kind";
        token.actor.attributes.weaknesses.push({ type: "holy", value: 10 });
        const r = readingFor(actor, token.actor, 3);
        ok(r.mortal.length === 2 && readingFor(actor, token.actor, 2).mortal.length === 1, "a tie reveals only one greatest weakness on success");
        const peers = ["kind", "different"].map(signature => ({ signature, sourceId: signature, attributes: { weaknesses: [{ type: "fire", value: 4 }] } }));
        const data = () => exploitEffect({ actor, token, item: th.ev, degree: 3, weak: r.mortal[0], peers, damageTypes: Object.keys(damageTypes), t });
        const weak = () => data().system.rules.find(x => x.key === "Weakness" && x.value === 4);
        ok(eq(weak().predicate[1].or, ["self:signature:kind"]), "Mortal Weakness includes a matching source with its own value");
        actor.itemTypes.feat.push({ slug: "sympathetic-vulnerabilities" });
        ok(weak().predicate[1].or.includes("self:signature:different"), "Sympathetic Vulnerabilities extends the same weakness to a different source"); }
    } finally { globalThis.CONFIG = prior; }
    { const { host, btn, th, asked } = stand({ lag: 5 });
      const going = A.kitPress(host, "exploit", btn, {});
      ok(host.exploiting?.stage === "present" && host.kitBusy, "a press presents the target before the module answers");
      await going;
      ok(asked() === 1 && th.ev.system.frequency.value === 0 && host.spent.join() === "1", `the check rolled: the once a round is spent as PF2e spends it, and the action (freq ${th.ev.system.frequency.value}, spent ${host.spent})`);
      await new Promise((r) => setTimeout(r, EX.CHOOSE_POLL + 30));
      ok(host.exploiting?.stage === "choose" && th.dialog, "a success waits on the module's own window (the slot says Choose)");
      const was = KR.kitOf(th.actor);
      await th.choose("mortal-weakness");
      const now = KR.kitOf(th.actor), beats = A.exploitAnswer(host, kitMoments(was, now), now);
      ok(host.exploiting?.stage === "read" && host.exploiting.reading?.mode === "mortal-weakness" && host.exploiting.reading.value === 10 && !beats.includes("exploit"), "the module's answer commits the stand it presented, with the reading, and the diff's beat is the hero's");
      await new Promise((r) => setTimeout(r, EX.EXPLOIT.fallback + EX.PRESENT.fallback + 60));
      ok(host.exploiting === null && host.ended === 1, "the slot is the model's again once the commit has landed"); }
    /* the module's buttons await nothing: its window is gone several round trips before its effect lands */
    { const { host, btn, th } = stand({ lag: 5 });
      await A.kitPress(host, "exploit", btn, {});
      await new Promise((r) => setTimeout(r, EX.CHOOSE_POLL + 30));
      const was = KR.kitOf(th.actor), late = th.choose("mortal-weakness", EX.CHOOSE_POLL * 3);
      await new Promise((r) => setTimeout(r, EX.CHOOSE_POLL * 2 + 30));
      ok(host.exploiting?.stage === "choose" && !th.dialog, "a window closed with a choice keeps the target while the module's answer is on its way");
      await late;
      A.exploitAnswer(host, kitMoments(was, KR.kitOf(th.actor)), KR.kitOf(th.actor));
      ok(host.exploiting?.stage === "read", "the answer landing after the window closed still commits the stand, with the hero"); }
    { const { host, btn, th } = stand({ lag: 2 });
      const going = A.kitPress(host, "exploit", btn, {});
      await A.kitPress(host, "exploit", btn, {});
      await going;
      ok(host.presented.join() === "present", "a second press while an exploit stands is ignored"); th.closeDialog();
      const stood = host.exploiting;
      await new Promise((r) => setTimeout(r, EX.CHOOSE_SETTLE + EX.CHOOSE_POLL * 2 + 40));
      ok(stood?.stage === "refused" && !KR.kitOf(th.actor).up && th.ev.system.frequency.value === 0, "the module's window closed with no choice lets the target go"); }
    { const { host, btn, th } = stand({ result: "cancel" });
      await A.kitPress(host, "exploit", btn, {});
      ok(host.exploiting?.stage === "refused" && th.ev.system.frequency.value === 1 && !host.spent.length && host.denied === 1, "a check dialog cancelled writes nothing and spends nothing"); }
    { const { host, btn, th } = stand({ result: "failure" });
      const was = KR.kitOf(th.actor);
      await A.kitPress(host, "exploit", btn, {});
      const now = KR.kitOf(th.actor); A.exploitAnswer(host, kitMoments(was, now), now);
      ok(now.up?.mode === "personal-antithesis" && host.exploiting?.stage === "read", "a failure is Personal Antithesis, committed with the hero"); }
    { const { host, btn, th } = stand({ result: "crit" });
      const was = KR.kitOf(th.actor);
      await A.kitPress(host, "exploit", btn, {});
      const now = KR.kitOf(th.actor), beats = A.exploitAnswer(host, kitMoments(was, now), now);
      ok(now.botched && host.exploiting?.stage === "botch" && !beats.includes("botch"), "a critical failure lets the target go with the slot's botch, never a hero"); }
    { const { host } = stand({ up: "mortal" });
      const k = KR.kitOf(KIT_THAUM(() => null, { up: "mortal" }).actor);
      ok(A.exploitAnswer(host, ["exploit"], k).join() === "exploit" && host.exploiting === null, "with no stand of this rail's the diff plays the slot's short form: an exploit from the sheet, a macro or another client has no hero"); }
    /* the implements */
    { const { host, btn, th } = stand({ held: "none" });
      const r = await A.kitPress(host, "draw:weapon", btn, {});
      ok(th.dagger.system.equipped.carryType === "held" && host.spent.join() === "1", "the dagger is drawn by the Spectral Dagger action, then held"); void r; }
    { const { host, btn, th } = stand({ held: "none" });
      await A.kitPress(host, "draw:mirror", btn, {});
      ok(th.mirror.system.equipped.carryType === "held" && host.spent.join() === "1", "the mirror is drawn by PF2e's carry change (Interact)"); }
    { const { host, btn, th } = stand({ held: "mirror" });
      const asked = []; host.pickSquare = async () => ({ x: 600, y: 500 }); host.askMirror = (p) => { asked.push(p); return p.op === "reflect" ? th.reflect(p.x, p.y) : p.op === "end" ? th.endReflection({ swap: !!p.swap }) : null; };
      await A.kitPress(host, "reflect", btn, {});
      ok(KR.kitOf(th.actor).reflection?.up && host.spent.join() === "1", "Mirror's Reflection: a square picked, the GM's half asked, the action spent");
      const rolled = []; host.rollShatter = async (_a, _k, o) => { rolled.push(o); };
      await A.kitPress(host, "shatter", btn, {});
      ok(rolled.length === 1 && rolled[0]?.self === false && !KR.kitOf(th.actor).reflection?.up && asked.at(-1)?.op === "end" && !("swap" in asked.at(-1)) && th.lastEnd?.swap === false, "a press shatters the reflection: PF2e's damage rolled, the reflection ended, Spectre stays where he is");
      await A.kitPress(host, "reflect", btn, {});
      await A.kitPress(host, "shatter", btn, { shiftKey: true });
      ok(rolled.length === 2 && rolled[1]?.self === true && asked.at(-1)?.swap === true && th.lastEnd?.swap === true && !KR.kitOf(th.actor).reflection?.up, "a Shift-press shatters Spectre's own space, and the GM moves him into the reflection's place"); }
    /* Shatter's card is PF2e's own for the adept benefit's @Damage: Chat Cards titles it by its origin and reads its trait row */
    { const { th } = stand({ held: "mirror", reflected: true });
      const k = KR.kitOf(th.actor), adept = th.actor.items.get(k.reflection.shatter.id);
      adept.system.traits.value = ["thaumaturge"]; adept.getOriginData = () => ({ uuid: adept.uuid, type: adept.type });
      const sent = [], renders = [];
      class DamageRoll { constructor(formula, data, options) { this.formula = formula; this.options = options; } toMessage(data) { sent.push({ formula: this.formula, ...data }); return data; } }
      const was = { CONFIG: globalThis.CONFIG, ChatMessage: globalThis.ChatMessage };
      globalThis.CONFIG = { Dice: { rolls: [DamageRoll] }, PF2E: { actionTraits: { thaumaturge: "PF2E.TraitThaumaturge", manipulate: "PF2E.TraitManipulate" }, traitsDescriptions: { thaumaturge: "PF2E.TraitDescriptionThaumaturge" } } };
      globalThis.ChatMessage = { getSpeaker: (o) => ({ actor: o.actor?.id ?? null }) };
      globalThis.foundry.applications.handlebars = { renderTemplate: async (path, o) => { renders.push([path, o]); return `<h4 class="action"><strong>${o.title}</strong></h4>`; } };
      try {
        for (const self of [false, true]) {
          await A.rollShatter(th.actor, k, { self });
          const m = sent.at(-1), ctx = m?.flags?.pf2e?.context, tags = traitsIn(m?.flavor);
          ok(m?.flags?.pf2e?.origin?.uuid === adept.uuid && renders.at(-1)?.[0] === "systems/pf2e/templates/chat/action/header.hbs" && renders.at(-1)?.[1]?.title === adept.name, `Shatter's card (${self ? "Shift-press" : "press"}) names the Adept Benefit (Mirror) item as its origin and in PF2e's header, so Chat Cards titles it by the item, never "Damage"`);
          ok(ctx?.type === "damage-roll" && ctx.options.includes("area-damage") && eq(ctx.traits, ["thaumaturge"]) && tags.length === 1 && tags[0].slug === "thaumaturge" && tags[0].label === "PF2E.TraitThaumaturge", `Shatter's card (${self ? "Shift-press" : "press"}) carries the item's action traits in its context and in PF2e's trait row`);
          ok(!("sourceType" in ctx), "Shatter's card calls for no save (the rule has none), so it never waits on one");
        }
      } finally { globalThis.CONFIG = was.CONFIG; globalThis.ChatMessage = was.ChatMessage; delete globalThis.foundry.applications.handlebars; } }
    { const { host, btn, th } = stand({ held: "mirror" });
      host.pickSquare = async () => null; host.askMirror = () => true;
      await A.kitPress(host, "reflect", btn, {});
      ok(!KR.kitOf(th.actor).reflection?.up && !host.spent.length && host.denied === 1, "a reflection with no square picked spends nothing"); }
    { const { host, btn, th } = stand({ level: 9, up: "mortal", held: "mirror" });
      await A.kitPress(host, "intensify", btn, {});
      ok(KR.kitOf(th.actor).intensify?.on === "mirror" && host.spent.join() === "1", "the mirror's Intensify is the kit's own effect (concealed to the mark)"); }
    { const { host, btn, th } = stand({ level: 9, up: "mortal", held: "weapon" });
      await A.kitPress(host, "intensify", btn, {});
      ok(KR.kitOf(th.actor).intensify?.on === "weapon", "the weapon's Intensify is the module's"); }
    { const { host, btn, th } = stand({ level: 9, up: "mortal", held: "both" });
      await A.kitPress(host, "intensify:mirror", btn, {});
      ok(KR.kitOf(th.actor).intensify?.on === "mirror", "with both in hand the mirror's chip intensifies the mirror (the kit's effect), never the module's weapon"); }
    { const { host, btn, th } = stand({ level: 9, up: "mortal", held: "both" });
      await A.kitPress(host, "intensify:weapon", btn, {});
      ok(KR.kitOf(th.actor).intensify?.on === "weapon", "with both in hand the weapon's chip asks the module"); }
    { const { host, btn, th } = stand({ level: 9, up: "mortal", held: "mirror" });
      await A.kitPress(host, "intensify:weapon", btn, {});
      ok(!KR.kitOf(th.actor).intensify?.on && host.denied === 1 && !host.spent.length, "a chip for an implement not in hand is refused, spending nothing"); }
  } finally { console.warn = say; }
  ok(EX.inReach({ col: 0, row: 0 }, { col: 3, row: 0 }) && EX.inReach({ col: 0, row: 0 }, { col: 2, row: 2 }) && !EX.inReach({ col: 0, row: 0 }, { col: 3, row: 3 }) && !EX.inReach({ col: 0, row: 0 }, { col: 0, row: 0 }), "a reflection stands within 15 feet, PF2e's diagonal, never on the token's own square");

  /* the source: guard order, the frequency, the GM's half, the host */
  const a = strip(src["act.mjs"]);
  const peek = host.slice(host.indexOf("async pressPeek("));
  ok(peek.includes('item.id === this.model?.kit?.ev?.id') && peek.indexOf('kitPress(this, "exploit"') >= 0 && peek.indexOf('kitPress(this, "exploit"') < peek.indexOf("game.pf2e.rollItemMacro"), "Use in the Actions tab goes through the same exploit before the plain action fallback");
  const guard = a.slice(a.indexOf("export function evGuard("), a.indexOf("export function evRolled("));
  const order = EX.DENY_WHY.map((w) => guard.indexOf(`return "${w}"`));
  ok(order.every((i, n) => i > 0 && (n === 0 || i > order[n - 1])), `the guards run in DENY_WHY's order (target, token, held, gm, spent, lore): ${order}`);
  ok(/authorityGM\(\)/.test(guard) && /enforceHeldImplement/.test(guard), "no GM online is refused (the authority GM: a truth GM first); the held implement follows the module's own setting");
  ok(/item\.update\(\{ "system\.frequency\.value": Math\.max\(0, v - 1\) \}\)/.test(a) && /useHeld\(item, \(\) => item\.update/.test(a), "the frequency is spent as createUseActionMessage spends it, held out of combat");
  const ex = a.slice(a.indexOf("async function exploit("), a.indexOf("async function drawImplement("));
  ok(ex.indexOf("evGuard(") < ex.indexOf("exploitVuln()") && ex.indexOf("control?.(") < ex.indexOf("exploitVuln()") && ex.indexOf("evRolled(") > ex.indexOf("exploitVuln()") && ex.indexOf("spendFrequency(") > ex.indexOf("evRolled("), "guard, control Spectre's own token, ask the module, then spend only if the check was rolled");
  ok(/nameOf\(tk\) \|\| t\("GLRAIL\.skill\.target"\)/.test(ex), "a target the player may not name is presented as the target");
  const gm = a.slice(a.indexOf("async function onMirrorAsk("), a.indexOf("export function installMirror("));
  ok(/if \(!isAuthority\(\)/.test(gm) && /meta\?\.attested/.test(gm) && /testUserPermission\?\.\(user, "OWNER"\)/.test(gm) && /inReach\(/.test(gm) && /x\.key === "mirror" && x\.held/.test(gm), "the GM's half re-derives everything: the authority, the attested owner, the mirror in hand, the reach");
  ok(/if \(payload\.op === "end"\) \{ if \(k\.reflection\.up && k\.reflection\.shatter\) await endReflection\(actor, \{ swap: payload\.swap === true \}\)/.test(gm) && /if \(swap && tok\) to = \{ x: tok\.x, y: tok\.y \};/.test(a), "the GM's end takes Spectre into the reflection's place only for a Shift-press, and only after the same re-derivation");
  /* inside updateToken the prepared x/y is the animated position (v14's movement API): where it was */
  ok(/to: isRefl \? \{ x: changes\.x \?\? doc\._source\.x, y: changes\.y \?\? doc\._source\.y \}/.test(a), "a moved reflection is followed to where it went (changes, _source), never the hook's animated x/y");
  ok(/actorLink|doc\.toObject\(\)/.test(gm) && /REFLECTION_FLAG/.test(gm), "a reflection is a copy of Spectre's own token (his linked actor), flagged");
  /* live-only, found in a scratch world (2026-12-10): a copied token keeps its sight, so the reflection was a second vision source */
  ok(/setProperty\(data, "sight\.enabled", false\)/.test(gm) && /setProperty\(data, "light\.dim", 0\)/.test(gm) && /setProperty\(data, "light\.bright", 0\)/.test(gm) && gm.indexOf('"sight.enabled", false') < gm.indexOf("createEmbeddedDocuments(\"Token\""), "the reflection has no sight and no light of its own: one vision source, Spectre's");
  /* PF2e 8.7's changeCarryType posts nothing: the draw's Interact card is PF2e's Draw's own, or the same card for the mirror */
  const dr = a.slice(a.indexOf("async function drawImplement("), a.indexOf("const askMirror ="));
  ok(/aux\.execute\(\)/.test(dr) && /await postDraw\(actor, item\)/.test(dr) && dr.indexOf("changeCarryType") < dr.indexOf("postDraw("), "a weapon is drawn by PF2e's own Draw (its auxiliary action, which posts the Interact card); the mirror's carry change is followed by the same card");
  const pd = a.slice(a.indexOf("export async function postDraw("), a.indexOf("async function drawImplement("));
  ok(/if \(!game\.combat/.test(pd) && /PF2E\.Actions\.Interact\.Draw1H\.Title/.test(pd) && /systems\/pf2e\/templates\/chat\/action\/flavor\.hbs/.test(pd) && /CHAT_MESSAGE_STYLES\.EMOTE/.test(pd), "the mirror's Interact card is PF2e's (its templates, Draw (1H), the emote style), and only in an encounter, as PF2e's own Draw");
  /* the slot's Choose… is drawn by the view: the stage must render, not only set data-stage */
  ok(/p\.stage = "choose"; if \(typeof host\.render === "function"\) host\.render\(\);/.test(ex), "the module's window open: the slot is redrawn, so it says Choose…");
  ok(/if \(this\.exploiting && mo\.kit\?\.length\) mo\.kit = exploitAnswer\(this, mo\.kit, model\.kit\);/.test(host) && /if \(o\.kit\?\.id === "thaum"\) o\.kit = exploited\(o\.kit, \{ markOf: \(u\) => this\.markOf\(u\), exploiting: this\.exploiting \}\);/.test(host), "the host commits a stand only off the answer, and draws the mark as markOf lets this viewer see it");
  ok(/presentExploit\(\{[^)]*\} = \{\}\) \{\s*if \(!this\.model\?\.kit \|\| this\.model\.readonly/.test(host), "a rail that is not the character's own (read-only) presents nothing: no hero there");
  ok(/installMirror\(\)/.test(read("scripts/features/pf2e-rail/index.mjs")) && /onReady\(\) \{[\s\S]*installMirror\(\)/.test(read("scripts/features/pf2e-rail/index.mjs")), "the GM's half is installed from onReady, never at import");

  /* the timing and the skin */
  const drv = read("scripts/features/pf2e-rail/drive.mjs");
  ok(/for \(const k of \["open", "meet", "read", "fold"\]\) hero\.style\.setProperty\(`--gph-v\$\{k\}`, String\(READ\[k\]\)\)/.test(drv) && /scent = foldEvCard\(root, hero, slot\)/.test(drv), "drive.mjs writes the hero's steps from READ and measures the window the card unfolds from");
  ok(EX.READ.open < EX.READ.meet && EX.READ.meet < EX.READ.read && EX.READ.read < EX.READ.fold && EX.READ.fold < 1 && EX.READ.length === "--gl-d-slow", "the reading's steps are in order inside one --gl-d-slow");
  const css = read("styles/pf2e-rail.css");
  for (const k of ["open", "meet", "read", "fold"]) ok(new RegExp(`var\\(--gph-v${k}, ${EX.READ[k]}\\)`).test(css) && !new RegExp(`var\\(--gph-v${k}, (?!${EX.READ[k]}\\))`).test(css), `the stylesheet's fallback for the reading's ${k} is READ.${k}`);
  ok(/\.gph-tvhero:not\(\.is-exploit\) \{ display: none; \}/.test(css) && /\.gph-tvhero \{[^}]*width: var\(--gph-vw\)/.test(css), "the hero is hidden until the answer plays it, and is the gauge's width");
  for (const [, name, body] of css.matchAll(/@keyframes (gph-tv[a-z]+) \{((?:[^{}]*\{[^}]*\})*)\s*\}/g)) for (const [, prop] of body.matchAll(/([a-z-]+)\s*:/g)) ok(["transform", "opacity", "translate", "scale", "rotate", "clip-path"].includes(prop), `@keyframes ${name} animates ${prop}; the kit moves by transform, opacity and the cut's clip`);
});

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

/* the dedication tabs, Treat Condition and One Shot, One Kill's arm (tools/pf2e-dedications-pins.mjs) */
await (await import("./pf2e-dedications-pins.mjs")).dedicationPins({ ok, section });

console.log(problems.length ? `\n${problems.length} problem(s):\n  ${problems.join("\n  ")}` : `\nall ${passed} assertions pass`);
process.exit(problems.length ? 1 : 0);
