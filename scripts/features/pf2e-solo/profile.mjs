/**
 * Solo Monsters — the profile: the authored setup of one solo creature.
 *
 * Pure (no `game`, no `foundry`), so the importer, the check tool and the
 * preview all read it. A profile is stored on the actor (`solo.profile`) and
 * is only ever read back through `normalizeProfile`, so a hand-edited flag or
 * an older version can never hand the rest of the feature a field it does not
 * expect.
 *
 *   {
 *     v: 1,
 *     gauge:      { pips } | null,
 *     weakPoints: [{ id, name, icon, hint, reveal, triggers: [{ kind, value }], while: [stateId] }],
 *     states:     [{ id, name, public, ends, hint }],
 *     abilities:  [{ id, name, recharge, sets: [stateId] }],
 *     legendary:  { pool, blocked: [..], options: [{ id, kind, label, ref, penalty }] } | null,
 *     phases:     [{ id, name, at: { kind, value }, reversible, changes }],
 *     xpFactor:   1 | 2 | 3,
 *   }
 *
 * Ids are slugs of the names. Everything that points at something else
 * (a weak point's `while`, an ability's `sets`) points by id, and an id with
 * nothing behind it is dropped here rather than read as "always".
 */

import {
  BLOCKERS, DEFAULT_BLOCKERS, ICONS, KIND_ICON, MOVES, OPTION_KINDS, PHASE_AT, STATE_ENDS, STRIKE_FILTERS, TRIGGER_KINDS,
} from "./constants.mjs";

export const PROFILE_VERSION = 1;

