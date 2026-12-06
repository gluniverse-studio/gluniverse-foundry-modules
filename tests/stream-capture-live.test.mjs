/**
 * What the capture login shows that every player's screen also shows
 * (Innocent Lost, 2026-12-03: no crit cut-in and no GM dice on the stream, and
 * a "manual" camera that kept zooming in and out).
 *
 *   node --test tests/stream-capture-live.test.mjs
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { legacyConflicts } from "../scripts/core/legacy-conflicts.mjs";
import { holdCaptureVisible, pageReportsHidden } from "../scripts/features/stream/capture-visibility.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("a standalone module still enabled beside the feature that replaced it is named once, with every feature it doubles", () => {
  const features = [
    { id: "stream", legacy: { id: "gluniverse-stream" } },
    { id: "stream-cards", legacy: { id: "gluniverse-stream" } },
    { id: "critical", legacy: { id: "gluniverse-critical" } },
    { id: "initiative", legacy: { id: "gluniverse-initiative" } },
    { id: "theatre" }
  ];
  const active = new Set(["gluniverse-stream", "gluniverse-initiative"]);
  const enabled = new Set(["stream", "stream-cards", "critical"]);
  assert.deepEqual(
    legacyConflicts(features, (m) => active.has(m), (f) => enabled.has(f)),
    [{ module: "gluniverse-stream", features: ["stream", "stream-cards"] }]
  );
  // Nothing enabled beside it: the old module alone is not a conflict.
  assert.deepEqual(legacyConflicts(features, () => true, () => false), []);
});

test("every feature that replaced a standalone module names it, so the warning can find it", () => {
  for (const [feature, id] of [["stream", "gluniverse-stream"], ["critical", "gluniverse-critical"]]) {
    assert.match(read(`scripts/features/${feature}/index.mjs`), new RegExp(`legacy:\\s*\\{[\\s\\S]*?id:\\s*"${id}"`), feature);
  }
  assert.match(read("scripts/main.mjs"), /warnLegacyConflicts\(Suite\)/);
  assert.ok(JSON.parse(read("lang/en.json"))["GLS.legacy.conflict"]?.includes("{modules}"));
});

/** A document whose page says hidden, the way an OBS browser source can while it is on air. */
function hiddenDocument() {
  class FakeDocument extends EventTarget {
    get hidden() { return true; }
    get visibilityState() { return "hidden"; }
  }
  return new FakeDocument();
}

test("stream mode holds the capture page visible, flushes what was parked, and gives the browser's answer back", () => {
  const doc = hiddenDocument();
  let changes = 0;
  doc.addEventListener("visibilitychange", () => changes++);
  assert.equal(pageReportsHidden(doc), true);

  assert.equal(holdCaptureVisible(true, doc), true);
  assert.equal(doc.hidden, false);
  assert.equal(doc.visibilityState, "visible");
  assert.equal(pageReportsHidden(doc), true, "the browser's own answer is still readable");
  assert.equal(changes, 1, "Dice So Nice flushes the rolls it parked on visibilitychange");
  assert.equal(holdCaptureVisible(true, doc), true);
  assert.equal(changes, 1, "a second hold announces nothing");

  assert.equal(holdCaptureVisible(false, doc), false);
  assert.equal(doc.hidden, true);
  assert.equal(doc.visibilityState, "hidden");
  assert.equal(changes, 2);
});

test("stream mode takes the hold on start and drops it on stop", () => {
  const src = read("scripts/features/stream/stream-mode.js");
  const activate = src.slice(src.indexOf("  activate("), src.indexOf("  deactivate("));
  const deactivate = src.slice(src.indexOf("  deactivate("), src.indexOf("  reportStatus("));
  assert.match(activate, /holdCaptureVisible\(true\)/);
  assert.match(deactivate, /holdCaptureVisible\(false\)/);
});

test("the crit cut-in is drawn over the stream's overlay, in the sheet and in the inline style", () => {
  const streamZ = Number(/\.gluniverse-stream-overlay-root\s*\{[^}]*z-index:\s*(\d+)/.exec(read("styles/stream.css"))[1]);
  const cssZ = Number(/#gls-critical-overlay\s*\{[^}]*z-index:\s*(\d+)/.exec(read("styles/critical.css"))[1]);
  const jsZ = Number(/const OVERLAY_Z_INDEX = (\d+);/.exec(read("scripts/features/critical/module.js"))[1]);
  assert.ok(cssZ > streamZ, `critical.css ${cssZ} must sit over the stream overlay ${streamZ}`);
  assert.equal(jsZ, cssZ);
});

test("one cut-in that never settles cannot hold the queue for the rest of the session", () => {
  const src = read("scripts/features/critical/module.js");
  const drain = src.slice(src.indexOf("async function drain()"), src.indexOf("function pruneSeen("));
  assert.match(drain, /Promise\.race\(\[runCinematic\(slot\.event\), capped\]\)/);
  assert.match(drain, /CINEMATIC_HARD_CAP_MS/);
});
