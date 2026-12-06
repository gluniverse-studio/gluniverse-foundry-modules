import assert from "node:assert/strict";
import { test } from "node:test";

// Treat Wounds and Battle Medicine: PF2e's rules (core/pf2e-medicine.mjs), Flatfinder v2.2's
// competence-check healing (flatfinder/healing.mjs) and the roll that replaces PF2e's while it is on
// (flatfinder/treat-wounds.mjs), the one seam on PF2e's Treat Wounds (core/pf2e-treat-seam.mjs), the
// HUD's immunity writer behind it (pf2e-rail/medicine.mjs), the Medic and the Treat Wounds window.

const SUITE = "gluniverse-foundry-modules";
const notes = [];
const created = [];
const sent = [];
globalThis.game = {
  i18n: { localize: (k) => k, format: (k, d) => `${k}${JSON.stringify(d)}` },
  settings: { get: () => undefined },
  user: { id: "u-player", isGM: false, targets: new Set(), getActiveTokens: () => [] },
  users: { activeGM: { id: "u-gm", isGM: true, active: true }, get: () => null },
  socket: { emit: (...a) => sent.push(a), on: () => {} },
  messages: { get: () => null },
  pf2e: null,
};
globalThis.ui = { notifications: { info: (m) => notes.push(m), warn: (m) => notes.push(m) } };
const deepMerge = (a, b) => { const o = { ...a }; for (const [k, v] of Object.entries(b ?? {})) o[k] = v && typeof v === "object" && !Array.isArray(v) && a?.[k] && typeof a[k] === "object" ? deepMerge(a[k], v) : v; return o; };
globalThis.foundry = { utils: { mergeObject: deepMerge } };
globalThis.document = { addEventListener: () => {} };
const hooks = {};
globalThis.Hooks = { on: (name, fn) => { (hooks[name] ??= []).push(fn); return fn; } };
const SLUGS = { "2XEYQNZTCGpdkyR6": "effect-battle-medicine-immunity", "Lb4q2bBAgxamtix5": "effect-treat-wounds-immunity", "KOVUFiN6nkttuiRb": "effect-shielded-recovery" };
globalThis.fromUuid = async (uuid) => ({ toObject: () => ({ _id: "src", name: "Effect", type: "effect", system: { slug: SLUGS[uuid.split(".").pop()], duration: { value: 1, unit: "days" } }, flags: {} }) });

const M = await import("../scripts/core/pf2e-medicine.mjs");
const H = await import("../scripts/features/flatfinder/healing.mjs");
const FF = await import("../scripts/features/flatfinder/treat-wounds.mjs");
const { Suite } = await import("../scripts/core/registry.mjs");
let ffOn = false;
Suite.enabled = (id) => id === "flatfinder" && ffOn;
const seam = await import("../scripts/core/pf2e-treat-seam.mjs");
const rail = await import("../scripts/features/pf2e-rail/medicine.mjs");
const { medicOf } = await import("../scripts/features/pf2e-rail/medic.mjs");

const feat = (slug) => ({ id: slug, type: "feat", slug, system: { slug } });
const effect = (slug, extra = {}) => ({ id: `${slug}-${Math.random()}`, type: "effect", slug, system: { slug, ...(extra.system ?? {}) }, flags: extra.flags ?? {} });
function actor(id, { feats = [], effects = [], rank = 2, level = 7, owner = true } = {}) {
  const a = {
    id, uuid: `Actor.${id}`, name: id, type: "character", level,
    skills: { medicine: { rank, mod: 14 } },
    items: [...feats.map(feat), ...effects],
    get itemTypes() { return { effect: this.items.filter((i) => i.type === "effect") }; },
    canUserModify: () => owner,
    getActiveTokens: () => [],
    async createEmbeddedDocuments(_type, docs) {
      for (const d of docs) { const e = { ...d, id: `e${created.length}`, slug: d.system?.slug }; this.items.push(e); created.push({ on: this.id, doc: e }); }
      return docs;
    },
  };
  return a;
}
const bmMark = (healer, message = null) => effect("effect-battle-medicine-immunity", { flags: { [SUITE]: { "med.immunity": { healer, message } } } });

test("a feat is read by its slug or a reprint of it, never a lookalike", () => {
  assert.ok(M.featMatches("medic-dedication", "medic-dedication"));
  assert.ok(M.featMatches("medic-dedication-ff", "medic-dedication"));
  assert.ok(!M.featMatches("medic-dedication-for-dummies", "medic-dedication"));
  assert.ok(!M.featMatches("battle-medicine", "medic-dedication"));
  assert.ok(M.hasFeat(actor("vital", { feats: ["medic-dedication-ff"] }), "medic-dedication"));
});

test("Battle Medicine immunity is per healer; an unattributed effect stops everyone", () => {
  const vital = actor("vital"), reaper = actor("reaper");
  const marked = actor("ward", { effects: [bmMark("vital")] });
  assert.ok(M.bmImmunity(marked, vital));
  assert.equal(M.bmImmunity(marked, reaper), null);
  const dragged = actor("ward2", { effects: [effect("effect-battle-medicine-immunity")] });
  assert.ok(M.bmImmunity(dragged, vital) && M.bmImmunity(dragged, reaper));
  const origin = actor("ward3", { effects: [effect("effect-battle-medicine-immunity", { system: { context: { origin: { actor: "Actor.reaper" } } } })] });
  assert.equal(M.bmImmunity(origin, vital), null);
  assert.ok(M.bmImmunity(origin, reaper));
  const expired = actor("ward5", { effects: [{ ...bmMark("vital"), isExpired: true }] });
  assert.equal(M.bmImmunity(expired, vital), null);
});

test("durations follow the feats that change them", () => {
  assert.deepEqual(M.bmDuration(actor("p")), { value: 1, unit: "days" });
  assert.deepEqual(M.bmDuration(actor("p", { feats: ["robust-health"] })), { value: 1, unit: "hours" });
  assert.deepEqual(M.bmDuration(actor("p", { feats: ["godless-healing"] })), { value: 1, unit: "hours" });
  assert.deepEqual(M.twDuration(actor("h")), { value: 1, unit: "hours" });
  assert.deepEqual(M.twDuration(actor("h", { feats: ["continual-recovery"] })), { value: 10, unit: "minutes" });
});

