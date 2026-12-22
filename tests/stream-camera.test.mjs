import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { CameraController } from "../scripts/features/stream/camera/controller.js";
import { clampView, isBoundsInView, tokenBounds } from "../scripts/features/stream/camera/framing.js";
import { installPanGuard } from "../scripts/features/stream/camera/pan-guard.js";
import { registerMotionEngine, unregisterMotionEngine } from "../scripts/features/stream/motion/engine.js";
import { HOOKS } from "../scripts/features/stream/constants.js";
import { getCameraSettings } from "../scripts/features/stream/settings.js";

let settings, mode, controller, tick, hooks;
beforeEach(t => {
  settings = { paddingPercent: 10, paddingGridSpaces: 2 };
  mode = { active: true, restoreVisible: false };
  hooks = new Map();
  globalThis.Hooks = {
    on(name, fn) { if (!hooks.has(name)) hooks.set(name, []); hooks.get(name).push(fn); },
    off() {}
  };
  class Canvas {
    ready = true;
    grid = { size: 100 };
    app = {
      renderer: { screen: { width: 1600, height: 900 } },
      ticker: { deltaMS: 20, add(fn) { tick = fn; }, remove() { tick = null; } }
    };
    dimensions = {
      width: 6000, height: 4000, scale: { min: 0.1, max: 3 },
      sceneRect: { x: 500, y: 300, width: 4000, height: 2400 }
    };
    stage = { pivot: { x: 2500, y: 1500 }, scale: { x: 1 } };
    frames = [];
    _constrainView({ x = this.stage.pivot.x, y = this.stage.pivot.y, scale = this.stage.scale.x }) {
      return { x, y, scale: Math.min(3, scale) };
    }
    pan(position) {
      const view = this._constrainView(position);
      this.frames.push(view);
      this.stage.pivot = { x: view.x, y: view.y };
      this.stage.scale.x = view.scale;
    }
  }
  globalThis.canvas = new Canvas();
  globalThis.foundry = { canvas: { Canvas } };
  globalThis.CONFIG = { Canvas: {} };
  globalThis.game = { settings: { get: (_, key) => key === "stream.cameraSettings" ? settings : false } };
  installPanGuard(mode);
  registerMotionEngine();
  controller = new CameraController(mode, null);
  t.after(() => { controller.motion.stop(); unregisterMotionEngine(); });
});

function inside({ x, y, scale }) {
  const { width, height } = canvas.app.renderer.screen;
  const r = canvas.dimensions.sceneRect;
  assert.ok(x - width / (2 * scale) >= r.x - 1e-7);
  assert.ok(y - height / (2 * scale) >= r.y - 1e-7);
  assert.ok(x + width / (2 * scale) <= r.x + r.width + 1e-7);
  assert.ok(y + height / (2 * scale) <= r.y + r.height + 1e-7);
}

test("legacy overlay margins grant no overscan, even on a small scene or a resized capture", () => {
  assert.equal(getCameraSettings().edgePaddingLeft, 0);
  for (const [width, height] of [[3840, 1080], [900, 1600], [1920, 1080]]) {
    canvas.app.renderer.screen = { width, height };
    for (const scale of [0.01, 0.9, 2, 8]) {
      for (const x of [-5000, 5000]) for (const y of [-800, 5000]) {
        canvas.pan({ x, y, scale });
        inside(canvas.frames.at(-1));
      }
    }
  }
  canvas.dimensions.sceneRect.width = 240;
  const view = clampView({ x: 0, y: 0, scale: 1 });
  assert.equal(view.scale, 8);
  inside(view);
});

test("edge allowances scale with the map and are independent of UI restore and partial pans", () => {
  settings = { edgePaddingLeft: 0.75, edgePaddingBottom: 2, edgePaddingRight: -1, edgePaddingTop: Infinity };
  canvas.pan({ x: -1e4, y: 1e4, scale: 2 });
  assert.deepEqual(canvas.frames.at(-1), { x: 825, y: 2675, scale: 2 });
  canvas.pan({ x: 1e4, y: -1e4 });
  assert.deepEqual(canvas.frames.at(-1), { x: 4100, y: 525, scale: 2 });
  settings = {};
  for (const fn of hooks.get(HOOKS.settingsChanged)) fn("cameraSettings");
  canvas.pan({ x: 0, y: 1e4 });
  inside(canvas.frames.at(-1));
  mode.restoreVisible = true;
  canvas.pan({ x: 0 });
  assert.equal(canvas.stage.pivot.x, 0);
  mode.active = mode.restoreVisible = false;
  canvas.pan({ y: 0 });
  assert.equal(canvas.stage.pivot.y, 0);
});

const token = (x, y) => ({ document: { x, y, width: 1, height: 1 } });

test("every frame of a retargeted Spotlight flight stays inside and the canvas clock settles once", async () => {
  const options = { settings: { spotlightZoom: 1.5, travelZoomOut: 5, panSpeed: 20, includeTargets: false } };
  controller.frameSpotlight(token(500, 300), { ...options, animate: false });
  const moving = controller.frameSpotlight(token(4400, 2600), options);
  for (let i = 0; i < 40; i++) tick();
  assert.equal(controller.frameSpotlight(token(4400, 300), options), moving);
  for (let i = 0; i < 200; i++) tick();
  assert.equal(await moving, true);
  assert.ok(canvas.frames.length > 40);
  canvas.frames.forEach(inside);
  assert.equal(controller.motion.moving, false);
  assert.ok(isBoundsInView(tokenBounds(token(4400, 300)), canvas.frames.at(-1)));
});

