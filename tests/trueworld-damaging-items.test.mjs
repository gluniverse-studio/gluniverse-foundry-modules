import assert from "node:assert/strict";
import { test } from "node:test";

// The owner's ruling on a PC's damaging non-magical items: a poison, an alchemical tool, a snare, a
// talisman or a gadget rolls on its item's rank, as a magic item does (Branch 2
// `S_spell(ceil(item level/2))`), on every road its damage takes: the inline rolls in its text
// (affliction stages too) and the `system.damage.formula` `ConsumablePF2e#consume` rolls. Weapons,
// bombs and ammunition keep the Strike's rules; healing keeps its own. The documents here are
// written for the test, in the shapes PF2e 8.7.2's compendia use.

const SUITE = "gluniverse-foundry-modules";
const settings = new Map([[`${SUITE}.tw.pcRules`, true]]);
globalThis.game = {
  settings: { get: (scope, key) => settings.get(`${scope}.${key}`) },
  i18n: { localize: (k) => k },
  pf2e: {
    RuleElement: class { resolveValue(v) { return v; } },
    RuleElements: { builtin: { BattleForm: class { beforePrepareData() {} onCreate() {} onDelete() {} } } },
  },
};
class Inert { prepareBaseData() {} _preUpdate() {} }

/** PF2e 8.7.2's ConsumablePF2e, reduced: every preparation follows a fresh copy of source. */
class FakeConsumable {
  constructor(src, actor = null) {
    this._source = { system: structuredClone(src) };
    this.actor = actor;
    this.type = "consumable";
    this.slug = src.slug;
    this.level = src.level.value;
    this.reset();
  }
  reset() {
    this.system = structuredClone(this._source.system);
    this.prepareBaseData();
  }
  prepareBaseData() {
    this.system.uses.max ||= 1;
  }
  getRollData() {
    return { actor: { level: this.actor?.level ?? 1 }, item: { level: this.level } };
  }
  async _preUpdate(changes) {
    this.lastChanges = changes;
  }
  async update(changes) {
    await this._preUpdate(changes);
    const merge = (into, from) => {
      for (const [k, v] of Object.entries(from)) {
        if (v && typeof v === "object" && !Array.isArray(v)) merge((into[k] ??= {}), v);
        else into[k] = v;
      }
    };
    merge(this._source, changes);
    this.reset();
  }
}
globalThis.Hooks = { on: () => {} };
globalThis.CONFIG = { PF2E: { Item: { documentClasses: { consumable: FakeConsumable, weapon: class extends Inert {}, shield: class extends Inert {} } } } };

const R = await import("../scripts/features/trueworld/rules.mjs");
const I = await import("../scripts/features/trueworld/inline.mjs");
const PC = await import("../scripts/features/trueworld/pc-automation.mjs");
const installed = PC.installPcAutomation({ active: () => true });
assert.ok(installed.consumable, "the consumable wrapper installs");

const pc = (level = 14) => ({ type: "character", level, flags: {} });
const S7 = R.sSpell(7); // a level 13-14 item's rank
const dice = (n, S) => Math.max(1, R.rhu(n * S));
const rewrite = (html, info) => I.rewriteInlineRolls(html, I.policyFor(info), () => null).html;
const pcItem = (extra) => ({ type: "consumable", slug: "x", traits: [], level: 14, actorType: "character", actorLevel: 14, ...extra });

// Rending Snare, PF2e 8.7.2: Lv 14, 10d8 piercing on a basic Reflex save, plus bleed on a failure.
const snareSource = () => ({
  slug: "rending-snare",
  level: { value: 14 },
  traits: { value: ["consumable", "mechanical", "snare", "trap"] },
  uses: { value: 1, max: 1, autoDestroy: true },
  damage: { formula: "10d8", kind: "damage", type: "piercing" },
  description: { value: "<p>dealing @Damage[10d8[piercing]] damage (@Check[reflex|dc:31|basic]).</p>" },
});

test("an alchemical poison's affliction stages roll on its item's rank, and its DC loses the item level", () => {
  // Dragon Bile's shape: an alchemical injury poison, Lv 15 (rank 8), damage in every stage.
  const bile = pcItem({ traits: ["alchemical", "consumable", "injury", "poison"], level: 15 });
  const out = rewrite("Saving Throw @Check[fortitude|dc:36] Stage 1 @Damage[6d6[poison]] Stage 2 @Damage[9d6[poison]]", bile);
  const S8 = R.sSpell(8);
  assert.equal(out, `Saving Throw @Check[fortitude|dc:21] Stage 1 @Damage[${dice(6, S8)}d6[poison]|options:trueworld:scaled] Stage 2 @Damage[${dice(9, S8)}d6[poison]|options:trueworld:scaled]`);
  assert.notEqual(dice(9, S8), 9, "a high-level poison no longer keeps its printed dice");
});

test("acid, a gadget and gear deal their item rank's damage; persistent and splash scale with it", () => {
  const acid = pcItem({ traits: ["alchemical", "consumable"], level: 13 });
  assert.equal(
    rewrite("@Damage[(4d6)[acid]] and @Damage[(2d6)[persistent,acid]] @Damage[(3)[splash,acid]]", acid),
    `@Damage[(${dice(4, S7)}d6)[acid]|options:trueworld:scaled] and @Damage[(${dice(2, S7)}d6)[persistent,acid]|options:trueworld:scaled] @Damage[${R.rhu(3 * S7)}[splash,acid]|options:trueworld:scaled]`,
  );
  // Explosive Mine (Major)'s shape: a gadget's fixed damage, no level in the formula.
  const mine = pcItem({ traits: ["consumable", "gadget"], level: 18 });
  assert.equal(rewrite("@Damage[18d6[fire]|options:area-damage]", mine), `@Damage[${dice(18, R.sSpell(9))}d6[fire]|options:area-damage,trueworld:scaled]`);
  // A plain piece of armour with an activation that deals damage (Rusting Carapace's shape).
  const armour = pcItem({ type: "armor", traits: [], level: 8 });
  assert.match(rewrite("@Damage[4d6[acid]]", armour), new RegExp(`@Damage\\[${dice(4, R.sSpell(4))}d6\\[acid\\]`));
});

