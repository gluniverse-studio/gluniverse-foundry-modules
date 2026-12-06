/**
 * PF2e HUD — Trauma, as the rail reads it.
 *
 * The Trauma feature keeps a character's Trauma and the ceiling their Hit
 * Points can recover to. The rail shows both and decides neither: every
 * number here is the feature's own, read through `trauma/vitality.mjs`
 * (`source`), which the host loads lazily and only while that feature is
 * enabled. With no source, or one that is not `live()` yet (the GM ticked
 * Trauma and has not reloaded, so nothing holds its ceiling), the answers are
 * null and the rail is exactly what it was.
 *
 * Nothing here is GM-only. A Trauma is posted to the whole table, and the
 * rail a character's numbers are drawn on is their own (or the GM's read of
 * it); the rail never mounts on the stream login.
 *
 * Pure: plain data in, plain data out, so the readers in read.mjs stay pure
 * and the check drives this with the real Trauma module under Node.
 */

/** The suite feature whose numbers these are. */
export const TRAUMA_FEATURE = "trauma";

/**
 * A character's Trauma for the rail, or null (no source, or not a character:
 * an NPC carries none).
 *
 * `base`, `drainedMax` and `ceiling` are the meter's marks: the whole
 * maximum, after Drained, and after Trauma. `event` is the newest logged
 * Trauma, with `severe` true when it was a Severe Blow and `after` the ids
 * logged before it (how `momentsOf` tells a new event from an old one).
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
