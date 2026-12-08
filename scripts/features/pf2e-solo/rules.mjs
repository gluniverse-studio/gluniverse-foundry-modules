/**
 * Solo Monsters — the rules. Pure: every decision the feature makes is made
 * here, from plain data, so the check tool drives the real thing.
 *
 *   hitsFor        which weak points one event hits, and how many pips it takes
 *   gmHit          a GM's press (no cap: Vital's Voice removes 3)
 *   statesAfter    states switched on by an ability, or off at a turn boundary
 *   recharge*      the countdown after an ability with a recharge is used
 *   legendary*     the pool, what blocks it, and spending one
 *   phase*         when a phase is due, and the plan that applies or undoes it
 */

import { EFFECT_FOLLOWS_MS, HITS_MAX, LOG_MAX, PIPS_PER_ACTION, PIPS_PER_CRITICAL } from "./constants.mjs";
import { cloneLive } from "./live.mjs";
import { abilityFor, normalizeDie, slug } from "./profile.mjs";

/* ── Weak points ─────────────────────────────────────────────────────── */

/**
 * An event, as detect.mjs reads it off PF2e:
 *   { kind: "damage", types: ["cold", …], crit }                 damage that got through
 *   { kind: "strike", range: "melee"|"ranged", degree }           a Strike aimed at it
 *   { kind: "check",  actions: ["demoralize"], skill, degree }    a check aimed at it
 *   { kind: "save",   save: "will", degree }                      its own saving throw
 *   { kind: "condition", slug: "frightened" }                     a condition it gained
 * plus `key`, the action it belongs to (the cap is per key).
 * `degree` is PF2e's outcome word, from the roller's side; for a save it is the solo's own.
 */
const SUCCESS = new Set(["success", "criticalSuccess"]);

export function triggerMatches(trigger, event) {
  if (!trigger || !event) return false;
  switch (trigger.kind) {
    case "damage": return event.kind === "damage" && (event.types ?? []).map(slug).includes(trigger.value);
    case "strike": return event.kind === "strike" && SUCCESS.has(event.degree) && (trigger.value === "any" || trigger.value === event.range);
    case "action": return event.kind === "check" && SUCCESS.has(event.degree) && (event.actions ?? []).map(slug).includes(trigger.value);
    case "check": return event.kind === "check" && SUCCESS.has(event.degree) && slug(event.skill) === trigger.value;
    case "save": return event.kind === "save" && (event.degree === "failure" || event.degree === "criticalFailure") && slug(event.save) === trigger.value;
    case "condition": return event.kind === "condition" && slug(event.slug) === trigger.value;
    default: return false;
  }
}

/** Is this event a critical for the cap (a critical hit or success, or a critically failed save)? */
export function isCritical(event) {
  if (!event) return false;
  if (event.kind === "damage") return event.crit === true;
  if (event.kind === "save") return event.degree === "criticalFailure";
  return event.degree === "criticalSuccess";
}

/** Which weak points an event hits, with no cap applied. A `while` needs every named state on. */
export function matchedWeakPoints(profile, live, event) {
  const on = new Set(Object.keys(live?.states ?? {}));
  return profile.weakPoints.filter((w) => w.while.every((s) => on.has(s)) && w.triggers.some((t) => triggerMatches(t, event)));
}

/**
 * The decision for one event: `{ hits: [{ wp, pips }], key, take, revealed: [wpId] }`.
 * One action or effect takes at most 1 pip (2 on a critical) across every weak
 * point it hits, however many events it arrives as (the attack, then its
 * damage); `live.hits[key]` is what that action has already taken. A
 * condition that lands within EFFECT_FOLLOWS_MS of a hit on the same weak
 * point is that hit's effect and takes nothing.
 */
export function hitsFor(profile, live, event, now = Date.now()) {
  const matched = matchedWeakPoints(profile, live, event);
  const revealed = matched.map((w) => w.id);
  if (!matched.length || !profile.gauge) return { hits: [], key: event?.key ?? "", take: 0, revealed };
  if (event.kind === "condition" && matched.some((w) => now - (live.lastHit?.[w.id] ?? 0) < EFFECT_FOLLOWS_MS)) {
    return { hits: [], key: event.key ?? "", take: 0, revealed };
  }
  const cap = isCritical(event) ? PIPS_PER_CRITICAL : PIPS_PER_ACTION;
  const key = event.key || `${event.kind}:${now}`;
  const spent = live.hits?.[key] ?? 0;
  const take = Math.max(0, cap - spent);
  return { hits: take ? [{ wp: matched[0].id, pips: take }] : [], key, take, revealed };
}

