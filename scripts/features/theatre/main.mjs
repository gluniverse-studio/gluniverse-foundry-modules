/**
 * Theatre — lifecycle and cue playback. Every hook is registered here, from
 * onInit/onReady, never at import time, so a disabled feature is inert.
 *
 * The viewed scene decides everything: on canvasReady, if Theatre is running on
 * it (th.enabled), the overlay and the cover layer mount and every Shot is
 * preloaded; otherwise both are torn down. The scene itself is an ordinary
 * Foundry scene: a Cut writes its background (docs/adr/0028), and the camera
 * is everyone's own. After a Cut each client frames the new picture once
 * (`coverView`, about the Shot's focus point) and is free again.
 *
 * Playback. A cue is a write of th.state carrying { seq, at, kind, … } where
 * `at` is a SERVER time. Each client turns it into its own clock
 * (performance.now() + at − serverTime) and plays the two halves of its
 * transition (timeline.mjs): the OUT half covers the screen from that moment
 * (film black, closed bars, a still of this client's view, or Limbo); the IN
 * half uncovers it once the GM has marked the cue drawn (th.state.drawn) and
 * this client's canvas has finished redrawing. The redraw tears the canvas
 * down, so the overlay and the cover are KEPT mounted across it, and the
 * attach that follows reveals instead of settling. A client that sees a cue
 * for the first time on load, or later than TIMING.lateGrace after its start,
 * SETTLES: the end state, no animation.
 */

import { warn } from "../../core/const.mjs";
import { registerQuickProvider } from "../../core/quick-palette.mjs";
import { coverView } from "../../core/util.mjs";
import { motionScale } from "../../core/theme.mjs";
import { quickProvider } from "./quick.mjs";
import { FACES, LOAD_TIMEOUT, TIMING } from "./constants.mjs";
import { hasTitle, isHold, resolveFace, resolveHold, titleOf } from "./model.mjs";
import { coversWithStill, inHalf, outHalf, scaleHalf } from "./timeline.mjs";
import { defaultFace, HOOK_CHANGED, isTheatreScene, TheatreStore, touchedKeys } from "./store.mjs";
import { TitleOverlay } from "./overlay/title-overlay.mjs";
import { CoverLayer } from "./overlay/cover.mjs";
import { clearPreloads, preloadAll, whenReady } from "./preload.mjs";
import { needsMigration, startTheatre, stopTheatre } from "./scene-setup.mjs";
import {
  onGetSceneControlButtons, onRenderSceneControls, openWindow, registerKeybindings, toggleWindow,
} from "./controls.mjs";

/** @type {TitleOverlay|null} */
let overlay = null;
/** @type {CoverLayer|null} */
let cover = null;
/** The scene the layers are attached to. */
let attached = null;
/** Last cue seq this client has played (or settled) for `attached`. */
let lastSeq = null;
/** Bumped by every cue so a half still waiting can tell it was overtaken. */
let token = 0;
/** The scene this client last framed on attach (a reattach after a redraw does not frame again). */
let framedScene = null;
/**
 * A cut whose out-half has played and whose in-half waits for the redraw.
 * { sceneId, seq, drawn, minAt, reveal: () => void, timer }
 */
let pending = null;
/** A beat waiting on a timer (a Hold's cover, a reveal's minimum time). */
let beatTimer = null;

const now = () => performance.now();
const serverNow = () => game.time?.serverTime ?? Date.now();

const refreshControls = () => { try { ui.controls?.render({ reset: true }); } catch { /* not rendered yet */ } };
const emit = (store, detail) => Hooks.callAll(HOOK_CHANGED, store, detail);

const faceOf = (entry, config) => FACES[resolveFace(entry, config, defaultFace())];
const tagOf = (shot, config) => (config.tag && shot?.title ? shot.title : null);

/* ── This client's view ─────────────────────────────────────────────────── */

/**
 * A copy of what this client's canvas shows right now, as a canvas element,
 * or null. Rendered and copied in one task: a WebGL canvas without a preserved
 * drawing buffer reads back blank in any later one.
 */
function captureView() {
  try {
    const app = canvas?.app;
    const view = app?.view ?? app?.canvas ?? null;
    if (!app?.renderer || !view?.width || !view?.height) return null;
    app.renderer.render(app.stage);
    const c = document.createElement("canvas");
    c.width = view.width;
    c.height = view.height;
    c.getContext("2d").drawImage(view, 0, 0);
    return c;
  } catch (e) {
    warn("theatre | could not take a still of the view; this cut dips to black", e);
    return null;
  }
}

