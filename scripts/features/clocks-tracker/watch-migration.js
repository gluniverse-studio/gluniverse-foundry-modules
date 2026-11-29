/**
 * The one-time move from four quarter-day shifts to six Watches (ADR 0016).
 *
 * Two pieces of world data were keyed by the old day:
 *   · `ct.shiftNames`, the GM's names for the four shifts. They mean nothing in
 *     a six-Watch day, so they are dropped, and a GM who had renamed them is
 *     told once. A world that never renamed them (nothing stored, or the shipped
 *     defaults) is cleared without a word.
 *   · `ct.weatherCadencePeriod` "shift", the weather walk stepping every six
 *     hours. It becomes "watch", and the walk's period counters are re-seeded
 *     to now, so the different period length is not read as a backlog of
 *     missed steps.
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
 * @param {{ shiftNames: string, weatherCadencePeriod: string }} io.keys
 * @returns {Promise<{ names: boolean, notified: boolean, cadence: boolean }>} what was written
 */
export async function migrateToWatches({ isActiveGM, get, set, notify, reseedWeather, keys }) {
  const done = { names: false, notified: false, cadence: false };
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
  return done;
}
