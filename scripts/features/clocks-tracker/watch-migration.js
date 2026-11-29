/**
 * The one-time move from four quarter-day shifts to six Watches (ADR 0016).
 *
 * World data left over from the old day and from Delving, handled once:
 *   · `ct.shiftNames`, the GM's names for the four shifts. They mean nothing in
 *     a six-Watch day, so they are dropped, and a GM who had renamed them is
 *     told once. A world that never renamed them (nothing stored, or the shipped
 *     defaults) is cleared without a word.
 *   · `ct.weatherCadencePeriod` "shift", the weather walk stepping every six
 *     hours. It becomes "watch", and the walk's period counters are re-seeded
 *     to now, so the different period length is not read as a backlog of
 *     missed steps.
 *
 *   · `ct.delving` still `active`: Delving (removed, ADR 0017) suspended the
 *     weather walk while a delve was live and re-seeded it when the delve ended.
 *     A world upgraded mid-delve gets that re-seed once, and the stale flag is
 *     cleared, so the walk does not retroactively step for the whole delve.
 *
 * Only the active GM acts. Each step clears the value it reacts to, which is
 * what makes a second run a no-op. `worldTime` is never touched.
 *
 * Collaborators are injected so the check tool can drive this under plain Node.
 */

const OLD_DEFAULTS = ["Night Watch", "Dawn Watch", "Day Watch", "Dusk Watch"];

/** True when a stored four-shift list holds a name the GM chose. */
export function hasCustomShiftNames(old) {
  return Array.isArray(old) && old.some((n, i) => typeof n === "string" && n.trim() !== "" && n.trim() !== OLD_DEFAULTS[i]);
}

/**
 * @param {object} io
 * @param {() => boolean} io.isActiveGM
 * @param {(key: string) => any} io.get           read a ct.* setting (throws when unregistered)
 * @param {(key: string, value: any) => Promise} io.set
 * @param {(names: string[]) => void} io.notify  tell the GM their old names were dropped
 * @param {() => Promise} io.reseedWeather       re-seed the weather walk's period counters
 * @param {{ shiftNames: string, weatherCadencePeriod: string, delving?: string }} io.keys
 * @returns {Promise<{ names: boolean, notified: boolean, cadence: boolean, delve: boolean }>} what was written
 */
export async function migrateToWatches({ isActiveGM, get, set, notify, reseedWeather, keys }) {
  const done = { names: false, notified: false, cadence: false, delve: false };
  if (!isActiveGM()) return done;
  const read = (k) => { try { return get(k); } catch { return undefined; } };

  const old = read(keys.shiftNames);
  if (Array.isArray(old) && old.length) {
    const custom = hasCustomShiftNames(old);
    await set(keys.shiftNames, []);
    done.names = true;
    if (custom) { notify(old); done.notified = true; }
  }

  if (read(keys.weatherCadencePeriod) === "shift") {
    await set(keys.weatherCadencePeriod, "watch");
    await reseedWeather();
    done.cadence = true;
  }

  const delve = keys.delving ? read(keys.delving) : undefined;
  if (delve && typeof delve === "object" && delve.active) {
    if (!done.cadence) await reseedWeather();
    await set(keys.delving, { ...delve, active: false });
    done.delve = true;
  }
  return done;
}
