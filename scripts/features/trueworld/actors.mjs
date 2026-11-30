/**
 * Trueworld PF2e v2.0 — actor conversion (level stripping + Lv 2+ scaling + legacy flatten cleanup),
 * PC Bounded Vitality & Armor Identity (real PF2e synthetic modifiers & Heavy S/P resistance),
 * Drained 0-HP guard, Authored Apex Bosses & Breakable Parts (Off-Guard + lasting effects),
 * Caster Overchannel & Canonical 4-Step Overnight Rest (decay-first + HP/slots/focus/staff).
 */

import { SUITE_ID, warn } from "../../core/const.mjs";
import { MIXED, registerWrapper } from "../../core/wrapper.mjs";
import { isAuthority } from "../../core/gm-authority.mjs";
import { clamp, toInt } from "../../core/util.mjs";
import {
  FLAGS,
  OVERRIDE_MODES,
  PART_TEMPLATES,
  SCHEMA_VERSION,
  flagPath,
  readFlag,
} from "./constants.mjs";
import {
  applyDrainedHpGuard,
  armorIdentity,
  bakedAdjustmentRepair,
  buildActorConversionPlan,
  buildActorRevertPlan,
  buildBossPart,
  buildItemConversionPlan,
  ITEM_MARK,
  clampLevel,
  computeDrainedMaxHp,
  computeRecoverableCeiling,
  effectiveDoomed,
  halfLvt,
  isLegacyFlattenModifier,
  lvt,
  pcBaseMaxHp,
  pf2eHpStep,
  resolveOvernightRest,
  twHpStep,
} from "./rules.mjs";
import { readDials } from "./settings.mjs";
import { applyPcCombatSynthetics } from "./pc-automation.mjs";
import { isHpFeatRule, isStaticHpFeat, pcHpExtras } from "./pc-rules.mjs";

const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

/** Prepared Trueworld derived state per Actor instance. */
export const PREP = new WeakMap();

let _active = () => false;

/* ── Flag & Actor Readers ────────────────────────────────────────────────── */

export function actorState(actor) {
  return readFlag(actor?.flags, FLAGS.state) ?? null;
}

export function isConverted(actor) {
  return actorState(actor)?.sourceState === "converted";
}

export function overrideModeOf(actor) {
  const mode = actorState(actor)?.overrideMode;
  return OVERRIDE_MODES.includes(mode) ? mode : "auto";
}

export function stateRevOf(actor) {
  return toInt(actorState(actor)?.stateRev, 0);
}

export function readTrauma(actor) {
  const raw = readFlag(actor?.flags, FLAGS.trauma) ?? {};
  return {
    trauma: clamp(toInt(raw.trauma, 0), 0, 5),
    traumaDoomed: Math.max(0, toInt(raw.traumaDoomed, 0)),
    overchannelCount: Math.max(0, toInt(raw.overchannelCount, 0)),
  };
}

export function readApex(actor) {
  const raw = readFlag(actor?.flags, FLAGS.apex) ?? {};
  return {
    enabled: !!raw.enabled,
    parts: Array.isArray(raw.parts) ? raw.parts.map((p) => ({ ...p })) : [],
    lastBreakRound: raw.lastBreakRound ?? null,
    queuedSignature: raw.queuedSignature ? { ...raw.queuedSignature } : null,
  };
}

export function isApex(actor) {
  return !!readApex(actor).enabled && !isTroopActor(actor);
}

export function isTroopActor(actor) {
  const traits = actor?.system?.traits?.value ?? [];
  return Array.isArray(traits) && traits.includes("troop");
}

export function actorLevel(actor) {
  const src = actor?._source?.system?.details?.level?.value;
  const val = src ?? actor?.level ?? actor?.system?.details?.level?.value ?? 0;
  return toInt(val, 0);
}

export function convertible(actor) {
  return actor?.type === "npc" || actor?.type === "hazard";
}

export function normalDoomedOf(actor) {
  const cond = actor?.getCondition?.("doomed");
  return Math.max(0, toInt(cond?.value ?? cond?.system?.value?.value, 0));
}

export function drainedOf(actor) {
  const cond = actor?.getCondition?.("drained");
  return Math.max(0, toInt(cond?.value ?? cond?.system?.value?.value, 0));
}

export function dyingOf(actor) {
  const cond = actor?.getCondition?.("dying");
  return Math.max(0, toInt(cond?.value ?? cond?.system?.value?.value, 0));
}

export function woundedOf(actor) {
  const cond = actor?.getCondition?.("wounded");
  return Math.max(0, toInt(cond?.value ?? cond?.system?.value?.value, 0));
}

/** Resolve the PC's equipped armor weight, potency rune (0-3), and armor specialization flag. */
export function readPcArmor(actor) {
  const armor = actor?.wornArmor ?? actor?.itemTypes?.armor?.find((a) => a.isEquipped && a.system?.category !== "shield") ?? null;
  if (!armor || armor.system?.category === "unarmored") {
    return { weight: "unarmored", potency: 0, hasArmorSpec: hasArmorSpecialization(actor, "unarmored") };
  }
  const cat = String(armor.system?.category ?? armor.category ?? "unarmored").toLowerCase();
  const weight = ["light", "medium", "heavy"].includes(cat) ? cat : "unarmored";
  const potency = clamp(toInt(armor.system?.runes?.potency ?? armor.runes?.potency, 0), 0, 3);
  return { weight, potency, hasArmorSpec: hasArmorSpecialization(actor, weight) };
}

function hasArmorSpecialization(actor, weight) {
  const rollOptions = actor?.getRollOptions?.() ?? [];
  const optSet = rollOptions instanceof Set ? rollOptions : new Set(rollOptions);
  if (optSet.has("armor:specialization") || optSet.has(`armor:category:${weight}:specialization`)) return true;
  return (actor?.items ?? []).some(
    (i) => i.type === "feat" && /armor-specialization|armor-expertise|juggernaut/i.test(String(i.slug ?? i.system?.slug ?? "")),
  );
}

function hasToughnessFeat(actor) {
  return (actor?.items ?? []).some(
    (i) => i.type === "feat" && (/^(toughness|mountains-stoutness)$/i.test(String(i.slug ?? i.system?.slug ?? "")) || isStaticHpFeat(i)),
  );
}

/**
 * What PF2e's own rule elements add to a character's max HP beside the chassis (`pcHpExtras`),
 * read off the prepared `attributes.hp` statistic; before PF2e has built it, nothing.
 */
export function hpBonusOf(actor) {
  const mods = actor?.system?.attributes?.hp?.modifiers;
  if (!Array.isArray(mods)) return { extras: 0, hpFeat: false, prepared: false };
  const rows = mods.map((m) => {
    const rule = m?.rule ?? null;
    const sels = rule ? [rule.selectors ?? rule.selector].flat().filter(Boolean) : [];
    const item = rule?.item ?? null;
    return {
      modifier: m?.modifier,
      enabled: m?.enabled,
      ignored: m?.ignored,
      fromRule: !!rule,
      hpFeat: !!rule && isHpFeatRule(rule, item?.type),
      drained: item?.type === "condition" && (item.slug ?? item.system?.slug) === "drained",
      perLevel: sels.includes("hp-per-level") && !sels.includes("hp"),
    };
  });
  return { ...pcHpExtras(rows, actorLevel(actor)), prepared: true };
}

/** Compare two actor references safely across PF2e contextual actor clones & unlinked tokens (S4). */
export function sameActor(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  // When both actors carry UUIDs, distinct UUIDs are ALWAYS distinct documents (e.g. unlinked tokens sharing a base actor ID).
  if (a.uuid && b.uuid) return a.uuid === b.uuid;
  if (a.id && b.id && a.id === b.id && (!a.type || !b.type || a.type === b.type)) return true;
  return false;
}

/** Summoner / Eidolon shared pool owner: returns the Summoner actor if this is a linked Eidolon. */
export function sharedPoolOwner(actor) {
  if (!actor) return actor;
  const masterUuid = actor.system?.master?.id
    ? `Actor.${actor.system.master.id}`
    : actor.flags?.pf2e?.summonerUuid ?? null;
  if (actor.type === "character" && !masterUuid) return actor;
  const isEidolon = actor.system?.traits?.value?.includes?.("eidolon") || actor.type === "eidolon";
  if (isEidolon && masterUuid) {
    try {
      const master = globalThis.fromUuidSync?.(masterUuid);
      if (master) return master;
    } catch {
      /* fallback to actor */
    }
  }
  return actor;
}

/** True if this character (or contextual clone of it) has a linked Eidolon (S4). */
export function hasLinkedEidolon(actor) {
  if (!actor) return false;
  const owner = sharedPoolOwner(actor);
  if (!sameActor(owner, actor)) return true;
  return (globalThis.game?.actors?.contents ?? []).some((a) => !sameActor(a, actor) && sameActor(sharedPoolOwner(a), owner));
}