/** Frame a Shot's picture so it covers this screen, about its focus point. */
function frameShot(shot) {
  try {
    const rect = canvas?.dimensions?.sceneRect;
    if (!rect || !shot) return;
    const [w, h] = canvas.screenDimensions ?? [window.innerWidth, window.innerHeight];
    const v = coverView(rect, { width: w, height: h }, shot.focus);
    if (v) canvas.pan(v);
  } catch (e) { warn("theatre | could not frame the Shot", e); }
}

const nextFrames = (n = 2) => new Promise((resolve) => {
  const step = () => (--n <= 0 ? resolve() : requestAnimationFrame(step));
  requestAnimationFrame(step);
});

function clearBeat() {
  if (beatTimer) clearTimeout(beatTimer);
  beatTimer = null;
}

/** Run `fn` at performance.now() time `at`, unless a newer cue overtook it. */
function atTime(at, mine, fn) {
  clearBeat();
  const go = () => { beatTimer = null; if (mine === token) fn(); };
  const wait = at - now();
  if (wait <= 0) go(); else beatTimer = setTimeout(go, wait);
}

/* ── The reveal after a redraw ──────────────────────────────────────────── */

function dropPending() {
  if (pending?.timer) clearTimeout(pending.timer);
  pending = null;
}

/** Reveal the pending cut once the GM has drawn it, this canvas is ready and its cover has landed. */
function checkReveal(store) {
  const p = pending;
  if (!p) return;
  if (!p.drawn && store?.state.drawn === p.seq) p.drawn = true;
  if (!p.drawn) return;
  // v14 fires canvasReady while canvas.loading is still true: look again shortly.
  if (!canvas?.ready || canvas.loading) { atTime(now() + 50, p.token, () => checkReveal(TheatreStore.current)); return; }
  if (now() < p.minAt) { atTime(p.minAt, p.token, () => checkReveal(TheatreStore.current)); return; }
  revealPending();
}

function revealPending() {
  const p = pending;
  dropPending();
  try { p?.reveal(); } catch (e) { warn("theatre | reveal failed", e); }
}

/* ── Playing a cue ──────────────────────────────────────────────────────── */

/**
 * Play (or settle) the store's last cue on this client.
 * @param {TheatreStore} store
 */
async function playCue(store) {
  const state = store.state;
  const cue = state.cue;
  const mine = ++token;
  clearBeat();
  dropPending();
  if (!cue) return settleState(store);
  lastSeq = cue.seq;
  // Received late (or on load): show where it ended, animate nothing.
  if (serverNow() - cue.at > TIMING.lateGrace) return settleState(store);

  const k = motionScale();
  const config = store.config;
  // This client's clock for the cue's start, taken now, before any wait.
  const startAt = Math.max(now() + (cue.at - serverNow()), now());

  switch (cue.kind) {
    case "title": {
      const shot = store.onAir;
      if (!shot) return;
      overlay?.playTitle({ style: cue.style, title: titleOf(shot), face: faceOf(shot, config), tag: tagOf(shot, config) },
        { startAt, scale: k, hold: resolveHold(shot, config) });
      return;
    }
    case "line": {
      if (!cover?.hasLimbo) return settleState(store);
      cover.setLine(cue.text, { face: faceOf(store.shot(cue.holdId), config), scale: k });
      return;
    }
    case "hold": {
      const hold = store.shot(cue.holdId);
      if (cue.fromLimbo) {
        if (!cover?.hasLimbo) return settleState(store);
        cover.setLine(state.limbo?.line ?? "", { face: faceOf(isHold(hold) ? hold : null, config), scale: k });
        return;
      }
      return playIntoLimbo(store, cue, { startAt, k, mine, hold: isHold(hold) ? hold : null });
    }
    case "shot":
      return playCut(store, cue, { startAt, k, mine });
    default:
  }
}

/** A Hold from a Shot: cover, put Limbo up under the cover, reveal Limbo, ease the line in. */
function playIntoLimbo(store, cue, { startAt, k, mine, hold }) {
  const config = store.config;
  const limbo = store.state.limbo;
  const out = scaleHalf(outHalf(cue.style), k);
  const still = out.still ? captureView() : null;
  if (still) cover?.showStill(still);
  overlay?.playOut(out, { startAt, scale: k });
  const inn = scaleHalf(inHalf(cue.style, { toLimbo: true }), k);
  atTime(startAt + out.cover, mine, () => {
    // Nothing covering a still-style change (no still could be taken): fade Limbo up instead.
    const fade = out.still && !still;
    cover?.showLimbo({ hue: limbo?.hue, line: limbo?.line ?? "", face: faceOf(hold, config), scale: k, fade });
    const t0 = now();
    overlay?.playIn(inn, { style: cue.style, title: null, tag: null }, { startAt: t0, scale: k });
    if (cover?.hasStill) cover.reveal("still", inn.reveal, { startAt: t0 });
    if (inn.line) cover?.showLine({ at: inn.line.at, dur: inn.line.dur, startAt: t0 });
  });
}

