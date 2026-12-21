import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  CARD_BOX, EYE_FRAMES, EYE_X, STRIP_BLEED, cardKind, eyeFrames, hpReading, hpTone, mayReadHp, medallion, medallionKind, nextCandidate, roundDial,
  portraitHeight, stripBoxes
} from "../scripts/features/initiative/cutline.mjs";
import { projectCover } from "../scripts/core/face-frame-math.mjs";

const css = readFileSync(new URL("../styles/initiative.css", import.meta.url), "utf8").replaceAll("\r\n", "\n");
const MODES = { NONE: 0, CONTROL: 10, OWNER_HOVER: 20, HOVER: 30, OWNER: 40, ALWAYS: 50 };
const BOX = { normal: CARD_BOX.normal, expanded: CARD_BOX.active };

/** Where an image point lands in a mode's strip (box = strip + bleed). */
function land(entry, frames, mode, u, v) {
  const box = BOX[mode];
  return projectCover(frames[mode], u * entry.w, v * entry.h, entry.w, entry.h, box.strip + STRIP_BLEED, portraitHeight(box));
}

test("the eye line sits on the same line of every row, whatever the art", () => {
  const cast = [
    { k: "s", w: 872, h: 1472, b: [0.10, 0.018, 0.80, 0.498], e: [0.50, 0.351] },
    { k: "s", w: 678, h: 715, b: [0.10, 0.028, 0.80, 0.711], e: [0.47, 0.431] },
    { k: "s", w: 570, h: 877, b: [0.12, 0.02, 0.60, 0.37], e: [0.49, 0.273] }
  ];
  for (const mode of ["normal", "expanded"]) {
    const lines = cast.map(entry => land(entry, eyeFrames(entry), mode, entry.e[0], entry.e[1]));
    for (const point of lines) {
      assert.ok(Math.abs(point.y - portraitHeight(BOX[mode]) * EYE_FRAMES[mode].eyeLine) < 1.5, `${mode}: eye line at ${point.y}`);
      // Across the strip the eyes sit at EYE_X where the art is wide enough; a
      // crop wider than the art is held inside it, so the open band may drift.
      if (mode === "normal") assert.ok(Math.abs(point.x - BOX[mode].strip * EYE_X) < 1.5, `${mode}: eyes at ${point.x}`);
      else assert.ok(point.x > BOX[mode].strip * 0.3 && point.x < BOX[mode].strip * 0.75, `${mode}: eyes at ${point.x}`);
    }
  }
});

test("every row is framed for the box it is drawn in, on the edge the rail is on", () => {
  // Art wide enough for every band: a crop wider than the art is held inside it and may drift.
  const entry = { k: "s", w: 872, h: 1472, b: [0.34, 0.06, 0.30, 0.20], e: [0.50, 0.17] };
  const rows = [
    {}, { delayed: true }, { defeated: true },
    { boss: { tier: "greater" } }, { boss: { tier: "supreme" } }, { boss: { tier: "supreme" }, bossTurn: { index: 2, of: 3 } },
    // cardKind's order: a boss that is delayed or down takes that row's box.
    { boss: { tier: "supreme" }, delayed: true }, { boss: { tier: "greater" }, defeated: true }
  ];
  assert.equal(stripBoxes({ next: true }).normal, CARD_BOX.next);
  assert.equal(stripBoxes(rows[6]).normal, CARD_BOX.delayed);
  assert.equal(stripBoxes(rows[7]).normal, CARD_BOX.down);
  assert.equal(stripBoxes(rows[4]).expanded, CARD_BOX.activeBossSupreme);
  for (const card of rows) {
    const boxes = stripBoxes(card);
    for (const edge of ["right", "left"]) {
      const frames = eyeFrames(entry, { edge, boxes });
      for (const mode of ["normal", "expanded"]) {
        const box = boxes[mode];
        const wrap = box.strip + STRIP_BLEED;
        const eye = projectCover(frames[mode], entry.e[0] * entry.w, entry.e[1] * entry.h, entry.w, entry.h, wrap, portraitHeight(box));
        assert.ok(Math.abs(eye.y - portraitHeight(box) * EYE_FRAMES[mode].eyeLine) < 1.5, `${JSON.stringify(card)} ${edge} ${mode}: eye line at ${eye.y} of ${portraitHeight(box)}`);
        // The same distance from the cut on either rail: the bleed swaps sides, the art does not flip.
        // (At rest; the open band's crop can be wider than the art, and is held inside it.)
        const fromCut = edge === "left" ? wrap - eye.x : eye.x;
        if (mode === "normal") assert.ok(Math.abs(fromCut - box.strip * EYE_X) < 1.5, `${JSON.stringify(card)} ${edge} ${mode}: eyes ${fromCut} from the cut`);
      }
    }
  }
});

