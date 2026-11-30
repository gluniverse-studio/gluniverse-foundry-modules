#!/usr/bin/env node
/**
 * Trueworld PF2e v2.0 — comprehensive verification & contract suite.
 *
 *   node tools/trueworld-check.mjs
 *
 * Covers:
 *   1. All 24 Golden-File vectors (GV-01 through GV-24) exact against shipped rules.mjs
 *   2. All 27 calibration rows (Lv -1..25*): PR, C_gp, S_mob <= S_spell invariant, economy monotonicity
 *   3. Idempotent NPC & Hazard conversion/revert, Lv <= 1 raw preservation, Elite/Weak
 *   4. Pre-Transform Medium Buffer + Guardian non-double-dip + 50% Severe Blow + Trauma-Doomed + Drained 0-HP guard
 *   5. Summoner/Eidolon shared-pool AoE tie-break (normal, reversed, tied)
 *   6. Canonical 4-Step Overnight Rest, Chase Retreat states, Solo Cap/Apex/Parts, Troops
 *   7. Deterministic v1 Snapshot Undo (50-event cap, external-edit stateRev guard, downstream notice)
 *   8. Check.roll wrapper (Scoped Assurance & Tier-Gated Incapacitation)
 *   9. CSS Ink-and-Signal contract, i18n key resolution, view XSS escaping, purity & module.json
 *  10. PC rules automation (§1.2/§1.4/§1.5/§1.6/§7.1): LvT substitution on PF2e 8.7.0 pack formulas,
 *      the rule-element override table, martial caps, class tables, Treat Wounds, healing items,
 *      cantrips, Battle Forms, shields, the glue against PF2e-shaped classes and bundle pins
 */

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FEATURE = "scripts/features/trueworld";
const read = (p) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const json = (p) => JSON.parse(read(p));
const imp = (p) => import(pathToFileURL(join(ROOT, p)).href);

const problems = [];
let checks = 0;
const fail = (msg) => problems.push(msg);
const ok = (id, cond, msg = "") => {
  checks += 1;
  if (!cond) fail(`${id}${msg ? `: ${msg}` : ""}`);
};
const same = (id, got, want) => {
  checks += 1;
  if (String(got) !== String(want)) fail(`${id}: got ${got}, want ${want}`);
};

/* ── Stub Foundry world for glue checks ──────────────────────────────────── */

const SUITE = "gluniverse-foundry-modules";
const settingsStore = new Map();
const pf2eSettings = new Map([
  ["proficiencyVariant", true],
  ["proficiencyUntrainedModifier", -2],
  ["proficiencyTrainedModifier", 2],
  ["proficiencyExpertModifier", 4],
  ["proficiencyMasterModifier", 6],
  ["proficiencyLegendaryModifier", 8],
]);
globalThis.game = {
  user: { id: "gm", isGM: true, isActiveGM: true },
  users: { activeGM: { id: "gm" }, filter: () => [{ id: "gm", isGM: true, active: true }] },
  settings: {
    get(scope, key) {
      if (scope === "pf2e") return pf2eSettings.get(key);
      return settingsStore.get(key);
    },
    async set(scope, key, value) {
      if (scope === "pf2e") pf2eSettings.set(key, value);
      else settingsStore.set(key, value);
      return value;
    },
    register(scope, key, def) {
      if (scope !== SUITE) fail(`setting registered under wrong scope: ${scope}`);
      settingsStore.set(key, def.default);
    },
  },
  i18n: { localize: (k) => k, format: (k, d) => `${k}${JSON.stringify(d)}` },
  actors: { contents: [], get: () => null },
  messages: { get: () => null },
  combat: null,
  combats: { viewed: null },
  modules: { get: () => null },
};
globalThis.ui = { notifications: { info() {}, warn() {}, error() {} } };

const C = await imp(`${FEATURE}/constants.mjs`);
const R = await imp(`${FEATURE}/rules.mjs`);
const S = await imp(`${FEATURE}/settings.mjs`);
const Checks = await imp(`${FEATURE}/checks.mjs`);
const V = await imp(`${FEATURE}/view.mjs`);
const Actors = await imp(`${FEATURE}/actors.mjs`);
const Damage = await imp(`${FEATURE}/damage.mjs`);
const Combat = await imp(`${FEATURE}/combat.mjs`);
await imp(`${FEATURE}/chat.mjs`);
const Setup = await imp(`${FEATURE}/setup.mjs`);
const App = await imp(`${FEATURE}/app.mjs`);
const Panel = await imp(`${FEATURE}/panel.mjs`);
const Index = await imp(`${FEATURE}/index.mjs`);

S.registerSettings();

/* ═══ 1. All 24 Golden-File Vectors (GV-01 .. GV-24) ═══════════════════════ */

// GV-01: Spell Curve S_spell = (2R+3)/(3R+2)
same("GV-01 R1 2d6", R.convertDamage({ branchHint: "pcSpell", rank: 1, formula: "2d6" }).formula, "2d6");
same("GV-01 R2 4d6", R.convertDamage({ branchHint: "pcSpell", rank: 2, formula: "4d6" }).formula, "4d6");
same("GV-01 R3 6d6", R.convertDamage({ branchHint: "pcSpell", rank: 3, formula: "6d6" }).formula, "5d6");
same("GV-01 R5 10d6", R.convertDamage({ branchHint: "pcSpell", rank: 5, formula: "10d6" }).formula, "8d6");
same("GV-01 R10 20d6", R.convertDamage({ branchHint: "pcSpell", rank: 10, formula: "20d6" }).formula, "14d6");

// GV-02: Multi-Type Cataclysm (R10, 5 distinct 3d10 types)
{
  const res = R.convertDamage({
    branchHint: "pcSpell",
    rank: 10,
    instances: ["acid", "bludgeoning", "cold", "electricity", "fire"].map((type) => ({ formula: "3d10", type })),
  });
  same("GV-02 instance count", res.instances.length, 5);
  ok("GV-02 all 2d10", res.instances.every((i) => i.formula === "2d10"), JSON.stringify(res.instances));
}

// GV-03: Dual-Purpose Heal (R3, Branch 1 Override)
same("GV-03 Heal 2A Living", R.convertDamage({ branchHint: "override", overrideKey: "heal", rank: 3, actions: 2, mode: "healing" }).formula, "1d8+2d6+10");
same("GV-03 Heal Undead Dmg", R.convertDamage({ branchHint: "override", overrideKey: "heal", rank: 3, actions: 2, mode: "damage" }).formula, "1d8+2d6");

// GV-04: Wall of Stone (R5, Lv 10, Branch 6)
{
  const w = R.convertDamage({ branchHint: "wall", rank: 5, wallHp: 50, wallHardness: 14 });
  same("GV-04 Wall HP", w.hp, 26);
  same("GV-04 Wall Hardness", w.hardness, 8);
}

// GV-05: Lv 10 Young Dragon Breath (11d6, Branch 3)
same("GV-05 Dragon Breath", R.convertDamage({ branchHint: "mobArea", level: 10, formula: "11d6" }).formula, "6d6");

// GV-06: Lv 10 Mixed Area (2d6+10, Branch 3)
same("GV-06 Mixed Area", R.convertDamage({ branchHint: "mobArea", level: 10, formula: "2d6+10" }).formula, "1d6+6");

// GV-07: Lv 10 Multi-Die Area (2d6+2d10, Branch 3)
same("GV-07 Multi-Die Area", R.convertDamage({ branchHint: "mobArea", level: 10, formula: "2d6+2d10" }).formula, "1d6+1d10");

// GV-08: Lv 10 Mixed Strike (2d8+9 P + 2d6 F + 1d6 persist, Branch 4)
{
  const st = R.convertDamage({
    branchHint: "mobStrike",
    level: 10,
    instances: [
      { formula: "2d8+9", type: "piercing" },
      { formula: "2d6", type: "fire" },
      { formula: "1d6", type: "bleed", persistent: true },
    ],
  });
  same("GV-08 primary", st.instances[0].formula, "1d8+6");
  same("GV-08 fire", st.instances[1].formula, "1d6");
  same("GV-08 persist", st.instances[2].formula, "2");
}

// GV-09: Lv 10 Multi-Die Same-Type Strike (4d4+1d12, Branch 4)
same("GV-09 Multi-Die Same-Type", R.convertDamage({ branchHint: "mobStrike", level: 10, formula: "4d4+1d12" }).formula, "2d4+4");

// GV-10: Small-Die Nearest Step-Down (Branch 4)
same("GV-10 Lv5 1d6", R.convertDamage({ branchHint: "mobStrike", level: 5, formula: "1d6" }).formula, "1d4");
same("GV-10 T=3.2 d8", R.resynthStrike(3.2, 8), "1d6");
same("GV-10 Lv10 1d6", R.convertDamage({ branchHint: "mobStrike", level: 10, formula: "1d6" }).formula, "2");

// GV-11: Lv 20 Flat Area Death Burst (50 flat, Branch 3)
same("GV-11 Flat Area", R.convertDamage({ branchHint: "mobArea", level: 20, formula: "50" }).formula, "27");

// GV-12: Lv 10 Complex Area Hazard (74 HP, Hard 18, BT 37, 6d10 area, Branch 5)
{
  const hz = R.convertDamage({
    branchHint: "hazard",
    level: 10,
    hazardHp: 74,
    hazardHardness: 18,
    hazardBt: 37,
    isArea: true,
    formula: "6d10",
  });
  same("GV-12 Hazard HP", hz.hp, 59);
  same("GV-12 Hazard Hardness", hz.hardness, 14);
  same("GV-12 Hazard BT", hz.bt, 30);
  same("GV-12 Hazard Area", hz.formula, "3d10");
}

// GV-13: Lv 24 Moderate Strike (4d10+22, Branch 4)
same("GV-13 Lv24 Strike", R.convertDamage({ branchHint: "mobStrike", level: 24, formula: "4d10+22" }).formula, "2d10+12");

// GV-14: Lv 25* Apex (540 HP, Strike 3d12+27, Breath 24d6, PR 186, Apex 260)
same("GV-14 Lv25 HP", R.convertMonsterHp(540, 25), 195);
same("GV-14 Lv25 Strike", R.convertDamage({ branchHint: "mobStrike", level: 25, formula: "3d12+27" }).formula, "2d12+11");
same("GV-14 Lv25 Breath", R.convertDamage({ branchHint: "mobArea", level: 25, formula: "24d6" }).formula, "12d6");
same("GV-14 Lv25 PR", R.powerRating(25), 186);
same("GV-14 Lv25 Apex PR", R.rateEncounter({ pcs: [{ level: 20 }], enemies: [{ level: 25, apex: true }] }).enemyPr, 260);

// GV-15: Economy — Coin Hoard & Permanent Item
same("GV-15 Lv10 Coin Hoard", R.convertCoinHoard(2000, 10), 244);
same("GV-15 Lv5 Perm Item", R.convertItemPrice(160, "permanent"), 49);

// GV-16: Economy — Continuous Consumable Seam
same("GV-16 Consumable 15gp", R.convertItemPrice(15, "consumable"), 7.5);
same("GV-16 Consumable 16gp", R.convertItemPrice(16, "consumable"), 7.7);

// GV-17: Sturdy Shield Floor & Supreme Hardness
same("GV-17 Minor Sturdy HP", R.convertShield({ rawHardness: 8, rawHp: 64, shieldLevel: 4, sturdy: true }).hp, 49);
same("GV-17 Lesser Sturdy HP Floor", R.convertShield({ rawHardness: 10, rawHp: 80, shieldLevel: 7, sturdy: true }).hp, 49);
same("GV-17 Supreme Sturdy Hard", R.convertShield({ rawHardness: 20, rawHp: 160, shieldLevel: 19, sturdy: true }).hardness, 11);

// GV-18: Scoped Assurance (World Ladder vs Non-Ladder)
same("GV-18 Non-Ladder Master", R.assuranceResult("master", { onWorldLadder: false }), 16);
same("GV-18 World-Ladder Master", R.assuranceResult("master", { onWorldLadder: true }), 20);
same("GV-18 World-Ladder All Ranks", ["trained", "expert", "master", "legendary"].map((r) => R.assuranceResult(r, { onWorldLadder: true })).join("/"), "14/17/20/23");
same("GV-18 Non-Ladder All Ranks", ["trained", "expert", "master", "legendary"].map((r) => R.assuranceResult(r, { onWorldLadder: false })).join("/"), "12/14/16/18");

// GV-19: Pre-Transform Medium Armor Crit Buffer + Shield Block + Res
{
  const res = R.resolveDamageTrauma({
    rawDamage: 28,
    normalHitDamage: 14,
    isCrit: true,
    resistance: 2,
    mediumCritBuffer: 8,
    shieldHardness: 7,
    shieldBlock: true,
    currentHp: 76,
    baseMaxHp: 76,
    level: 11,
  });
  same("GV-19 postRes", res.postRes, 26);
  same("GV-19 postBuffer", res.postBuffer, 18);
  same("GV-19 shieldDamage", res.shieldDamage, 11);
  same("GV-19 realHpLoss", res.realHpLoss, 11);
  same("GV-19 traumaGained", res.traumaGained, 0);
}

// GV-20: 50% Severe Blow Trauma
{
  const res = R.resolveDamageTrauma({
    rawDamage: 42,
    isCritFailSave: true,
    resistance: 4,
    currentHp: 46,
    baseMaxHp: 46,
    level: 10,
  });
  same("GV-20 realHpLoss", res.realHpLoss, 38);
  same("GV-20 newHp", res.newHp, 8);
  same("GV-20 traumaGained", res.traumaGained, 1);
  same("GV-20 ceiling", res.ceiling, 41);
}

// GV-21: Same-Tier Higher-Level Solo Incapacitation & Action-Denying Cap
{
  const inc = R.triggersIncapacitation({ effectTier: R.tierOfSpellRank(3), effectLevel: 6, targetLevel: 10, targetIsApex: false });
  same("GV-21 Incap triggers", inc.triggers, true);
  same("GV-21 Incap reason", inc.reason, "levelGap");
  const cap = R.resolveSoloActionLoss({ condition: "paralyzed", rawLostActions: 3, finalSaveDegree: "failure", isIncapacitation: true });
  same("GV-21 Solo actionsLost", cap.actionsLost, 1);
  same("GV-21 Solo degradedLockout", cap.degradedLockout, true);
  const bypass = R.resolveSoloActionLoss({ condition: "paralyzed", rawLostActions: 3, finalSaveDegree: "criticalFailure", isIncapacitation: true });
  same("GV-21 Crit-Fail bypass", bypass.bypassedCap, true);
}

// GV-22: Drained 0-HP Guard
same("GV-22 Downed 0-HP stays 0", R.applyDrainedHpGuard(0, 1, 10), 0);
same("GV-22 Living 1-HP stays 1", R.applyDrainedHpGuard(1, 1, 10), 1);
same("GV-22 Living 20-HP Lv10 loses LvT(4)", R.applyDrainedHpGuard(20, 1, 10), 16);

// GV-23: Trauma-Doomed Overflow & Check-on-Increase
{
  const ko = R.resolveDamageTrauma({
    rawDamage: 15,
    currentHp: 10,
    baseMaxHp: 50,
    trauma: 5,
    normalDoomed: 2,
    traumaDoomed: 0,
    dying: 0,
    wounded: 0,
    level: 10,
  });
  same("GV-23 survives knockout via pre-event doomed", ko.dead, false);
  same("GV-23 newDying", ko.newDying, 1);
  same("GV-23 newTraumaDoomed", ko.newTraumaDoomed, 1);
  same("GV-23 effectiveDoomed", ko.effectiveDoomed, 3);
  const recSuccess = R.checkTraumaDoomedDeath({ oldDying: 1, newDying: 0, effectiveDoomedValue: 3 });
  same("GV-23 Recovery Success never kills", recSuccess.dead, false);
  const recFail = R.checkTraumaDoomedDeath({ oldDying: 1, newDying: 2, effectiveDoomedValue: 3 });
  same("GV-23 Recovery Failure kills", recFail.dead, true);
}

// GV-24: Guardian Interception (No Double-Dip)
{
  const g = R.resolveDamageTrauma({
    rawDamage: 24,
    resistance: 2,
    shieldHardness: 7,
    shieldBlock: true,
    currentHp: 80,
    baseMaxHp: 80,
    level: 10,
    redirectedToGuardian: true,
  });
  same("GV-24 postRes", g.postRes, 22);
  same("GV-24 shieldDamage", g.shieldDamage, 15);
  same("GV-24 realHpLoss", g.realHpLoss, 15);
  same("GV-24 redirected flag", g.redirectedToGuardian, true);
}

/* ═══ 2. All 27 Calibration Rows (Lv -1..25*) & Global Invariants ══════════ */

const EXPECTED_PR = {
  "-1": 4, 0: 7, 1: 10, 2: 14, 3: 17, 4: 21, 5: 24, 6: 29, 7: 33, 8: 37, 9: 42, 10: 47,
  11: 53, 12: 59, 13: 65, 14: 72, 15: 79, 16: 87, 17: 96, 18: 104, 19: 114, 20: 124,
  21: 135, 22: 147, 23: 159, 24: 172, 25: 186,
};
const EXPECTED_CGP = {
  "-1": 1, 0: 1, 1: 1, 2: 0.655, 3: 0.5, 4: 0.387, 5: 0.306, 6: 0.245, 7: 0.204, 8: 0.173,
  9: 0.146, 10: 0.122, 11: 0.104, 12: 0.087, 13: 0.071, 14: 0.058, 15: 0.048, 16: 0.039,
  17: 0.0316, 18: 0.025, 19: 0.0194, 20: 0.0146, 21: 0.0117, 22: 0.0093, 23: 0.0074,
  24: 0.0059, 25: 0.0047,
};

const table = R.calibrationTable();
same("Calibration row count", table.length, 27);
for (const row of table) {
  same(`PR(Lv ${row.level})`, row.pr, EXPECTED_PR[row.level]);
  same(`C_gp(Lv ${row.level})`, row.cGp, EXPECTED_CGP[row.level]);
  if (row.level >= 2) {
    const rank = R.rankFromLevel(row.level);
    ok(`S_mob <= S_spell at Lv ${row.level}`, row.sMob <= R.sSpell(rank) + 1e-12, `sMob=${row.sMob}, sSpell(${rank})=${R.sSpell(rank)}`);
  }
}

// PC HP Benchmarks (§1.3)
same("Wizard Lv1", R.pcBaseMaxHp({ ancestryHp: 6, classHp: 6, conMod: 1, level: 1 }), 17);
same("Wizard Lv5", R.pcBaseMaxHp({ ancestryHp: 6, classHp: 6, conMod: 2, level: 5 }), 31);
same("Wizard Lv10", R.pcBaseMaxHp({ ancestryHp: 6, classHp: 6, conMod: 2, level: 10 }), 46);
same("Wizard Lv15", R.pcBaseMaxHp({ ancestryHp: 6, classHp: 6, conMod: 3, level: 15 }), 63);
same("Wizard Lv20", R.pcBaseMaxHp({ ancestryHp: 6, classHp: 6, conMod: 3, level: 20 }), 78);
same("Fighter Lv10", R.pcBaseMaxHp({ ancestryHp: 8, classHp: 10, conMod: 4, level: 10 }), 76);
same("Barbarian Lv20", R.pcBaseMaxHp({ ancestryHp: 8, classHp: 12, conMod: 5, level: 20 }), 150);

// Economy monotonicity across 1..1000 gp
{
  let prevP = -1;
  let prevC = -1;
  for (const gp of [0.1, 0.2, 1, 5, 10, 15, 16, 20, 50, 160, 1000, 70000]) {
    const p = R.convertItemPrice(gp, "permanent");
    const c = R.convertItemPrice(gp, "consumable");
    ok(`Perm monotonic at ${gp}`, p >= prevP, `${p} < ${prevP}`);
    ok(`Cons monotonic at ${gp}`, c >= prevC, `${c} < ${prevC}`);
    prevP = p;
    prevC = c;
  }
}

/* ═══ 3. Idempotent Actor Conversion & Revert ══════════════════════════════ */

{
  // Lv 1: HP/Damage/Resistances stay raw unchanged, while d20 stats strip level 1 once (S1)
  const gob = {
    type: "npc",
    system: {
      details: { level: { value: 1 } },
      attributes: { ac: { value: 16 }, hp: { max: 20, value: 20 }, resistances: [{ type: "fire", value: 2 }] },
      saves: { fortitude: { value: 7 }, reflex: { value: 8 }, will: { value: 5 } },
      perception: { mod: 6 },
    },
    items: [{ _id: "m1", type: "melee", system: { bonus: { value: 8 }, damageRolls: { a: { damage: "1d6+3" } } } }],
  };
  const plan1 = R.buildActorConversionPlan(gob);
  same("Lv1 HP/dmg unscaled", plan1.scaled, false);
  same("Lv1 AC stripped", plan1.actorUpdate["system.attributes.ac.value"], 15);
  same("Lv1 Strike bonus stripped", plan1.itemUpdates[0]["system.bonus.value"], 7);
  ok("Lv1 HP untouched", !("system.attributes.hp.max" in plan1.actorUpdate));
  ok("Lv1 Strike dmg untouched", !("system.damageRolls" in plan1.itemUpdates[0]));

  // Lv 10 NPC convert -> revert exact round trip (d20 strip + Lv2+ scaling + legacy flatten removal)
  const dragon = {
    type: "npc",
    system: {
      details: { level: { value: 10 } },
      customModifiers: { all: [{ slug: "flattened-level-proficiency", label: "Flattened Level Proficiency", modifier: -10 }] },
      attributes: {
        ac: { value: 30 },
        hp: { max: 175, value: 175 },
        resistances: [{ type: "fire", value: 10 }],
        weaknesses: [{ type: "cold", value: 10 }],
      },
      saves: { fortitude: { value: 21 }, reflex: { value: 19 }, will: { value: 18 } },
      perception: { mod: 20 },
    },
    items: [
      { _id: "claw", type: "melee", system: { bonus: { value: 23 }, damageRolls: { r0: { damage: "2d8+9" }, r1: { damage: "2d6" } } } },
      { _id: "breath", type: "action", system: { traits: { value: ["area"] }, description: { value: "DC 29 basic Reflex. Deals @Damage[11d6[fire]] in a 30-foot cone." } } },
    ],
  };
  const plan10 = R.buildActorConversionPlan(dragon);
  same("Lv10 AC stripped", plan10.actorUpdate["system.attributes.ac.value"], 20);
  same("Lv10 legacy flatten stripped", plan10.actorUpdate["system.customModifiers.all"].length, 0);
  same("Lv10 HP scaled", plan10.actorUpdate["system.attributes.hp.max"], 90);
  same("Lv10 Res scaled", plan10.actorUpdate["system.attributes.resistances"][0].value, 8);
  same("Lv10 Claw bonus stripped", plan10.itemUpdates[0]["system.bonus.value"], 13);
  same("Lv10 Claw dmg scaled", plan10.itemUpdates[0]["system.damageRolls"].r0.damage, "1d8+6");
  same("Lv10 Breath DC stripped & dmg scaled", plan10.itemUpdates[1]["system.description.value"], "DC 19 basic Reflex. Deals @Damage[6d6[fire]] in a 30-foot cone.");

  const rev = R.buildActorRevertPlan(plan10.rawBackup);
  same("Lv10 Revert AC", rev.actorUpdate["system.attributes.ac.value"], 30);
  same("Lv10 Revert HP", rev.actorUpdate["system.attributes.hp.max"], 175);
  same("Lv10 Revert Res", rev.actorUpdate["system.attributes.resistances"][0].value, 10);
  same("Lv10 Revert Claw", rev.itemUpdates[0]["system.damageRolls"].r0.damage, "2d8+9");
  same("Lv10 Revert Breath", rev.itemUpdates[1]["system.description.value"], "DC 29 basic Reflex. Deals @Damage[11d6[fire]] in a 30-foot cone.");

  // S11: Hazard Hardness at PF2e's actual `system.attributes.hardness` path (GV-12)
  const hazard = {
    type: "hazard",
    system: {
      details: { level: { value: 10 }, disable: "DC 28 Thievery" },
      attributes: { ac: { value: 30 }, hardness: 18, hp: { max: 74, value: 74 } },
    },
    items: [],
  };
  const hPlan = R.buildActorConversionPlan(hazard);
  same("S11 Hazard HP", hPlan.actorUpdate["system.attributes.hp.max"], 59);
  same("S11 Hazard actual hardness path", hPlan.actorUpdate["system.attributes.hardness"], 14);
  same("S11 Hazard Disable DC stripped", hPlan.actorUpdate["system.details.disable"], "DC 18 Thievery");
  const hRev = R.buildActorRevertPlan(hPlan.rawBackup);
  same("S11 Hazard revert hardness", hRev.actorUpdate["system.attributes.hardness"], 18);

  // The backup as Foundry hands it back: a flag is stored expanded, so the
  // dotted d20 keys come back nested under one "system" object.
  const expand = (o) => { const out = {}; for (const [k, v] of Object.entries(o)) { const parts = k.split("."); let c = out; parts.slice(0, -1).forEach((p) => { c = c[p] ??= {}; }); c[parts.at(-1)] = v; } return out; };
  const stored = { ...plan10.rawBackup, d20: expand(plan10.rawBackup.d20) };
  const revStored = R.buildActorRevertPlan(stored);
  ok("revert from a stored backup has no nested system key", !("system" in revStored.actorUpdate));
  same("revert from a stored backup restores HP", revStored.actorUpdate["system.attributes.hp.max"], 175);
  same("revert from a stored backup restores AC", revStored.actorUpdate["system.attributes.ac.value"], 30);
  const rebuiltStored = Actors.reconstructRawFromBackup(
    { ...dragon, system: { ...dragon.system, attributes: { ...dragon.system.attributes, hp: { max: 90, value: 90 } } } }, stored);
  same("a forced re-convert from a stored backup keeps the rest of the system", [rebuiltStored.system.attributes.hp.max, rebuiltStored.system.perception.mod, rebuiltStored.system.attributes.ac.value].join(), "175,20,30");

  // S12: Reconstruct raw from backup prevents forced re-convert double-scaling
  const rebuilt = Actors.reconstructRawFromBackup(
    { ...dragon, system: { ...dragon.system, attributes: { ...dragon.system.attributes, hp: { max: 90, value: 90 } } } },
    plan10.rawBackup,
  );
  const rePlan = R.buildActorConversionPlan(rebuilt);
  same("S12 Forced re-convert keeps HP 90 (never double-scales)", rePlan.actorUpdate["system.attributes.hp.max"], 90);

  // A creature converted before the plan wrote its printed Regeneration: a forced re-convert backs
  // the printed text up beside the old backup, so revert restores it and a second re-convert
  // converts the printed number again, never the converted one.
  const troll = { ...dragon, system: { ...dragon.system, attributes: { ...dragon.system.attributes, hp: { ...dragon.system.attributes.hp, details: "regeneration 20 (deactivated by acid or fire)" } } } };
  const oldBackup = { ...stored, d20: expand(Object.fromEntries(Object.entries(plan10.rawBackup.d20).filter(([p]) => p !== "system.attributes.hp.details"))) };
  const firstPlan = R.buildActorConversionPlan(Actors.reconstructRawFromBackup(troll, oldBackup));
  const merged = Actors.withNewBackups(oldBackup, firstPlan.rawBackup);
  same("re-convert backs up the printed Regeneration it now writes", merged.d20["system.attributes.hp.details"], "regeneration 20 (deactivated by acid or fire)");
  ok("re-convert keeps the old backup's own entries", merged.d20.system?.attributes?.ac?.value === 30 || merged.d20["system.attributes.ac.value"] === 30);
  same("an old backup that already has the path is kept as it is", Actors.withNewBackups(merged, firstPlan.rawBackup), merged);
  const convertedTroll = { ...troll, system: { ...troll.system, attributes: { ...troll.system.attributes, hp: { ...troll.system.attributes.hp, details: firstPlan.actorUpdate["system.attributes.hp.details"] } } } };
  const secondPlan = R.buildActorConversionPlan(Actors.reconstructRawFromBackup(convertedTroll, merged));
  same("a second re-convert converts the printed Regeneration again (no compounding)", secondPlan.actorUpdate["system.attributes.hp.details"], firstPlan.actorUpdate["system.attributes.hp.details"]);
  same("revert restores the printed Regeneration", R.buildActorRevertPlan(merged).actorUpdate["system.attributes.hp.details"], "regeneration 20 (deactivated by acid or fire)");
}

/* ═══ 4. Summoner/Eidolon AoE Tie-Break, Rest, Chase, Troops, Undo ═════════ */

// Summoner AoE: highest damage wins; exact tie picks qualifiesSevereBlow; tiebreak on degree
{
  const a = R.resolveSummonerAoE([
    { recipientId: "summoner", damage: 20, degree: "failure", qualifiesSevereBlow: false },
    { recipientId: "eidolon", damage: 28, degree: "criticalFailure", qualifiesSevereBlow: true },
  ]);
  same("Summoner AoE higher dmg", a.recipientId, "eidolon");

  const b = R.resolveSummonerAoE([
    { recipientId: "summoner", damage: 24, degree: "failure", qualifiesSevereBlow: false },
    { recipientId: "eidolon", damage: 24, degree: "criticalFailure", qualifiesSevereBlow: true },
  ]);
  same("Summoner AoE tie prefers severeBlow", b.recipientId, "eidolon");

  const c = R.resolveSummonerAoE([
    { recipientId: "eidolon", damage: 24, degree: "criticalFailure", qualifiesSevereBlow: true },
    { recipientId: "summoner", damage: 24, degree: "failure", qualifiesSevereBlow: false },
  ]);
  same("Summoner AoE reversed order invariant", c.recipientId, "eidolon");
}

// Canonical 4-Step Overnight Rest
{
  const camp = R.resolveOvernightRest({
    site: "camp",
    baseMaxHp: 76,
    currentHp: 20,
    trauma: 2,
    traumaDoomed: 1,
    normalDoomed: 1,
    drained: 2,
    level: 10,
    campSurgeryDegree: "success",
    expendedSlotsByRank: { 1: 3, 2: 1 },
    staffMaxCharges: 5,
  });
  same("Camp Step 1 Drained -1", camp.newDrained, 1);
  same("Camp Step 1 Normal Doomed -1", camp.newNormalDoomed, 0);
  same("Camp Step 2 Surgery -1 Trauma", camp.newTrauma, 1);
  same("Camp Step 2 TD preserved", camp.newTraumaDoomed, 1);
  // Step 3: DrainedMax = 76 - 1*4 = 72; Ceiling = floor(72 * 9 / 10) = 64
  same("Camp Step 3 Ceiling", camp.ceiling, 64);
  // Step 4: 20 + 38 = 58 <= 64
  same("Camp Step 4 HP", camp.newHp, 58);
  same("Camp Step 4 Slots R1", camp.recoveredSlotsByRank[1], 2);
  same("Camp Step 4 Slots R2", camp.recoveredSlotsByRank[2], 1);
  same("Camp Step 4 Staff", camp.staffChargesRecovered, 3);
  same("Camp Wands stay spent", camp.wandsAndDailyItemsReset, false);

  const haven = R.resolveOvernightRest({
    site: "haven",
    baseMaxHp: 76,
    currentHp: 10,
    trauma: 4,
    traumaDoomed: 2,
    normalDoomed: 1,
    drained: 1,
    level: 10,
  });
  same("Haven clears Trauma", haven.newTrauma, 0);
  same("Haven clears TD", haven.newTraumaDoomed, 0);
  same("Haven full HP", haven.newHp, 76);
  same("Haven resets wands", haven.wandsAndDailyItemsReset, true);
}

// Chase Retreat states
same("Chase inProgress", R.evaluateChaseState({ round: 1, totalPcs: 4, cumulativeSuccesses: 2, downedUncarried: 0, unactedConscious: 2 }).status, "inProgress");
same("Chase escaped", R.evaluateChaseState({ round: 2, totalPcs: 4, cumulativeSuccesses: 4, downedUncarried: 0, unactedConscious: 1 }).status, "escaped");
same("Chase needsCarryNow", R.evaluateChaseState({ round: 2, totalPcs: 4, cumulativeSuccesses: 4, downedUncarried: 1, unactedConscious: 1 }).status, "needsCarryNow");
same("Chase forfeitOrLeave", R.evaluateChaseState({ round: 2, totalPcs: 4, cumulativeSuccesses: 4, downedUncarried: 1, unactedConscious: 0 }).status, "forfeitOrLeave");
same("Chase round3Terminal", R.evaluateChaseState({ round: 3, totalPcs: 4, cumulativeSuccesses: 5, downedUncarried: 1, unactedConscious: 0 }).status, "round3Terminal");
same("Chase round3Shortfall", R.evaluateChaseState({ round: 3, totalPcs: 4, cumulativeSuccesses: 3, downedUncarried: 0, unactedConscious: 0 }).status, "round3Shortfall");

// Ad-Hoc Troops Composer (4x Lv 5 Guards: 53 HP, 24 PR, 8.8 dmg)
{
  const tr = R.composeTroop({ indivHp: 53, indivPr: 24, indivAvgDmg: 8.8, count: 4, primaryFace: 6 });
  same("Troop Small size", tr.size, "small");
  same("Troop Small segments", tr.segments, 2);
  same("Troop Small HP", tr.hp, 106);
  same("Troop Small PR", tr.pr, 48);
  same("Troop Small threshold", tr.thresholds.join(","), "53");
  same("Troop Small Volley", tr.volleyFullFormula, "2d6+5");
  same("Troop Small Reduced Volley", tr.volleyReduced1Formula, "1d6+5");
}

// Breakable Parts (30% Boss HP)
{
  const wing = R.buildBossPart("mobility", 120, 14);
  same("Dragon Wings 30% threshold", wing.threshold, 36);
  const carapace = R.buildBossPart("carapace", 120, 14);
  same("Carapace Res Drop 2*Half-LvT(14)", carapace.carapaceResDrop, 6);
}