/** Apply a decision to a live state (pure: returns a new one). `id` names the log entry. */
export function applyHits(live, decision, { now = Date.now(), id = String(now), by = "auto", note = "" } = {}) {
  const next = cloneLive(live);
  for (const wp of decision.revealed ?? []) next.lastHit[wp] = now;
  if (!decision.take) return next;
  next.hits[decision.key] = (next.hits[decision.key] ?? 0) + decision.take;
  const keys = Object.keys(next.hits);
  for (const k of keys.slice(0, Math.max(0, keys.length - HITS_MAX))) delete next.hits[k];
  for (const h of decision.hits) next.log.push({ id, at: now, wp: h.wp, pips: h.pips, key: decision.key, by, revealed: true, note });
  next.log = next.log.slice(-LOG_MAX);
  return next;
}

/** A GM's press on a weak point: any number of pips, no cap, always revealing it. */
export function gmHit(profile, wpId, pips) {
  const wp = profile.weakPoints.find((w) => w.id === wpId);
  if (!wp) return { hits: [], key: "", take: 0, revealed: [] };
  const n = Math.max(1, Math.min(40, Math.trunc(Number(pips)) || 1));
  return { hits: [{ wp: wp.id, pips: n }], key: `gm:${wp.id}:${Date.now()}`, take: n, revealed: [wp.id] };
}

/** The gauge after a number of pips is taken (never below 0) or given back (never above max). */
export function gaugeAfter(gauge, delta) {
  if (!gauge) return null;
  const max = Math.max(1, gauge.max);
  return { max, value: Math.min(max, Math.max(0, gauge.value - delta)) };
}

/* ── States ──────────────────────────────────────────────────────────── */

/** An ability was used: the states it sets switch on. */
export function statesAfterUse(profile, live, abilityName, turnKey) {
  const a = abilityFor(profile, abilityName);
  if (!a?.sets.length) return null;
  const next = cloneLive(live);
  for (const s of a.sets) next.states[s] = { since: turnKey };
  return next;
}

/**
 * A turn boundary: states that end there switch off. `boundary` is
 * "turn-start" or "turn-end" of the solo's own turn, or "round-end". A state
 * switched on during this very turn does not end at this turn's end
 * (`since === turnKey`), so "until the end of its next turn" holds when it was
 * set on another creature's turn and not before.
 */
export function statesAtBoundary(profile, live, boundary, turnKey = "") {
  const ends = new Map(profile.states.map((s) => [s.id, s.ends]));
  const next = cloneLive(live);
  let changed = false;
  for (const [id, v] of Object.entries(next.states)) {
    if (ends.get(id) !== boundary) continue;
    if (boundary === "turn-end" && v.since === turnKey) continue;
    delete next.states[id];
    changed = true;
  }
  return changed ? next : null;
}

export function toggleState(live, stateId, on, turnKey = "") {
  const next = cloneLive(live);
  if (on) next.states[stateId] = { since: turnKey };
  else delete next.states[stateId];
  return next;
}

/* ── Recharge ────────────────────────────────────────────────────────── */

/**
 * The die an ability recharges on now: the profile's, or the last entered
 * phase that changed it (Second Bloom: 1d4 → 1d2).
 */
export function effectiveDie(profile, applied, abilityId) {
  let die = profile.abilities.find((a) => a.id === abilityId)?.recharge ?? "";
  const entered = new Set((applied ?? []).map((e) => e.phase));
  for (const ph of profile.phases) {
    if (!entered.has(ph.id)) continue;
    for (const r of ph.changes.recharge) if (slug(r.ability) === abilityId) die = normalizeDie(r.die) || die;
  }
  return die;
}

/** The gauge's size now: the profile's, or the last entered phase that changed it. */
export function effectivePips(profile, applied) {
  let pips = profile.gauge?.pips ?? 0;
  const entered = new Set((applied ?? []).map((e) => e.phase));
  for (const ph of profile.phases) if (entered.has(ph.id) && ph.changes.gauge) pips = ph.changes.gauge.pips;
  return pips;
}

/** Start a recharge: rolled `n` on `die` in round `round`; usable again from its turn in round + n. */
export function startRecharge(live, abilityId, { round, rolled, die }) {
  const next = cloneLive(live);
  next.recharge[abilityId] = { ready: Math.max(0, Math.trunc(round) + Math.max(1, Math.trunc(rolled))), rolled: Math.trunc(rolled), die };
  return next;
}

/** Rounds left on a recharge (at least 1 while it is recharging), or 0 when it is ready. */
export function roundsLeft(entry, round) {
  if (!entry) return 0;
  return Math.max(1, entry.ready - Math.trunc(round));
}

