/**
 * Trueworld PF2e v2.0 — Combat Lifecycle:
 *   - Solo Control Guardrail fixed at Initiative / Combat Start (excludes Troops;
 *     enforced live on action-denying condition creation & turn processing using
 *     the actual final post-Incapacitation save degree, with carryover Stunned).
 *   - Authored Apex Start-of-Next-Turn Signature telegraph queue, turn-start reminder,
 *     and auto-cancellation on Dead / Dying / Unconscious / Paralyzed / Linked Part Broken.
 *   - Combat Tracker Threat & Apex strip.
 */

import { SUITE_ID, warn } from "../../core/const.mjs";
import { emitSocket } from "../../core/socket.mjs";
import {
  ACTION_DENYING_CONDITIONS,
  FEATURE_ID,
  FLAGS,
  SOCKET_ACTIONS,
  SIGNATURE_TEMPLATES,
  TOTAL_LOCKOUT_CONDITIONS,
  flagPath,
  readFlag,
} from "./constants.mjs";
import { actorLevel, isApex, isTroopActor, readApex } from "./actors.mjs";
import { buildSignatureBudget, parseDiceFormula, rateEncounter, resolveSoloActionLoss, rhu } from "./rules.mjs";
import { readDials } from "./settings.mjs";
import { trackerStripHTML } from "./view.mjs";
import { authorityGM, isAuthority, seesTruth } from "../../core/gm-authority.mjs";

const OFF_GUARD_CONDITION_UUID = "Compendium.pf2e.conditionitems.Item.AJh5ex99aV6VTggg";
const SLOWED_CONDITION_UUID = "Compendium.pf2e.conditionitems.Item.xYTAsEpcJE1Ccni3";

/** Actors currently receiving Trueworld's own Solo guardrail/carryover condition writes (prevents self-interception, S6). */
const SUPPRESS_SOLO_GUARDRAIL = new Set();

/** True when a PF2e Effect item has expired (even when PF2e auto-removal is disabled, S6). */
export function isEffectExpired(effect) {
  return !!(effect?.isExpired || effect?.system?.expired || effect?.remainingDuration?.expired);
}

/** True when a Solo actor currently has an ACTIVE (non-expired) degraded lockout effect banning reactions (S6). */
export function hasSoloNoReactions(actor) {
  if (!actor) return false;
  const items = actor.itemTypes?.effect ?? (actor.items ?? []).filter((i) => i?.type === "effect");
  const lockouts = items.filter((i) => !!i?.flags?.[SUITE_ID]?.tw?.degradedLockout);
  if (lockouts.length) {
    return lockouts.some((i) => !!i.flags[SUITE_ID].tw.degradedLockout.noReactions && !isEffectExpired(i));
  }
  const opts = actor.getRollOptions?.();
  return opts instanceof Set
    ? opts.has("trueworld:solo-no-reactions")
    : Array.isArray(opts) && opts.includes("trueworld:solo-no-reactions");
}

/** Remove expired Trueworld degraded-lockout effects & any lingering granted conditions when PF2e auto-removal is off (S6). */
export async function pruneExpiredSoloLockouts(actor) {
  if (!actor) return 0;
  const effects = actor.itemTypes?.effect ?? (actor.items ?? []).filter((i) => i?.type === "effect");
  const expired = effects.filter((i) => !!i?.flags?.[SUITE_ID]?.tw?.degradedLockout && isEffectExpired(i));
  if (!expired.length) return 0;

  const expiredIds = new Set(expired.map((i) => i.id ?? i._id).filter(Boolean));
  const toDelete = [...expiredIds];
  // Also collect any embedded conditions granted by those expired effects in case auto-cascade didn't run
  for (const item of actor.items ?? []) {
    const id = item?.id ?? item?._id;
    const granter = item?.flags?.pf2e?.grantedBy?.id;
    if (id && granter && expiredIds.has(granter) && !expiredIds.has(id)) {
      toDelete.push(id);
    }
  }
  if (toDelete.length && actor.deleteEmbeddedDocuments) {
    await actor.deleteEmbeddedDocuments("Item", toDelete, { twInternal: true });
  } else {
    for (const eff of expired) await eff.delete?.({ twInternal: true });
  }
  return expired.length;
}

