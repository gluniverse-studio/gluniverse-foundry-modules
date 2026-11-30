import assert from "node:assert/strict";
import { test } from "node:test";

// Treat Wounds and Battle Medicine: the rules (core/pf2e-medicine.mjs), Trueworld's numbers and its
// relabel of PF2e's dialog (trueworld/medicine-rules.mjs), the one seam on PF2e's Treat Wounds
// (core/pf2e-treat-seam.mjs) and the HUD's immunity writer behind it (pf2e-rail/medicine.mjs).
// Before this change PF2e's Battle Medicine immunity was left to a drag, the dialog printed PF2e's
// DCs under Trueworld, and a Medic Dedication reprint (`medic-dedication-ff`) added nothing.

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
globalThis.foundry = { utils: { mergeObject: (a, b) => ({ ...a, ...b }) } };
globalThis.document = { addEventListener: () => {} };
const hooks = {};
globalThis.Hooks = { on: (name, fn) => { (hooks[name] ??= []).push(fn); return fn; } };
const SLUGS = { "2XEYQNZTCGpdkyR6": "effect-battle-medicine-immunity", "Lb4q2bBAgxamtix5": "effect-treat-wounds-immunity", "KOVUFiN6nkttuiRb": "effect-shielded-recovery" };
globalThis.fromUuid = async (uuid) => ({ toObject: () => ({ _id: "src", name: "Effect", type: "effect", system: { slug: SLUGS[uuid.split(".").pop()], duration: { value: 1, unit: "days" } }, flags: {} }) });

const M = await import("../scripts/core/pf2e-medicine.mjs");
const R = await import("../scripts/features/trueworld/medicine-rules.mjs");
const { planTreatWoundsHealing } = await import("../scripts/features/trueworld/pc-automation.mjs");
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
  const bab = actor("ward4", { effects: [{ id: "b", type: "effect", slug: "bab-bm", system: {}, flags: { [SUITE]: { bab: { bmHealer: "vital" } } } }] });
  assert.ok(M.bmImmunity(bab, vital));
  assert.equal(M.bmImmunity(bab, reaper), null);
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

test("Medic Dedication's bonus on Trueworld's table is the table's share of PF2e's", () => {
  assert.deepEqual([1, 2, 3, 4].map(R.twMedicBonus), [0, 3, 4, 8]);
  const rows = R.twTreatRows({ rank: 2, medic: true });
  assert.deepEqual(rows.map((r) => [r.dc, r.formula]), [[14, "2d6"], [18, "2d6+9"]]);
  // PF2e misses the reprint (no +5 in the vanilla roll); Trueworld reads the feat itself.
  const flags = { pf2e: { origin: { messageId: "m" }, context: { options: ["action:treat-wounds"], dc: { value: 20 } } } };
  assert.equal(planTreatWoundsHealing({ flags, formula: "2d8+10[healing]", level: 7 }).trueworld, "2d6+6");
  assert.equal(planTreatWoundsHealing({ flags, formula: "2d8+10[healing]", level: 7, medicDedication: true }).trueworld, "2d6+9");
  assert.equal(planTreatWoundsHealing({ flags, formula: "2d8+15[healing]", level: 7 }).trueworld, "2d6+9");
});

/** Just enough of PF2e's dialog: a rank select whose option values the relabel must never touch. */
function fakeDialog(selected = "trained") {
  const options = ["trained", "expert", "master", "legendary"].map((value) => ({ value, textContent: value, hidden: false, disabled: false }));
  const added = [];
  const group = { after: (n) => added.push(n) };
  const select = { options, value: selected, closest: () => group, parentElement: group };
  const root = {
    ownerDocument: { createElement: () => ({ className: "", textContent: "" }) },
    querySelector: (s) => (s === 'select[name="rank"]' ? select : s === ".gltw-treat-note" ? added[0] ?? null : null),
  };
  return { root, select, options, added };
}

test("PF2e's Treat Wounds dialog says Trueworld's numbers and keeps every value", () => {
  const t = (k, d) => `${k}${d ? JSON.stringify(d) : ""}`;
  const d = fakeDialog("legendary");
  const plan = R.treatPromptPlan({ rank: 2, medic: true, t });
  assert.ok(R.applyTreatPrompt(d.root, plan));
  assert.deepEqual(d.options.map((o) => o.value), ["trained", "expert", "master", "legendary"]);
  assert.match(d.options[0].textContent, /"dc":14.*"formula":"2d6"/);
  assert.match(d.options[1].textContent, /"dc":18.*"formula":"2d6\+9"/);
  assert.deepEqual(d.options.map((o) => o.hidden), [false, false, true, true]);
  assert.ok(d.options[3].disabled);
  assert.equal(d.select.value, "trained", "a hidden rank is never what the dialog submits");
  assert.equal(d.added.length, 1);
  assert.equal(d.added[0].textContent, "GLTW.treat.note");
  // run again (the skill select changed): one note, labels rewritten in place
  R.applyTreatPrompt(d.root, R.treatPromptPlan({ rank: 4, t }));
  assert.equal(d.added.length, 1);
  assert.deepEqual(d.options.map((o) => o.hidden), [false, false, false, false]);
  // PC rules off: Trueworld's DCs, PF2e's healing
  const off = R.treatPromptPlan({ rank: 2, heal: false, t });
  assert.match(off.options[1].label, /GLTW\.treat\.optionPf2e.*"dc":18.*"formula":"2d8\+10"/);
  assert.equal(R.treatPromptPlan({ battle: true, t }).title, "GLTW.treat.battleTitle");
});

/* ── the seam and the writer, over a stand-in for PF2e's Treat Wounds ─── */

const calls = [];
let outcome = [{ message: { id: "m1" } }];
class Variant { async use(opts) { calls.push({ opts, current: seam.currentTreatWounds() }); return outcome; } }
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
  assert.equal(medicOf(monk, { owner: "breath-and-blood" }).rows, null);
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
  const rowsAt = (rank) => R.twTreatRows({ rank, medic: true, level: 7 });
  let m = view.treatModel({ actor: healer, rowsAt });
  assert.deepEqual(m.rows.map((r) => [r.rank, r.dc, r.formula]), [[1, 14, "2d6"], [2, 18, "2d6+9"], [3, 22, "3d6+16"]]);
  assert.deepEqual(m.selection, { skill: "medicine", rank: "master", modifier: 0, feats: { "risky-surgery": false } });
  m = view.treatModel({ actor: healer, rowsAt, state: { rank: 2, modifier: 2, feats: { "risky-surgery": true } } });
  assert.deepEqual(m.selection, { skill: "medicine", rank: "expert", modifier: 2, feats: { "risky-surgery": true } });
  assert.equal(m.row.dc, 20, "the modifier is on the DC the card prints");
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
  const html = view.treatHTML(view.treatModel({ actor: actor("vital"), rowsAt: (rank) => R.twTreatRows({ rank }) }), (k) => k);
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
  const m = view.treatModel({ actor: healer, kind: "battle", rowsAt: (rank) => R.twTreatRows({ rank }), patients: [view.treatPatient(immune, healer, { kind: "battle" })] });
  assert.equal(m.blocked, true);
  assert.match(view.treatHTML(m, (k) => k), /data-twd-roll aria-disabled="true"/);
  assert.equal(view.treatModel({ actor: healer, kind: "treat", rowsAt: (rank) => R.twTreatRows({ rank }), patients: [view.treatPatient(immune, healer)] }).blocked, false);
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
