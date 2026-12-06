#!/usr/bin/env node
/**
 * Trauma — consistency check.
 *
 * Everything here fails silently: a ceiling one tenth off is a plausible
 * number, a Severe Blow accepted on a player's word gives a Trauma nobody
 * earned, a flag key renamed forgets every character's Trauma in the live
 * campaign, and a reader whose answer drifts from what the resource bars and
 * the PF2e HUD read draws a seal at the wrong place. Zero problems required.
 *
 * Usage: node tools/trauma-check.mjs
 */

import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (p) => readFileSync(ROOT + p, "utf8").replace(/\r\n/g, "\n");
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const problems = [];
let passed = 0;
const ok = (cond, msg) => { if (cond) passed++; else problems.push(msg); };
const section = async (title, fn) => {
  const before = problems.length;
  try { await fn(); } catch (e) { problems.push(`${title}: threw ${e?.stack ?? e}`); }
  console.log(`${problems.length === before ? "✓" : "✗"} ${title}`);
};
const J = JSON.stringify;
/** The body of a function, from its head to its matching brace. */
const bodyOf = (text, head) => {
  const at = text.indexOf(head);
  if (at < 0) return "";
  const open = text.indexOf("{", text.indexOf(")", at));
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return text.slice(open, i + 1);
  }
  return "";
};

const DIR = "scripts/features/trauma/";
const FILES = readdirSync(ROOT + DIR).filter((f) => f.endsWith(".mjs"));
const src = Object.fromEntries(FILES.map((f) => [f, read(DIR + f)]));

const C = await import("../scripts/features/trauma/constants.mjs");
const R = await import("../scripts/features/trauma/rules.mjs");
const V = await import("../scripts/features/trauma/vitality.mjs");
const D = await import("../scripts/features/trauma/damage.mjs");
const P = await import("../scripts/features/trauma/prepare.mjs");
const VW = await import("../scripts/features/trauma/view.mjs");
const RA = await import("../scripts/features/trauma/rest-app.mjs");
const { fakePc, vitality, WHOLE_MAX, LEVEL } = await import("./trauma-fixtures.mjs");
const lang = JSON.parse(read("lang/trauma.en.json"));
const core = JSON.parse(read("lang/en.json"));
const t = (key, data) => {
  let s = lang[key] ?? key;
  for (const [k, v] of Object.entries(data ?? {})) s = s.replaceAll(`{${k}}`, String(v));
  return s;
};

await section("the rules: what gives a Trauma, one per event", () => {
  const T = R.traumaTrigger;
  ok(T({ oldHp: 5, newHp: 0, base: 49 }) === "droppedToZero", "dropping from above 0 to 0 is a Trauma");
  ok(T({ oldHp: 0, newHp: 0, base: 49, critical: true }) === null, "damage at 0 Hit Points gives none (the character did not drop)");
  ok(T({ oldHp: 49, newHp: 24, base: 49, critical: true }) === "severeBlow", "a critical taking 25 of a 49 base (at least half) is a Severe Blow");
  ok(T({ oldHp: 49, newHp: 25, base: 49, critical: true }) === null, "24 of 49 is under half: no Severe Blow");
  ok(T({ oldHp: 49, newHp: 24, base: 49, critical: false }) === null, "half the base without a critical is no Severe Blow");
  ok(T({ oldHp: 30, newHp: 0, base: 49, critical: true }) === "droppedToZero", "both at once is one Trauma, for dropping to 0");
  ok(T({ oldHp: 20, newHp: 30, base: 49, critical: true }) === null, "healing gives none");
  /* the threshold is the base maximum, not what is left: a Drained character is held to the whole */
  ok(T({ oldHp: 39, newHp: 15, base: 49, critical: true }) === null && T({ oldHp: 39, newHp: 14, base: 49, critical: true }) === "severeBlow", "Severe Blow is half the BASE maximum (Drained does not lower it)");
});

