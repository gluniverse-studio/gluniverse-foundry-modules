/**
 * GLUniverse Suite — core settings + the unified "Feature Manager" menu.
 */

import {
  SUITE_ID, SETTING_MODULE_CONFIG, SETTING_MIGRATION, SETTING_UI_SCALE, SETTING_UI_SCALE_FEATURES,
  SETTING_HEADER_ICON_ONLY
} from "./const.mjs";
import { Suite } from "./registry.mjs";
import { SuiteConfigApp } from "./suite-config-app.mjs";
import { registerFaceFrameSettings } from "./face-frame.mjs";
import { applyUiScale, rescaleWindows, UI_SCALE_MIN, UI_SCALE_MAX, SCALE_STEP } from "./ui-scale.mjs";
import { UiScaleApp, syncScaleWindow } from "./ui-scale-app.mjs";

/**
 * The Interface Scale lives in core/ui-scale.mjs: `applyUiScale()` pushes the
 * global scale (`--gl-ui-scale`) and every feature's factor onto <html>,
 * styles/gl-tokens.css zooms each feature's HUDs with its own product, and
 * `rescaleWindows()` hands every suite window its feature's scale through
 * Foundry's `position.scale`. Per-client, so only the local screen moves.
 */
export { applyUiScale, UI_SCALE_MIN, UI_SCALE_MAX };

/**
 * Reflect the GM's "icon-only sheet header buttons" choice on `<body>`.
 * styles/gl-tokens.css collapses the label text of header buttons/controls
 * while the class is present (icons and tooltips stay).
 */
export function applySheetHeaderIconOnly(value) {
  let v = value;
  if (typeof v !== "boolean") {
    try { v = !!game.settings.get(SUITE_ID, SETTING_HEADER_ICON_ONLY); } catch { v = false; }
  }
  document.body?.classList.toggle("gl-header-icons-only", v);
}

export function registerCoreSettings() {
  // Master enable/disable blob, edited via the Feature Manager menu.
  game.settings.register(SUITE_ID, SETTING_MODULE_CONFIG, {
    scope: "world",
    config: false,
    type: Object,
    default: {},
  });

  // Tracks which one-time data migrations have run.
  game.settings.register(SUITE_ID, SETTING_MIGRATION, {
    scope: "world",
    config: false,
    type: Object,
    default: {},
  });

  // Suite-wide interface scale — a per-client preference every user (GM or
  // player) can set to size every UI the suite injects. Surfaced as a pinned
  // section in the Control Center; applied live via `--gl-ui-scale`.
  game.settings.register(SUITE_ID, SETTING_UI_SCALE, {
    name: "GLS.config.uiScale.name",
    hint: "GLS.config.uiScale.hint",
    scope: "client",
    config: true,
    type: Number,
    range: { min: UI_SCALE_MIN, max: UI_SCALE_MAX, step: SCALE_STEP },
    default: 1,
    onChange: () => { applyUiScale(); rescaleWindows(); syncScaleWindow(); },
  });

  // Each feature's own factor on top of the Interface Scale ({ featureId: n },
  // 1 when absent). Per-client, edited in the Interface Scale window below.
  game.settings.register(SUITE_ID, SETTING_UI_SCALE_FEATURES, {
    scope: "client",
    config: false,
    type: Object,
    default: {},
    onChange: () => { applyUiScale(); rescaleWindows(); syncScaleWindow(); },
  });

  // The Interface Scale window: the global slider and one per feature. Every
  // user may open it (the settings it writes are their own).
  game.settings.registerMenu(SUITE_ID, "core.uiScaleMenu", {
    name: "GLS.uiScale.menu.name",
    label: "GLS.uiScale.menu.label",
    hint: "GLS.uiScale.menu.hint",
    icon: "fa-solid fa-up-right-and-down-left-from-center",
    type: UiScaleApp,
    restricted: false,
  });

  // GM choice, applied on every client: sheet-header buttons render icon-only
  // (labels collapse to tooltips) so crowded sheet headers stay compact.
  game.settings.register(SUITE_ID, SETTING_HEADER_ICON_ONLY, {
    name: "GLS.config.headerIconOnly.name",
    hint: "GLS.config.headerIconOnly.hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: false,
    onChange: (v) => applySheetHeaderIconOnly(!!v),
  });

  // Face framing for portraits (initiative, stage, stream): GM choice, shared cache.
  registerFaceFrameSettings();

  // The premium etched-glass Control Center. Unrestricted so players can open it
  // to tune their own per-client preferences; it renders a focused, read-only
  // view for non-GMs (no feature toggles, no GM editors — see suite-config-app).
  game.settings.registerMenu(SUITE_ID, "featureManager", {
    name: "GLS.config.menu.name",
    label: "GLS.config.menu.label",
    hint: "GLS.config.menu.hint",
    icon: "fa-solid fa-sliders",
    type: SuiteConfigApp,
    restricted: false,
  });
}
