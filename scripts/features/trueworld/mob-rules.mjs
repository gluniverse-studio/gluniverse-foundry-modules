/**
 * Trueworld PF2e v2.0 — a converted creature's rule elements (GM Guide §4, steps 3 and 4).
 *
 * `buildActorConversionPlan` converts what a creature prints in its own fields: HP, Strikes,
 * resistances, weaknesses, an ability's inline damage. A creature also prints numbers inside its
 * items' rule elements — Sneak Attack's extra dice, Regeneration and Fast Healing, a resistance an
 * ability grants, a Strike an ability adds — and those reach PF2e through
 * `RuleElementPF2e#resolveValue`. Every one is scaled there, on what PF2e resolved, for a converted
 * creature of level 2 or more (a level ≤ 1 creature keeps its printed numbers):
 *
 *   - extra damage (DamageDice, flat damage FlatModifier / AdjustModifier, a dice-number
 *     DamageAlteration): × `S_mob(L)`, a die count at least 1;
 *   - Fast Healing, Regeneration, Temp HP, HP loss: × `S_hp(L)` (the HP % column), at least 1;
 *   - resistance and weakness: × the Res % column (`convertResistance`);
 *   - a spell's own damage is left to `SpellPF2e#getDamage`, which scales the whole roll (Branch 3).
 *
 * The Strike an ability adds (a Strike rule element) becomes a melee attack PF2e builds at prepare
 * time from the rule's printed numbers; `convertNpcAttack` gives it what the conversion plan gives
 * a printed Strike (the level off its attack bonus, Branch 4 damage). Pure: zero Foundry globals.
 */

import { clampLevel, convertDamage, convertRegen, convertResistance, rhu, sHp, sMob } from "./rules.mjs";

const isDamageSelector = (s) => /(^|-)damage$/.test(String(s ?? ""));
const isHealingSelector = (s) => /(^|-)healing$|^healing-received$/.test(String(s ?? ""));
const isSpellSelector = (s) => /(^|-)spell-(damage|healing)$/.test(String(s ?? ""));

/**
 * Which column scales one creature rule element's resolved value: "mob", "hp", "res" or null.
 * `ctx`: { key, field, selectors, mode, property, itemType, value }. A value read off the
 * creature's own statistics (`@actor.system.attributes.hp.max`) is already converted.
 */
export function mobRuleColumn(ctx = {}) {
  const { key, field = "value", mode = null, property = null } = ctx;
  const sels = Array.isArray(ctx.selectors) ? ctx.selectors : [];
  if (ctx.itemType === "spell") return null;
  if (mode === "multiply") return null;
  if (typeof ctx.value === "string" && /@actor\.(system\.)?attributes\.hp\b/.test(ctx.value)) return null;
  if (key === "FlatModifier" && field === "value" && sels.includes("hp")) return "hp";
  if (sels.length && sels.every(isSpellSelector)) return null;
  if (key === "DamageDice" && field === "diceNumber") return "mob";
  if ((key === "FlatModifier" || key === "AdjustModifier") && field === "value") {
    if (sels.length && sels.every(isDamageSelector)) return "mob";
    if (sels.length && sels.every(isHealingSelector)) return "hp";
    return null;
  }
  if (key === "DamageAlteration" && field === "value" && property === "dice-number" && sels.length && sels.every(isDamageSelector)) return "mob";
  if (["FastHealing", "TempHP", "LoseHitPoints"].includes(key) && field === "value") return "hp";
  if ((key === "Resistance" || key === "Weakness") && field === "value") return "res";
  return null;
}

/**
 * The Trueworld value for one converted creature's resolved rule-element number, or undefined
 * to keep PF2e's. `ctx` as `mobRuleColumn`, plus `level`.
 */
export function mobRuleScale(ctx = {}, resolved) {
  const L = clampLevel(ctx.level);
  if (L <= 1 || typeof resolved !== "number" || !Number.isFinite(resolved) || resolved === 0) return undefined;
  const column = mobRuleColumn(ctx);
  if (!column) return undefined;
  let out;
  if (column === "res") out = resolved > 0 ? convertResistance(resolved, L) : resolved;
  else if (column === "hp") out = resolved > 0 ? convertRegen(resolved, L) : rhu(resolved * sHp(L));
  else {
    const v = rhu(resolved * sMob(L));
    out = resolved > 0 ? Math.max(1, v) : v;
  }
  return out === resolved ? undefined : out;
}

/**
 * A Strike-rule melee attack on a converted creature: `{ bonus, damageRolls }` as PF2e built it
 * (`WeaponPF2e#toNPCAttacks`) → the converted pair, or null when nothing changes.
 */
export function convertNpcAttack({ bonus = null, damageRolls = {} } = {}, level) {
  const L = clampLevel(level);
  const out = {};
  if (L !== 0 && typeof bonus === "number" && Number.isFinite(bonus)) out.bonus = bonus - L;
  if (L >= 2) {
    const rolls = {};
    let changed = false;
    for (const [id, roll] of Object.entries(damageRolls ?? {})) {
      if (!roll || typeof roll.damage !== "string") {
        rolls[id] = roll;
        continue;
      }
      const conv = convertDamage({ branchHint: "mobStrike", level: L, formula: roll.damage, adjustment: "none" }).formula;
      rolls[id] = { ...roll, damage: conv };
      if (conv !== roll.damage) changed = true;
    }
    if (changed) out.damageRolls = rolls;
  }
  return Object.keys(out).length ? out : null;
}

/** The creature's printed Regeneration / Fast Healing text (the conversion plan writes it). */
export { convertHpDetails } from "./rules.mjs";