/**
 * A cut to a Shot, from on air or from Limbo: cover, wait for the GM to draw
 * the picture and this canvas to redraw, frame the picture, reveal, title.
 */
function playCut(store, cue, { startAt, k, mine }) {
  const shot = store.shot(cue.shotId);
  if (!shot) return settleState(store);
  const config = store.config;
  let style = cue.style;
  let still = null;
  if (!cue.fromLimbo && cue.draws && coversWithStill(style)) {
    still = captureView();
    // No still, nothing to hide the redraw behind: this client dips to black instead.
    if (!still) style = "centre";
  }
  const out = scaleHalf(outHalf(style, { fromLimbo: cue.fromLimbo }), k);
  if (still) cover?.showStill(still);
  // Fallen back to black: the GM redraws at the still style's cover time (at once), so be black by then.
  overlay?.playOut(out, { startAt: style !== cue.style ? startAt - out.cover : startAt, scale: k });
  if (shot.src) whenReady(shot.src);

  const reveal = async () => {
    if (mine !== token) return;
    // Under black or closed bars, Limbo simply goes; a still-style cover is revealed off instead.
    if (!coversWithStill(style)) cover?.dropLimbo();
    if (cue.draws) {
      if (shot.src) await whenReady(shot.src);
      frameShot(shot);
      await nextFrames(2);
      if (mine !== token) return;
    }
    const inn = scaleHalf(inHalf(style, { hold: resolveHold(shot, config), letters: (shot.title ?? "").length, title: hasTitle(shot) }), k);
    const t0 = now();
    overlay?.playIn(inn, { style, title: titleOf(shot), face: faceOf(shot, config), tag: tagOf(shot, config) }, { startAt: t0, scale: k });
    if (cover?.hasStill) cover.reveal("still", inn.reveal, { startAt: t0 });
    else if (cover?.hasLimbo) cover.reveal("limbo", inn.reveal, { startAt: t0 });
  };

  pending = {
    sceneId: store.scene.id,
    seq: cue.seq,
    token: mine,
    drawn: !cue.draws || store.state.drawn === cue.seq,
    minAt: startAt + out.cover,
    reveal,
    timer: setTimeout(revealPending, (startAt - now()) + out.cover + 2 * LOAD_TIMEOUT),
  };
  checkReveal(store);
}

/**
 * Show what the state says is on screen, instantly: a client loading into a
 * Theatre scene, or one that missed cues. The last cue is never animated here.
 */
function settleState(store) {
  ++token;
  clearBeat();
  dropPending();
  const state = store.state;
  const config = store.config;
  lastSeq = state.cue?.seq ?? 0;
  cover?.dropStill();
  if (state.limbo) {
    const hold = store.shot(state.limbo.holdId);
    cover?.showLimbo({ hue: state.limbo.hue, line: state.limbo.line, face: faceOf(isHold(hold) ? hold : null, config), settle: true, scale: motionScale() });
    overlay?.settle({ tag: null });
  } else {
    cover?.dropLimbo();
    overlay?.settle({ tag: tagOf(store.onAir, config) });
  }
}

/* ── Attach / detach ────────────────────────────────────────────────────── */