/* ── Bounded PC Vitality & Armor Weight Preparation (PF2e Synthetics) ────── */

export function derivePcPrep(actor) {
  const level = Math.max(1, actorLevel(actor));
  const ancestryHp = toInt(actor.ancestry?.system?.hp ?? actor.system?.attributes?.ancestryhp, 8);
  const classHp = toInt(actor.class?.system?.hp ?? actor.system?.attributes?.classhp, 8);
  const conMod = toInt(actor.abilities?.con?.mod ?? actor.system?.abilities?.con?.mod, 0);
  const hpBonus = hpBonusOf(actor);
  const toughness = hpBonus.hpFeat || hasToughnessFeat(actor);
  const baseMaxHp = pcBaseMaxHp({ ancestryHp, classHp, conMod, level, toughness, extras: hpBonus.extras });
  const drained = drainedOf(actor);
  const tr = readTrauma(actor);
  const drainedMaxHp = computeDrainedMaxHp(baseMaxHp, drained, level);
  const ceiling = computeRecoverableCeiling(baseMaxHp, { trauma: tr.trauma, drained, level });
  const armor = readPcArmor(actor);
  const identity = armorIdentity(armor.weight, armor.potency, { hasArmorSpec: armor.hasArmorSpec });
  const effDoomed = effectiveDoomed(normalDoomedOf(actor), tr.traumaDoomed);

  return {
    level,
    lvt: lvt(level),
    halfLvt: halfLvt(level),
    baseMaxHp,
    hpExtras: hpBonus.extras,
    hpPrepared: hpBonus.prepared,
    drained,
    drainedMaxHp,
    trauma: tr.trauma,
    traumaDoomed: tr.traumaDoomed,
    effectiveDoomed: effDoomed,
    ceiling,
    penaltyAcSave: tr.trauma >= 3 ? -1 : 0,
    penaltySpeed: tr.trauma >= 3 ? -5 : 0,
    armorWeight: armor.weight,
    armorPotency: armor.potency,
    hasArmorSpec: armor.hasArmorSpec,
    identity,
    mediumCritBuffer: identity.critBuffer ?? 0,
    heavySpRes: identity.spResistance ?? 0,
  };
}

function pushSyntheticModifier(actor, selector, modData) {
  if (!actor?.synthetics?.modifiers) return;
  const ModCls = globalThis.game?.pf2e?.Modifier;
  const factory = () => (ModCls ? new ModCls(modData) : { ...modData, enabled: true, ignored: false });
  const list = (actor.synthetics.modifiers[selector] ??= []);
  // Idempotent per prepare pass
  if (!list.some((fn) => fn?._twSlug === modData.slug)) {
    factory._twSlug = modData.slug;
    list.push(factory);
  }
}

const HEAVY_BYPASS_OPTS = new Set([
  "item:trait:concussive",
  "item:trait:fatal",
  "item:material:adamantine",
  "damage:material:adamantine",
  "damage:type:bludgeoning",
]);

/**
 * Construct a PF2e 8.7.0 `Resistance`-compatible Heavy Armor entry implementing BOTH
 * `.test(rollOptions)` (strictly matching `damage:type:${type}` and enforcing bypasses)
 * and `.getDoubledValue(rollOptions)` so PF2e native `applyIWR` consumes it cleanly (S3).
 */
export function createHeavyResistanceEntry(type, value) {
  const normType = String(type).toLowerCase();
  const exceptions = ["adamantine", "bludgeoning", "concussive", "fatal"];
  return {
    type: normType,
    value,
    exceptions,
    doubleVs: [],
    definition: [`damage:type:${normType}`],
    source: "trueworld-heavy-armor",
    label: `Trueworld Heavy Armor (${normType})`,
    typeLabel: normType,
    applicationLabel: `${normType} ${value}`,
    test(rollOptions = []) {
      const opts = rollOptions instanceof Set ? rollOptions : new Set(Array.isArray(rollOptions) ? rollOptions : []);
      // Must match this entry's damage type (prevents resisting fire/cold/bludgeoning/etc.)
      if (!opts.has(`damage:type:${normType}`)) return false;
      for (const ex of HEAVY_BYPASS_OPTS) {
        if (opts.has(ex)) return false;
      }
      for (const o of opts) {
        if (typeof o !== "string") continue;
        if (o === "fatal" || o.startsWith("item:trait:fatal-") || o === "concussive" || o === "adamantine") {
          return false;
        }
      }
      return true;
    },
    getDoubledValue(rollOptions = []) {
      if (!this.doubleVs.length) return this.value;
      const opts = rollOptions instanceof Set ? rollOptions : new Set(Array.isArray(rollOptions) ? rollOptions : []);
      const doubled = this.doubleVs.some((d) => opts.has(d) || opts.has(`damage:type:${d}`) || opts.has(`damage:material:${d}`));
      return doubled ? this.value * 2 : this.value;
    },
    clone() {
      return createHeavyResistanceEntry(normType, value);
    },
    toObject() {
      return { type: normType, value, exceptions: [...exceptions], doubleVs: [], source: "trueworld-heavy-armor" };
    },
  };
}

function ensureHeavyArmorResistances(actor, prep) {
  if (prep.armorWeight !== "heavy" || !(prep.heavySpRes > 0)) return;
  const resList = actor?.system?.attributes?.resistances;
  if (!Array.isArray(resList)) return;
  for (const type of ["slashing", "piercing"]) {
    const existingIdx = resList.findIndex((r) => r?.source === "trueworld-heavy-armor" && r.type === type);
    const entry = createHeavyResistanceEntry(type, prep.heavySpRes);
    if (existingIdx >= 0) resList[existingIdx] = entry;
    else resList.push(entry);
  }
}

/**
 * Install Trueworld synthetic modifiers (Trauma 3+ AC/Saves/Speed penalties, Unarmored Speed,
 * Light Armor Init/Escape/Tumble, Heavy Armor innate S/P Resistance) BEFORE PF2e builds
 * derived statistics so rolled AC, saves, initiative, speed, and IWR all consume them natively.
 */
export function injectPcSynthetics(actor) {
  if (!_active() || actor?.type !== "character") return null;
  const prep = derivePcPrep(actor);
  PREP.set(actor, prep);

  // Trauma 3+ penalties as real PF2e synthetic modifiers (consumed by AC, Saves, Speed)
  if (prep.penaltyAcSave !== 0) {
    for (const sel of ["ac", "saving-throw"]) {
      pushSyntheticModifier(actor, sel, {
        slug: "trueworld-trauma-penalty",
        label: "Trueworld Trauma (3+)",
        modifier: prep.penaltyAcSave,
        type: "untyped",
      });
    }
    pushSyntheticModifier(actor, "all-speeds", {
      slug: "trueworld-trauma-speed",
      label: "Trueworld Trauma (3+)",
      modifier: prep.penaltySpeed,
      type: "untyped",
    });
  }

  // Armor Weight Identity modifiers
  if (prep.armorWeight === "unarmored" && !actor.hasCondition?.("encumbered")) {
    pushSyntheticModifier(actor, "land-speed", {
      slug: "trueworld-unarmored-speed",
      label: "Trueworld Unarmored",
      modifier: prep.identity.speedBonus ?? 5,
      type: "circumstance",
    });
  } else if (prep.armorWeight === "light") {
    const bonus = prep.identity.initBonus ?? 1;
    for (const sel of ["initiative", "escape", "tumble-through"]) {
      pushSyntheticModifier(actor, sel, {
        slug: `trueworld-light-armor-${sel}`,
        label: "Trueworld Light Armor",
        modifier: bonus,
        type: "circumstance",
      });
    }
  } else if (prep.armorWeight === "heavy" && prep.heavySpRes > 0) {
    ensureHeavyArmorResistances(actor, prep);
  }

  return prep;
}

export function applyPcPreparation(actor) {
  if (!_active() || actor?.type !== "character") {
    PREP.delete(actor);
    return;
  }
  const dials = readDials();
  // PF2e has built `attributes.hp` by now: a cached prep from before it misses the HP rules add.
  const cached = PREP.get(actor);
  const prep = cached?.hpPrepared ? cached : derivePcPrep(actor);
  PREP.set(actor, prep);

  // Ensure Heavy Armor S/P Resistance survives PF2e's prepareDerivedData rebuild
  ensureHeavyArmorResistances(actor, prep);

  if (dials.pcHpChassis && actor.system?.attributes?.hp) {
    const hp = actor.system.attributes.hp;
    const srcVal = toInt(actor._source?.system?.attributes?.hp?.value, toInt(hp.value, prep.ceiling));
    hp.max = prep.ceiling;
    hp.value = clamp(srcVal, 0, prep.ceiling);
  }
}

