import { createTimeline, stagger, cubicBezier, createMotionOwner, motionDuration } from "../../core/motion.mjs";
import { onSocket, emitSocket } from "../../core/socket.mjs";
import { railDecorFor } from "../../core/rail-decor.mjs";
import { mountTracker } from "../../core/player-initiative.mjs";
import { onThemeChange, scaledMs } from "../../core/theme.mjs";
import { faceLocator } from "../../core/face-frame.mjs";
import { CARD_BOX, TURN_ENGRAVING, EYE_FRAMES, EYE_X, STRIP_BLEED, CONDITION_CHIP_MAX, cardKind, eyeFrames, hpReading, medallion, medallionKind, nextCandidate, roundDial, portraitHeight, stripBoxes } from "./cutline.mjs";
import { Budget, supersampleFloor } from "../../core/budget.mjs";
import { Surfaces } from "../../core/gl-surfaces.mjs";
import { registerPortraitPanel } from "../../core/portrait-panels.mjs";
import { coverToCrop, cropToCover } from "../../core/portrait-crop.mjs";
import { cssZoom } from "../../core/util.mjs";
import { UI_SCALE_HOOK } from "../../core/ui-scale.mjs";

/**
 * Wall-clock for a timer that shadows a CSS animation on the rail.
 *
 * Every duration in initiative.css now derives through `--gl-motion-scale`, so
 * the `setTimeout`s that strip an animation class when it finishes have to move
 * with it — otherwise a `cinematic` tier (1.4x) fires cleanup mid-animation and
 * the card snaps, while a `none` tier (0x) leaves the class on for most of a
 * second after the animation already resolved.
 *
 * The floor keeps cleanup on a later tick than the class was added, which the
 * 0x tier still needs; pass the millisecond figure exactly as the stylesheet
 * writes it and let this do the scaling.
 */
const animMs = (ms) => scaledMs(ms, null, 16);

/** Raised locally by combat-intro just before startCombat(); see queueArrival. */
const HANDOFF_HOOK = "gluniverse.combatIntro.handoff";
/** Raised once by combat-intro when its canStart can first answer true. */
const READY_HOOK = "gluniverse.combatIntro.ready";
/** Raised by the rail the moment its arrival has primed every card: the intro may now drop its own copies. */
const ARRIVED_HOOK = "gluniverse.initiative.arrived";
/** How long a handoff waits for its combat to actually start. */
const ARRIVAL_TTL_MS = 6000;

// True when Foundry's socket subsystem is live. Emits are routed through the
// suite's shared dispatcher (emitSocket); this guard only gates the optimistic
// "broadcast to peers" paths, falling back to local-only behaviour otherwise.
const socketReady = () => Boolean(game?.socket);
import {
    MODULE_ID, FEATURE_ID, SOCKET_NAME, SETTINGS, TOKEN_OVERLAY_PALETTE, DISPOSITION_PALETTE,
  ACTIVE_SHADER_PALETTE, getDispositionColors, syncDispositionPalette, FLAGS, SKINS, DEFAULT_SKIN, skinOf,
  BREAK_GAUGE_DEFAULT_MAX, BREAK_GAUGE_MODES, BREAK_GAUGE_FLASH_SEC, BREAK_GAUGE_SHEEN_SEC,
  VISIBILITY, PF2E_GUARD_BREAK_EFFECT_SLUG, PF2E_GUARD_BREAK_PENALTY,
  LOCALIZATION_FALLBACKS, ADHOC_DEFAULT_TYPE, ADHOC_TYPES, ADHOC_VISIBILITY_MODES,
  ADHOC_LIFECYCLE, ADHOC_LIFECYCLE_MODES, STATUS_ANIMATION, ADHOC_ICON_CHOICES,
  COMBATANT_RENDER_UPDATE_KEYS, ACTOR_RENDER_UPDATE_KEYS, FALLBACK_PORTRAIT,
  PORTRAIT_MIN_PIXELS, CONFIGURABLE_ACTOR_TYPES, PORTRAIT_FRAME_DEFAULTS,
  PORTRAIT_FRAME_LIMITS
} from "./constants.mjs";
import { normalizeInitiativeNumber, getDisposition, formatRound, formatInitiative, localize, formatLocalized, modulo, clamp, wait, escapeHTML, escapeAttr, escapeCSSIdentifier, dragPlacement, drawnScale, cardDragOffset } from "./util.mjs";
import { FX_SUPERSAMPLE, FX_GLSL_NOISE, FX_FRAG_BREAK, FX_FRAG_DYING, FX_FRAG_DELAY, FX_FRAG_SCRAMBLE, FX_FRAG_TYRANT, FX_FRAG_TURN, FX_FRAG_TURN_BAKE, FX_FRAG_TURN_PLAY, FX_FRAG_DOWNSAMPLE, rgbFloat, FX_VERT_MESH, makeFxMesh, setFxMeshQuad, destroyFxMesh } from "./gl.mjs";
import { TokenOverlayManager, getMarkerSheets, prewarmStatusShaders } from "./token-overlay.mjs";
import { patchRail } from "./rail-patch.mjs";
import { DiceHold, isInitiativeRollMessage, combatantsForMessage, COMBAT_INTRO_FLAG } from "./dice-hold.mjs";
import { diceSettled, DICE_WAIT_MS } from "../../core/dice-wait.mjs";
/**
 * Boss Creatures reads, from the PF2e variant rules feature.
 *
 * A deliberate cross-feature import rather than two agreeing string constants:
 * the flag shape and the tier names then have exactly one definition and this
 * file cannot drift from it. Both functions are pure, read their enable setting
 * at call time, and return null when the rule is off or the world is not PF2e,
 * so an ordinary encounter is unaffected and nothing runs at import time.
 */
import { bossBadge } from "../pf2e-variant-rules/boss/profile.mjs";
import { turnMarker } from "../pf2e-variant-rules/boss/initiative.mjs";
import { getPF2eDyingState, getDnd5eDeathState, getDyingState, COVERED_CONDITION_SLUGS, isPrimaryCondition, getConditionBadgeValue, getHiddenConditionKeys, getPrimaryConditionTags, getConditionTags, getConditionTone, renderConditionLabels, findPF2eGuardBreakEffects, getGuardBreakState, getBreakGaugeState, renderBreakGaugeBar, renderDyingPips, renderDeathSavePips } from "./conditions.mjs";


// Exported as a live binding: token-overlay.mjs reads `overlay` (enabled state,
// isDelayed, resolveVisibility, getTurnMarkerTargets) and relies on this binding
// updating when the `ready` hook assigns the instance below.
export let overlay;
let tokenOverlays;
let cardFX;
let breakGaugeEditor = null;
const portraitQualityCache = new Map();

// Suite lifecycle: these three functions are invoked by the feature adapter
// (index.mjs). registerSettings() runs unconditionally at init so the toggles
// exist; onInit()/onReady() run only when the feature is enabled. Nothing is
// done at import time except defining classes/functions.

export { registerSettings };

export function onReady() {
  overlay = new GLUniverseInitiativeOverlay();
  // The card FX renderer is a whole second WebGL context. It is built lazily —
  // warmed at idle once a combat is on screen (see render), or on the first
  // card that needs an effect — rather than at ready in every session.
  cardFX = new CardFXManager();
  overlay.mount();
  overlay.render();
  tokenOverlays = new TokenOverlayManager();
  refreshNativeTurnMarkerSuppression();
  // Build the guard-break splash renderer AND warm it: the fracture now runs
  // live every frame rather than from a baked filmstrip, and a GL program is not
  // really compiled when linkProgram returns — drivers specialize on first draw.
  // One off-screen draw of each program here is what keeps the first break of a
  // session as smooth as the tenth.
  getBreakSplashRenderer()?.warm?.();

  // Route the feature's socket messages through the suite's shared dispatcher.
  onSocket(FEATURE_ID, data => overlay?.handleSocket(data));

  // A cinematic combat start (combat-intro) hands its cards over just before
  // the GM starts the combat. Held briefly, and played instead of the round
  // splash when that start lands (see onCombatUpdate / playArrival).
  Hooks.on(HANDOFF_HOOK, payload => overlay?.queueArrival(payload));
  // canStart answers false until combat-intro has finished its own ready, so
  // the Cinematic start button can only appear on a render after that.
  Hooks.on(READY_HOOK, () => overlay?.renderSoon());
  // The Resource Trackers dock shares the rail's corner by default. It is never
  // imported: the rail only measures the element (measurePlacement), and these
  // two tell it the dock has appeared or gone.
  Hooks.on("renderTrackerHud", () => overlay?.refitSoon());
  Hooks.on("closeTrackerHud", () => overlay?.refitSoon());
  // A new interface scale (the suite's, the rail's or the dock's own) changes
  // how big both are on screen without changing a layout size, so neither the
  // dock's ResizeObserver nor a render notices: placement and fit go stale.
  // A card drag caches the shell's scale and its drop midpoints, so one that is
  // live when the scale moves (a focused slider stepped by key) is dropped.
  Hooks.on(UI_SCALE_HOOK, () => { overlay?.finishCardDrag(); overlay?.refitSoon(); });

  // PIXI filters and WebGL shaders cannot observe a CSS custom-property change,
  // so the rail registers its repaint path with the suite's theme module. Any
  // retheme that calls refreshTheme() repaints the live FX rather than leaving
  // the canvas layers on the previous palette until the next redraw.
  onThemeChange(() => {
    try { cardFX?.notifyThemeChange?.(); } catch { /* renderer may be gone */ }
    try { tokenOverlays?.notifyThemeChange?.(); } catch { /* ditto */ }
    try { breakSplashRenderer?.rebake?.(); } catch { /* ditto */ }
    try { overlay?.render?.(); } catch { /* ditto */ }
  });
}

// All Foundry hooks are attached here (called at init only when the feature is
// enabled & available), so a disabled feature stays completely inert.
export function onInit() {
  Hooks.on("createCombat", () => overlay?.renderSoon());
  Hooks.on("preDeleteCombat", combat => overlay?.removeAllPF2eGuardBreakEffects(combat));
  Hooks.on("deleteCombat", () => {
    overlay?.diceHold.clear();
    overlay?.renderSoon();
    refreshNativeTurnMarkerSuppression();
  });
  Hooks.on("updateCombat", (combat, changed) => overlay?.onCombatUpdate(combat, changed));
  // An initiative roll's message arrives before its tracker write (PF2e), so the
  // rail keeps the roller as it was until the dice land (dice-hold.mjs).
  Hooks.on("createChatMessage", message => overlay?.onInitiativeMessage(message));
  Hooks.on("createCombatant", () => overlay?.renderSoon());
  Hooks.on("preDeleteCombatant", combatant => overlay?.removePF2eGuardBreakEffect(combatant));
  Hooks.on("deleteCombatant", () => overlay?.renderSoon());
  Hooks.on("updateCombatant", (_combatant, changed) => {
    if (isRelevantCombatantUpdate(changed)) overlay?.renderSoon();
  });
  Hooks.on("updateActor", (actor, changed) => {
    if (isRelevantActorUpdate(changed) && overlay?.hasCombatActor(actor)) {
      overlay?.renderSoon();
    }
  });
  Hooks.on("createItem", item => overlay?.onActorItemChange(item?.parent));
  Hooks.on("deleteItem", item => overlay?.onActorItemChange(item?.parent));
  Hooks.on("updateItem", item => overlay?.onActorItemChange(item?.parent));
  // D&D 5e (and other systems) model conditions/statuses as ActiveEffects rather
  // than items, so the card's condition badges/background react to effect changes.
  // An effect's parent is an Actor (status applied to the token/actor) or an Item
  // whose own parent is the actor; resolve to the actor before re-rendering.
  Hooks.on("createActiveEffect", effect => overlay?.onActorItemChange(resolveEffectActor(effect)));
  Hooks.on("deleteActiveEffect", effect => overlay?.onActorItemChange(resolveEffectActor(effect)));
  Hooks.on("updateActiveEffect", effect => overlay?.onActorItemChange(resolveEffectActor(effect)));
  // The card portraits are framed in the sheet header's one Portrait Framing window
  // (core/portrait-cropper.mjs), which this panel supplies with each applicable card size.
  registerPortraitPanel(initiativePortraitPanel());
  Hooks.on("renderTokenHUD", (hud, html, data) => {
    addGuardBreakTokenHudButton(hud, html, data);
    addBreakGaugeTokenHudButton(hud, html, data);
  });
  Hooks.on("combatRound", (combat, updateData, updateOptions) => {
    if (updateOptions?.direction < 0) return;
    if (typeof updateData?.round === "number") overlay?.showRoundSplash(updateData.round, combat?.id);
  });
  Hooks.on("canvasReady", () => {
    tokenOverlays?.refresh();
    refreshNativeTurnMarkerSuppression();
    // Pre-bake the turn-marker loop sheets now that the renderer exists, so the
    // first combat doesn't pay the bake cost mid-encounter.
    try { getMarkerSheets(); } catch { /* falls back to the live shader on demand */ }
    // Compile the break/dying/delay status shaders now too, so the first time one of
    // those states appears on a token it doesn't stall on a synchronous GLSL compile.
    try { prewarmStatusShaders(); } catch { /* compiles on demand if this fails */ }
  });
  Hooks.on("refreshToken", token => hideNativeTurnMarker(token));
}

function registerSettings() {
  const rerender = () => overlay?.renderSoon();

  game.settings.register(MODULE_ID, SETTINGS.enabled, {
    name: localize("GLUNI.Settings.Enabled.Name"),
    hint: localize("GLUNI.Settings.Enabled.Hint"),
    scope: "client",
    config: true,
    type: Boolean,
    default: true,
    onChange: () => { rerender(); refreshNativeTurnMarkerSuppression(); }
  });

  game.settings.register(MODULE_ID, SETTINGS.skin, {
    name: localize("GLUNI.Settings.Skin.Name"),
    hint: localize("GLUNI.Settings.Skin.Hint"),
    scope: "world",
    config: true,
    type: String,
    choices: {
      [SKINS.etched]: localize("GLUNI.Settings.Skin.Etched"),
      [SKINS.aegis]: localize("GLUNI.Settings.Skin.Aegis")
    },
    default: DEFAULT_SKIN,
    onChange: () => {
      overlay?.applySkin();
      rerender();
    }
  });

  game.settings.register(MODULE_ID, SETTINGS.edge, {
    name: localize("GLUNI.Settings.Edge.Name"),
    hint: localize("GLUNI.Settings.Edge.Hint"),
    scope: "world",
    config: true,
    type: String,
    choices: {
      left: localize("GLUNI.Settings.Edge.Left"),
      right: localize("GLUNI.Settings.Edge.Right")
    },
    default: "right",
    onChange: rerender
  });

  game.settings.register(MODULE_ID, SETTINGS.visibleCount, {
    name: localize("GLUNI.Settings.VisibleCount.Name"),
    hint: localize("GLUNI.Settings.VisibleCount.Hint"),
    scope: "world",
    config: true,
    type: Number,
    range: {
      min: 1,
      max: 12,
      step: 1
    },
    default: 6,
    onChange: rerender
  });

  game.settings.register(MODULE_ID, SETTINGS.showAllCombatants, {
    name: localize("GLUNI.Settings.ShowAllCombatants.Name"),
    hint: localize("GLUNI.Settings.ShowAllCombatants.Hint"),
    scope: "world",
    config: true,
    type: Boolean,
    default: false,
    onChange: rerender
  });

  // Retired: delayed combatants dock under the stack (the Cutline rail has no
  // side column). Kept registered, hidden, so a stored value is not lost.
  game.settings.register(MODULE_ID, SETTINGS.delayedPlacement, {
    name: localize("GLUNI.Settings.DelayedPlacement.Name"),
    hint: localize("GLUNI.Settings.DelayedPlacement.Hint"),
    scope: "world",
    config: false,
    type: String,
    choices: {
      bottom: localize("GLUNI.Settings.DelayedPlacement.Bottom"),
      side: localize("GLUNI.Settings.DelayedPlacement.Side")
    },
    default: "side",
    onChange: rerender
  });

  game.settings.register(MODULE_ID, SETTINGS.showDefeated, {
    name: localize("GLUNI.Settings.ShowDefeated.Name"),
    hint: localize("GLUNI.Settings.ShowDefeated.Hint"),
    scope: "world",
    config: true,
    type: Boolean,
    default: false,
    onChange: rerender
  });

  // Superseded by the suite-wide interface scale (core.uiScale), which scales
  // every GLUniverse UI at once — see styles/initiative.css + core/settings.mjs.
  // Kept registered (hidden) so existing worlds don't lose the stored value.
  game.settings.register(MODULE_ID, SETTINGS.uiScale, {
    name: localize("GLUNI.Settings.UIScale.Name"),
    hint: localize("GLUNI.Settings.UIScale.Hint"),
    scope: "client",
    config: false,
    type: Number,
    range: {
      min: 0.5,
      max: 2.0,
      step: 0.05
    },
    default: 1,
    onChange: rerender
  });

  game.settings.register(MODULE_ID, SETTINGS.tokenOverlayShape, {
    name: localize("GLUNI.Settings.TokenOverlayShape.Name"),
    hint: localize("GLUNI.Settings.TokenOverlayShape.Hint"),
    scope: "world",
    config: true,
    type: String,
    choices: {
      circle: localize("GLUNI.Settings.TokenOverlayShape.Circle"),
      square: localize("GLUNI.Settings.TokenOverlayShape.Square")
    },
    default: "circle",
    onChange: () => tokenOverlays?.forceRedraw()
  });

  game.settings.register(MODULE_ID, SETTINGS.turnMarkerEnabled, {
    name: localize("GLUNI.Settings.TurnMarker.Name"),
    hint: localize("GLUNI.Settings.TurnMarker.Hint"),
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
    onChange: () => { tokenOverlays?.forceRedraw(); refreshNativeTurnMarkerSuppression(); }
  });

  game.settings.register(MODULE_ID, SETTINGS.startMarkerEnabled, {
    name: localize("GLUNI.Settings.StartMarker.Name"),
    hint: localize("GLUNI.Settings.StartMarker.Hint"),
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
    onChange: () => tokenOverlays?.forceRedraw()
  });

  game.settings.register(MODULE_ID, SETTINGS.startConnectorEnabled, {
    name: localize("GLUNI.Settings.StartConnector.Name"),
    hint: localize("GLUNI.Settings.StartConnector.Hint"),
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
    onChange: () => tokenOverlays?.forceRedraw()
  });

  game.settings.register(MODULE_ID, SETTINGS.conditionBadges, {
    name: localize("GLUNI.Settings.ConditionBadges.Name"),
    hint: localize("GLUNI.Settings.ConditionBadges.Hint"),
    scope: "client",
    config: true,
    type: Boolean,
    default: true,
    onChange: rerender
  });

  // Retired: condition chips hang in one row under their card. Kept
  // registered, hidden, so a stored value is not lost.
  game.settings.register(MODULE_ID, SETTINGS.conditionBadgeLayout, {
    name: localize("GLUNI.Settings.ConditionBadgeLayout.Name"),
    hint: localize("GLUNI.Settings.ConditionBadgeLayout.Hint"),
    scope: "client",
    config: false,
    type: String,
    choices: {
      horizontal: localize("GLUNI.Settings.ConditionBadgeLayout.Horizontal"),
      vertical: localize("GLUNI.Settings.ConditionBadgeLayout.Vertical")
    },
    default: "horizontal",
    onChange: rerender
  });

  // Retain stored values for older worlds. Guard breaks are visual only.
  game.settings.register(MODULE_ID, SETTINGS.guardBreakSound, {
    name: localize("GLUNI.Settings.GuardBreakSound.Name"),
    hint: localize("GLUNI.Settings.GuardBreakSound.Hint"),
    scope: "world",
    config: false,
    type: String,
    default: ""
  });

  game.settings.register(MODULE_ID, SETTINGS.guardBreakSoundVolume, {
    name: localize("GLUNI.Settings.GuardBreakSoundVolume.Name"),
    hint: localize("GLUNI.Settings.GuardBreakSoundVolume.Hint"),
    scope: "client",
    config: false,
    type: Number,
    range: { min: 0, max: 1, step: 0.05 },
    default: 0.8
  });

  game.settings.register(MODULE_ID, SETTINGS.position, {
    scope: "client",
    config: false,
    type: Object,
    default: {
      x: null,
      y: 120
    },
    onChange: rerender
  });
}

function getConditionBadgesEnabled() {
  try {
    return game.settings.get(MODULE_ID, SETTINGS.conditionBadges) !== false;
  } catch {
    return true;
  }
}

/** Resource Bars' colour-safe ramp, when that client setting asks for it. */
function hpRampIsSafe() {
  try {
    return game.settings.get(MODULE_ID, "rb.ramp") === "safe";
  } catch {
    return false;
  }
}

// WebGL renderer for the guard-break splash: a procedural glass-crack + shatter
// shockwave drawn additively over the existing CSS deck. It is purely
// decorative and self-contained — if a GL context can't be created the splash
// still works from CSS alone. One instance lives for the lifetime of a single
// splash element and tears itself down via destroy().
const BREAK_GL_VERT = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

// Fullscreen sibling of FX_FRAG_BREAK (the card / token break overlay). Same
// Voronoi-shard glass fracture, warp, shatter front and flowing glow that read
// so well on the cards — scaled up to the whole screen. Output is premultiplied
// (col*a, a) and the layer is screen-blended in CSS so the shards glow over the
// amber deck. A hard impact envelope fades the whole thing out fast so it never
// sits frozen after the fracture lands.
const BREAK_GL_FRAG = `
precision highp float;
varying vec2 v_uv;
uniform vec2 u_res;
uniform float u_time;       // seconds since start (keeps the glow flowing)
uniform float u_progress;   // 0..1 over the GL life
uniform float u_seed;       // per-splash randomization
uniform float u_intensity;  // 0..1 (default vs cinematic)
uniform vec3 u_break;       // amber
uniform vec3 u_hot;

vec2 gluHash2(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p + u_seed) * 43758.5453);
}
float gluHash1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + u_seed) * 43758.5453); }
float gluVNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gluHash1(i), gluHash1(i + vec2(1.0, 0.0)), f.x),
             mix(gluHash1(i + vec2(0.0, 1.0)), gluHash1(i + vec2(1.0, 1.0)), f.x), f.y);
}
float gluFbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * gluVNoise(p); p *= 2.02; a *= 0.5; } return s; }

// Second-minus-first Voronoi distance: zero exactly on the cell seams -> crisp
// shard edges, identical to the card/token break.
float gluVoroEdge(vec2 x) {
  vec2 n = floor(x), f = fract(x); float f1 = 9.0, f2 = 9.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j)); vec2 o = gluHash2(n + g); vec2 r = g + o - f; float d = dot(r, r);
    if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }
  }
  return sqrt(f2) - sqrt(f1);
}

void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 uv = v_uv;

  // Impact dead-centre on screen.
  vec2 impact = vec2(0.5);
  vec2 d = uv - impact; d.x *= aspect;
  float dist = length(d);
  float ang = atan(d.y, d.x);
  float texel = 1.0 / max(u_res.y, 1.0);

  // Warp the radius so the fracture front is irregular, not a clean circle.
  float warp = 0.16 * gluFbm(vec2(ang * 1.2 + 3.0, 1.7)) + 0.08 * gluFbm(vec2(ang * 3.3, 5.0)) - 0.12;
  float wdist = dist + warp;

  // Fast, snappy shatter front that sweeps out from the centre.
  float shatterT = clamp(u_progress * 2.6, 0.0, 1.0);
  shatterT = 1.0 - pow(1.0 - shatterT, 3.0);
  float reach = mix(1.6, 1.95, u_intensity);
  float frontR = 0.05 + reach * shatterT;
  float front = smoothstep(0.07, -0.07, wdist - frontR);
  float coverage = smoothstep(1.75, 0.06, wdist) * front;

  // Coarse shards: large bold cells near the impact, finer toward the rim.
  float scaleC = mix(6.0, 3.0, smoothstep(0.0, 1.0, dist));
  float ceC = gluVoroEdge(vec2(uv.x * aspect, uv.y) * scaleC + 7.0);
  float edgeC = 1.0 - smoothstep(0.0, max(0.011, 1.5 * scaleC * texel), ceC);

  // Fine shards: a denser second octave that snaps in slightly later for detail.
  float scaleF = scaleC * 2.5;
  float ceF = gluVoroEdge(vec2(uv.x * aspect, uv.y) * scaleF + 21.0);
  float edgeF = 1.0 - smoothstep(0.0, max(0.011, 1.5 * scaleF * texel), ceF);
  float fineGate = smoothstep(0.28, 0.72, shatterT) * 0.6;
  float shards = max(edgeC, edgeF * fineGate) * coverage;

  // Bold radial cracks shooting straight out from the centre, jittered so they
  // wander like real glass and growing with the shatter front.
  float radial = 0.0;
  for (int i = 0; i < 7; i++) {
    float fi = float(i);
    float a0 = (fi + gluHash1(vec2(fi, 3.0)) * 0.8) * 6.28318530 / 7.0;
    float jit = (gluVNoise(vec2(dist * 5.5, fi * 2.0 + 1.0)) - 0.5) * 0.45 * smoothstep(0.04, 0.4, dist);
    float da = atan(sin(ang - a0 - jit), cos(ang - a0 - jit));
    float w = mix(0.004, 0.013, gluHash1(vec2(fi, 9.0))) / max(dist, 0.05);
    float along = smoothstep(frontR * 1.05, frontR * 0.3, dist);
    radial = max(radial, smoothstep(w, 0.0, abs(da)) * along);
  }
  float crack = max(shards, radial * front);

  // Expanding shockwave ring riding the fracture front.
  float ring = smoothstep(0.05, 0.0, abs(dist - frontR)) * smoothstep(0.04, 0.3, shatterT) * (1.0 - shatterT * 0.5);

  // Flowing glow + twinkling glints keep the fracture alive, never frozen.
  float settled = smoothstep(0.4, 1.0, shatterT);
  float flow = pow(0.5 + 0.5 * sin(dist * 15.0 - u_time * 7.0), 8.0);
  float glints = pow(0.5 + 0.5 * sin(ang * 38.0 + dist * 26.0 - u_time * 5.0), 18.0) * crack;
  float glowFlow = crack * flow * settled + glints * 0.85;

  // Punchy white-hot impact core + flash, both gone almost instantly.
  float core = smoothstep(0.17, 0.0, dist) * (1.0 - smoothstep(0.0, 0.10, u_progress));
  float flash = smoothstep(0.72, 0.0, dist) * (1.0 - smoothstep(0.0, 0.16, u_progress));

  // Hard hit, then a quick fade-out so nothing lingers static.
  float env = 1.0 - smoothstep(0.30, 0.66, u_progress);

  vec3 amber = u_break, hot = u_hot, white = vec3(1.0);
  vec3 col = mix(amber, hot, clamp(crack + ring * 0.6, 0.0, 1.0));
  col = mix(col, white, clamp(core + glowFlow, 0.0, 1.0));
  float a = clamp(crack * 0.92 + core * 0.9 + glowFlow * 0.7 + flash * 0.5 + ring * 0.55, 0.0, 1.0) * env;
  gl_FragColor = vec4(col * a, a);
}`;

// Playback shader: the heavy fracture above is rendered ONCE per animation step
// into its own texture (see BreakSplashGL.bake); at play time we just blit the
// pre-baked frame. The fracture is baked square (aspect 1) so this cover-fits it
// to any viewport without turning the impact circle into an ellipse.
const BREAK_GL_PLAY_FRAG = `
precision mediump float;
varying vec2 v_uv;
uniform sampler2D u_tex;   // baked frame A
uniform sampler2D u_texB;  // baked frame B (next step)
uniform float u_mix;       // 0..1 A->B, so few baked frames still play smoothly
uniform vec2 u_cover;      // (vw/max, vh/max): centre-crop the square to cover
void main() {
  vec2 uv = (v_uv - 0.5) * u_cover + 0.5;
  // Both frames are already premultiplied (col*a, a); a lerp stays valid.
  gl_FragColor = mix(texture2D(u_tex, uv), texture2D(u_texB, uv), u_mix);
}`;

// Downsample pass for the supersampled splash bake: sample the 2x scratch texture
// (LINEAR) at the stored resolution to box-average each 2x2 block, anti-aliasing
// the procedural cracks/shards that polygon MSAA can't touch.
const BREAK_GL_DOWNSAMPLE_FRAG = `
precision mediump float;
varying vec2 v_uv;
uniform sampler2D u_src;
void main() { gl_FragColor = texture2D(u_src, v_uv); }`;

// Live fracture rendering. The splash used to pre-bake 16 frames of this shader
// at load and cross-fade between them at playback; it now runs the real field
// every frame, at the viewport's true aspect, supersampled and averaged down.
//
// Baking was originally introduced because running the full-screen procedural
// field per frame produced a visible hiccup. That diagnosis was incomplete: the
// dominant cost was the FIRST use of the program — drivers defer the real
// compile and specialization until a draw actually needs it — not the steady
// per-frame cost. `warm()` pays that once at load, off-screen, so the first
// guard break of the session is as smooth as the tenth. What baking bought was
// a flat cost; what it cost was a 16-step filmstrip that visibly repeats, a
// fixed 1024² source stretched to any viewport, and ~67MB of resident VRAM.
// Live rendering gives continuous time, native resolution, and one transient
// scratch texture.
//
// Supersampling is adaptive rather than fixed: it opens at 2× (matching the old
// bake's anti-aliasing) and steps down only if this machine actually misses
// frames. Full fidelity by default; degraded only on evidence.
//
// The rung it OPENS at rides the suite's shared budget (core/budget.mjs):
// `supersampleFloor()` is 0 unless the budget's policy says otherwise, so a
// policy floor of 1 starts one rung down and 2 at 1×. The floor and
// the slow-frame reflex below are separate: the floor follows the policy both
// ways, while rungs the reflex dropped on evidence stay dropped for the session.
const SPLASH_SS_LADDER = [2, 1.5, 1];
// Above this the scratch texture gets impractical on mid-tier GPUs regardless of
// the ladder, so the long edge is clamped before supersampling is applied.
const SPLASH_MAX_EDGE = 2048;
// A frame slower than this twice running drops one rung of the ladder.
const SPLASH_SLOW_MS = 26;

// One persistent renderer is reused across every guard break. It owns its
// canvas, its own RAF loop, and one scratch texture; if a GL context cannot be
// created the splash falls back to the CSS-only presentation.
//
// Its context is registered with the suite's surface registry
// (core/gl-surfaces.mjs). A splash plays for about a second in a whole session,
// so under a policy with a `glRelease` limit the context is freed while idle and
// rebuilt by `play()` — through `surface.use()` — before the next break draws.
// That rebuild pays the compile `warm()` exists to avoid, which is the price the
// policy chose; with the `perf` feature off nothing is ever released.
class BreakSplashGL {
  constructor() {
    this.canvas = this.makeCanvas();
    this.lifeMs = 1050;
    this.raf = 0;
    this.start = 0;
    this.host = null;
    this.gl = null;
    this.fieldProgram = null;
    this.blitProgram = null;
    this.fieldUniforms = {};
    this.blitUniforms = {};
    this.scratch = null;
    this.scratchSize = [0, 0];
    this.fbo = null;
    this.buffer = null;
    this.seed = Math.random() * 100;
    // The rung the slow-frame reflex has stepped down to on evidence. The rung
    // actually drawn is `ssIndex`, which never sits above the policy's floor.
    this.ssReflex = 0;
    this.slowFrames = 0;
    this.warmed = false;
    this.onResize = () => this.resize();
    this.surface = null;
    this.offBudget = null;

    this.colors = {
      break: [...ACTIVE_SHADER_PALETTE.splashHot],
      hot:   [...ACTIVE_SHADER_PALETTE.splashGlow]
    };

    // Only a renderer that got a context joins the registry and the budget:
    // one that failed is discarded by getBreakSplashRenderer(), and would
    // otherwise stay registered for the rest of the session.
    if (this.init()) this.attachBudget();
  }

  makeCanvas() {
    const canvas = document.createElement("canvas");
    canvas.className = "gluni-break-splash-gl";
    canvas.setAttribute("aria-hidden", "true");
    return canvas;
  }

  // The supersample rung in force: whichever is cheaper of what the reflex has
  // earned on this machine and where the policy says the ladder may start.
  get ssIndex() {
    const last = SPLASH_SS_LADDER.length - 1;
    return Math.min(last, Math.max(this.ssReflex, supersampleFloor(SPLASH_SS_LADDER.length)));
  }

  // One registration and one policy listener for the renderer's lifetime (it is
  // a session singleton), both dropped by destroy(). A policy change re-sizes
  // the scratch at once, so a floor at 1× frees the 2× texture now rather
  // than at the next guard break; ensureScratch() is a no-op when nothing moved
  // and when the context has been released.
  attachBudget() {
    this.surface = Surfaces.register({
      id: "initiative-break-splash",
      // The splash element while one is playing, else nothing — a detached
      // canvas would read as off-screen and pause the next break's first frames.
      element: () => this.host,
      pause: () => this.pause(),
      resume: () => this.resume(),
      release: () => this.release(),
      restore: () => this.restore()
    });
    this.offBudget = Budget.onChange(why => {
      if (why === "policy") this.ensureScratch();
    });
  }

  // Palette changes are now free: the field is evaluated live, so the new colours
  // are simply used by the next frame. Kept under the old name because the theme
  // system calls it.
  rebake() {
    this.colors = {
      break: [...ACTIVE_SHADER_PALETTE.splashHot],
      hot:   [...ACTIVE_SHADER_PALETTE.splashGlow]
    };
    return !!this.gl;
  }

  init() {
    const opts = { alpha: true, premultipliedAlpha: true, antialias: false };
    const gl = this.canvas.getContext("webgl", opts) || this.canvas.getContext("experimental-webgl", opts);
    if (!gl) return false;
    this.gl = gl;

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.buffer = buffer;

    const field = this.buildProgram(gl, BREAK_GL_VERT, BREAK_GL_FRAG);
    const blit = this.buildProgram(gl, BREAK_GL_VERT, BREAK_GL_DOWNSAMPLE_FRAG);
    if (!field || !blit) {
      this.gl = null;
      return false;
    }
    this.fieldProgram = field;
    this.blitProgram = blit;

    for (const program of [field, blit]) {
      gl.useProgram(program);
      const loc = gl.getAttribLocation(program, "a_pos");
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    }

    const fu = name => gl.getUniformLocation(field, name);
    this.fieldUniforms = {
      res: fu("u_res"),
      time: fu("u_time"),
      progress: fu("u_progress"),
      seed: fu("u_seed"),
      intensity: fu("u_intensity"),
      break: fu("u_break"),
      hot: fu("u_hot")
    };
    this.blitUniforms = { src: gl.getUniformLocation(blit, "u_src") };
    gl.useProgram(blit);
    gl.uniform1i(this.blitUniforms.src, 0);

    this.fbo = gl.createFramebuffer();

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    // Premultiplied source-over (the field writes col*a, a); CSS screen-blends
    // the canvas so the bright shards glow over the amber deck.
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    this.resize();
    window.addEventListener("resize", this.onResize);
    return true;
  }

  /**
   * Pay the driver's deferred compile cost once, at load, off-screen.
   *
   * A GL program is not truly compiled when `linkProgram` returns — most drivers
   * specialize on first draw. Without this the first guard break of a session
   * pays for both programs mid-animation, which is the hitch the old bake was
   * built to avoid. One real draw of each program, at the size they will
   * actually run at, is enough to make the first live frame the same cost as
   * every later one.
   */
  warm() {
    const gl = this.gl;
    if (!gl || this.warmed) return false;
    this.warmed = true;
    this.ensureScratch();
    // Render one frame of the real field, then one real downsample blit. The
    // canvas is detached, so nothing of this reaches the screen.
    this.renderField(0, 0);
    this.blit();
    // Force the pipeline to actually execute rather than sitting in the queue.
    gl.finish();
    return true;
  }

  // Allocate an empty RGBA texture with edge clamping + linear filtering. The
  // linear filter is what makes the downsample an honest box average.
  makeTexture(gl, w, h) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  // The supersampled target the field is rendered into before averaging down.
  // Re-allocated only when the viewport or the SS rung actually changes.
  ensureScratch() {
    const gl = this.gl;
    if (!gl) return false;
    const ss = SPLASH_SS_LADDER[this.ssIndex];
    const [vw, vh] = this.viewportSize();
    const w = Math.max(1, Math.round(vw * ss));
    const h = Math.max(1, Math.round(vh * ss));
    if (this.scratch && this.scratchSize[0] === w && this.scratchSize[1] === h) return true;
    if (this.scratch) { try { gl.deleteTexture(this.scratch); } catch { /* best-effort */ } }
    this.scratch = this.makeTexture(gl, w, h);
    this.scratchSize = [w, h];
    return true;
  }

