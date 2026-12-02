import test from "node:test";
import assert from "node:assert/strict";

import { dragPlacement, cardDragOffset, drawnScale } from "../scripts/features/initiative/util.mjs";

const VIEW = { w: 1920, h: 1080 };
// The handle sits at the rail's top right, as the sheet draws it.
const HANDLE = { x: 300, y: 0, w: 22, h: 22 };

test("a dragged rail goes where it is put, even with its tail off the screen", () => {
  // A rail far taller than the window: the old clamp gave it a negative bound
  // and snapped it upward. Now it sits exactly where it was dropped.
  assert.deepEqual(dragPlacement(1500, 400, HANDLE, VIEW), { x: 1500, y: 400 });
  assert.deepEqual(dragPlacement(1550, 900, HANDLE, VIEW), { x: 1550, y: 900 });
  // Off the left edge and over the top are allowed while the handle is visible.
  assert.deepEqual(dragPlacement(-250, 0, HANDLE, VIEW), { x: -250, y: 0 });
});

test("the drag handle never leaves the screen", () => {
  const far = dragPlacement(5000, 5000, HANDLE, VIEW);
  assert.equal(far.x + HANDLE.x + HANDLE.w, VIEW.w);
  assert.equal(far.y + HANDLE.y + HANDLE.h, VIEW.h);
  const back = dragPlacement(-5000, -5000, HANDLE, VIEW);
  assert.equal(back.x + HANDLE.x, 0);
  assert.equal(back.y + HANDLE.y, 0);
});

test("without a measured handle a corner of the rail stays on screen", () => {
  const far = dragPlacement(5000, 5000, null, VIEW);
  assert.ok(far.x < VIEW.w && far.y < VIEW.h);
  assert.deepEqual(dragPlacement(-5000, -5000, null, VIEW), { x: 0, y: 0 });
});

test("the sheet's own drag path uses the bounds, not the window clamp", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../scripts/features/initiative/gluniverse-initiative.mjs", import.meta.url), "utf8");
  const move = src.slice(src.indexOf("onPointerMove = event"), src.indexOf("onPointerUp = async"));
  assert.match(move, /dragPlacement\(/);
  assert.doesNotMatch(move, /offsetHeight|offsetWidth/);
  // A drag moves the rail and never resizes it: the drop measures the fit as a
  // dragged rail, from the default top, not from where it landed.
  assert.match(src, /measureFloatingControls\(\{ dragged: true \}\)/);
});

test("a dragged card follows the pointer at any interface scale", () => {
  // The shell is scaled by a transform, so screen px are divided back out.
  assert.equal(cardDragOffset(100, 1), 100);
  assert.equal(cardDragOffset(150, 1.5), 100);
  assert.equal(cardDragOffset(80, 0.8), 100);
  assert.equal(cardDragOffset(-30, 1.5), -20);
  assert.equal(cardDragOffset(100, 0), 100);
  assert.equal(drawnScale({ offsetWidth: 284, getBoundingClientRect: () => ({ width: 426 }) }), 1.5);
  assert.equal(drawnScale({ offsetWidth: 0, getBoundingClientRect: () => ({ width: 426 }) }), 1);
  assert.equal(drawnScale(null), 1);
});