// Deterministic v1 Snapshot Undo (50-cap, external drift, downstream notice)
{
  let log = [];
  for (let i = 1; i <= 55; i++) {
    log = R.appendEventLog(log, {
      eventId: `ev-${i}`,
      label: `Hit #${i}`,
      snapshots: [{ documentUuid: "Actor.pc1", stateRev: i - 1, postStateRev: i, snapshot: { hp: 50 - i } }],
    });
  }
  same("Event log 50-cap", log.length, 50);
  same("Event log oldest kept", log[0].eventId, "ev-6");

  const clean = R.planSnapshotUndo({ eventId: "ev-55", eventLog: log, liveRevs: { "Actor.pc1": 55 } });
  same("Undo clean ok", clean.ok, true);
  same("Undo clean no drift", clean.needsForceConfirm, false);
  same("Undo clean no downstream", clean.downstreamEvents.length, 0);

  const drifted = R.planSnapshotUndo({ eventId: "ev-55", eventLog: log, liveRevs: { "Actor.pc1": 99 } });
  same("Undo external drift flagged", drifted.needsForceConfirm, true);

  const mid = R.planSnapshotUndo({ eventId: "ev-53", eventLog: log, liveRevs: { "Actor.pc1": 55 } });
  same("Undo mid detects 2 downstream events", mid.downstreamEvents.length, 2);
  same("Undo mid no external drift", mid.needsForceConfirm, false);
}

/* ═══ 5. Check.roll Wrapper & PF2e 8.7.0-Shaped Live Integration Fixtures ══ */