/** Preserve exact Trueworld converted Broken Threshold on Lv 2+ Hazards after PF2e derives floor(max/2) (S11 / GV-12). */
export function applyHazardPreparation(actor) {
  if (!_active() || actor?.type !== "hazard") return;
  const st = actorState(actor);
  if (st?.sourceState !== "converted" || st.convertedBt == null) return;
  const bt = Math.trunc(Number(st.convertedBt));
  if (Number.isFinite(bt) && bt >= 0 && actor.system?.attributes?.hp) {
    actor.system.attributes.hp.brokenThreshold = bt;
  }
}

/* ── Drained 0-HP Guard (LoseHitPoints Wrapper) ──────────────────────────── */

const isDrainedItem = (item) => item?.type === "condition" && (item.slug === "drained" || item.system?.slug === "drained");

function loseHpOnCreate(wrapped, actorUpdates, ...rest) {
  try {
    const actor = this.actor;
    if (_active() && !this.ignored && actor?.type === "character" && isDrainedItem(this.item)) {
      const oldHp = Math.max(0, toInt(actor._source?.system?.attributes?.hp?.value, 0));
      const added = Math.max(1, toInt(this.item.value ?? this.item.system?.value?.value, 1));
      actorUpdates["system.attributes.hp.value"] = applyDrainedHpGuard(oldHp, added, actorLevel(actor));
      return undefined;
    }
  } catch (error) {
    warn("trueworld | LoseHitPoints onCreate fell back to PF2e", error);
  }
  return wrapped(actorUpdates, ...rest);
}

async function loseHpPreUpdate(wrapped, changes, ...rest) {
  try {
    const actor = this.actor;
    if (_active() && this.reevaluateOnUpdate && !this.ignored && actor?.type === "character" && isDrainedItem(this.item)) {
      const oldVal = Math.max(0, toInt(this.item.value ?? this.item.system?.value?.value, 0));
      const nextVal = Math.max(0, toInt(changes?.system?.value?.value ?? oldVal, oldVal));
      const added = Math.max(0, nextVal - oldVal);
      if (added > 0) {
        const oldHp = Math.max(0, toInt(actor._source?.system?.attributes?.hp?.value, 0));
        const nextHp = applyDrainedHpGuard(oldHp, added, actorLevel(actor));
        await actor.update({ "system.attributes.hp.value": nextHp }, { render: false, twInternal: true });
      }
      return undefined;
    }
  } catch (error) {
    warn("trueworld | LoseHitPoints preUpdate fell back to PF2e", error);
  }
  return wrapped(changes, ...rest);
}

function prepareDerivedWrapper(wrapped, ...args) {
  try {
    injectPcSynthetics(this);
  } catch (error) {
    warn("trueworld | PC synthetic injection failed", error);
  }
  const res = wrapped(...args);
  try {
    applyPcPreparation(this);
  } catch (error) {
    warn("trueworld | PC preparation failed", error);
  }
  try {
    applyPcCombatSynthetics(this);
  } catch (error) {
    warn("trueworld | PC combat synthetics failed", error);
  }
  return res;
}

/* ── Elite and Weak on a converted creature ─────────────────────────────── */

/**
 * A converted creature stores the plain conversion, and PF2e adds its Elite or
 * Weak Hit Point step at prepare time. That step is the printed ruler's; put it
 * on Trueworld's (`twHpStep`) so an Elite creature gains what Trueworld's own
 * conversion of an Elite creature would. Prepared data only: nothing is written.
 */
export function correctAdjustedHp(actor) {
  if (!_active() || actor?.type !== "npc" || !isConverted(actor)) return;
  const adjustment = actor.system?.attributes?.adjustment;
  if (adjustment !== "elite" && adjustment !== "weak") return;
  const rawMax = Number(actorState(actor)?.rawBackup?.hp?.max);
  if (!(rawMax > 0)) return;
  const level = actorLevel(actor);
  const pf2e = pf2eHpStep(level, adjustment);
  const tw = twHpStep(rawMax, level, adjustment);
  const delta = tw - pf2e;
  const hp = actor.system.attributes.hp;
  if (!delta || !hp || typeof hp.max !== "number") return;
  /* PF2e wrote its Hit Point roll options from the uncorrected numbers */
  const opts = actor.flags?.pf2e?.rollOptions?.all;
  const pct = () => Math.floor((hp.value / hp.max) * 100);
  if (opts) { delete opts[`hp-remaining:${hp.value}`]; delete opts[`hp-percent:${pct()}`]; }
  hp.max = Math.max(1, hp.max + delta);
  // PF2e has already cut the value to its own maximum; a Weak step Trueworld
  // makes smaller raises the maximum, so the stored value is read back.
  const stored = Number(actor._source?.system?.attributes?.hp?.value);
  hp.value = Math.max(0, Math.min(Number.isFinite(stored) ? stored : hp.value, hp.max));
  if (opts) { opts[`hp-remaining:${hp.value}`] = true; opts[`hp-percent:${pct()}`] = true; }
  /* and a troop's segment thresholds, PF2e's own formula on the corrected maximum */
  if (Array.isArray(hp.thresholds) && hp.max >= 3) {
    hp.thresholds = [{ hp: hp.max, segments: 4 }, { hp: Math.floor((hp.max * 2) / 3), segments: 3 }, { hp: Math.floor(hp.max / 3), segments: 2 }];
  }
  if (typeof hp.totalModifier === "number") hp.totalModifier += delta;
  const label = game.i18n?.localize?.(adjustment === "elite" ? "PF2E.NPC.Adjustment.EliteLabel" : "PF2E.NPC.Adjustment.WeakLabel");
  const mod = (hp.modifiers ?? []).find((m) => m?.label === label && m?.modifier === pf2e);
  if (mod) {
    mod.modifier = tw;
    const sign = (n) => (n >= 0 ? `+${n}` : `${n}`);
    hp.breakdown = [game.i18n.format("PF2E.MaxHitPointsBaseLabel", { base: hp.base }),
      ...hp.modifiers.filter((m) => m.enabled).map((m) => `${m.label} ${sign(m.modifier)}`)].join(", ");
  }
}

function prepareNpcDerivedWrapper(wrapped, ...args) {
  const res = wrapped(...args);
  try {
    correctAdjustedHp(this);
  } catch (error) {
    warn("trueworld | Elite/Weak Hit Point step failed", error);
  }
  return res;
}

/**
 * PF2e's Elite/Weak switch moves the current Hit Points by its own step. On a
 * converted creature it moves them by Trueworld's, the step the maximum moves
 * by (`correctAdjustedHp`), or a creature at full is left above or below it.
 */
async function applyAdjustmentWrapper(wrapped, adjustment, ...rest) {
  const rawMax = Number(actorState(this)?.rawBackup?.hp?.max);
  if (!_active() || !isConverted(this) || !(rawMax > 0)) return wrapped(adjustment, ...rest);
  const was = this.system?.attributes?.adjustment ?? null;
  const next = adjustment === "elite" || adjustment === "weak" ? adjustment : null;
  if ((was || null) === next) return undefined;
  const level = actorLevel(this);
  const value = Number(this.system?.attributes?.hp?.value) || 0;
  const data = {
    "system.attributes.hp.value": Math.max(0, value - twHpStep(rawMax, level, was) + twHpStep(rawMax, level, next)),
    "system.attributes.adjustment": next,
  };
  // PF2e's _preUpdate clamps an incoming value against the maximum it works out
  // with its own step; this one is already measured against Trueworld's.
  if (this.persisted) await this.update(data, { allowHPOverage: true });
  else this.updateSource(data);
  return undefined;
}

/**
 * One pass over the world's converted creatures that were Elite or Weak when
 * they were converted, before the step stopped being folded into the stored
 * numbers. Idempotent (`bakedAdjustmentRepair` matches the old numbers exactly),
 * the active GM only. Returns the number of creatures repaired.
 */
export async function repairBakedAdjustments() {
  if (!game.user?.isGM) return 0;
  let repaired = 0;
  // World actors first: an unlinked token that holds no numbers of its own then
  // reads the repaired ones and matches nothing. One whose delta holds the
  // baked numbers (Trueworld converts a selected token's own actor) is repaired there.
  const unlinked = (game.scenes?.contents ?? []).flatMap((s) => [...(s.tokens ?? [])])
    .filter((t) => !t.actorLink && t.actor).map((t) => t.actor);
  for (const actor of [...(game.actors?.contents ?? []), ...unlinked]) {
    if (actor.type !== "npc" || !isConverted(actor)) continue;
    const src = actor._source?.system?.attributes ?? {};
    const plan = bakedAdjustmentRepair({
      rawBackup: actorState(actor)?.rawBackup,
      adjustment: src.adjustment ?? actor.system?.attributes?.adjustment,
      stored: {
        max: src.hp?.max,
        value: src.hp?.value,
        items: actor.items.filter((i) => i.type === "melee").map((i) => ({ _id: i.id, damageRolls: i._source?.system?.damageRolls ?? {} })),
      },
    });
    if (!plan) continue;
    try {
      const { "system.attributes.hp.value": value, ...first } = plan.actorUpdate;
      // Maximum first: PF2e clamps an incoming value against the maximum it has.
      if (Object.keys(first).length) await actor.update(first, { twInternal: true });
      if (value !== undefined) await actor.update({ "system.attributes.hp.value": value }, { twInternal: true, allowHPOverage: true });
      if (plan.itemUpdates.length) await actor.updateEmbeddedDocuments("Item", plan.itemUpdates, { twInternal: true });
      repaired += 1;
    } catch (error) {
      warn(`trueworld | could not repair the Elite/Weak step on ${actor?.name}`, error);
    }
  }
  return repaired;
}

