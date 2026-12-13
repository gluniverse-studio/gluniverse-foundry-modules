import assert from "node:assert/strict";
import test from "node:test";
import { irisSample } from "../scripts/features/critical/iris-band.mjs";
import { portraitScore as spotlight, scheduleBeats } from "../scripts/features/spotlight-roll/timeline.mjs";
import { portraitScore as combat, INTRO, beatStart, INTRO_MS } from "../scripts/features/combat-intro/timeline.mjs";
import { composition, readout } from "../scripts/features/spotlight-roll/overlay/sightline.mjs";

const roll = {
  roll: { natural: 20, dropped: 10, total: 31 },
  dc: { mode: "hidden", value: 32 },
  degree: 2,
  canReroll: true,
};

test("a backward seek restores the hidden DC, dropped die, degree and Hero Point gates", () => {
  const b = scheduleBeats({ fortune: true, natural: 20, dcHidden: true, mods: 2 });
  const at = (ms) => readout(roll, ms, b, 20);
  assert.equal(at(b.out).reroll, false);
  assert.deepEqual(at(b.degree), {
    dc: 32, total: 31, natural: 20, dropped: 10, sealed: false,
    degree: 2, margin: -1, reroll: true,
  });
  assert.equal(at(b.degree - 1).degree, null);
  assert.equal(at(b.degree - 1).reroll, false);
  assert.equal(at(b.dcReveal).dc, 32);
  assert.equal(at(b.dcReveal - 1).dc, null);
  assert.equal(at(b.fortune).dropped, 10);
  assert.equal(at(b.fortune - 1).dropped, null);
  assert.equal(at(b.land).total, 20);
  assert.equal(at(b.land - 1).total, null);
  assert.equal(at(b.land - 1).natural, null);
});

test("zeroes remain visible on the shown DC, total, margin and critical failure", () => {
  const m = { dc: { mode: "shown", value: 0 }, degree: 0, roll: { total: 0, natural: null } };
  const b = scheduleBeats();
  assert.equal(readout(m, -1, b, 4).dc, 0);
  assert.equal(readout(m, -1, b, 4).total, null);
  assert.deepEqual(readout(m, b.degree, b, 4), {
    total: 0, dc: 0, margin: 0, degree: 0, sealed: false, reroll: false, dropped: null, natural: null,
  });
});

test("sealed checks hide the result and undisclosed DCs hide the margin", () => {
  const b = scheduleBeats({ dcHidden: true });
  for (const ms of [b.land, b.dcReveal, b.degree, b.hold, b.out]) {
    assert.deepEqual(readout({ ...roll, sealed: true }, ms, b, 20), {
      dc: null, total: null, natural: null, dropped: null,
      degree: null, margin: null, sealed: true, reroll: false,
    });
    for (const mode of ["never", "none"]) {
      const r = readout({ ...roll, dc: { mode, value: 32 } }, ms, b, 20);
      assert.equal(r.dc, null);
      assert.equal(r.margin, null);
    }
  }
});

test("six print frames resolve exactly at contact, including skipped frames and reduced motion", () => {
  const unit = 1000 / 30;
  const hit = beatStart(INTRO, "title");
  for (const scale of [1, 1.4]) {
    const b = scheduleBeats({ scale });
    for (let frame = 10; frame <= 24; frame++) {
      const ms = (frame - 16) * unit;
      const expected = [spotlight(b.land + ms * scale, b, scale), combat(hit + ms, 0), combat(hit + ms, 1)];
      for (const actual of expected) assert.ok(Math.abs(actual - frame) < .001, String(expected));
    }
    assert.equal(spotlight(b.hold, b, scale), 24);
    assert.equal(spotlight(b.end, b, scale), 36);
  }
  const b = scheduleBeats();
  for (const dt of [-8, -1, 0, 1]) {
    const wanted = dt < 0 ? 15.5 : 16;
    assert.equal(irisSample(spotlight(b.land + dt, b, 1)), wanted);
    assert.equal(irisSample(combat(hit + dt, 1)), wanted);
  }
  assert.equal(combat(100, 1), 0);
  assert.equal(combat(INTRO_MS, 1), 36);
  for (const m of [0, .6]) {
    const b = scheduleBeats();
    assert.equal(spotlight(b.land - 100, b, m), 24);
    assert.equal(combat(hit - 100, 1, m), 24);
  }
});

test("the die yields to the total before the tray clears and rewinds cleanly", () => {
  for (const motion of [0, .6, 1, 1.4]) {
    const b = scheduleBeats({ scale: motion || 1, mods: 4 });
    for (const time of [b.land, b.degree, b.hold, b.out, b.degree, b.throw]) {
      const pose = composition(time, b, motion);
      assert.equal(pose.seat, Number(time >= b.degree));
      assert.equal(pose.fold, Number(time === b.out));
    }
    const { seat } = composition(b.land + 385 * (motion || 1), b, motion);
    assert.ok(Math.abs(seat - (motion < 1 ? 1 : .5)) < .001);
  }
});

test("the engraving follows the contact timestamp, skips reduced motion and stops on hold", async () => {
  const { rosePose } = await import("../scripts/features/critical/die-rose.mjs");
  const hit = 2850;
  for (const motion of [1, 1.4]) {
    const at = delta => rosePose(hit + delta, hit, delta, motion);
    assert.equal(at(-1).flash, 0);
    assert.equal(at(0).flash, 1);
    const end = at(480 * motion);
    assert.equal(end.flash, 0);
    assert.ok(at(94).recoil > 0);
    assert.deepEqual(at(8200), end);
    assert.equal(at(0).flash, 1);
  }
  for (const motion of [0, .6]) {
    assert.deepEqual(rosePose(hit,hit,0,motion), rosePose(0,hit,-hit,motion));
    assert.equal(rosePose(hit,hit,0,motion).flash, 0);
  }
});

test("every portrait keeps an equal share through the opposing cuts", async () => {
  const { castWindows } = await import("../scripts/features/combat-intro/cast.mjs");
  for (const n of [1, 2, 4, 6, 12]) {
    for (const f of [0, 6, 8, 10, 15.5, 16, 19, 24, 29]) {
      const windows = castWindows(n, f);
      assert.equal(windows.length, n);
      assert.ok(windows.every(w => w.width === windows[0].width && w.zoom === windows[0].zoom));
      assert.ok(Math.abs(windows[0].x + windows.at(-1).x - 1600) < 1e-5);
    }
  }
});

test("initiative choices use each PF2e skill's initiative bonus, including Lore", async () => {
  const { statisticsOf } = await import("../scripts/features/combat-intro/pf2e-init.mjs");
  const { publicSlot, normalizeState } = await import("../scripts/features/combat-intro/state-model.mjs");
  class Initiative {
    constructor(actor, { statistic }) {
      this.statistic = { check: { mod: actor.mods[statistic] + 2 } };
    }
  }
  const actor = { initiative: { constructor: Initiative }, perception: { label: "Perception" },
    skills: { athletics: { label:"Athletics" }, "warfare-lore": { label:"Warfare Lore" } },
    mods: { perception:7, athletics:6, "warfare-lore":4 } };
  const slot = publicSlot({ combatantId:"a", isPC:true, stats:statisticsOf(actor) });
  const [pc] = normalizeState({ id:"test", slots:[slot], phase:"rolling" }).slots;
  assert.deepEqual(pc.stats.map(s=>[s.label,s.mod]), [["Perception",9],["Athletics",8],["Warfare Lore",6]]);
});
