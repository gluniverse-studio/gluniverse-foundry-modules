/** GLUniverse — Clocks & Tracker : module entry point. */

import { MODULE_ID, SETTINGS, HOOKS } from "./const.js";
import { registerSettings } from "./settings.js";
import { Features } from "./features.js";
import { ensureSuiteGroup } from "../../core/scene-controls.mjs";

// Re-export the suite-facing settings registration so the adapter can wire it as
// `registerSettings()` (runs unconditionally at init so toggles/menus exist).
export { registerSettings };
import { applyCalendar } from "./calendar/calendar.js";
import { TimeEngine } from "./engine.js";
import { GlctHud } from "./apps/hud.js";
import { TrackerHud } from "./apps/tracker-hud.js";
import { TrackerStore } from "./trackers/trackers.js";
import { TrackerSheet } from "./apps/tracker-sheet.js";
import { WeatherHud } from "./apps/weather-hud.js";
import { WeatherEffect } from "./weather/effects.js";
import { WeatherEngine } from "./weather/engine.js";
import { WeatherStore } from "./weather/weather-store.js";
import { migrateToWatches, realignWatches } from "./watch-migration.js";
import { readEvents, writeEvents } from "./calendar/events.js";
import { convertDelveResources } from "./trackers/delve-conversion.js";
import { Tension, seesTruth } from "./tension/controller.mjs";
import { registerTensionSettings } from "./tension/settings.mjs";
import { registerTensionRenderer } from "./tension/renderer.mjs";
import { TENSION_HOOKS } from "./tension/const.mjs";
import { hydrateCard } from "./tension/chat-card.mjs";

function setting(key, fallback) {
  try { return game.settings.get(MODULE_ID, key); } catch { return fallback; }
}

/**
 * Guarantee a feature stylesheet is linked. The suite manifest only declares the
 * shared token sheet (`styles/gl-tokens.css`); this feature's own sheets live at
 * `modules/gluniverse-foundry-modules/styles/clocks-tracker-*.css` and are injected here so
 * a plain reload is enough. Each is a no-op once its link already exists.
 */
function ensureFeatureStyle(file) {
  const href = `modules/${MODULE_ID}/styles/clocks-tracker-${file}.css`;
  if (document.querySelector(`link[href*="styles/clocks-tracker-${file}.css"]`)) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = href;
  document.head.appendChild(link);
}

function ensureHudStyles() { ensureFeatureStyle("hud"); }
function ensureWeatherStyles() { ensureFeatureStyle("weather"); }
function ensureTrackerStyles() { ensureFeatureStyle("trackers"); }
function ensureTensionStyles() { ensureFeatureStyle("tension"); }

/* ---------------------------------------------------------------------------
 * Lifecycle.
 *
 * This file backs TWO independently switchable suite features: the time engine
 * (`clocks-tracker` — calendar, time HUD, scene tint) and Resource Trackers
 * (`clocks-trackers` — the dock and the PF2e sheet tab). Either can run with
 * the other switched off, so each has its own pair of lifecycle functions and
 * the pieces they SHARE — the scene-control group, the chat tagging, the
 * keybindings — are wired once by whichever of the two initialises first.
 *
 * Weather is not in that position: a weather walk is stepped by the engine's
 * `updateWorldTime` hook and drawn inside the time HUD, so it still declares
 * `requiresFeature: "clocks-tracker"` and rides the engine's half below.
 *
 * Settings registration is NOT done here — the adapter wires `registerSettings`
 * separately so toggles/menus exist even when both features are off. Nothing
 * runs at import time.
 * ------------------------------------------------------------------------ */

/** Wired exactly once, by whichever half initialises first. */
let sharedWired = false;
function wireShared() {
  if (sharedWired) return;
  sharedWired = true;
  // `game.keybindings.register` throws on a duplicate key and the scene-control
  // hook would do its work twice, so both halves route through this latch. Each
  // individual tool and binding is gated on its own feature when it fires, which
  // is what lets one registration serve either half.
  registerKeybindings();
  Hooks.on("renderChatMessageHTML", tagPoolMessage);   // Foundry v13+
  Hooks.on("renderChatMessage", tagPoolMessage);       // legacy fallback
  Hooks.on("getSceneControlButtons", onGetSceneControlButtons);
}

/** Init lifecycle for the TIME ENGINE (only when `clocks-tracker` is enabled). */
export function onInit() {
  ensureHudStyles();
  ensureWeatherStyles();
  // Install the active calendar before GameTime is constructed.
  applyCalendar();
  wireShared();
  registerRuntimeHooks();

  return getApi();
}

