import assert from "node:assert/strict";
import { test } from "node:test";

// The mechanisms the coverage audit (tools/trueworld-coverage.mjs) closed, one test each, on the
// pure modules the runtime glue calls. The documents here are written for the test: none is copied
// from PF2e's compendia.

const R = await import("../scripts/features/trueworld/rules.mjs");
const P = await import("../scripts/features/trueworld/pc-rules.mjs");
const I = await import("../scripts/features/trueworld/inline.mjs");
const M = await import("../scripts/features/trueworld/mob-rules.mjs");
const C = await import("../tools/trueworld-coverage.mjs");

const pcRoll = (level, extra = {}) => (path) => ({ "actor.level": level, ...extra })[path] ?? null;
const rewrite = (html, info, resolve) => I.rewriteInlineRolls(html, I.policyFor(info), resolve).html;

test("a transcendence action is a class blast: No Scar but This at Lv 7 rolls 3d8", () => {
  const info = { type: "action", slug: "no-scar-but-this", traits: ["exemplar", "transcendence", "healing"], actorType: "character", actorLevel: 7 };
  assert.equal(I.isClassBlast(info), true);
  assert.equal(
    rewrite("@Damage[(ceil(@actor.level/2))d8[healing,vitality]]", info, pcRoll(7)),
    "@Damage[3d8[healing,vitality]|options:trueworld:scaled]",
  );
  // A transcendence action alone (no exemplar trait) is still one.
  assert.equal(I.isClassBlast({ type: "action", slug: "x", traits: ["transcendence"] }), true);
});

test("a rewritten roll is marked and never scaled twice", () => {
  const info = { type: "action", slug: "no-scar-but-this", traits: ["transcendence"], actorType: "character", actorLevel: 7 };
  const once = rewrite("@Damage[(ceil(@actor.level/2))d8[healing]]", info, pcRoll(7));
  assert.equal(rewrite(once, info, pcRoll(7)), once);
});

test("a PC spell's inline roll is on its cast rank; an unamped cantrip only heightens", () => {
  const spell = { type: "spell", slug: "x", traits: ["fire"], rank: 5, baseRank: 3, actorType: "character", actorLevel: 9 };
  assert.equal(rewrite("@Damage[10d6[fire]]", spell, pcRoll(9)), `@Damage[${R.rhu(10 * R.sSpell(5))}d6[fire]|options:trueworld:scaled]`);
  const cantrip = { ...spell, rank: 7, baseRank: 1, isCantrip: true };
  // (@item.rank)d4 at rank 7 reads the cantrip's 4th step, no S_spell.
  assert.equal(rewrite("@Damage[(@item.rank)d4[sonic]]", cantrip, pcRoll(13, { "item.rank": 7 })), "@Damage[4d4[sonic]|options:trueworld:scaled]");
});

test("a magic item rolls on its rank and its DC loses the item level; mundane gear keeps both", () => {
  const wand = { type: "consumable", slug: "w", traits: ["magical", "wand"], level: 9, actorType: "character", actorLevel: 9 };
  assert.equal(
    rewrite("@Damage[6d6[fire]] @Check[reflex|dc:28]", wand, pcRoll(9)),
    `@Damage[${R.rhu(6 * R.sSpell(5))}d6[fire]|options:trueworld:scaled] @Check[reflex|dc:19]`,
  );
  const bomb = { type: "weapon", slug: "b", traits: ["alchemical", "bomb"], level: 9, actorType: "character", actorLevel: 9 };
  assert.match(rewrite("@Damage[3d6[fire]]", bomb, pcRoll(9)), /@Damage\[3d6\[fire\]\]/);
});

test("a roll of several instances scales each instance", () => {
  const out = I.scaleFormula("2d6[fire],4d6[piercing]", { S: R.sSpell(5) });
  assert.equal(out.ok, true);
  assert.equal(out.formula, `${R.rhu(2 * R.sSpell(5))}d6[fire],${R.rhu(4 * R.sSpell(5))}d6[piercing]`);
});

test("a bare level never reaches a d20 bonus; a level gate stays", () => {
  const base = { key: "FlatModifier", field: "value", selectors: ["deception"], level: 10, actorType: "character", features: new Set(), selections: {}, predicate: [] };
  assert.deepEqual(P.ruleDecision({ ...base, value: "@actor.level" }), { value: 0, reason: "d20-level-strip" });
  assert.equal(P.ruleDecision({ ...base, value: "ternary(gte(@actor.level,10),2,1)" }).reason, null);
});