const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
// The designated GM among those who see the truth (never the stream login while another GM is on).
const isActiveGM = () => isAuthority();

const isHostile = (c) => {
  const disp = c?.token?.disposition ?? c?.actor?.prototypeToken?.disposition ?? -1;
  return !c?.actor?.hasPlayerOwner && disp < 0;
};

/** Short-lived map of actual final save degrees per actor UUID for Solo Control Guardrail enforcement. */
const RECENT_SOLO_SAVES = new Map();

export const SAVE_DEGREES = Object.freeze(["criticalFailure", "failure", "success", "criticalSuccess"]);

export function recordSoloSaveOutcome({ actorUuid, degree, isIncapacitation = false }) {
  if (!actorUuid || !SAVE_DEGREES.includes(degree)) return;
  RECENT_SOLO_SAVES.set(actorUuid, { degree, isIncapacitation: !!isIncapacitation, at: Date.now() });
}

/**
 * Record a save where it was rolled AND carry it to the authority. The Solo
 * guardrail runs on the authority alone, so a save a co-GM rolled for the boss
 * would otherwise be invisible there and an Incapacitation critical failure
 * would be capped as an ordinary failure.
 */
export function shareSoloSaveOutcome({ actorUuid, degree, isIncapacitation = false }) {
  if (!actorUuid || !SAVE_DEGREES.includes(degree)) return false;
  recordSoloSaveOutcome({ actorUuid, degree, isIncapacitation });
  if (isActiveGM()) return true;
  // Only the locked Solo's saves matter to the guardrail; nothing else is sent.
  if (readCombatSolo(game.combat)?.actorUuid !== actorUuid) return true;
  const gm = authorityGM();
  if (!gm?.id || gm.id === game.user?.id) return true;
  try {
    emitSocket(
      FEATURE_ID,
      { action: SOCKET_ACTIONS.soloSaveOutcome, actorUuid, degree, isIncapacitation: !!isIncapacitation },
      { recipients: [gm.id] },
    );
  } catch (error) {
    warn("trueworld | could not share save outcome with the GM", error);
  }
  return true;
}

/* ── Fixed-at-Initiative Solo Status & Shared 1-Action/Round Guardrail (S6) */

export function readCombatSolo(combat = game.combat) {
  return readFlag(combat?.flags, FLAGS.solo) ?? null;
}

export function isCombatSolo(actor, combat = game.combat) {
  if (!actor || !combat?.started) return false;
  const solo = readCombatSolo(combat);
  return !!solo?.actorUuid && solo.actorUuid === actor.uuid;
}

const SOLO_LOCKING = new Set();

/**
 * Lock Solo status once at combat start: exactly 1 hostile non-Troop creature.
 * Runs on the authority only and is idempotent (a flag already set, or a lock
 * already in flight on this client, is left alone).
 */
export async function onCombatStart(combat) {
  if (!isActiveGM() || !combat) return;
  if (readCombatSolo(combat)) return;
  const key = combat.id ?? combat;
  if (SOLO_LOCKING.has(key)) return;
  SOLO_LOCKING.add(key);
  try {
    await lockSolo(combat);
  } finally {
    SOLO_LOCKING.delete(key);
  }
}

/**
 * `updateCombat` on every client: the round going to 1 is the combat starting,
 * whoever pressed Begin (a co-GM, Combat Intro's finish on another client).
 * `combatStart` fires only on the client that called `startCombat()`, and
 * before the round is written, so it cannot be the trigger.
 */
export function onUpdateCombatSolo(combat, changes) {
  if (!changes || !("round" in changes) || Number(changes.round) !== 1) return null;
  if (!isActiveGM()) return null;
  return onCombatStart(combat).catch((error) => warn("trueworld | Solo lock at combat start failed", error));
}

