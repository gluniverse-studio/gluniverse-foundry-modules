/** Shared constants for GLUniverse — Clocks & Tracker. */

import { PALETTE, withAlpha, mix } from "../../core/theme.mjs";

/**
 * Ported into the GLUniverse Suite. The Foundry package id is the single suite
 * id (`gluniverse-foundry-modules`) used as the settings namespace and flag scope. Per-
 * feature isolation is achieved by key-prefixing: every setting key this feature
 * owns is prefixed with `ct.` (already baked into the SETTINGS map below), and
 * every document / chat-message flag sub-key is prefixed with FLAG_NS (`ct`).
 */
export const MODULE_ID = "gluniverse-foundry-modules";
export const FEATURE_ID = "clocks-tracker";
/** Per-feature flag sub-key prefix (flags live under flags[MODULE_ID].ct.*). */
export const FLAG_NS = "ct";

/** Namespaced hooks other modules / macros can listen to. */
export const HOOKS = {
  /** Fired (callAll) after the HUD recomputes state: (state) => void */
  timeChanged: `${MODULE_ID}.timeChanged`,
  /** Fired when the active calendar definition changes: (config) => void */
  calendarChanged: `${MODULE_ID}.calendarChanged`,
  /** Fired when events/holidays are edited: (events) => void */
  eventsChanged: `${MODULE_ID}.eventsChanged`,
  /** Fired when trackers are created/edited/reordered/deleted: (trackers) => void */
  trackersChanged: `${MODULE_ID}.trackersChanged`,
  /** Fired (callAll) after the weather walk advances/rewinds/resets: (payload) => void */
  weatherChanged: `${MODULE_ID}.weatherChanged`
};

/**
 * World/client-setting keys. Every key is prefixed with `ct.` so this feature's
 * settings stay isolated from the rest of the suite under the shared
 * `gluniverse-foundry-modules` namespace. NOTE: `ct.moduleConfig` is THIS feature's own
 * internal feature-tree blob (see features.js) — distinct from the suite core's
 * own `moduleConfig` setting registered under the same package id.
 */
export const SETTINGS = {
  moduleConfig: "ct.moduleConfig",    // Object (world): enable/disable map for every module + sub-module (see features.js)
  calendarId: "ct.calendarId",        // String: which preset/custom calendar is active
  calendarConfig: "ct.calendarConfig",// Object: the stored CalendarConfig (custom edits)
  events: "ct.events",                // Array: events & holidays
  watchNames: "ct.watchNames",        // Array<string>: the six Watch names (GM-editable)
  watchDay: "ct.watchDay",            // String (world): which Watch layout the stored names and events were written for ("" = the old sun-centred day, ADR 0016)
  shiftNames: "ct.shiftNames",        // Array<string>: the OLD four quarter-day names; read once to tell the GM they were dropped
  shiftLevelMode: "ct.shiftLevelMode",// Boolean (world): the old Watch view; no longer read (kept registered for world data)
  mission: "ct.mission",              // Object (world): {active,target,label} stretch-countdown to a target time
  hudCollapsed: "ct.hudCollapsed",    // Boolean (client)
  hudPosition: "ct.hudPosition",      // Object {top,cx} centre-anchored (client; legacy {top,left} migrated)
  hudGlitch: "ct.hudGlitch",          // Boolean (world): "temporal distortion" — corrupt the HUD readout for an uncertain when/where scene
  hudVisibleToPlayers: "ct.hudVisibleToPlayers", // Boolean (world): the old player switch; no longer read (the GM hides per scene)
  sceneTint: "ct.sceneTint",          // Boolean: tint canvas with the current Watch's Light
  yearLabel: "ct.yearLabel",          // String: era suffix shown after the year, e.g. "AR"
  trackers: "ct.trackers",            // Array: GM-managed tracker definitions (world)
  trackerHudPosition: "ct.trackerHudPosition", // Object {top,left} (client)
  trackerHudHidden: "ct.trackerHudHidden",     // Boolean (client): dock hidden on this screen
  trackerHudCompact: "ct.trackerHudCompact",   // Boolean (client): dock collapsed to playing-card minis
  sheetTrackersEnabled: "ct.sheetTrackersEnabled", // Boolean (world): PF2e per-PC private trackers tab (default off)

  // ---- Weather (Hex Flower Game Engine) ----
  weatherEnabled: "ct.weatherEnabled",                   // Boolean (world): master opt-in (default false)
  weather: "ct.weather",                                 // Object (world): full config + live walk state (§4.5)
  weatherCadenceMode: "ct.weatherCadenceMode",           // String (world): "auto" | "manual"
  weatherCadencePeriod: "ct.weatherCadencePeriod",       // String (world): "day" | "days:N" | "watch"
  weatherPlayerFlowerVisible: "ct.weatherPlayerFlowerVisible", // Boolean (world): reveal the flower to players
  weatherShowDice: "ct.weatherShowDice",                 // Boolean (world): animate Dice So Nice 3D dice on weather rolls
  weatherCardVisibility: "ct.weatherCardVisibility",     // String (world): "public" | "gm" — who sees the weather-change chat card
  weatherHudPosition: "ct.weatherHudPosition",           // Object (client): Hex Flower window position
  weatherHudHidden: "ct.weatherHudHidden",               // Boolean (client): window hidden on this screen

  // ---- Delving Mode, removed (ADR 0017). Its data is read once, to convert the
  //      delve resources into Resource Trackers pools (trackers/delve-conversion.js). ----
  delving: "ct.delving",                                 // Object (world): the old delve config, read-only
  trackersDelveConverted: "ct.trackersDelveConverted"    // Boolean (world): the conversion has run
};