test("Medic Dedication treats an immune patient once a day, once an hour at master", () => {
  assert.equal(M.medicBypass(actor("h")), null);
  assert.deepEqual(M.medicBypass(actor("h", { feats: ["medic-dedication-ff"], rank: 2 })), { per: "day", ready: true });
  assert.deepEqual(M.medicBypass(actor("h", { feats: ["medic-dedication"], rank: 3 })), { per: "hour", ready: true });
  const spent = actor("h", { feats: ["medic-dedication"], effects: [effect(M.BYPASS_SLUG)] });
  assert.equal(M.medicBypass(spent).ready, false);
  const patient = actor("p", { effects: [bmMark("h")] });
  assert.equal(M.bmState(patient, actor("h", { feats: ["medic-dedication"] })), "bypass");
  assert.equal(M.bmState(patient, spent), "immune");
  assert.equal(M.bmState(actor("q"), spent), "ready");
});

test("the one-press rank is the highest DC met at least half the time", () => {
  assert.equal(M.successChance(10, 15), 0.8);
  const rows = M.pf2eTreatRows({ rank: 3 });
  assert.deepEqual(rows.map((r) => [r.dc, r.formula]), [[15, "2d8"], [20, "2d8+10"], [30, "2d8+30"]]);
  assert.equal(M.pickRank(rows, 14), 2);
  assert.equal(M.pickRank(rows, 25), 3);
  assert.equal(M.pickRank(rows, -5), 1);
  assert.equal(M.pf2eTreatRows({ rank: 2, medic: true })[1].formula, "2d8+15");
});

/* ── the seam and the writer, over a stand-in for PF2e's Treat Wounds ─── */

const calls = [];
let outcome = [{ message: { id: "m1" } }];
/* PF2e's TreatWoundsActionVariant extends SingleCheckActionVariant: the seam wraps the first, and a
   ruleset that rolls in PF2e's place (Flatfinder) rolls through the second */
class CheckVariant { async use(opts) { calls.push({ opts, current: seam.currentTreatWounds(), via: "check" }); return typeof outcome === "function" ? outcome(opts) : outcome; } }
class Variant extends CheckVariant { async use(opts) { calls.push({ opts, current: seam.currentTreatWounds(), via: "pf2e" }); return typeof outcome === "function" ? outcome(opts) : outcome; } }
const action = { toActionVariant: () => new Variant(), use: (o) => new Variant().use(o) };
game.pf2e = { actions: { get: (slug) => (slug === "treat-wounds" ? action : null) } };

test("the seam hands PF2e the options without the suite's patients and names the run", async () => {
  rail.installMedicine();
  assert.ok(seam.installTreatSeam(), "idempotent");
  const healer = actor("vital");
  await action.use({ actors: [healer], rollOptions: ["action:battle-medicine"], medicine: { patients: [] } });
  const last = calls.at(-1);
  assert.equal("medicine" in last.opts, false);
  assert.equal(last.current.kind, "battle");
  assert.equal(last.current.actor, healer);
  assert.equal(seam.currentTreatWounds(), null);
});

test("Battle Medicine writes PF2e's immunity on the patient once, marked with the healer", async () => {
  created.length = 0;
  const healer = actor("vital");
  const patient = actor("reaper", { feats: ["robust-health"] });
  await rail.battleMedicine({ healer, patient, rank: 2 });
  const sel = calls.at(-1).opts.selection;
  assert.deepEqual(sel, { skill: "medicine", rank: "expert", modifier: 0, feats: {} });
  assert.deepEqual(calls.at(-1).opts.rollOptions, ["action:battle-medicine"]);
  assert.equal(created.length, 1);
  const e = created[0].doc;
  assert.equal(created[0].on, "reaper");
  assert.equal(e.system.slug, "effect-battle-medicine-immunity");
  assert.deepEqual(e.system.duration, { value: 1, unit: "hours" }, "Robust Health: an hour");
  assert.deepEqual(e.flags[SUITE]["med.immunity"], { healer: "vital", uuid: "Actor.vital", message: "m1" });
  assert.equal(e.system.context.origin.actor, "Actor.vital");
  // the same healer again: refused before any roll
  const before = calls.length;
  assert.equal(await rail.battleMedicine({ healer, patient, rank: 2 }), null);
  assert.equal(calls.length, before);
  // a second message of the same check is never spent twice
  await rail.battleMedicine({ healer: actor("ward"), patient: actor("again", { effects: [bmMark("other", "m1")] }), rank: 1 });
  assert.equal(created.length, 1);
  // another healer is not refused, and writes their own
  outcome = [{ message: { id: "m1b" } }];
  await rail.battleMedicine({ healer: actor("ward"), patient, rank: 1 });
  assert.equal(created.length, 2);
  assert.equal(created[1].doc.flags[SUITE]["med.immunity"].healer, "ward");
});

test("a closed dialog writes nothing; a patient the presser cannot update is asked of the GM", async () => {
  created.length = 0; sent.length = 0;
  outcome = [];
  await rail.battleMedicine({ healer: actor("vital"), patient: actor("p1"), rank: 1 });
  assert.equal(created.length, 0);
  outcome = [{ message: { id: "m2" } }];
  await rail.battleMedicine({ healer: actor("vital"), patient: actor("p2", { owner: false }), rank: 1 });
  assert.equal(created.length, 0);
  assert.equal(sent.length, 1);
  const [, payload, opts] = sent[0];
  assert.equal(payload.op, "immunity");
  assert.equal(payload.kind, "battle");
  assert.equal(payload.patient, "Actor.p2");
  assert.equal(payload.message, "m2");
  assert.deepEqual(opts, { recipients: ["u-gm"] });
});

