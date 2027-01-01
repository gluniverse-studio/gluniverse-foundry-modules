/**
 * Handouts: what lies on the map, waiting to be picked up.
 *
 * A piece of paper smaller than a square, with a slow ring. Players see one only where they
 * can see; a press picks it up. The GM moves one by dragging it and opens it with a press. The
 * mark says what kind of thing it is and no more: everybody's browser knows that much
 * (docs/HANDOUTS.md, "What a player can find out").
 */

import { SUITE_ID, warn } from "../../../core/const.mjs";
import { isStreamLogin, seesTruth } from "../../../core/gm-authority.mjs";
import { cssVar, hexToInt, motionScale } from "../../../core/theme.mjs";
import { HOOK_VIEW, SETTINGS } from "../constants.mjs";
import { act, titleOf, view } from "../runtime.mjs";
import { h, t } from "./parts.mjs";

/** The ground each kind is drawn in; the thing itself is never drawn here. */
const GROUND = { letter: 0xe9dcc0, picture: 0xf2f0ea, map: 0xd9c08f, object: 0x9a958c };
let layer = null;
let ticking = null;
let placing = null;

const handoutOf = (key) => { const e = Object.entries(view.state?.lying ?? {}).find(([, l]) => l.key === key); return e ? view.state.handouts[e[0]] : null; };

function draw(mark) {
  const size = (canvas.grid?.size ?? 100) * 0.7;
  const box = new PIXI.Container();
  box.position.set(mark.x, mark.y);
  box.glhoMark = mark;
  const ring = new PIXI.Graphics();
  // Dark under light, so it shows on any map.
  ring.lineStyle(Math.max(4, size * 0.1), 0x05060a, 0.45).drawCircle(0, 0, size * 0.62);
  ring.lineStyle(Math.max(2, size * 0.05), hexToInt(cssVar("--gl-is-paper", "#ecedf2")), 0.9).drawCircle(0, 0, size * 0.62);
  box.ring = box.addChild(ring);
  const g = box.sheet = box.addChild(new PIXI.Graphics());
  const w = size * (mark.kind === "map" || mark.kind === "picture" ? 0.98 : 0.72), hh = size * (mark.kind === "map" || mark.kind === "picture" ? 0.7 : 0.94);
  const x = -w / 2, y = -hh / 2, ink = 0x2a221a;
  g.beginFill(0x000000, 0.42).drawRect(x + size * 0.05, y + size * 0.07, w, hh).endFill();
  g.lineStyle(Math.max(1, size * 0.022), ink, 0.85).beginFill(GROUND[mark.kind] ?? GROUND.letter);
  if (mark.kind === "object") g.drawRoundedRect(x, y, w, hh, size * 0.12); else g.drawRect(x, y, w, hh);
  g.endFill();
  const line = Math.max(1, size * 0.035);
  if (mark.kind === "picture") {
    g.lineStyle(0).beginFill(0x59636b).drawRect(x + w * 0.08, y + hh * 0.1, w * 0.84, hh * 0.68).endFill();
    g.beginFill(0x2f373d).drawPolygon([x + w * 0.08, y + hh * 0.78, x + w * 0.38, y + hh * 0.34, x + w * 0.58, y + hh * 0.6, x + w * 0.7, y + hh * 0.48, x + w * 0.92, y + hh * 0.78]).endFill();
  } else if (mark.kind === "map") {
    g.lineStyle(line, ink, 0.55).moveTo(x + w / 3, y).lineTo(x + w / 3, y + hh).moveTo(x + (w * 2) / 3, y).lineTo(x + (w * 2) / 3, y + hh);
    g.lineStyle(line * 1.5, 0xa3301f, 0.95).moveTo(x + w * 0.74, y + hh * 0.34).lineTo(x + w * 0.88, y + hh * 0.56).moveTo(x + w * 0.88, y + hh * 0.34).lineTo(x + w * 0.74, y + hh * 0.56);
  } else {
    g.lineStyle(line, ink, mark.kind === "object" ? 0.75 : 0.6);
    for (const [k, to] of [[0.24, 0.84], [0.4, 0.84], [0.56, 0.84], [0.72, 0.56]]) g.moveTo(x + w * 0.16, y + hh * k).lineTo(x + w * to, y + hh * k);
  }
  g.angle = -7;
  box.cursor = "pointer";
  box.eventMode = "static";
  box.hitArea = new PIXI.Circle(0, 0, size * 0.7);
  box.on("pointerover", () => { g.scale.set(1.1); label(box, true); });
  box.on("pointerout", () => { g.scale.set(1); label(box, false); });
  box.on("pointerdown", (e) => press(box, e));
  return box;
}

/** What it is, over it, at the same size at every zoom. */
function label(box, on) {
  box.words?.destroy();
  box.words = null;
  if (!on) return;
  const d = seesTruth() ? handoutOf(box.glhoMark.key) : null;
  const P = foundry.canvas.containers.PreciseText;
  const style = P.getTextStyle({ fontFamily: "Google Sans Flex, Google Sans, sans-serif", fontSize: 30, fontWeight: "600", stroke: 0x05060a, strokeThickness: 6, fill: 0xf4f4f7 });
  const text = box.words = box.addChild(new P(d ? titleOf(d) : t("GLHO.lying.pick"), style));
  text.anchor.set(0.5, 1);
  text.position.set(0, -box.hitArea.radius * 0.95);
  text.scale.set(0.5 / canvas.stage.scale.x);
  text.eventMode = "none";
}