export function slug(value) {
  return String(value ?? "").trim().toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

const str = (v, max = 400) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const int = (v, lo, hi, d) => {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
const arr = (v) => (Array.isArray(v) ? v : []);
const DIE_RE = /^(\d{1,2})d(\d{1,3})$/;

/** A recharge die as `NdM`, or "" when it is not one. */
export function normalizeDie(value) {
  const m = String(value ?? "").trim().toLowerCase().replace(/\s+/g, "").match(DIE_RE);
  if (!m) return "";
  const n = Number(m[1]);
  const f = Number(m[2]);
  return n >= 1 && f >= 1 ? `${n}d${f}` : "";
}

/** One trigger, or null. */
export function normalizeTrigger(raw) {
  if (!raw || typeof raw !== "object") return null;
  const kind = TRIGGER_KINDS.includes(raw.kind) ? raw.kind : null;
  if (!kind) return null;
  if (kind === "manual") return { kind, value: "" };
  let value = slug(raw.value);
  if (kind === "strike") value = STRIKE_FILTERS.includes(value) ? value : "any";
  if (!value) return null;
  return { kind, value };
}

function uniqueIds(list) {
  const seen = new Set();
  return list.filter((entry) => entry.id && !seen.has(entry.id) && seen.add(entry.id));
}

function normalizeState(raw) {
  const name = str(raw?.name, 80);
  const id = slug(raw?.id || name);
  if (!id) return null;
  return {
    id,
    name: name || id,
    public: raw?.public === true,
    ends: STATE_ENDS.includes(raw?.ends) ? raw.ends : "manual",
    hint: str(raw?.hint),
  };
}

function normalizeWeakPoint(raw, stateIds) {
  const name = str(raw?.name, 80);
  const id = slug(raw?.id || name);
  if (!id) return null;
  const triggers = arr(raw?.triggers).map(normalizeTrigger).filter(Boolean);
  const first = triggers[0];
  const fallbackIcon = first?.kind === "damage" && ICONS[first.value] ? first.value : KIND_ICON[first?.kind] ?? "star";
  const icon = ICONS[slug(raw?.icon)] ? slug(raw.icon) : fallbackIcon;
  return {
    id,
    name: name || id,
    icon,
    hint: str(raw?.hint),
    reveal: str(raw?.reveal),
    triggers: triggers.length ? triggers : [{ kind: "manual", value: "" }],
    while: arr(raw?.while).map(slug).filter((s) => stateIds.has(s)),
  };
}

function normalizeAbility(raw, stateIds) {
  const name = str(raw?.name, 120);
  const id = slug(raw?.id || name);
  if (!id) return null;
  const recharge = normalizeDie(raw?.recharge);
  const sets = arr(raw?.sets).map(slug).filter((s) => stateIds.has(s));
  if (!recharge && !sets.length) return null;
  return { id, name: name || id, recharge, sets };
}

function normalizeOption(raw) {
  const kind = OPTION_KINDS.includes(raw?.kind) ? raw.kind : null;
  if (!kind) return null;
  const label = str(raw?.label, 80);
  const ref = str(raw?.ref, 120);
  if (kind === "move" && !MOVES.includes(slug(ref))) return null;
  if (kind !== "move" && !ref) return null;
  const penalty = kind === "strike" ? int(raw?.penalty, -20, 0, -5) : 0;
  const id = slug(raw?.id || `${kind}-${ref}`);
  return { id, kind, label: label || ref, ref: kind === "move" ? slug(ref) : ref, penalty };
}

function normalizeLegendary(raw) {
  if (!raw || typeof raw !== "object") return null;
  const pool = int(raw.pool, 0, 9, 0);
  if (!pool) return null;
  const blocked = raw.blocked === undefined
    ? [...DEFAULT_BLOCKERS]
    : [...new Set(arr(raw.blocked).map(slug).filter((b) => BLOCKERS.includes(b)))];
  const options = uniqueIds(arr(raw.options).map(normalizeOption).filter(Boolean));
  return { pool, blocked, options };
}

function normalizeChanges(raw) {
  const c = raw && typeof raw === "object" ? raw : {};
  const speed = arr(c.speed)
    .map((s) => ({ type: slug(s?.type) || "land", value: int(s?.value, 0, 999, -1) }))
    .filter((s) => s.value >= 0);
  const reach = arr(c.reach)
    .map((r) => ({ strike: str(r?.strike, 120), value: int(r?.value, 0, 200, -1) }))
    .filter((r) => r.strike && r.value >= 0);
  const recharge = arr(c.recharge)
    .map((r) => ({ ability: str(r?.ability, 120), die: normalizeDie(r?.die) }))
    .filter((r) => r.ability && r.die);
  const gauge = c.gauge && typeof c.gauge === "object" && int(c.gauge.pips, 1, 40, 0)
    ? { pips: int(c.gauge.pips, 1, 40, 1), refill: c.gauge.refill === true }
    : null;
  const hp = c.hp === null || c.hp === undefined || c.hp === "" ? null : int(c.hp, 0, 99999, null);
  const enable = [...new Set(arr(c.enable).map((n) => str(n, 120)).filter(Boolean))];
  const disable = [...new Set(arr(c.disable).map((n) => str(n, 120)).filter(Boolean))];
  return { speed, reach, recharge, gauge, hp, enable, disable };
}

function normalizePhase(raw) {
  const name = str(raw?.name, 80);
  const id = slug(raw?.id || name);
  if (!id) return null;
  const kind = PHASE_AT.includes(raw?.at?.kind) ? raw.at.kind : "manual";
  const value = kind === "hp" ? int(raw.at.value, 0, 99999, 0) : kind === "percent" ? int(raw.at.value, 0, 100, 50) : 0;
  return { id, name: name || id, at: { kind, value }, reversible: raw?.reversible === true, changes: normalizeChanges(raw?.changes) };
}

/** A profile with nothing in it. */
export function emptyProfile() {
  return { v: PROFILE_VERSION, gauge: null, weakPoints: [], states: [], abilities: [], legendary: null, phases: [], xpFactor: 1 };
}

/** The one reader of a stored profile. Total: anything goes in, a profile comes out. */
export function normalizeProfile(raw) {
  const out = emptyProfile();
  if (!raw || typeof raw !== "object") return out;
  out.states = uniqueIds(arr(raw.states).map(normalizeState).filter(Boolean));
  const stateIds = new Set(out.states.map((s) => s.id));
  const pips = int(raw.gauge?.pips, 0, 40, 0);
  out.gauge = pips ? { pips } : null;
  out.weakPoints = uniqueIds(arr(raw.weakPoints).map((w) => normalizeWeakPoint(w, stateIds)).filter(Boolean));
  out.abilities = uniqueIds(arr(raw.abilities).map((a) => normalizeAbility(a, stateIds)).filter(Boolean));
  out.legendary = normalizeLegendary(raw.legendary);
  out.phases = uniqueIds(arr(raw.phases).map(normalizePhase).filter(Boolean));
  out.xpFactor = int(raw.xpFactor, 1, 3, 1);
  return out;
}

/** Does this profile make the creature a solo (anything this feature acts on)? */
export function isSoloProfile(profile) {
  const p = profile ?? emptyProfile();
  return !!(p.gauge || p.weakPoints.length || p.states.length || p.abilities.length || p.legendary || p.phases.length || p.xpFactor > 1);
}

/** Read the profile off an actor (the flag, normalized). Needs only `getFlag`, so it runs on fixtures. */
export function readProfile(actor, scope = "gluniverse-foundry-modules") {
  try {
    return normalizeProfile(actor?.getFlag?.(scope, "solo.profile") ?? actor?.flags?.[scope]?.["solo.profile"] ?? actor?.flags?.[scope]?.solo?.profile);
  } catch {
    return emptyProfile();
  }
}

/**
 * Flatfinder's XP factor for a solo (`XP: ×2` in the import): how many
 * creatures of its level it is priced as. 1 for everything else.
 */
export function soloXpFactor(actor) {
  return readProfile(actor).xpFactor;
}

/** The ability entry a name or item points at, by id (slug of its name). */
export function abilityFor(profile, nameOrSlug) {
  const id = slug(nameOrSlug);
  return profile.abilities.find((a) => a.id === id) ?? null;
}

/** Every ability name some phase brings in: kept dormant until that phase. */
export function phaseEnabledNames(profile, { except = [] } = {}) {
  const skip = new Set(except);
  return [...new Set(profile.phases.filter((p) => !skip.has(p.id)).flatMap((p) => p.changes.enable))];
}