  // The size the field is composed at, before supersampling. Clamped on the long
  // edge so an ultrawide or 4K display does not allocate an unreasonable scratch.
  viewportSize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = Math.max(1, Math.round(window.innerWidth * dpr));
    let h = Math.max(1, Math.round(window.innerHeight * dpr));
    const longest = Math.max(w, h);
    if (longest > SPLASH_MAX_EDGE) {
      const k = SPLASH_MAX_EDGE / longest;
      w = Math.max(1, Math.round(w * k));
      h = Math.max(1, Math.round(h * k));
    }
    return [w, h];
  }

  // One live evaluation of the fracture into the scratch texture.
  renderField(progressValue, timeValue) {
    const gl = this.gl;
    const [w, h] = this.scratchSize;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.scratch, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return false;
    }
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.fieldProgram);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    const loc = gl.getAttribLocation(this.fieldProgram, "a_pos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    // The field aspect-corrects from u_res, so handing it the true viewport
    // shape frames the impact correctly at any aspect — the square bake had to
    // be centre-cropped to achieve the same thing, and lost pixels doing it.
    gl.uniform2f(this.fieldUniforms.res, w, h);
    gl.uniform1f(this.fieldUniforms.progress, progressValue);
    gl.uniform1f(this.fieldUniforms.time, timeValue);
    gl.uniform1f(this.fieldUniforms.seed, this.seed);
    gl.uniform1f(this.fieldUniforms.intensity, 1.0);
    gl.uniform3fv(this.fieldUniforms.break, this.colors.break);
    gl.uniform3fv(this.fieldUniforms.hot, this.colors.hot);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return true;
  }

  // Average the supersampled scratch down onto the canvas. Sampling a 2× texture
  // at 1× with LINEAR filtering lands exactly between four texels, which is a
  // true 2×2 box average — this is what keeps the cracks from aliasing.
  blit() {
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.blitProgram);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    const loc = gl.getAttribLocation(this.blitProgram, "a_pos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.scratch);
    gl.uniform1i(this.blitUniforms.src, 0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  get available() {
    return !!this.gl && !!this.fieldProgram && !!this.blitProgram;
  }

  // Attach the persistent canvas to a splash element and play the fracture live.
  // A second guard break that lands mid-cycle steals the canvas from the previous
  // splash (whose CSS text/deck keep animating without the GL layer).
  play(host, { lifeMs = 1050 } = {}) {
    if (!host) return false;
    if (this.raf) window.cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.detach();

    this.host = host;
    // Rebuilds a context the registry released while idle, BEFORE anything asks
    // whether one exists — otherwise the first break after a release would read
    // as "no WebGL" and fall back to the CSS splash. Also points the visibility
    // observer at this splash rather than the last one.
    this.surface?.use();
    if (!this.available) {
      this.host = null;
      return false;
    }
    this.lifeMs = Math.max(400, lifeMs);
    this.colors = breakSplashColors(host);
    // A fresh seed per break: the fracture is live now, so no two guard breaks
    // have to look identical the way a shared filmstrip forced them to.
    this.seed = Math.random() * 100;
    this.slowFrames = 0;

    // Insert just after the burst so stacking matches the old inline canvas.
    const burst = host.querySelector(".gluni-break-splash-burst");
    if (burst && burst.nextSibling) host.insertBefore(this.canvas, burst.nextSibling);
    else host.insertBefore(this.canvas, host.firstChild);

    this.resize();
    this.start = performance.now();
    this.lastFrameAt = this.start;
    this.raf = window.requestAnimationFrame(() => this.frame());
    return true;
  }

  detach() {
    if (this.canvas.parentNode) this.canvas.parentNode.removeChild(this.canvas);
    this.host = null;
  }

  // Stop the current cycle but keep the context and programs alive for reuse.
  // Only honours the request if `host` still owns the canvas (guards against a
  // newer splash that has already taken it over).
  stop(host = null) {
    if (host && this.host !== host) return;
    if (this.raf) window.cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.detach();
  }

  buildProgram(gl, vertSrc, fragSrc) {
    const vert = this.compile(gl, gl.VERTEX_SHADER, vertSrc);
    const frag = this.compile(gl, gl.FRAGMENT_SHADER, fragSrc);
    if (!vert || !frag) return null;
    const program = gl.createProgram();
    gl.attachShader(program, vert);
    gl.attachShader(program, frag);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn(`${MODULE_ID} | break-splash GL link failed`, gl.getProgramInfoLog(program));
      return null;
    }
    return program;
  }

  compile(gl, type, src) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.warn(`${MODULE_ID} | break-splash GL compile failed`, gl.getShaderInfoLog(shader));
      return null;
    }
    return shader;
  }

  resize() {
    const gl = this.gl;
    if (!gl) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(window.innerWidth * dpr));
    const h = Math.max(1, Math.round(window.innerHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    this.ensureScratch();
  }

  // Drop one rung of the supersampling ladder. Called only when this machine has
  // actually missed frames twice running, so a capable GPU never loses quality
  // and a struggling one recovers within a few frames of a one-second beat.
  // Steps from the rung in force, so a policy floor is never counted twice.
  degrade() {
    const current = this.ssIndex;
    if (current >= SPLASH_SS_LADDER.length - 1) return false;
    this.ssReflex = current + 1;
    this.slowFrames = 0;
    this.ensureScratch();
    return true;
  }

  // Registry: nobody can see the splash (the page is hidden under a policy that
  // pauses hidden surfaces). The cycle keeps its wall clock, so a resume that
  // lands after the beat simply ends it on the next frame.
  pause() {
    if (this.raf) window.cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  resume() {
    if (!this.host || this.raf || !this.gl) return;
    // The gap was a pause, not a slow frame; do not let it count against the ladder.
    this.lastFrameAt = performance.now();
    this.raf = window.requestAnimationFrame(() => this.frame());
  }

  // Registry: idle past the policy's limit. Frees the context outright; the
  // canvas it belonged to is discarded with it, because a lost context stays
  // lost on its canvas and restoreContext() only comes back asynchronously.
  release() {
    this.stop();
    window.removeEventListener("resize", this.onResize);
    this.freeContext();
    this.warmed = false;
  }

  // Registry: the next use() after a release. A fresh canvas and a fresh
  // context, compiled and warmed now — this runs from play(), one frame before
  // the fracture's first draw, so the compile is paid here rather than inside it.
  restore() {
    if (this.gl) return;
    this.canvas = this.makeCanvas();
    if (this.init()) this.warm();
  }

  frame() {
    const gl = this.gl;
    if (!gl) return;
    const now = performance.now();
    const frameMs = now - this.lastFrameAt;
    this.lastFrameAt = now;

    const elapsed = now - this.start;
    const progress = elapsed / this.lifeMs;

    // A surface that should not draw (hidden under the policy) skips the GPU
    // work but keeps the beat's clock and its end.
    if (this.surface?.use() !== false && this.renderField(Math.min(progress, 1.05), elapsed / 1000)) this.blit();

    // Adaptive quality: two slow frames in a row and the ladder steps down. The
    // first frame after a resize or attach is always slow, so a single spike is
    // deliberately not enough.
    if (frameMs > SPLASH_SLOW_MS) {
      this.slowFrames++;
      if (this.slowFrames >= 2) this.degrade();
    } else {
      this.slowFrames = 0;
    }

    if (progress >= 1.05) {
      this.stop();
      return;
    }
    this.raf = window.requestAnimationFrame(() => this.frame());
  }

  // Drop the context and everything that lived in it. Every handle is nulled so
  // `available` reads false until init() builds a new set.
  freeContext() {
    const gl = this.gl;
    this.gl = null;
    if (gl) {
      try { if (this.scratch) gl.deleteTexture(this.scratch); } catch { /* best-effort cleanup */ }
      try { if (this.fbo) gl.deleteFramebuffer(this.fbo); } catch { /* best-effort cleanup */ }
      try {
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      } catch {
        /* best-effort cleanup */
      }
    }
    this.scratch = null;
    this.scratchSize = [0, 0];
    this.fbo = null;
    this.buffer = null;
    this.fieldProgram = null;
    this.blitProgram = null;
    this.fieldUniforms = {};
    this.blitUniforms = {};
  }

  destroy() {
    if (this.raf) window.cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.detach();
    window.removeEventListener("resize", this.onResize);
    this.offBudget?.();
    this.offBudget = null;
    this.surface?.dispose();
    this.surface = null;
    this.freeContext();
  }
}

// The fracture's colours for one splash. A skinned splash states its own
// (--gluni-fx-break / -hot, set by the skin sheet on .gluni-break-splash, e.g.
// Aegis amber); Etched states none and keeps the shared gold. Read off the
// splash element itself, never :root (docs/adr/0001-scoped-skins.md).
function breakSplashColors(host) {
  const colors = {
    break: [...ACTIVE_SHADER_PALETTE.splashHot],
    hot:   [...ACTIVE_SHADER_PALETTE.splashGlow]
  };
  if (!host?.isConnected) return colors;
  try {
    const style = getComputedStyle(host);
    colors.break = cssColorToFloat(style.getPropertyValue("--gluni-fx-break")) ?? colors.break;
    colors.hot = cssColorToFloat(style.getPropertyValue("--gluni-fx-break-hot")) ?? colors.hot;
  } catch { /* keep the defaults */ }
  return colors;
}

// Lazily build (and cache) the single shared break-splash renderer. Returns null
// if WebGL is unavailable so callers fall back to the CSS-only splash.
let breakSplashRenderer;
function getBreakSplashRenderer() {
  if (breakSplashRenderer === undefined) {
    const renderer = new BreakSplashGL();
    breakSplashRenderer = renderer.available ? renderer : null;
  }
  return breakSplashRenderer;
}

function isRelevantCombatantUpdate(changed) {
  if (!changed || typeof changed !== "object") return true;
  const keys = Object.keys(changed);
  if (!keys.length) return true;
  return keys.some(key => COMBATANT_RENDER_UPDATE_KEYS.has(key));
}

// Resolve the owning Actor of an ActiveEffect. The effect's parent is either the
// Actor itself (status effects applied to the token/actor) or an owned Item
// whose parent is the actor. Returns null for world/compendium effects.
function resolveEffectActor(effect) {
  const parent = effect?.parent;
  if (!parent) return null;
  if (parent.documentName === "Actor") return parent;
  if (parent.parent?.documentName === "Actor") return parent.parent;
  return parent.actor ?? null;
}

function isRelevantActorUpdate(changed) {
  if (!changed || typeof changed !== "object") return true;
  const keys = Object.keys(changed);
  if (!keys.length) return true;
  if (!keys.some(key => ACTOR_RENDER_UPDATE_KEYS.has(key))) return false;
  if (changed.name !== undefined || changed.img !== undefined || changed.prototypeToken !== undefined || changed.system !== undefined || changed.items !== undefined) return true;
  return Boolean(changed.flags?.[MODULE_ID] || foundry.utils.hasProperty(changed, `flags.${MODULE_ID}.${FLAGS.portraitFrame}`));
}

function addGuardBreakTokenHudButton(hud, html, data) {
  if (!game.user.isGM) return;

  const element = getHTMLElement(html);
  const token = hud?.object ?? canvas?.scene?.tokens?.get(data?._id ?? "")?.object ?? null;
  if (!element || !token?.document) return;
  if (element.querySelector(".gluni-token-guard-break")) return;

  const combatant = getCombatantForToken(game.combat, token);
  const isBroken = Boolean(combatant && getGuardBreakState(combatant));

  const button = document.createElement("button");
  button.type = "button";
  button.className = `control-icon gluni-token-guard-break${isBroken ? " active" : ""}`;
  button.title = localize(isBroken ? "GLUNI.Controls.ClearGuardBreak" : "GLUNI.Controls.GuardBreak");
  button.ariaLabel = localize("GLUNI.Controls.TokenGuardBreak.Tooltip");
  button.dataset.tooltip = localize("GLUNI.Controls.TokenGuardBreak.Tooltip");
  button.innerHTML = '<i class="fa-solid fa-shield-halved" aria-hidden="true"></i>';
  button.addEventListener("click", async event => {
    event.preventDefault();
    event.stopPropagation();
    if (button.disabled) return;

    button.disabled = true;
    try {
      await toggleTokenHudGuardBreak(token, button);
    } finally {
      button.disabled = false;
    }
  });

  const column = element.querySelector(".col.right") ?? element.querySelector(".right") ?? element;
  column.append(button);
}

async function toggleTokenHudGuardBreak(token, button) {
  const combat = game.combat ?? null;
  if (!combat?.started) {
    ui.notifications?.warn(localize("GLUNI.Controls.TokenGuardBreak.NoCombat"));
    return;
  }

  const combatant = getCombatantForToken(combat, token);
  if (!combatant || isAdhocCombatant(combatant)) {
    ui.notifications?.warn(localize("GLUNI.Controls.TokenGuardBreak.NoCombatant"));
    return;
  }

  const wasBroken = Boolean(getGuardBreakState(combatant));
  if (wasBroken) await overlay?.clearGuardBreak(combatant);
  else await overlay?.applyGuardBreak(combatant);

  const isBroken = !wasBroken;
  button?.classList.toggle("active", isBroken);
  if (button) button.title = localize(isBroken ? "GLUNI.Controls.ClearGuardBreak" : "GLUNI.Controls.GuardBreak");
}

function addBreakGaugeTokenHudButton(hud, html, data) {
  if (!game.user.isGM) return;

  const element = getHTMLElement(html);
  const token = hud?.object ?? canvas?.scene?.tokens?.get(data?._id ?? "")?.object ?? null;
  if (!element || !token?.document) return;
  if (element.querySelector(".gluni-token-break-gauge")) return;

  const combatant = getCombatantForToken(game.combat, token);
  const hasGauge = Boolean(combatant && getBreakGaugeState(combatant));

  const button = document.createElement("button");
  button.type = "button";
  button.className = `control-icon gluni-token-break-gauge${hasGauge ? " active" : ""}`;
  button.title = localize("GLUNI.Controls.TokenBreakGauge");
  button.ariaLabel = localize("GLUNI.Controls.TokenBreakGauge");
  button.dataset.tooltip = localize("GLUNI.Controls.TokenBreakGauge");
  button.innerHTML = '<i class="fa-solid fa-gauge-high" aria-hidden="true"></i>';
  button.addEventListener("click", event => {
    event.preventDefault();
    event.stopPropagation();
    openTokenBreakGaugeEditor(token, button);
  });

  const column = element.querySelector(".col.right") ?? element.querySelector(".right") ?? element;
  column.append(button);
}

function openTokenBreakGaugeEditor(token, button) {
  const combat = game.combat ?? null;
  if (!combat?.started) {
    ui.notifications?.warn(localize("GLUNI.Controls.TokenGuardBreak.NoCombat"));
    return;
  }

  const combatant = getCombatantForToken(combat, token);
  if (!combatant || isAdhocCombatant(combatant)) {
    ui.notifications?.warn(localize("GLUNI.Controls.TokenGuardBreak.NoCombatant"));
    return;
  }

  openBreakGaugeEditor(combatant, button?.getBoundingClientRect?.() ?? null);
}

function getCombatantForToken(combat, token, combatants = getCombatantList(combat)) {
  const direct = token?.document?.combatant ?? token?.combatant ?? null;
  if (direct?.id && combat?.combatants?.get?.(direct.id)) return direct;

  const document = token?.document ?? token;
  const tokenId = document?.id ?? token?.id ?? null;
  const sceneId = document?.parent?.id ?? document?.scene?.id ?? canvas?.scene?.id ?? null;
  const actorId = token?.actor?.id ?? document?.actor?.id ?? document?.actorId ?? null;

  if (tokenId) {
    const exact = combatants.find(combatant => {
      const combatantTokenId = combatant.token?.id ?? combatant.tokenId ?? null;
      if (combatantTokenId !== tokenId) return false;

      const combatantSceneId = getCombatantSceneId(combatant);
      return !sceneId || !combatantSceneId || combatantSceneId === sceneId;
    });
    if (exact) return exact;
  }

  if (!actorId) return null;

  const actorMatches = combatants.filter(combatant => {
    const combatantActorId = combatant.actor?.id ?? combatant.actorId ?? null;
    return combatantActorId === actorId;
  });
  if (actorMatches.length === 1) return actorMatches[0];

  const sceneMatches = actorMatches.filter(combatant => {
    const combatantSceneId = getCombatantSceneId(combatant);
    return !sceneId || !combatantSceneId || combatantSceneId === sceneId;
  });
  return sceneMatches.length === 1 ? sceneMatches[0] : null;
}

function getCombatantList(combat) {
  return Array.from(combat?.combatants?.contents ?? combat?.combatants ?? [])
    .map(entry => Array.isArray(entry) ? entry[1] : entry)
    .filter(Boolean);
}

function getCombatantSceneId(combatant) {
  return combatant?.scene?.id ?? combatant?.sceneId ?? combatant?.token?.parent?.id ?? combatant?.token?.scene?.id ?? null;
}

export class GLUniverseInitiativeOverlay {
  constructor() {
    this.root = null;
    this._railMotion = createMotionOwner();
    this._collectMotion = createMotionOwner();
    this._collectLayers = new Set();
    this._splashes = new Map();
    this.drag = null;
    this.renderTimer = null;
    this.lastRound = game.combat?.round ?? null;
    this.lastRoundCombatId = game.combat?.id ?? null;
    this.lastRenderedRound = game.combat?.round ?? null;
    this.lastTurnKey = "";
    this.lastActiveId = null;
    this.lastActiveKey = null;
    this.lastActiveInitiative = null;
    this.pendingDelayReturnId = null;
    this.diceHold = new DiceHold();
    this.lastMarkup = "";
    this.lastRootClassName = "";
    this.lastPositionStyle = null;
    this.adhocSkipTimer = null;
    this.guardBreakClearTimer = null;
    this.pendingGuardBreakImpactId = null;
    this.cardDrag = null;
    this.contextMenu = null;
    this.pendingSlideInIds = new Set();
    this.pendingDyingWipeIds = new Set();
    this.pendingStatusFlashes = new Map();
    this.lastDyingIds = new Set();
    this.lastDelayedIds = new Set();
    this.lastBrokenIds = new Set();
    this.lastConditionKeys = new Map();
    this.pendingConditionFlashes = new Map();
    this.recentStatusAnimations = new Map();
    this.statusSnapshotInitialized = false;
    this.handledEndTurnRequests = new Set();
  }

  mount() {
    if (this.root) return;

    this.root = document.createElement("aside");
    this.root.id = "gluni-initiative";
    // The rail is a labelled landmark, not a live region: it is rebuilt wholesale
    // on every render, so making the whole element aria-live would spam screen
    // readers with the entire card list on each tick. Turn/round changes are
    // announced through a dedicated, atomic status region instead (see below).
    this.root.setAttribute("aria-label", localize("GLUNI.A11y.OverlayLabel"));
    mountOnBody(this.root);

    this.announcer = document.createElement("div");
    this.announcer.id = "gluni-initiative-announcer";
    this.announcer.className = "gluni-sr-only";
    this.announcer.setAttribute("role", "status");
    this.announcer.setAttribute("aria-live", "polite");
    this.announcer.setAttribute("aria-atomic", "true");
    mountOnBody(this.announcer);
    this.lastAnnouncement = "";

    this.root.addEventListener("click", event => this.onClick(event));
    this.root.addEventListener("contextmenu", event => this.onContextMenu(event));
    this.root.addEventListener("pointerdown", event => this.onPointerDown(event));
    this.root.addEventListener("mouseover", event => this.onCardHover(event, true));
    this.root.addEventListener("mouseout", event => this.onCardHover(event, false));
    this.root.addEventListener("focusin", event => this.onCardHover(event, true));
    this.root.addEventListener("focusout", event => this.onCardHover(event, false));
    // The rail is mounted once and lives for the session, so this is the one
    // listener: a window that changes size is placed and fitted again without
    // waiting for a render (see refit).
    this.onViewportResize = () => this.refitSoon();
    window.addEventListener("resize", this.onViewportResize);

    // Socket wiring is registered once from onReady() via core's shared
    // dispatcher (onSocket("initiative", ...)) — see handleSocket below.
  }

  // Dispatched by the suite's shared socket channel (core/socket.mjs) for the
  // "initiative" feature. Payloads are the same shapes previously emitted on the
  // per-module channel; the core wrapper strips its own __feature tag.
  handleSocket(data) {
    if (data?.type === "refresh") this.renderSoon();
    if (data?.type === "roundSplash") this.showRoundSplash(data.round);
    if (data?.type === "guardBreakImpact") this.queueGuardBreakImpact(data);
    if (data?.type === "breakSplash") this.showBreakSplashFor(data.combatId, data.combatantId);
    if (data?.type === "statusAnimation") this.queueStatusAnimation(data);
    if (data?.type === "requestEndTurn") this.onSocketEndTurnRequest(data);
  }

  get combat() {
    return game.combat ?? null;
  }

  get enabled() {
    return Boolean(game.settings.get(MODULE_ID, SETTINGS.enabled));
  }

  hasCombatActor(actor) {
    if (!actor) return false;
    const combatants = this.combat?.combatants?.contents ?? Array.from(this.combat?.combatants ?? []);
    return combatants.some(entry => {
      const combatant = Array.isArray(entry) ? entry[1] : entry;
      return combatant?.actor?.id === actor.id || combatant?.actorId === actor.id;
    });
  }

  onActorItemChange(actor) {
    if (this.hasCombatActor(actor)) this.renderSoon();
  }

  // An ordinary initiative roll (not Combat Intro's, which holds its own
  // results): draw the roller as it was, number and slot, until this client's
  // dice have landed, then redraw once. Released on the settle or on a hard cap,
  // whichever comes first, so a result is never hidden for good.
  onInitiativeMessage(message) {
    try {
      const combat = this.combat;
      if (!combat?.combatants?.size || !isInitiativeRollMessage(message, MODULE_ID)) return;
      if (combat.getFlag?.(MODULE_ID, COMBAT_INTRO_FLAG)) return;
      const order = Array.from(combat.turns ?? []).map(turn => turn?.id);
      const held = this.diceHold.hold(message, combatantsForMessage(combat.combatants, message), order);
      if (!held.length) return;
      let done = false;
      const release = () => {
        if (done) return;
        done = true;
        window.clearTimeout(cap);
        if (this.diceHold.release(message.id)) this.renderSoon();
      };
      const cap = window.setTimeout(release, DICE_WAIT_MS + 1000);
      diceSettled(message).then(release, release);
    } catch {
      this.diceHold.clear();
    }
  }

  // The turn order the rail draws, and the index of the active turn in it.
  // The truth, except for combatants whose initiative dice are still rolling.
  displayTurns(combat) {
    const sourceTurns = Array.isArray(combat.turns) && combat.turns.length
      ? combat.turns
      : combat.combatants?.contents ?? Array.from(combat.combatants ?? []);
    const truth = Array.from(sourceTurns)
      .map(entry => Array.isArray(entry) ? entry[1] : entry)
      .filter(Boolean);
    const currentTurn = Number.isInteger(combat.turn) ? combat.turn : 0;
    if (!this.diceHold.size) return { turns: truth, currentTurn };
    const turns = this.diceHold.order(truth);
    const activeId = combat.combatant?.id ?? truth[currentTurn]?.id ?? null;
    const index = activeId ? turns.findIndex(turn => turn.id === activeId) : -1;
    return { turns, currentTurn: index >= 0 ? index : currentTurn };
  }

  renderSoon() {
    window.clearTimeout(this.renderTimer);
    this.renderTimer = window.setTimeout(() => this.render(), 30);
  }

  // True when an update carries nothing but the turnStart origin flag. The
  // primary GM writes that flag every turn (captureTurnStartPosition), and
  // Foundry echoes it back to every client as an updateCombat. Nothing on the rail reads
  // that flag — only the ground markers do — so letting it through costs a second
  // full render() (view model, markup, status scan, overlay refresh, FX re-sync)
  // landing 50-200ms into a move that is still travelling. Deliberately narrow:
  // it matches ONLY the turnStart key, so every real turn/round
  // change still render. Anything that does not match exactly falls through.
  isTurnStartEcho(changed) {
    if (!changed) return false;
    let flat;
    try { flat = foundry.utils.flattenObject(changed); } catch { return false; }
    const key = `flags.${MODULE_ID}.${FLAGS.turnStart}`;
    const keys = Object.keys(flat).filter((k) => k !== "_id");
    if (!keys.length) return false;
    return keys.every((k) => (
      k === key ||
      k.startsWith(`${key}.`) ||
      // unsetFlag arrives as a deletion key on either segment.
      k === `flags.${MODULE_ID}.init.-=turnStart` ||
      k === `flags.${MODULE_ID}.-=${FLAGS.turnStart}`
    ));
  }

  onCombatUpdate(combat, changed) {
    if (this.isTurnStartEcho(changed)) {
      // The markers are the only consumer; refresh them and skip the render.
      tokenOverlays?.refresh();
      return;
    }

    // A cinematic start already announced the fight: the cards it handed over
    // fly into the rail instead of the round splash playing over them.
    // The round memory belongs to one encounter. Carried across combats, a fight
    // that ended in round 1 swallowed the next fight's opening splash.
    if (this.lastRoundCombatId !== combat?.id) {
      this.lastRoundCombatId = combat?.id ?? null;
      this.lastRound = null;
    }
    const arrival = (changed?.started === true || typeof changed?.round === "number")
      ? this.takeArrival(combat?.id)
      : null;
    if (arrival) {
      const round = typeof changed?.round === "number" ? changed.round : (combat.round ?? 1);
      this._arrival = arrival;
      this.lastRound = round;
      this.lastSplashKey = `${combat?.id}:${round}`;
    } else {
      if (changed?.started === true) {
        this.showRoundSplash(combat.round ?? 1, combat.id);
      }

      if (typeof changed?.round === "number" && changed.round !== this.lastRound) {
        // Only a round that moves forward is announced; stepping back to fix a
        // mistake is not a new round for the table.
        if (changed.round > (this.lastRound ?? 0)) this.showRoundSplash(changed.round, combat.id);
        this.lastRound = changed.round;
      }
    }

    if (game.user.isGM && (typeof changed?.turn === "number" || typeof changed?.round === "number")) {
      this.skipInactiveAdhocTurnSoon();
      this.clearActiveGuardBreakSoon();
    }

    if (typeof changed?.turn === "number" || typeof changed?.round === "number" || changed?.started === true) {
      this.captureTurnStartPosition(combat);
    }

    if (changed?.started !== undefined) refreshNativeTurnMarkerSuppression();

    this.renderSoon();
  }

  // Records where the newly-active combatant's token sits at the moment its turn
  // begins, so every client can draw the "started here" ground marker. Written to
  // a single Combat flag by the primary active GM only — with multiple GMs logged
  // in, exactly one writes it (no races); everyone else reads it. Survives reload
  // because it lives on the Combat document.
  captureTurnStartPosition(combat) {
    if (!combat?.started || !game.user.isGM || !this.isPrimaryActiveGM()) return;

    const combatant = combat.combatant;
    const token = combatant ? getCombatantTokenObject(combatant) : null;
    const existing = combat.getFlag(MODULE_ID, FLAGS.turnStart) ?? null;

    if (!token || !token.center) {
      // No locatable token (off-scene / tokenless ad hoc): clear any stale origin
      // so a previous turn's marker doesn't linger on the wrong creature.
      if (existing) combat.unsetFlag(MODULE_ID, FLAGS.turnStart).catch(() => {});
      return;
    }

    const round = Number(combat.round) || 1;
    const turn = Number.isInteger(combat.turn) ? combat.turn : 0;
    if (
      existing &&
      existing.combatantId === combatant.id &&
      existing.round === round &&
      existing.turn === turn
    ) return;

    combat.setFlag(MODULE_ID, FLAGS.turnStart, {
      combatantId: combatant.id,
      tokenId: token.id,
      cx: token.center.x,
      cy: token.center.y,
      round,
      turn
    }).catch(() => {});
  }

  // Resolves the active and next ground-marker targets for THIS client, reusing
  // buildCombatantCard so visibility (hidden -> omitted, mystery -> secret colour)
  // and disposition are resolved exactly as the rail does. Scans far enough to
  // find the next actor regardless of the visibleCount setting, wraps rounds, and
  // skips defeated/delayed/hidden combatants silently (no perceivable gap).
  getTurnMarkerTargets(combat) {
    const result = { active: null, next: null };
    if (!combat?.started) return result;

    const { turns, currentTurn } = this.displayTurns(combat);
    if (!turns.length) return result;

    const showDefeated = Boolean(game.settings.get(MODULE_ID, SETTINGS.showDefeated));
    const activeId = combat.combatant?.id ?? turns[currentTurn]?.id ?? null;
    const currentRound = Number(combat.round) || 1;

    const eligible = combatant => {
      if (!combatant) return false;
      if (combatant.defeated && !showDefeated) return false;
      if (this.isDelayed(combatant)) return false;
      return true;
    };

    const toTarget = (combatant, displayRound, active) => {
      const card = this.buildCombatantCard(combatant, {
        active,
        delayed: false,
        roundOffset: displayRound - currentRound,
        displayRound,
        key: `marker:${combatant.id}`
      });
      if (!card) return null;   // hidden from this client
      return { combatantId: combatant.id, disposition: card.disposition, mystery: card.mystery };
    };

    const maxScan = turns.length * 4;
    for (let step = 0; step < maxScan; step++) {
      const absoluteIndex = currentTurn + step;
      const turnIndex = modulo(absoluteIndex, turns.length);
      const combatant = turns[turnIndex];
      const displayRound = currentRound + Math.floor(absoluteIndex / turns.length);

      if (step === 0) {
        if (combatant?.id === activeId && eligible(combatant) && shouldShowAdhocOnRound(combatant, displayRound)) {
          result.active = toTarget(combatant, displayRound, true);
        }
        continue;
      }

      if (!eligible(combatant) || !shouldShowAdhocOnRound(combatant, displayRound)) continue;
      if (combatant.id === activeId) continue;   // single combatant: no distinct next
      const next = toTarget(combatant, displayRound, false);
      if (next) { result.next = next; break; }
    }

    return result;
  }

  // Stamps the world's skin on the rail and its announcer. A change also
  // repaints the card effects, whose colours are probed off this element.
  applySkin() {
    if (!this.root) return;
    const skin = currentSkin();
    if (this.announcer && this.announcer.dataset.glSkin !== skin) this.announcer.dataset.glSkin = skin;
    if (this.root.dataset.glSkin === skin && cardFX?.paletteRoot === this.root) return;
    this.root.dataset.glSkin = skin;
    try { cardFX?.notifyThemeChange?.(this.root); } catch { /* renderer may be gone */ }
    // Token markers are PIXI, so they take the skin's disposition colours from
    // the same root rather than from a constant (--gluni-side-*).
    try {
      const style = getComputedStyle(this.root);
      const readColor = name => {
        const rgb = cssColorToFloat(style.getPropertyValue(name));
        return rgb ? rgb.reduce((n, c) => (n << 8) | Math.round(c * 255), 0) : null;
      };
      if (syncDispositionPalette(readColor)) tokenOverlays?.notifyThemeChange?.();
    } catch { /* overlays may be gone */ }
  }

  render() {
    if (!this.root) return;
    this.renderTimer = null;
    this.applySkin();

    const combat = this.combat;
    // GMs get the tracker the moment a combat has any combatants — before the
    // encounter starts — so they can stage rail placement and per-combatant
    // visibility (hide/mystery) privately. Players only ever see it once combat
    // has actually started.
    mountTracker(this, combat, portraitEdge());
    const hasCombatants = Boolean(combat?.combatants?.size);
    const hasActiveCombat = hasCombatants && (Boolean(combat?.started) || game.user.isGM);
    // While a cinematic start plays, its sort shows these same cards in the
    // middle of the screen. A GM's staging rail beside it is every card twice,
    // so the rail stays down until the start lands and the arrival flies them in.
    let introRunning = false;
    try { introRunning = hasActiveCombat && !combat.started && combatIntroApi()?.running?.(combat) === true; } catch { introRunning = false; }

    if (!this.enabled || !hasActiveCombat || introRunning) {
      this.clearPresentationMotion();
      this.finishCardDrag();
      this.closeInitiativeContextMenu();
      closeBreakGaugeEditor();
      this.root.className = "gluni-initiative gluni-initiative--hidden";
      if (this.lastMarkup) {
        this.root.innerHTML = "";
        this.lastMarkup = "";
      }
      this.lastRootClassName = this.root.className;
      // Nothing is on the rail, so no round is: the round block must not roll in
      // from a round an earlier encounter (or the run before a restart) left.
      this.lastRenderedRound = null;
      this.clearAnnouncement();
      this.releaseHeldRender();
      tokenOverlays?.refresh();
      cardFX?.clear();
      return;
    }

    if (this.holdForDelay(combat)) return;

    // An FX context is only worth having once there is a fight to draw; build it
    // while the browser is idle rather than on the first card that needs it.
    cardFX?.warmSoon();

    const settings = this.getRenderSettings();
    const view = this.buildViewModel(combat, settings);
    const turnKey = view.normal.map(item => item.key ?? `${item.type}:${item.round}`).join("|");
    const isTurnChange = this.lastTurnKey && turnKey !== this.lastTurnKey;
    const previousRenderedRound = this.lastRenderedRound;
    // Which way the turn moved. Only an advance sends the card that just acted
    // out through the screen edge; stepping back just slides it down a slot.
    const turnOrdinal = (Number(combat.round) || 0) * 100000 + (Number(combat.turn) || 0);
    const turnAdvanced = !Number.isFinite(this.lastTurnOrdinal) || turnOrdinal > this.lastTurnOrdinal;
    const roundDelta = Number.isFinite(previousRenderedRound) ? Math.max(0, (combat.round ?? 1) - previousRenderedRound) : 0;
    const previousActiveKey = this.lastActiveKey;
    const previousActiveInitiative = this.lastActiveInitiative ?? null;
    const isDelayReturn = Boolean(this.pendingDelayReturnId && view.activeId === this.pendingDelayReturnId);
    const rootClassName = [
      "gluni-initiative",
      `gluni-initiative--${settings.edge}`,
      settings.isGM ? "gluni-initiative--gm" : "gluni-initiative--player",
      settings.hpSafe ? "gluni-initiative--hp-safe" : "",
      isTurnChange ? "gluni-initiative--turn-change" : "",
      isDelayReturn ? "gluni-initiative--delay-return" : ""
    ].filter(Boolean).join(" ");
    const markup = this.renderMarkup(combat, view, settings);
    const markupChanged = markup !== this.lastMarkup;
    // A pending cinematic arrival replaces the turn-change move on the render
    // that first shows the started combat.
    const arrival = this._arrival && combat.started && combat.id === this._arrival.combatId ? this._arrival : null;
    const shouldAnimateTurnChange = !arrival && isTurnChange && markupChanged;
    // A creature going down (or getting back up) changes its row's size without
    // changing the order. The rows below it travel to their new slots rather
    // than jumping, and the card that fell plays its strike.
    const downKey = view.normal.filter(item => item.type === "combatant" && item.defeated).map(item => item.id).join("|");
    const fallen = this.lastDownKey === undefined || isTurnChange
      ? []
      : downKey.split("|").filter(id => id && !this.lastDownKey.split("|").includes(id));
    const shouldReflow = !arrival && !isTurnChange && markupChanged
      && this.lastDownKey !== undefined && downKey !== this.lastDownKey;
    // A turn change arrives with a tail of renders that are not turn changes:
    // the turn-start flag echo, effects expiring at the start of the turn, a
    // face-locator result for a portrait just dealt in. Each would rebuild the
    // rail mid-move and re-plan every card from wherever it is, which is a
    // second full rebuild + two layouts in the middle of the move. They wait
    // for the move to land instead (flushed from its settle) and then render
    // once. Nothing below this line has run, so the held render has no effect.
    if (!arrival && !shouldAnimateTurnChange && markupChanged && this.holdRenderForMove()) return;
    this.lastDownKey = downKey;
    this.releaseHeldRender();
    this.detectStatusTransitions();
    // A render that lands while a move is still travelling for longer than the
    // hold allows re-plans from where every layer currently is, instead of
    // snapping the half-grown card to its end state.
    const shouldContinueMove = !arrival && !shouldAnimateTurnChange && markupChanged && this.magicMoveLive;
    const oldRects = (shouldAnimateTurnChange || shouldContinueMove || shouldReflow) ? this.captureItemRects() : new Map();
    this.lastTurnKey = turnKey;

    if (rootClassName !== this.lastRootClassName) {
      this.root.className = rootClassName;
      this.lastRootClassName = rootClassName;
    }

    this.applyUIScale(settings.uiScale);
    this.applyPosition(settings.edge);

    if (markupChanged) {
      this._railMotion.clear();
      this.closeInitiativeContextMenu();
      patchRail(this.root, markup);
      this.lastMarkup = markup;
    }

    // Measured and written before animateTurnChange. The move plans from the
    // rail as it will be drawn, so the fit has to be on the fresh shell first:
    // planned on an unfitted shell, every card of a fitted rail started its move
    // from the wrong box. The write costs the move no second layout, because
    // `--gluni-fit` is registered as non-inherited and only drives a transform.
    if (markupChanged) this.applyFloatingControls(this.measureFloatingControls());
    // After the fit: a drag rebound to the fresh cards caches their scale and
    // drop midpoints, which the fit just changed.
    if (markupChanged) this.reacquireCardDragAfterRender();

    if (shouldAnimateTurnChange || shouldContinueMove || shouldReflow) {
      this.animateTurnChange(oldRects, {
        previousActiveKey,
        isDelayReturn,
        roundDelta: shouldAnimateTurnChange ? roundDelta : 0,
        edge: settings.edge,
        turnAdvanced,
        previousActiveInitiative,
        // Only a turn change plays the beat list; anything else re-plans or reflows.
        beats: shouldAnimateTurnChange,
        reflow: shouldReflow && !shouldContinueMove
      });
    }
    if (markupChanged) {
      this.playRoundTurn(previousRenderedRound, combat.round ?? null);
      this.playDownStrikes(fallen);
    }
    if (arrival) {
      this._arrival = null;
      this.playArrival(arrival.cards, { late: Boolean(arrival.late) });
      // Same task as the priming: the intro's copies go in the frame the rail's own
      // cards first paint at their spots, so there is never a frame with both or neither.
      Hooks.callAll(ARRIVED_HOOK, { combatId: arrival.combatId });
    }
    this.playPendingGuardBreakImpact();
    this.playPendingSlideIns();
    this.playPendingDyingWipes();
    this.playPendingConditionFlashes();
    this.lastActiveId = view.activeId;
    this.lastActiveKey = view.activeKey;
    this.lastActiveInitiative = this.getActiveInitiative(view);
    this.lastRenderedRound = combat.round ?? null;
    this.lastTurnOrdinal = turnOrdinal;
    if (isDelayReturn) this.pendingDelayReturnId = null;
    // On a turn change the canvas markers move too (ring, next ring, start
    // echo). That work is PIXI geometry and text, and it does not need to share
    // a task with the rebuild and the move's two layouts: the canvas draws on its
    // own frame, so it is handed the change once this frame has gone out.
    if (shouldAnimateTurnChange) this.refreshTokenOverlaysAfterFrame();
    else tokenOverlays?.refresh();
    cardFX?.sync(this.root, this);
    this.animateGaugeChanges();
    this.updateAnnouncement(combat);
  }

  refreshTokenOverlaysAfterFrame() {
    if (this._overlayRefreshFrame) return;
    this._overlayRefreshFrame = requestAnimationFrame(() => {
      window.setTimeout(() => {
        this._overlayRefreshFrame = null;
        tokenOverlays?.refresh();
      }, 0);
    });
  }

  // Holds a render that is not a turn change while the magic move is live.
  // Returns true when the caller should stop; the held render is flushed when
  // the move settles, or after MOVE_HOLD_MAX_MS if it never does (a hidden tab
  // pauses the engine), at which point the render re-plans the move as before.
  holdRenderForMove() {
    if (!this.magicMoveLive) return false;
    const now = performance.now();
    this._heldSince ||= now;
    const left = MOVE_HOLD_MAX_MS - (now - this._heldSince);
    if (left <= 0) return false;
    this._renderHeld = true;
    window.clearTimeout(this._heldTimer);
    this._heldTimer = window.setTimeout(() => this.flushHeldRender(), left + 16);
    return true;
  }

  // Called by every render that goes ahead: it draws the latest state, so
  // whatever was held is now on screen.
  releaseHeldRender() {
    this._renderHeld = false;
    this._heldSince = 0;
    window.clearTimeout(this._heldTimer);
    this._heldTimer = null;
  }

  flushHeldRender() {
    window.clearTimeout(this._heldTimer);
    this._heldTimer = null;
    if (this._renderHeld) this.renderSoon();
  }

  // Announce the current round + active combatant to assistive tech through the
  // dedicated status region. The active name is read back from the just-rendered
  // DOM, so it automatically inherits the viewer's visibility rules (a mystery
  // card already reads "Unknown"; a card hidden from this user is simply absent,
  // in which case only the round is announced). De-duplicated so an unchanged
  // turn never re-speaks on incidental re-renders.
  updateAnnouncement(combat) {
    if (!this.announcer) return;
    const round = combat?.round ?? null;
    if (round == null) { this.clearAnnouncement(); return; }
    const activeName = this.root?.querySelector(".gluni-card--active h3")?.firstChild?.textContent?.trim() || "";
    const text = activeName
      ? formatLocalized("GLUNI.A11y.TurnAnnouncement", { round, name: activeName })
      : formatLocalized("GLUNI.A11y.RoundAnnouncement", { round });
    if (text && text !== this.lastAnnouncement) {
      this.announcer.textContent = text;
      this.lastAnnouncement = text;
    }
  }

  clearAnnouncement() {
    if (this.announcer && this.lastAnnouncement) {
      this.announcer.textContent = "";
      this.lastAnnouncement = "";
    }
  }

  // The gauge markup is rebuilt on every render, so a plain CSS width transition
  // never animates (each fill mounts at its final width). Compare the new ratio
  // against the last one we saw for this combatant and, when it changed, snap the
  // fill back to the old width, force a reflow, then let it transition to the new
  // one — and flash the bar so a value change reads clearly.
  animateGaugeChanges() {
    if (!this.root) return;
    if (!this._lastGaugeRatios) this._lastGaugeRatios = new Map();
    const seen = new Set();
    const changed = [];
    for (const cardEl of this.root.querySelectorAll(".gluni-card[data-combatant-id]")) {
      const track = cardEl.querySelector(".gluni-break-gauge-track");
      if (!track) continue;
      const id = cardEl.dataset.combatantId;
      const key = cardEl.dataset.gluniKey || id;
      seen.add(key);
      const ratio = clamp(Number(track.dataset.ratio) || 0, 0, 1);
      const prev = this._lastGaugeRatios.get(key);
      this._lastGaugeRatios.set(key, ratio);
      if (prev === undefined || prev === ratio) continue;
      changed.push({ track, fill: track.querySelector(".gluni-break-gauge-fill"), prev, ratio });
    }

    // Both beats need the browser to see the old state before the new one — the
    // fill so its width transition has something to travel from, the track so
    // its flash keyframe restarts. The read that makes it do so is a layout of
    // the whole document, so every bar is primed, ONE read flushes them all,
    // and then every bar is handed its new state. A bar doing its own pair
    // costs the rail two layouts per changed gauge, and a round that damages
    // several creatures changes several at once.
    for (const { track, fill, prev } of changed) {
      if (fill) {
        fill.style.transition = "none";
        fill.style.width = `${(clamp(prev, 0, 1) * 100).toFixed(2)}%`;
      }
      track.classList.remove("gluni-break-gauge-track--down", "gluni-break-gauge-track--up");
    }
    if (changed.length) void this.root.offsetWidth;
    for (const { track, fill, prev, ratio } of changed) {
      if (fill) {
        fill.style.transition = "";
        fill.style.width = `${(ratio * 100).toFixed(2)}%`;
      }
      track.classList.add(ratio < prev ? "gluni-break-gauge-track--down" : "gluni-break-gauge-track--up");
    }
    for (const key of this._lastGaugeRatios.keys()) {
      if (!seen.has(key)) this._lastGaugeRatios.delete(key);
    }
  }

  getRenderSettings() {
    const visibleCount = clamp(Number(game.settings.get(MODULE_ID, SETTINGS.visibleCount)) || 5, 1, 12);
    const uiScale = clamp(Number(game.settings.get(MODULE_ID, SETTINGS.uiScale)) || 1, 0.5, 2.0);

    return {
      edge: game.settings.get(MODULE_ID, SETTINGS.edge) || "right",
      visibleCount,
      showAll: Boolean(game.settings.get(MODULE_ID, SETTINGS.showAllCombatants)),
      hpSafe: hpRampIsSafe(),
      uiScale,
      showDefeated: Boolean(game.settings.get(MODULE_ID, SETTINGS.showDefeated)),
      isGM: Boolean(game.user.isGM)
    };
  }

  renderMarkup(combat, view, settings) {
    const roundNumber = formatRound(combat.round);
    return `
      <div class="gluni-shell">
        <header class="gluni-header">
          <button class="gluni-drag-handle" type="button" title="${escapeAttr(localize("GLUNI.Controls.MoveTracker"))}" aria-label="${escapeAttr(localize("GLUNI.Controls.MoveTracker"))}">
            <span class="gluni-drag-handle-grip" aria-hidden="true"></span>
          </button>
          <div class="gluni-round-chip">
            <span class="gluni-round-chip-label">
              <span>${localize("GLUNI.Round").toUpperCase()}</span>
              ${view.order
                ? `<em class="gluni-round-chip-turn" aria-label="${escapeAttr(formatLocalized("GLUNI.A11y.TurnOf", view.order))}">${view.order.index} / ${view.order.count}</em>`
                : ""}
            </span>
            <div class="gluni-round-watch">
              ${roundDial(view.order)}
              <strong class="gluni-round-chip-num"><span class="gluni-round-chip-roll" style="font-size:max(11px, ${Math.min(1, 2.25 / roundNumber.length)}em)">${roundNumber}</span></strong>
            </div>
            <i class="gluni-round-chip-wipe" aria-hidden="true"></i>
          </div>
          ${this.renderFloatingTurnControls(view)}
          ${this.renderCinematicStartControl(combat)}
        </header>
        <div class="gluni-rail">
          ${view.normal.map(item => this.renderRailItem(item)).join("")}
        </div>
        ${this.renderDelayedSection(view.delayed)}
      </div>
    `;
  }

  // The combat-intro feature's Start button. The rail never imports that
  // feature: it asks the suite API, which answers false whenever the intro is
  // off, stood down, or cannot run this encounter.
  renderCinematicStartControl(combat) {
    if (!game.user.isGM || !combat || combat.started) return "";
    let ready = false;
    try { ready = combatIntroApi()?.canStart?.(combat) === true; } catch { ready = false; }
    if (!ready) return "";
    const label = escapeAttr(localize("GLUNI.Controls.CinematicStart"));
    return `
      <button class="gl-btn gluni-cinematic-start" type="button" data-action="cinematicStart" title="${label}" aria-label="${label}">
        <i class="fa-solid fa-clapperboard" aria-hidden="true"></i>
        <span>${escapeHTML(localize("GLUNI.Controls.CinematicStart")).toUpperCase()}</span>
      </button>
    `;
  }

  buildViewModel(combat, settings = this.getRenderSettings()) {
    const { turns, currentTurn } = this.displayTurns(combat);
    const states = turns.map(combatant => {
      const skipped = Boolean(combatant.defeated && !settings.showDefeated);
      return {
        combatant,
        skipped,
        delayed: skipped ? false : this.isDelayed(combatant)
      };
    });
    const normal = [];
    const delayed = [];

    if (!turns.length) return { normal, delayed, activeId: null, activeKey: null, order: null };

    // Before combat starts the overlay is a GM-only staging roster, so nothing is
    // "active" yet — leaving activeId null keeps every card in its resting state
    // (no expanded turn card, no floating turn controls).
    const activeId = combat.started
      ? (combat.combatant?.id ?? turns[currentTurn]?.id ?? null)
      : null;
    const currentRound = combat.round ?? 1;

    for (const state of states) {
      if (state.skipped || !state.delayed) continue;
      if (!shouldShowAdhocOnRound(state.combatant, currentRound)) continue;

      const card = this.buildCombatantCard(state.combatant, {
        active: false,
        delayed: true,
        roundOffset: 0,
        displayRound: currentRound,
        key: `delayed:${state.combatant.id}`
      });
      if (card) delayed.push(card);
    }

    let added = 0;
    let hasNext = false;
    const insertedRoundOffsets = new Set();
    let guard = 0;
    // "Show all" walks exactly one full cycle of the turn order so every combatant
    // appears once (those who already acted wrap into the next round with a
    // separator); one-shot ad hoc cards self-filter via shouldShowAdhocOnRound, so
    // a one-shot that already fired this round simply drops out of the next-round
    // wrap. Otherwise we cap at the configured visible count.
    const targetCount = settings.showAll ? Infinity : settings.visibleCount;
    const maxScannedTurns = settings.showAll
      ? turns.length
      : turns.length * Math.max(settings.visibleCount * 2, 4);

    while (added < targetCount && guard < maxScannedTurns) {
      const absoluteIndex = currentTurn + guard;
      const turnIndex = modulo(absoluteIndex, turns.length);
      const state = states[turnIndex];
      const combatant = state?.combatant;
      const roundOffset = Math.floor(absoluteIndex / turns.length);
      const displayRound = currentRound + roundOffset;
      guard += 1;

      if (!combatant || state.skipped || state.delayed) continue;
      if (!shouldShowAdhocOnRound(combatant, displayRound)) continue;

      const card = this.buildCombatantCard(combatant, {
        active: combatant.id === activeId && roundOffset === 0,
        next: nextCandidate(combatant, activeId, hasNext),
        delayed: false,
        roundOffset,
        displayRound,
        key: `combatant:${combatant.id}:round:${roundOffset}`
      });
      if (!card) continue;

      if (roundOffset > 0 && !insertedRoundOffsets.has(roundOffset)) {
        const round = currentRound + roundOffset;
        normal.push({
          type: "separator",
          key: `separator:${round}:offset:${roundOffset}`,
          round
        });
        insertedRoundOffsets.add(roundOffset);
      }

      normal.push(card);
      if (card.next) hasNext = true;
      added += 1;
    }

    const activeIndex = normal.findIndex(item => item.type === "combatant" && item.active);
    const activeKey = activeIndex >= 0 ? normal[activeIndex].key : null;
    // "Turn 3 / 9", counted over what this viewer can see listed: a creature
    // hidden from them is neither a step nor part of the total, and when it is
    // the one acting there is no position to print.
    const listed = states.filter(state => !state.skipped && !state.delayed
      && shouldShowAdhocOnRound(state.combatant, currentRound)
      && (game.user.isGM || this.resolveVisibility(state.combatant).playerMode !== VISIBILITY.hidden));
    const position = activeId ? listed.findIndex(state => state.combatant.id === activeId) : -1;
    const order = position >= 0 ? { index: position + 1, count: listed.length } : null;
    return { normal, delayed, activeId, activeKey, order };
  }

  buildCombatantCard(combatant, options) {
    const visibility = this.resolveVisibility(combatant);
    if (visibility.playerMode === VISIBILITY.hidden && !game.user.isGM) return null;

    const adhoc = getAdhocData(combatant, options.displayRound);
    const mystery = visibility.playerMode === VISIBILITY.mystery && !game.user.isGM;
    const disposition = adhoc ? adhoc.disposition : getDisposition(combatant, mystery);

    const portrait = mystery || adhoc ? null : getPortrait(combatant);

    const guardBroken = !adhoc && Boolean(getGuardBreakState(combatant));
    const dying = mystery || adhoc ? null : getDyingState(combatant);
    // Generic conditions are completely overridden by dying/break/delay — those
    // states own the card's background field and announce themselves.
    const conditionsOverridden = options.delayed || guardBroken || Boolean(dying);
    const conditions = mystery || adhoc || conditionsOverridden ? null : getConditionTags(combatant);

    // A mystery card must not leak that this creature is a boss: the tier is
    // exactly the kind of thing the party has not learned about it yet.
    const boss = mystery || adhoc ? null : bossBadge(combatant.actor);
    const bossTurn = mystery || adhoc ? null : turnMarker(combatant);
    const defeated = Boolean(combatant.defeated);
    // Another feature's word on this card (core/rail-decor.mjs). Never asked of
    // a masked or ad hoc card, so nothing it says can lift the mask.
    const decor = mystery || adhoc ? null : railDecorFor(combatant);
    // A row the decor asks to draw at a boss's size is framed for that box.
    const sizedAs = boss ?? (decor?.size === "boss" ? { tier: "greater" } : null);
    // The eye band is composed for the boxes this row is really drawn in, on
    // the edge the rail is really on (cutline.mjs stripBoxes, eyeFrames).
    const frameFor = {
      edge: portraitEdge(),
      boxes: stripBoxes({ boss: sizedAs, bossTurn, delayed: options.delayed, defeated, next: options.next })
    };

    return {
      type: "combatant",
      id: combatant.id,
      key: options.key ?? `combatant:${combatant.id}`,
      active: options.active,
      next: Boolean(options.next),
      delayed: options.delayed,
      roundOffset: Number(options.roundOffset) || 0,
      mystery,
      gmVisibilityMode: visibility.gmMode,
      defeated,
      disposition,
      adhoc,
      guardBroken,
      breakGauge: mystery || adhoc ? null : getBreakGaugeState(combatant),
      // What this viewer may read of its hit points. A masked creature has no
      // reading at all, and a hidden one carries no number (cutline.mjs).
      hp: mystery || adhoc ? null : readCombatantHp(combatant),
      dying,
      conditions,
      boss,
      bossTurn,
      decor,
      name: mystery ? localize("GLUNI.Unknown") : adhoc?.name ?? combatant.name,
      // Held while this combatant's initiative dice are still rolling.
      initiative: this.diceHold.initiativeOf(combatant),
      portrait,
      portraitFrame: mystery || adhoc ? null : getPortraitFrame(combatant.actor, portrait, frameFor),
      canEndTurn: Boolean(options.active && !game.user.isGM && this.userOwnsCombatant(combatant, game.user))
    };
  }

  renderRailItem(item) {
    if (item.type === "separator") {
      return `
        <div class="gluni-round-separator" data-gluni-key="${escapeAttr(item.key)}" data-round="${item.round}">
          <span>${localize("GLUNI.Round").toUpperCase()}</span>
          <strong>${formatRound(item.round)}</strong>
        </div>
      `;
    }

    return this.renderCombatantCard(item);
  }

  renderCombatantCard(card) {
    const kind = cardKind(card);
    const hp = card.hp ?? null;
    const classes = [
      "gluni-card",
      card.active ? "gluni-card--active" : "",
      card.next ? "gluni-card--next" : "",
      this.lastActiveKey === card.key && !card.active ? "gluni-card--outgoing-active" : "",
      card.delayed ? "gluni-card--delayed" : "",
      card.adhoc ? "gluni-card--adhoc" : "",
      card.adhoc ? `gluni-card--adhoc-${card.adhoc.type}` : "",
      card.boss ? "gluni-card--boss" : "",
      card.boss ? `gluni-card--boss-${card.boss.tier}` : "",
      card.bossTurn ? "gluni-card--boss-extra" : "",
      // Boss-sized without being a boss: the size alone, with no tag, no
      // miasma and no tyrant accent (.gluni-card--boss-plain).
      !card.boss && card.decor?.size === "boss" ? "gluni-card--boss gluni-card--boss-greater gluni-card--boss-plain" : "",
      ...(card.decor?.classes ?? []),
      card.guardBroken ? "gluni-card--guard-broken" : "",
      card.conditions ? "gluni-card--conditioned" : "",
      card.dying ? "gluni-card--dying" : "",
      card.dying ? `gluni-card--dying-${card.dying.severity}` : "",
      card.dying?.kind === "deathsaves" ? "gluni-card--deathsaves" : "",
      card.dying?.stable ? "gluni-card--stable" : "",
      card.mystery ? "gluni-card--mystery" : "",
      card.defeated ? "gluni-card--defeated" : "",
      hp && !hp.hidden ? `gluni-card--hp-${hp.tone}` : "",
      `gluni-card--${card.disposition}`,
      game.user.isGM && card.gmVisibilityMode !== VISIBILITY.auto ? `gluni-card--gm-${card.gmVisibilityMode}` : ""
    ].filter(Boolean).join(" ");
    const style = renderCombatantStyle(card);

    // WebGL portrait FX layer over the eye strip. Mystery cards get a glitch
    // scramble over the hatch; portrait cards get break/dying (the persistent
    // states). Falls back to the CSS field when WebGL is unsupported.
    const fxReady = !card.adhoc && cardFX?.available;
    // A boss yields to break and dying. Those are states of this fight, and a
    // boss in one of them is a boss in trouble — the more urgent thing for the
    // card to be saying. Dread is what a boss looks like when nothing else is
    // happening to it, which is most of the encounter.
    const fxMode = !fxReady
      ? null
      : card.mystery
        ? "scramble"
        : card.portrait
          ? (card.guardBroken
              ? "break"
              : card.dying && !card.dying.stable
                ? "dying"
                : card.boss
                  ? "dread"
                  : null)
          : null;
    // The tier rides on the canvas rather than on a filter of its own: one
    // program, one compile, and the amount of miasma is a per-frame uniform.
    // An extra turn is an echo of the boss, not a second boss: it takes the same
    // sigil at a little over half strength.
    const fxIntensity =
      fxMode === "dread"
        ? (card.boss.tier === "supreme" ? 1.45 : 1) * (card.bossTurn ? 0.6 : 1)
        : 1;

    const down = kind === "down";
    const initiative = formatInitiative(card.initiative);
    const chips = card.conditions && getConditionBadgesEnabled() ? card.conditions : null;
    const folded = chips ? Math.max(0, chips.length - CONDITION_CHIP_MAX) : 0;

    // The slab is a sheared plate with the disposition on its cut edge; the eye
    // strip is the hero and runs on past the slab toward the screen edge. A
    // state is said once by its tag, coloured into the edge, and drawn on the
    // strip by the WebGL effect (or, with no WebGL, by the plain field).
    return `
      <article class="${classes}" tabindex="0" data-gluni-key="${escapeAttr(card.key)}" data-combatant-id="${card.id}" data-round-offset="${card.roundOffset}" data-gluni-kind="${kind}" data-gluni-name="${nameFit(card.name)}"${style}>
        <div class="gluni-card-surface">
        <div class="gluni-card-slab" aria-hidden="true"></div>
        <div class="gluni-card-strip-bed" aria-hidden="true"></div>
        ${fxMode === "dread" ? `<canvas class="gluni-card-portrait-fx gluni-card-portrait-fx--dread" data-fx="dread" data-fx-intensity="${fxIntensity}" aria-hidden="true"></canvas>` : ""}
        ${card.adhoc && !card.mystery
          ? `<div class="gluni-card-adhoc-bg" aria-hidden="true"><i class="${escapeAttr(card.adhoc.icon)}"></i></div>`
          : `<div class="gluni-card-portrait-wrap">
              ${card.mystery
                ? `<div class="gluni-card-mystery-mark" aria-hidden="true"></div>`
                : `<img class="gluni-card-portrait" src="${escapeAttr(card.portrait)}" alt="" decoding="async">`}
              <div class="gluni-card-glass" aria-hidden="true"></div>
              ${card.defeated ? `<div class="gluni-card-strike" aria-hidden="true"></div>` : ""}
            </div>`}
        ${card.dying && fxMode !== "dying" && fxMode !== "scramble" ? `<div class="gluni-card-dying-bg" aria-hidden="true"></div>` : ""}
        ${card.guardBroken && fxMode !== "break" && fxMode !== "scramble" ? `<div class="gluni-card-guard-break-bg" aria-hidden="true"></div>` : ""}
        ${fxMode && fxMode !== "dread" ? `<canvas class="gluni-card-portrait-fx gluni-card-portrait-fx--${fxMode}" data-fx="${fxMode}" data-fx-intensity="${fxIntensity}" aria-hidden="true"></canvas>` : ""}
        <div class="gluni-card-accent" aria-hidden="true"></div>
        ${card.delayed ? `<div class="gluni-card-delayed-bg" aria-hidden="true"></div>` : ""}
        <div class="gluni-card-content">
          <div class="gluni-card-medal gluni-card-medal--${medallionKind(card)}">${medallion(medallionKind(card))}</div>
          <div class="gluni-card-body">
            <h3 title="${escapeAttr(card.name)}">${escapeHTML(card.name)}</h3>
            ${down ? `<span class="gluni-card-mini gluni-card-down">${escapeHTML(localize("GLUNI.Down"))}</span>` : renderCardStat(card)}
            ${down ? "" : renderCardBars(card)}
          </div>
        </div>
        ${card.active ? `${TURN_ENGRAVING}<div class="gluni-card-sheen" aria-hidden="true"></div><div class="gluni-card-flash" aria-hidden="true"></div>` : ""}
        <span class="gluni-initiative-badge"><span style="font-size:max(11px, ${Math.min(1, 2.5 / initiative.length)}em)">${escapeHTML(initiative)}</span></span>
        <div class="gluni-card-kicker">
          ${card.active ? `<span class="gluni-active-tag">${localize("GLUNI.Controls.Turn").toUpperCase()}</span>` : ""}
          ${card.next ? `<span class="gluni-next-tag">${localize("GLUNI.TurnMarker.Next").toUpperCase()}</span>` : ""}
          ${card.boss ? `<span class="gluni-boss-tag">${localize("GLVR.boss.cardTag")}</span>` : ""}
          ${card.guardBroken ? `<span class="gluni-guard-break-tag">${localize("GLUNI.GuardBreak").toUpperCase()}</span>` : ""}
          ${card.dying ? (card.dying.kind === "deathsaves"
            ? `<span class="gluni-dying-tag${card.dying.stable ? " gluni-dying-tag--stable" : ""}">${(card.dying.stable ? localize("GLUNI.DeathSaves.Stable") : localize("GLUNI.DeathSaves.Label")).toUpperCase()}</span>`
            : `<span class="gluni-dying-tag">${localize("GLUNI.Dying.Label").toUpperCase()} ${card.dying.value}</span>`) : ""}
          ${card.adhoc ? `<span class="gluni-adhoc-tag">${escapeHTML(card.adhoc.label).toUpperCase()}</span>` : ""}
          ${card.adhoc?.oneShot ? `<span class="gluni-adhoc-tag gluni-adhoc-tag--oneshot">${localize("GLUNI.AdHoc.OneShot").toUpperCase()} ${formatRound(card.adhoc.round)}</span>` : ""}
          ${card.delayed ? `<span class="gluni-delayed-tag">${localize("GLUNI.Delayed").toUpperCase()}</span>` : ""}
          ${card.decor?.kicker ?? ""}
        </div>
        ${card.active ? `<i class="gluni-card-jaw" aria-hidden="true"></i><i class="gluni-card-jaw gluni-card-jaw--lower" aria-hidden="true"></i>` : ""}
        ${game.user.isGM ? this.renderGMVisibilityMarker(card) : ""}
        ${game.user.isGM ? this.renderGMControls(card) : ""}
        </div>
        ${card.decor?.strip ?? ""}
        ${chips
          ? `<div class="gluni-card-condition-labels">${renderConditionLabels(chips.slice(0, CONDITION_CHIP_MAX))}${folded
              ? `<span class="gluni-card-condition-label gluni-card-condition-label--more" title="${escapeAttr(formatLocalized("GLUNI.Conditions.More", { count: folded }))}">+${folded}</span>`
              : ""}</div>`
          : ""}
      </article>
    `;
  }

  // The turn controls ride the header, beside the round block and clear of the
  // cards. A GM gets the wedge group; a player gets End Turn while their own
  // character is up; everyone else sees the round block alone.
  renderFloatingTurnControls(view) {
    const activeCard = view.normal.find(item => item.type === "combatant" && item.active);
    if (!activeCard) return "";

    const content = game.user.isGM
      ? this.renderGMTurnControl()
      : activeCard.canEndTurn ? this.renderEndTurnControl() : "";

    if (!content) return "";

    return `<div class="gluni-floating-turn-controls">${content}</div>`;
  }

  renderGMTurnControl() {
    const previous = escapeAttr(localize("GLUNI.Controls.PreviousTurn"));
    const next = escapeAttr(localize("GLUNI.Controls.NextTurn"));
    const add = escapeAttr(localize("GLUNI.AdHoc.Add"));
    return `
      <div class="gluni-turn-controls" aria-label="${escapeAttr(localize("GLUNI.Controls.TurnControls"))}">
        <button type="button" data-action="previousTurn" title="${previous}" aria-label="${previous}">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5"/></svg>
          <span>${escapeHTML(localize("GLUNI.Controls.PrevShort")).toUpperCase()}</span>
        </button>
        <button class="gluni-turn-primary" type="button" data-action="nextTurn" title="${next}" aria-label="${next}">
          <span>${escapeHTML(localize("GLUNI.Controls.EndTurnShort")).toUpperCase()}</span>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5"/></svg>
        </button>
        <button class="gluni-turn-add" type="button" data-action="addAdhoc" title="${add}" aria-label="${add}">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v12M2 8h12"/></svg>
        </button>
      </div>
    `;
  }

  renderEndTurnControl() {
    return `
      <button class="gluni-end-turn" type="button" data-action="endTurn" title="${localize("GLUNI.Controls.EndTurn")}" aria-label="${localize("GLUNI.Controls.EndTurn")}">
        <span>${localize("GLUNI.Controls.EndTurnShort").toUpperCase()}</span>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5"/></svg>
      </button>
    `;
  }

  // Delaying the creature whose turn it is arrives as two writes: its delayed
  // flag, then the turn moving on. Rendered apart, the first is a rail with
  // nobody's turn on it (the active card already in the dock, the next card not
  // yet active) and the second a turn change from that wreck. The rail waits out
  // the gap, so the two land as one move: the active card leaves through the
  // edge and comes back in the dock, and the next card takes the turn. A turn
  // that never follows (another module's delay) renders after DELAY_HOLD_MS.
  holdForDelay(combat) {
    const active = combat?.started ? combat.combatant : null;
    // Only a delay that has just been set: a turn that lands on a creature
    // already delayed (the order does not skip one) has nothing to wait for.
    const pending = Boolean(active && this.lastMarkup && this.lastActiveId === active.id
      && this.isDelayed(active) && !this.lastDelayedIds.has(active.id));
    if (!pending) {
      window.clearTimeout(this._delayHoldTimer);
      this._delayHold = null;
      return false;
    }
    const now = performance.now();
    if (this._delayHold?.id !== active.id) {
      this._delayHold = { id: active.id, until: now + DELAY_HOLD_MS };
      window.clearTimeout(this._delayHoldTimer);
      this._delayHoldTimer = window.setTimeout(() => this.render(), DELAY_HOLD_MS + 20);
    }
    return now < this._delayHold.until;
  }

  // The one measured pass for everything the rail places from the screen: a
  // read (this) and a write (applyFloatingControls), which a render runs back to
  // back before the turn change plans its move. The write is one non-inherited
  // custom property on the shell (`@property --gluni-fit`), so it restyles the
  // shell alone and dirties no layout.
  //
  // What it measures is the fit. The rail is a column that grows with the
  // encounter (a long order, a boss, the delayed dock under it), and a row that
  // runs off the bottom of the screen is a combatant nobody can see. When the
  // stack is taller than the room under it, the whole shell is scaled down to
  // fit (`--gluni-fit`, multiplied into the interface scale), never below
  // FIT_MIN, where the type would stop being readable.
  //
  // A rail the user dragged is measured from where an undragged one starts, not
  // from where it was dropped: a drag moves the rail and never resizes it, so a
  // rail pulled down runs off the bottom of the screen at the size it had. A
  // drop calls this before the position is saved, hence `dragged`.
  measureFloatingControls({ dragged } = {}) {
    const shell = this.root?.querySelector(".gluni-shell");
    if (!shell) return null;
    const viewport = window.innerHeight || document.documentElement.clientHeight || 0;
    const natural = shell.offsetHeight;
    if (!viewport || !natural) return null;
    const rect = shell.getBoundingClientRect();
    // The fit this shell is drawn at, read off the shell itself: a render builds
    // a new shell with none, so a remembered value would be divided out of a
    // height it never scaled, and the fit would shrink again on every render.
    const applied = Number.parseFloat(shell.style.getPropertyValue("--gluni-fit")) || 1;
    // Visual px per layout px with the fit taken back out: the interface scale.
    const ui = rect.height ? rect.height / natural / applied : 1;
    const moved = dragged ?? Number.isFinite(game.settings.get(MODULE_ID, SETTINGS.position)?.x);
    const top = moved ? this.measurePlacement(game.settings.get(MODULE_ID, SETTINGS.edge) || "right").top : rect.top;
    const room = viewport - top - FIT_MARGIN;
    const fit = clamp(room / (natural * ui), FIT_MIN, 1);
    return { shell, fit: Math.round(fit * 1000) / 1000 };
  }

  applyFloatingControls(measurement) {
    if (!measurement) return;
    const { shell, fit } = measurement;
    if (fit < 1) shell.style.setProperty("--gluni-fit", String(fit));
    else shell.style.removeProperty("--gluni-fit");
  }

  // The round block rolls its number and takes one paper wipe when the round
  // turns. Added to the node rather than written into the markup, so the next
  // render (which is a rebuild) does not replay it.
  playRoundTurn(previous, round) {
    if (!Number.isFinite(previous) || !Number.isFinite(round) || round === previous) return;
    const chip = this.root?.querySelector(".gluni-round-chip");
    const roll = chip?.querySelector(".gluni-round-chip-roll");
    if (!chip || !roll) return;
    roll.dataset.prev = formatRound(previous);
    chip.classList.add(round > previous ? "gluni-round-chip--turned" : "gluni-round-chip--turned-back");
  }

  // A creature that just went down: one paper cut is struck across its eyes and
  // the strip drains. The class is the only state; the sheet owns the beat.
  playDownStrikes(ids = []) {
    if (!ids.length || !this.root) return;
    for (const id of ids) {
      const card = this.root.querySelector(`.gluni-card--defeated[data-combatant-id="${escapeCSSIdentifier(id)}"]`);
      if (!card) continue;
      card.classList.add("gluni-card--down-entering");
      window.setTimeout(() => card.classList.remove("gluni-card--down-entering"), animMs(640));
    }
  }

  renderGMVisibilityMarker(card) {
    const mode = card.gmVisibilityMode ?? VISIBILITY.auto;
    const labels = {
      [VISIBILITY.auto]: "AUTO",
      [VISIBILITY.visible]: "SHOW",
      [VISIBILITY.hidden]: "HIDE",
      [VISIBILITY.mystery]: "MASK"
    };

    return `<span class="gluni-gm-visibility gluni-gm-visibility--${mode}">${labels[mode] ?? "AUTO"}</span>`;
  }

  renderGMControls(card) {
    const activeMode = card.gmVisibilityMode ?? VISIBILITY.auto;

    return `
      <div class="gluni-card-controls">
        <button class="${activeMode === VISIBILITY.auto ? "is-selected" : ""}" type="button" data-action="visibility" data-mode="auto" title="${localize("GLUNI.Controls.Auto")}" aria-label="${localize("GLUNI.Controls.Auto")}">
          <i class="fa-solid fa-rotate-left" aria-hidden="true"></i>
        </button>
        <button class="${activeMode === VISIBILITY.visible ? "is-selected" : ""}" type="button" data-action="visibility" data-mode="visible" title="${localize("GLUNI.Controls.Visible")}" aria-label="${localize("GLUNI.Controls.Visible")}">
          <i class="fa-solid fa-eye" aria-hidden="true"></i>
        </button>
        <button class="${activeMode === VISIBILITY.mystery ? "is-selected" : ""}" type="button" data-action="visibility" data-mode="mystery" title="${localize("GLUNI.Controls.Mystery")}" aria-label="${localize("GLUNI.Controls.Mystery")}">
          <i class="fa-solid fa-user-secret" aria-hidden="true"></i>
        </button>
        <button class="${activeMode === VISIBILITY.hidden ? "is-selected" : ""}" type="button" data-action="visibility" data-mode="hidden" title="${localize("GLUNI.Controls.Hidden")}" aria-label="${localize("GLUNI.Controls.Hidden")}">
          <i class="fa-solid fa-eye-slash" aria-hidden="true"></i>
        </button>
        <button type="button" data-action="${card.delayed ? "return" : "delay"}" title="${card.delayed ? localize("GLUNI.Controls.Return") : localize("GLUNI.Controls.Delay")}" aria-label="${card.delayed ? localize("GLUNI.Controls.Return") : localize("GLUNI.Controls.Delay")}">
          <i class="fa-solid fa-hourglass-half" aria-hidden="true"></i>
        </button>
        ${!card.adhoc ? `
          <button class="${card.guardBroken ? "is-selected" : ""}" type="button" data-action="guardBreak" title="${card.guardBroken ? localize("GLUNI.Controls.ClearGuardBreak") : localize("GLUNI.Controls.GuardBreak")}" aria-label="${card.guardBroken ? localize("GLUNI.Controls.ClearGuardBreak") : localize("GLUNI.Controls.GuardBreak")}">
            <i class="fa-solid fa-shield-halved" aria-hidden="true"></i>
          </button>
        ` : ""}
        ${card.adhoc ? `
          <button type="button" data-action="deleteAdhoc" title="${localize("GLUNI.AdHoc.Delete")}" aria-label="${localize("GLUNI.AdHoc.Delete")}">
            <i class="fa-solid fa-trash" aria-hidden="true"></i>
          </button>
        ` : ""}
      </div>
    `;
  }

  // Delayed combatants dock under the stack, behind one rule in the deferred
  // hue. Each card carries its own DELAYED tag, so the heading is the rule and
  // a name for assistive tech.
  renderDelayedSection(delayedCards) {
    if (!delayedCards.length) return "";

    return `
      <section class="gluni-delayed-section">
        <div class="gluni-delayed-heading">
          <span class="gluni-delayed-tick" aria-hidden="true"></span>
          <span class="gluni-sr-only">${localize("GLUNI.Delayed")}</span>
        </div>
        <div class="gluni-delayed-list">
          ${delayedCards.map(card => this.renderCombatantCard(card)).join("")}
        </div>
      </section>
    `;
  }

  // ---- Magic move -----------------------------------------------------------
  //
  // The rail is rebuilt from markup on every render, so a card that becomes the
  // active turn is a brand-new element that already has its final, larger
  // layout. Scaling that element from its old box to its new one (the obvious
  // FLIP) squashes the portrait and the type along with it and reads as a
  // cross-fade between two states. Instead every layer is carried separately:
  //
  //  - the card's row is locked at its final height, so the rail lays out once;
  //  - the surface (the painted frame) is lifted out of flow and its real
  //    width, height and offset travel from the old box to the new one, so the
  //    content inside it re-lays out every frame rather than being stretched;
  //  - the eye strip is never scaled with the frame. Its crop and zoom are
  //    their own variables (`--gluni-portrait-x/-y/-scale`), so the band opens
  //    from brow-to-nose to brow-to-mouth on its own clock;
  //  - the lengths inside the slab (medallion, strip, pads, the numeral's
  //    overhang: GEOMETRY_VARS) tween as lengths, and type as font sizes, which
  //    keeps both sharp.
  //
  // Snapshots are visual (post-transform) rects, so a render that lands while a
  // move is still in flight picks up from wherever each layer currently is.

  captureItemRects() {
    const snapshots = new Map();
    if (!this.root) return snapshots;

    for (const item of this.root.querySelectorAll("[data-gluni-key]")) {
      snapshots.set(item.dataset.gluniKey, captureMagicSnapshot(item));
    }

    return snapshots;
  }

  animateTurnChange(snapshots, options = {}) {
    // Resolved here, with the rest of the read pass: motionDuration() resolves
    // `--gl-motion-scale` off the cascade, so one called from inside the write
    // pass is another forced style recalculation. Every beat is this one scale.
    const unit = motionDuration(1000, this.root) / 1000;
    // Motion tier "none": the new layout is already the answer. Priming the old
    // one first would only paint it for a frame.
    if (unit <= 0) return;
    const ms = value => value * unit;
    // A turn change plays the beat list (TURN_BEATS). A render that lands on a
    // live move, and a reflow (a creature going down), carry every layer from
    // where it is to where it belongs with no beats of their own.
    const beats = options.beats !== false;
    const reflow = Boolean(options.reflow);
    const items = Array.from(this.root.querySelectorAll("[data-gluni-key]"));
    const roundDelta = Number(options.roundDelta) || 0;
    const enterItems = [];
    const plans = [];
    const matched = new Set();

    // Pair every new item with the snapshot it came from. Keys carry the round
    // offset, so the card that just acted is a new key (its next-round copy)
    // and a card returning from delay changes list; both are still the same
    // combatant, and a second pass pairs leftovers by combatant id, in order.
    const pairs = [];
    const unpaired = [];
    for (const item of items) {
      const from = this.getContinuityRect(snapshots, item.dataset.gluniKey, roundDelta);
      if (from && !matched.has(from)) {
        matched.add(from);
        pairs.push([item, from]);
      } else {
        unpaired.push(item);
      }
    }
    const spare = new Map();
    for (const snapshot of snapshots.values()) {
      if (matched.has(snapshot) || !snapshot.combatantId) continue;
      if (!spare.has(snapshot.combatantId)) spare.set(snapshot.combatantId, []);
      spare.get(snapshot.combatantId).push(snapshot);
    }
    for (const item of unpaired) {
      const from = spare.get(item.dataset.combatantId)?.shift();
      if (from) {
        matched.add(from);
        pairs.push([item, from]);
      } else {
        enterItems.push(item);
      }
    }

    // When the turn advances, the card whose turn just ended does not slide
    // down the rail: it leaves through the screen edge at its active size and
    // comes back in at its new slot, the way a played card goes to the back of
    // the queue. Stepping the turn back only moves it down a slot, so it morphs
    // like any other card.
    const sendsActiveAround = options.turnAdvanced !== false;
    const exiting = [];
    const rejoining = new Set();
    // Read pass. Every measurement happens before the first write so the move
    // costs one layout rather than one per card.
    const slotOf = new Map(items.map((item, index) => [item, index]));
    for (const [item, from] of pairs) {
      // A card coming back from the dock goes round the same way. Morphed, it
      // rose from under the stack to its slot straight across every card
      // between them.
      const undocked = Boolean(from.docked && from.node && !item.closest(".gluni-delayed-list"));
      if (undocked || (sendsActiveAround && from.active && from.node && !item.classList.contains("gluni-card--active"))) {
        exiting.push(from);
        rejoining.add(item);
        enterItems.push(item);
        continue;
      }
      const plan = planMagicMove(item, from);
      if (plan) plans.push(plan);
    }
    const entries = enterItems.map(item => ({ item, offset: edgeEntryOffset(item) }));

    const settles = [];
    const timeline = createTimeline({ autoplay: false, onComplete: () => settle() });
    let settled = false;
    const settle = () => {
      if (settled) return;
      settled = true;
      this._magicLive = Math.max(0, (this._magicLive || 0) - 1);
      timeline.revert();
      // Every card hands its inline styles back first, then ONE layout read
      // flushes them for the whole rail, then every card drops its morph class.
      // The flush has to happen (see primeMagicMove) but it is a synchronous
      // layout of the document, so a card doing its own would make the rail pay
      // for one per card at the end of every move.
      for (const entry of settles) entry.restore();
      const flush = settles.find(entry => entry.commit);
      if (flush) void (this.root ?? flush.node)?.offsetHeight;
      for (const entry of settles) entry.commit?.();
      this._railMotion.forget(handle);
      if (this._magicTimeline === timeline) this._magicTimeline = null;
      // Anything that arrived mid-move renders now, once, on the landed rail.
      if (!this.magicMoveLive) this.flushHeldRender();
    };
    const handle = { revert: settle };

    // Write pass, in two halves: every card primes its start state, and only
    // then does anything queue a tween. Building a tween is not a pure write —
    // anime.js reads the target's current value to pick up its unit, and for a
    // custom property (`--gluni-flip-x`, the strip and medallion lengths, the
    // portrait vars) an inline value is invisible through `element.style[prop]`,
    // so it has to go to the cascade for it. Priming between two of those reads
    // dirties style and the next read pays for a full recalculation of the
    // document. Interleaved, that is one recalculation per animated custom
    // property — the cost that made a turn change hitch, and it grows with the
    // number of cards on the rail. Batched, the whole move pays for one.
    for (const plan of plans) settles.push(primeMagicMove(plan, { beats }));

    for (const { item, offset } of entries) {
      settles.push({
        restore() {
          item.style.removeProperty("opacity");
          item.style.removeProperty("--gluni-flip-x");
          item.style.removeProperty("--gluni-flip-y");
        },
        commit() { item.classList.remove("gluni-anime-motion"); }
      });
      item.classList.add("gluni-anime-motion");
      item.style.setProperty("--gluni-flip-x", `${offset}px`);
    }

    // When the last card travelling between slots has all but left the one it
    // came from. A card coming in from the edge is bound for a slot one of them
    // is still standing in, so it sets off no earlier than this.
    let slotsClear = 0;
    for (const plan of plans) {
      const taking = plan.entering && beats;
      const start = reflow ? ms(TURN_BEATS.reflow)
        : !beats ? 0
        : taking ? ms(TURN_BEATS.grow)
        : ms(TURN_BEATS.slots + Math.min(slotOf.get(plan.item) ?? 0, 12) * TURN_BEATS.slotStep);
      if (!taking) slotsClear = Math.max(slotsClear, start + ms(BEAT.swift) * SLOT_CLEAR);
      tweenMagicMove(timeline, plan, {
        start,
        length: ms(BEAT.swift),
        ease: CUT_EASE.sharp,
        // The eye crop opens on its own clock, after the frame has set off.
        crop: taking ? { start: ms(TURN_BEATS.crop), length: ms(BEAT.move), ease: CUT_EASE.ease } : null,
        chrome: taking ? ms(TURN_BEATS.rule) : null,
        flash: taking ? ms(TURN_BEATS.flash) : null,
        ms
      });
    }

    let newcomer = 0;
    for (const { item, offset } of entries) {
      // In from the nearest screen edge, parked off screen until its turn to
      // move. The card that just acted waits until it has cleared the screen.
      const start = Math.max(slotsClear, rejoining.has(item)
        ? ms(TURN_BEATS.rejoin)
        : ms(TURN_BEATS.arrive + Math.min(newcomer++, 6) * BEAT.flash));
      timeline.add(item, {
        "--gluni-flip-x": [`${offset}px`, "0px"],
        duration: ms(BEAT.move), ease: CUT_EASE.ease
      }, start);
    }

    // Cards that left the rail, and the one whose turn just ended, go out
    // through the screen edge rather than vanishing.
    const leaving = [...exiting];
    for (const snapshot of snapshots.values()) {
      if (!matched.has(snapshot) && snapshot.node) leaving.push(snapshot);
    }
    this.spawnLeaveGhosts(leaving, options.edge ?? "right");

    if (!plans.length && !entries.length) return;
    this._magicLive = (this._magicLive || 0) + 1;
    this._railMotion.add(handle);
    // Held for the preview harness, which pauses and seeks it frame by frame.
    this._magicTimeline = timeline;
    timeline.play();
  }

  // ---- Cinematic start arrival ----------------------------------------------
  //
  // combat-intro raises HANDOFF_HOOK on every client a moment before the GM
  // calls startCombat(), with the screen rect each of its cards ended on. The
  // payload is held until that start lands (or ARRIVAL_TTL_MS passes), then the
  // first render of the started combat plays playArrival instead of the round
  // splash and the turn-change move.

  queueArrival(payload) {
    const combatId = typeof payload?.combatId === "string" ? payload.combatId : null;
    if (!combatId) return;
    const cards = [];
    for (const card of Array.isArray(payload.cards) ? payload.cards : []) {
      const combatantId = typeof card?.combatantId === "string" ? card.combatantId : null;
      if (!combatantId) continue;
      const r = card.rect ?? null;
      const rect = r && [r.left, r.top, r.width, r.height].every(Number.isFinite) && r.width > 0 && r.height > 0
        ? { left: r.left, top: r.top, width: r.width, height: r.height }
        : null;
      // A live card node (combat-intro's presentation of the very same rail card) is
      // snapshotted NOW, while it still sits where the intro left it: the arrival then
      // starts from exactly what is on screen, size, type and crop included.
      const node = card?.node instanceof HTMLElement && card.node.isConnected ? card.node : null;
      cards.push({ combatantId, rect, snap: node ? captureMagicSnapshot(node) : null });
    }
    // The combat is already running: a late handoff (combatants joining
    // mid-fight), or a start that reached this client before its own handoff
    // beat did (a background tab, a slow client). There is no start left to
    // wait for, so the arrival plays on the very next render.
    const combat = this.getCombatById?.(combatId) ?? null;
    if (combat?.started) {
      this._arrival = { combatId, cards, late: true };
      this.renderSoon();
      return;
    }
    this._pendingArrival = { combatId, cards, at: performance.now() };
    window.clearTimeout(this._pendingArrivalTimer);
    this._pendingArrivalTimer = window.setTimeout(() => { this._pendingArrival = null; }, ARRIVAL_TTL_MS);
  }

  takeArrival(combatId) {
    const pending = this._pendingArrival;
    if (!pending || pending.combatId !== combatId) return null;
    this._pendingArrival = null;
    window.clearTimeout(this._pendingArrivalTimer);
    if (performance.now() - pending.at > ARRIVAL_TTL_MS) return null;
    return pending;
  }

  /**
   * Flies the rail's cards in from where the intro left them.
   *
   * A card with a rect is a magic move from a synthetic snapshot of that rect,
   * through the same planMagicMove / primeMagicMove / tweenMagicMove the turn
   * change uses: the surface's real width, height and offset travel, the art's
   * crop and overhang are their own variables, and type tweens as a font size.
   * Nothing is ever scaled. A card without one comes in from the nearest screen
   * edge, as a newcomer to the rail does; on a late handoff (the combat was
   * already running) cards the intro did not list stay put. Returns how many
   * cards flew in from a rect.
   */
  playArrival(cards = [], { late = false } = {}) {
    if (!this.root) return 0;
    const unit = motionDuration(1000, this.root) / 1000;
    if (unit <= 0) return 0;
    const ms = value => value * unit;
    const duration = ms(ARRIVAL_MOVE_MS);
    const enterMs = ms(BEAT.move);
    const step = ms(ARRIVAL_STAGGER_MS);

    const rects = new Map();
    const listed = new Set(cards.map(card => card?.combatantId).filter(Boolean));
    for (const card of cards) {
      if (card?.combatantId && (card.snap || card.rect) && !rects.has(card.combatantId)) rects.set(card.combatantId, card);
    }

    // Read pass: every measurement before the first write.
    const items = Array.from(this.root.querySelectorAll(".gluni-rail .gluni-card[data-combatant-id]"));
    const plans = [];
    const entries = [];
    const used = new Set();
    for (const item of items) {
      const id = item.dataset.combatantId;
      const from = used.has(id) ? null : rects.get(id);
      if (from) {
        used.add(id);
        const plan = planMagicMove(item, from.snap ?? arrivalSnapshot(item, from.rect));
        if (plan) plans.push(plan);
        continue;
      }
      // Late: the rail is already up, so only the newcomers move.
      if (late && !listed.has(id)) continue;
      entries.push({ item, offset: edgeEntryOffset(item) });
    }
    if (!plans.length && !entries.length) return 0;

    this._railMotion.clear();
    const settles = [];
    const timeline = createTimeline({ autoplay: false, onComplete: () => settle() });
    let settled = false;
    const settle = () => {
      if (settled) return;
      settled = true;
      this._magicLive = Math.max(0, (this._magicLive || 0) - 1);
      timeline.revert();
      // Same order as the turn change: hand every inline style back, ONE
      // layout flush, then drop the morph classes.
      for (const entry of settles) entry.restore();
      const flush = settles.find(entry => entry.commit);
      if (flush) void (this.root ?? flush.node)?.offsetHeight;
      for (const entry of settles) entry.commit?.();
      this._railMotion.forget(handle);
      if (this._arrivalTimeline === timeline) this._arrivalTimeline = null;
      if (!this.magicMoveLive) this.flushHeldRender();
    };
    const handle = { revert: settle };

    // Write pass: prime everything, then queue every tween.
    for (const plan of plans) settles.push(primeMagicMove(plan));
    for (const { item, offset } of entries) {
      settles.push({
        restore() {
          item.style.removeProperty("opacity");
          item.style.removeProperty("--gluni-flip-x");
        },
        commit() { item.classList.remove("gluni-anime-motion"); }
      });
      item.classList.add("gluni-anime-motion");
      item.style.setProperty("--gluni-flip-x", `${offset}px`);
      item.style.opacity = "0";
    }

    plans.forEach((plan, index) => {
      const start = Math.min(index, 8) * step;
      // The active card's chrome draws in as its frame lands.
      tweenMagicMove(timeline, plan, {
        start, length: duration, ease: MAGIC_EASE,
        chrome: plan.entering ? start + duration * 0.78 : null, ms
      });
    });
    entries.forEach(({ item, offset }, index) => {
      timeline.add(item, {
        "--gluni-flip-x": [`${offset}px`, "0px"], opacity: [0, 1],
        duration: enterMs, ease: CUT_EASE.ease
      }, duration * 0.35 + Math.min(plans.length + index, 10) * step);
    });

    this._magicLive = (this._magicLive || 0) + 1;
    this._railMotion.add(handle);
    // Held for the preview harness and the motion check, which seek it.
    this._arrivalTimeline = timeline;
    timeline.play();
    return plans.length;
  }

  get magicMoveLive() {
    return (this._magicLive || 0) > 0;
  }

  spawnLeaveGhosts(snapshots, edge = "right") {
    if (!snapshots?.length) return;
    const layer = document.createElement("div");
    layer.className = `gluni-initiative gluni-initiative--${edge} gluni-card-ghost-layer gluni-card-ghost-layer--under`;
    // Filled while it is still detached and attached once, below: a layer that
    // is already in the document pays a style invalidation per card cloned into
    // it, and this runs at the end of the move's write pass where the next read
    // would then have to flush them.
    this._collectLayers.add(layer);
    const unit = motionDuration(1000, this.root) / 1000;
    // Out in a quick, not a brisk: the card taking the turn rises into this
    // card's slot from 70 ms, and an exit that lasted the approved 260 left
    // the two crossing at ~240 ms with both numerals on screen.
    const leaveMs = BEAT.quick * unit;
    const retractMs = BEAT.tap * unit;
    const timeline = createTimeline({ autoplay: false, onComplete: () => {
      timeline.revert();
      this._collectMotion.forget(timeline);
      this._collectLayers.delete(layer);
      layer.remove();
    }});
    this._collectMotion.add(timeline);
    for (const snapshot of snapshots) {
      const ghost = document.createElement("div");
      ghost.className = "gluni-card-ghost gluni-card-ghost--leave-rail";
      ghost.setAttribute("aria-hidden", "true");
      const clone = snapshot.node.cloneNode(true);
      clearMagicStyles(clone);
      clone.removeAttribute("id");
      clone.querySelectorAll("[id]").forEach(node => node.removeAttribute("id"));
      clone.querySelectorAll("canvas").forEach(node => node.remove());
      ghost.appendChild(clone);
      ghost.inert = true;
      const box = snapshot.surface ?? snapshot.rect;
      ghost.style.left = `${box.left}px`;
      ghost.style.top = `${box.top}px`;
      ghost.style.width = `${box.width}px`;
      ghost.style.height = `${box.height}px`;
      // The clone leaves the scaled shell, so it is laid out at the rail's own
      // size and scaled to the box it was drawn in; sized to the box instead,
      // its type and slab snap back to 1× inside a stretched frame.
      fitCloneToBox(clone, box.width, snapshot.scale);
      layer.appendChild(ghost);
      timeline.add(ghost, {
        x: [0, edgeExitDistance(box, edge, snapshot.scale)],
        duration: leaveMs, ease: MAGIC_DEPART_EASE
      }, 0);
      // The card that held the turn takes its chrome back as it goes: the TURN
      // tag, the top rule, the brackets and the chips retract before it is out.
      if (snapshot.active) {
        for (const spec of MAGIC_ACTIVE_CHROME) {
          if (spec.print) continue;
          for (const node of clone.querySelectorAll(spec.selector)) {
            timeline.add(node, { [spec.prop]: ["1", "0"], duration: retractMs, ease: CUT_EASE.exit }, 0);
          }
        }
        const chips = clone.querySelector(":scope > .gluni-card-condition-labels");
        if (chips) timeline.add(chips, { opacity: [1, 0], duration: retractMs, ease: CUT_EASE.exit }, 0);
      }
    }
    mountOnBody(layer);
    // Held for the preview harness, alongside the rail's own timeline.
    this._leaveTimeline = timeline;
    timeline.play();
  }

  clearPresentationMotion() {
    this._railMotion.clear();
    this.root?.querySelectorAll(".gluni-anime-motion").forEach(node => node.classList.remove("gluni-anime-motion"));
    this._collectMotion.clear();
    for (const layer of this._collectLayers) layer.remove();
    this._collectLayers.clear();
    for (const entry of this._splashes.values()) entry.dispose();
    this._splashes.clear();
  }

  playSplashMotion(splash, kind, cleanup = () => {}) {
    this._splashes.get(kind)?.dispose();
    const isBreak = kind === "break";
    const prefix = isBreak ? "gluni-break-splash" : "gluni-round";
    const inner = splash.querySelector(`.${isBreak ? prefix : "gluni-round-splash"}-inner`);
    const digits = splash.querySelectorAll(".d");
    const label = splash.querySelector(`.${prefix}-label span:last-child`);
    const subtitle = splash.querySelector(`.${isBreak ? prefix + "-name" : prefix + "-sub"} span`);
    const tick = splash.querySelector(".tick");
    const rule = splash.querySelector(`.${prefix}-rule`);
    const band = splash.querySelector(".gluni-splash-band");
    if (rule) rule.style.transform = "translate(-50%, -50%)";
    if (band) band.style.transform = "translate(-50%, -50%)";
    // The shader and rule glints retain their specialized renderers. The text,
    // deck and shell have one timeline so translated titles always finish entering.
    splash.classList.add("gluni-anime-splash", `gluni-${kind}-splash--show`);
    for (const node of [inner, ...digits, label, subtitle, tick, rule, band]) {
      if (node) node.classList.add("gluni-anime-motion");
    }
    const ms = value => motionDuration(value, splash);
    const hold = ms((isBreak ? this.getBreakSplashHold() : this.getRoundSplashHold())
      + Math.max(0, digits.length - 10) * 20);
    let disposed = false;
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      timeline.revert();
      cleanup();
      splash.remove();
      if (this._splashes.get(kind)?.dispose === dispose) this._splashes.delete(kind);
    };
    const timeline = createTimeline({ autoplay: false, onComplete: dispose });
    this._splashes.set(kind, { dispose });
    timeline.add(splash, { opacity: [0, 1], duration: ms(100), ease: "outQuad" }, 0);
    timeline.add(inner, { opacity: [0, 1], y: [12, 0], scale: [0.975, 1], duration: ms(420), ease: "outQuint" }, ms(45));
    timeline.add(rule, { opacity: [0, 1], scaleX: [0, 1], duration: ms(420), ease: "outExpo" }, 0);
    if (band) timeline.add(band, { opacity: [0, 1], scaleY: [0, 1], duration: ms(320), ease: "outCubic" }, ms(60));
    timeline.add(tick, { width: [0, 44], duration: ms(280), ease: "outCubic" }, ms(150));
    timeline.add(label, { opacity: [0, 1], y: [4, 0], duration: ms(260), ease: "outCubic" }, ms(140));
    timeline.add(digits, { opacity: [0, 1], y: [isBreak ? 20 : 12, 0], scaleY: [1.08, 1],
      delay: stagger(ms(24)), duration: ms(460), ease: "outQuint" }, ms(180));
    timeline.add(subtitle, { opacity: [0, 1], y: [5, 0], duration: ms(300), ease: "outCubic" }, ms(340));
    timeline.add(inner, { opacity: [1, 0], y: [0, -9], duration: ms(320), ease: "inCubic" }, hold);
    timeline.add(rule, { opacity: [1, 0], scaleX: [1, 0.6], duration: ms(300), ease: "inCubic" }, hold);
    if (band) timeline.add(band, { opacity: [1, 0], scaleY: [1, 0], duration: ms(260), ease: "inCubic" }, hold);
    timeline.add(splash, { opacity: [1, 0], duration: ms(220), ease: "inQuad" }, hold + ms(160));
    timeline.play();
  }

  getContinuityRect(oldRects, key, roundDelta = 0) {
    const direct = oldRects.get(key);
    if (direct || roundDelta <= 0 || !key) return direct;

    const combatantMatch = key.match(/^combatant:([^:]+):round:(\d+)$/);
    if (combatantMatch) {
      const [, id, roundOffset] = combatantMatch;
      return oldRects.get(`combatant:${id}:round:${Number(roundOffset) + roundDelta}`) ?? null;
    }

    const separatorMatch = key.match(/^separator:(\d+):offset:(\d+)$/);
    if (separatorMatch) {
      const [, round, roundOffset] = separatorMatch;
      return oldRects.get(`separator:${round}:offset:${Number(roundOffset) + roundDelta}`) ?? null;
    }

    return null;
  }

  getActiveInitiative(view) {
    try {
      const active = view?.normal?.find(item => item.type === "combatant" && item.active);
      return active ? formatInitiative(active.initiative) : null;
    } catch (_e) {
      return null;
    }
  }

  resolveVisibility(combatant) {
    const flagMode = combatant.getFlag(MODULE_ID, FLAGS.visibility) || VISIBILITY.auto;
    const foundryHidden = Boolean(combatant.hidden || combatant.token?.hidden);

    let playerMode = flagMode;
    if (flagMode === VISIBILITY.auto) playerMode = foundryHidden ? VISIBILITY.mystery : VISIBILITY.visible;

    return {
      gmMode: flagMode,
      playerMode
    };
  }

  isDelayed(combatant) {
    if (combatant.getFlag(MODULE_ID, FLAGS.manualDelayed)) return true;
    if (game.system?.id !== "pf2e") return false;

    const flags = combatant.flags?.pf2e ?? {};
    return Boolean(
      combatant.getFlag("pf2e", "delayed") ||
      flags.delayed ||
      flags.delay ||
      flags.turn?.delayed ||
      flags.initiative?.delayed ||
      flags.combatant?.delayed
    );
  }

  onCardHover(event, hovered) {
    const card = event.target.closest("[data-combatant-id]");
    if (!card || !this.root.contains(card)) return;
    if (event.relatedTarget && card.contains(event.relatedTarget)) return;
    if (event.type.startsWith("focus") ? card.matches(":hover") : card.matches(":focus-within")) return;
    if (!game.user.isGM && card.classList.contains("gluni-card--mystery")) return;

    const combatant = this.combat?.combatants?.get(card.dataset.combatantId);
    this.setTokenHover(combatant, hovered);
  }

  setTokenHover(combatant, hovered) {
    const token = getCombatantTokenObject(combatant);
    if (!token) return;

    try {
      if (hovered && typeof token._onHoverIn === "function") {
        token._onHoverIn({ type: "mouseover" }, { hoverOutOthers: false });
        return;
      }

      if (!hovered && typeof token._onHoverOut === "function") {
        token._onHoverOut({ type: "mouseout" });
        return;
      }
    } catch (_error) {
      // Fall through to the render-flag path for Foundry versions with stricter hover handlers.
    }

    token.hover = hovered;
    token.renderFlags?.set?.({ refreshState: true });
    token.refresh?.();
  }

  async onClick(event) {
    const button = event.target.closest("[data-action]");
    if (!button || !this.root.contains(button)) return;

    event.preventDefault();
    event.stopPropagation();

    const action = button.dataset.action;

    if (action === "addAdhoc") {
      if (!game.user.isGM) return;
      this.openAdhocDialog();
      return;
    }

    if (action === "previousTurn" || action === "nextTurn") {
      if (!game.user.isGM) return;
      await this.changeTurn(action === "nextTurn" ? 1 : -1);
      return;
    }

    if (action === "endTurn") {
      await this.requestEndTurn();
      return;
    }

    if (action === "cinematicStart") {
      if (!game.user.isGM) return;
      const combat = this.combat;
      const intro = combatIntroApi();
      if (!combat || combat.started || intro?.canStart?.(combat) !== true) return;
      await intro.start(combat);
      return;
    }

    if (!game.user.isGM) return;

    const card = button.closest("[data-combatant-id]");
    const combatant = this.combat?.combatants?.get(card?.dataset.combatantId);
    if (!combatant) return;

    if (action === "visibility") {
      await this.setVisibility(combatant, button.dataset.mode);
      return;
    }

    if (action === "deleteAdhoc") {
      if (!isAdhocCombatant(combatant)) return;
      await this.deleteAdhocCombatant(combatant);
      return;
    }

    if (action === "delay") {
      const edge = game.settings.get(MODULE_ID, SETTINGS.edge) || "right";
      const cardEl = this.root?.querySelector(`.gluni-card[data-combatant-id="${escapeCSSIdentifier(combatant.id)}"]`);
      // The card whose turn it is leaves through the screen edge with the turn
      // change (holdForDelay); a flash ghost laid over it is a second copy.
      if (cardEl && !cardEl.classList.contains("gluni-card--active")) {
        this.createStatusFlashGhost(cardEl, localize("GLUNI.Delayed").toUpperCase(), "delay", edge);
      }
      this.pendingSlideInIds.add(combatant.id);
      this.statusAnimationRecentlyQueued(combatant.id, "delay");
      this.broadcastStatusAnimation(combatant.id, "delay");
      await combatant.setFlag(MODULE_ID, FLAGS.manualDelayed, true);
      if (this.combat?.combatant?.id === combatant.id) await this.combat.nextTurn();
      this.broadcastRefresh();
      return;
    }

    if (action === "return") {
      const wasDelayed = this.isDelayed(combatant);
      this.pendingDelayReturnId = combatant.id;
      await combatant.unsetFlag(MODULE_ID, FLAGS.manualDelayed);
      await this.clearKnownPF2eDelayFlags(combatant);
      if (wasDelayed) await this.returnDelayedCombatantToTurn(combatant);
      this.broadcastRefresh();
      return;
    }

    if (action === "guardBreak") {
      if (getGuardBreakState(combatant)) await this.clearGuardBreak(combatant);
      else await this.applyGuardBreak(combatant);
    }
  }

  onContextMenu(event) {
    if (!game.user.isGM) return;

    const card = event.target.closest(".gluni-card[data-combatant-id]");
    if (!card || !this.root.contains(card)) return;
    if (event.target.closest("button, input, select, textarea, .gluni-card-controls")) return;

    const combatant = this.combat?.combatants?.get(card.dataset.combatantId);
    if (!combatant) return;

    event.preventDefault();
    event.stopPropagation();
    this.openInitiativeContextMenu(combatant, event);
  }

  openAdhocDialog() {
    const combat = this.combat;
    if (!game.user.isGM || !combat?.started) return;

    openAdhocInitiativeDialog({
      combat,
      onCreate: data => this.createAdhocCombatant(data)
    });
  }

  async createAdhocCombatant(data) {
    const combat = this.combat;
    if (!game.user.isGM || !combat?.started) return null;

    const payload = normalizeAdhocPayload(data, combat);
    const flags = {
      [MODULE_ID]: {
        [FLAGS.adhoc]: {
          name: payload.name,
          type: payload.type,
          icon: payload.icon,
          lifecycle: payload.lifecycle,
          round: payload.round
        },
        [FLAGS.visibility]: payload.visibility
      }
    };
    const combatantData = {
      name: payload.name,
      img: FALLBACK_PORTRAIT,
      hidden: payload.visibility !== VISIBILITY.visible,
      initiative: payload.initiative,
      flags
    };

    try {
      const [combatant] = await combat.createEmbeddedDocuments("Combatant", [combatantData]);
      await this.applyCombatantInitiative(combatant, payload.initiative);
      this.broadcastRefresh();
      return combatant;
    } catch (error) {
      return this.createActorBackedAdhocCombatant(payload, flags, error);
    }
  }

  async createActorBackedAdhocCombatant(payload, flags, originalError) {
    const combat = this.combat;
    if (!globalThis.Actor || !combat?.started) throw originalError;

    let actor = null;
    try {
      actor = await Actor.create({
        name: payload.name,
        type: getAdhocActorType(),
        img: FALLBACK_PORTRAIT,
        flags: {
          [MODULE_ID]: {
            [FLAGS.adhocActor]: true
          }
        }
      }, { renderSheet: false });

      const [combatant] = await combat.createEmbeddedDocuments("Combatant", [{
        actorId: actor.id,
        hidden: payload.visibility !== VISIBILITY.visible,
        initiative: payload.initiative,
        flags
      }]);
      await this.applyCombatantInitiative(combatant, payload.initiative);
      this.broadcastRefresh();
      return combatant;
    } catch (error) {
      if (actor?.delete) await actor.delete().catch(() => {});
      console.error(`${MODULE_ID} | Failed to create ad hoc initiative combatant`, error, originalError);
      throw error;
    }
  }

  async applyCombatantInitiative(combatant, initiative) {
    if (!combatant || !Number.isFinite(initiative)) return;
    if (typeof this.combat?.setInitiative === "function") {
      await this.combat.setInitiative(combatant.id, initiative);
      return;
    }
    await combatant.update({ initiative });
  }

  async deleteAdhocCombatant(combatant, options = {}) {
    const shouldConfirm = options.confirm !== false;
    const confirmed = !shouldConfirm || await confirmAdhocDelete(combatant);
    if (!confirmed) return;

    const actor = combatant.actor;
    const deleteActor = Boolean(actor?.getFlag?.(MODULE_ID, FLAGS.adhocActor));
    await combatant.delete();
    if (deleteActor) await actor.delete().catch(() => {});
    this.broadcastRefresh();
  }

  async changeTurn(direction, combat = this.combat) {
    if (!combat?.started) return;

    const outgoingCombatant = combat.combatant;
    const outgoingRound = combat.round ?? 1;

    if (direction > 0 && typeof combat.nextTurn === "function") await combat.nextTurn();
    else if (direction < 0 && typeof combat.previousTurn === "function") await combat.previousTurn();
    else await this.updateTurnFallback(direction, combat);

    if (direction > 0 && isDueOneShotAdhoc(outgoingCombatant, outgoingRound)) {
      await this.deleteAdhocCombatant(outgoingCombatant, { confirm: false });
    }

    if (direction > 0) await this.skipInactiveAdhocTurns(combat);

    this.broadcastRefresh();
  }

  skipInactiveAdhocTurnSoon() {
    window.clearTimeout(this.adhocSkipTimer);
    this.adhocSkipTimer = window.setTimeout(() => this.skipInactiveAdhocTurns(), 40);
  }

  async skipInactiveAdhocTurns(combat = this.combat) {
    if (!game.user.isGM || !combat?.started || !this.isPrimaryActiveGM()) return;

    const turns = Array.from(combat.turns ?? []);
    const maxSkips = Math.max(turns.length, 1);
    let skipped = 0;

    while (skipped < maxSkips) {
      const combatant = combat.combatant;
      const adhoc = getAdhocData(combatant);
      const round = combat.round ?? 1;
      if (!adhoc?.oneShot) break;
      if (adhoc.round < round) {
        await this.deleteAdhocCombatant(combatant, { confirm: false });
        break;
      }
      if (adhoc.round === round) break;

      skipped += 1;
      if (typeof combat.nextTurn === "function") await combat.nextTurn();
      else await this.updateTurnFallback(1, combat);
    }

    if (skipped) this.broadcastRefresh();
  }

  async updateTurnFallback(direction, combat = this.combat) {
    const turns = Array.from(combat?.turns ?? []);
    if (!combat?.started || !turns.length) return;

    const currentTurn = Number.isInteger(combat.turn) ? combat.turn : 0;
    const nextTurn = modulo(currentTurn + direction, turns.length);
    await combat.update({ turn: nextTurn });
  }

  async requestEndTurn() {
    const combat = this.combat;
    const combatant = combat?.combatant;
    if (!combat?.started || !combatant || !this.userOwnsCombatant(combatant, game.user)) {
      this.shakeEndTurnButton();
      return;
    }

    if (game.user.isGM) {
      await this.changeTurn(1);
      return;
    }

    if (socketReady()) {
      emitSocket(FEATURE_ID, {
        type: "requestEndTurn",
        requestId: `${game.user.id}:${combat.id}:${combatant.id}:${Date.now()}`,
        combatId: combat.id,
        combatantId: combatant.id,
        userId: game.user.id
      });
    } else {
      this.shakeEndTurnButton();
    }
  }

  shakeEndTurnButton() {
    const button = this.root?.querySelector(".gluni-end-turn");
    if (!button) return;
    button.classList.remove("gluni-end-turn--denied");
    void button.offsetWidth;
    button.classList.add("gluni-end-turn--denied");
    window.setTimeout(() => button.classList.remove("gluni-end-turn--denied"), animMs(240));
  }

  async onSocketEndTurnRequest(data) {
    if (!game.user.isGM || !data?.combatId || !data?.combatantId || !data?.userId) return;

    const requestId = data.requestId || `${data.userId}:${data.combatId}:${data.combatantId}`;
    if (this.handledEndTurnRequests.has(requestId)) return;
    this.handledEndTurnRequests.add(requestId);
    window.setTimeout(() => this.handledEndTurnRequests.delete(requestId), 10000);

    const gmRank = this.getActiveGMRank();
    if (gmRank > 0) await wait(gmRank * 180);

    const combat = this.getCombatById(data.combatId);
    if (!combat?.started || combat.id !== data.combatId) return;
    if (combat.combatant?.id !== data.combatantId) return;

    const requestingUser = game.users?.get(data.userId);
    if (!requestingUser || !this.userOwnsCombatant(combat.combatant, requestingUser)) return;

    await this.changeTurn(1, combat);
  }

  getCombatById(combatId) {
    if (this.combat?.id === combatId) return this.combat;

    const direct = game.combats?.get?.(combatId);
    if (direct) return direct;

    const combats = game.combats?.contents ?? Array.from(game.combats ?? []);
    return Array.from(combats)
      .map(entry => Array.isArray(entry) ? entry[1] : entry)
      .find(combat => combat?.id === combatId) ?? null;
  }

  isPrimaryActiveGM() {
    if (!game.user.isGM) return false;

    const activeGMs = this.getActiveGMs();
    return (activeGMs[0]?.id ?? game.user.id) === game.user.id;
  }

  getActiveGMRank() {
    if (!game.user.isGM) return -1;
    const activeGMs = this.getActiveGMs();
    const rank = activeGMs.findIndex(user => user.id === game.user.id);
    return rank >= 0 ? rank : 0;
  }

  getActiveGMs() {
    const users = game.users?.contents ?? Array.from(game.users ?? []);
    return Array.from(users)
      .map(entry => Array.isArray(entry) ? entry[1] : entry)
      .filter(user => user?.active && user.isGM)
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  }

  userOwnsCombatant(combatant, user) {
    if (!combatant || !user) return false;
    if (user.isGM) return true;

    const actor = combatant.actor;
    if (typeof actor?.testUserPermission === "function" && actor.testUserPermission(user, "OWNER")) return true;

    const ownerLevel = globalThis.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.OWNER ?? 3;
    const ownership = actor?.ownership ?? {};
    if (Number(ownership[user.id] ?? ownership.default ?? 0) >= ownerLevel) return true;

    const players = Array.from(combatant.players ?? []);
    return players.some(player => player?.id === user.id);
  }

  async returnDelayedCombatantToTurn(combatant) {
    const combat = this.combat;
    const current = combat?.combatant;
    if (!combat?.started || !current || current.id === combatant.id) return;

    const turns = Array.from(combat.turns ?? []);
    const currentIndex = turns.findIndex(turn => turn.id === current.id);
    if (currentIndex < 0) return;

    const before = currentIndex > 0 ? turns[currentIndex - 1] : null;
    const targetInitiative = chooseInitiativeBetween({
      before: before?.initiative,
      after: current.initiative,
      existing: getUsedInitiatives(combat, combatant.id)
    });

    if (typeof combat.setInitiative === "function") {
      await combat.setInitiative(combatant.id, targetInitiative);
    } else {
      await combatant.update({ initiative: targetInitiative });
    }

    const returnedIndex = Array.from(combat.turns ?? []).findIndex(turn => turn.id === combatant.id);
    if (returnedIndex >= 0) await combat.update({ turn: returnedIndex });
  }

  async clearKnownPF2eDelayFlags(combatant) {
    if (game.system?.id !== "pf2e") return;

    await Promise.allSettled([
      combatant.unsetFlag("pf2e", "delayed"),
      combatant.unsetFlag("pf2e", "delay")
    ]);
  }

  async applyPF2eGuardBreakEffect(combatant) {
    if (game.system?.id !== "pf2e" || !game.user.isGM) return;
    const actor = combatant?.actor;
    if (!actor?.createEmbeddedDocuments) return;
    if (findPF2eGuardBreakEffects(actor).length) return;

    const effectData = {
      type: "effect",
      name: localize("GLUNI.PF2e.BreakEffect.Name"),
      img: `modules/${MODULE_ID}/assets/initiative/icons/guard-break.png`,
      system: {
        slug: PF2E_GUARD_BREAK_EFFECT_SLUG,
        description: { value: localize("GLUNI.PF2e.BreakEffect.Description") },
        tokenIcon: { show: true },
        duration: { value: -1, unit: "unlimited", expiry: null, sustained: false },
        rules: [
          { key: "FlatModifier", selector: "ac", type: "status", value: -PF2E_GUARD_BREAK_PENALTY },
          { key: "FlatModifier", selector: "saving-throw", type: "status", value: -PF2E_GUARD_BREAK_PENALTY },
          { key: "ActiveEffectLike", mode: "override", path: "system.attributes.resistances", value: [] }
        ]
      },
      flags: { [MODULE_ID]: { init: { guardBreak: true } } }
    };

    try {
      await actor.createEmbeddedDocuments("Item", [effectData]);
    } catch (error) {
      console.warn(`${MODULE_ID} | Failed to apply PF2e break effect`, error);
    }
  }

  async removePF2eGuardBreakEffect(combatant) {
    if (game.system?.id !== "pf2e" || !game.user.isGM) return;
    const actor = combatant?.actor;
    if (!actor?.deleteEmbeddedDocuments) return;

    const ids = findPF2eGuardBreakEffects(actor).map(effect => effect.id);
    if (!ids.length) return;

    try {
      await actor.deleteEmbeddedDocuments("Item", ids);
    } catch (error) {
      console.warn(`${MODULE_ID} | Failed to remove PF2e break effect`, error);
    }
  }

  async removeAllPF2eGuardBreakEffects(combat) {
    if (game.system?.id !== "pf2e" || !game.user.isGM || !combat) return;
    const combatants = Array.from(combat.combatants ?? []);
    await Promise.allSettled(combatants.map(combatant => this.removePF2eGuardBreakEffect(combatant)));
  }

  async applyGuardBreak(combatant, { syncGauge = true } = {}) {
    const combat = this.combat;
    if (!game.user.isGM || !combat?.started || !combatant || isAdhocCombatant(combatant)) return;

    const activeId = combat.combatant?.id ?? null;
    const wasActive = activeId === combatant.id;
    const edge = game.settings.get(MODULE_ID, SETTINGS.edge) || "right";

    const cardEl = this.root?.querySelector(`.gluni-card[data-combatant-id="${escapeCSSIdentifier(combatant.id)}"]`);
    if (cardEl) {
      this.createStatusFlashGhost(cardEl, localize("GLUNI.GuardBreak").toUpperCase(), "break", edge);
    }
    this.pendingSlideInIds.add(combatant.id);
    this.statusAnimationRecentlyQueued(combatant.id, "guardBreak");
    this.showBreakSplashFor(combat.id, combatant.id);
    // The broken card is moved before the active turn, so it falls outside the
    // forward-looking window on other clients and their local detection can't
    // see it. Broadcast the splash + entrance so every player gets the cue.
    this.broadcastBreakSplash(combat.id, combatant.id);
    this.broadcastStatusAnimation(combatant.id, "guardBreak");

    const payload = {
      round: combat.round ?? 1,
      anchorCombatantId: activeId,
      appliedTurn: Number.isInteger(combat.turn) ? combat.turn : null,
      appliedAt: Date.now()
    };

    await combatant.setFlag(MODULE_ID, FLAGS.guardBroken, payload);
    await combatant.unsetFlag(MODULE_ID, FLAGS.manualDelayed);
    if (syncGauge) await this.writeBreakGaugeValue(combatant, 0);   // manual break empties the gauge
    await this.clearKnownPF2eDelayFlags(combatant);
    await this.applyPF2eGuardBreakEffect(combatant);
    await this.moveGuardBrokenCombatantBeforeActive(combatant, activeId);
    this.queueGuardBreakImpact({ combatId: combat.id, combatantId: combatant.id });
    this.broadcastGuardBreakImpact(combatant.id);

    if (wasActive) await this.changeTurn(1);
    else this.broadcastRefresh();
  }

  async clearGuardBreak(combatant, { syncGauge = true } = {}) {
    if (!game.user.isGM || !combatant || !getGuardBreakState(combatant)) return;
    await combatant.unsetFlag(MODULE_ID, FLAGS.guardBroken);
    await this.removePF2eGuardBreakEffect(combatant);
    if (syncGauge) await this.writeBreakGaugeValue(combatant, null);   // clearing break refills the gauge
    this.broadcastRefresh();
  }

  // Writes a new gauge value in place without re-triggering the guard-break sync
  // (used by applyGuardBreak/clearGuardBreak to keep the gauge mirroring the
  // break state). Pass null to refill to max. Returns true when it changed.
  async writeBreakGaugeValue(combatant, value) {
    const state = getBreakGaugeState(combatant);
    if (!state) return false;
    const next = value === null ? state.max : clamp(Math.round(Number(value) || 0), 0, state.max);
    if (next === state.value) return false;
    await combatant.setFlag(MODULE_ID, FLAGS.breakGauge, { max: state.max, value: next, mode: state.mode });
    return true;
  }

  // Marks a combatant with a break gauge (or updates an existing one). Writing
  // the flag drives the guard-break state: a depleted gauge applies guard break
  // (and, on PF2e, the break effect), refilling above zero clears it.
  async setBreakGauge(combatant, { max, value, mode } = {}) {
    if (!game.user.isGM || !combatant || isAdhocCombatant(combatant)) return;

    const safeMax = Math.max(1, Math.round(Number(max) || 0));
    const safeValue = clamp(Math.round(Number(value) || 0), 0, safeMax);
    const safeMode = mode === BREAK_GAUGE_MODES.segmented ? BREAK_GAUGE_MODES.segmented : BREAK_GAUGE_MODES.smooth;

    await combatant.setFlag(MODULE_ID, FLAGS.breakGauge, { max: safeMax, value: safeValue, mode: safeMode });
    await this.syncBreakGuard(combatant, safeValue);
  }

  // Removes the gauge entirely. If the gauge was the reason for an active guard
  // break (value at zero), the guard break is cleared along with it.
  async clearBreakGauge(combatant) {
    if (!game.user.isGM || !combatant) return;
    const state = getBreakGaugeState(combatant);
    await combatant.unsetFlag(MODULE_ID, FLAGS.breakGauge);
    if (state && state.value <= 0 && getGuardBreakState(combatant)) {
      await this.clearGuardBreak(combatant, { syncGauge: false });
    } else {
      this.broadcastRefresh();
    }
  }

  // Keeps the guard-break state in lockstep with the gauge value. Both
  // applyGuardBreak and clearGuardBreak already broadcast a refresh; the
  // unchanged branch broadcasts so the new gauge value reaches every client.
  async syncBreakGuard(combatant, value) {
    const broken = Boolean(getGuardBreakState(combatant));
    if (value <= 0 && !broken) await this.applyGuardBreak(combatant, { syncGauge: false });
    else if (value > 0 && broken) await this.clearGuardBreak(combatant, { syncGauge: false });
    else this.broadcastRefresh();
  }

  // Relocates a guard-broken combatant so it forfeits the rest of the current
  // round: it is re-seeded just above the active turn, so the round moves past it.
  async moveGuardBrokenCombatantBeforeActive(combatant, activeId) {
    const combat = this.combat;
    const current = combat?.combatant;
    if (!combat?.started || !current || !combatant) return;

    const turns = Array.from(combat.turns ?? []);
    const currentIndex = turns.findIndex(turn => turn.id === current.id);
    if (currentIndex < 0) return;

    const before = currentIndex > 0 ? turns[currentIndex - 1] : null;
    const targetInitiative = chooseInitiativeBetween({
      before: before?.initiative,
      after: current.initiative,
      existing: getUsedInitiatives(combat, combatant.id)
    });

    await this.applyCombatantInitiative(combatant, targetInitiative);
    if (activeId) await this.restoreActiveTurn(activeId);
  }

  clearActiveGuardBreakSoon() {
    window.clearTimeout(this.guardBreakClearTimer);
    this.guardBreakClearTimer = window.setTimeout(() => this.clearActiveGuardBreak(), 50);
  }

  async clearActiveGuardBreak() {
    const combat = this.combat;
    const combatant = combat?.combatant;
    if (!game.user.isGM || !combat?.started || !combatant || !this.isPrimaryActiveGM()) return;

    const state = getGuardBreakState(combatant);
    if (!state) return;
    if (state.anchorCombatantId === combatant.id && state.round === (combat.round ?? 1)) return;

    // Route through clearGuardBreak so the gauge auto-replenishes in lockstep
    // with the break state (it unsets the flag, removes the PF2e effect,
    // refills the gauge to max, and broadcasts).
    await this.clearGuardBreak(combatant);
  }

  queueGuardBreakImpact(data) {
    if (!data?.combatantId) return;
    if (data.combatId && this.combat?.id !== data.combatId) return;
    this.pendingGuardBreakImpactId = data.combatantId;
    this.renderSoon();
  }

  playPendingGuardBreakImpact() {
    const combatantId = this.pendingGuardBreakImpactId;
    if (!combatantId || !this.root) return;
    this.pendingGuardBreakImpactId = null;

    window.requestAnimationFrame(() => {
      const card = this.root?.querySelector(`.gluni-card[data-combatant-id="${escapeCSSIdentifier(combatantId)}"]`);
      if (!card) return;
      card.classList.remove("gluni-card--guard-break-impact");
      void card.offsetWidth;
      card.classList.add("gluni-card--guard-break-impact");
      this.pulseTagEnter(card, ".gluni-guard-break-tag");
      window.setTimeout(() => card.classList.remove("gluni-card--guard-break-impact"), animMs(760));
    });
  }

  broadcastGuardBreakImpact(combatantId) {
    if (!socketReady() || !combatantId) return;
    emitSocket(FEATURE_ID, {
      type: "guardBreakImpact",
      combatId: this.combat?.id,
      combatantId
    });
  }

  showBreakSplash(name) {
    if (!this.enabled || !name) return;

    const splash = document.createElement("div");
    splash.className = "gluni-break-splash gluni-break-splash--cinematic";
    splash.innerHTML = `
      <div class="gluni-break-splash-burst" aria-hidden="true"></div>
      <div class="gluni-splash-band gluni-splash-band--break" aria-hidden="true"></div>
      <div class="gluni-break-splash-rule" aria-hidden="true"></div>
      <div class="gluni-break-splash-inner">
        <div class="gluni-break-deck" aria-hidden="true" data-code="R${formatRound(this.combat?.round || 0)}"></div>
        <div class="gluni-break-splash-label">
          <span class="tick" aria-hidden="true"></span>
          <span>${localize("GLUNI.Splash.Break").toUpperCase()}</span>
        </div>
        <div class="gluni-break-splash-text" aria-hidden="true">
          <svg class="d" viewBox="0 0 40 40" width="36" height="36" fill="currentColor">
            <path d="M19 1 1 19l14 14 4-8-8-7 7-1 5-12zm4 34 4-10-6-5 9-11 9 10-20 20Z"/>
          </svg>
        </div>
        <div class="gluni-break-splash-name"><span>${escapeHTML(name)}</span></div>
      </div>
    `;
    mountOnBody(splash);

    // WebGL glass-crack + shockwave layer. Decorative and additive over the CSS
    // deck. Uses the shared pre-compiled renderer, so no per-break shader compilation.
    let breakGL = null;
    const renderer = getBreakSplashRenderer();
    if (renderer?.play(splash, { lifeMs: motionDuration(this.getBreakGLLife(), splash) })) {
      breakGL = renderer;
    }

    this.playSplashMotion(splash, "break", () => breakGL?.stop(splash));
  }

  getBreakSplashHold() {
    return 1080;
  }

  getBreakSplashDuration() {
    return 1680;
  }

  // The WebGL fracture is the impact: it hits hard and fades out fast, well
  // before the deck/text leaves, so the screen never sits frozen on a static
  // crack. Kept shorter than the splash hold on purpose.
  getBreakGLLife() {
    return 1300;
  }

  // The payload names the combatant, never its name: each client resolves the
  // name through its own visibility, so a masked creature breaks as "Unknown"
  // and a hidden one plays no splash at all. A name in the payload reached every
  // player's console, masked or not.
  broadcastBreakSplash(combatId, combatantId) {
    if (!socketReady() || !combatantId) return;
    emitSocket(FEATURE_ID, { type: "breakSplash", combatId, combatantId });
  }

  showBreakSplashFor(combatId, combatantId) {
    const combat = this.getCombatById(combatId) ?? this.combat;
    const combatant = combat?.combatants?.get?.(combatantId);
    if (!combatant) return;
    const card = this.buildCombatantCard(combatant, {
      active: false, delayed: false, roundOffset: 0,
      displayRound: Number(combat.round) || 1, key: `splash:${combatantId}`
    });
    if (card?.name) this.showBreakSplash(card.name);
  }

  queueStatusAnimation(data) {
    if (!data?.combatantId || data.senderId === game.user.id) return;
    if (data.combatId && this.combat?.id !== data.combatId) return;

    const status = STATUS_ANIMATION[data.kind];
    if (!status) return;
    if (this.statusAnimationRecentlyQueued(data.combatantId, data.kind)) return;

    if (status.motion === "slide") {
      this.pendingSlideInIds.add(data.combatantId);
      this.pendingStatusFlashes.set(data.combatantId, data.kind);
    } else if (status.motion === "dying") {
      this.pendingDyingWipeIds.add(data.combatantId);
    }

    this.renderSoon();
  }

  broadcastStatusAnimation(combatantId, kind) {
    if (!socketReady() || !combatantId || !STATUS_ANIMATION[kind]) return;
    emitSocket(FEATURE_ID, {
      type: "statusAnimation",
      combatId: this.combat?.id,
      combatantId,
      kind,
      senderId: game.user.id
    });
  }

  statusAnimationRecentlyQueued(combatantId, kind) {
    const now = Date.now();
    for (const [key, timestamp] of this.recentStatusAnimations) {
      if (now - timestamp > 1500) this.recentStatusAnimations.delete(key);
    }

    const key = `${combatantId}:${kind}`;
    const lastQueuedAt = this.recentStatusAnimations.get(key) ?? 0;
    if (now - lastQueuedAt < 1200) return true;

    this.recentStatusAnimations.set(key, now);
    return false;
  }

  async setVisibility(combatant, mode) {
    if (mode === VISIBILITY.auto) await combatant.unsetFlag(MODULE_ID, FLAGS.visibility);
    else await combatant.setFlag(MODULE_ID, FLAGS.visibility, mode);
    this.broadcastRefresh();
  }

  onPointerDown(event) {
    const handle = event.target.closest(".gluni-drag-handle");
    if (handle && this.root.contains(handle)) {
      this.startTrackerDrag(event);
      return;
    }

    if (!game.user.isGM) return;
    if (event.button !== 0) return;
    if (event.target.closest("button, input, select, textarea, .gluni-card-controls")) return;

    const card = event.target.closest(".gluni-rail .gluni-card[data-combatant-id]");
    if (!card || !this.root.contains(card)) return;
    this.startCardDrag(event, card);
  }

  startTrackerDrag(event) {
    event.preventDefault();
    const rect = this.root.getBoundingClientRect();
    // Only the handle is kept on screen (dragPlacement), so its box is read once
    // here, relative to the rail; the rail itself may run off any edge.
    const grip = event.target.closest(".gluni-drag-handle")?.getBoundingClientRect();

    this.drag = {
      startX: event.clientX,
      startY: event.clientY,
      rootX: rect.left,
      rootY: rect.top,
      handle: grip ? { x: grip.left - rect.left, y: grip.top - rect.top, w: grip.width, h: grip.height } : null
    };

    this.root.classList.add("gluni-initiative--dragging");
    window.addEventListener("pointermove", this.onPointerMove);
    window.addEventListener("pointerup", this.onPointerUp, { once: true });
  }

  startCardDrag(event, card) {
    const combatant = this.combat?.combatants?.get(card.dataset.combatantId);
    if (!combatant) return;

    const railCards = Array.from(this.root?.querySelectorAll(".gluni-rail .gluni-card[data-combatant-id]") ?? []);
    const originalIndex = railCards.indexOf(card);

    event.preventDefault();
    this.closeInitiativeContextMenu();
    card.setPointerCapture?.(event.pointerId);

    // Snapshot the untransformed geometry of every rail card so that drop-target
    // and gap calculations stay stable while the other cards shift to open space.
    const layout = railCards.map(el => {
      const rect = el.getBoundingClientRect();
      return { id: el.dataset.combatantId, el, mid: rect.top + rect.height / 2 };
    });
    // The pointer moves in screen px, but the card's offset and the gap are
    // written inside the scaled shell, where one px draws as `scale` px.
    const scale = drawnScale(card);

    this.cardDrag = {
      combatantId: combatant.id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastClientY: event.clientY,
      moved: false,
      originalBeforeId: railCards[originalIndex - 1]?.dataset.combatantId ?? null,
      originalAfterId: railCards[originalIndex + 1]?.dataset.combatantId ?? null,
      layout,
      scale,
      slotHeight: cardSlot(card),
      card
    };

    this.root.classList.add("gluni-initiative--card-dragging");
    card.classList.add("gluni-card--dragging");
    window.addEventListener("pointermove", this.onCardPointerMove);
    window.addEventListener("pointerup", this.onCardPointerUp, { once: true });
    window.addEventListener("pointercancel", this.onCardPointerCancel, { once: true });
  }

  onPointerMove = event => {
    if (!this.drag) return;

    const { x, y } = dragPlacement(
      this.drag.rootX + event.clientX - this.drag.startX,
      this.drag.rootY + event.clientY - this.drag.startY,
      this.drag.handle,
      { w: window.innerWidth, h: window.innerHeight }
    );

    this.root.style.left = `${Math.round(x)}px`;
    this.root.style.top = `${Math.round(y)}px`;
    this.root.style.right = "auto";
  };

  onPointerUp = async () => {
    if (!this.drag) return;

    window.removeEventListener("pointermove", this.onPointerMove);
    this.root.classList.remove("gluni-initiative--dragging");
    this.drag = null;
    // A move changes which side has room for the delayed column; the markup does
    // not change, so nothing else would place it again.
    this.applyFloatingControls(this.measureFloatingControls({ dragged: true }));

    const rect = this.root.getBoundingClientRect();
    await game.settings.set(MODULE_ID, SETTINGS.position, {
      x: Math.round(rect.left),
      y: Math.round(rect.top)
    });
  };

  onCardPointerMove = event => {
    if (!this.cardDrag) return;

    this.cardDrag.lastClientY = event.clientY;
    const distance = Math.hypot(event.clientX - this.cardDrag.startX, event.clientY - this.cardDrag.startY);
    if (distance > 4) this.cardDrag.moved = true;
    if (!this.cardDrag.moved) return;

    this.cardDrag.card.style.setProperty("--gluni-card-drag-y", `${cardDragOffset(event.clientY - this.cardDrag.startY, this.cardDrag.scale)}px`);
    this.updateCardReorder(event.clientY);
  };

  onCardPointerUp = async event => {
    const drag = this.cardDrag;
    if (!drag) return;

    const target = drag.moved ? this.getCardDropTarget(event.clientY) : null;
    this.finishCardDrag();

    if (!target) return;
    if (target.beforeId === drag.originalBeforeId && target.afterId === drag.originalAfterId) return;

    const combatant = this.combat?.combatants?.get(drag.combatantId);
    if (!combatant) return;

    await this.moveCombatantBetween(combatant, target.beforeId, target.afterId);
  };

  onCardPointerCancel = () => {
    this.finishCardDrag();
  };

  finishCardDrag() {
    if (!this.cardDrag) return;

    window.removeEventListener("pointermove", this.onCardPointerMove);
    this.clearCardDropMarkers();
    for (const entry of this.cardDrag.layout ?? []) {
      entry.el?.style.removeProperty("--gluni-reorder-shift-y");
    }
    this.cardDrag.card.classList.remove("gluni-card--dragging");
    this.cardDrag.card.style.removeProperty("--gluni-card-drag-y");
    this.root.classList.remove("gluni-initiative--card-dragging");
    this.cardDrag = null;
  }

  // A background combat/actor update can rebuild the rail mid-drag, detaching the
  // dragged element and the cached layout. Re-bind to the fresh DOM (or cancel if
  // the dragged combatant is gone) so drop targeting reflects what the user sees.
  reacquireCardDragAfterRender() {
    const drag = this.cardDrag;
    if (!drag) return;

    const railCards = Array.from(this.root?.querySelectorAll(".gluni-rail .gluni-card[data-combatant-id]") ?? []);
    const newCard = railCards.find(el => el.dataset.combatantId === drag.combatantId) ?? null;
    if (!newCard) {
      this.finishCardDrag();
      return;
    }

    drag.card = newCard;
    drag.scale = drawnScale(newCard);
    drag.slotHeight = cardSlot(newCard);
    drag.layout = railCards.map(el => {
      const rect = el.getBoundingClientRect();
      return { id: el.dataset.combatantId, el, mid: rect.top + rect.height / 2 };
    });

    this.root.classList.add("gluni-initiative--card-dragging");
    newCard.classList.add("gluni-card--dragging");
    newCard.setPointerCapture?.(drag.pointerId);

    if (drag.moved) {
      newCard.style.setProperty("--gluni-card-drag-y", `${cardDragOffset(drag.lastClientY - drag.startY, drag.scale)}px`);
      this.updateCardReorder(drag.lastClientY);
    }
  }

  // Shift the surrounding cards to open a gap where the dragged card will land,
  // and draw the drop line at that boundary.
  updateCardReorder(clientY) {
    this.clearCardDropMarkers();

    const target = this.getCardDropTarget(clientY);
    if (!target) return;

    const fromIndex = target.fromIndex;
    const insertIndex = target.insertIndex;
    const slot = this.cardDrag?.slotHeight ?? 0;

    this.cardDrag?.layout.forEach((entry, i) => {
      if (i === fromIndex) return;
      const othersIndex = i < fromIndex ? i : i - 1;
      let delta = 0;
      if (i > fromIndex) delta -= slot;            // close the vacated slot
      if (othersIndex >= insertIndex) delta += slot; // open the landing gap
      entry.el?.style.setProperty("--gluni-reorder-shift-y", delta ? `${delta}px` : "0px");
    });

    if (target.marker) {
      target.marker.classList.add(target.position === "before" ? "gluni-card--drop-before" : "gluni-card--drop-after");
    }
  }

  clearCardDropMarkers() {
    for (const card of this.root?.querySelectorAll(".gluni-card--drop-before, .gluni-card--drop-after") ?? []) {
      card.classList.remove("gluni-card--drop-before", "gluni-card--drop-after");
    }
  }

  getCardDropTarget(clientY) {
    const drag = this.cardDrag;
    const layout = drag?.layout;
    if (!layout?.length) return null;

    const fromIndex = layout.findIndex(entry => entry.id === drag.combatantId);
    const others = layout.filter((_, i) => i !== fromIndex);
    if (!others.length) return null;

    let insertIndex = others.findIndex(entry => clientY < entry.mid);
    if (insertIndex < 0) insertIndex = others.length;

    const beforeEntry = others[insertIndex - 1] ?? null;
    const afterEntry = others[insertIndex] ?? null;
    const marker = afterEntry?.el ?? beforeEntry?.el ?? null;
    const position = afterEntry ? "before" : "after";

    return {
      beforeId: beforeEntry?.id ?? null,
      afterId: afterEntry?.id ?? null,
      fromIndex,
      insertIndex,
      marker,
      position
    };
  }

  async moveCombatantBetween(combatant, beforeId, afterId) {
    const combat = this.combat;
    if (!combat?.started || !combatant) return;

    const before = beforeId ? combat.combatants?.get(beforeId) : null;
    const after = afterId ? combat.combatants?.get(afterId) : null;
    if (!before && !after) return;

    const activeId = combat.combatant?.id ?? null;
    const initiative = chooseInitiativeBetween({
      before: before?.initiative,
      after: after?.initiative,
      existing: getUsedInitiatives(combat, combatant.id)
    });

    await this.applyCombatantInitiative(combatant, initiative);
    await this.restoreActiveTurn(activeId);
    this.broadcastRefresh();
  }

  async restoreActiveTurn(activeId) {
    if (!activeId) return;
    const activeIndex = Array.from(this.combat?.turns ?? []).findIndex(turn => turn.id === activeId);
    if (activeIndex >= 0 && this.combat?.turn !== activeIndex) await this.combat.update({ turn: activeIndex });
  }

  openInitiativeContextMenu(combatant, event) {
    this.closeInitiativeContextMenu();

    const currentInitiative = Number(combatant.initiative);
    const menu = document.createElement("form");
    menu.className = "gluni-context-menu";
    menu.innerHTML = `
      <label class="gluni-context-field">
        <span>${localize("GLUNI.Controls.AdjustInitiative")}</span>
        <input type="number" name="initiative" step="0.1" value="${escapeAttr(Number.isFinite(currentInitiative) ? formatInitiative(currentInitiative) : "")}" autofocus>
      </label>
      <div class="gluni-context-actions">
        <button type="button" data-context-action="decrease" title="${localize("GLUNI.Controls.DecreaseInitiative")}" aria-label="${localize("GLUNI.Controls.DecreaseInitiative")}">
          <i class="fa-solid fa-minus" aria-hidden="true"></i>
        </button>
        <button type="submit" data-context-action="apply">${localize("GLUNI.Controls.Apply").toUpperCase()}</button>
        <button type="button" data-context-action="increase" title="${localize("GLUNI.Controls.IncreaseInitiative")}" aria-label="${localize("GLUNI.Controls.IncreaseInitiative")}">
          <i class="fa-solid fa-plus" aria-hidden="true"></i>
        </button>
      </div>
      <button type="button" class="gluni-context-gauge${getBreakGaugeState(combatant) ? " gluni-context-gauge--active" : ""}" data-context-action="break-gauge">
        <i class="fa-solid fa-gauge-high" aria-hidden="true"></i>
        <span>${escapeHTML(localize("GLUNI.BreakGauge.Title").toUpperCase())}</span>
      </button>
      ${this.renderConditionContextSection(combatant)}
    `;

    mountOnBody(menu);
    const menuRect = menu.getBoundingClientRect();
    const left = clamp(event.clientX, 6, window.innerWidth - menuRect.width - 6);
    const top = clamp(event.clientY, 6, window.innerHeight - menuRect.height - 6);
    // the menu is zoomed by the Interface Scale: its insets are its own pixels
    const z = cssZoom(menu);
    menu.style.left = `${Math.round(left / z)}px`;
    menu.style.top = `${Math.round(top / z)}px`;

    const input = menu.querySelector("input[name='initiative']");
    const applyValue = async value => {
      const activeId = this.combat?.combatant?.id ?? null;
      const initiative = makeUniqueInitiative(value, getUsedInitiatives(this.combat, combatant.id));
      await this.applyCombatantInitiative(combatant, initiative);
      await this.restoreActiveTurn(activeId);
      this.closeInitiativeContextMenu();
      this.broadcastRefresh();
    };

    menu.addEventListener("submit", async submitEvent => {
      submitEvent.preventDefault();
      const value = Number(input?.value);
      if (Number.isFinite(value)) await applyValue(value);
    });

    menu.addEventListener("click", async clickEvent => {
      const conditionButton = clickEvent.target.closest("[data-context-action='toggle-condition']");
      if (conditionButton) {
        clickEvent.preventDefault();
        await this.toggleHiddenCondition(combatant, conditionButton.dataset.key);
        const reopen = menu.getBoundingClientRect();
        this.closeInitiativeContextMenu();
        this.openInitiativeContextMenu(combatant, { clientX: reopen.left, clientY: reopen.top, preventDefault() {}, stopPropagation() {} });
        return;
      }
      const action = clickEvent.target.closest("[data-context-action]")?.dataset.contextAction;
      if (action === "break-gauge") {
        clickEvent.preventDefault();
        const anchor = menu.getBoundingClientRect();
        this.closeInitiativeContextMenu();
        openBreakGaugeEditor(combatant, anchor);
        return;
      }
      if (action !== "increase" && action !== "decrease") return;
      clickEvent.preventDefault();
      const base = Number(input?.value);
      const next = (Number.isFinite(base) ? base : currentInitiative || 0) + (action === "increase" ? 1 : -1);
      await applyValue(next);
    });

    const closeOnOutside = closeEvent => {
      if (menu.contains(closeEvent.target)) return;
      this.closeInitiativeContextMenu();
    };
    // Escape closes it, as it does the gauge editor this menu opens.
    menu.addEventListener("keydown", keyEvent => {
      if (keyEvent.key !== "Escape") return;
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      this.closeInitiativeContextMenu();
    });
    window.setTimeout(() => {
      if (this.contextMenu?.element !== menu) return;
      document.addEventListener("pointerdown", closeOnOutside);
      document.addEventListener("contextmenu", closeOnOutside);
    }, 0);

    this.contextMenu = { element: menu, closeOnOutside };
    input?.focus();
    input?.select();
  }

  closeInitiativeContextMenu() {
    if (this.contextMenu?.closeOnOutside) {
      document.removeEventListener("pointerdown", this.contextMenu.closeOnOutside);
      document.removeEventListener("contextmenu", this.contextMenu.closeOnOutside);
    }
    this.contextMenu?.element?.remove();
    this.contextMenu = null;
  }

  // Per-card condition visibility toggles. Lists every primary temporary
  // condition (PF2e condition items or D&D 5e statuses) so the GM can suppress
  // one on the tracker without touching the actual condition on the actor/token.
  renderConditionContextSection(combatant) {
    const items = getPrimaryConditionTags(combatant);
    if (!items.length) return "";

    const hidden = getHiddenConditionKeys(combatant);
    const rows = items.map(item => {
      const isHidden = hidden.has(item.key);
      const title = localize(isHidden ? "GLUNI.Conditions.Show" : "GLUNI.Conditions.Hide");
      return `
        <button type="button" class="gluni-context-condition${isHidden ? " gluni-context-condition--hidden" : ""}" data-context-action="toggle-condition" data-key="${escapeAttr(item.key)}" title="${escapeAttr(title)}" aria-label="${escapeAttr(title)}">
          <i class="fa-solid ${isHidden ? "fa-eye-slash" : "fa-eye"}" aria-hidden="true"></i>
          <span>${escapeHTML(item.text)}</span>
        </button>
      `;
    }).join("");

    return `
      <div class="gluni-context-conditions">
        <span class="gluni-context-conditions-label">${escapeHTML(localize("GLUNI.Conditions.Title").toUpperCase())}</span>
        ${rows}
      </div>
    `;
  }

  async toggleHiddenCondition(combatant, key) {
    if (!game.user.isGM || !combatant || !key) return;
    const hidden = getHiddenConditionKeys(combatant);
    if (hidden.has(key)) hidden.delete(key);
    else hidden.add(key);
    await combatant.setFlag(MODULE_ID, FLAGS.hiddenConditions, Array.from(hidden));
    this.broadcastRefresh();
  }

  // Where a rail nobody has dragged sits. Two things share its default corners
  // and are measured rather than assumed: Foundry's scene controls on the left
  // edge (the eye strips ran under them), and the Resource Trackers dock, which
  // by default hangs in the top right corner over the round block. The rail
  // steps inside the first and drops under the second. Cached, because reading
  // it is a layout: refit() drops the cache when the window or the dock changes.
  measurePlacement(edge) {
    if (this._placement?.edge === edge) return this._placement;
    let inset = STRIP_BLEED;
    const viewportW = window.innerWidth || document.documentElement.clientWidth || 0;
    const viewportH = window.innerHeight || document.documentElement.clientHeight || 0;
    // Leave room for a long order at the minimum readable scale on short displays.
    let top = clamp(Math.round((viewportH - 530) / 3), 40, RAIL_TOP);
    // The shell is drawn at the rail's interface scale from its outer top
    // corner, so on screen its column, its header band and the controls'
    // overhang are all that many times their layout size. The fit is left out:
    // it is measured after placement, from the room this leaves.
    const ui = railUiScale(this.root);
    const width = (this.root?.offsetWidth || CARD_BOX.active.w) * ui;
    const reach = HEADER_REACH * ui;
    const band = HEADER_BAND * ui;
    if (edge === "left") {
      const controls = document.getElementById("scene-controls")?.getBoundingClientRect();
      if (controls?.width && controls.left < inset + width) inset = Math.max(inset, Math.round(controls.right) + STRIP_BLEED);
    }
    const dockNode = document.getElementById(TRACKERS_DOCK_ID);
    this.watchDock(dockNode);
    const dock = dockNode?.getBoundingClientRect();
    if (dock?.height && viewportW) {
      // The rail's column, with the header controls' overhang on the inner side.
      const left = edge === "left" ? 0 : viewportW - inset - width - reach;
      const right = edge === "left" ? inset + width + reach : viewportW;
      const beside = dock.right > left && dock.left < right;
      const across = dock.bottom > top - PLACE_GAP && dock.top < top + band;
      // A dock so tall the rail would start below the middle keeps the overlap:
      // a rail with no room is worse than a covered round block.
      if (beside && across) top = Math.max(top, Math.min(Math.round(dock.bottom) + PLACE_GAP, Math.round(viewportH * PLACE_TOP_MAX)));
    }
    this._placement = { edge, top, inset, reach: width + reach + PLACE_GAP };
    return this._placement;
  }

  // The dock grows with its trackers and is dragged by its head; both move the
  // room the rail has. Observed once per dock element.
  watchDock(node) {
    if (node === (this._dock ?? null)) return;
    this._dockResize?.disconnect();
    this._dockMoves?.disconnect();
    this._dockResize = this._dockMoves = null;
    this._dock = node ?? null;
    if (!node || typeof ResizeObserver !== "function") return;
    this._dockResize = new ResizeObserver(() => this.refitSoon());
    this._dockResize.observe(node);
    this._dockMoves = new MutationObserver(() => this.refitSoon());
    this._dockMoves.observe(node, { attributes: true, attributeFilter: ["style"] });
  }

  // The window changed size, or the dock moved or grew: the rail is placed and
  // fitted again from the markup it already has. One pass a frame.
  refitSoon() {
    if (this._refitFrame) return;
    this._refitFrame = requestAnimationFrame(() => {
      this._refitFrame = null;
      this.refit();
    });
  }

  refit() {
    this._placement = null;
    if (!this.root || !this.lastMarkup) return;
    this.applyPosition(game.settings.get(MODULE_ID, SETTINGS.edge) || "right");
    this.applyFloatingControls(this.measureFloatingControls());
  }

  applyPosition(edge) {
    const position = game.settings.get(MODULE_ID, SETTINGS.position) ?? {};
    const hasCustomX = Number.isFinite(position.x);
    const place = this.measurePlacement(edge);
    // A drag saves both axes; the setting's default carries a top and no x. So a
    // rail with no x has never been dragged, and takes the measured top.
    const y = hasCustomX && Number.isFinite(position.y) ? position.y : place.top;
    const next = {
      top: `${y}px`,
      left: hasCustomX || edge === "left" ? `${hasCustomX ? position.x : place.inset}px` : "",
      right: hasCustomX || edge === "left" ? "auto" : `${place.inset}px`
    };

    if (
      this.lastPositionStyle?.top === next.top &&
      this.lastPositionStyle?.left === next.left &&
      this.lastPositionStyle?.right === next.right
    ) return;

    this.root.style.top = next.top;
    this.root.style.left = next.left;
    this.root.style.right = next.right;
    this.lastPositionStyle = next;
  }

  applyUIScale() {
    // Interface scale is now a suite-wide per-client preference (core.uiScale →
    // `--gl-ui-scale`). The overlay reads that global var directly in its CSS
    // transform, so there is nothing to push per-render here.
  }

  showRoundSplash(round, combatId = this.combat?.id) {
    if (!this.enabled || !round) return;
    // Keyed by encounter: the GM's combatRound hook and every client's
    // updateCombat both ask for the same round, and must play it once.
    const key = `${combatId ?? ""}:${round}`;
    if (this.lastSplashKey === key) return;
    this.lastSplashKey = key;

    const formatted = formatRound(round);
    const digitSpans = Array.from(formatted).map(digit => `<span class="d">${digit}</span>`).join("");
    const subString = formatLocalized("GLUNI.Splash.Cycle", { round: formatted });

    const splash = document.createElement("div");
    splash.className = "gluni-round-splash gluni-round-splash--cinematic";
    splash.innerHTML = `
      <div class="gluni-splash-band gluni-splash-band--round" aria-hidden="true"></div>
      <div class="gluni-round-rule" aria-hidden="true"></div>
      <div class="gluni-round-splash-inner">
        <div class="gluni-round-deck" aria-hidden="true" data-code="R${formatted}"></div>
        <div class="gluni-round-label">
          <span class="tick" aria-hidden="true"></span>
          <span>${localize("GLUNI.Round").toUpperCase()}</span>
        </div>
        <div class="gluni-round-num">${digitSpans}</div>
        <div class="gluni-round-sub"><span>${escapeHTML(subString)}</span></div>
      </div>
    `;
    mountOnBody(splash);

    this.playSplashMotion(splash, "round");
  }

  getRoundSplashHold() {
    return 940;
  }

  getRoundSplashDuration() {
    return 1500;
  }

  broadcastRefresh() {
    this.renderSoon();
    if (socketReady()) emitSocket(FEATURE_ID, { type: "refresh" });
  }

  playStatusFlash(card, text, colorClass) {
    return new Promise(resolve => {
      const flash = document.createElement("div");
      flash.className = `gluni-status-flash gluni-status-flash--${colorClass}`;
      flash.innerHTML = `<span>${escapeHTML(text)}</span>`;
      card.appendChild(flash);
      window.requestAnimationFrame(() => flash.classList.add("gluni-status-flash--go"));
      window.setTimeout(() => {
        flash.remove();
        resolve();
      }, 560);
    });
  }

  playInlineStatusFlash(card, text, colorClass) {
    const flash = document.createElement("div");
    // Long condition names (e.g. "PERSISTENT FIRE DAMAGE") overflow the card at
    // the default flash size; shrink them so they still read in one pass.
    const lengthClass = text.length > 22 ? " gluni-status-flash--xlong" : text.length > 13 ? " gluni-status-flash--long" : "";
    flash.className = `gluni-status-flash gluni-status-flash--${colorClass}${lengthClass}`;
    flash.innerHTML = `<span>${escapeHTML(text)}</span>`;
    // Mount on the clipped surface (not the outer card) so clip-path: inherit
    // keeps the flash within the card silhouette.
    (card.querySelector(".gluni-card-surface") ?? card).appendChild(flash);
    window.requestAnimationFrame(() => flash.classList.add("gluni-status-flash--go"));
    window.setTimeout(() => flash.remove(), animMs(620));
  }

  // One-shot "stamp" entrance for a status tag chip when its status is first applied.
  pulseTagEnter(card, selector) {
    const tag = card?.querySelector?.(selector);
    if (!tag) return;
    tag.classList.remove("gluni-tag--enter");
    void tag.offsetWidth;
    tag.classList.add("gluni-tag--enter");
    window.setTimeout(() => tag.classList.remove("gluni-tag--enter"), animMs(480));
  }

  createStatusSlideGhost(card, edge) {
    const rect = card.getBoundingClientRect();
    const ghost = card.cloneNode(true);
    ghost.querySelector(".gluni-card-controls")?.remove();
    ghost.querySelector(".gluni-card-sheen")?.remove();
    ghost.querySelector(".gluni-status-flash")?.remove();
    ghost.classList.add("gluni-status-slide-ghost");
    ghost.style.position = "fixed";
    placeScaledGhost(ghost, rect, drawnScale(card, rect));
    mountOnBody(ghost);
    window.requestAnimationFrame(() => {
      ghost.classList.add(edge === "left" ? "gluni-status-slide-ghost--go-left" : "gluni-status-slide-ghost--go-right");
    });
    window.setTimeout(() => ghost.remove(), animMs(320));
  }

  createStatusFlashGhost(card, text, colorClass, edge) {
    const rect = card.getBoundingClientRect();
    const ghost = card.cloneNode(true);
    ghost.querySelector(".gluni-card-controls")?.remove();
    ghost.querySelector(".gluni-card-sheen")?.remove();
    ghost.querySelector(".gluni-status-flash")?.remove();
    ghost.classList.add("gluni-status-slide-ghost", "gluni-status-slide-ghost--cinematic");
    ghost.style.position = "fixed";
    placeScaledGhost(ghost, rect, drawnScale(card, rect));
    const flash = document.createElement("div");
    flash.className = `gluni-status-flash gluni-status-flash--${colorClass}`;
    flash.innerHTML = `<span>${escapeHTML(text)}</span>`;
    ghost.appendChild(flash);
    mountOnBody(ghost);
    window.requestAnimationFrame(() => flash.classList.add("gluni-status-flash--go"));
    const flashDuration = animMs(680);
    const slideDuration = animMs(420);
    window.setTimeout(() => {
      flash.remove();
      ghost.classList.add(edge === "left" ? "gluni-status-slide-ghost--go-left" : "gluni-status-slide-ghost--go-right");
      window.setTimeout(() => ghost.remove(), slideDuration);
    }, flashDuration);
  }

  playPendingSlideIns() {
    if (!this.pendingSlideInIds.size || !this.root) return;
    // Iterate a snapshot so we can drop entries that played while leaving the
    // rest pending. A transition detected while the card was outside this
    // client's window (full-roster detection) keeps its cue until the card
    // actually renders, so the entrance still plays when it scrolls into view.
    for (const id of [...this.pendingSlideInIds]) {
      const card = this.root.querySelector(`.gluni-card[data-combatant-id="${escapeCSSIdentifier(id)}"]`);
      if (!card) continue;
      const statusKind = this.pendingStatusFlashes.get(id);
      // A cue queued while the card was off-window may have gone stale by the
      // time the card scrolls in (status reverted). Re-check the live flag —
      // delay/guard-break are flag-based and replicate to every client — and
      // drop the cue rather than flash a status the combatant no longer has.
      // (A GM-local slide-in without a tracked kind always plays.)
      const combatant = statusKind ? this.combat?.combatants?.get?.(id) : null;
      const stale = (statusKind === "delay" && !(combatant && this.isDelayed(combatant)))
        || (statusKind === "guardBreak" && !(combatant && getGuardBreakState(combatant)));
      if (stale) {
        this.pendingStatusFlashes.delete(id);
        this.pendingSlideInIds.delete(id);
        continue;
      }
      const status = STATUS_ANIMATION[statusKind];
      if (status) this.playInlineStatusFlash(card, localize(status.label).toUpperCase(), status.colorClass);
      if (statusKind === "delay") {
        this.pulseTagEnter(card, ".gluni-delayed-tag");
        // Mirror the dying/break entrance richness: wipe the time-shift field in
        // and settle the card with a blue energy pulse rather than a bare slide.
        card.classList.add("gluni-card--delay-entering");
        window.setTimeout(() => card.classList.remove("gluni-card--delay-entering"), animMs(700));
      }
      this.pendingStatusFlashes.delete(id);
      this.pendingSlideInIds.delete(id);
      card.classList.add("gluni-card--slide-in");
      window.setTimeout(() => card.classList.remove("gluni-card--slide-in"), animMs(400));
    }
  }

  playPendingDyingWipes() {
    if (!this.pendingDyingWipeIds.size || !this.root) return;
    for (const id of this.pendingDyingWipeIds) {
      const card = this.root.querySelector(`.gluni-card[data-combatant-id="${escapeCSSIdentifier(id)}"]`);
      if (!card || !card.classList.contains("gluni-card--dying")) continue;
      card.classList.add("gluni-card--dying-entering");
      const flashLabel = card.classList.contains("gluni-card--deathsaves")
        ? localize("GLUNI.DeathSaves.Label")
        : localize("GLUNI.Dying.Label");
      this.playInlineStatusFlash(card, flashLabel.toUpperCase(), "dying");
      this.pulseTagEnter(card, ".gluni-dying-tag");
      window.setTimeout(() => card.classList.remove("gluni-card--dying-entering"), animMs(640));
    }
    this.pendingDyingWipeIds.clear();
  }

  // One-shot horizontal announce for each newly applied primary condition,
  // mirroring the break/dying/delay flash. Multiple conditions applied in the
  // same tick are staggered so each reads. The card node is re-queried inside
  // the timeout because an intervening render() replaces the overlay markup.
  playPendingConditionFlashes() {
    if (!this.pendingConditionFlashes.size || !this.root) return;
    for (const [id, texts] of this.pendingConditionFlashes) {
      const selector = `.gluni-card[data-combatant-id="${escapeCSSIdentifier(id)}"]`;
      const card = this.root.querySelector(selector);
      if (!card) continue;
      card.classList.add("gluni-card--condition-entering");
      window.setTimeout(() => this.root?.querySelector(selector)?.classList.remove("gluni-card--condition-entering"), animMs(620));
      texts.forEach((text, index) => {
        window.setTimeout(() => {
          const live = this.root?.querySelector(selector);
          if (live) this.playInlineStatusFlash(live, text, "condition");
        }, index * 240);
      });
    }
    this.pendingConditionFlashes.clear();
  }

  // Status sets are computed from the FULL combatant list (respecting this
  // client's visibility), never the windowed view. A combatant that scrolls
  // out of the visible window and back in must not read as a fresh status
  // transition (which previously replayed the break splash on every turn).
  collectStatusSets() {
    const dying = new Set();
    const delayed = new Set();
    const broken = new Set();
    // id -> Map(conditionKey -> displayText). Tracked raw (ignoring override)
    // so override clearing never replays an announce; `conditionOverridden`
    // gates whether a transition is allowed to flash.
    const conditions = new Map();
    const conditionOverridden = new Set();
    // id -> Set(hidden slug). Transition tracking ignores the GM hide toggle so
    // hiding/unhiding never fakes a "new condition"; these let the announce loop
    // skip flashing a condition that is currently hidden.
    const conditionHidden = new Map();
    const combat = this.combat;
    if (!combat) return { dying, delayed, broken, conditions, conditionOverridden, conditionHidden };

    const showDefeated = Boolean(game.settings.get(MODULE_ID, SETTINGS.showDefeated));
    const combatants = combat.combatants?.contents ?? Array.from(combat.combatants ?? []);
    for (const entry of combatants) {
      const combatant = Array.isArray(entry) ? entry[1] : entry;
      if (!combatant || isAdhocCombatant(combatant)) continue;

      const visibility = this.resolveVisibility(combatant);
      // Hidden/mystery combatants must never leak a status through detection.
      if (!game.user.isGM && visibility.playerMode === VISIBILITY.hidden) continue;
      if (!game.user.isGM && visibility.playerMode === VISIBILITY.mystery) continue;

      const skipped = Boolean(combatant.defeated && !showDefeated);
      if (skipped) continue;

      const isBroken = Boolean(getGuardBreakState(combatant));
      const isDelayedNow = this.isDelayed(combatant);
      const isDying = Boolean(getDyingState(combatant));
      if (isBroken) broken.add(combatant.id);
      if (isDelayedNow) delayed.add(combatant.id);
      if (isDying) dying.add(combatant.id);

      // Track the FULL primary set (ignoring the GM per-card hide toggle) so a
      // long-standing condition that gets hidden then shown is not mistaken for
      // a freshly applied one. Hidden slugs are remembered separately so the
      // announce loop can skip flashing them while still recording them.
      const primary = getPrimaryConditionTags(combatant);
      if (primary.length) {
        const keyTexts = new Map();
        for (const tag of primary) keyTexts.set(tag.key, tag.text);
        conditions.set(combatant.id, keyTexts);
        const hidden = getHiddenConditionKeys(combatant);
        if (hidden.size) conditionHidden.set(combatant.id, hidden);
        if (isBroken || isDelayedNow || isDying) conditionOverridden.add(combatant.id);
      }
    }
    return { dying, delayed, broken, conditions, conditionOverridden, conditionHidden };
  }

  detectStatusTransitions() {
    const hadSnapshot = this.statusSnapshotInitialized;
    const isPrimaryGM = game.user.isGM && this.isPrimaryActiveGM();
    const {
      dying: currentDying,
      delayed: currentDelayed,
      broken: currentBroken,
      conditions: currentConditions,
      conditionOverridden,
      conditionHidden
    } = this.collectStatusSets();

    for (const id of currentDying) {
      if (this.lastDyingIds.has(id)) continue;

      const queuedLocally = !this.statusAnimationRecentlyQueued(id, "dying");
      if (queuedLocally) this.pendingDyingWipeIds.add(id);
      if (queuedLocally && hadSnapshot && isPrimaryGM) {
        this.broadcastStatusAnimation(id, "dying");
      }
    }
    const edge = game.settings.get(MODULE_ID, SETTINGS.edge) || "right";
    for (const id of currentDelayed) {
      if (this.lastDelayedIds.has(id)) continue;
      if (this.statusAnimationRecentlyQueued(id, "delay")) continue;
      const cardEl = this.root?.querySelector(`.gluni-card[data-combatant-id="${escapeCSSIdentifier(id)}"]`);
      if (cardEl && !cardEl.classList.contains("gluni-card--active")) {
        this.createStatusFlashGhost(cardEl, localize("GLUNI.Delayed").toUpperCase(), "delay", edge);
      }
      this.pendingSlideInIds.add(id);
      // Drive the on-card swipe directly so the entrance plays even when the
      // card was off-screen before (no ghost), e.g. on player clients.
      this.pendingStatusFlashes.set(id, "delay");
      if (hadSnapshot && isPrimaryGM) this.broadcastStatusAnimation(id, "delay");
    }
    for (const id of currentBroken) {
      if (this.lastBrokenIds.has(id)) continue;
      if (this.statusAnimationRecentlyQueued(id, "guardBreak")) continue;
      const cardEl = this.root?.querySelector(`.gluni-card[data-combatant-id="${escapeCSSIdentifier(id)}"]`);
      if (cardEl) {
        this.createStatusFlashGhost(cardEl, localize("GLUNI.GuardBreak").toUpperCase(), "break", edge);
      }
      this.pendingSlideInIds.add(id);
      this.pendingStatusFlashes.set(id, "guardBreak");
      if (hadSnapshot && isPrimaryGM) this.broadcastStatusAnimation(id, "guardBreak");
    }
    // Generic PF2e conditions replicate to every client (they are items on the
    // actor), so each client detects new conditions and plays the announce
    // locally — no socket broadcast needed. A condition new since the last
    // snapshot announces once; nested/linked children were already filtered out
    // upstream. Overridden combatants record their slugs silently so a later
    // override clear never replays the announce.
    const nextConditionKeys = new Map();
    for (const [id, keyTexts] of currentConditions) {
      nextConditionKeys.set(id, new Set(keyTexts.keys()));
      if (!hadSnapshot || conditionOverridden.has(id)) continue;
      const last = this.lastConditionKeys.get(id) ?? new Set();
      const hidden = conditionHidden.get(id);
      for (const [key, text] of keyTexts) {
        if (last.has(key)) continue;
        // Remember (via nextConditionKeys above) but never announce a condition
        // the GM has hidden — otherwise unhiding it later would flash anew.
        if (hidden?.has(key)) continue;
        if (this.statusAnimationRecentlyQueued(id, `condition:${key}`)) continue;
        if (!this.pendingConditionFlashes.has(id)) this.pendingConditionFlashes.set(id, []);
        this.pendingConditionFlashes.get(id).push(text);
      }
    }
    this.lastConditionKeys = nextConditionKeys;

    this.lastDyingIds = currentDying;
    this.lastDelayedIds = currentDelayed;
    this.lastBrokenIds = currentBroken;
    this.statusSnapshotInitialized = true;
  }
}

