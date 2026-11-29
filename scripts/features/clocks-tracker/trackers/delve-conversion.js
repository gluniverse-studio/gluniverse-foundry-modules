/**
 * Delving mode's resources, converted once into Resource Trackers pools.
 *
 * Delving was removed (docs/adr/0017-tension-clock-replaces-delving.md). A delve
 * resource was a staged dice pool (torches burning down, corruption rising)
 * rolled every turn; a Resource Trackers pool is the same depleting pool, rolled
 * by hand. So each resource becomes one pool holding where it stood: the dice of
 * its current stage, with as many left as it had, named for the resource and
 * that stage, shown to players only if the resource was. The stage ladder and
 * its atmospheres are not carried over; a pool has neither.
 *
 * The conversion runs on the active GM's client only, writes through
 * `TrackerStore` (injected here as `createPool`), and records a marker so it
 * never runs twice. A world with no stored delve data, or none with resources,
 * is left exactly as it is: nothing is written, not even the marker. The old
 * delve data itself is never changed.
 *
 * PURE: no `game`, no `foundry`, no DOM. The collaborators are injected so the
 * check tool can drive it under plain Node.
 */

import { clamp, toInt } from "../../../core/util.mjs";

const text = (v) => (typeof v === "string" ? v.trim() : "");

/**
 * The pools a stored delve config converts to, in order: one per resource.
 * Malformed or missing data converts to nothing.
 * @param {any} delve  the raw `ct.delving` world setting
 * @returns {object[]}  pool fields for `TrackerStore.create("pool", …)`
 */
export function poolsFromDelve(delve) {
  const resources = Array.isArray(delve?.resources) ? delve.resources : [];
  const pools = [];
  for (const r of resources) {
    if (!r || typeof r !== "object") continue;
    const stages = Array.isArray(r.stages) ? r.stages.filter((s) => s && typeof s === "object") : [];
    const index = clamp(toInt(r.stageIndex, 0), 0, Math.max(0, stages.length - 1));
    const stage = stages[index] ?? {};
    const size = clamp(toInt(stage.size, 6), 2, 100);
    // Delving let the GM nudge a pool above its stage's count; keep those dice.
    const count = Math.max(clamp(toInt(stage.count, 6), 1, 50), clamp(toInt(r.current, 0), 0, 50));
    const ended = stages.length > 0 && index === stages.length - 1 && toInt(r.current, 0) <= 0;
    const base = text(r.name) || "Resource";
    const state = ended ? (text(r.endName) || text(stage.name)) : (stages.length > 1 ? text(stage.name) : "");
    pools.push({
      name: state ? `${base} · ${state}` : base,
      size,
      count,
      discard: clamp(toInt(stage.discard, 2), 0, size),
      current: clamp(toInt(r.current, count), 0, count),
      visibleToPlayers: r.visibleToPlayers !== false,
      playerRoll: false
    });
  }
  return pools;
}

/**
 * Convert the delve resources once.
 * @param {object} io
 * @param {() => boolean} io.isActiveGM
 * @param {() => any} io.readDelve            the raw `ct.delving` setting (may throw)
 * @param {() => boolean} io.isConverted      the marker
 * @param {() => Promise} io.markConverted
 * @param {(pool: object) => Promise} io.createPool   TrackerStore.create("pool", pool)
 * @param {(n: number) => void} [io.notify]   tell the GM how many pools were made
 * @returns {Promise<number>} how many pools were created
 */
export async function convertDelveResources({ isActiveGM, readDelve, isConverted, markConverted, createPool, notify }) {
  if (!isActiveGM()) return 0;
  let converted = false;
  try { converted = !!isConverted(); } catch { return 0; }   // marker not registered: do nothing
  if (converted) return 0;
  let delve = null;
  try { delve = readDelve(); } catch { return 0; }
  const pools = poolsFromDelve(delve);
  if (!pools.length) return 0;
  for (const pool of pools) await createPool(pool);
  await markConverted();
  notify?.(pools.length);
  return pools.length;
}