/** At the start of its turn: which recharges come back. Returns { live, ready: [abilityId] } or null. */
export function rechargesAtTurnStart(live, round) {
  const ready = Object.entries(live.recharge).filter(([, e]) => Math.trunc(round) >= e.ready).map(([id]) => id);
  if (!ready.length) return null;
  const next = cloneLive(live);
  for (const id of ready) delete next.recharge[id];
  return { live: next, ready };
}

/* ── Legendary actions ──────────────────────────────────────────────── */

/**
 * The pool as it stands. `left` is null until the first refresh (a fresh
 * combatant has its full pool). `blockers` is what the creature has on it:
 * { broken, conditions: [slug] }.
 */
export function legendaryState(profile, live, { broken = false, conditions = [] } = {}) {
  const leg = profile.legendary;
  if (!leg) return null;
  const pool = leg.pool;
  const left = live.legendary.left === null ? pool : Math.min(pool, live.legendary.left);
  const have = new Set(conditions.map(slug));
  const blockedBy = leg.blocked.find((b) => (b === "broken" ? broken : have.has(b))) ?? null;
  return { pool, left, blockedBy };
}

/** The solo's turn starts: the pool refreshes. What was left just before is kept as `carry` for the turn that just ended. */
export function refreshLegendary(profile, live, turnKey) {
  if (!profile.legendary) return null;
  if (live.legendary.refreshed === turnKey) return null;
  const next = cloneLive(live);
  const before = live.legendary.left === null ? profile.legendary.pool : live.legendary.left;
  next.legendary = { ...next.legendary, left: profile.legendary.pool, carry: before, refreshed: turnKey };
  return next;
}

/**
 * Can it spend one now, at the end of the turn `endedKey`? Once per other
 * creature's turn, never for its own turn. When its own turn (`ownTurnKey`)
 * has just begun and the pool has already refreshed for it, the spend is
 * from the pool as it stood before the refresh (`carry`): the rules spend it
 * at the end of the previous turn, before the refresh, so it must not cost
 * the new round's pool. Before that refresh lands the pool still is the old
 * one, and a carry kept from an earlier round is never read.
 */
export function canSpendLegendary(profile, live, { endedKey, endedIsSelf = false, ownTurnKey = null, broken = false, conditions = [] } = {}) {
  const st = legendaryState(profile, live, { broken, conditions });
  if (!st) return { ok: false, reason: "none" };
  if (endedIsSelf) return { ok: false, reason: "own-turn" };
  if (st.blockedBy) return { ok: false, reason: st.blockedBy };
  if (live.legendary.spent.includes(endedKey)) return { ok: false, reason: "spent" };
  const fromCarry = !!ownTurnKey && live.legendary.refreshed === ownTurnKey && live.legendary.carry !== null;
  const left = fromCarry ? live.legendary.carry : st.left;
  if (left <= 0) return { ok: false, reason: "empty" };
  return { ok: true, reason: null, left, fromCarry };
}

export function spendLegendary(profile, live, { endedKey, fromCarry = false }) {
  const next = cloneLive(live);
  const pool = profile.legendary?.pool ?? 0;
  if (fromCarry) next.legendary.carry = Math.max(0, (next.legendary.carry ?? 0) - 1);
  else next.legendary.left = Math.max(0, (next.legendary.left === null ? pool : next.legendary.left) - 1);
  next.legendary.spent = [...next.legendary.spent, endedKey].slice(-12);
  return next;
}

/* ── Phases ──────────────────────────────────────────────────────────── */

/** The HP a phase starts at (an HP value, or a share of the maximum, rounded down). */
export function phaseThreshold(phase, maxHp) {
  if (phase.at.kind === "hp") return phase.at.value;
  if (phase.at.kind === "percent") return Math.floor((Math.max(0, maxHp) * phase.at.value) / 100);
  return null;
}

/**
 * Phases an HP change makes due: `enter` (first at or below its threshold, not
 * entered yet) and `leave` (a reversible phase back above it). Only from a
 * drop for `enter` and a rise for `leave`, so a phase the GM undid is not
 * re-entered by the next unrelated update while it sits below the threshold.
 */
export function phasesDue(profile, applied, { before, after, max }) {
  const entered = new Set((applied ?? []).map((e) => e.phase));
  const enter = [];
  const leave = [];
  for (const ph of profile.phases) {
    const t = phaseThreshold(ph, max);
    if (t === null) continue;
    if (!entered.has(ph.id) && after <= t && before > t) enter.push(ph.id);
    if (entered.has(ph.id) && ph.reversible && after > t && before <= t) leave.push(ph.id);
  }
  return { enter, leave };
}

