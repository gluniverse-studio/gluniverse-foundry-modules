/**
 * Trueworld PF2e v2.0 — PF2e Roll & Spell Damage Wrappers:
 *   1. Scoped Assurance (`game.pf2e.Check.roll`): rewrites Assurance die substitutions
 *      BEFORE dialog selection and accounts for PF2e's retained proficiency bonus so
 *      §2 World Ladder checks total 14/17/20/23 (`value = 12/13/14/15 + prof`) while
 *      creature/hazard/stat-block DCs keep standard PWL 12/14/16/18 (`value = 10 + prof`).
 *   2. Tier-Gated Incapacitation (`game.pf2e.Check.roll`): triggers on Target Tier > Effect Tier,
 *      Authored Apex Target Lv > Effect Lv, OR Target Lv >= Effect Lv + 3.
 *   3. Live 7-Branch Spell Damage (`SpellPF2e#getDamage`): routes Branch 1 UUID overrides
 *      (Heal/Harm/Soothe/Force Barrage/etc.), Branch 2 PC spells, and Branch 3 NPC spells
 *      through `convertLiveSpellDamage` ONCE without double-scaling.
 *   4. Solo Save Degree Recording: captures final post-Incapacitation save degrees for the
 *      Solo Control Guardrail enforced on condition creation & turn processing in `combat.mjs`.
 */

import { warn } from "../../core/const.mjs";
import { MIXED, WRAPPER, registerWrapper } from "../../core/wrapper.mjs";
import { RANKS } from "./constants.mjs";
import { actorLevel, isApex } from "./actors.mjs";
import { hasSoloNoReactions, recordSoloSaveOutcome } from "./combat.mjs";
import {
  assuranceResult,
  convertLiveSpellDamage,
  isWorldLadderCheck,
  tierOfLevel,
  tierOfSpellRank,
  triggersIncapacitation,
} from "./rules.mjs";
import { readDials } from "./settings.mjs";
import { TREAT_RANK_OPTION } from "./pc-automation.mjs";
import { cantripStepsToRemove, removeHeighteningSteps, shiftFlat, treatWoundsRankFromDc } from "./pc-rules.mjs";

const t = (key) => globalThis.game?.i18n?.localize?.(key) ?? key;

const PROF_MOD = Object.freeze({ untrained: -2, trained: 2, expert: 4, master: 6, legendary: 8 });

function toOptionSet(options) {
  if (options instanceof Set) return options;
  if (Array.isArray(options)) return new Set(options);
  return new Set();
}

function readRankSlug(check, context) {
  const opts = toOptionSet(context?.options);
  for (const r of RANKS) {
    if (opts.has(`proficiency:${r}`)) return r;
  }
  const rankNum = Number(context?.actor?.getStatistic?.(check?.slug)?.rank ?? 0);
  return RANKS[rankNum] ?? "untrained";
}

function isNativeIncapacitationAdjustment(adj) {
  const all = adj?.adjustments?.all;
  return !!all && /Incapacitation/i.test(String(all.label ?? ""));
}

/**
 * 1. Scoped Assurance (S5):
 * PF2e adds retained proficiency (`profMod`) to the substituted die value (normally 10).
 * So on §2 World Ladder checks we set `value = targetTotal - profMod` (`12/13/14/15`), yielding
 * exact final totals `14/17/20/23`, and on non-ladder checks we keep `value = 10` (`12/14/16/18`).
 * Rewrites ALL Assurance substitutions in `context.substitutions` (including unselected dialog choices!).
 */
export function applyScopedAssurance(check, context, dials = readDials()) {
  if (!dials.scopedAssurance || !context) return false;
  const opts = toOptionSet(context.options);
  const subs = Array.isArray(context.substitutions) ? context.substitutions : [];
  const assuranceSubs = subs.filter((s) => s?.slug === "assurance");
  if (!assuranceSubs.length && !opts.has("substitute:assurance")) return false;

  const onLadder = isWorldLadderCheck({
    options: opts,
    hasTargetActor: !!context.target?.actor,
    dcSlug: context.dc?.slug ?? null,
  });
  const rank = readRankSlug(check, context);
  const prof = Math.max(0, PROF_MOD[rank] ?? 0);
  const finalTotal = assuranceResult(rank, { onWorldLadder: onLadder });
  // Die value BEFORE PF2e adds retained proficiency bonus
  const dieValue = prof > 0 ? finalTotal - prof : 10;

  for (const sub of assuranceSubs) {
    sub.value = dieValue;
    sub.label = `${t("GLTW.roll.scopedAssurance")} (${finalTotal})`;
  }
  context.twAssurance = { onWorldLadder: onLadder, rank, dieValue, value: finalTotal };
  return true;
}