async function lockSolo(combat) {
  const hostiles = (combat.combatants?.contents ?? []).filter((c) => c.actor && !c.defeated && isHostile(c));
  const soloActor =
    hostiles.length === 1 && !isTroopActor(hostiles[0].actor) ? hostiles[0].actor : null;

  await combat.update({
    [flagPath(FLAGS.solo)]: {
      lockedAtStart: true,
      actorUuid: soloActor?.uuid ?? null,
      combatantId: soloActor ? hostiles[0].id : null,
      name: soloActor?.name ?? null,
      roundLost: { round: combat.round ?? 1, lost: 0 },
      carryoverStunned: 0,
      degradedLockouts: [],
    },
  });
}

/**
 * Build a timed PF2e Effect preserving original lockout duration + Off-Guard + Slowed 1 (via GrantItem
 * so Slowed expires with the source effect!) + reaction restriction (S6).
 */
export function buildDegradedLockoutEffect(slug, sourceItem = null, { slowedValue = 1 } = {}) {
  const srcDur = sourceItem?.system?.duration;
  const duration =
    srcDur && typeof srcDur === "object" && srcDur.unit
      ? {
          value: Number.isFinite(Number(srcDur.value)) ? Number(srcDur.value) : 1,
          unit: String(srcDur.unit),
          expiry: srcDur.expiry ?? "turn-end",
          sustained: !!srcDur.sustained,
        }
      : { value: 1, unit: "rounds", expiry: "turn-end", sustained: false };

  const blocksReactions = ["paralyzed", "petrified", "unconscious"].includes(slug);
  const rules = [
    { key: "GrantItem", uuid: OFF_GUARD_CONDITION_UUID, onDeleteActions: { grantee: "restrict" } },
  ];
  if (slowedValue > 0) {
    rules.push({
      key: "GrantItem",
      uuid: SLOWED_CONDITION_UUID,
      onDeleteActions: { grantee: "restrict" },
      alterations: [{ mode: "override", property: "badge-value", value: slowedValue }],
    });
  }
  if (blocksReactions) {
    rules.push({ key: "RollOption", option: "trueworld:solo-no-reactions", predicate: [{ not: "self:effect:expired" }] });
    rules.push({
      key: "Note",
      selector: "all",
      predicate: [{ not: "self:effect:expired" }],
      title: "Solo Cap: No Reactions",
      text: `Degraded ${slug} prevents using reactions until this effect expires.`,
    });
  }
  const desc = blocksReactions
    ? `<p>Degraded ${slug} (Solo 1-action/round guardrail): loses at most 1 action/round, remains Off-Guard, and cannot use reactions for the original duration.</p>`
    : `<p>Degraded ${slug} (Solo 1-action/round guardrail): 1 action lost/controlled per round; boss retains 2 actions under GM control and remains Off-Guard for the original duration.</p>`;

  return {
    name: `Degraded ${slug.charAt(0).toUpperCase()}${slug.slice(1)} (Solo Cap)`,
    type: "effect",
    img: sourceItem?.img ?? "icons/svg/paralysis.svg",
    system: {
      description: { value: desc },
      duration,
      tokenIcon: { show: true },
      rules,
    },
    flags: {
      [SUITE_ID]: {
        tw: {
          degradedLockout: {
            sourceSlug: slug,
            slowedValue,
            noReactions: blocksReactions,
            duration,
          },
        },
      },
    },
  };
}

/**
 * Enforce the Solo 1-action/round control guardrail when an action-denying condition
 * (stunned, slowed, paralyzed, petrified, confused, controlled, non-damage unconscious)
 * is created OR increased via `updateItem` on a locked Combat Solo (S6).
 */