// ---- Magic move helpers (see GLUniverseInitiativeOverlay#animateTurnChange) ----

// The motion scale, in stylesheet milliseconds (styles/gl-tokens.css --gl-d-*).
// A canvas cannot read a custom property and neither can a timeline, so the
// scale is mirrored here; motionDuration() applies the motion tier.
const BEAT = Object.freeze({ flash: 70, tap: 120, quick: 180, print: 6 * 1000 / 30, brisk: 260, swift: 340, move: 420 });
// The four curves the move speaks (--gl-ease, --gl-snap, --gl-exit, --gl-ease-sharp).
const CUT_EASE = Object.freeze({
  linear: "linear",
  ease: cubicBezier(0.16, 1, 0.3, 1),
  snap: cubicBezier(0.2, 1.35, 0.22, 1),
  exit: cubicBezier(0.55, 0, 0.84, 0),
  sharp: cubicBezier(0.7, 0, 0.1, 1)
});
// A card leaving through the screen edge. --gl-exit holds still for its first
// third, which read as nothing happening when the turn was pressed; this sets
// off at once and still leaves at speed.
const MAGIC_DEPART_EASE = cubicBezier(0.4, 0, 0.9, 0.5);
// A cinematic arrival crosses the screen: eased at both ends, a short soft
// departure and a long settle.
const MAGIC_EASE = cubicBezier(0.45, 0, 0.12, 1);

