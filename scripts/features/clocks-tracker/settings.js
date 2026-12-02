/** World/client settings registration. */

import { MODULE_ID, SETTINGS } from "./const.js";
import { PRESETS, DEFAULT_PRESET } from "./calendar/presets.js";
import { applyCalendar } from "./calendar/calendar.js";
import { GlctHud } from "./apps/hud.js";
import { TrackerHud } from "./apps/tracker-hud.js";
import { TrackerSheet } from "./apps/tracker-sheet.js";
import { registerCalendarMenu } from "./apps/calendar-editor.js";
import { registerWatchNamesMenu } from "./apps/watch-names-editor.js";
import { registerWeatherMenu } from "./apps/weather-editor.js";
import { WeatherHud } from "./apps/weather-hud.js";
import { WeatherEngine } from "./weather/engine.js";
import { makeDefaultWeather } from "./weather/presets.js";
import { registerModuleConfigMenu } from "./apps/module-config-editor.js";
import { Features } from "./features.js";

/**
 * Reconcile the live HUDs with the moduleConfig blob after it changes: open or
 * close the time HUD and the tracker dock to match their master toggles, rebuild
 * the time HUD structure so sub-feature gates re-apply, and refresh the scene
 * controls so per-feature buttons appear/disappear. Settings-backed feature
 * toggles (weather/scene-tint/…) run their own onChange, so this
 * only has to handle the moduleConfig-backed master + sub toggles.
 */
async function applyModuleConfig() {
  if (Features.on("timeHud")) {
    // The HUD is on every screen; the GM's hide is per scene (the Tension Clock's).
    if (!GlctHud.instance?.rendered) await GlctHud.open();
    else await GlctHud.refreshStructure();
  } else {
    await GlctHud.instance?.close?.();
  }

  let dockHidden = false;
  try { dockHidden = !!game.settings.get(MODULE_ID, SETTINGS.trackerHudHidden); } catch { /* ignore */ }
  if (Features.on("trackers.dock")) {
    if (!TrackerHud.instance?.rendered && !dockHidden) await TrackerHud.open();
    else TrackerHud.refresh();
  } else {
    await TrackerHud.instance?.close?.();
  }

  try { ui.controls?.render?.(); } catch { /* ignore */ }
}