export async function enforceSoloConditionGuardrail(item, combat = game.combat, { isUpdate = false, prevValue = null } = {}) {
  if (!readDials().tierIncapacitation || !combat?.started) return null;
  const actor = item?.parent;
  if (!actor || !isCombatSolo(actor, combat)) return null;
  if (SUPPRESS_SOLO_GUARDRAIL.has(actor.uuid)) return null;
  if (item.type !== "condition") return null;

  const slug = String(item.slug ?? item.system?.slug ?? "").toLowerCase();
  if (!ACTION_DENYING_CONDITIONS.includes(slug)) return null;
  // Damage knockout unconscious at 0 HP is NOT a control lockout
  if (slug === "unconscious" && Number(actor.system?.attributes?.hp?.value ?? 1) <= 0) return null;

  const recent = RECENT_SOLO_SAVES.get(actor.uuid);
  const freshSave = recent && Date.now() - recent.at < 10000 ? recent : null;
  const rawVal = TOTAL_LOCKOUT_CONDITIONS.includes(slug) ? 3 : Math.max(1, Number(item.value ?? item.system?.value?.value ?? 1));

  const decision = resolveSoloActionLoss({
    condition: slug,
    rawLostActions: rawVal,
    finalSaveDegree: freshSave?.degree ?? "failure",
    isIncapacitation: !!freshSave?.isIncapacitation,
  });

  if (decision.bypassedCap) return { ...decision, enforced: false };

  const solo = readCombatSolo(combat);
  const curRound = combat.round ?? 1;
  const alreadyLost = solo.roundLost?.round === curRound ? Number(solo.roundLost.lost ?? 0) : 0;
  // If an existing condition already contributed 1 lost action this round and was bumped via updateItem,
  // clamp back to 1 instead of deleting it to 0.
  const existingShare = isUpdate ? Math.min(1, alreadyLost, Math.max(0, Number(prevValue ?? 1))) : 0;
  const allowedTotalForItem = Math.max(0, 1 - (alreadyLost - existingShare));
  const appliedLoss = Math.min(decision.actionsLost, allowedTotalForItem);
  const incrementalLoss = Math.max(0, appliedLoss - existingShare);
  const excessRaw = isUpdate
    ? Math.max(0, rawVal - Math.max(appliedLoss, Number(prevValue ?? 1)))
    : Math.max(0, rawVal - appliedLoss);
  const nextCarry = Number(solo.carryoverStunned ?? 0) + (slug === "stunned" ? excessRaw : 0);

  let degradedEffect = null;

  if (slug === "stunned" || slug === "slowed") {
    if (appliedLoss === 0) {
      await item.delete?.({ twInternal: true });
    } else if (rawVal > appliedLoss) {
      SUPPRESS_SOLO_GUARDRAIL.add(actor.uuid);
      try {
        if (globalThis.game?.pf2e?.ConditionManager?.updateConditionValue) {
          await globalThis.game.pf2e.ConditionManager.updateConditionValue(item.id, actor, appliedLoss);
        } else {
          await item.update?.({ "system.value.value": appliedLoss }, { twInternal: true });
        }
      } finally {
        SUPPRESS_SOLO_GUARDRAIL.delete(actor.uuid);
      }
    }
  } else if (decision.degradedLockout) {
    // Degrade total-lockout condition to a single timed Effect granting BOTH Slowed (appliedLoss) and Off-Guard
    // for the original duration so Slowed never outlives its source effect (S6).
    degradedEffect = buildDegradedLockoutEffect(slug, item, { slowedValue: appliedLoss });
    await item.delete?.({ twInternal: true });
    SUPPRESS_SOLO_GUARDRAIL.add(actor.uuid);
    try {
      await actor.createEmbeddedDocuments?.("Item", [degradedEffect], { twInternal: true });
    } finally {
      SUPPRESS_SOLO_GUARDRAIL.delete(actor.uuid);
    }
  }

  const nextDegraded = decision.degradedLockout
    ? [...new Set([...(solo.degradedLockouts ?? []), slug])]
    : solo.degradedLockouts ?? [];

  await combat.update({
    [flagPath(FLAGS.solo)]: {
      ...solo,
      roundLost: { round: curRound, lost: Math.min(1, alreadyLost + incrementalLoss) },
      carryoverStunned: nextCarry,
      degradedLockouts: nextDegraded,
    },
  });

  const { postSoloCapCard } = await import("./chat.mjs");
  await postSoloCapCard({ name: actor.name, condition: slug });
  return { ...decision, enforced: true, appliedLoss, nextCarry, degradedEffect };
}