/**
 * The turn change, as a cue list: stylesheet ms from the moment the turn is
 * pressed. Every duration is a row of BEAT.
 *
 *   0    the old card's TURN tag, top rule, brackets and chips retract (tap)
 *   0    the old card leaves through the screen edge at its active size (quick)
 *   0    paper flash on the card taking the turn, 0.8 to 0 (brisk); under it
 *        paper floods the slab from the cut (quick) and its type turns to ink
 *   70   that card grows: offset, width, height, numeral, name, HP, medallion
 *        and strip, as real lengths and font sizes (swift, sharp)
 *   70   every other row travels to its slot, 14 ms a slot (swift, sharp)
 *   150  the eye crop opens, on its own variables (move)
 *   330  the six-frame print starts, the rule draws, the old card re-enters its new
 *        slot from the edge (move)
 *   380  the TURN tag wipes in along the cut, with the move's one overshoot
 *   430, 500  edge registers lock in, 500 the condition chips drop
 *   530  the natural colours return on the same eyes
 */
const TURN_BEATS = Object.freeze({
  flash: 0, grow: 70, slots: 70, slotStep: 14, crop: 150,
  rule: 330, rejoin: 330, tag: 50, upperJaw: 100, lowerJaw: 170, chips: 170,
  arrive: 120, reflow: 180
});
// Longest a non-turn-change render waits for a live move before it re-plans it
// instead (see holdRenderForMove). A default move lands in ~0.75s.
const MOVE_HOLD_MAX_MS = 1500;
// How far through its move (BEAT.swift on the sharp curve, which does most of
// its travel in the middle) a card has cleared the slot it is leaving.
const SLOT_CLEAR = 0.7;
// A cinematic arrival crosses the screen, so it is given longer than a turn
// change, and each card sets off a beat after the one above it.
const ARRIVAL_MOVE_MS = 820;
const ARRIVAL_STAGGER_MS = 55;
// The intro shows its art wider than the rail crops it; the crop settles in.
const ARRIVAL_PORTRAIT_ZOOM = 0.88;
// Clearance past the screen edge, so a card's shadow is gone too.
const EDGE_CLEARANCE = 24;
// The fit (measureFloatingControls): room kept under the rail, and the smallest
// the rail is ever scaled to stay on screen.
const FIT_MARGIN = 8;
const FIT_MIN = 0.6;
// Placement (measurePlacement): the default top, the header's band under it,
// how far the header's controls reach past the column on the inner side, the
// gap kept under the trackers dock, and the lowest the dock may push the rail
// (a share of the viewport height).
const RAIL_TOP = 120;
const HEADER_BAND = 66;
const HEADER_REACH = 120;
const PLACE_GAP = 10;
const PLACE_TOP_MAX = 0.45;
const TRACKERS_DOCK_ID = "glct-tracker-hud";
// Longest the rail waits, on a delayed active combatant, for the turn change
// that follows it (holdForDelay).
const DELAY_HOLD_MS = 700;

