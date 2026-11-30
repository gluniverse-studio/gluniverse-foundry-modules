/**
 * Trueworld PF2e v2.0 — live PC automation glue for PF2e 8.7.0 (§1.2, §1.4, §1.5, §1.6, §7.1).
 *
 * Every change here is DERIVED: wrappers run after PF2e prepares an item or while it resolves a
 * rule element, and synthetics are rebuilt on every actor preparation. Nothing is written to a
 * PC's items or actor, so switching Trueworld (or its `tw.pcRules` dial) off and resetting the
 * actor gives back PF2e's own numbers. Every decision is a pure function in `pc-rules.mjs`.
 *
 * PF2e 8.7.0 seams used (verified against `systems/pf2e/pf2e.mjs`):
 *   - `RuleElementPF2e#resolveValue`  — every rule element (FlatModifier, AdjustModifier's lazy
 *     `getNewValue`, DamageDice, DamageAlteration, ActiveEffectLike, TempHP, Resistance, ...)
 *     resolves its value data through it, so the formula is rewritten on the way in.
 *   - `WeaponPF2e#prepareBaseData`    — sets `system.damage.dice` from the striking rune.
 *   - `ShieldPF2e#prepareBaseData`    — applies reinforcing runes to hardness / HP / BT.
 *   - `ConsumablePF2e#prepareBaseData`— `consume()` rolls `system.damage.formula` as is.
 *   - `BattleFormRuleElement#beforePrepareData` / `onCreate` / `onDelete`.
 *   - `actor.synthetics.{modifiers,damageAlterations,striking}` — read lazily at roll time by
 *     `WeaponDamagePF2e.calculate`, `ElementalBlast#damage` and `augmentInlineDamageRoll`.
 */

import { warn } from "../../core/const.mjs";
import { MIXED, registerWrapper } from "../../core/wrapper.mjs";
import * as P from "./pc-rules.mjs";
import * as M from "./mob-rules.mjs";
import * as I from "./inline.mjs";
import { lvt, rhu, sSpell } from "./rules.mjs";
import { getSetting } from "./settings.mjs";
import { FLAGS, SETTINGS, readFlag } from "./constants.mjs";
import { hasFeat } from "../../core/pf2e-medicine.mjs";
import { twMedicBonus } from "./medicine-rules.mjs";
import { TREAT_HELD, afterTreatCheck } from "../../core/pf2e-treat-seam.mjs";

const t = (key) => globalThis.game?.i18n?.localize?.(key) ?? key;

let _active = () => false;
/** True while Trueworld is live and its PC-rules dial is on. */
export const pcRulesOn = () => !!_active() && getSetting(SETTINGS.pcRules) !== false;

const isPc = (actor) => actor?.type === "character";

/** A creature Trueworld has converted (its stats sit on the Trueworld ruler); read off the flag, never `rawBackup` alone. */
const isConvertedCreature = (actor) =>
  (actor?.type === "npc" || actor?.type === "hazard") && readFlag(actor?.flags, FLAGS.state)?.sourceState === "converted";

/** Holders with stats of their own; any other (loot, party, vehicle) is a stash, not a drinker. */
const STAT_HOLDERS = new Set(["character", "npc", "hazard", "familiar"]);

/**
 * Whether an item held by `actor` (null: a world or compendium item) reads Trueworld numbers:
 * a PC, a converted creature, or no creature at all (a stash, a shop, the sidebar), so a potion
 * reads what drinking it will heal. A creature still on printed numbers (an unconverted NPC or
 * hazard, a familiar) keeps PF2e's. The PC-rules dial gates all of it (`pcRulesOn`).
 */
export function onTrueworldRuler(actor) {
  if (!actor) return true;
  if (isPc(actor) || isConvertedCreature(actor)) return true;
  return !STAT_HOLDERS.has(actor.type);
}

export const isConvertedMob = isConvertedCreature;
const mobLevel = (actor) => Math.trunc(Number(actor?._source?.system?.details?.level?.value ?? actor?.level ?? 0) || 0);
const RULE_KEYS = new Set([
  "FlatModifier", "AdjustModifier", "DamageDice", "DamageAlteration",
  "ActiveEffectLike", "TempHP", "Resistance", "Weakness", "FastHealing", "LoseHitPoints",
]);
const sourceIdOf = (item) => String(item?.sourceId ?? item?._stats?.compendiumSource ?? item?.flags?.core?.sourceId ?? "");

