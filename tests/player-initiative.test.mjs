import test from "node:test";
import assert from "node:assert/strict";
import { act, eligible, participant } from "../scripts/core/player-initiative.mjs";
import { withExistingInitiative, commitEntries, normalizeState } from "../scripts/features/combat-intro/state-model.mjs";
import { sortReadyAt } from "../scripts/features/combat-intro/timeline.mjs";

function setup() {
  const writes = [];
  const actor = {
    uuid: "Actor.pc", isOwner: true, skills: { stealth: {}, "sea-lore": {} },
    update: change => writes.push(change),
    initiative: {
      statistic: { base: { slug: "stealth" } },
      roll: async options => {
        assert.equal(options.combatant, c);
        assert.equal(options.updateTracker, false);
        return { roll: { total: 0 } };
      }
    }
  };
  const c = { id: "a", tokenId: "t", actor, initiative: null, getFlag: () => null };
  const combat = {
    combatants: Object.assign([c], { get: id => combat.combatants.find(x => x.id === id) }),
    getFlag: () => null,
    setInitiative(id, value, slug) { writes.push([id, value, slug]); c.initiative = value; }
  };
  globalThis.game = { combat, system: { id: "pf2e" }, user: { isGM: false } };
  globalThis.document = { querySelectorAll: () => [] };
  return { combat, c, actor, writes };
}

test("private staging excludes unowned, concealed, defeated and extra turns", () => {
  const { c } = setup();
  assert.ok(eligible(c));
  for (const patch of [{ actor: { ...c.actor, isOwner: false } }, { hidden: true },
    { token: { hidden: true } }, { defeated: true }, { getFlag: () => "mystery" },
    { getFlag: (_, key) => key === "vr.bossTurn" }]) assert.ok(!eligible({ ...c, ...patch }));
});

test("the selected token resolves a linked actor's exact turn, ambiguity does not roll", () => {
  const { c, actor, combat } = setup();
  combat.combatants.push({ ...c, id: "b", tokenId: "other" });
  assert.equal(participant(combat, actor), null);
  assert.equal(participant(combat, actor, { id: "t" }), c);
});

test("outside an encounter only the sheet choice can change", async () => {
  const { actor, writes } = setup();
  game.combat = null;
  await act(actor, null, null, {}, "sea-lore");
  await act(actor, null, null, {}, "unknown");
  await act(actor, null, null, {});
  assert.deepEqual(writes, [{ "system.initiative.statistic": "sea-lore" }]);
});

test("an open dialog can finish into a waiting intro slot without a second throw or write", async () => {
  const { combat, c, actor, writes } = setup();
  const state = { id: "intro", phase: "rolling", slots: [{ id: c.id, combatantId: c.id, kind: "pc" }] };
  actor.initiative.roll = async () => {
    combat.getFlag = () => state;
    return { roll: { total: 21 } };
  };
  await act(actor, combat, c, {});
  assert.equal(writes.length, 1);
  const [slot] = state.slots;
  assert.equal(withExistingInitiative(slot, null), slot);
  state.slots = [withExistingInitiative(slot, c.initiative)];
  const { slots } = normalizeState(state);
  assert.equal(slots[0].throw.at, 0);
  assert.ok(!JSON.stringify(slots).includes("21"));
  assert.ok(Number.isFinite(sortReadyAt(slots)));
  assert.deepEqual(commitEntries(new Map(), slots), []);
});

test("rapid keyboard choices serialize sheet writes and keep the last skill", async () => {
  const { actor, combat, c, writes } = setup();
  const choose = slug => act(actor, combat, c, {}, slug);
  await Promise.all([choose("stealth"), choose("perception"), choose("sea-lore"), choose()]);
  assert.deepEqual(writes.map(w => w["system.initiative.statistic"]), ["stealth", "sea-lore"]);
});

test("both controls share one roll and zero locks it until reset", async () => {
  const { actor, combat, c, writes } = setup();
  const press = () => act(actor, combat, c, {});
  await Promise.all([press(), press()]);
  await press();
  assert.deepEqual(writes, [["a", 0, "stealth"]]);
  c.initiative = null;
  await press();
  assert.equal(writes.length, 2);
});

test("cancel, scene changes, lost ownership, competing updates and intro cannot overwrite the tracker", async () => {
  for (const change of [() => game.combat = null, a => a.isOwner = false,
    (_, c) => c.initiative = 19, (_, c, combat) => combat.getFlag = () => ({}),
    (_, c, combat) => combat.combatants.pop(), null]) {
    const { actor, c, combat, writes } = setup();
    actor.initiative.roll = async () => {
      if (!change) return null;
      change(actor, c, combat);
      return { roll: { total: 10 } };
    };
    await act(actor, combat, c, {});
    assert.deepEqual(writes, []);
  }
});
