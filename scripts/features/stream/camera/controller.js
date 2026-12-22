import { getActiveCombatant, getCombatants, getCombatantToken, getRunningSceneCombat } from "../combat-utils.js";
import { CAMERA_MODES, HOOKS, MODULE_ID, SCENE_VIEW_MODES, STREAM_COMMANDS, isStreamSceneFlagChange } from "../constants.js";
import { getCameraSettings } from "../settings.js";
import { requestCommand } from "../director-auth.mjs";
import { isPartyToken, isVisibleToken, targetsOfToken, unionTokens, visibleTokens } from "../token-utils.js";
import {
  centeredPosition,
  clamp,
  clampView,
  fitScale,
  paddedFrame,
  getCanvasView,
  getSceneBounds,
  getViewportSize,
  isBoundsInView,
  isCanvasInteractionBusy,
  NO_PADDING,
  tokenBounds,
  unionBounds
} from "./framing.js";
import { CameraMotion } from "./motion.js";
import { Suite } from "../../../core/registry.mjs";
import { RP_SPEAKING_HOOK } from "../../../core/rp-mode.mjs";
import { coverView } from "../../../core/util.mjs";

/**
 * Shot framing (docs/adr/0028-theatre-cuts-the-scene-background.md). While Theatre runs on the
 * scene, the broadcast holds the on-air Shot filling the screen about its focus point, the view
 * every client is put on after a Cut, and an auto-reframe (a token moving, a combat turn) puts it
 * back there rather than chasing tokens. A director who takes the camera (an explicit reframe)
 * releases the hold until the next cue: each Cut or Hold frames the Shot again. Theatre is never
 * imported from stream: the guard reads the registry and the scene flags directly, so either
 * feature stays independently switchable.
 */
const THEATRE_FEATURE = "theatre";
const THEATRE_FLAG = "th.enabled";
const THEATRE_STATE = "th.state";
const THEATRE_SHOTS = "th.shots";
/** The cue a director took the camera on: `{ sceneId, seq }`. */
let theatreReleased = null;

function theatreRunning() {
  try {
    return Suite.enabled(THEATRE_FEATURE) && !!canvas?.scene?.getFlag?.(MODULE_ID, THEATRE_FLAG);
  } catch {
    return false;
  }
}

function theatreCueSeq() {
  const seq = Math.trunc(Number(canvas?.scene?.getFlag?.(MODULE_ID, THEATRE_STATE)?.cue?.seq));
  return Number.isFinite(seq) ? seq : 0;
}

/** Did this scene update write Theatre's state (a cue)? A Hold or a Return redraws nothing, so nothing else reframes. */
function theatreCueChange(changes) {
  const flags = changes?.flags?.[MODULE_ID];
  if (!flags || typeof flags !== "object") return false;
  return Object.keys(flags).some(k => {
    const key = k.replace(/^(==|-=)/, "");
    if (key === THEATRE_STATE || key.startsWith(`${THEATRE_STATE}.`) || key === "th.==state") return true;
    if (key !== "th") return false;
    const th = flags[k];
    return !!th && typeof th === "object" && Object.keys(th).some(t => t.replace(/^(==|-=)/, "") === "state");
  });
}

/** True while Theatre runs and no director has taken the camera since the last cue. */
function theatreHoldsCamera() {
  if (!theatreRunning()) return false;
  const r = theatreReleased;
  return !(r && r.sceneId === canvas.scene.id && r.seq === theatreCueSeq());
}

/** The on-air Shot's focus point (Limbo keeps the one it left from). Read off the raw flags. */
function theatreFocus() {
  const state = canvas.scene.getFlag(MODULE_ID, THEATRE_STATE) ?? {};
  const id = state.shotId ?? state.limbo?.from ?? null;
  const shots = canvas.scene.getFlag(MODULE_ID, THEATRE_SHOTS);
  const list = Array.isArray(shots) ? shots : shots && typeof shots === "object" ? Object.values(shots) : [];
  return list.find(s => s?.id === id)?.focus ?? {};
}

/**
 * The token Roleplay Chat marks as speaking, when the world lets the camera follow it, else null. Read
 * through the suite api so neither feature imports the other; any failure there is "nobody". A
 * disabled Roleplay Chat never learns of a speaker, so its api answers null.
 */
function speakingToken() {
  try {
    const token = game.modules.get(MODULE_ID)?.api?.features?.["roleplay-chat"]?.speakingToken?.({ forCamera: true });
    return token?.document ? token : null;
  } catch {
    return null;
  }
}