test("Medic Dedication spends its once-a-day on an immune patient and keeps the old immunity", async () => {
  created.length = 0;
  const healer = actor("vital", { feats: ["medic-dedication-ff"] });
  const patient = actor("reaper", { effects: [bmMark("vital")] });
  await rail.battleMedicine({ healer, patient, rank: 1 });
  assert.deepEqual(created.map((c) => [c.on, c.doc.system.slug]), [["vital", M.BYPASS_SLUG]]);
  assert.equal(M.bmState(patient, healer), "immune", "spent: the next press is refused");
});

test("Treat Wounds from the sheet names no patient and writes nothing; the HUD's targets get it", async () => {
  created.length = 0;
  await action.use({ actors: [actor("vital")] });
  assert.equal(created.length, 0);
  const patient = actor("ward");
  game.user.targets = new Set([{ actor: patient }]);
  await rail.treatWounds({ healer: actor("vital", { feats: ["continual-recovery"] }) });
  game.user.targets = new Set();
  assert.equal(created.length, 1);
  assert.equal(created[0].doc.system.slug, "effect-treat-wounds-immunity");
  assert.deepEqual(created[0].doc.system.duration, { value: 10, unit: "minutes" });
});

test("the Medic panel is any character's with Battle Medicine, whatever the class", () => {
  const monk = actor("vital", { feats: ["battle-medicine"] });
  const exemplar = actor("reaper", { feats: ["battle-medicine"] });
  const none = actor("ward");
  assert.ok(medicOf(monk, { party: [exemplar] }));
  assert.ok(medicOf(exemplar, { party: [monk] }));
  assert.equal(medicOf(none), null);
  const m = medicOf(monk, { party: [exemplar, actor("p", { effects: [bmMark("vital")] })], target: exemplar });
  assert.deepEqual(m.patients.map((p) => [p.id, p.state]), [["reaper", "ready"], ["p", "immune"], ["vital", "ready"]]);
  assert.equal(m.target.id, "reaper");
  assert.equal(m.rows.length, 2, "PF2e's DCs, one per rank the healer holds");
  assert.equal(m.ff, undefined);
});

test("a patient's own feats: Robust Health's bonus as PF2e stacks it, and its hour", () => {
  const mod = (o) => () => ({ enabled: true, critical: null, predicate: { test: (s) => s.has("action:battle-medicine") || s.has("action:treat-wounds") }, ...o });
  const robust = actor("reaper", { feats: ["robust-health"] });
  robust.synthetics = { modifiers: { "healing-received": [mod({ label: "Robust Health", type: "circumstance", modifier: 7 }), mod({ label: "Lesser", type: "circumstance", modifier: 2 }), mod({ label: "Godless Healing", type: "untyped", modifier: 5 })] } };
  assert.deepEqual(M.healingBonus(robust), { value: 12, labels: ["Godless Healing", "Robust Health"] });
  const other = actor("x"); other.synthetics = { modifiers: { "healing-received": [() => ({ modifier: 3, predicate: { test: (s) => s.has("action:administer-first-aid") } })] } };
  assert.equal(M.healingBonus(other), null);
  const m = medicOf(actor("vital", { feats: ["battle-medicine"] }), { party: [robust] });
  assert.equal(m.patients[0].bonus.value, 12);
  assert.equal(m.patients[0].hour, true);
  assert.equal(m.patients[1].hour, undefined);
});

test("an NPC is a patient only while targeted, after the party", () => {
  const healer = actor("vital", { feats: ["battle-medicine"] });
  const npc = { ...actor("guard"), type: "npc" };
  assert.deepEqual(medicOf(healer, { party: [actor("reaper")] }).patients.map((p) => p.id), ["reaper", "vital"]);
  const m = medicOf(healer, { party: [actor("reaper")], target: npc });
  assert.deepEqual(m.patients.map((p) => p.id), ["reaper", "vital", "guard"]);
  assert.equal(m.target.id, "guard");
  assert.equal(m.target.npc, true);
});

test("Shielded Recovery: a shield in hand gives the ally its effect, never the healer", async () => {
  created.length = 0;
  outcome = [{ message: { id: "m-sr" } }];
  const healer = actor("aaron", { feats: ["shielded-recovery"] });
  healer.heldShield = { id: "shield" };
  await rail.battleMedicine({ healer, patient: actor("spectre"), rank: 1 });
  assert.deepEqual(created.map((c) => c.doc.system.slug), ["effect-battle-medicine-immunity", "effect-shielded-recovery"]);
  assert.equal(created[1].doc.system.context.origin.actor, "Actor.aaron");
  created.length = 0;
  outcome = [{ message: { id: "m-sr2" } }];
  await rail.battleMedicine({ healer: actor("aaron", { feats: ["shielded-recovery"] }), patient: actor("spectre2"), rank: 1 });
  assert.deepEqual(created.map((c) => c.doc.system.slug), ["effect-battle-medicine-immunity"], "no shield, no bonus");
  assert.equal(M.shieldedRecovery(healer, healer), false);
});

/* ── the Treat Wounds window ──────────────────────────────────────────── */

const view = await import("../scripts/features/pf2e-rail/treat-view.mjs");