export async function onCreateItemSolo(item, options) {
  if (!isActiveGM() || options?.twInternal) return;
  try {
    await enforceSoloConditionGuardrail(item);
  } catch (error) {
    warn("trueworld | Solo control guardrail enforcement failed", error);
  }
}

export async function onUpdateItemSolo(item, changes, options) {
  if (!isActiveGM() || options?.twInternal) return;
  if (changes?.system?.value?.value === undefined) return;
  const actor = item?.parent;
  if (!actor || SUPPRESS_SOLO_GUARDRAIL.has(actor.uuid)) return;
  const nextVal = Number(changes.system.value.value);
  if (!Number.isFinite(nextVal) || nextVal <= 1) return;
  try {
    await enforceSoloConditionGuardrail(item, game.combat, { isUpdate: true, prevValue: 1 });
  } catch (error) {
    warn("trueworld | Solo control guardrail update enforcement failed", error);
  }
}

/* ── Authored Apex Start-of-Next-Turn Signature Telegraph Queue ──────────── */

function signatureCancelReason(actor, queued) {
  if (!actor || !queued) return null;
  const hp = Number(actor.system?.attributes?.hp?.value ?? 1);
  if (hp <= 0) return "Dead / Dying";
  for (const cond of ["dead", "dying", "unconscious", "paralyzed"]) {
    if (actor.hasCondition?.(cond)) return cond;
  }
  if (queued.linkedPartUid && !queued.partWasAlreadyBrokenAtQueue) {
    const part = readApex(actor).parts.find((p) => p.uid === queued.linkedPartUid);
    if (part?.broken) return "Linked Breakable Part Broken";
  }
  return null;
}

/** Scale a Signature formula's dice count by a factor (e.g., 0.75 for broken Weapon-Breath: rhu, min 1). */
function reduceFormulaDice(formula, factor) {
  if (!formula || !(factor > 0) || factor >= 1) return formula;
  const parsed = parseDiceFormula(formula);
  if (!parsed.dice.length) return formula;
  const parts = parsed.dice.map((d) => `${Math.max(1, rhu(d.count * factor))}d${d.face}`);
  if (parsed.flat > 0) parts.push(`${parsed.flat}`);
  else if (parsed.flat < 0) parts.push(`${parsed.flat}`);
  return parts.join("+").replace(/\+-/g, "-");
}

export async function telegraphSignature(actor, templateId = "breath", { linkedPartUid = null } = {}) {
  if (!game.user?.isGM || !actor || !isApex(actor)) return null;
  const tplId = SIGNATURE_TEMPLATES[templateId] ? templateId : "breath";
  const cur = readApex(actor);
  const curRound = game.combat?.round ?? 0;

  // Enforce Weapon-Breath lasting effect: linked Signature cannot be telegraphed next round,
  // and on later rounds its damage dice drop by 25% (rhu, min 1) (S15).
  const brokenWeaponBreath = cur.parts.find(
    (p) =>
      p.broken &&
      p.id === "weaponBreath" &&
      (linkedPartUid ? p.uid === linkedPartUid : tplId === "breath" || tplId === "cleave"),
  );
  if (brokenWeaponBreath && brokenWeaponBreath.signatureLockoutUntilRound != null && curRound <= brokenWeaponBreath.signatureLockoutUntilRound) {
    ui.notifications?.warn(`${actor.name}: Broken Weapon-Breath blocks telegraphing Signature until round ${brokenWeaponBreath.signatureLockoutUntilRound + 1}.`);
    return null;
  }

  const budget = buildSignatureBudget(actorLevel(actor), tplId);
  const formula =
    brokenWeaponBreath && budget.formula
      ? reduceFormulaDice(budget.formula, brokenWeaponBreath.signatureDiceMultiplier ?? 0.75)
      : budget.formula;

  const queued = {
    templateId: tplId,
    area: budget.area,
    formula,
    save: budget.save,
    linkedPartUid,
    queuedAtRound: curRound,
    reducedByBrokenPart: !!brokenWeaponBreath,
    partWasAlreadyBrokenAtQueue: !!brokenWeaponBreath,
  };
  await actor.update({ [flagPath(FLAGS.apex)]: { ...cur, queuedSignature: queued } }, { twInternal: true });

  const { postTelegraphCard } = await import("./chat.mjs");
  await postTelegraphCard({
    boss: actor.name,
    bossUuid: actor.uuid,
    templateId: tplId,
    area: budget.area,
    formula,
  });
  redrawSoon(actor);
  return queued;
}