function prepareHazardDerivedWrapper(wrapped, ...args) {
  const res = wrapped(...args);
  try {
    applyHazardPreparation(this);
  } catch (error) {
    warn("trueworld | Hazard preparation failed", error);
  }
  return res;
}

/** True once Trueworld's own preparation is installed and running (its onInit).
 *  The feature's toggle flips the moment the GM ticks it; its rules only apply
 *  after the reload, and a reader must not print its numbers before then. */
export const prepareActive = () => !!_active();

export function installPrepare({ active }) {
  _active = active;
  try {
    registerWrapper("CONFIG.PF2E.Actor.documentClasses.character.prototype.prepareDerivedData", prepareDerivedWrapper, MIXED);
  } catch {
    try {
      registerWrapper("CONFIG.PF2E.Actor.documentClasses.character.prototype.prepareData", prepareDerivedWrapper, MIXED);
    } catch (error) {
      warn("trueworld | could not wrap CharacterPF2e#prepareDerivedData", error);
    }
  }
  try {
    registerWrapper("CONFIG.PF2E.Actor.documentClasses.npc.prototype.prepareDerivedData", prepareNpcDerivedWrapper, MIXED);
    registerWrapper("CONFIG.PF2E.Actor.documentClasses.npc.prototype.applyAdjustment", applyAdjustmentWrapper, MIXED);
  } catch (error) {
    warn("trueworld | could not wrap NPCPF2e for the Elite/Weak step", error);
  }
  try {
    registerWrapper("CONFIG.PF2E.Actor.documentClasses.hazard.prototype.prepareDerivedData", prepareHazardDerivedWrapper, MIXED);
  } catch (error) {
    warn("trueworld | could not wrap HazardPF2e#prepareDerivedData", error);
  }
  try {
    registerWrapper("game.pf2e.RuleElements.builtin.LoseHitPoints.prototype.onCreate", loseHpOnCreate, MIXED);
    registerWrapper("game.pf2e.RuleElements.builtin.LoseHitPoints.prototype.preUpdate", loseHpPreUpdate, MIXED);
  } catch (error) {
    warn("trueworld | could not wrap LoseHitPoints for Drained guard", error);
  }
}

const isHealingConsumable = (item) => item?.type === "consumable" && item.system?.damage?.kind === "healing";

/**
 * Re-prepare what Trueworld derives at prepare time after a dial moves: characters and hazards,
 * and every other holder of a healing consumable (a converted NPC, a loot or party actor, the
 * sidebar), whose formula follows the PC-rules dial (`applyHealingConsumable`).
 */
export function resetPreparedCharacters() {
  const reset = (doc) => {
    try {
      doc.reset();
      doc.render?.(false);
    } catch {
      /* continue */
    }
  };
  const derives = (actor) => actor?.type === "character" || actor?.type === "hazard" || actor?.items?.some?.(isHealingConsumable);
  for (const actor of globalThis.game?.actors ?? []) if (derives(actor)) reset(actor);
  // An unlinked token's actor is its own document: resetting the base actor leaves it as it was.
  for (const token of globalThis.canvas?.scene?.tokens ?? []) {
    if (!token?.actorLink && derives(token.actor)) reset(token.actor);
  }
  for (const item of globalThis.game?.items ?? []) if (isHealingConsumable(item)) reset(item);
}

/* ── Legacy `pf2e-flatten` Modifier Cleanup ──────────────────────────────── */

export function countLegacyFlattenActors() {
  let count = 0;
  for (const actor of globalThis.game?.actors?.contents ?? []) {
    const all = actor.system?.customModifiers?.all;
    if (Array.isArray(all) && all.some(isLegacyFlattenModifier)) count += 1;
  }
  return count;
}

export async function migrateLegacyFlattenModifiers() {
  if (!game.user?.isGM) return 0;
  let migrated = 0;
  for (const actor of game.actors?.contents ?? []) {
    const all = actor.system?.customModifiers?.all;
    if (!Array.isArray(all) || !all.some(isLegacyFlattenModifier)) continue;
    try {
      await actor.update(
        { "system.customModifiers.all": all.filter((m) => !isLegacyFlattenModifier(m)) },
        { twInternal: true },
      );
      migrated += 1;
    } catch (error) {
      warn(`trueworld | could not remove legacy pf2e-flatten modifier on ${actor?.name}`, error);
    }
  }
  return migrated;
}

/* ── Idempotent NPC & Hazard Conversion ──────────────────────────────────── */

/** Force-replace `key` of an update object (v14 operator, v13 `==` key). */
export function forceSet(target, key, value) {
  const Forced = globalThis.foundry?.data?.operators?.ForcedReplacement;
  delete target[key];
  if (Forced) target[key] = Forced.create(value);
  else target[`==${key}`] = value;
  return target;
}

function applyPlainPatch(target, dotPath, value) {
  const parts = dotPath.split(".");
  let cur = target;
  for (let i = 0; i < parts.length - 1; i++) {
    cur[parts[i]] ??= {};
    cur = cur[parts[i]];
  }
  cur[parts.at(-1)] = structuredClone(value);
}

/** Reconstruct raw actor data from an existing rawBackup so forced re-conversion NEVER double-scales. */
export function reconstructRawFromBackup(actorData, rawBackup) {
  if (!rawBackup) return actorData;
  const copy = structuredClone(actorData);
  const revert = buildActorRevertPlan(rawBackup);
  if (!revert) return copy;
  for (const [path, val] of Object.entries(revert.actorUpdate)) {
    applyPlainPatch(copy, path, val);
  }
  for (const iu of revert.itemUpdates) {
    const item = (copy.items ?? []).find((x) => (x._id ?? x.id) === iu._id);
    if (!item) continue;
    for (const [k, v] of Object.entries(iu)) {
      if (k !== "_id") applyPlainPatch(item, k, v);
    }
  }
  return copy;
}

export async function convertActor(actor, { force = false, quiet = false } = {}) {
  if (!game.user?.isGM || !convertible(actor)) return false;
  const cur = actorState(actor);
  if (!force && cur?.sourceState === "converted") return false;
  if (!force && cur?.overrideMode === "manual") return false;

  const adjustment = String(actor.system?.attributes?.adjustment ?? "none").toLowerCase();
  // Always recompute from rawBackup if present (handles both forced re-convert AND retry after partial write failure, S12).
  const rawSource = cur?.rawBackup
    ? reconstructRawFromBackup(actor.toObject(), cur.rawBackup)
    : actor.toObject();
  const plan = buildActorConversionPlan(rawSource, { adjustment });
  if (!plan) return false;
  await applyConversionPlan(actor, plan, cur?.rawBackup ? withNewBackups(cur.rawBackup, plan.rawBackup) : plan.rawBackup, cur);
  if (!quiet) ui.notifications?.info(t("GLTW.notify.converted", { name: actor.name, level: plan.level }));
  return true;
}

const readBackupPath = (d20, path) => {
  if (!d20 || typeof d20 !== "object") return undefined;
  if (path in d20) return d20[path];
  return path.split(".").reduce((o, k) => (o == null || typeof o !== "object" ? undefined : o[k]), d20);
};

/**
 * A forced re-convert keeps the creature's first backup (its printed numbers), but a path the
 * conversion has learned to write since (the Regeneration printed beside HP) is not in it: that
 * path's printed value is still the creature's own, so it joins the backup, or a revert could
 * never restore it and every later re-convert would convert the converted text again.
 * Exported for the check.
 */
export function withNewBackups(old, fresh) {
  const add = Object.entries(fresh?.d20 ?? {}).filter(([path]) => readBackupPath(old?.d20, path) === undefined);
  if (!add.length) return old;
  return { ...old, d20: { ...(old.d20 ?? {}), ...Object.fromEntries(add) } };
}

/**
 * Write a conversion plan: the state goes to "converting" with `backup` first,
 * then the stats and items, then "converted". Shared by a conversion and a
 * level rebuild, which differ only in which backup they keep.
 */