function nearestEdge(rect, fallback) {
  const width = window.innerWidth || document.documentElement.clientWidth || 0;
  if (!width) return fallback;
  return rect.left + rect.width / 2 < width / 2 ? "left" : "right";
}

// Visual px to leave the viewport from where the card is, through the nearer
// side. A card's numeral overhangs its slab on the inner side, so the travel
// carries that too (NUMERAL_REACH) or the last digit is left on the screen.
// The initiative's interface scale (the suite's, times this feature's own),
// as the rail's root inherits it. The fit is not in it.
function railUiScale(root) {
  if (!root) return 1;
  const v = Number.parseFloat(getComputedStyle(root).getPropertyValue("--gl-ui-scale"));
  return Number.isFinite(v) && v > 0 ? v : 1;
}

// One slot of a card reorder, in layout px: the card's box, its block margins
// (the acting card keeps 20px under its slab for the chips) and the rail's gap.
function cardSlot(card) {
  const style = getComputedStyle(card);
  const rail = card.parentElement ? getComputedStyle(card.parentElement) : null;
  const px = (v) => Number.parseFloat(v) || 0;
  return card.offsetHeight + px(style.marginTop) + px(style.marginBottom) + px(rail?.rowGap);
}

// A clone of a rail card drawn outside the scaled shell: laid out at the rail's
// own width for a box `width` screen px wide, and scaled up into it from its
// top left, so its type, slab and cut look exactly as they did in the rail.
function fitCloneToBox(clone, width, scale = 1) {
  const k = scale > 0 ? scale : 1;
  if (k === 1) return;
  clone.style.width = `${width / k}px`;
  clone.style.transformOrigin = "0 0";
  clone.style.scale = String(k);
}