test("snares and talismans roll on the item's rank, magical or not; their healing is kept", () => {
  const snare = pcItem({ traits: ["consumable", "mechanical", "snare", "trap"] });
  assert.equal(rewrite("@Damage[10d8[piercing]]", snare), `@Damage[${dice(10, S7)}d8[piercing]|options:trueworld:scaled]`);
  const magicalSnare = pcItem({ traits: ["consumable", "magical", "snare", "trap"], level: 8 });
  assert.equal(I.policyFor(magicalSnare).decide("8d8[cold]", "damage").why, "pc-magic-item");
  const talisman = pcItem({ traits: ["consumable", "magical", "talisman"], level: 16 });
  assert.equal(rewrite("@Damage[10d6[fire]]", talisman), `@Damage[${dice(10, R.sSpell(8))}d6[fire]|options:trueworld:scaled]`);
  // Guardian Rose's shape: a talisman's healing stays as printed, as it was before the ruling.
  assert.equal(rewrite("@Damage[(2d8+5)[healing]]", { ...talisman, level: 4 }), "@Damage[(2d8+5)[healing]]");
  // And a mundane item's healing roll too (Trollhound Vest's shape).
  assert.equal(rewrite("[[/r 3d8[healing]]]", pcItem({ type: "armor", level: 12 })), "[[/r 3d8[healing]]]");
});

test("weapons, bombs and ammunition keep their damage (the Strike's rules); low items change nothing", () => {
  const keep = (info, html) => assert.equal(rewrite(html, info), html);
  keep(pcItem({ type: "weapon", traits: ["alchemical", "bomb", "consumable"], level: 17 }), "@Damage[4d6[fire]]");
  keep(pcItem({ type: "ammo", traits: ["consumable", "magical"], level: 13 }), "@Damage[6d6[force]]");
  keep(pcItem({ type: "ammo", traits: ["alchemical", "consumable"], level: 11 }), "@Damage[2d6[acid]]");
  keep(pcItem({ type: "weapon", traits: [], level: 13 }), "@Damage[4d6[fire]]");
  // A level 0-2 item is rank 1, where S_spell is 1: the dice are the printed ones.
  for (const level of [0, 1, 2]) assert.match(rewrite("@Damage[2d6[poison]]", pcItem({ traits: ["alchemical", "poison"], level })), /^@Damage\[2d6\[poison\]/);
});

test("a PC's snare rolls from consume() what its text says", () => {
  const snare = new FakeConsumable(snareSource(), pc());
  const scaled = `${dice(10, S7)}d8`;
  assert.equal(snare.system.damage.formula, scaled);
  assert.equal(snare._source.system.damage.formula, "10d8", "nothing is written to the item");
  // The description the chat card prints rolls the same dice.
  const text = PC.rewriteItemDescription(snare, snare.system.description.value);
  assert.ok(text.includes(`@Damage[${scaled}[piercing]|options:trueworld:scaled]`), text);
  for (let i = 0; i < 3; i++) snare.reset();
  assert.equal(snare.system.damage.formula, scaled, "scaled once per preparation, never twice");
});

test("a PC's magic breath potion rolls its rank's dice from consume() too", () => {
  // Green Dragon's Breath Potion (Wyrm): Lv 17 (rank 9), 10d6 poison.
  const potion = new FakeConsumable({ slug: "green-dragons-breath-potion-wyrm", level: { value: 17 }, traits: { value: ["consumable", "magical", "poison", "potion"] }, uses: { value: 1, max: 1 }, damage: { formula: "10d6", kind: "damage", type: "poison" }, description: { value: "" } }, pc(17));
  assert.equal(potion.system.damage.formula, `${dice(10, R.sSpell(9))}d6`);
});

test("only a PC's consumable is rescaled, and only while the PC-rules dial is on", () => {
  assert.equal(new FakeConsumable(snareSource(), { type: "loot", flags: {} }).system.damage.formula, "10d8");
  assert.equal(new FakeConsumable(snareSource(), null).system.damage.formula, "10d8");
  assert.equal(new FakeConsumable(snareSource(), { type: "npc", level: 14, flags: {} }).system.damage.formula, "10d8");
  const held = new FakeConsumable(snareSource(), pc());
  settings.set(`${SUITE}.tw.pcRules`, false);
  try {
    held.reset();
    assert.equal(held.system.damage.formula, "10d8");
  } finally {
    settings.set(`${SUITE}.tw.pcRules`, true);
  }
});

test("editing a scaled snare on its sheet never saves the Trueworld formula as the printed one", async () => {
  const snare = new FakeConsumable(snareSource(), pc());
  const shown = snare.system.damage.formula;
  await snare.update({ system: { damage: { formula: shown, kind: "damage", type: "piercing" }, price: { value: { gp: 7 } } } });
  assert.equal(snare._source.system.damage.formula, "10d8");
  assert.equal(snare.system.damage.formula, shown);
});