/** Ready lifecycle for the TIME ENGINE (only when `clocks-tracker` is enabled). */
export async function onReady() {
  // The moves from four shifts to six Watches and then to Watches paired by
  // Light, once each (active GM only). Before the
  // weather evaluates, so an old six-hour cadence never reads as missed steps.
  if (game.user.isGM) await runWatchMigration();
  // The HUD is on every screen (docs/TENSION_CLOCK.md); the GM's hide is per scene.
  syncWatchLight(TimeEngine.getState());
  if (Features.on("timeHud")) await GlctHud.open();

  // Seed/sync the weather walk once on load (GM only; no-op when disabled).
  if (game.user.isGM) await WeatherEngine.evaluate();
  // Note: the Hex Flower window is NOT auto-opened on launch — open it manually
  // from the scene controls / macro when you want it.
}

/**
 * The Tension Clock's own lifecycle (`clocks-tension`, a sub-feature that
 * needs the time engine). Handed to ./sub-features.mjs by the adapter, which
 * must stay importable under plain Node. Its keybindings are registered with
 * the rest in wireShared(), gated when they fire.
 */
export const tensionLifecycle = {
  registerSettings: () => registerTensionSettings({ onState: () => GlctHud.refreshTension() }),
  onInit() {
    ensureTensionStyles();
    Tension.init();
    return { Tension, registerTensionRenderer, HOOKS: TENSION_HOOKS };
  },
  async onReady() {
    await Tension.ready();
    await GlctHud.refreshStructure();
  }
};

/** Drive ./watch-migration.js against this world. */
async function runWatchMigration() {
  try {
    await migrateToWatches({
      isActiveGM: () => game.users?.activeGM?.id === game.user.id,
      get: (key) => game.settings.get(MODULE_ID, key),
      set: (key, value) => game.settings.set(MODULE_ID, key, value),
      notify: (old) => ui.notifications.info(game.i18n.format("GLCT.watchNames.dropped", {
        old: old.filter(Boolean).join(", "), names: TimeEngine.watchNames.join(", ")
      }), { permanent: true }),
      reseedWeather: () => WeatherEngine.reseedCadence(),
      keys: { shiftNames: SETTINGS.shiftNames, weatherCadencePeriod: SETTINGS.weatherCadencePeriod, delving: SETTINGS.delving }
    });
  } catch (err) {
    console.warn(`${MODULE_ID} | the move to six Watches did not finish`, err);
  }
  try {
    await realignWatches({
      isActiveGM: () => game.users?.activeGM?.id === game.user.id,
      get: (key) => game.settings.get(MODULE_ID, key),
      set: (key, value) => game.settings.set(MODULE_ID, key, value),
      readEvents,
      writeEvents,
      notify: (old) => ui.notifications.info(game.i18n.format("GLCT.watchNames.realigned", {
        old, names: TimeEngine.watchNames.join(", ")
      }), { permanent: true }),
      reseedWeather: () => WeatherEngine.reseedCadence(),
      keys: { watchDay: SETTINGS.watchDay, watchNames: SETTINGS.watchNames, weatherCadencePeriod: SETTINGS.weatherCadencePeriod }
    });
  } catch (err) {
    console.warn(`${MODULE_ID} | the move to Watches paired by Light did not finish`, err);
  }
}

/**
 * Init lifecycle for RESOURCE TRACKERS (only when `clocks-trackers` is enabled).
 * The dock, the sheet tab, the editor and the pool card all wear their own
 * scoped stylesheet, which shares nothing with the time HUD's.
 */
export function onTrackersInit() {
  ensureTrackerStyles();
  // PF2e per-PC private trackers: wire the character-sheet tab (no-op off-PF2e).
  TrackerSheet.register();
  wireShared();

  return getTrackersApi();
}

/** Ready lifecycle for RESOURCE TRACKERS (only when `clocks-trackers` is enabled). */
export async function onTrackersReady() {
  // Wire GM-side pool-roll persistence *first*, before anything that awaits or
  // can throw (opening the dock). Otherwise a hiccup later in this function
  // could leave a GM without the handler while their own dock still works —
  // which would stop players' pool rolls from updating the shared count.
  TrackerStore.registerHandlers();
  // Delving mode is gone (ADR 0017): its resources become pools here, once.
  if (game.user.isGM) await runDelveConversion();
  if (Features.on("trackers.dock") && !setting(SETTINGS.trackerHudHidden, false)) await TrackerHud.open();
}