export async function cancelSignature(actor, reason = "GM Cancelled") {
  if (!game.user?.isGM || !actor) return false;
  const cur = readApex(actor);
  if (!cur.queuedSignature) return false;
  const sig = cur.queuedSignature;
  await actor.update({ [flagPath(FLAGS.apex)]: { ...cur, queuedSignature: null } }, { twInternal: true });
  const { postTelegraphCancelCard } = await import("./chat.mjs");
  await postTelegraphCancelCard({ boss: actor.name, templateId: sig.templateId, reason });
  redrawSoon(actor);
  return true;
}

export async function onCombatTurnChange(combat, prior, current) {
  if (!isActiveGM() || !combat?.started) return;
  const forward =
    (current?.round ?? 0) > (prior?.round ?? 0) ||
    ((current?.round ?? 0) === (prior?.round ?? 0) && (current?.turn ?? 0) > (prior?.turn ?? 0));
  if (!forward) return;

  const activeCombatant = current?.combatantId ? combat.combatants.get(current.combatantId) : null;
  const priorCombatant = prior?.combatantId ? combat.combatants.get(prior.combatantId) : null;
  const actor = activeCombatant?.actor;

  // Prune any expired Trueworld degraded-lockout effects on outgoing & incoming combatants (handles PF2e auto-removal OFF, S6)
  if (priorCombatant?.actor) await pruneExpiredSoloLockouts(priorCombatant.actor);
  if (actor) await pruneExpiredSoloLockouts(actor);
  if (!actor) return;

  // Reset Solo 1-action/round budget and apply 1 carryover Stunned ONLY if no Slowed/Stunned already consumes this round's 1-action cap (S6)
  if (isCombatSolo(actor, combat)) {
    const solo = readCombatSolo(combat);
    const curRound = current?.round ?? combat.round ?? 1;
    const carry = Math.max(0, Number(solo.carryoverStunned ?? 0));
    const activeSlowed = Number(actor.getCondition?.("slowed")?.value ?? actor.getCondition?.("slowed")?.system?.value?.value ?? 0);
    const activeStunned = Number(actor.getCondition?.("stunned")?.value ?? actor.getCondition?.("stunned")?.system?.value?.value ?? 0);
    const alreadyActive = Math.min(1, Math.max(activeSlowed, activeStunned));
    const applyCarry = carry > 0 && alreadyActive === 0 ? 1 : 0;
    await combat.update({
      [flagPath(FLAGS.solo)]: {
        ...solo,
        roundLost: { round: curRound, lost: Math.min(1, alreadyActive + applyCarry) },
        carryoverStunned: Math.max(0, carry - applyCarry),
      },
    });
    if (applyCarry > 0) {
      // Suppress guardrail re-interception so carryover Stunned 1 is NOT deleted & re-banked (S6).
      SUPPRESS_SOLO_GUARDRAIL.add(actor.uuid);
      try {
        await actor.increaseCondition?.("stunned", { value: 1 });
      } finally {
        SUPPRESS_SOLO_GUARDRAIL.delete(actor.uuid);
      }
    }
  }

  if (!isApex(actor)) return;

  const cur = readApex(actor);
  const queued = cur.queuedSignature;
  if (!queued) return;

  try {
    const cancelWhy = signatureCancelReason(actor, queued);
    await actor.update({ [flagPath(FLAGS.apex)]: { ...cur, queuedSignature: null } }, { twInternal: true });
    if (cancelWhy) {
      const { postTelegraphCancelCard } = await import("./chat.mjs");
      await postTelegraphCancelCard({ boss: actor.name, templateId: queued.templateId, reason: cancelWhy });
    } else {
      const { postTelegraphResolveCard } = await import("./chat.mjs");
      await postTelegraphResolveCard({
        boss: actor.name,
        templateId: queued.templateId,
        area: queued.area,
        formula: queued.formula,
      });
    }
  } catch (error) {
    warn("trueworld | Apex turn-start signature resolution failed", error);
  }
}