const REFRAME_DEBOUNCE_MS = 100;
const MAX_INTERACTION_RETRIES = 120;
/**
 * A spotlight move whose destination already sits inside this central share of the screen just pans.
 * Anything further out flies: zoom out, cross, zoom back in.
 */
const SPOTLIGHT_GLIDE_ZONE = 0.5;

export class CameraController {
  #explicitSceneMode = null;

  constructor(streamMode, tokenTracking) {
    this.streamMode = streamMode;
    this.tokenTracking = tokenTracking;
    this.motion = new CameraMotion();
    this.queued = null;
    this.queuedFrame = null;
    this.queuedTimeout = null;
    this.busyRetries = 0;
  }

  registerHooks() {
    Hooks.on("canvasReady", () => this.#resetShot());
    Hooks.on("canvasTearDown", () => this.#cancelShot());
    /**
     * Camera work never runs from `preUpdateToken`. That hook is part of the document update workflow
     * that Foundry's movement pipeline drives, and mutating the canvas transform from inside it fights
     * the live drag/ruler interaction that issued the move, which can cancel the movement outright.
     * Reframing therefore only reacts to committed updates, always off the hook's own call stack, so
     * the module can never stop a token from moving.
     */
    Hooks.on("updateToken", (doc, changes) => {
      if (doc.parent && doc.parent.id !== canvas?.scene?.id) return;
      if (!hasTokenFrameChange(changes)) return;
      this.scheduleReframe({ immediate: hasTokenPositionChange(changes) });
    });
    Hooks.on("createToken", () => this.scheduleReframe());
    Hooks.on("deleteToken", () => this.scheduleReframe());
    Hooks.on("targetToken", () => this.scheduleReframe({ immediate: true }));
    Hooks.on("combatStart", () => this.scheduleReframe());
    Hooks.on("combatRound", () => this.scheduleReframe());
    Hooks.on("combatTurn", () => this.scheduleReframe());
    Hooks.on("combatTurnChange", () => this.scheduleReframe());
    Hooks.on("createCombat", () => this.scheduleReframe());
    Hooks.on("updateCombat", () => this.scheduleReframe());
    Hooks.on("deleteCombat", () => this.scheduleReframe());
    Hooks.on("updateCombatant", () => this.scheduleReframe());
    Hooks.on("createCombatant", () => this.scheduleReframe());
    Hooks.on("deleteCombatant", () => this.scheduleReframe());
    Hooks.on(HOOKS.trackedTokensChanged, () => this.scheduleReframe());
    // The GM started or stopped voicing a token: a group shot widens to take the speaker in.
    Hooks.on(RP_SPEAKING_HOOK, () => this.scheduleReframe());
    // Marking a token dead from its HUD only adds a status effect; nothing writes `combatant.defeated`.
    Hooks.on("applyTokenStatusEffect", () => this.scheduleReframe());
    Hooks.on(HOOKS.settingsChanged, key => {
      if (key === "cameraSettings") {
        this.#constrainCurrent();
        this.scheduleReframe({ force: true });
      }
    });
    Hooks.on("updateScene", (scene, changes) => {
      if (scene.id === canvas?.scene?.id && (isStreamSceneFlagChange(changes) || "width" in changes || "height" in changes || "background" in changes || theatreCueChange(changes))) this.scheduleReframe({ force: true });
    });
    Hooks.on(HOOKS.streamModeChanged, () => this.#resetShot());
    Hooks.on(HOOKS.restoreToggled, () => this.#resetShot());
  }

  #cancelShot() {
    this.#explicitSceneMode = null;
    this.motion.stop();
    if (this.queuedFrame != null) cancelAnimationFrame(this.queuedFrame);
    if (this.queuedTimeout != null) window.clearTimeout(this.queuedTimeout);
    this.queuedFrame = this.queuedTimeout = this.queued = null;
    this.busyRetries = 0;
  }

  #resetShot() {
    this.#cancelShot();
    this.#constrainCurrent();
    this.scheduleReframe({ animate: false, force: true });
  }

  // Manual and empty tracking groups can hold indefinitely without a new destination.
  #constrainCurrent() {
    if (!this.streamMode.active || this.streamMode.restoreVisible || !canvas?.ready) return;
    const current = getCanvasView();
    const safe = clampView(current, getCameraSettings());
    if (safe.x !== current.x || safe.y !== current.y || safe.scale !== current.scale) canvas.pan(safe);
  }

  requestReframe(payload = {}) {
    requestCommand(STREAM_COMMANDS.reframe, { force: true, explicit: true, ...payload });
  }

  /**
   * Queue subject changes outside the document update. Only a change of camera ownership or
   * limits can correct the existing view synchronously.
   */
  scheduleReframe(options = {}) {
    if (!this.streamMode.active || this.streamMode.restoreVisible) return;
    return this.#enqueueReframe(options);
  }

  #enqueueReframe(options) {
    this.queued = mergeReframeOptions(this.queued, options);
    if (this.queuedFrame || this.queuedTimeout) {
      if (!this.queued.immediate && !this.queued.force) return;
      window.clearTimeout(this.queuedTimeout);
      this.queuedTimeout = null;
      if (this.queuedFrame) return;
    }
    if (this.queued.immediate || this.queued.force) return this.#queueFrame();
    this.queuedTimeout = window.setTimeout(() => {
      this.queuedTimeout = null;
      this.#queueFrame();
    }, REFRAME_DEBOUNCE_MS);
  }

