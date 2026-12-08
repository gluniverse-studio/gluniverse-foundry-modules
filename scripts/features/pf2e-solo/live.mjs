/**
 * Solo Monsters — one fight's live state (combatant flag `solo.live`).
 *
 *   {
 *     v: 1,
 *     states:    { [stateId]: { since } },            on, and since which turn key
 *     recharge:  { [abilityId]: { ready, rolled, die } }, recharging until round `ready`
 *     legendary: { left, carry, refreshed, spent: [turnKey] },
 *     hits:      { [actionKey]: pips },               pips each action has taken (the cap)
 *     lastHit:   { [weakPointId]: ms },              when each weak point was last hit
 *     log:       [{ id, at, wp, pips, key, by, revealed }],
 *   }
 *
 * The gauge itself is the rail's (`init.breakGauge` on the same combatant).
 * Pure: read back only through `normalizeLive`.
 */

import { HITS_MAX, LOG_MAX } from "./constants.mjs";
import { normalizeDie, slug } from "./profile.mjs";

export const LIVE_VERSION = 1;

const int = (v, lo, hi, d) => {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const str = (v, max = 120) => (typeof v === "string" ? v.slice(0, max) : "");

export function emptyLive() {
  return { v: LIVE_VERSION, states: {}, recharge: {}, legendary: { left: null, carry: null, refreshed: "", spent: [] }, hits: {}, lastHit: {}, log: [] };
}

/** The one reader of a stored live state. */
export function normalizeLive(raw) {
  const out = emptyLive();
  const r = obj(raw);
  for (const [id, v] of Object.entries(obj(r.states))) {
    const k = slug(id);
    if (k) out.states[k] = { since: str(obj(v).since, 40) };
  }
  for (const [id, v] of Object.entries(obj(r.recharge))) {
    const k = slug(id);
    const e = obj(v);
    if (k && Number.isFinite(Number(e.ready))) out.recharge[k] = { ready: int(e.ready, 0, 99999, 0), rolled: int(e.rolled, 0, 999, 0), die: normalizeDie(e.die) };
  }
  const l = obj(r.legendary);
  out.legendary = {
    left: l.left === null || l.left === undefined ? null : int(l.left, 0, 9, 0),
    carry: l.carry === null || l.carry === undefined ? null : int(l.carry, 0, 9, 0),
    refreshed: str(l.refreshed, 40),
    spent: Array.isArray(l.spent) ? l.spent.filter((s) => typeof s === "string").slice(-12) : [],
  };
  const hits = Object.entries(obj(r.hits)).filter(([k]) => typeof k === "string" && k).slice(-HITS_MAX);
  for (const [k, v] of hits) out.hits[k] = int(v, 0, 9, 0);
  for (const [id, v] of Object.entries(obj(r.lastHit))) if (slug(id)) out.lastHit[slug(id)] = int(v, 0, Number.MAX_SAFE_INTEGER, 0);
  out.log = (Array.isArray(r.log) ? r.log : []).map((e) => {
    const x = obj(e);
    const id = str(x.id, 40);
    const wp = slug(x.wp);
    if (!id) return null;
    return {
      id, wp, at: int(x.at, 0, Number.MAX_SAFE_INTEGER, 0), pips: int(x.pips, -40, 40, 0),
      key: str(x.key, 120), by: x.by === "gm" ? "gm" : "auto", revealed: x.revealed === true, note: str(x.note, 160),
    };
  }).filter(Boolean).slice(-LOG_MAX);
  return out;
}

/** A copy safe to change and write back. */
export const cloneLive = (live) => normalizeLive(JSON.parse(JSON.stringify(live ?? emptyLive())));