test("a boss's mask is centred on its head as drawn, through the portrait's own scale", () => {
  const entry = { k: "s", w: 872, h: 1472, b: [0.34, 0.06, 0.30, 0.20], e: [0.50, 0.17] };
  const boxes = stripBoxes({ boss: { tier: "greater" } });
  const frames = eyeFrames(entry, { boxes });
  for (const mode of ["normal", "expanded"]) {
    const box = boxes[mode];
    const wrap = box.strip + STRIP_BLEED;
    const head = projectCover(frames[mode], (entry.b[0] + entry.b[2] / 2) * entry.w, (entry.b[1] + entry.b[3] / 2) * entry.h, entry.w, entry.h, wrap, portraitHeight(box));
    assert.ok(frames[mode].scale > 1.2, "the band is a real enlargement, so a mask stated after the scale would miss");
    // The sheet applies the mask on the image's box and then scales that box about the crop point.
    const drawn = (local, origin) => origin + (local - origin) * frames[mode].scale;
    assert.ok(Math.abs(drawn(frames.mask[mode].x, frames[mode].x) - (head.x / wrap) * 100) < 0.5 * frames[mode].scale, `${mode}: mask x`);
    assert.ok(Math.abs(drawn(frames.mask[mode].y, frames[mode].y) - (head.y / portraitHeight(box)) * 100) < 0.5 * frames[mode].scale, `${mode}: mask y`);
  }
});

test("the hero opens a panoramic crop above a separate baseline", () => {
  const box = CARD_BOX.active;
  assert.ok(box.strip > CARD_BOX.normal.strip * 4);
  assert.ok(portraitHeight(box) > CARD_BOX.normal.h);
  assert.equal(box.h - portraitHeight(box), 36);
  const full = { k: "s", w: 1000, h: 2000, b: [.41,.12,.18,.10], e: [.5,.17] };
  const frames = eyeFrames(full);
  const span = mode => (land(full, frames, mode, .5, 1).y - land(full, frames, mode, .5, 0).y) / portraitHeight(BOX[mode]);
  assert.ok(span("expanded") > span("normal"), "the panoramic shot moves in from the smaller face");
});

test("art with no head found, framed tokens and unsized entries all get an answer", () => {
  const none = eyeFrames({ k: "n", w: 762, h: 927 });
  assert.ok(none.normal.scale >= 1 && Number.isFinite(none.normal.y));
  const framed = eyeFrames({ k: "f", w: 280, h: 280 });
  assert.ok(framed.expanded.scale >= 1);
  assert.equal(eyeFrames(null), null);
  assert.equal(eyeFrames({ k: "s", w: 0, h: 0, b: [0, 0, 1, 1] }), null);
});

