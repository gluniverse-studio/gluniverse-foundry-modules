import assert from "node:assert/strict";
import { test } from "node:test";

// Trueworld scales a healing consumable at prepare time (ConsumablePF2e#prepareBaseData), never in
// its source. These drive the real wrapper over a stand-in that prepares the way PF2e 8.7.2 on
// Foundry 14 does: every preparation follows `_initialize`, a fresh copy of source (a second
// `prepareData` without one throws "Cannot redefine property: system" in PhysicalItemPF2e).

const SUITE = "gluniverse-foundry-modules";
const settings = new Map([[`${SUITE}.tw.pcRules`, true]]);
globalThis.game = {
  settings: { get: (scope, key) => settings.get(`${scope}.${key}`) },
  i18n: { localize: (k) => k },
  // Only the consumable matters here; the other seams the install wraps exist so it stays quiet.
  pf2e: {
    RuleElement: class { resolveValue(v) { return v; } },
    RuleElements: { builtin: { BattleForm: class { beforePrepareData() {} onCreate() {} onDelete() {} } } },
  },
};
class Inert { prepareBaseData() {} _preUpdate() {} }

class FakeConsumable {
  constructor(src, actor = null) {
    this._source = { system: structuredClone(src) };
    this.actor = actor;
    this.type = "consumable";
    this.slug = src.slug;
    this.level = src.level.value;
    this.reset();
  }
  /** Foundry's `_initialize` → `_safePrepareData`: a fresh copy of source, then a preparation. */
  reset() {
    this.system = structuredClone(this._source.system);
    this.prepareBaseData();
  }
  /** PF2e 8.7.2: `super.prepareBaseData(), this._embeddedSpell = void 0, this.system.uses.max ||= 1`. */
  prepareBaseData() {
    if (this.prepared === this.system) throw new TypeError("Cannot redefine property: system");
    this.prepared = this.system;
    this.system.uses.max ||= 1;
  }
  toObject() {
    return structuredClone(this._source);
  }
  /** PF2e 8.7.2 ConsumablePF2e#_preUpdate (wrapped by Trueworld); the stand-in only records. */
  async _preUpdate(changes) {
    this.lastChanges = changes;
  }
  /** Document#update, reduced: _preUpdate, then the changes land in source and it re-initialises. */
  async update(changes) {
    await this._preUpdate(changes);
    const merge = (into, from) => {
      for (const [k, v] of Object.entries(from)) {
        if (k.includes(".")) {
          const path = k.split(".");
          const last = path.pop();
          path.reduce((o, p) => (o[p] ??= {}), into)[last] = v;
        } else if (v && typeof v === "object" && !Array.isArray(v)) merge((into[k] ??= {}), v);
        else into[k] = v;
      }
    };
    merge(this._source, changes);
    this.reset();
  }
}
globalThis.Hooks = { on: () => {} };
globalThis.CONFIG = { PF2E: { Item: { documentClasses: { consumable: FakeConsumable, weapon: class extends Inert {}, shield: class extends Inert {} } } } };

const PC = await import("../scripts/features/trueworld/pc-automation.mjs");
const PR = await import("../scripts/features/trueworld/pc-rules.mjs");
const installed = PC.installPcAutomation({ active: () => true });
assert.ok(installed.consumable, "the consumable wrapper installs");
assert.ok(installed.consumableUpdate, "the consumable update guard installs");

// Major Healing Potion, PF2e 8.7.2: Lv 18, 8d8+30 vitality healing. Trueworld §1.5: 6d8+22.
const PRINTED = "8d8+30";
const TRUEWORLD = "6d8+22";
const potionSource = () => ({
  slug: "healing-potion-major",
  level: { value: 18 },
  uses: { value: 1, max: 1 },
  damage: { formula: PRINTED, kind: "healing", type: "vitality" },
  description: { value: `<p>You regain @Damage[(${PRINTED})[healing]] Hit Points.</p>` },
});

const flagged = (sourceState) => ({ [SUITE]: { tw: { state: { sourceState, rawBackup: sourceState === "converted" ? { level: 10 } : null } } } });
const pc = () => ({ type: "character", level: 10, flags: {} });
const npc = (sourceState) => ({ type: "npc", level: 10, flags: sourceState ? flagged(sourceState) : {} });

const potionOn = (actor) => new FakeConsumable(potionSource(), actor);
const formulaOn = (actor) => potionOn(actor).system.damage.formula;

test("a converted NPC's potion heals the Trueworld amount, an unconverted one's the printed amount", () => {
  assert.equal(formulaOn(npc("converted")), TRUEWORLD);
  assert.ok(potionOn(npc("converted")).system.description.value.includes(`@Damage[(${TRUEWORLD})[healing]]`));
  assert.equal(formulaOn(npc("raw")), PRINTED);
  assert.equal(formulaOn(npc()), PRINTED);
  assert.equal(formulaOn({ type: "hazard", flags: flagged("converted") }), TRUEWORLD);
  // A familiar is a creature Trueworld never converts.
  assert.equal(formulaOn({ type: "familiar", flags: {} }), PRINTED);
});