/**
 * The plan that enters a phase on an actor, and the record that undoes it.
 * `snap` is what the plan reads off the actor:
 *   { speed: { value, otherSpeeds: [{ type, value }] }, hp: { value, max },
 *     items: [{ id, name, type, traits: [..] }], dormant: { [slug]: source } }
 * Returns { update, items: [{ _id, traits }], create: [source], remove: [id],
 *           inverse: { update, items, removed: [source] }, warnings }.
 * `create` ids are filled in by the store after creation (`inverse.created`).
 */
export function phasePlan(phase, snap) {
  const c = phase.changes;
  const update = {};
  const inverse = { update: {}, items: [], removed: [], created: [] };
  const warnings = [];
  for (const sp of c.speed) {
    if (sp.type === "land") {
      update["system.attributes.speed.value"] = sp.value;
      inverse.update["system.attributes.speed.value"] = snap.speed?.value ?? 25;
    } else {
      // A speed of 0 takes that movement away ("can no longer fly").
      let others = (update["system.attributes.speed.otherSpeeds"] ?? snap.speed?.otherSpeeds ?? []).map((o) => ({ ...o }));
      const at = others.findIndex((o) => slug(o.type) === sp.type);
      if (sp.value === 0) others = others.filter((o) => slug(o.type) !== sp.type);
      else if (at >= 0) others[at] = { ...others[at], value: sp.value };
      else others.push({ type: sp.type, value: sp.value });
      if (!("system.attributes.speed.otherSpeeds" in inverse.update)) inverse.update["system.attributes.speed.otherSpeeds"] = (snap.speed?.otherSpeeds ?? []).map((o) => ({ ...o }));
      update["system.attributes.speed.otherSpeeds"] = others;
    }
  }
  if (c.hp !== null) {
    update["system.attributes.hp.value"] = Math.min(c.hp, snap.hp?.max ?? c.hp);
    inverse.update["system.attributes.hp.value"] = snap.hp?.value ?? 0;
  }
  const items = [];
  for (const r of c.reach) {
    const item = (snap.items ?? []).find((i) => i.type === "melee" && slug(i.name) === slug(r.strike));
    if (!item) { warnings.push(`no Strike named "${r.strike}"`); continue; }
    const traits = (item.traits ?? []).filter((t) => !/^reach-\d+$/.test(t));
    if (r.value > 5) traits.push(`reach-${r.value}`);
    items.push({ _id: item.id, "system.traits.value": traits });
    inverse.items.push({ _id: item.id, "system.traits.value": [...(item.traits ?? [])] });
  }
  const create = [];
  for (const name of c.enable) {
    const src = snap.dormant?.[slug(name)];
    if (!src) { warnings.push(`no dormant ability named "${name}"`); continue; }
    if ((snap.items ?? []).some((i) => slug(i.name) === slug(name))) continue;
    create.push(src);
  }
  const remove = [];
  for (const name of c.disable) {
    const named = (snap.items ?? []).filter((i) => slug(i.name) === slug(name));
    const item = named.find((i) => i.type !== "melee") ?? named[0];
    if (!item) { warnings.push(`no ability named "${name}"`); continue; }
    remove.push(item.id);
    if (item.source) inverse.removed.push(item.source);
  }
  return { update, items, create, remove, inverse, warnings };
}

/** The applied entry a plan records: what undoing it needs, and nothing else. */
export function appliedEntry(phase, plan, { at = Date.now(), round = 0 } = {}) {
  return { phase: phase.id, at, round, inverse: plan.inverse };
}

/** Normalize the applied list read off an actor. */
export function normalizeApplied(raw) {
  return (Array.isArray(raw) ? raw : []).map((e) => {
    if (!e || typeof e !== "object" || typeof e.phase !== "string" || !e.phase) return null;
    const inv = e.inverse && typeof e.inverse === "object" ? e.inverse : {};
    return {
      phase: slug(e.phase), at: Number(e.at) || 0, round: Math.trunc(Number(e.round) || 0),
      inverse: {
        update: inv.update && typeof inv.update === "object" ? inv.update : {},
        items: Array.isArray(inv.items) ? inv.items.filter((i) => i && typeof i._id === "string") : [],
        removed: Array.isArray(inv.removed) ? inv.removed.filter((s) => s && typeof s === "object") : [],
        created: Array.isArray(inv.created) ? inv.created.filter((s) => typeof s === "string") : [],
        gauges: Array.isArray(inv.gauges)
          ? inv.gauges.filter((g) => g && typeof g.id === "string").map((g) => ({ id: g.id, max: Math.max(1, Math.trunc(Number(g.max) || 1)), value: Math.max(0, Math.trunc(Number(g.value) || 0)) }))
          : [],
      },
    };
  }).filter(Boolean);
}

export const turnKeyOf = (round, combatantId) => `${Math.trunc(Number(round) || 0)}:${combatantId ?? ""}`;