async function applyConversionPlan(actor, plan, backup, cur) {
  // Step 1: Always transition to `sourceState: "converting"` with rawBackup BEFORE mutating any stats or items
  // (protects BOTH initial conversions AND forced re-conversions against mid-way write failures, S12!).
  const replaced = !!cur?.rawBackup && backup !== cur.rawBackup;
  if (!cur?.rawBackup || cur.sourceState !== "converting" || replaced) {
    const update = {
      [flagPath(FLAGS.state)]: {
        schemaVersion: SCHEMA_VERSION,
        sourceState: "converting",
        overrideMode: cur?.overrideMode ?? "auto",
        stateRev: stateRevOf(actor),
        rawBackup: backup,
        convertedBt: plan.convertedBt ?? null,
      },
    };
    // A new backup over an old one (a level rebuild) is a forced replacement:
    // a plain nested update merges, and a d20 path the old level backed up
    // and the new one does not would survive into the next revert.
    if (replaced) forceSet(update[flagPath(FLAGS.state)], "rawBackup", backup);
    await actor.update(update, { twInternal: true });
  }

  // Step 2: Apply actor stats & embedded item updates
  const firstUpdate = { ...plan.actorUpdate };
  const targetHpVal = firstUpdate["system.attributes.hp.value"];
  delete firstUpdate["system.attributes.hp.value"];
  if (Object.keys(firstUpdate).length) {
    await actor.update(firstUpdate, { twInternal: true });
  }
  if (targetHpVal !== undefined) {
    // Written while the state still says "converting", so PF2e clamps against its
    // own Elite/Weak step; the plan has already capped the value at Trueworld's.
    await actor.update({ "system.attributes.hp.value": targetHpVal }, { twInternal: true, allowHPOverage: true });
  }
  if (plan.itemUpdates.length) {
    await actor.updateEmbeddedDocuments("Item", plan.itemUpdates, { twInternal: true });
  }

  // Step 3: Mark `sourceState: "converted"` ONLY after every stat & embedded item write succeeds
  const nextRev = stateRevOf(actor) + 1;
  await actor.update(
    {
      [flagPath(FLAGS.state)]: {
        schemaVersion: SCHEMA_VERSION,
        sourceState: "converted",
        overrideMode: cur?.overrideMode ?? "auto",
        stateRev: nextRev,
        rawBackup: backup,
        convertedBt: plan.convertedBt ?? null,
      },
    },
    { twInternal: true },
  );
}

/**
 * The plan that moves a converted creature to a new level. The GM's edit
 * says "this creature is now level N", so the printed numbers stay the printed
 * numbers: they are rebuilt from `rawBackup` at the new level, and the backup
 * the plan carries says level N. Paths the old level changed and the new one
 * does not (level 5 → 0 strips nothing) are put back to the printed value by
 * the revert half. Hit Points keep their meaning: a creature at full stays
 * full on the new maximum, a wounded one keeps its Hit Points (capped).
 * Pure over `actor.toObject()` (which already carries the new level).
 */
export function buildLevelRebuildPlan(actorData, rawBackup, { adjustment = "none" } = {}) {
  if (!actorData || !rawBackup) return null;
  const raw = reconstructRawFromBackup(actorData, rawBackup);
  const level = clampLevel(actorData.system?.details?.level?.value ?? 0);
  const hp = actorData.system?.attributes?.hp ?? {};
  const rawMax = Number(rawBackup.hp?.max ?? raw.system?.attributes?.hp?.max ?? 1);
  const full = Number(hp.value) >= Number(hp.max);
  raw.system ??= {};
  raw.system.attributes ??= {};
  raw.system.attributes.hp = {
    ...(raw.system.attributes.hp ?? {}),
    max: rawMax,
    value: full ? rawMax + (actorData.type === "npc" ? pf2eHpStep(level, adjustment) : 0) : Math.max(0, Number(hp.value) || 0),
  };
  const plan = buildActorConversionPlan(raw, { adjustment });
  const revert = buildActorRevertPlan(rawBackup);
  if (!plan || !revert) return null;
  const present = new Set((actorData.items ?? []).map((i) => i._id ?? i.id));
  const items = new Map();
  for (const u of [...revert.itemUpdates, ...plan.itemUpdates]) {
    if (!present.has(u._id)) continue;
    items.set(u._id, { ...(items.get(u._id) ?? {}), ...u });
  }
  return {
    ...plan,
    actorUpdate: { ...revert.actorUpdate, ...plan.actorUpdate },
    itemUpdates: [...items.values()],
  };
}

/** Rebuild a converted creature at its current level (see `buildLevelRebuildPlan`). */
export async function rebuildAtLevel(actor, { quiet = true } = {}) {
  if (!game.user?.isGM || !convertible(actor)) return false;
  const cur = actorState(actor);
  if (cur?.sourceState !== "converted" || !cur.rawBackup) return false;
  // The printed (source) level: PF2e's prepared level carries Elite's +1.
  if (clampLevel(actorLevel(actor)) === clampLevel(cur.rawBackup.level)) return false;
  const adjustment = String(actor.system?.attributes?.adjustment ?? "none").toLowerCase();
  const plan = buildLevelRebuildPlan(actor.toObject(), cur.rawBackup, { adjustment });
  if (!plan) return false;
  await applyConversionPlan(actor, plan, plan.rawBackup, cur);
  if (!quiet) ui.notifications?.info(t("GLTW.notify.converted", { name: actor.name, level: plan.level }));
  return true;
}

/** `updateActor`: a converted creature whose level changed is rebuilt, by the active GM. */
export function onUpdateActorLevel(actor, changes, options) {
  if (options?.twInternal || !game.user?.isGM) return;
  if (!isAuthority()) return;
  const touched = changes?.system?.details?.level?.value !== undefined || "system.details.level.value" in (changes ?? {});
  if (!touched || !isConverted(actor)) return;
  return queueFor(actor, () => rebuildAtLevel(actor)).catch((error) => warn("trueworld | level rebuild failed", error));
}

/* ── Items added to a converted creature ─────────────────────────────────── */

const QUEUES = new Map();

/** Serialise Trueworld's writes per actor: each step reads the state the last one left. */
function queueFor(actor, step) {
  const key = actor?.uuid ?? actor?.id;
  const run = (QUEUES.get(key) ?? Promise.resolve()).catch(() => {}).then(step);
  QUEUES.set(key, run);
  run.finally(() => { if (QUEUES.get(key) === run) QUEUES.delete(key); }).catch(() => {});
  return run;
}

/**
 * Convert one item added to an already converted creature at the level its
 * backup was taken at, and keep its printed values in `rawBackup.items` so a
 * revert restores them. An item whose id the backup already holds was
 * converted with the creature (an undone delete) and is left alone.
 */
export async function convertAddedItem(actor, item) {
  if (!game.user?.isGM || !convertible(actor)) return false;
  const cur = actorState(actor);
  if (cur?.sourceState !== "converted" || !cur.rawBackup) return false;
  const id = item?.id ?? item?._id;
  if (!id || !actor.items?.has?.(id)) return false;
  const known = Array.isArray(cur.rawBackup.items) ? cur.rawBackup.items : [];
  if (known.some((e) => e?._id === id)) return false;
  /* dragged from another converted creature: its numbers are converted already */
  if (ITEM_MARK.split(".").reduce((o, k) => o?.[k], item._source ?? item) === true) return false;
  const plan = buildItemConversionPlan(item.toObject?.() ?? item, cur.rawBackup.level);
  if (!plan) return false;
  const backup = { ...cur.rawBackup, items: [...known, plan.backup] };
  // The backup first: if the item write fails, a revert restores values that
  // were never changed, which is harmless.
  await actor.update(
    { [flagPath(FLAGS.state)]: { ...cur, rawBackup: backup, stateRev: stateRevOf(actor) + 1 } },
    { twInternal: true },
  );
  await actor.updateEmbeddedDocuments("Item", [plan.update], { twInternal: true });
  return true;
}

/** `createItem`: the creating GM converts an item added to a converted creature. */
export function onCreateItem(item, options, userId) {
  if (userId !== game.user?.id || !game.user?.isGM) return;
  if (options?.twInternal || options?.twDeferConvert) return;
  const actor = item?.parent;
  if (!actor || !convertible(actor) || !isConverted(actor)) return;
  if (!readDials().autoConvert || overrideModeOf(actor) === "manual") return;
  return queueFor(actor, () => convertAddedItem(actor, item)).catch((error) => warn("trueworld | item auto-convert failed", error));
}

/**
 * Stat Block Import writes printed numbers over an existing creature. A
 * converted one is reverted first, `write` runs on the printed creature, and
 * it is converted again at whatever level the import left it, so its stats,
 * its items and its `rawBackup` all agree. A raw creature is written as is.
 */
export async function withPrintedNumbers(actor, write) {
  if (!game.user?.isGM || !convertible(actor) || !actorState(actor)?.rawBackup) return write();
  return queueFor(actor, async () => {
    await revertActor(actor, { quiet: true });
    try {
      return await write();
    } finally {
      await convertActor(actor, { force: true, quiet: true });
    }
  });
}

