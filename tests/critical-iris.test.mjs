/** Drive the real Critical API, registration and socket listener without Foundry. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { SUITE_ID } from "../scripts/core/const.mjs";
import { initSocketDispatcher } from "../scripts/core/socket.mjs";
import { portraitPanels } from "../scripts/core/portrait-panels.mjs";
import { faceLocator } from "../scripts/core/face-frame.mjs";
import { editPortrait } from "../scripts/features/critical/iris-framing.mjs";
import { irisPalette } from "../scripts/features/critical/iris.mjs";
import { Surfaces } from "../scripts/core/gl-surfaces.mjs";

test("Signal Iris replicates the actor crop, preserves the duration and releases the overlay", async (t) => {
  const settings = new Map([["core.faceFrame", "off"]]);
  const sent = [], frames = new Map(), drawn = [], listeners = new Set();
  let now = 0, id = 0, receive, host;
  const noop = () => {};
  const ctx = new Proxy({
    drawImage: (image, ...rect) => drawn.push([image.src, ...rect]),
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop })
  }, { get: (obj, key) => obj[key] ?? noop });
  const node = () => ({
    children: [], style: {}, clientWidth: 1280, setAttribute: noop,
    getContext: (kind) => kind === "2d" ? ctx : null,
    append(...items) { this.children.push(...items); },
    remove() { host.children = host.children.filter(item => item !== this); }
  });
  const flags = {
    "crit.schemaVersion": 2,
    "crit.iris": { src: "actor.webp", x: 0.58, y: 0.27, zoom: 1.1, tint: 0.6 }
  };
  const actor = {
    id: "a", name: "Private name", hasPlayerOwner: true, img: "actor.webp",
    getFlag: (_, k) => flags[k],
    setFlag: (_, k, value) => { flags[k] = value; },
    unsetFlag: (_, k) => { delete flags[k]; }
  };
  const mod = { version: "test" };
  const globals = {
    window: { addEventListener: (_, fn) => listeners.add(fn), removeEventListener: (_, fn) => listeners.delete(fn) },
    document: { createElement: node, body: { appendChild: el => { host = el; } }, addEventListener: noop },
    foundry: { applications: { api: { ApplicationV2: class {}, HandlebarsApplicationMixin: c => c } } },
    Hooks: { on: noop, once: noop },
    game: {
      system: { id: "pf2e" }, user: { id: "gm", isGM: true }, modules: new Map([[SUITE_ID, mod]]),
      settings: {
        registerMenu: noop, register: (_, k, spec) => settings.set(k, spec.default), get: (_, k) => settings.get(k)
      },
      actors: new Map([[actor.id, actor]]),
      socket: { emit: (_, payload) => sent.push(payload), on: (_, callback) => { receive = callback; } }
    },
    requestAnimationFrame(fn) { frames.set(++id, fn); return id; },
    cancelAnimationFrame(handle) { frames.delete(handle); },
    Image: class {
      naturalWidth = 1200;
      naturalHeight = 1200;
      async decode() { if (this.src === "missing.webp") throw Error("invalid portrait"); }
    }
  };
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis, globals);
  t.after(() => {
    Surfaces._reset();
    for (const key of Object.keys(globals)) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
      else delete globalThis[key];
    }
  });
  t.mock.method(performance, "now", () => now);
  const critical = await import("../scripts/features/critical/module.js");
  critical.featureRegisterSettings();
  assert.equal(host, undefined);
  assert.equal(settings.get("crit.cinematicDuration"), 1200);
  settings.set("crit.cinematicDuration", 1800);
  assert.equal(portraitPanels(actor).length, 0, "settings alone install no UI");
  critical.onInit();
  const [panel] = portraitPanels(actor);
  assert.equal(panel.id, "critical");
  const [surface] = panel.surfaces(actor);
  const img = { w: 1200, h: 1800 };
  const { crop, set } = panel.start(actor, surface.key, img);
  assert.ok(set);
  const saved = { ...flags["crit.iris"] };
  const eyes = { src: surface.src, img, crop, touched: true };
  await panel.save(actor, { eyes: { ...eyes, crop: { ...crop, y: crop.y + 36 } } });
  assert.ok(Math.abs(flags["crit.iris"].y - 0.29) < 1e-7);
  assert.equal(flags["crit.iris"].tint, saved.tint);
  flags["crit.portraitOverride"] = "clip.webm";
  assert.equal(portraitPanels(actor).length, 0, "the cropper cannot override a video");
  await panel.save(actor, { eyes: { ...eyes, auto: true } });
  assert.ok(flags["crit.iris"], "changing art invalidates a pending crop edit");
  delete flags["crit.portraitOverride"];
  await panel.save(actor, { eyes: { ...eyes, auto: true } });
  assert.equal(flags["crit.iris"], undefined);
  await panel.save(actor, { eyes });
  for (const k of ["zoom", "x", "y"]) assert.ok(Math.abs(saved[k] - flags["crit.iris"][k]) < 1e-7);
  const offset = { ...crop, x: -0.6 * crop.w };
  await panel.save(actor, { eyes: { ...eyes, crop: offset } });
  assert.ok(Math.abs(panel.start(actor, surface.key, img).crop.x - offset.x) < 1e-7, "off-art focus survives save");
  const banner = { w: 1200, h: 100 };
  const wide = { x: 0, y: -3402, w: 14400, h: 3780 };
  await panel.save(actor, { eyes: { ...eyes, img: banner, crop: wide } });
  assert.ok(Math.abs(panel.start(actor, surface.key, banner).crop.y - wide.y) < 1e-7, "wide art keeps its vertical offset");
  flags["crit.iris"] = saved;
  await critical.onReady();
  initSocketDispatcher();
  const api = mod.api.features.critical;
  const flush = () => new Promise(resolve => setImmediate(resolve));
  const advance = async ms => {
    now += ms;
    const callbacks = [...frames.values()];
    frames.clear();
    for (const callback of callbacks) callback(now);
    await flush();
  };
  flags["crit.cutInColor"] = "#8732ac";
  const play = api.triggerBroadcast(actor.id);
  await flush();
  assert.equal(sent.length, 1);
  const { event } = sent[0];
  assert.equal(event.color, "#8732ac");
  assert.equal(irisPalette(null, true, event.color).tone, "#8732ac");
  assert.equal(irisPalette(null, true, "bad").tone, irisPalette(null, true).tone);
  assert.deepEqual(event.framing, { x: 0.58, y: 0.27, zoom: 1.1, tint: 0.6 });
  assert.equal(event.durationMs, 1800);
  assert.ok(!JSON.stringify(event).includes(actor.name));
  assert.equal(host.children.length, 1);
  await advance(850);
  const first = drawn[0];
  assert.equal(first[0], "actor.webp");
  assert.equal(first[1], 810 - first[3] * event.framing.x);
  assert.equal(first[2], -6 - first[4] * event.framing.y);
  const hold = drawn.length;
  await advance(400);
  assert.equal(drawn.length, hold, "no repaint during the hold");
  await advance(550);
  await play;
  assert.equal(listeners.size, 0);
  assert.equal(host.children.length, 0);
  assert.equal(frames.size, 0);

  // The receiver only has a packet, even if this actor is unavailable locally.
  game.actors.clear();
  event.originUserId = "remote";
  drawn.length = 0;
  receive(sent[0]);
  receive(sent[0]);
  await flush();
  await advance(950);
  assert.deepEqual(drawn[0], first);
  await advance(850);
  assert.equal(host.children.length, 0, "duplicate socket events do not replay");
  assert.equal(frames.size, 0);

  game.actors.set(actor.id, actor);
  actor.hasPlayerOwner = false;
  const gm = { src: "gm.webp", x: 0.42, y: 0.22, zoom: 1.3, tint: 0.3 };
  settings.set("crit.gmAvatar", gm.src);
  settings.set("crit.gmIris", gm);
  settings.set("crit.gmCutInColor", "#80ab12");
  delete flags["crit.cutInColor"];
  const inherited = panel.start(actor, "eyes", img);
  assert.equal(inherited.set, false, "inherited crops stay off the actor");
  assert.deepEqual(await panel.auto(actor, "eyes", img), inherited.crop);
  const broadcastFrame = async () => {
    const run = api.triggerBroadcast(actor.id);
    await flush();
    await advance(1800);
    await run;
    const broadcast = sent.pop().event;
    assert.equal(broadcast.color, "#80ab12");
    return broadcast.framing;
  };
  const { src, ...gmCrop } = gm;
  assert.deepEqual(await broadcastFrame(), gmCrop);
  flags["crit.iris"] = { ...gm, x: 0.75 };
  assert.deepEqual(await broadcastFrame(), { ...gmCrop, x: 0.75 });
  flags["crit.iris"] = saved;
  flags["crit.portraitOverride"] = gm.src;
  assert.notDeepEqual(await broadcastFrame(), gmCrop, "explicit art is independent of the NPC default");
  delete flags["crit.portraitOverride"];
  settings.set("crit.gmAvatar", "missing.webp");
  drawn.length = 0;
  // Even the locator's background requests would share a private image URL.
  const shared = t.mock.method(faceLocator, "request", async () => null);
  let detected;
  t.mock.method(faceLocator, "peek", () => detected);
  const npc = api.triggerLocal(actor.id);
  await flush();
  await advance(800);
  assert.equal(drawn[0][0], "icons/svg/mystery-man.svg");
  await advance(1000);
  await npc;
  assert.equal(sent.length, 1, "local tests never broadcast");
  assert.equal(shared.mock.callCount(), 0, "a local test does not warm the world cache");

  const picker = { value: "draft.webp", addEventListener: (_, fn) => { picker.change = fn; }, removeEventListener: noop };
  const panelNode = { querySelector: s => s === "canvas" ? node() : {} };
  const editor = editPortrait({
    querySelector: s => s === ".gluc-framing" ? panelNode : s.includes("portraitOverride") ? picker : {}
  }, { defaultSrc: actor.img, savedSrc: actor.img, isPC: true });
  await flush();
  assert.equal(shared.mock.callCount(), 0, "selecting unsaved art stays local");
  picker.value = "other.webp";
  const pending = picker.change();
  // A previously requested result arrives as the new image decodes.
  detected = { k: "s", b: [0, 0, 0.4, 0.4], e: [0.2, 0.23] };
  await pending;
  const preview = drawn.find(([src]) => src === picker.value);
  assert.equal(preview[1], 810 - preview[3] * 0.2);
  editor.close();
  assert.equal(host.children.length, 0);
});