test("spell and item effects are rescaled on their rank after PF2e resolves them", () => {
  const ctx = { key: "Resistance", field: "value", selectors: [], level: 11, itemLevel: 6, itemType: "effect", actorType: "character", spellEffect: true, features: new Set(), selections: {}, predicate: [] };
  assert.equal(P.rulePostScale(ctx, 10), R.rhu(10 * R.sSpell(6)));
  // A feat's own progression is kept; a multiplier is not a magnitude.
  assert.equal(P.rulePostScale({ ...ctx, spellEffect: false, itemType: "feat" }, 10), undefined);
  assert.equal(P.rulePostScale({ ...ctx, mode: "multiply" }, 2), undefined);
  // A feat effect that prints its number off the rank it was used at.
  assert.equal(P.rulePostScale({ ...ctx, spellEffect: false, key: "LoseHitPoints", value: "2*@item.level", itemLevel: 6 }, 12), R.rhu(12 * R.sSpell(6)));
});

test("Glass Shield uses the Shield cantrip table; a Cloister Robe's half item level is Half-LvT", () => {
  const shield = { key: "ActiveEffectLike", path: "system.attributes.shield.hardness", field: "value", value: 7, itemSlug: "spell-effect-glass-shield", itemLevel: 5, level: 9, actorType: "character", features: new Set(), selections: {}, predicate: [] };
  assert.deepEqual(P.ruleDecision(shield), { value: R.shieldCantripHardness(5), reason: "shield-cantrip" });
  const robe = { key: "ActiveEffectLike", path: "flags.system.cloisterRobeResistance", field: "value", value: "floor(@item.level/2)", itemSlug: "cloister-robe-greater", itemType: "equipment", itemLevel: 14, level: 14, actorType: "character", features: new Set(), selections: {}, predicate: [] };
  assert.equal(P.ruleDecision(robe).value, R.halfLvt(14));
});

test("max HP: one HP feat, flat bonuses on top, drained left to the chassis", () => {
  assert.equal(P.isHpFeatRule({ key: "FlatModifier", selector: "hp", value: "@actor.level" }, "feat"), true);
  assert.equal(P.isHpFeatRule({ key: "FlatModifier", selector: "hp", value: "-1 * @actor.level" }, "feat"), false);
  const { extras, hpFeat } = P.pcHpExtras([
    { fromRule: true, modifier: 4 },
    { fromRule: true, modifier: 10, hpFeat: true },
    { fromRule: true, modifier: 10, hpFeat: true },
    { fromRule: true, modifier: -8, drained: true },
  ], 10);
  assert.deepEqual({ extras, hpFeat }, { extras: 4, hpFeat: true });
  assert.equal(R.pcBaseMaxHp({ ancestryHp: 8, classHp: 10, conMod: 2, level: 10, toughness: true, extras }), R.pcBaseMaxHp({ ancestryHp: 8, classHp: 10, conMod: 2, level: 10 }) + R.lvt(10) + 2 + 4);
});

test("a converted creature's rule elements take the conversion columns", () => {
  const ctx = { selectors: ["strike-damage"], level: 10 };
  assert.equal(M.mobRuleScale({ ...ctx, key: "DamageDice", field: "diceNumber" }, 2), Math.max(1, R.rhu(2 * R.sMob(10))));
  assert.equal(M.mobRuleScale({ key: "FastHealing", field: "value", selectors: [], level: 10 }, 20), R.convertRegen(20, 10));
  assert.equal(M.mobRuleScale({ key: "Resistance", field: "value", selectors: [], level: 10 }, 10), R.convertResistance(10, 10));
  assert.equal(M.mobRuleScale({ key: "FlatModifier", field: "value", selectors: ["hp"], level: 10 }, 20), R.convertRegen(20, 10));
  // Read off the creature's converted HP: already Trueworld's.
  assert.equal(M.mobRuleScale({ key: "FlatModifier", field: "value", selectors: ["hp"], level: 10, value: "floor(@actor.system.attributes.hp.max/10)" }, 12), undefined);
  // A level-1 creature keeps its printed numbers.
  assert.equal(M.mobRuleScale({ ...ctx, key: "DamageDice", field: "diceNumber", level: 1 }, 2), undefined);
});

