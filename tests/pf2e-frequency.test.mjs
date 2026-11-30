/* Turn and round frequencies are counted only in an encounter
   (scripts/core/pf2e-frequency.mjs). */
import test from "node:test";
import assert from "node:assert/strict";
import { actorInCombat, combatFrequency, freqLeft, holdsUse, installFrequencyHold, refillUpdates, START_OPTION, useHeld } from "../scripts/core/pf2e-frequency.mjs";
import { freqOf } from "../scripts/features/pf2e-rail/read.mjs";
import { kitOf } from "../scripts/features/pf2e-rail/kits/read.mjs";

/* installFrequencyHold wires once per process: one Hooks for the file */
const hooks = {};
globalThis.Hooks = { on: (name, fn) => { hooks[name] = fn; } };

const item = (per, value, max = 1) => ({ system: { frequency: { per, value, max } } });

test("only turn and round frequencies are combat frequencies", () => {
  assert.equal(combatFrequency({ per: "round", max: 1 }), true);
  assert.equal(combatFrequency({ per: "turn", max: 1 }), true);
  for (const per of ["PT1M", "PT10M", "PT1H", "day", "PT24H", ""]) assert.equal(combatFrequency({ per, max: 1 }), false, per);
  assert.equal(combatFrequency(null), false);
});

test("a spent round frequency reads full out of combat and spent in it", () => {
  const f = { per: "round", value: 0, max: 1 };
  assert.equal(freqLeft(f, false), 1);
  assert.equal(freqLeft(f, true), 0);
  /* a daily one is real out of combat too */
  assert.equal(freqLeft({ per: "day", value: 0, max: 1 }, false), 0);
  assert.equal(freqLeft({ per: "round", max: 0 }, false), null);
});

test("a use out of combat spends nothing; in combat it does", () => {
  const out = { system: { frequency: { value: 0 } } };
  assert.equal(holdsUse(item("round", 1), out, false), true);
  assert.deepEqual(out, {});
  const fight = { system: { frequency: { value: 0 } } };
  assert.equal(holdsUse(item("round", 1), fight, true), false);
  assert.deepEqual(fight, { system: { frequency: { value: 0 } } });
  /* other fields of the update go through */
  const mixed = { name: "x", system: { frequency: { value: 0, max: 2 } } };
  holdsUse(item("turn", 1, 2), mixed, false);
  assert.deepEqual(mixed, { name: "x", system: { frequency: { max: 2 } } });
  /* a raise, a daily use and an update with no frequency are untouched */
  const up = { system: { frequency: { value: 1 } } };
  assert.equal(holdsUse(item("round", 0), up, false), false);
  assert.deepEqual(up, { system: { frequency: { value: 1 } } });
  const daily = { system: { frequency: { value: 0 } } };
  assert.equal(holdsUse(item("day", 1), daily, false), false);
  assert.equal(holdsUse(item("round", 1), { name: "y" }, false), false);
});

test("in combat means a combatant of a started encounter", () => {
  const actor = { uuid: "Actor.a" }, other = { uuid: "Actor.b" };
  const combat = (started, ...actors) => ({ started, combatants: actors.map((a) => ({ actor: a })) });
  assert.equal(actorInCombat(actor, [combat(true, actor)]), true);
  assert.equal(actorInCombat(actor, [combat(false, actor)]), false);
  assert.equal(actorInCombat(actor, [combat(true, other)]), false);
  assert.equal(actorInCombat(actor, [combat(true, { uuid: "Actor.a" })]), true);
  assert.equal(actorInCombat(actor, []), false);
});

test("the rail's pips and Reaper's Shift Immanence read full out of combat", () => {
  const shift = { id: "s", ...item("round", 0) };
  assert.equal(freqOf(shift, undefined, undefined, false).used, 0);
  assert.equal(freqOf(shift, undefined, undefined, true).used, 1);
  const actor = {
    type: "character", items: { get: () => null }, system: { actions: [] },
    synthetics: { toggles: { all: { "divine-spark": { suboptions: [{ value: "ikon", label: "Ikon", selected: true }], itemId: null } } } },
    itemTypes: { feat: [], action: [{ id: "s", slug: "shift-immanence", name: "Shift Immanence", system: { actionType: { value: "action" }, actions: { value: 1 }, traits: { value: [] }, frequency: { per: "round", value: 0, max: 1 } } }], effect: [] },
    getFlag: () => null, flags: {},
  };
  assert.equal(kitOf(actor, { inCombat: false })?.shift?.freq?.left, 1);
  assert.equal(kitOf(actor, { inCombat: true })?.shift?.freq?.left, 0);
});