{
  // Enable Damage & Prepare hooks active flag for live integration fixtures
  const prevHooks = globalThis.Hooks;
  globalThis.Hooks = { on() {} };
  Actors.installPrepare({ active: () => true });
  Damage.installDamage({ active: () => true });
  globalThis.Hooks = prevHooks;
  globalThis.ChatMessage = { implementation: { create: async () => ({ id: "m1" }) } };

  // Helper: PF2e 8.7.0-shaped DamageRoll with strict pool parser + unevaluated `.clone()` trap!
  class MockDamageRoll {
    constructor(formula, data = {}, options = {}, extra = null) {
      this.formula = formula;
      this.data = data;
      this.options = options;
      if (extra) {
        this._evaluated = extra.evaluated ?? true;
        this._total = this._evaluated ? extra.total : undefined;
        this.instances = extra.instances ?? [];
        this.kinds = extra.kinds ?? new Set(["damage"]);
      } else {
        // Strict PF2e 8.7.0 formula semantics:
        // - Multiple typed instances MUST use comma-separated pool `{a[t1],b[t2]}` (NOT `a[t1] + b[t2]`)!
        // - Healing roll MUST include `healing` flavor inside `[...]` to set `kinds = Set(["healing"])`!
        this._evaluated = false;
        this._total = undefined;
        const s = String(formula ?? "").trim();
        const isPool = s.startsWith("{") && s.endsWith("}");
        const rawParts = isPool ? s.slice(1, -1).split(/,(?![^[]*\])/) : [s];
        this.instances = rawParts.map((part) => {
          const p = part.trim();
          // Reject `+`-joined multi-typed instances just like PF2e's parser (becomes 1 untyped non-persistent instance!)
          const bracketCount = (p.match(/\[[^\]]+\]/g) ?? []).length;
          if (bracketCount > 1) return { formula: p, type: "untyped", persistent: false, healing: false, damage: true };
          const m = /^\s*(?:\(([^)]+)\)|([^[\]]+?))\s*(?:\[([^\]]+)\])?\s*$/.exec(p);
          const tags = (m?.[3] ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
          const healing = tags.includes("healing");
          const damage = tags.includes("damage");
          const persistent = tags.includes("persistent");
          const type = tags.find((tg) => !["persistent", "splash", "healing", "damage"].includes(tg)) ?? "untyped";
          // Mirror PF2e 8.7.0 `DamageInstance` constructor (pf2e.mjs:1420-1424)
          const eligibleHeal = !persistent && ["vitality", "void", "untyped"].includes(type) && healing;
          const kinds = eligibleHeal
            ? damage
              ? new Set(["damage", "healing"])
              : new Set(["healing"])
            : new Set(["damage"]);
          return { formula: (m?.[1] ?? m?.[2] ?? p).trim(), type, persistent, healing: kinds.has("healing"), damage: kinds.has("damage"), kinds };
        });
        this.kinds = new Set(this.instances.flatMap((i) => [...(i.kinds ?? ["damage"])]));
      }
    }
    get total() { return this._total; }
    set total(v) { this._total = v; }
    clone() {
      // Mirrors Foundry v14 Roll.prototype.clone(): returns an UNEVALUATED roll!
      return new MockDamageRoll(this.formula, this.data, this.options, {
        evaluated: false,
        instances: this.instances.map((i) => ({ ...i, _evaluated: false, total: undefined })),
        kinds: this.kinds,
      });
    }
    toJSON() {
      return {
        formula: this.formula,
        data: this.data,
        options: this.options,
        evaluated: this._evaluated,
        total: this._total,
        kinds: [...this.kinds],
        instances: this.instances.map((i) => ({ ...i, terms: i.terms ? [...i.terms] : [] })),
      };
    }
    static fromData(d) {
      return new MockDamageRoll(d.formula, d.data, d.options, {
        total: d.total,
        evaluated: !!d.evaluated,
        instances: (d.instances ?? []).map((i) => ({ ...i, _evaluated: !!i.evaluated })),
        kinds: new Set(d.kinds ?? ["damage"]),
      });
    }
  }

  // Strict PF2e 8.7.0 native IWR pipeline: `all-damage` requires `"damage"` option, calls `r.test()` & `r.getDoubledValue()`!
  const makePf2eResistance = (type, value, { exceptions = [], doubleVs = [] } = {}) => ({
    type,
    value,
    exceptions,
    doubleVs,
    test(opts = new Set()) {
      const s = opts instanceof Set ? opts : new Set(opts);
      const t = String(type).toLowerCase();
      if (t === "all-damage") return s.has("damage");
      if (t === "energy") return s.has("damage:category:energy");
      if (t === "physical") return s.has("damage:category:physical");
      return s.has(`damage:type:${t}`);
    },
    getDoubledValue(opts = new Set()) {
      const s = opts instanceof Set ? opts : new Set(opts);
      const doubled = doubleVs.some((d) => s.has(d) || s.has(`damage:type:${d}`) || s.has(`damage:material:${d}`));
      return doubled ? value * 2 : value;
    },
  });

  function mockPf2eApplyIWR(actor, roll, extraRollOptions = new Set()) {
    if (!roll._evaluated) throw new Error("PF2e IWR received an unevaluated DamageRoll!");
    let totalNet = 0;
    const ENERGY = new Set(["acid", "cold", "electricity", "fire", "force", "sonic", "vitality", "void"]);
    const PHYSICAL = new Set(["bludgeoning", "piercing", "slashing", "bleed"]);
    for (const inst of roll.instances) {
      const type = String(inst.type ?? "untyped").toLowerCase();
      const opts = new Set(extraRollOptions);
      opts.add("damage");
      opts.add(`damage:type:${type}`);
      if (ENERGY.has(type)) opts.add("damage:category:energy");
      if (PHYSICAL.has(type)) opts.add("damage:category:physical");
      for (const m of inst.materials ?? []) opts.add(`damage:material:${String(m).toLowerCase()}`);

      let bestRes = 0;
      for (const r of actor.system?.attributes?.resistances ?? []) {
        if (typeof r.test !== "function") throw new TypeError("r.test is not a function");
        if (typeof r.getDoubledValue !== "function") throw new TypeError("r.getDoubledValue is not a function");
        if (!r.test(opts)) continue;
        const ex = (r.exceptions ?? []).map((s) => s.toLowerCase());
        const mats = [...(inst.materials ?? [])].map((s) => s.toLowerCase());
        if (!ex.some((e) => mats.includes(e) || e === type)) {
          bestRes = Math.max(bestRes, r.getDoubledValue(opts));
        }
      }
      totalNet += Math.max(0, inst.total - bestRes);
    }
    return totalNet;
  }

  // ── S1: Legacy `pf2e-flatten` cleanup runs on ready even when PWL is ALREADY configured ──
  {
    const legacyPc = {
      id: "pc-legacy",
      name: "Upgraded PC",
      type: "character",
      system: {
        customModifiers: {
          all: [
            { slug: R.LEGACY_FLATTEN_SLUG, label: R.LEGACY_FLATTEN_LABEL, modifier: -5, type: "untyped" },
            { slug: "keep-me", label: "Bless", modifier: 1, type: "status" },
          ],
        },
      },
      async update(patch) {
        if (patch["system.customModifiers.all"]) this.system.customModifiers.all = patch["system.customModifiers.all"];
      },
    };
    globalThis.game.actors.contents = [legacyPc];
    same("S1 detects legacy flatten actor even when PWL is already ok", Setup.setupModel().legacyFlattenCount, 1);
    await Setup.promptSetup();
    same("S1 promptSetup cleans legacy flatten modifier automatically", legacyPc.system.customModifiers.all.length, 1);
    same("S1 preserves non-flatten custom modifiers", legacyPc.system.customModifiers.all[0].slug, "keep-me");
    globalThis.game.actors.contents = [];
  }

  // ── S5: Scoped Assurance accounts for PF2e's retained proficiency (+6 Master) & unselected dialog entries ──
  const subLadder = { slug: "assurance", selected: false, value: 10 };
  const ctxLadder = {
    type: "skill-check",
    options: new Set(["proficiency:master", "action:treat-wounds"]),
    substitutions: [subLadder],
    dc: { value: 30 },
  };
  Checks.checkRollHandler(() => {}, { slug: "medicine" }, ctxLadder);
  same("S5 World Ladder Assurance dieValue (14 + 6 = 20)", subLadder.value, 14);
  same("S5 World Ladder Assurance final total", ctxLadder.twAssurance.value, 20);
  same("S5 Treat Wounds DC 30 -> 22", ctxLadder.dc.value, 22);

  const subFoe = { slug: "assurance", selected: false, value: 10 };
  const ctxFoe = {
    type: "skill-check",
    options: new Set(["proficiency:master", "action:trip"]),
    substitutions: [subFoe],
    target: { actor: { _source: { system: { details: { level: { value: 10 } } } } } },
    dc: { value: 19, slug: "reflex" },
  };
  Checks.checkRollHandler(() => {}, { slug: "athletics" }, ctxFoe);
  same("S5 Non-Ladder Assurance dieValue (10 + 6 = 16)", subFoe.value, 10);
  same("S5 Non-Ladder Assurance final total", ctxFoe.twAssurance.value, 16);

  // Tier-Gated Incapacitation: R3 Paralyze (Lv 6, T2) vs Lv 10 (T2, gap +4 >= +3)
  const nativeIncap = { adjustments: { all: { label: "PF2E.TraitIncapacitation", amount: 1 } } };
  const ctxIncap = {
    type: "saving-throw",
    options: new Set(["item:trait:incapacitation"]),
    actor: { _source: { system: { details: { level: { value: 10 } } } }, flags: {} },
    item: { type: "spell", rank: 3 },
    dosAdjustments: [nativeIncap],
  };
  Checks.checkRollHandler(() => {}, { slug: "will" }, ctxIncap);
  ok("Check wrapper removes native incap", !ctxIncap.dosAdjustments.includes(nativeIncap));
  same("Check wrapper triggers Trueworld incap", ctxIncap.twIncapacitation.triggers, true);
  same("Check wrapper adds Trueworld dosAdjustment", ctxIncap.dosAdjustments.length, 1);

  // ── S2: Pre-Transform Medium Buffer on evaluated MockDamageRoll, native `2*10 + 6` unmarked rider, `energy` & doubled Res ──
  const fighter = {
    system: {
      attributes: {
        resistances: [
          makePf2eResistance("slashing", 2),
          makePf2eResistance("energy", 4, { doubleVs: ["fire"] }), // Energy Res 4, doubled to 8 vs fire!
        ],
      },
    },
  };
  const critRoll = new MockDamageRoll("2*(1d8+6)[slashing]", {}, {}, {
    total: 28,
    instances: [{ total: 28, type: "slashing", persistent: false, materials: [] }],
  });
  const buf = Damage.applyPreTransformMediumBuffer({ damage: critRoll, actor: fighter, isCrit: true, mediumCritBuffer: 8 });
  same("S2 GV-19 returned roll is evaluated (did NOT use unevaluated Roll.clone())", buf.damage._evaluated, true);
  same("S2 GV-19 typed DamageRoll preserved", buf.damage.instances[0].type, "slashing");
  const afterPf2eIwr = mockPf2eApplyIWR(fighter, buf.damage);
  same("S2 GV-19 PF2e native IWR output entering Shield Block is 18", afterPf2eIwr, 18);
  same("S2 GV-19 Shield Block (Hard 7) -> Fighter real HP loss 11", Math.max(0, afterPf2eIwr - 7), 11);

  // S2b: Native PF2e unmarked crit-only rider `2 * 10 + 6` (normal = 10, NOT 13!) + `energy` doubled-vs-fire Res (8)!
  const nativeCritRiderRoll = new MockDamageRoll("{2*10+6[slashing],2*6[fire]}", {}, {}, {
    total: 38,
    instances: [
      {
        total: 26,
        type: "slashing",
        persistent: false,
        materials: [],
        head: {
          operator: "+",
          operands: [
            { operator: "*", operands: [{ total: 2 }, { total: 10 }] },
            { total: 6 }, // UNMARKED PF2e crit-only rider (Deadly/Fatal -> 0 on normal hit, NOT floor(6/2)=3!)
          ],
        },
      },
      { total: 12, type: "fire", persistent: false, materials: [] }, // normal = 6; Energy Res doubled vs fire = 8 -> postResNormal 0, postResCrit 4
    ],
  });
  // Slashing: postResCrit = 26-2 = 24, postResNormal = 10-2 = 8. Fire: postResCrit = 12-8 = 4, postResNormal = max(0, 6-8) = 0.
  // Total postResCrit = 28, postResNormal = 8 -> Buffer 12 absorbs full 12 -> postBuffer = 16!
  same("S2b native unmarked `2*10 + 6` normal hit is 10 (not 13)", Damage.estimateNormalInstanceTotal(nativeCritRiderRoll.instances[0]), 10);
  const bufMulti = Damage.applyPreTransformMediumBuffer({ damage: nativeCritRiderRoll, actor: fighter, isCrit: true, mediumCritBuffer: 12 });
  same("S2b Energy+Doubled+Unmarked-Rider normal floor exact (8 + 0 = 8)", bufMulti.postResNormal, 8);
  same("S2b Energy+Doubled+Unmarked-Rider buffer absorbs full 12", bufMulti.bufferAbsorbed, 12);
  same("S2b PF2e native IWR total (calls test + getDoubledValue)", mockPf2eApplyIWR(fighter, bufMulti.damage), 16);

  // S2c: PF2e `all-damage` resistance requires `"damage"` option & undoubled `4[splash]` stays in normal hit (`2*10 + 4[splash]` -> 14!)
  const allDmgPc = { system: { attributes: { resistances: [makePf2eResistance("all-damage", 5)] } } };
  same("S2c PF2e all-damage resistance receives `damage` option -> 5", Damage.resistanceForInstance(allDmgPc, { type: "acid" }), 5);
  const splashCritInst = {
    total: 24,
    type: "acid",
    persistent: false,
    head: {
      formula: "2 * 10 + 4[splash]", // Mirrors PF2e parent ArithmeticExpression containing child `[splash]`!
      operator: "+",
      operands: [
        { formula: "2 * 10", operator: "*", operands: [{ total: 2 }, { total: 10 }] },
        { formula: "4[splash]", total: 4, options: { flavor: "splash" } }, // Undoubled splash -> MUST stay 4 on normal hit!
      ],
    },
  };
  same("S2c PF2e `(2*10 + 4[splash])` with parent formula returns normal hit 14 (not 24 or 10!)", Damage.estimateNormalInstanceTotal(splashCritInst), 14);

  // ── S3 + S13: Heavy Armor PF2e-compatible Resistance (`.test()` + `.getDoubledValue()`, rejects Fire!) + Guardian redirect ──
  const guardian = {
    uuid: "Actor.guard1",
    name: "Iron Guard",
    type: "character",
    level: 10,
    token: { id: "tok-guard" },
    _source: { system: { details: { level: { value: 10 } }, attributes: { hp: { value: 80 } } } },
    wornArmor: { system: { category: "heavy", runes: { potency: 2 } } },
    system: { attributes: { resistances: [], hp: { value: 80, max: 80 } } },
    synthetics: { modifiers: {} },
    flags: { [SUITE]: { tw: { trauma: { trauma: 3, traumaDoomed: 0 } } } },
    items: [],
    getCondition: () => null,
    hasCondition: () => false,
    getRollOptions: () => ["self:actor:guardian"],
    receivedArgs: null,
    async applyDamage(a) { this.receivedArgs = a; return this; },
  };
  Actors.injectPcSynthetics(guardian);
  Actors.applyPcPreparation(guardian);
  const slashRoll24 = new MockDamageRoll("24[slashing]", {}, {}, { total: 24, instances: [{ total: 24, type: "slashing", materials: [] }] });
  const fireRoll24 = new MockDamageRoll("24[fire]", {}, {}, { total: 24, instances: [{ total: 24, type: "fire", materials: [] }] });
  same("S3 Heavy Armor +2 works in PF2e native IWR (test + getDoubledValue) -> 24-2=22", mockPf2eApplyIWR(guardian, slashRoll24), 22);
  same("S3 Heavy Armor does NOT resist fire (test rejects non-S/P!)", mockPf2eApplyIWR(guardian, fireRoll24), 24);
  same("S3 Heavy Armor bypassed by Fatal in r.test()", mockPf2eApplyIWR(guardian, slashRoll24, new Set(["item:trait:fatal-d12"])), 24);
  same("S3 Heavy Armor bypassed by Adamantine in r.test()", mockPf2eApplyIWR(guardian, slashRoll24, new Set(["item:material:adamantine"])), 24);
  ok("S13 Trauma 3 installs synthetic AC modifier", (guardian.synthetics.modifiers.ac ?? []).length === 1);
  ok("S13 Trauma 3 installs synthetic Save modifier", (guardian.synthetics.modifiers["saving-throw"] ?? []).length === 1);

  // S3b: Guardian redirect passes Guardian's own token & stripped rollOptions (never Wizard's!)
  const wizard = {
    uuid: "Actor.wiz1",
    name: "Wizard",
    type: "character",
    token: { id: "tok-wiz" },
    _source: { system: { details: { level: { value: 10 } }, attributes: { hp: { value: 46 } } } },
    system: { attributes: { hp: { value: 46, max: 46 }, resistances: [] } },
    flags: {},
    items: [],
    getCondition: () => null,
    hasCondition: () => false,
  };
  let wizardWrappedCalled = false;
  await Damage.applyDamageWrapper.call(wizard, async () => { wizardWrappedCalled = true; }, {
    damage: slashRoll24,
    token: wizard.token,
    rollOptions: new Set(["self:actor:wizard", "target:id:wiz1", "item:trait:slashing"]),
    guardianActor: guardian,
  });
  same("S3b Guardian full intercept skips Wizard mitigation", wizardWrappedCalled, false);
  same("S3b Guardian receives Guardian's own token", guardian.receivedArgs?.token?.id, "tok-guard");
  ok("S3b Guardian rollOptions strip Wizard self/target options", !guardian.receivedArgs.rollOptions.has("self:actor:wizard") && !guardian.receivedArgs.rollOptions.has("target:id:wiz1") && guardian.receivedArgs.rollOptions.has("self:actor:guardian"));

  // ── S4: Sequential Summoner/Eidolon AoE (mirrors PF2e `for (const token of tokens) await applyDamage`) ──
  {
    let summHp = 60;
    let summFlags = { [SUITE]: { tw: { trauma: { trauma: 0, traumaDoomed: 0 }, state: { stateRev: 0 }, eventLog: [] } } };
    const summoner = {
      id: "sum1",
      uuid: "Actor.sum1",
      name: "Summoner",
      type: "character",
      level: 10,
      token: { id: "tok-sum" },
      _source: { system: { details: { level: { value: 10 } }, attributes: { hp: { value: 60, temp: 0 } } } },
      system: {
        attributes: {
          ancestryhp: 8,
          classhp: 10,
          hp: { value: 60, max: 60, temp: 0 },
          resistances: [makePf2eResistance("fire", 10)],
        },
        abilities: { con: { mod: 2 } },
      },
      flags: summFlags,
      items: [],
      getCondition: () => null,
      hasCondition: () => false,
      async update(patch) {
        if (patch["system.attributes.hp.value"] !== undefined) {
          summHp = patch["system.attributes.hp.value"];
          this._source.system.attributes.hp.value = summHp;
          this.system.attributes.hp.value = summHp;
        }
        if (patch[`flags.${SUITE}.tw.trauma`]) summFlags[SUITE].tw.trauma = patch[`flags.${SUITE}.tw.trauma`];
        if (patch[`flags.${SUITE}.tw.state`]) summFlags[SUITE].tw.state = patch[`flags.${SUITE}.tw.state`];
        if (patch[`flags.${SUITE}.tw.eventLog`]) summFlags[SUITE].tw.eventLog = patch[`flags.${SUITE}.tw.eventLog`];
      },
      async applyDamage(a) {
        return Damage.applyDamageWrapper.call(this, async (na) => {
          const dmg = na.skipIWR ? Number(na.damage) : mockPf2eApplyIWR(this, na.damage);
          const next = Math.max(0, summHp - dmg);
          await this.update({ "system.attributes.hp.value": next });
          return this;
        }, a);
      },
    };
    const eidolon = {
      id: "eid1",
      uuid: "Actor.eid1",
      name: "Eidolon",
      type: "eidolon",
      token: { id: "tok-eid" },
      system: {
        master: { id: "sum1" },
        traits: { value: ["eidolon"] },
        attributes: { resistances: [] }, // NO fire resistance!
      },
      flags: {},
      async applyDamage(a) {
        return Damage.applyDamageWrapper.call(this, async () => this, a);
      },
    };
    const prevFromUuidSync = globalThis.fromUuidSync;
    const prevFromUuid = globalThis.fromUuid;
    globalThis.fromUuidSync = (u) => (u === "Actor.sum1" ? summoner : u === "Actor.eid1" ? eidolon : null);
    globalThis.fromUuid = async (u) => globalThis.fromUuidSync(u);
    globalThis.game.actors.contents = [summoner, eidolon];

    const aoeFire25 = new MockDamageRoll("25[fire]", {}, {}, { total: 25, instances: [{ total: 25, type: "fire", materials: [] }] });
    // Contextual clone of Summoner (mirrors PF2e `actor.getContextualClone()` — different object identity, same uuid/id!)
    const summonerClone = { ...summoner };
    same("S4 hasLinkedEidolon recognizes PF2e contextual actor clone", Actors.hasLinkedEidolon(summonerClone), true);

    // Distinct unlinked tokens sharing a base actor id MUST NOT be treated as the same actor!
    same(
      "S4 sameActor respects distinct UUIDs even when base actor id matches",
      Actors.sameActor({ id: "base1", type: "npc", uuid: "Scene.s1.Token.t1.Actor.base1" }, { id: "base1", type: "npc", uuid: "Scene.s1.Token.t2.Actor.base1" }),
      false,
    );

    // Interleaved click on another card deals 7 damage between Body 1 (15) and Body 2 (25 winner):
    // Rollback restores ONLY Body 1's 15 delta (preserving the 7 intervening damage -> 60 - 7 - 25 = 28 HP, NOT 35!)
    const prevMessagesS4 = globalThis.game.messages;
    globalThis.game.messages = { get: (id) => (id === "chat-aoe-1" || id === "chat-interleaved" ? { id, flags: {} } : null) };
    Damage.noteClick({ target: { closest: () => ({ dataset: { messageId: "chat-aoe-1" } }) } });
    await summonerClone.applyDamage({ damage: aoeFire25, outcome: "failure" });
    same("S4 after body 1 (Summoner contextual clone) HP is 45", summHp, 45);
    // Interleaved separate card deals 7 slashing damage before Body 2 runs!
    const separate7 = new MockDamageRoll("7[slashing]", {}, {}, { total: 7, instances: [{ total: 7, type: "slashing", materials: [] }] });
    Damage.noteClick({ target: { closest: () => ({ dataset: { messageId: "chat-interleaved" } }) } });
    await summonerClone.applyDamage({ damage: separate7, outcome: "success" });
    same("S4 after intervening 7-dmg hit HP is 38", summHp, 38);
    await eidolon.applyDamage({ damage: aoeFire25, outcome: "failure" });
    same("S4 interleaved AoE rollback preserves intervening 7 dmg -> 60-7-25 = 28 HP (not 35!)", summHp, 28);

    // Separate clicks on the SAME card targeting Summoner first (15), THEN a NEW click on Eidolon (25) with SAME roll object -> 20 HP (not merged!)
    summHp = 60;
    summoner._source.system.attributes.hp.value = 60;
    summoner.system.attributes.hp.value = 60;
    summFlags[SUITE].tw.eventLog = [];
    const sharedCardRoll = new MockDamageRoll("25[fire]", {}, {}, { total: 25, instances: [{ total: 25, type: "fire", materials: [] }] });
    Damage.noteClick({ target: { closest: () => ({ dataset: { messageId: "chat-aoe-1" } }) } });
    await summonerClone.applyDamage({ damage: sharedCardRoll, outcome: "failure" });
    same("S4 separate same-card click 1 (Summoner) -> 45 HP", summHp, 45);
    Damage.noteClick({ target: { closest: () => ({ dataset: { messageId: "chat-aoe-1" } }) } });
    await eidolon.applyDamage({ damage: sharedCardRoll, outcome: "failure" });
    same("S4 separate same-card click 2 (Eidolon, same roll object) NOT merged -> 45-25 = 20 HP", summHp, 20);
    globalThis.game.messages = prevMessagesS4;

    // Reverse case: Eidolon hit first (25), THEN Summoner clone hit (15) -> Summoner is a no-op!
    summHp = 60;
    summoner._source.system.attributes.hp.value = 60;
    summoner.system.attributes.hp.value = 60;
    summFlags[SUITE].tw.eventLog = [];
    await eidolon.applyDamage({ damage: aoeFire25, aoeBatchKey: "aoe-msg-2", outcome: "failure" });
    await summonerClone.applyDamage({ damage: aoeFire25, aoeBatchKey: "aoe-msg-2", outcome: "failure" });
    same("S4 reverse sequential AoE: Summoner loser is no-op -> 35 HP", summHp, 35);
    same("S4 reverse sequential AoE: single event logged", summFlags[SUITE].tw.eventLog.length, 1);

    globalThis.fromUuidSync = prevFromUuidSync;
    globalThis.fromUuid = prevFromUuid;
    globalThis.game.actors.contents = [];
  }

  // ── S10: Live PF2e 8.7.0 `SpellPF2e#getDamage` (`result.template.damage.roll`, pool syntax & healing flavor!) ──
  const healRoll = new MockDamageRoll("(3d8+24)[vitality,healing]", {}, {}, {
    instances: [{ formula: "3d8+24", type: "vitality", persistent: false, healing: true }],
    kinds: new Set(["healing"]),
  });
  const healRes = Checks.transformSpellDamageResult(
    { slug: "heal", rank: 3, actor: { type: "character" }, system: { time: { value: "2" } } },
    { template: { damage: { roll: healRoll, breakdown: ["3d8+24"] } }, context: { castRank: 3 } },
  );
  same("S10 PF2e 8.7.0 Heal R3 preserves `healing` flavor", healRes.template.damage.roll.formula, "(1d8+2d6+10)[vitality,healing]");
  same("S10 Rebuilt Heal DamageRoll retains healing kind (not damage!)", healRes.template.damage.roll.kinds.has("healing"), true);
  same("S10 Branch 1 tag", healRes._twBranch, 1);

  // S10b: Dual-purpose 3-action Heal R3 (`kinds = Set(["damage", "healing"])`) MUST preserve BOTH kinds!
  const dualHealRoll = new MockDamageRoll("3d8[vitality,damage,healing]", {}, {}, {
    instances: [{ formula: "3d8", type: "vitality", persistent: false, healing: true, damage: true }],
    kinds: new Set(["damage", "healing"]),
  });
  const dualHealRes = Checks.transformSpellDamageResult(
    { slug: "heal", rank: 3, actor: { type: "character" }, system: { time: { value: "1 to 3" } } },
    { template: { damage: { roll: dualHealRoll, breakdown: ["3d8"] } }, context: { castRank: 3 } },
  );
  same("S10b Dual-purpose 3A Heal R3 formula preserves damage,healing", dualHealRes.template.damage.roll.formula, "(1d8+2d6)[vitality,damage,healing]");
  same("S10b Dual-purpose 3A Heal R3 rebuilt roll keeps BOTH damage & healing kinds", `${dualHealRes.template.damage.roll.kinds.has("damage")}:${dualHealRes.template.damage.roll.kinds.has("healing")}`, "true:true");

  // Multi-instance spell with persistent damage MUST emit comma-separated pool `{8d6[fire],2d6[persistent,acid]}`!
  const multiSpellRoll = new MockDamageRoll("{10d6[fire],3d6[persistent,acid]}", {}, {}, {
    instances: [
      { formula: "10d6", type: "fire", persistent: false },
      { formula: "3d6", type: "acid", persistent: true },
    ],
  });
  const multiSpellRes = Checks.transformSpellDamageResult(
    { slug: "acid-fire-burst", rank: 5, actor: { type: "character" } },
    { template: { damage: { roll: multiSpellRoll, breakdown: [] } }, context: { castRank: 5 } },
  );
  same("S10 Multi-instance emits PF2e comma-separated pool syntax", multiSpellRes.template.damage.roll.formula, "{8d6[fire],2d6[persistent,acid]}");
  same("S10 Multi-instance rebuilt roll preserves 2 typed instances", multiSpellRes.template.damage.roll.instances.length, 2);
  same("S10 Multi-instance instance 1 preserves persistent + acid", `${multiSpellRes.template.damage.roll.instances[1].persistent}:${multiSpellRes.template.damage.roll.instances[1].type}`, "true:acid");

  const fbRoll = new MockDamageRoll("10d6[fire]", {}, {}, {
    instances: [{ formula: "10d6", type: "fire", persistent: false }],
  });
  const pcFireball = Checks.transformSpellDamageResult(
    { slug: "fireball", rank: 5, actor: { type: "character" } },
    { template: { damage: { roll: fbRoll, breakdown: ["10d6 fire"] } }, context: { castRank: 5 } },
  );
  same("S10 PF2e 8.7.0 template.damage.roll PC Fireball R5", pcFireball.template.damage.roll.formula, "8d6[fire]");
  same("S10 no double-scale on re-run", Checks.transformSpellDamageResult({ slug: "fireball", rank: 5, actor: { type: "character" } }, pcFireball).template.damage.roll.formula, "8d6[fire]");

  const npcFbRoll = new MockDamageRoll("11d6[fire]", {}, {}, {
    instances: [{ formula: "11d6", type: "fire", persistent: false }],
  });
  const npcBreathSpell = Checks.transformSpellDamageResult(
    { slug: "fireball", rank: 5, actor: { type: "npc", _source: { system: { details: { level: { value: 10 } } } } } },
    { template: { damage: { roll: npcFbRoll, breakdown: ["11d6 fire"] } }, context: { castRank: 5 } },
  );
  same("S10 PF2e 8.7.0 template.damage.roll NPC Spell Lv10", npcBreathSpell.template.damage.roll.formula, "6d6[fire]");

  // ── S6: Solo Control Guardrail (`GrantItem` Slowed inside timed effect, carryover respects existing Slowed, reaction ban enforced) ──
  const soloActor = {
    uuid: "Actor.solo1",
    name: "Ash Wyrm",
    system: { attributes: { hp: { value: 90 } } },
    increased: [],
    createdItems: [],
    activeConditions: {},
    get items() { return this.createdItems; },
    getCondition(slug) { return this.activeConditions[slug] ? { slug, value: this.activeConditions[slug] } : null; },
    async increaseCondition(slug, opts) {
      this.increased.push([slug, opts.value]);
      this.activeConditions[slug] = (this.activeConditions[slug] ?? 0) + opts.value;
      await Combat.onCreateItemSolo({ id: `gen-${slug}`, type: "condition", slug, value: opts.value, parent: this, async delete() { this._deleted = true; } });
    },
    async createEmbeddedDocuments(_t, items) { this.createdItems.push(...items); },
  };
  let soloCombatFlag = {
    lockedAtStart: true,
    actorUuid: "Actor.solo1",
    roundLost: { round: 1, lost: 0 },
    carryoverStunned: 0,
    degradedLockouts: [],
  };
  const fakeCombat = {
    started: true,
    round: 1,
    combatants: new Map([["c-solo", { id: "c-solo", actor: soloActor }]]),
    flags: { [SUITE]: { "tw.solo": soloCombatFlag } },
    async update(patch) {
      soloCombatFlag = patch[`flags.${SUITE}.tw.solo`];
      this.flags[SUITE]["tw.solo"] = soloCombatFlag;
    },
  };
  globalThis.game.combat = fakeCombat;

  // S6a: Paralyzed degraded into ONE timed effect granting BOTH Off-Guard AND Slowed 1 (no separate untimed Slowed!)
  Combat.recordSoloSaveOutcome({ actorUuid: "Actor.solo1", degree: "failure", isIncapacitation: true });
  let deletedParalyze = false;
  const parItem = {
    id: "c1",
    type: "condition",
    slug: "paralyzed",
    system: { duration: { value: 2, unit: "rounds", expiry: "turn-start" } },
    parent: soloActor,
    async delete() { deletedParalyze = true; },
  };
  const gRes = await Combat.enforceSoloConditionGuardrail(parItem, fakeCombat);
  same("S6a Solo Paralyzed degraded", gRes.enforced, true);
  same("S6a Solo Paralyzed deleted with NO independent untimed Slowed", `${deletedParalyze}|${soloActor.increased.length}`, "true|0");
  const degEff = soloActor.createdItems[0];
  same("S6a Degraded effect preserves original 2-round duration", degEff?.system?.duration?.value, 2);
  ok("S6a Degraded effect grants Slowed 1 via GrantItem (expires with source!)", (degEff?.system?.rules ?? []).some((r) => r.key === "GrantItem" && String(r.uuid).includes("xYTAsEpcJE1Ccni3")));
  same("S6a Degraded effect preserves no-reactions restriction", degEff?.flags?.[SUITE]?.tw?.degradedLockout?.noReactions, true);

  // S6a2: Reaction roll is blocked while active, and ALLOWED + pruned once expired (even when PF2e auto-removal is OFF!)
  let reactionRolled = false;
  const reactionCtx = { actor: soloActor, options: new Set(["action:reaction"]) };
  Checks.checkRollHandler(() => { reactionRolled = true; }, { slug: "attack-of-opportunity" }, reactionCtx);
  same("S6a2 Solo no-reactions consumer blocks reaction roll", `${reactionRolled}|${reactionCtx.twSoloReactionBlocked}`, "false|true");

  // Expire the effect while keeping it on soloActor.items (simulates PF2e automatic effect removal OFF!)
  degEff.id = "eff-par-1";
  degEff.isExpired = true;
  let expiredReactionRolled = false;
  Checks.checkRollHandler(() => { expiredReactionRolled = true; }, { slug: "attack-of-opportunity" }, { actor: soloActor, options: new Set(["action:reaction"]) });
  same("S6a3 Expired degraded lockout no longer blocks reactions", expiredReactionRolled, true);
  let deletedIds = [];
  soloActor.createdItems.push({ id: "granted-slow-1", type: "condition", slug: "slowed", flags: { pf2e: { grantedBy: { id: "eff-par-1" } } } });
  soloActor.deleteEmbeddedDocuments = async (_t, ids) => { deletedIds.push(...ids); soloActor.createdItems = soloActor.createdItems.filter((i) => !ids.includes(i.id)); };
  const prunedCount = await Combat.pruneExpiredSoloLockouts(soloActor);
  same("S6a3 pruneExpiredSoloLockouts removes expired effect & granted condition", `${prunedCount}|${deletedIds.includes("eff-par-1")}|${deletedIds.includes("granted-slow-1")}`, "1|true|true");

  // S6b: Existing Slowed condition increased via `updateItem` (1 -> 2) is clamped back to 1
  let updatedSlowVal = 2;
  const slowItem = {
    id: "c-slow",
    type: "condition",
    slug: "slowed",
    value: 2,
    parent: soloActor,
    async update(p) { updatedSlowVal = p["system.value.value"]; },
  };
  await Combat.onUpdateItemSolo(slowItem, { system: { value: { value: 2 } } }, {});
  same("S6b updateItem Slowed 1->2 clamped back to 1", updatedSlowVal, 1);

  // S6c1: Carryover Stunned does NOT apply Stunned 1 when Slowed 1 is ALREADY active (stays banked at 2!)
  soloCombatFlag.carryoverStunned = 2;
  soloActor.activeConditions = { slowed: 1 };
  fakeCombat.round = 2;
  soloActor.increased = [];
  await Combat.onCombatTurnChange(fakeCombat, { round: 1, turn: 1 }, { round: 2, turn: 0, combatantId: "c-solo" });
  same("S6c1 Carryover held while Slowed 1 active (0 new Stunned applied)", soloActor.increased.length, 0);
  same("S6c1 Carryover stays banked at 2", soloCombatFlag.carryoverStunned, 2);

  // S6c2: Carryover Stunned applies Stunned 1 cleanly on turn when no Slowed/Stunned is active
  soloActor.activeConditions = {};
  fakeCombat.round = 3;
  await Combat.onCombatTurnChange(fakeCombat, { round: 2, turn: 1 }, { round: 3, turn: 0, combatantId: "c-solo" });
  same("S6c2 Carryover applied Stunned 1 cleanly", soloActor.increased[0]?.join(":"), "stunned:1");
  same("S6c2 Carryover decremented 2 -> 1 (not bounced back to 2!)", soloCombatFlag.carryoverStunned, 1);

  // S6d: Post-Incapacitation Crit Fail bypasses Solo cap
  Combat.recordSoloSaveOutcome({ actorUuid: "Actor.solo1", degree: "criticalFailure", isIncapacitation: true });
  const cfRes = await Combat.enforceSoloConditionGuardrail(parItem, fakeCombat);
  same("S6d Solo Post-Incap Crit Fail bypasses cap", cfRes.bypassedCap, true);
  globalThis.game.combat = null;

  // ── S7 + S8 + S9: Player-initiated Dying increase, External HP/Condition edits, GM Shadow Snapshot & Verification ──
  {
    let pcDead = false;
    let pcHp = 46;
    let pcFlags = { [SUITE]: { tw: { trauma: { trauma: 5, traumaDoomed: 1 }, state: { stateRev: 0 }, eventLog: [] } } };
    const pcConditions = { doomed: 2, dying: 1, wounded: 0, drained: 0 };
    const playerPc = {
      id: "pc-p1",
      uuid: "Actor.pc-p1",
      documentName: "Actor",
      name: "Player Wizard",
      type: "character",
      level: 10,
      _source: { system: { details: { level: { value: 10 } }, attributes: { hp: { value: 46, temp: 0 } } } },
      system: {
        attributes: { ancestryhp: 6, classhp: 6, hp: { value: 46, max: 46, temp: 0 }, resistances: [] },
        abilities: { con: { mod: 2 } },
      },
      flags: pcFlags,
      items: [],
      getCondition: (slug) => (pcConditions[slug] > 0 ? { slug, value: pcConditions[slug] } : null),
      hasCondition: (slug) => (pcConditions[slug] ?? 0) > 0,
      testUserPermission: (u) => u?.id === "u-owner",
      async toggleStatusEffect(slug, { active }) { if (slug === "dead" && active) pcDead = true; },
      async update(patch) {
        if (patch["system.attributes.hp.value"] !== undefined) {
          pcHp = patch["system.attributes.hp.value"];
          this._source.system.attributes.hp.value = pcHp;
          this.system.attributes.hp.value = pcHp;
        }
        if (patch[`flags.${SUITE}.tw.trauma`]) pcFlags[SUITE].tw.trauma = patch[`flags.${SUITE}.tw.trauma`];
        if (patch[`flags.${SUITE}.tw.state`]) pcFlags[SUITE].tw.state = patch[`flags.${SUITE}.tw.state`];
        if (patch[`flags.${SUITE}.tw.state.stateRev`] !== undefined) pcFlags[SUITE].tw.state = { ...pcFlags[SUITE].tw.state, stateRev: patch[`flags.${SUITE}.tw.state.stateRev`] };
        if (patch[`flags.${SUITE}.tw.eventLog`]) pcFlags[SUITE].tw.eventLog = patch[`flags.${SUITE}.tw.eventLog`];
      },
    };
    Damage.seedGmShadow(playerPc);

    // S7: Player rolls failed Recovery Check (updateItem arrives on GM without preUpdateItem!)
    // Effective Doomed = min(3, 2 + 1) = 3 -> threshold = 1. Dying 1 -> 2 MUST kill!
    pcConditions.dying = 2;
    await Damage.onUpdateDying({ type: "condition", slug: "dying", value: 2, parent: playerPc }, { system: { value: { value: 2 } } }, {});
    same("S7 Player-initiated Dying increase (1->2) marks PC dead on GM", pcDead, true);

    // Recovery Check Success (2 -> 1) NEVER kills!
    pcDead = false;
    pcConditions.dying = 1;
    await Damage.onUpdateDying({ type: "condition", slug: "dying", value: 1, parent: playerPc }, { system: { value: { value: 1 } } }, {});
    same("S7 Recovery Check Success (2->1) never kills", pcDead, false);

    // S7b: Existing unlinked scene token seeded by syncGmShadowCaches catches first Dying 1 -> 2 increase!
    let unlinkedDead = false;
    const unlinkedTokenPc = {
      uuid: "Scene.s1.Token.t1.Actor.unlinked1",
      name: "Unlinked PC Token",
      type: "character",
      system: { attributes: { hp: { value: 0, temp: 0 } } },
      flags: { [SUITE]: { tw: { trauma: { trauma: 5, traumaDoomed: 1 } } } },
      getCondition: (s) => (s === "doomed" ? { value: 2 } : s === "dying" ? { value: 1 } : null),
      async toggleStatusEffect(slug, { active }) { if (slug === "dead" && active) unlinkedDead = true; },
    };
    const prevScenes = globalThis.game.scenes;
    globalThis.game.scenes = { contents: [{ tokens: { contents: [{ actor: unlinkedTokenPc }] } }] };
    Damage.syncGmShadowCaches();
    await Damage.onUpdateDying({ type: "condition", slug: "dying", value: 2, parent: unlinkedTokenPc }, { system: { value: { value: 2 } } }, {});
    same("S7b Unlinked scene token seeded on ready catches first Dying 1->2", unlinkedDead, true);
    globalThis.game.scenes = prevScenes;

    // S8: Player-initiated external HP, Condition, Shield equip-swap & Shield delete all bump stateRev on GM!
    // (The counter guards logged events, so this PC holds one.)
    pcFlags[SUITE].tw.eventLog = [{ eventId: "s8-prior", snapshots: [] }];
    const rev0 = Actors.stateRevOf(playerPc);
    await Damage.onUpdateActorExternal(playerPc, { system: { attributes: { hp: { temp: 5 } } } }, {}, "u-owner");
    same("S8 Player external Temp HP edit bumps stateRev on GM", Actors.stateRevOf(playerPc), rev0 + 1);
    await Damage.onUpdateItemExternal({ type: "condition", slug: "wounded", parent: playerPc }, { system: { value: { value: 1 } } }, {});
    same("S8 External condition edit bumps stateRev on GM", Actors.stateRevOf(playerPc), rev0 + 2);
    await Damage.onUpdateItemExternal({ type: "shield", parent: playerPc }, { system: { equipped: { carryType: "worn" } } }, {});
    same("S8 Shield equip/swap bumps stateRev on GM", Actors.stateRevOf(playerPc), rev0 + 3);
    await Damage.onDeleteItemExternal({ type: "shield", parent: playerPc }, {});
    same("S8 Shield deletion bumps stateRev on GM", Actors.stateRevOf(playerPc), rev0 + 4);

    // S9: Correlated userId/loss/postHp + message actor/freshness/single-use verification!
    pcFlags[SUITE].tw.trauma = { trauma: 0, traumaDoomed: 0 };
    pcHp = 46;
    playerPc._source.system.attributes.hp.value = 46;
    playerPc.system.attributes.hp.value = 46;
    Damage.seedGmShadow(playerPc);

    const ownerUser = { id: "u-owner", isGM: false };
    const otherUser = { id: "u-other", isGM: false };
    const prevUsers = globalThis.game.users;
    const prevFromUuid = globalThis.fromUuid;
    const prevMessages = globalThis.game.messages;
    globalThis.game.users = {
      activeGM: { id: "gm" },
      get: (id) => (id === "u-owner" ? ownerUser : id === "u-other" ? otherUser : null),
      filter: () => [{ id: "gm", isGM: true, active: true }],
    };
    globalThis.fromUuid = async (u) => (u === "Actor.pc-p1" ? playerPc : null);
    globalThis.game.messages = {
      get: (id) => {
        if (id === "msg-crit-save") {
          return { id, timestamp: Date.now(), flags: { pf2e: { context: { type: "saving-throw", outcome: "criticalFailure", actor: "Actor.pc-p1" } } } };
        }
        if (id === "msg-wrong-actor") {
          return { id, timestamp: Date.now(), flags: { pf2e: { context: { type: "saving-throw", outcome: "criticalFailure", actor: "Actor.someone-else" } } } };
        }
        if (id === "msg-target-null") {
          return { id, timestamp: Date.now(), flags: { pf2e: { context: { type: "damage-roll", outcome: "criticalSuccess", target: null } } } };
        }
        return null;
      },
    };

    // Forged commitTrauma with NO GM-observed HP loss is REJECTED even from the PC's owner!
    const forgedNoLoss = await Index.handleSocketMessage(
      { action: C.SOCKET_ACTIONS.commitTrauma, eventId: "forge-1", actorUuid: "Actor.pc-p1", realHpLoss: 38, postHp: 8, traumaGained: 1, traumaReason: "severeBlow", messageId: "msg-crit-save" },
      null,
      { attested: "u-owner" },
    );
    same("S9 Forged player commitTrauma without GM-observed HP loss rejected", forgedNoLoss, false);

    // Unauthorized non-owner player rejected
    const rejectedOther = await Index.handleSocketMessage(
      { action: C.SOCKET_ACTIONS.commitTrauma, eventId: "spoof-1", actorUuid: "Actor.pc-p1", traumaGained: 1 },
      null,
      { attested: "u-other" },
    );
    const rejectedPart = await Index.handleSocketMessage(
      { action: C.SOCKET_ACTIONS.commitPartDamage, bossUuid: "Actor.boss1", partUid: "p1", amount: 50 },
      null,
      { attested: "u-other" },
    );
    same("S9 Unauthorized player trauma commit rejected", rejectedOther, false);
    same("S9 Non-GM part damage socket rejected", rejectedPart, false);

    // Closely spaced hits: GM observes Hit A (46->22, loss 24, u-owner) then Hit B (22->0 knockout, loss 22, gm)!
    // Delayed relay for Hit A (ended at 22 HP!) MUST NOT be misclassified as a knockout even though liveHp is now 0!
    // AND a PF2e `target: null` crit card MUST NOT qualify Hit A for Severe Blow!
    pcHp = 22;
    playerPc._source.system.attributes.hp.value = 22;
    playerPc.system.attributes.hp.value = 22;
    await Damage.onUpdateActorExternal(playerPc, { system: { attributes: { hp: { value: 22 } } } }, {}, "u-owner");
    pcHp = 0;
    playerPc._source.system.attributes.hp.value = 0;
    playerPc.system.attributes.hp.value = 0;
    await Damage.onUpdateActorExternal(playerPc, { system: { attributes: { hp: { value: 0 } } } }, {}, "gm");

    const delayedHitARes = await Index.handleSocketMessage(
      { action: C.SOCKET_ACTIONS.commitTrauma, eventId: "delayed-hit-a", actorUuid: "Actor.pc-p1", realHpLoss: 24, postHp: 22, traumaGained: 1, traumaReason: "severeBlow", messageId: "msg-target-null" },
      null,
      { attested: "u-owner" },
    );
    same("S9 Delayed Hit A correlated to its own pre-hit baseline (46, not Hit B's 22!)", `${delayedHitARes}|${pcFlags[SUITE].tw.eventLog.at(-1)?.snapshots?.[0]?.snapshot?.hp}`, "true|46");
    same("S9 Delayed Hit A (postHp 22) NOT misclassified as knockout despite liveHp=0, and `target: null` crit card rejected -> 0 Trauma", pcFlags[SUITE].tw.trauma.trauma, 0);

    // Genuine player-initiated Severe Blow (46 -> 8 HP) with matching actor crit message
    pcHp = 46;
    playerPc._source.system.attributes.hp.value = 46;
    playerPc.system.attributes.hp.value = 46;
    Damage.seedGmShadow(playerPc);
    pcHp = 8;
    playerPc._source.system.attributes.hp.value = 8;
    playerPc.system.attributes.hp.value = 8;
    await Damage.onUpdateActorExternal(playerPc, { system: { attributes: { hp: { value: 8 } } } }, {}, "u-owner");
    const genuineCommit = await Index.handleSocketMessage(
      { action: C.SOCKET_ACTIONS.commitTrauma, eventId: "real-p1", actorUuid: "Actor.pc-p1", realHpLoss: 38, postHp: 8, traumaGained: 1, traumaReason: "severeBlow", messageId: "msg-crit-save" },
      null,
      { attested: "u-owner" },
    );
    same("S9 Genuine player-initiated Severe Blow verified & committed on GM", genuineCommit, true);
    same("S9 Undo baseline captured GM shadow pre-hit HP (46, not post-hit 8!)", pcFlags[SUITE].tw.eventLog.at(-1)?.snapshots?.[0]?.snapshot?.hp, 46);
    same("S9 Trauma incremented to 1 on GM", pcFlags[SUITE].tw.trauma.trauma, 1);

    // Replaying the SAME crit message on a second 24-dmg hit grants 0 Trauma (single-use message enforcement!)
    pcHp = 46;
    playerPc._source.system.attributes.hp.value = 46;
    playerPc.system.attributes.hp.value = 46;
    Damage.seedGmShadow(playerPc);
    pcHp = 22;
    playerPc._source.system.attributes.hp.value = 22;
    playerPc.system.attributes.hp.value = 22;
    await Damage.onUpdateActorExternal(playerPc, { system: { attributes: { hp: { value: 22 } } } }, {}, "u-owner");
    await Index.handleSocketMessage(
      { action: C.SOCKET_ACTIONS.commitTrauma, eventId: "replay-msg-1", actorUuid: "Actor.pc-p1", realHpLoss: 24, postHp: 22, traumaGained: 1, traumaReason: "severeBlow", messageId: "msg-crit-save" },
      null,
      { attested: "u-owner" },
    );
    same("S9 Replayed crit message does NOT grant second Severe Blow Trauma", pcFlags[SUITE].tw.trauma.trauma, 1);

    globalThis.game.users = prevUsers;
    globalThis.fromUuid = prevFromUuid;
    globalThis.game.messages = prevMessages;
  }

  // ── S11: Hazard Broken Threshold + typed `@Damage[{6d6[fire],4d6[cold]}]` inline pool conversion ──
  {
    const hz = {
      type: "hazard",
      system: { attributes: { hp: { max: 59, value: 59, brokenThreshold: 29 } } },
      flags: { [SUITE]: { tw: { state: { sourceState: "converted", convertedBt: 30 } } } },
    };
    Actors.applyHazardPreparation(hz);
    same("S11 GV-12 Hazard BT preserved as 30 after PF2e prepareDerivedData", hz.system.attributes.hp.brokenThreshold, 30);
    const poolText = R.convertInlineDamageEnrichers("Deals @Damage[{6d6[fire],4d6[cold]}] to all creatures.", 10, { isArea: true });
    same("S11 Inline pool `@Damage[{6d6[fire],4d6[cold]}]` scaled cleanly", poolText, "Deals @Damage[{3d6[fire],2d6[cold]}] to all creatures.");
  }

  // ── S12: Initial AND forced reconversion mid-write failure both leave `converting` so ordinary retry succeeds ──
  {
    let failCount = 1;
    const rawNpc = {
      id: "npc-s12",
      name: "Retry Ogre",
      type: "npc",
      _source: { system: { details: { level: { value: 10 } } } },
      system: {
        details: { level: { value: 10 } },
        attributes: { ac: { value: 30 }, hp: { max: 175, value: 175 }, adjustment: "none" },
        saves: { fortitude: { value: 20 }, reflex: { value: 17 }, will: { value: 16 } },
        perception: { mod: 19 },
        skills: {},
      },
      flags: {},
      items: [{ _id: "m1", id: "m1", type: "melee", system: { bonus: { value: 22 }, damageRolls: { a: { damage: "2d8+11" } } } }],
      toObject() {
        return structuredClone({
          type: this.type,
          system: this.system,
          items: this.items,
        });
      },
      async update(patch) {
        for (const [k, v] of Object.entries(patch)) {
          if (k === `flags.${SUITE}.tw.state`) {
            this.flags[SUITE] ??= {};
            this.flags[SUITE].tw ??= {};
            this.flags[SUITE].tw.state = structuredClone(v);
            continue;
          }
          const parts = k.split(".");
          let cur = this;
          for (let i = 0; i < parts.length - 1; i++) { cur[parts[i]] ??= {}; cur = cur[parts[i]]; }
          cur[parts.at(-1)] = structuredClone(v);
        }
      },
      async updateEmbeddedDocuments(_t, updates) {
        if (failCount > 0) { failCount -= 1; throw new Error("Simulated DB item write failure"); }
        for (const u of updates) {
          const item = this.items.find((x) => x._id === u._id);
          if (!item) continue;
          for (const [k, v] of Object.entries(u)) {
            if (k === "_id") continue;
            const parts = k.split(".");
            let cur = item;
            for (let i = 0; i < parts.length - 1; i++) { cur[parts[i]] ??= {}; cur = cur[parts[i]]; }
            cur[parts.at(-1)] = structuredClone(v);
          }
        }
      },
    };
    let threw = false;
    try { await Actors.convertActor(rawNpc, { quiet: true }); } catch { threw = true; }
    same("S12 Simulated mid-conversion write failure threw", threw, true);
    same("S12 rawBackup already persisted with sourceState converting", rawNpc.flags[SUITE].tw.state.sourceState, "converting");
    await Actors.convertActor(rawNpc, { quiet: true });
    same("S12 Retry succeeded with exact single-stripped AC (30-10=20, NOT 10!)", rawNpc.system.attributes.ac.value, 20);
    same("S12 Retry succeeded with exact single-scaled HP (175->90)", rawNpc.system.attributes.hp.max, 90);
    same("S12 Retry marked sourceState converted", rawNpc.flags[SUITE].tw.state.sourceState, "converted");

    // Forced reconversion mid-write failure ALSO transitions to `converting` so an ordinary retry recovers it!
    failCount = 1;
    let forcedThrew = false;
    try { await Actors.convertActor(rawNpc, { force: true, quiet: true }); } catch { forcedThrew = true; }
    same("S12b Forced reconversion write failure threw", forcedThrew, true);
    same("S12b Forced reconversion left actor in converting (not stale converted!)", rawNpc.flags[SUITE].tw.state.sourceState, "converting");
    const recovered = await Actors.convertActor(rawNpc, { quiet: true });
    same("S12b Ordinary non-forced retry finishes forced reconversion cleanly", recovered, true);
    same("S12b AC still exact 20 after forced-reconvert retry", rawNpc.system.attributes.ac.value, 20);
  }

  // ── S14: Overnight Rest — prepared slots, additive staff charges, PF2e 8.7.0 `resources.crafting.infusedReagents`, Haven resets ──
  {
    const prepEntry = {
      id: "entry-prep",
      type: "spellcastingEntry",
      system: {
        prepared: { value: "prepared" },
        slots: {
          slot1: {
            max: 3,
            value: 3,
            prepared: [{ id: "s1", expended: true }, { id: "s2", expended: true }, { id: "s3", expended: false }],
          },
        },
      },
    };
    const staff = { id: "staff1", type: "weapon", system: { traits: { value: ["staff"] }, uses: { value: 2, max: 6 } } };
    const wand = { id: "wand1", type: "consumable", system: { category: "wand", traits: { value: ["wand"] }, uses: { value: 0, max: 1 } } };
    const dailyRing = { id: "ring1", type: "equipment", system: { frequency: { value: 0, max: 1, per: "day" } } };
    const restUpdates = [];
    const restPc = {
      id: "pc-rest",
      name: "Prepared Alchemist-Wizard",
      type: "character",
      level: 5,
      _source: { system: { details: { level: { value: 5 } }, attributes: { hp: { value: 10 } } } },
      system: {
        attributes: { ancestryhp: 6, classhp: 6, hp: { value: 10, max: 31 } },
        abilities: { con: { mod: 1 } },
        resources: { focus: { value: 0, max: 2 }, crafting: { infusedReagents: { value: 1, max: 5 } } },
      },
      flags: { [SUITE]: { tw: { trauma: { trauma: 1, traumaDoomed: 0 } } } },
      items: [prepEntry, staff, wand, dailyRing],
      itemTypes: { spellcastingEntry: [prepEntry] },
      getCondition: () => null,
      hasCondition: () => false,
      lastActorPatch: null,
      async update(patch) { this.lastActorPatch = patch; },
      async updateEmbeddedDocuments(_t, list) { restUpdates.push(...list); },
    };

    await Actors.runOvernightRest([restPc], { site: "camp" });
    const campPrep = restUpdates.find((u) => u._id === "entry-prep");
    const campStaff = restUpdates.find((u) => u._id === "staff1");
    same("S14 Camp un-expends 1 of 2 prepared slots", campPrep?.["system.slots.slot1.prepared"]?.filter((p) => !p.expended).length, 2);
    same("S14 Camp ADDS half max staff charges (2 + 3 = 5, not floor 3)", campStaff?.["system.uses.value"], 5);
    same("S14 Camp restores PF2e 8.7.0 `system.resources.crafting.infusedReagents.value`", restPc.lastActorPatch?.["system.resources.crafting.infusedReagents.value"], 5);
    ok("S14 Camp does NOT reset wands or 1/day items", !restUpdates.some((u) => u._id === "wand1" || u._id === "ring1"));

    restUpdates.length = 0;
    await Actors.runOvernightRest([restPc], { site: "haven" });
    same("S14 Haven resets wand", restUpdates.find((u) => u._id === "wand1")?.["system.uses.value"], 1);
    same("S14 Haven resets 1/day item", restUpdates.find((u) => u._id === "ring1")?.["system.frequency.value"], 1);
  }

  // ── S15: Breakable Parts + full Weapon-Breath lifecycle (Round 3 queued -> Round 4 RESOLVES, not cancelled!) ──
  {
    let bossCreatedItems = [];
    let bossUpdatedItems = [];
    let bossFlags = {
      [SUITE]: {
        tw: {
          apex: {
            enabled: true,
            parts: [
              { uid: "wing1", id: "mobility", threshold: 30, damageTaken: 20, broken: false, carapaceResDrop: 4 },
              { uid: "core1", id: "arcaneCore", threshold: 30, damageTaken: 25, broken: false, carapaceResDrop: 4 },
            ],
            lastBreakRound: null,
            queuedSignature: { templateId: "breath", linkedPartUid: "gland2" },
          },
        },
      },
    };
    const fakeBoss = {
      uuid: "Actor.boss-sky",
      type: "npc",
      name: "Sky Wyrm",
      level: 10,
      _source: { system: { details: { level: { value: 10 } } } },
      system: {
        attributes: {
          hp: { max: 100, value: 100 },
          resistances: [],
          speed: { value: 30, otherSpeeds: [{ type: "fly", value: 60 }] },
        },
      },
      flags: bossFlags,
      items: [
        { id: "innate5", type: "spell", rank: 5, system: { location: { uses: { value: 2, max: 2 } } } },
      ],
      itemTypes: {
        spellcastingEntry: [],
        spell: [{ id: "innate5", type: "spell", rank: 5, system: { location: { uses: { value: 2, max: 2 } } } }],
      },
      hasCondition: () => false,
      async update(patch) {
        if (patch[`flags.${SUITE}.tw.apex`]) bossFlags[SUITE].tw.apex = patch[`flags.${SUITE}.tw.apex`];
        if (patch["system.attributes.speed.otherSpeeds"]) this.system.attributes.speed.otherSpeeds = patch["system.attributes.speed.otherSpeeds"];
      },
      async createEmbeddedDocuments(_t, items) { bossCreatedItems.push(...items); },
      async updateEmbeddedDocuments(_t, updates) { bossUpdatedItems.push(...updates); },
    };
    const breakRes = await Actors.damageBossPart(fakeBoss, "wing1", 15);
    same("S15 Part broke", breakRes.justBroke, true);
    same("S15 Unlinked Signature NOT cancelled", breakRes.signatureCancelled, false);
    same("S15 Flying boss Mobility strips Fly Speed (not Land Speed)", fakeBoss.system.attributes.speed.otherSpeeds.length, 0);
    const ogEff = bossCreatedItems.find((i) => i.name.includes("Off-Guard"));
    same("S15 Off-Guard has 1-round turn-end expiry", `${ogEff?.system?.duration?.value}:${ogEff?.system?.duration?.expiry}`, "1:turn-end");
    const mobEff = bossCreatedItems.find((i) => i.name === "Broken Part: mobility");
    ok("S15 Flying Mobility effect does NOT add land-speed penalty", !(mobEff?.system?.rules ?? []).some((r) => r.selector === "land-speed"));

    bossFlags[SUITE].tw.apex.lastBreakRound = null;
    const coreRes = await Actors.damageBossPart(fakeBoss, "core1", 10);
    same("S15 Arcane Core consumes highest-rank spell use", coreRes.consumedSpellUse?.itemId, "innate5");
    same("S15 Arcane Core decrements innate uses 2 -> 1", bossUpdatedItems[0]?.["system.location.uses.value"], 1);

    // Weapon-Breath: Round 1 break -> Round 2 blocked -> Round 3 reduced queued -> Round 4 turn start RESOLVES (not cancelled!)
    bossFlags[SUITE].tw.apex.parts = [{ uid: "gland1", id: "weaponBreath", threshold: 20, damageTaken: 15, broken: false }];
    bossFlags[SUITE].tw.apex.lastBreakRound = null;
    const postedKinds = [];
    const prevCM = globalThis.ChatMessage;
    globalThis.ChatMessage = {
      implementation: {
        create: async (doc) => {
          postedKinds.push(doc?.flags?.[SUITE]?.[C.FLAGS.card]?.kind ?? "other");
          return { id: "m-sig" };
        },
      },
    };
    const bossCombat = {
      started: true,
      round: 1,
      combatants: new Map([["c-boss", { id: "c-boss", actor: fakeBoss }]]),
      flags: {},
    };
    globalThis.game.combat = bossCombat;
    await Actors.damageBossPart(fakeBoss, "gland1", 10);
    bossCombat.round = 2;
    const blockedSig = await Combat.telegraphSignature(fakeBoss, "breath", { linkedPartUid: "gland1" });
    same("S15 Weapon-Breath blocks linked Signature next round (round 2)", blockedSig, null);
    bossCombat.round = 3;
    const fullBudget = R.buildSignatureBudget(10, "breath");
    const reducedSig = await Combat.telegraphSignature(fakeBoss, "breath", { linkedPartUid: "gland1" });
    ok("S15 Weapon-Breath reduces Signature dice 25% on round 3+", reducedSig?.reducedByBrokenPart && reducedSig.formula !== fullBudget.formula);
    bossCombat.round = 4;
    await Combat.onCombatTurnChange(bossCombat, { round: 3, turn: 1 }, { round: 4, turn: 0, combatantId: "c-boss" });
    same("S15 Reduced Signature RESOLVES on Round 4 (does NOT auto-cancel!)", postedKinds.at(-1), "telegraphResolve");
    globalThis.ChatMessage = prevCM;
    globalThis.game.combat = null;
  }

  // ── S16: Severe Blow confirm dialog escapes player-editable actor name ──
  const confirmHtml = Damage.formatSevereConfirmHTML(`<img src=x onerror=alert(1)>`, 40, 60);
  ok("S16 Severe Blow dialog escapes XSS", !confirmHtml.includes("<img src=x"));

  // ── S17: Weaker prepared Strike (+15) is NOT overridden by raw melee (+17); single-target Hazard stays strike-only ──
  const weakenedDragon = {
    type: "npc",
    system: {
      actions: [{ type: "strike", totalModifier: 15, item: { system: { damageRolls: { a: { damage: "2d8+6" } } } } }],
    },
    itemTypes: {
      melee: [{ system: { bonus: { value: 17 }, damageRolls: { a: { damage: "2d8+8" } } } }],
      action: [{ system: { traits: { value: ["area", "poison"] }, description: { value: "Deals @Damage[6d6[fire]] in a 30-foot cone." } } }],
      spell: [],
    },
    flags: {},
  };
  const dm = App.extractFoeDangerMetrics(weakenedDragon);
  same("S17 Weaker prepared Strike (+15) NOT overridden by raw melee (+17)", dm.attack, 15);
  same("S17 Prepared Strike avgStrike extracted", dm.avgStrike, 15);
  same("S17 Live foe avgArea extracted", dm.avgArea, 21);
  same("S17 Live foe disablingAffliction extracted", dm.disablingAffliction, true);

  const complexAreaHazard = {
    type: "hazard",
    system: {
      details: {
        isComplex: true,
        routine: "(2 actions) The blades sweep all creatures in the hall for @Damage[4d10[slashing]] and inflict Paralyzed.",
      },
    },
    itemTypes: { melee: [], action: [], spell: [] },
    flags: {},
  };
  const hdmArea = App.extractFoeDangerMetrics(complexAreaHazard);
  same("S17 Complex Area Hazard routine area damage extracted", hdmArea.avgArea, 22);
  same("S17 Complex Area Hazard routine disabling affliction extracted", hdmArea.disablingAffliction, true);

  const singleTargetHazard = {
    type: "hazard",
    system: {
      details: {
        isComplex: false,
        description: "Trigger: A creature enters the area. Effect: A spring-loaded spear stabs the triggering creature for @Damage[3d8+6[piercing]].",
      },
    },
    itemTypes: { melee: [], action: [], spell: [] },
    flags: {},
  };
  const hdmSingle = App.extractFoeDangerMetrics(singleTargetHazard);
  same("S17 Single-target Hazard with 'enters the area' trigger does NOT misclassify as area (avgArea=0)", hdmSingle.avgArea, 0);
  same("S17 Single-target Hazard populates avgStrike", hdmSingle.avgStrike, 19.5);

  const multiSentenceAreaHazard = {
    type: "hazard",
    system: {
      details: {
        isComplex: true,
        routine: "The rune erupts in a @Template[burst|distance:20] of flame. Targets failing their Reflex save take @Damage[3d8+6[fire]].",
      },
    },
    itemTypes: { melee: [], action: [], spell: [] },
    flags: {},
  };
  const hdmMultiSent = App.extractFoeDangerMetrics(multiSentenceAreaHazard);
  same("S17 Multi-sentence Hazard preserves @Template area context across sentences -> avgArea=19.5", hdmMultiSent.avgArea, 19.5);
}

/* ═══ 5a. Several GMs and the stream login: who writes, who is told ═══════ */

