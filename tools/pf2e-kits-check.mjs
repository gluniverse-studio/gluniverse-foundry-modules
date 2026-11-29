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
import { KIT_BEATS, KIT_SOUNDS, formChange, kitMoments } from "../scripts/features/pf2e-rail/kits/moments.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (p) => readFileSync(ROOT + p, "utf8").replace(/\r\n/g, "\n");
const problems = [];
let passed = 0;
const ok = (cond, msg) => { if (cond) passed++; else problems.push(msg); };
const section = (title, fn) => {
  const before = problems.length;
  try { fn(); } catch (e) { problems.push(`${title}: threw ${e?.stack ?? e}`); }
  console.log(`${problems.length === before ? "✓" : "✗"} ${title}`);
};
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const lang = JSON.parse(read("lang/pf2e-rail.en.json"));
const seen = new Set();
const t = (k, d) => { seen.add(k); let s = lang[k] ?? `‹${k}›`; if (d) for (const [a, b] of Object.entries(d)) s = s.replaceAll(`{${a}}`, String(b)); return s; };
const loc = (k) => `L:${k}`;
const DIR = "scripts/features/pf2e-rail/kits/";
const src = Object.fromEntries(["read.mjs", "view.mjs", "moments.mjs", "act.mjs"].map((f) => [f, read(DIR + f)]));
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

section("the readers are pure", () => {
  for (const f of ["read.mjs", "view.mjs", "moments.mjs"]) {
    const code = strip(src[f]);
    for (const g of ["game", "canvas", "ui", "CONFIG", "Hooks", "foundry", "document", "window", "fromUuid"]) ok(!new RegExp(`(?<![.\\w"'\`/-])${g}\\b(?!\\s*:)`).test(code), `kits/${f} reaches ${g}; this check drives it under Node`);
  }
});

