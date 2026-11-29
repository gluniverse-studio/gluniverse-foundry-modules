/**
 * Trueworld PF2e v2.0 — PF2e 8.7.0 / Foundry 14.370 `applyDamage` pipeline:
 *   - Guardian Interception non-double-dip routing BEFORE target mitigation (with Guardian's own token & rollOptions)
 *   - Pre-Transform Medium Armor Crit Buffer preserving evaluated typed DamageRoll instances
 *     via JSON/fromData (never unevaluated Roll.clone()), supporting multi-type & crit-only dice,
 *     floored at post-IWR normal hit, applied BEFORE Shield Block
 *   - Summoner / Eidolon shared-pool AoE sequential & concurrent ledger with rollback & body-specific mitigation
 *   - ChatMessage Save-Degree correlation + XSS-safe 1-click GM fallback
 *   - Authorized GM-verified Socket-Relayed commits using GM shadow-cache pre-hit snapshots
 *   - Trauma-Doomed death check-on-increase on both GM- and player-initiated Dying updates
 *   - Deterministic v1 Snapshot Undo restoring ALL captured fields + GM-side external-edit tracking (HP/Temp/Conditions/Shields)
 */

import { SUITE_ID, warn } from "../../core/const.mjs";
import { emitSocket } from "../../core/socket.mjs";
import { isAuthority, seesTruth } from "../../core/gm-authority.mjs";
import { MIXED, registerWrapper } from "../../core/wrapper.mjs";
import { escapeHTML, toInt } from "../../core/util.mjs";
import {
  EVENT_LOG_LIMIT,
  FEATURE_ID,
  FLAGS,
  SCHEMA_VERSION,
  SOCKET_ACTIONS,
  flagPath,
  readFlag,
} from "./constants.mjs";
import {
  PREP,
  actorState,
  derivePcPrep,
  drainedOf,
  dyingOf,
  hasLinkedEidolon,
  normalDoomedOf,
  readApex,
  readTrauma,
  sameActor,
  sharedPoolOwner,
  stateRevOf,
  woundedOf,
} from "./actors.mjs";
import {
  appendEventLog,
  checkTraumaDoomedDeath,
  computeRecoverableCeiling,
  effectiveDoomed,
  planSnapshotUndo,
  resolveSummonerAoE,
} from "./rules.mjs";
import { readDials } from "./settings.mjs";
import { isMajorStrikingWeapon, markShieldSourceWrites, pcRulesOn } from "./pc-automation.mjs";
import { MAJOR_STRIKING_IGNORE } from "./pc-rules.mjs";

const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

let _active = () => false;

const REENTRANT = new WeakSet();
const PROCESSED_EVENTS = new Set();
const TRACKED_CONDITIONS = new Set(["dying", "wounded", "drained", "doomed"]);

/** GM-side authoritative shadow snapshots kept continuously updated at rest (handles player-initiated updates, S9). */
const GM_ACTOR_SHADOW = new Map();
/** GM-side local preUpdateActor snapshots (complements shadow cache for GM-initiated updates). */
const GM_PRE_UPDATE_SNAPSHOTS = new Map();
/** GM-observed recent HP-loss events per actor UUID for verifying player-relayed Trauma commits (S9). */
const GM_RECENT_DAMAGE_EVENTS = new Map();
/** Last known Dying value per character UUID on active GM (handles player-initiated Recovery Checks, S7). */
const LAST_DYING_BY_ACTOR = new Map();
/** Pre-event Effective Doomed captured before Trauma overflow commits on a knockout (GV-23). */
const PRE_EVENT_DOOMED = new Map();
/** Sequential/concurrent Summoner/Eidolon AoE ledger keyed by `${batchKey}:${ownerUuid}` (S4). */
const SUMMONER_AOE_LEDGER = new Map();
/** Per-owner async lock serializing concurrent Summoner/Eidolon AoE calls (S4). */
const SUMMONER_OWNER_LOCKS = new Map();
/** Stable AoE batch metadata tied to each DamageRoll object so interleaved clicks never split a pair (S4). */
const DAMAGE_ROLL_BATCH = new WeakMap();
/** Last committed eventId per actor UUID (used by Summoner/Eidolon AoE rollback). */
const LAST_COMMITTED_EVENT = new Map();
/** Message+Actor keys already used to verify a Severe Blow (prevents replaying one crit card on multiple hits, S9). */
const CONSUMED_SEVERE_MESSAGES = new Set();