export function registerSettings() {
  const choices = Object.fromEntries(Object.entries(PRESETS).map(([k, v]) => [k, v.name]));

  registerModuleConfigMenu();
  registerCalendarMenu();
  registerWatchNamesMenu();
  registerWeatherMenu();

  // Master enable/disable map for every module + sub-module (see features.js).
  // Edited through the Module Configuration menu; this just persists the blob
  // and reconciles the HUDs whenever it changes.
  game.settings.register(MODULE_ID, SETTINGS.moduleConfig, {
    scope: "world", config: false, type: Object, default: {},
    onChange: () => applyModuleConfig()
  });

  game.settings.register(MODULE_ID, SETTINGS.calendarId, {
    name: "GLCT.settings.calendar.name",
    hint: "GLCT.settings.calendar.hint",
    scope: "world", config: true, type: String,
    choices, default: DEFAULT_PRESET,
    onChange: () => { applyCalendar({ reinitialize: true }); GlctHud.refreshState(); }
  });

  game.settings.register(MODULE_ID, SETTINGS.calendarConfig, {
    scope: "world", config: false, type: Object, default: null,
    onChange: () => { applyCalendar({ reinitialize: true }); GlctHud.refreshState(); }
  });

  game.settings.register(MODULE_ID, SETTINGS.events, {
    name: "GLCT.settings.events.name", hint: "GLCT.settings.events.hint",
    scope: "world", config: false, type: Array, default: [],
    onChange: () => GlctHud.refreshState()
  });

  // The six Watch names; a blank entry (or an empty list) keeps the default.
  game.settings.register(MODULE_ID, SETTINGS.watchNames, {
    scope: "world", config: false, type: Array, default: [],
    onChange: () => GlctHud.refreshState()
  });

  // Which Watch layout the stored names and events were written for. Written
  // once by ./watch-migration.js `realignWatches` (ADR 0027); "" is the old
  // sun-centred day.
  game.settings.register(MODULE_ID, SETTINGS.watchDay, {
    scope: "world", config: false, type: String, default: ""
  });

  // The old four quarter-day names. Read once, by ./watch-migration.js, to tell
  // the GM their custom names were dropped, then cleared. Nothing else reads it.
  game.settings.register(MODULE_ID, SETTINGS.shiftNames, {
    scope: "world", config: false, type: Array, default: []
  });

  game.settings.register(MODULE_ID, SETTINGS.yearLabel, {
    scope: "world", config: false, type: String, default: "A.S.",
    onChange: () => GlctHud.refreshState()
  });

  // Scene-tint glow — surfaced as the timeHud.sceneTint feature toggle in the
  // Module Configuration menu (config:false here so it isn't listed twice).
  game.settings.register(MODULE_ID, SETTINGS.sceneTint, {
    name: "GLCT.settings.sceneLight.name", hint: "GLCT.settings.sceneLight.hint",
    scope: "world", config: false, type: Boolean, default: false,
    onChange: () => GlctHud.refreshState()
  });

  // The old Watch view (the HUD showed the Watch and hid the clock). The HUD
  // remade around the Tension Clock always shows players the Watch and never
  // the time, so nothing reads this any more; it stays registered so world
  // data carrying it still loads.
  game.settings.register(MODULE_ID, SETTINGS.shiftLevelMode, {
    scope: "world", config: false, type: Boolean, default: false
  });

  // Mission countdown (world). GM-set via the HUD dock; players see the same
  // adapted meter. Stored as {active,target,label}; target is an absolute,
  // stretch-snapped world time. Repaint the HUD on any change.
  game.settings.register(MODULE_ID, SETTINGS.mission, {
    scope: "world", config: false, type: Object,
    default: { active: false, target: 0, label: "" },
    onChange: () => GlctHud.refreshState()
  });

  game.settings.register(MODULE_ID, SETTINGS.hudCollapsed, {
    scope: "client", config: false, type: Boolean, default: false
  });

  game.settings.register(MODULE_ID, SETTINGS.hudPosition, {
    scope: "client", config: false, type: Object, default: {}
  });

  // "Temporal distortion" (world). The GM glitches the HUD so the date/time read
  // as corrupted noise — for scenes where the when/where is deliberately a
  // mystery. World-scope so it engages on every client at once; the HUD reacts
  // live (no re-render) so the corruption can ripple in/out.
  game.settings.register(MODULE_ID, SETTINGS.hudGlitch, {
    scope: "world", config: false, type: Boolean, default: false,
    onChange: () => GlctHud.applyGlitch()
  });

  // The old world-wide "show the time HUD to players" switch. The HUD is on
  // every screen now (the Tension Clock has to be seen to work), and the GM's
  // hide is per scene (the scene flag `tension.hidden`). Nothing reads this;
  // it stays registered so world data carrying it still loads.
  game.settings.register(MODULE_ID, SETTINGS.hudVisibleToPlayers, {
    scope: "world", config: false, type: Boolean, default: true
  });

  // GM-managed trackers (world). Changes broadcast to all clients → repaint the dock.
  game.settings.register(MODULE_ID, SETTINGS.trackers, {
    scope: "world", config: false, type: Array, default: [],
    onChange: () => TrackerHud.refresh()
  });

  game.settings.register(MODULE_ID, SETTINGS.trackerHudPosition, {
    scope: "client", config: false, type: Object, default: {}
  });

  game.settings.register(MODULE_ID, SETTINGS.trackerHudHidden, {
    scope: "client", config: false, type: Boolean, default: false
  });

  game.settings.register(MODULE_ID, SETTINGS.trackerHudCompact, {
    scope: "client", config: false, type: Boolean, default: false
  });

  // PF2e per-PC private trackers: a "Trackers" tab on the character sheet whose
  // contents live in actor flags, private to the owner + GM. Shown in settings
  // only on PF2e worlds (it no-ops elsewhere). Flipping it re-renders open
  // character sheets so the tab appears/vanishes live.
  // Surfaced as the trackers.sheet feature toggle in the Module Configuration
  // menu (config:false so it isn't listed twice).
  game.settings.register(MODULE_ID, SETTINGS.sheetTrackersEnabled, {
    name: "GLCT.tracker.settings.sheetTab.name",
    hint: "GLCT.tracker.settings.sheetTab.hint",
    scope: "world", config: false, type: Boolean, default: false,
    onChange: () => TrackerSheet.refreshAll()
  });

  /* ---------------------------- Weather ---------------------------- */

  // Master opt-in (decision D1). Ships off so calendar-only worlds are untouched.
  // Surfaced as the "weather" feature toggle in the Module Configuration menu.
  game.settings.register(MODULE_ID, SETTINGS.weatherEnabled, {
    name: "GLCT.weather.settings.enabled.name",
    hint: "GLCT.weather.settings.enabled.hint",
    scope: "world", config: false, type: Boolean, default: false,
    onChange: () => {
      GlctHud.refreshWeather();
      WeatherHud.refresh();
      if (game.user?.isGM) WeatherEngine.evaluate();
    }
  });

  // Full config + live walk state (§4.5). Config:false — edited via the menu.
  game.settings.register(MODULE_ID, SETTINGS.weather, {
    scope: "world", config: false, type: Object, default: makeDefaultWeather(),
    onChange: () => { GlctHud.refreshWeather(); WeatherHud.refresh(); }
  });

  game.settings.register(MODULE_ID, SETTINGS.weatherCadenceMode, {
    name: "GLCT.weather.settings.cadenceMode.name",
    hint: "GLCT.weather.settings.cadenceMode.hint",
    scope: "world", config: true, type: String, default: "auto",
    choices: { auto: "GLCT.weather.settings.cadenceMode.auto", manual: "GLCT.weather.settings.cadenceMode.manual" }
  });

  game.settings.register(MODULE_ID, SETTINGS.weatherCadencePeriod, {
    name: "GLCT.weather.settings.cadencePeriod.name",
    hint: "GLCT.weather.settings.cadencePeriod.hint",
    scope: "world", config: true, type: String, default: "day",
    choices: {
      day: "GLCT.weather.settings.cadencePeriod.day",
      "days:2": "GLCT.weather.settings.cadencePeriod.days2",
      "days:3": "GLCT.weather.settings.cadencePeriod.days3",
      "days:7": "GLCT.weather.settings.cadencePeriod.days7",
      watch: "GLCT.weather.settings.cadencePeriod.watch"
    }
  });

  game.settings.register(MODULE_ID, SETTINGS.weatherPlayerFlowerVisible, {
    name: "GLCT.weather.settings.playerFlower.name",
    hint: "GLCT.weather.settings.playerFlower.hint",
    scope: "world", config: true, type: Boolean, default: false,
    onChange: () => WeatherHud.refresh()
  });

  // Roll real 3D dice (Dice So Nice) when the weather walk rolls its Navigation
  // Hex — manual steps and single-period auto advances. Multi-day skips stay
  // silent (no animation flood). Honoured only if Dice So Nice is installed.
  game.settings.register(MODULE_ID, SETTINGS.weatherShowDice, {
    name: "GLCT.weather.settings.showDice.name",
    hint: "GLCT.weather.settings.showDice.hint",
    scope: "world", config: true, type: Boolean, default: true
  });

  // Who sees the weather-change announcement card: posted to everyone, or
  // whispered to the GMs only (so players discover the weather in-fiction).
  game.settings.register(MODULE_ID, SETTINGS.weatherCardVisibility, {
    name: "GLCT.weather.settings.cardVisibility.name",
    hint: "GLCT.weather.settings.cardVisibility.hint",
    scope: "world", config: true, type: String, default: "public",
    choices: {
      public: "GLCT.weather.settings.cardVisibility.public",
      gm: "GLCT.weather.settings.cardVisibility.gm"
    }
  });

  game.settings.register(MODULE_ID, SETTINGS.weatherHudPosition, {
    scope: "client", config: false, type: Object, default: {}
  });

  game.settings.register(MODULE_ID, SETTINGS.weatherHudHidden, {
    scope: "client", config: false, type: Boolean, default: false
  });

  /* ------------------- Delving Mode, removed (ADR 0017) ------------------- */

  // The old delve config, kept registered only so the one-time conversion of its
  // resources into Resource Trackers pools can read it (trackers/delve-conversion.js).
  // An empty default: a world that never stored one has nothing to convert, and
  // the import from the standalone module (core/migration.mjs) still reads {} as unset.
  game.settings.register(MODULE_ID, SETTINGS.delving, {
    scope: "world", config: false, type: Object, default: {}
  });

  // Set once the delve resources have been converted, so it never runs twice.
  game.settings.register(MODULE_ID, SETTINGS.trackersDelveConverted, {
    scope: "world", config: false, type: Boolean, default: false
  });
}
