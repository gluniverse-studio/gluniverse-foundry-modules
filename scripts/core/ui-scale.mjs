/**
 * GLUniverse Suite — the Interface Scale (core.uiScale) and each feature's own
 * scale on top of it (core.uiScaleFeatures).
 *
 * A feature is drawn at `global × factor`. The global scale is `--gl-ui-scale`
 * on <html>; each factor that is not 1 is `--gl-ui-scale-f-<featureId>` there,
 * and styles/gl-tokens.css re-declares `--gl-ui-scale` on that feature's roots
 * as the product. Everything inside a root (its zoom, its `100vh / scale`
 * corrections, the initiative rail's transform) reads the inherited value, so a
 * feature follows its own scale with nothing of its own to change.
 *
 * HUDs and overlays are scaled by CSS `zoom` (the root list in
 * styles/gl-tokens.css). A Foundry-managed window cannot be: Foundry writes its
 * `left`/`top` in screen pixels and drags it by the raw pointer delta, and CSS
 * zoom multiplies an element's own insets, so a zoomed window opens off-centre,
 * runs ahead of the pointer by the zoom and can leave the screen. Foundry's own
 * `position.scale` (a top-left transform it centres, clamps, drags and resizes
 * with) is the road for windows, and this module drives it.
 *
 * Every suite surface is named here exactly once, under the feature that owns
 * it (SCALE_SURFACES). `roots` must match the per-feature blocks in
 * gl-tokens.css (tests/ui-scale.test.mjs holds the two together). When a
 * feature adds a HUD or a window, add it here and, for a HUD, in gl-tokens.css.
 * The Control Center and the Interface Scale window are left out on purpose:
 * they host the sliders, and must not resize under the cursor.
 */

import { SUITE_ID, SETTING_UI_SCALE, SETTING_UI_SCALE_FEATURES } from "./const.mjs";

/** Bounds of the global scale and of each feature's factor. */
export const UI_SCALE_MIN = 0.6;
export const UI_SCALE_MAX = 1.6;
export const FEATURE_SCALE_MIN = 0.5;
export const FEATURE_SCALE_MAX = 2;
export const SCALE_STEP = 0.05;

/** A feature's factor when this client has set none (1 when unlisted). */
export const FEATURE_SCALE_DEFAULTS = Object.freeze({});
export const defaultFactor = (featureId) => FEATURE_SCALE_DEFAULTS[featureId] ?? 1;

/** The pseudo-owner of surfaces that belong to the suite itself: they follow
 *  the global scale only and get no slider of their own. */
export const CORE_SURFACES = "core";

/**
 * Every surface the Interface Scale sizes, by owning feature.
 *   roots    HUD/overlay root selectors (zoomed, or scaled by their own
 *            transform), exactly as gl-tokens.css lists them
 *   ids      ApplicationV2 window ids Foundry positions
 *   classes  window classes, for windows with runtime ids and suite prompts
 */