test("the window answers with PF2e's own selection, at a DC the healer holds", () => {
  const healer = { ...actor("vital", { feats: ["risky-surgery", "natural-medicine"], rank: 3 }), getRollOptions: () => [] };
  healer.skills.medicine.mod = 17;
  healer.skills.nature = { rank: 2, mod: 14, label: "Nature" };
  const rowsAt = (rank) => M.pf2eTreatRows({ rank, medic: true, level: 7 });
  let m = view.treatModel({ actor: healer, rowsAt });
  assert.deepEqual(m.rows.map((r) => [r.rank, r.dc, r.formula]), [[1, 15, "2d8"], [2, 20, "2d8+15"], [3, 30, "2d8+40"]]);
  assert.deepEqual(m.selection, { skill: "medicine", rank: "expert", modifier: 0, feats: { "risky-surgery": false } }, "+17 meets DC 30 only 40% of the time: the expert DC");
  m = view.treatModel({ actor: healer, rowsAt, state: { rank: 2, modifier: 2, feats: { "risky-surgery": true } } });
  assert.deepEqual(m.selection, { skill: "medicine", rank: "expert", modifier: 2, feats: { "risky-surgery": true } });
  assert.equal(m.row.dc, 22, "the modifier is on the DC the card prints");
  m = view.treatModel({ actor: healer, rowsAt, state: { skill: "nature", rank: 3 } });
  assert.deepEqual(m.rows.map((r) => r.rank), [1, 2], "Nature at expert: no master card");
  assert.equal(m.selection.skill, "nature");
  assert.equal(m.selection.rank, "expert");
  assert.equal(view.treatModel({ actor: actor("x", { rank: 0 }), rowsAt }), null);
  const html = view.treatHTML(view.treatModel({ actor: healer, rowsAt, patients: [view.treatPatient(actor("ward"), healer)] }), (k, d) => `${k}${d ? JSON.stringify(d) : ""}`);
  for (const sel of ["data-twd-roll", 'data-twd-rank="3"', 'data-twd-skill="nature"', 'data-twd-feat="risky-surgery"', 'data-twd-mod="1"', "data-twd-cancel"]) assert.ok(html.includes(sel), sel);
});

test("the seam asks the window first, rolls nothing when it is closed, and falls back to PF2e's prompt", async () => {
  const off = seam.setTreatPrompt(async () => null);
  const before = calls.length;
  assert.deepEqual(await action.use({ actors: [actor("vital")] }), []);
  assert.equal(calls.length, before, "closed: PF2e is never reached");
  off();
  seam.setTreatPrompt(async () => ({ skill: "medicine", rank: "expert", modifier: 0, feats: {} }));
  await action.use({ actors: [actor("vital")] });
  assert.deepEqual(calls.at(-1).opts.selection, { skill: "medicine", rank: "expert", modifier: 0, feats: {} });
  const off2 = seam.setTreatPrompt(async () => undefined);
  await action.use({ actors: [actor("vital")] });
  assert.equal(calls.at(-1).opts.selection, undefined, "declined: PF2e's own prompt");
  off2();
  let asked = 0;
  const off3 = seam.setTreatPrompt(async () => { asked++; return null; });
  await rail.battleMedicine({ healer: actor("vital"), patient: actor("p9"), rank: 2 });
  assert.equal(asked, 0, "a press that already says its rank skips the window");
  off3();
});

test("a patient the window showed is treated: rolling names them to the seam", async () => {
  created.length = 0;
  outcome = [{ message: { id: "m-win" } }];
  const patient = actor("ward-w");
  const off = seam.setTreatPrompt(async (ctx) => { ctx.medicine = { ...(ctx.medicine ?? {}), patients: [patient] }; return { skill: "medicine", rank: "trained", modifier: 0, feats: {} }; });
  await action.use({ actors: [actor("vital")] });
  off();
  assert.deepEqual(created.map((c) => [c.on, c.doc.system.slug]), [["ward-w", "effect-treat-wounds-immunity"]]);
});

/* ── the review's pins: the GM's writes, hidden names, the window's root ── */

const socketMod = await import("../scripts/core/socket.mjs");
const fs = await import("node:fs");