// The stream login is a GM whose screen the players watch. Foundry's activeGM
// picks by role then id, so it can be the designated GM; Trueworld's authority
// and every GM-only whisper, strip and dialog must leave it out.
{
  const Auth = await imp("scripts/core/gm-authority.mjs");
  const ChatM = await imp(`${FEATURE}/chat.mjs`);
  const prevGame = globalThis.game;
  const prevUi = globalThis.ui;
  const prevCM = globalThis.ChatMessage;
  const prevFoundry = globalThis.foundry;
  const prevSocket = prevGame.socket;
  const prevUser = prevGame.user;
  const prevUsers = prevGame.users;
  const prevStream = settingsStore.get("stream.streamUserId");

  const stream = { id: "s-stream", isGM: true, active: true, role: 4 };
  const coGm = { id: "g-co", isGM: true, active: true, role: 3 };
  const player = { id: "p-1", isGM: false, active: true, role: 1 };
  const roster = [stream, coGm, player];
  const usersOf = (list) => ({
    get: (id) => list.find((u) => u.id === id) ?? null,
    filter: (fn) => list.filter(fn),
    // Foundry: highest role among the qualifying, then id.
    get activeGM() { return list.filter((u) => u.active && u.isGM).sort((a, b) => b.role - a.role || a.id.localeCompare(b.id))[0] ?? null; },
  });
  settingsStore.set("stream.streamUserId", stream.id);
  const asUser = (user, list = roster) => {
    globalThis.game.user = { ...user, isActiveGM: usersOf(list).activeGM?.id === user.id };
    globalThis.game.users = usersOf(list);
  };

  // Helper: the stream login is never the authority while another GM is online.
  asUser(stream);
  same("MG1 Foundry picks the stream login as activeGM (role 4)", game.users.activeGM.id, stream.id);
  same("MG1 authorityGM skips the stream login", Auth.authorityGM()?.id, coGm.id);
  same("MG1 stream login is not the authority", Auth.isAuthority(), false);
  same("MG1 co-GM is the authority", Auth.isAuthority(coGm), true);
  same("MG1 seesTruth: stream no, co-GM yes, player no", [Auth.seesTruth(stream), Auth.seesTruth(coGm), Auth.seesTruth(player)].join(), "false,true,false");
  same("MG1 truthGMIds leaves the stream login out", Auth.truthGMIds().join(), coGm.id);
  asUser(stream, [stream, player]);
  same("MG1 only the stream login online: it falls back to authority", Auth.isAuthority(), true);

  // 1. GM-only whispers never reach the stream login.
  const posted = [];
  globalThis.ChatMessage = { implementation: { create: async (d) => (posted.push(d), d) } };
  asUser(coGm);
  await ChatM.postMoraleCard({ name: "Ogre", dc: 25 });
  await ChatM.postSoloCapCard({ name: "Ogre", condition: "stunned" });
  await ChatM.postUndoNoticeCard({ label: "x" });
  same("MG2 morale/solo/undo whispers exclude the stream login", posted.map((d) => (d.whisper ?? []).join("+")).join("|"), `${coGm.id}|${coGm.id}|${coGm.id}`);
  posted.length = 0;
  asUser(stream, [stream, player]);
  const none = await ChatM.postMoraleCard({ name: "Ogre", dc: 25 });
  same("MG2 no truth GM online: the whisper is not posted (never public)", `${none}|${posted.length}`, "null|0");

  // 2. The tracker strip: nothing for the stream login, no hidden foes for it.
  const hostileOf = (id, hidden) => ({
    id,
    hidden,
    defeated: false,
    token: { disposition: -1 },
    actor: { id, uuid: `Actor.${id}`, name: id, type: "npc", hasPlayerOwner: false, system: { details: { level: { value: 3 } } }, flags: {} },
  });
  const pcC = { id: "pc", defeated: false, token: { disposition: 1 }, actor: { id: "pc", name: "PC", type: "character", hasPlayerOwner: true, system: { details: { level: { value: 3 } } }, flags: {} } };
  const threatCombat = { combatants: { contents: [pcC, hostileOf("seen", false), hostileOf("ambusher", true)] }, flags: {} };
  const truthModel = Combat.combatThreatModel(threatCombat, { user: coGm });
  const streamModel = Combat.combatThreatModel(threatCombat, { user: stream });
  const seenOnly = Combat.combatThreatModel({ ...threatCombat, combatants: { contents: [pcC, hostileOf("seen", false)] } }, { user: coGm });
  ok("MG3 a truth GM's model counts the hidden ambusher", truthModel.enemyPr > seenOnly.enemyPr);
  same("MG3 the stream login's model leaves the hidden ambusher out", streamModel.enemyPr, seenOnly.enemyPr);
  let stripInserted = 0;
  const prevHTMLElement = globalThis.HTMLElement;
  const prevDocument = globalThis.document;
  globalThis.HTMLElement = class {};
  globalThis.document = {
    createElement: () => ({ set innerHTML(_v) {}, firstElementChild: { addEventListener() {} } }),
  };
  const trackerRoot = Object.assign(new globalThis.HTMLElement(), {
    querySelector: (sel) => (sel === ".gltw-strip" || sel === "section.metrics" ? null : { parentElement: { insertBefore: () => { stripInserted += 1; } } }),
    prepend: () => { stripInserted += 1; },
  });
  asUser(coGm);
  Combat.onRenderCombatTracker({ viewed: threatCombat }, trackerRoot, {});
  same("MG3 a truth GM is drawn the threat strip", stripInserted, 1);
  asUser(stream);
  Combat.onRenderCombatTracker({ viewed: threatCombat }, trackerRoot, {});
  same("MG3 the stream login is drawn no threat strip", stripInserted, 1);

  // 2b. The sheet strips: the stream login gets the PC readout with no control
  // on it, no NPC strip at all, and a press that reaches `act` does nothing.
  const sheetActor = (type, extra = {}) => ({
    id: `sheet-${type}`,
    uuid: `Actor.sheet-${type}`,
    type,
    name: type,
    isOwner: true,
    system: { details: { level: { value: 5 } }, attributes: { hp: { value: 40, max: 60 } } },
    flags: { [SUITE]: { tw: { trauma: { trauma: 2, traumaDoomed: 0 } } } },
    items: [],
    itemTypes: { armor: [], feat: [], condition: [] },
    update: async () => { sheetWrites += 1; },
    setFlag: async () => { sheetWrites += 1; },
    unsetFlag: async () => { sheetWrites += 1; },
    ...extra,
  });
  let sheetWrites = 0;
  const pcSheet = sheetActor("character");
  const npcSheet = sheetActor("npc");
  const actionsIn = (html) => [...html.matchAll(/data-tw-action="([\w-]+)"/g)].map((m) => m[1]).sort().join(",");
  const panelFor = (user, actor) => {
    asUser(user);
    return V.pcPanelHTML(Panel.pcPanelModel(actor), { t: (k) => k });
  };
  same("MG3b a truth GM's PC strip carries every control", actionsIn(panelFor(coGm, pcSheet)), "addTrauma,clearTrauma,overchannel,signalOpening");
  same("MG3b an owning player's PC strip: their own actions, no Trauma by hand", actionsIn(panelFor({ ...player }, pcSheet)), "overchannel,signalOpening");
  const streamPanel = panelFor(stream, pcSheet);
  same("MG3b the stream login's PC strip carries no control at all", actionsIn(streamPanel), "");
  ok("MG3b the stream login's PC strip has no rank picker", !/data-tw-field=/.test(streamPanel));
  ok("MG3b the stream login still reads the strip (Trauma, ceiling)", /gltw-pc-trauma/.test(streamPanel) && /gltw-hpbar/.test(streamPanel));
  same("MG3b panelPowers for the stream login", JSON.stringify(Panel.panelPowers(pcSheet, stream)), JSON.stringify({ isGM: false, canEdit: false }));
  const postedBefore = posted.length;
  asUser(stream);
  const pressed = [];
  for (const action of ["addTrauma", "clearTrauma", "overchannel", "signalOpening", "convertActor", "revertActor", "addPart", "telegraphSignature", "cancelSignature"]) {
    const target = ["addTrauma", "clearTrauma", "overchannel", "signalOpening"].includes(action) ? pcSheet : npcSheet;
    // A press that got past the gate reaches the real writers, which may throw on this bare actor: that counts too.
    pressed.push(await Panel.act(target, action, { dataset: {} }, null).catch(() => "threw"));
  }
  same("MG3b a press by the stream login does nothing", `${pressed.every((r) => r === null)}|${sheetWrites}|${posted.length - postedBefore}`, "true|0|0");

  const sheetHooks = [];
  const prevHooksMG = globalThis.Hooks;
  globalThis.Hooks = { on: (name, fn) => sheetHooks.push([name, fn]) };
  Panel.installPanel({ active: () => true });
  globalThis.Hooks = prevHooksMG;
  const injectSheet = sheetHooks.find(([name]) => name === "renderActorSheet")?.[1];
  const drawn = [];
  const sheetRoot = () => Object.assign(new globalThis.HTMLElement(), {
    querySelectorAll: () => [],
    querySelector: () => ({ insertAdjacentHTML: (_where, html) => drawn.push(html), querySelector: () => null }),
  });
  asUser(coGm);
  injectSheet({ actor: npcSheet }, sheetRoot());
  same("MG3b a truth GM is drawn the NPC strip", drawn.length, 1);
  asUser(stream);
  injectSheet({ actor: npcSheet }, sheetRoot());
  same("MG3b the stream login is drawn no NPC strip", drawn.length, 1);
  injectSheet({ actor: pcSheet }, sheetRoot());
  same("MG3b the stream login is drawn the PC strip with no control", `${drawn.length}|${actionsIn(drawn.at(-1) ?? "")}`, "2|");

  globalThis.HTMLElement = prevHTMLElement;
  globalThis.document = prevDocument;
  for (const f of ["index", "combat", "setup", "damage", "actors"]) {
    const src = read(`${FEATURE}/${f}.mjs`);
    ok(`MG4 ${f}.mjs asks isAuthority(), not Foundry's activeGM`, /isAuthority\(\)/.test(src) && !/activeGM\?\.id === game\.user/.test(src));
  }

  // 3. The stream login is not the authority: sockets, setup, dialogs.
  game.socket = { emit() {} };
  asUser(stream);
  const sockStream = await Index.handleSocketMessage(
    { action: C.SOCKET_ACTIONS.soloSaveOutcome, actorUuid: "Actor.boss", degree: "criticalFailure", isIncapacitation: true },
    coGm.id,
    { attested: coGm.id },
  );
  same("MG4 the stream login refuses authority work while a co-GM is on", sockStream, false);
  let dialogs = 0;
  let warns = 0;
  globalThis.ui = { notifications: { info() {}, warn() { warns += 1; }, error() {} } };
  globalThis.foundry = { ...(prevFoundry ?? {}), applications: { api: { DialogV2: { wait: async () => { dialogs += 1; return "later"; } } } } };
  const prevPwl = pf2eSettings.get("proficiencyVariant");
  pf2eSettings.set("proficiencyVariant", false);
  asUser(stream, [stream, player]);
  await Setup.promptSetup(() => {});
  same("MG4 the stream login, sole GM, shows no setup dialog or warning", `${dialogs}|${warns}`, "0|0");
  asUser(coGm);
  await Setup.promptSetup(() => {});
  same("MG4 the truth GM still gets the setup dialog", dialogs, 1);
  pf2eSettings.set("proficiencyVariant", prevPwl);

  // 4. The Solo lock lands on the authority whoever started the combat.
  const soloHostile = hostileOf("boss", false);
  let soloUpdates = 0;
  const startCombat = {
    id: "cmb-mg",
    started: true,
    round: 1,
    combatants: { contents: [pcC, soloHostile] },
    flags: {},
    async update(patch) {
      soloUpdates += 1;
      this.flags = { [SUITE]: { "tw.solo": patch[`flags.${SUITE}.tw.solo`] } };
    },
  };
  asUser(stream); // not the authority: does nothing
  await Combat.onUpdateCombatSolo?.(startCombat, { round: 1, turn: 0 });
  same("MG5 a non-authority client does not lock Solo", soloUpdates, 0);
  asUser(coGm); // the authority hears updateCombat although the stream login pressed Begin
  await Combat.onUpdateCombatSolo?.(startCombat, { turn: 1 });
  same("MG5 a turn change is not a start", soloUpdates, 0);
  await Promise.all([Combat.onUpdateCombatSolo?.(startCombat, { round: 1, turn: 0 }), Combat.onUpdateCombatSolo?.(startCombat, { round: 1 })]);
  same("MG5 the authority locks Solo once on round 0 -> 1", `${soloUpdates}|${Combat.readCombatSolo(startCombat)?.actorUuid}`, "1|Actor.boss");
  const indexSrc = read(`${FEATURE}/index.mjs`);
  ok("MG5 Solo lock is wired on updateCombat, not combatStart", /Hooks\.on\("updateCombat", combat\.onUpdateCombatSolo\)/.test(indexSrc) && !/Hooks\.on\("combatStart"/.test(indexSrc));

  // ...and a co-GM's save for the boss reaches the authority's guardrail.
  const sent = [];
  game.socket = { emit: (ch, msg, opts) => sent.push({ msg, opts }) };
  game.combat = startCombat;
  const third = { id: "g-third", isGM: true, active: true, role: 2 };
  asUser(third, [stream, coGm, third, player]);
  Combat.shareSoloSaveOutcome?.({ actorUuid: "Actor.boss", degree: "criticalFailure", isIncapacitation: true });
  same("MG6 a non-authority GM's boss save is sent to the authority only", `${sent.length}|${sent[0]?.opts?.recipients?.join()}|${sent[0]?.msg?.action}`, `1|${coGm.id}|soloSaveOutcome`);
  Combat.shareSoloSaveOutcome?.({ actorUuid: "Actor.someone-else", degree: "failure" });
  same("MG6 a save that is not the locked Solo's is not sent", sent.length, 1);
  asUser(coGm, [stream, coGm, third, player]);
  const relayForged = await Index.handleSocketMessage({ ...(sent[0]?.msg ?? {}), degree: "bogus" }, third.id, { attested: third.id });
  same("MG6 a malformed degree is refused", relayForged, false);
  const relayed = await Index.handleSocketMessage(sent[0]?.msg, third.id, { attested: third.id });
  same("MG6 the authority accepts the attested GM's save", relayed, true);
  const bossPar = { id: "bp", type: "condition", slug: "paralyzed", parent: soloHostile.actor, async delete() {} };
  soloHostile.actor.system.attributes = { hp: { value: 50 } };
  const relayRes = await Combat.enforceSoloConditionGuardrail(bossPar, startCombat);
  same("MG6 an Incapacitation crit fail rolled on another GM's client bypasses the cap", relayRes?.bypassedCap, true);

  game.combat = null;
  globalThis.ChatMessage = prevCM;
  globalThis.ui = prevUi;
  globalThis.foundry = prevFoundry;
  globalThis.game = prevGame;
  globalThis.game.user = prevUser;
  globalThis.game.users = prevUsers;
  globalThis.game.socket = prevSocket;
  if (prevStream === undefined) settingsStore.delete("stream.streamUserId");
  else settingsStore.set("stream.streamUserId", prevStream);
}

/* ═══ 5b. Elite and Weak on a converted creature: the step counts once ════ */

// PF2e adds its Elite/Weak step to the stored maximum at prepare time and +2
// to Strike damage at roll time. The conversion used to fold both into the
// stored numbers as well, so an Elite converted creature carried them twice.
{
  same("PF2e HP step Elite L7", R.pf2eHpStep(7, "elite"), 20);
  same("PF2e HP step Weak L4", R.pf2eHpStep(4, "weak"), -15);
  same("PF2e HP step Weak L1/L2 (−10), L0 none", [R.pf2eHpStep(1, "weak"), R.pf2eHpStep(2, "weak"), R.pf2eHpStep(0, "weak")].join(), "-10,-10,0");
  same("PF2e HP step Elite L20 / L-1", [R.pf2eHpStep(20, "elite"), R.pf2eHpStep(-1, "elite")].join(), "30,10");
  const step10 = R.twHpStep(175, 10, "elite");
  same("Trueworld step = converted Elite less converted plain", step10, R.convertMonsterHp(175, 10, { adjustment: "elite" }) - R.convertMonsterHp(175, 10));
  ok("Trueworld step is smaller than PF2e's above level 1", step10 > 0 && step10 < R.pf2eHpStep(10, "elite"));
  same("Trueworld step at level 1 is PF2e's (nothing scales)", R.twHpStep(20, 1, "elite"), 10);

  const eliteDragon = {
    type: "npc",
    system: {
      details: { level: { value: 10 } },
      attributes: { adjustment: "elite", ac: { value: 32 }, hp: { max: 175, value: 195 } },
      saves: { fortitude: { value: 23 } }, perception: { mod: 22 },
    },
    items: [{ _id: "claw", type: "melee", system: { bonus: { value: 25 }, damageRolls: { r0: { damage: "2d8+9" } } } }],
  };
  const ePlan = R.buildActorConversionPlan(eliteDragon, { adjustment: "elite" });
  const plainPlan = R.buildActorConversionPlan({ ...eliteDragon, system: { ...eliteDragon.system, attributes: { ...eliteDragon.system.attributes, adjustment: null, hp: { max: 175, value: 175 } } } });
  same("Elite stores the plain HP conversion", ePlan.actorUpdate["system.attributes.hp.max"], plainPlan.actorUpdate["system.attributes.hp.max"]);
  same("Elite at full stays full on the corrected maximum", ePlan.actorUpdate["system.attributes.hp.value"], ePlan.actorUpdate["system.attributes.hp.max"] + step10);
  same("Elite stores the plain Strike damage (PF2e adds its +2)", ePlan.itemUpdates[0]["system.damageRolls"].r0.damage, plainPlan.itemUpdates[0]["system.damageRolls"].r0.damage);
  const hurt = R.buildActorConversionPlan({ ...eliteDragon, system: { ...eliteDragon.system, attributes: { ...eliteDragon.system.attributes, hp: { max: 175, value: 40 } } } }, { adjustment: "elite" });
  same("a wounded Elite keeps its Hit Points", hurt.actorUpdate["system.attributes.hp.value"], 40);

  // The repair: matches what the old conversion wrote, exactly, and nothing else.
  const backup = ePlan.rawBackup;
  const bakedMax = R.convertMonsterHp(175, 10, { adjustment: "elite" });
  const bakedDmg = R.convertDamage({ branchHint: "mobStrike", level: 10, formula: "2d8+9", adjustment: "elite" }).formula;
  const fix = R.bakedAdjustmentRepair({ rawBackup: backup, adjustment: "elite", stored: { max: bakedMax, value: bakedMax, items: [{ _id: "claw", damageRolls: { r0: { damage: bakedDmg } } }] } });
  same("repair: the maximum goes to the plain conversion", fix?.actorUpdate["system.attributes.hp.max"], plainPlan.actorUpdate["system.attributes.hp.max"]);
  same("repair: a creature at full stays full", fix?.actorUpdate["system.attributes.hp.value"], plainPlan.actorUpdate["system.attributes.hp.max"] + step10);
  same("repair: the Strike's first roll loses the baked +2", fix?.itemUpdates?.[0]?.["system.damageRolls.r0.damage"], plainPlan.itemUpdates[0]["system.damageRolls"].r0.damage);
  same("repair: a repaired creature is left alone", R.bakedAdjustmentRepair({ rawBackup: backup, adjustment: "elite", stored: { max: fix.actorUpdate["system.attributes.hp.max"], value: 1, items: [{ _id: "claw", damageRolls: { r0: { damage: fix.itemUpdates[0]["system.damageRolls.r0.damage"] } } }] } }), null);
  same("repair: a creature made Elite after converting is left alone", R.bakedAdjustmentRepair({ rawBackup: plainPlan.rawBackup, adjustment: "elite", stored: { max: plainPlan.actorUpdate["system.attributes.hp.max"], value: 5, items: [] } }), null);
  same("repair: nothing for a plain creature converted plain", R.bakedAdjustmentRepair({ rawBackup: backup, adjustment: null, stored: { max: plainPlan.actorUpdate["system.attributes.hp.max"], items: [] } }), null);
  const switched = R.bakedAdjustmentRepair({ rawBackup: backup, adjustment: null, stored: { max: bakedMax, value: bakedMax, items: [{ _id: "claw", damageRolls: { r0: { damage: bakedDmg } } }] } });
  same("repair: baked as Elite and switched to normal since: plain again, full", [switched?.actorUpdate["system.attributes.hp.max"], switched?.actorUpdate["system.attributes.hp.value"], switched?.itemUpdates?.length].join(), [plainPlan.actorUpdate["system.attributes.hp.max"], plainPlan.actorUpdate["system.attributes.hp.max"], 1].join());
  // A Weak creature at level 5 was converted with Elite's band (−20, not PF2e's −15).
  const weakRaw = { level: 5, hp: { max: 75 }, items: [] };
  const wfix = R.bakedAdjustmentRepair({ rawBackup: weakRaw, adjustment: "weak", stored: { max: Math.max(4, R.rhu((75 - 20) * R.sHp(5))), value: 1, items: [] } });
  same("repair: a Weak creature converted with the old band is found", wfix?.actorUpdate?.["system.attributes.hp.max"], R.convertMonsterHp(75, 5));
  // A full Weak creature's old value write was clamped by PF2e's own step, below the old maximum.
  const oldWeakMax = Math.max(4, R.rhu((75 - 20) * R.sHp(5)));
  const fullWeak = R.bakedAdjustmentRepair({ rawBackup: weakRaw, adjustment: "weak", stored: { max: oldWeakMax, value: oldWeakMax - 15, items: [] } });
  same("repair: a Weak creature that was full is full again", fullWeak?.actorUpdate?.["system.attributes.hp.value"], R.convertMonsterHp(75, 5) + R.twHpStep(75, 5, "weak"));
  same("Weak at level 5 is PF2e's −15", R.convertMonsterHp(75, 5, { adjustment: "weak" }), R.convertMonsterHp(60, 5));
  ok("repair: a GM edit to the maximum is never overwritten", R.bakedAdjustmentRepair({ rawBackup: backup, adjustment: "elite", stored: { max: bakedMax + 7, value: 3, items: [] } }) === null);

  // Prepare time: PF2e's +20 becomes Trueworld's step, on the prepared data only.
  const prevGame = globalThis.game;
  globalThis.game = { ...(prevGame ?? {}), i18n: { localize: (k) => (k.endsWith("EliteLabel") ? "Elite" : k.endsWith("WeakLabel") ? "Weak" : k), format: (k, d) => `Base ${d.base}` } };
  const plain = plainPlan.actorUpdate["system.attributes.hp.max"];
  const eliteMod = { label: "Elite", modifier: 20, enabled: true };
  const prepared = {
    type: "npc",
    _source: { system: { details: { level: { value: 10 } } } },
    flags: { "gluniverse-foundry-modules": { tw: { state: { sourceState: "converted", rawBackup: backup } } } },
    system: { attributes: { adjustment: "elite", hp: { base: plain, max: plain + 20, value: plain + 20, totalModifier: 20, modifiers: [eliteMod], breakdown: "", thresholds: [] } } },
  };
  prepared.flags.pf2e = { rollOptions: { all: { [`hp-remaining:${plain + 20}`]: true, "hp-percent:100": true } } };
  Actors.correctAdjustedHp(prepared);
  const ro = prepared.flags.pf2e.rollOptions.all;
  ok("the Hit Point roll options follow the corrected numbers", !ro[`hp-remaining:${plain + 20}`] && ro[`hp-remaining:${plain + step10}`] === true && ro["hp-percent:100"] === true);
  same("a troop's thresholds follow the corrected maximum", prepared.system.attributes.hp.thresholds.map((t) => t.hp).join(), [plain + step10, Math.floor(((plain + step10) * 2) / 3), Math.floor((plain + step10) / 3)].join());
  same("prepared Elite maximum = plain + Trueworld's step", prepared.system.attributes.hp.max, plain + step10);
  same("prepared value clamps to the corrected maximum", prepared.system.attributes.hp.value, plain + step10);
  // Weak: PF2e cut the value to its own (lower) maximum before Trueworld raised it.
  const weakStep = R.twHpStep(175, 10, "weak");
  const weakMod = { label: "Weak", modifier: -20, enabled: true };
  const weak = {
    type: "npc",
    _source: { system: { details: { level: { value: 10 } }, attributes: { hp: { value: plain + weakStep } } } },
    flags: prepared.flags,
    system: { attributes: { adjustment: "weak", hp: { base: plain, max: plain - 20, value: plain - 20, totalModifier: -20, modifiers: [weakMod], breakdown: "" } } },
  };
  Actors.correctAdjustedHp(weak);
  same("prepared Weak maximum = plain + Trueworld's (smaller) step", weak.system.attributes.hp.max, plain + weakStep);
  same("a full Weak creature is full again once the maximum is raised", weak.system.attributes.hp.value, plain + weakStep);
  same("the sheet's breakdown names Trueworld's step", eliteMod.modifier, step10);
  const unconverted = { ...prepared, flags: {}, system: { attributes: { adjustment: "elite", hp: { max: 195, value: 195, modifiers: [] } } } };
  Actors.correctAdjustedHp(unconverted);
  same("an unconverted Elite keeps PF2e's step", unconverted.system.attributes.hp.max, 195);
  globalThis.game = prevGame;
  const actorsSrc = read(`${FEATURE}/actors.mjs`);
  ok("conversion and revert write the value past PF2e's own-step clamp", (actorsSrc.match(/"system\.attributes\.hp\.value": (targetHpVal|restoreVal|value) \}, \{ twInternal: true, allowHPOverage: true \}/g) ?? []).length === 3);
  ok("the repair walks unlinked tokens after the world actors", /game\.scenes\?\.contents[\s\S]{0,120}!t\.actorLink[\s\S]{0,200}\[\.\.\.\(game\.actors\?\.contents \?\? \[\]\), \.\.\.unlinked\]/.test(actorsSrc));
  ok("NPC prepare and applyAdjustment are wrapped", /documentClasses\.npc\.prototype\.prepareDerivedData", prepareNpcDerivedWrapper/.test(actorsSrc) && /documentClasses\.npc\.prototype\.applyAdjustment", applyAdjustmentWrapper/.test(actorsSrc));
  ok("the repair runs once per ready, on the active GM", /isActiveGM\(\)\) \{\s*actors\.repairBakedAdjustments\(\)/.test(read(`${FEATURE}/index.mjs`)));
}

/* ═══ 5c. Imports, items added later and level changes on a converted creature */

// Three ways a converted creature used to end up half converted: Stat Block
// Import created it before its items (the createActor hook converted an empty
// creature), an item added after conversion kept its printed numbers, and a
// level change left every number scaled for the old level.
{
  const isPlain = (v) => v && typeof v === "object" && !Array.isArray(v);
  // Foundry's update semantics where they matter: dotted keys, nested objects
  // MERGE, arrays replace, and a `==key` (v13) is a forced replacement.
  const mergeAt = (target, key, value) => {
    if (key.startsWith("==")) { target[key.slice(2)] = structuredClone(value); return; }
    if (isPlain(value) && isPlain(target[key])) { for (const [k, v] of Object.entries(value)) mergeAt(target[key], k, v); return; }
    target[key] = isPlain(value) ? (() => { const o = {}; for (const [k, v] of Object.entries(value)) mergeAt(o, k, v); return o; })() : structuredClone(value);
  };
  const apply = (doc, upd) => {
    for (const [path, value] of Object.entries(upd)) {
      if (path === "_id") continue;
      const parts = path.split(".");
      let cur = doc;
      for (const p of parts.slice(0, -1)) cur = isPlain(cur[p]) ? cur[p] : (cur[p] = {});
      mergeAt(cur, parts.at(-1), value);
    }
  };
  class FakeItem {
    constructor(actor, data) { this.parent = actor; this._data = structuredClone(data); }
    get id() { return this._data._id; }
    get _source() { return this._data; }
    get type() { return this._data.type; }
    get system() { return this._data.system; }
    toObject() { return structuredClone(this._data); }
  }
  class FakeActor {
    constructor(data) {
      this._data = structuredClone({ flags: {}, ...data, items: [] });
      this.type = data.type;
      this.name = "Fake";
      this.uuid = `Actor.${Math.random()}`;
      this.items = new Map();
      this.writes = [];
      for (const it of data.items ?? []) this.addItem(it);
    }
    get _source() { return this._data; }
    get system() { return this._data.system; }
    get flags() { return this._data.flags; }
    addItem(data) { const it = new FakeItem(this, data); this.items.set(it.id, it); return it; }
    toObject() { return { ...structuredClone(this._data), items: [...this.items.values()].map((i) => i.toObject()) }; }
    async update(upd, opts) { this.writes.push(opts ?? {}); apply(this._data, upd); }
    async updateEmbeddedDocuments(_type, list, opts) { this.writes.push(opts ?? {}); for (const u of list) { const it = this.items.get(u._id); if (it) apply(it._data, u); } }
  }
  const tw = (a) => Actors.actorState(a);
  const ac = (a) => a.system.attributes.ac.value;
  const claw = (a) => a.items.get("claw").system;
  const dragonData = () => ({
    type: "npc",
    system: {
      details: { level: { value: 10 } },
      attributes: { ac: { value: 30 }, hp: { max: 175, value: 175 }, resistances: [{ type: "fire", value: 10 }] },
      saves: { fortitude: { value: 21 }, reflex: { value: 19 }, will: { value: 18 } },
      perception: { mod: 20 },
    },
    items: [
      { _id: "claw", type: "melee", system: { bonus: { value: 23 }, damageRolls: { r0: { damage: "2d8+9" } } } },
      { _id: "breath", type: "action", system: { traits: { value: ["area"] }, description: { value: "DC 29 basic Reflex. Deals @Damage[11d6[fire]] in a 30-foot cone." } } },
    ],
  });

  // The per-item rule is one helper, and the whole creature's plan uses it.
  const whole = R.buildActorConversionPlan(dragonData());
  const one = R.buildItemConversionPlan(dragonData().items[0], 10);
  same("an item's own plan is the creature plan's row", JSON.stringify(one.update), JSON.stringify(whole.itemUpdates.find((u) => u._id === "claw")));
  same("an item's own backup is the creature backup's row", JSON.stringify(one.backup), JSON.stringify(whole.rawBackup.items.find((b) => b._id === "claw")));
  same("an item with nothing to convert has no plan", R.buildItemConversionPlan({ _id: "x", type: "equipment", system: {} }, 10), null);
  ok("level 1 strips a Strike's bonus but leaves its damage", (() => { const p = R.buildItemConversionPlan(dragonData().items[0], 1); return p.update["system.bonus.value"] === 22 && !("system.damageRolls" in p.update); })());

  // 1. Stat Block Import: created deferred, converted after the items.
  const imported = new FakeActor({ ...dragonData(), items: [] });
  await Actors.onCreateActor(imported, { twDeferConvert: true }, "gm");
  same("an import created with twDeferConvert is not converted before its items", tw(imported)?.sourceState ?? "raw", "raw");
  for (const it of dragonData().items) await Actors.onCreateItem(imported.addItem(it), {}, "gm");
  same("the import's items are not converted one by one on a raw creature", claw(imported).bonus.value, 23);
  same("convertImported converts the whole creature", await Actors.convertImported(imported), true);
  same("an imported creature's Strike is converted with it", [claw(imported).bonus.value, claw(imported).damageRolls.r0.damage].join(), "13,1d8+6");
  same("an imported creature's backup holds its items", tw(imported).rawBackup.items.length, 2);
  same("convertImported never converts twice", await Actors.convertImported(imported), false);

  const sbi = read("scripts/features/statsblock-import/importer.js");
  ok("the importer creates with twDeferConvert and converts after importItems", /Actor\.create\(actorData, \{[^}]*twDeferConvert: true[^}]*\}\);\s*const failures = await importItems\([^)]*\);\s*try \{\s*await trueworldApi\(\)\?\.convertImported\?\.\(actor\)/.test(sbi));
  ok("the importer's update path writes inside withPrintedNumbers", /tw\.withPrintedNumbers\(actor, write\)/.test(sbi) && /async #writeUpdate\(actor\) \{[\s\S]*?await actor\.update\(actorData\);[\s\S]*?importItems\(actor/.test(sbi));
  ok("the API exposes both import seams", /convertImported: \(actor\)/.test(read(`${FEATURE}/index.mjs`)) && /withPrintedNumbers: \(actor, write\)/.test(read(`${FEATURE}/index.mjs`)));

  // Update existing: printed numbers written over a converted creature.
  const upd = new FakeActor(dragonData());
  await Actors.convertActor(upd, { quiet: true });
  await Actors.withPrintedNumbers(upd, async () => {
    same("the update is written over the printed creature", ac(upd), 30);
    await upd.update({ "system.attributes.ac.value": 32, "system.details.level.value": 11 });
    await Actors.onCreateItem(upd.addItem({ _id: "bite", type: "melee", system: { bonus: { value: 24 }, damageRolls: { r0: { damage: "3d10+12" } } } }), {}, "gm");
  });
  same("an updated creature is converted again at its new level", [ac(upd), tw(upd).sourceState, tw(upd).rawBackup.level].join(), "21,converted,11");
  same("its backup holds the new printed AC", R.buildActorRevertPlan(tw(upd).rawBackup).actorUpdate["system.attributes.ac.value"], 32);
  same("an item the update added is converted once", upd.items.get("bite").system.bonus.value, 13);

  // 2. An item added to a converted creature.
  const added = new FakeActor(dragonData());
  await Actors.convertActor(added, { quiet: true });
  const spikes = added.addItem({ _id: "spikes", type: "melee", system: { bonus: { value: 22 }, damageRolls: { r0: { damage: "2d8+9" } } } });
  const caster = added.addItem({ _id: "casting", type: "spellcastingEntry", system: { spelldc: { value: 22, dc: 30 } } });
  await Actors.onCreateItem(spikes, { twInternal: true }, "gm");
  same("an item Trueworld itself created is left alone", spikes.system.bonus.value, 22);
  await Actors.onCreateItem(spikes, {}, "someone-else");
  same("only the creating GM converts an item", spikes.system.bonus.value, 22);
  await Actors.onCreateItem(spikes, {}, "gm");
  await Actors.onCreateItem(caster, {}, "gm");
  same("a Strike added after conversion is converted", [spikes.system.bonus.value, spikes.system.damageRolls.r0.damage].join(), "12,1d8+6");
  same("a spellcasting entry added after conversion is converted", [caster.system.spelldc.value, caster.system.spelldc.dc].join(), "12,20");
  same("an item is never converted twice", await Actors.convertAddedItem(added, spikes), false);
  same("its printed values are in the backup", tw(added).rawBackup.items.find((b) => b._id === "spikes")?.bonus, 22);
  // Dragged from one converted creature to another: it carries the mark and its converted numbers.
  const other = new FakeActor(dragonData());
  await Actors.convertActor(other, { quiet: true });
  const dragged = other.addItem({ ...spikes.toObject(), _id: "dragged" });
  await Actors.onCreateItem(dragged, {}, "gm");
  same("a converted item dragged onto another converted creature is not converted again", dragged.system.bonus.value, 12);
  same("the mark is set on conversion and cleared on revert", [R.buildItemConversionPlan({ _id: "x", type: "melee", system: { bonus: { value: 20 } } }, 10).update[R.ITEM_MARK], R.buildActorRevertPlan({ items: [{ _id: "x", bonus: 20 }] }).itemUpdates[0][R.ITEM_MARK]].join(), "true,false");
  const manual = new FakeActor(dragonData());
  await Actors.convertActor(manual, { quiet: true });
  await Actors.setOverrideMode(manual, "manual");
  const hand = manual.addItem({ _id: "hand", type: "melee", system: { bonus: { value: 22 }, damageRolls: {} } });
  await Actors.onCreateItem(hand, {}, "gm");
  same("a manual creature's new item is left to the GM", hand.system.bonus.value, 22);
  await Actors.revertActor(added, { quiet: true });
  same("revert restores an item added after conversion", [spikes.system.bonus.value, spikes.system.damageRolls.r0.damage, caster.system.spelldc.dc].join(), "22,2d8+9,30");

  // 3. A level change on a converted creature.
  const lv = new FakeActor(dragonData());
  await Actors.convertActor(lv, { quiet: true });
  await lv.update({ "system.details.level.value": 5 }, { twInternal: true });
  await Actors.onUpdateActorLevel(lv, { system: { details: { level: { value: 5 } } } }, { twInternal: true });
  same("a Trueworld write never triggers a rebuild", tw(lv).rawBackup.level, 10);
  await Actors.onUpdateActorLevel(lv, { system: { details: { level: { value: 5 } } } }, {});
  same("a level change rebuilds from the printed numbers", [ac(lv), lv.system.attributes.hp.max, lv.system.attributes.hp.value, tw(lv).rawBackup.level, tw(lv).sourceState].join(), [25, R.convertMonsterHp(175, 5), R.convertMonsterHp(175, 5), 5, "converted"].join());
  same("a rebuilt Strike is scaled for the new level", [claw(lv).bonus.value, claw(lv).damageRolls.r0.damage].join(), [18, R.convertDamage({ branchHint: "mobStrike", level: 5, formula: "2d8+9", adjustment: "none" }).formula].join());
  same("a rebuilt ability is scaled for the new level", lv.items.get("breath").system.description.value, R.buildItemConversionPlan(dragonData().items[1], 5).update["system.description.value"]);
  same("the rebuilt backup still holds the printed numbers", [tw(lv).rawBackup.hp.max, R.buildActorRevertPlan(tw(lv).rawBackup).actorUpdate["system.attributes.ac.value"], tw(lv).rawBackup.items.find((b) => b._id === "claw").damageRolls.r0.damage].join(), "175,30,2d8+9");
  await lv.update({ "system.details.level.value": 0 });
  await Actors.onUpdateActorLevel(lv, { system: { details: { level: { value: 0 } } } }, {});
  same("to level 0, the paths no longer stripped are printed again", [ac(lv), claw(lv).bonus.value, claw(lv).damageRolls.r0.damage, lv.system.attributes.hp.max].join(), "30,23,2d8+9,175");
  same("the level 0 backup is a replacement, not a merge", Object.keys(R.buildActorRevertPlan(tw(lv).rawBackup).actorUpdate).filter((k) => k.startsWith("system.saves") || k.startsWith("system.attributes.ac")).length, 0);
  await Actors.revertActor(lv, { quiet: true });
  same("revert after two rebuilds is the printed creature", [ac(lv), lv.system.attributes.hp.max, claw(lv).bonus.value].join(), "30,175,23");
  const hurt = new FakeActor(dragonData());
  await Actors.convertActor(hurt, { quiet: true });
  await hurt.update({ "system.attributes.hp.value": 30, "system.details.level.value": 12 });
  await Actors.onUpdateActorLevel(hurt, { "system.details.level.value": 12 }, {});
  same("a wounded creature keeps its Hit Points across a rebuild", [hurt.system.attributes.hp.value, tw(hurt).rawBackup.level].join(), "30,12");
  ok("the rebuild is wired on updateActor", /Hooks\.on\("updateActor", actors\.onUpdateActorLevel\)/.test(read(`${FEATURE}/index.mjs`)) && /Hooks\.on\("createItem", actors\.onCreateItem\)/.test(read(`${FEATURE}/index.mjs`)));
}