test("only the HUD's own uses are held; a value typed into the sheet is kept", async () => {
  globalThis.game = { combats: [] };
  installFrequencyHold();
  const shift = { uuid: "Actor.a.Item.s", actor: { uuid: "Actor.a" }, ...item("round", 1) };
  const typed = { system: { frequency: { value: 0 } } };
  hooks.preUpdateItem(shift, typed);
  assert.deepEqual(typed, { system: { frequency: { value: 0 } } });
  const used = { system: { frequency: { value: 0 } } };
  await useHeld(shift, async () => hooks.preUpdateItem(shift, used));
  assert.deepEqual(used, {});
  /* and once the use is over, nothing is held */
  const after = { system: { frequency: { value: 0 } } };
  hooks.preUpdateItem(shift, after);
  assert.deepEqual(after, { system: { frequency: { value: 0 } } });
});

test("each HUD use holds its own drop, and only that one", async () => {
  globalThis.game = { combats: [] };
  installFrequencyHold();
  const pre = hooks.preUpdateItem;
  const shift = { uuid: "Actor.a.Item.t", actor: { uuid: "Actor.a" }, ...item("round", 1) };
  const drop = () => ({ system: { frequency: { value: 0 } } });
  /* a value typed while the HUD's use is in flight, after its drop, is kept */
  let typed;
  await useHeld(shift, async () => { const d = drop(); pre(shift, d); assert.deepEqual(d, {}); typed = drop(); pre(shift, typed); });
  assert.deepEqual(typed, drop());
  /* two uses pressed in turn, the first settling before the second's drop
     arrives (PF2e's drop is the first write of a use, so drops come in
     press order) */
  let land;
  const first = useHeld(shift, async () => { const d = drop(); pre(shift, d); assert.deepEqual(d, {}); });
  const second = useHeld(shift, () => new Promise((r) => { land = r; }));
  await first;
  const late = drop(); pre(shift, late);
  assert.deepEqual(late, {});
  land(); await second;
  /* nothing is left held */
  const after = drop(); pre(shift, after);
  assert.deepEqual(after, drop());
});

test("an encounter's start refills every combatant's turn and round uses, once, on the active GM", async () => {
  installFrequencyHold();
  const mk = (id, per, value, max = 1) => ({ id, system: { frequency: { per, value, max } } });
  const writes = [];
  const actor = (uuid, items, feats = []) => ({ uuid, itemTypes: { action: items, feat: feats }, updateEmbeddedDocuments: async (type, ups) => { writes.push([uuid, type, ups]); } });
  const reaper = actor("Actor.r", [mk("shift", "round", 0), mk("tattoo", "day", 0), mk("full", "turn", 1), mk("twice", "round", 0, 2)], [mk("feat", "turn", 0)]);
  assert.deepEqual(refillUpdates(reaper), [{ _id: "shift", "system.frequency.value": 1 }, { _id: "twice", "system.frequency.value": 2 }, { _id: "feat", "system.frequency.value": 1 }]);
  const goblin = actor("Actor.g", [mk("x", "round", 0)]);
  const combat = { id: "c1", started: false, combatants: [{ actor: reaper }, { actor: reaper }, { actor: goblin }, { actor: null }] };
  /* the start is told on the client that starts it ... */
  const options = {};
  hooks.preUpdateCombat(combat, { round: 1, turn: 0 }, options);
  assert.deepEqual(options[START_OPTION], ["c1"]);
  /* ... and only a start: a later round carries nothing */
  const later = {};
  hooks.preUpdateCombat({ id: "c2", started: true }, { round: 2 }, later);
  assert.equal(later[START_OPTION], undefined);
  /* a player's client writes nothing */
  globalThis.game = { combats: [], user: { isActiveGM: false } };
  hooks.updateCombat(combat, {}, options);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(writes.length, 0);
  /* the active GM refills each actor once */
  globalThis.game = { combats: [], user: { isActiveGM: true } };
  hooks.updateCombat(combat, {}, options);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(writes, [["Actor.r", "Item", refillUpdates(reaper)], ["Actor.g", "Item", [{ _id: "x", "system.frequency.value": 1 }]]]);
  /* another combat in the same batch, already underway, is not refilled */
  hooks.updateCombat({ ...combat, id: "c2" }, {}, options);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(writes.length, 2);
  /* an update without the start option refills nothing */
  hooks.updateCombat(combat, {}, {});
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(writes.length, 2);
});