function press(box, e) {
  if (e.button !== 0 || placing) return;
  e.stopPropagation();
  const mark = box.glhoMark;
  if (!seesTruth()) { if (!isStreamLogin(game.user)) pick(mark.key); return; }
  const from = e.getLocalPosition(layer), was = { x: box.x, y: box.y };
  let moved = false;
  const stage = canvas.stage;
  const move = (m) => {
    const p = m.getLocalPosition(layer);
    if (!moved && Math.hypot(p.x - from.x, p.y - from.y) * stage.scale.x < 6) return;
    moved = true;
    box.position.set(was.x + p.x - from.x, was.y + p.y - from.y);
  };
  const up = () => {
    stage.off("pointermove", move); stage.off("pointerup", up); stage.off("pointerupoutside", up);
    const d = handoutOf(mark.key);
    if (!d) return;
    if (moved) act({ t: "leave", id: d.id, scene: mark.scene, x: Math.round(box.x), y: Math.round(box.y) });
    else import("./maker.mjs").then((m) => m.openMaker({ id: d.id })).catch((err) => warn("handouts | maker", err));
  };
  stage.on("pointermove", move); stage.on("pointerup", up); stage.on("pointerupoutside", up);
}

let picking = false;
async function pick(key) {
  if (picking) return;
  picking = true;
  try { await act({ t: "pick", key }); } finally { picking = false; }
}

/** Players see one where their character can see. */
function look() {
  if (!layer) return;
  const all = seesTruth() || !canvas.visibility?.tokenVision;
  for (const box of layer.children) box.visible = all || canvas.visibility.testVisibility({ x: box.glhoMark.x, y: box.glhoMark.y }, { tolerance: 2 });
  const any = layer.children.some((b) => b.visible);
  const moving = any && motionScale() > 0;
  if (moving && !ticking) { ticking = tick; canvas.app.ticker.add(ticking); } else if (!moving && ticking) { canvas.app?.ticker?.remove(ticking); ticking = null; }
}
/** One slow ring in two and a half seconds, then a rest. */
function tick() {
  const k = Math.min(1, ((performance.now() / 1000) % 3.4) / 2.2);
  for (const box of layer?.children ?? []) { box.ring.scale.set(0.8 + k * 0.5); box.ring.alpha = (1 - k) * 0.9; }
}

function clear() {
  if (ticking) { canvas.app?.ticker?.remove(ticking); ticking = null; }
  if (layer && !layer.destroyed) layer.destroy({ children: true });
  layer = null;
}
let drawn = "";
export function redraw(force = false) {
  if (!canvas?.ready || !canvas.scene) return;
  const marks = view.lying.filter((m) => m.scene === canvas.scene.id);
  const now = JSON.stringify(marks) + canvas.scene.id;
  if (!force && now === drawn && layer && !layer.destroyed) return;
  drawn = now;
  clear();
  if (!marks.length) return;
  layer = new PIXI.Container();
  layer.name = "glho-lying";
  layer.eventMode = "passive";
  layer.zIndex = 50;
  canvas.interface.addChild(layer);
  for (const m of marks) layer.addChild(draw(m));
  look();
}

export function start() {
  Hooks.on("canvasReady", () => redraw(true));
  Hooks.on("canvasTearDown", () => { stopPlacing?.(); clear(); drawn = ""; });
  Hooks.on("sightRefresh", look);
  Hooks.on(HOOK_VIEW, () => redraw());
  Hooks.on("updateSetting", (s) => { if (s.key === `${SUITE_ID}.${SETTINGS.lying}`) redraw(); });
  Hooks.on("dropCanvasData", (_canvas, data) => {
    if (data?.type !== "GLHandout") return true;
    if (seesTruth() && view.state?.handouts[data.id]) act({ t: "leave", id: data.id, scene: canvas.scene.id, x: Math.round(data.x), y: Math.round(data.y) });
    return false;
  });
  redraw(true);
}

/* ── where should it lie? ──────────────────────────────────────────────── */

let stopPlacing = null;
/** One press on the map says where. Resolves to { scene, x, y }, or null for Esc. */
export async function placeOnMap() {
  if (!canvas?.ready || !canvas.scene) { ui.notifications.warn(t("GLHO.error.nowhere")); return null; }
  stopPlacing?.();
  const { maker } = await import("./maker.mjs");
  const back = await maker.minimize();
  const said = h("p.glho-place", { role: "status", text: t("GLHO.give.place") });
  document.body.append(said);
  const board = document.getElementById("board");
  const at = await new Promise((resolve) => {
    placing = true;
    const mine = (e) => e.button === 0 && (e.target === board || e.target?.closest?.("#board, #gldio-view"));
    const down = (e) => { if (!mine(e)) return; e.preventDefault(); e.stopImmediatePropagation(); const p = canvas.canvasCoordinatesFromClient({ x: e.clientX, y: e.clientY }); end({ scene: canvas.scene.id, x: Math.round(p.x), y: Math.round(p.y) }); };
    const key = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); end(null); } };
    const end = (v) => { window.removeEventListener("pointerdown", down, true); window.removeEventListener("keydown", key, true); stopPlacing = null; placing = null; resolve(v); };
    stopPlacing = () => end(null);
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    board?.classList.add("glho-placing");
  });
  board?.classList.remove("glho-placing");
  said.remove();
  back();
  return at;
}
