import test from "node:test";
import assert from "node:assert/strict";
import { Director } from "../scripts/features/stage/director.mjs";
import { normalizeCast, normalizeState, normalizeShots } from "../scripts/features/stage/model.mjs";
import { resolveRig, lerpRig, identityRig } from "../scripts/features/stage/light/rig.mjs";
import { StageMovie } from "../scripts/features/stage/render/movie.mjs";
import * as store from "../scripts/features/stage/store.mjs";

const cast = normalizeCast(["left", "right", "middle"].map((id) => ({ id, name: id, image: id + ".png" })));
const marks = cast.map(({ id }, i) => ({ id, x: [0.15, 0.85, 0.5][i] }));
const wide = normalizeState({ visible: true, on: marks });
const pair = normalizeState({ ...wide, shot: "pair", close: "left", partner: "right", focus: "left" });
function setup(scale = (t) => t) {
  const d = new Director({ scale });
  d.setCast(cast);
  for (const m of cast) d.setArt(m.image, { aspect: 0.6, face: { x: 0.5, y: 0.15, h: 0.18 } });
  d.setBackdrop("port", { aspect: 1.77, lum: 0.32, floorColor: [0.05, 0.05, 0.06] }, 0, { immediate: true });
  d.setRig(resolveRig({ air: "rain" }), 0, { immediate: true });
  return d;
}

test("camera memories drop invalid takes and never recall another world's cast", async (t) => {
  const values = new Map([
    ["stage.cast", cast],
    ["stage.state", pair],
  ]);
  const original = globalThis.game;
  t.after(() => {
    globalThis.game = original;
  });
  globalThis.game = {
    user: { isGM: true },
    world: { id: "A" },
    settings: {
      get: (_, key) => values.get(key),
      set: async (_, key, val) => values.set(key, val),
    },
  };
  assert.ok(await store.saveShot(0));
  await store.writeState({ ...wide, visible: false });
  assert.equal(await store.saveShot(0), false);
  game.world.id = "B";
  assert.equal(await store.recallShot(0), false);
  game.world.id = "A";
  assert.ok(await store.recallShot(0));
  assert.deepEqual(store.readState(), { ...pair, visible: false });
  assert.equal(await store.twoShot("left", "left"), false);
  await store.setFocus("right");
  assert.equal(store.readState().shot, "pair");
  await store.setFocus("middle");
  assert.equal(store.readState().shot, "wide");
  assert.equal(normalizeShots([pair], ["left", "middle"])[0], null);
  assert.equal(normalizeState({ ...pair, partner: "left" }).shot, "wide");
  assert.ok(await store.saveShot(0, true));
  assert.equal(store.readShots()[0], null);
});

test("two-shot preserves screen order, masks and marks on focus changes and resize", () => {
  const d = setup();
  d.setState(wide, 0, { immediate: true });
  const wideAtStart = d.step(0).figures.map((x) => x.rect);
  d.setState(pair, 0);
  const first = d.step(1400);
  const subjects = (f) => f.figures.filter((x) => x.alpha > 0.01).sort((a, b) => a.screen[0] - b.screen[0]);
  assert.deepEqual(
    subjects(first).map((x) => x.id),
    ["left", "right"],
  );
  d.setState({ ...pair, focus: "right", on: pair.on.map((m) => ({ ...m, masked: m.id === "right" })) }, 1400);
  const next = d.step(2500);
  assert.deepEqual(
    subjects(next).map((x) => x.screen),
    subjects(first).map((x) => x.screen),
  );
  assert.equal(next.nameplate, null);
  d.setView(430, 810);
  const framing = subjects(d.step(2700));
  assert.ok(
    framing[0].screen[0] > 0 && framing[0].screen[0] < 215 && framing[1].screen[0] > 215 && framing[1].screen[0] < 430,
  );
  d.setState(wide, 2800);
  d.setView(1920, 1080);
  assert.deepEqual(
    d.step(6200).figures.map((x) => x.rect),
    wideAtStart,
  );
});