await section("the rules: the track, the ceiling, the penalties, Trauma-Doomed", () => {
  ok(J(R.gain({ trauma: 4, traumaDoomed: 0 })) === J({ trauma: 5, traumaDoomed: 0, overflow: false }), "Trauma 4 → 5");
  ok(J(R.gain({ trauma: 5, traumaDoomed: 0 })) === J({ trauma: 5, traumaDoomed: 1, overflow: true }), "at Trauma 5 a further Trauma is a Trauma-Doomed");
  ok(J(R.gain({ trauma: 5, traumaDoomed: 2 })) === J({ trauma: 5, traumaDoomed: 3, overflow: true }), "…and keeps counting");
  for (let tr = 0; tr <= 5; tr++) for (let d = 0; d <= (tr === 5 ? 3 : 0); d++) {
    const g = R.gain({ trauma: tr, traumaDoomed: d });
    ok(J(R.adjust(g, -1)) === J({ trauma: tr, traumaDoomed: d }), `the GM's −1 is gain's exact inverse at ${tr}/${d}`);
  }
  ok(J(R.adjust({ trauma: 0, traumaDoomed: 0 }, -1)) === J({ trauma: 0, traumaDoomed: 0 }), "−1 at nothing stays at nothing");
  ok(J(R.adjust({ trauma: 3, traumaDoomed: 0 }, 4)) === J({ trauma: 5, traumaDoomed: 2 }), "+4 from 3 is two pips then two Trauma-Doomed");
  ok(J([0, 1, 2, 3, 4, 5].map((n) => R.ceilingOf(49, n))) === "[49,44,39,34,29,24]", "each Trauma holds back a tenth: 49 → 44, 39, 34, 29, 24 (floored)");
  ok(R.ceilingOf(1, 5) === 1 && R.ceilingOf(0, 0) === 1, "the ceiling is never under 1");
  ok(R.ceilingOf(44, 2) === 35, "the ceiling is taken from the drained maximum: 44 at Trauma 2 is 35");
  ok(R.baseMaxOf({ drainedMax: 39, drained: 2, level: 5 }) === 49 && R.baseMaxOf({ drainedMax: 10, drained: 1, level: 0 }) === 11, "the base maximum is PF2e's plus Drained × max(1, level), as PF2e's Drained takes it");
  for (let n = 0; n <= 5; n++) {
    const p = R.penaltiesOf(n);
    ok(n >= 3 ? p.acSave === -1 && p.speed === -5 && p.on : p.acSave === 0 && p.speed === 0 && !p.on, `the penalties at Trauma ${n}`);
  }
  ok(R.effectiveDoomed(0, 5) === 3 && R.effectiveDoomed(1, 1) === 2 && R.effectiveDoomed(3, 2) === 3, "effective doomed is doomed + Trauma-Doomed, at most 3");
  ok(R.dyingShift(0, 1) === 1 && R.dyingShift(2, 2) === 1 && R.dyingShift(3, 1) === 0 && R.dyingShift(4, 1) === 0 && R.dyingShift(1, 0) === 0, "the dying maximum comes down only by what Trauma-Doomed adds over PF2e's own doomed");
  ok(J(R.TRAUMA_TRACK.map((p) => p.zone)) === "[false,false,true,true,true]" && J(R.TRAUMA_TRACK.map((p) => p.tone)) === J(["amber", "amber", "ember", "ember", "red"]), "the track: five pips, the penalty zone from 3, tones amber/ember/red");
  ok(R.traumaTone(0) === "steel", "no Trauma is steel");
});