const activeGmIds = () => (game.users?.filter((u) => u.isGM && u.active).map((u) => u.id) ?? []);
/* the authority GM, never the stream login (core/gm-authority.mjs) */
const isActiveGM = () => isAuthority();
const makeEventId = () => globalThis.foundry?.utils?.randomID?.(12) ?? `tw-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/* ── ChatMessage Save-Degree Correlation (Capture-Phase Click) ───────────── */

let LAST_CLICK = null;
let CLICK_SEQ = 0;
const CLICK_WINDOW_MS = 5000;

export function noteClick(event) {
  const li = event?.target?.closest?.("[data-message-id]");
  if (li?.dataset?.messageId) {
    CLICK_SEQ += 1;
    LAST_CLICK = { messageId: li.dataset.messageId, clickId: CLICK_SEQ, at: Date.now() };
  }
}

export function recentClickedMessage() {
  if (!LAST_CLICK || Date.now() - LAST_CLICK.at > CLICK_WINDOW_MS) return null;
  return game.messages?.get?.(LAST_CLICK.messageId) ?? null;
}

export function correlateDamageDegree(args, message) {
  const outcome = args?.outcome ?? null;
  if (outcome === "criticalSuccess" || outcome === "criticalFailure") {
    const isSave = !!(message?.flags?.pf2e?.context?.type === "saving-throw");
    return {
      isCrit: outcome === "criticalSuccess" && !isSave,
      isCritFailSave: outcome === "criticalFailure",
      degree: outcome,
      linked: true,
    };
  }
  const ctx = message?.flags?.pf2e?.context;
  const msgOutcome = ctx?.outcome ?? message?.flags?.pf2e?.strike?.outcome ?? null;
  const rollCrit = message?.rolls?.some?.((r) => r?.options?.degreeOfSuccess === 3) ?? false;
  if (ctx?.type === "saving-throw") {
    return {
      isCrit: false,
      isCritFailSave: msgOutcome === "criticalFailure",
      degree: msgOutcome ?? null,
      linked: !!msgOutcome,
    };
  }
  if (msgOutcome === "criticalSuccess" || rollCrit) {
    return { isCrit: true, isCritFailSave: false, degree: "criticalSuccess", linked: true };
  }
  return { isCrit: false, isCritFailSave: false, degree: msgOutcome ?? null, linked: false };
}

/* ── Typed DamageRoll Inspection, IWR & Pre-Transform Medium Buffer (S2/GV-19) */

const isRoll = (d) => d && typeof d === "object" && typeof d.total === "number";

export function isHealingDamage(damage) {
  if (typeof damage === "number") return damage < 0;
  if (isRoll(damage)) {
    const kinds = damage.kinds;
    return !!kinds?.has?.("healing") && !kinds.has("damage");
  }
  return false;
}

function numericDamageAmount(damage) {
  if (typeof damage === "number") return Math.abs(Math.trunc(damage));
  if (isRoll(damage)) return Math.max(0, Math.trunc(damage.total));
  return 0;
}

function optionSet(o) {
  return o instanceof Set ? o : new Set(Array.isArray(o) ? o : []);
}

const PHYSICAL_TYPES = new Set(["bludgeoning", "piercing", "slashing", "bleed"]);
const ENERGY_TYPES = new Set(["acid", "cold", "electricity", "fire", "force", "sonic", "vitality", "void"]);

function buildInstanceRollOptions({ type = "untyped", materials = [], traits = [], rollOptions = [] }) {
  const normType = String(type ?? "untyped").toLowerCase();
  const set = new Set([...optionSet(rollOptions)].map((s) => String(s)));
  // PF2e 8.7.0 `all-damage` resistance predicate requires the bare `"damage"` option!
  if (normType !== "healing") set.add("damage");
  set.add(`damage:type:${normType}`);
  if (PHYSICAL_TYPES.has(normType)) set.add("damage:category:physical");
  if (ENERGY_TYPES.has(normType)) set.add("damage:category:energy");
  for (const m of materials) {
    const lm = String(m).toLowerCase();
    set.add(`item:material:${lm}`);
    set.add(`damage:material:${lm}`);
  }
  for (const tr of traits) {
    const lt = String(tr).toLowerCase();
    set.add(`item:trait:${lt}`);
  }
  return set;
}

function iwrEntryApplies(entry, { type, bypasses, rollOptSet }) {
  if (!entry) return false;
  // When PF2e supplies a native `.test(rollOptions)` predicate, defer type/category matching to it directly
  // so meta-types like `energy`, `all-damage`, `non-magical`, `precision`, etc. work natively (S2)!
  if (typeof entry.test === "function") {
    if (!entry.test(rollOptSet)) return false;
  } else {
    const eType = String(entry.type ?? "").toLowerCase();
    const matches =
      eType === type ||
      eType === "all-damage" ||
      (eType === "physical" && PHYSICAL_TYPES.has(type)) ||
      (eType === "energy" && ENERGY_TYPES.has(type));
    if (!matches) return false;
  }
  const exceptions = (entry.exceptions ?? []).map((s) => String(s).toLowerCase());
  if (exceptions.some((ex) => bypasses.has(ex))) return false;
  return true;
}

/**
 * Compute target resistance applicable to a typed damage instance (including Heavy Armor S/P Res,
 * native `energy`/`all-damage` resistances, and `getDoubledValue()` doubled resistances, S2/S3).
 */
export function resistanceForInstance(actor, { type = "untyped", materials = [], traits = [], rollOptions = [] } = {}) {
  const resList = actor?.system?.attributes?.resistances ?? [];
  const normType = String(type ?? "untyped").toLowerCase();
  const bypasses = new Set([normType, ...materials, ...traits].map((s) => String(s).toLowerCase()));
  const rollOptSet = buildInstanceRollOptions({ type: normType, materials, traits, rollOptions });
  let best = 0;
  for (const r of resList) {
    if (!r || !(Number(r.value) > 0)) continue;
    if (!iwrEntryApplies(r, { type: normType, bypasses, rollOptSet })) continue;
    const effectiveVal = typeof r.getDoubledValue === "function" ? Number(r.getDoubledValue(rollOptSet)) : Number(r.value);
    if (Number.isFinite(effectiveVal) && effectiveVal > 0) {
      best = Math.max(best, Math.trunc(effectiveVal));
    }
  }
  return best;
}

/** Evaluate full IWR (Immunities → Weaknesses → Resistances) on a single damage instance amount. */
export function evaluateIwrOnAmount(actor, rawAmount, { type = "untyped", materials = [], traits = [], rollOptions = [] } = {}) {
  const raw = Math.max(0, Math.trunc(Number(rawAmount) || 0));
  if (raw <= 0) return { net: 0, immune: false, weakness: 0, resistance: 0 };
  const normType = String(type ?? "untyped").toLowerCase();
  const bypasses = new Set([normType, ...materials, ...traits].map((s) => String(s).toLowerCase()));
  const rollOptSet = buildInstanceRollOptions({ type: normType, materials, traits, rollOptions });

  for (const imm of actor?.system?.attributes?.immunities ?? []) {
    if (iwrEntryApplies(imm, { type: normType, bypasses, rollOptSet })) {
      return { net: 0, immune: true, weakness: 0, resistance: 0 };
    }
  }

  let weakness = 0;
  for (const w of actor?.system?.attributes?.weaknesses ?? []) {
    if (!w || !(Number(w.value) > 0)) continue;
    if (!iwrEntryApplies(w, { type: normType, bypasses, rollOptSet })) continue;
    weakness = Math.max(weakness, Math.trunc(Number(w.value)));
  }

  const resistance = resistanceForInstance(actor, { type: normType, materials, traits, rollOptions });
  const net = Math.max(0, raw + weakness - resistance);
  return { net, immune: false, weakness, resistance };
}

/**
 * True when a PF2e leaf damage term represents undoubled Splash damage (still applies at full value on a normal hit, S2).
 * Never inspects `.formula` on composite parent nodes (`operands`/`terms`/`term`), because PF2e's parent
 * `ArithmeticExpression` / `Grouping` formula contains the child's `[splash]` substring!
 */
function isSplashTerm(term) {
  if (!term || typeof term !== "object") return false;
  if (term.splash === true || term.category === "splash" || term.options?.splash === true) return true;
  const flavor = String(term.options?.flavor ?? term.flavor ?? "");
  if (/\bsplash\b/i.test(flavor)) return true;
  const isComposite = Array.isArray(term.operands) || Array.isArray(term.terms) || !!term.term;
  if (isComposite) return false;
  const formula = String(term.formula ?? "");
  return /\[[^\]]*\bsplash\b[^\]]*\]/i.test(formula);
}

/**
 * Extract the exact normal-hit (non-crit) raw total for a PF2e `DamageInstance` (S2).
 * Handles PF2e's native `2 * (base) + rider` AST:
 *   - Undoubled `splash` terms (`2 * 10 + 4[splash]`) stay at full normal value (`10 + 4 = 14`).
 *   - Explicit `options.crit === false` terms stay at full normal value.
 *   - Explicit `options.crit === true` AND unmarked additive riders outside `2 * (...)` (Deadly/Fatal
 *     in `2 * 10 + 6`) contribute `0` to the normal hit (`10`).
 */
function extractNormalFromTerm(term) {
  if (!term || typeof term !== "object") return { marked: false, hasDoubling: false, total: 0 };
  if (isSplashTerm(term)) return { marked: true, hasDoubling: false, total: Number(term.total ?? term.number) || 0 };
  if (term.options?.crit === true) return { marked: true, hasDoubling: false, total: 0 };
  if (term.options?.crit === false) return { marked: true, hasDoubling: false, total: Number(term.total ?? term.number) || 0 };

  // PF2e ArithmeticExpression (`2 * (base)` crit doubling)
  if (term.operator === "*" && Array.isArray(term.operands) && term.operands.length === 2) {
    const [a, b] = term.operands;
    if (Number(a?.total ?? a?.number) === 2) {
      const inner = extractNormalFromTerm(b);
      return { marked: true, hasDoubling: true, total: inner.marked ? inner.total : Number(b?.total ?? b?.number) || 0 };
    }
    if (Number(b?.total ?? b?.number) === 2) {
      const inner = extractNormalFromTerm(a);
      return { marked: true, hasDoubling: true, total: inner.marked ? inner.total : Number(a?.total ?? a?.number) || 0 };
    }
  }

  if ((term.operator === "+" || term.operator === "-") && Array.isArray(term.operands) && term.operands.length === 2) {
    const left = extractNormalFromTerm(term.operands[0]);
    const right = extractNormalFromTerm(term.operands[1]);
    if (left.marked || right.marked) {
      const hasDoubling = left.hasDoubling || right.hasDoubling;
      // When a `2 * (...)` doubling term is present in an additive expression (`2 * 10 + 6`),
      // unmarked sibling terms outside `2 * (...)` are PF2e crit-only riders (Deadly/Fatal -> 0 on normal hit!).
      const unmarkedFallback = (op) => (hasDoubling ? 0 : Math.floor((Number(op?.total ?? op?.number) || 0) / 2));
      const lv = left.marked ? left.total : unmarkedFallback(term.operands[0]);
      const rv = right.marked ? right.total : unmarkedFallback(term.operands[1]);
      return { marked: true, hasDoubling, total: term.operator === "+" ? lv + rv : lv - rv };
    }
  }

  if (term.term) return extractNormalFromTerm(term.term);

  if (Array.isArray(term.terms) && term.terms.length) {
    let marked = false;
    let hasDoubling = false;
    let sign = 1;
    const parts = [];
    for (const sub of term.terms) {
      if (sub?.operator === "+" || sub?.operator === "-") {
        sign = sub.operator === "-" ? -1 : 1;
        continue;
      }
      const r = extractNormalFromTerm(sub);
      if (r.marked) marked = true;
      if (r.hasDoubling) hasDoubling = true;
      parts.push({ sign, r, raw: Number(sub?.total ?? sub?.number) || 0 });
      sign = 1;
    }
    if (marked) {
      const sum = parts.reduce(
        (acc, p) => acc + p.sign * (p.r.marked ? p.r.total : hasDoubling ? 0 : Math.floor(p.raw / 2)),
        0,
      );
      return { marked: true, hasDoubling, total: sum };
    }
  }

  return { marked: false, hasDoubling: false, total: Number(term.total ?? term.number) || 0 };
}

export function estimateNormalInstanceTotal(inst) {
  if (!inst) return 0;
  const rawTotal = Math.max(0, Math.trunc(Number(inst.total) || 0));
  if (inst.persistent) return rawTotal;
  if (inst.options?.crit === true || inst.head?.options?.crit === true) return 0;

  if (inst.head) {
    const headRes = extractNormalFromTerm(inst.head);
    if (headRes.marked) return Math.max(0, Math.trunc(headRes.total));
  }
  if (Array.isArray(inst.terms) && inst.terms.length) {
    const termsRes = extractNormalFromTerm({ terms: inst.terms });
    if (termsRes.marked) return Math.max(0, Math.trunc(termsRes.total));
  }
  return Math.floor(rawTotal / 2);
}

/**
 * Rebuild a fully EVALUATED typed `DamageRoll` with per-instance reductions via `toJSON` + `fromData`
 * (NEVER calling Foundry's unevaluated `Roll.prototype.clone()`, S2).
 */
function rebuildEvaluatedDamageRoll(damage, reductions, totalAbsorbed) {
  const nextRollTotal = Math.max(0, Math.trunc(Number(damage.total) || 0) - totalAbsorbed);

  if (typeof damage.toJSON === "function" && typeof damage.constructor?.fromData === "function") {
    const data = structuredClone(damage.toJSON());
    data.evaluated = true;
    data.total = nextRollTotal;

    // Locate serialized DamageInstance records (PF2e PoolTerm.rolls OR top-level data.instances)
    let instRecords = null;
    if (Array.isArray(data.instances) && data.instances.length === damage.instances.length) {
      instRecords = data.instances;
    } else if (Array.isArray(data.terms)) {
      const pool = data.terms.find((tm) => Array.isArray(tm?.rolls) && tm.rolls.length === damage.instances.length);
      if (pool) instRecords = pool.rolls;
    }

    if (instRecords) {
      for (let i = 0; i < instRecords.length; i++) {
        // Positive entries reduce an instance (Medium Crit Buffer); negative ones add to it
        // (Major Striking ignoring Resistance).
        const red = reductions[i] ?? 0;
        if (!red) continue;
        const rec = instRecords[i];
        rec.evaluated = true;
        rec.total = Math.max(0, Math.trunc(Number(rec.total ?? damage.instances[i].total) || 0) - red);
        if (Array.isArray(rec.terms)) {
          rec.terms.push(
            { class: "OperatorTerm", options: {}, evaluated: true, operator: red > 0 ? "-" : "+" },
            { class: "NumericTerm", options: {}, evaluated: true, number: Math.abs(red) },
          );
        }
      }
    }

    const rebuilt = damage.constructor.fromData(data);
    // Guarantee evaluated state and exact totals across both Foundry native Roll and test doubles
    if ("_evaluated" in rebuilt) rebuilt._evaluated = true;
    if ("evaluated" in rebuilt && !rebuilt.evaluated) {
      try {
        rebuilt.evaluated = true;
      } catch {
        /* getter-only */
      }
    }
    if (Array.isArray(rebuilt.instances)) {
      rebuilt.instances.forEach((inst, i) => {
        const red = reductions[i] ?? 0;
        if ("_evaluated" in inst) inst._evaluated = true;
        if (red) {
          const want = Math.max(0, Math.trunc(Number(damage.instances[i].total) || 0) - red);
          if ("_total" in inst) inst._total = want;
          else inst.total = want;
        }
      });
    }
    if ("_total" in rebuilt) rebuilt._total = nextRollTotal;
    else rebuilt.total = nextRollTotal;
    return rebuilt;
  }

  // Plain evaluated object fallback (no unevaluated clone!)
  return {
    ...damage,
    _evaluated: true,
    total: nextRollTotal,
    instances: damage.instances.map((inst, i) => ({
      ...inst,
      _evaluated: true,
      total: Math.max(0, Math.trunc(Number(inst.total) || 0) - (reductions[i] ?? 0)),
    })),
  };
}

/**
 * Apply Pre-Transform Medium Armor Crit Buffer while preserving evaluated typed `DamageRoll` instances,
 * persistent damage, immunities/weaknesses/resistances, multi-type attacks, crit-only dice (Deadly/Fatal),
 * and exact pre-Shield-Block order (S2 / GV-19).
 */
export function applyPreTransformMediumBuffer({ damage, actor, isCrit, mediumCritBuffer, rollOptions = [], item = null }) {
  if (!isCrit || !(mediumCritBuffer > 0)) {
    return { damage, bufferAbsorbed: 0 };
  }
  const opts = optionSet(rollOptions);
  const traits = [
    ...(item?.system?.traits?.value ?? []),
    ...[...opts].filter((o) => o.startsWith("item:trait:")).map((o) => o.slice("item:trait:".length)),
  ];
  const materials = [
    ...(item?.system?.material?.type ? [item.system.material.type] : []),
    ...[...opts].filter((o) => o.startsWith("item:material:")).map((o) => o.slice("item:material:".length)),
  ];

  // Typed DamageRoll path (multi-instance + crit-only aware, preserves evaluated roll for PF2e IWR + Shield Block)
  if (isRoll(damage) && Array.isArray(damage.instances) && damage.instances.length) {
    const instMeta = damage.instances.map((inst) => {
      const type = String(inst.type ?? "untyped").toLowerCase();
      const instMats = [...materials, ...(Array.isArray(inst.materials) ? inst.materials : [...(inst.materials ?? [])])];
      const critRaw = Math.max(0, Math.trunc(Number(inst.total) || 0));
      const normRaw = estimateNormalInstanceTotal(inst);
      const critIwr = evaluateIwrOnAmount(actor, critRaw, { type, materials: instMats, traits, rollOptions: opts });
      const normIwr = evaluateIwrOnAmount(actor, normRaw, { type, materials: instMats, traits, rollOptions: opts });
      return { inst, persistent: !!inst.persistent, critRaw, normRaw, critIwr, normIwr };
    });

    const nonPersist = instMeta.filter((m) => !m.persistent && m.critRaw > 0);
    if (!nonPersist.length) return { damage, bufferAbsorbed: 0 };

    const postResCrit = nonPersist.reduce((s, m) => s + m.critIwr.net, 0);
    const postResNormal = nonPersist.reduce((s, m) => s + m.normIwr.net, 0);
    const allowedTotal = Math.min(mediumCritBuffer, Math.max(0, postResCrit - postResNormal));
    if (allowedTotal <= 0) {
      return { damage, bufferAbsorbed: 0, postResCrit, postResNormal, postBuffer: postResCrit };
    }

    let remaining = allowedTotal;
    const reductions = instMeta.map((m) => {
      if (remaining <= 0 || m.persistent || m.critIwr.immune || m.critRaw <= 0) return 0;
      const cap = Math.max(0, m.critRaw - m.critIwr.resistance - (m.critIwr.weakness > 0 ? 1 : 0));
      const red = Math.min(remaining, cap);
      remaining -= red;
      return red;
    });

    const bufferAbsorbed = allowedTotal - remaining;
    if (bufferAbsorbed <= 0) {
      return { damage, bufferAbsorbed: 0, postResCrit, postResNormal, postBuffer: postResCrit };
    }

    const rebuilt = rebuildEvaluatedDamageRoll(damage, reductions, bufferAbsorbed);
    return {
      damage: rebuilt,
      bufferAbsorbed,
      postResCrit,
      postResNormal,
      postBuffer: postResCrit - bufferAbsorbed,
    };
  }

  // Scalar fallback (non-Roll numeric damage)
  const critRaw = numericDamageAmount(damage);
  if (critRaw <= 0) return { damage, bufferAbsorbed: 0 };
  const normRaw = Math.floor(critRaw / 2);
  const critIwr = evaluateIwrOnAmount(actor, critRaw, { type: "slashing", materials, traits, rollOptions: opts });
  const normIwr = evaluateIwrOnAmount(actor, normRaw, { type: "slashing", materials, traits, rollOptions: opts });
  const postResCrit = critIwr.net;
  const postResNormal = normIwr.net;
  const postBuffer = Math.max(postResNormal, postResCrit - mediumCritBuffer);
  const bufferAbsorbed = Math.max(0, postResCrit - postBuffer);
  return {
    damage: typeof damage === "number" ? Math.max(0, critRaw - bufferAbsorbed) : damage,
    bufferAbsorbed,
    postResCrit,
    postResNormal,
    postBuffer,
  };
}

/**
 * Trueworld §1.4 Major Striking: the weapon ignores 5 of the target's Resistance. PF2e's own
 * bypass ignores a resistance wholesale, so the pierce is applied as an exact addition to each
 * non-persistent instance: `+min(5, applicable Resistance)`, which leaves PF2e's IWR to take
 * off the full resistance and nets out to "resistance − 5".
 */
export function applyMajorStrikingPierce({ damage, actor, item = null, rollOptions = [] }) {
  if (!isMajorStrikingWeapon(item) || !isRoll(damage) || !Array.isArray(damage.instances) || !damage.instances.length) {
    return { damage, pierced: 0 };
  }
  const opts = optionSet(rollOptions);
  const traits = [
    ...(item?.system?.traits?.value ?? []),
    ...[...opts].filter((o) => o.startsWith("item:trait:")).map((o) => o.slice("item:trait:".length)),
  ];
  const materials = [
    ...(item?.system?.material?.type ? [item.system.material.type] : []),
    ...[...opts].filter((o) => o.startsWith("item:material:")).map((o) => o.slice("item:material:".length)),
  ];
  // PF2e already ignores these resistances outright (Greater Flaming's fire, Holy's spirit…).
  const bypassed = (damage.options?.bypass?.resistance?.ignore ?? []).map((e) => String(e?.type ?? "").toLowerCase());
  const additions = damage.instances.map((inst) => {
    if (inst.persistent || !(Number(inst.total) > 0)) return 0;
    const type = String(inst.type ?? "untyped").toLowerCase();
    if (bypassed.includes(type) || bypassed.includes("all-damage")) return 0;
    const instMats = [...materials, ...(Array.isArray(inst.materials) ? inst.materials : [...(inst.materials ?? [])])];
    const res = resistanceForInstance(actor, { type, materials: instMats, traits, rollOptions: opts });
    return -Math.min(MAJOR_STRIKING_IGNORE, res);
  });
  const pierced = additions.reduce((s, a) => s - a, 0);
  if (pierced <= 0) return { damage, pierced: 0 };
  return { damage: rebuildEvaluatedDamageRoll(damage, additions, -pierced), pierced };
}

/* ── Guardian Interception Routing (No Double-Dip, S3 / GV-24) ───────────── */

function resolveGuardianRedirect(args) {
  if (args?.guardianRedirected) return null; // Already routed to Guardian — never route twice!
  let guardian = args?.guardianActor ?? null;
  if (!guardian && args?.guardianUuid) {
    try {
      guardian = globalThis.fromUuidSync?.(args.guardianUuid) ?? null;
    } catch {
      guardian = null;
    }
  }
  if (!guardian) {
    const opts = optionSet(args?.rollOptions);
    const opt = [...opts].find((o) => o.startsWith("trueworld:guardian-intercept:"));
    if (opt) {
      const uuid = opt.slice("trueworld:guardian-intercept:".length);
      try {
        guardian = globalThis.fromUuidSync?.(uuid) ?? null;
      } catch {
        guardian = null;
      }
    }
  }
  if (!guardian) return null;
  const ratio = Number.isFinite(Number(args?.redirectRatio)) ? Math.max(0, Math.min(1, Number(args.redirectRatio))) : 1.0;
  return { guardian, ratio };
}

/** Build clean contextual rollOptions for a redirected Guardian (strips original target's self/target options, S3). */
function buildRedirectedRollOptions(originalRollOptions, guardian) {
  const cleaned = [...optionSet(originalRollOptions)].filter(
    (o) =>
      typeof o === "string" &&
      !o.startsWith("self:") &&
      !o.startsWith("target:") &&
      !o.startsWith("trueworld:guardian-intercept:"),
  );
  const guardianOpts = guardian?.getRollOptions?.() ?? [];
  return new Set([...cleaned, ...optionSet(guardianOpts)]);
}

function stripGuardianOption(originalRollOptions) {
  const cleaned = [...optionSet(originalRollOptions)].filter(
    (o) => typeof o === "string" && !o.startsWith("trueworld:guardian-intercept:"),
  );
  return originalRollOptions instanceof Set ? new Set(cleaned) : cleaned;
}

function scaleDamagePortion(damage, ratio) {
  if (ratio >= 1) return damage;
  if (typeof damage === "number") return Math.floor(damage * ratio);
  if (isRoll(damage) && Array.isArray(damage.instances)) {
    const reductions = damage.instances.map((inst) => {
      const cur = Math.max(0, Math.trunc(Number(inst.total) || 0));
      return cur - Math.floor(cur * ratio);
    });
    const totalRed = reductions.reduce((a, b) => a + b, 0);
    return rebuildEvaluatedDamageRoll(damage, reductions, totalRed);
  }
  return damage;
}

/* ── Summoner / Eidolon Shared-Pool AoE Tie-Break Ledger & Serialization (S4) */

const SUMMONER_AOE_BATCHES = new Map();
const SUMMONER_LEDGER_TTL_MS = 2500;

/** Evaluate post-IWR mitigated damage on one specific body (Summoner OR Eidolon) without mutating HP (S4). */
export function evaluateBodyMitigatedDamage(actor, damage, args = {}) {
  const opts = optionSet(args?.rollOptions);
  const traits = [
    ...(args?.item?.system?.traits?.value ?? []),
    ...[...opts].filter((o) => o.startsWith("item:trait:")).map((o) => o.slice("item:trait:".length)),
  ];
  const materials = [
    ...(args?.item?.system?.material?.type ? [args.item.system.material.type] : []),
    ...[...opts].filter((o) => o.startsWith("item:material:")).map((o) => o.slice("item:material:".length)),
  ];
  if (isRoll(damage) && Array.isArray(damage.instances) && damage.instances.length) {
    return damage.instances.reduce((sum, inst) => {
      const raw = Math.max(0, Math.trunc(Number(inst.total) || 0));
      const instMats = [...materials, ...(Array.isArray(inst.materials) ? inst.materials : [...(inst.materials ?? [])])];
      const { net } = evaluateIwrOnAmount(actor, raw, {
        type: String(inst.type ?? "untyped").toLowerCase(),
        materials: instMats,
        traits,
        rollOptions: opts,
      });
      return sum + net;
    }, 0);
  }
  const raw = numericDamageAmount(damage);
  const { net } = evaluateIwrOnAmount(actor, raw, { type: "untyped", materials, traits, rollOptions: opts });
  return net;
}

async function withOwnerLock(ownerUuid, fn) {
  const prev = SUMMONER_OWNER_LOCKS.get(ownerUuid) ?? Promise.resolve();
  let release;
  const gate = new Promise((r) => {
    release = r;
  });
  SUMMONER_OWNER_LOCKS.set(ownerUuid, prev.then(() => gate));
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (SUMMONER_OWNER_LOCKS.get(ownerUuid) === gate) {
      SUMMONER_OWNER_LOCKS.delete(ownerUuid);
    }
  }
}

/**
 * Delta-preserving rollback of a losing first-body AoE application before applying the winning body (S4).
 * Restores ONLY Body 1's own HP/Temp/Trauma delta so any intervening separate damage taken between
 * Body 1 and Body 2 is preserved rather than erased!
 */
async function rollbackPriorSummonerAoE(holder, prior) {
  if (!holder || !prior?.preSnap) return;
  const s = prior.preSnap.snapshot;
  const liveHp = Math.max(0, toInt(holder._source?.system?.attributes?.hp?.value ?? holder.system?.attributes?.hp?.value, 0));
  const liveTemp = Math.max(0, toInt(holder._source?.system?.attributes?.hp?.temp ?? holder.system?.attributes?.hp?.temp, 0));
  const curTr = readTrauma(holder);
  const prep = PREP.get(holder) ?? derivePcPrep(holder);

  const deltaHp = Math.max(0, toInt(prior.appliedHpLoss, 0));
  const deltaTemp = Math.max(0, toInt(prior.appliedTempLoss, 0));
  const deltaTrauma = Math.max(0, toInt(prior.appliedTraumaDelta, 0));
  const deltaTd = Math.max(0, toInt(prior.appliedTdDelta, 0));

  const nextTrauma = Math.max(0, curTr.trauma - deltaTrauma);
  const nextTd = Math.max(0, curTr.traumaDoomed - deltaTd);
  const ceiling = computeRecoverableCeiling(prep.baseMaxHp, {
    trauma: nextTrauma,
    drained: prep.drained,
    level: prep.level,
  });
  const restoredHp = Math.min(ceiling, liveHp + deltaHp);
  const restoredTemp = liveTemp + deltaTemp;

  const curLog = readFlag(holder.flags, FLAGS.eventLog);
  const prunedLog = Array.isArray(curLog) && prior.eventId ? curLog.filter((e) => e.eventId !== prior.eventId) : curLog;
  const update = {
    "system.attributes.hp.value": restoredHp,
    "system.attributes.hp.temp": restoredTemp,
    [flagPath(FLAGS.trauma)]: { ...curTr, trauma: nextTrauma, traumaDoomed: nextTd },
  };
  if (Array.isArray(prunedLog)) {
    update[flagPath(FLAGS.eventLog)] = prunedLog;
  }
  await holder.update(update, { twInternal: true });
  if (deltaTrauma > 0 || (s.hp > 0 && prior.postBody1Hp === 0)) {
    await syncConditionValue(holder, "dying", s.dying);
    await syncConditionValue(holder, "wounded", s.wounded);
  }
  if (prior.eventId) PROCESSED_EVENTS.delete(prior.eventId);
  if (isActiveGM()) {
    GM_ACTOR_SHADOW.set(holder.uuid, captureActorSnapshot(holder));
  }
}

/** Retained helper for explicit batch-queue callers/tests. */
export function queueSummonerAoE({ batchKey, ownerUuid, candidate, delayMs = 60, onResolve }) {
  const key = `${batchKey}:${ownerUuid}`;
  let batch = SUMMONER_AOE_BATCHES.get(key);
  if (!batch) {
    batch = { candidates: [], timer: null, promise: null, resolvePromise: null };
    batch.promise = new Promise((r) => {
      batch.resolvePromise = r;
    });
    SUMMONER_AOE_BATCHES.set(key, batch);
  }
  batch.candidates.push(candidate);
  clearTimeout(batch.timer);
  const flush = async () => {
    SUMMONER_AOE_BATCHES.delete(key);
    const winner = resolveSummonerAoE(batch.candidates);
    let out = null;
    if (winner && typeof onResolve === "function") {
      out = await onResolve(winner);
    }
    batch.resolvePromise(out);
  };
  if (delayMs <= 0) {
    Promise.resolve().then(flush);
  } else {
    batch.timer = setTimeout(flush, delayMs);
  }
  return batch.promise;
}

/* ── Deterministic v1 Snapshot Capture, External-Edit Guard & Restore (S8) ─ */

export function captureActorSnapshot(actor) {
  const shield = actor?.heldShield ?? null;
  const tr = readTrauma(actor);
  const apex = readApex(actor);
  return {
    documentUuid: actor.uuid,
    name: actor.name,
    stateRev: stateRevOf(actor),
    snapshot: {
      hp: toInt(actor._source?.system?.attributes?.hp?.value ?? actor.system?.attributes?.hp?.value, 0),
      tempHp: toInt(actor._source?.system?.attributes?.hp?.temp ?? actor.system?.attributes?.hp?.temp, 0),
      trauma: tr.trauma,
      traumaDoomed: tr.traumaDoomed,
      normalDoomed: normalDoomedOf(actor),
      drained: drainedOf(actor),
      dying: dyingOf(actor),
      wounded: woundedOf(actor),
      shieldId: shield?.id ?? null,
      shieldHp: shield ? toInt(shield.system?.hp?.value, 0) : null,
      shieldBroken: shield ? !!shield.isBroken : null,
      parts: apex.parts.length ? apex.parts.map((p) => ({ uid: p.uid, damageTaken: p.damageTaken, broken: p.broken })) : null,
    },
  };
}

/** Synchronize GM shadow & Dying caches for ALL world actors AND existing unlinked scene token actors (S7/S8). */
export function syncGmShadowCaches() {
  if (!isActiveGM()) return;
  for (const actor of globalThis.game?.actors?.contents ?? []) {
    seedGmShadow(actor);
  }
  for (const scene of globalThis.game?.scenes?.contents ?? []) {
    for (const tok of scene?.tokens?.contents ?? scene?.tokens ?? []) {
      if (tok?.actor) seedGmShadow(tok.actor);
    }
  }
  for (const tok of globalThis.canvas?.tokens?.placeables ?? []) {
    if (tok?.actor) seedGmShadow(tok.actor);
  }
}

/** Seed a single actor into the GM shadow & Dying caches (used on createActor and test fixtures). */
export function seedGmShadow(actor) {
  if (!actor?.uuid) return;
  GM_ACTOR_SHADOW.set(actor.uuid, captureActorSnapshot(actor));
  if (actor.type === "character") {
    LAST_DYING_BY_ACTOR.set(actor.uuid, dyingOf(actor));
  }
}

/** Synchronize a valued PF2e condition (dying/wounded/drained/doomed) to an exact target integer. */
export async function syncConditionValue(actor, slug, targetVal) {
  const want = Math.max(0, toInt(targetVal, 0));
  const cond = actor?.getCondition?.(slug);
  const cur = cond ? Math.max(0, toInt(cond.value ?? cond.system?.value?.value, 0)) : 0;
  if (cur === want) return;

  if (want === 0) {
    if (cond?.delete) await cond.delete({ twInternal: true });
    else if (cond?.id && actor.deleteEmbeddedDocuments) await actor.deleteEmbeddedDocuments("Item", [cond.id], { twInternal: true });
    else if (actor.toggleCondition) await actor.toggleCondition(slug, { active: false });
    return;
  }
  if (cond && globalThis.game?.pf2e?.ConditionManager?.updateConditionValue) {
    await globalThis.game.pf2e.ConditionManager.updateConditionValue(cond.id, actor, want);
  } else if (cond && cond.update) {
    await cond.update({ "system.value.value": want }, { twInternal: true });
  } else if (actor.increaseCondition) {
    await actor.increaseCondition(slug, { value: want });
  }
}

export async function appendActorEventLog(actor, entry) {
  const cur = readFlag(actor?.flags, FLAGS.eventLog);
  const next = appendEventLog(Array.isArray(cur) ? cur : [], entry);
  const st = actorState(actor) ?? { schemaVersion: SCHEMA_VERSION, sourceState: "raw", overrideMode: "auto", stateRev: 0 };
  const postRev = stateRevOf(actor) + 1;
  const patchedEntry = {
    ...entry,
    snapshots: (entry.snapshots ?? []).map((s) =>
      s.documentUuid === actor.uuid ? { ...s, postStateRev: postRev } : s,
    ),
  };
  next[next.length - 1] = patchedEntry;
  await actor.update(
    {
      [flagPath(FLAGS.eventLog)]: next,
      [flagPath(FLAGS.state)]: { ...st, stateRev: postRev },
    },
    { twInternal: true },
  );
  if (isActiveGM()) {
    GM_ACTOR_SHADOW.set(actor.uuid, captureActorSnapshot(actor));
  }
  return patchedEntry;
}

export function collectEventLog() {
  const all = [];
  const seen = new Set();
  for (const actor of globalThis.game?.actors?.contents ?? []) {
    const log = readFlag(actor?.flags, FLAGS.eventLog);
    if (!Array.isArray(log)) continue;
    for (const ev of log) {
      if (!ev?.eventId || seen.has(ev.eventId)) continue;
      seen.add(ev.eventId);
      all.push(ev);
    }
  }
  return all.sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0)).slice(0, EVENT_LOG_LIMIT);
}

/** Deterministic v1 Snapshot Undo restoring ALL captured fields (HP, Temp, Trauma, Conditions, Shield, Parts). */
export async function undoEvent(eventId, { force = false } = {}) {
  if (!game.user?.isGM) {
    const gms = activeGmIds();
    if (!gms.length) {
      ui.notifications?.warn(t("GLTW.setup.noGmOnline"));
      return { ok: false, reason: "noGmOnline" };
    }
    emitSocket(FEATURE_ID, { action: SOCKET_ACTIONS.requestUndo, eventId, force }, { recipients: gms });
    return { ok: true, relayed: true };
  }

  const allEvents = collectEventLog().slice().reverse();
  const liveRevs = {};
  for (const ev of allEvents) {
    for (const s of ev.snapshots ?? []) {
      if (s.documentUuid in liveRevs) continue;
      try {
        const doc = await globalThis.fromUuid?.(s.documentUuid);
        if (doc) liveRevs[s.documentUuid] = stateRevOf(doc);
      } catch {
        /* missing doc */
      }
    }
  }

  const plan = planSnapshotUndo({ eventId, eventLog: allEvents, liveRevs });
  if (!plan.ok) return plan;

  if (plan.needsForceConfirm && !force) {
    const DialogV2 = foundry.applications?.api?.DialogV2;
    if (DialogV2) {
      const ok = await DialogV2.confirm({
        window: { title: t("GLTW.setup.undoHeader"), icon: "fa-solid fa-rotate-left" },
        classes: ["gltw-dialog-frame"],
        content: `<div class="gltw-dialog-note"><p>${escapeHTML(t("GLTW.setup.externalDrift"))}</p></div>`,
        yes: { label: t("GLTW.setup.forceRestore") },
        no: { label: t("GLTW.setup.cancel"), default: true },
        rejectClose: false,
      });
      if (!ok) return { ok: false, reason: "cancelled" };
    } else {
      return { ok: false, reason: "externalDrift", drifts: plan.externalDrifts };
    }
  }

  for (const snap of plan.snapshotsToRestore) {
    const doc = await globalThis.fromUuid?.(snap.documentUuid);
    if (!doc) continue;
    const s = snap.snapshot;
    const curLog = readFlag(doc.flags, FLAGS.eventLog);
    const prunedLog = Array.isArray(curLog) ? curLog.filter((e) => e.eventId !== eventId) : [];
    const st = actorState(doc) ?? { schemaVersion: SCHEMA_VERSION, sourceState: "raw", overrideMode: "auto", stateRev: 0 };
    const nextRev = stateRevOf(doc) + 1;

    const update = {
      "system.attributes.hp.value": s.hp,
      "system.attributes.hp.temp": s.tempHp,
      [flagPath(FLAGS.trauma)]: { ...readTrauma(doc), trauma: s.trauma, traumaDoomed: s.traumaDoomed },
      [flagPath(FLAGS.eventLog)]: prunedLog,
      [flagPath(FLAGS.state)]: { ...st, stateRev: nextRev },
    };

    if (Array.isArray(s.parts)) {
      const apex = readApex(doc);
      const byUid = new Map(s.parts.map((p) => [p.uid, p]));
      update[flagPath(FLAGS.apex)] = {
        ...apex,
        parts: apex.parts.map((p) => (byUid.has(p.uid) ? { ...p, ...byUid.get(p.uid) } : p)),
      };
    }

    await doc.update(update, { twInternal: true });

    // Restore ALL captured PF2e conditions (dying, wounded, drained, normal doomed)
    await syncConditionValue(doc, "dying", s.dying);
    await syncConditionValue(doc, "wounded", s.wounded);
    await syncConditionValue(doc, "drained", s.drained);
    await syncConditionValue(doc, "doomed", s.normalDoomed);

    if (s.shieldId && s.shieldHp != null) {
      const shield = doc.items?.get?.(s.shieldId);
      if (shield) await shield.update({ "system.hp.value": s.shieldHp }, { twInternal: true });
    }

    GM_ACTOR_SHADOW.set(doc.uuid, captureActorSnapshot(doc));
    if (doc.type === "character") LAST_DYING_BY_ACTOR.set(doc.uuid, dyingOf(doc));
  }

  const label = plan.targetEvent.label ?? eventId;
  const { postUndoNoticeCard } = await import("./chat.mjs");
  await postUndoNoticeCard({ label, downstream: plan.downstreamEvents });

  if (plan.downstreamEvents.length) {
    ui.notifications?.warn(
      t("GLTW.setup.downstreamNotice", {
        label,
        later: plan.downstreamEvents.map((d) => d.label).join(", "),
      }),
    );
  } else {
    ui.notifications?.info(t("GLTW.setup.restored", { label }));
  }

  return { ok: true, restored: plan.snapshotsToRestore.length, downstream: plan.downstreamEvents };
}

/* ── GM-Side Shadow Cache, External-Edit Tracking (S8) & Damage Observation (S9) */

export function onPreUpdateActorSnapshot(actor, changes) {
  if (!_active() || !actor) return;
  const hpChanged =
    changes?.system?.attributes?.hp?.value !== undefined ||
    changes?.system?.attributes?.hp?.temp !== undefined;
  if (hpChanged) {
    GM_PRE_UPDATE_SNAPSHOTS.set(actor.uuid, { at: Date.now(), snap: captureActorSnapshot(actor) });
  }
}

/**
 * Runs on ALL clients (including active GM!) after EVERY actor update — whether initiated by GM OR player!
 *   1. Captures GM-authoritative pre-hit snapshot from `GM_ACTOR_SHADOW` for player-initiated damage (S9).
 *   2. Records GM-observed HP loss for independent server/GM verification in `commitTraumaEvent` (S9).
 *   3. Bumps `stateRev` on external (non-Trueworld) HP, Temp HP, or Trauma edits — GM or player (S8).
 */
export async function onUpdateActorExternal(actor, changes, options, userId) {
  if (!_active() || !isActiveGM() || !actor?.uuid) return;

  const hpValChanged = changes?.system?.attributes?.hp?.value !== undefined;
  const hpTempChanged = changes?.system?.attributes?.hp?.temp !== undefined;
  const traumaChanged = readFlag(changes?.flags, FLAGS.trauma) !== undefined;
  const trackedFieldChanged = hpValChanged || hpTempChanged || traumaChanged;

  const prevShadow = GM_ACTOR_SHADOW.get(actor.uuid) ?? GM_PRE_UPDATE_SNAPSHOTS.get(actor.uuid)?.snap ?? null;
  const postHp = Math.max(0, toInt(actor._source?.system?.attributes?.hp?.value ?? actor.system?.attributes?.hp?.value, 0));

  // Record GM-observed HP loss from the pre-update shadow snapshot (works for player-initiated applyDamage!)
  if (hpValChanged && prevShadow && prevShadow.snapshot.hp > postHp) {
    const queue = GM_RECENT_DAMAGE_EVENTS.get(actor.uuid) ?? [];
    queue.push({
      at: Date.now(),
      snap: prevShadow,
      postHp,
      observedHpLoss: prevShadow.snapshot.hp - postHp,
      userId: userId ?? null,
    });
    if (queue.length > 8) queue.shift();
    GM_RECENT_DAMAGE_EVENTS.set(actor.uuid, queue);
  }

  // Bump stateRev on external (non-twInternal) edits to HP, Temp HP, or Trauma (GM or player, S8)
  if (!options?.twInternal && trackedFieldChanged && !REENTRANT.has(actor)) {
    await bumpStateRev(actor);
  }

  GM_ACTOR_SHADOW.set(actor.uuid, captureActorSnapshot(actor));
}

function isTrackedExternalCondition(item) {
  if (item?.type !== "condition") return false;
  const slug = String(item.slug ?? item.system?.slug ?? "").toLowerCase();
  return TRACKED_CONDITIONS.has(slug);
}

function isShieldItem(item) {
  return item?.type === "shield" || (item?.type === "armor" && item?.system?.category === "shield");
}

/**
 * Does an external edit to this actor need its `stateRev` bumped? The counter exists only so Undo
 * can tell that a document changed after an event was logged on it (`planSnapshotUndo`), and events
 * are only ever logged on — and read back from — world actors. So: a world actor (never an unlinked
 * token's synthetic actor, whose write would land in the token's delta) that holds a logged event.
 */
export function needsStateRevBump(actor) {
  if (!actor?.uuid || actor.isToken) return false;
  if (actor.documentName && actor.documentName !== "Actor") return false;
  const log = readFlag(actor.flags, FLAGS.eventLog);
  return Array.isArray(log) && log.length > 0;
}

/**
 * Bump the external-edit counter by writing ITS key alone (a dotted path), never the whole
 * `tw.state` object re-spread from a read: that would put back whatever the read held (a
 * `sourceState` of "converting" mid-conversion, a stale `rawBackup`) over a newer write.
 */
export async function bumpStateRev(actor) {
  if (!needsStateRevBump(actor)) return false;
  await actor.update({ [`${flagPath(FLAGS.state)}.stateRev`]: stateRevOf(actor) + 1 }, { twInternal: true });
  return true;
}

async function bumpActorStateRevExternal(actor) {
  if (!actor?.uuid || (actor.documentName && actor.documentName !== "Actor")) return;
  await bumpStateRev(actor);
  GM_ACTOR_SHADOW.set(actor.uuid, captureActorSnapshot(actor));
}

export async function onCreateItemExternal(item, options) {
  if (!_active() || !isActiveGM() || options?.twInternal) return;
  const actor = item?.parent;
  if (!actor) return;
  if (isTrackedExternalCondition(item) || isShieldItem(item)) {
    await bumpActorStateRevExternal(actor);
  }
}

export async function onUpdateItemExternal(item, changes, options) {
  if (!_active() || !isActiveGM() || options?.twInternal) return;
  const actor = item?.parent;
  if (!actor) return;
  const shieldMutated =
    changes?.system?.hp?.value !== undefined ||
    (isShieldItem(item) && changes?.system?.equipped !== undefined);
  const condValChanged = isTrackedExternalCondition(item) && changes?.system?.value?.value !== undefined;
  if (shieldMutated || condValChanged) {
    await bumpActorStateRevExternal(actor);
  }
}

export async function onDeleteItemExternal(item, options) {
  if (!_active() || !isActiveGM()) return;
  const actor = item?.parent;
  if (!actor) return;
  if (item?.type === "condition" && (item.slug ?? item.system?.slug) === "dying") {
    LAST_DYING_BY_ACTOR.set(actor.uuid, 0);
  }
  if (!options?.twInternal && (isTrackedExternalCondition(item) || isShieldItem(item))) {
    await bumpActorStateRevExternal(actor);
  }
}

/* ── Authorized GM-Authoritative Commit Handler (S9) ─────────────────────── */

/**
 * Find and consume the exact GM-observed HP-loss record matching this commit's sender,
 * HP delta, and post-hit HP so closely spaced hits never swap Undo baselines (S9).
 */
function consumeObservedDamage(actorUuid, { expectedUserId = null, expectedLoss = null, expectedPostHp = null } = {}) {
  const queue = GM_RECENT_DAMAGE_EVENTS.get(actorUuid);
  if (!Array.isArray(queue) || !queue.length) return null;
  const now = Date.now();
  while (queue.length && now - queue[0].at > 15000) queue.shift();
  for (let i = queue.length - 1; i >= 0; i--) {
    const entry = queue[i];
    if (expectedUserId && entry.userId && entry.userId !== expectedUserId) continue;
    if (expectedLoss != null && entry.observedHpLoss !== expectedLoss) continue;
    if (expectedPostHp != null && entry.postHp !== expectedPostHp) continue;
    queue.splice(i, 1);
    return entry;
  }
  return null;
}

/**
 * Require positive evidence linking a GM-visible ChatMessage to `actorUuid` for player-relayed
 * Severe Blow verification (rejects PF2e `target: null` or unrelated crit cards, S9).
 */
function messageAppliesToActor(msg, actorUuid) {
  if (!msg || !actorUuid) return false;
  const matches = (ref) => {
    if (!ref) return false;
    const u = typeof ref === "string" ? ref : ref.uuid ?? ref.id ?? null;
    return !!u && (u === actorUuid || `Actor.${u}` === actorUuid);
  };
  const ctx = msg.flags?.pf2e?.context;
  if (ctx && typeof ctx === "object") {
    if (ctx.type === "saving-throw" && matches(ctx.actor)) return true;
    if (matches(ctx.target?.actor)) return true;
  }
  if (matches(msg.flags?.pf2e?.appliedDamage?.uuid)) return true;
  return false;
}

/** How far apart a save and the damage card it answers may be posted. */
const LINKED_SAVE_WINDOW_MS = 120000;
/** How many recent messages are searched for that save. */
const LINKED_SAVE_SCAN = 100;

const originOf = (msg) => {
  const o = msg?.flags?.pf2e?.origin;
  return o && typeof o.uuid === "string" && o.uuid ? o : null;
};

/**
 * The saver's own saving throw that a basic-save damage card is being applied against (S9).
 *
 * PF2e 8.7.2 does not link the two: the spell's (or an inline `@Damage`'s) card is a `damage-roll` with
 * `sourceType: "save"` and no outcome, and the save is a separate `saving-throw` message whose degree is
 * the only record of the critical failure. What they share is the item that caused both: each carries
 * `flags.pf2e.origin.uuid` (and, for a spell, its `castRank`). So the save that counts is one that
 *   - is a `saving-throw` naming this actor as the one who saved (`messageAppliesToActor`),
 *   - has the damage card's origin item (and cast rank, where both state one),
 *   - was posted within LINKED_SAVE_WINDOW_MS of the card (the closest one wins), and
 *   - was authored by a GM or by an owner of that actor (a player cannot post a save for someone else's PC).
 * Only that actor's own save is ever returned, so the card cannot Severe-Blow anyone else.
 */
export function linkedSaveFor(damageMsg, actorUuid, { messages = null, actor = null } = {}) {
  const ctx = damageMsg?.flags?.pf2e?.context;
  if (!actorUuid || ctx?.type !== "damage-roll" || ctx.sourceType !== "save") return null;
  const origin = originOf(damageMsg);
  if (!origin) return null;
  const list = Array.isArray(messages) ? messages : globalThis.game?.messages?.contents ?? [];
  const at = Number(damageMsg.timestamp) || Date.now();
  let best = null;
  let bestGap = Infinity;
  for (let i = list.length - 1; i >= 0 && i >= list.length - LINKED_SAVE_SCAN; i--) {
    const m = list[i];
    if (!m || m === damageMsg || (m.id && m.id === damageMsg.id)) continue;
    if (m.flags?.pf2e?.context?.type !== "saving-throw") continue;
    const o = originOf(m);
    if (!o || o.uuid !== origin.uuid) continue;
    if (o.castRank != null && origin.castRank != null && Number(o.castRank) !== Number(origin.castRank)) continue;
    if (!messageAppliesToActor(m, actorUuid)) continue;
    const author = m.author ?? null;
    if (author && !author.isGM && actor?.testUserPermission && !actor.testUserPermission(author, "OWNER")) continue;
    const gap = Math.abs((Number(m.timestamp) || at) - at);
    if (gap > LINKED_SAVE_WINDOW_MS || gap >= bestGap) continue;
    best = m;
    bestGap = gap;
  }
  return best;
}

/**
 * Authorize, independently verify, and commit a Trauma/damage event on the active GM client (S9).
 * Never trusts client-supplied undo snapshots or unverified player Trauma claims:
 *   - Correlates exact GM-observed HP-loss record by sender userId, observedHpLoss, and postHp.
 *   - Rejects player-relayed commits with no matching GM-observed HP loss.
 *   - Verifies Severe Blow strictly against a fresh, unconsumed, actor-matching GM-visible crit message.
 */
export async function commitTraumaEvent(payload, { attestedUserId = null, localTrustedSnapshot = null } = {}) {
  if (!isActiveGM() || !payload?.eventId || PROCESSED_EVENTS.has(payload.eventId)) return null;

  const actor = await globalThis.fromUuid?.(payload.actorUuid);
  if (!actor || actor.type !== "character") return null;

  let sender = null;
  if (attestedUserId) {
    sender = game.users?.get?.(attestedUserId) ?? null;
    const allowed = !!sender && (sender.isGM || !!actor.testUserPermission?.(sender, "OWNER"));
    if (!allowed) {
      warn(`trueworld | rejected unauthorized commitTrauma from user ${attestedUserId} for ${actor.uuid}`);
      return null;
    }
  }

  const isFromNonGmPlayer = !!attestedUserId && !sender?.isGM;
  const expectedLoss = Number.isFinite(Number(payload.realHpLoss)) ? Math.max(0, toInt(payload.realHpLoss, 0)) : null;
  const expectedPostHp = payload.postHp != null && Number.isFinite(Number(payload.postHp)) ? Math.max(0, toInt(payload.postHp, 0)) : null;
  const observed = localTrustedSnapshot
    ? null
    : consumeObservedDamage(actor.uuid, {
        expectedUserId: isFromNonGmPlayer ? attestedUserId : null,
        expectedLoss: isFromNonGmPlayer ? expectedLoss : null,
        expectedPostHp: isFromNonGmPlayer ? expectedPostHp : null,
      });

  // Reject unverified player-relayed Trauma claims when GM observed NO matching HP loss on this character!
  if (isFromNonGmPlayer && (!observed || observed.observedHpLoss <= 0)) {
    warn(`trueworld | rejected unverified player commitTrauma for ${actor.uuid} (no matching GM-observed HP loss)`);
    return null;
  }

  PROCESSED_EVENTS.add(payload.eventId);

  const prep = PREP.get(actor) ?? derivePcPrep(actor);
  const tr = readTrauma(actor);
  const preEffDoomed = effectiveDoomed(normalDoomedOf(actor), tr.traumaDoomed);
  const liveHp = Math.max(0, toInt(actor._source?.system?.attributes?.hp?.value ?? actor.system?.attributes?.hp?.value, 0));

  // Derive GM-authoritative pre-hit snapshot (never post-hit HP for player-initiated updates!)
  const cachedLocal = GM_PRE_UPDATE_SNAPSHOTS.get(actor.uuid);
  const authoritativeSnap =
    localTrustedSnapshot ??
    observed?.snap ??
    (cachedLocal && Date.now() - cachedLocal.at < 10000 ? cachedLocal.snap : captureActorSnapshot(actor));

  const realHpLoss = localTrustedSnapshot
    ? Math.max(0, toInt(payload.realHpLoss, Math.max(0, authoritativeSnap.snapshot.hp - liveHp)))
    : observed
      ? observed.observedHpLoss
      : Math.max(0, toInt(payload.realHpLoss, 0));

  // Independently verify Trauma trigger on the GM using the matched hit's own postHp (NOT later liveHp, S9!)
  const eventPostHp = observed ? observed.postHp : liveHp;
  const droppedToZero = authoritativeSnap.snapshot.hp > 0 && eventPostHp === 0;
  let verifiedSevereBlow = false;
  let consumedMsgKey = null;
  if (!droppedToZero && realHpLoss >= 0.5 * prep.baseMaxHp) {
    if (!isFromNonGmPlayer) {
      // GM client (local or attested GM) may confirm linked or unlinked Severe Blow
      verifiedSevereBlow = payload.traumaReason === "severeBlow" && payload.traumaGained > 0;
    } else if (payload.messageId) {
      // Never trust player-supplied `payload.outcome`; verify fresh, unconsumed, actor-matching GM ChatMessage!
      const msgKey = `${payload.messageId}:${actor.uuid}`;
      const msg = !CONSUMED_SEVERE_MESSAGES.has(msgKey) ? game.messages?.get?.(payload.messageId) ?? null : null;
      const fresh = !msg?.timestamp || Date.now() - Number(msg.timestamp) <= 120000;
      if (msg && fresh && messageAppliesToActor(msg, actor.uuid)) {
        const corr = correlateDamageDegree({}, msg);
        if (corr.isCrit || corr.isCritFailSave) {
          verifiedSevereBlow = true;
          consumedMsgKey = msgKey;
        }
      } else if (msg && fresh) {
        // A basic-save damage card applied by the saver's player: its degree is the PC's own save.
        const save = linkedSaveFor(msg, actor.uuid, { actor });
        const saveKey = save ? `${save.id}:${actor.uuid}` : null;
        if (save && !CONSUMED_SEVERE_MESSAGES.has(saveKey) && correlateDamageDegree({}, save).isCritFailSave) {
          verifiedSevereBlow = true;
          consumedMsgKey = msgKey;
          CONSUMED_SEVERE_MESSAGES.add(saveKey);
        }
      }
    }
  }
  if (consumedMsgKey) CONSUMED_SEVERE_MESSAGES.add(consumedMsgKey);

  const gained = droppedToZero || verifiedSevereBlow ? 1 : 0;
  const traumaReason = droppedToZero ? "droppedToZero" : verifiedSevereBlow ? "severeBlow" : null;

  let nextTrauma = tr.trauma;
  let nextTd = tr.traumaDoomed;
  if (gained > 0) {
    if (nextTrauma >= 5) nextTd += 1;
    else nextTrauma += 1;
  }

  if (traumaReason === "droppedToZero") {
    PRE_EVENT_DOOMED.set(actor.uuid, { at: Date.now(), effDoomed: preEffDoomed });
  }

  const ceiling = computeRecoverableCeiling(prep.baseMaxHp, {
    trauma: nextTrauma,
    drained: prep.drained,
    level: prep.level,
  });
  const clampedHp = Math.min(liveHp, ceiling);

  await actor.update(
    {
      [flagPath(FLAGS.trauma)]: { ...tr, trauma: nextTrauma, traumaDoomed: nextTd },
      "system.attributes.hp.value": clampedHp,
    },
    { twInternal: true },
  );

  const eventEntry = {
    eventId: payload.eventId,
    timestamp: Date.now(),
    label: `${actor.name} (−${realHpLoss} HP${gained ? ", +1 Trauma" : ""})`,
    reason: traumaReason,
    snapshots: [authoritativeSnap],
  };
  await appendActorEventLog(actor, eventEntry);
  LAST_COMMITTED_EVENT.set(actor.uuid, payload.eventId);

  if (gained > 0) {
    const { postTraumaCard } = await import("./chat.mjs");
    await postTraumaCard({
      name: actor.name,
      eventId: payload.eventId,
      reason: traumaReason ?? "severeBlow",
      trauma: nextTrauma,
      ceiling,
      overflow: nextTd > tr.traumaDoomed,
      effectiveDoomed: effectiveDoomed(normalDoomedOf(actor), nextTd),
      preEventEffectiveDoomed: preEffDoomed,
    });
  }

  return { trauma: nextTrauma, traumaDoomed: nextTd, ceiling, hp: clampedHp, eventId: payload.eventId, snapshot: authoritativeSnap };
}

/* ── Pre-Transform Medium Buffer & Trauma-Aware `applyDamage` Wrapper ────── */

export function formatSevereConfirmHTML(actorName, realHpLoss, baseMaxHp) {
  const safeBody = escapeHTML(
    t("GLTW.setup.confirmSevereBody", {
      name: String(actorName ?? ""),
      loss: realHpLoss,
      base: baseMaxHp,
    }),
  );
  return `<div class="gltw-dialog-note"><p>${safeBody}</p></div>`;
}

async function askUnlinkedSevereConfirm(actor, realHpLoss, baseMaxHp) {
  const DialogV2 = foundry.applications?.api?.DialogV2;
  if (!DialogV2 || !seesTruth()) return false;
  try {
    return await DialogV2.confirm({
      window: { title: t("GLTW.setup.confirmSevereTitle"), icon: "fa-solid fa-heart-crack" },
      classes: ["gltw-dialog-frame"],
      content: formatSevereConfirmHTML(actor.name, realHpLoss, baseMaxHp),
      yes: { label: t("GLTW.setup.applyTrauma"), default: true },
      no: { label: t("GLTW.setup.skipTrauma") },
      rejectClose: false,
    });
  } catch {
    return false;
  }
}

/**
 * Run PF2e's own healing with the Recoverable Ceiling applied to what PF2e finally restores.
 *
 * PF2e's `applyDamage` adds the `healing-received` modifiers and dice itself, unless it is called with
 * `final` (which skips them, with IWR). So the healing is handed over as it came and the cap is put
 * on the one place every healing total passes through after those adjustments: the actor's
 * `calculateHealthDelta({ hp, sp, delta })`, where healing is a negative delta against `hp.value`.
 * The shim is an own property on this actor for this call only, and it calls the method it shadows
 * (any prototype wrapper included), so a feat that boosts healing still adds, and the ceiling still holds.
 */
export async function withHealingCeiling(actor, ceiling, run) {
  const own = Object.getOwnPropertyDescriptor(actor, "calculateHealthDelta");
  const base = actor.calculateHealthDelta;
  if (typeof base !== "function") return run();
  actor.calculateHealthDelta = function (input = {}) {
    const delta = Number(input?.delta);
    if (Number.isFinite(delta) && delta < 0) {
      const hpNow = Math.max(0, toInt(input?.hp?.value, 0));
      const room = Math.max(0, toInt(ceiling, 0) - hpNow);
      if (-delta > room) input = { ...input, delta: -room };
    }
    return base.call(this, input);
  };
  try {
    return await run();
  } finally {
    if (own) Object.defineProperty(actor, "calculateHealthDelta", own);
    else delete actor.calculateHealthDelta;
  }
}

export async function applyDamageWrapper(wrapped, args = {}) {
  // PF2e writes Shield Block damage in stored HP; tell the shield translation to stand aside.
  markShieldSourceWrites(this, 1);
  try {
    return await applyDamageInner.call(this, wrapped, args);
  } finally {
    markShieldSourceWrites(this, -1);
  }
}

async function applyDamageInner(wrapped, args = {}) {
  const actor = this;
  if (!_active() || REENTRANT.has(actor)) return wrapped(args);

  const dials = readDials();

  // 1. Guardian Interception routing BEFORE target mitigation (S3 / GV-24, no double-dip!)
  const redirect = resolveGuardianRedirect(args);
  if (redirect && redirect.guardian && redirect.guardian !== actor && !isHealingDamage(args.damage)) {
    const { guardian, ratio } = redirect;
    const redirectedDmg = scaleDamagePortion(args.damage, ratio);
    const guardianToken = guardian.token ?? guardian.getActiveTokens?.(true, true)?.[0] ?? null;
    const guardianArgs = {
      ...args,
      damage: redirectedDmg,
      token: guardianToken,
      rollOptions: buildRedirectedRollOptions(args.rollOptions, guardian),
      guardianActor: null,
      guardianUuid: null,
      guardianRedirected: true,
    };
    await guardian.applyDamage(guardianArgs);
    if (ratio >= 1) return actor; // Full interception: original target takes 0 and applies no mitigation!
    const remDmg = scaleDamagePortion(args.damage, 1 - ratio);
    args = {
      ...args,
      damage: remDmg,
      rollOptions: stripGuardianOption(args.rollOptions),
      guardianActor: null,
      guardianUuid: null,
      guardianRedirected: true,
    };
  }

  // 1b. Major Striking ignores 5 Resistance on the body actually taking the hit (§1.4).
  if (pcRulesOn() && !isHealingDamage(args.damage) && !args.skipIWR && !args.final && globalThis.game?.pf2e?.settings?.iwr !== false) {
    try {
      const pierce = applyMajorStrikingPierce({ damage: args.damage, actor, item: args.item ?? null, rollOptions: args.rollOptions });
      if (pierce.pierced > 0) args = { ...args, damage: pierce.damage };
    } catch (error) {
      warn("trueworld | Major Striking pierce skipped", error);
    }
  }

  // 2. Summoner / Eidolon shared-pool AoE ledger & body-specific mitigation (S4)
  const holder = sharedPoolOwner(actor);
  const msg = recentClickedMessage();
  let corr = correlateDamageDegree(args, msg);
  if (!corr.linked && msg) {
    // Basic-save damage card: take the degree from the saver's own save against the same item.
    const save = linkedSaveFor(msg, actor.uuid, { actor });
    if (save) corr = correlateDamageDegree({}, save);
  }

  // Carry ONE stable batch ID across both bodies of a DamageRoll even if a different card's click interleaves
  // between Body 1 and Body 2, while NEVER merging two separate clicks on the SAME chat card (S4).
  let aoeBatchKey = args.aoeBatchKey ?? null;
  if (!aoeBatchKey && args.damage && typeof args.damage === "object") {
    const existing = DAMAGE_ROLL_BATCH.get(args.damage);
    const isSecondClickOnSameCard =
      !!existing && LAST_CLICK?.messageId === existing.messageId && LAST_CLICK?.clickId !== existing.clickId;
    if (
      existing &&
      Date.now() - existing.at < SUMMONER_LEDGER_TTL_MS &&
      !existing.bodiesSeen.has(actor.uuid) &&
      !isSecondClickOnSameCard
    ) {
      aoeBatchKey = existing.batchKey;
      existing.bodiesSeen.add(actor.uuid);
    } else if (msg && LAST_CLICK?.messageId === msg.id) {
      aoeBatchKey = `${msg.id}:${LAST_CLICK.clickId}`;
      DAMAGE_ROLL_BATCH.set(args.damage, {
        batchKey: aoeBatchKey,
        messageId: msg.id,
        clickId: LAST_CLICK.clickId,
        bodiesSeen: new Set([actor.uuid]),
        at: Date.now(),
      });
    }
  } else if (!aoeBatchKey && msg && LAST_CLICK?.messageId === msg.id) {
    aoeBatchKey = `${msg.id}:${LAST_CLICK.clickId}`;
  }

  if (!isHealingDamage(args.damage) && holder?.type === "character" && aoeBatchKey && !args._twSummonerWinner && hasLinkedEidolon(holder)) {
    return withOwnerLock(holder.uuid, async () => {
      const ledgerKey = `${aoeBatchKey}:${holder.uuid}`;
      const prepOwner = PREP.get(holder) ?? derivePcPrep(holder);
      // Evaluate mitigation on THIS body (Eidolon uses Eidolon's IWR; Summoner uses Summoner's IWR!)
      const bodyMitigated = evaluateBodyMitigatedDamage(actor, args.damage, args);
      const qualifiesSevereBlow = (corr.isCrit || corr.isCritFailSave) && bodyMitigated >= 0.5 * prepOwner.baseMaxHp;
      const candidate = {
        recipientId: actor.uuid,
        damage: bodyMitigated,
        degree: corr.degree ?? "failure",
        qualifiesSevereBlow,
      };

      const prior = SUMMONER_AOE_LEDGER.get(ledgerKey);
      const freshPrior =
        prior && Date.now() - prior.at < SUMMONER_LEDGER_TTL_MS && prior.winner.recipientId !== actor.uuid
          ? prior
          : null;

      if (freshPrior) {
        const winner = resolveSummonerAoE([freshPrior.winner, candidate]);
        if (winner.recipientId === freshPrior.winner.recipientId) {
          // Prior body already won and applied to shared pool — second body is a no-op!
          return actor;
        }
        // Second body WON — roll back ONLY prior body's own delta (preserving any intervening damage!)
        await rollbackPriorSummonerAoE(holder, freshPrior);
      }

      const preApplySnap = captureActorSnapshot(holder);
      const holderToken = holder.token ?? holder.getActiveTokens?.(true, true)?.[0] ?? null;
      const isEidolonBody = !sameActor(actor, holder);
      const winArgs = isEidolonBody
        ? {
            // Eidolon won: apply Eidolon's ALREADY-MITIGATED damage directly to shared pool (skip Summoner IWR!)
            ...args,
            damage: bodyMitigated,
            final: true,
            skipIWR: true,
            token: holderToken,
            _twSummonerWinner: true,
            _twOriginalTargetUuid: actor.uuid,
          }
        : { ...args, _twSummonerWinner: true };

      const out = await holder.applyDamage(winArgs);
      const postApplySnap = captureActorSnapshot(holder);
      SUMMONER_AOE_LEDGER.set(ledgerKey, {
        batchKey: aoeBatchKey,
        ownerUuid: holder.uuid,
        winner: candidate,
        preSnap: freshPrior?.preSnap ?? preApplySnap,
        postBody1Hp: postApplySnap.snapshot.hp,
        appliedHpLoss: Math.max(0, preApplySnap.snapshot.hp - postApplySnap.snapshot.hp),
        appliedTempLoss: Math.max(0, preApplySnap.snapshot.tempHp - postApplySnap.snapshot.tempHp),
        appliedTraumaDelta: Math.max(0, postApplySnap.snapshot.trauma - preApplySnap.snapshot.trauma),
        appliedTdDelta: Math.max(0, postApplySnap.snapshot.traumaDoomed - preApplySnap.snapshot.traumaDoomed),
        eventId: LAST_COMMITTED_EVENT.get(holder.uuid) ?? null,
        at: Date.now(),
      });
      return out;
    });
  }

  // Non-AoE single-target hit on linked Eidolon: mitigate with Eidolon's IWR, subtract net from Summoner's shared pool
  if (!sameActor(holder, actor) && holder?.type === "character" && !isHealingDamage(args.damage)) {
    const eidolonMitigated = evaluateBodyMitigatedDamage(actor, args.damage, args);
    const holderToken = holder.token ?? holder.getActiveTokens?.(true, true)?.[0] ?? null;
    return holder.applyDamage({
      ...args,
      damage: eidolonMitigated,
      final: true,
      skipIWR: true,
      token: holderToken,
      _twOriginalTargetUuid: actor.uuid,
    });
  }
  if (!sameActor(holder, actor) && holder?.type === "character") {
    return holder.applyDamage({ ...args, _twOriginalTargetUuid: actor.uuid });
  }

  if (actor.type !== "character") return wrapped(args);

  const prep = PREP.get(actor) ?? derivePcPrep(actor);

  // 3. Healing ceiling clamp: all healing stops at Recoverable Ceiling
  if (isHealingDamage(args.damage)) {
    const liveHp = Math.max(0, toInt(actor._source?.system?.attributes?.hp?.value ?? actor.system?.attributes?.hp?.value, 0));
    if (Math.max(0, prep.ceiling - liveHp) <= 0 || numericDamageAmount(args.damage) <= 0) return actor;
    REENTRANT.add(actor);
    try {
      return await withHealingCeiling(actor, prep.ceiling, () => wrapped(args));
    } finally {
      REENTRANT.delete(actor);
    }
  }

  // 4. Capture immutable pre-event snapshot
  const preSnap = captureActorSnapshot(actor);
  const preHp = preSnap.snapshot.hp;
  const preEffDoomed = effectiveDoomed(normalDoomedOf(actor), readTrauma(actor).traumaDoomed);
  PRE_EVENT_DOOMED.set(actor.uuid, { at: Date.now(), effDoomed: preEffDoomed });

  // 5. Pre-Transform Medium Armor Crit Buffer preserving evaluated typed DamageRoll (BEFORE Shield Block!)
  let nextArgs = args;
  if (dials.mediumCritBuffer && corr.isCrit && prep.mediumCritBuffer > 0 && !args.final) {
    const buf = applyPreTransformMediumBuffer({
      damage: args.damage,
      actor,
      isCrit: true,
      mediumCritBuffer: prep.mediumCritBuffer,
      rollOptions: args.rollOptions,
      item: args.item,
    });
    if (buf.bufferAbsorbed > 0) {
      nextArgs = { ...args, damage: buf.damage };
    }
  }

  // 6. Delegate evaluated typed damage to PF2e (IWR → Shield Block → Temp HP → HP)
  let result;
  REENTRANT.add(actor);
  try {
    result = await wrapped(nextArgs);
  } finally {
    REENTRANT.delete(actor);
  }

  if (!dials.traumaAutomation) return result;

  // 7. Evaluate post-mitigation real-HP loss on live actor
  const live = globalThis.fromUuidSync?.(actor.uuid) ?? actor;
  const postHp = Math.max(0, toInt(live._source?.system?.attributes?.hp?.value ?? live.system?.attributes?.hp?.value, 0));
  const realHpLoss = Math.max(0, preHp - postHp);
  const droppedToZero = preHp > 0 && postHp === 0;
  let severeBlow = !droppedToZero && (corr.isCrit || corr.isCritFailSave) && realHpLoss >= 0.5 * prep.baseMaxHp;

  if (!droppedToZero && !severeBlow && !corr.linked && realHpLoss >= 0.5 * prep.baseMaxHp && game.user?.isGM) {
    severeBlow = await askUnlinkedSevereConfirm(live, realHpLoss, prep.baseMaxHp);
  }

  const traumaGained = droppedToZero || severeBlow ? 1 : 0;
  if (realHpLoss <= 0 && traumaGained === 0) return result;

  const traumaReason = droppedToZero ? "droppedToZero" : severeBlow ? "severeBlow" : null;
  const eventId = makeEventId();
  const payload = {
    action: SOCKET_ACTIONS.commitTrauma,
    eventId,
    actorUuid: live.uuid,
    realHpLoss,
    postHp,
    traumaGained,
    traumaReason,
    messageId: msg?.id ?? null,
    outcome: corr.degree ?? args?.outcome ?? null,
    redirectedToGuardian: !!args.guardianRedirected,
  };

  if (isActiveGM()) {
    await commitTraumaEvent(payload, { localTrustedSnapshot: preSnap });
  } else {
    const gms = activeGmIds();
    if (!gms.length) {
      ui.notifications?.warn(t("GLTW.setup.noGmOnline"));
    } else {
      emitSocket(FEATURE_ID, payload, { recipients: gms });
    }
  }

  return result;
}

/* ── Trauma-Doomed Death Check-on-Increase (GM & Player Updates, S7 / GV-23) */

async function markCharacterDead(actor, newDying, threshold, eff) {
  try {
    await actor.toggleStatusEffect?.("dead", { active: true });
    const combatant = actor.combatant ?? game.combat?.combatants?.find((c) => c.actor === actor);
    if (combatant && !combatant.isDefeated) {
      await combatant.toggleDefeated?.({ to: true });
    }
  } catch (error) {
    warn("trueworld | could not mark character dead on Trauma-Doomed threshold", error);
  }
  if (seesTruth()) {
    ui.notifications?.warn(`${actor.name} died at Dying ${newDying} (threshold ${threshold}, Effective Doomed ${eff}).`);
  }
}

export async function onCreateDying(item, _options, userId) {
  if (!_active() || !isActiveGM()) return;
  if (item?.type !== "condition" || (item.slug ?? item.system?.slug) !== "dying") return;
  const actor = item.parent;
  if (!actor || actor.type !== "character") return;

  const newDying = toInt(item.value ?? item.system?.value?.value, 1);
  LAST_DYING_BY_ACTOR.set(actor.uuid, newDying);

  const tr = readTrauma(actor);
  const effNow = effectiveDoomed(normalDoomedOf(actor), tr.traumaDoomed);
  const cached = PRE_EVENT_DOOMED.get(actor.uuid);
  const preEff = cached && Date.now() - cached.at < 5000 ? cached.effDoomed : effNow;

  // On knockout, evaluate death using pre-event Effective Doomed (GV-23)!
  const verdict = checkTraumaDoomedDeath({
    oldDying: 0,
    newDying,
    effectiveDoomedValue: effNow,
    isKnockout: true,
    preEventEffectiveDoomed: preEff,
  });
  if (verdict.dead) {
    await markCharacterDead(actor, newDying, verdict.threshold, preEff);
  }
  void userId;
}

/**
 * Fires on `updateItem` (broadcast to ALL clients, including active GM!) so BOTH GM-initiated
 * AND player-initiated Recovery Check failures trigger the Trauma-Doomed death check (S7 / GV-23).
 */
export async function onUpdateDying(item, changes, options) {
  if (!_active() || !isActiveGM() || options?.twInternal) return;
  if (item?.type !== "condition" || (item.slug ?? item.system?.slug) !== "dying") return;
  if (changes?.system?.value?.value === undefined) return;
  const actor = item.parent;
  if (!actor || actor.type !== "character") return;

  const newDying = toInt(changes.system.value.value, 0);
  const oldDying = LAST_DYING_BY_ACTOR.has(actor.uuid)
    ? LAST_DYING_BY_ACTOR.get(actor.uuid)
    : GM_ACTOR_SHADOW.get(actor.uuid)?.snapshot?.dying ?? newDying;
  LAST_DYING_BY_ACTOR.set(actor.uuid, newDying);

  const tr = readTrauma(actor);
  const eff = effectiveDoomed(normalDoomedOf(actor), tr.traumaDoomed);

  // Recovery Check Success lowers Dying (newDying <= oldDying) and NEVER kills!
  const verdict = checkTraumaDoomedDeath({ oldDying, newDying, effectiveDoomedValue: eff });
  if (verdict.dead) {
    await markCharacterDead(actor, newDying, verdict.threshold, eff);
  }
}

/** Backwards-compatible alias for direct unit calls. */
export async function onPreUpdateDying(item, changes) {
  if (!_active() || !isActiveGM()) return;
  if (item?.type !== "condition" || (item.slug ?? item.system?.slug) !== "dying") return;
  const actor = item.parent;
  if (!actor || actor.type !== "character") return;
  const oldDying = toInt(item.value ?? item.system?.value?.value, 0);
  const newDying = toInt(changes?.system?.value?.value ?? oldDying, oldDying);
  const tr = readTrauma(actor);
  const eff = effectiveDoomed(normalDoomedOf(actor), tr.traumaDoomed);
  const verdict = checkTraumaDoomedDeath({ oldDying, newDying, effectiveDoomedValue: eff });
  if (verdict.dead) {
    await markCharacterDead(actor, newDying, verdict.threshold, eff);
  }
}

/* ── Wiring ──────────────────────────────────────────────────────────────── */

export const DAMAGE_TARGETS = ["character", "npc", "familiar"].map(
  (type) => `CONFIG.PF2E.Actor.documentClasses.${type}.prototype.applyDamage`,
);

export function installDamage({ active }) {
  _active = active;
  for (const target of DAMAGE_TARGETS) {
    try {
      registerWrapper(target, applyDamageWrapper, MIXED);
    } catch (error) {
      warn(`trueworld | could not wrap ${target}`, error);
    }
  }
  Hooks.on("preUpdateActor", onPreUpdateActorSnapshot);
  Hooks.on("updateActor", onUpdateActorExternal);
  Hooks.on("createActor", (actor) => {
    if (_active() && isActiveGM()) seedGmShadow(actor);
  });
  Hooks.on("createToken", (tokenDoc) => {
    if (_active() && isActiveGM() && tokenDoc?.actor) seedGmShadow(tokenDoc.actor);
  });
  Hooks.on("createItem", onCreateDying);
  Hooks.on("createItem", onCreateItemExternal);
  Hooks.on("updateItem", onUpdateDying);
  Hooks.on("updateItem", onUpdateItemExternal);
  Hooks.on("deleteItem", onDeleteItemExternal);
}

export function readyDamage() {
  syncGmShadowCaches();
  document.addEventListener("click", noteClick, true);
  document.addEventListener("contextmenu", noteClick, true);
}
