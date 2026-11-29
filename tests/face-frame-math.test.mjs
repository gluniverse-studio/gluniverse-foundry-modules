import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  compactResult, coverPlacement, cropFor, EYE_PASS_VERSION, eyePoint, eyeWindow, headBox, isFaceEntry, pickEyes,
  projectCover, viewBoxStyle, withEyes
} from "../scripts/core/face-frame-math.mjs";

const subject = (width, height, box, hasAlpha = false, touches) => ({
  kind: "subject",
  image: { width, height, hasAlpha, ...(touches && { touches }) },
  candidates: [{ box, confidence: 0.9, tier: "detector", source: "anime" }, { box: { x: 0, y: 0, width: 1, height: 1 }, confidence: 0.1, tier: "detector", source: "x" }],
  eyeLineY: 0,
  focal: { x: 0, y: 0 }
});

const near = (actual, expected, tolerance, message) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} vs ${expected}`);

describe("compactResult", () => {
  test("keeps the chosen head as image fractions and round-trips through headBox", () => {
    const entry = compactResult(subject(1000, 1500, { x: 400, y: 150, width: 200, height: 240 }));
    assert.deepEqual(entry, { k: "s", w: 1000, h: 1500, b: [0.4, 0.1, 0.2, 0.16], tier: "detector" });
    assert.ok(isFaceEntry(entry));
    assert.deepEqual(headBox(entry), { x: 400, y: 150, width: 200, height: 240 });
  });

  test("records transparency and the edges the art touches", () => {
    const touches = { top: false, right: false, bottom: true, left: false };
    const entry = compactResult(subject(512, 512, { x: 200, y: 50, width: 100, height: 100 }, true, touches));
    assert.equal(entry.a, 1);
    assert.equal(entry.t, "b");
  });

  test("framed and empty results carry no box and give no crop", () => {
    const framed = compactResult({ kind: "already-framed", image: { width: 400, height: 400, hasAlpha: true } });
    const none = compactResult({ kind: "none", image: { width: 400, height: 600, hasAlpha: false } });
    assert.equal(framed.k, "f");
    assert.equal(none.k, "n");
    assert.ok(isFaceEntry(framed) && isFaceEntry(none));
    assert.equal(cropFor(framed, "portrait-bust"), null);
    assert.equal(cropFor(none, "portrait-bust"), null);
  });

  test("rejects malformed stored entries", () => {
    assert.ok(!isFaceEntry(null));
    assert.ok(!isFaceEntry({ k: "s", w: 10, h: 10 }));
    assert.ok(!isFaceEntry({ k: "s", w: 10, h: 10, b: [0, 0, "x", 1] }));
    assert.ok(!isFaceEntry({ k: "q", w: 10, h: 10 }));
  });
});

describe("cropFor", () => {
  test("puts the eye line where the frame asks and stays inside opaque art", () => {
    const entry = compactResult(subject(1000, 1500, { x: 400, y: 300, width: 200, height: 300 }));
    const crop = cropFor(entry, { aspect: 3 / 4, headRatio: 0.3, eyeLine: 0.3 });
    near(crop.width / crop.height, 0.75, 1e-6, "aspect");
    near(300 / crop.height, 0.3, 1e-6, "head ratio");
    near(300 + 300 * 0.55 - crop.y, crop.height * 0.3, 1e-6, "eye line");
    near(crop.x + crop.width / 2, 500, 1e-6, "centred on the head");
    assert.ok(crop.x >= 0 && crop.y >= 0 && crop.x + crop.width <= 1000 && crop.y + crop.height <= 1500);
  });

  test("never pads, even for transparent art", () => {
    const entry = compactResult(subject(600, 600, { x: 250, y: 10, width: 100, height: 100 }, true, { top: false, right: false, bottom: true, left: false }));
    const crop = cropFor(entry, "token-square");
    assert.ok(crop.y >= 0, "shifted down rather than padded above the head");
  });
});

describe("eye pass", () => {
  const head = { x: 400, y: 100, width: 200, height: 300 };
  const eye = (cx, cy, score, w = 30, h = 20) => ({ score, box: { x: cx - w / 2, y: cy - h / 2, width: w, height: h } });

  test("eyePoint and isFaceEntry read the stored eye line", () => {
    const entry = { k: "s", w: 1000, h: 1500, b: [0.4, 0.1, 0.2, 0.2], e: [0.5, 0.2], ep: EYE_PASS_VERSION };
    assert.ok(isFaceEntry(entry));
    assert.deepEqual(eyePoint(entry), { x: 500, y: 300 });
    assert.equal(eyePoint({ ...entry, e: undefined }), null);
    assert.equal(eyePoint({ k: "n", w: 10, h: 10, e: [0.5, 0.5] }), null);
    assert.ok(!isFaceEntry({ ...entry, e: [0.5] }));
    assert.ok(!isFaceEntry({ ...entry, e: [0.5, "x"] }));
    assert.ok(!isFaceEntry({ ...entry, e: "0.5,0.2" }));
  });

  test("withEyes always records the pass and stores the eye as image fractions", () => {
    const entry = { k: "s", w: 1000, h: 1500, b: [0.4, 0.1, 0.2, 0.2], e: [0.1, 0.1] };
    assert.deepEqual(withEyes(entry, { x: 512, y: 300 }), { k: "s", w: 1000, h: 1500, b: [0.4, 0.1, 0.2, 0.2], ep: EYE_PASS_VERSION, e: [0.512, 0.2] });
    assert.deepEqual(withEyes(entry, null), { k: "s", w: 1000, h: 1500, b: [0.4, 0.1, 0.2, 0.2], ep: EYE_PASS_VERSION }, "a stale eye is dropped");
  });

  test("the eye window pads the head and stays inside the image in whole pixels", () => {
    assert.deepEqual(eyeWindow(head, 1000, 1500, 0.5), { x: 250, y: 0, width: 500, height: 550 });
    const win = eyeWindow({ x: 10.4, y: 20.6, width: 50.3, height: 60.2 }, 100, 100, 0.1);
    assert.ok(Number.isInteger(win.x) && Number.isInteger(win.y) && Number.isInteger(win.width) && Number.isInteger(win.height));
    assert.ok(win.x + win.width <= 100 && win.y + win.height <= 100);
  });

  test("a side-by-side pair gives its midpoint", () => {
    assert.deepEqual(pickEyes([eye(460, 220, 0.8), eye(540, 224, 0.75)], head), { x: 500, y: 222, pair: true });
  });

  test("the best pair wins over a stray detection; strays alone outside the head are ignored", () => {
    const dets = [eye(460, 220, 0.8), eye(540, 220, 0.75), eye(430, 120, 0.35), eye(500, 900, 0.95)];
    assert.deepEqual(pickEyes(dets, head), { x: 500, y: 220, pair: true });
  });

  test("pairs must be side by side, apart, alike and confident", () => {
    assert.equal(pickEyes([eye(480, 220, 0.8), eye(500, 222, 0.8)], head), null, "overlapping: one eye seen twice");
    assert.equal(pickEyes([eye(410, 220, 0.8), eye(590, 220, 0.8)], head), null, "wider apart than a face");
    assert.equal(pickEyes([eye(460, 200, 0.8), eye(520, 260, 0.8)], head), null, "stacked, not side by side");
    assert.equal(pickEyes([eye(460, 220, 0.8, 30, 20), eye(540, 220, 0.8, 30, 70)], head), null, "very different sizes");
    assert.deepEqual(pickEyes([eye(460, 220, 0.8), eye(540, 220, 0.2)], head), { x: 460, y: 220, pair: false }, "a weak partner is dropped");
  });

  test("one eye alone counts only when it is confident and unambiguous", () => {
    assert.deepEqual(pickEyes([eye(470, 210, 0.8)], head), { x: 470, y: 210, pair: false });
    assert.equal(pickEyes([eye(470, 210, 0.5)], head), null, "not confident enough");
    assert.equal(pickEyes([eye(470, 210, 0.8), eye(480, 260, 0.5)], head), null, "two eyes that are no pair");
    assert.equal(pickEyes([], head), null);
  });
});

describe("cropFor with eyes", () => {
  const BAND = { aspect: 132 / 50, headRatio: 3, eyeLine: 0.48 };
  const entry = { k: "s", w: 1000, h: 1500, b: [0.3, 0.05, 0.4, 0.5], e: [0.52, 0.3], ep: EYE_PASS_VERSION };

  test("places the eye line exactly at the frame's eyeLine and centres on the eyes", () => {
    const crop = cropFor(entry, BAND, { eyes: true });
    near(750 / crop.height, 3, 1e-6, "the head box still sets the scale");
    near(450 - crop.y, crop.height * 0.48, 1e-6, "eye line");
    near(crop.x + crop.width / 2, 520, 1e-6, "centred on the eye midpoint");
    near(crop.width / crop.height, BAND.aspect, 1e-6, "aspect");
  });

  test("without eyes (or without the flag) it keeps the head-box guess", () => {
    const head = cropFor(entry, BAND);
    near(75 + 750 * 0.55 - head.y, head.height * 0.48, 1e-6, "eyeInHead guess");
    assert.deepEqual(cropFor({ ...entry, e: undefined }, BAND, { eyes: true }), head);
  });

  test("clamps inside the image when the eyes sit near an edge", () => {
    const edge = { ...entry, b: [0.0, 0.0, 0.4, 0.3], e: [0.02, 0.01] };
    const crop = cropFor(edge, BAND, { eyes: true });
    assert.ok(crop.x >= 0 && crop.y >= 0 && crop.x + crop.width <= 1000 && crop.y + crop.height <= 1500);
    const active = cropFor({ ...entry, e: [0.97, 0.98] }, { aspect: 166 / 96, headRatio: 1.55, eyeLine: 0.41 }, { eyes: true });
    assert.ok(active.x + active.width <= 1000 + 1e-9 && active.y + active.height <= 1500 + 1e-9);
  });
});

describe("coverPlacement", () => {
  const cases = [
    ["tall art in a wide strip", 1000, 1500, { x: 300, y: 200, width: 400, height: 123.4 }, 188, 58],
    ["tall art in the active card", 1000, 1500, { x: 250, y: 100, width: 500, height: 415 }, 200, 166],
    ["wide art in a 3:4 card", 1600, 900, { x: 900, y: 100, width: 300, height: 400 }, 170, 226.67],
    ["crop spanning the full drawn width", 800, 1200, { x: 0, y: 300, width: 800, height: 1066.67 }, 150, 200]
  ];

  for (const [name, W, H, crop, bw, bh] of cases) {
    test(`maps the crop onto the box: ${name}`, () => {
      const placement = coverPlacement(crop, W, H, bw, bh);
      const tl = projectCover(placement, crop.x, crop.y, W, H, bw, bh);
      const br = projectCover(placement, crop.x + crop.width, crop.y + crop.height, W, H, bw, bh);
      near((tl.x + br.x) / 2, bw / 2, 0.5, "centre x");
      near((tl.y + br.y) / 2, bh / 2, 0.5, "centre y");
      near(br.x - tl.x, bw, 1, "width fills the box");
      assert.ok(placement.scale >= 1);
    });
  }

  test("without zoom the crop is centred as far as the cover fit allows", () => {
    const W = 1000, H = 1500;
    const placement = coverPlacement({ x: 400, y: 566.67, width: 200, height: 266.67 }, W, H, 3, 4, { zoom: false });
    assert.equal(placement.scale, 1);
    assert.equal(placement.x, 50, "the width already fits: nothing to move");
    const centre = projectCover(placement, 500, 700, W, H, 3, 4);
    near(centre.y, 2, 0.01, "the head's row is centred");
    const top = coverPlacement({ x: 400, y: 0, width: 200, height: 266.67 }, W, H, 3, 4, { zoom: false });
    assert.equal(top.y, 0, "clamped at the top edge");
  });

  test("a crop looser than the cover fit is not shrunk below cover", () => {
    const placement = coverPlacement({ x: 0, y: 0, width: 1000, height: 1500 }, 1000, 1500, 188, 58);
    assert.equal(placement.scale, 1);
  });
});

describe("viewBoxStyle", () => {
  test("insets are the crop's distances from each image edge", () => {
    const style = viewBoxStyle({ x: 100, y: 50, width: 200, height: 200 }, 400, 500);
    assert.equal(style.objectViewBox, "inset(10% 25% 50% 25%)");
  });
});