await section("the rules: rest", () => {
  const O = R.restOutcome;
  ok(J(O({ site: "haven", trauma: 4, traumaDoomed: 2 })) === J({ trauma: 0, traumaDoomed: 0 }), "a Safe Haven clears all Trauma and Trauma-Doomed");
  ok(J(O({ site: "camp", trauma: 4, traumaDoomed: 2 })) === J({ trauma: 4, traumaDoomed: 2 }), "a Camp keeps both");
  ok(J(O({ site: "camp", trauma: 4, traumaDoomed: 2, surgery: "success" })) === J({ trauma: 3, traumaDoomed: 2 }), "Camp Surgery, Success: −1 Trauma, Trauma-Doomed stays");
  ok(J(O({ site: "camp", trauma: 4, traumaDoomed: 2, surgery: "criticalSuccess" })) === J({ trauma: 2, traumaDoomed: 2 }), "Camp Surgery, Critical Success: −2 Trauma");
  ok(J(O({ site: "camp", trauma: 1, surgery: "criticalSuccess" })) === J({ trauma: 0, traumaDoomed: 0 }), "Camp Surgery never goes under 0");
  ok(J(O({ site: "haven", trauma: 2, surgery: "none" })) === J({ trauma: 0, traumaDoomed: 0 }), "the Safe Haven needs no surgery");
  /* the window previews exactly what the rest does, and surgery only at Camp, only for the patient */
  const a = fakePc({ trauma: 3 }), b = fakePc({ trauma: 2, name: "Kyra" });
  const camp = RA.restModel({ site: "camp", patient: b.id, degree: "criticalSuccess" }, [a, b]);
  ok(J(camp.pcs.map((p) => p.after)) === J([{ trauma: 3, traumaDoomed: 0 }, { trauma: 0, traumaDoomed: 0 }]), "the rest window shows Camp Surgery on its patient alone");
  const haven = RA.restModel({ site: "haven", patient: b.id, degree: "success" }, [a, b]);
  ok(haven.pcs.every((p) => p.after.trauma === 0), "the Safe Haven clears everyone in the window");
  const off = RA.restModel({ site: "camp", patient: b.id, off: [b.id] }, [a, b]);
  ok(off.patient === "" && off.pcs[1].after === null && !off.pcs[1].rest, "a character left out of the rest cannot be its patient and changes nothing");
  const store = strip(src["store.mjs"]);
  const rest = bodyOf(store, "export async function rest(");
  ok(/restForTheNight/.test(rest) && /skipDialog: true/.test(rest) && rest.indexOf("restForTheNight") < rest.indexOf("restOutcome"), "PF2e's Rest for the Night runs first, without its dialog, before the Trauma change");
  ok(/site === "camp" && patient && actor\.id === patient \? degree : "none"/.test(rest), "surgery reaches only the patient, only at Camp");
  ok(/const max = int\(actor\.system\?\.attributes\?\.hp\?\.max, 0\);[\s\S]*"system\.attributes\.hp\.value": max/.test(rest) && rest.indexOf("await write(actor, to)") < rest.indexOf("const max"), "Hit Points go to the new maximum AFTER the flag is written (PF2e's _preUpdate clamps to the maximum it holds)");
});