export const SCALE_SURFACES = Object.freeze({
  [CORE_SURFACES]: { roots: [".glqp"], ids: ["gluniverse-foundry-modules-portrait-framing"], classes: ["gl-portrait-cropper"] },
  "clocks-tracker": {
    roots: ["#glct-hud"],
    ids: ["glct-calendar", "glct-calendar-editor", "glct-events", "glct-module-config", "glct-watch-names-editor"],
    classes: ["glct-settime"],
  },
  "clocks-trackers": { roots: ["#glct-tracker-hud"], ids: [], classes: ["glct-trk-dialog"] },
  "clocks-tension": { roots: [], ids: [], classes: ["gltn-dialog"] },
  "clocks-weather": { roots: ["#glct-weather-hud"], ids: ["glct-weather-editor"], classes: [] },
  "initiative": {
    roots: [".gluni-initiative", ".gluni-context-menu", ".gluni-break-gauge-editor"],
    ids: [],
    classes: ["gluni-portrait-dialog", "gluni-adhoc-dialog"],
  },
  "pf2e-rail": { roots: ["#gph-host", ".gph-trw-win", ".gph-ev-native"], ids: [], classes: [] },
  "stream-pacer": { roots: ["#stream-pacer-hud", "#sp-band > .sp-lanes"], ids: ["stream-pacer-exempt-users", "stream-pacer-peril-text"], classes: [] },
  "timer": { roots: ["#gltimer-hud"], ids: ["gltimer-panel"], classes: [] },
  "insight": { roots: [".insight-notification"], ids: ["insight-compose-dialog"], classes: [] },
  "stage": { roots: [".glstage-comms"], ids: [], classes: ["glstage-dir-app"] },
  "theatre": { roots: [".glth-window"], ids: [], classes: ["glth-dialog"] },
  "hexcrawl": { roots: [".glhex-tooltip"], ids: ["glhex-import"], classes: ["glhex-app", "glhex-dialog"] },
  "roleplay-chat": { roots: ["#glrp-lane > .glrp-line", "#glrp-lane > .glrp-speak-lane"], ids: [], classes: [] },
  "handouts": { roots: ["#glho-tab", "#glho-cards", ".glho-hand-info", ".glho-desk-bar", ".glho-write"], ids: ["glho-maker"], classes: [] },
  "diorama": { roots: [".gldio-toast"], ids: [], classes: ["gldio-app", "gldio-env", "gldio-graphics", "gldio-standee"] },
  "critical": { roots: [], ids: ["gluniverse-foundry-modules-critical-gm-config", "gluniverse-foundry-modules-critical-actor-config"], classes: [] },
  "statsblock-import": { roots: [], ids: ["gluniverse-pf2e-statblock-importer", "gluni-reflavor"], classes: [] },
  "loot-gen": { roots: [], ids: ["gllg-llm-log", "gllg-auditor"], classes: ["gllg-generate"] },
  "destiny-dice": { roots: [], ids: ["glddf-face-config"], classes: [] },
  "mythic-gme": { roots: [], ids: ["gmyth-panel"], classes: [] },
  "flatfinder": { roots: [], ids: ["flatfinder-planner"], classes: [] },
  "trauma": { roots: [], ids: ["gltr-rest"], classes: [] },
  "pf2e-status": { roots: [], ids: [], classes: ["glcs-app"] },
  "pf2e-solo": { roots: ["#glsolo-prompt"], ids: [], classes: ["glsolo-app"] },
  "pf2e-aoe": { roots: [], ids: ["gl-aoe-profiles"], classes: ["gl-aoe-create-dialog"] },
  "pf2e-creaturedex": { roots: [], ids: ["gldex-app", "gldex-falsify"], classes: [] },
  "pf2e-fx": { roots: [], ids: ["glfx-rules"], classes: ["glfx-look"] },
  "pf2e-odds": { roots: [], ids: ["glod-observations"], classes: [] },
  "pf2e-recall": { roots: [], ids: ["glrk-app"], classes: [] },
  "pf2e-variant-rules": { roots: [], ids: ["glvr-dent-config"], classes: ["glvr-cfg-root"] },
  "spotlight-roll": { roots: [], ids: ["glsr-request"], classes: [] },
  "stream": { roots: [], ids: ["gluniverse-foundry-modules-stream-control-room", "gluniverse-foundry-modules-stream-chat-filter"], classes: [] },
  "stream-targets": { roots: [], ids: ["gluniverse-targeting-lines-editor"], classes: [] },
});

/** The features that get a slider of their own, in the order they are listed. */
export const SCALED_FEATURES = Object.freeze(Object.keys(SCALE_SURFACES).filter((id) => id !== CORE_SURFACES));

const WINDOW_OWNER = new Map();
const CLASS_OWNER = new Map();
for (const [owner, s] of Object.entries(SCALE_SURFACES)) {
  for (const id of s.ids) WINDOW_OWNER.set(id, owner);
  for (const c of s.classes) CLASS_OWNER.set(c, owner);
}

const round = (v) => Math.round(v * 1000) / 1000;
const bound = (v, lo, hi, fallback = 1) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

/** The global scale, bounded. */
export const clampGlobalScale = (v) => bound(v, UI_SCALE_MIN, UI_SCALE_MAX);

/** A stored factor map made total: known features only, bounded, a missing
 *  factor at its default, and a factor of 1 dropped where 1 is the default (it
 *  needs no entry). A feature with another default keeps its entry, even at 1,
 *  or the next read would put the default back. */
export function sanitizeFactors(raw) {
  const out = {};
  const given = raw && typeof raw === "object" ? raw : {};
  for (const id of SCALED_FEATURES) {
    const d = defaultFactor(id);
    const f = id in given ? round(bound(given[id], FEATURE_SCALE_MIN, FEATURE_SCALE_MAX, d)) : d;
    if (f !== 1 || d !== 1) out[id] = f;
  }
  return out;
}

/** What `featureId` is drawn at: the global scale times its own factor. */
export function effectiveScale(global, factors, featureId) {
  const g = clampGlobalScale(global);
  if (!featureId || featureId === CORE_SURFACES) return round(g);
  const f = Number(factors?.[featureId]);
  return round(g * (Number.isFinite(f) && f > 0 ? f : defaultFactor(featureId)));
}