test("the window's root is its own class, never Trauma's doomed badge", () => {
  const css = fs.readFileSync(new URL("../styles/pf2e-rail.css", import.meta.url), "utf8");
  const viewSrc = fs.readFileSync(new URL("../scripts/features/pf2e-rail/view.mjs", import.meta.url), "utf8");
  const html = view.treatHTML(view.treatModel({ actor: actor("vital"), rowsAt: (rank) => M.pf2eTreatRows({ rank }) }), (k) => k);
  const classes = new Set([...html.matchAll(/class="([^"]+)"/g)].flatMap((m) => m[1].split(/\s+/)));
  for (const c of [...classes].filter((x) => x.startsWith("gph-"))) assert.ok(!new RegExp(`class="[^"]*\\b${c}\\b`).test(viewSrc), `${c} is the window's alone`);
  // every rule that lays a full-screen layer down belongs to the window's root
  for (const m of css.matchAll(/^([^{\n]+)\{[^}]*position:\s*fixed[^}]*inset:\s*0/gm)) assert.ok(!/\.gph-twd\b/.test(m[1]), `the badge is never fixed: ${m[1]}`);
});

test("a healer's immunity is matched by uuid: two unlinked tokens of one creature are two healers", () => {
  const a = { ...actor("guard"), uuid: "Scene.s.Token.a.Actor.guard" };
  const b = { ...actor("guard"), uuid: "Scene.s.Token.b.Actor.guard" };
  const patient = actor("p", { effects: [effect("effect-battle-medicine-immunity", { flags: { [SUITE]: { "med.immunity": { healer: "guard", uuid: a.uuid, message: "x" } } } })] });
  assert.ok(M.bmImmunity(patient, a));
  assert.equal(M.bmImmunity(patient, b), null);
  assert.equal(M.treatCap(actor("v")), 1);
  assert.equal(M.treatCap(actor("v", { feats: ["ward-medic"], rank: 3 })), 4);
});

test("the GM writes an asked immunity only on a patient the check aimed at, and only as many as it treats", async () => {
  created.length = 0;
  let handler = null;
  const keep = { user: game.user, users: game.users, socketOn: game.socket.on, messages: game.messages, actors: game.actors, fromUuid: globalThis.fromUuid };
  game.socket.on = (_ch, fn) => { handler = fn; };
  socketMod.initSocketDispatcher();
  const gm = { id: "u-gm", isGM: true, active: true };
  const tok = (id) => ({ document: { uuid: `Scene.s.Token.${id}` } });
  const player = { id: "u-player", isGM: false, targets: new Set() };
  game.user = gm;
  game.users = { activeGM: gm, get: (id) => (id === "u-player" ? player : id === "u-gm" ? gm : null) };
  const healer = { ...actor("vital"), testUserPermission: () => true };
  const ward = { ...actor("ward", { feats: ["ward-medic"], rank: 2 }), testUserPermission: () => true };
  const patients = Object.fromEntries(["p1", "p2", "p3", "p4", "p5", "p6"].map((id) => { const p = actor(id, { owner: false }); const tk = tok(id); p.getActiveTokens = () => [tk]; p.tk = tk; return [id, p]; }));
  const docs = { [healer.uuid]: healer, [ward.uuid]: ward, ...Object.fromEntries(Object.values(patients).map((p) => [p.uuid, p])) };
  globalThis.fromUuid = async (uuid) => docs[uuid] ?? keep.fromUuid(uuid);
  game.actors = Object.values(docs);
  const msgs = {};
  const msg = (id, actorId, options, target = null) => (msgs[id] = { id, author: { id: "u-player" }, timestamp: Date.now(), flags: { pf2e: { context: { actor: actorId, options, ...(target ? { target: { actor: target } } : {}) } } } });
  game.messages = { get: (id) => msgs[id] ?? null };
  const ask = (kind, h, p, message) => handler({ __feature: rail.MED_SOCKET, op: "immunity", kind, healer: h.uuid, patient: p.uuid, message }, "u-player");
  const flush = () => new Promise((r) => setTimeout(r, 5));
  try {
    // Battle Medicine aimed at p1: the immunity lands on p1, and nobody else
    msg("b1", "vital", ["action:battle-medicine"], patients.p1.uuid);
    ask("battle", healer, patients.p2, "b1"); await flush();
    assert.equal(created.length, 0, "not the check's target");
    ask("battle", healer, patients.p1, "b1"); await flush();
    assert.deepEqual(created.map((c) => c.on), ["p1"]);
    // no target in the message: the user's targets decide, and one check is one patient
    msg("b2", "vital", ["action:battle-medicine"]);
    player.targets = new Set([patients.p2.tk, patients.p3.tk]);
    ask("battle", healer, patients.p4, "b2"); await flush();
    assert.equal(created.length, 1, "not targeted");
    ask("battle", healer, patients.p2, "b2"); ask("battle", healer, patients.p3, "b2"); await flush();
    assert.deepEqual(created.map((c) => c.on), ["p1", "p2"], "two asks together still write one");
    // Treat Wounds: one patient, or Ward Medic's two at expert
    msg("t1", "vital", ["action:treat-wounds"]);
    player.targets = new Set([patients.p5.tk, patients.p6.tk]);
    ask("treat", healer, patients.p5, "t1"); ask("treat", healer, patients.p6, "t1"); await flush();
    assert.deepEqual(created.slice(2).map((c) => c.on), ["p5"]);
    msg("t2", "ward", ["action:treat-wounds"]);
    player.targets = new Set([patients.p3.tk, patients.p4.tk, patients.p1.tk]);
    for (const id of ["p3", "p4", "p1"]) ask("treat", ward, patients[id], "t2");
    await flush();
    assert.deepEqual(created.slice(3).map((c) => c.on), ["p3", "p4"]);
  } finally {
    Object.assign(game, { user: keep.user, users: keep.users, messages: keep.messages, actors: keep.actors });
    game.socket.on = keep.socketOn;
    globalThis.fromUuid = keep.fromUuid;
  }
});

test("a creature whose name is hidden from players is a patient without its name or portrait", () => {
  const npc = { ...actor("ghoul"), type: "npc", img: "portrait.webp" };
  const doc = { name: "Ghoul Stalker", texture: { src: "token.webp" }, playersCanSeeName: false };
  npc.getActiveTokens = () => [{ document: doc }];
  assert.deepEqual(rail.patientFace(npc), { name: "GLRAIL.medic.unknown", img: "token.webp", hidden: true });
  doc.playersCanSeeName = true;
  assert.deepEqual(rail.patientFace(npc), { name: "Ghoul Stalker", img: "token.webp" });
  doc.playersCanSeeName = false;
  const healer = actor("vital", { feats: ["battle-medicine"] });
  const m = medicOf(healer, { party: [], target: npc, face: rail.patientFace });
  assert.equal(m.target.name, "GLRAIL.medic.unknown");
  assert.equal(m.target.img, "token.webp");
  assert.equal(view.treatPatient(npc, healer, { face: rail.patientFace }).name, "GLRAIL.medic.unknown");
  const keep = game.user;
  game.user = { id: "u-gm", isGM: true };
  try { assert.equal(rail.patientFace(npc).name, "Ghoul Stalker", "the GM sees the truth"); } finally { game.user = keep; }
});

test("the window will not roll Battle Medicine on a patient immune to this healer", () => {
  const healer = actor("vital");
  const immune = actor("reaper", { effects: [bmMark("vital")] });
  const m = view.treatModel({ actor: healer, kind: "battle", rowsAt: (rank) => M.pf2eTreatRows({ rank }), patients: [view.treatPatient(immune, healer, { kind: "battle" })] });
  assert.equal(m.blocked, true);
  assert.match(view.treatHTML(m, (k) => k), /data-twd-roll aria-disabled="true"/);
  assert.equal(view.treatModel({ actor: healer, kind: "treat", rowsAt: (rank) => M.pf2eTreatRows({ rank }), patients: [view.treatPatient(immune, healer)] }).blocked, false);
});

test("two Treat Wounds that overlap never leave the seam naming a finished run", async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const off = seam.setTreatPrompt(async (ctx) => {
    if (ctx.actor.id === "second") await gate;
    return { skill: "medicine", rank: "trained", modifier: 0, feats: {} };
  });
  try {
    const first = action.use({ actors: [actor("first")] });
    const second = action.use({ actors: [actor("second")] });
    await first; /* the first ends while the second still waits on its window */
    release();
    await second;
    assert.equal(seam.currentTreatWounds(), null, "no run is current once both have ended");
  } finally { off(); }
});