// A card ghost on the body, over the card it copies: placed at the card's
// screen rect, laid out at its layout size and scaled into the rect.
function placeScaledGhost(ghost, rect, scale = 1) {
  const k = scale > 0 ? scale : 1;
  ghost.style.left = `${Math.round(rect.left)}px`;
  ghost.style.top = `${Math.round(rect.top)}px`;
  ghost.style.width = `${rect.width / k}px`;
  ghost.style.height = `${rect.height / k}px`;
  ghost.style.margin = "0";
  if (k !== 1) {
    ghost.style.transformOrigin = "0 0";
    ghost.style.scale = String(k);
  }
}

function edgeExitDistance(rect, fallback = "right", scale = 1) {
  const width = window.innerWidth || document.documentElement.clientWidth || 0;
  return nearestEdge(rect, fallback) === "left"
    ? -(rect.right + NUMERAL_REACH * scale + EDGE_CLEARANCE)
    : (width - rect.left + NUMERAL_REACH * scale + EDGE_CLEARANCE);
}
// The deepest score bed, plus its flag overhang, in layout px.
const NUMERAL_REACH = 48 + 7;

// Layout px (for --gluni-flip-x) that park a card just past the nearer edge.
function edgeEntryOffset(item) {
  const rect = item.getBoundingClientRect();
  const k = item.offsetWidth && rect.width ? rect.width / item.offsetWidth : 1;
  return edgeExitDistance(rect, "right", k) / k;
}

// Type that changes size between the resting and active card. Tweened as a
// real font size, never as a transform, so it stays crisp and re-flows.
const MAGIC_FONT_PARTS = [
  ".gluni-card-content h3",
  ".gluni-initiative-badge",
  ".gluni-card-hp"
];

// Chrome only the active card carries. Each draws in on its own beat once the
// frame has landed, instead of already being there when the move starts. The
// custom property is the node's own (the sheet reads it with a resting
// fallback), so tweening it restyles one element.
const MAGIC_ACTIVE_CHROME = [
  // One clock turns the two discs, releases the shutters and sweeps the seam.
  { selector: ".gluni-turn-art", prop: "--gluni-strike", beat: "rule", length: "swift", ease: "linear", print: true },
  // As the eye crop lands, print the existing pixels, never a second image.
  { selector: ".gluni-card-portrait-wrap:has(img)", prop: "--gluni-develop", beat: "rule", length: "print", ease: "linear", print: true },
  { selector: ".gluni-card-sheen", prop: "--gluni-draw", beat: "rule", length: "quick", ease: "ease" },
  { selector: ".gluni-active-tag", prop: "--gluni-draw", beat: "tag", length: "quick", ease: "ease", slide: true },
  { selector: ".gluni-card-jaw:not(.gluni-card-jaw--lower)", prop: "--gluni-draw", beat: "upperJaw", length: "quick", ease: "ease" },
  { selector: ".gluni-card-jaw--lower", prop: "--gluni-draw", beat: "lowerJaw", length: "quick", ease: "ease" }
];
// How far the TURN tag slides along the cut as it wipes in (px).
const TAG_SLIDE = 14;
// How far the condition chips drop into place (px).
const CHIP_DROP = 6;

// The mask pair always resolves (auto frames set it, others inherit the crop point), and must
// travel with the art or an auto-framed boss's mask snaps ahead of its portrait.
const PORTRAIT_VARS = ["--gluni-portrait-x", "--gluni-portrait-y", "--gluni-portrait-scale", "--gluni-portrait-mask-x", "--gluni-portrait-mask-y", "--gluni-portrait-tx", "--gluni-portrait-ty", "--gluni-portrait-mask-k"];
// Where the crop is read, primed and tweened: the art itself. The sheet states
// the pair on the card and the art inherits it, so an inline value on the art
// wins, and a frame of the crop restyles one element. Written on the card it
// restyled every node of the slab, every frame the band opened.
const PORTRAIT_NODE = ".gluni-card-portrait";
// Units for PORTRAIT_VARS, in the same order. Both halves of the write pass
// state the same values, so they read them from one place.
const PORTRAIT_UNITS = ["%", "%", "", "%", "%", "%", "%", ""];

// The lengths inside a slab that differ between card states: the numeral's
// overhang, the pad before the name, the medallion, the eye strip, the
// body's top pad, the bar and the tone edge. The sheet states each as a plain
// px value per state (styles/initiative.css), and the move tweens them inline
// on the card, so the medallion and the strip grow as lengths rather than
// snapping when the frame does.
const GEOMETRY_VARS = ["--gluni-numx", "--gluni-pad", "--gluni-med", "--gluni-strip", "--gluni-bpt", "--gluni-barh", "--gluni-edge", "--gluni-foot"];

function readCssNumber(style, name) {
  const value = parseFloat(style.getPropertyValue(name));
  return Number.isFinite(value) ? value : null;
}

function readPortraitVars(style) {
  const values = PORTRAIT_VARS.map(name => readCssNumber(style, name));
  return values.every(value => value !== null) ? values : null;
}

function readGeometryVars(style) {
  const values = GEOMETRY_VARS.map(name => readCssNumber(style, name));
  return values.every(value => value !== null) ? values : null;
}

function captureMagicSnapshot(item) {
  const style = getComputedStyle(item);
  const surface = item.querySelector(":scope > .gluni-card-surface");
  const art = surface?.querySelector(PORTRAIT_NODE);
  const fonts = {};
  if (surface) {
    for (const selector of MAGIC_FONT_PARTS) {
      const part = surface.querySelector(selector);
      if (part) fonts[selector] = parseFloat(getComputedStyle(part).fontSize);
    }
  }
  const rect = item.getBoundingClientRect();
  return {
    node: item,
    combatantId: item.dataset.combatantId ?? null,
    rect,
    // Visual px per layout px (the rail's interface scale times its fit): a
    // clone drawn outside the shell is scaled by this to look the same.
    scale: drawnScale(item, rect),
    surface: surface?.getBoundingClientRect() ?? null,
    labels: item.querySelector(":scope > .gluni-card-condition-labels")?.getBoundingClientRect() ?? null,
    active: item.classList.contains("gluni-card--active"),
    docked: Boolean(item.closest(".gluni-delayed-list")),
    portrait: readPortraitVars(art ? getComputedStyle(art) : style),
    geometry: readGeometryVars(style),
    fonts
  };
}

const near = (a, b, epsilon) => Math.abs(a - b) < epsilon;

// A snapshot of a card that "was" at a screen rect the intro handed over, so
// planMagicMove can treat the arrival exactly like a turn change. Type and the
// lengths inside the slab start in proportion to the rect, the art starts a
// touch wider in its crop, and nothing was active.
function arrivalSnapshot(item, rect) {
  const surface = item.querySelector(":scope > .gluni-card-surface");
  const ratio = surface?.offsetWidth ? clamp(rect.width / surface.offsetWidth, 0.6, 1.8) : 1;
  const fonts = {};
  if (surface) {
    for (const selector of MAGIC_FONT_PARTS) {
      const part = surface.querySelector(selector);
      const size = part ? parseFloat(getComputedStyle(part).fontSize) : NaN;
      if (Number.isFinite(size)) fonts[selector] = size * ratio;
    }
  }
  const style = getComputedStyle(item);
  const portrait = readPortraitVars(style);
  if (portrait) portrait[2] *= ARRIVAL_PORTRAIT_ZOOM;
  const box = { left: rect.left, top: rect.top, width: rect.width, height: rect.height, right: rect.left + rect.width, bottom: rect.top + rect.height };
  return { node: null, combatantId: item.dataset.combatantId ?? null, rect: box, surface: box, labels: null, active: false, portrait, geometry: readGeometryVars(style), fonts };
}

// Read-only: everything a move needs, measured against the new layout.
function planMagicMove(item, from) {
  const to = item.getBoundingClientRect();
  // Visual px per layout px — the UI-scale setting and the rail's fit both sit
  // on the transform chain above the surface.
  const k = item.offsetWidth && to.width ? to.width / item.offsetWidth : 1;
  const surface = item.querySelector(":scope > .gluni-card-surface");

  if (!surface || !from.surface) {
    const fromRect = from.rect ?? from;
    const dx = (fromRect.left - to.left) / k;
    const dy = (fromRect.top - to.top) / k;
    if (near(dx, 0, 0.5) && near(dy, 0, 0.5)) return null;
    return { kind: "shift", item, dx, dy };
  }

  const box = surface.getBoundingClientRect();
  const plan = {
    kind: "morph",
    item,
    surface,
    rowHeight: item.offsetHeight,
    left: surface.offsetLeft,
    top: surface.offsetTop,
    dx: (from.surface.left - box.left) / k,
    dy: (from.surface.top - box.top) / k,
    w0: from.surface.width / k,
    h0: from.surface.height / k,
    w1: surface.offsetWidth,
    h1: surface.offsetHeight,
    entering: item.classList.contains("gluni-card--active") && !from.active,
    leavingTurn: Boolean(from.active) && !item.classList.contains("gluni-card--active")
  };

  const style = getComputedStyle(item);
  const art = surface.querySelector(PORTRAIT_NODE);
  const portrait = art ? readPortraitVars(getComputedStyle(art)) : null;
  if (portrait && from.portrait && portrait.some((value, i) => !near(value, from.portrait[i], 0.01))) {
    plan.portrait = [from.portrait, portrait];
    plan.art = art;
  }

  const geometry = readGeometryVars(style);
  if (geometry && from.geometry && geometry.some((value, i) => !near(value, from.geometry[i], 0.25))) {
    plan.geometry = [from.geometry, geometry];
  }

  plan.fonts = [];
  for (const selector of MAGIC_FONT_PARTS) {
    const part = surface.querySelector(selector);
    const old = from.fonts?.[selector];
    if (!part || !Number.isFinite(old)) continue;
    const size = parseFloat(getComputedStyle(part).fontSize);
    if (Number.isFinite(size) && !near(size, old, 0.25)) plan.fonts.push({ part, from: old, to: size });
  }

  const labels = item.querySelector(":scope > .gluni-card-condition-labels");
  if (plan.entering) {
    // The card taking the turn draws its chrome in beat by beat, and its chips
    // drop in last; neither was anywhere before, so there is nothing to carry.
    plan.chrome = [];
    for (const spec of MAGIC_ACTIVE_CHROME) {
      for (const node of surface.querySelectorAll(spec.selector)) plan.chrome.push({ node, spec });
    }
    plan.flash = surface.querySelector(".gluni-card-flash");
    plan.flood = surface.querySelector(".gluni-card-slab");
    plan.chips = labels;
  } else if (labels && from.labels) {
    const now = labels.getBoundingClientRect();
    const lx = (from.labels.left - now.left) / k;
    const ly = (from.labels.top - now.top) / k;
    if (!near(lx, 0, 0.5) || !near(ly, 0, 0.5)) plan.labels = { node: labels, dx: lx, dy: ly };
  }

  // A card giving the turn up without leaving (a step back, a delayed card
  // returning over it) hands its paper back the way it came: toward the cut.
  if (plan.leavingTurn) plan.ebb = surface.querySelector(".gluni-card-slab");

  const still = near(plan.dx, 0, 0.5) && near(plan.dy, 0, 0.5)
    && near(plan.w0, plan.w1, 0.5) && near(plan.h0, plan.h1, 0.5);
  if (still && !plan.portrait && !plan.geometry && !plan.fonts.length && !plan.labels && !plan.entering) return null;
  // A card that only changes slot is carried whole. Morphed, it is lifted out of
  // flow and every node in it restyled twice to end up drawn exactly the same,
  // and on a long rail that is most of the cards of every turn.
  if (sameSize(plan, item, labels)) return { kind: "shift", item, dx: plan.dx, dy: plan.dy };
  return plan;
}

// Whether a planned morph changes nothing but where the card is: the same
// frame, crop, lengths and type, and nothing beside the frame that would have
// stayed behind (another feature's strip) or gone its own way (the chips).
function sameSize(plan, item, labels) {
  if (plan.entering || plan.leavingTurn || plan.portrait || plan.geometry || plan.fonts.length) return false;
  if (!near(plan.w0, plan.w1, 0.5) || !near(plan.h0, plan.h1, 0.5)) return false;
  if ([...item.children].some(node => node !== plan.surface && node !== labels)) return false;
  return !labels || (near(plan.labels?.dx ?? 0, plan.dx, 0.5) && near(plan.labels?.dy ?? 0, plan.dy, 0.5));
}

// Write pass, part one: primes the start state inline (so the first painted
// frame is already the old layout) and returns the card's cleanup.
//
// The cleanup is split in two because handing the stylesheet values back and
// dropping `gluni-card--morphing` in the same style pass replays the surface's
// own min-height transition from the 0 the move primed it with — a layout flush
// has to sit between them. That flush is a synchronous layout of the whole
// document, so the caller does it once for the rail rather than once per card.
//
// The tweens are queued separately (tweenMagicMove) once every card has primed:
// see the write pass in animateTurnChange for why the two cannot interleave.
function primeMagicMove(plan, { beats = true } = {}) {
  const { item } = plan;

  if (plan.kind === "shift") {
    item.classList.add("gluni-anime-motion");
    item.style.setProperty("--gluni-flip-x", `${plan.dx}px`);
    item.style.setProperty("--gluni-flip-y", `${plan.dy}px`);
    return {
      node: item,
      restore() {
        item.style.removeProperty("--gluni-flip-x");
        item.style.removeProperty("--gluni-flip-y");
      },
      // After the flush, as below: a move cut short by the next render hands
      // the card back mid-slide, and that card may be kept.
      commit() { item.classList.remove("gluni-anime-motion"); }
    };
  }

  const { surface } = plan;
  const touched = [];
  const prime = (node, prop, value) => {
    touched.push([node, prop, node.style.getPropertyValue(prop), node.style.getPropertyPriority(prop)]);
    node.style.setProperty(prop, value);
  };

  item.classList.add("gluni-card--morphing");
  prime(item, "height", `${plan.rowHeight}px`);
  // The card taking the turn travels over its neighbours; the one giving it up
  // slides behind them on its way down the rail rather than across their faces.
  if (plan.entering) prime(item, "z-index", "60");
  else if (plan.leavingTurn) prime(item, "z-index", "-1");

  prime(surface, "position", "absolute");
  prime(surface, "left", `${plan.left}px`);
  prime(surface, "top", `${plan.top}px`);
  prime(surface, "min-height", "0px");
  prime(surface, "width", `${plan.w0}px`);
  prime(surface, "height", `${plan.h0}px`);
  prime(surface, "transform", `translate(${plan.dx}px, ${plan.dy}px)`);

  if (plan.portrait) {
    const [a] = plan.portrait;
    PORTRAIT_VARS.forEach((name, i) => prime(plan.art, name, `${a[i]}${PORTRAIT_UNITS[i]}`));
  }

  if (plan.geometry) {
    const [a] = plan.geometry;
    GEOMETRY_VARS.forEach((name, i) => prime(item, name, `${a[i]}px`));
  }

  for (const { part, from } of plan.fonts) prime(part, "font-size", `${from}px`);

  if (plan.labels) {
    const { node, dx, dy } = plan.labels;
    prime(node, "transform", `translate(${dx}px, ${dy}px)`);
  }

  if (plan.ebb) prime(plan.ebb, "--gluni-flood", "1");

  // Without the beat list (a re-plan of a live move) the chrome is simply there.
  if (plan.entering && beats) {
    for (const { node, spec } of plan.chrome) {
      prime(node, spec.prop, "0");
      if (spec.slide) prime(node, "--gluni-slide", `${-TAG_SLIDE}px`);
    }
    if (plan.flood) prime(plan.flood, "--gluni-flood", "0");
    if (plan.chips) {
      prime(plan.chips, "opacity", "0");
      prime(plan.chips, "transform", `translateY(${-CHIP_DROP}px)`);
    }
  }

  return {
    // The node the caller reads to flush layout, if this is the first card that
    // needs one and the rail root has gone away.
    node: item,
    restore() {
      for (const [node, prop, value, priority] of touched.reverse()) {
        if (value) node.style.setProperty(prop, value, priority);
        else node.style.removeProperty(prop);
      }
    },
    // Runs after the caller's single layout flush, never before it.
    commit() { item.classList.remove("gluni-card--morphing"); }
  };
}