/** 2. Tier-Gated Incapacitation. */
export function applyTierIncapacitation(check, context, dials = readDials()) {
  if (!dials.tierIncapacitation || !context) return false;
  const opts = toOptionSet(context.options);
  const hasIncap = opts.has("item:trait:incapacitation") || opts.has("incapacitation");
  if (!hasIncap) return false;

  const isSave = context.type === "saving-throw";
  const target = isSave ? context.actor : context.target?.actor;
  if (!target) return false;

  const item = context.item ?? null;
  const isSpell = item?.isOfType?.("spell") ?? item?.type === "spell";
  const spellRank = Number(item?.rank ?? item?.system?.location?.heightenedLevel ?? item?.system?.level?.value);
  const origin = context.origin?.actor ?? item?.actor ?? null;

  const effectLevel = isSpell && Number.isFinite(spellRank) ? 2 * spellRank : actorLevel(origin ?? item);
  const effectTier = isSpell && Number.isFinite(spellRank) ? tierOfSpellRank(spellRank) : tierOfLevel(effectLevel);
  const targetLevel = actorLevel(target);
  const targetIsApex = isApex(target);

  if (Array.isArray(context.dosAdjustments)) {
    context.dosAdjustments = context.dosAdjustments.filter((a) => !isNativeIncapacitationAdjustment(a));
  }

  const verdict = triggersIncapacitation({ effectTier, effectLevel, targetLevel, targetIsApex });
  context.twIncapacitation = { ...verdict, effectTier, effectLevel, targetLevel, targetIsApex };

  if (verdict.triggers) {
    context.dosAdjustments ??= [];
    context.dosAdjustments.push({
      adjustments: {
        all: {
          label: t("GLTW.roll.incapUpgrade"),
          amount: isSave ? 1 : -1,
        },
      },
    });
  }

  return verdict.triggers;
}

/** World Ladder DC normalization for Treat Wounds / Aid / Signal Opening. */
export function applyWorldLadderDCs(_check, context) {
  if (!context?.dc || typeof context.dc.value !== "number" || context.twDcConverted) return false;
  const opts = toOptionSet(context.options);
  // Breath and Blood decides its own Treat Wounds DC (Level Ground's ladder, or
  // this one already) and marks the roll, as Level Ground's own pass reads it.
  if (opts.has("breath-and-blood:medicine")) return false;
  if (opts.has("action:aid") || opts.has("action:signal-opening")) {
    context.dc.value = 14;
    context.twDcConverted = true;
    return true;
  }
  if (opts.has("action:treat-wounds") || opts.has("action:battle-medicine")) {
    const map = { 15: 14, 20: 18, 30: 22, 40: 26 };
    if (context.dc.value in map) {
      context.dc.value = map[context.dc.value];
      context.twDcConverted = true;
      // Tag the rank so the Treat Wounds healing message (which copies these flags) reads it back.
      const tag = `${TREAT_RANK_OPTION}${treatWoundsRankFromDc(context.dc.value)}`;
      if (context.options instanceof Set) context.options.add(tag);
      else if (Array.isArray(context.options)) context.options.push(tag);
      return true;
    }
  }
  return false;
}

/** The single Trueworld Check.roll handler. Guarded so PF2e rolls never break. */
export function checkRollHandler(wrapped, check, context = {}, ...rest) {
  // S6: Enforce Solo degraded-lockout no-reactions rider on live reaction checks/strikes
  if (context?.actor && hasSoloNoReactions(context.actor)) {
    const opts = toOptionSet(context.options);
    const isReaction =
      opts.has("action:reaction") ||
      opts.has("reaction") ||
      context.item?.system?.actionType?.value === "reaction";
    if (isReaction) {
      context.twSoloReactionBlocked = true;
      globalThis.ui?.notifications?.warn?.(`${context.actor.name}: Degraded lockout prevents using reactions.`);
      return null;
    }
  }

  for (const step of [applyScopedAssurance, applyTierIncapacitation, applyWorldLadderDCs]) {
    try {
      step(check, context);
    } catch (error) {
      warn(`trueworld | ${step.name} failed`, error);
    }
  }
  const res = wrapped(check, context, ...rest);
  // Capture final save outcome for Solo Control Guardrail enforcement
  if (context?.type === "saving-throw" && context?.actor?.uuid) {
    Promise.resolve(res)
      .then((roll) => {
        const degree = roll?.options?.degreeOfSuccess ?? roll?.degreeOfSuccess ?? null;
        const map = ["criticalFailure", "failure", "success", "criticalSuccess"];
        const degStr = typeof degree === "number" ? map[degree] ?? null : typeof degree === "string" ? degree : null;
        if (degStr) {
          recordSoloSaveOutcome({
            actorUuid: context.actor.uuid,
            degree: degStr,
            isIncapacitation: !!context.twIncapacitation?.triggers,
          });
        }
      })
      .catch(() => {});
  }
  return res;
}