section("the chamber reads rounds, never PF2e's room", () => {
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

section("panache, ikons, quarry and monk", () => {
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

section("the seat says one glyph, never a name or a number", () => {
  const seats = [KR.kitOf(aaron(rifle([FIRE_ROUND], 0))), KR.kitOf(hangedman(true)), KR.kitOf(reaper("victors-wreath")), KR.kitOf(spectre(true)), KR.kitOf(vital(true, ))].map(KR.seatKitOf);
  ok(seats.every((s) => s.on), "every lit kit lights its seat");
  ok(seats[0].word === "Elemental Fire" && seats[2].word === "victors-wreath" && seats[4].word === "Tiger", "the seat's word is the round, the ikon, the stance");
  ok(!seats[3].word, "a quarry's seat never names the creature");
  ok(KR.seatKitOf(null) === null && KR.seatKitOf(KR.kitOf(spectre(false))).on === false, "no kit, no seat glyph; no quarry, an unlit one");
});

/* ══ forms ═════════════════════════════════════════════════════════════ */

section("a weapon's forms change only the form's own fields", () => {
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

section("every kit draws, and every press it draws is answered", () => {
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
  for (const v of ["load", "unload", "aim", "panache", "spark", "use", "form", "mark", "unmark", "stance", "flurry", "tog", "open"]) ok(verbs.has(v), `no fixture draws the "${v}" press`);
  for (const v of verbs) ok(v === "noop" ? /verb === "noop"/.test(press) : press.includes(`v === "${v}"`), `the view draws data-kit="${v}:…", which kitPress never answers`);
  for (const [, v] of press.matchAll(/v === "([a-z]+)"/g)) ok(verbs.has(v), `kitPress answers "${v}", which no kit draws`);
  const opens = new Set([...html.matchAll(/data-kit="open:([a-z]+)/g)].map((m) => m[1]));
  for (const o of opens) ok(o === "forms" || new RegExp(`panel === "${o}"`).test(src["view.mjs"]), `the view opens a "${o}" panel KITPANEL never builds`);
  ok(/if \(d\.kit\) return kitPress\(this, d\.kit, b, e\);/.test(host), "the host hands every data-kit press to kitPress");
  ok(/kind === "kit"\) return this\.kitDrawer\(\)/.test(host), "the kit drawer is a host drawer");
  ok(/aria-disabled="true"/.test(KV.KITPANEL(KITS.chamber, "ammo", t).body) && /getAttribute\("aria-disabled"\) === "true"\) return deny\(\)/.test(kp), "an empty ammo stack is drawn disabled, and kitPress refuses a disabled press");
});

/* ══ the moments ═══════════════════════════════════════════════════════ */

section("a beat plays once, for the change that caused it", () => {
  const c = (loaded, aim = false) => ({ ...KITS.chamber, ...(loaded ? {} : { loaded: undefined }), remaining: loaded ? 1 : 0, aim: { ...KITS.chamber.aim, on: aim } });
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  ok(eq(kitMoments(c(false), c(true)), ["load"]) && eq(kitMoments(c(true), c(false)), ["fire"]) && eq(kitMoments(c(true), c(true)), []), "the chamber loads and fires once");
  ok(eq(kitMoments(c(true), c(true, true)), ["aim"]), "Aim draws the lens in");
  ok(eq(kitMoments(EMPTY.panache, KITS.panache), ["ignite"]) && eq(kitMoments(KITS.panache, EMPTY.panache), ["spend"]), "Panache ignites and is spent");
  ok(eq(kitMoments(KR.kitOf(reaper("victors-wreath")), KITS.ikons), ["spark"]) && eq(kitMoments(KITS.ikons, KITS.ikons), []), "the spark travels only when it moves");
  ok(eq(kitMoments(EMPTY.quarry, KITS.quarry), ["mark"]) && eq(kitMoments(KITS.quarry, EMPTY.quarry), []), "marking plays; letting go does not");
  ok(eq(kitMoments(EMPTY.monk, KITS.monk), ["stance"]), "a stance strikes its sigil");
  ok(eq(kitMoments(KITS.chamber, KITS.panache), []) && eq(kitMoments(null, KITS.chamber), []), "a different kit (another character) plays nothing");
  const rail = (key) => ({ strikes: { list: [{ id: "0", form: { key, n: 8 } }] } });
  ok(eq(kitMoments(null, null, formChange(rail("scythe"), rail("maul"))), ["morph"]) && eq(formChange(rail("scythe"), rail("scythe")), {}), "a form change turns the wheel, once");
  for (const b of KIT_BEATS) {
    ok(existsSync(ROOT + KIT_SOUNDS[b]) && readFileSync(ROOT + KIT_SOUNDS[b]).subarray(0, 4).toString() === "RIFF", `the ${b} beat's sound ${KIT_SOUNDS[b]} is missing or not a WAV`);
  }
  ok(/sound: playKitSound/.test(host), "the host plays the kits' sounds through playKitSound");
  const css = read("styles/pf2e-rail.css");
  for (const b of KIT_BEATS) ok(css.includes(`.is-${b}`), `no rule plays the ${b} beat (.is-${b})`);
});

/* ══ the watcher ═══════════════════════════════════════════════════════ */

section("Panache follows bravado and finishers, on one client, after the dice", () => {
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

section("every key resolves, including the runtime-built ones", () => {
  for (const id of KR.KIT_IDS) {
    ok(lang[`GLRAIL.kit.${id}.label`], `GLRAIL.kit.${id}.label is built at runtime (KITBAR) and missing`);
    for (const s of ["on", "off"]) ok(lang[`GLRAIL.kit.seat.${id}.${s}`], `GLRAIL.kit.seat.${id}.${s} is built at runtime (SEATKIT) and missing`);
  }
  const all = [...Object.values(src), host].join("\n");
  for (const [, k] of all.matchAll(/["'`](GLRAIL\.kit\.[A-Za-z0-9.]+)["'`]/g)) ok(lang[k], `${k} is used and missing from lang/pf2e-rail.en.json`);
  ok(lang["GLRAIL.settings.kitVolume.name"] && lang["GLRAIL.settings.kitVolume.hint"], "the kit volume setting has its words");
  for (const k of Object.keys(lang)) if (k.startsWith("GLRAIL.kit.")) ok(!Object.keys(lang).some((o) => o.startsWith(`${k}.`)), `${k} is both a key and the head of another; Foundry drops the whole file`);
});

section("the kits' skin is scoped and tokenised", () => {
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