/** After Stat Block Import created a creature with `twDeferConvert` and its items: the auto-convert it skipped. */
export async function convertImported(actor) {
  if (!game.user?.isGM || !readDials().autoConvert || !convertible(actor)) return false;
  if (isConverted(actor) || overrideModeOf(actor) === "manual") return false;
  return queueFor(actor, () => convertActor(actor, { quiet: true }));
}

export async function revertActor(actor, { quiet = false } = {}) {
  if (!game.user?.isGM || !convertible(actor)) return false;
  const cur = actorState(actor);
  if (!cur?.rawBackup || (cur.sourceState !== "converted" && cur.sourceState !== "converting")) return false;

  const plan = buildActorRevertPlan(cur.rawBackup);
  if (!plan) return false;

  const firstUpdate = { ...plan.actorUpdate };
  const restoreVal = firstUpdate["system.attributes.hp.value"];
  delete firstUpdate["system.attributes.hp.value"];
  if (Object.keys(firstUpdate).length) {
    await actor.update(firstUpdate, { twInternal: true });
  }
  if (restoreVal !== undefined) {
    // Written while still "converted": PF2e would clamp the printed value against
    // the Trueworld-corrected maximum. The value is the one PF2e itself held.
    await actor.update({ "system.attributes.hp.value": restoreVal }, { twInternal: true, allowHPOverage: true });
  }
  const existing = plan.itemUpdates.filter((u) => actor.items?.has?.(u._id));
  if (existing.length) {
    await actor.updateEmbeddedDocuments("Item", existing, { twInternal: true });
  }

  const nextRev = stateRevOf(actor) + 1;
  await actor.update(
    {
      [flagPath(FLAGS.state)]: {
        schemaVersion: SCHEMA_VERSION,
        sourceState: "raw",
        overrideMode: cur.overrideMode ?? "auto",
        stateRev: nextRev,
        rawBackup: null,
        convertedBt: null,
      },
    },
    { twInternal: true },
  );

  if (!quiet) ui.notifications?.info(t("GLTW.notify.reverted", { name: actor.name }));
  return true;
}

export async function setOverrideMode(actor, mode) {
  if (!game.user?.isGM || !convertible(actor) || !OVERRIDE_MODES.includes(mode)) return false;
  const cur = actorState(actor) ?? { schemaVersion: SCHEMA_VERSION, sourceState: "raw", stateRev: 0, rawBackup: null };
  await actor.update(
    { [flagPath(FLAGS.state)]: { ...cur, overrideMode: mode, stateRev: stateRevOf(actor) + 1 } },
    { twInternal: true },
  );
  return true;
}

export function unconvertedWorldActors() {
  return (game.actors?.contents ?? []).filter(
    (a) => convertible(a) && !isConverted(a) && overrideModeOf(a) !== "manual",
  );
}

export async function convertAllWorldNpcs() {
  if (!game.user?.isGM) return 0;
  const list = unconvertedWorldActors();
  let count = 0;
  for (const actor of list) {
    try {
      if (await convertActor(actor, { quiet: true })) count += 1;
    } catch (error) {
      warn(`trueworld | convertAllWorldNpcs failed for ${actor?.name}`, error);
    }
  }
  ui.notifications?.info(t("GLTW.notify.convertedAll", { count }));
  return count;
}

export async function onCreateActor(actor, options, userId) {
  if (userId !== game.user?.id || !game.user?.isGM) return;
  // Stat Block Import creates the creature before its items; it converts after them.
  if (options?.twDeferConvert) return;
  if (!readDials().autoConvert || !convertible(actor)) return;
  if (isConverted(actor) || overrideModeOf(actor) === "manual") return;
  try {
    await convertActor(actor, { quiet: true });
  } catch (error) {
    warn("trueworld | auto-convert failed", error);
  }
}

/* ── Authored Apex Bosses & Breakable Parts (Off-Guard + Lasting Effects, S15) */

const OFF_GUARD_CONDITION_UUID = "Compendium.pf2e.conditionitems.Item.AJh5ex99aV6VTggg";

export function actorHasFlySpeed(actor) {
  const other = actor?.system?.attributes?.speed?.otherSpeeds ?? [];
  if (Array.isArray(other) && other.some((s) => String(s?.type ?? "").toLowerCase() === "fly" && Number(s?.value) > 0)) {
    return true;
  }
  return Number(actor?.system?.movement?.speeds?.fly?.value ?? 0) > 0;
}

/** Build the timed 1-round Off-Guard effect ("until the end of its next turn") applied on every Part Break. */
export function buildPartBreakOffGuardEffect(part) {
  return {
    name: `Part Break: Off-Guard (${part.id})`,
    type: "effect",
    img: "icons/svg/downgrade.svg",
    system: {
      description: { value: `<p>Shattered Breakable Part (${part.id}): Off-Guard until the end of the boss's next turn.</p>` },
      duration: { value: 1, unit: "rounds", expiry: "turn-end", sustained: false },
      tokenIcon: { show: true },
      rules: [{ key: "GrantItem", uuid: OFF_GUARD_CONDITION_UUID }],
    },
    flags: { [SUITE_ID]: { tw: { partBreakOffGuard: { uid: part.uid, id: part.id } } } },
  };
}

export function buildPartBreakEffectItem(part, bossLevel, { hasFly = false } = {}) {
  const resDrop = part.carapaceResDrop ?? 2 * halfLvt(bossLevel);
  const rules = [];
  let desc = `<p>Trueworld Breakable Part (${part.id}) shattered.</p>`;

  if (part.id === "mobility") {
    if (hasFly) {
      rules.push({ key: "RollOption", option: "trueworld:broken-mobility:no-fly" });
      desc = "<p>Broken Mobility: Loses Fly Speed (cannot hover) until healed or rested.</p>";
    } else {
      rules.push({ key: "FlatModifier", selector: "land-speed", value: -10, type: "untyped", label: "Broken Mobility" });
      desc = "<p>Broken Mobility: −10 ft Land Speed until healed or rested.</p>";
    }
  } else if (part.id === "weaponBreath") {
    rules.push({ key: "RollOption", option: "trueworld:broken-weapon-breath" });
    desc = "<p>Broken Weapon-Breath: Linked Signature cannot be telegraphed next round, and its damage dice drop by 25% (rhu, min 1).</p>";
  } else if (part.id === "carapace") {
    rules.push({ key: "FlatModifier", selector: "ac", value: -2, type: "circumstance", label: "Broken Carapace" });
    desc = `<p>Broken Carapace: −2 circumstance penalty to AC, and highest Resistance reduced by ${resDrop}.</p>`;
  } else if (part.id === "arcaneCore") {
    rules.push({ key: "FlatModifier", selector: "spell-attack", value: -2, type: "circumstance", label: "Broken Arcane Core" });
    rules.push({ key: "FlatModifier", selector: "spell-dc", value: -2, type: "circumstance", label: "Broken Arcane Core" });
    desc = "<p>Broken Arcane Core: −2 circumstance penalty to Spell Attack/DC and 1 highest-rank spell/innate use lost.</p>";
  }

  return {
    name: `Broken Part: ${part.id}`,
    type: "effect",
    img: "icons/svg/hazard.svg",
    system: {
      description: { value: desc },
      duration: { value: -1, unit: "unlimited", expiry: null, sustained: false },
      tokenIcon: { show: true },
      rules,
    },
    flags: {
      [SUITE_ID]: {
        tw: {
          brokenPart: {
            uid: part.uid,
            id: part.id,
            resDrop,
            lostFly: part.id === "mobility" && hasFly,
            signatureDiceMultiplier: part.id === "weaponBreath" ? 0.75 : null,
          },
        },
      },
    },
  };
}