test("small art is shown wider instead of enlarged past the bound", () => {
  const small = { k: "s", w: 140, h: 140, b: [0.25, 0.1, 0.5, 0.6], e: [0.5, 0.38] };
  const big = { ...small, w: 1400, h: 1400 };
  const drawn = (entry, frames) => {
    const a = land(entry, frames, "normal", 0, 0), b = land(entry, frames, "normal", 1, 0);
    return (b.x - a.x) / entry.w;
  };
  assert.ok(drawn(small, eyeFrames(small, { dpr: 1 })) <= 2.05, "never more than MAX_UPSCALE device px per source px");
  assert.ok(drawn(small, eyeFrames(small, { dpr: 2 })) <= drawn(small, eyeFrames(small, { dpr: 1 })) + 1e-6);
  assert.ok(drawn(big, eyeFrames(big)) < 1, "large art is not affected");
});

test("hit points: a viewer who may not read them is handed no number at all", () => {
  const bar = { type: "bar", value: 9, max: 46 };
  const token = { displayBars: MODES.OWNER, hidden: false };
  const hidden = hpReading(bar, token, { isGM: false, observer: false, tokenVisible: true, modes: MODES });
  assert.deepEqual(hidden, { hidden: true });
  assert.deepEqual(Object.keys(hidden), ["hidden"]);
  const gm = hpReading(bar, token, { isGM: true, modes: MODES });
  assert.deepEqual({ value: gm.value, max: gm.max, tone: gm.tone }, { value: 9, max: 46, tone: "low" });
  assert.equal(hpReading(null, token, { isGM: true }), null);
  assert.equal(hpReading({ type: "value", value: 3 }, token, { isGM: true }), null);
  assert.equal(hpReading({ type: "bar", value: 3, max: 0 }, token, { isGM: true }), null);
});

test("hit points: only Foundry's own answer lets a non-owner read them", () => {
  const view = { isGM: false, observer: false, tokenVisible: true, modes: MODES };
  for (const [mode, may] of [["NONE", false], ["CONTROL", false], ["OWNER_HOVER", false], ["OWNER", false], ["HOVER", true], ["ALWAYS", true]]) {
    assert.equal(mayReadHp({ displayBars: MODES[mode], hidden: false }, view), may, mode);
  }
  assert.equal(mayReadHp({ displayBars: MODES.ALWAYS, hidden: true }, view), false, "a hidden token");
  assert.equal(mayReadHp({ displayBars: MODES.ALWAYS, hidden: false }, { ...view, tokenVisible: false }), false, "a token out of sight");
  assert.equal(mayReadHp({ displayBars: MODES.ALWAYS, isSecret: true }, { ...view, observer: true }), false, "a secret token");
  assert.equal(mayReadHp({ displayBars: MODES.NONE }, { ...view, observer: true }), true, "an observer can open the sheet");
  assert.equal(mayReadHp(null, view), false);
  assert.equal(mayReadHp({ displayBars: MODES.ALWAYS }, { ...view, modes: {} }), false, "unknown modes fail closed");
});

test("hit points step on Resource Bars' lines", () => {
  assert.deepEqual([1, 0.51, 0.5, 0.26, 0.25, 0].map(hpTone), ["ok", "ok", "mid", "mid", "low", "low"]);
});

test("a card model maps to one box and one medallion", () => {
  assert.equal(cardKind({ defeated: true }), "down");
  assert.equal(cardKind({ defeated: true, active: true }), "active");
  assert.equal(cardKind({ delayed: true, boss: {} }), "delayed");
  assert.equal(cardKind({ boss: {} }), "boss");
  assert.equal(cardKind({}), "normal");
  assert.equal(medallionKind({ mystery: true, boss: {}, disposition: "hostile" }), "secret", "a masked boss shows no crown");
  assert.equal(medallionKind({ disposition: "nonsense" }), "neutral");
  assert.match(medallion("boss"), /^<svg[^>]*aria-hidden="true"/);
});