/** Fired after the scales on <html> change (saved or previewed). A feature
 *  that places itself from measured sizes (the initiative rail's fit and its
 *  room under the Resource Trackers dock) measures again on it: a zoom or a
 *  transform changes no layout size, so no ResizeObserver sees it. */
export const UI_SCALE_HOOK = "gluniverse.uiScale.changed";

/** The CSS custom property that carries `featureId`'s factor. */
export const factorVar = (featureId) => `--gl-ui-scale-f-${featureId}`;

/** The feature that owns `app`, or null when it is not a suite window. */
export function windowOwner(app) {
  if (!app || app.options?.window?.positioned === false) return null;
  const id = app.id ?? app.options?.id;
  if (WINDOW_OWNER.has(id)) return WINDOW_OWNER.get(id);
  for (const c of app.options?.classes ?? []) if (CLASS_OWNER.has(c)) return CLASS_OWNER.get(c);
  return null;
}

/** Is `app` a suite window Foundry positions (and so one this module scales)? */
export const isScaledWindow = (app) => windowOwner(app) !== null;

/* ------------------------------ live state ------------------------------- */

const read = (key, fallback) => {
  try { return game.settings.get(SUITE_ID, key); } catch { return fallback; }
};

/** A preview the Interface Scale window is showing before it is saved. */
let preview = null;

/** The scales in force on this screen: { global, factors }. */
export function currentScales() {
  if (preview) return preview;
  return {
    global: clampGlobalScale(read(SETTING_UI_SCALE, 1)),
    factors: sanitizeFactors(read(SETTING_UI_SCALE_FEATURES, {})),
  };
}

/** The current Interface Scale (the global one). */
export const currentUiScale = () => currentScales().global;

/** What `featureId` is drawn at on this screen. */
export const featureScale = (featureId) => {
  const { global, factors } = currentScales();
  return effectiveScale(global, factors, featureId);
};

const written = new Set();

/**
 * Push the scales onto <html>: `--gl-ui-scale` (global) and one factor property
 * for every feature whose factor is not 1. Passing `scales` previews them
 * without saving (the Interface Scale window drags its sliders through this);
 * `applyUiScale()` with nothing goes back to the stored settings.
 */
export function applyUiScale(scales) {
  preview = scales ? { global: clampGlobalScale(scales.global), factors: sanitizeFactors(scales.factors) } : null;
  const { global, factors } = currentScales();
  const root = document.documentElement;
  if (!root) return;
  root.style.setProperty("--gl-ui-scale", String(global));
  for (const id of [...written]) {
    if (id in factors) continue;
    root.style.removeProperty(factorVar(id));
    written.delete(id);
  }
  for (const [id, f] of Object.entries(factors)) {
    root.style.setProperty(factorVar(id), String(f));
    written.add(id);
  }
  globalThis.Hooks?.callAll?.(UI_SCALE_HOOK, { global, factors });
}

/** Write `scale` onto a window: Foundry's transform, and the inherited
 *  `--gl-ui-scale` its own `100vh / scale` corrections read. */
function scaleWindow(app, scale, { position = true } = {}) {
  app.element?.style?.setProperty("--gl-ui-scale", String(scale));
  if (position) {
    try { app.setPosition({ scale }); } catch { /* a window mid-close */ }
  }
}

/** Scale every open suite window to its feature's scale, keeping each on screen. */
export function rescaleWindows() {
  for (const app of foundry.applications.instances?.values?.() ?? []) {
    const owner = windowOwner(app);
    if (!owner || !app.rendered) continue;
    const scale = featureScale(owner);
    if (app.position?.scale === scale) scaleWindow(app, scale, { position: false });
    else scaleWindow(app, scale);
  }
}

let wired = false;
/** Hand a suite window its scale before its first paint, so Foundry centres
 *  and clamps it at that size. Every later render keeps the stored scale. */
export function initWindowScale() {
  if (wired) return;
  wired = true;
  Hooks.on("preRenderApplicationV2", (app, _context, options) => {
    if (!options?.isFirstRender) return;
    const owner = windowOwner(app);
    if (!owner) return;
    options.position = Object.assign(options.position ?? {}, { scale: featureScale(owner) });
  });
  Hooks.on("renderApplicationV2", (app) => {
    const owner = windowOwner(app);
    if (owner) scaleWindow(app, app.position?.scale ?? featureScale(owner), { position: false });
  });
}