await section("the preparation: ceiling on Hit Points, Trauma-Doomed on dying, penalties as synthetics", () => {
  const a = fakePc({ trauma: 2, hp: 49 });
  ok(a.system.attributes.hp.max === 39 && a.system.attributes.hp.value === 39, `the prepared maximum is the ceiling and Hit Points are clamped to it (got ${a.system.attributes.hp.value}/${a.system.attributes.hp.max})`);
  const v = V.pcVitality(a);
  ok(v.base === WHOLE_MAX && v.drainedMax === WHOLE_MAX && v.ceiling === 39, "the reader reports the whole maximum under a seal, not the prepared one");
  const d = fakePc({ trauma: 1, drained: 2 });
  const dv = V.pcVitality(d);
  ok(dv.base === WHOLE_MAX && dv.drainedMax === WHOLE_MAX - 2 * LEVEL && dv.ceiling === R.ceilingOf(WHOLE_MAX - 2 * LEVEL, 1), `Drained: base ${dv.base}, drained ${dv.drainedMax}, ceiling ${dv.ceiling}`);
  const dz = fakePc({ traumaDoomed: 2, doomed: 0, dying: 3 });
  ok(dz.system.attributes.dying.max === 2 && dz.system.attributes.dying.value === 2 && dz.system.attributes.doomed.value === 2, `Trauma-Doomed 2 brings death to dying 2 (got max ${dz.system.attributes.dying.max})`);
  const dd = fakePc({ traumaDoomed: 3, doomed: 2 });
  ok(dd.system.attributes.dying.max === 1 && dd.system.attributes.doomed.value === 3, "doomed 2 + Trauma-Doomed 3 is effective doomed 3: death at dying 1");
  const none = fakePc({ doomed: 1 });
  ok(none.system.attributes.dying.max === 3 && none.system.attributes.doomed.value === 1, "without Trauma-Doomed PF2e's dying maximum is left alone");
  ok(V.pcVitality({ type: "npc", flags: {} }) === null && V.sealPrepared({ type: "npc", system: { attributes: { hp: { value: 5, max: 9 } } } }) === null, "an NPC carries no Trauma and is never sealed");
  /* penalties */
  const pen = (trauma) => {
    const actor = { type: "character", flags: fakePc({ trauma }).flags, synthetics: { modifiers: {} } };
    P.injectPenalties(actor); P.injectPenalties(actor);
    return Object.fromEntries(Object.entries(actor.synthetics.modifiers).map(([k, list]) => [k, list.map((f) => f().modifier)]));
  };
  ok(J(pen(3)) === J({ ac: [-1], "saving-throw": [-1], "all-speeds": [-5] }), `Trauma 3: −1 AC, −1 saves, −5 every Speed, once per pass (got ${J(pen(3))})`);
  ok(J(pen(2)) === "{}", "Trauma 2: no penalty");
  const prep = strip(src["prepare.mjs"]);
  const wrap = bodyOf(prep, "function prepareDerivedWrapper(");
  ok(wrap.indexOf("injectPenalties(this)") < wrap.indexOf("wrapped(") && wrap.indexOf("wrapped(") < wrap.indexOf("sealPrepared(this)"), "penalties go in before PF2e builds its statistics, the ceiling after it builds Hit Points");
  ok(/character\.prototype\.prepareDerivedData/.test(P.PREPARE_TARGET), "the wrapper is on CharacterPF2e#prepareDerivedData");
});