test("a potion in a stash, a shop or the sidebar shows what drinking it will heal", () => {
  assert.equal(formulaOn(null), TRUEWORLD, "world item");
  assert.equal(formulaOn({ type: "loot", flags: {} }), TRUEWORLD, "loot / merchant actor");
  assert.equal(formulaOn({ type: "party", flags: {} }), TRUEWORLD, "party stash");
  assert.equal(formulaOn(pc()), TRUEWORLD, "a PC, as before");
});

test("moving a potion from a stash to a PC heals the Trueworld amount exactly once", () => {
  const stash = potionOn({ type: "loot", flags: {} });
  assert.equal(stash.system.damage.formula, TRUEWORLD);
  // Foundry moves an item by creating it from `toObject()`: source data, still printed.
  const moved = stash.toObject();
  assert.equal(moved.system.damage.formula, PRINTED);
  const held = new FakeConsumable(moved.system, pc());
  assert.equal(held.system.damage.formula, TRUEWORLD);
  // Every update and every dial change re-initialises and re-prepares the item.
  for (let i = 0; i < 3; i++) held.reset();
  assert.equal(held.system.damage.formula, TRUEWORLD);
  assert.equal((held.system.description.value.match(/@Damage\[\(6d8\+22\)\[healing\]\]/g) ?? []).length, 1);
  // And moving it on again copies the printed numbers once more.
  assert.equal(new FakeConsumable(held.toObject().system, npc("converted")).system.damage.formula, TRUEWORLD);
  assert.equal(held._source.system.damage.formula, PRINTED, "nothing is written to the item");
});

test("printed numbers come back when the PC-rules dial is off, and on Revert", () => {
  const held = potionOn(pc());
  assert.equal(held.system.damage.formula, TRUEWORLD);
  settings.set(`${SUITE}.tw.pcRules`, false);
  try {
    held.reset(); // the dial's onChange resets every holder (resetPreparedCharacters)
    assert.equal(held.system.damage.formula, PRINTED);
    assert.ok(held.system.description.value.includes(`@Damage[(${PRINTED})[healing]]`));
    assert.equal(formulaOn(null), PRINTED);
    assert.equal(formulaOn(npc("converted")), PRINTED);
  } finally {
    settings.set(`${SUITE}.tw.pcRules`, true);
  }
  const creature = npc("converted");
  const carried = potionOn(creature);
  assert.equal(carried.system.damage.formula, TRUEWORLD);
  creature.flags = flagged("raw"); // Revert: an actor update, which re-initialises its items
  carried.reset();
  assert.equal(carried.system.damage.formula, PRINTED);
});

test("an equipment effect's healing on a converted NPC takes the same Branch 2 scale", () => {
  // Major Soothing Tonic (Lv 17): PF2e's shared Lv 1 effect, Fast Healing 10 → 10 × S_spell(9).
  const ctx = (extra) => ({
    key: "FastHealing", field: "value", value: 10, itemLevel: 1, equipmentEffect: true,
    predicate: ["soothing-tonic:soothing-tonic-major"], ...extra,
  });
  assert.equal(PR.ruleOverride(ctx({ actorType: "character" })), 7);
  assert.equal(PR.ruleOverride(ctx({ actorType: "npc", converted: true })), 7);
  assert.equal(PR.ruleOverride(ctx({ actorType: "npc", converted: false })), undefined);
  // The PC-only table stays PC-only on a converted creature.
  assert.equal(PR.ruleOverride({ actorType: "npc", converted: true, key: "Resistance", field: "value", value: "@actor.level" }), undefined);
});

test("editing a scaled potion on its sheet never saves the Trueworld formula as the printed one", async () => {
  // PF2e's consumable sheet draws system.damage.formula from prepared data and submits the whole form.
  const stash = potionOn({ type: "loot", flags: {} });
  assert.equal(stash.system.damage.formula, TRUEWORLD);
  await stash.update({ system: { damage: { formula: TRUEWORLD, kind: "healing", type: "vitality" }, price: { value: { gp: 99 } } } });
  assert.equal(stash._source.system.damage.formula, PRINTED, "the sheet's echo must not reach source");
  assert.equal(stash._source.system.price.value.gp, 99, "the rest of the edit lands");
  assert.equal(stash.system.damage.formula, TRUEWORLD, "scaled once, not twice");
  await stash.update({ "system.damage.formula": TRUEWORLD });
  assert.equal(stash._source.system.damage.formula, PRINTED, "dotted form too");
  // A formula the GM really typed is the new printed one.
  await stash.update({ system: { damage: { formula: "4d8+20" } } });
  assert.equal(stash._source.system.damage.formula, "4d8+20");
  const moved = new FakeConsumable(stash.toObject().system, pc());
  assert.equal(moved.system.damage.formula, PR.healingItemFormula({ slug: "healing-potion-major", formula: "4d8+20", level: 18 }).formula);
});
