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

/* --------------------------------------------------------------------------
 * The second move: from the sun-centred day (ADR 0016: Dawn 02–06, Morning,
 * Midday, Afternoon, Dusk, Midnight 22–02) to Watches paired by Light
 * (ADR 0027: Dawn 04–08, Morning, Afternoon, Dusk, Night, Midnight 00–04).
 *
 * Two pieces of world data name a Watch by its place in the old day:
 *   · `ct.watchNames`, the GM's names, stored by index. Each name moves to the
 *     Watch with the same key (Dawn, Morning, Afternoon, Dusk, Midnight); the
 *     name the GM gave Midday has no Watch left and is dropped, and a GM who
 *     had renamed it is told once. A name equal to the old default is cleared,
 *     so the new default (and its translation) shows.
 *   · `ct.events`, whose `watch` is a key (the events editor) or an index (a
 *     macro). Midday becomes Afternoon, which starts at noon, and an index
 *     becomes its key, since the events editor reads keys only.
 * The weather walk's Watch periods now turn over at 04:00, so a walk on a
 * Watch cadence is re-seeded, or the moved boundary reads as a missed step.
 *
 * Unlike the first move there is no value to clear, so `ct.watchDay` records
 * that it ran: names saved after it are already in the new day. The writes are
 * ordered so a run that fails part way can run again: the events first (keys
 * only, so moving them twice changes nothing) and the weather re-seed (to now,
 * so twice is once), then the names, then the marker, then the notice. A
 * failure between the names and the marker moves the names twice on the retry;
 * that gap is accepted (two settings writes in a row; the GM can rename). Only the active GM acts;
 * `worldTime` is never touched. The Tension Clock's Day Clock is read from the
 * time (ADR 0025) and puts its count right on the next change of the time.
 * ------------------------------------------------------------------------ */

/** The layout `ct.watchDay` names once the move has run. */
export const WATCH_DAY = "light-pairs";

const OLD_DAY_DEFAULTS = ["Dawn", "Morning", "Midday", "Afternoon", "Dusk", "Midnight"];
/** Old index → new index; Midday (2) has no Watch of its own any more. */
const OLD_TO_NEW = [0, 1, null, 2, 3, 5];
const MIDDAY = 2;
const OLD_KEYS = ["dawn", "morning", "midday", "afternoon", "dusk", "midnight"];

const customName = (n, i) => typeof n === "string" && n.trim() !== "" && n.trim() !== OLD_DAY_DEFAULTS[i];

/**
 * The old day's six names in the new day's order.
 * @returns {{ names: string[], dropped: string|null }} `dropped` is the GM's own name for Midday, if they gave one
 */
export function realignNames(old) {
  const names = Array(6).fill("");
  if (!Array.isArray(old) || old.length !== 6) return { names, dropped: null };
  old.forEach((n, i) => {
    const to = OLD_TO_NEW[i];
    if (to != null && customName(n, i)) names[to] = n.trim();
  });
  return { names, dropped: customName(old[MIDDAY], MIDDAY) ? old[MIDDAY].trim() : null };
}

/** An event's `watch` in the new day, always as a key. Safe to apply twice. */
export function realignEventWatch(w) {
  const key = Number.isInteger(w) && w >= 0 && w < 6 ? OLD_KEYS[w] : w;
  return key === "midday" ? "afternoon" : key;   // Afternoon starts at noon
}

/**
 * @param {object} io
 * @param {() => boolean} io.isActiveGM
 * @param {(key: string) => any} io.get
 * @param {(key: string, value: any) => Promise} io.set
 * @param {() => object[]} io.readEvents
 * @param {(events: object[]) => Promise} io.writeEvents
 * @param {(dropped: string) => void} io.notify    tell the GM their Midday name was dropped
 * @param {() => Promise} io.reseedWeather
 * @param {{ watchDay: string, watchNames: string, events?: string, weatherCadencePeriod: string }} io.keys
 * @returns {Promise<{ ran: boolean, names: boolean, notified: boolean, events: number, cadence: boolean }>}
 */
export async function realignWatches({ isActiveGM, get, set, readEvents, writeEvents, notify, reseedWeather, keys }) {
  const done = { ran: false, names: false, notified: false, events: 0, cadence: false };
  if (!isActiveGM()) return done;
  const read = (k) => { try { return get(k); } catch { return undefined; } };
  if (read(keys.watchDay) === WATCH_DAY) return done;
  done.ran = true;

  const events = readEvents();
  let moved = 0;
  const next = events.map((e) => {
    if (!e || e.watch == null) return e;
    const w = realignEventWatch(e.watch);
    if (w === e.watch) return e;
    moved++;
    return { ...e, watch: w };
  });
  if (moved) { await writeEvents(next); done.events = moved; }

  if (read(keys.weatherCadencePeriod) === "watch") { await reseedWeather(); done.cadence = true; }

  const old = read(keys.watchNames);
  let dropped = null;
  if (Array.isArray(old) && old.some((n) => typeof n === "string" && n.trim() !== "")) {
    const realigned = realignNames(old);
    await set(keys.watchNames, realigned.names.some(Boolean) ? realigned.names : []);
    dropped = realigned.dropped;
    done.names = true;
  }

  await set(keys.watchDay, WATCH_DAY);
  if (dropped) { notify(dropped); done.notified = true; }
  return done;
}
