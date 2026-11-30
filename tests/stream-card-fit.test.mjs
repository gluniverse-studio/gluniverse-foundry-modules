import { test } from "node:test";
import assert from "node:assert/strict";
import { fitType, floorOf } from "../scripts/features/stream-cards/cards/fit.mjs";

/**
 * A stand-in for a one-line name: its width follows its type factor, but not linearly, the way a
 * face with an optical-size axis does (smaller type is set a little wider for its size).
 */
function fakeName(natural) {
  const props = new Map();
  return {
    style: {
      setProperty: (k, v) => props.set(k, v),
      removeProperty: (k) => props.delete(k),
      getPropertyValue: (k) => props.get(k) ?? "",
    },
    get k() { return Number(props.get("--n") ?? 1); },
    get scrollWidth() { const k = this.k; return Math.ceil(natural * k * (1 + 0.12 * (1 - k))); },
  };
}

test("a name that fits keeps its size", () => {
  const n = fakeName(150);
  assert.equal(fitType(n, 200, floorOf(1.9), "--n"), 150);
  assert.equal(n.k, 1);
});

test("a name too wide steps down until it fits, even when width is not linear in size", () => {
  const n = fakeName(216);
  const width = fitType(n, 191, floorOf(1.9), "--n");
  assert.ok(width <= 191, `ends at ${width}px in 191px`);
  assert.ok(n.k < 1 && n.k >= floorOf(1.9));
});

test("the type never goes below the floor: a name wider than that is left for the ellipsis", () => {
  const n = fakeName(400);
  const width = fitType(n, 150, floorOf(1.9), "--n");
  assert.equal(n.k, Number(floorOf(1.9).toFixed(3)));
  assert.ok(width > 150);
});

test("the floor is 1.25u, the legibility floor, for every size", () => {
  assert.equal(floorOf(1.9) * 1.9, 1.25);
  assert.equal(floorOf(1.45) * 1.45, 1.25);
  assert.equal(floorOf(1), 1);
});

test("a refit starts from the full size, so a shorter name gets its size back", () => {
  const n = fakeName(300);
  fitType(n, 200, floorOf(1.9), "--n");
  assert.ok(n.k < 1);
  const short = fakeName(120);
  short.style.setProperty("--n", "0.7");
  fitType(short, 200, floorOf(1.9), "--n");
  assert.equal(short.k, 1);
});