test("the sheet states the boxes cutline.mjs composes for", () => {
  const rule = selector => {
    const at = css.indexOf(`\n${selector} {`);
    assert.ok(at >= 0, `${selector} is stated`);
    return css.slice(at, css.indexOf("}", at));
  };
  const px = (text, property) => Number(text.match(new RegExp(`${property}:\\s*(?:min\\()?(-?[\\d.]+)px`))?.[1]);
  assert.equal(px(rule(".gluni-card-surface"), "min-height"), CARD_BOX.normal.h);
  assert.equal(px(rule(".gluni-card--active .gluni-card-surface"), "min-height"), CARD_BOX.active.h);
  assert.equal(px(rule(".gluni-card--active"), "--gluni-foot"), CARD_BOX.active.foot);
  assert.equal(px(rule(".gluni-card--next:not(.gluni-card--boss) .gluni-card-surface"), "min-height"), CARD_BOX.next.h);
  assert.equal(px(rule(".gluni-card--next:not(.gluni-card--boss)"), "--gluni-strip"), CARD_BOX.next.strip);
  assert.equal(px(rule(".gluni-card--next:not(.gluni-card--boss)"), "width"), CARD_BOX.next.w);
  assert.equal(px(rule(".gluni-card--boss .gluni-card-surface"), "min-height"), CARD_BOX.boss.h);
  assert.equal(px(rule(".gluni-card--delayed .gluni-card-surface"), "min-height"), CARD_BOX.delayed.h);
  assert.equal(px(rule(".gluni-card--defeated:not(.gluni-card--active) .gluni-card-surface"), "min-height"), CARD_BOX.down.h);
  assert.equal(px(rule(".gluni-card"), "--gluni-strip"), CARD_BOX.normal.strip);
  assert.equal(px(rule(".gluni-card--active"), "--gluni-strip"), CARD_BOX.active.strip);
  assert.equal(px(rule(".gluni-card--boss"), "--gluni-strip"), CARD_BOX.boss.strip);
  assert.equal(px(rule(".gluni-card--delayed"), "--gluni-strip"), CARD_BOX.delayed.strip);
  assert.equal(px(rule(".gluni-card--delayed"), "width"), CARD_BOX.delayed.w);
  assert.equal(px(rule(".gluni-card--boss:not(.gluni-card--active)"), "width"), CARD_BOX.boss.w);
  // A boss's other rows, which the eye band is composed for too.
  assert.equal(px(rule(".gluni-card--boss-supreme .gluni-card-surface"), "min-height"), CARD_BOX.bossSupreme.h);
  assert.equal(px(rule(".gluni-card--boss-supreme"), "--gluni-strip"), CARD_BOX.bossSupreme.strip);
  assert.equal(px(rule(".gluni-card--boss-supreme:not(.gluni-card--active)"), "width"), CARD_BOX.bossSupreme.w);
  assert.equal(px(css.slice(css.indexOf("\n.gluni-card--boss-extra .gluni-card-surface,")), "min-height"), CARD_BOX.bossExtra.h);
  assert.equal(px(css.slice(css.indexOf("\n.gluni-card--boss-extra,\n")), "--gluni-strip"), CARD_BOX.bossExtra.strip);
  assert.equal(px(rule(".gluni-card--active.gluni-card--boss .gluni-card-surface"), "min-height"), CARD_BOX.activeBoss.h);
  assert.equal(px(rule(".gluni-card--active.gluni-card--boss-supreme .gluni-card-surface"), "min-height"), CARD_BOX.activeBossSupreme.h);
  assert.equal(px(css.slice(css.indexOf("\n.gluni-card--active.gluni-card--boss-extra .gluni-card-surface,")), "min-height"), CARD_BOX.activeBossExtra.h);
  // cardKind's order holds in the sheet: a delayed or fallen boss keeps that row's box.
  const boss = ":is(.gluni-card--boss, .gluni-card--boss-extra.gluni-card--boss-supreme";
  assert.equal(px(rule(`.gluni-card--delayed${boss}:not(.gluni-card--active)) .gluni-card-surface`), "min-height"), CARD_BOX.delayed.h);
  assert.equal(px(rule(`.gluni-card--delayed${boss}:not(.gluni-card--active))`), "--gluni-strip"), CARD_BOX.delayed.strip);
  assert.equal(px(rule(`.gluni-card--defeated:not(.gluni-card--active)${boss}) .gluni-card-surface`), "min-height"), CARD_BOX.down.h);
  assert.equal(px(rule(`.gluni-card--defeated:not(.gluni-card--active)${boss})`), "--gluni-strip"), CARD_BOX.down.strip);
  assert.match(css, new RegExp(`--gluni-card-w:\\s*${CARD_BOX.normal.w}px`));
  assert.match(css, new RegExp(`--gluni-rail-w:\\s*${CARD_BOX.active.w}px`));
  assert.match(css, new RegExp(`--gluni-bleed:\\s*${STRIP_BLEED}px`));
  // Chrome measures cqh from a definite height only: every slab height is stated twice.
  for (const block of css.matchAll(/\.gluni-card-surface \{([^}]*)\}/g)) {
    const min = block[1].match(/min-height:\s*(\d+)px/)?.[1];
    if (min) assert.match(block[1], new RegExp(`\\n\\s*height:\\s*${min}px`), `a slab ${min}px tall states its height`);
  }
});