// Write pass, part two: queues the card's tweens. Runs only once every card has
// primed, so the computed-value reads anime.js makes while it builds them all
// land on the same style recalculation.
//
// `timing` is `{ start, length, ease }` for the frame and everything that
// travels with it, in real ms. `crop` gives the eye crop a clock of its own;
// `chrome` (a start time) plays the active card's beats; `flash` its paper
// flash. `ms` scales a stylesheet duration by the motion tier.
function tweenMagicMove(timeline, plan, timing) {
  const { item } = plan;
  const { start = 0, length, ease = MAGIC_EASE, crop = null, chrome = null, flash = null, ms = value => value } = timing;
  const tween = (target, props, at = start, duration = length, curve = ease) =>
    timeline.add(target, { ...props, duration, ease: curve }, at);

  if (plan.kind === "shift") {
    tween(item, { "--gluni-flip-x": [`${plan.dx}px`, "0px"], "--gluni-flip-y": [`${plan.dy}px`, "0px"] });
    return;
  }

  const { surface } = plan;
  tween(surface, {
    x: [plan.dx, 0], y: [plan.dy, 0],
    width: [plan.w0, plan.w1], height: [plan.h0, plan.h1]
  });

  if (plan.geometry) {
    const [a, b] = plan.geometry;
    const props = {};
    GEOMETRY_VARS.forEach((name, i) => { props[name] = [`${a[i]}px`, `${b[i]}px`]; });
    tween(item, props);
  }

  if (plan.portrait) {
    const [a, b] = plan.portrait;
    const props = {};
    PORTRAIT_VARS.forEach((name, i) => {
      props[name] = [`${a[i]}${PORTRAIT_UNITS[i]}`, `${b[i]}${PORTRAIT_UNITS[i]}`];
    });
    if (crop) tween(plan.art, props, crop.start, crop.length, crop.ease);
    else tween(plan.art, props);
  }

  for (const { part, from, to } of plan.fonts) {
    tween(part, { fontSize: [`${from}px`, `${to}px`] });
  }

  if (plan.labels) {
    const { node, dx, dy } = plan.labels;
    tween(node, { x: [dx, 0], y: [dy, 0] });
  }

  if (plan.ebb) tween(plan.ebb, { "--gluni-flood": ["1", "0"] }, start, ms(BEAT.quick), CUT_EASE.ease);

  if (plan.flash && flash !== null) {
    tween(plan.flash, { opacity: [FLASH_PEAK, 0] }, flash, ms(BEAT.brisk), CUT_EASE.ease);
  }

  if (!plan.entering || chrome === null) return;
  // Paper floods the slab from the cut, under the flash: the card is the turn
  // before it has finished growing.
  if (plan.flood) {
    tween(plan.flood, { "--gluni-flood": ["0", "1"] }, flash ?? start, ms(BEAT.quick), CUT_EASE.ease);
  }
  // The landing, beat by beat. The tag's slide is the move's only overshoot.
  for (const { node, spec } of plan.chrome) {
    if (spec.print && ms(1) < 1) continue; // Reduced motion holds the natural colour.
    const at = chrome + (spec.beat === "rule" ? 0 : ms(TURN_BEATS[spec.beat]));
    tween(node, { [spec.prop]: ["0", "1"] }, at, ms(BEAT[spec.length]), CUT_EASE[spec.ease]);
    if (spec.slide) tween(node, { "--gluni-slide": [`${-TAG_SLIDE}px`, "0px"] }, at, ms(BEAT.brisk), CUT_EASE.snap);
  }
  if (plan.chips) {
    tween(plan.chips, { opacity: [0, 1], y: [-CHIP_DROP, 0] }, chrome + ms(TURN_BEATS.chips), ms(BEAT.quick), CUT_EASE.ease);
  }
}
// The paper flash on the card taking the turn, at its brightest.
const FLASH_PEAK = 0.8;

// Strips a mid-move card clone back to its stylesheet look.
function clearMagicStyles(card) {
  card.classList.remove("gluni-card--morphing", "gluni-anime-motion");
  for (const prop of ["height", "z-index", "opacity", "--gluni-flip-x", "--gluni-flip-y", ...GEOMETRY_VARS]) {
    card.style.removeProperty(prop);
  }
  const surface = card.querySelector(":scope > .gluni-card-surface");
  if (surface) surface.removeAttribute("style");
  const chrome = MAGIC_ACTIVE_CHROME.map(spec => spec.selector);
  for (const selector of [...MAGIC_FONT_PARTS, ...chrome, ".gluni-card-flash", ".gluni-card-slab", PORTRAIT_NODE]) {
    card.querySelectorAll(selector).forEach(node => node.removeAttribute("style"));
  }
  card.querySelector(":scope > .gluni-card-condition-labels")?.removeAttribute("style");
}

/**
 * What this viewer may read of a combatant's hit points: the token's primary
 * bar, through cutline.mjs's permission rule. Anything that throws reads as
 * nothing, never as a number.
 */
/**
 * How much room a name wants: the slab sets a long one narrower (the face has
 * the width axis for it) before it is ever cut short.
 */
function nameFit(name) {
  const length = String(name ?? "").length;
  return length > 16 ? "xlong" : length > 12 ? "long" : "short";
}

function readCombatantHp(combatant) {
  try {
    const tokenDoc = combatant?.token ?? null;
    const bar = tokenDoc?.getBarAttribute?.("bar1") ?? null;
    if (!bar) return null;
    return hpReading(bar, tokenDoc, {
      isGM: Boolean(game.user?.isGM),
      observer: Boolean(combatant.actor?.testUserPermission?.(game.user, "OBSERVER")),
      tokenVisible: tokenDoc?.object?.visible === true,
      modes: globalThis.CONST?.TOKEN_DISPLAY_MODES ?? {}
    });
  } catch {
    return null;
  }
}

/** A boss's turns this round: its own card is the first of `turns`, an extra turn names its place. */
function bossTurns(card) {
  if (card.bossTurn) return { index: card.bossTurn.index, of: card.bossTurn.of };
  const turns = Math.trunc(Number(card.boss?.turns) || 0);
  return card.boss && turns > 1 ? { index: 1, of: turns } : null;
}

// The line under the name: one reading, whichever matters most. A masked
// creature has none; a dying one shows its track; a boss counts its turns; and
// hit points are printed only when this viewer was given a number.
function renderCardStat(card) {
  if (card.adhoc) return "";
  const mini = (text, modifier = "") =>
    `<span class="gluni-card-mini${modifier ? ` gluni-card-mini--${modifier}` : ""}">${escapeHTML(text)}</span>`;
  if (card.mystery) return `<div class="gluni-card-stat">${mini(localize("GLUNI.Hp.NoReading"))}</div>`;
  if (card.dying) {
    // The track alone: the flag already prints the value, and the pips carry
    // both it and the maximum (with an aria label of their own).
    const pips = card.dying.kind === "deathsaves" ? renderDeathSavePips(card.dying) : renderDyingPips(card.dying);
    return `<div class="gluni-card-stat gluni-card-stat--dying">${pips}</div>`;
  }
  const turns = bossTurns(card);
  if (turns) {
    const label = escapeAttr(formatLocalized("GLVR.boss.turnBadge", { index: turns.index, total: turns.of }));
    const pips = Array.from({ length: turns.of }, (_unused, index) => `<i${index < turns.index ? ' class="is-on"' : ""}></i>`).join("");
    return `<div class="gluni-card-stat gluni-card-stat--turns">${mini(localize("GLUNI.Controls.Turn"))}<span class="gluni-card-pips" role="img" aria-label="${label}">${pips}</span></div>`;
  }
  const hp = card.hp;
  if (!hp) return "";
  if (hp.hidden) return `<div class="gluni-card-stat">${mini(localize("GLUNI.Hp.Hidden"))}</div>`;
  const label = escapeAttr(formatLocalized("GLUNI.Hp.Aria", { value: hp.value, max: hp.max }));
  return `<div class="gluni-card-stat" role="img" aria-label="${label}"><span class="gluni-card-hp">${hp.value}</span><span class="gluni-card-hp-max">/${hp.max}</span></div>`;
}

// The bars at the foot of the body: hit points as a length where they may be
// read, a hatch where they may not (never an empty gauge, which would suggest
// a value), and the break gauge under it in gold.
function renderCardBars(card) {
  if (card.adhoc) return "";
  const hp = card.hp;
  let bar = "";
  if (card.mystery || card.dying || hp?.hidden) bar = `<div class="gluni-card-bar gluni-card-bar--none" aria-hidden="true"></div>`;
  else if (hp) bar = `<div class="gluni-card-bar" aria-hidden="true"><i style="width:${(hp.ratio * 100).toFixed(1)}%"></i></div>`;
  const gauge = card.breakGauge ? renderBreakGaugeBar(card.breakGauge) : "";
  if (!bar && !gauge) return "";
  return `<div class="gluni-card-bars${gauge ? " gluni-card-bars--gauge" : ""}">${bar}${gauge}</div>`;
}

function getPortrait(combatant) {
  const actorImage = combatant.actor?.img;
  const tokenImage = combatant.token?.texture?.src || combatant.token?.img || combatant.img;
  return actorImage || tokenImage || FALLBACK_PORTRAIT;
}

function renderCombatantStyle(card) {
  const styleParts = [];
  if (card.portraitFrame) styleParts.push(renderPortraitFrameStyle(card.portraitFrame));
  // The cap softens a hand-set zoom on small art. An eye frame has already
  // bounded its own enlargement (cutline.mjs MAX_UPSCALE), and a cap on top of
  // it would pull the band off the eyes.
  // A frame from the Portrait Framing window is drawn exactly as it was
  // previewed, so it is not capped either.
  if (card.portraitFrame && !card.portraitFrame.auto && card.portraitFrame.v !== 2 && card.portrait) {
    styleParts.push(`--gluni-portrait-quality-cap: ${getPortraitScaleCap(card.portrait).toFixed(3)};`);
  }
  return styleParts.length ? ` style="${escapeAttr(styleParts.join(" "))}"` : "";
}

function getUsedInitiatives(combat, exceptId = null) {
  return Array.from(combat?.combatants ?? [])
    .map(entry => Array.isArray(entry) ? entry[1] : entry)
    .filter(combatant => combatant?.id !== exceptId)
    .map(combatant => Number(combatant.initiative))
    .filter(Number.isFinite);
}

function chooseInitiativeBetween({ before, after, existing = [] } = {}) {
  const beforeValue = normalizeInitiativeNumber(before);
  const afterValue = normalizeInitiativeNumber(after);
  const used = new Set(Array.from(existing).map(value => normalizeInitiativeNumber(value)).filter(Number.isFinite));

  if (Number.isFinite(beforeValue) && Number.isFinite(afterValue) && beforeValue > afterValue) {
    const wholeHigh = Math.ceil(beforeValue) - 1;
    const wholeLow = Math.floor(afterValue) + 1;
    for (let value = wholeHigh; value >= wholeLow; value -= 1) {
      if (value < beforeValue && value > afterValue && !used.has(value)) return value;
    }

    return makeUniqueInitiative((beforeValue + afterValue) / 2, used, { min: afterValue, max: beforeValue });
  }

  if (Number.isFinite(afterValue)) {
    const whole = Math.floor(afterValue) + 1;
    if (whole > afterValue && !used.has(whole)) return whole;
    return makeUniqueInitiative(afterValue + 1, used, { min: afterValue });
  }

  if (Number.isFinite(beforeValue)) {
    const whole = Math.ceil(beforeValue) - 1;
    if (whole < beforeValue && !used.has(whole)) return whole;
    return makeUniqueInitiative(beforeValue - 1, used, { max: beforeValue });
  }

  return makeUniqueInitiative(10, used);
}

function makeUniqueInitiative(value, existing = [], bounds = {}) {
  const used = existing instanceof Set
    ? existing
    : new Set(Array.from(existing).map(entry => normalizeInitiativeNumber(entry)).filter(Number.isFinite));
  const base = normalizeInitiativeNumber(value);
  const fallback = Number.isFinite(base) ? base : 10;
  const min = normalizeInitiativeNumber(bounds.min);
  const max = normalizeInitiativeNumber(bounds.max);
  const fits = candidate => {
    if (!Number.isFinite(candidate)) return false;
    if (Number.isFinite(min) && candidate <= min) return false;
    if (Number.isFinite(max) && candidate >= max) return false;
    return !used.has(candidate);
  };

  if (fits(fallback)) return fallback;

  for (let step = 1; step <= 100; step += 1) {
    const offset = step / 10;
    for (const direction of [1, -1]) {
      const candidate = normalizeInitiativeNumber(fallback + direction * offset);
      if (fits(candidate)) return candidate;
    }
  }

  for (let step = 1; step <= 1000; step += 1) {
    const offset = step / 10;
    for (const direction of [1, -1]) {
      const candidate = normalizeInitiativeNumber(fallback + direction * offset);
      if (Number.isFinite(candidate) && !used.has(candidate)) return candidate;
    }
  }

  return normalizeInitiativeNumber(fallback + 0.1);
}


function closeBreakGaugeEditor() {
  if (breakGaugeEditor?.closeOnOutside) {
    document.removeEventListener("pointerdown", breakGaugeEditor.closeOnOutside);
    window.removeEventListener("keydown", breakGaugeEditor.onKeyDown);
  }
  breakGaugeEditor?.element?.remove();
  breakGaugeEditor = null;
}

// Floating editor for a combatant's break gauge. Opened from the initiative
// card right-click menu and from the token HUD button; both edit the same flag
// via overlay.setBreakGauge / overlay.clearBreakGauge. `anchor` is a viewport
// rect (e.g. the source button) the popover is positioned beneath.
function openBreakGaugeEditor(combatant, anchor) {
  if (!game.user.isGM || !combatant || isAdhocCombatant(combatant)) return;
  closeBreakGaugeEditor();

  const state = getBreakGaugeState(combatant);
  const initial = state ?? { max: BREAK_GAUGE_DEFAULT_MAX, value: BREAK_GAUGE_DEFAULT_MAX, mode: BREAK_GAUGE_MODES.smooth };
  let mode = initial.mode;

  const form = document.createElement("form");
  form.className = "gluni-break-gauge-editor";
  form.innerHTML = `
    <div class="gluni-break-gauge-editor-title">${escapeHTML(localize("GLUNI.BreakGauge.Title").toUpperCase())}</div>
    <label class="gluni-context-field">
      <span>${escapeHTML(localize("GLUNI.BreakGauge.Max"))}</span>
      <input type="number" name="max" min="1" step="1" value="${escapeAttr(String(initial.max))}">
    </label>
    <label class="gluni-context-field">
      <span>${escapeHTML(localize("GLUNI.BreakGauge.Current"))}</span>
      <div class="gluni-gauge-stepper">
        <button type="button" data-gauge-action="decrease" title="-1" aria-label="-1"><i class="fa-solid fa-minus" aria-hidden="true"></i></button>
        <input type="number" name="value" min="0" step="1" value="${escapeAttr(String(initial.value))}">
        <button type="button" data-gauge-action="increase" title="+1" aria-label="+1"><i class="fa-solid fa-plus" aria-hidden="true"></i></button>
      </div>
    </label>
    <div class="gluni-break-gauge-modes" role="group">
      <button type="button" data-gauge-mode="smooth">${escapeHTML(localize("GLUNI.BreakGauge.Mode.Smooth"))}</button>
      <button type="button" data-gauge-mode="segmented">${escapeHTML(localize("GLUNI.BreakGauge.Mode.Segmented"))}</button>
    </div>
    <div class="gluni-break-gauge-editor-buttons">
      ${state ? `<button type="button" class="gluni-break-gauge-remove" data-gauge-action="remove">${escapeHTML(localize("GLUNI.BreakGauge.Clear").toUpperCase())}</button>` : ""}
      <button type="submit" class="gluni-break-gauge-apply">${escapeHTML(localize("GLUNI.BreakGauge.Apply").toUpperCase())}</button>
    </div>
  `;

  mountOnBody(form);

  const maxInput = form.querySelector("input[name='max']");
  const valueInput = form.querySelector("input[name='value']");
  const modeButtons = Array.from(form.querySelectorAll("[data-gauge-mode]"));
  const syncModeButtons = () => modeButtons.forEach(btn => btn.classList.toggle("active", btn.dataset.gaugeMode === mode));
  syncModeButtons();

  const rect = form.getBoundingClientRect();
  const anchorRect = anchor ?? { left: window.innerWidth / 2, bottom: window.innerHeight / 2 };
  const left = clamp(anchorRect.left, 6, window.innerWidth - rect.width - 6);
  const top = clamp((anchorRect.bottom ?? anchorRect.top ?? 0) + 6, 6, window.innerHeight - rect.height - 6);
  const z = cssZoom(form);
  form.style.left = `${Math.round(left / z)}px`;
  form.style.top = `${Math.round(top / z)}px`;

  const readMax = () => Math.max(1, Math.round(Number(maxInput.value) || 0));
  const clampValue = () => {
    const max = readMax();
    valueInput.max = String(max);
    valueInput.value = String(clamp(Math.round(Number(valueInput.value) || 0), 0, max));
  };
  maxInput.addEventListener("input", clampValue);
  valueInput.addEventListener("input", clampValue);

  form.addEventListener("click", clickEvent => {
    const modeBtn = clickEvent.target.closest("[data-gauge-mode]");
    if (modeBtn) {
      mode = modeBtn.dataset.gaugeMode === BREAK_GAUGE_MODES.segmented ? BREAK_GAUGE_MODES.segmented : BREAK_GAUGE_MODES.smooth;
      syncModeButtons();
      return;
    }
    const action = clickEvent.target.closest("[data-gauge-action]")?.dataset.gaugeAction;
    if (action === "increase" || action === "decrease") {
      valueInput.value = String(Number(valueInput.value || 0) + (action === "increase" ? 1 : -1));
      clampValue();
    } else if (action === "remove") {
      closeBreakGaugeEditor();
      overlay?.clearBreakGauge(combatant);
    }
  });

  form.addEventListener("submit", async submitEvent => {
    submitEvent.preventDefault();
    const max = readMax();
    const value = clamp(Math.round(Number(valueInput.value) || 0), 0, max);
    closeBreakGaugeEditor();
    await overlay?.setBreakGauge(combatant, { max, value, mode });
  });

  const closeOnOutside = closeEvent => {
    if (form.contains(closeEvent.target)) return;
    closeBreakGaugeEditor();
  };
  const onKeyDown = keyEvent => {
    if (keyEvent.key === "Escape") closeBreakGaugeEditor();
  };
  window.setTimeout(() => {
    if (breakGaugeEditor?.element !== form) return;
    document.addEventListener("pointerdown", closeOnOutside);
    window.addEventListener("keydown", onKeyDown);
  }, 0);

  breakGaugeEditor = { element: form, closeOnOutside, onKeyDown };
  maxInput.focus();
  maxInput.select();
}

function getPortraitScaleCap(path) {
  if (!path) return 1;
  const cached = portraitQualityCache.get(path);
  if (cached) return cached.scaleCap;

  const pending = { scaleCap: 1, ready: false };
  portraitQualityCache.set(path, pending);
  loadPortraitScaleCap(path, pending);
  return pending.scaleCap;
}

async function loadPortraitScaleCap(path, entry) {
  try {
    const texture = await loadTexture(path, { fallback: FALLBACK_PORTRAIT });
    const baseTexture = texture?.baseTexture;
    if (baseTexture && globalThis.PIXI?.SCALE_MODES) {
      baseTexture.scaleMode = PIXI.SCALE_MODES.LINEAR;
      baseTexture.update?.();
    }
    const width = baseTexture?.realWidth ?? baseTexture?.width ?? texture?.width ?? 0;
    const height = baseTexture?.realHeight ?? baseTexture?.height ?? texture?.height ?? 0;
    const cap = computePortraitScaleCap(width, height);
    entry.scaleCap = cap;
    entry.ready = true;
    overlay?.renderSoon();
  } catch (_error) {
    entry.scaleCap = 1;
    entry.ready = true;
  }
}

function computePortraitScaleCap(width, height) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return 1;
  const pixels = width * height;
  if (pixels <= 0) return 1;
  const normalArea = PORTRAIT_MIN_PIXELS.normalWidth * PORTRAIT_MIN_PIXELS.normalHeight;
  const activeArea = PORTRAIT_MIN_PIXELS.activeWidth * PORTRAIT_MIN_PIXELS.activeHeight;
  const targetArea = Math.max(normalArea, activeArea);
  const ratio = Math.sqrt(pixels / targetArea);
  return clamp(ratio, 0.22, 1);
}

function canConfigurePortrait(actor) {
  if (!actor || !CONFIGURABLE_ACTOR_TYPES.has(actor.type)) return false;
  return game.user.isGM || actor.isOwner || actor.testUserPermission?.(game.user, "OWNER");
}

const PORTRAIT_MODES = ["normal", "expanded"];

// The rail animates two sets of CSS variables. Choose their saved crops by
// the actual strip boxes, keeping the original keys for the two main poses.
const portraitKey = new Map([
  [CARD_BOX.next, "next"], [CARD_BOX.delayed, "delayed"], [CARD_BOX.down, "down"],
  [CARD_BOX.bossExtra, "extra"], [CARD_BOX.activeBossExtra, "extraActive"]
]);
const portraitEdge = () => game.settings.get(MODULE_ID, SETTINGS.edge) === "left" ? "left" : "right";
const portraitBox = box => ({ w: box.strip + STRIP_BLEED, h: portraitHeight(box) });

function portraitCards(actor) {
  const badge = bossBadge(actor);
  const plain = !badge && railDecorFor({ actor })?.size === "boss";
  const boss = badge ?? (plain ? { tier: "greater" } : null);
  const cards = [
    { boss, label: "Normal", sub: "NormalCard" },
    ...(boss ? [] : [{ next: true, label: "Next" }]),
    { boss, active: true, label: "Expanded", sub: "ActiveCard" },
    ...(badge ? [{ boss, bossTurn: true, label: "Extra" }, { boss, bossTurn: true, active: true, label: "ExtraActive" }] : []),
    { boss, delayed: true, label: "Delayed" },
    { boss, defeated: true, label: "Down" }
  ];
  return cards.map(card => {
    const mode = card.active ? "expanded" : "normal";
    const boxes = stripBoxes(card);
    const box = boxes[mode];
    return { ...card, plain, boxes, box, mode, key: portraitKey.get(box) ?? mode };
  });
}

// Previous versions shared the resting and active crops across every size.
// Keep those pixels until a save separates the poses.
function storedPose(stored, key, mode) {
  return stored?.separate ? stored[key] : stored?.[mode];
}

const portraitSrc = actor => actor?.img || FALLBACK_PORTRAIT;

/**
 * The initiative panel in the sheet's Portrait Framing window
 * (core/portrait-panels.mjs). A frame written here (`v: 2`) fits the whole
 * picture inside the strip's art, holds the crop point at 50% and places the
 * art with a translate (core/portrait-crop.mjs), so it can sit anywhere and
 * zoom out past its own edges without being cut, and has no zoom at which
 * position stops meaning anything. Frames written before read as they were.
 */
function initiativePortraitPanel() {
  const automatic = async (actor, card, { detect = false, wait = false } = {}) => {
    const src = portraitSrc(actor);
    if (src !== FALLBACK_PORTRAIT && (detect || wait)) {
      if (detect) await faceLocator.forget(src);
      await faceLocator.request(src);
    }
    return (autoPortraitFrame(src, { edge: portraitEdge(), boxes: card.boxes }) ?? normalizePortraitFrame(null))[card.mode];
  };
  return {
    id: "initiative",
    label: "GLUNI.PortraitConfig.Panel",
    applies: canConfigurePortrait,
    surfaces: actor => portraitCards(actor).map(({ key, label, sub, box, mode }) => {
      const left = portraitEdge() === "left";
      const x = EYE_X * box.strip / (box.strip + STRIP_BLEED);
      return {
        key, label: `GLUNI.PortraitConfig.${label}`, sub: sub && `GLUNI.PortraitConfig.${sub}`,
        src: portraitSrc(actor), box: portraitBox(box),
        guide: { x: left ? 1 - x : x, y: EYE_FRAMES[box === CARD_BOX.normal ? "face" : mode].eyeLine },
        bleed: STRIP_BLEED / (box.strip + STRIP_BLEED), bleedLeft: left
      };
    }),
    async start(actor, key, img) {
      const card = portraitCards(actor).find(c => c.key === key);
      const { mode, box } = card;
      const stored = actor.getFlag(MODULE_ID, FLAGS.portraitFrame);
      const pose = storedPose(stored, key, mode);
      const set = isPortraitModeSet(stored, stored?.separate ? key : mode);
      const value = set ? normalizePortraitFrame({ v: stored.v, [mode]: pose })[mode] : await automatic(actor, card);
      if (set && stored.v !== 2) value.scale *= computePortraitScaleCap(img.w, img.h);
      return { crop: coverToCrop(value, img, portraitBox(box), { contain: value.fit === "contain" }), set };
    },
    async auto(actor, key, img, { detect = false } = {}) {
      const card = portraitCards(actor).find(c => c.key === key);
      const value = await automatic(actor, card, { detect, wait: true });
      return coverToCrop(value, img, portraitBox(card.box));
    },
    preview: (actor, key) => renderPortraitPreviewCard(portraitCards(actor).find(c => c.key === key), portraitSrc(actor), actor.name),
    paint(el, key, crop, img) {
      const card = el?.querySelector?.("[data-frame-preview]");
      if (!card) return;
      const box = { w: Number(card.dataset.frameWidth), h: Number(card.dataset.frameHeight) };
      const value = cropToCover(crop, img, box, { contain: true });
      card.setAttribute("style", renderSinglePortraitFrameStyle(card.dataset.framePreview, { ...value, fit: "contain", mk: portraitMaskK(img, box) }));
    },
    async save(actor, states) {
      const stored = actor.getFlag(MODULE_ID, FLAGS.portraitFrame);
      const frame = {};
      // Keep crops for currently hidden poses, e.g. an actor promoted to boss.
      for (const [box, key] of portraitKey) {
        const pose = storedPose(stored, key, box.foot ? "expanded" : "normal");
        if (stored?.v === 2 && pose && !states[key]) frame[key] = pose;
      }
      for (const { key, mode, box } of portraitCards(actor)) {
        const state = states[key];
        if (!state || state.auto) continue;
        const pose = storedPose(stored, key, mode);
        if (!state.touched && stored?.v === 2 && pose) { frame[key] = pose; continue; }
        if (!state.touched && stored?.v !== 2 && isPortraitModeSet(stored, mode)) {
          const old = normalizePortraitFrame(stored)[mode];
          const scale = old.scale * computePortraitScaleCap(state.img.w, state.img.h);
          const clips = scale < 1 || old.x < 0 || old.x > 100 || old.y < 0 || old.y > 100;
          if (clips) { frame[key] = { x: old.x, y: old.y, scale, tx: 0, ty: 0, fit: "cover" }; continue; }
        }
        const wrap = portraitBox(box);
        frame[key] = { ...cropToCover(state.crop, state.img, wrap, { contain: true }), mk: portraitMaskK(state.img, wrap) };
      }
      // One update, and a replacement rather than a merge: a card put back on
      // automatic loses its key, and a failed write loses nothing.
      const path = `flags.${MODULE_ID}.${FLAGS.portraitFrame}`;
      const O = globalThis.foundry?.data?.operators;
      const update = {};
      if (!Object.keys(frame).length) {
        if (stored === undefined) return;
        if (O?.ForcedDeletion) update[path] = new O.ForcedDeletion();
        else update[path.replace(/\.([^.]+)$/, ".-=$1")] = null;
      } else if (O?.ForcedReplacement) update[path] = O.ForcedReplacement.create({ v: 2, separate: true, ...frame });
      else update[path.replace(/\.([^.]+)$/, ".==$1")] = { v: 2, separate: true, ...frame };
      await actor.update(update);
      overlay?.broadcastRefresh();
    }
  };
}

/** One card, at the rail's own size, drawn with the rail's own markup. */
function renderPortraitPreviewCard(card, portrait, actorName) {
  const { mode, box, boss } = card;
  const wrap = portraitBox(box);
  const previewClasses = [
    "gluni-card",
    "gluni-card--frame-preview",
    card.next ? "gluni-card--next" : "",
    card.delayed ? "gluni-card--delayed" : "",
    card.defeated ? "gluni-card--defeated" : "",
    boss ? `gluni-card--boss gluni-card--boss-${boss.tier}` : "",
    card.plain ? "gluni-card--boss-plain" : "",
    card.bossTurn ? "gluni-card--boss-extra" : "",
    mode === "expanded" ? "gluni-card--active gluni-card--frame-preview-expanded" : "gluni-card--frame-preview-normal",
    "gluni-card--friendly"
  ].join(" ");

  return `
    <div class="gluni-portrait-dialog gluni-portrait-preview-host gluni-initiative--${portraitEdge()}">
      <article class="${previewClasses}" data-gluni-kind="${cardKind(card)}" data-frame-preview="${mode}" data-frame-width="${wrap.w}" data-frame-height="${wrap.h}">
        <div class="gluni-card-surface">
        <div class="gluni-card-slab" aria-hidden="true"></div>
        <div class="gluni-card-strip-bed" aria-hidden="true"></div>
        <div class="gluni-card-portrait-wrap">
          <img class="gluni-card-portrait" src="${escapeAttr(portrait)}" alt="${escapeAttr(actorName)}" draggable="false">
          <div class="gluni-card-glass" aria-hidden="true"></div>
        </div>
        <div class="gluni-card-accent" aria-hidden="true"></div>
        <div class="gluni-card-content">
          <div class="gluni-card-medal gluni-card-medal--friendly">${medallion("friendly")}</div>
          <div class="gluni-card-body"><h3>${escapeHTML(actorName)}</h3></div>
        </div>
        ${mode === "expanded" ? `<div class="gluni-card-sheen" aria-hidden="true"></div>` : ""}
        <span class="gluni-initiative-badge">18</span>
        <div class="gluni-card-kicker">${mode === "expanded" ? `<span class="gluni-active-tag">${localize("GLUNI.Controls.Turn").toUpperCase()}</span>` : ""}</div>
        </div>
      </article>
    </div>
  `;
}

function openAdhocInitiativeDialog({ combat, onCreate }) {
  const defaults = getAdhocDialogDefaults(combat);

  const DialogV2 = foundry.applications?.api?.DialogV2;
  if (!DialogV2) return;

  const dialog = new DialogV2({
    window: { title: localize("GLUNI.AdHoc.DialogTitle"), resizable: false },
    classes: ["gluni-adhoc-dialog"],
    position: { width: 420 },
    content: renderAdhocInitiativeDialog(defaults),
    buttons: [
      {
        action: "create",
        icon: "fa-solid fa-plus",
        label: localize("GLUNI.AdHoc.Create"),
        default: true,
        callback: async (event, button) => {
          const data = readAdhocInitiativeForm(button.form, combat);
          if (!data.name) {
            globalThis.ui?.notifications?.warn(localize("GLUNI.AdHoc.NameRequired"));
            return false;
          }
          await onCreate(data);
        }
      }
    ]
  });
  // DialogV2 only honours a `render` option for its static confirm/prompt/wait
  // helpers; a directly-constructed one never calls it, so wire listeners off
  // the render promise.
  dialog.render({ force: true }).then(() => activateAdhocInitiativeDialog(dialog.element));
}

function getAdhocDialogDefaults(combat) {
  const currentInitiative = Number(combat?.combatant?.initiative);
  return {
    name: localize("GLUNI.AdHoc.DefaultName"),
    initiative: Number.isFinite(currentInitiative) ? currentInitiative : 10,
    round: Math.max(1, Number(combat?.round) || 1),
    lifecycle: ADHOC_LIFECYCLE.persistent,
    type: ADHOC_DEFAULT_TYPE,
    visibility: VISIBILITY.visible,
    icon: ADHOC_TYPES[ADHOC_DEFAULT_TYPE].icon
  };
}

function renderAdhocInitiativeDialog(defaults) {
  return `
    <div class="gluni-adhoc-form" autocomplete="off">
      <label class="gluni-adhoc-field">
        <span>${localize("GLUNI.AdHoc.Name")}</span>
        <input type="text" name="name" value="${escapeAttr(defaults.name)}" required>
      </label>
      <div class="gluni-adhoc-row">
        <label class="gluni-adhoc-field">
          <span>${localize("GLUNI.AdHoc.Initiative")}</span>
          <input type="number" name="initiative" value="${escapeAttr(defaults.initiative)}" step="0.01">
        </label>
        <label class="gluni-adhoc-field">
          <span>${localize("GLUNI.AdHoc.Round")}</span>
          <input type="number" name="round" value="${escapeAttr(defaults.round)}" min="1" step="1" data-adhoc-round>
        </label>
      </div>
      <div class="gluni-adhoc-row">
        <label class="gluni-adhoc-field">
          <span>${localize("GLUNI.AdHoc.Lifecycle")}</span>
          <select name="lifecycle" data-adhoc-lifecycle>
            <option value="${ADHOC_LIFECYCLE.persistent}" selected>${localize("GLUNI.AdHoc.Persistent")}</option>
            <option value="${ADHOC_LIFECYCLE.oneShot}">${localize("GLUNI.AdHoc.OneShot")}</option>
          </select>
        </label>
        <label class="gluni-adhoc-field">
          <span>${localize("GLUNI.AdHoc.TypeLabel")}</span>
          <select name="type">
            ${Object.entries(ADHOC_TYPES).map(([type, config]) => `
              <option value="${escapeAttr(type)}" data-icon="${escapeAttr(config.icon)}" ${type === defaults.type ? "selected" : ""}>${localize(config.label)}</option>
            `).join("")}
          </select>
        </label>
      </div>
      <label class="gluni-adhoc-field">
        <span>${localize("GLUNI.AdHoc.Icon")}</span>
        <div class="gluni-adhoc-icon-input">
          <i class="${escapeAttr(defaults.icon)}" data-adhoc-icon-preview aria-hidden="true"></i>
          <input type="text" name="icon" value="${escapeAttr(defaults.icon)}" list="gluni-adhoc-icons">
        </div>
        <datalist id="gluni-adhoc-icons">
          ${ADHOC_ICON_CHOICES.map(icon => `<option value="${escapeAttr(icon)}"></option>`).join("")}
        </datalist>
      </label>
      <label class="gluni-adhoc-field">
        <span>${localize("GLUNI.AdHoc.Visibility")}</span>
        <select name="visibility">
          <option value="${VISIBILITY.visible}" selected>${localize("GLUNI.Controls.Visible")}</option>
          <option value="${VISIBILITY.mystery}">${localize("GLUNI.Controls.Mystery")}</option>
          <option value="${VISIBILITY.hidden}">${localize("GLUNI.Controls.Hidden")}</option>
        </select>
      </label>
    </div>
  `;
}

function activateAdhocInitiativeDialog(html) {
  const root = getHTMLElement(html);
  const form = root?.querySelector(".gluni-adhoc-form") ?? root;
  if (!form) return;

  const typeSelect = form.querySelector('[name="type"]');
  const iconInput = form.querySelector('[name="icon"]');
  const iconPreview = form.querySelector("[data-adhoc-icon-preview]");
  const lifecycleSelect = form.querySelector("[data-adhoc-lifecycle]");
  const roundInput = form.querySelector("[data-adhoc-round]");
  const updatePreview = () => {
    if (!iconPreview || !iconInput) return;
    iconPreview.className = normalizeAdhocIcon(iconInput.value);
  };
  const updateLifecycle = () => {
    if (!roundInput || !lifecycleSelect) return;
    roundInput.disabled = lifecycleSelect.value !== ADHOC_LIFECYCLE.oneShot;
  };

  typeSelect?.addEventListener("change", () => {
    const selected = typeSelect.selectedOptions?.[0];
    if (selected?.dataset.icon && iconInput) iconInput.value = selected.dataset.icon;
    updatePreview();
  });
  iconInput?.addEventListener("input", updatePreview);
  lifecycleSelect?.addEventListener("change", updateLifecycle);
  updatePreview();
  updateLifecycle();
}

function readAdhocInitiativeForm(html, combat) {
  const el = getHTMLElement(html);
  const form = el instanceof HTMLFormElement ? el : (el?.closest?.("form") ?? el?.querySelector?.("form") ?? el);
  const data = new FormData(form);
  return normalizeAdhocPayload({
    name: data.get("name"),
    initiative: data.get("initiative"),
    round: data.get("round"),
    lifecycle: data.get("lifecycle"),
    type: data.get("type"),
    visibility: data.get("visibility"),
    icon: data.get("icon")
  }, combat);
}

function normalizeAdhocPayload(data, combat) {
  const fallback = getAdhocDialogDefaults(combat);
  const type = ADHOC_TYPES[data?.type] ? data.type : fallback.type;
  const initiative = Number(data?.initiative);
  const round = Math.max(1, Math.round(Number(data?.round) || fallback.round));
  const lifecycle = ADHOC_LIFECYCLE_MODES.has(data?.lifecycle) ? data.lifecycle : fallback.lifecycle;
  const visibility = ADHOC_VISIBILITY_MODES.has(data?.visibility) ? data.visibility : fallback.visibility;
  const name = String(data?.name ?? fallback.name).trim();

  return {
    name: name || fallback.name,
    initiative: Number.isFinite(initiative) ? initiative : fallback.initiative,
    round,
    lifecycle,
    type,
    visibility,
    icon: normalizeAdhocIcon(data?.icon ?? ADHOC_TYPES[type].icon)
  };
}

function normalizeAdhocIcon(value) {
  const icon = String(value ?? "").trim();
  if (ADHOC_ICON_CHOICES.includes(icon)) return icon;
  const classes = icon.split(/\s+/).filter(Boolean);
  const hasFamily = classes.some(className => /^fa-(solid|regular|brands)$/.test(className));
  const hasIcon = classes.some(className => /^fa-[a-z0-9-]+$/i.test(className) && !/^fa-(solid|regular|brands)$/i.test(className));
  if (hasFamily && hasIcon && classes.every(className => /^fa-[a-z0-9-]+$/i.test(className))) return classes.join(" ");
  return ADHOC_TYPES[ADHOC_DEFAULT_TYPE].icon;
}

function getAdhocData(combatant) {
  const value = combatant?.getFlag?.(MODULE_ID, FLAGS.adhoc);
  if (!value || typeof value !== "object") return null;

  const type = ADHOC_TYPES[value.type] ? value.type : ADHOC_DEFAULT_TYPE;
  const config = ADHOC_TYPES[type];
  const name = String(value.name || combatant.name || localize("GLUNI.AdHoc.DefaultName")).trim();
  const lifecycle = ADHOC_LIFECYCLE_MODES.has(value.lifecycle) ? value.lifecycle : ADHOC_LIFECYCLE.persistent;
  const round = Math.max(1, Math.round(Number(value.round) || 1));

  return {
    type,
    name,
    label: localize(config.label),
    icon: normalizeAdhocIcon(value.icon ?? config.icon),
    disposition: config.disposition,
    lifecycle,
    round,
    oneShot: lifecycle === ADHOC_LIFECYCLE.oneShot
  };
}