/* PF2e posts Treat Wounds' healing (and Risky Surgery's damage) the moment the check's message
   exists, so Dice So Nice threw the healing dice beside the d20 and the total spoiled the degree. */
test("a Treat Wounds healing roll waits for the check's dice, then posts once, in order", async () => {
  seam.installTreatHold();
  seam.installTreatHold();
  const pre = hooks.preCreateChatMessage ?? [];
  assert.equal(pre.length, 1, "one hold, however many features install it");
  const hold = pre[0];
  const checkId = "check000000000001";
  const check = { id: checkId, rolls: [{}] };
  const prevGet = game.messages.get;
  game.messages.get = (id) => (id === checkId ? check : null);
  let land;
  const landed = new Promise((r) => { land = r; });
  game.dice3d = { waitFor3DAnimationByMessageID: () => landed };
  const posts = [];
  globalThis.ChatMessage = { implementation: { create: async (data, options) => { posts.push({ data, options }); return { id: `m${posts.length}` }; } } };
  const msg = (rollClass, extra = {}) => {
    const src = { _id: "x", flags: { pf2e: { origin: { messageId: checkId }, context: { type: "skill-check", options: ["action:treat-wounds"] } } }, rolls: [JSON.stringify({ class: rollClass })], ...extra };
    return [{ toObject: () => structuredClone(src) }, src];
  };
  try {
    const [heal, healData] = msg("DamageRoll");
    const [risky, riskyData] = msg("DamageRoll", { flavor: "risky" });
    assert.equal(hold(heal, healData, {}, game.user.id), false, "the healing is refused for now");
    assert.equal(hold(risky, riskyData, {}, game.user.id), false, "and so is Risky Surgery's damage");
    const [own, ownData] = msg("CheckRoll");
    assert.equal(hold(own, ownData, {}, game.user.id), true, "a check is never held");
    assert.equal(hold(heal, healData, { [seam.TREAT_HELD]: true }, game.user.id), true, "a held message is let through when it comes back");
    assert.equal(hold(heal, healData, {}, "someone-else"), true, "another client's creation is its own to hold");
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(posts.length, 0, "nothing posts while the check's dice are in the air");
    land();
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(posts.map((x) => [x.data.flavor ?? null, x.options[seam.TREAT_HELD], x.data._id]), [[null, true, undefined], ["risky", true, undefined]], "both post once the dice land, in PF2e's order, as new messages");
    /* a reroll deletes the check (and PF2e its follow-ups) while one still waits: it never posts */
    let land2;
    game.dice3d = { waitFor3DAnimationByMessageID: () => new Promise((r) => { land2 = r; }) };
    assert.equal(hold(heal, healData, {}, game.user.id), false);
    game.messages.get = () => null;
    await new Promise((r) => setTimeout(r, 10));
    land2();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(posts.length, 2, "a follow-up of a deleted check is dropped");
    delete game.dice3d;
    game.messages.get = (id) => (id === checkId ? check : null);
    assert.equal(hold(heal, healData, {}, game.user.id), true, "with no dice board there is nothing to wait for");
    assert.equal(seam.treatFollowupOf({ flags: { pf2e: { origin: { messageId: checkId }, context: { options: ["action:demoralize"] } } }, rolls: [JSON.stringify({ class: "DamageRoll" })] }), null, "only Treat Wounds' follow-ups are held");
  } finally {
    game.messages.get = prevGet;
    delete game.dice3d;
    delete globalThis.ChatMessage;
  }
});

/* ── Flatfinder v2.2: Treat Wounds and Battle Medicine as competence checks ── */

test("Flatfinder's Base Healing: the healer's rank and level, Medic Dedication from expert, halves rounded down", () => {
  assert.equal(H.baseHealing({ rank: 0, level: 5 }), null, "Treat Wounds is trained");
  assert.deepEqual([1, 2, 3, 4].map((rank) => H.baseHealing({ rank, level: 7 })), [10, 13, 17, 14]);
  assert.deepEqual([1, 2, 3, 4].map((rank) => H.baseHealing({ rank, level: 7, medic: true })), [10, 18, 27, 29]);
  assert.equal(H.baseHealing({ rank: 2, level: 1 }), 10, "level 1 expert: 10 + 0");
});

test("Flatfinder's table: the band decides, a natural 1 or 20 moves it, Risky Surgery replaces it", () => {
  const r = (total, natural = 10, o = {}) => H.healingResult({ total, natural, base: 18, ...o });
  assert.deepEqual([-1, 0, 7, 12, 15, 20, 25, 30].map((n) => { const x = r(n); return [x.kind, x.amount ?? x.formula, x.wounded]; }),
    [["damage", "1d8", 1], ["damage", "1d4", 0], ["none", null, 0], ["heal", 5, 0], ["heal", 18, 0], ["heal", 23, 0], ["heal", 28, 0], ["heal", 38, 0]]);
  assert.equal(r(12, 20).amount, 18, "a natural 20 on 12 reads Solid: Base Healing");
  assert.equal(r(16, 1).amount, 5, "a natural 1 on 16 reads Decent: 5");
  assert.deepEqual([-1, 2, 7, 12, 15, 20, 25, 30].map((n) => { const x = r(n, 10, { risky: true }); return x.amount ?? x.formula; }), ["4d8", "3d8", "2d8", "1d8", 28, 33, 38, 48]);
  assert.equal(r(2, 10, { risky: true }).wounded, 1, "Risky Surgery's 0-4 is Wounded 1 too");
  assert.equal(r(15).clearsWounded, true, "Treat Wounds that heals ends Wounded");
  assert.equal(r(15, 10, { battle: true }).clearsWounded, false, "Battle Medicine never ends Wounded");
  assert.equal(r(15, 10, { battle: true, risky: true }).risky, false, "Risky Surgery is Treat Wounds' alone");
  assert.deepEqual([r(-3), r(7), r(15)].map(H.degreeOf), ["criticalFailure", "failure", "success"]);
  const odds = H.bandOdds(9);
  assert.ok(Math.abs(odds.reduce((a, b) => a + b, 0) - 1) < 1e-6, "the bands share every face");
  const tab = H.healingTable({ rank: 2, level: 7, medic: true, mod: 9 });
  assert.equal(tab.base, 18);
  assert.equal(tab.full, 0.75, "+9: 6 or more on the d20 reaches 15");
  assert.equal(tab.harm, 0, "+9 never totals below 5");
});