await section("damage events: tagged by the damaging client, decided by the authority", () => {
  const actor = fakePc({ trauma: 0 });
  const uuid = actor.uuid;
  /* the degree a message carries */
  ok(D.correlateDamageDegree({ outcome: "criticalSuccess" }, null).isCrit, "PF2e's applyDamage outcome criticalSuccess is a critical hit");
  ok(!D.correlateDamageDegree({ outcome: "criticalSuccess" }, { flags: { pf2e: { context: { type: "saving-throw" } } } }).isCrit, "a save's critical success is not a critical hit");
  ok(D.correlateDamageDegree({}, { flags: { pf2e: { context: { type: "saving-throw", outcome: "criticalFailure" } } } }).isCritFailSave, "a save's critical failure is a critically failed save");
  ok(D.correlateDamageDegree({}, { flags: { pf2e: { context: { type: "damage-roll" } } }, rolls: [{ options: { degreeOfSuccess: 3 } }] }).isCrit, "a damage roll rolled as a critical is a critical hit");
  /* a player's claim is re-derived from the message */
  const now = 1_000_000;
  const crit = { id: "m1", timestamp: now - 1000, flags: { pf2e: { context: { type: "damage-roll", outcome: "criticalSuccess", target: { actor: uuid } } } } };
  const other = { id: "m2", timestamp: now - 1000, flags: { pf2e: { context: { type: "damage-roll", outcome: "criticalSuccess", target: { actor: "Actor.someoneElse" } } } } };
  const stale = { ...crit, id: "m3", timestamp: now - 10 * 60 * 1000 };
  const plain = { id: "m4", timestamp: now - 1000, flags: { pf2e: { context: { type: "damage-roll", outcome: "success", target: { actor: uuid } } } } };
  const spellDmg = { id: "m5", timestamp: now - 1000, flags: { pf2e: { context: { type: "damage-roll", sourceType: "save" }, origin: { uuid: "Item.fireball", castRank: 3 } } } };
  const save = { id: "m6", timestamp: now - 2000, author: { isGM: true }, flags: { pf2e: { context: { type: "saving-throw", actor: uuid, outcome: "criticalFailure" }, origin: { uuid: "Item.fireball", castRank: 3 } } } };
  const targetedSpell = { id: "m7", timestamp: now - 1000, flags: { pf2e: { context: { type: "damage-roll", sourceType: "save", target: { actor: uuid } }, origin: { uuid: "Item.cone", castRank: 2 } } } };
  const targetedSave = { id: "m8", timestamp: now - 2000, author: { isGM: true }, flags: { pf2e: { context: { type: "saving-throw", actor: uuid, outcome: "criticalFailure" }, origin: { uuid: "Item.cone", castRank: 2 } } } };
  const messages = [crit, other, stale, plain, save, spellDmg, targetedSpell, targetedSave];
  const consumed = new Set();
  const vf = (id) => D.verifyCritical(actor, { messageId: id, crit: true }, { messages, now, consumed });
  ok(vf("m1") === true, "a fresh critical naming this character vouches for a Severe Blow");
  ok(vf("m1") === false, "…once: the same message cannot vouch twice for one character");
  ok(vf("m2") === false, "a critical against someone else vouches for nothing");
  ok(vf("m3") === false, "a stale message vouches for nothing");
  ok(vf("m4") === false, "a hit that was not critical vouches for nothing, whatever the tag says");
  ok(vf("m5") === true, "a basic-save damage card vouches through the character's own critically failed save");
  ok(vf("m7") === true, "…even when the damage card itself names the character (a targeted basic save)");
  ok(vf("nope") === false, "a message that does not exist vouches for nothing");
  /* the decision */
  const yes = () => true, no = () => false;
  ok(D.decide({ actor, oldHp: 49, newHp: 20, senderIsGM: false, tag: { crit: true, messageId: "x" }, verify: no }) === null, "a player's claimed critical that the message does not bear out gives no Trauma");
  ok(D.decide({ actor, oldHp: 49, newHp: 20, senderIsGM: false, tag: { crit: true, messageId: "x" }, verify: yes }) === "severeBlow", "a verified one is a Severe Blow");
  ok(D.decide({ actor, oldHp: 49, newHp: 20, senderIsGM: true, tag: { crit: true }, verify: no }) === "severeBlow", "a GM's own application is trusted");
  ok(D.decide({ actor, oldHp: 3, newHp: 0, senderIsGM: false, tag: null, verify: no }) === "droppedToZero", "dropping to 0 needs no claim: the authority sees the Hit Points");
  ok(D.decide({ actor, oldHp: 49, newHp: 20, senderIsGM: false, tag: { crit: false, messageId: "m1" }, verify: yes }) === null, "with no claimed critical nothing is verified");
  ok(D.decide({ actor: { type: "npc" }, oldHp: 3, newHp: 0, senderIsGM: true, tag: null }) === null, "an NPC gets no Trauma");
  /* the seams, pinned */
  const dmg = strip(src["damage.mjs"]);
  const upd = bodyOf(dmg, "export function onUpdateActor(");
  ok(/if \(!isAuthority\(\) \|\| !_automation\(\)\) return;/.test(upd) && upd.indexOf("isAuthority()") < upd.indexOf("_onEvent("), "only the authority (the GM who sees the truth) decides and writes");
  ok(/typeof options\.damageTaken !== "number"/.test(upd), "the authority acts only on PF2e's own damage update (damageTaken)");
  ok(/options\.damageUndo\) return;/.test(upd), "PF2e's Undo (which sets damageTaken too) is never a fresh hit");
  ok(/const IN_FLIGHT = new Map\(\)/.test(dmg) && /IN_FLIGHT\.get\(actor\.uuid\)/.test(bodyOf(dmg, "export function onPreUpdateActor(")), "the application in flight is found by uuid: a chat card applies on a contextual clone, the hook gets the stored actor");
  ok(/const oldHp = recorded \?\?/.test(upd), "the Hit Points before come from the authority's own record first; the tag's are a fallback");
  ok(/globalThis\.game\?\.users\?\.get\?\.\(userId\)/.test(upd) && !/tag\?\.(sender|user|isGM)/.test(upd), "the sender is the hook's server-attested userId, never the tag");
  const pre = bodyOf(dmg, "export function onPreUpdateActor(");
  ok(/userId !== globalThis\.game\?\.user\?\.id/.test(pre) && /options\[TAG\] =/.test(pre), "the tag is written on the client that makes the update, and only there");
  ok(/character\.prototype\.applyDamage/.test(D.DAMAGE_TARGET), "PF2e's applyDamage is wrapped on characters");
  ok(C.TAG === "glTrauma", "the tag key");
});