/* ── Combat Tracker Threat & Apex Strip ──────────────────────────────────── */

export function combatThreatModel(combat, { user = globalThis.game?.user } = {}) {
  if (!combat) return null;
  // A hidden combatant is counted only for a GM who sees the truth.
  const countHidden = seesTruth(user);
  const pcs = [];
  const enemies = [];
  const apexNames = [];
  let hasQueuedSignature = false;

  for (const c of combat.combatants?.contents ?? []) {
    const actor = c.actor;
    if (!actor || c.defeated) continue;
    if (c.hidden && !countHidden) continue;
    const lv = actorLevel(actor);
    if (actor.hasPlayerOwner && actor.type === "character") {
      pcs.push({ id: actor.id, name: actor.name, level: lv });
    } else if (isHostile(c)) {
      const apex = isApex(actor);
      const troop = isTroopActor(actor);
      if (apex) {
        apexNames.push(actor.name);
        if (readApex(actor).queuedSignature) hasQueuedSignature = true;
      }
      enemies.push({
        id: actor.id,
        name: actor.name,
        level: lv,
        count: 1,
        apex,
        isTroop: troop,
        adjustment: String(actor.system?.attributes?.adjustment ?? "none").toLowerCase(),
        kind: actor.type === "hazard" && !actor.system?.details?.isComplex ? "simpleHazard" : "creature",
      });
    }
  }

  if (!pcs.length && !enemies.length) return null;
  const rated = rateEncounter({ pcs, enemies });
  const solo = readCombatSolo(combat);
  return {
    ...rated,
    soloActive: !!solo?.actorUuid,
    apexCount: apexNames.length,
    hasQueuedSignature,
  };
}

export function onRenderCombatTracker(app, html, { open } = {}) {
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root?.querySelector) return;
  root.querySelector(".gltw-strip")?.remove();
  // The strip names hidden foes and the encounter rating: a GM's, never the broadcast's.
  if (!seesTruth()) return;

  const combat = app?.viewed ?? game.combats?.viewed ?? null;
  const model = combatThreatModel(combat);
  if (!model) return;

  const holder = document.createElement("div");
  holder.innerHTML = trackerStripHTML(model, { t });
  const strip = holder.firstElementChild;
  if (!strip) return;

  strip.addEventListener("click", (event) => {
    if (!event.target.closest?.("[data-tw-action='openEncounter']")) return;
    event.preventDefault();
    open?.("encounter");
  });

  root.querySelector("section.metrics")?.setAttribute("hidden", "");
  const list = root.querySelector("ol.combat-tracker, ol.directory-list, .combat-tracker");
  if (list?.parentElement) list.parentElement.insertBefore(strip, list);
  else root.prepend(strip);
}

let _redrawTimer = null;
export function redrawSoon(actor = null) {
  if (!seesTruth()) return;
  const combat = game.combats?.viewed;
  if (!combat) return;
  if (actor && !combat.combatants.some((c) => c.actor === actor || c.actorId === actor.id)) return;
  if (_redrawTimer) return;
  _redrawTimer = setTimeout(() => {
    _redrawTimer = null;
    try {
      ui.combat?.render?.();
    } catch {
      /* no tracker */
    }
  }, 0);
}
