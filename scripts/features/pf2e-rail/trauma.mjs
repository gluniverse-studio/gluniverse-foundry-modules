/**
 * PF2e HUD — Trueworld's Trauma, as the rail reads it.
 *
 * Trueworld keeps a character's Trauma and the ceiling their Hit Points can
 * recover to. The rail shows both and decides neither: every number here is
 * Trueworld's own, read through `trueworld/vitality.mjs` (`source`), which the
 * host loads lazily and only while that feature is enabled. With no source,
 * or one that is not `live()` yet (the GM ticked Trueworld and has not
 * reloaded, so nothing holds its ceiling), the answers are null and the rail
 * is exactly what it was.
 *
 * Nothing here is GM-only. Trueworld posts a Trauma to the whole table, and
 * the rail a character's numbers are drawn on is their own (or the GM's read
 * of it); the rail never mounts on the stream login.
 *
 * Pure: plain data in, plain data out, so the readers in read.mjs stay pure
 * and the check drives this with the real Trueworld module under Node.
 */

/** The suite feature whose numbers these are. */
export const TRAUMA_FEATURE = "trueworld";

/**
 * A character's Trauma for the rail, or null (no source, or not a character:
 * an NPC carries none).
 *
 * `base`, `drainedMax` and `ceiling` are present only while Trueworld's
 * Bounded Vitality sets the character's Hit Points; without them the meter
 * stays PF2e's and only the pips are drawn. `event` is the newest logged
 * Trauma, with `severe` true when it was a Severe Blow and `after` the ids
 * logged before it (how `momentsOf` tells a new event from an Undo).
 */
export function traumaOf(source, actor) {
  const v = source?.live?.() ? source.pcVitality(actor) : null;
  if (!v) return null;
  const sealed = Number(v.base) > 0 && v.ceiling != null;
  return {
    trauma: v.trauma, doomed: v.traumaDoomed, drained: v.drained, tone: v.tone, penalty: !!v.penalty,
    track: source.TRAUMA_TRACK.map((p) => ({ zone: !!p.zone })),
    ...(sealed ? { base: v.base, drainedMax: v.drainedMax, ceiling: v.ceiling } : {}),
    event: v.event ? { id: v.event.id, after: [...(v.event.after ?? [])], severe: v.event.reason === source.TRAUMA_REASONS.severeBlow } : null,
  };
}

/**
 * Trueworld's Treat Wounds by PF2e proficiency rank (index 1 to 4; 0 is
 * untrained and null): `{ dc, formula, critical }` per rank. With the healer
 * (`actor`) it is that healer's (`treatWoundsFor`: Trueworld's DC always,
 * its table with their Medic Dedication while its PC rules are on, PF2e's
 * healing when they are off); without one, the bare table, null while the PC
 * rules are off.
 */
export function treatOf(source, actor = null) {
  if (!source?.live?.()) return null;
  if (actor && typeof source.treatWoundsFor === "function") {
    const out = [null, null, null, null, null];
    for (const r of source.treatWoundsFor(actor) ?? []) out[r.rank] = { dc: r.dc, formula: r.formula, critical: r.critical };
    return out.some(Boolean) ? out : null;
  }
  const rows = [0, 1, 2, 3, 4].map((rank) => {
    const r = rank ? source.treatWoundsAt(rank) : null;
    return r ? { dc: r.dc, formula: r.formula, critical: r.critical } : null;
  });
  return rows.some(Boolean) ? rows : null;
}