/* ═══ 6. Lang, View Rendering/XSS, CSS Ink-and-Signal, Purity & module.json */

const lang = json("lang/trueworld.en.json");
const langKeys = new Set(Object.keys(lang));
for (const k of langKeys) {
  ok(`lang ${k} namespaced`, k.startsWith("GLTW."));
  ok(`lang ${k} not a head`, ![...langKeys].some((o) => o.startsWith(`${k}.`)), "key heads another key");
}

for (const f of readdirSync(join(ROOT, FEATURE))) {
  if (!f.endsWith(".mjs")) continue;
  const s = read(`${FEATURE}/${f}`);
  for (const m of s.matchAll(/["'`](GLTW\.[A-Za-z0-9_.-]+[A-Za-z0-9_])["'`]/g)) {
    ok(`lang key ${m[1]} in ${f}`, langKeys.has(m[1]));
  }
}
for (const [family, keys] of Object.entries(V.DYNAMIC_KEYS ?? {})) {
  for (const k of keys) ok(`lang dynamic ${family} ${k}`, langKeys.has(k));
}

// Render every view surface with hostile XSS payload and verify escaping & key resolution
{
  const t = (k, d) => {
    if (!langKeys.has(k)) fail(`view asked for missing key ${k}`);
    let s = lang[k] ?? k;
    for (const [n, v] of Object.entries(d ?? {})) s = s.replaceAll(`{${n}}`, String(v));
    return s;
  };
  const evil = `<img src=x onerror=alert(1)>`;
  const encRated = R.rateEncounter({
    pcs: [{ id: "p1", name: evil, level: 5 }],
    enemies: [{ id: "e1", name: evil, level: 10, count: 1, apex: true }],
  });
  const baseModels = {
    encounter: V.windowHTML({
      tab: "encounter",
      setupProblems: true,
      encounter: {
        source: "combat",
        pcs: [{ id: "p1", name: evil, level: 5, hp: 31, maxHp: 31, ac: 19 }],
        retainers: [{ id: "r1", name: evil, level: 3 }],
        retainerCap: 4,
        enemies: [{ id: "e1", name: evil, level: 10, count: 1, adjustment: "none", apex: true, pr: 66, editable: true, queuedSignature: null }],
        rated: encRated,
        dangerFlags: R.dangerFlagsForParty([{ id: "p1", name: evil, level: 5, currentHp: 31, ac: 19 }], [{ name: evil, level: 10, avgStrike: 18, avgArea: 21, attack: 16 }]),
        partyManual: "",
      },
    }, { t }),
    convert: V.windowHTML({
      tab: "convert",
      setupProblems: false,
      convert: {
        unconvertedCount: 3,
        formula: "11d6",
        level: 10,
        branch: "mobArea",
        previewResult: "6d6",
        troop: { indivHp: 53, indivPr: 24, indivAvgDmg: 8.8, count: 4, result: R.composeTroop({ indivHp: 53, indivPr: 24, indivAvgDmg: 8.8, count: 4 }) },
        economy: { rawGp: 1000, sourceLevel: 10, silverStandard: false, permPrice: 122, consPrice: 61, hoardCoins: 122 },
      },
    }, { t }),
    expedition: V.windowHTML({
      tab: "expedition",
      setupProblems: false,
      expedition: {
        site: "dungeon",
        turns: 6,
        lastRoll: { die: 1, outcome: "encounter" },
        campExposed: false,
        pcs: [{ id: "p1", name: evil, trauma: 2 }],
        surgeryTargetId: "p1",
        campSurgeryDegree: "success",
      },
    }, { t }),
    chase: V.windowHTML({
      tab: "chase",
      setupProblems: false,
      chase: {
        active: true,
        round: 2,
        dc: 16,
        cumulativeSuccesses: 2,
        participants: [{ id: "p1", name: evil, acted: false, downed: false, carried: false }],
        evalState: R.evaluateChaseState({ round: 2, totalPcs: 4, cumulativeSuccesses: 2, downedUncarried: 0, unactedConscious: 2 }),
      },
    }, { t }),
    setup: V.windowHTML({
      tab: "setup",
      setupProblems: true,
      setup: {
        pwol: { enabled: false, ok: false, modifiers: C.PWOL.modifiers.map(([key, want], i) => ({ key, rank: C.RANKS[i], value: 0, want, ok: false })) },
        conflicts: [{ id: "level-ground", title: evil }],
        unconverted: 2,
        events: [{ eventId: "ev-1", label: evil, timestamp: Date.now(), snapshots: [{ documentUuid: "Actor.p1" }] }],
      },
    }, { t }),
    pcPanel: V.pcPanelHTML({
      name: evil, level: 10, lvt: 4, halfLvt: 2, baseMaxHp: 76, drainedMaxHp: 76, ceiling: 60, currentHp: 50,
      trauma: 2, traumaDoomed: 0, effectiveDoomed: 0, penaltyAcSave: 0, penaltySpeed: 0,
      armorWeight: "medium", armorPotency: 1, mediumCritBuffer: 6, heavySpRes: 0, isGM: true, canEdit: true,
    }, { t }),
    npcPanel: V.npcPanelHTML({
      name: evil, level: 14, converted: true, overrideMode: "auto", apex: true, isTroop: false, isGM: true,
      queuedSignature: { templateId: "breath", area: "30-ft cone", formula: "4d6+8" },
      parts: [{ uid: "pt1", id: "mobility", threshold: 36, damageTaken: 12, broken: false, carapaceResDrop: 6 }],
    }, { t }),
    trackerStrip: V.trackerStripHTML({ ...encRated, soloActive: true, apexCount: 1, hasQueuedSignature: true }, { t }),
    cardTrauma: V.cardHTML("trauma", { name: evil, eventId: "ev-1", reason: "severeBlow", trauma: 2, ceiling: 60, overflow: false, effectiveDoomed: 0 }, { t }),
    cardRest: V.cardHTML("rest", { site: "haven", rows: [{ name: evil, hp: 76, ceiling: 76, trauma: 0, drained: 0 }] }, { t }),
    cardPart: V.cardHTML("partBroken", { boss: evil, partId: "carapace", resDrop: 6 }, { t }),
    cardTelegraph: V.cardHTML("telegraph", { boss: evil, bossUuid: "Actor.b1", templateId: "breath", area: "30-ft cone", formula: "4d6+8" }, { t }),
    cardUndo: V.cardHTML("undo", { label: evil, downstream: [{ eventId: "ev-2", label: evil }] }, { t }),
  };

  for (const [name, html] of Object.entries(baseModels)) {
    ok(`render ${name} non-empty`, typeof html === "string" && html.length > 20);
    ok(`render ${name} escapes XSS`, !html.includes("<img src=x"), "unescaped HTML");
    ok(`render ${name} no undefined/NaN`, !/\bundefined\b|\bNaN\b|\[object Object\]/.test(html));
    ok(`render ${name} no raw key`, !/GLTW\./.test(html));
  }
}

// The PC strip is compact: no stat tiles or display numbers, Doomed and TD only when on,
// and the button row holds the owner's actions only (the GM's −1/+1 sits by the pips).
{
  const tk = (k) => k;
  const pc = (over) => V.pcPanelHTML({
    actorId: "pc", level: 8, lvt: 4, halfLvt: 2, baseMaxHp: 76, drainedMaxHp: 76, ceiling: 76, hp: 60,
    trauma: 0, traumaDoomed: 0, effectiveDoomed: 0, drained: 0, armorWeight: "medium", armorPotency: 1, isGM: true, canEdit: true, ...over,
  }, { t: tk });
  const calm = pc({});
  ok("PC strip draws no stat tiles", !/gltw-stat\b|gltw-big/.test(calm));
  ok("PC strip hides Doomed, TD, penalty and Drained at 0", !/GLTW\.panel\.(effDoomed|td|penalty|drained)/.test(calm));
  ok("PC strip still prints LvT and ½ LvT", /GLTW\.panel\.lvt/.test(calm) && /GLTW\.panel\.halfLvt/.test(calm));
  ok("PC strip hides the Base Max note when the ceiling is the base", !/<small>GLTW\.panel\.baseMax/.test(calm));
  const hurt = pc({ trauma: 5, traumaDoomed: 1, effectiveDoomed: 1, drained: 1, drainedMaxHp: 68, ceiling: 40 });
  for (const k of ["effDoomed", "td", "penalty", "drained"]) ok(`PC strip tags ${k} when it is on`, hurt.includes(`GLTW.panel.${k}`));
  ok("PC strip shows the Base Max note under a lowered ceiling", /<small>GLTW\.panel\.baseMax/.test(hurt));
  const actionsRow = (html) => (html.match(/<div class="gltw-pc-row gltw-pc-actions">([\s\S]*?)<\/div>/)?.[1] ?? "");
  ok("PC strip: the GM's Trauma pair sits in the readout, not the button row", /gltw-pc-read[\s\S]*data-tw-action="addTrauma"/.test(calm) && !/addTrauma/.test(actionsRow(calm)));
  ok("PC strip: no button row for a viewer with no own action", !/gltw-pc-actions/.test(pc({ isGM: false, canEdit: false })));
}

// CSS Ink-and-Signal contract check
{
  const css = read("styles/trueworld.css");
  const body = css.replace(/\/\*[\s\S]*?\*\//g, "");
  ok("css no :root", !/(^|[\s,}]):root\b/.test(body));
  ok("css no raw hex", !/#[0-9a-fA-F]{3,8}\b/.test(body));
  ok("css no raw rgba veil", !/rgba?\(\s*\d/.test(body));
  ok("css no @font-face", !/@font-face/.test(body));
  ok("css no @import", !/@import/.test(body));
  ok("css no prefers-reduced-motion", !/prefers-reduced-motion/.test(body));
  ok("css no raw durations", !/\b\d+(\.\d+)?m?s\b(?![^;]*var\(--gl-d)/.test(body.replace(/var\([^)]*\)/g, "")));
  ok("css no raw easings", !/\b(ease-in-out|ease-out|ease-in)\b/.test(body.replace(/var\([^)]*\)/g, "")));
  ok("css keyframes prefixed gltw-", [...body.matchAll(/@keyframes\s+([\w-]+)/g)].every((m) => m[1].startsWith("gltw-")));
  ok("css no foundation --gl-* declarations", ![...body.matchAll(/(--gl-(?!tw)[a-z][\w-]*)\s*:/g)].length);
  const px = [...body.matchAll(/font(?:-size)?:[^;]*?\b(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]));
  ok("css text >= 11px", px.every((n) => n >= 11), `found: ${px.join(",")}`);
  const varsUsed = new Set([...body.matchAll(/var\((--gltw-[\w-]+)/g)].map((m) => m[1]));
  const varsDecl = new Set([...body.matchAll(/(--gltw-[\w-]+)\s*:/g)].map((m) => m[1]));
  for (const v of varsUsed) {
    ok(`css ${v} declared`, varsDecl.has(v) || v === "--gltw-fill" || v === "--gltw-part-fill");
  }
}

// Purity, suite rules & module.json
{
  for (const f of ["constants.mjs", "rules.mjs", "pc-rules.mjs", "view.mjs"]) {
    const src = read(`${FEATURE}/${f}`).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    ok(`${f} is pure`, !/\b(game|canvas|foundry|ui|Hooks|CONFIG|document|window|fromUuid|fromUuidSync)\b\s*[.?([]/.test(src));
  }
  for (const f of readdirSync(join(ROOT, FEATURE))) {
    if (!f.endsWith(".mjs")) continue;
    const src = read(`${FEATURE}/${f}`);
    ok(`${f} no raw game.socket`, !/game\.socket/.test(src));
    ok(`${f} no direct libWrapper.register`, !/libWrapper\.register/.test(src));
  }
  const adapter = read(`${FEATURE}/index.mjs`);
  ok("adapter settingPrefix tw.", /settingPrefix:\s*PREFIX/.test(adapter));
  ok("adapter system pf2e", /system:\s*"pf2e"/.test(adapter));
  ok("adapter defaultEnabled false", /defaultEnabled:\s*false/.test(adapter));
  ok("adapter no import-time Hooks", !/^Hooks\./m.test(adapter));
  ok("app no module-scope ApplicationV2", !/^const\s*\{[^}]*ApplicationV2[^}]*\}\s*=\s*foundry/m.test(read(`${FEATURE}/app.mjs`)));

  const mod = json("module.json");
  ok("module.json lists styles/trueworld.css", mod.styles.includes("styles/trueworld.css"));
  ok("module.json lists lang/trueworld.en.json", mod.languages.some((l) => l.path === "lang/trueworld.en.json"));
  ok("module.json removed flatfinder", !JSON.stringify(mod).includes("flatfinder"));
  ok("module.json removed pf2e-flatten", !JSON.stringify(mod).includes("pf2e-flatten"));
  for (const p of [...mod.styles, ...mod.esmodules, ...mod.languages.map((l) => l.path)]) {
    ok(`module.json path exists: ${p}`, existsSync(join(ROOT, p)));
  }
}

/* ═══ 10. PC Rules Automation (§1.2 · §1.4 · §1.5 · §1.6 · §7.1) — PF2e 8.7.0 shapes ═══ */

const PR = await imp(`${FEATURE}/pc-rules.mjs`);
const PC = await imp(`${FEATURE}/pc-automation.mjs`);
const IN = await imp(`${FEATURE}/inline.mjs`);

// ── 10a. §1.2 LvT / Half-LvT substitution on the formula shapes PF2e 8.7.0's packs actually ship ──
{
  const sub = (f, o = {}) => PR.substituteLevelTokens(f, { level: 10, originLevel: 20, ...o });
  // Lv 10: LvT 4, Half-LvT 2. Origin Lv 20: LvT 8, Half-LvT 4.
  same("LvT heritage max(1,floor(L/2))", sub("max(1,floor(@actor.level/2))"), "2");
  same("LvT max(floor(L/2),1)", sub("max(floor(@actor.level/2),1)"), "2");
  same("LvT floor(L / 2) spaced", sub("floor(@actor.level / 2)"), "2");
  same("LvT ceil(L/2)", sub("ceil(@actor.level/2)*8"), "2*8");
  same("LvT bare level", sub("@actor.level"), "4");
  same("LvT level + 3", sub("@actor.level + 3"), "4 + 3");
  same("LvT 2*level", sub("2*@actor.level"), "2*4");
  same("LvT instinct-style 3 + half", sub("3 + floor(@actor.level / 2)"), "3 + 2");
  same("LvT Rage Temp HP level + Con", sub("@actor.level + @actor.abilities.con.mod"), "4 + @actor.abilities.con.mod");
  same("LvT system path", sub("@actor.system.details.level.value + 1"), "4 + 1");
  same("LvT unary minus healing penalty", sub("-@actor.level*@actor.conditions.cursebound.value"), "-4*@actor.conditions.cursebound.value");
  same("LvT Champion's Resistance origin", sub("@item.origin.level+2"), "8+2");
  same("LvT Amulet's Abeyance origin", sub("2 + @item.origin.level"), "2 + 8");
  same("LvT gate untouched (ternary/gte)", sub("ternary(gte(@actor.level,15),15,ternary(gte(@actor.level,10),10,5))"), "ternary(gte(@actor.level,15),15,ternary(gte(@actor.level,10),10,5))");
  same("LvT match/btwn gate untouched", sub("match(when(btwn(@actor.level, 8, 10), 4), when(gte(@actor.level, 15), 8))"), "match(when(btwn(@actor.level, 8, 10), 4), when(gte(@actor.level, 15), 8))");
  same("LvT /4 step untouched", sub("min(floor(@actor.level/4),5)"), "min(floor(@actor.level/4),5)");
  same("LvT (L-1)/4 step untouched", sub("floor((@actor.level -1)/4)"), "floor((@actor.level -1)/4)");
  same("LvT (L)/3 untouched", sub("(@actor.level)/3"), "(@actor.level)/3");
  same("LvT nested (L-6)/2 untouched", sub("10 + (ceil((@actor.level - 6)/2) * 5)"), "10 + (ceil((@actor.level - 6)/2) * 5)");
  same("LvT level/selection untouched", sub("floor(@actor.level/@item.flags.system.rulesSelections.outcome) + 1"), "floor(@actor.level/@item.flags.system.rulesSelections.outcome) + 1");
  same("LvT @item.level only when opted in", sub("@actor.level + @item.level", { itemLevel: 10 }), "4 + @item.level");
  same("LvT @item.level opted in (Thermal Nimbus)", sub("@actor.level + @item.level", { itemLevel: 10, includeItemLevel: true }), "4 + 4");
  same("LvT numbers pass through", PR.substituteLevelTokens(5, { level: 10 }), 5);
  // §1.2 table: LvT 1..8 / Half-LvT 1..4 across Lv 1..20
  for (const [L, lv, half] of [[1, 1, 1], [2, 1, 1], [3, 2, 1], [5, 2, 1], [6, 3, 1], [8, 4, 2], [10, 4, 2], [11, 5, 2], [13, 6, 3], [16, 7, 3], [18, 8, 4], [20, 8, 4]]) {
    same(`LvT bare @Lv${L}`, PR.substituteLevelTokens("@actor.level", { level: L }), String(lv));
    same(`Half-LvT @Lv${L}`, PR.substituteLevelTokens("floor(@actor.level/2)", { level: L }), String(half));
  }
}

// ── 10b. Rule-element override table driven by PF2e 8.7.0 pack JSON (exact rules copied from the packs) ──
{
  const pc = (o) => ({ actorType: "character", level: 10, features: new Set(), selections: {}, predicate: [], selectors: [], ...o });
  const ws = { hideIfDisabled: true, key: "FlatModifier", label: "PF2E.WeaponSpecialization", predicate: [{ gte: ["item:proficiency:rank", 2] }], selector: ["unarmed-damage", "weapon-damage"], slug: "weapon-specialization", value: 2 };
  const wsM = { key: "AdjustModifier", mode: "upgrade", predicate: ["item:proficiency:rank:3"], priority: 0, selectors: ["unarmed-damage", "weapon-damage"], slug: "weapon-specialization", value: 3 };
  const wsL = { ...wsM, predicate: ["item:proficiency:rank:4"], value: 4 };
  const gws = { key: "AdjustModifier", mode: "multiply", relabel: "PF2E.GreaterWeaponSpecialization", selectors: ["unarmed-damage", "weapon-damage"], slug: "weapon-specialization", value: 2 };
  const fromRule = (rule, item = {}, extra = {}) =>
    PR.ruleOverride(pc({ itemSlug: item.slug ?? "", key: rule.key, slug: rule.slug ?? null, path: rule.path ?? "", selectors: [rule.selectors ?? rule.selector ?? []].flat(), mode: rule.mode ?? null, property: rule.property ?? null, predicate: rule.predicate ?? [], field: extra.field ?? "value", value: extra.value ?? rule.value, ...extra }));

  same("WS Expert +1", fromRule(ws, { slug: "weapon-specialization" }), 1);
  same("WS Master +2", fromRule(wsM, { slug: "weapon-specialization" }), 2);
  same("WS Legendary +3", fromRule(wsL, { slug: "weapon-specialization" }), 3);
  same("WS Greater Expert +2", fromRule(ws, { slug: "weapon-specialization" }, { features: new Set(["greater-weapon-specialization"]) }), 2);
  same("WS Greater Master +3", fromRule(wsM, { slug: "weapon-specialization" }, { features: new Set(["greater-weapon-specialization"]) }), 3);
  same("WS Greater Legendary +4", fromRule(wsL, { slug: "weapon-specialization" }, { features: new Set(["greater-weapon-specialization-barbarian"]) }), 4);
  same("WS Greater x2 neutralised", fromRule(gws, { slug: "greater-weapon-specialization" }), 1);
  same("WS Psychic variant same table", fromRule(wsL, { slug: "psychic-weapon-specialization" }), 3);
  for (const [r, plain, greater] of [[0, 0, 0], [1, 0, 0], [2, 1, 2], [3, 2, 3], [4, 3, 4]]) {
    same(`WS table rank ${r}`, PR.weaponSpecializationValue(r), plain);
    same(`WS table rank ${r} greater`, PR.weaponSpecializationValue(r, { greater: true }), greater);
  }

  const rage = { hideIfDisabled: true, key: "FlatModifier", predicate: ["self:effect:rage", { or: [{ not: "item:ranged" }, { and: ["feat:raging-thrower", "item:thrown"] }] }], selector: "strike-damage", slug: "rage", value: 2 };
  const rageAgile = { key: "AdjustModifier", mode: "multiply", predicate: ["item:trait:agile"], priority: 95, selector: "strike-damage", slug: "rage", value: 0.5 };
  const furyWs = { key: "AdjustModifier", mode: "upgrade", predicate: ["class:barbarian", { gte: ["self:level", 7] }], selector: "strike-damage", slug: "rage", value: 7 };
  const giantBase = { key: "AdjustModifier", mode: "upgrade", predicate: [{ or: ["class:barbarian", "feat:instinct-ability"] }, "item:oversized"], selector: "strike-damage", slug: "rage", value: 6 };
  const giantGws = { key: "AdjustModifier", mode: "upgrade", predicate: ["class:barbarian", "feature:greater-weapon-specialization", "item:oversized"], selector: "strike-damage", slug: "rage", value: 18 };
  same("Rage base Lv1 +2", fromRule(rage, { slug: "rage" }, { level: 1 }), 2);
  same("Rage Fury WS Lv7 +4", fromRule(furyWs, { slug: "fury-instinct" }, { level: 7 }), 4);
  same("Rage Lv15 GWS +6", fromRule(furyWs, { slug: "fury-instinct" }, { level: 15, features: new Set(["greater-weapon-specialization-barbarian"]) }), 6);
  same("Rage Giant Lv1 +4", fromRule(giantBase, { slug: "giant-instinct" }, { level: 1 }), 4);
  same("Rage Giant Lv7 +6", fromRule(giantBase, { slug: "giant-instinct" }, { level: 7 }), 6);
  same("Rage Giant GWS +9", fromRule(giantGws, { slug: "giant-instinct" }, { level: 15, features: new Set(["greater-weapon-specialization-barbarian"]) }), 9);
  same("Rage agile halving left to PF2e", fromRule(rageAgile, { slug: "rage" }), undefined);

  const instinct = { key: "ActiveEffectLike", mode: "override", path: "flags.system.ragingResistance", value: "3 + @actor.abilities.con.mod" };
  const juggernaut = { key: "ActiveEffectLike", mode: "upgrade", path: "flags.system.ragingResistance", predicate: ["feat:unstoppable-juggernaut"], priority: 55, value: "8 + @actor.abilities.con.mod" };
  same("Instinct Res Lv1 2+Half-LvT", fromRule(instinct, { slug: "instinct" }, { level: 1 }), 3);
  same("Instinct Res Lv20 2+Half-LvT", fromRule(instinct, { slug: "instinct" }, { level: 20 }), 6);
  same("Juggernaut upgrade untouched", fromRule(juggernaut, { slug: "instinct" }), undefined);

  const rageTemp = { key: "ActiveEffectLike", mode: "upgrade", path: "flags.system.rageTempHP", phase: "beforeDerived", value: "@actor.level + @actor.abilities.con.mod" };
  same("Rage Temp HP LvT + Con", fromRule(rageTemp, { slug: "effect-rage" }, { level: 10 }), "4 + @actor.abilities.con.mod");
  const vigor = { key: "TempHP", predicate: ["self:effect:rage"], value: "floor(@actor.level/@item.flags.system.rulesSelections.outcome) + @actor.abilities.con.mod" };
  same("Renewed Vigor Half-LvT + Con", fromRule(vigor, { slug: "effect-renewed-vigor" }, { level: 10, con: 4, selections: { outcome: 2 } }), 6);
  same("Renewed Vigor full-level choice LvT + Con", fromRule(vigor, { slug: "effect-renewed-vigor" }, { level: 10, con: 4, selections: { outcome: 1 } }), 8);

  const precFlat = { damageCategory: "precision", key: "FlatModifier", selector: "strike-damage", slug: "precise-strike", value: "@actor.flags.system.swashbuckler.preciseStrike" };
  const precDice = { category: "precision", diceNumber: "@actor.flags.system.swashbuckler.preciseStrike", dieSize: "d6", key: "DamageDice", predicate: ["finisher"], selector: "strike-damage", slug: "finisher" };
  for (const [L, flat, dice] of [[1, 1, 2], [5, 1, 3], [9, 2, 4], [13, 3, 5], [17, 3, 5], [20, 3, 5]]) {
    same(`Precise Strike flat Lv${L}`, fromRule(precFlat, { slug: "precise-strike" }, { level: L }), flat);
    same(`Finisher dice Lv${L}`, fromRule(precDice, { slug: "precise-strike" }, { level: L, field: "diceNumber", value: precDice.diceNumber }), dice);
  }
  const strat = { category: "precision", diceNumber: "floor((@actor.level+3)/4)", dieSize: "d6", key: "DamageDice", predicate: ["check:substitution:devise-a-stratagem"], selector: "strike-damage" };
  for (const [L, d] of [[1, 1], [5, 2], [9, 3], [13, 4], [17, 4], [20, 4]]) same(`Strategic Strike Lv${L}`, fromRule(strat, { slug: "strategic-strike" }, { level: L, field: "diceNumber", value: strat.diceNumber }), d);
  for (const [L, d] of [[1, 1], [5, 2], [11, 3], [17, 4]]) same(`Sneak Attack Lv${L} (= vanilla)`, PR.sneakAttackDice(L), d);
  for (const [L, d] of [[1, 1], [11, 2], [19, 3]]) same(`Precision Edge Lv${L}`, PR.precisionEdgeDice(L), d);

  const empower = { key: "FlatModifier", predicate: ["implements-empowerment"], selector: "strike-damage", value: "@weapon.system.damage.dice * 2" };
  same("Implement's Empowerment +1/die max 3", fromRule(empower, { slug: "implements-empowerment" }), "min(3, @weapon.system.damage.dice)");
  for (const [d, v] of [[1, 1], [2, 2], [3, 3], [4, 3]]) same(`Empowerment table ${d}`, PR.implementsEmpowerment(d), v);

  const blastAlt = { key: "DamageAlteration", mode: "override", predicate: ["class:kineticist"], property: "dice-number", selectors: ["elemental-blast-damage"], slug: "base", value: "max(1 + floor((@actor.level - 1) / 4), 1)" };
  for (const [L, d, flat] of [[1, 1, 0], [4, 1, 0], [5, 2, 0], [9, 3, 0], [12, 3, 0], [13, 3, 3], [16, 3, 3], [17, 3, 6], [20, 3, 6]]) {
    same(`Elemental Blast dice Lv${L}`, fromRule(blastAlt, { slug: "elemental-blast" }, { level: L }), d);
    same(`Elemental Blast flat Lv${L}`, PR.elementalBlast(L).flat, flat);
  }

  const overdrive = { hideIfDisabled: true, key: "FlatModifier", predicate: [{ or: ["overdrive:critical-success", "overdrive:success"] }], selector: "strike-damage", slug: "overdrive", value: "@actor.flags.system.overdriveBaseDamage+ternary(gte(@item.origin.level,15), 3, ternary(gte(@item.origin.level,7), 2, ternary(gte(@item.origin.level,3),1,0)))" };
  for (const [L, s, c] of [[1, 1, 2], [7, 2, 4], [15, 3, 6]]) {
    same(`Overdrive Lv${L} success`, fromRule(overdrive, { slug: "effect-overdrive" }, { originLevel: L, selections: { baseDamage: "success" } }), s);
    same(`Overdrive Lv${L} crit`, fromRule(overdrive, { slug: "effect-overdrive" }, { originLevel: L, selections: { baseDamage: "critical-success" } }), c);
  }

  const psyche = { key: "FlatModifier", predicate: ["unleash-psyche-damage"], selector: ["spell-damage"], type: "status", value: "2*@spell.level" };
  same("Unleash Psyche +1×Rank (max 10)", fromRule(psyche, { slug: "effect-unleash-psyche" }), "min(10, @spell.level)");
  const potency = { key: "FlatModifier", phase: "afterDerived", predicate: ["item:spell-slot", "sorcerous-potency"], selector: ["spell-damage", "spell-healing"], type: "status", value: "@spell.level" };
  same("Sorcerous Potency +1 per 2 ranks", fromRule(potency, { slug: "sorcerous-potency" }), "max(1, floor(@spell.level / 2))");
  for (const [r, u, s] of [[1, 1, 1], [2, 2, 1], [5, 5, 2], [10, 10, 5]]) {
    same(`Unleash Psyche R${r}`, PR.unleashPsyche(r), u);
    same(`Sorcerous Potency R${r}`, PR.sorcerousPotency(r), s);
  }

  // PF2e 8.7.0 Fortissimo: one AdjustModifier over ac/saving-throw/attack-roll/damage/… — never rewritten here
  const fortissimo = { key: "AdjustModifier", mode: "upgrade", selectors: ["ac", "saving-throw", "attack-roll", "damage", "athletics"], value: "@item.flags.system.rulesSelections.fortissimoBonus" };
  same("Fortissimo rule left whole (attack/AC/saves keep +3)", fromRule(fortissimo, { slug: "spell-effect-fortissimo-composition" }), undefined);
  same("evalArithmetic 8+2", PR.evalArithmetic("8+2"), 10);
  same("evalArithmetic min/floor", PR.evalArithmetic("min(3, floor(7 / 2))"), 3);
  same("evalArithmetic leaves @ formulas", PR.evalArithmetic("4 + @actor.abilities.con.mod"), "4 + @actor.abilities.con.mod");
  same("evalArithmetic refuses identifiers", PR.evalArithmetic("process.exit(1)"), "process.exit(1)");

  const shieldSpell = { key: "ActiveEffectLike", mode: "override", path: "system.attributes.shield.hardness", value: "5*ceil(@item.level/2)" };
  for (const [r, h] of [[1, 3], [2, 3], [3, 5], [5, 5], [6, 7], [8, 7], [9, 9], [10, 9]]) {
    same(`Shield cantrip R${r} Hardness`, fromRule(shieldSpell, { slug: "spell-effect-shield" }, { itemLevel: r }), h);
  }

  const champRes = { key: "Resistance", type: "all-damage", value: "@item.origin.level+2" };
  same("Champion's Resistance 2+LvT (origin Lv 20)", fromRule(champRes, { slug: "effect-champions-resistance" }, { originLevel: 20 }), 10);
  same("Champion's Resistance 2+LvT (origin Lv 1)", fromRule(champRes, { slug: "effect-champions-resistance" }, { originLevel: 1 }), 3);
  const amulet = { key: "Resistance", type: "all-damage", value: "2 + @item.origin.level" };
  same("Amulet's Abeyance 2+LvT", fromRule(amulet, { slug: "effect-amulets-abeyance" }, { originLevel: 13 }), 8);
  const heritage = { key: "Resistance", type: "fire", value: "max(1,floor(@actor.level/2))" };
  same("Heritage Res Half-LvT Lv 1", fromRule(heritage, { slug: "charhide-goblin" }, { level: 1 }), "1");
  same("Heritage Res Half-LvT Lv 20", fromRule(heritage, { slug: "charhide-goblin" }, { level: 20 }), "4");
  const nimbus = { key: "Resistance", type: "fire", value: "@actor.level + @item.level" };
  same("Thermal Nimbus LvT (item level opted in)", fromRule(nimbus, { slug: "effect-thermal-nimbus" }, { level: 10, itemLevel: 10 }), 8);
  const robust = { key: "FlatModifier", predicate: [{ or: ["action:battle-medicine", "action:treat-wounds"] }], selector: "healing-received", type: "circumstance", value: "@actor.level" };
  same("Robust Health healing-received +LvT", fromRule(robust, { slug: "robust-health" }), "4");
  const tailToxin = { damageCategory: "persistent", damageType: "poison", key: "FlatModifier", selector: "{item|flags.system.rulesSelections.effectTailToxin}-damage", value: "@actor.level" };
  same("Flat damage by level → LvT", fromRule(tailToxin, { slug: "effect-tail-toxin" }), "4");
  const tonicFh = { key: "FastHealing", value: 10 };
  // PF2e 8.7.0: one level-1 "Effect: Soothing Tonic" for every tier; the tier rides the predicate
  const majorTonic = { key: "FastHealing", predicate: ["soothing-tonic:soothing-tonic-major"], value: 10 };
  same("Major Soothing Tonic (Lv 17) Fast Healing 10 × S_spell(9) → 7", fromRule(majorTonic, { slug: "effect-soothing-tonic" }, { itemLevel: 1, equipmentEffect: true }), R.rhu(10 * R.sSpell(9)));
  same("Major Soothing Tonic Fast Healing value", fromRule(majorTonic, { slug: "effect-soothing-tonic" }, { itemLevel: 1, equipmentEffect: true }), 7);
  same("Lesser Soothing Tonic Fast Healing 1 stays 1", fromRule({ ...majorTonic, predicate: ["soothing-tonic:soothing-tonic-lesser"], value: 1 }, { slug: "effect-soothing-tonic" }, { itemLevel: 1, equipmentEffect: true }), undefined);
  same("True Numbing Tonic Temp HP 25 × S_spell(10)", fromRule({ key: "TempHP", predicate: ["numbing-tonic:numbing-tonic-true"], value: 25 }, { slug: "effect-numbing-tonic" }, { itemLevel: 1, equipmentEffect: true }), R.rhu(25 * R.sSpell(10)));
  same("Single-tier effect uses its own level", fromRule(tonicFh, { slug: "effect-x" }, { itemLevel: 19, equipmentEffect: true }), R.rhu(10 * R.sSpell(10)));
  same("Fast Healing off a non-equipment effect untouched", fromRule(tonicFh, { slug: "effect-regenerate" }, { itemLevel: 19 }), undefined);
  const d20 = { key: "FlatModifier", selector: "deception", type: "circumstance", value: "@actor.level" };
  // "Never add your level to a d20 roll" (Player Guide): a bare level on a check is taken off,
  // the rest of the value kept; a level gate (a ternary on the level) is the feat's own progression.
  same("d20 FlatModifier: the level comes off", fromRule(d20, { slug: "some-feat" }), 0);
  same("d20 FlatModifier: 2 + level keeps the 2", fromRule({ ...d20, value: "2+@actor.level" }, { slug: "some-feat" }), 2);
  same("d20 FlatModifier: a level gate stays", fromRule({ ...d20, value: "ternary(gte(@actor.level,10),2,1)" }, { slug: "some-feat" }), undefined);
  const hpPer = { key: "FlatModifier", selector: "hp", value: "@actor.level" };
  same("HP FlatModifier by level → Level Bonus (Ghostly Resistance's −level is −LvT)", fromRule(hpPer, { slug: "some-feat" }), R.lvt(10));
  same("HP FlatModifier −level → −LvT", fromRule({ ...hpPer, value: "-1 * @actor.level" }, { slug: "ghostly-resistance" }), -R.lvt(10));
  // The chassis: one HP feat is +LvT+2; every other rule's HP rides on top at its value
  ok("Toughness is an HP feat", PR.isHpFeatRule({ key: "FlatModifier", selector: "hp", value: "@actor.level" }, "feat"));
  ok("Thick Skin (same rule) is an HP feat", PR.isStaticHpFeat({ type: "feat", system: { rules: [{ key: "FlatModifier", selector: "hp", value: "@actor.level" }] } }));
  ok("A predicated HP feat is not a static one", !PR.isStaticHpFeat({ type: "feat", system: { rules: [{ key: "FlatModifier", selector: "hp", value: "@actor.level", predicate: ["x"] }] } }));
  ok("Ghostly Resistance's −level is not an HP feat", !PR.isHpFeatRule({ key: "FlatModifier", selector: "hp", value: "-1 * @actor.level" }, "feat"));
  ok("A level on an effect is not an HP feat", !PR.isHpFeatRule({ key: "FlatModifier", selector: "hp", value: "@item.origin.level" }, "effect"));
  same(
    "HP extras: Belt +4, Resiliency +6, Toughness counted as the HP feat, drained left to the chassis",
    JSON.stringify(PR.pcHpExtras([
      { fromRule: true, modifier: 4 },
      { fromRule: true, modifier: 6 },
      { fromRule: true, modifier: 4, hpFeat: true },
      { fromRule: true, modifier: -8, drained: true },
      { fromRule: true, modifier: 20, enabled: false },
      { fromRule: false, modifier: 120 },
    ], 10)),
    JSON.stringify({ extras: 10, hpFeat: true }),
  );
  same("HP extras: hp-per-level 1 at Lv 10 → LvT", PR.pcHpExtras([{ fromRule: true, modifier: 10, perLevel: true }], 10).extras, R.lvt(10));
  same("pcBaseMaxHp carries the extras", R.pcBaseMaxHp({ ancestryHp: 8, classHp: 10, conMod: 2, level: 5, extras: 4 }) - R.pcBaseMaxHp({ ancestryHp: 8, classHp: 10, conMod: 2, level: 5 }), 4);
  same("Ternary resistance untouched", fromRule({ key: "Resistance", value: "ternary(gte(@actor.level,15),15,ternary(gte(@actor.level,10),10,5))" }, { slug: "x" }), undefined);
  same("Extra DamageDice buckets untouched", fromRule({ key: "DamageDice", diceNumber: "ternary(gte(@actor.level,18),3,ternary(gte(@actor.level,10),2,1))", selector: "melee-strike-damage" }, { slug: "vicious-swing" }, { field: "diceNumber", value: "ternary(gte(@actor.level,18),3,ternary(gte(@actor.level,10),2,1))" }), undefined);
  same("NPC rule elements never rewritten", PR.ruleOverride({ actorType: "npc", key: "Resistance", field: "value", value: "@actor.level", level: 10 }), undefined);

  for (const [L, cr, pa] of [[1, 3, 3], [5, 4, 3], [10, 6, 4], [15, 8, 5], [20, 10, 6]]) {
    same(`Champion Reaction / Amulet 2+LvT Lv${L}`, PR.championReaction(L), cr);
    same(`Personal Antithesis 2+Half-LvT Lv${L}`, PR.personalAntithesis(L), pa);
  }
  same("Ancestry Res Half-LvT Lv 20", PR.ancestryResistance(20), 4);
  same("Rage Temp HP Lv20 Con+5", PR.rageTempHp(20, 5), 13);
}

// ── 10c. §1.4 Martial caps ──
{
  for (const [raw, dice, over] of [[1, 1, false], [2, 2, false], [3, 3, false], [4, 3, true]]) {
    const c = PR.capStrikeDice(raw, 1);
    same(`Striking cap raw ${raw} → dice`, c.dice, dice);
    same(`Striking cap raw ${raw} → overflow`, c.overflow, over);
    same(`Striking cap raw ${raw} → +1/die flat`, c.flatBonus, over ? 3 : 0);
  }
  same("Printed 4-die weapon keeps printed dice", PR.capStrikeDice(4, 4).dice, 4);
  for (const [s, d] of [[0, 1], [1, 1], [2, 2], [3, 2]]) same(`Deadly dice striking ${s}`, PR.deadlyDice(s), d);
  same("Forceful 2nd attack +1/die (3 dice)", PR.forcefulBonus(3, 2), 3);
  same("Forceful 3rd attack +2/die (3 dice)", PR.forcefulBonus(3, 3), 6);
  same("Backstabber +1", PR.backstabberBonus(1), 1);
  same("Backstabber max +2", PR.backstabberBonus(3), 2);

  same("Rune primary main dice → 1d4", PR.propertyRuneDiceVerdict({ diceSlug: "greater-flaming", firstSlug: "greater-flaming" }).dieSize, "d4");
  same("Rune primary persistent crit rider kept", PR.propertyRuneDiceVerdict({ diceSlug: "greater-flaming", firstSlug: "greater-flaming", critical: true, category: "persistent" }).action, "keep");
  same("Second damaging rune suppressed", PR.propertyRuneDiceVerdict({ diceSlug: "frost", firstSlug: "greater-flaming" }).action, "suppress");
  same("Second everyday die of the same rune suppressed", PR.propertyRuneDiceVerdict({ diceSlug: "brilliant", firstSlug: "brilliant", mainTaken: true }).action, "suppress");
  same("Wounding persistent bleed becomes the d4", PR.propertyRuneDiceVerdict({ diceSlug: "wounding", firstSlug: "wounding", category: "persistent" }).dieSize, "d4");
  for (const [b, rank, medic] of [[0, "trained", 0], [10, "expert", 0], [30, "master", 0], [50, "legendary", 0], [15, "expert", 5], [40, "master", 10], [65, "legendary", 15]]) {
    same(`TW rank from PF2e bonus ${b}`, `${PR.treatWoundsRankFromBonus(b)?.rank}:${PR.treatWoundsRankFromBonus(b)?.medic}`, `${rank}:${medic}`);
  }

  same("Status cap: party anthem +1 kept at 1", PR.statusDamageCap({ type: "status", value: 1, sourceSlug: "spell-effect-courageous-anthem", shared: true }), 1);
  same("Status cap: Inspire Heroics +3 → 2", PR.statusDamageCap({ type: "status", value: 3, sourceSlug: "spell-effect-inspire-heroics-courage-3" }), 2);
  same("Status cap: shared aura +2 → 1", PR.statusDamageCap({ type: "status", value: 2, sourceSlug: "effect-some-aura", shared: true }), 1);
  same("Status cap: Greater aura → 2", PR.statusDamageCap({ type: "status", value: 3, sourceSlug: "effect-greater-war-cry", shared: true }), 2);
  same("Status cap exempt: Unleash Psyche", PR.statusDamageCap({ type: "status", value: 5, sourceSlug: "effect-unleash-psyche", shared: true }), null);
  same("Status cap exempt: Sorcerous Potency", PR.statusDamageCap({ type: "status", value: 5, slug: "sorcerous-potency" }), null);
  same("Status cap: self-only effect not capped", PR.statusDamageCap({ type: "status", value: 3, sourceSlug: "effect-consume-power", shared: false }), null);
  same("Status cap: circumstance never capped", PR.statusDamageCap({ type: "circumstance", value: 4, shared: true }), null);
}

// ── 10d. §1.5 healing, cantrips, battle forms; §1.6 shields ──
{
  // Unamped cantrips: Electric Arc 2d4, heightened (+1) 1d4 — one step at Ranks 3, 5, 7, 9 only.
  for (const [R, vanilla, tw] of [[1, "2d4", "2d4"], [2, "3d4", "2d4"], [3, "4d4", "3d4"], [5, "6d4", "4d4"], [9, "10d4", "6d4"], [10, "11d4", "6d4"]]) {
    const steps = PR.cantripStepsToRemove(R, { baseRank: 1, interval: 1 });
    same(`Unamped cantrip R${R} ${vanilla}`, PR.removeHeighteningSteps(vanilla, "1d4", steps), tw);
  }
  same("Interval-2 cantrips already step at 3/5/7/9", PR.cantripStepsToRemove(9, { interval: 2 }), 0);
  same("shiftFlat removes a rider", PR.shiftFlat("6d6+5", -5), "6d6");
  same("shiftFlat adds a rider back", PR.shiftFlat("5d6", 3), "5d6+3");

  // Treat Wounds / Battle Medicine (crit doubles healing dice only).
  same("TW Trained", PR.treatWoundsFormula("trained"), "2d6");
  same("TW Expert", PR.treatWoundsFormula("expert"), "2d6+6");
  same("TW Master", PR.treatWoundsFormula("master"), "3d6+12");
  same("TW Legendary", PR.treatWoundsFormula("legendary"), "4d6+26");
  same("TW Legendary crit doubles dice only", PR.treatWoundsFormula("legendary", { critical: true }), "8d6+26");
  same("TW Trained crit", PR.treatWoundsFormula("trained", { critical: true }), "4d6");
  for (const [dc, rank] of [[14, "trained"], [18, "expert"], [22, "master"], [26, "legendary"], [15, "trained"], [40, "legendary"], [24, "master"]]) same(`TW rank from DC ${dc}`, PR.treatWoundsRankFromDc(dc), rank);

  const plan = (formula, rank, outcome = "success", level = 10, dc = 18) =>
    PC.planTreatWoundsHealing({
      flags: { pf2e: { origin: { messageId: "chk1" }, context: { options: ["action:treat-wounds", `${PC.TREAT_RANK_OPTION}${rank}`], outcome, dc: { value: dc } } } },
      formula,
      level,
    });
  // PF2e 8.7.0 treatWoundsMacroCallback: `{(2d8+${bonus})[healing]}`, crit `4d8`, Magic Hands d10.
  same("TW plan Expert success", plan("{(2d8+10)[healing]}", "expert").formula, "{(2d6+6)[healing]}");
  same("TW plan Legendary crit", plan("{(4d8+50)[healing]}", "legendary", "criticalSuccess").formula, "{(8d6+26)[healing]}");
  // Medic Dedication's +10 at DC 30 takes the share Trueworld's table gives the rank (+12 of +30): +4.
  same("TW plan Master + Medic Dedication takes Trueworld's share (+4)", plan("{(2d8+40)[healing]}", "master").formula, "{(3d6+16)[healing]}");
  same("TW plan Magic Hands level → LvT", plan("{(2d10+10)[healing]}", "trained", "success", 10).formula, "{(2d6+4)[healing]}");
  same("TW plan reads DC when no rank tag", PC.planTreatWoundsHealing({ flags: { pf2e: { origin: { messageId: "x" }, context: { options: ["action:treat-wounds"], outcome: "success", dc: { value: 22 } } } }, formula: "{(2d8+30)[healing]}" }).rank, "master");
  same("TW plan ignores crit-fail damage roll", plan("{(1d8)}", "expert", "criticalFailure"), null);
  same("TW plan ignores Risky Surgery slashing", plan("{1d8[slashing]}", "expert"), null);
  same("TW plan ignores other actions", PC.planTreatWoundsHealing({ flags: { pf2e: { origin: { messageId: "x" }, context: { options: ["action:administer-first-aid"] } } }, formula: "{(2d8)[healing]}" }), null);

  // Elixir of Life (Branch 1) & unlisted healing items (Branch 2).
  for (const [slug, f] of [["elixir-of-life-minor", "1d6"], ["elixir-of-life-lesser", "2d6+4"], ["elixir-of-life-moderate", "3d6+8"], ["elixir-of-life-greater", "4d6+14"], ["elixir-of-life-major", "5d6+20"], ["elixir-of-life-true", "6d6+26"]]) {
    same(`Elixir ${slug}`, PR.healingItemFormula({ slug, formula: "10d6+27", level: 19 }).formula, f);
  }
  same("Major Healing Potion Lv18 8d8+30 → 6d8+22 (spec §1.5)", PR.healingItemFormula({ slug: "healing-potion-major", formula: "8d8+30", level: 18 }).formula, "6d8+22");
  same("Minor Healing Potion Lv1 1d8 unchanged", PR.healingItemFormula({ slug: "healing-potion-minor", formula: "1d8", level: 1 }).formula, "1d8");
  same("Healing enricher rewritten", PR.rewriteHealingEnricher("you regain @Damage[(8d8+30)[healing]] Hit Points.", "6d8+22"), "you regain @Damage[(6d8+22)[healing]] Hit Points.");
  same("Non-healing enricher untouched", PR.rewriteHealingEnricher("@Damage[2d6[fire]]", "1d6"), "@Damage[2d6[fire]]");

  // Battle Form: PF2e 8.7.0 Animal Form (Bear) R4 bracket, merged as BattleFormRuleElement#beforePrepareData does.
  const bearR4 = {
    armorClass: { modifier: "18 + @actor.level" },
    size: "lg",
    skills: { athletics: { modifier: 16 } },
    strikes: {
      claw: { ability: "str", category: "unarmed", damage: { damageType: "slashing", dice: 1, die: "d8", modifier: 9 }, modifier: 16 },
      jaws: { ability: "str", category: "unarmed", damage: { damageType: "piercing", dice: 1, die: "d12", modifier: 9 }, modifier: 16 },
    },
    tempHP: 15,
  };
  const bf = PR.transformBattleForm(bearR4, 4);
  same("Battle Form AC strips only + your level", bf.armorClass.modifier, "18");
  same("Battle Form attack −(2R−1)", bf.strikes.claw.modifier, 9);
  same("Battle Form Athletics −(2R−1)", bf.skills.athletics.modifier, 9);
  same("Battle Form Temp HP × S_hp(2R)", bf.tempHP, R.rhu(15 * R.sHp(8)));
  same("Battle Form Temp HP value", bf.tempHP, 8);
  same("Battle Form strike flat × S_spell(R)", bf.strikes.claw.damage.modifier, 7);
  same("Battle Form strike dice min 1", bf.strikes.claw.damage.dice, 1);
  same("Battle Form source untouched", bearR4.strikes.claw.modifier, 16);
  const bearR5 = PR.transformBattleForm({ strikes: { jaws: { damage: { dice: 4, die: "d12", modifier: 7 }, modifier: 18 } }, armorClass: { modifier: "18 + @actor.level" } }, 5);
  same("Battle Form R5 dice 4 × S_spell(5)", bearR5.strikes.jaws.damage.dice, 3);
  same("Battle Form R5 flat 7 × S_spell(5)", bearR5.strikes.jaws.damage.modifier, 5);
  same("Battle Form R5 attack 18 − 9", bearR5.strikes.jaws.modifier, 9);

  // PC shields (GV-17 + Lv 0–1 base + reinforcing rune).
  same("Shield Lv0 steel Hardness 3", PR.pcShieldStats({ hardness: 5, hpMax: 20, itemLevel: 0, slug: "steel-shield" }).hardness, 3);
  same("Shield Lv0 steel HP 20", PR.pcShieldStats({ hardness: 5, hpMax: 20, itemLevel: 0, slug: "steel-shield" }).hp, 20);
  const minor = PR.pcShieldStats({ hardness: 8, hpMax: 64, itemLevel: 4, slug: "sturdy-shield-minor" });
  same("GV-17 Minor Sturdy 49 HP", minor.hp, 49);
  same("GV-17 Minor Sturdy BT 24", minor.bt, 24);
  same("GV-17 Lesser Sturdy floored at 49 HP", PR.pcShieldStats({ hardness: 10, hpMax: 80, itemLevel: 7, slug: "sturdy-shield-lesser" }).hp, 49);
  same("GV-17 Supreme Sturdy Hardness 11", PR.pcShieldStats({ hardness: 20, hpMax: 160, itemLevel: 19, slug: "sturdy-shield-supreme" }).hardness, 11);
  const reinforced = PR.pcShieldStats({ hardness: 8, hpMax: 64, itemLevel: 0, reinforcing: 1, slug: "steel-shield" });
  same("Reinforced steel (minor rune) L = rune Lv 4", reinforced.level, 4);
  same("Reinforced steel Hardness × S_mob(4)", reinforced.hardness, R.rhu(8 * R.sMob(4)));
  same("Reinforced steel HP × S_hp(4)", reinforced.hp, 49);
}

// ── 10e. Glue against PF2e-8.7.0-shaped classes (wrappers, synthetics, roll seams) ──
{
  const prevHooks = globalThis.Hooks;
  const prevConfig = globalThis.CONFIG;
  const prevPf2e = globalThis.game.pf2e;
  const hookLog = [];
  globalThis.Hooks = { on: (name, fn) => hookLog.push([name, fn]), once() {}, callAll() {} };

  class FakeModifier {
    constructor(d) {
      Object.assign(this, { enabled: true, ignored: false, type: "untyped", ...d });
    }
    clone(o = {}) {
      return new FakeModifier({ ...this, ...o });
    }
  }
  // RuleElementPF2e#resolveValue: echo the (possibly rewritten) value data so the test sees it.
  class FakeRuleElement {
    constructor(d) {
      Object.assign(this, d);
    }
    resolveValue(value) {
      // `_eval`: stand in for PF2e's resolve (tokens replaced, then evaluated) on plain formulas
      if (!this._eval || typeof value !== "string") return value;
      const lvl = Number(this.actor?.level ?? 0);
      const n = Number(value.replace(/@actor\.level/g, String(lvl)));
      return Number.isFinite(n) ? n : value;
    }
  }
  class FakeBattleForm extends FakeRuleElement {
    beforePrepareData() {
      const b = (this.brackets ?? []).findLast((x) => x.start <= (this.item.system.level?.value ?? 0));
      if (b) this.overrides = { ...this.overrides, ...structuredClone(b.value) };
    }
    onCreate() {
      this.createdTempHP = this.overrides.tempHP;
    }
    onDelete() {}
  }
  class FakeWeapon {
    constructor(src, actor, flags = {}) {
      this._source = { system: structuredClone(src) };
      this.actor = actor;
      this.type = "weapon";
      this.flags = { pf2e: flags };
      this.id = src.id ?? "w1";
    }
    isOfType(t) {
      return t === "weapon";
    }
    // PF2e 8.7.0 WeaponPF2e#prepareBaseData: dice = base 1 + striking rune
    prepareBaseData() {
      this.system = structuredClone(this._source.system);
      const a = this.system.damage.die ? this._source.system.damage.dice : 0;
      if (a === 1 && !this.flags.pf2e.battleForm) this.system.damage.dice = a + (this.system.runes?.striking ?? 0);
    }
  }
  class FakeShield {
    constructor(src, actor) {
      this._source = { system: structuredClone(src) };
      this.actor = actor;
      this.type = "shield";
      this.slug = src.slug;
      this.level = src.level.value;
    }
    // PF2e 8.7.0 ShieldPF2e#prepareBaseData: minor reinforcing rune +3 Hardness (max 8), +44 HP (max 64)
    prepareBaseData() {
      this.system = structuredClone(this._source.system);
      if (this.system.runes.reinforcing === 1) {
        this.system.hardness = Math.min(8, this.system.hardness + 3);
        this.system.hp.max = Math.min(64, this.system.hp.max + 44);
      }
      this.system.hp.brokenThreshold = Math.floor(this.system.hp.max / 2);
    }
    // PF2e 8.7.0 PhysicalItemPF2e#_preUpdate → handleHPChange clamps the incoming value to max
    async _preUpdate(changes) {
      const nested = changes.system?.hp;
      if (nested && nested.value > this.system.hp.max) nested.value = this.system.hp.max;
      if (changes["system.hp.value"] > this.system.hp.max) changes["system.hp.value"] = this.system.hp.max;
    }
  }
  class FakeConsumable {
    constructor(src, actor) {
      this._source = { system: structuredClone(src) };
      this.actor = actor;
      this.type = "consumable";
      this.slug = src.slug;
      this.level = src.level.value;
    }
    prepareBaseData() {
      this.system = structuredClone(this._source.system);
    }
    async _preUpdate() {}
  }
  globalThis.game.pf2e = {
    RuleElement: FakeRuleElement,
    RuleElements: { builtin: { BattleForm: FakeBattleForm } },
    Modifier: FakeModifier,
    system: { sluggify: (s) => String(s).replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase() },
  };
  class FakeItemBase {
    async getDescriptionData() {
      return { ...this.system.description };
    }
    getRollData() {
      return { actor: { level: this.actor?.level ?? 1 }, item: { level: this.level ?? 1, rank: this.rank ?? 1 } };
    }
  }
  FakeWeapon.prototype.toNPCAttacks = function () {
    return this._npcAttacks ?? [];
  };
  globalThis.CONFIG = {
    Item: { documentClass: FakeItemBase },
    PF2E: { Item: { documentClasses: { weapon: FakeWeapon, shield: FakeShield, consumable: FakeConsumable } } },
  };

  const installed = PC.installPcAutomation({ active: () => true });
  ok("PC install wraps RuleElement#resolveValue", installed.resolveValue);
  ok("PC install wraps WeaponPF2e#prepareBaseData", installed.weapon);
  ok("PC install wraps ShieldPF2e#prepareBaseData", installed.shield);
  ok("PC install wraps ShieldPF2e#_preUpdate", installed.shieldUpdate);
  ok("PC install wraps ConsumablePF2e#prepareBaseData", installed.consumable);
  ok("PC install wraps ConsumablePF2e#_preUpdate (sheet echo guard)", installed.consumableUpdate);
  ok("PC install wraps BattleForm#beforePrepareData", installed.battleForm);
  ok("PC install wraps ItemPF2e#getDescriptionData", installed.description);
  ok("PC install wraps WeaponPF2e#toNPCAttacks", installed.npcAttacks);
  ok("PC install registers Treat Wounds preCreate hook inside onInit only", hookLog.some(([n]) => n === "preCreateChatMessage"));

  const pcActor = (level = 10, extra = {}) => ({
    type: "character",
    uuid: "Actor.pc10",
    level,
    abilities: { con: { mod: 3 } },
    rollOptions: { all: {} },
    items: [],
    itemTypes: { weapon: [] },
    system: { actions: [] },
    ...extra,
  });
  const npcActor = { type: "npc", level: 10, rollOptions: { all: {} }, items: [] };

  // Rule elements through the real wrapper
  const actor10 = pcActor(10);
  const resist = new FakeRuleElement({ key: "Resistance", value: "max(1,floor(@actor.level/2))", actor: actor10, item: { slug: "charhide-goblin", flags: {} } });
  same("Wrapper: heritage Resistance Half-LvT", resist.resolveValue(resist.value), "2");
  const npcResist = new FakeRuleElement({ key: "Resistance", value: "@actor.level", actor: npcActor, item: { slug: "x", flags: {} } });
  same("Wrapper: NPC untouched", npcResist.resolveValue(npcResist.value), "@actor.level");
  const wsRule = new FakeRuleElement({ key: "AdjustModifier", mode: "upgrade", slug: "weapon-specialization", predicate: ["item:proficiency:rank:4"], value: 4, actor: pcActor(15, { rollOptions: { all: { "feature:greater-weapon-specialization": true } } }), item: { slug: "weapon-specialization", flags: {} } });
  same("Wrapper: Greater WS Legendary +4 (lazy getNewValue path)", wsRule.resolveValue(wsRule.value), 4);
  const champ = new FakeRuleElement({ key: "Resistance", value: "@item.origin.level+2", actor: actor10, item: { slug: "effect-champions-resistance", origin: { level: 16 }, flags: {} } });
  same("Wrapper: origin level read from item.origin (numeric for PF2e)", champ.resolveValue(champ.value), 9);
  const blastRe = new FakeRuleElement({ key: "DamageAlteration", property: "dice-number", slug: "base", value: "max(1 + floor((@actor.level - 1) / 4), 1)", actor: pcActor(20), item: { slug: "elemental-blast", flags: {} } });
  same("Wrapper: Elemental Blast dice capped at 3 (Lv 20)", blastRe.resolveValue(blastRe.value), 3);
  const otherKey = new FakeRuleElement({ key: "RollOption", value: "@actor.level", actor: actor10, item: { slug: "x", flags: {} } });
  same("Wrapper: unrelated keys untouched", otherKey.resolveValue(otherKey.value), "@actor.level");

  // Weapons
  const fighter = pcActor(20);
  const major = new FakeWeapon({ damage: { dice: 1, die: "d12" }, runes: { striking: 3, property: ["greaterFlaming", "frost"] }, traits: { value: ["deadly-d10"] } }, fighter);
  major.prepareBaseData();
  same("Weapon: Major Striking capped to 3 dice", major.system.damage.dice, 3);
  same("Weapon: Major Striking overflow recorded", major._twStrike.overflow, true);
  same("Weapon: PF2e deadly C = dice − source = 2", major.system.damage.dice - major._source.system.damage.dice, 2);
  ok("Weapon: source untouched", major._source.system.damage.dice === 1);
  const greater = new FakeWeapon({ damage: { dice: 1, die: "d8" }, runes: { striking: 2, property: [] }, traits: { value: [] } }, fighter);
  greater.prepareBaseData();
  same("Weapon: Greater Striking 3 dice, no overflow", `${greater.system.damage.dice}:${greater._twStrike.overflow}`, "3:false");
  const bomb = new FakeWeapon({ damage: { dice: 4, die: "d8" }, runes: { striking: 0, property: [] }, traits: { value: ["bomb", "fire", "splash"] } }, fighter);
  bomb.prepareBaseData();
  same("Bomb: Major bomb 4 dice → 3 + overflow", `${bomb.system.damage.dice}:${bomb._twStrike.overflow}`, "3:true");
  const npcWeapon = new FakeWeapon({ damage: { dice: 1, die: "d8" }, runes: { striking: 3, property: [] }, traits: { value: [] } }, npcActor);
  npcWeapon.prepareBaseData();
  same("Weapon: NPC weapons untouched", npcWeapon.system.damage.dice, 4);
  ok("Major Striking detection", PC.isMajorStrikingWeapon(major) && !PC.isMajorStrikingWeapon(greater));
  // A rune downgrade must not keep a stale overflow memo
  major._source.system.runes.striking = 2;
  major.prepareBaseData();
  same("Weapon: re-prep after downgrade clears overflow", `${major.system.damage.dice}:${major._twStrike.overflow}`, "3:false");
  major._source.system.runes.striking = 3;
  major.prepareBaseData();

  // Per-preparation synthetics
  const anthemFromBard = () => new FakeModifier({ slug: "spell-effect-courageous-anthem", type: "status", modifier: 1, rule: { item: { type: "effect", slug: "spell-effect-courageous-anthem", system: { context: { origin: { actor: "Actor.bard" } } } } } });
  const heroicsFromBard = () => new FakeModifier({ slug: "inspire-courage", type: "status", modifier: 3, rule: { item: { type: "effect", slug: "spell-effect-inspire-heroics-courage-3", system: { context: { origin: { actor: "Actor.bard" } } } } } });
  const auraTwo = () => new FakeModifier({ slug: "war-banner", type: "status", modifier: 2, rule: { item: { type: "effect", slug: "effect-war-banner", flags: { pf2e: { aura: { slug: "banner" } } }, system: { context: { origin: { actor: "Actor.pc10" } } } } } });
  const selfStatus = () => new FakeModifier({ slug: "consume-power", type: "status", modifier: 5, rule: { item: { type: "effect", slug: "effect-consume-power", system: { context: { origin: { actor: "Actor.pc10" } } } } } });
  const synActor = pcActor(20, {
    itemTypes: { weapon: [major] },
    synthetics: {
      modifiers: { damage: [anthemFromBard, heroicsFromBard, auraTwo, selfStatus], "attack-roll": [anthemFromBard] },
      damageAlterations: {},
      modifierAdjustments: {},
      striking: { "strike-damage": [{ label: "Handwraps", bonus: 3, predicate: { test: () => true } }] },
    },
  });
  major.actor = synActor;
  ok("Synthetics installed", PC.applyPcCombatSynthetics(synActor));
  ok("Synthetics idempotent within one pass", PC.applyPcCombatSynthetics(synActor) && synActor.synthetics.modifiers["strike-damage"].length === 1);
  same("Synthetic Striking capped to +2", synActor.synthetics.striking["strike-damage"][0].bonus, 2);
  const dmgMods = synActor.synthetics.modifiers.damage.map((fn) => fn({}));
  same("Party Anthem +1 stays +1", dmgMods[0].modifier, 1);
  same("Inspire Heroics +3 capped to +2", dmgMods[1].modifier, 2);
  same("Shared aura +2 capped to +1", dmgMods[2].modifier, 1);
  same("Self-only effect status not capped", dmgMods[3].modifier, 5);
  same("Attack-roll status buffs untouched", synActor.synthetics.modifiers["attack-roll"][0]({}).modifier, 1);
  const overflowMod = synActor.synthetics.modifiers["strike-damage"][0]({ resolvables: { weapon: major }, test: new Set() });
  same("Major Striking +1/die modifier (+3)", overflowMod?.modifier, 3);
  same("No overflow modifier on Greater Striking", synActor.synthetics.modifiers["strike-damage"][0]({ resolvables: { weapon: greater } }), null);
  const blastMod = synActor.synthetics.modifiers["elemental-blast-damage"][0]();
  same("Elemental Blast Lv 20 +2/die (+6)", blastMod?.modifier, 6);
  same("Elemental Blast Lv 9 no flat", PC.blastScalingModifier(pcActor(9))(), null);

  // Property runes (PF2e getPropertyRuneDamage slugs = sluggify(rune key)), one roll's test Set
  const test = new Set(["item:id:w1"]);
  const dice = [
    { slug: "greater-flaming", diceNumber: 1, dieSize: "d6", damageType: "fire", category: null, critical: null, enabled: true },
    { slug: "greater-flaming", diceNumber: 1, dieSize: "d10", damageType: "fire", category: "persistent", critical: true, enabled: true },
    { slug: "frost", diceNumber: 1, dieSize: "d6", damageType: "cold", category: null, critical: null, enabled: true },
    { slug: "deadly-d10", diceNumber: 2, dieSize: "d10", critical: true, enabled: true },
  ];
  const alt = synActor.synthetics.damageAlterations["strike-damage"][0];
  for (const d of dice) alt.applyTo(d, { item: major, test });
  same("Primary rune main die → 1d4", `${dice[0].diceNumber}${dice[0].dieSize}`, "1d4");
  same("Primary rune crit persistent rider kept", `${dice[1].diceNumber}${dice[1].dieSize}:${dice[1].enabled}`, "1d10:true");
  same("Second damaging rune suppressed", dice[2].enabled, false);
  same("Non-rune dice (deadly) untouched", `${dice[3].diceNumber}${dice[3].dieSize}:${dice[3].enabled}`, "2d10:true");

  // Inline class blasts (augmentInlineDamageRoll → applyBaseDamageAlterations, slug "base")
  const kin = pcActor(10);
  const tidal = { type: "feat", slug: "tidal-hands", actor: kin, system: { traits: { value: ["impulse", "kineticist", "overflow", "primal", "water"] } } };
  const baseDie = { slug: "base", diceNumber: 5, dieSize: "d8" }; // (floor((10-1)/2)+1)d8 at Lv 10
  PC.classBlastAlteration.applyTo(baseDie, { item: tidal });
  same("Tidal Hands Lv10 5d8 × S_spell(5) → 4d8", baseDie.diceNumber, 4);
  const explode = { type: "action", slug: "explode", actor: pcActor(20), system: { traits: { value: ["fire", "inventor", "manipulate", "unstable"] } } };
  const exDie = { slug: "base", diceNumber: 20, dieSize: "d6" };
  PC.classBlastAlteration.applyTo(exDie, { item: explode });
  same("Explode Lv20 20d6 × S_spell(10) → 14d6", exDie.diceNumber, 14);
  const flatMod = { slug: "base", modifier: 5 };
  PC.classBlastAlteration.applyTo(flatMod, { item: { ...tidal, slug: "thermal-nimbus" } });
  same("Impulse flat × S_spell(5)", flatMod.modifier, 4);
  const fighterFeat = { type: "feat", slug: "power-attack", actor: kin, system: { traits: { value: ["fighter", "flourish"] } } };
  const ffDie = { slug: "base", diceNumber: 2, dieSize: "d6" };
  PC.classBlastAlteration.applyTo(ffDie, { item: fighterFeat });
  same("Non-blast class feats untouched (Branch 7)", ffDie.diceNumber, 2);
  const exemplar = pcActor(7);
  const noScar = { type: "action", slug: "no-scar-but-this", actor: exemplar, system: { traits: { value: ["exemplar", "transcendence", "healing", "vitality"] } } };
  const scarDie = { slug: "base", diceNumber: 4, dieSize: "d8" }; // (ceil(7/2))d8 at Lv 7
  PC.classBlastAlteration.applyTo(scarDie, { item: noScar });
  same("Transcendence action (No Scar but This) is a class blast: 4d8 × S_spell(4) → 3d8", scarDie.diceNumber, 3);
  const marked = { slug: "base", diceNumber: 3, dieSize: "d8" };
  PC.classBlastAlteration.applyTo(marked, { item: noScar, test: new Set(["trueworld:scaled"]) });
  same("A roll the description already scaled is never scaled twice", marked.diceNumber, 3);

  // Descriptions through ItemPF2e#getDescriptionData (inline.mjs)
  const item = (data) => Object.assign(Object.create(CONFIG.Item.documentClass.prototype), data);
  const scarItem = item({ ...noScar, level: 1, system: { ...noScar.system, description: { value: "<p>@Damage[(ceil(@actor.level/2))d8[healing,vitality]]</p>" } } });
  const scarDesc = await scarItem.getDescriptionData();
  same("No Scar but This at Lv 7 renders 3d8, marked scaled", scarDesc.value, "<p>@Damage[3d8[healing,vitality]|options:trueworld:scaled]</p>");
  same("The item's prepared description is untouched", scarItem.system.description.value, "<p>@Damage[(ceil(@actor.level/2))d8[healing,vitality]]</p>");
  same("A second render gives the same text (idempotent)", (await scarItem.getDescriptionData()).value, scarDesc.value);
  const fireball = item({ type: "spell", slug: "fireball", rank: 5, actor: pcActor(9), system: { level: { value: 3 }, traits: { value: ["fire", "concentrate", "manipulate"] }, description: { value: "@Damage[10d6[fire]] DC 25" } } });
  same("A PC spell's inline roll × S_spell(cast rank 5)", (await fireball.getDescriptionData()).value, `@Damage[${R.rhu(10 * R.sSpell(5))}d6[fire]|options:trueworld:scaled] DC 25`);
  const wand = item({ type: "consumable", slug: "wand-of-x", level: 9, actor: pcActor(9), system: { traits: { value: ["magical", "wand"] }, description: { value: "@Damage[6d6[fire]] (@Check[reflex|dc:28])" } } });
  same("A PC magic item: Branch 2 at the item's rank, item level off its DC", (await wand.getDescriptionData()).value, `@Damage[${R.rhu(6 * R.sSpell(5))}d6[fire]|options:trueworld:scaled] (@Check[reflex|dc:19])`);
  const venom = item({ type: "consumable", slug: "dragon-bile", level: 15, actor: pcActor(15), system: { traits: { value: ["alchemical", "consumable", "injury", "poison"] }, description: { value: "@Check[fortitude|dc:36] Stage 3 @Damage[9d6[poison]]" } } });
  same("A PC's alchemical poison: its stages on the item's rank, item level off its DC", (await venom.getDescriptionData()).value, `@Check[fortitude|dc:21] Stage 3 @Damage[${R.rhu(9 * R.sSpell(8))}d6[poison]|options:trueworld:scaled]`);
  const npcConv = { type: "npc", level: 10, _source: { system: { details: { level: { value: 10 } } } }, flags: { "gluniverse-foundry-modules": { "tw.state": { sourceState: "converted" } } } };
  const npcStrike = item({ type: "melee", slug: "jaws", actor: npcConv, system: { traits: { value: [] }, description: { value: "@Damage[2d6[fire]] DC 29 Fortitude" } } });
  same("A converted creature's Strike text: × S_mob, its DC loses the level", (await npcStrike.getDescriptionData()).value, `@Damage[${Math.max(1, R.rhu(2 * R.sMob(10)))}d6[fire]|options:trueworld:scaled] DC 19 Fortitude`);
  const npcRaw = item({ type: "melee", slug: "jaws", actor: { ...npcConv, flags: {} }, system: { traits: { value: [] }, description: { value: "@Damage[2d6[fire]]" } } });
  same("An unconverted creature's text is untouched", (await npcRaw.getDescriptionData()).value, "@Damage[2d6[fire]]");

  // Rule elements resolved, then rescaled (rulePostScale / mobRuleScale)
  const effResist = new FakeRuleElement({ _eval: true, key: "Resistance", value: 10, actor: pcActor(11), item: { type: "effect", slug: "spell-effect-x", level: 6, flags: {} } });
  same("Spell effect resistance 10 at rank 6 → ×S_spell(6)", effResist.resolveValue(effResist.value), R.rhu(10 * R.sSpell(6)));
  const featFh = new FakeRuleElement({ _eval: true, key: "FastHealing", value: 5, actor: pcActor(11), item: { type: "feat", slug: "x", level: 4, flags: {} } });
  same("A feat's printed progression is kept", featFh.resolveValue(featFh.value), 5);
  const mobRegen = new FakeRuleElement({ _eval: true, key: "FastHealing", type: "regeneration", value: 20, actor: npcConv, item: { type: "action", slug: "regeneration", flags: {} } });
  same("Converted creature Regeneration 20 × HP% (Lv 10)", mobRegen.resolveValue(mobRegen.value), R.convertRegen(20, 10));
  const mobSneak = new FakeRuleElement({ _eval: true, key: "DamageDice", selector: "strike-damage", diceNumber: 2, actor: npcConv, item: { type: "action", slug: "sneak-attack", flags: {} } });
  same("Converted creature Sneak Attack 2 dice × S_mob (Lv 10)", mobSneak.resolveValue(mobSneak.diceNumber), Math.max(1, R.rhu(2 * R.sMob(10))));
  const rawSneak = new FakeRuleElement({ _eval: true, key: "DamageDice", selector: "strike-damage", diceNumber: 2, actor: { ...npcConv, flags: {} }, item: { type: "action", slug: "sneak-attack", flags: {} } });
  same("Unconverted creature rule elements untouched", rawSneak.resolveValue(rawSneak.diceNumber), 2);

  // A Strike rule's melee attack on a converted creature
  const strikeWeapon = new FakeWeapon({ damage: { dice: 1, die: "d6" } }, npcConv);
  strikeWeapon.rule = { key: "Strike" };
  const synth = { _source: { system: { bonus: { value: 22 }, damageRolls: { a: { damage: "2d8+8", damageType: "piercing" } } } }, updateSource(u) { this.updated = u; } };
  strikeWeapon._npcAttacks = [synth];
  strikeWeapon.toNPCAttacks({ keepId: true });
  same("Strike rule attack: the level comes off its bonus", synth.updated?.["system.bonus.value"], 12);
  same("Strike rule attack: Branch 4 damage", synth.updated?.["system.damageRolls"]?.a?.damage, R.convertDamage({ branchHint: "mobStrike", level: 10, formula: "2d8+8", adjustment: "none" }).formula);
  const sheetMelee = { _source: { system: { bonus: { value: 22 }, damageRolls: {} } }, updateSource(u) { this.updated = u; } };
  const realWeapon = new FakeWeapon({ damage: { dice: 1, die: "d6" } }, npcConv);
  realWeapon._npcAttacks = [sheetMelee];
  realWeapon.toNPCAttacks();
  same("A real weapon's generated attack is left to the conversion", sheetMelee.updated, undefined);
  // PF2e's toNPCAttacks returns [this attack, ...alternate usages' attacks], and each alternate usage
  // (a clone keeping `rule`) is converted by its own wrapped call: the outer one converts only its own.
  const altMelee = { _source: { system: { bonus: { value: 12 }, damageRolls: {} } }, updateSource(u) { this.updated = u; } };
  const primary = { _source: { system: { bonus: { value: 22 }, damageRolls: {} } }, updateSource(u) { this.updated = u; } };
  const withAlt = new FakeWeapon({ damage: { dice: 1, die: "d6" } }, npcConv);
  withAlt.rule = { key: "Strike" };
  withAlt._npcAttacks = [primary, altMelee];
  withAlt.toNPCAttacks({ keepId: true });
  same("Strike rule attack: an alternate usage is not converted a second time", altMelee.updated, undefined);
  same("Strike rule attack: the weapon's own attack is", primary.updated?.["system.bonus.value"], 12);

  // Shields & consumables through the wrappers
  const steel = new FakeShield({ slug: "steel-shield", level: { value: 0 }, hardness: 5, hp: { value: 20, max: 20 }, runes: { reinforcing: 0 } }, pcActor(5));
  steel.prepareBaseData();
  same("Shield wrapper: Lv0 steel Hardness 3", steel.system.hardness, 3);
  const sturdy = new FakeShield({ slug: "sturdy-shield-minor", level: { value: 4 }, hardness: 8, hp: { value: 64, max: 64 }, runes: { reinforcing: 0 } }, pcActor(5));
  sturdy.prepareBaseData();
  same("Shield wrapper: Minor Sturdy 49 HP, value clamped", `${sturdy.system.hp.max}:${sturdy.system.hp.value}:${sturdy.system.hp.brokenThreshold}`, "49:49:24");
  same("Shield wrapper: source HP intact", sturdy._source.system.hp.value, 64);
  const reinf = new FakeShield({ slug: "steel-shield", level: { value: 0 }, hardness: 5, hp: { value: 20, max: 20 }, runes: { reinforcing: 1 } }, pcActor(5));
  reinf.prepareBaseData();
  same("Shield wrapper: runes applied first, then L = rune level", `${reinf.system.hardness}:${reinf.system.hp.max}`, `${R.rhu(8 * R.sMob(4))}:49`);
  const potion = new FakeConsumable({ slug: "healing-potion-major", level: { value: 18 }, damage: { formula: "8d8+30", kind: "healing", type: "vitality" }, description: { value: "<p>you regain @Damage[(8d8+30)[healing]] Hit Points.</p>" } }, pcActor(18));
  potion.prepareBaseData();
  same("Consumable wrapper: consume() formula", potion.system.damage.formula, "6d8+22");
  ok("Consumable wrapper: description enricher", potion.system.description.value.includes("@Damage[(6d8+22)[healing]]"));
  same("Consumable wrapper: source intact", potion._source.system.damage.formula, "8d8+30");
  const elixir = new FakeConsumable({ slug: "elixir-of-life-true", level: { value: 19 }, damage: { formula: "10d6+27", kind: "healing", type: "untyped" }, description: { value: "" } }, pcActor(19));
  elixir.prepareBaseData();
  same("Consumable wrapper: True Elixir of Life 6d6+26", elixir.system.damage.formula, "6d6+26");
  const acidFlask = new FakeConsumable({ slug: "acid-flask", level: { value: 1 }, damage: { formula: "1d6", kind: "damage", type: "acid" }, description: { value: "" } }, pcActor(1));
  acidFlask.prepareBaseData();
  same("Consumable wrapper: a rank 1 damaging consumable keeps its dice", acidFlask.system.damage.formula, "1d6");
  // The owner's ruling: a PC's damaging non-magical item rolls on its rank, as a magic item does, and
  // consume() rolls what the text says (tests/trueworld-damaging-items.test.mjs).
  const snareOn = (actor) => {
    const s = new FakeConsumable({ slug: "rending-snare", level: { value: 14 }, traits: { value: ["consumable", "mechanical", "snare", "trap"] }, damage: { formula: "10d8", kind: "damage", type: "piercing" }, description: { value: "" } }, actor);
    s.prepareBaseData();
    return s;
  };
  same("Consumable wrapper: Lv 14 Rending Snare consume() 7d8", snareOn(pcActor(14)).system.damage.formula, `${R.rhu(10 * R.sSpell(7))}d8`);
  same("Consumable wrapper: the snare's source intact", snareOn(pcActor(14))._source.system.damage.formula, "10d8");
  same("Consumable wrapper: a loot actor's snare keeps 10d8", snareOn({ type: "loot", flags: {} }).system.damage.formula, "10d8");
  const breath = new FakeConsumable({ slug: "green-dragons-breath-potion-wyrm", level: { value: 17 }, traits: { value: ["consumable", "magical", "poison", "potion"] }, damage: { formula: "10d6", kind: "damage", type: "poison" }, description: { value: "" } }, pcActor(17));
  breath.prepareBaseData();
  same("Consumable wrapper: a magic breath potion's consume() is on its rank", breath.system.damage.formula, `${R.rhu(10 * R.sSpell(9))}d6`);
  {
    const policy = (traits, type = "consumable") => IN.policyFor({ type, traits, level: 15, actorType: "character", actorLevel: 15 });
    same("Inline: an alchemical poison's stage on its rank", IN.rewriteInlineRolls("@Damage[9d6[poison]]", policy(["alchemical", "poison"]), () => null).html, `@Damage[${R.rhu(9 * R.sSpell(8))}d6[poison]|options:trueworld:scaled]`);
    same("Inline: a snare's damage on its rank", policy(["snare", "trap"]).decide("10d8[piercing]", "damage").why, "pc-mundane-item");
    same("Inline: a talisman's damage on its rank", policy(["magical", "talisman"]).decide("10d6[fire]", "damage").why, "pc-magic-item");
    same("Inline: a talisman's healing is kept", policy(["magical", "talisman"]).decide("(2d8+5)[healing]", "healing").kind, "keep");
    same("Inline: a mundane item's healing is kept", policy([], "armor").decide("3d8[healing]", "healing").kind, "keep");
    same("Inline: a bomb keeps its damage", policy(["alchemical", "bomb"], "weapon").decide("4d6[fire]", "damage").why, "pc-branch7-item");
    same("Inline: ammunition keeps its damage", policy(["consumable", "magical"], "ammo").decide("6d6[force]", "damage").why, "pc-branch7-item");
    same("Inline: a non-magical weapon keeps its damage", policy([], "weapon").decide("4d6[fire]", "damage").why, "pc-branch7-item");
  }
  // The formula is the item's, so every holder on the Trueworld ruler reads it (tests/trueworld-healing-items.test.mjs).
  const majorOn = (actor) => {
    const p = new FakeConsumable({ slug: "healing-potion-major", level: { value: 18 }, damage: { formula: "8d8+30", kind: "healing", type: "vitality" }, description: { value: "" } }, actor);
    p.prepareBaseData();
    return p.system.damage.formula;
  };
  const twState = (sourceState) => ({ [SUITE]: { tw: { state: { sourceState } } } });
  same("Consumable wrapper: converted NPC 6d8+22", majorOn({ type: "npc", flags: twState("converted") }), "6d8+22");
  same("Consumable wrapper: unconverted NPC keeps 8d8+30", majorOn({ type: "npc", flags: twState("raw") }), "8d8+30");
  same("Consumable wrapper: loot / merchant 6d8+22", majorOn({ type: "loot", flags: {} }), "6d8+22");
  same("Consumable wrapper: world item 6d8+22", majorOn(null), "6d8+22");
  same("Consumable wrapper: familiar keeps 8d8+30", majorOn({ type: "familiar", flags: {} }), "8d8+30");
  {
    const echoed = new FakeConsumable({ slug: "healing-potion-major", level: { value: 18 }, damage: { formula: "8d8+30", kind: "healing", type: "vitality" }, description: { value: "" } }, { type: "loot", flags: {} });
    echoed.prepareBaseData();
    const sheet = { system: { damage: { formula: "6d8+22" }, price: { value: { gp: 9 } } } };
    ok("Sheet echo of the scaled formula is dropped", PC.dropEchoedConsumableFormula(echoed, sheet) && !("formula" in sheet.system.damage) && sheet.system.price.value.gp === 9);
    const typed = { "system.damage.formula": "5d8+20" };
    ok("A typed formula is kept", !PC.dropEchoedConsumableFormula(echoed, typed) && typed["system.damage.formula"] === "5d8+20");
  }
  same("Converted NPC equipment-effect Fast Healing scaled", PR.ruleOverride({ key: "FastHealing", field: "value", value: 10, itemLevel: 1, equipmentEffect: true, predicate: ["soothing-tonic:soothing-tonic-major"], actorType: "npc", converted: true }), 7);
  same("Unconverted NPC equipment-effect Fast Healing untouched", PR.ruleOverride({ key: "FastHealing", field: "value", value: 10, itemLevel: 1, equipmentEffect: true, predicate: ["soothing-tonic:soothing-tonic-major"], actorType: "npc", converted: false }), undefined);

  // Battle Form through the wrapper (PF2e merges brackets in beforePrepareData, Trueworld after)
  const bfItem = { system: { level: { value: 4 } } };
  const bear = new FakeBattleForm({
    key: "BattleForm",
    actor: pcActor(8),
    item: bfItem,
    overrides: { strikes: { claw: { damage: { dice: 1, die: "d8" } } }, armorClass: { modifier: 0 } },
    brackets: [{ start: 4, value: { armorClass: { modifier: "18 + @actor.level" }, skills: { athletics: { modifier: 16 } }, strikes: { claw: { damage: { dice: 1, die: "d8", modifier: 9 }, modifier: 16 } }, tempHP: 15 } }],
  });
  bear.beforePrepareData();
  same("BattleForm wrapper: AC", bear.overrides.armorClass.modifier, "18");
  same("BattleForm wrapper: attack", bear.overrides.strikes.claw.modifier, 9);
  same("BattleForm wrapper: idempotent per instance", (bear.beforePrepareData(), bear.overrides.strikes.claw.modifier), 9);
  const bearCreate = new FakeBattleForm({ key: "BattleForm", actor: pcActor(8), item: bfItem, overrides: { tempHP: 15 } });
  bearCreate.onCreate();
  same("BattleForm onCreate Temp HP scaled", bearCreate.createdTempHP, 8);
  same("BattleForm onCreate leaves overrides as found", bearCreate.overrides.tempHP, 15);

  // Unamped cantrip & self-only riders through SpellPF2e#getDamage's transform
  class TRoll {
    constructor(formula, data = {}, options = {}) {
      this.formula = formula;
      this.data = data;
      this.options = options;
      this.instances = [];
    }
  }
  const arcRoll = new TRoll("6d4[electricity]");
  arcRoll.instances = [{ formula: "6d4", type: "electricity", persistent: false }];
  const arcSpell = { slug: "electric-arc", rank: 5, actor: { type: "character", level: 10 }, isCantrip: true, baseRank: 1, system: { traits: { value: ["cantrip", "concentrate", "electricity", "manipulate"], otherTags: [] }, damage: { "0": { formula: "2d4", type: "electricity" } }, heightening: { type: "interval", interval: 1, damage: { "0": "1d4" } } } };
  const arcRes = Checks.transformSpellDamageResult(arcSpell, { template: { damage: { roll: arcRoll, breakdown: [] }, modifiers: [] }, context: { castRank: 5 } });
  same("Unamped Electric Arc R5 6d4 → 4d4 (no S_spell)", arcRes.template.damage.roll.formula, "4d4[electricity]");
  same("Unamped cantrip branch tag", arcRes._twBranch, "cantrip");
  const ampRoll = new TRoll("4d6[force]");
  ampRoll.instances = [{ formula: "4d6", type: "force", persistent: false }];
  const ampSpell = { ...arcSpell, slug: "imaginary-weapon", system: { ...arcSpell.system, traits: { value: ["attack", "cantrip", "psychic"], otherTags: ["psi-cantrip", "amped"] } } };
  const ampRes = Checks.transformSpellDamageResult(ampSpell, { template: { damage: { roll: ampRoll, breakdown: [] }, modifiers: [] }, context: { castRank: 5 } });
  same("Amped cantrip scales by Branch 2 S_spell(5)", ampRes.template.damage.roll.formula, "3d6[force]");
  const potRoll = new TRoll("10d6+5[fire]");
  potRoll.instances = [{ formula: "10d6+5", type: "fire", persistent: false }];
  const potencyMod = { slug: "sorcerous-potency", modifier: 5, type: "status", enabled: true, ignored: false };
  const potRes = Checks.transformSpellDamageResult({ slug: "fireball", rank: 5, actor: { type: "character", level: 10 }, system: { traits: { value: ["fire"] } } }, { template: { damage: { roll: potRoll, breakdown: [] }, modifiers: [potencyMod] }, context: { castRank: 5 } });
  same("Self rider lifted out of Branch 2 (10d6 → 8d6, +5 kept)", potRes.template.damage.roll.formula, "(8d6+5)[fire]");
  same("selfSpellRiderTotal", Checks.selfSpellRiderTotal({ template: { modifiers: [potencyMod, { slug: "spell-effect-courageous-anthem", modifier: 1, enabled: true }] } }), 5);

  // Treat Wounds through the preCreate hook (returns false and re-posts the Trueworld roll)
  const created = [];
  const prevChat = globalThis.ChatMessage;
  globalThis.ChatMessage = { implementation: { create: async (data, opts) => created.push({ data, opts }) } };
  class EvalRoll {
    constructor(f) {
      this.formula = f;
    }
    async evaluate() {
      this.total = 7;
      return this;
    }
    toJSON() {
      return { formula: this.formula, total: this.total };
    }
  }
  // PF2e 8.7.0 shape: DamageRoll#formula drops the [healing] tag ("2d8 + 10"); the kind is on
  // `roll.kinds`; the bonus is the expert 10 while the DC carries a +3 prompt modifier (21).
  const pfHealRoll = Object.assign(new EvalRoll("2d8 + 10"), { kinds: new Set(["healing"]), dice: [{ number: 2, faces: 8, total: 9 }], total: 19 });
  same("PF2e-shaped healing roll read structurally", PC.vanillaHealingFormula(pfHealRoll), "{(2d8+10)[healing]}");
  same("Crit-fail damage roll is not healing", PC.vanillaHealingFormula(Object.assign(new EvalRoll("1d8"), { kinds: new Set(["damage"]), dice: [{ number: 1, faces: 8, total: 3 }], total: 3 })), null);
  // PF2e 8.7.2 gives the crit-fail `{(1d8)}` (untyped) BOTH kinds, read live: it is still damage
  same("Crit-fail untyped roll (damage + healing kinds) is not healing", PC.vanillaHealingFormula(Object.assign(new EvalRoll("1d8"), { kinds: new Set(["damage", "healing"]), dice: [{ number: 1, faces: 8, total: 3 }], total: 3 })), null);
  same("Treat Wounds critical failure plans no Trueworld healing", PC.planTreatWoundsHealing({ flags: { pf2e: { origin: { messageId: "c" }, context: { options: ["action:treat-wounds"], outcome: "criticalFailure", dc: { value: 14 } } } }, formula: "{(2d8)[healing]}", level: 5 }), null);
  const twMsg = {
    rolls: [pfHealRoll],
    actor: { type: "character", level: 10 },
    speaker: { actor: null },
    toObject() {
      return { _id: null, flavor: "Treat Wounds", flags: this.flags, speaker: this.speaker, rolls: [] };
    },
    flags: { pf2e: { origin: { messageId: "chk" }, context: { options: ["action:treat-wounds"], outcome: "success", dc: { value: 21 } } } },
  };
  same("Treat Wounds by an NPC passes through", PC.onPreCreateTreatWounds({ ...twMsg, actor: { type: "npc", level: 10 } }, { flags: twMsg.flags }, {}), true);
  same("Treat Wounds preCreate cancels vanilla healing", PC.onPreCreateTreatWounds(twMsg, { flags: twMsg.flags }, {}), false);
  same("Treat Wounds re-post is not intercepted again", PC.onPreCreateTreatWounds(twMsg, { flags: twMsg.flags }, { twTreatWounds: true }), true);
  await new Promise((r) => setTimeout(r, 0));
  same("Treat Wounds re-posted Trueworld healing", created[0]?.data?.rolls?.[0]?.formula, "{(2d6+6)[healing]}");
  same("Treat Wounds re-post marked", created[0]?.opts?.twTreatWounds, true);
  {
    const failing = Object.assign(new EvalRoll("2d8 + 10"), { kinds: new Set(["healing"]), dice: [{ number: 2, faces: 8, total: 9 }], total: 19 });
    failing.constructor = class {
      async evaluate() {
        throw new Error("boom");
      }
    };
    created.length = 0;
    same("Treat Wounds: failing re-roll still cancels first", PC.onPreCreateTreatWounds({ ...twMsg, rolls: [failing] }, { flags: twMsg.flags }, {}), false);
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    same("Treat Wounds: failure re-posts PF2e's own roll", created[0]?.data?.rolls?.[0]?.formula, "2d8 + 10");
    // ChatMessage.create resolving to undefined (a hook refused it) also falls back
    const seen = [];
    const prevCreate = globalThis.ChatMessage.implementation.create;
    globalThis.ChatMessage.implementation.create = async (data) => (seen.push(data), seen.length === 1 ? undefined : data);
    PC.onPreCreateTreatWounds(twMsg, { flags: twMsg.flags }, {});
    for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
    same("Treat Wounds: undefined create falls back to PF2e's roll", seen[1]?.rolls?.[0]?.formula, "2d8 + 10");
    globalThis.ChatMessage.implementation.create = prevCreate;
  }
  {
    const ctx = { dc: { value: 20 }, options: new Set(["action:treat-wounds"]) };
    Checks.applyWorldLadderDCs(null, ctx);
    same("World Ladder TW DC 20 → 18", ctx.dc.value, 18);
    ok("World Ladder tags the Treat Wounds rank", ctx.options.has(`${PC.TREAT_RANK_OPTION}expert`));
  }
  globalThis.ChatMessage = prevChat;

  // Major Striking ignores 5 Resistance (exact, on the evaluated roll)
  const slashRoll = () => ({ total: 20, instances: [{ type: "slashing", total: 20, persistent: false }, { type: "fire", total: 4, persistent: true }] });
  const res10 = { type: "character", system: { attributes: { resistances: [{ type: "slashing", value: 10 }] } } };
  const res3 = { type: "character", system: { attributes: { resistances: [{ type: "slashing", value: 3 }] } } };
  const p10 = Damage.applyMajorStrikingPierce({ damage: slashRoll(), actor: res10, item: major });
  same("Major Striking vs Res 10 adds 5", `${p10.pierced}:${p10.damage.total}:${p10.damage.instances[0].total}`, "5:25:25");
  same("Persistent instance untouched", p10.damage.instances[1].total, 4);
  same("Major Striking vs Res 3 adds 3 (never more than the resistance)", Damage.applyMajorStrikingPierce({ damage: slashRoll(), actor: res3, item: major }).pierced, 3);
  same("Greater Striking never pierces", Damage.applyMajorStrikingPierce({ damage: slashRoll(), actor: res10, item: greater }).pierced, 0);
  same("No resistance, no change", Damage.applyMajorStrikingPierce({ damage: slashRoll(), actor: { system: { attributes: { resistances: [] } } }, item: major }).pierced, 0);

  // Shield Block: ActorPF2e#applyDamage writes `_source − damage`, then PhysicalItemPF2e#_preUpdate
  // clamps to the (Trueworld) max. A full Minor Sturdy (64 stored, 49 shown) blocking 10 must show 39.
  const full = new FakeShield({ slug: "sturdy-shield-minor", level: { value: 4 }, hardness: 8, hp: { value: 64, max: 64 }, runes: { reinforcing: 0 } }, pcActor(5));
  full.prepareBaseData();
  PC.markShieldSourceWrites(full.actor, 1);
  const block = { system: { hp: { value: 64 - 10 } } };
  await full._preUpdate(block);
  same("Shield Block 10 on a full converted shield → 39", block.system.hp.value, 39);
  const block1 = { "system.hp.value": 63 };
  await full._preUpdate(block1);
  same("Shield Block 1 on a full converted shield → 48 (not clamped to 34)", block1["system.hp.value"], 48);
  PC.markShieldSourceWrites(full.actor, -1);
  const repair = { system: { hp: { value: 44 } } };
  await full._preUpdate(repair);
  same("Shield Repair / sheet writes (shown HP) pass untouched", repair.system.hp.value, 44);
  const converged = new FakeShield({ slug: "sturdy-shield-minor", level: { value: 4 }, hardness: 8, hp: { value: 39, max: 64 }, runes: { reinforcing: 0 } }, pcActor(5));
  converged.prepareBaseData();
  PC.markShieldSourceWrites(converged.actor, 1);
  const block2 = { system: { hp: { value: 29 } } };
  await converged._preUpdate(block2);
  same("Once stored ≤ shown, damage writes are already Trueworld", block2.system.hp.value, 29);
  PC.markShieldSourceWrites(converged.actor, -1);

  // Major Striking stands aside where PF2e already ignores the resistance, and on final/skipIWR calls
  const fireRes = { type: "character", system: { attributes: { resistances: [{ type: "fire", value: 10 }] } } };
  const fireRoll = (ignore = []) => ({ total: 12, options: { bypass: { resistance: { ignore, redirect: [] } } }, instances: [{ type: "fire", total: 12, persistent: false }] });
  same("Major Striking vs Res 10 fire adds 5", Damage.applyMajorStrikingPierce({ damage: fireRoll(), actor: fireRes, item: major }).pierced, 5);
  same("Major Striking skips a bypassed resistance (Greater Flaming)", Damage.applyMajorStrikingPierce({ damage: fireRoll([{ type: "fire", max: Infinity }]), actor: fireRes, item: major }).pierced, 0);
  ok("applyDamage pierce skips final and skipIWR", /!isHealingDamage\(args\.damage\) && !args\.skipIWR && !args\.final/.test(read(`${FEATURE}/damage.mjs`)));

  // Brilliant vs a fiend: fire d4 and spirit d4 are both everyday dice of one rune → one d4
  const brilliantW = new FakeWeapon({ damage: { dice: 1, die: "d8" }, runes: { striking: 1, property: ["brilliant"] }, traits: { value: [] } }, synActor, {});
  brilliantW.id = "w2";
  brilliantW.prepareBaseData();
  const bTest = new Set(["item:id:w2"]);
  const bDice = [
    { slug: "brilliant", diceNumber: 1, dieSize: "d4", damageType: "fire", critical: null, enabled: true },
    { slug: "brilliant", diceNumber: 1, dieSize: "d4", damageType: "spirit", critical: null, enabled: true },
  ];
  for (const d of bDice) alt.applyTo(d, { item: brilliantW, test: bTest });
  same("Brilliant: first everyday die kept as 1d4", `${bDice[0].dieSize}:${bDice[0].enabled}`, "d4:true");
  same("Brilliant: second everyday die suppressed", bDice[1].enabled, false);
  const offFiend = [
    { slug: "brilliant", diceNumber: 1, dieSize: "d4", damageType: "spirit", critical: null, enabled: false },
    { slug: "brilliant", diceNumber: 1, dieSize: "d4", damageType: "fire", critical: null, enabled: true },
  ];
  const bTest2 = new Set(["item:id:w2"]);
  for (const d of offFiend) alt.applyTo(d, { item: brilliantW, test: bTest2 });
  same("Brilliant off a fiend: disabled spirit die claims nothing, fire kept", offFiend[1].enabled, true);
  // Deathdrinking (crit-only dice) slotted before Flaming: slot order picks one rune, never both
  const ddW = new FakeWeapon({ damage: { dice: 1, die: "d8" }, runes: { striking: 1, property: ["deathdrinking", "flaming"] }, traits: { value: [] } }, synActor, {});
  ddW.prepareBaseData();
  const ddDice = [
    { slug: "deathdrinking", diceNumber: 1, dieSize: "d6", damageType: "void", critical: true, enabled: true },
    { slug: "flaming", diceNumber: 1, dieSize: "d6", damageType: "fire", critical: null, enabled: true },
    { slug: "flaming", diceNumber: 1, dieSize: "d10", damageType: "fire", category: "persistent", critical: true, enabled: true },
  ];
  const ddTest = new Set(["dd"]);
  for (const d of ddDice) alt.applyTo(d, { item: ddW, test: ddTest });
  same("Deathdrinking first in slot order is the damaging rune", ddDice[0].enabled, true);
  same("Flaming after it is suppressed (everyday and crit)", `${ddDice[1].enabled}:${ddDice[2].enabled}`, "false:false");
  const ddOff = [
    { slug: "deathdrinking", diceNumber: 1, dieSize: "d6", damageType: "void", critical: true, enabled: false },
    { slug: "flaming", diceNumber: 1, dieSize: "d6", damageType: "fire", critical: null, enabled: true },
  ];
  for (const d of ddOff) alt.applyTo(d, { item: ddW, test: new Set(["dd2"]) });
  same("Deathdrinking that does not apply leaves Flaming as the rune (1d4)", `${ddOff[1].enabled}:${ddOff[1].dieSize}`, "true:d4");

  // Fortissimo's upgrade lands after the deferred cap; the damage-domain adjustment holds it to +2
  ok("Status cap adjustment installed on the damage domain", synActor.synthetics.modifierAdjustments?.damage?.includes(PC.statusCapAdjustment));
  // PF2e's adjustModifiers resets `applications = 0` on every adjustment it is handed (strict mode):
  // a frozen entry threw "object is not extensible" on every PC damage roll (v2.12.1).
  {
    let threw = null;
    try {
      for (const list of [synActor.synthetics.modifierAdjustments.damage, synActor.synthetics.damageAlterations["strike-damage"], synActor.synthetics.damageAlterations["inline-damage"]]) {
        for (const entry of list ?? []) entry.applications = 0;
      }
    } catch (error) {
      threw = error;
    }
    ok("Synthetics entries accept PF2e's bookkeeping (adjustModifiers)", !threw, threw?.message);
    const pushed = [...Object.values(synActor.synthetics.modifierAdjustments), ...Object.values(synActor.synthetics.damageAlterations)].flat().filter((e) => e?._tw);
    ok("No Trueworld synthetic entry is frozen or sealed", pushed.length >= 3 && pushed.every((e) => Object.isExtensible(e) && !Object.isFrozen(e)));
  }
  const adj = PC.statusCapAdjustment;
  same("Fortissimo-upgraded anthem damage +3 → +2", adj.test(["bonus:type:status", "bonus:slug:courageous-anthem"]) ? adj.getNewValue(3) : 3, 2);
  same("Plain anthem +1 untouched", adj.getNewValue(1), 1);
  same("Non-party status bonus not matched", adj.test(["bonus:type:status", "bonus:slug:heroism"]), false);
  same("Circumstance bonus not matched", adj.test(["bonus:type:circumstance", "bonus:slug:courageous-anthem"]), false);

  // Dial off: PF2e's own numbers come straight back (nothing was written)
  await game.settings.set(SUITE, C.SETTINGS.pcRules, false);
  const offW = new FakeWeapon({ damage: { dice: 1, die: "d12" }, runes: { striking: 3, property: [] }, traits: { value: [] } }, fighter);
  offW.prepareBaseData();
  same("Dial off: Major Striking back to 4 dice", offW.system.damage.dice, 4);
  same("Dial off: heritage Resistance back to PF2e formula", resist.resolveValue(resist.value), "max(1,floor(@actor.level/2))");
  const offPotion = new FakeConsumable({ slug: "healing-potion-major", level: { value: 18 }, damage: { formula: "8d8+30", kind: "healing", type: "vitality" }, description: { value: "" } }, pcActor(18));
  offPotion.prepareBaseData();
  same("Dial off: potion back to 8d8+30", offPotion.system.damage.formula, "8d8+30");
  same("Dial off: Treat Wounds hook passes through", PC.onPreCreateTreatWounds(twMsg, { flags: twMsg.flags }, {}), true);
  same("Dial off: synthetics not installed", PC.applyPcCombatSynthetics(pcActor(10, { synthetics: { modifiers: {}, damageAlterations: {}, striking: {} } })), false);
  await game.settings.set(SUITE, C.SETTINGS.pcRules, true);

  globalThis.Hooks = prevHooks;
  globalThis.CONFIG = prevConfig;
  globalThis.game.pf2e = prevPf2e;
}

// ── 10f. Pins against the installed PF2e bundle (PF2E_BUNDLE=<pf2e.mjs> to test another; skipped when none) ──
// Minified names change between PF2e builds, so every pin matches an identifier as \w.
{
  const bundlePath = process.env.PF2E_BUNDLE || join(process.env.HOME ?? "", ".local/share/FoundryVTT/Data/systems/pf2e/pf2e.mjs");
  if (existsSync(bundlePath)) {
    const B = readFileSync(bundlePath, "utf8");
    const sys = (() => {
      try {
        return JSON.parse(readFileSync(join(dirname(bundlePath), "system.json"), "utf8"));
      } catch {
        return {};
      }
    })();
    ok("PF2e bundle is 8.x", /^8\./.test(String(sys.version ?? "8")), `version ${sys.version}`);
    ok("PF2e RuleElement#resolveValue(value, default, opts)", /resolveValue\(e, t = 0, \{ evaluate: n = !0, resolvables: r = \{\}, warn: i = !0 \} = \{\}\)/.test(B));
    ok("PF2e AdjustModifier resolves lazily in getNewValue", /getNewValue: \(e\) => \{[\s\S]{0,120}this\.resolveValue\(this\.value\)/.test(B));
    ok("PF2e DamageAlteration resolves via the rule", /n\.resolveValue\?\.\(n\.value, null, \{ resolvables: r \}\)/.test(B));
    ok("PF2e WeaponPF2e#prepareBaseData sets dice = base + striking", /this\.system\.damage\.dice = a === 1 && !this\.flags\.pf2e\.battleForm/.test(B));
    ok("PF2e deadly/forceful read capped dice (dice − source)", /e\.system\.damage\.dice - e\._source\.system\.damage\.dice/.test(B));
    ok("PF2e synthetic striking raises dice at roll time", /\w\.bonus \+ 1\)/.test(B));
    ok("PF2e property rune dice slug = sluggify(rune)", /let i = sluggify\(t\);/.test(B));
    ok("PF2e strike dice apply alterations with item & test", /for \(let t of n\) t\.applyAlterations\(\{\s*item: e,\s*test: \w\s*\}\)/.test(B));
    ok("PF2e inline rolls apply base damage alterations", /function applyBaseDamageAlterations\(\{ actor: e, item: t, base: n, domains: r, rollOptions: i \}\)/.test(B));
    ok("PF2e Elemental Blast domains include elemental-blast-damage", /`\$\{\w\}-damage`/.test(B) && /\w = `elemental-blast`/.test(B));
    ok("PF2e ShieldPF2e applies reinforcing runes in prepareBaseData", /this\.system\.hardness = adjustFromUpgrades\(`hardness`/.test(B));
    ok("PF2e ConsumablePF2e#consume rolls system.damage.formula", /let \{ formula: e, type: t, kind: n \} = this\.system\.damage;/.test(B));
    ok("PF2e BattleForm merges brackets in beforePrepareData", /n && \(this\.overrides = foundry\.utils\.mergeObject\(this\.overrides, n\.value\)\)/.test(B));
    ok("PF2e Treat Wounds healing roll shape", /new \w+\(`\{\(\$\{l\}\)\$\{i === `criticalFailure` \? `` : `\[healing\]`\}\}`\)/.test(B));
    ok("PF2e Treat Wounds copies check flags onto the healing message", /pf2e: \{ origin: \{ messageId: n\.id \} \}/.test(B));
    ok("PF2e Modifier exposes bonus:type option for adjustments", /\$\{this\.kind\}:\$\{e\}:\$\{this\[e\]\}/.test(B));
    ok("PF2e getDamage returns template.modifiers", /materials: Array\.from\(\w\.materials\),\s*modifiers: \w/.test(B));
  } else {
    ok("PF2e bundle pins skipped (no local PF2e install)", true);
  }
}

// Structural pins for the new modules
{
  const autoSrc = read(`${FEATURE}/pc-automation.mjs`);
  ok("pc-automation: no import-time Hooks", !/^Hooks\./m.test(autoSrc));
  ok("pc-automation: Hooks only inside installPcAutomation", (autoSrc.match(/Hooks\.on\(/g) ?? []).length === 1 && /export function installPcAutomation[\s\S]*Hooks\.on\("preCreateChatMessage"/.test(autoSrc));
  ok("pc-automation: wrappers via core/wrapper.mjs", /from "\.\.\/\.\.\/core\/wrapper\.mjs"/.test(autoSrc));
  ok("pc-automation: never writes item/actor documents", !/\.update\(|updateEmbeddedDocuments|setFlag\(/.test(autoSrc));
  ok("pc-automation: no prefers-reduced-motion", !/prefers-reduced-motion/.test(autoSrc));
  ok("index installs PC automation in onInit", /function onInit\(\)[\s\S]*pc\.installPcAutomation\(\{ active: \(\) => LIVE \}\)/.test(read(`${FEATURE}/index.mjs`)));
  ok("actors installs PC synthetics after PF2e prepares", /applyPcPreparation\(this\);[\s\S]{0,200}applyPcCombatSynthetics\(this\)/.test(read(`${FEATURE}/actors.mjs`)));
  ok("pcRules dial is a toggle", C.TOGGLE_KEYS.includes("pcRules") && C.SETTINGS.pcRules === "tw.pcRules");
  ok("pcRules dial defaults on", S.readDials().pcRules === true);
}

// ── Live-play fixes: flat-check DCs, healing-received under the ceiling, the stateRev write, basic-save Severe Blow ──
{
  // 1. A flat check's DC never moves with level, in any form; every other DC shifts as before.
  const s10 = (txt) => R.stripInlineDCs(txt, 10);
  for (const flat of [
    "@Check[flat|dc:5]",
    "@Check[dc:20|type:flat]",
    "@Check[type:flat|dc:5]",
    "@Check[flat|showDC:all|dc:11]",
    "@Check[flat|DC:15]",
    "DC 5 flat check",
    "a DC 11 flat check or",
    "DC 11 <strong>flat</strong>",
    "a flat check (DC 5)",
    "a flat check against DC 11",
  ]) same(`Flat DC untouched: ${flat}`, s10(flat), flat);
  same("Non-flat @Check still shifts (case kept)", s10("@Check[fortitude|DC:30]"), "@Check[fortitude|DC:20]");
  same("Non-flat @Check with basic still shifts", s10("@Check[reflex|dc:28|basic]"), "@Check[reflex|dc:18|basic]");
  same("Prose DC beside a flat check still shifts", s10("a DC 5 flat check, DC 20 Reflex"), "a DC 5 flat check, DC 10 Reflex");
  same("Shifted DC never drops below 1", s10("DC 5 Thievery"), "DC 1 Thievery");
  const hzFlat = R.buildActorConversionPlan({
    type: "hazard",
    system: {
      details: { level: { value: 10 }, disable: "@Check[thievery|dc:28] or a DC 5 flat check", routine: "@Check[dc:11|type:flat] each round" },
      attributes: { hp: { max: 40, value: 40 } },
    },
    items: [{ _id: "aura", type: "action", system: { traits: { value: [] }, description: { value: "DC 29 Will; DC 5 flat check to act" } } }],
  });
  same("Hazard Disable keeps its flat DC, shifts Thievery", hzFlat.actorUpdate["system.details.disable"], "@Check[thievery|dc:18] or a DC 5 flat check");
  ok("Hazard Routine with only a flat check is not rewritten", !("system.details.routine" in hzFlat.actorUpdate));
  same("Action text keeps its flat DC", hzFlat.itemUpdates.find((u) => u._id === "aura")?.["system.description.value"], "DC 19 Will; DC 5 flat check to act");

  // 2. PC healing: PF2e's healing-received bonus still applies, and the ceiling caps the total after it.
  {
    const proto = {
      calculateHealthDelta({ hp, delta }) {
        return { updates: { "system.attributes.hp.value": Math.clamp?.(hp.value - delta, 0, hp.max) ?? Math.min(hp.max, Math.max(0, hp.value - delta)) }, totalApplied: delta };
      },
    };
    const healer = Object.assign(Object.create(proto), {
      uuid: "Actor.heal-pc",
      name: "Healed PC",
      type: "character",
      level: 10,
      _source: { system: { details: { level: { value: 10 } }, attributes: { hp: { value: 1, temp: 0 } } } },
      system: { attributes: { ancestryhp: 6, classhp: 6, hp: { value: 1, max: 500, temp: 0 }, resistances: [] }, abilities: { con: { mod: 2 } } },
      flags: { [SUITE]: { tw: { trauma: { trauma: 0, traumaDoomed: 0 } } } },
      items: [],
      getCondition: () => null,
      hasCondition: () => false,
      async update(patch) {
        const v = patch["system.attributes.hp.value"];
        if (v !== undefined) this._source.system.attributes.hp.value = this.system.attributes.hp.value = v;
      },
    });
    const ceiling = (Actors.PREP.get(healer) ?? Actors.derivePcPrep(healer)).ceiling;
    // PF2e's applyDamage: healing-received +5 unless `final`, then calculateHealthDelta on `this`.
    const pf2eApply = async function (na) {
      const bonus = na.final ? 0 : 5;
      const k = this.calculateHealthDelta({ hp: this.system.attributes.hp, sp: null, delta: Math.trunc(na.damage) - bonus });
      await this.update(k.updates);
      return this;
    };
    const setHp = (v) => { healer._source.system.attributes.hp.value = healer.system.attributes.hp.value = v; };
    setHp(ceiling - 30);
    await Damage.applyDamageWrapper.call(healer, pf2eApply.bind(healer), { damage: -10 });
    same("Healing keeps PF2e's healing-received bonus (10 + 5)", healer.system.attributes.hp.value, ceiling - 15);
    setHp(ceiling - 12);
    await Damage.applyDamageWrapper.call(healer, pf2eApply.bind(healer), { damage: -10 });
    same("Ceiling caps healing AFTER the healing-received bonus", healer.system.attributes.hp.value, ceiling);
    ok("Healing ceiling shim leaves no own property behind", !Object.prototype.hasOwnProperty.call(healer, "calculateHealthDelta"));
    setHp(ceiling);
    let calledAtCeiling = false;
    await Damage.applyDamageWrapper.call(healer, async () => { calledAtCeiling = true; }, { damage: -10 });
    same("Healing at the ceiling never reaches PF2e", calledAtCeiling, false);
    const src = read(`${FEATURE}/damage.mjs`);
    ok("Healing clamp no longer re-applies healing as final", !/damage: -capped, final: true/.test(src));
  }

  // 3. The external-edit counter: only actors that hold a logged event, its own key only, never a token's delta.
  {
    const writes = [];
    const mk = (extra = {}) => ({
      uuid: `Actor.rev-${writes.length}-${Math.random()}`,
      documentName: "Actor",
      name: "Rev PC",
      type: "character",
      _source: { system: { attributes: { hp: { value: 10, temp: 0 } } } },
      system: { attributes: { hp: { value: 10, max: 20, temp: 0 } } },
      flags: { [SUITE]: { tw: { state: { schemaVersion: 1, sourceState: "converting", rawBackup: { hp: 99 }, stateRev: 4 }, eventLog: [{ eventId: "e1", snapshots: [] }] } } },
      items: [],
      getCondition: () => null,
      hasCondition: () => false,
      async update(patch, opts) { writes.push({ who: this, patch, opts }); },
      ...extra,
    });
    const hpChange = { system: { attributes: { hp: { value: 8 } } } };
    const logged = mk();
    await Damage.onUpdateActorExternal(logged, hpChange, {}, "u-owner");
    const w = writes.find((x) => x.who === logged);
    same("stateRev bump writes only the counter's own key", w ? Object.keys(w.patch).join(",") : "none", `flags.${SUITE}.tw.state.stateRev`);
    same("stateRev bump value", w?.patch?.[`flags.${SUITE}.tw.state.stateRev`], 5);
    same("stateRev bump is marked internal", w?.opts?.twInternal, true);
    const noLog = mk({ flags: { [SUITE]: { tw: { state: { stateRev: 0 } } } } });
    await Damage.onUpdateActorExternal(noLog, hpChange, {}, "u-owner");
    ok("No stateRev write for an actor with no logged event", !writes.some((x) => x.who === noLog));
    const tokenActor = mk({ isToken: true });
    await Damage.onUpdateActorExternal(tokenActor, hpChange, {}, "u-owner");
    ok("No stateRev write into an unlinked token's delta", !writes.some((x) => x.who === tokenActor));
    const internal = mk();
    await Damage.onUpdateActorExternal(internal, hpChange, { twInternal: true }, "gm");
    ok("No stateRev write for Trueworld's own update", !writes.some((x) => x.who === internal));
    const itemEdit = mk();
    await Damage.onUpdateItemExternal({ type: "condition", slug: "wounded", parent: itemEdit }, { system: { value: { value: 1 } } }, {});
    same("Condition-edit bump also writes only the counter", Object.keys(writes.find((x) => x.who === itemEdit)?.patch ?? {}).join(","), `flags.${SUITE}.tw.state.stateRev`);
  }

  // 4. Severe Blow from basic-save damage applied by the saver's player: linked through the save.
  {
    const origin = { actor: "Actor.caster", uuid: "Actor.caster.Item.fireball", type: "spell", castRank: 3 };
    const ownerUser = { id: "u-owner", isGM: false };
    const otherUser = { id: "u-other", isGM: false };
    const dmgCard = { id: "dmg-fb", timestamp: Date.now(), flags: { pf2e: { context: { type: "damage-roll", sourceType: "save", outcome: null }, origin } } };
    const save = (id, actorId, outcome, extra = {}) => ({
      id,
      timestamp: Date.now(),
      author: ownerUser,
      flags: { pf2e: { context: { type: "saving-throw", actor: actorId, target: { actor: `Actor.${actorId}` }, outcome }, origin } },
      ...extra,
    });
    const pcPerm = { testUserPermission: (u) => u?.id === "u-owner" };
    same("Linked save: the PC's own critical-failure save", Damage.linkedSaveFor(dmgCard, "Actor.bs-pc", { messages: [save("s1", "bs-pc", "criticalFailure")], actor: pcPerm })?.id, "s1");
    same("Linked save: another PC's save never counts", Damage.linkedSaveFor(dmgCard, "Actor.bs-pc", { messages: [save("s2", "bs-other", "criticalFailure")], actor: pcPerm }), null);
    same("Linked save: a different item never counts", Damage.linkedSaveFor(dmgCard, "Actor.bs-pc", { messages: [save("s3", "bs-pc", "criticalFailure", { flags: { pf2e: { context: { type: "saving-throw", actor: "bs-pc", outcome: "criticalFailure" }, origin: { ...origin, uuid: "Actor.caster.Item.other" } } } })], actor: pcPerm }), null);
    same("Linked save: a save posted by a non-owner never counts", Damage.linkedSaveFor(dmgCard, "Actor.bs-pc", { messages: [save("s4", "bs-pc", "criticalFailure", { author: otherUser })], actor: pcPerm }), null);
    same("Linked save: a stale save never counts", Damage.linkedSaveFor(dmgCard, "Actor.bs-pc", { messages: [save("s5", "bs-pc", "criticalFailure", { timestamp: Date.now() - 600000 })], actor: pcPerm }), null);
    same("Linked save: only for a save-sourced damage card", Damage.linkedSaveFor({ ...dmgCard, flags: { pf2e: { context: { type: "damage-roll", sourceType: "attack" }, origin } } }, "Actor.bs-pc", { messages: [save("s6", "bs-pc", "criticalFailure")], actor: pcPerm }), null);

    let flags = { [SUITE]: { tw: { trauma: { trauma: 0, traumaDoomed: 0 }, state: { stateRev: 0 }, eventLog: [] } } };
    const pc = {
      id: "bs-pc",
      uuid: "Actor.bs-pc",
      documentName: "Actor",
      name: "Basic Save PC",
      type: "character",
      level: 10,
      _source: { system: { details: { level: { value: 10 } }, attributes: { hp: { value: 46, temp: 0 } } } },
      system: { attributes: { ancestryhp: 6, classhp: 6, hp: { value: 46, max: 46, temp: 0 }, resistances: [] }, abilities: { con: { mod: 2 } } },
      flags,
      items: [],
      getCondition: () => null,
      hasCondition: () => false,
      testUserPermission: (u) => u?.id === "u-owner",
      async update(patch) {
        const v = patch["system.attributes.hp.value"];
        if (v !== undefined) this._source.system.attributes.hp.value = this.system.attributes.hp.value = v;
        for (const k of ["trauma", "state", "eventLog"]) if (patch[`flags.${SUITE}.tw.${k}`]) flags[SUITE].tw[k] = patch[`flags.${SUITE}.tw.${k}`];
        if (patch[`flags.${SUITE}.tw.state.stateRev`] !== undefined) flags[SUITE].tw.state = { ...flags[SUITE].tw.state, stateRev: patch[`flags.${SUITE}.tw.state.stateRev`] };
      },
    };
    const prev = { users: globalThis.game.users, messages: globalThis.game.messages, fromUuid: globalThis.fromUuid };
    globalThis.game.users = { activeGM: { id: "gm" }, get: (id) => (id === "u-owner" ? ownerUser : id === "u-other" ? otherUser : null), filter: () => [{ id: "gm", isGM: true, active: true }] };
    globalThis.fromUuid = async (u) => (u === "Actor.bs-pc" ? pc : null);
    const hit = async (eventId, msgs) => {
      globalThis.game.messages = { contents: msgs, get: (id) => msgs.find((m) => m.id === id) ?? null };
      pc._source.system.attributes.hp.value = pc.system.attributes.hp.value = 46;
      Damage.seedGmShadow(pc);
      pc._source.system.attributes.hp.value = pc.system.attributes.hp.value = 8;
      await Damage.onUpdateActorExternal(pc, { system: { attributes: { hp: { value: 8 } } } }, {}, "u-owner");
      return Index.handleSocketMessage(
        { action: C.SOCKET_ACTIONS.commitTrauma, eventId, actorUuid: "Actor.bs-pc", realHpLoss: 38, postHp: 8, traumaGained: 0, traumaReason: null, messageId: dmgCard.id },
        null,
        { attested: "u-owner" },
      );
    };
    await hit("bs-other-save", [dmgCard, save("bs-s-other", "bs-other", "criticalFailure")]);
    same("Basic-save card with only another PC's save grants no Severe Blow", flags[SUITE].tw.trauma.trauma, 0);
    await hit("bs-fail-save", [dmgCard, save("bs-s-fail", "bs-pc", "failure")]);
    same("Basic-save card with the PC's plain failure grants no Severe Blow", flags[SUITE].tw.trauma.trauma, 0);
    const critSave = save("bs-s-crit", "bs-pc", "criticalFailure");
    await hit("bs-crit-save", [dmgCard, critSave]);
    same("Player-applied basic-save damage after a critically failed save is a Severe Blow", flags[SUITE].tw.trauma.trauma, 1);
    await hit("bs-crit-replay", [dmgCard, critSave]);
    same("The same save cannot Severe-Blow twice", flags[SUITE].tw.trauma.trauma, 1);
    globalThis.game.users = prev.users;
    globalThis.game.messages = prev.messages;
    globalThis.fromUuid = prev.fromUuid;
  }
}

/* ── The vitality seam (vitality.mjs) ─────────────────────────────────────
   Resource Bars and the PF2e HUD draw Trauma, the recoverable ceiling and a
   Severe Blow, and print only what this module returns. It must stay a
   reading: the rules' own numbers, nothing written, nothing decided about who
   sees what. A number that drifts here is wrong on two features at once and
   on neither of their checks. */
{
  const Vit = await imp("scripts/features/trueworld/vitality.mjs");
  const Rules = await imp("scripts/features/trueworld/rules.mjs");
  const Actors = await imp("scripts/features/trueworld/actors.mjs");
  const TwView = await imp("scripts/features/trueworld/view.mjs");
  const TwSettings = await imp("scripts/features/trueworld/constants.mjs");
  const { fakePc } = await imp("tools/trauma-fixtures.mjs");
  const vsrc = readFileSync(join(ROOT, "scripts/features/trueworld/vitality.mjs"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  ok("vitality.mjs writes nothing", !/setFlag|unsetFlag|\.update\(|\.create\(|\.delete\(|settings\.set/.test(vsrc));
  ok("vitality.mjs decides no visibility", !/isGM|seesTruth|testUserPermission|ownership/.test(vsrc));
  ok("vitality.mjs restates no formula", !/Math\.(floor|ceil|round)|\* ?0\.\d|\/ ?10\b/.test(vsrc));

  /* The track: five pips, the zone where the penalties begin, each tone the panel's. */
  same("TRAUMA_TRACK length", Vit.TRAUMA_TRACK.length, 5);
  for (const pip of Vit.TRAUMA_TRACK) {
    const r = Rules.resolveDamageTrauma({ rawDamage: 500, currentHp: 10, baseMaxHp: 49, trauma: pip.n - 1, level: 5 });
    same(`a Trauma on ${pip.n - 1} makes ${pip.n}`, r.newTrauma, pip.n);
    same(`TRAUMA_TRACK[${pip.n}].zone is where the rules' penalties apply`, pip.zone, r.penaltyAcSave !== 0);
    same(`TRAUMA_TRACK[${pip.n}].tone`, pip.tone, TwView.traumaTone(pip.n));
  }
  {
    const top = Vit.TRAUMA_TRACK.length;
    const r = Rules.resolveDamageTrauma({ rawDamage: 500, currentHp: 10, baseMaxHp: 49, trauma: top, level: 5 });
    ok("the track ends where the rules cap the count (one more becomes Doomed)", r.newTrauma === top && r.newTraumaDoomed === 1);
  }

  /* A character's reading is derivePcPrep's, which is the rules' ceiling. */
  for (const spec of [{}, { trauma: 1 }, { trauma: 3 }, { trauma: 5, traumaDoomed: 2 }, { drained: 2 }, { trauma: 2, drained: 1 }]) {
    const actor = fakePc(spec), v = Vit.pcVitality(actor), prep = Actors.derivePcPrep(actor);
    const id = `pcVitality(${JSON.stringify(spec)})`;
    same(`${id}.base`, v.base, prep.baseMaxHp);
    same(`${id}.drainedMax`, v.drainedMax, prep.drainedMaxHp);
    same(`${id}.ceiling`, v.ceiling, Rules.computeRecoverableCeiling(prep.baseMaxHp, { trauma: spec.trauma ?? 0, drained: spec.drained ?? 0, level: 5 }));
    same(`${id}.trauma`, v.trauma, spec.trauma ?? 0);
    same(`${id}.traumaDoomed`, v.traumaDoomed, spec.traumaDoomed ?? 0);
    same(`${id}.drained`, v.drained, spec.drained ?? 0);
    same(`${id}.tone`, v.tone, TwView.traumaTone(spec.trauma ?? 0));
    same(`${id}.penalty`, v.penalty, prep.penaltyAcSave !== 0);
  }
  ok("an NPC, a familiar and a hazard carry no Trauma", ["npc", "familiar", "hazard"].every((type) => Vit.pcVitality({ type, flags: {} }) === null) && Vit.pcVitality(null) === null);

  /* Bounded Vitality off: the Trauma is still read, the ceiling is not offered. */
  {
    const key = TwSettings.SETTINGS.pcHpChassis, was = settingsStore.get(key);
    settingsStore.set(key, false);
    const v = Vit.pcVitality(fakePc({ trauma: 3 }));
    ok("with Bounded Vitality off the reading carries no base and no ceiling", v.trauma === 3 && v.penalty === true && v.base === null && v.drainedMax === null && v.ceiling === null);
    settingsStore.set(key, was);
    ok("…and they come back with the dial", Vit.pcVitality(fakePc({ trauma: 3 })).ceiling > 0);
  }

  /* The newest Trauma event: the last log entry that has a reason. */
  {
    const ev = (events) => Vit.lastTraumaEvent(fakePc({ trauma: 1, events }));
    ok("no log, no event", ev([]) === null && Vit.lastTraumaEvent({}) === null && Vit.lastTraumaEvent(null) === null);
    const e = ev([{ id: "a", reason: "droppedToZero", at: 10 }, { id: "b", reason: "severeBlow", at: 20 }, { id: "c", reason: null, at: 30 }]);
    ok("the newest entry with a reason, as { id, reason, at, after }", e?.id === "b" && e.reason === Vit.TRAUMA_REASONS.severeBlow && e.at === 20 && JSON.stringify(e.after) === '["a"]');
    ok("after is every id logged before it, in the log's order, whatever the clocks say", JSON.stringify(ev([{ id: "x", reason: null, at: 90 }, { id: "y", reason: "droppedToZero", at: 50 }, { id: "z", reason: "severeBlow", at: 10 }]).after) === '["x","y"]');
    ok("an Undo's newest event cannot name the one it replaced", !ev([{ id: "a", reason: "droppedToZero", at: 10 }]).after.includes("b"));
    ok("an entry that gave no Trauma is passed over", ev([{ id: "c", reason: null, at: 30 }]) === null);
    const r = Rules.resolveDamageTrauma({ rawDamage: 30, isCrit: true, currentHp: 44, baseMaxHp: 49, trauma: 0, level: 5 });
    const z = Rules.resolveDamageTrauma({ rawDamage: 500, currentHp: 10, baseMaxHp: 49, trauma: 0, level: 5 });
    ok("TRAUMA_REASONS are the reasons resolveDamageTrauma gives", r.traumaReason === Vit.TRAUMA_REASONS.severeBlow && z.traumaReason === Vit.TRAUMA_REASONS.droppedToZero, `${r.traumaReason} / ${z.traumaReason}`);
    /* The log is written from commitTrauma's own strings (damage.mjs), which no rule function hands back. */
    const dmgSrc = read("scripts/features/trueworld/damage.mjs");
    const written = dmgSrc.match(/const traumaReason = [^;]*;/g) ?? [];
    ok("…and the reasons commitTrauma writes into the log", written.length > 0 && written.every((line) => Object.values(Vit.TRAUMA_REASONS).every((reason) => line.includes(`"${reason}"`))), written.join(" | "));
    ok("live() is Trueworld's preparation running, not its toggle", typeof Vit.live === "function" && Vit.live() === Actors.prepareActive());
  }

  /* Treat Wounds by rank is the table, and nothing while the PC rules are off. */
  {
    const ranks = ["untrained", "trained", "expert", "master", "legendary"];
    ok("untrained has no Treat Wounds", Vit.treatWoundsAt(0) === null && Vit.treatWoundsAt(9) === null);
    for (let rank = 1; rank < ranks.length; rank++) {
      const row = Rules.TREAT_WOUNDS_TABLE[ranks[rank]], got = Vit.treatWoundsAt(rank);
      ok(`treatWoundsAt(${rank}) is the table's ${ranks[rank]} row`, got?.rank === ranks[rank] && got.dc === row.dc && got.formula === row.formula && typeof got.critical === "string" && got.critical !== got.formula, JSON.stringify(got));
    }
    const key = TwSettings.SETTINGS.pcRules, was = settingsStore.get(key);
    settingsStore.set(key, false);
    ok("with the PC rules off Treat Wounds is PF2e's own", Vit.treatWoundsAt(2) === null);
    settingsStore.set(key, was);
  }
}

// Coverage: every level-, rank- or item-level number in PF2e's own compendia has a Trueworld
// handler, a named reason to keep it, or an owner ruling (tools/trueworld-coverage.mjs). A new
// PF2e release that adds an unowned number fails here. Skipped where PF2e is not installed.
let coverageNote = "coverage skipped (no PF2e packs)";
{
  const C = await import(pathToFileURL(join(ROOT, "tools/trueworld-coverage.mjs")).href);
  if (existsSync(C.DEFAULT_PACKS) && existsSync(join(C.DEFAULT_PACKS, "spells"))) {
    let hits = [];
    try {
      hits = await C.audit();
    } catch (error) {
      ok(`coverage audit runs (${error?.message ?? error})`, false);
    }
    const gaps = hits.filter(C.isGap);
    for (const g of gaps.slice(0, 20)) problems.push(`coverage gap: ${g.seam} · ${g.handler}: ${g.doc} (${g.pack}) ${g.raw ?? ""}`);
    ok(`coverage: ${hits.length} PF2e numbers, ${gaps.length} with no handler`, hits.length > 0 && gaps.length === 0);
    coverageNote = `coverage ${hits.length - gaps.length}/${hits.length}`;
  }
}

if (problems.length) {
  console.log(problems.map((p) => `  ✗ ${p}`).join("\n"));
  console.log(`\ntrueworld-check: ${problems.length} problem(s) in ${checks} checks`);
  process.exit(1);
}
console.log(`trueworld-check: ${checks} checks, 24/24 Golden Vectors, 27/27 calibration rows, PC rules automation, ${coverageNote}, 0 problems`);
process.exit(0);
