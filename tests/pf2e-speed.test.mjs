import assert from "node:assert/strict";
import test from "node:test";
import { keepsOwnName, onlyForeignFlags } from "../scripts/features/pf2e-speed/patches.mjs";
import { ResetQueue } from "../scripts/features/pf2e-speed/reset-queue.mjs";
import { closeSiblings } from "../scripts/features/pf2e-speed/styles.mjs";

test("only open sibling rules are rewritten, wherever they sit in the list", () => {
  assert.equal(closeSiblings("& > * + *"), "& > :where(:not(:first-child))");
  assert.equal(closeSiblings(".a > * + *, .b"), ".a > :where(:not(:first-child)), .b");
  for (const kept of ["& + *", ".a > * + .b", ".a > * + * > i", ".a > *", ".a + .b"]) assert.equal(closeSiblings(kept), kept);
});

class Actor {
  resets = 0;
  reset() { this.resets++; }
  getRollOptions() { return this.resets; }
}

function harness() {
  const frames = [];
  const queue = new ResetQueue({ schedule: (f) => frames.push(f), onError: () => {} });
  return { queue, frame: () => frames.shift()?.(), frames };
}

test("waiting actors are rebuilt one per frame, each once however often it was queued", () => {
  const { queue, frame } = harness();
  const [a, b] = [new Actor(), new Actor()];
  for (const actor of [a, b, a, b]) queue.add(actor);
  assert.deepEqual([a.resets, b.resets], [0, 0]);
  frame();
  assert.deepEqual([a.resets, b.resets], [1, 0]);
  frame();
  frame();
  assert.deepEqual([a.resets, b.resets, queue.size], [1, 1, 0]);
});

test("asking a waiting actor for roll options rebuilds it first", () => {
  const { queue, frame } = harness();
  const actor = new Actor();
  queue.add(actor);
  assert.equal(actor.getRollOptions(), 1);
  frame();
  assert.equal(actor.resets, 1);
  assert.deepEqual(Object.getOwnPropertyNames(actor), ["resets"]);
});

test("a rebuild from elsewhere takes the actor off the queue", () => {
  const { queue, frame } = harness();
  const actor = new Actor();
  queue.add(actor);
  actor.reset();
  frame();
  assert.equal(actor.resets, 1);
});

test("one actor that fails to rebuild doesn't stop the rest", () => {
  const { queue, frame } = harness();
  const bad = { reset() { throw new Error("broken"); } }, good = new Actor();
  queue.add(bad);
  queue.add(good);
  frame();
  frame();
  assert.equal(good.resets, 1);
});

test("only another package's flags leave the encounter's actors alone", () => {
  assert.equal(onlyForeignFlags({ _id: "x", flags: { "some-module": { a: 1 } } }), true);
  assert.equal(onlyForeignFlags({ "flags.some-module.a": 1 }), true);
  assert.equal(onlyForeignFlags({ flags: { pf2e: { a: 1 } } }), false);
  assert.equal(onlyForeignFlags({ flags: { "some-module": {}, pf2e: {} } }), false);
  assert.equal(onlyForeignFlags({ turn: 2, flags: { "some-module": {} } }), false);
  assert.equal(onlyForeignFlags({ _id: "x" }), false);
});

test("an item keeps its own name unless it still has its base type's name", () => {
  const config = { baseWeaponTypes: { sword: "S" }, baseShieldTypes: { buckler: "B" }, baseArmorTypes: { plate: "P" } };
  const say = (key) => ({ S: "Sword", B: "Buckler", P: "Plate" })[key];
  const item = (type, baseType, name, isSpecific = false) => ({ type, baseType, isSpecific, _source: { name } });
  assert.equal(keepsOwnName(item("weapon", "sword", "Sword"), config, say), false);
  assert.equal(keepsOwnName(item("weapon", "buckler", "Buckler"), config, say), false);
  assert.equal(keepsOwnName(item("weapon", "sword", "Grandfather's Sword"), config, say), true);
  assert.equal(keepsOwnName(item("weapon", "sword", "Sword", true), config, say), true);
  assert.equal(keepsOwnName(item("armor", null, "Coat"), config, say), true);
  assert.equal(keepsOwnName(item("shield", "buckler", "Buckler"), config, say), false);
  assert.equal(keepsOwnName(item("feat", null, "Leap"), config, say), false);
});
