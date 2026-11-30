/**
 * PF2e HUD — the Medic: Battle Medicine as its own thing on the rail.
 *
 * Any character with the Battle Medicine feat gets it, whatever their class
 * (in the Aegis Fallen party a monk and an exemplar both carry it), so it is
 * not a class kit: a bar of its own over the deck and a patients drawer
 * (view.mjs MEDICBAR, MEDICDRAWER). This is its model. Pure: the host hands
 * the actor, the party, the targeted actor, the rows Trueworld rolls when it
 * runs, and gets back what the view draws.
 *
 *   rows      one per rank the healer holds: DC, healing, critical, the
 *             chance to meet the DC. Trueworld's when it runs (its DC; its
 *             table under its PC rules), else PF2e's own, Medic Dedication's
 *             bonus and Magic Hands in either. Null while Breath and Blood
 *             owns Treat Wounds: its window decides.
 *   rank      the rank a press rolls: the one the player picked, else the
 *             highest DC met at least half the time (core/pf2e-medicine.mjs
 *             pickRank).
 *   patients  the party (the healer last), each with where they stand with
 *             THIS healer's Battle Medicine ("ready", "immune", "bypass" when
 *             Medic Dedication can treat them anyway) and whether Treat Wounds
 *             would find them immune.
 *             Each also carries `bonus` (the Hit Points their own feats add:
 *             Robust Health, Godless Healing; PF2e applies them) and `hour`
 *             (Battle Medicine leaves them immune for an hour, not a day).
 *   target    the patient the bar's press treats: the user's target, party
 *             or not (an NPC is a patient only while targeted, listed after the party).
 *   visit     Doctor's Visitation (Stride, then Battle Medicine), when held.
 */

import * as M from "../../core/pf2e-medicine.mjs";

const list = (v) => (Array.isArray(v) ? v : v ? Array.from(v) : []);
const num = (v, d = null) => (v === null || v === undefined || v === "" || !Number.isFinite(+v) ? d : +v);
const itemsOf = (actor) => list(actor?.items?.contents ?? actor?.items);
const featOf = (actor, slug) => itemsOf(actor).find((i) => (i?.type === "feat" || i?.type === "action") && M.featMatches(i.slug ?? i.system?.slug, slug)) ?? null;
const costOf = (i) => (i?.system?.actionType?.value === "action" ? num(i.system?.actions?.value, 1) : i?.system?.actionType?.value === "reaction" ? "r" : i?.system?.actionType?.value === "free" ? "f" : null);

/** The character's Medicine modifier, as PF2e prepared it. */
export const medicineMod = (actor) => num(actor?.skills?.medicine?.mod ?? actor?.skills?.medicine?.totalModifier ?? actor?.system?.skills?.medicine?.totalModifier ?? actor?.system?.skills?.medicine?.value, 0);

/** PF2e's own rows for this healer (no Trueworld). */
export function pf2eRowsFor(actor) {
  return M.pf2eTreatRows({ rank: M.medicineRank(actor), medic: M.hasFeat(actor, "medic-dedication"), magicHands: M.hasFeat(actor, "magic-hands"), level: num(actor?.level ?? actor?.system?.details?.level?.value, 0) });
}

/**
 * The Medic model, or null for a character without Battle Medicine.
 * @param {object} actor  the healer (a PF2e character)
 * @param {{ party?: object[], target?: object|null, rows?: object[]|null, owner?: string|null, pick?: number|null, suite?: string }} o
 */
export function medicOf(actor, { party = [], target = null, rows = null, owner = null, pick = null, suite, mod: given = null, face = null } = {}) {
  if (actor?.type !== "character") return null;
  const bm = featOf(actor, "battle-medicine");
  if (!bm) return null;
  /* the modifier PF2e rolls Battle Medicine with (the host's actionMod: the toolkit counts), else the skill's */
  const mod = Number.isFinite(given) ? given : medicineMod(actor);
  const opts = suite ? { suite } : {};
  const rs = owner ? null : list(rows ?? pf2eRowsFor(actor)).map((r) => ({ rank: r.rank, key: r.key ?? M.RANKS[r.rank], dc: r.dc, formula: r.formula, critical: r.critical, chance: M.successChance(mod, r.dc) }));
  const rank = rs?.length ? (rs.find((r) => r.rank === pick)?.rank ?? M.pickRank(rs, mod)) : null;
  const seen = new Set();
  const people = [...list(party), actor].filter((p) => p && !seen.has(p.id) && seen.add(p.id));
  /* how the viewer may see a patient (the host's patientFace: a hidden name stays hidden) */
  const shown = (p) => { const f = face?.(p); return { name: f?.name ?? p.name ?? "", img: f ? f.img ?? null : p.img ?? null }; };
  const patientOf = (p) => {
    const bonus = M.healingBonus(p);
    return {
      id: p.id, ...shown(p),
      ...(p === actor || p.id === actor.id ? { self: true } : {}),
      ...(target && p.id === target.id ? { target: true } : {}),
      ...(p.type && p.type !== "character" ? { npc: true } : {}),
      state: M.bmState(p, actor, opts),
      ...(M.twImmunity(p) ? { tw: true } : {}),
      ...(bonus ? { bonus } : {}),
      ...(M.bmDuration(p).unit === "hours" ? { hour: true } : {}),
    };
  };
  const patients = people.map(patientOf);
  /* a creature outside the party (an NPC ally, a prisoner, a foe the healer
     chooses to save) is a patient only while targeted, after the party */
  let aimed = target ? patients.find((p) => p.id === target.id) ?? null : null;
  if (target && !aimed) { aimed = patientOf(target); patients.push(aimed); }
  const visit = featOf(actor, "doctors-visitation");
  return {
    id: bm.id, cost: costOf(bm) ?? 1, mod, rank: M.medicineRank(actor),
    rows: rs, pick: rank, owner: owner ?? null,
    bypass: M.medicBypass(actor),
    patients, target: aimed,
    ...(visit ? { visit: { id: visit.id, cost: costOf(visit) ?? 1 } } : {}),
  };
}

/** The row a press rolls at, or null (Breath and Blood's window decides). */
export const pickedRow = (m) => m?.rows?.find((r) => r.rank === m.pick) ?? null;

/** The next rank the bar's rank chip steps to (wrapping), or null. */
export const nextRank = (m) => {
  const rs = m?.rows ?? [];
  if (rs.length < 2) return null;
  const i = rs.findIndex((r) => r.rank === m.pick);
  return rs[(i + 1) % rs.length].rank;
};