/** Drive ./trackers/delve-conversion.js against this world. */
async function runDelveConversion() {
  try {
    await convertDelveResources({
      isActiveGM: () => game.users?.activeGM?.id === game.user.id,
      readDelve: () => game.settings.get(MODULE_ID, SETTINGS.delving),
      isConverted: () => !!game.settings.get(MODULE_ID, SETTINGS.trackersDelveConverted),
      markConverted: () => game.settings.set(MODULE_ID, SETTINGS.trackersDelveConverted, true),
      createPool: (pool) => TrackerStore.create("pool", pool),
      notify: (n) => ui.notifications.info(game.i18n.format("GLCT.tracker.delveConverted", { n }), { permanent: true })
    });
  } catch (err) {
    console.warn(`${MODULE_ID} | the delve resources were not converted to pools`, err);
  }
}

/** The time engine's public API (game.modules…api.features["clocks-tracker"]). */
export function getApi() {
  return { TimeEngine, GlctHud, TrackerHud, TrackerStore, TrackerSheet, WeatherEngine, WeatherStore, WeatherHud, HOOKS };
}

/**
 * Resource Trackers' own public API (…api.features["clocks-trackers"]), so a
 * macro that only wants the dock still has a published entry point in a world
 * where the time engine is switched off and `getApi()` above never ran.
 */
export function getTrackersApi() {
  return { TrackerStore, TrackerHud, TrackerSheet, HOOKS };
}

/**
 * Register the TIME ENGINE's runtime Foundry hooks. Called from its onInit so
 * they only attach when it is enabled — nothing is registered at import time.
 * The hooks both halves share are in `wireShared()` above instead.
 */
function registerRuntimeHooks() {
  Hooks.on("updateWorldTime", () => {
    GlctHud.refreshState();
    syncWatchLight(TimeEngine.getState());
    // Walk the weather flower as in-game time passes (primary GM only, guarded inside).
    WeatherEngine.evaluate();
  });

  // No combat hooks here on purpose. These once called GlctHud.refreshState() on
  // combatStart/deleteCombat/combatTurn/combatRound to "reflect combat state on
  // the HUD", but nothing ever read it: TimeEngine computes state.inCombat and no
  // template, stylesheet or painter consumes it. What the hooks did do was run a
  // full _paint() — forced layout, 42 SVG rect writes, chip rebuild — on the same
  // frame as the combat tracker's own turn-change work, which is exactly the
  // frame that has none to spare. If a combat indicator is wanted later, give the
  // HUD a setCombat(bool) that toggles one class and nothing else.
}

// Tag our resource-pool roll messages so the chat card can take over the whole
// entry (the duplicate header is hidden; timestamp + delete control remain).
function tagPoolMessage(message, html) {
  const el = html instanceof HTMLElement ? html : html?.[0];
  if (!el) return;
  const flags = message?.flags?.[MODULE_ID]?.ct;
  if (flags?.poolRoll) el.classList.add("glct-pool-msg");
  if (flags?.weatherCard) el.classList.add("glct-weather-msg");
  // A Tension Clock card takes over its whole entry (styles/clocks-tracker-tension.css).
  if (message?.flags?.[MODULE_ID]?.tension?.line) {
    el.classList.add("gltn-msg");
    hydrateCard(el);
  }
}

// v13+ scene controls: controls/tools are keyed objects; handlers use onChange.
//
// Every branch asks `Features.on(...)`, never a store's own `enabled` getter.
// Those getters read their world setting directly, and this hook is registered
// by whichever half initialises — so in a world running Resource Trackers with
// the time engine off, `WeatherStore.enabled` is still true and would put a
// weather button on the scene controls for a feature that is not running. The
// button looks completely ordinary and opens a Hex Flower nothing is stepping.
function onGetSceneControlButtons(controls) {
  // Suite tools live under the suite's own top-level group; `ensureSuiteGroup` is
  // called inside each enabled-branch so the group only appears when a tool does.
  if (Features.on("timeHud")) {
    ensureSuiteGroup(controls).tools["glct-toggle"] = {
      name: "glct-toggle",
      title: "GLCT.keybindings.toggleHud",
      icon: "fa-solid fa-hourglass-half",
      button: true,
      onChange: () => toggleHud()
    };
  }
  if (Features.on("trackers.dock")) {
    ensureSuiteGroup(controls).tools["glct-tracker-toggle"] = {
      name: "glct-tracker-toggle",
      title: "GLCT.keybindings.toggleTracker",
      icon: "fa-solid fa-list-check",
      button: true,
      onChange: () => toggleTrackerHud()
    };
  }
  if (Features.on("weather")) {
    ensureSuiteGroup(controls).tools["glct-weather-toggle"] = {
      name: "glct-weather-toggle",
      title: "GLCT.keybindings.toggleWeather",
      icon: "fa-solid fa-cloud-bolt",
      button: true,
      onChange: () => WeatherHud.toggle()
    };
  }
}