test("effects blend on relight, disappear in Limbo, and respect quiet tiers", () => {
  const rain = resolveRig({ air: "rain" }),
    fire = resolveRig({ air: "embers" });
  assert.deepEqual(lerpRig(rain, fire, 0.5).air, [0, 0.5, 0.5, 0]);
  assert.deepEqual(resolveRig({ strength: 0, air: "snow" }), identityRig());
  for (const k of [0, 0.6, 1, 1.4]) {
    const d = setup((ms) => ms * k);
    d.setState(pair, 0);
    assert.equal(d.step(90).cue < 1, k >= 1);
    const f = d.step(3000);
    assert.equal(f.finish.air[2], Number(k >= 1));
    assert.equal(d.ambient(), k >= 1);
    d.setBackdrop(null, null, 3000, { immediate: true });
    assert.equal(d.step(3200).finish, null);
    d.setState({ ...wide, visible: false }, 3400);
    assert.equal(d.step(6000).finish, null);
    assert.equal(d.ambient(), false);
  }
});

test("movie schedules a frame once, pauses on exit, and keeps its poster when play is blocked", async () => {
  let wakes = 0,
    pending = 0;
  const video = {
    play: async () => {},
    pause() {
      this.paused = true;
    },
    requestVideoFrameCallback(cb) {
      this.cb = cb;
      return ++pending;
    },
    cancelVideoFrameCallback() {
      pending--;
    },
    removeAttribute() {},
    load() {},
    remove() {},
  };
  const m = new StageMovie(video, () => wakes++);
  m.play(true);
  m.play(true);
  assert.ok(video.loop && video.muted && video.playsInline);
  assert.equal(pending, 1);
  pending--;
  video.cb();
  assert.equal(wakes, 1);
  m.play(false);
  assert.equal(pending, 0);
  video.play = async () => {
    throw Error("blocked");
  };
  m.play(true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(m.failed && !m.playing && video.paused);
  assert.equal(pending, 0);
  m.destroy();
});

test("the stage fades up from black and moving shots dip without a flash", () => {
  const d = setup();
  d.setState(wide, 0);
  assert.equal(d.step(0).black, 1);
  assert.ok(d.step(120).black > d.step(410).black);
  assert.equal(d.step(1500).black, 0);
  d.setState({ ...pair, cut: "push" }, 2000);
  assert.equal(d.step(2000).black, 0);
  assert.equal(d.step(2310).black, 1);
  assert.equal(d.step(2700).black, 0);
  d.setState(wide, 3000, { immediate: true });
  assert.equal(d.step(3000).black, 0);
  const still = setup(() => 0);
  still.setState(pair, 0);
  assert.equal(still.step(0).black, 0);
});

test("a newly added third figure stays off camera throughout a pair or close-up", () => {
  for (const shot of [pair, normalizeState({ ...pair, shot: "close" })]) {
    const d = setup();
    d.setState({ ...shot, on: shot.on.slice(0, 2) }, 0, { immediate: true });
    d.step(1000);
    d.setState(shot, 1000);
    for (let t = 1000; t <= 2000; t += 20) {
      assert.equal(d.step(t).figures.find(f => f.id === "middle")?.alpha ?? 0, 0);
    }
    d.setState(wide, 2100);
    assert.equal(d.step(4200).figures.find(f => f.id === "middle")?.alpha, 1);
  }
});

test("recall excludes departing marks, even when a wide exit is already in progress", () => {
  for (const scale of [0, 0.6, 1]) {
    for (const shot of ["pair", "close"]) {
      for (const midExit of [false, true]) {
        const d = setup(ms => ms * scale);
        d.setState(wide, 0, { immediate: true });
        assert.equal(d.step(0).figures.find(f => f.id === "middle").alpha, 1);
        const on = pair.on.slice(0, 2);
        if (midExit) d.setState({ ...wide, on }, 950);
        d.setState(normalizeState({ ...pair, on, shot, cut: shot === "close" ? "cut" : "push" }), 1000);
        for (let t = 1000; t <= 1800; t += 20) {
          assert.equal(d.step(t).figures.find(f => f.id === "middle")?.alpha ?? 0, 0);
        }
      }
    }
  }
});