/** The tracker types the dock can render. */
export const TRACKER_TYPES = ["point", "clock", "pool", "task", "hazard", "separator"];

/**
 * The six Watches of the day, in order from Dawn. Each is four hours, and they
 * pair up by Light, mirrored about noon (docs/adr/0027-watches-paired-by-light.md):
 * two Twilights round the sunrise and sunset, two Daylights either side of
 * noon, two Darknesses either side of midnight. The hours live in
 * ./time-math.js; `light` is its Light. `glow` is the scene tint the Watch
 * lays over the board: Dawn cool blue-grey, Dusk warm amber, Night and
 * Midnight deep blue, Daylight clear. The colours are DATA (time of day, read
 * by the tint and by macros off the `timeChanged` state), not theme.
 */
const CLEAR = "transparent";
const DARK = withAlpha(PALETTE.accent, 0.5);
export const WATCHES = [
  { key: "dawn",      light: "twilight", glow: withAlpha(mix(PALETTE.textDim, PALETTE.ink3, 0.4), 0.5) },
  { key: "morning",   light: "daylight", glow: CLEAR },
  { key: "afternoon", light: "daylight", glow: CLEAR },
  { key: "dusk",      light: "twilight", glow: withAlpha(PALETTE.warn, 0.4) },
  { key: "night",     light: "darkness", glow: DARK },
  { key: "midnight",  light: "darkness", glow: DARK }
];

/** The three Lights a Watch can have (GLOSSARY.md). */
export const LIGHTS = ["daylight", "twilight", "darkness"];

/**
 * Fallback tints for GM-editable preset records (weather effects). The records themselves are world data and may
 * carry any colour the GM picks; these are only what we paint when a record
 * omits one. They were previously repeated as literals across ~20 call sites in
 * hud.js / weather-hud.js / weather-editor.js, so a change had
 * to be made in twenty places to take effect.
 */
export const FALLBACK_TINTS = Object.freeze({
  weather: Object.freeze({ tint: "#cfe8ff", glow: "#7fb4e6" }),
  weatherTile: Object.freeze({ tint: "#3a4250", glow: "#7fb4e6" }),
});

/** Default Watch names (overridable per world). */
export const DEFAULT_WATCH_NAMES = ["Dawn", "Morning", "Afternoon", "Dusk", "Night", "Midnight"];

/** Step names usable by GM controls / keybindings. */
export const STEPS = ["stretch", "hour", "watch", "day"];

/* ============================================================
   Weather — Hex Flower Game Engine constants.
   The flower is a fixed 19-hex topology (see weather/hex-geometry.js).
   Weather outcomes are a composable "motion archetype × style (tints)";
   shipped "kinds" are named archetype+tint presets (see weather/presets.js).
   ============================================================ */

/** The 6 hex-face directions, clockwise from the top (matches HEX_LAYOUT). */
export const WEATHER_DIRECTIONS = ["up", "upperRight", "lowerRight", "down", "lowerLeft", "upperLeft"];

/**
 * Pixi motion archetypes the effects engine implements. Originally weather-only
 * (decision #8, §4.6), and the library spans more than weather: Delving mode
 * (removed, ADR 0017) brought in a second batch, which weather hexes still use
 * and world data still stores. The first nine are the original weather set; the
 * rest are the "atmosphere" batch (shadow closing in, creeping rot, spores,
 * miasma, signal static, swarms, drips, depth bubbles, runes, void, dust, rising
 * ripples). Each is still just "motion archetype × two tints × drift" — the new
 * looks are texture/blend/motion remaps, no per-effect bespoke code.
 */
export const WEATHER_ARCHETYPES = [
  "clear", "streaks", "flakes", "volume", "flashes", "motes", "embers", "gusts", "shards",
  // ---- expanded shared batch ----
  "shadow", "creep", "spores", "miasma", "static", "swarm", "drips", "bubbles", "runes", "void", "dust", "ripples"
];

/** Alias: the archetype list is no longer weather-specific. Prefer this name in new code. */
export const EFFECT_ARCHETYPES = WEATHER_ARCHETYPES;

/** Drift directions an archetype may honour. */
export const WEATHER_DRIFTS = ["fall", "rise", "left", "right", "still"];

/** Supported Navigation-Hex dice systems (extensible). */
export const WEATHER_DICE = ["2d6", "d6+d8"];

/** Number of history steps retained on the walk (decision #4). */
export const WEATHER_HISTORY_CAP = 60;

/** Maximum auto-steps executed for one big time skip (decision #3). */
export const WEATHER_STEP_CAP = 60;