function isAdhocCombatant(combatant) {
  return Boolean(getAdhocData(combatant));
}

function shouldShowAdhocOnRound(combatant, round) {
  const adhoc = getAdhocData(combatant);
  return !adhoc?.oneShot || adhoc.round === round;
}

function isDueOneShotAdhoc(combatant, round) {
  const adhoc = getAdhocData(combatant);
  return Boolean(adhoc?.oneShot && adhoc.round === round);
}

function getAdhocActorType() {
  const actorConfig = globalThis.CONFIG?.Actor ?? {};
  const types = new Set([
    ...Object.keys(actorConfig.typeLabels ?? {}),
    ...Object.keys(actorConfig.dataModels ?? {}),
    ...Object.keys(game.system?.model?.Actor ?? {})
  ]);
  for (const type of ["npc", "character", "pc", "creature"]) {
    if (types.has(type)) return type;
  }
  return types.values().next().value ?? "npc";
}

async function confirmAdhocDelete(combatant) {
  const name = getAdhocData(combatant)?.name ?? combatant?.name ?? localize("GLUNI.AdHoc.DefaultName");
  const DialogV2 = foundry.applications?.api?.DialogV2;
  if (typeof DialogV2?.confirm === "function") {
    return DialogV2.confirm({
      window: { title: localize("GLUNI.AdHoc.Delete") },
      content: `<p>${formatLocalized("GLUNI.AdHoc.DeleteConfirm", { name: escapeHTML(name) })}</p>`,
      modal: true,
      rejectClose: false
    });
  }

  return window.confirm(formatLocalized("GLUNI.AdHoc.DeleteConfirm", { name }));
}

/**
 * A GM's hand-set frame for the actor; failing that, the eye band placed from the suite's face
 * locator; failing that (the art has not been analysed yet), null, which leaves the stylesheet's
 * default band in charge.
 */
function getPortraitFrame(actor, portrait = actor?.img, frameFor = {}) {
  const saved = actor?.getFlag?.(MODULE_ID, FLAGS.portraitFrame);
  const stored = saved?.separate ? {
    v: 2,
    normal: saved[portraitKey.get(frameFor.boxes?.normal) ?? "normal"],
    expanded: saved[portraitKey.get(frameFor.boxes?.expanded) ?? "expanded"]
  } : saved;
  if (!stored || typeof stored !== "object") return autoPortraitFrame(portrait, frameFor);
  const own = normalizePortraitFrame(stored);
  if (PORTRAIT_MODES.every(mode => isPortraitModeSet(stored, mode))) return own;
  // The Portrait Framing window set one card and left the other automatic:
  // that one is the eye band, or the stylesheet's band until it lands.
  const auto = autoPortraitFrame(portrait, frameFor) ?? clonePortraitFrameDefaults();
  const entry = auto.auto ? faceLocator.peek(portrait) : null;
  const frame = { v: 2, composed: true, mask: {} };
  for (const mode of PORTRAIT_MODES) {
    if (isPortraitModeSet(stored, mode)) frame[mode] = own[mode];
    else {
      // Restated in the hand-set card's form (contain, translate), so the turn
      // change tweens one kind of frame into the same kind.
      const box = frameFor.boxes?.[mode] ?? (mode === "expanded" ? CARD_BOX.active : CARD_BOX.normal);
      const wrap = { w: box.strip + STRIP_BLEED, h: portraitHeight(box) };
      const img = entry?.w > 0 && entry?.h > 0 ? { w: entry.w, h: entry.h } : null;
      if (!img) {
        frame[mode] = { ...auto[mode] };
        if (auto.mask?.[mode]) frame.mask[mode] = auto.mask[mode];
        continue;
      }
      const from = auto[mode];
      const to = { ...cropToCover(coverToCrop(from, img, wrap), img, wrap, { contain: true }), fit: "contain", mk: portraitMaskK(img, wrap) };
      frame[mode] = to;
      const m = auto.mask?.[mode];
      if (m) {
        // The same point on screen, in the new frame's own box.
        const screen = (p, l) => p + from.scale * (l - p);
        const local = (s, t) => 50 + (s - 50 - t) / to.scale;
        frame.mask[mode] = { x: Math.round(local(screen(from.x, m.x), to.tx) * 10) / 10, y: Math.round(local(screen(from.y, m.y), to.ty) * 10) / 10 };
      }
    }
  }
  return frame;
}

/**
 * The boss mask's radii are a share of the portrait's own box, and the box is
 * scaled with the art. A contain fit draws the picture smaller in that box and
 * scales it up further, so its radii are shrunk by the ratio of the two fits to
 * fade the same face on screen as a cover fit does.
 */
function portraitMaskK(img, box) {
  const contain = Math.min(box.w / img.w, box.h / img.h), cover = Math.max(box.w / img.w, box.h / img.h);
  return cover > 0 ? Math.round((contain / cover) * 1e6) / 1e6 : 1;
}

/** Is this card's frame hand-set? Older frames set both cards; a `v: 2` frame names each one it sets. */
function isPortraitModeSet(stored, mode) {
  if (!stored || typeof stored !== "object") return false;
  if (stored.v !== 2) return true;
  return !!stored[mode] && typeof stored[mode] === "object";
}

const autoFramePending = new Set();

/**
 * The eye band for a piece of art (cutline.mjs `eyeFrames`): on the eyes when the locator found
 * them, on the head when it found only that, on the whole image for a ring token, and across the
 * top of the art when it found nothing. Null until the image has been analysed; the tracker
 * re-renders when that lands, whatever it found, because every answer has a frame of its own.
 */
function autoPortraitFrame(portrait, frameFor = {}) {
  if (!portrait || portrait === FALLBACK_PORTRAIT) return null;
  const entry = faceLocator.peek(portrait);
  if (entry === undefined) {
    if (!autoFramePending.has(portrait)) {
      autoFramePending.add(portrait);
      faceLocator.request(portrait).then(found => {
        autoFramePending.delete(portrait);
        if (found) overlay?.renderSoon();
      });
    }
    return null;
  }
  const frames = eyeFrames(entry, { ...frameFor, dpr: Math.max(1, Number(globalThis.devicePixelRatio) || 1) });
  return frames ? { ...frames, auto: true } : null;
}

const PORTRAIT_FRAME_PROPS = ["x", "y", "scale", "tx", "ty", "mk"];

function normalizePortraitFrame(value) {
  const frame = clonePortraitFrameDefaults();
  if (!value || typeof value !== "object") return frame;

  for (const mode of ["normal", "expanded"]) {
    const source = value[mode];
    if (!source || typeof source !== "object") continue;
    for (const property of PORTRAIT_FRAME_PROPS) {
      frame[mode][property] = normalizePortraitValue(property, source[property] ?? frame[mode][property]);
    }
  }
  if (value.v === 2) {
    frame.v = 2;
    // A window frame fits the whole picture inside the art (contain).
    for (const mode of ["normal", "expanded"]) {
      if (value[mode] && typeof value[mode] === "object") frame[mode].fit = value[mode].fit === "cover" ? "cover" : "contain";
    }
  }

  return frame;
}

function normalizePortraitValue(property, value) {
  const number = Number(value);
  const fallback = property === "scale" || property === "mk" ? 1 : property === "tx" || property === "ty" ? 0 : 50;
  const safeValue = Number.isFinite(number) && ((property !== "scale" && property !== "mk") || number > 0) ? number : fallback;
  const limits = PORTRAIT_FRAME_LIMITS[property];
  return clamp(safeValue, limits.min, limits.max);
}

/**
 * Where a hand-set frame (`v: 2`) puts the boss mask: on the portrait's own
 * box, before its translate and scale, at the point drawn in the strip's
 * middle, so the mask stays on the art the GM framed there.
 */
function portraitMaskOf(value) {
  const at = (p, t) => Math.round((p + (50 - p - t) / (value.scale || 1)) * 10) / 10;
  return { x: at(value.x, value.tx ?? 0), y: at(value.y, value.ty ?? 0) };
}

function renderPortraitFrameStyle(frame) {
  // An eye frame is computed, not typed: it skips the hand-set limits; so does
  // a frame already put together from a hand-set card and an eye band.
  const value = frame?.auto || frame?.composed ? frame : normalizePortraitFrame(frame);
  const parts = [];
  for (const [mode, state] of [["normal", "normal"], ["expanded", "active"]]) {
    const card = value[mode];
    const mask = frame?.mask?.[mode] ?? (card.fit === "contain" ? portraitMaskOf(card) : null);
    if (mask) parts.push(`--gluni-portrait-${state}-mask-x: ${mask.x}%;`, `--gluni-portrait-${state}-mask-y: ${mask.y}%;`);
    parts.push(...portraitModeStyle(state, card));
  }
  return parts.join(" ");
}

function portraitModeStyle(state, value) {
  return [
    `--gluni-portrait-${state}-fit: ${value.fit === "contain" ? "contain" : "cover"};`,
    `--gluni-portrait-${state}-mask-k: ${value.mk ?? 1};`,
    `--gluni-portrait-${state}-x: ${value.x}%;`,
    `--gluni-portrait-${state}-y: ${value.y}%;`,
    `--gluni-portrait-${state}-scale: ${value.scale};`,
    `--gluni-portrait-${state}-tx: ${value.tx ?? 0}%;`,
    `--gluni-portrait-${state}-ty: ${value.ty ?? 0}%;`
  ];
}

/** One mode's frame on a preview card, which shows that mode in either state. */
function renderSinglePortraitFrameStyle(mode, values) {
  return renderPortraitFrameStyle({ v: 2, [mode]: values });
}

function clonePortraitFrameDefaults() {
  return {
    normal: { ...PORTRAIT_FRAME_DEFAULTS.normal },
    expanded: { ...PORTRAIT_FRAME_DEFAULTS.expanded }
  };
}

// ---------------------------------------------------------------------------
// Card portrait FX — a high-fidelity WebGL effect layer for the initiative
// cards. One shared PIXI renderer draws each affected card's procedural effect
// (break / dying only, to keep the GPU cost low) and blits it into a per-card
// 2D <canvas> that sits between the portrait and the card content. DOM still
// owns layout, text, glows and controls; this only touches the imagery layer.
// Everything is feature-detected and fails back to the CSS effects. The same
// FX_FRAG_* shaders also drive the token break/delay overlays.
// ---------------------------------------------------------------------------

// Supersample factor for the procedural card FX. Shader-generated crack edges
// can't be smoothed by MSAA, so we render larger and let the blit downsample.
/**
 * The card effects' colours, read off the tracker root.
 *
 * WebGL cannot read a custom property, so the shaders take float triples. A
 * skin states its card colours as `--gluni-fx-*` on its own scoped root
 * (styles/initiative-aegis.css); probing `:root` would miss them, because they
 * are declared on `#gluni-initiative[data-gl-skin=…]`, not on the document. Any
 * key a skin does not state keeps the Etched value from ACTIVE_SHADER_PALETTE.
 */
const CARD_FX_VARS = Object.freeze({
  breakAmber: "--gluni-fx-break", breakHot: "--gluni-fx-break-hot",
  veinBase: "--gluni-fx-vein", veinHot: "--gluni-fx-vein-hot",
  mysteryA: "--gluni-fx-mystery-a", mysteryB: "--gluni-fx-mystery-b",
  tyrantBase: "--gluni-fx-tyrant-deep", tyrantMid: "--gluni-fx-tyrant", tyrantHot: "--gluni-fx-tyrant-hot"
});

export function cssColorToFloat(value) {
  const text = String(value ?? "").trim();
  let match = /^#([0-9a-f]{3}|[0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(text);
  if (match) {
    let hex = match[1];
    if (hex.length === 3) hex = hex.replace(/./g, c => c + c);
    return [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  }
  match = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(text);
  if (match) return [match[1], match[2], match[3]].map(n => clamp(Number(n) / 255, 0, 1));
  return null;
}

function cardFxPalette(root) {
  const palette = { ...ACTIVE_SHADER_PALETTE };
  if (!root?.isConnected) return palette;
  let style;
  try { style = getComputedStyle(root); } catch { return palette; }
  for (const [key, name] of Object.entries(CARD_FX_VARS)) {
    const rgb = cssColorToFloat(style.getPropertyValue(name));
    if (rgb) palette[key] = rgb;
  }
  return palette;
}

class CardFXManager {
  constructor() {
    this.supported = false;
    this._initTried = false;
    this.renderer = null;
    this.sprite = null;
    this.filters = {};
    this.entries = new Map();   // combatantId -> { canvas, ctx, mode, seed, impact, t0 }
    this.ticking = false;
    // Runs for as long as any card is broken or dying, often a whole combat, so
    // its time is attributed to this feature while the budget profiles. The wrapper
    // only measures; the 30fps cap and the rAF cadence are unchanged.
    this.tickFn = Budget.measure("initiative", this._tick.bind(this));
    // The overlay that owns the rail, set on the first sync(). Read only for
    // magicMoveLive, so the tick can tell a resting card from a morphing one.
    this.host = null;
    // Canvas -> its last laid-out CSS size, delivered by a ResizeObserver.
    // Reading clientWidth/clientHeight in the tick instead would force a layout
    // of the whole dirty rail once per FX card per tick, interleaved with the
    // magic move's own writes. Observer callbacks run after layout, so they are
    // free; the cost is that a brand-new canvas has no size for one frame.
    this._sizes = new WeakMap();
    // Canvases whose backing store this manager has actually sized. A fresh
    // <canvas> reports 300x150, not 0, so there is no other way to tell an
    // un-allocated one from a sized one — and a new FX card must still be
    // allocated on its first tick even if a move is in flight.
    this._allocated = new WeakSet();
    this._ro = null;
    // These effects are slow (a break glow / a dying creep); 30fps is visually
    // identical to 60 and halves the per-frame PIXI render + canvas blit cost.
    this._frameMs = 1000 / 30;
    this._lastDraw = 0;
    this._warmHandle = null;
    // The renderer's context is registered with the suite's surface registry
    // (core/gl-surfaces.mjs) once it exists. `_held` is the registry's pause:
    // while set, nothing restarts the loop but resume(). `_root` is the rail
    // the FX canvases live in, which is what the registry watches.
    this.surface = null;
    this._held = false;
    this._root = null;
    this._watched = null;
  }

  // The element whose visibility gates the loop: the rail holding the FX
  // canvases while any card carries an effect, else nothing. Not one card's
  // canvas — a single card scrolled off the rail would freeze every other one.
  _surfaceElement() {
    return this.entries.size && this._root?.isConnected ? this._root : null;
  }

  _attachSurface() {
    if (this.surface) return;
    this.surface = Surfaces.register({
      id: "initiative-card-fx",
      element: () => this._surfaceElement(),
      pause: () => { this._held = true; this._stop(); },
      resume: () => { this._held = false; if (this.entries.size) this._start(); },
      release: () => this._release(),
      restore: () => this._restore()
    });
  }

  // One PIXI renderer (its own canvas and context), with every filter program
  // compiled into it by a throwaway draw. The filters and the sprite are not
  // tied to a context, so a restore after a release rebuilds only this.
  _buildRenderer() {
    this.renderer = new PIXI.Renderer({ width: 256, height: 160, backgroundAlpha: 0, antialias: true });
    // Force each filter's GLSL program to compile now. Otherwise the program
    // compiles lazily on the first frame a card is broken/dying/mystery, stalling
    // the main thread exactly when the break/dying transition should be smooth.
    try {
      this.sprite.width = 4;
      this.sprite.height = 4;
      for (const f of Object.values(this.filters)) {
        this.sprite.filters = [f];
        this.renderer.render(this.sprite);
      }
      this.sprite.filters = null;
    } catch { /* compiles on demand if the warm-up render fails */ }
  }

  // Registry: no FX tick has used the context for the policy's `glRelease`
  // seconds. Free it outright; `supported` stays true, so cards keep their FX
  // canvases and the next tick's use() rebuilds behind them.
  _release() {
    this._stop();
    const renderer = this.renderer;
    this.renderer = null;
    if (!renderer) return;
    const gl = renderer.gl;
    try { renderer.destroy(true); } catch { /* best-effort cleanup */ }
    try { if (gl && !gl.isContextLost?.()) gl.getExtension("WEBGL_lose_context")?.loseContext(); } catch { /* best-effort cleanup */ }
  }

  // Registry: the first use() after a release, from inside the tick about to
  // draw. A context that cannot come back sends the cards to the CSS fallback.
  _restore() {
    if (this.renderer || !this.supported) return;
    try {
      this._buildRenderer();
    } catch (err) {
      console.warn(`${MODULE_ID} | Card portrait FX could not be rebuilt, falling back to CSS`, err);
      this.renderer = null;
      this.supported = false;
      this.clear();
      overlay?.renderSoon();
    }
  }

  // Whether cards should carry an FX canvas at all. True until the renderer has
  // been tried and failed, so markup does not depend on whether it exists yet.
  get available() {
    if (this._initTried) return this.supported;
    return Boolean(globalThis.PIXI?.Renderer && globalThis.PIXI?.Filter && globalThis.PIXI?.Sprite);
  }

  // Builds the renderer (and compiles its four programs) at the next idle
  // moment instead of on the frame that first needs it — that frame is usually
  // a guard break or a turn change, the two moments least able to absorb a
  // context creation and a synchronous GLSL compile.
  warmSoon() {
    if (this._initTried || this._warmHandle || !this.available) return;
    const run = () => { this._warmHandle = null; this.ensureRenderer(); };
    this._warmHandle = typeof requestIdleCallback === "function"
      ? { idle: requestIdleCallback(run, { timeout: 4000 }) }
      : { timer: window.setTimeout(run, 1500) };
  }

  ensureRenderer() {
    if (this._initTried) return this.supported;
    this._initTried = true;
    if (this._warmHandle) {
      if (this._warmHandle.idle) cancelIdleCallback(this._warmHandle.idle);
      else window.clearTimeout(this._warmHandle.timer);
      this._warmHandle = null;
    }
    try {
      if (!globalThis.PIXI?.Renderer || !globalThis.PIXI?.Filter || !globalThis.PIXI?.Sprite) return false;
      this.sprite = new PIXI.Sprite(PIXI.Texture.WHITE);
      const S = cardFxPalette(this.paletteRoot);
      const mk = (frag, extra) => {
        const uniforms = { uTime: 0, uSeed: 0, uAspect: 1, uClipCircle: 0, uThick: 0.09, uTexel: 0, uImpact: [0.65, 0.34], ...extra };
        const f = new PIXI.Filter(undefined, frag, uniforms);
        f.padding = 0;
        return f;
      };
      this.filters = {
        break:    mk(FX_FRAG_BREAK,    { uBreakAmber: [...S.breakAmber], uBreakHot: [...S.breakHot] }),
        dying:    mk(FX_FRAG_DYING,    { uVeinBase:   [...S.veinBase],   uVeinHot:  [...S.veinHot]  }),
        scramble: mk(FX_FRAG_SCRAMBLE, { uMysteryA:   [...S.mysteryA],   uMysteryB: [...S.mysteryB] }),
        dread:    mk(FX_FRAG_TYRANT,    { uTyrantBase:  [...S.tyrantBase],  uTyrantMid: [...S.tyrantMid], uTyrantHot: [...S.tyrantHot], uIntensity: 1 })
      };
      this._buildRenderer();
      this.supported = true;
      this._attachSurface();
    } catch (err) {
      console.warn(`${MODULE_ID} | Card portrait FX unavailable, falling back to CSS`, err);
      this.supported = false;
      this.renderer = null;
    }
    return this.supported;
  }

  _ensureObserver() {
    if (this._ro || typeof ResizeObserver !== "function") return this._ro;
    this._ro = new ResizeObserver((records) => {
      for (const rec of records) {
        const box = rec.contentRect;
        this._sizes.set(rec.target, { cw: box.width, ch: box.height });
      }
    });
    return this._ro;
  }

  _observe(canvas) {
    try { this._ensureObserver()?.observe(canvas); } catch { /* observer optional */ }
  }

  _unobserve(canvas) {
    if (!canvas) return;
    try { this._ro?.unobserve(canvas); } catch { /* already gone */ }
  }

  // Reconcile the live FX canvases in the DOM after each overlay render.
  sync(root, host) {
    if (host) this.host = host;
    if (root) this._root = root;
    if (!root || !this.available) { this.clear(); return; }
    const canvases = root.querySelectorAll(".gluni-card-portrait-fx");
    if (!canvases.length) { this.clear(); return; }
    // First card that needs an effect before the idle warm-up got to it. The
    // context and its compiles are paid after this frame has gone out rather
    // than inside the render that is putting the card on screen; the canvas is
    // transparent until then, so the card shows its portrait for that frame.
    if (!this._initTried) {
      this._pendingSync ||= requestAnimationFrame(() => window.setTimeout(() => {
        this._pendingSync = null;
        // Could not make a context: re-render so the cards take the CSS
        // fallback (they were drawn expecting a canvas).
        if (this.ensureRenderer()) this.sync(root, host);
        else overlay?.renderSoon();
      }, 0));
      return;
    }
    const seen = new Set();
    canvases.forEach(cv => {
      const card = cv.closest(".gluni-card");
      // Key by the per-card rail key, not the combatant id: the same combatant
      // can appear on more than one card (e.g. the active turn plus a next-round
      // preview), and each instance needs its own effect entry.
      const key = card?.dataset.gluniKey || card?.dataset.combatantId;
      const mode = cv.dataset.fx;
      if (!key || !this.filters[mode]) return;
      seen.add(key);
      const prev = this.entries.get(key);
      if (prev && prev.canvas === cv && prev.mode === mode) {
        prev.intensity = Number(cv.dataset.fxIntensity) || 1;
        return;
      }
      // New or replaced canvas (the rail rebuilds innerHTML each render): keep
      // the seed/impact stable so the effect doesn't re-randomize, and only
      // reset the clock when the effect type actually changed.
      let canvas = cv;
      let ctx;
      if (prev && prev.mode === mode && prev.ctx) {
        // Same card, same effect, new node. Put the OLD canvas back into the
        // rebuilt card rather than adopting the new one: its 2D context, its
        // allocated bitmap and its observed size all survive the rebuild, so
        // the first tick after a turn change neither re-allocates a backing
        // store nor draws a frame of nothing.
        cv.replaceWith(prev.canvas);
        canvas = prev.canvas;
        ctx = prev.ctx;
        canvas.dataset.fxIntensity = cv.dataset.fxIntensity ?? "1";
      } else {
        if (prev) this._unobserve(prev.canvas);
        ctx = cv.getContext("2d");
        this._observe(cv);
      }
      this.entries.set(key, {
        canvas,
        ctx,
        mode,
        seed: prev?.seed ?? Math.random() * 100,
        intensity: Number(cv.dataset.fxIntensity) || 1,
        impact: prev?.impact ?? [0.42 + Math.random() * 0.36, 0.18 + Math.random() * 0.42],
        t0: prev && prev.mode === mode ? prev.t0 : performance.now()
      });
    });
    for (const id of [...this.entries.keys()]) {
      if (seen.has(id)) continue;
      this._unobserve(this.entries.get(id)?.canvas);
      this.entries.delete(id);
    }
    this._repointSurface();
    if (this.entries.size && !this.ticking) this._start();
    else if (!this.entries.size) this._stop();
  }

  // Point the registry at the rail when effects appear, and at nothing once
  // they are gone — left on a rail that is then torn down, the observer would
  // report it off-screen and pause the next effect's first frames.
  _repointSurface() {
    if (!this.surface) return;
    const el = this._surfaceElement();
    if (el === this._watched) return;
    this._watched = el;
    this.surface.observe();
  }

  clear() {
    for (const entry of this.entries.values()) this._unobserve(entry.canvas);
    this.entries.clear();
    this._stop();
    this._repointSurface();
  }

  _start() {
    if (this.ticking) return;
    // A hold the registry has already lifted (visible and not paused) is stale.
    if (this._held && this.surface && !this.surface.paused && this.surface.visible) this._held = false;
    if (this._held) return;
    this.ticking = true;
    requestAnimationFrame(this.tickFn);
  }

  _stop() {
    this.ticking = false;
  }

  _tick() {
    if (!this.ticking) return;
    const now = performance.now();
    // Throttle the actual GPU work to ~30fps while still riding rAF (which the
    // browser pauses for us when the tab is hidden).
    if (now - this._lastDraw < this._frameMs) {
      requestAnimationFrame(this.tickFn);
      return;
    }
    this._lastDraw = now;
    // Rebuilds a context the registry released while no effect was drawing, so
    // an effect that arrives after a release still renders. False means nobody
    // can see the rail: stop, and let the registry's resume() restart the loop.
    if (this.surface && !this.surface.use()) {
      this._held = true;
      this.ticking = false;
      return;
    }
    if (!this.renderer) { this.ticking = false; return; }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // While the magic move owns the rail the surfaces resize every frame, so
    // honouring each new size would reallocate a backing store per card per
    // tick for the length of the move. The CSS box stretches the existing
    // bitmap instead; the size is picked up on the first tick after the settle.
    const moveLive = !!this.host?.magicMoveLive;
    for (const entry of this.entries.values()) {
      const cv = entry.canvas;
      if (!cv.isConnected || !entry.ctx) continue;
      const size = this._sizes.get(cv);
      // No observation yet (a brand-new canvas, or no ResizeObserver): fall
      // back to measuring, which is the pre-observer behaviour.
      const cw = size ? size.cw : cv.clientWidth;
      const ch = size ? size.ch : cv.clientHeight;
      if (!cw || !ch) continue;
      const pw = Math.max(1, Math.round(cw * dpr));
      const ph = Math.max(1, Math.round(ch * dpr));
      if ((cv.width !== pw || cv.height !== ph) && !(moveLive && this._allocated.has(cv))) {
        // Resizing the backing store resets the 2D context to its defaults
        // (smoothing quality "low"), so reapply the high-quality downscale
        // filter every time we resize — including the first frame.
        cv.width = pw; cv.height = ph;
        this._allocated.add(cv);
        entry.ctx.imageSmoothingEnabled = true;
        entry.ctx.imageSmoothingQuality = "high";
      }
      // Render the procedural FX at a supersample factor and downsample on blit.
      // MSAA can't smooth shader-generated edges (the cracks), so this is what
      // actually de-aliases them; the cards are small so the extra fragments are
      // cheap. rw/rh are the true render resolution we sample the field at.
      // Draw at whatever the backing store actually is: during a move that is
      // the pre-move allocation, not pw/ph.
      const bw = cv.width, bh = cv.height;
      const rw = Math.max(1, Math.round(bw * FX_SUPERSAMPLE));
      const rh = Math.max(1, Math.round(bh * FX_SUPERSAMPLE));
      try {
        // Grow the shared renderer to the largest entry only; never shrink it.
        // Differently-sized entries then render into the top-left corner and we
        // blit just that region, so we avoid a resize() (render-target realloc)
        // on every entry every frame.
        if (this.renderer.width < rw || this.renderer.height < rh) {
          this.renderer.resize(Math.max(this.renderer.width, rw), Math.max(this.renderer.height, rh));
        }
        const filter = this.filters[entry.mode];
        filter.uniforms.uTime = (now - entry.t0) / 1000;
        filter.uniforms.uSeed = entry.seed;
        filter.uniforms.uAspect = rw / rh;
        filter.uniforms.uTexel = 1 / rh;
        if (entry.mode === "break") filter.uniforms.uImpact = entry.impact;
        if (entry.mode === "dread") filter.uniforms.uIntensity = entry.intensity;
        this.sprite.width = rw;
        this.sprite.height = rh;
        this.sprite.filters = [filter];
        this.renderer.render(this.sprite);
        entry.ctx.clearRect(0, 0, bw, bh);
        entry.ctx.drawImage(this.renderer.view, 0, 0, rw, rh, 0, 0, bw, bh);
      } catch { /* leave the canvas transparent; the portrait shows through */ }
    }
    if (this.ticking) requestAnimationFrame(this.tickFn);
  }

  // Updates the live filter colour uniforms from the active shader palette so
  // existing break/dying/scramble cards repaint in the new theme on the next tick.
  // The palette is probed off the tracker root, not :root: a skin remaps the
  // card colours on that scoped element (see cardFxPalette).
  notifyThemeChange(root = this.paletteRoot) {
    if (root) this.paletteRoot = root;
    if (!this.supported) return;
    const S = cardFxPalette(this.paletteRoot);
    const set = (filter, key, value) => { if (filter?.uniforms) filter.uniforms[key] = [...value]; };
    set(this.filters.break,    "uBreakAmber", S.breakAmber);
    set(this.filters.break,    "uBreakHot",   S.breakHot);
    set(this.filters.dying,    "uVeinBase",   S.veinBase);
    set(this.filters.dying,    "uVeinHot",    S.veinHot);
    set(this.filters.scramble, "uMysteryA",   S.mysteryA);
    set(this.filters.scramble, "uMysteryB",   S.mysteryB);
    set(this.filters.dread,    "uTyrantBase",  S.tyrantBase);
    set(this.filters.dread,    "uTyrantMid",   S.tyrantMid);
    set(this.filters.dread,    "uTyrantHot",   S.tyrantHot);
  }

  destroy() {
    this.clear();
    this.surface?.dispose();
    this.surface = null;
    try { this.renderer?.destroy(); } catch {}
    this.renderer = null;
    this.supported = false;
  }
}


/**
 * The rail's own cards for these combatants, rendered by the rail into a
 * body-level layer and left for the caller to place. combat-intro lays them out
 * for its sort and hands the nodes back through HANDOFF_HOOK, so the arrival
 * morphs the very cards that are on screen: same markup, skin, disposition,
 * face framing and visibility rules as the rail. A card this user may not see
 * is left out. Card effects are not driven here, so their canvases are dropped.
 *
 * @returns {{layer: HTMLElement, cards: Array<{combatantId: string, owner: string|null, ghost: HTMLElement, card: HTMLElement}>, width: number, scale: number}|null}
 */
export function presentCards(combatId, ids = [], { ranked = false } = {}) {
  const rail = overlay;
  const combat = rail?.getCombatById?.(combatId);
  if (!rail || !combat) return null;
  const settings = rail.getRenderSettings();
  // The size the rail draws its cards at, so the hand-off lands on it: the
  // shell's own scale (the initiative's interface scale times the fit) when a
  // rail is on screen, else the interface scale alone. Read off the rail, not
  // <html>, which carries only the global scale and not this feature's own.
  const shell = rail.root?.querySelector(".gluni-shell");
  const scale = shell?.offsetWidth ? drawnScale(shell) : railUiScale(rail.root);
  if (ranked && combat.started) {
    // Reinforcements join an existing turn. Walk the same visible cycle
    // as the live rail, preserving hidden, delayed and wrapped turns.
    const { normal, delayed } = rail.buildViewModel(combat, { ...settings, showAll: true });
    const wanted = new Set(ids);
    const rows = [...normal, ...delayed].filter(row => wanted.has(row.id));
    return presentModels(rail, rows, { edge: settings.edge, skin: currentSkin(), scale });
  }
  const models = [];
  for (const id of ids) {
    const combatant = combat.combatants.get(id);
    if (!combatant) continue;
    const model = rail.buildCombatantCard(combatant, {
      key: `present:${id}`, active: ranked && !models.length, next: ranked && models.length === 1,
      delayed: false, roundOffset: 0, displayRound: Number(combat.round) || 1
    });
    if (model) models.push({ ...model, owner: turnMarker(combatant)?.owner ?? null });
  }
  return presentModels(rail, models, { edge: settings.edge, skin: currentSkin(), scale, ranked });
}

/** Lay out only the cards already visible on this client. The preview uses
 * the same call with fixture models and no Foundry combat document. */
export function presentModels(rail, models, { edge = "right", skin = DEFAULT_SKIN, scale = 1, ranked = false } = {}) {
  const layer = document.createElement("div");
  layer.className = `gluni-initiative gluni-initiative--${edge} gluni-card-ghost-layer gluni-card-ghost-layer--present`;
  layer.setAttribute("aria-hidden", "true");
  layer.dataset.glSkin = skin;
  layer.inert = true;
  const cards = [];
  let width = CARD_BOX.normal.w;
  for (const row of models) {
    const model = ranked ? { ...row, active: !cards.length, next: cards.length === 1 } : row;
    const boxes = stripBoxes({ ...model, boss: model.boss ?? (model.decor?.size === "boss" ? {} : null) });
    const box = model.active ? boxes.expanded : boxes.normal;
    width = Math.max(width, box.w);
    const ghost = document.createElement("div");
    ghost.className = "gluni-card-ghost gluni-card-ghost--present";
    ghost.style.width = `${box.w}px`;
    ghost.innerHTML = rail.renderCombatantCard(model);
    const card = ghost.querySelector(".gluni-card");
    if (!card) continue;
    card.querySelectorAll("canvas").forEach(node => node.remove());
    layer.appendChild(ghost);
    // A boss's extra turn names the turn it echoes, so the sort can fly it out of the boss.
    cards.push({ combatantId: model.id, owner: model.owner ?? model.bossTurn?.owner ?? null, ghost, card });
  }
  document.body.appendChild(layer);
  return { layer, cards, width, scale, edge };
}

/** The combat-intro feature's API, reached through the suite (never imported). */
function combatIntroApi() {
  return game.modules?.get?.(MODULE_ID)?.api?.features?.["combat-intro"] ?? null;
}

/** The world's skin id, always valid. Safe before the setting exists. */
export function currentSkin() {
  try { return skinOf(game.settings.get(MODULE_ID, SETTINGS.skin)); } catch { return DEFAULT_SKIN; }
}

/**
 * Every element this feature puts on <body> carries the skin, so a scoped skin
 * sheet can match splashes, ghosts and menus as well as the rail itself.
 */
function mountOnBody(element) {
  element.dataset.glSkin = currentSkin();
  document.body.appendChild(element);
  return element;
}

function getHTMLElement(value) {
  if (!value) return null;
  if (value instanceof HTMLElement) return value;
  if (value[0] instanceof HTMLElement) return value[0];
  if (value.element instanceof HTMLElement) return value.element;
  if (value.element?.[0] instanceof HTMLElement) return value.element[0];
  return null;
}

export function getCombatantTokenObject(combatant) {
  if (!combatant) return null;
  if (combatant.token?.object) return combatant.token.object;

  const tokenId = combatant.token?.id ?? combatant.tokenId;
  const sceneId = combatant.scene?.id ?? combatant.token?.parent?.id;
  const tokens = globalThis.canvas?.tokens?.placeables ?? [];

  return tokens.find(token => {
    const document = token.document;
    if (sceneId && document?.parent?.id !== sceneId) return false;
    if (tokenId && document?.id === tokenId) return true;
    return !tokenId && combatant.actor?.id && token.actor?.id === combatant.actor.id;
  }) ?? null;
}

// While our cinematic turn ring is active we hide Foundry v13's built-in turn
// marker so the two don't stack under the active token. We only suppress it when
// OUR ring is actually drawing (module enabled + turn marker on + combat running),
// so turning our ring off restores the native one. This hides the rendered object
// rather than mutating the world setting, so it's fully reversible.
function shouldSuppressNativeTurnMarker() {
  try {
    return Boolean(
      overlay?.enabled &&
      game.combat?.started &&
      game.settings.get(MODULE_ID, SETTINGS.turnMarkerEnabled)
    );
  } catch { return false; }
}

function getNativeTurnMarkers(token) {
  const markers = [];
  if (token?.turnMarker) markers.push(token.turnMarker);
  for (const child of token?.children ?? []) {
    if (child && child !== token.turnMarker && /TurnMarker/.test(child.constructor?.name ?? "")) {
      markers.push(child);
    }
  }
  return markers;
}

function hideNativeTurnMarker(token) {
  // Every token refresh comes through here, so the cheap questions go first: only a turn's token has a marker.
  if (!token || !game.combat?.started) return;
  const markers = getNativeTurnMarkers(token);
  if (!markers.length || !shouldSuppressNativeTurnMarker()) return;
  for (const marker of markers) {
    try { marker.visible = false; marker.renderable = false; } catch {}
  }
}

// Re-evaluate every token: hide native markers while suppressing, or ask Foundry
// to redraw them (so the native marker returns) once we stop.
function refreshNativeTurnMarkerSuppression() {
  const tokens = globalThis.canvas?.tokens?.placeables ?? [];
  const suppress = shouldSuppressNativeTurnMarker();
  for (const token of tokens) {
    if (suppress) hideNativeTurnMarker(token);
    else { try { token.renderFlags?.set?.({ refreshTurnMarker: true }); } catch {} }
  }
}


/**
 * The rail's break gauge and Broken, for the features that build on them
 * (Solo Monsters, docs/SOLO.md). Reached through the suite api, never by
 * import. Reads work anywhere; every write is a GM's and goes through the same
 * overlay methods the rail's own buttons call, so a gauge emptied here breaks
 * the guard exactly as one emptied in the gauge editor does.
 */
export const railApi = Object.freeze({
  refresh: () => overlay?.renderSoon(),
  breakGauge: (combatant) => getBreakGaugeState(combatant),
  guardBroken: (combatant) => Boolean(getGuardBreakState(combatant)),
  setBreakGauge: async (combatant, data) => overlay?.setBreakGauge(combatant, data),
  clearBreakGauge: async (combatant) => overlay?.clearBreakGauge(combatant),
  applyGuardBreak: async (combatant) => overlay?.applyGuardBreak(combatant),
  clearGuardBreak: async (combatant) => overlay?.clearGuardBreak(combatant),
});