/* ── Live 7-Branch Spell Damage Wrapper (`SpellPF2e#getDamage`, S10) ─────── */

/** Split PF2e comma-separated pool entries `{a[t1],b[t2]}` respecting nested brackets/parens. */
function splitPoolEntries(inner) {
  const parts = [];
  let depth = 0;
  let cur = "";
  for (const ch of inner) {
    if (ch === "[" || ch === "(" || ch === "{") depth += 1;
    else if (ch === "]" || ch === ")" || ch === "}") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      parts.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

/** Parse a typed PF2e DamageRoll formula (`8d6[fire]` or `{6d6[fire],2d6[persistent,acid]}`) into instances. */
function parseTypedRollFormula(formula) {
  const str = String(formula ?? "").trim();
  if (!str) return [];
  const entries = str.startsWith("{") && str.endsWith("}") ? splitPoolEntries(str.slice(1, -1)) : [str];
  const out = [];
  for (const entry of entries) {
    const m = /^\s*(?:\(([^)]+)\)|([^[\]]+?))\s*(?:\[([^\]]+)\])?\s*$/.exec(entry);
    if (!m) continue;
    const rawExpr = (m[1] ?? m[2] ?? "").trim();
    if (!rawExpr) continue;
    const tags = (m[3] ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const persistent = tags.includes("persistent");
    const healing = tags.includes("healing");
    const damage = tags.includes("damage");
    const type = tags.find((tg) => !["persistent", "splash", "healing", "damage"].includes(tg)) ?? (healing && !damage ? "healing" : "untyped");
    out.push({ formula: rawExpr, type, persistent, healing, damage });
  }
  return out;
}

/**
 * Format a single PF2e 8.7.0 DamageRoll instance preserving `healing` AND dual-purpose `damage,healing`
 * flavor tags per PF2e `DamageInstance` constructor semantics (S10).
 */
export function formatTypedInstance(inst, { isHealing = false, isDualPurpose = false } = {}) {
  const expr = String(inst.formula ?? "").trim();
  if (!expr) return "";
  const wrapped = /[+-]/.test(expr) ? `(${expr})` : expr;
  const tags = [];
  if (inst.persistent) tags.push("persistent");
  if (inst.type && !["untyped", "healing", "damage"].includes(inst.type)) tags.push(inst.type);
  const dual = isDualPurpose || (!!inst.healing && !!inst.damage);
  if (dual) {
    tags.push("damage", "healing");
  } else if (isHealing || inst.healing || inst.type === "healing") {
    tags.push("healing");
  }
  return tags.length ? `${wrapped}[${tags.join(",")}]` : expr;
}

/** Format 1 or more PF2e 8.7.0 DamageRoll instances using comma-separated pool syntax `{a[t1],b[t2]}` for multi-instance (S10). */
export function formatDamagePool(instances, { isHealing = false, isDualPurpose = false } = {}) {
  const parts = instances.map((i) => formatTypedInstance(i, { isHealing, isDualPurpose })).filter(Boolean);
  if (parts.length <= 1) return parts[0] ?? "";
  return `{${parts.join(",")}}`;
}

/**
 * Transform a PF2e 8.7.0 `SpellPF2e#getDamage` result (`result.template.damage.roll`) through
 * the 7-branch converter ONCE without double-scaling, emitting valid PF2e pool syntax &
 * preserving healing-only (`[type,healing]`) and dual-purpose (`[type,damage,healing]`) kinds (S10).
 */
export function transformSpellDamageResult(spell, result, opts = {}) {
  if (!spell || !result || result._twConverted || result.template?.damage?.roll?._twConverted) return result;
  const actor = spell.actor ?? opts.actor ?? null;
  const actorType = actor?.type ?? "character";
  const slug = spell.slug ?? spell.system?.slug ?? "";
  const rank = Number(opts.castRank ?? result.context?.castRank ?? spell.rank ?? spell.system?.level?.value ?? 1);

  const templateDamage = result.template?.damage ?? null;
  const origRoll = templateDamage?.roll ?? null;
  const rollFormulaStr = String(origRoll?.formula ?? "");
  const hasHealingKind =
    !!origRoll?.kinds?.has?.("healing") ||
    !!result.kinds?.has?.("healing") ||
    /\bhealing\b/i.test(rollFormulaStr) ||
    opts.mode === "healing";
  const hasDamageKind =
    !!origRoll?.kinds?.has?.("damage") ||
    !!result.kinds?.has?.("damage") ||
    (/\bdamage\b/i.test(rollFormulaStr) && hasHealingKind) ||
    (!hasHealingKind && opts.mode !== "healing");
  const isDualPurpose = hasHealingKind && hasDamageKind;
  const isHealingOnly = hasHealingKind && !hasDamageKind;

  // Dual-purpose Heal/Harm (1A/3A) uses 1d8+(R-1)d6 (no +8/rank 2A flat bonus); healing-only 2A uses 1d8+6+(R-1)(1d6+2)
  const parsedActions = Number(opts.actions ?? spell.system?.time?.value);
  const actions = Number.isFinite(parsedActions) && parsedActions > 0 ? parsedActions : isDualPurpose ? 3 : 2;
  const mode = isHealingOnly ? "healing" : "damage";

  let rawInstances = [];
  if (Array.isArray(origRoll?.instances) && origRoll.instances.length) {
    rawInstances = origRoll.instances.map((i) => ({
      formula: String(i.formula ?? i.head?.formula ?? "").replace(/\[[^\]]*\]/g, "").trim(),
      type: i.type ?? (isHealingOnly ? "healing" : "untyped"),
      persistent: !!i.persistent,
      healing: hasHealingKind || i.type === "healing",
      damage: hasDamageKind,
    }));
  } else if (rollFormulaStr.trim()) {
    rawInstances = parseTypedRollFormula(rollFormulaStr);
  } else if (Array.isArray(result.instances) && result.instances.length) {
    rawInstances = result.instances.map((i) => ({
      formula: String(i.formula ?? ""),
      type: i.type ?? (isHealingOnly ? "healing" : "untyped"),
      persistent: !!i.persistent,
      healing: hasHealingKind || i.type === "healing",
      damage: hasDamageKind,
    }));
  } else {
    rawInstances = Object.values(spell.system?.damage ?? {})
      .filter((d) => d?.formula)
      .map((d) => ({
        formula: String(d.formula),
        type: d.type ?? (isHealingOnly ? "healing" : "untyped"),
        persistent: d.category === "persistent",
        healing: hasHealingKind,
        damage: hasDamageKind,
      }));
  }

  // §7.1 self-only spell riders (Unleash Psyche, Sorcerous Potency) are final Trueworld values:
  // they are lifted out before Branch 2 scaling and added back after, never scaled twice.
  const pcPath = readDials().pcRules && actorType === "character";
  const riderTotal = pcPath ? selfSpellRiderTotal(result) : 0;
  if (riderTotal && rawInstances[0]) {
    rawInstances[0] = { ...rawInstances[0], formula: shiftFlat(rawInstances[0].formula, -riderTotal) };
  }

  const conv =
    pcPath && isUnampedCantrip(spell)
      ? { branch: "cantrip", instances: unampedCantripInstances(spell, rawInstances, rank) }
      : convertLiveSpellDamage({
          slug,
          rank,
          actions,
          mode,
          actorType,
          actorLevel: actor ? actorLevel(actor) : 2 * rank,
          instances: rawInstances,
        });

  if (riderTotal) {
    if (Array.isArray(conv.instances) && conv.instances.length) {
      conv.instances = conv.instances.map((ci, idx) => (idx === 0 ? { ...ci, formula: shiftFlat(ci.formula, riderTotal) } : ci));
    } else if (conv.formula) {
      conv.formula = shiftFlat(conv.formula, riderTotal);
    }
  }

  let convertedInstances = null;
  let convertedFormula = null;

  if (conv.branch === 1 && conv.formula) {
    const primaryType = rawInstances[0]?.type ?? (isHealingOnly ? "healing" : "untyped");
    convertedInstances = [{ formula: conv.formula, type: primaryType, persistent: false, healing: hasHealingKind, damage: hasDamageKind }];
    convertedFormula = formatDamagePool(convertedInstances, { isHealing: isHealingOnly, isDualPurpose });
  } else if (Array.isArray(conv.instances) && conv.instances.length) {
    convertedInstances = conv.instances.map((ci, idx) => ({
      ...ci,
      healing: rawInstances[idx]?.healing ?? hasHealingKind,
      damage: rawInstances[idx]?.damage ?? hasDamageKind,
    }));
    convertedFormula = formatDamagePool(convertedInstances, { isHealing: isHealingOnly, isDualPurpose });
  } else if (conv.formula) {
    convertedFormula =
      isDualPurpose || isHealingOnly
        ? formatTypedInstance({ formula: conv.formula, type: "untyped" }, { isHealing: isHealingOnly, isDualPurpose })
        : conv.formula;
  }

  // Update PF2e 8.7.0 `result.template.damage.roll` directly so PF2e rolls the converted DamageRoll!
  if (templateDamage && origRoll && convertedFormula) {
    const RollCls = origRoll.constructor;
    if (typeof RollCls === "function" && RollCls !== Object) {
      const rebuilt = new RollCls(convertedFormula, origRoll.data, origRoll.options);
      rebuilt._twConverted = true;
      templateDamage.roll = rebuilt;
    } else {
      origRoll.formula = convertedFormula;
      if (convertedInstances && Array.isArray(origRoll.instances)) {
        origRoll.instances = convertedInstances.map((ci, idx) => ({ ...(origRoll.instances[idx] ?? {}), ...ci }));
      }
      origRoll._twConverted = true;
    }
    if (Array.isArray(templateDamage.breakdown)) {
      templateDamage.breakdown = [convertedFormula];
    }
  }

  // Also keep top-level formula/instances synchronized for callers inspecting them
  if (convertedFormula) result.formula = convertedFormula;
  if (convertedInstances) {
    result.instances = Array.isArray(result.instances) && result.instances.length === convertedInstances.length
      ? convertedInstances.map((ci, idx) => ({ ...result.instances[idx], ...ci }))
      : convertedInstances;
  }

  result._twConverted = true;
  result._twBranch = conv.branch;
  return result;
}