const rail = readFileSync(new URL("../scripts/features/initiative/gluniverse-initiative.mjs", import.meta.url), "utf8");

test("the rail's header rules are scoped to the rail", () => {
  // Stat Block Import styles a `.gluni-header` of its own in a later sheet. A
  // bare selector here ties it on weight and loses on order: the header becomes
  // that sheet's grid and a GM's round block is squeezed to a sliver.
  const selectors = [...css.matchAll(/^([^{}\n@/]*\.gluni-header[^{}\n]*)\{/gm)].map(match => match[1].trim());
  assert.ok(selectors.length >= 2, "the header is styled");
  for (const selector of selectors) assert.match(selector, /^\.gluni-initiative\S* /, `${selector} starts at the rail's root`);
  const header = css.slice(css.indexOf("\n.gluni-initiative .gluni-header {"));
  assert.match(header.slice(0, header.indexOf("}")), /display:\s*flex/);
  assert.match(css, /\.gluni-initiative \.gluni-header::after \{\s*content:\s*none/);
  // The round block never gives way to the controls beside it.
  const chip = css.slice(css.indexOf("\n.gluni-round-chip {"));
  assert.match(chip.slice(0, chip.indexOf("}")), /flex:\s*0 0 auto/);
});

test("the rail is placed and fitted again when the window changes size", () => {
  assert.equal((rail.match(/window\.addEventListener\("resize", this\.onViewportResize\)/g) ?? []).length, 1, "one resize listener");
  assert.match(rail, /this\.onViewportResize = \(\) => this\.refitSoon\(\)/);
  const refit = rail.slice(rail.indexOf("\n  refit() {"));
  const body = refit.slice(0, refit.indexOf("\n  }\n"));
  assert.match(body, /this\._placement = null/, "the cached placement is measured again");
  assert.match(body, /this\.applyPosition\(/);
  assert.match(body, /this\.applyFloatingControls\(this\.measureFloatingControls\(\)\)/, "the fit is measured again");
});

test("NEXT skips the current actor, downed or invisible rows and actors after the next", () => {
  const rows = [{ id: "a" }, { id: "b", defeated: true }, { id: "c", hidden: true }, { id: "d" }, { id: "e" }, { id: "a" }];
  const marked = [];
  for (const row of rows) {
    const next = nextCandidate(row, "a", marked.length > 0);
    if (!row.hidden && next) marked.push(row.id);
  }
  assert.deepEqual(marked, ["d"]);
  assert.equal(nextCandidate({ id: "b" }, "a", false), true, "the active actor can be hidden");
});

test("guard breaks keep old settings but have no audio playback", () => {
  assert.doesNotMatch(rail, /playGuardBreakSound|AudioHelper|new Audio\(/);
  for (const setting of ["guardBreakSound", "guardBreakSoundVolume"]) {
    const start = rail.indexOf("game.settings.register(MODULE_ID, SETTINGS." + setting + ",");
    assert.notEqual(start, -1);
    assert.match(rail.slice(start, rail.indexOf("});", start)), /config: false/);
  }
});

test("the round dial uses only the displayed order, including on wrap and crowded rounds", () => {
  assert.equal(roundDial(null), "");
  assert.equal(roundDial({ index: 1, count: 0 }), "");
  const first = roundDial({ index: 1, count: 4 });
  assert.doesNotMatch(first, /dial-spent/);
  assert.match(first, /pathLength="4" stroke-dasharray="0.9 0.1"/);
  assert.match(roundDial({ index: 4, count: 4 }), /rotate\(270 30 30\)/);
  assert.match(roundDial({ index: 20, count: 40 }), /pathLength="40" stroke-dasharray="1 0"/);
});

test("portrait framing separates saved poses and uses the rail's boss and solo sizes", async t => {
  const { onInit } = await import("../scripts/features/initiative/gluniverse-initiative.mjs");
  const { portraitPanels } = await import("../scripts/core/portrait-panels.mjs");
  const { registerRailDecor, unregisterRailDecor } = await import("../scripts/core/rail-decor.mjs");
  globalThis.Hooks = { on() {} };
  globalThis.game = { user: { isGM: true }, settings: { get: (_, k) => k === "vr.boss.enabled" || "left" } };
  t.after(() => {
    unregisterRailDecor("test");
    delete globalThis.Hooks;
    delete globalThis.game;
  });
  onInit();
  let boss, saved = { v: 2, normal: { x: 50, y: 50, scale: 2, tx: 1, ty: 0 } };
  const actor = {
    type: "npc", img: "portrait.webp", name: "Test",
    getFlag: (_, key) => key === "vr.boss" ? boss : saved,
    update: change => { saved = Object.values(change)[0]; }
  };
  const panel = portraitPanels(actor).find(p => p.id === "initiative");
  const img = { w: 800, h: 1200 };
  const states = {};
  for (const { key, bleedLeft } of panel.surfaces(actor)) {
    assert.ok(bleedLeft);
    if (key === "expanded") { states[key] = { auto: true }; continue; }
    const { crop, set } = await panel.start(actor, key, img);
    assert.ok(set, "older resting crops still apply to all resting poses");
    states[key] = { img, crop, touched: key === "next" };
  }
  states.next.crop.x += 20;
  await panel.save(actor, states);
  assert.equal(saved.normal.tx, 1);
  assert.ok(Math.abs((await panel.start(actor, "next", img)).crop.x - states.next.crop.x) < 0.01);
  states.next.auto = true;
  await panel.save(actor, states);
  assert.equal(saved.next, undefined);
  assert.equal(saved.delayed.tx, 1);
  registerRailDecor("test", c => c.actor === actor ? { size: "boss" } : null);
  const sizes = () => panel.surfaces(actor).map(s => [s.key, s.box.w, s.box.h]);
  assert.deepEqual(sizes(), [["normal", 118, 58], ["expanded", 278, 74], ["delayed", 100, 40], ["down", 80, 28]]);
  assert.match(panel.preview(actor, "normal"), /gluni-card--boss-plain/);
  boss = { tier: "supreme" };
  assert.deepEqual(sizes().slice(0, 4), [["normal", 124, 64], ["expanded", 278, 80], ["extra", 112, 52], ["extraActive", 278, 70]]);
  for (const key of ["delayed", "down"]) assert.match(panel.preview(actor, key), /gluni-card--boss-supreme/);
});
