// The restore of what Trueworld and Level Ground rewrote (core/legacy-variants.mjs):
// the pure plans put back exactly the stored printed values.
import { test } from "node:test";
import assert from "node:assert/strict";

const SUITE = "gluniverse-foundry-modules";
const L = await import("../scripts/core/legacy-variants.mjs");

test("Trueworld's backup becomes the printed numbers, HP value and pf2e-flatten's modifier included", () => {
  const plan = L.twRevertPlan({
    hp: { max: 120, value: 95 },
    resistances: [{ type: "fire", value: 10 }],
    // read back expanded, as Foundry stores a flag written with dotted keys
    d20: { system: { attributes: { ac: { value: 28 } }, saves: { fortitude: { value: 19 } } } },
    legacyFlattenAll: [{ slug: "flattened-level-proficiency", modifier: -8 }],
    items: [{ _id: "i1", bonus: 21, damageRolls: { a: { damage: "2d10+9" } } }, { bonus: 3 }],
  });
  assert.equal(plan.actorUpdate["system.attributes.hp.max"], 120);
  assert.equal(plan.actorUpdate["system.attributes.hp.value"], 95);
  assert.equal(plan.actorUpdate["system.attributes.ac.value"], 28);
  assert.equal(plan.actorUpdate["system.saves.fortitude.value"], 19);
  assert.ok(!("system" in plan.actorUpdate), "the nested d20 backup is flattened to paths");
  assert.equal(plan.actorUpdate["system.customModifiers.all"][0].modifier, -8);
  assert.equal(plan.itemUpdates.length, 1, "an item entry with no id is skipped");
  assert.equal(plan.itemUpdates[0]["system.bonus.value"], 21);
  assert.equal(plan.itemUpdates[0][`flags.${SUITE}.tw.itemConverted`], false);
  assert.equal(L.twRevertPlan(null), null);
});

test("Level Ground's Strip record unstrips actor paths and item paths", () => {
  const plan = L.lvgUnstripPlan({ level: 6, printed: { actor: [["system.attributes.ac.value", 24], [3, 1]], items: [["a", "system.bonus.value", 15], ["a", "system.attack.value", 2], [null, "x", 1]] } });
  assert.deepEqual(plan.actor, { "system.attributes.ac.value": 24 });
  assert.deepEqual(plan.items, [{ _id: "a", "system.bonus.value": 15, "system.attack.value": 2 }]);
  assert.deepEqual(L.lvgUnstripPlan(null), { actor: {}, items: [] });
});

test("Level Ground's item rewrites come back from their own flags", () => {
  const lp = L.lvgItemRestore({
    system: { rules: [{ key: "FlatModifier", value: 2 }, { key: "Note" }, { key: "ActiveEffectLike", value: 2 }] },
    flags: { [SUITE]: { lvg: { levelProf: { value: 2, printed: [[0, "@actor.level"], [2, "@actor.level"]] } } } },
  });
  assert.equal(lp["system.rules"][0].value, "@actor.level");
  assert.equal(lp["system.rules"][1].key, "Note");
  assert.equal(lp["system.rules"][2].value, "@actor.level");
  assert.deepEqual(lp.flags, ["lvg.levelProf"]);

  const bf = L.lvgItemRestore({ system: { rules: [{ key: "BattleForm", value: { ac: 10 } }] }, flags: { [SUITE]: { "lvg.battleForm": { printed: [{ key: "BattleForm", value: { ac: 18 } }] } } } });
  assert.equal(bf["system.rules"][0].value.ac, 18, "a dotted literal flag key reads too");

  const dc = L.lvgItemRestore({ system: { description: { value: "@Check[fortitude|dc:12]" } }, flags: { [SUITE]: { lvg: { itemDC: { level: 5, printed: "@Check[fortitude|dc:17]" } } } } });
  assert.equal(dc["system.description.value"], "@Check[fortitude|dc:17]");

  assert.equal(L.lvgItemRestore({ system: {}, flags: {} }), null);
});