test("a stored Flatfinder check reads back to its result; Assurance drops Risky Surgery's table", () => {
  const data = (options, roll) => ({ flags: { pf2e: { context: { type: "skill-check", options } } }, rolls: [JSON.stringify(roll)] });
  const d20 = (face, total) => ({ class: "CheckRoll", total, terms: [{ class: "Die", faces: 20, results: [{ result: face, active: true }] }] });
  assert.equal(H.readTreatCheck(data(["action:treat-wounds"], d20(10, 20))), null, "PF2e's own check is not Flatfinder's");
  const risky = H.readTreatCheck(data(["action:treat-wounds", H.FF_TREAT_OPTION, H.FF_RISKY_OPTION], d20(1, 8)));
  assert.deepEqual([risky.index, risky.risky, risky.formula, risky.wounded], [1, true, "3d8", 1], "a natural 1 on 8 is Gross on Risky Surgery's table");
  const sure = H.readTreatCheck(data(["action:treat-wounds", H.FF_TREAT_OPTION, H.FF_RISKY_OPTION, "substitute:assurance"], { class: "CheckRoll", total: 12, terms: [] }));
  assert.deepEqual([sure.risky, sure.kind, sure.natural], [false, "heal", null], "Assurance rolls no d20 and reads the usual table");
  assert.equal(H.readTreatCheck(data(["action:treat-wounds", "action:battle-medicine", H.FF_TREAT_OPTION], d20(10, 16))).clearsWounded, false);
});

/* the patient as PF2e answers for conditions and Hit Points */
function patientWith({ wounded = 0, hp = 10, max = 30, owner = true } = {}) {
  const p = actor(`pt${Math.random().toString(36).slice(2, 7)}`, { owner });
  p.wounded = wounded;
  p.hitPoints = { value: hp, max };
  p.hasCondition = (slug) => slug === "wounded" && p.wounded > 0;
  p.increaseCondition = async (slug, { value = 1 } = {}) => { p.wounded = Math.max(p.wounded, value); };
  p.decreaseCondition = async (slug, { forceRemove } = {}) => { if (forceRemove) p.wounded = 0; };
  return p;
}

test("while Flatfinder decides the healing, the seam rolls a competence check: no DC, and the result posts once the dice land", async () => {
  FF.installFlatfinderHealing();
  ffOn = true;
  const posts = [];
  const keep = { messages: game.messages, Modifier: game.pf2e.Modifier };
  class Modifier { constructor(o) { Object.assign(this, o); } }
  game.pf2e.Modifier = Modifier;
  class DamageRoll { constructor(formula) { this.formula = formula; } async evaluate() { return this; } toJSON() { return { class: "DamageRoll", formula: this.formula }; } }
  globalThis.CONFIG = { Dice: { rolls: [DamageRoll] }, PF2E: { skills: {} } };
  globalThis.ChatMessage = { getSpeaker: () => ({}), implementation: { create: async (data, options) => { posts.push({ data, options }); return { id: `post${posts.length}` }; } } };
  const msgs = {};
  game.messages = { get: (id) => msgs[id] ?? null };
  let n = 0;
  const checkOf = (face, total, opts) => {
    const id = `ffcheck${++n}`;
    const options = ["action:treat-wounds", ...(opts.rollOptions ?? [])];
    const m = { id, rolls: [], flags: { pf2e: { context: { type: "skill-check", options } } }, toObject() { return { flags: structuredClone(this.flags) }; }, getFlag: () => null, canUserModify: () => true, setFlag: async () => {} };
    msgs[id] = m;
    return [{ actor: null, message: m, outcome: null, roll: { total, dice: [{ faces: 20, results: [{ result: face, active: true }] }] } }];
  };
  const healer = { ...actor("medic", { feats: ["medic-dedication-ff", "mortal-healing", "risky-surgery"], rank: 2, level: 7 }), isOfType: () => true, itemTypes: { feat: [] } };
  healer.skills.medicine = { rank: 2, mod: 9, proficient: true, label: "Medicine" };
  const flush = () => new Promise((r) => setTimeout(r, 10));
  try {
    /* a Solid Treat Wounds on a Wounded patient: Base Healing 18, and Wounded ends */
    const patient = patientWith({ wounded: 2 });
    outcome = (opts) => checkOf(8, 17, opts);
    created.length = 0;
    const res = await action.use({ actors: [healer], selection: { skill: "medicine", rank: "expert", modifier: 3, feats: { "mortal-healing": true } }, medicine: { patients: [patient] } });
    const call = calls.at(-1);
    assert.equal(call.via, "check", "PF2e's own Treat Wounds roll is never reached");
    assert.equal(call.opts.difficultyClass, undefined, "no DC");
    assert.equal(call.opts.statistic, "medicine");
    assert.ok(call.opts.rollOptions.includes(H.FF_TREAT_OPTION) && !call.opts.rollOptions.includes("risky-surgery"), "PF2e's Risky Surgery option (its +2) is never added");
    assert.deepEqual(call.opts.modifiers.map((m) => [m.slug, m.modifier, m.type]), [["mortal-healing", 4, "circumstance"]], "Mortal Healing is +4 circumstance");
    assert.equal("selection" in call.opts, false);
    assert.equal(res[0].outcome, "success");
    assert.equal(res[0].flatfinder.amount, 18);
    assert.deepEqual(created.map((c) => [c.on, c.doc.system.slug]), [[patient.id, "effect-treat-wounds-immunity"]], "the HUD's immunity is still written");
    await flush();
    assert.equal(posts.length, 1);
    assert.equal(posts[0].data.rolls[0].formula, "{(18)[healing]}");
    assert.equal(posts[0].data.flags.pf2e.origin.messageId, res[0].message.id, "PF2e's follow-up shape: Chat Cards and the hold read it");
    assert.equal(posts[0].options[seam.TREAT_HELD], true);
    assert.equal(seam.treatFollowupOf({ ...posts[0].data, rolls: posts[0].data.rolls.map((r) => JSON.stringify(r)) }), res[0].message.id, "Critical skips it as a follow-up");
    assert.equal(patient.wounded, 0, "Treat Wounds that restores Hit Points ends Wounded");

    /* a negative total: 1d8 untyped, as PF2e's critical failure, and Wounded 1 */
    const hurt = patientWith();
    outcome = (opts) => checkOf(3, -1, opts);
    await action.use({ actors: [healer], selection: { skill: "medicine", feats: {} }, medicine: { patients: [hurt] } });
    await flush();
    assert.equal(posts.at(-1).data.rolls[0].formula, "{(1d8)}");
    assert.equal(hurt.wounded, 1);

    /* Risky Surgery: its table, its damage slashing */
    const cut = patientWith();
    outcome = (opts) => checkOf(5, 12, opts);
    await action.use({ actors: [healer], selection: { skill: "medicine", feats: { "risky-surgery": true } }, medicine: { patients: [cut] } });
    assert.ok(calls.at(-1).opts.rollOptions.includes(H.FF_RISKY_OPTION));
    await flush();
    assert.equal(posts.at(-1).data.rolls[0].formula, "{(1d8)[slashing]}");

    /* Battle Medicine: the same table, never ends Wounded, no Treat Wounds feats */
    const ally = patientWith({ wounded: 1 });
    outcome = (opts) => checkOf(12, 21, opts);
    await rail.battleMedicine({ healer, patient: ally, rank: 2 });
    assert.equal(calls.at(-1).opts.modifiers.length, 0);
    await flush();
    assert.equal(posts.at(-1).data.rolls[0].formula, "{(23)[healing]}");
    assert.equal(ally.wounded, 1, "Battle Medicine does not remove the wounded condition");

    /* a result with no effect posts nothing */
    const before = posts.length;
    outcome = (opts) => checkOf(4, 7, opts);
    await action.use({ actors: [healer], selection: { skill: "medicine", feats: {} } });
    await flush();
    assert.equal(posts.length, before);

    /* the switch off: PF2e's own Treat Wounds */
    ffOn = false;
    outcome = [{ message: { id: "m-off" } }];
    await action.use({ actors: [healer], selection: { skill: "medicine", rank: "trained", modifier: 0, feats: {} } });
    assert.equal(calls.at(-1).via, "pf2e");
  } finally {
    ffOn = false;
    game.messages = keep.messages;
    game.pf2e.Modifier = keep.Modifier;
    delete globalThis.ChatMessage;
    delete globalThis.CONFIG;
  }
});