/** Find and prepare an embedded Item update consuming 1 use of the boss's highest-rank spell or innate ability (Arcane Core). */
function planArcaneCoreUseConsumption(actor) {
  let best = null; // { rank, itemId, patch, kind }

  // 1. Check spellcasting entries (ranks 10 down to 1; supports both prepared[].expended and slot.value)
  const entries = actor?.itemTypes?.spellcastingEntry ?? (actor?.items ?? []).filter((i) => i.type === "spellcastingEntry");
  for (const entry of entries) {
    const id = entry.id ?? entry._id;
    if (!id) continue;
    const isPrepared = entry.system?.prepared?.value === "prepared";
    for (let r = 10; r >= 1; r--) {
      if (best && r <= best.rank) break;
      const slot = entry.system?.slots?.[`slot${r}`];
      if (!slot) continue;
      if (isPrepared && slot.prepared) {
        if (Array.isArray(slot.prepared)) {
          const idx = slot.prepared.findIndex((p) => p && !p.expended);
          if (idx >= 0) {
            const next = slot.prepared.map((p, i) => (i === idx ? { ...p, expended: true } : { ...p }));
            best = { rank: r, itemId: id, kind: "prepared", patch: { _id: id, [`system.slots.slot${r}.prepared`]: next } };
            break;
          }
        } else if (typeof slot.prepared === "object") {
          const found = Object.entries(slot.prepared).find(([, p]) => p && !p.expended);
          if (found) {
            best = {
              rank: r,
              itemId: id,
              kind: "prepared",
              patch: { _id: id, [`system.slots.slot${r}.prepared.${found[0]}.expended`]: true },
            };
            break;
          }
        }
      }
      const curVal = toInt(slot.value, 0);
      if (curVal > 0) {
        best = { rank: r, itemId: id, kind: "slot", patch: { _id: id, [`system.slots.slot${r}.value`]: curVal - 1 } };
        break;
      }
    }
  }

  // 2. Check innate / per-spell uses (`system.location.uses.value > 0`)
  const spells = actor?.itemTypes?.spell ?? (actor?.items ?? []).filter((i) => i.type === "spell");
  for (const sp of spells) {
    const id = sp.id ?? sp._id;
    const usesVal = toInt(sp.system?.location?.uses?.value, 0);
    if (!id || usesVal <= 0) continue;
    const rank = Math.max(1, toInt(sp.rank ?? sp.system?.location?.heightenedLevel ?? sp.system?.level?.value, 1));
    if (!best || rank > best.rank) {
      best = { rank, itemId: id, kind: "innate", patch: { _id: id, "system.location.uses.value": usesVal - 1 } };
    }
  }

  return best;
}

export async function toggleApex(actor, enabled) {
  if (!game.user?.isGM || actor?.type !== "npc" || isTroopActor(actor)) return false;
  const cur = readApex(actor);
  await actor.update({ [flagPath(FLAGS.apex)]: { ...cur, enabled: !!enabled } }, { twInternal: true });
  return true;
}

export async function addBossPart(actor, templateId = "mobility") {
  if (!game.user?.isGM || actor?.type !== "npc") return false;
  const tplKey = PART_TEMPLATES[templateId] ? templateId : "mobility";
  const cur = readApex(actor);
  if (cur.parts.length >= 2) return false;
  const maxHp = Math.max(1, toInt(actor.system?.attributes?.hp?.max, 10));
  const part = {
    uid: globalThis.foundry?.utils?.randomID?.(6) ?? `${tplKey}-${Date.now()}`,
    ...buildBossPart(tplKey, maxHp, actorLevel(actor)),
  };
  await actor.update({ [flagPath(FLAGS.apex)]: { ...cur, enabled: true, parts: [...cur.parts, part] } }, { twInternal: true });
  return true;
}

export async function removeBossPart(actor, partUid) {
  if (!game.user?.isGM || actor?.type !== "npc") return false;
  const cur = readApex(actor);
  await actor.update({ [flagPath(FLAGS.apex)]: { ...cur, parts: cur.parts.filter((p) => p.uid !== partUid) } }, { twInternal: true });
  return true;
}

export async function damageBossPart(actor, partUid, amount) {
  if (!game.user?.isGM || actor?.type !== "npc") return null;
  const dmg = Math.max(0, toInt(amount, 0));
  if (dmg <= 0) return null;

  const cur = readApex(actor);
  const idx = cur.parts.findIndex((p) => p.uid === partUid);
  if (idx < 0) return null;

  const part = { ...cur.parts[idx] };
  const currentRound = game.combat?.started ? game.combat.round : null;
  const wasBroken = !!part.broken;
  part.damageTaken = Math.min(part.threshold, part.damageTaken + dmg);

  let justBroke = false;
  if (!wasBroken && part.damageTaken >= part.threshold) {
    if (currentRound != null && cur.lastBreakRound === currentRound) {
      ui.notifications?.warn(t("GLTW.notify.partBreakLimit", { name: actor.name }));
      part.damageTaken = Math.max(0, part.threshold - 1);
    } else {
      part.broken = true;
      justBroke = true;
    }
  }

  // Weapon-Breath lasting effect metadata: block linked Signature next round & reduce dice by 25%
  if (justBroke && part.id === "weaponBreath") {
    part.signatureLockoutUntilRound = currentRound != null ? currentRound + 1 : 1;
    part.signatureDiceMultiplier = 0.75;
  }

  const nextParts = [...cur.parts];
  nextParts[idx] = part;

  // Cancel queued Signature ONLY if it is explicitly linked to THIS broken part (never cancel unlinked Signatures!)
  let queuedSignature = cur.queuedSignature;
  let signatureCancelled = false;
  if (justBroke && queuedSignature && queuedSignature.linkedPartUid === partUid) {
    queuedSignature = null;
    signatureCancelled = true;
  }

  const actorPatch = {
    [flagPath(FLAGS.apex)]: {
      ...cur,
      parts: nextParts,
      lastBreakRound: justBroke ? currentRound : cur.lastBreakRound,
      queuedSignature,
    },
  };

  const hasFly = actorHasFlySpeed(actor);

  // Mobility break on flying boss: strip Fly Speed instead of reducing Land Speed
  if (justBroke && part.id === "mobility" && hasFly) {
    const other = actor.system?.attributes?.speed?.otherSpeeds;
    if (Array.isArray(other)) {
      actorPatch["system.attributes.speed.otherSpeeds"] = other.filter(
        (s) => String(s?.type ?? "").toLowerCase() !== "fly",
      );
    }
  }

  // Carapace break immediately lowers highest non-zero resistance by 2 * Half-LvT
  if (justBroke && part.id === "carapace" && Array.isArray(actor.system?.attributes?.resistances) && actor.system.attributes.resistances.length) {
    const resCopy = actor.system.attributes.resistances.map((r) => ({ ...r }));
    let topIdx = 0;
    for (let i = 1; i < resCopy.length; i++) {
      if ((resCopy[i].value ?? 0) > (resCopy[topIdx].value ?? 0)) topIdx = i;
    }
    resCopy[topIdx].value = Math.max(0, (resCopy[topIdx].value ?? 0) - (part.carapaceResDrop ?? 0));
    actorPatch["system.attributes.resistances"] = resCopy;
  }

  await actor.update(actorPatch, { twInternal: true });

  let consumedSpellUse = null;
  if (justBroke) {
    // Arcane Core break consumes 1 use of the boss's highest-rank spell/innate ability
    if (part.id === "arcaneCore") {
      const plan = planArcaneCoreUseConsumption(actor);
      if (plan) {
        try {
          await actor.updateEmbeddedDocuments?.("Item", [plan.patch], { twInternal: true });
          consumedSpellUse = { itemId: plan.itemId, rank: plan.rank, kind: plan.kind };
        } catch {
          /* optional in stubs */
        }
      }
    }

    // Apply timed Off-Guard (until end of boss's next turn) + lasting part-break effect item
    try {
      await actor.createEmbeddedDocuments?.(
        "Item",
        [buildPartBreakOffGuardEffect(part), buildPartBreakEffectItem(part, actorLevel(actor), { hasFly })],
        { twInternal: true },
      );
    } catch {
      /* optional in stubs */
    }
    const { postPartBrokenCard } = await import("./chat.mjs");
    await postPartBrokenCard({
      boss: actor.name,
      partId: part.id,
      resDrop: part.carapaceResDrop,
      signatureCancelled,
    });
  }
  return { part, justBroke, signatureCancelled, consumedSpellUse };
}

/* ── Trauma Adjustment, Caster Overchannel & Canonical 4-Step Overnight Rest */

export async function adjustTrauma(actor, delta, { reason = "exposure" } = {}) {
  if (!actor || actor.type !== "character") return null;
  const cur = readTrauma(actor);
  let nextTrauma = cur.trauma;
  let nextTd = cur.traumaDoomed;
  if (delta > 0) {
    for (let i = 0; i < delta; i++) {
      if (nextTrauma >= 5) nextTd += 1;
      else nextTrauma += 1;
    }
  } else if (delta < 0) {
    nextTrauma = Math.max(0, nextTrauma + delta);
  }
  const prep = derivePcPrep(actor);
  const ceiling = computeRecoverableCeiling(prep.baseMaxHp, {
    trauma: nextTrauma,
    drained: prep.drained,
    level: prep.level,
  });
  const curHp = Math.max(0, toInt(actor._source?.system?.attributes?.hp?.value ?? actor.system?.attributes?.hp?.value, 0));
  const nextHp = Math.min(curHp, ceiling);

  await actor.update(
    {
      [flagPath(FLAGS.trauma)]: { ...cur, trauma: nextTrauma, traumaDoomed: nextTd },
      "system.attributes.hp.value": nextHp,
    },
    { twInternal: true },
  );

  if (delta > 0) {
    const { postTraumaCard } = await import("./chat.mjs");
    await postTraumaCard({
      name: actor.name,
      reason,
      trauma: nextTrauma,
      ceiling,
      overflow: nextTd > cur.traumaDoomed,
      effectiveDoomed: effectiveDoomed(normalDoomedOf(actor), nextTd),
    });
  }
  return { trauma: nextTrauma, traumaDoomed: nextTd, ceiling, hp: nextHp };
}