await section("only a GM writes, through one module", () => {
  for (const [f, code] of Object.entries(src)) {
    const s = strip(code);
    if (f === "store.mjs") continue;
    ok(!/\.update\(|setFlag\(|unsetFlag\(|createEmbeddedDocuments|updateEmbeddedDocuments/.test(s), `${f} writes a document; every write is store.mjs's`);
  }
  const store = strip(src["store.mjs"]);
  ok(/if \(!seesTruth\(\) \|\| actor\?\.type !== "character"/.test(bodyOf(store, "export function adjustTrauma(")), "the GM's ±1 asks seesTruth() (never isGM: the stream login is watched)");
  ok(/if \(!seesTruth\(\)\) return \[\];/.test(bodyOf(store, "export async function rest(")), "the rest asks seesTruth()");
  ok(/onEvent: \(actor, reason\) => recordGain\(actor, reason\)/.test(src["index.mjs"]) && (strip(Object.values(src).join("\n")).match(/recordGain\(/g) ?? []).length === 2, "recordGain is reached from the authority's decision alone");
  const panel = strip(src["panel.mjs"]);
  ok(/controls: seesTruth\(user\)/.test(panel) && /if \(!seesTruth\(\)\) return;/.test(panel), "the sheet's −/+ is drawn for, and pressed by, a GM who sees the truth");
  ok(/if \(!seesTruth\(\)\) return;/.test(bodyOf(strip(src["rest-app.mjs"]), "static async #onSubmit(")), "the rest window's submit asks again");
  const strip0 = VW.stripHTML({ actorId: "a", controls: false, trauma: 2, base: 49, ceiling: 39 }, t);
  const strip1 = VW.stripHTML({ actorId: "a", controls: true, trauma: 2, base: 49, ceiling: 39 }, t);
  ok(!/data-gltr=/.test(strip0) && /data-gltr="add"/.test(strip1) && /data-gltr="remove"/.test(strip1), "players and the stream login read the count with no button");
});

await section("the flags carry the live campaign over; settings are the feature's own", () => {
  ok(C.FLAGS.trauma === "tw.trauma" && C.FLAGS.eventLog === "tw.eventLog", "the flags keep Trueworld's keys (tw.trauma, tw.eventLog): every stored count reads as it was");
  /* both shapes a dotted flag key arrives in */
  const nested = { "gluniverse-foundry-modules": { tw: { trauma: { trauma: 3, traumaDoomed: 1, overchannelCount: 2 } } } };
  const literal = { "gluniverse-foundry-modules": { "tw.trauma": { trauma: 4 } } };
  ok(J(R.readState(nested)) === J({ trauma: 3, traumaDoomed: 1, raw: { trauma: 3, traumaDoomed: 1, overchannelCount: 2 } }) && R.readState(literal).trauma === 4, "the flag reads in both shapes");
  ok(J(R.stateValue(R.readState(nested).raw, { trauma: 0, traumaDoomed: 0 })) === J({ trauma: 0, traumaDoomed: 0, overchannelCount: 2 }), "a write keeps what else the flag held");
  ok(Object.values(C.SETTINGS).every((k) => k.startsWith(C.PREFIX)) && C.PREFIX === "trauma.", "every setting begins trauma.");
  ok(/settingPrefix: PREFIX/.test(src["index.mjs"]) && /id: FEATURE_ID/.test(src["index.mjs"]) && C.FEATURE_ID === "trauma", "the adapter declares the prefix");
  ok(/flagPath\(FLAGS\.trauma\)/.test(src["store.mjs"]) && /flagPath\(FLAGS\.eventLog\)/.test(src["store.mjs"]), "the store writes the same keys it reads");
  /* the event log: order, never time */
  const ev = V.lastTraumaEvent(fakePc({ events: [{ id: "a", reason: "droppedToZero", at: 900 }, { id: "b", reason: null, at: 800 }, { id: "c", reason: "severeBlow", at: 100 }] }));
  ok(J(ev) === J({ id: "c", reason: "severeBlow", at: 100, after: ["a", "b"] }), "the newest Trauma event is the log's last, with every id logged before it");
  ok(R.appendEventLog(Array.from({ length: C.EVENT_LOG_LIMIT }, (_, i) => ({ eventId: String(i) })), { eventId: "x" }).length === C.EVENT_LOG_LIMIT, "the log keeps its newest entries");
});

await section("the reader is what the resource bars and the PF2e HUD read", async () => {
  const keys = ["trauma", "traumaDoomed", "drained", "tone", "penalty", "base", "drainedMax", "ceiling", "event"];
  const v = V.pcVitality(fakePc({ trauma: 3 }));
  ok(J(Object.keys(v).sort()) === J([...keys].sort()), `pcVitality answers exactly ${keys.join(", ")} (got ${Object.keys(v).join(", ")})`);
  for (const k of ["live", "pcVitality", "lastTraumaEvent", "TRAUMA_TRACK", "TRAUMA_REASONS"]) ok(k in V, `vitality.mjs exports ${k}`);
  ok(V.TRAUMA_REASONS.severeBlow === "severeBlow" && V.TRAUMA_REASONS.droppedToZero === "droppedToZero", "the reasons the bars and the HUD test for");
  ok(V.live() === false, "under Node nothing installs the preparation, so live() says no");
  const bars = await import("../scripts/features/resource-bars/trauma.mjs");
  const rail = await import("../scripts/features/pf2e-rail/trauma.mjs");
  ok(bars.TRAUMA_SOURCE_FEATURE === C.FEATURE_ID && rail.TRAUMA_FEATURE === C.FEATURE_ID, "both name this feature");
  ok(/import\("\.\.\/trauma\/vitality\.mjs"\)/.test(read("scripts/features/resource-bars/trauma.mjs")) && /import\("\.\.\/trauma\/vitality\.mjs"\)/.test(read("scripts/features/pf2e-rail/host.mjs")), "both load this reader lazily");
  const actor = fakePc({ trauma: 2, events: [{ id: "e1", reason: "severeBlow" }] });
  const r = rail.traumaOf(vitality, actor);
  ok(r && r.base === WHOLE_MAX && r.ceiling === 39 && r.event?.severe === true && r.track.length === 5, "the HUD's traumaOf reads it whole");
  bars.setTraumaSource(vitality);
  const ramp = await import("../scripts/features/resource-bars/ramp.mjs");
  for (const tone of C.TONES) ok(tone in ramp.SEAL_TONES, `the bars draw a seam for the "${tone}" tone`);
  bars.setTraumaSource(null);
});

await section("every key resolves, the runtime-built ones too", () => {
  const all = Object.values(src).join("\n");
  const literal = new Set([...all.matchAll(/["'`](GLTR\.[A-Za-z0-9_.]+)["'`]/g)].map((m) => m[1]));
  /* settings.mjs builds each setting's name and hint from its key */
  const settingKeys = Object.values(C.SETTINGS).flatMap((k) => ["name", "hint"].map((x) => `GLTR.settings.${k.slice(C.PREFIX.length)}.${x}`));
  const dynamic = [...Object.values(VW.DYNAMIC_KEYS).flat(), ...settingKeys];
  for (const k of [...literal, ...dynamic]) ok(k in lang, `lang/trauma.en.json has no "${k}"`);
  /* Foundry expands each file with expandObject: a key that is also another's head drops the whole file */
  const keys = Object.keys(lang);
  for (const k of keys) ok(!keys.some((o) => o.startsWith(k + ".")), `"${k}" is also the head of another key; Foundry would drop the whole file`);
  const used = new Set([...literal, ...dynamic]);
  for (const k of keys) ok(used.has(k), `lang/trauma.en.json carries "${k}", which nothing reads`);
  ok("GLS.feature.trauma.title" in core && "GLS.feature.trauma.hint" in core, "the Control Center's title and hint");
  const module = JSON.parse(read("module.json"));
  ok(module.styles.includes("styles/trauma.css") && module.languages.some((l) => l.path === "lang/trauma.en.json"), "module.json loads the skin and the strings");
  ok(/import "\.\/trauma\/index\.mjs";/.test(read("scripts/features/index.mjs")), "the adapter is imported");
  ok(/"trauma": \{ roots: \[\], ids: \["gltr-rest"\]/.test(read("scripts/core/ui-scale.mjs")) && RA.REST_APP_ID === "gltr-rest", "the rest window's id is the one the interface scale knows");
});

await section("what is drawn: escaped, scoped, sized", () => {
  const evil = "<img src=x onerror=alert(1)>";
  const card = VW.traumaCardHTML({ name: evil, reason: "severeBlow", trauma: 3, ceiling: 34, base: 49 }, t);
  ok(!card.includes("<img") && card.includes("&lt;img"), "a character's name is text, never markup");
  ok(/data-tone="paper"[^>]*>Severe Blow</.test(card) && /Trauma 3\+: −1 to AC/.test(card), "a Severe Blow card names it, and from Trauma 3 says the penalty");
  const over = VW.traumaCardHTML({ name: "V", reason: "droppedToZero", trauma: 5, traumaDoomed: 1, overflow: true, effectiveDoomed: 2, ceiling: 24, base: 49 }, t);
  ok(/is-bad/.test(over) && /Doomed now counts as 2/.test(over), "the overflow card says what the Trauma-Doomed does");
  const rest = VW.restCardHTML({ site: "camp", rows: [{ name: "V", from: 3, to: 2, tdFrom: 0, tdTo: 0, hp: 39, ceiling: 39, surgery: "success" }] }, t);
  ok(/Rest at Camp/.test(rest) && /<s>3<\/s>→2/.test(rest) && /Success: −1 Trauma/.test(rest), "the rest card lists what changed");
  const css = read("styles/trauma.css");
  const code = css.replace(/\/\*[\s\S]*?\*\//g, "");
  ok(!/:root/.test(code), "the skin writes nothing on :root");
  ok(!/#[0-9a-f]{3,8}\b/i.test(code.replace(/#gltr-rest/g, "")), "no raw hex");
  ok(!/\b\d+(\.\d+)?m?s\b/.test(code), "no raw durations");
  ok(!/@keyframes (?!gltr-)/.test(code), "every keyframe is gltr-");
  ok(!/font-size:\s*(?:[0-9]|10)px/.test(code), "no text under 11px");
  ok([...code.matchAll(/var\(--gltr-([a-z0-9-]+)\)/g)].every((m) => new RegExp(`--gltr-${m[1]}:`).test(code)), "every --gltr-* read is declared");
  ok(/^\.gltr \{/m.test(code), "the aliases are declared on .gltr");
});

await section("no side effects at import", () => {
  for (const [f, code] of Object.entries(src)) {
    const top = strip(code).replace(/\{[\s\S]*?\n\}/g, "");
    ok(!/^\s*Hooks\.(on|once)\(/m.test(top) && !/^\s*registerWrapper\(/m.test(top), `${f} hooks or wraps at import`);
  }
  ok(/registerQuickProvider\(quickProvider\)/.test(bodyOf(strip(src["index.mjs"]), "function onInit(")), "the quick palette rows are registered from onInit");
  ok(/registerMenu\(SUITE_ID, SETTINGS\.restMenu/.test(src["settings.mjs"]) && /type: RestApp\(\)/.test(src["settings.mjs"]), "the Control Center reaches the rest window through a registerMenu");
});

console.log(problems.length ? `\n${problems.length} problem(s):\n  ${problems.join("\n  ")}` : `\nall ${passed} checks passed`);
process.exit(problems.length ? 1 : 0);
