/**
 * GLUniverse Suite — the Interface Scale (core.uiScale) on suite WINDOWS.
 *
 * HUDs and overlays are scaled by CSS `zoom` (the root list in
 * styles/gl-tokens.css). A Foundry-managed window cannot be: Foundry writes its
 * `left`/`top` in screen pixels and drags it by the raw pointer delta, and CSS
 * zoom multiplies an element's own insets, so a zoomed window opens off-centre,
 * runs ahead of the pointer by the zoom and can leave the screen. Foundry's own
 * `position.scale` (a top-left transform it centres, clamps, drags and resizes
 * with) is the road for windows, and this module drives it.
 *
 * A suite window is named here, by id or by class, exactly once. When a
 * feature adds a window, add it to SCALED_WINDOWS. The Control Center is left
 * out on purpose: it hosts the slider, and must not resize under the cursor.
 */

import { SUITE_ID, SETTING_UI_SCALE } from "./const.mjs";

/** Every suite ApplicationV2 window (and suite-skinned DialogV2) Foundry positions. */
export const SCALED_WINDOWS = Object.freeze({
  ids: Object.freeze([
    // clocks-tracker
    "glct-calendar", "glct-calendar-editor", "glct-weather-editor", "glct-events",
    "glct-module-config", "glct-watch-names-editor",
    // breath-and-blood
    "glbab-rest", "glbab-treat",
    // critical
    "gluniverse-foundry-modules-critical-gm-config", "gluniverse-foundry-modules-critical-actor-config",
    // stream-pacer
    "stream-pacer-exempt-users", "stream-pacer-peril-text",
    // statsblock-import
    "gluniverse-pf2e-statblock-importer", "gluni-reflavor",
    // loot-gen
    "gllg-llm-log", "gllg-auditor",
    // insight, destiny-dice, timer, mythic-gme
    "insight-compose-dialog", "glddf-face-config", "gltimer-panel", "gmyth-panel",
    // hexcrawl
    "glhex-import",
    // level-ground, trueworld
    "gllvg-window", "gltw-window",
    // pf2e-aoe, creaturedex, fx, odds, recall, variant rules
    "gl-aoe-profiles", "gldex-app", "gldex-falsify", "glfx-rules", "glod-observations",
    "glrk-app", "glvr-dent-config",
    // spotlight-roll
    "glsr-request",
    // stream, stream-cards, stream-targets
    "gluniverse-foundry-modules-stream-control-room", "gluniverse-foundry-modules-stream-chat-filter",
    "gluniverse-foundry-modules-portrait-framing", "gluniverse-targeting-lines-editor",
  ]),
  classes: Object.freeze([
    // windows with runtime ids, and every suite-skinned prompt
    "glhex-app", "glhex-dialog",
    "gldio-app", "gldio-env", "gldio-graphics", "gldio-standee",
    "glfx-look",
    "glth-editor", "glth-dialog",
    "glstage-dir-app",
    "glbab-dialog-frame",
    "glct-trk-dialog", "glct-settime", "gltn-dialog",
    "gluni-portrait-dialog", "gluni-adhoc-dialog",
    // core: the sheet's Portrait Framing window
    "gl-portrait-cropper",
    "gllg-generate",
    "gl-aoe-create-dialog", "glvr-cfg-root", "gltw-dialog-frame",
  ]),
});

const IDS = new Set(SCALED_WINDOWS.ids);
const CLASSES = new Set(SCALED_WINDOWS.classes);

/** Is `app` a suite window Foundry positions (and so one this module scales)? */
export function isScaledWindow(app) {
  if (!app || app.options?.window?.positioned === false) return false;
  const id = app.id ?? app.options?.id;
  if (IDS.has(id)) return true;
  return (app.options?.classes ?? []).some((c) => CLASSES.has(c));
}

/** The current Interface Scale, as `--gl-ui-scale` on <html> carries it. */
export function currentUiScale() {
  const v = Number.parseFloat(document.documentElement?.style.getPropertyValue("--gl-ui-scale"));
  if (Number.isFinite(v) && v > 0) return v;
  try { return Number(game.settings.get(SUITE_ID, SETTING_UI_SCALE)) || 1; } catch { return 1; }
}

/** Scale every open suite window to `scale`, keeping each one on screen. */
export function rescaleWindows(scale = currentUiScale()) {
  for (const app of foundry.applications.instances?.values?.() ?? []) {
    if (!isScaledWindow(app) || !app.rendered) continue;
    try { app.setPosition({ scale }); } catch { /* a window mid-close */ }
  }
}

let wired = false;
/** Hand a suite window its scale before its first paint, so Foundry centres
 *  and clamps it at that size. Every later render keeps the stored scale. */
export function initWindowScale() {
  if (wired) return;
  wired = true;
  Hooks.on("preRenderApplicationV2", (app, _context, options) => {
    if (!options?.isFirstRender || !isScaledWindow(app)) return;
    const scale = currentUiScale();
    options.position = Object.assign(options.position ?? {}, { scale });
  });
}
