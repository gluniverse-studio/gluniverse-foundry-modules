import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

import {
  SCALE_SURFACES, SCALED_FEATURES, CORE_SURFACES, sanitizeFactors, effectiveScale, FEATURE_SCALE_DEFAULTS,
  windowOwner, factorVar, FEATURE_SCALE_MIN, FEATURE_SCALE_MAX, UI_SCALE_MIN, UI_SCALE_MAX,
} from "../scripts/core/ui-scale.mjs";

const ROOT = new URL("../", import.meta.url);
const read = (rel) => readFileSync(new URL(rel, ROOT), "utf8");
const css = read("styles/gl-tokens.css").replace(/\/\*[\s\S]*?\*\//g, "");
const norm = (sel) => sel.trim().replace(/\s+/g, " ");

// Every `selector { --gl-ui-scale: calc(... var(--gl-ui-scale-f-<id>, 1)) }`
// block in gl-tokens.css, as feature id → selectors.
function featureBlocks() {
  const out = new Map();
  for (const m of css.matchAll(/([^{}]+)\{\s*--gl-ui-scale:\s*calc\(var\(--gl-ui-scale-global, 1\) \* var\(--gl-ui-scale-f-([a-z0-9-]+), 1\)\);\s*\}/g)) {
    const id = m[2];
    const sels = m[1].split(",").map(norm).filter(Boolean);
    out.set(id, [...(out.get(id) ?? []), ...sels]);
  }
  return out;
}

function zoomList() {
  const m = css.match(/([^{}]+)\{\s*zoom: var\(--gl-ui-scale, 1\);\s*\}/);
  assert.ok(m, "gl-tokens.css has the zoom list");
  return m[1].split(",").map(norm).filter(Boolean);
}

test("every feature HUD root takes its own feature's scale, and nothing else does", () => {
  const blocks = featureBlocks();
  for (const id of SCALED_FEATURES) {
    const roots = SCALE_SURFACES[id].roots.map(norm).sort();
    assert.deepEqual((blocks.get(id) ?? []).sort(), roots, `${id}: gl-tokens.css block matches SCALE_SURFACES.roots`);
  }
  for (const id of blocks.keys()) assert.ok(SCALED_FEATURES.includes(id), `${id} in gl-tokens.css is a scaled feature`);
  // The core surfaces follow the global scale only.
  assert.ok(!blocks.has(CORE_SURFACES));
});

test("the zoom list is every root except the initiative rail, which scales by transform", () => {
  const all = Object.values(SCALE_SURFACES).flatMap((s) => s.roots).map(norm);
  const expected = all.filter((r) => r !== ".gluni-initiative").sort();
  assert.deepEqual(zoomList().sort(), expected);
  assert.match(read("styles/initiative.css"), /transform: scale\(calc\(var\(--gl-ui-scale, 1\) \* var\(--gluni-fit, 1\)\)\)/);
});

test("--gl-ui-scale is registered as an inherited number and the global stays reachable", () => {
  assert.match(css, /@property --gl-ui-scale \{\s*syntax: "<number>";\s*inherits: true;\s*initial-value: 1;\s*\}/);
  assert.match(css, /--gl-ui-scale-global: var\(--gl-ui-scale, 1\);/);
});

test("every scaled feature is a real feature id", () => {
  const ids = new Set();
  const walk = (dir) => {
    for (const e of readdirSync(new URL(dir, ROOT), { withFileTypes: true })) {
      if (e.isDirectory()) walk(`${dir}${e.name}/`);
      else if (/\.(mjs|js)$/.test(e.name)) {
        const src = read(`${dir}${e.name}`);
        for (const m of src.matchAll(/FEATURE_ID\s*=\s*"([^"]+)"/g)) ids.add(m[1]);
        for (const m of src.matchAll(/\bid:\s*"(clocks-[a-z]+)"/g)) ids.add(m[1]);
        // An adapter that registers with a literal id (its first `id:`).
        if (e.name === "index.mjs") { const m = src.match(/Suite\.register\(\{\s*id:\s*"([a-z0-9-]+)"/) ?? src.match(/^\s*id:\s*"([a-z0-9-]+)"/m); if (m) ids.add(m[1]); }
      }
    }
  };
  walk("scripts/features/");
  for (const id of SCALED_FEATURES) assert.ok(ids.has(id), `${id} is registered by some feature`);
});

test("each window belongs to exactly one owner", () => {
  const seen = new Map();
  for (const [owner, s] of Object.entries(SCALE_SURFACES)) {
    for (const k of [...s.ids, ...s.classes]) {
      assert.ok(!seen.has(k), `${k} listed under ${seen.get(k)} and ${owner}`);
      seen.set(k, owner);
    }
  }
  assert.equal(windowOwner({ id: "gltimer-panel", options: {} }), "timer");
  assert.equal(windowOwner({ id: "x", options: { classes: ["glhex-app"] } }), "hexcrawl");
  assert.equal(windowOwner({ id: "gl-portrait-cropper", options: { classes: ["gl-portrait-cropper"] } }), CORE_SURFACES);
  assert.equal(windowOwner({ id: "gltimer-panel", options: { window: { positioned: false } } }), null);
  // The windows that host the sliders are never scaled.
  assert.equal(windowOwner({ id: "gls-control-center", options: {} }), null);
  assert.equal(windowOwner({ id: "gls-ui-scale", options: { classes: ["gls-ui-scale"] } }), null);
});

test("a feature is drawn at the global scale times its own factor", () => {
  assert.equal(effectiveScale(1.5, {}, "initiative"), 1.125, "the initiative rail's default factor is 0.75");
  assert.equal(effectiveScale(1.5, {}, "timer"), 1.5);
  assert.equal(effectiveScale(1.5, { initiative: 0.8 }, "initiative"), 1.2);
  assert.equal(effectiveScale(1.5, { initiative: 0.8 }, "timer"), 1.5);
  assert.equal(effectiveScale(1.2, { [CORE_SURFACES]: 2 }, CORE_SURFACES), 1.2);
  assert.equal(effectiveScale(9, {}, "timer"), UI_SCALE_MAX);
  assert.equal(effectiveScale(0.1, {}, "timer"), UI_SCALE_MIN);
  assert.equal(factorVar("pf2e-rail"), "--gl-ui-scale-f-pf2e-rail");
});

test("stored factors are made total: known features, bounded, defaults filled, and a default 1 dropped", () => {
  const init = { initiative: FEATURE_SCALE_DEFAULTS.initiative };
  assert.equal(FEATURE_SCALE_DEFAULTS.initiative, 0.75);
  assert.deepEqual(sanitizeFactors(null), init);
  assert.deepEqual(sanitizeFactors("x"), init);
  assert.deepEqual(sanitizeFactors({ initiative: 1, timer: 1.25, nope: 2, [CORE_SURFACES]: 2 }), { initiative: 1, timer: 1.25 }, "a chosen 1 is kept where the default is not 1");
  assert.deepEqual(sanitizeFactors(sanitizeFactors({ initiative: 1 })), { initiative: 1 }, "and survives the next read");
  assert.deepEqual(sanitizeFactors({ timer: 99, insight: -3 }), { ...init, timer: FEATURE_SCALE_MAX, insight: FEATURE_SCALE_MIN });
  assert.deepEqual(sanitizeFactors({ timer: "1.3", stage: "abc" }), { ...init, timer: 1.3 });
});

test("every string the Interface Scale window prints resolves", () => {
  const lang = JSON.parse(read("lang/en.json"));
  const src = read("scripts/core/ui-scale-app.mjs") + read("scripts/core/settings.mjs");
  const keys = new Set([...src.matchAll(/"(GLS\.(?:uiScale|config\.uiScale)[A-Za-z.]*)"/g)].map((m) => m[1]));
  assert.ok(keys.size > 8);
  for (const k of keys) assert.ok(typeof lang[k] === "string" && lang[k].length, `${k} is in lang/en.json`);
});