function registerKeybindings() {
  game.keybindings.register(MODULE_ID, "ct.toggleHud", {
    name: "GLCT.keybindings.toggleHud",
    editable: [{ key: "KeyT", modifiers: ["Alt"] }],
    onDown: () => { if (Features.on("timeHud")) toggleHud(); return true; },
    restricted: false
  });

  game.keybindings.register(MODULE_ID, "ct.advanceStretch", {
    name: "GLCT.keybindings.advanceStretch",
    editable: [{ key: "BracketRight", modifiers: ["Alt"] }],
    onDown: () => { if (game.user.isGM && Features.on("timeHud.gmControls")) TimeEngine.advanceStep("stretch"); return true; },
    restricted: true
  });

  // The Tension Clock's two calls, GM only (the clock gates itself: a world
  // without it running has no Tension.running and the key does nothing).
  game.keybindings.register(MODULE_ID, "tension.timePasses", {
    name: "GLTN.keys.timePasses",
    editable: [{ key: "KeyT", modifiers: ["Alt", "Shift"] }],
    onDown: () => { if (game.user.isGM && Tension.running) Tension.timePasses(); return true; },
    restricted: true
  });

  game.keybindings.register(MODULE_ID, "tension.risky", {
    name: "GLTN.keys.risky",
    editable: [{ key: "KeyR", modifiers: ["Alt", "Shift"] }],
    onDown: () => { if (seesTruth() && Tension.running) Tension.risky(); return true; },
    restricted: true
  });

  game.keybindings.register(MODULE_ID, "ct.openCalendar", {
    name: "GLCT.keybindings.openCalendar",
    editable: [{ key: "KeyC", modifiers: ["Alt"] }],
    onDown: async () => { if (!Features.on("timeHud.calendar")) return true; const { CalendarView } = await import("./apps/calendar-view.js"); CalendarView.show(); return true; },
    restricted: false
  });

  game.keybindings.register(MODULE_ID, "ct.toggleTracker", {
    name: "GLCT.keybindings.toggleTracker",
    editable: [{ key: "KeyR", modifiers: ["Alt"] }],
    onDown: () => { if (Features.on("trackers.dock")) toggleTrackerHud(); return true; },
    restricted: false
  });

  game.keybindings.register(MODULE_ID, "ct.toggleWeather", {
    name: "GLCT.keybindings.toggleWeather",
    editable: [{ key: "KeyW", modifiers: ["Alt"] }],
    onDown: () => { if (Features.on("weather")) WeatherHud.toggle(); return true; },
    restricted: false
  });

}

async function toggleHud() {
  if (!GlctHud.instance?.rendered) { await GlctHud.open(); return; }
  await GlctHud.instance.close();
}

async function toggleTrackerHud() {
  const open = TrackerHud.instance?.rendered;
  if (!open) { await TrackerHud.open(); }
  else { await TrackerHud.instance.close(); }
  try { await game.settings.set(MODULE_ID, SETTINGS.trackerHudHidden, !!open); } catch { /* ignore */ }
}

/** The Weather window and editor can outlive the Time HUD. Only pass the
 * public Watch to their sky, independent of optional scene tint. */
function syncWatchLight(state) {
  WeatherEffect.setWatch(state.watchIndex);
  applySceneTint(state);
}

/** Subtle full-board tint for the current Watch's Light (opt-in): Dawn cool,
 *  Dusk warm, Midnight deep blue, Daylight clear. */
function applySceneTint(state) {
  const enabled = Features.on("timeHud.sceneTint");
  let overlay = document.getElementById("glct-scene-tint");
  if (!enabled) { overlay?.remove(); return; }
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "glct-scene-tint";
    Object.assign(overlay.style, {
      position: "fixed", inset: "0", pointerEvents: "none", zIndex: "1",
      mixBlendMode: "soft-light", transition: "background 1.4s ease", opacity: "0.5"
    });
    (document.getElementById("board") ?? document.body).after(overlay);
  }
  // Writing the same value back still invalidates style on a full-viewport
  // soft-light layer, and this runs on every updateWorldTime — which in PF2e is
  // every combat round. The tint only moves when the watch glow does, so the
  // last applied value is cached on the element (its lifetime is exactly the
  // cache's valid lifetime: the overlay is removed when the feature is off).
  if (overlay.dataset.glctGlow === state.watch.glow) return;
  overlay.dataset.glctGlow = state.watch.glow;
  overlay.style.background = `radial-gradient(120% 90% at 50% 0%, ${state.watch.glow}, transparent 70%)`;
}