export async function applyOverchannel(actor, spellRank = 1) {
  if (!actor || actor.type !== "character") return false;
  const rank = clamp(toInt(spellRank, 1), 1, 3);
  const cur = readTrauma(actor);
  if (cur.trauma + rank > 5) {
    ui.notifications?.warn(t("GLTW.notify.overchannelMax"));
    return false;
  }
  await adjustTrauma(actor, rank, { reason: "overchannel" });
  return true;
}

function isPreparedEntry(entry, slot) {
  if (entry?.system?.prepared?.value === "prepared") return true;
  if (Array.isArray(slot?.prepared) && slot.prepared.length > 0) return true;
  if (slot?.prepared && typeof slot.prepared === "object" && Object.keys(slot.prepared).length > 0) return true;
  return false;
}

function countExpendedSlot(entry, slot) {
  if (!slot) return 0;
  if (isPreparedEntry(entry, slot) && slot.prepared) {
    const list = Array.isArray(slot.prepared) ? slot.prepared : Object.values(slot.prepared);
    return list.filter((p) => p?.expended === true).length;
  }
  if (!(slot.max > 0)) return 0;
  return Math.max(0, toInt(slot.max, 0) - toInt(slot.value, 0));
}

/**
 * Canonical 4-Step Overnight Rest (S14):
 *   Step 1: Ordinary condition decay (Drained -1, normal Doomed -1; NOT Trauma-Doomed) FIRST.
 *   Step 2: Trauma clearing (Safe Haven) or Camp Surgery (DC 18).
 *   Step 3: Recalculate integer Ceiling with post-decay Drained & Trauma.
 *   Step 4: Apply HP heal up to Ceiling + restore Focus Points, Alchemist daily reagents,
 *           Spellcasting Entry slots (prepared[].expended & spontaneous value), additive Staff charges,
 *           and Safe Haven-only Wands / 1-per-day items.
 */
export async function runOvernightRest(actors, { site = "camp", surgeryTargetId = null, campSurgeryDegree = "none" } = {}) {
  if (!game.user?.isGM) return [];
  const results = [];
  for (const actor of actors) {
    if (!actor || actor.type !== "character") continue;
    const prep = derivePcPrep(actor);
    const curHp = Math.max(0, toInt(actor._source?.system?.attributes?.hp?.value ?? actor.system?.attributes?.hp?.value, 0));
    const surgery = site !== "haven" && surgeryTargetId === actor.id ? campSurgeryDegree : "none";

    // Gather expended spell slots across PF2e spellcasting entries (both prepared[].expended and spontaneous slot.value)
    const entries = actor.itemTypes?.spellcastingEntry ?? (actor.items ?? []).filter((i) => i.type === "spellcastingEntry");
    const expendedByRank = {};
    for (const entry of entries) {
      for (let r = 1; r <= 10; r++) {
        const slot = entry.system?.slots?.[`slot${r}`];
        const spent = countExpendedSlot(entry, slot);
        if (spent > 0) expendedByRank[r] = (expendedByRank[r] ?? 0) + spent;
      }
    }

    const res = resolveOvernightRest({
      site,
      baseMaxHp: prep.baseMaxHp,
      currentHp: curHp,
      trauma: prep.trauma,
      traumaDoomed: prep.traumaDoomed,
      normalDoomed: normalDoomedOf(actor),
      drained: prep.drained,
      level: prep.level,
      campSurgeryDegree: surgery,
      expendedSlotsByRank: expendedByRank,
    });

    // STEP 1: Ordinary condition decay FIRST (before HP/ceiling update!)
    const drainedCond = actor.getCondition?.("drained");
    if (drainedCond && res.newDrained !== prep.drained) {
      await actor.decreaseCondition?.("drained");
    }
    const doomedCond = actor.getCondition?.("doomed");
    if (doomedCond && res.newNormalDoomed !== normalDoomedOf(actor)) {
      await actor.decreaseCondition?.("doomed");
    }

    // STEPS 2, 3 & 4 (HP + Focus + Alchemist daily reagents + Trauma flags)
    const actorUpdate = {
      [flagPath(FLAGS.trauma)]: {
        ...readTrauma(actor),
        trauma: res.newTrauma,
        traumaDoomed: res.newTraumaDoomed,
      },
      "system.attributes.hp.value": res.newHp,
    };
    const resources = actor.system?.resources ?? {};
    for (const resKey of ["focus", "infusedReagents", "versatileVials", "alchemical"]) {
      const rObj = resources[resKey];
      if (rObj && typeof rObj.max === "number" && rObj.max > 0) {
        actorUpdate[`system.resources.${resKey}.value`] = rObj.max;
      }
    }
    // PF2e 8.7.0 actual Alchemist reagent path (`system.resources.crafting.infusedReagents`, S14)
    const craftingReagents = resources.crafting?.infusedReagents;
    if (craftingReagents && typeof craftingReagents.max === "number" && craftingReagents.max > 0) {
      actorUpdate["system.resources.crafting.infusedReagents.value"] = craftingReagents.max;
    }
    await actor.update(actorUpdate, { twInternal: true });

    // STEP 4b: Recover Spellcasting Entry slots (half expended rounded up min 1 at Camp; all at Safe Haven)
    const itemUpdates = [];
    for (const entry of entries) {
      const patch = { _id: entry.id ?? entry._id };
      let touched = false;
      for (let r = 1; r <= 10; r++) {
        const slot = entry.system?.slots?.[`slot${r}`];
        const spent = countExpendedSlot(entry, slot);
        if (spent <= 0) continue;
        const regain = site === "haven" ? spent : Math.max(1, Math.ceil(spent / 2));

        if (isPreparedEntry(entry, slot) && slot.prepared) {
          let left = regain;
          if (Array.isArray(slot.prepared)) {
            patch[`system.slots.slot${r}.prepared`] = slot.prepared.map((p) => {
              if (p?.expended === true && left > 0) {
                left -= 1;
                return { ...p, expended: false };
              }
              return p ? { ...p } : p;
            });
          } else {
            for (const [k, p] of Object.entries(slot.prepared)) {
              if (p?.expended === true && left > 0) {
                patch[`system.slots.slot${r}.prepared.${k}.expended`] = false;
                left -= 1;
              }
            }
          }
          touched = true;
        } else {
          const curVal = toInt(slot.value, 0);
          patch[`system.slots.slot${r}.value`] = Math.min(slot.max, curVal + regain);
          touched = true;
        }
      }
      if (touched) itemUpdates.push(patch);
    }

    // STEP 4c: Restore Staff charges (Camp ADDS half max rounded up; Haven restores full max)
    const allItems = actor.items ?? [];
    for (const item of allItems) {
      const id = item.id ?? item._id;
      if (!id) continue;
      const traits = item.system?.traits?.value ?? [];
      const isStaff = traits.includes?.("staff") && toInt(item.system?.uses?.max, 0) > 0;
      if (isStaff) {
        const maxC = toInt(item.system.uses.max, 0);
        const curC = toInt(item.system.uses.value, 0);
        const nextC = site === "haven" ? maxC : Math.min(maxC, curC + Math.ceil(maxC / 2));
        if (nextC !== curC) {
          itemUpdates.push({ _id: id, "system.uses.value": nextC });
        }
        continue;
      }

      // STEP 4d: Safe Haven-only resets (Wands & 1/day activated items)
      if (site === "haven") {
        const isWand =
          item.system?.category === "wand" ||
          (item.type === "consumable" && traits.includes?.("wand")) ||
          traits.includes?.("wand");
        if (isWand && toInt(item.system?.uses?.max, 0) > 0) {
          const maxU = toInt(item.system.uses.max, 1);
          const curU = toInt(item.system.uses.value, 0);
          if (curU < maxU || item.system?.overcharged) {
            const p = { _id: id, "system.uses.value": maxU };
            if ("overcharged" in (item.system ?? {})) p["system.overcharged"] = false;
            itemUpdates.push(p);
          }
          continue;
        }
        const freq = item.system?.frequency;
        if (freq?.per === "day" && toInt(freq.max, 0) > 0) {
          const maxF = toInt(freq.max, 1);
          const curF = toInt(freq.value, 0);
          if (curF < maxF) {
            itemUpdates.push({ _id: id, "system.frequency.value": maxF });
          }
        }
      }
    }

    if (itemUpdates.length) {
      await actor.updateEmbeddedDocuments?.("Item", itemUpdates, { twInternal: true });
    }

    results.push({
      actorId: actor.id,
      name: actor.name,
      hp: res.newHp,
      ceiling: res.ceiling,
      trauma: res.newTrauma,
      drained: res.newDrained,
      recoveredSlotsByRank: res.recoveredSlotsByRank,
    });
  }

  if (results.length) {
    const { postRestCard } = await import("./chat.mjs");
    await postRestCard({ site, rows: results });
  }
  return results;
}