test("a distant target cannot leave the spotlight actor off screen", () => {
  controller.getTargetTokens = () => [token(4400, 2600)];
  const actor = token(500, 300);
  controller.frameSpotlight(actor, { animate: false, settings: { minZoom: 1 } });
  assert.ok(isBoundsInView(tokenBounds(actor), canvas.frames.at(-1)));
  inside(canvas.frames.at(-1));
});

test("asymmetric grid margins cannot push a lone actor out of frame", () => {
  const actor = token(2400, 1500);
  const settings = { paddingGridSpacesBottom: 5, spotlightZoom: 3, maxZoom: 3, minZoom: 3, includeTargets: false };
  controller.frameSpotlight(actor, { animate: false, settings });
  assert.ok(isBoundsInView(tokenBounds(actor), canvas.frames.at(-1)));
  controller.frameTokenBounds([actor], { animate: false, settings });
  assert.ok(isBoundsInView(tokenBounds(actor), canvas.frames.at(-1)));
});

test("automatic no-ops let a director's explicit reframe finish but stop tracking a lost subject", async () => {
  controller.tokenTracking = { getTrackedTokens: () => [] };
  for (const mode of ["manual", "trackedToken"]) {
    settings.outOfCombatMode = mode;
    canvas.pan({ x: 1400, y: 800, scale: 2 });
    const explicit = controller.reframe({ explicit: true });
    tick();
    await controller.reframe();
    for (let i = 0; i < 150; i++) tick();
    assert.equal(await explicit, true);
  }
  const actor = token(500, 300);
  actor.document.id = "runner";
  controller.tokenTracking.getTrackedTokens = () => [actor];
  const tracking = controller.reframe();
  tick();
  controller.tokenTracking.getTrackedTokens = () => [];
  await controller.reframe();
  assert.equal(await tracking, false);
});

test("a queued forced reframe is cancelled on restore and cannot move the operator's camera", async () => {
  let queued;
  globalThis.requestAnimationFrame = fn => { queued = fn; return 1; };
  globalThis.cancelAnimationFrame = () => { queued = null; };
  controller.registerHooks();
  controller.scheduleReframe({ force: true });
  assert.ok(queued);
  mode.restoreVisible = true;
  for (const fn of hooks.get(HOOKS.restoreToggled)) fn(true);
  assert.equal(queued, null);
  assert.equal(await controller.reframe({ force: true, explicit: true }), false);
  assert.equal(canvas.frames.length, 0);
});

test("a group shot takes in the token Roleplay Chat marks as speaking; Spotlight, Manual and Scene do not", async () => {
  const { CAMERA_MODES, MODULE_ID } = await import("../scripts/features/stream/constants.js");
  const tok = (id, hidden = false) => ({ document: { id, hidden }, visible: true });
  const party = tok("pc");
  let speaker = tok("npc");
  let asked = null;
  globalThis.game.modules = new Map([[MODULE_ID, { api: { features: { "roleplay-chat": { speakingToken: (o) => { asked = o; return speaker; } } } } }]]);
  for (const m of [CAMERA_MODES.party, CAMERA_MODES.trackedToken, CAMERA_MODES.combatants, CAMERA_MODES.activeTurn]) {
    assert.deepEqual(controller.withSpeaker(m, [party]).map(t => t.document.id), ["pc", "npc"], m);
  }
  assert.deepEqual(asked, { forCamera: true });
  for (const m of [CAMERA_MODES.spotlight, CAMERA_MODES.manual, CAMERA_MODES.scene]) {
    assert.deepEqual(controller.withSpeaker(m, [party]).map(t => t.document.id), ["pc"], m);
  }
  // Already in the shot: no duplicate. Hidden, or nobody speaking, or no api: unchanged.
  assert.deepEqual(controller.withSpeaker(CAMERA_MODES.party, [party, speaker]).length, 2);
  speaker = tok("npc", true);
  assert.deepEqual(controller.withSpeaker(CAMERA_MODES.party, [party]).length, 1);
  speaker = null;
  assert.deepEqual(controller.withSpeaker(CAMERA_MODES.party, [party]).length, 1);
  globalThis.game.modules = new Map();
  assert.deepEqual(controller.withSpeaker(CAMERA_MODES.party, [party]).length, 1);
});

test("Spotlight's fallback to the combatants shot leaves the speaker out; the combatants mode itself takes it in", async () => {
  const { CAMERA_MODES, MODULE_ID } = await import("../scripts/features/stream/constants.js");
  const tok = (id) => ({ document: { id, hidden: false }, visible: true });
  const pc = tok("pc");
  globalThis.game.modules = new Map([[MODULE_ID, { api: { features: { "roleplay-chat": { speakingToken: () => tok("npc") } } } }]]);
  let framed = null;
  controller.getModeTokens = () => [pc];
  controller.getTargetTokens = () => [];
  controller.getSpotlightToken = () => null;
  controller.frameTokenBounds = (tokens) => { framed = tokens.map(t => t.document.id); return true; };
  controller.getEffectiveMode = () => CAMERA_MODES.spotlight;
  assert.equal(await controller.reframe(), true);
  assert.deepEqual(framed, ["pc"]);
  controller.getEffectiveMode = () => CAMERA_MODES.combatants;
  await controller.reframe();
  assert.deepEqual(framed, ["pc", "npc"]);
});