const SELF_RIDER_RE = /unleash-psyche|sorcerous-potency/;

/** Sum of the enabled self-only spell-rider status bonuses PF2e folded into a spell's damage. */
export function selfSpellRiderTotal(result) {
  const mods = result?.template?.modifiers ?? [];
  let total = 0;
  for (const m of mods) {
    if (!m || m.enabled === false || m.ignored) continue;
    const hay = `${m.slug ?? ""} ${m.rule?.item?.slug ?? ""}`;
    if (SELF_RIDER_RE.test(hay)) total += Math.trunc(Number(m.modifier) || 0);
  }
  return total;
}

/** Unamped cantrips keep their base dice and heighten one step at Ranks 3, 5, 7, 9 only. */
export function isUnampedCantrip(spell) {
  const traits = spell?.system?.traits?.value ?? [];
  const tags = spell?.system?.traits?.otherTags ?? [];
  const cantrip = spell?.isCantrip ?? traits.includes("cantrip");
  return !!cantrip && !traits.includes("focus") && !tags.includes("amped");
}

export function unampedCantripInstances(spell, rawInstances, castRank) {
  const h = spell?.system?.heightening;
  if (h?.type !== "interval" || !h.damage) return rawInstances.map((i) => ({ ...i }));
  const steps = cantripStepsToRemove(castRank, { baseRank: Number(spell.baseRank ?? spell.system?.level?.value ?? 1), interval: h.interval });
  const entries = Object.entries(spell.system?.damage ?? {});
  return rawInstances.map((inst, idx) => {
    const entry = entries.find(([, d]) => d?.type === inst.type) ?? entries[idx] ?? null;
    const increment = entry ? h.damage[entry[0]] : null;
    return { ...inst, formula: increment ? removeHeighteningSteps(inst.formula, increment, steps) : inst.formula };
  });
}

async function spellGetDamageWrapper(wrapped, opts = {}) {
  const result = await wrapped(opts);
  try {
    return transformSpellDamageResult(this, result, opts);
  } catch (error) {
    warn("trueworld | SpellPF2e#getDamage scaling fell back to PF2e", error);
    return result;
  }
}

export function registerCheckWrapper() {
  let ok = false;
  if (game.pf2e?.Check?.roll) {
    try {
      registerWrapper("game.pf2e.Check.roll", checkRollHandler, WRAPPER);
      ok = true;
    } catch (error) {
      warn("trueworld | could not wrap game.pf2e.Check.roll", error);
    }
  } else {
    warn("trueworld | game.pf2e.Check.roll unavailable; Scoped Assurance & Incapacitation inactive.");
  }

  if (globalThis.CONFIG?.PF2E?.Item?.documentClasses?.spell?.prototype?.getDamage) {
    try {
      registerWrapper("CONFIG.PF2E.Item.documentClasses.spell.prototype.getDamage", spellGetDamageWrapper, MIXED);
    } catch (error) {
      warn("trueworld | could not wrap SpellPF2e#getDamage", error);
    }
  }
  return ok;
}