function attachScene() {
  if (!canvas?.ready) return;   // mid-draw: canvasReady attaches
  const scene = canvas.scene;
  const on = !!scene && isTheatreScene(scene);
  const store = on ? TheatreStore.current : null;
  if (on && attached === scene) return;
  detachScene({ redraw: on && attached === scene });
  // A redraw kept the layers for a pending reveal; any other scene drops them.
  if (pending && (!on || pending.sceneId !== scene?.id)) { dropPending(); overlay?.unmount(); cover?.unmount(); }
  if (!on || !store) { framedScene = null; return; }
  attached = scene;
  overlay?.mount();
  cover?.mount();
  preloadAll(store.shots.map((s) => s.src));
  if (pending && store.state.cue?.seq !== pending.seq) {
    // A newer cue arrived while the canvas was torn down: it wins over the cut that was waiting.
    dropPending();
    playCue(store).catch((e) => warn("theatre | cue failed", e));
  } else if (pending) {
    lastSeq = pending.seq;
    checkReveal(store);
  } else {
    settleState(store);
    // The first time this client meets the scene, the picture on air fills its screen.
    if (framedScene !== scene.id && store.onAir) frameShot(store.onAir);
  }
  framedScene = scene.id;
  // A scene saved by an older build is moved once (active GM), then Stage is brought into line.
  if (game.user.isGM) {
    const migrate = needsMigration(scene) ? store.migrate() : Promise.resolve(false);
    migrate
      .then(() => store.syncStageLight())
      .catch((e) => warn("theatre | could not bring the scene up to date", e));
  }
  emit(store, { kind: "attach" });
  refreshControls();
}

/**
 * @param {{ redraw?: boolean }} [o]  redraw: the canvas is redrawing the same
 *   scene; a cut waiting on that redraw keeps the overlay and the cover.
 */
function detachScene({ redraw = false } = {}) {
  if (!attached) return;
  const keep = redraw && !!pending && pending.sceneId === attached.id;
  attached = null;
  lastSeq = null;
  if (!keep) {
    ++token;
    clearBeat();
    dropPending();
    overlay?.unmount();
    cover?.unmount();
  }
  clearPreloads();
  emit(null, { kind: "detach" });
  refreshControls();
}

function onUpdateScene(scene, changes) {
  if (scene !== canvas?.scene) return;
  const t = touchedKeys(changes);
  // The GM marked the pending cut drawn (this canvas may still be redrawing).
  if (pending && t.state && pending.sceneId === scene.id) checkReveal(TheatreStore.current);
  if (t.enabled || (!attached && isTheatreScene(scene)) || (attached && !isTheatreScene(scene))) {
    attachScene();
    if (t.enabled) return;
  }
  if (!attached || !t.any) return;
  const store = TheatreStore.current;
  if (!store) return;
  if (t.shots) preloadAll(store.shots.map((s) => s.src));
  const cue = store.state.cue;
  const fresh = !!cue && cue.seq !== lastSeq;
  if (fresh) playCue(store).catch((e) => warn("theatre | cue failed", e));
  else if (t.config && !pending) settleState(store);
  emit(store, { kind: "update", shots: t.shots, folders: t.folders, config: t.config, state: t.state, cue: fresh });
}

/* ── Lifecycle ──────────────────────────────────────────────────────────── */

export function onInit() {
  registerKeybindings();
  registerQuickProvider(quickProvider);
  Hooks.on("getSceneControlButtons", onGetSceneControlButtons);
  Hooks.on("renderSceneControls", onRenderSceneControls);
}

export function onReady() {
  overlay = new TitleOverlay({ root: document.body });
  cover = new CoverLayer({ root: document.body });
  Hooks.on("canvasReady", () => attachScene());
  Hooks.on("canvasTearDown", () => detachScene({ redraw: true }));
  Hooks.on("updateScene", (scene, changes) => {
    try { onUpdateScene(scene, changes); } catch (e) { warn("theatre | updateScene", e); }
  });
  if (canvas?.ready) attachScene();
}

/** The GM's default typeface changed: an open window redraws its specimens, a resting Limbo its line. */
export function applyFace() {
  const store = attached ? TheatreStore.current : null;
  if (!store) return;
  if (!pending) settleState(store);
  emit(store, { kind: "update", config: true });
}

/* ── Public api ─────────────────────────────────────────────────────────── */

const withStore = (fn) => (...a) => {
  const s = TheatreStore.current;
  return s ? fn(s, ...a) : Promise.resolve(null);
};

export const api = {
  get store() { return TheatreStore.current; },
  TheatreStore,
  HOOK_CHANGED,
  isTheatreScene,
  start: (scene = canvas?.scene) => startTheatre(scene),
  stop: (scene = canvas?.scene) => stopTheatre(scene),
  cue: withStore((s, c) => s.cue(c)),
  play: withStore((s, id, o) => s.play(id, o)),
  next: withStore((s) => s.next()),
  prev: withStore((s) => s.prev()),
  reannounce: withStore((s) => s.reannounce()),
  hold: withStore((s, id) => s.hold(id ?? null)),
  ret: withStore((s) => s.ret()),
  line: withStore((s, text) => s.line(text)),
  toggleWindow,
  openWindow,
  get overlay() { return overlay; },
  get cover() { return cover; },
};
