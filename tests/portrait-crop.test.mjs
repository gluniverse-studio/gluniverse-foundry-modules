import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CROP_ZOOM, containToCrop, coverToCrop, cropToContain, cropToCover, cropToFocus, fillCrop, fitCrop,
  focusToCrop, panBy, placePoint, sameCrop, zoomAbout
} from "../scripts/core/portrait-crop.mjs";
import { coverPlacement, projectCover } from "../scripts/core/face-frame-math.mjs";

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const sameRect = (a, b, eps = 1e-3) => ["x", "y", "w", "h"].every((k) => near(a[k], b[k], eps));

const IMG = { w: 600, h: 900 };
const CARD = { w: 172, h: 50 };
const TURN = { w: 206, h: 96 };

/**
 * Where image point (u, v) lands on a card under a stored frame, exactly as the
 * stylesheet draws it: object-position and transform-origin p, then
 * translate(t) scale(S).
 */
function drawCover(frame, u, v, img, box, contain = false) {
  const s0 = (contain ? Math.min : Math.max)(box.w / img.w, box.h / img.h);
  const axis = (p, t, B, D, point) => B * p + t * B + frame.scale * (point * s0 - D * p);
  return {
    x: axis(frame.x / 100, (frame.tx ?? 0) / 100, box.w, img.w * s0, u),
    y: axis(frame.y / 100, (frame.ty ?? 0) / 100, box.h, img.h * s0, v)
  };
}

test("a crop written for the cards draws exactly that crop, at any zoom, on or off the picture", () => {
  // Written as a contain fit: the whole picture is inside the element, so no
  // part of a crop is ever cut away by the element's box.
  const crops = [
    { x: 100, y: 120, w: 300 },
    { x: -400, y: 50, w: 600 }, // half off the left, at the picture's own width: no singular zoom
    { x: 20, y: 800, w: 2000 }, // zoomed out past the picture, mostly below it
    { x: 255, y: 210, w: 12 }
  ];
  for (const box of [CARD, TURN]) {
    for (const c of crops) {
      const crop = { ...c, h: c.w / (box.w / box.h) };
      const frame = cropToCover(crop, IMG, box, { contain: true });
      assert.equal(frame.x, 50);
      assert.equal(frame.y, 50);
      const tl = drawCover(frame, crop.x, crop.y, IMG, box, true);
      const br = drawCover(frame, crop.x + crop.w, crop.y + crop.h, IMG, box, true);
      assert.ok(near(tl.x, 0, 1e-2) && near(tl.y, 0, 1e-2), `top-left of ${JSON.stringify(c)} lands on the corner (${tl.x}, ${tl.y})`);
      assert.ok(near(br.x, box.w, 1e-2) && near(br.y, box.h, 1e-2), `bottom-right lands on the far corner (${br.x}, ${br.y})`);
      assert.ok(sameRect(coverToCrop(frame, IMG, box, { contain: true }), crop, 1e-2), "and reads back as the same crop");
    }
  }
});

test("an eye frame the locator wrote reads back as the crop it was made for", () => {
  const crop = { x: 210, y: 160, width: 180, height: 180 / (CARD.w / CARD.h) };
  const frame = coverPlacement(crop, IMG.w, IMG.h, CARD.w, CARD.h);
  const back = coverToCrop(frame, IMG, CARD);
  const p = projectCover(frame, back.x, back.y, IMG.w, IMG.h, CARD.w, CARD.h);
  assert.ok(near(p.x, 0, 0.05) && near(p.y, 0, 0.05), `the crop's corner is the card's (${p.x}, ${p.y})`);
  assert.ok(near(back.w, crop.width, 0.5), `same width (${back.w} vs ${crop.width})`);
});

test("an older hand frame (crop point, no translate) still reads as what it drew", () => {
  const old = { x: 50, y: 20, scale: 1.6 };
  const crop = coverToCrop(old, IMG, CARD);
  const p = drawCover(old, crop.x, crop.y, IMG, CARD);
  assert.ok(near(p.x, 0, 1e-6) && near(p.y, 0, 1e-6));
  const redrawn = cropToCover(crop, IMG, CARD, { contain: true });
  const q = drawCover(redrawn, crop.x + crop.w / 2, crop.y + crop.h / 2, IMG, CARD, true);
  assert.ok(near(q.x, CARD.w / 2, 1e-2) && near(q.y, CARD.h / 2, 1e-2), "rewritten in the new form, the same middle");
});

test("the HUD plinth's frame and the stream's focus are exact inverses", () => {
  const box = { w: 148, h: 188 };
  for (const f of [{ x: 0, y: 0, scale: 1 }, { x: 40, y: -60, scale: 3 }, { x: -500, y: 300, scale: 0.25 }]) {
    const back = cropToContain(containToCrop(f, IMG, box), IMG, box);
    for (const k of ["x", "y", "scale"]) assert.ok(near(back[k], f[k], 1e-3), `${k}: ${back[k]} vs ${f[k]}`);
  }
  const aspect = 8.2 / 4.4;
  for (const focus of [{ x: 0.1, y: 0.2, w: 0.5 }, { x: -1, y: 3, w: 4 }]) {
    const back = cropToFocus(focusToCrop(focus, IMG, aspect), IMG);
    for (const k of ["x", "y", "w"]) assert.ok(near(back[k], focus[k], 1e-4));
  }
});

test("a zoom about a point keeps that point still, and a pan moves by what it is told", () => {
  const crop = { x: 100, y: 80, w: 300, h: 300 / 3.44 };
  const u = 240, v = 130;
  const z = zoomAbout(crop, 1.7, u, v, IMG);
  // the point's place in the frame, as a fraction, is unchanged
  assert.ok(near((u - crop.x) / crop.w, (u - z.x) / z.w) && near((v - crop.y) / crop.h, (v - z.y) / z.h));
  assert.ok(near(z.w, crop.w / 1.7) && near(z.w / z.h, crop.w / crop.h));
  const far = zoomAbout(crop, 1e-6, u, v, IMG);
  assert.ok(near(far.w, IMG.w * CROP_ZOOM.max), "zoom out stops at CROP_ZOOM.max");
  const close = zoomAbout(crop, 1e6, u, v, IMG);
  assert.ok(near(close.w, IMG.w * CROP_ZOOM.min), "zoom in stops at CROP_ZOOM.min");
  assert.deepEqual(panBy(crop, -5000, 3), { ...crop, x: crop.x - 5000, y: crop.y + 3 });
});

test("fill, fit and the eye line", () => {
  const fill = fillCrop(IMG, 3.44), fit = fitCrop(IMG, 3.44);
  assert.ok(near(fill.w, IMG.w) && fill.h <= IMG.h, "a wide frame filled by a tall picture spans its width");
  assert.ok(near(fit.h, IMG.h) && fit.w >= IMG.w, "fitted, the whole picture is inside");
  const placed = placePoint(fill, 300, 200, 0.4, 0.48);
  assert.ok(near(placed.x + 0.4 * placed.w, 300) && near(placed.y + 0.48 * placed.h, 200));
  assert.ok(sameCrop(fill, { ...fill, x: fill.x + 0.01 }, IMG));
  assert.ok(!sameCrop(fill, { ...fill, x: fill.x + 1 }, IMG));
});
