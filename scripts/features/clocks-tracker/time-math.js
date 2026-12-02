/**
 * Pure, Foundry-independent time math.
 *
 * Day model (fixed regardless of the active calendar's month layout):
 *   1 stretch = 10 minutes = 600 seconds
 *   1 hour    = 6 stretches
 *   1 Watch   = 4 hours = 24 stretches = 14,400 seconds
 *   1 day     = 6 Watches = 144 stretches = 86,400 seconds
 *
 * The six Watches pair up by Light, mirrored about noon
 * (docs/adr/0027-watches-paired-by-light.md): Dawn 04–08, Morning 08–12,
 * Afternoon 12–16, Dusk 16–20, Night 20–24 and Midnight 00–04. Noon and
 * midnight are Watch boundaries; the day the Day Clock counts starts at Dawn.
 * Watch index 0 is Dawn; a Watch's stretches count from its own start.
 *
 * All functions here operate on plain numbers so they can be unit-tested
 * without a Foundry runtime. The engine layer maps these onto
 * game.time.worldTime (seconds) and the native calendar components.
 */

export const SECONDS_PER_STRETCH = 600;
export const STRETCHES_PER_HOUR = 6;
export const HOURS_PER_WATCH = 4;
export const WATCHES_PER_DAY = 6;
/** Hour of day the first Watch (Dawn) starts at. */
export const WATCH_START_HOUR = 4;

export const STRETCHES_PER_WATCH = STRETCHES_PER_HOUR * HOURS_PER_WATCH; // 24
export const STRETCHES_PER_DAY = STRETCHES_PER_WATCH * WATCHES_PER_DAY;  // 144
export const SECONDS_PER_WATCH = SECONDS_PER_STRETCH * STRETCHES_PER_WATCH; // 14400
export const SECONDS_PER_DAY = SECONDS_PER_STRETCH * STRETCHES_PER_DAY;     // 86400
const WATCH_START_STRETCH = WATCH_START_HOUR * STRETCHES_PER_HOUR;          // 24
const WATCH_START_SECONDS = WATCH_START_STRETCH * SECONDS_PER_STRETCH;      // 14400

/** Step sizes expressed in stretches, keyed by name. */
export const STEP_STRETCHES = {
  stretch: 1,
  hour: STRETCHES_PER_HOUR,
  watch: STRETCHES_PER_WATCH,
  day: STRETCHES_PER_DAY
};

const mod = (n, m) => ((n % m) + m) % m;

/** Total elapsed stretches since worldTime origin. */
export function stretchIndexFromSeconds(seconds) {
  return Math.floor(seconds / SECONDS_PER_STRETCH);
}

/**
 * Decompose an absolute world-time (seconds) into the display-relevant
 * pieces the HUD needs. `dayOffset` is whole days since origin; the
 * calendar layer turns that into a real date.
 */
export function decompose(seconds) {
  const totalStretches = stretchIndexFromSeconds(seconds);
  const dayOffset = Math.floor(totalStretches / STRETCHES_PER_DAY);
  const stretchOfDay = mod(totalStretches, STRETCHES_PER_DAY);
  // Stretches since Dawn began; Midnight (00–04) lands at the end of the day.
  const sinceDawn = mod(stretchOfDay - WATCH_START_STRETCH, STRETCHES_PER_DAY);
  const watchIndex = Math.floor(sinceDawn / STRETCHES_PER_WATCH);
  const stretchInWatch = sinceDawn % STRETCHES_PER_WATCH;
  const hourOfWatch = Math.floor(stretchInWatch / STRETCHES_PER_HOUR);
  const stretchInHour = stretchInWatch % STRETCHES_PER_HOUR;

  const minutesOfDay = stretchOfDay * 10;
  const hour = Math.floor(minutesOfDay / 60);
  const minute = minutesOfDay % 60;

  return {
    totalStretches,
    dayOffset,
    stretchOfDay,
    watchIndex,
    stretchInWatch,
    hourOfWatch,
    stretchInHour,
    hour,
    minute,
    stretchesLeftInWatch: STRETCHES_PER_WATCH - stretchInWatch,
    /** 0..1 progress through the current Watch (for the active Watch fill). */
    watchProgress: (stretchInWatch + 1) / STRETCHES_PER_WATCH
  };
}

/** Format HH:MM (24h) from a decomposed time. */
export function formatClock({ hour, minute }) {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/**
 * Snap a world-time (seconds) to the nearest stretch boundary.
 * Used so manual nudges always land cleanly on a stretch.
 */
export function snapToStretch(seconds) {
  return Math.round(seconds / SECONDS_PER_STRETCH) * SECONDS_PER_STRETCH;
}

/** Seconds to advance to reach the start of the strictly next Watch from `seconds`
    (from any time, on a stretch or not; on a boundary it is a whole Watch). */
export function secondsToNextWatch(seconds) {
  return SECONDS_PER_WATCH - mod(seconds - WATCH_START_SECONDS, SECONDS_PER_WATCH);
}

/** Convert a step name (stretch|hour|watch|day) to seconds. */
export function stepToSeconds(step) {
  const stretches = STEP_STRETCHES[step];
  return stretches ? stretches * SECONDS_PER_STRETCH : 0;
}