  /**
   * The queued reframe runs detached from whatever scheduled it, so nothing is left to observe its
   * result. Failures are logged here rather than surfacing as an unhandled rejection, which is how a
   * broken reframe could otherwise look like a camera that simply never moved.
   */
  #queueFrame() {
    if (this.queuedFrame) return;
    this.queuedFrame = requestAnimationFrame(() => {
      this.queuedFrame = null;
      const options = this.queued ?? {};
      this.queued = null;
      Promise.resolve(this.reframe(options)).catch(error => console.error(`${MODULE_ID} | Camera reframe failed`, error));
    });
  }

  async reframe({ animate = true, force = false, explicit = false } = {}) {
    if (!canvas?.ready || !this.streamMode.active || this.streamMode.restoreVisible) return false;
    if (theatreRunning() && explicit) theatreReleased = { sceneId: canvas.scene.id, seq: theatreCueSeq() };
    if (theatreHoldsCamera()) return this.streamMode.active ? this.frameTheatreShot() : (this.motion.stop(), false);
    if (isCanvasInteractionBusy() && this.busyRetries < MAX_INTERACTION_RETRIES) {
      // A drag, ruler, or token placement is live on this client. Retry on the next frame instead of
      // moving the canvas out from under it, but give up waiting rather than stall the camera if an
      // interaction state never clears.
      this.busyRetries += 1;
      this.#enqueueReframe({ animate, force, explicit, immediate: true });
      return false;
    }
    this.busyRetries = 0;
    const settings = getCameraSettings();
    const mode = this.getEffectiveMode(settings);
    if (mode !== this.#explicitSceneMode) this.#explicitSceneMode = null;
    const frameScene = () => this.frameScene({ animate, viewMode: settings.sceneViewMode, settings });
    // A director's Reframe is the only move in Manual or an empty group. Unrelated updates
    // must let that move finish, but losing the subject of an automatic move must stop it.
    const hold = () => {
      if (explicit) {
        this.#explicitSceneMode = mode;
        return frameScene();
      }
      if (this.#explicitSceneMode !== mode) this.motion.stop();
      return false;
    };
    if (mode === CAMERA_MODES.manual) return hold();
    if (mode === CAMERA_MODES.scene) return frameScene();

    if (mode === CAMERA_MODES.spotlight) {
      const spotlightToken = this.getSpotlightToken(settings);
      if (spotlightToken) return this.frameSpotlight(spotlightToken, { animate, settings });
      // Spotlight frames one subject by design: its fallback leaves the speaker out too.
      const fallback = this.getTokensForMode(CAMERA_MODES.combatants, settings, { speaker: false });
      if (fallback.length) return this.frameTokenBounds(fallback, { animate, settings });
      if (!getRunningSceneCombat()) return frameScene();
      return hold();
    }

    const tokens = this.getTokensForMode(mode, settings);
    if (!tokens.length) return hold();
    return this.frameTokenBounds(tokens, { animate, settings });
  }

  /** Hold the on-air Shot filling the screen about its focus point (see theatreHoldsCamera). */
  frameTheatreShot() {
    this.motion.stop();
    // A cut still being drawn: the background on screen is the outgoing one, so keep its framing until the redraw.
    const state = canvas.scene.getFlag(MODULE_ID, THEATRE_STATE) ?? {};
    if (state.cue?.draws && state.drawn !== state.cue.seq) return false;
    const rect = canvas.dimensions?.sceneRect;
    const { width, height } = getViewportSize();
    const view = coverView(rect, { width, height }, theatreFocus());
    if (!view) return false;
    const now = getCanvasView();
    if (now && Math.abs(now.x - view.x) < 0.5 && Math.abs(now.y - view.y) < 0.5 && Math.abs(now.scale - view.scale) < 1e-4) return false;
    canvas.pan(view);
    return true;
  }

  getEffectiveMode(settings = getCameraSettings()) {
    return getRunningSceneCombat() ? settings.combatMode : settings.outOfCombatMode;
  }

  /**
   * Tokens to frame for a mode, plus whatever those tokens are currently targeting, so an attack across
   * the map keeps both ends of the action in the shot.
   */
  getTokensForMode(mode, settings = getCameraSettings(), { speaker = true } = {}) {
    const modeTokens = this.getModeTokens(mode, settings);
    const tokens = speaker ? this.withSpeaker(mode, modeTokens) : modeTokens;
    if (!tokens.length) return tokens;
    return unionTokens(tokens, this.getTargetTokens(tokens, settings));
  }

  /**
   * A group shot (party, tracked, combatants, active turn) takes in the token the GM is voicing, so
   * the stream never misses who is talking. Spotlight is one token by design, and Manual and Scene are
   * the director's: those keep their framing.
   */
  withSpeaker(mode, tokens) {
    if (![CAMERA_MODES.party, CAMERA_MODES.trackedToken, CAMERA_MODES.combatants, CAMERA_MODES.activeTurn].includes(mode)) return tokens;
    const speaker = speakingToken();
    if (!speaker || !isVisibleToken(speaker)) return tokens;
    return unionTokens(tokens, [speaker]);
  }

  getModeTokens(mode, settings) {
    switch (mode) {
      case CAMERA_MODES.party:
        return unionTokens(visibleTokens().filter(isPartyToken), this.getVisibleTrackedTokens());
      case CAMERA_MODES.trackedToken:
        return this.getVisibleTrackedTokens();
      case CAMERA_MODES.combatants: {
        const combat = getRunningSceneCombat();
        if (!combat) return [];
        const combatantTokens = getCombatants(combat)
          .filter(combatant => !(settings.excludeDefeated !== false && isDefeated(combatant)))
          .map(getCombatantToken)
          .filter(isVisibleToken);
        return unionTokens(combatantTokens, this.getVisibleTrackedTokens());
      }
      case CAMERA_MODES.activeTurn: {
        const combat = getRunningSceneCombat();
        if (!combat) return [];
        const activeTokens = [];
        const combatant = getActiveCombatant(combat);
        if (combatant && !(settings.excludeDefeated !== false && isDefeated(combatant))) {
          const token = getCombatantToken(combatant);
          if (isVisibleToken(token)) activeTokens.push(token);
        }
        return unionTokens(activeTokens, this.getVisibleTrackedTokens());
      }
      case CAMERA_MODES.spotlight: {
        const token = this.getSpotlightToken(settings);
        return token ? [token] : [];
      }
      default:
        return [];
    }
  }

  /**
   * The spotlight target is only ever the token of the combatant whose turn it is, and only while a
   * combat is running on the canvas scene. Tracked tokens are deliberately not unioned in: spotlight is
   * a single-token framing, so adding other tokens would pull the camera off the active token. Tokens
   * the active token is targeting are the one exception, handled in `frameSpotlight`.
   */
  getSpotlightToken(settings = getCameraSettings()) {
    const combat = getRunningSceneCombat();
    if (!combat) return null;
    const combatant = getActiveCombatant(combat);
    if (!combatant) return null;
    if (settings.excludeDefeated !== false && isDefeated(combatant)) return null;
    const token = getCombatantToken(combatant);
    if (!isVisibleToken(token)) return null;
    if (settings.spotlightPlayersOnly && !isPartyToken(token)) return null;
    return token;
  }

  getVisibleTrackedTokens() {
    return this.tokenTracking.getTrackedTokens().filter(isVisibleToken);
  }

  getTargetTokens(sources, settings = getCameraSettings()) {
    if (settings.includeTargets === false) return [];
    const sourceIds = new Set(sources.map(token => token?.document?.id).filter(Boolean));
    const targets = sources.flatMap(source => targetsOfToken(source))
      .filter(target => !sourceIds.has(target.document.id) && isVisibleToken(target));
    return unionTokens(targets);
  }

  frameScene({ animate = true, viewMode = SCENE_VIEW_MODES.fitBackground, settings = getCameraSettings() } = {}) {
    const bounds = getSceneBounds();
    if (!bounds) return false;
    const scale = fitScale(bounds, getViewportSize(), NO_PADDING, viewMode === SCENE_VIEW_MODES.fillBackground);
    return this.applyView(centeredPosition(bounds, scale), { animate, settings });
  }

  frameTokenBounds(tokens, { animate = true, settings = getCameraSettings() } = {}) {
    this.#explicitSceneMode = null;
    const subjects = unionBounds(tokens.map(tokenBounds).filter(Boolean));
    if (!subjects) return false;
    const viewport = getViewportSize();
    const { bounds, padding } = paddedFrame(subjects, settings, viewport);
    const min = Number(settings.minZoom) || 0.01;
    const max = Math.max(min, Number(settings.maxZoom) || min);
    const scale = clamp(fitScale(bounds, viewport, padding), min, max);
    return this.applyView(centeredPosition(bounds, scale, padding), {
      animate, settings, actor: tokens.length === 1 ? subjects : null
    });
  }

  /**
   * Spotlight framing normally ignores fit/fill bounds math entirely: the active token is centered and
   * the canvas is set to the configured spotlight zoom, so the operator gets the same framing distance
   * on every turn. When the active token is targeting something, the framing widens just far enough to
   * hold the token and its targets, never zooming in past the spotlight zoom and never past `minZoom`
   * on the way out.
   *
   * Spotlight is also the one mode that flies: when the token's destination is outside the central part
   * of the screen, the camera zooms out, crosses, and zooms back in rather than panning.
   */
  frameSpotlight(token, { animate = true, settings = getCameraSettings() } = {}) {
    this.#explicitSceneMode = null;
    const tokenFrame = tokenBounds(token);
    const boundsList = [tokenFrame, ...this.getTargetTokens([token], settings).map(tokenBounds)].filter(Boolean);
    const subjects = unionBounds(boundsList);
    if (!subjects) return false;

    const viewport = getViewportSize();
    const { bounds, padding } = paddedFrame(subjects, settings, viewport);
    let scale = spotlightZoom(settings);
    if (boundsList.length > 1) {
      scale = Math.max(Math.min(scale, fitScale(bounds, viewport, padding)), Number(settings.minZoom) || 0.01);
    }
    const flight = !isBoundsInView(tokenFrame, getCanvasView(), SPOTLIGHT_GLIDE_ZONE);
    return this.applyView(centeredPosition(bounds, scale, padding), { animate, settings, flight, actor: tokenFrame });
  }

  applyView(position, { animate = true, settings = getCameraSettings(), flight = false, actor = null } = {}) {
    try {
      let view = clampView(position, settings);
      // A distant target or asymmetric overlay margin must never displace the featured actor.
      if (actor && !isBoundsInView(actor, view)) view = clampView(centeredPosition(actor, view.scale), settings);
      if (!animate) return this.motion.snap(view);
      return this.motion.moveTo(view, { speed: settings.panSpeed, travelZoomOut: settings.travelZoomOut, flight });
    } catch (error) {
      console.warn(`${MODULE_ID} | Camera reframe failed`, error);
      return false;
    }
  }
}

function mergeReframeOptions(current, options) {
  const merged = { ...(current ?? {}), ...options };
  if (current) {
    merged.force = Boolean(current.force || options.force);
    merged.explicit = Boolean(current.explicit || options.explicit);
    merged.immediate = Boolean(current.immediate || options.immediate);
    merged.animate = current.animate === false || options.animate === false ? false : merged.animate;
  }
  return merged;
}

/**
 * Core's own test: the defeated flag, or the actor carrying the "dead" status a token HUD applies — which
 * never touches the flag. Reading only `defeated` kept framing a creature marked dead from its token.
 */
function isDefeated(combatant) {
  return Boolean(combatant?.isDefeated ?? combatant?.defeated);
}

function spotlightZoom(settings) {
  const zoom = Number(settings.spotlightZoom);
  return Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
}

function hasTokenPositionChange(changes = {}) {
  return "x" in changes || "y" in changes;
}

function hasTokenFrameChange(changes = {}) {
  return hasTokenPositionChange(changes) || "hidden" in changes || "width" in changes || "height" in changes;
}