test("a Strike rule's attack on a converted creature is converted like a printed Strike", () => {
  const out = M.convertNpcAttack({ bonus: 22, damageRolls: { a: { damage: "2d8+8", damageType: "piercing" } } }, 10);
  assert.equal(out.bonus, 12);
  assert.equal(out.damageRolls.a.damage, R.convertDamage({ branchHint: "mobStrike", level: 10, formula: "2d8+8", adjustment: "none" }).formula);
});

test("the conversion plan converts printed Regeneration and leaves a tokened inline roll to runtime", () => {
  const actor = {
    type: "npc",
    system: { details: { level: { value: 10 } }, attributes: { hp: { max: 200, value: 200, details: "regeneration 20 (deactivated by acid)" }, ac: { value: 30 } }, saves: {}, skills: {} },
    items: [{ _id: "a1", type: "action", system: { traits: { value: [] }, description: { value: "@Damage[(@actor.level)d6[fire]] and @Damage[4d6[fire]]" } } }],
  };
  const plan = R.buildActorConversionPlan(actor);
  assert.equal(plan.actorUpdate["system.attributes.hp.details"], `regeneration ${R.convertRegen(20, 10)} (deactivated by acid)`);
  assert.equal(plan.rawBackup.d20["system.attributes.hp.details"], "regeneration 20 (deactivated by acid)");
  const desc = plan.itemUpdates[0]["system.description.value"];
  assert.match(desc, /@Damage\[\(@actor\.level\)d6\[fire\]\]/, "a formula that reads roll data is never folded");
  assert.doesNotMatch(desc, /@Damage\[4d6\[fire\]\]/, "a plain one is still converted in the source");
  // …and the runtime policy scales the tokened one when it is drawn.
  const info = { type: "action", slug: "x", traits: [], actorType: "npc", actorLevel: 10, converted: true };
  const drawn = rewrite(desc, info, (p) => (p === "actor.level" ? 10 : null));
  assert.match(drawn, new RegExp(`@Damage\\[${Math.max(1, R.rhu(10 * R.sMob(10)))}d6\\[fire\\]\\|options:trueworld:scaled\\]`));
});

test("the coverage audit reports a number no rule owns as a gap", () => {
  const known = new Map([["!items!a", { _id: "a", name: "Test Feat", type: "feat", system: { slug: "test-feat", level: { value: 1 }, traits: { value: [] }, description: { value: "" }, rules: [{ key: "Resistance", type: "fire", value: "@actor.level" }] } }]]);
  const ok = C.auditEntries("feats", known, { reset: true });
  assert.ok(ok.length > 0 && !ok.some(C.isGap), "a level resistance is \"your level\" → LvT");
  const unknown = new Map([["!items!b", { _id: "b", name: "Test Feat", type: "feat", system: { slug: "test-feat-2", level: { value: 1 }, traits: { value: [] }, description: { value: "" }, rules: [{ key: "ActiveEffectLike", mode: "add", path: "system.attributes.someNewNumber", value: "@actor.level" }] } }]]);
  const gaps = C.auditEntries("feats", unknown, { reset: true }).filter(C.isGap);
  assert.equal(gaps.length, 1);
  assert.match(gaps[0].handler, /ActiveEffectLike/);
});

test("a modifier for a d20 roll and damage at once keeps its printed number", () => {
  // Enfeebled on a converted creature: str-based checks and str-damage share one modifier.
  assert.equal(M.mobRuleScale({ key: "FlatModifier", field: "value", selectors: ["str-based", "str-damage"], level: 10 }, -2), undefined);
  assert.equal(M.mobRuleScale({ key: "FlatModifier", field: "value", selectors: ["attack", "damage"], level: 10 }, 2), undefined);
  const ctx = { key: "FlatModifier", field: "value", selectors: ["attack", "damage"], level: 11, itemLevel: 3, itemType: "effect", actorType: "character", spellEffect: true, features: new Set(), selections: {}, predicate: [] };
  assert.equal(P.rulePostScale(ctx, 3), undefined);
  // …while a damage-only one still scales.
  assert.equal(P.rulePostScale({ ...ctx, selectors: ["damage"] }, 3), Math.max(1, R.rhu(3 * R.sSpell(3))));
});

test("two numbers of different types stay two instances", () => {
  const out = I.scaleFormula("2[fire]+3[cold]", { S: 1 });
  assert.equal(out.formula, "2[fire]+3[cold]");
});