function sluggify(text) {
  const fn = globalThis.game?.pf2e?.system?.sluggify;
  if (typeof fn === "function") return fn(String(text ?? ""));
  return String(text ?? "")
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function hasFeature(actor, slug) {
  const opts = actor?.rollOptions?.all;
  if (opts && opts[`feature:${slug}`]) return true;
  try {
    for (const item of actor?.items ?? []) if ((item.slug ?? item.system?.slug) === slug) return true;
  } catch {
    /* items not ready */
  }
  return false;
}

/* ── 1. Rule-element value interception ──────────────────────────────────── */

/** Build the pure `ruleOverride` context for one PF2e rule element (exported for the check). */
export function ruleContext(rule, value) {
  const actor = rule?.actor ?? rule?.item?.actor ?? null;
  const item = rule?.item ?? null;
  const field =
    value === rule?.value ? "value" : value === rule?.diceNumber ? "diceNumber" : value === rule?.dieSize ? "dieSize" : "other";
  const selectors = Array.isArray(rule?.selectors) && rule.selectors.length
    ? rule.selectors
    : Array.isArray(rule?.selector)
      ? rule.selector
      : rule?.selector
        ? [rule.selector]
        : [];
  let originLevel = null;
  try {
    const origin = item?.origin ?? null;
    if (origin && Number.isFinite(Number(origin.level))) originLevel = Number(origin.level);
  } catch {
    originLevel = null;
  }
  return {
    itemSlug: item?.slug ?? item?.system?.slug ?? "",
    itemType: item?.type ?? null,
    key: rule?.key,
    slug: rule?.slug ?? null,
    path: rule?.path ?? "",
    selectors,
    mode: rule?.mode ?? null,
    property: rule?.property ?? null,
    predicate: rule?.predicate ?? [],
    field,
    value,
    level: Number(actor?.level ?? actor?.system?.details?.level?.value ?? 1),
    originLevel,
    itemLevel: Number(item?.level ?? item?.system?.level?.value ?? 1),
    con: Number(actor?.abilities?.con?.mod ?? actor?.system?.abilities?.con?.mod ?? 0),
    selections: item?.flags?.system?.rulesSelections ?? {},
    features: new Set(P.OVERRIDE_FEATURES.filter((s) => hasFeature(actor, s))),
    actorType: actor?.type ?? null,
    converted: isConvertedCreature(actor),
    equipmentEffect: item?.type === "effect" && /\.equipment-effects\./.test(sourceIdOf(item)),
    spellEffect:
      item?.type === "effect" &&
      (/^spell-effect-/.test(String(item?.slug ?? item?.system?.slug ?? "")) || /\.spell-effects\./.test(sourceIdOf(item))),
  };
}

/** The converted creature an effect came from, or null (PF2e's `EffectPF2e#origin`). */
function effectOrigin(item) {
  if (item?.type !== "effect") return null;
  try {
    const origin = item.origin ?? null;
    return origin && origin !== item.actor ? origin : null;
  } catch {
    return null;
  }
}

export function creatureOrigin(item) {
  const origin = effectOrigin(item);
  return origin && isConvertedMob(origin) ? origin : null;
}

/** The character an effect came from (a spell a PC cast on a creature), or null. */
export function characterOrigin(item) {
  const origin = effectOrigin(item);
  return origin && isPc(origin) ? origin : null;
}

/** The pure `mobRuleScale` context for one rule element on a converted creature (exported for the check). */
export function mobRuleContext(rule, value) {
  const actor = rule?.actor ?? rule?.item?.actor ?? null;
  const field =
    value === rule?.value ? "value" : value === rule?.diceNumber ? "diceNumber" : value === rule?.dieSize ? "dieSize" : "other";
  const selectors = Array.isArray(rule?.selectors) && rule.selectors.length
    ? rule.selectors
    : Array.isArray(rule?.selector)
      ? rule.selector
      : rule?.selector
        ? [rule.selector]
        : [];
  return {
    key: rule?.key,
    field,
    selectors,
    mode: rule?.mode ?? null,
    property: rule?.property ?? null,
    itemType: rule?.item?.type ?? null,
    value: typeof value === "string" ? value : null,
    level: mobLevel(actor),
  };
}

/**
 * One rule decides each value. `ruleDecision` rewrites the value data before PF2e reads it (the
 * named class rules, "your level" → LvT, no level on a d20); otherwise what PF2e resolved is
 * rescaled afterwards: `rulePostScale` puts a spell's or an item's number on its rank,
 * `mobRuleScale` gives a converted creature's extra dice, healing and resistances its columns.
 */
function resolveValueWrapper(wrapped, value, ...rest) {
  let post = null;
  if ((typeof value === "string" || typeof value === "number") && RULE_KEYS.has(this?.key)) {
    try {
      const maker = creatureOrigin(this.item);
      if (maker && pcRulesOn() && isPc(this.actor)) {
        // A creature's effect on someone else (its weakness, its aura's Temp HP): its numbers are
        // the creature's, on the creature's columns at the creature's level.
        const ctx = { ...mobRuleContext(this, value), level: mobLevel(maker) };
        post = (out) => M.mobRuleScale(ctx, out);
      } else if (pcRulesOn() && isPc(this.actor)) {
        const ctx = ruleContext(this, value);
        const decision = P.ruleDecision(ctx);
        if (decision.reason) {
          if (decision.value !== undefined) value = decision.value;
        } else post = (out) => P.rulePostScale(ctx, out);
      } else if (_active() && isConvertedCreature(this.actor)) {
        // A converted creature drinking a potion heals on the item's ruler, as a PC does (the
        // equipment-effect branch of `ruleDecision`); every other number on it takes its columns.
        let decided = false;
        const caster = characterOrigin(this.item);
        if (caster && pcRulesOn()) {
          // A character's effect on a creature (a spell's resistance, a weakness it opens) is the
          // character's number: the character's rank ruler, at the character's level.
          const ctx = { ...ruleContext(this, value), actorType: "character", level: Number(caster.level ?? 1) || 1 };
          const decision = P.ruleDecision(ctx);
          decided = true;
          if (decision.reason) {
            if (decision.value !== undefined) value = decision.value;
          } else post = (out) => P.rulePostScale(ctx, out);
        } else if (pcRulesOn() && this.item?.type === "effect") {
          const decision = P.ruleDecision(ruleContext(this, value));
          if (decision.reason) {
            decided = true;
            if (decision.value !== undefined) value = decision.value;
          }
        }
        if (!decided) {
          const ctx = mobRuleContext(this, value);
          post = (out) => M.mobRuleScale(ctx, out);
        }
      }
    } catch (error) {
      warn("trueworld | rule-element override fell back to PF2e", error);
    }
  }
  const out = wrapped(value, ...rest);
  if (!post) return out;
  try {
    const next = post(out);
    return next === undefined ? out : next;
  } catch (error) {
    warn("trueworld | rule-element rescale fell back to PF2e", error);
    return out;
  }
}

/* ── 2. Weapons: Fundamental Striking 3-die cap & bombs ─────────────────── */

/** Cap one prepared PC weapon's base dice; records `_twStrike` on the prepared instance only. */
export function capWeaponDice(weapon) {
  if (!weapon || !isPc(weapon.actor)) return null;
  const sys = weapon.system;
  if (!sys?.damage?.die || weapon.flags?.pf2e?.battleForm || weapon.flags?.pf2e?.fixedAttack) return null;
  const raw = Math.trunc(Number(sys.damage.dice) || 0);
  const isBomb = (sys.traits?.value ?? []).includes("bomb");
  const printed = isBomb ? 1 : Math.trunc(Number(weapon._source?.system?.damage?.dice) || 1);
  const prior = weapon._twStrike;
  const rawDice = prior && prior.capped === raw ? prior.raw : raw;
  const res = P.capStrikeDice(rawDice, printed);
  sys.damage.dice = res.dice;
  weapon._twStrike = {
    raw: rawDice,
    capped: res.dice,
    overflow: res.overflow,
    majorStriking: Math.trunc(Number(sys.runes?.striking) || 0) >= 3,
  };
  return weapon._twStrike;
}

function weaponPrepareBaseWrapper(wrapped, ...args) {
  const res = wrapped(...args);
  try {
    // A fresh base preparation starts from source: forget the previous pass's memo first.
    delete this._twStrike;
    if (pcRulesOn()) capWeaponDice(this);
  } catch (error) {
    warn("trueworld | weapon dice cap failed", error);
  }
  return res;
}

/** True when a PC weapon carries a Major Striking rune (Trueworld: ignores 5 Resistance). */
export function isMajorStrikingWeapon(item) {
  if (!item || !isPc(item.actor) || !(item.isOfType?.("weapon") ?? item.type === "weapon")) return false;
  return Math.trunc(Number(item.system?.runes?.striking) || 0) >= 3 || !!item._twStrike?.majorStriking;
}

/* ── 3. Shields on PC inventory ──────────────────────────────────────────── */

export function applyPcShield(shield) {
  if (!shield || !isPc(shield.actor)) return null;
  const sys = shield.system;
  if (!sys?.hp) return null;
  const res = P.pcShieldStats({
    hardness: Number(sys.hardness) || 0,
    hpMax: Number(sys.hp.max) || 0,
    itemLevel: Number(shield.level ?? sys.level?.value ?? 0),
    reinforcing: Number(sys.runes?.reinforcing) || 0,
    slug: shield.slug ?? sys.slug ?? "",
  });
  sys.hardness = res.hardness;
  sys.hp.max = res.hp;
  sys.hp.brokenThreshold = res.bt;
  if (Number(sys.hp.value) > res.hp) sys.hp.value = res.hp;
  return res;
}

// Actors whose applyDamage is in flight: their shield writes are already in stored (vanilla) HP.
const SOURCE_WRITES = new WeakMap();
export function markShieldSourceWrites(actor, delta) {
  if (!actor || typeof actor !== "object") return;
  const n = (SOURCE_WRITES.get(actor) ?? 0) + delta;
  if (n > 0) SOURCE_WRITES.set(actor, n);
  else SOURCE_WRITES.delete(actor);
}

/**
 * ActorPF2e#applyDamage writes Shield Block damage as `_source.system.hp.value − damage`, and a
 * shield still holding its vanilla HP (64 stored, 49 shown) would lose that hit to PF2e's own
 * clamp in `PhysicalItemPF2e#_preUpdate`. The damage is moved onto the shown HP before that
 * clamp runs, so stored HP is in Trueworld numbers from the first block on. The sheet and Repair
 * already write shown HP and pass untouched.
 */
export function translateShieldDamageWrite(item, changes) {
  if (!pcRulesOn() || item?.type !== "shield" || !isPc(item.actor) || !SOURCE_WRITES.has(item.actor) || !changes) return false;
  const nested = changes.system?.hp;
  const next = nested && typeof nested.value === "number" ? nested.value : changes["system.hp.value"];
  if (typeof next !== "number") return false;
  const stored = Number(item._source?.system?.hp?.value);
  const shown = Number(item.system?.hp?.value);
  if (!Number.isFinite(stored) || !Number.isFinite(shown) || stored <= shown) return false;
  const value = Math.max(0, shown - Math.max(0, stored - next));
  if (nested && typeof nested.value === "number") nested.value = value;
  else changes["system.hp.value"] = value;
  return true;
}

function shieldPreUpdateWrapper(wrapped, changes, ...rest) {
  try {
    translateShieldDamageWrite(this, changes);
  } catch (error) {
    warn("trueworld | shield damage translation failed", error);
  }
  return wrapped(changes, ...rest);
}

function shieldPrepareBaseWrapper(wrapped, ...args) {
  const res = wrapped(...args);
  try {
    if (pcRulesOn()) applyPcShield(this);
  } catch (error) {
    warn("trueworld | shield conversion failed", error);
  }
  return res;
}

/* ── 4. Consumables: healing (Elixir of Life + Branch 2) and damage ────── */

/**
 * Scale one prepared healing consumable (Elixir of Life Branch 1, else Branch 2 by item level) when
 * its holder is on the Trueworld ruler (`onTrueworldRuler`). Derived only: PF2e prepares every item
 * from a fresh copy of `_source`, which is never touched, so moving the item copies the printed
 * numbers and the new holder scales them exactly once.
 */
export function applyHealingConsumable(item) {
  if (!item || !onTrueworldRuler(item.actor ?? null)) return null;
  const dmg = item.system?.damage;
  if (!dmg || dmg.kind !== "healing" || !dmg.formula) return null;
  const res = P.healingItemFormula({
    slug: item.slug ?? item.system?.slug ?? "",
    formula: String(dmg.formula),
    level: Number(item.level ?? item.system?.level?.value ?? 1),
  });
  dmg.formula = res.formula;
  if (item.system.description && typeof item.system.description.value === "string") {
    item.system.description.value = P.rewriteHealingEnricher(item.system.description.value, res.formula);
  }
  return res;
}

/**
 * Scale one prepared damaging consumable held by a PC (a snare, a dragon's breath potion, a
 * gadget) on the decision its description's inline rolls get (`policyFor`: Branch 2 by item level
 * for a magic or a non-magical item). `ConsumablePF2e#consume` rolls `system.damage.formula` as is,
 * so without this the sheet's roll keeps the printed dice while the text beside it is scaled.
 * Derived only, like `applyHealingConsumable`: `_source` is never touched.
 */
export function applyDamagingConsumable(item) {
  const dmg = item?.system?.damage;
  if (!dmg || dmg.kind === "healing" || !dmg.formula || !isPc(item.actor)) return null;
  const info = inlineInfo(item);
  if (!info) return null;
  const res = I.scaleConsumableDamage(I.policyFor(info), dmg.formula, rollDataResolver(item));
  if (res.changed) dmg.formula = res.formula;
  return res;
}

/**
 * One item's `@path` reader for the formula folder, read lazily from `item.getRollData()`: a
 * number, or a numeric string, else null. The description rewrite and `consume()`'s formula share
 * it, so a path resolves the same way in the text and in the roll.
 */
function rollDataResolver(item) {
  let rollData = null;
  return (path) => {
    try {
      rollData ??= item.getRollData?.() ?? {};
    } catch {
      rollData = {};
    }
    const v = path.split(".").reduce((o, k) => (o == null ? o : o[k]), rollData);
    const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
    return Number.isFinite(n) ? n : null;
  };
}

/**
 * PF2e's consumable sheet draws `system.damage.formula` from PREPARED data (a healing or a
 * damaging consumable's, both scaled at prepare time) and submits the whole
 * form on any change, so editing a scaled potion's price would save the Trueworld formula as the
 * printed one, and the next preparation would scale it again. A submitted formula that is the
 * prepared one, and not source's, is the sheet echoing it back: it is dropped from the update.
 * A formula the GM actually typed differs from the prepared one and is saved as printed.
 */
export function dropEchoedConsumableFormula(item, changes) {
  if (item?.type !== "consumable" || !changes || typeof changes !== "object") return false;
  const shown = item.system?.damage?.formula;
  const printed = item._source?.system?.damage?.formula;
  if (typeof shown !== "string" || shown === printed) return false;
  const nested = changes.system?.damage;
  if (nested && typeof nested === "object" && nested.formula === shown) {
    delete nested.formula;
    return true;
  }
  if (changes["system.damage.formula"] === shown) {
    delete changes["system.damage.formula"];
    return true;
  }
  return false;
}

function consumablePreUpdateWrapper(wrapped, changes, ...rest) {
  try {
    dropEchoedConsumableFormula(this, changes);
  } catch (error) {
    warn("trueworld | consumable update guard failed", error);
  }
  return wrapped(changes, ...rest);
}

function consumablePrepareBaseWrapper(wrapped, ...args) {
  const res = wrapped(...args);
  try {
    if (pcRulesOn()) applyHealingConsumable(this);
  } catch (error) {
    warn("trueworld | healing item conversion failed", error);
  }
  try {
    if (pcRulesOn()) applyDamagingConsumable(this);
  } catch (error) {
    warn("trueworld | damaging item conversion failed", error);
  }
  return res;
}

/* ── 5. Battle Forms ─────────────────────────────────────────────────────── */

// The JSON of the overrides this module last wrote, per rule instance. PF2e's
// bracket merge mutates `overrides` in place, so identity cannot tell a fresh
// merge from our own output; the content can.
const BATTLE_FORM_DONE = new WeakMap();
const isTransformed = (rule) => BATTLE_FORM_DONE.get(rule) === JSON.stringify(rule?.overrides ?? null);
const battleFormRank = (rule) => Math.max(1, Math.trunc(Number(rule?.item?.system?.level?.value ?? rule?.item?.level ?? 1)));

function battleFormBeforeWrapper(wrapped, ...args) {
  const res = wrapped(...args);
  try {
    if (pcRulesOn() && !this.ignored && isPc(this.actor) && !isTransformed(this)) {
      this.overrides = P.transformBattleForm(this.overrides, battleFormRank(this));
      BATTLE_FORM_DONE.set(this, JSON.stringify(this.overrides));
    }
  } catch (error) {
    warn("trueworld | battle form conversion failed", error);
  }
  return res;
}

function battleFormTempHpWrapper(wrapped, ...args) {
  const o = this?.overrides;
  if (!pcRulesOn() || !o || typeof o.tempHP !== "number" || isTransformed(this)) return wrapped(...args);
  const original = o.tempHP;
  o.tempHP = P.battleFormTempHp(original, battleFormRank(this));
  try {
    return wrapped(...args);
  } finally {
    o.tempHP = original;
  }
}

/* ── 6. Per-preparation synthetics (strike caps, runes, blasts, buffs) ───── */

const RUNE_MEMO = new WeakMap();

/** One damaging property rune per weapon: the first rune's dice become one d4, the rest drop. */
export const propertyRuneAlteration = {
  slug: null,
  _tw: "property-rune-cap",
  applyTo(target, { item, test } = {}) {
    if (!pcRulesOn() || !target || !("diceNumber" in target)) return;
    if (!item || !isPc(item.actor) || !(item.isOfType?.("weapon") ?? item.type === "weapon")) return;
    const runeSlugs = (item.system?.runes?.property ?? []).map(sluggify);
    if (!runeSlugs.includes(target.slug)) return;
    // A die whose predicate failed (Brilliant's spirit die off a fiend) claims nothing.
    if (target.enabled === false) return;
    const key = test && typeof test === "object" ? test : item;
    let memo = RUNE_MEMO.get(key);
    if (!memo) {
      memo = { first: null, mainTaken: false };
      RUNE_MEMO.set(key, memo);
    }
    // The first rune in slot order with a live die is the one damaging rune.
    memo.first ??= target.slug;
    const verdict = P.propertyRuneDiceVerdict({
      diceSlug: target.slug,
      firstSlug: memo.first,
      critical: target.critical,
      mainTaken: memo.mainTaken,
    });
    if (verdict.action === "suppress") {
      target.enabled = false;
      target.ignored = true;
    } else if (verdict.action === "d4") {
      memo.mainTaken = true;
      target.diceNumber = verdict.diceNumber;
      target.dieSize = verdict.dieSize;
    }
  },
};

/** §7.1 spell-scaled class blasts rolled from inline `@Damage` (Impulses, Explode, Runesmith, Exemplar, transcendence). */
export function isClassBlastItem(item) {
  if (!item || !isPc(item.actor)) return false;
  return I.isClassBlast({ type: item.type, slug: item.slug ?? item.system?.slug ?? "", traits: item.system?.traits?.value ?? [] });
}

const hasOption = (test, option) =>
  test instanceof Set ? test.has(option) : Array.isArray(test) ? test.includes(option) : false;

/**
 * Branch 2 `S_spell(clamp(ceil(L/2), 1, 10))` on each base term of a class blast's inline roll —
 * the fallback for a roll whose description never went through `getDescriptionData`. The rewrite
 * there (inline.mjs) marks the roll `trueworld:scaled`, and a marked roll is never scaled twice.
 */
export const classBlastAlteration = {
  slug: "base",
  _tw: "class-blast-branch2",
  applyTo(target, { item, test } = {}) {
    if (!pcRulesOn() || !isClassBlastItem(item) || hasOption(test, I.SCALED_OPTION)) return;
    const rank = P.classBlastRank(Number(item.actor.level) || 1);
    const S = sSpell(rank);
    if ("diceNumber" in target) {
      if (Number(target.diceNumber) > 0) target.diceNumber = Math.max(1, rhu(Number(target.diceNumber) * S));
    } else if ("modifier" in target && Number(target.modifier)) {
      target.modifier = rhu(Number(target.modifier) * S);
    }
  },
};

function modifierClass() {
  return globalThis.game?.pf2e?.Modifier ?? null;
}

function makeModifier(data) {
  const Mod = modifierClass();
  return Mod ? new Mod(data) : { ...data, enabled: true, ignored: false };
}

/** Strike damage: +1 per (capped) die when the uncapped dice exceeded 3 (Major Striking, Major bombs). */
export function strikingOverflowModifier(actor) {
  const fn = (opts = {}) => {
    if (!pcRulesOn()) return null;
    const weapon = opts?.resolvables?.weapon ?? opts?.injectables?.weapon ?? null;
    if (!weapon || !isPc(weapon.actor ?? actor)) return null;
    const info = weapon._twStrike;
    if (!info?.overflow) return null;
    const dice = Math.min(P.STRIKE_DICE_CAP, Math.max(1, Math.trunc(Number(weapon.system?.damage?.dice) || P.STRIKE_DICE_CAP)));
    return makeModifier({ slug: "trueworld-striking-cap", label: t("GLTW.pc.strikingCap"), modifier: dice, type: "untyped" });
  };
  fn._tw = "striking-overflow";
  return fn;
}

/** Elemental Blast: +1/die at Lv 13, +2/die at Lv 17 on top of the capped 3 dice. */
export function blastScalingModifier(actor) {
  const fn = () => {
    if (!pcRulesOn()) return null;
    const blast = P.elementalBlast(Number(actor?.level) || 1);
    if (!blast.flat) return null;
    return makeModifier({ slug: "trueworld-blast-scaling", label: t("GLTW.pc.blastScaling"), modifier: blast.flat, type: "untyped" });
  };
  fn._tw = "blast-scaling";
  return fn;
}

function effectOriginUuid(item) {
  const o = item?.system?.context?.origin?.actor;
  return typeof o === "string" ? o : null;
}

/** Clone a party status damage bonus down to its Trueworld cap (+1, Fortissimo/Greater +2). */
export function capStatusModifier(mod, actor) {
  if (!mod || typeof mod !== "object" || mod.type !== "status") return mod;
  const src = mod.rule?.item ?? null;
  const origin = effectOriginUuid(src);
  const shared = src?.type === "effect" && ((!!origin && origin !== actor?.uuid) || !!src?.flags?.pf2e?.aura);
  const cap = P.statusDamageCap({
    type: mod.type,
    value: mod.modifier,
    slug: mod.slug ?? "",
    sourceSlug: src?.slug ?? src?.system?.slug ?? "",
    label: mod.label ?? "",
    shared,
  });
  if (cap == null || !(Number(mod.modifier) > cap)) return mod;
  return typeof mod.clone === "function" ? mod.clone({ modifier: cap }) : { ...mod, modifier: cap };
}

function wrapStatusCap(fn, actor) {
  if (fn?._twCap) return fn;
  const wrapped = (opts) => {
    const out = fn(opts);
    if (!pcRulesOn()) return out;
    if (Array.isArray(out)) return out.map((m) => capStatusModifier(m, actor));
    return out ? capStatusModifier(out, actor) : out;
  };
  wrapped._twCap = true;
  wrapped._twOriginal = fn;
  return wrapped;
}

/**
 * Install the per-preparation PC synthetics. Called from `CharacterPF2e#prepareDerivedData`
 * (after PF2e) by `actors.mjs`; PF2e rebuilds `actor.synthetics` on the next preparation, so
 * nothing persists and nothing is installed twice.
 */
export function applyPcCombatSynthetics(actor) {
  if (!pcRulesOn() || !isPc(actor) || !actor.synthetics) return false;
  const syn = actor.synthetics;

  // Re-cap after item alterations (damage-dice-number / runes-striking) and on strike clones.
  for (const w of actor.itemTypes?.weapon ?? []) capWeaponDice(w);
  for (const action of actor.system?.actions ?? []) {
    const w = action?.item;
    if (w && w.actor === actor && (w.isOfType?.("weapon") ?? w.type === "weapon")) capWeaponDice(w);
  }

  // Synthetic Striking (third-party rule elements; PF2e 8.7.0 ships no producer) is capped at Greater (+2).
  for (const list of Object.values(syn.striking ?? {})) {
    for (const s of list ?? []) {
      if (s && typeof s.bonus === "number" && s.bonus > 2) s.bonus = 2;
    }
  }

  const push = (bag, selector, entry) => {
    if (!bag) return;
    const list = (bag[selector] ??= []);
    if (!list.some((e) => e?._tw && e._tw === entry._tw)) list.push(entry);
  };
  push(syn.modifiers, "strike-damage", strikingOverflowModifier(actor));
  push(syn.modifiers, "elemental-blast-damage", blastScalingModifier(actor));
  push(syn.damageAlterations, "strike-damage", propertyRuneAlteration);
  push(syn.modifierAdjustments, "damage", statusCapAdjustment);
  push(syn.damageAlterations, "inline-damage", classBlastAlteration);
  push(syn.damageAlterations, "inline-healing", classBlastAlteration);

  // Party-wide status damage buffs are capped (deferred modifiers are wrapped once per pass).
  const cache = new Map();
  for (const [selector, list] of Object.entries(syn.modifiers ?? {})) {
    if (!/damage$/.test(selector) || !Array.isArray(list)) continue;
    syn.modifiers[selector] = list.map((fn) => {
      if (typeof fn !== "function" || fn._tw) return fn;
      if (!cache.has(fn)) cache.set(fn, wrapStatusCap(fn, actor));
      return cache.get(fn);
    });
  }
  return true;
}

/**
 * Upgrades to a party buff (Fortissimo's AdjustModifier on Courageous Anthem) land after the
 * deferred cap, and the same AdjustModifier also covers AC, saves and attacks. This adjustment
 * sits under the `damage` domain only and runs last, so damage alone is held to +2.
 */
// Never frozen: PF2e writes its own bookkeeping onto every adjustment and alteration it is handed
// (adjustModifiers sets `applications = 0`), and a frozen object throws on every damage roll.
export const statusCapAdjustment = {
  slug: null,
  _tw: "status-cap",
  test(options) {
    if (!pcRulesOn()) return false;
    const opts = [...(options ?? [])];
    if (!opts.includes("bonus:type:status")) return false;
    const slug = (opts.find((o) => typeof o === "string" && o.startsWith("bonus:slug:")) ?? "").slice("bonus:slug:".length);
    return P.PARTY_BUFF_SLUGS.some((s) => slug.includes(s));
  },
  getNewValue: (value) => (value > 2 ? 2 : value),
};

/* ── 7. Treat Wounds / Battle Medicine healing ──────────────────────────── */

export const TREAT_RANK_OPTION = "trueworld:treat-wounds-rank:";

/**
 * Plan the Trueworld healing roll for PF2e 8.7.0's Treat Wounds healing message (also posted by
 * Battle Medicine, which rolls `[[/act treat-wounds]]`). Pure over plain message data; returns
 * null when the message is not a Treat Wounds healing roll.
 */
export function planTreatWoundsHealing({ flags, formula, level = 1, medicDedication = false } = {}) {
  const pf2e = flags?.pf2e ?? null;
  const ctx = pf2e?.context ?? null;
  const opts = Array.isArray(ctx?.options) ? ctx.options : [];
  if (!pf2e?.origin?.messageId || !opts.includes("action:treat-wounds")) return null;
  /* a critical failure deals PF2e's 1d8 damage: Trueworld prints no healing for it */
  if (ctx?.outcome === "criticalFailure") return null;
  if (!/healing/.test(String(formula ?? ""))) return null;
  const vanilla = P.parseVanillaTreatWounds(formula);
  if (!vanilla) return null;
  const critical = ctx?.outcome === "criticalSuccess";
  const magicHands = vanilla.face === 10;
  const lv = Math.trunc(Number(level) || 1);
  const bonus = vanilla.bonus - (magicHands ? lv : 0);
  // The bonus names the rank the player picked; the DC may carry the prompt's modifier.
  const decoded = P.treatWoundsRankFromBonus(bonus);
  const rankOpt = opts.find((o) => typeof o === "string" && o.startsWith(TREAT_RANK_OPTION));
  const rank = decoded?.rank ?? (rankOpt ? rankOpt.slice(TREAT_RANK_OPTION.length) : P.treatWoundsRankFromDc(ctx?.dc?.value));
  const medic = decoded ? decoded.medic : bonus - (P.TREAT_WOUNDS_VANILLA_BONUS[rank] ?? 0);
  // Medic Dedication's bonus on Trueworld's share of it (medicine-rules.mjs twMedicBonus). PF2e adds
  // it only for the exact `medic-dedication` slug, so a reprint (`-ff`) arrives as `medicDedication`.
  const extra = (medic > 0 || medicDedication ? twMedicBonus(rank) : 0) + (magicHands ? lvt(level) : 0);
  const tw = P.treatWoundsFormula(rank, { critical, extra });
  return { rank, critical, formula: `{(${tw})[healing]}`, trueworld: tw };
}

/**
 * PF2e's `DamageRoll#formula` drops the `[healing]` tag, so the vanilla healing roll is read from
 * its structure: `roll.kinds` for the kind, the dice terms for NdF, and total − dice for the bonus.
 */
export function vanillaHealingFormula(roll) {
  if (!roll) return null;
  const kinds = roll.kinds;
  /* PF2e gives an untyped instance both kinds: the critical failure's `{(1d8)}` reads
     ["damage", "healing"], and is damage. Healing is a roll of healing alone. */
  const healing = kinds && typeof kinds.has === "function" ? kinds.has("healing") && !kinds.has("damage") : /healing/.test(String(roll.formula ?? ""));
  if (!healing) return null;
  const dice = Array.isArray(roll.dice) ? roll.dice : [];
  if (!dice.length || !Number.isFinite(Number(roll.total))) return /healing/.test(String(roll.formula ?? "")) ? roll.formula : null;
  const count = dice.reduce((s, d) => s + (Number(d.number) || 0), 0);
  const face = Number(dice[0].faces) || 0;
  const bonus = Number(roll.total) - dice.reduce((s, d) => s + (Number(d.total) || 0), 0);
  return `{(${count}d${face}+${Math.max(0, bonus)})[healing]}`;
}

export function onPreCreateTreatWounds(message, data, options) {
  if (!pcRulesOn() || options?.twTreatWounds) return true;
  try {
    const roll = message?.rolls?.[0] ?? null;
    const flags = data?.flags ?? message?.flags ?? {};
    const speakerActor = message?.speaker?.actor ?? data?.speaker?.actor;
    const actor = message?.actor ?? globalThis.game?.actors?.get?.(speakerActor) ?? null;
    if (!isPc(actor)) return true;
    const plan = planTreatWoundsHealing({ flags, formula: vanillaHealingFormula(roll), level: actor.level ?? 1, medicDedication: hasFeat(actor, "medic-dedication") });
    if (!plan || !roll) return true;
    const RollCls = roll.constructor;
    const source = typeof message.toObject === "function" ? message.toObject() : { ...data };
    delete source._id;
    const vanilla = { ...source, rolls: [typeof roll.toJSON === "function" ? roll.toJSON() : roll] };
    /* posted once the check's dice have landed (the suite's Treat Wounds hold), never beside them */
    const create = (data) => afterTreatCheck(flags?.pf2e?.origin?.messageId ?? null,
      () => globalThis.ChatMessage?.implementation?.create?.(data, { twTreatWounds: true, [TREAT_HELD]: true }));
    (async () => {
      const healing = await new RollCls(plan.formula).evaluate();
      const posted = await create({ ...source, rolls: [healing.toJSON()] });
      if (!posted) throw new Error("no message was created");
    })().catch(async (error) => {
      warn("trueworld | Treat Wounds healing fell back to PF2e's roll", error);
      try {
        await create(vanilla);
      } catch (inner) {
        warn("trueworld | Treat Wounds healing could not be posted", inner);
      }
    });
    return false;
  } catch (error) {
    warn("trueworld | Treat Wounds interception failed", error);
    return true;
  }
}

/* ── 8. Inline rolls and printed DCs in descriptions (inline.mjs) ───────── */

/** The plain facts about one item that `policyFor` decides on, or null when Trueworld has no say. */
export function inlineInfo(item) {
  const actor = item?.actor ?? null;
  if (!actor) return null;
  const pc = isPc(actor);
  if (pc ? !pcRulesOn() : !(_active() && isConvertedMob(actor))) return null;
  const sys = item.system ?? {};
  const traits = sys.traits?.value ?? [];
  const spell = item.type === "spell";
  return {
    type: item.type,
    slug: item.slug ?? sys.slug ?? "",
    traits,
    level: Number(item.level ?? sys.level?.value ?? 0) || 0,
    rank: spell ? Number(item.rank ?? sys.location?.heightenedLevel ?? sys.level?.value ?? 1) || 1 : null,
    baseRank: spell ? Number(item.baseRank ?? sys.level?.value ?? 1) || 1 : null,
    isCantrip: spell && !!(item.isCantrip ?? traits.includes("cantrip")),
    focus: traits.includes("focus"),
    amped: (sys.traits?.otherTags ?? []).includes("amped"),
    healingConsumable: item.type === "consumable" && sys.damage?.kind === "healing",
    actorType: actor.type,
    actorLevel: pc ? Number(actor.level ?? 1) || 1 : mobLevel(actor),
    converted: !pc,
  };
}

/** Rewrite one piece of an item's description text; the text unchanged when nothing applies. */
export function rewriteItemDescription(item, html, policy = undefined) {
  if (typeof html !== "string" || !html) return html;
  if (policy === undefined) {
    const info = inlineInfo(item);
    policy = info ? I.policyFor(info) : null;
  }
  if (!policy) return html;
  return I.rewriteInlineRolls(html, policy, rollDataResolver(item)).html;
}

/**
 * `ItemPF2e#getDescriptionData` hands out a copy of the prepared description, so the rewrite never
 * reaches the item's source (the sheet's editor reads `_source`) and runs again, the same way, on
 * every render. The override and addenda texts are copied before they are rewritten: PF2e caches
 * its markdown pass on the shared objects.
 */
async function descriptionDataWrapper(wrapped, ...args) {
  const data = await wrapped(...args);
  try {
    const info = data ? inlineInfo(this) : null;
    const policy = info ? I.policyFor(info) : null;
    if (policy) {
      if (typeof data.value === "string") data.value = rewriteItemDescription(this, data.value, policy);
      if (Array.isArray(data.override)) {
        data.override = data.override.map((o) => (typeof o?.text === "string" ? { ...o, text: rewriteItemDescription(this, o.text, policy) } : o));
      }
      if (Array.isArray(data.addenda)) {
        data.addenda = data.addenda.map((a) =>
          Array.isArray(a?.contents)
            ? { ...a, contents: a.contents.map((c) => (typeof c?.text === "string" ? { ...c, text: rewriteItemDescription(this, c.text, policy) } : c)) }
            : a,
        );
      }
    }
  } catch (error) {
    warn("trueworld | inline roll rescale fell back to PF2e", error);
  }
  return data;
}

/* ── 9. A Strike rule on a converted creature (mob-rules.mjs) ───────────── */

/**
 * PF2e builds the melee attack a Strike rule adds to an NPC at prepare time, from the rule's
 * printed numbers. On a converted creature it gets what a printed Strike got in the conversion.
 * Only the rule's synthetic weapon: the sheet's "generate attack" makes a real melee item, which
 * the conversion converts when it is created.
 */
function npcAttacksWrapper(wrapped, ...args) {
  const out = wrapped(...args);
  try {
    if (_active() && this?.rule && isConvertedMob(this.actor) && Array.isArray(out)) {
      const level = mobLevel(this.actor);
      // PF2e returns [this weapon's attack, ...its alternate usages' attacks], and each alternate usage
      // (a clone that keeps `rule`) comes through this wrapper itself: only the first is this call's.
      for (const melee of out.slice(0, 1)) {
        const src = melee?._source?.system ?? melee?.system ?? {};
        const conv = M.convertNpcAttack({ bonus: src.bonus?.value ?? null, damageRolls: src.damageRolls ?? {} }, level);
        if (!conv || typeof melee.updateSource !== "function") continue;
        const update = {};
        if (conv.bonus != null) update["system.bonus.value"] = conv.bonus;
        if (conv.damageRolls) update["system.damageRolls"] = conv.damageRolls;
        melee.updateSource(update);
      }
    }
  } catch (error) {
    warn("trueworld | creature Strike rule conversion fell back to PF2e", error);
  }
  return out;
}

/* ── Install ─────────────────────────────────────────────────────────────── */

function tryWrap(target, fn) {
  try {
    registerWrapper(target, fn, MIXED);
    return true;
  } catch (error) {
    warn(`trueworld | could not wrap ${target}`, error);
    return false;
  }
}

/** Installed from the feature's `onInit` (never at import time). */
export function installPcAutomation({ active }) {
  _active = active;
  const out = {};
  out.resolveValue = tryWrap("game.pf2e.RuleElement.prototype.resolveValue", resolveValueWrapper);
  out.weapon = tryWrap("CONFIG.PF2E.Item.documentClasses.weapon.prototype.prepareBaseData", weaponPrepareBaseWrapper);
  out.shield = tryWrap("CONFIG.PF2E.Item.documentClasses.shield.prototype.prepareBaseData", shieldPrepareBaseWrapper);
  out.shieldUpdate = tryWrap("CONFIG.PF2E.Item.documentClasses.shield.prototype._preUpdate", shieldPreUpdateWrapper);
  out.consumable = tryWrap("CONFIG.PF2E.Item.documentClasses.consumable.prototype.prepareBaseData", consumablePrepareBaseWrapper);
  out.consumableUpdate = tryWrap("CONFIG.PF2E.Item.documentClasses.consumable.prototype._preUpdate", consumablePreUpdateWrapper);
  out.battleForm = tryWrap("game.pf2e.RuleElements.builtin.BattleForm.prototype.beforePrepareData", battleFormBeforeWrapper);
  tryWrap("game.pf2e.RuleElements.builtin.BattleForm.prototype.onCreate", battleFormTempHpWrapper);
  tryWrap("game.pf2e.RuleElements.builtin.BattleForm.prototype.onDelete", battleFormTempHpWrapper);
  out.description = tryWrap("CONFIG.Item.documentClass.prototype.getDescriptionData", descriptionDataWrapper);
  out.npcAttacks = tryWrap("CONFIG.PF2E.Item.documentClasses.weapon.prototype.toNPCAttacks", npcAttacksWrapper);
  Hooks.on("preCreateChatMessage", onPreCreateTreatWounds);
  return out;
}