test("the Medic and the window print Flatfinder's table, not DCs, while its healing is on", () => {
  const healer = { ...actor("vital", { feats: ["battle-medicine", "medic-dedication", "risky-surgery", "mortal-healing", "natural-medicine"], rank: 2, level: 7 }), getRollOptions: () => [] };
  healer.skills.medicine = { rank: 2, mod: 9, label: "Medicine" };
  healer.skills.nature = { rank: 1, mod: 5, label: "Nature" };
  const m = medicOf(healer, { flatfinder: true, mod: 9 });
  assert.equal(m.rows, null);
  assert.equal(m.ff.base, 18);
  assert.equal(m.pick, 2, "a press rolls at once: Flatfinder has no DC to choose");
  const rowsAt = (rank) => M.pf2eTreatRows({ rank });
  let w = view.treatModel({ actor: healer, rowsAt, flatfinder: true, state: { feats: { "mortal-healing": false } } });
  assert.deepEqual([w.rows.length, w.ff.base, w.skill.mod, w.ff.risky], [0, 18, 9, false]);
  w = view.treatModel({ actor: healer, rowsAt, flatfinder: true, state: { feats: { "mortal-healing": true, "risky-surgery": true } } });
  assert.deepEqual([w.skill.mod, w.ff.risky, w.ff.rows[4].amount], [13, true, 28], "Mortal Healing's +4 is in the odds; Risky Surgery's table");
  w = view.treatModel({ actor: healer, rowsAt, flatfinder: true, state: { skill: "nature" } });
  assert.equal(w.ff.base, 10, "Natural Medicine: Base Healing by the Nature rank");
  const b = view.treatModel({ actor: healer, kind: "battle", rowsAt, flatfinder: true });
  assert.deepEqual([b.skills.map((s) => s.skill), b.feats.length], [["medicine"], 0], "Battle Medicine is Medicine, with no Treat Wounds switches");
  const tt = (k, d) => `${k}${d ? JSON.stringify(d) : ""}`;
  const html = view.treatHTML(w, tt);
  assert.ok(html.includes("gph-trw-ff") && !html.includes("data-twd-rank") && !html.includes("data-twd-mod"), "no DC cards and no DC modifier");
  assert.match(html, /GLRAIL\.ff\.roll/);
});

test("a Treat Wounds result card is never read as a check (a reroll's own follow-up must not post another)", () => {
  const context = { type: "skill-check", options: [H.FF_TREAT_OPTION, "check:reroll"] };
  const check = { flags: { pf2e: { context } }, rolls: [{ class: "CheckRoll", total: 22, terms: [] }] };
  assert.ok(H.readTreatCheck(check), "the check itself reads");
  const followup = { flags: { pf2e: { context, origin: { messageId: "check1" } } }, rolls: [{ class: "DamageRoll", total: 18 }] };
  assert.equal(H.readTreatCheck(followup), null, "its result card does not");
  assert.equal(H.readTreatCheck({ flags: { pf2e: { context } }, rolls: [{ class: "DamageRoll", total: 18 }] }), null, "nor does any roll that is not a CheckRoll");
});
