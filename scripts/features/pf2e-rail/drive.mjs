/**
 * Driving a drawn rail. Each setter touches only the nodes whose state
 * changed, so a Hit Point lost restyles one meter and nothing else on the
 * rail lays out. Values only: what a value is, is shape.mjs's call.
 *
 * DOM, but no `game`: the preview page drives these exactly as Foundry will.
 * `framePlinth` is the one gesture that lives here, because it moves a
 * picture and reports three numbers; what those numbers are written to is
 * the host's business.
 */
import { LOW_HEALTH_AT, TIMING } from "./const.mjs";
import { scaledMs } from "../../core/theme.mjs";
import { cssZoom } from "../../core/util.mjs";
import { RACK, RELOAD, rackPage, rackStep } from "./kits/breech.mjs";
import { HERO, MARK } from "./kits/mark.mjs";
import { EXPLOIT, READ } from "./kits/exploit.mjs";
import { kitLength } from "./kits/moments.mjs";
import { HOLD } from "./kits/hold.mjs";
import { DEED_HERO } from "./kits/deed.mjs";
import { MONK } from "./kits/monk.mjs";
import { CARD, cardMarkup } from "./kits/card.mjs";
import { NECK, SHIFT, morphStations, morphFrame } from "./kits/shift.mjs";
import { SEAT, TRANSCEND } from "./kits/spark.mjs";

const frac = (v, max) => (max > 0 ? Math.max(0, Math.min(1, v / max)) : 0);

/* A motion token, read off the element so the user's motion tier (which
   scales every `--gl-d-*`) reaches the JS-driven tweens too. */
export function token(el, name, fallback) {
  const v = el ? getComputedStyle(el).getPropertyValue(name).trim() : "";
  /* a custom property computes to its own text, and the duration tokens are
     `calc(<time> * <scale>)`: read as a bare number that is NaN, and every
     tier fell back to the default length */
  const c = /^calc\(\s*([\d.]+)(ms|s)\s*\*\s*([\d.]+)\s*\)$/.exec(v);
  if (c) return +c[1] * (c[2] === "s" ? 1000 : 1) * +c[3];
  const n = parseFloat(v);
  return Number.isFinite(n) ? (v.endsWith("ms") ? n : n * 1000) : fallback;
}

/* Count a numeral from what it shows to `to` over the swift beat, easing
   out, so a number that moves is seen to move. */
const tweens = new WeakMap();
function countTo(node, to) {
  const from = parseInt(node.textContent, 10);
  cancelAnimationFrame(tweens.get(node));
  if (!Number.isFinite(from) || from === to) { node.textContent = to; return; }
  const dur = token(node, "--gl-d-swift", 340);
  if (dur <= 0) { node.textContent = to; return; }
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / dur), e = 1 - (1 - k) ** 3;
    node.textContent = Math.round(from + (to - from) * e);
    if (k < 1) tweens.set(node, requestAnimationFrame(step));
  };
  tweens.set(node, requestAnimationFrame(step));
}

/** Drive a meter (`[data-meter]`) to `{ value, max, temp }`. A loss leaves
 *  the chip trail (`--gph-was` drains after the fill, by its transition's
 *  delay); a gain has none, and the fill sweeps up from green instead. */
export function setMeter(el, m) {
  if (!el || !m) return;
  const max = +el.dataset.max || m.max;
  /* the Trauma ceiling, where the meter carries one: low is read against it */
  const cap = +el.dataset.cap || max;
  const was = parseFloat(el.style.getPropertyValue("--gph-v")) || 0;
  const v = frac(m.value, max);
  if (v > was + 1e-4) {
    el.removeAttribute("data-heal"); void el.offsetWidth; el.setAttribute("data-heal", "");
    clearTimeout(el._gphHeal); el._gphHeal = setTimeout(() => el.removeAttribute("data-heal"), token(el, "--gl-d-glide", 540));
  }
  el.style.setProperty("--gph-v", v.toFixed(4));
  el.style.setProperty("--gph-was", v.toFixed(4));
  el.style.setProperty("--gph-tmp", frac(m.temp ?? 0, max).toFixed(4));
  if (el.dataset.meter === "hp") el.toggleAttribute("data-state", cap > 0 && m.value / cap <= LOW_HEALTH_AT);
  if (el.hasAttribute("data-state")) el.dataset.state = "low";
  for (const n of el.querySelectorAll("[data-v]")) countTo(n, m.value);
  const tmp = el.querySelector("[data-tmp]");
  if (tmp) {
    tmp.hidden = !m.temp;
    tmp.textContent = tmp.textContent.replace(/\d+/, String(m.temp ?? 0));
  }
  el.querySelector(".gph-bar")?.setAttribute("aria-valuenow", m.value);
}

/** Open the Hit Point field in the numeral's own place. Enter hands what was
 *  typed to `onCommit`, which answers false to refuse it (the field shakes
 *  and keeps the text); Escape, an empty Enter or leaving the field puts it
 *  away. The numeral stays in the DOM under it, so a value driven meanwhile
 *  is the one shown when the field closes. */
export function editMeter(meter, { label = "", onCommit } = {}) {
  const mn = meter?.querySelector(".gph-mn"), press = mn?.querySelector(".gph-hpb");
  if (!mn || !press || mn.querySelector(".gph-hpin")) return null;
  const input = document.createElement("input");
  input.className = "gph-hpin";
  input.type = "text";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.maxLength = 7;
  input.placeholder = press.querySelector("[data-v]")?.textContent ?? "";
  if (label) input.setAttribute("aria-label", label);
  let live = true;
  const close = (refocus = false) => {
    if (!live) return;
    live = false;
    mn.removeAttribute("data-editing");
    input.remove();
    if (refocus) press.focus?.({ preventScroll: true });
  };
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") { e.preventDefault(); close(true); return; }
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (!input.value.trim()) { close(true); return; }
    if (onCommit?.(input.value) === false) { input.classList.remove("is-denied"); void input.offsetWidth; input.classList.add("is-denied"); input.select(); }
    else close(true);
  });
  input.addEventListener("blur", () => close());
  mn.setAttribute("data-editing", "");
  mn.prepend(input);
  input.focus({ preventScroll: true });
  return close;
}

/** Drive the Hero Point gems. Lighting one is an event, so the gem that
 *  changes plays its landing. */
export function setHero(rail, cur) {
  const gems = [...rail.querySelectorAll(".gph-gem")];
  if (!gems.length) return;
  const moving = [];
  gems.forEach((g, i) => {
    const on = i < cur;
    if (g.classList.contains("on") === on) return;
    g.classList.remove("land", "drop");
    moving.push([g, on]);
  });
  if (moving.length) void rail.offsetWidth;
  for (const [g, on] of moving) {
    g.classList.toggle("on", on);
    g.classList.add(on ? "land" : "drop");
    g.setAttribute("aria-pressed", String(on));
  }
  const sr = rail.querySelector("[data-hero-n]");
  if (sr) sr.textContent = sr.textContent.replace(/\d+/, String(cur));
}

/** Drive the shield press: its HP and whether it is raised. */
export function setShield(rail, s, raisedLabel, raiseLabel) {
  const b = rail.querySelector(".gph-shd");
  if (!b || !s) return;
  b.querySelector("[data-v]").textContent = s.hp;
  if (b.dataset.state === "broken" || b.dataset.state === "destroyed") return;
  b.setAttribute("aria-pressed", String(s.raised));
  if (s.raised) b.dataset.state = "raised"; else delete b.dataset.state;
  const em = b.querySelector("em");
  if (em && raisedLabel && raiseLabel) em.textContent = s.raised ? raisedLabel : raiseLabel;
}

/** Drive a foe card's Hit Point line. */
export function setFoe(rail, id, [v, max]) {
  const card = rail.querySelector(`[data-foe="${CSS.escape(id)}"]`);
  if (!card) return;
  card.style.setProperty("--gph-f", frac(v, max).toFixed(4));
  card.toggleAttribute("data-low", max > 0 && v / max <= LOW_HEALTH_AT);
}

/** Drive a party seat. The ring is a dash, so a change of length is one
 *  property and composites; the sentence a screen reader gets moves with it. */
export function setSeat(rail, id, { hp, temp = 0, hero }) {
  const seat = rail.querySelector(`[data-seat="${CSS.escape(id)}"]`);
  if (!seat) return;
  if (hp) {
    seat.style.setProperty("--gph-f", frac(hp[0], hp[1]).toFixed(4));
    seat.style.setProperty("--gph-tf", frac(temp, hp[1]).toFixed(4));
    seat.toggleAttribute("data-low", hp[1] > 0 && hp[0] / hp[1] <= LOW_HEALTH_AT);
    const v = seat.querySelector("[data-v]");
    if (v) v.textContent = hp[0];
  }
  if (hero != null) seat.querySelectorAll(".gph-shero i").forEach((g, i) => g.classList.toggle("on", i < hero));
  const label = seat.getAttribute("aria-label") ?? "";
  if (hp) seat.setAttribute("aria-label", label.replace(/\d+(?=\s*\/\s*\d+|\s+of\s+\d+)/, String(hp[0])));
}

/** Drive the folded rail's Hit Point numeral on the plinth. */
export function setFoldHp(rail, hp) {
  const b = rail.querySelector("[data-fold-hp] b");
  if (b && hp) countTo(b, hp[0]);
}

/** Damage is felt the way a Hero Point is: when Hit Points are lost the
 *  figure takes the hit, a short recoil and a red pass up from its foot. */
export function flinch(rail) {
  const p = rail.querySelector("[data-plinth]");
  if (!p) return;
  p.classList.remove("is-hit"); void p.offsetWidth; p.classList.add("is-hit");
}

/** Drive the turn bar: the actions left, the reaction, the MAP step. A
 *  diamond going out plays its drain. */
export function setEcon(rail, econ, map) {
  const root = rail.closest(".gph") ?? rail;
  if (map != null) {
    root.dataset.map = String(map);
    const n = root.querySelector("[data-map-n]");
    if (n) n.textContent = ["0", "−5", "−10"][map] ?? n.textContent;
  }
  if (!econ) return;
  const bar = root.querySelector("[data-turnbar]");
  if (!bar) return;
  bar.dataset.left = String(econ.left);
  for (const p of bar.querySelectorAll(".gph-pip")) {
    const on = p.dataset.pip === "r" ? econ.reaction : +p.dataset.pip < econ.left;
    if (p.classList.contains("on") === on) continue;
    p.classList.toggle("on", on);
    p.setAttribute("aria-pressed", String(on));
    if (!on) { p.classList.remove("is-drain"); void p.offsetWidth; p.classList.add("is-drain"); }
  }
}

/** The turn comes round: the edge sweeps and the diamonds light in turn. */
export function ignite(rail) {
  const bar = (rail.closest(".gph") ?? rail).querySelector("[data-turnbar]");
  if (!bar) return;
  bar.classList.remove("is-igniting"); void bar.offsetWidth; bar.classList.add("is-igniting");
  clearTimeout(bar._gphIgnite);
  bar._gphIgnite = setTimeout(() => bar.classList.remove("is-igniting"), token(bar, "--gl-d-cinematic", 1200));
}

/** The roll echo: the press that rolled shows the total on the degree's
 *  tone (0 critical failure … 3 critical success), then lets go. Only for a
 *  roll this viewer can see: the host decides that, never this. */
export function echo(button, { total, degree, word = "" }) {
  if (!button) return;
  button.querySelector(":scope > .gph-echo")?.remove();
  const e = document.createElement("span");
  e.className = "gph-echo";
  e.setAttribute("aria-hidden", "true");
  if (degree != null) e.dataset.degree = String(degree);
  e.append(String(total));
  if (word) { const i = document.createElement("i"); i.textContent = word; e.append(i); }
  button.setAttribute("data-echo", "");
  button.append(e);
  e.addEventListener("animationend", () => { e.remove(); if (!button.querySelector(".gph-echo")) button.removeAttribute("data-echo"); }, { once: true });
}

/** Stage only a real change of command footprint. Ordinary redraws, tab
 * choices and refreshed values must not replay the opening sequence. */
export function switchCommands(root, previous) {
  const mode = root.dataset.commands;
  if (!mode || !previous || (mode === "quick") === (previous === "quick")) return;
  root.dataset.switch = mode === "quick" ? "quick" : "full";
}

/** After the deck is redrawn on another tab, let its marker travel from the
 *  tab it left and the new pane rise in. */
export function travelTab(rail, from) {
  const tabs = (rail.closest(".gph") ?? rail).querySelector(".gph-tabs");
  if (!tabs || from == null) return;
  const to = tabs.style.getPropertyValue("--gph-tab");
  if (String(from) === to) return;
  tabs.style.setProperty("--gph-tab", String(from));
  void tabs.offsetWidth;
  tabs.style.setProperty("--gph-tab", to);
  tabs.parentElement.querySelector(".gph-pane")?.classList.add("is-swapped");
}

/** A spell is cast. Only a card that was its own resource — a prepared slot
 *  (`leaves`) — leaves the hand upward; resolves when it has, so the host
 *  redraws the hand after, not under, the card. Every other cast (a cantrip,
 *  a focus spell, a spontaneous caster's) keeps its card: it is played — a
 *  lift and a settle back into the fan — and stays pressable, since the hand
 *  is not redrawn when nothing in it changed. */
export function castCard(card, { leaves = false } = {}) {
  const held = card?.closest(".gph-held");
  if (!held) return Promise.resolve();
  if (!leaves) {
    held.classList.remove("is-played");
    void held.offsetWidth;
    held.classList.add("is-played");
    const off = () => held.classList.remove("is-played");
    held.addEventListener("animationend", off, { once: true });
    setTimeout(off, token(held, "--gl-d-swift", 340) + 100);
    return Promise.resolve();
  }
  return new Promise((done) => {
    held.classList.add("is-cast");
    held.addEventListener("animationend", () => done(), { once: true });
    setTimeout(done, token(held, "--gl-d-glide", 540) + 100);
  });
}

/** A cast that left nothing to redraw (cancelled, or refused by PF2e) gives
 *  its card back rather than leaving it invisible in the fan. */
export function uncastCard(card) {
  const held = card?.isConnected ? card.closest(".gph-held") : null;
  held?.classList.remove("is-cast");
}

/** The finder's selection, redrawn on another chip, slides there from where
 *  it was: a ring travels the gap on the tap beat while the chip's own
 *  outline waits. `from` is the old chip's rect (getBoundingClientRect). */
export function slideSel(finder, from, zoom = zoomOf(finder)) {
  const to = finder?.querySelector("[data-k].is-sel");
  if (!to || !from) return;
  const fr = finder.getBoundingClientRect(), tr = to.getBoundingClientRect();
  if (Math.abs(tr.top - from.top) < 1 && Math.abs(tr.left - from.left) < 1) return;
  const box = (r) => ({ left: `${(r.left - fr.left) / zoom}px`, top: `${(r.top - fr.top) / zoom}px`, width: `${r.width / zoom}px`, height: `${r.height / zoom}px` });
  const ring = document.createElement("i");
  ring.className = "gph-selring";
  Object.assign(ring.style, box(tr));
  finder.append(ring);
  finder.classList.add("is-sliding");
  const done = () => { ring.remove(); finder.classList.remove("is-sliding"); };
  const a = ring.animate?.([box(from), box(tr)], { duration: token(finder, "--gl-d-tap", 120), easing: getComputedStyle(finder).getPropertyValue("--gl-ease").trim() || "ease-out" });
  if (a) a.onfinish = a.oncancel = done; else done();
}

/** Drive everything `liveOf` returned. */
export function drive(rail, live, labels = {}) {
  if (live.hero != null) setHero(rail, live.hero);
  if (live.frame !== undefined) setFrame(rail.querySelector("[data-plinth]"), live.frame ?? FRAME0);
  if (live.foldHp) setFoldHp(rail, live.foldHp);
  if (live.hp) setMeter(rail.querySelector('.gph-life [data-meter="hp"], .gph-npct [data-meter="hp"]'), live.hp);
  if (live.sp) setMeter(rail.querySelector('[data-meter="sp"]'), live.sp);
  if (live.shield) setShield(rail, live.shield, labels.raised, labels.raise);
  if (live.econ || live.map != null) setEcon(rail, live.econ, live.map);
  for (const [id, hp] of Object.entries(live.foes ?? {})) setFoe(rail, id, hp);
  for (const [id, s] of Object.entries(live.seats ?? {})) setSeat(rail, id, s);
}

/* ── framing the portrait ─────────────────────────────────────────
   Drag pans, the wheel zooms multiplicatively, a double-click puts it back,
   and Enter, Escape or a press anywhere off the plinth puts the gesture
   down. Each finished drag, each settled zoom and the exit report the frame
   through `onCommit`, so a picture placed and then left is still saved. The
   offsets are percent of the figure's own box (translate percentages), so a
   pixel of pointer is a pixel of picture at any zoom. */
export const FRAME0 = Object.freeze({ x: 0, y: 0, scale: 1 });
const r2 = (n) => Math.round(n * 100) / 100;

/** How far a frame may go: the art anywhere, zoomed well past its own edges
 *  either way (core/portrait-crop.mjs CROP_ZOOM). Only a corrupt number is held. */
export const FRAME_LIMITS = Object.freeze({ x: [-1e6, 1e6], y: [-1e6, 1e6], scale: [1e-4, 1e5] });
const clampTo = ([lo, hi], v) => Math.min(hi, Math.max(lo, v));

export function normalizeFrame(f) {
  const x = Number(f?.x), y = Number(f?.y), s = Number(f?.scale);
  return {
    x: r2(clampTo(FRAME_LIMITS.x, Number.isFinite(x) ? x : 0)),
    y: r2(clampTo(FRAME_LIMITS.y, Number.isFinite(y) ? y : 0)),
    scale: Math.round(clampTo(FRAME_LIMITS.scale, Number.isFinite(s) && s > 0 ? s : 1) * 1000) / 1000,
  };
}

/**
 * The frame zoomed by `k` about a point of the figure box (percent of it),
 * which stays where it is: the figure scales from its foot (50% 100%) after
 * its offset, so the offset is moved to make up the difference.
 */
export function zoomFrameAt(f, k, px, py) {
  const z = clampTo(FRAME_LIMITS.scale, f.scale * k);
  const r = z / f.scale;
  return normalizeFrame({ x: (px - 50) - r * (px - 50 - f.x), y: (py - 100) - r * (py - 100 - f.y), scale: z });
}

export function setFrame(plinth, f) {
  if (!plinth) return;
  plinth.style.setProperty("--fdx", String(+f.x || 0));
  plinth.style.setProperty("--fdy", String(+f.y || 0));
  plinth.style.setProperty("--fz", String(+f.scale || 1));
}

export function framePlinth(plinth, start, { onCommit, onExit, rest = null } = {}) {
  let f = { ...FRAME0, ...(rest ?? {}), ...(start ?? {}) };
  let wheelT = 0;
  let endDrag = null;
  const fig = plinth.querySelector(".gph-fig") ?? plinth;
  const commit = () => { clearTimeout(wheelT); wheelT = 0; onCommit?.({ ...f }); };
  plinth.setAttribute("data-framing", "");
  setFrame(plinth, f);

  const down = (e) => {
    if (e.button !== 0 || e.target.closest("button")) return;
    e.preventDefault(); e.stopPropagation();
    const r = fig.getBoundingClientRect();
    const x0 = e.clientX, y0 = e.clientY, from = { ...f };
    const move = (ev) => {
      f = { ...from, x: r2(from.x + ((ev.clientX - x0) / r.width) * 100), y: r2(from.y + ((ev.clientY - y0) / r.height) * 100) };
      setFrame(plinth, f);
    };
    const up = () => {
      plinth.removeEventListener("pointermove", move);
      plinth.removeEventListener("pointerup", up);
      plinth.removeEventListener("pointercancel", up);
      if (plinth.hasPointerCapture?.(e.pointerId)) plinth.releasePointerCapture(e.pointerId);
      endDrag = null;
      commit();
    };
    endDrag = up;
    plinth.setPointerCapture?.(e.pointerId);
    plinth.addEventListener("pointermove", move);
    plinth.addEventListener("pointerup", up);
    plinth.addEventListener("pointercancel", up);
  };
  const wheel = (e) => {
    e.preventDefault(); e.stopPropagation();
    /* about the cursor, so the face under it stays under it */
    const r = fig.getBoundingClientRect();
    const px = r.width ? ((e.clientX - r.left) / r.width) * 100 : 50, py = r.height ? ((e.clientY - r.top) / r.height) * 100 : 50;
    f = zoomFrameAt(f, e.deltaY < 0 ? 1.08 : 1 / 1.08, px, py);
    setFrame(plinth, f);
    clearTimeout(wheelT); wheelT = setTimeout(commit, TIMING.frameSettle);
  };
  const reset = (e) => { e.preventDefault(); f = { ...FRAME0, ...(rest ?? {}) }; setFrame(plinth, f); commit(); };
  const key = (e) => { if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); e.stopPropagation(); stop(); } };
  const outside = (e) => { if (!plinth.contains(e.target)) stop(); };

  plinth.addEventListener("pointerdown", down);
  plinth.addEventListener("wheel", wheel, { passive: false });
  plinth.addEventListener("dblclick", reset);
  document.addEventListener("keydown", key, true);
  document.addEventListener("pointerdown", outside, true);

  let live = true;
  function stop() {
    if (!live) return;
    live = false;
    plinth.removeEventListener("pointerdown", down);
    plinth.removeEventListener("wheel", wheel);
    plinth.removeEventListener("dblclick", reset);
    document.removeEventListener("keydown", key, true);
    document.removeEventListener("pointerdown", outside, true);
    plinth.removeAttribute("data-framing");
    if (endDrag) endDrag();
    else if (wheelT) commit();
    onExit?.({ ...f });
  }
  return stop;
}

/** The zoom the rail is drawn at (the Interface Scale): core's cssZoom. */
export const zoomOf = cssZoom;

/* ── placing a drawer and a peek ──────────────────────────────────
   Both are measured at the moment they open, in the rail's own unscaled
   pixels (`zoom` is the suite's Interface Scale, or the preview's fit). A
   drawer stands over the tiles that opened it. A peek and a fly stand BESIDE
   the thing they are a peek of, never over it: the rail's lists and the skill
   sheet run in columns, and the canvas a player reaches for next is straight
   up, so a peek on top covers the very row the pointer goes to. */
export function placeDrawer(root, zoom = zoomOf(root)) {
  const nav = root?.querySelector(".gph-util") ?? root?.querySelector(".gph-deck");
  if (!nav) return;
  const rr = root.getBoundingClientRect(), nr = nav.getBoundingClientRect();
  root.style.setProperty("--gph-drawer-r", `${Math.max(0, Math.round((rr.right - nr.right) / zoom))}px`);
}

/** The gap between a card peek and the card it is a peek of. */
export const PEEK_GAP = 6;

/** Which side of its anchor a peek of width `w` stands on, and where its
 *  left edge lands, in the rail's unscaled pixels. It opens towards the
 *  middle of the rail (away from the party's seats on the left and the
 *  sidebar on the right), takes the other side when that one has no room,
 *  and never leaves the rail's width. Pure: the check drives it. */
export function besideX({ width, left, right, w, gap = 0 }) {
  const toRight = (left + right) / 2 <= width / 2;
  const rx = right + gap, lx = left - gap - w;
  const fitsR = rx + w <= width, fitsL = lx >= 0;
  const side = toRight ? (fitsR || !fitsL ? "right" : "left") : (fitsL || !fitsR ? "left" : "right");
  const x = side === "right" ? rx : lx;
  return { side, x: Math.max(0, Math.min(width - w, x)) };
}

/** Which way Foundry's tooltip opens off a press on the rail: beside it,
 *  towards the middle of the screen. Upwards (Foundry's choice at the foot
 *  of the screen) it lies over the row above, and the rail's lists, the
 *  seats and the kits' pickers all run in columns. */
export function tipSide(rect, width) {
  return (rect.left + rect.right) / 2 <= width / 2 ? "RIGHT" : "LEFT";
}

/** A card's or a Strike's peek: beside it, and clear of its plate and of
 *  anything risen over the plate there (the turn bar on the strikes), so it
 *  covers none of the rail and nothing straight above what it is a peek of. */
export function placePeek(root, anchor, peek, zoom = zoomOf(root)) {
  if (!root || !anchor || !peek) return;
  const rr = root.getBoundingClientRect(), ar = anchor.getBoundingClientRect();
  const w = peek.offsetWidth || 280;
  const { side, x } = besideX({ width: rr.width / zoom, left: (ar.left - rr.left) / zoom, right: (ar.right - rr.left) / zoom, w, gap: PEEK_GAP });
  let top = Math.min(ar.top, anchor.closest(".gph-pl")?.getBoundingClientRect().top ?? ar.top);
  const bar = root.querySelector("[data-turnbar]")?.getBoundingClientRect();
  const px0 = rr.left + x * zoom, px1 = px0 + w * zoom;
  if (bar && bar.right > px0 && bar.left < px1) top = Math.min(top, bar.top);
  peek.dataset.side = side;
  peek.style.setProperty("--gph-peek-x", `${Math.round(x)}px`);
  peek.style.setProperty("--gph-peek-y", `${Math.round((rr.bottom - top) / zoom + 8)}px`);
}

/** A skill's fly stands beside its key, edge to edge and foot to foot: the
 *  pointer walks sideways straight into it over no other key, and the keys
 *  above and below stay in reach. Its rows' tooltips open away from the key. */
export function placeFly(root, anchor, fly, zoom = zoomOf(root)) {
  if (!root || !anchor || !fly) return;
  const rr = root.getBoundingClientRect(), ar = anchor.getBoundingClientRect();
  const w = fly.offsetWidth || 264;
  const { side, x } = besideX({ width: rr.width / zoom, left: (ar.left - rr.left) / zoom, right: (ar.right - rr.left) / zoom, w });
  fly.dataset.side = side;
  fly.dataset.tooltipDirection = side === "right" ? "RIGHT" : "LEFT";
  fly.style.setProperty("--gph-peek-x", `${Math.round(x)}px`);
  fly.style.setProperty("--gph-peek-y", `${Math.max(0, Math.round((rr.bottom - ar.bottom) / zoom))}px`);
}

/* ── the moments (moments.mjs decides; these play) ────────────────
   Each restarts a class whose CSS animation is the moment and takes it off
   once that animation has had its length, so the next one plays from the
   start. The lengths are the CSS's own tokens, scaled by the motion tier. */
function restart(el, cls, ms) { restartAll(el ? [el] : [], cls, ms); }
/* Several at once take one reflow between them, not one each. */
function restartAll(els, cls, ms) {
  if (!els.length) return;
  for (const el of els) el.classList.remove(cls);
  void els[0].offsetWidth;
  for (const el of els) {
    el.classList.add(cls);
    el._gphMoment ??= {};
    clearTimeout(el._gphMoment[cls]);
    el._gphMoment[cls] = setTimeout(() => el.classList.remove(cls), ms);
  }
}
const rootOf = (rail) => rail?.closest?.(".gph") ?? rail;

/** You are up next: the turn bar knocks once, and its tag pops. */
export function callUp(rail) {
  const root = rootOf(rail);
  restart(root?.querySelector("[data-turnbar]"), "is-calling", scaledMs(920, root));
}

/** A creature's turn, on the GM's rail: its card rises out of the hand. */
export function callCard(rail, id) {
  const root = rootOf(rail);
  restart(root?.querySelector(`[data-foe="${CSS.escape(String(id))}"]`), "is-called", scaledMs(920, root));
}

/** A Hero Point is spent: the gem that went out cracks, and where a roll was
 *  just echoed (`at`, the press a reroll answers) its light streaks there. */
export function spendHero(rail, { from, to }, at = null) {
  const root = rootOf(rail);
  const gems = [...(root?.querySelectorAll(".gph-gem") ?? [])];
  const gem = gems[Math.min(from, gems.length) - 1];
  if (!gem || to >= from) return;
  gem.classList.remove("drop");
  restart(gem, "crack", scaledMs(620, root));
  if (!at?.isConnected || !root.contains(at)) return;
  const rr = root.getBoundingClientRect(), z = zoomOf(root);
  const a = gem.getBoundingClientRect(), b = at.getBoundingClientRect();
  const x0 = (a.left + a.width / 2 - rr.left) / z, y0 = (a.top + a.height / 2 - rr.top) / z;
  const x1 = (b.left + b.width / 2 - rr.left) / z, y1 = (b.top + b.height / 2 - rr.top) / z;
  const dur = scaledMs(540, root);
  const land = () => restart(at, "is-heroic", scaledMs(620, root));
  if (!dur || !globalThis.Element?.prototype.animate) { land(); return; }
  const s = document.createElement("i");
  s.className = "gph-streak";
  s.setAttribute("aria-hidden", "true");
  Object.assign(s.style, { left: `${x0}px`, top: `${y0}px`, width: `${Math.hypot(x1 - x0, y1 - y0)}px`, transform: `rotate(${Math.atan2(y1 - y0, x1 - x0)}rad)` });
  root.append(s);
  const easing = getComputedStyle(root).getPropertyValue("--gl-ease").trim() || "ease-out";
  const run = s.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 55%)", offset: 0.6 }, { clipPath: "inset(0 0 0 100%)" }], { duration: dur, easing, fill: "forwards" });
  setTimeout(land, dur * 0.5);
  run.onfinish = run.oncancel = () => s.remove();
}

/** A dying bead moves. One put out (a success, a heal) exhales pale; one lit
 *  (a failure, a hit while dying) burns red, and the rail's edges flicker. */
export function dyingBeat(rail, { from, to }) {
  const root = rootOf(rail);
  const beads = [...(root?.querySelectorAll(".gph-dying .gph-beads i") ?? [])];
  const ms = scaledMs(620, root);
  const [lo, hi] = to > from ? [from, to] : [to, from];
  const moved = beads.slice(lo, hi);
  moved.forEach((b, i) => b.style.setProperty("--k", String(to > from ? i : moved.length - 1 - i)));
  restartAll(moved, to > from ? "is-burn" : "is-exhale", ms + moved.length * scaledMs(70, root));
  if (to > from) restart(root, "is-flicker", ms);
}

/**
 * A Trauma lands. The pips that lit burn in, the span the ceiling
 * just closed over flashes shut on the bar (`capFrom` to `capTo`, shares of the
 * whole maximum), and a tag stands beside the numeral for a beat:
 * `labels.trauma`, or `labels.severe` when it was a Severe Blow, which also
 * sends a cut across the vitals plate and flickers the rail's edges. A Severe
 * Blow may arrive a rail after its Trauma (moments.mjs); alone, it plays the
 * tag, the cut and the flicker over the plate as it stands.
 */
export function traumaBeat(rail, { from = null, to = null, capFrom = null, capTo = null, severe = false } = {}, labels = {}) {
  const root = rootOf(rail);
  const row = root?.querySelector(".gph-tw");
  if (!row) return;
  const ms = scaledMs(620, root);
  if (from != null && to != null && to > from) {
    const lit = [...row.querySelectorAll(".gph-twp i")].slice(from, to);
    lit.forEach((b, i) => b.style.setProperty("--k", String(i)));
    restartAll(lit, "is-new", ms + lit.length * scaledMs(70, root));
  }
  const meter = root.querySelector('.gph-life [data-meter="hp"]');
  if (meter && capFrom != null && capTo != null && capFrom > capTo + 1e-4) {
    meter.style.setProperty("--gph-capwas", capFrom.toFixed(4));
    restart(meter, "is-sealing", ms);
  }
  const text = severe ? labels.severe : labels.trauma;
  const hold = scaledMs(1840, root);
  const line = meter?.querySelector(".gph-mn");
  line?.querySelector(".gph-twtag")?.remove();
  if (line && text && hold) {
    const tag = document.createElement("i");
    tag.className = `gph-twtag${severe ? " is-severe" : ""}`;
    tag.dataset.tone = row.dataset.tone ?? "steel";
    tag.setAttribute("aria-hidden", "true");
    tag.textContent = text;
    line.append(tag);
    setTimeout(() => tag.remove(), hold);
  }
  if (severe) {
    restart(root.querySelector("[data-vitals]"), "is-severe", scaledMs(920, root));
    restart(root, "is-flicker", ms);
  }
}

/** The drawer drawn now: the key of what it shows. The rise plays only on
 *  the draw that opens a drawer; a redraw of the same one (PF2e answering
 *  under it, a stance stamping) takes `is-again` and stands still, as a
 *  peek redrawn in place does. Returns the key, which the host keeps. */
export function drawerAgain(root, key, was) {
  const d = root?.querySelector?.(".gph-drawer");
  if (!d) return null;
  if (key && key === was) d.classList.add("is-again");
  return key;
}

/* ── class kits: the breech (kits/breech.mjs, kits/view.mjs AMMO) ───── */

const breechOf = (root) => root?.querySelector?.("[data-breech]") ?? null;

/**
 * Make the drawn breech choose: the arrow keys and the wheel step the
 * choice a row at a time through the rack, and the gate travels with it.
 * The chosen row is the one a press loads (`load:<id>`; every other row is
 * `pick:<id>`). `onSel(id)` keeps the host's copy, so a redraw comes back on
 * the same round; `sound("detent")` is a row passing.
 *
 * The gate moves by one variable (`--gph-bat`, the chosen row), which the
 * stylesheet turns into a transform. Past `RACK.page` rows the rack pages:
 * a choice on another page slides the rows a whole page (`--gph-bpage`)
 * and lights its pip, and Page Up / Page Down step a page at a time.
 * Nothing here loads anything.
 */
export function bindBreech(root, { onSel = null, sound = null } = {}) {
  const panel = breechOf(root), rack = panel?.querySelector("[data-rack]");
  if (!panel || !rack || panel._gphBreech) return panel;
  panel.style.setProperty("--gph-klock", String(RELOAD.lock));
  const rows = [...rack.querySelectorAll(".gph-bround")], n = rows.length;
  const press = panel.querySelector("[data-loadpress]");
  let at = Math.max(0, rows.findIndex((r) => r.classList.contains("is-sel")));
  const locked = () => !!panel.dataset.stage;
  const select = (i) => {
    if (i === at || !rows[i]) return;
    at = i;
    const id = rows[i].dataset.round, out = rows[i].classList.contains("is-out");
    rows.forEach((r, j) => {
      r.classList.toggle("is-sel", j === i);
      r.setAttribute("aria-selected", String(j === i));
      r.dataset.kit = `${j === i ? "load" : "pick"}:${r.dataset.round}`;
      if (j === i && out) r.setAttribute("aria-disabled", "true"); else r.removeAttribute("aria-disabled");
    });
    for (const li of panel.querySelectorAll(".gph-bread li")) li.classList.toggle("is-sel", li.dataset.for === id);
    panel.dataset.sel = id;
    panel.style.setProperty("--gph-bat", String(i));
    const page = rackPage(i);
    if (String(page) !== panel.style.getPropertyValue("--gph-bpage")) {
      panel.style.setProperty("--gph-bpage", String(page));
      rows.forEach((r, j) => r.classList.toggle("is-off", rackPage(j) !== page));
      panel.querySelectorAll(".gph-bpages i").forEach((p, j) => p.classList.toggle("on", j === page));
    }
    if (press) { press.dataset.kit = `load:${id}`; if (out) press.setAttribute("aria-disabled", "true"); else press.removeAttribute("aria-disabled"); }
    sound?.("detent");
    onSel?.(id);
  };
  const step = (dir) => { if (!locked() && n > 1) select(rackStep(at, dir, n)); };
  const to = (id) => { const i = rows.findIndex((r) => r.dataset.round === id); if (i >= 0 && !locked()) select(i); };
  panel._gphBreech = { to, step };
  if (!n) return panel;

  let acc = 0;
  panel.addEventListener("wheel", (e) => {
    e.preventDefault(); e.stopPropagation();
    /* one row a notch of a wheel; a trackpad's small deltas add up to one */
    const dy = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
    acc = Math.sign(dy) === Math.sign(acc) ? acc + dy : dy;
    if (Math.abs(acc) >= 50) { step(Math.sign(acc)); acc = 0; }
  }, { passive: false });
  panel.addEventListener("keydown", (e) => {
    const dir = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1, PageUp: -RACK.page, PageDown: RACK.page }[e.key];
    if (dir) { e.preventDefault(); e.stopPropagation(); return step(dir); }
    if ((e.key === "Enter" || e.key === " ") && !e.target.closest("button:not(.gph-bround)")) { e.preventDefault(); e.stopPropagation(); press?.click(); }
  });
  /* the keys are the rack's from the moment it rises, and again after a
     redraw took the focused node away */
  if (panel.classList.contains("is-rising") || document.activeElement === document.body) rack.focus({ preventScroll: true });
  return panel;
}

/** Choose a named round (a press on its row). */
export function turnBreech(root, id) { breechOf(root)?._gphBreech?.to(id); }

/** Put the drawn breech in a stage of the load (kits/breech.mjs STAGES), or
 *  back out of it (`null`): CSS transitions carry it either way, so a load
 *  PF2e refuses returns the round to its row from wherever it had got to. */
export function breechStage(root, stage) {
  const panel = breechOf(root);
  if (!panel) return false;
  if (stage) panel.dataset.stage = stage; else delete panel.dataset.stage;
  return true;
}

/** PF2e seated the presented round: the chamber's seat takes that round
 *  (without its count) for the snap home. The rail's own redraw is held
 *  while the load is in flight (host.breechBusy), so without this the snap
 *  would seat whatever the chamber held before. */
export function breechHand(root) {
  const panel = breechOf(root), shell = panel?.querySelector(".gph-bround.is-sel .gph-bshell"), seat = panel?.querySelector(".gph-bseat");
  if (!shell || !seat) return false;
  const copy = shell.cloneNode(true);
  copy.querySelector("em")?.remove();
  copy.style.transform = "";
  copy.style.opacity = "";
  seat.replaceChildren(copy);
  return true;
}

/** PF2e refused the round: the chamber says so for a moment (the round is
 *  already on its way back to its row, `breechStage(root, null)`). */
export function breechRefused(root) {
  const panel = breechOf(root);
  if (!panel) return;
  restart(panel, "is-refused", token(panel, "--gl-d-cinematic", 1200));
}

/** What is left of the feed on the drawn breech, in ms: PF2e may answer
 *  before the round is at the chamber's mouth, and the seat waits
 *  for it (`--gph-bfed` is how long ago it was presented, kits/view.mjs).
 *  Sticky once read, so the host and the beat are told the same. */
export function breechWait(root) {
  const panel = breechOf(root);
  if (!panel) return 0;
  if (panel._gphWait == null) {
    const fed = parseFloat(panel.style.getPropertyValue("--gph-bfed"));
    panel._gphWait = Number.isFinite(fed) ? Math.max(0, token(panel, "--gl-d-brisk", 260) + fed) : 0;
  }
  return panel._gphWait;
}

/** The breech goes back down into the gauge; resolves when it is gone. */
export function sinkBreech(root, ms) {
  const d = breechOf(root)?.closest(".gph-drawer");
  if (!d) return Promise.resolve();
  d.classList.add("is-closing");
  return new Promise((done) => setTimeout(done, ms));
}

/** The seat's hand-off (RULES §12: the instrument itself moves, never a
 *  poster). PF2e has the round: it snaps home in the drawer (the stylesheet,
 *  on `.is-load`), and from `sink`, as the drawer goes down, the round
 *  itself, the chamber's paper slab at its own size, drops out of the
 *  chamber into the gauge's slot and is gone into it on `land`, where the
 *  slot's own beat takes it. Mounted on the rail's root, outside the
 *  drawer's clip, over the chamber's seat; its steps hang off the seat's
 *  own length and the RELOAD table. Built from the seated round's mark and
 *  name (textContent: a round's name is the player's). */
export function breechHero(root, { wait = 0, ms = 920 } = {}) {
  const panel = breechOf(root), seat = panel?.querySelector(".gph-bseat"), shell = seat?.querySelector(".gph-bshell");
  if (!root || !seat || !shell) return null;
  root.querySelector(".gph-bhero")?.remove();
  const z = zoomOf(root), rr = root.getBoundingClientRect(), sr = seat.getBoundingClientRect();
  const slot = root.querySelector("[data-kitbar] .gph-kslot")?.getBoundingClientRect();
  const hero = document.createElement("div");
  hero.className = "gph-bhero";
  hero.setAttribute("aria-hidden", "true");
  hero.dataset.tone = panel.dataset.tone ?? "info";
  const set = (k, v) => hero.style.setProperty(k, v);
  set("left", `${Math.round((sr.left - rr.left) / z)}px`); set("top", `${Math.round((sr.top - rr.top) / z)}px`);
  set("width", `${Math.round(sr.width / z)}px`);
  set("--gph-kseat", `${ms}ms`); set("--gph-kwait", `${wait}ms`);
  set("--gph-klock", String(RELOAD.lock)); set("--gph-ksink", String(RELOAD.sink)); set("--gph-kland", String(RELOAD.land));
  /* where it drops to: the gauge's slot, its round's mark on the slot's */
  if (slot) {
    set("--gph-hdx", `${Math.round((slot.left - sr.left) / z)}px`);
    set("--gph-hdy", `${Math.round((slot.top + slot.height / 2 - sr.top - sr.height / 2) / z)}px`);
    set("--gph-hs", String(Math.min(1, Math.round((slot.height / sr.height) * 100) / 100)));
  }
  const el = (tag, cls) => { const e = document.createElement(tag); e.className = cls; return e; };
  const round = el("span", "gph-bh-round"), img = shell.querySelector("img");
  if (img) { const i = document.createElement("img"); i.src = img.src; i.alt = ""; round.append(i); }
  const name = el("b", ""); name.textContent = shell.querySelector("b")?.textContent ?? ""; round.append(name);
  hero.append(round);
  root.append(hero);
  setTimeout(() => hero.remove(), wait + ms * 1.2);
  return hero;
}

/** Where the round in the open breech catches the light as it seats: the
 *  lit edge at its leading end, a viewport point (kits/act.mjs seatBreech
 *  plays the scope's `seat` glint there). Null where no round is seated. */
export function breechTip(root) {
  const seat = breechOf(root)?.querySelector(".gph-bseat"), r = seat?.getBoundingClientRect?.();
  return r && seat.querySelector(".gph-bshell") ? { box: breechOf(root).querySelector(".gph-bchamber").getBoundingClientRect(), to: { x: r.right - 4, y: r.top + 1 } } : null;
}

/* ── class kits: Aim's card (kits/hold.mjs, kits/view.mjs MARKCARD) ──── */

const holdOf = (root) => root?.querySelector?.("[data-hold]") ?? null;

/** Put the drawn hold in a stage (kits/hold.mjs HOLD_STAGES). */
export function holdStage(root, stage) {
  const h = holdOf(root);
  if (!h) return false;
  h.dataset.stage = stage;
  return true;
}

/** Aim has ended (SF2e took the effect off, the turn came round): the
 *  card `old`, drawn before the redraw that dropped it, is put back over
 *  the gauge for one beat and lets go of the mark: the corners spring open,
 *  the face fades and the strip wipes off on the cut (`is-ending`). Nothing
 *  where the redraw still carries a card or the old one is still drawn. */
export function aimEnds(root, old) {
  const bar = root?.querySelector?.("[data-kitbar=\"chamber\"]");
  if (!bar || !old || old.isConnected || bar.parentElement.querySelector(".gph-kholdw")) return false;
  const card = old.querySelector(".gph-kmc");
  if (!card || !["on", "loosed"].includes(card.dataset.stage)) return false;
  for (const n of old.querySelectorAll("[data-tooltip-text]")) n.removeAttribute("data-tooltip-text");
  card.style.pointerEvents = "none";
  old.classList.add("is-ending");
  bar.after(old);
  setTimeout(() => old.remove(), token(root, "--gl-d-move", 420) + 50);
  return true;
}

/** PF2e did not mark anything: the card shakes and goes. Resolves when it
 *  is gone. */
export function holdRefused(root) {
  const h = holdOf(root);
  if (!h) return Promise.resolve();
  const ms = token(root, "--gl-d-move", 420);
  h.classList.add("is-refused");
  return new Promise((done) => setTimeout(done, ms));
}

/** One Shot, One Kill's hero (kits/deed.mjs): `html` (kits/view.mjs
 *  KILLCARD) is laid over the gauge for one length and taken away. The
 *  card folds into the deed's own press, measured here (`--gph-kox`,
 *  `--gph-koy`: the press's centre in the card's box), which takes its
 *  small beat as the card lands in it. Returns the card and its length in
 *  ms, or null where there is no gauge. */
export function deedHero(root, html, { beat = "cut" } = {}) {
  const bar = root?.querySelector?.("[data-kitbar]");
  if (!bar) return null;
  const ms = token(root, DEED_HERO.length, DEED_HERO.fallback);
  bar.parentElement.querySelector(".gph-kherow")?.remove();
  bar.insertAdjacentHTML("afterend", html);
  const el = bar.nextElementSibling, card = el.querySelector(".gph-kkc");
  const deed = bar.querySelector(".gph-kp.is-deed");
  if (card && deed) {
    const c = card.getBoundingClientRect(), d = deed.getBoundingClientRect();
    card.style.setProperty("--gph-kox", `${Math.round(d.left + d.width / 2 - c.left)}px`);
    card.style.setProperty("--gph-koy", `${Math.round(d.top + d.height / 2 - c.top)}px`);
  }
  setTimeout(() => kitBeat(root, beat), ms * DEED_HERO.fold);
  setTimeout(() => el.remove(), ms + 60);
  return { el, card, ms };
}

/* ── class kits: the quarry slot (kits/mark.mjs, kits/view.mjs QUARRY) ── */

const slotOf = (root) => root?.querySelector?.(".gph-kq") ?? null;

/** Put the drawn quarry slot in a stage of a mark (kits/mark.mjs
 *  MARK_STAGES). A CSS transition carries it, so a refused mark lets the
 *  presented target go from where it stands. */
export function markStage(root, stage) {
  const slot = slotOf(root);
  if (!slot) return false;
  if (stage) slot.dataset.stage = stage; else delete slot.dataset.stage;
  return true;
}

/** Where the quarry card unfolds from and folds back into: the slot's eye
 *  window, as the card's own transform (its origin is its band's top-left),
 *  written on the hero as `--gph-qx/--gph-qy` and `--gph-qsx/--gph-qsy`.
 *  Measured from layout boxes (offsets, and the window's own unscaled
 *  rect), never from the card's animated one. Returns the two points the
 *  wisp runs between (the band's centre, the window's), CSS px from the
 *  root's top-left, or null where there is no card. It measures, it
 *  decides nothing. */
export function foldQuarryCard(root, hero, slot) {
  const card = hero?.querySelector(".gph-kqcard"), band = card?.querySelector(".gph-kqc-band"), win = slot?.querySelector(".gph-kret");
  if (!card || !band || !win) return null;
  const z = zoomOf(root), rr = root.getBoundingClientRect(), hr = hero.getBoundingClientRect(), wr = win.getBoundingClientRect();
  const cx = card.offsetLeft, cy = card.offsetTop, bw = band.offsetWidth || 1, bh = band.offsetHeight || 1;
  const wx = (wr.left - hr.left) / z, wy = (wr.top - hr.top) / z, ww = wr.width / z, wh = wr.height / z;
  const set = (k, v) => hero.style.setProperty(k, v);
  set("--gph-qx", `${(wx - cx).toFixed(1)}px`); set("--gph-qy", `${(wy - cy).toFixed(1)}px`);
  set("--gph-qsx", (ww / bw).toFixed(4)); set("--gph-qsy", (wh / bh).toFixed(4));
  const hx = (hr.left - rr.left) / z, hy = (hr.top - rr.top) / z;
  return { from: { x: hx + cx + bw / 2, y: hy + cy + bh / 2 }, to: { x: hx + wx + ww / 2, y: hy + wy + wh / 2 } };
}

/* ── class kits: the thaumaturge's EV slot (kits/exploit.mjs) ── */

const evSlotOf = (root) => root?.querySelector?.(".gph-tv") ?? null;

/** Put the drawn EV slot in a stage of an exploit (kits/exploit.mjs
 *  EV_STAGES). A CSS transition carries it, as the quarry's does. */
export function evStage(root, stage) {
  const slot = evSlotOf(root);
  if (!slot) return false;
  if (stage) slot.dataset.stage = stage; else delete slot.dataset.stage;
  return true;
}

/** Where the reading card unfolds from and folds back into: the EV slot's
 *  eye window, written on the hero as `--gph-qx/qy/qsx/qsy` (the quarry's
 *  names: the card's keyframes are its own). Measured from layout boxes,
 *  never the animated card. Returns the wisp's two points, or null. */
export function foldEvCard(root, hero, slot) {
  const card = hero?.querySelector(".gph-tvcard"), band = card?.querySelector(".gph-tvband"), win = slot?.querySelector(".gph-kret");
  if (!card || !band || !win) return null;
  const z = zoomOf(root), rr = root.getBoundingClientRect(), hr = hero.getBoundingClientRect(), wr = win.getBoundingClientRect();
  const cx = card.offsetLeft, cy = card.offsetTop, bw = band.offsetWidth || 1, bh = band.offsetHeight || 1;
  const wx = (wr.left - hr.left) / z, wy = (wr.top - hr.top) / z, ww = wr.width / z, wh = wr.height / z;
  const set = (k, v) => hero.style.setProperty(k, v);
  set("--gph-qx", `${(wx - cx).toFixed(1)}px`); set("--gph-qy", `${(wy - cy).toFixed(1)}px`);
  set("--gph-qsx", (ww / bw).toFixed(4)); set("--gph-qsy", (wh / bh).toFixed(4));
  const hx = (hr.left - rr.left) / z, hy = (hr.top - rr.top) / z;
  return { from: { x: hx + cx + bw / 2, y: hy + cy + bh / 2 }, to: { x: hx + wx + ww / 2, y: hy + wy + wh / 2 } };
}

/* ── class kits: the monk's instrument (DRAFT; kits/monk.mjs) ──────── */

/** Put the Stunning Blows chip, on the gauge and in the drawer, in a state
 *  (kits/monk.mjs STUN_STATES), or at rest (`null`). */
export function stunChip(root, state) {
  for (const el of root?.querySelectorAll?.("[data-stun]") ?? []) el.dataset.stun = state ?? "";
}

/** Put Flurry's slots, on the gauge and in the drawer, in a step
 *  (kits/monk.mjs FLURRY_STEPS), or empty (`null`). A slot filling plays
 *  once (`is-fill`); arming and clearing are transitions. */
export function flurrySlots(root, step) {
  const all = [...(root?.querySelectorAll?.("[data-flurry]") ?? [])];
  for (const el of all) {
    el.dataset.flurry = step ?? "";
    if (step === "one" || step === "two") restart(el, "is-fill", token(root, MONK.fill, 140) * 3);
  }
  return all.length > 0;
}

/** Put the drawer's stances in a stage (kits/monk.mjs STANCE_STAGES) with
 *  stance `id` the one presented, or back at rest (`null`): a stance
 *  PF2e refuses drops back from wherever it had got to. */
export function stanceStage(root, stage, id = null) {
  const list = root?.querySelector?.("[data-stances]");
  if (!list) return false;
  if (stage) list.dataset.stage = stage; else delete list.dataset.stage;
  for (const b of list.querySelectorAll("[data-stance]")) b.classList.toggle("is-sel", !!stage && b.dataset.stance === id);
  return true;
}

/* ── class kits: a weapon's forms and the divine spark (kits/shift.mjs,
   kits/spark.mjs, kits/view.mjs FORMSHIFT and SPARKLIST) ──────────── */

const formsOf = (root) => root?.querySelector?.("[data-forms]") ?? null;
const sparkGauge = (root) => root?.querySelector?.('[data-kitbar="ikons"]') ?? null;

/**
 * Make a kit drawer's list choose: the arrow keys and the wheel move the
 * selection a row at a time, and the selected row carries the press that
 * commits (`data-commit`: `form:<key>`, `spark:<ikon>`, `noop` for the one
 * already in hand); every other row carries its pick (`data-pick`). On the
 * forms drawer the slab shows the selection as a hairline ghost. `onSel`
 * keeps the host's copy, `sound("reaper-notch")` is a row passing. Nothing here
 * changes the character.
 */
export function bindKitList(root, { onSel = null, sound = null } = {}) {
  const list = root?.querySelector?.(".gph-drawer [data-list]"), panel = list?.closest(".gph-kpanel");
  if (!list || list._gphList) return list;
  const rows = [...list.querySelectorAll("[data-row]")], press = panel.querySelector("[data-listpress]");
  let at = Math.max(0, rows.findIndex((r) => r.classList.contains("is-sel")));
  const locked = () => !!panel.dataset.stage;
  const select = (i) => {
    if (i === at || !rows[i]) return;
    at = i;
    const key = rows[i].dataset.row, verb = rows[i].dataset.commit, off = verb === "noop" || rows[i].getAttribute("aria-disabled") === "true";
    rows.forEach((r, j) => { r.classList.toggle("is-sel", j === i); r.setAttribute("aria-selected", String(j === i)); r.dataset.kit = j === i ? r.dataset.commit : r.dataset.pick; });
    for (const el of panel.querySelectorAll(".gph-rfline.is-next")) el.classList.toggle("is-sel", el.dataset.line === key);
    for (const el of panel.querySelectorAll(".gph-rfto, .gph-rfgp")) el.classList.toggle("is-sel", el.dataset.to === key && key !== panel.dataset.now);
    panel.dataset.sel = key;
    if (press) { press.dataset.kit = verb; if (off) press.setAttribute("aria-disabled", "true"); else press.removeAttribute("aria-disabled"); }
    rows[i].scrollIntoView?.({ block: "nearest" });
    sound?.("reaper-notch");
    onSel?.(key);
  };
  const step = (dir) => { if (!locked() && rows.length > 1) select(Math.max(0, Math.min(rows.length - 1, at + dir))); };
  list._gphList = { step, to: (key) => { const i = rows.findIndex((r) => r.dataset.row === key); if (i >= 0 && !locked()) select(i); } };
  let acc = 0;
  list.addEventListener("wheel", (e) => {
    e.preventDefault(); e.stopPropagation();
    const dy = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
    acc = Math.sign(dy) === Math.sign(acc) ? acc + dy : dy;
    if (Math.abs(acc) >= 50) { step(Math.sign(acc)); acc = 0; }
  }, { passive: false });
  panel.addEventListener("keydown", (e) => {
    const dir = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key];
    if (dir) { e.preventDefault(); e.stopPropagation(); return step(dir); }
    if ((e.key === "Enter" || e.key === " ") && !e.target.closest("button:not([data-row])")) { e.preventDefault(); e.stopPropagation(); press?.click(); }
  });
  list.focus({ preventScroll: true });
  return list;
}

/** Bring a named row under the selection (a press on it). */
export function turnKitList(root, key) { root?.querySelector?.(".gph-drawer [data-list]")?._gphList?.to(key); }

/* A stage on a kit instrument (the forms drawer, the spark's gauge), or none.
   `present` is remembered with when it started, so the commit waits for the
   press's own motion to land (stageWait). */
function stageOn(el, stage) {
  if (!el) return false;
  if (stage) el.dataset.stage = stage; else delete el.dataset.stage;
  if (stage === "present") { el._gphAt = performance.now(); el._gphWait = null; }
  return true;
}
/* what is left of the present, in ms: PF2e may answer before the press has
   finished its travel. Sticky once read. */
function stageWait(el) {
  if (!el) return 0;
  if (el._gphWait == null) {
    const gone = el._gphAt != null ? performance.now() - el._gphAt : Infinity;
    el._gphWait = Math.max(0, Math.round(token(el, "--gl-d-brisk", 260) - gone));
  }
  return el._gphWait;
}

/** The forms drawer's stage (kits/shift.mjs STAGES). */
export function formsStage(root, stage) { return stageOn(formsOf(root), stage); }

/** The spark's stage on the gauge (kits/spark.mjs STAGES): `present` closes
 *  the ticks on the ikon `to` (`free`: a move that spends no Shift
 *  Immanence); none clears the target. Re-applied after a
 *  redraw, so a move survives one. */
export function sparkStage(root, stage, { to = null, free = false } = {}) {
  const bar = sparkGauge(root);
  if (!bar) return false;
  /* a free move (a transcendence let the spark loose) spends no pip */
  bar.toggleAttribute("data-free", !!stage && !!free);
  if (stage !== "seat") for (const el of bar.querySelectorAll("[data-ikon]")) el.classList.toggle("is-target", !!to && el.dataset.ikon === to);
  if (!stage) bar.classList.remove("is-spark");
  return stageOn(bar, stage);
}

/** A refusal on a kit instrument: it says so for a moment (the ticks, or
 *  the presented row, are already on their way back). */
export function kitRefused(root, where) {
  const el = where === "spark" ? sparkGauge(root) : formsOf(root);
  if (el) restart(el, "is-refused", token(el, "--gl-d-cinematic", 1200));
}

/* where an element stands in the root: CSS px from the root's bottom-left */
function inRoot(root, el) {
  const z = cssZoom(root) || 1, box = root.getBoundingClientRect(), r = el.getBoundingClientRect();
  return { x: (r.left - box.left) / z, y: (box.bottom - r.bottom) / z, w: r.width / z, h: r.height / z, cx: (r.left + r.width / 2 - box.left) / z, cy: (box.bottom - r.top - r.height / 2) / z };
}

/** A redraw replaces the rail's root, and a card still playing on the old
 *  one would go with it: move it to the new root, its animations sought
 *  back to where it stands (re-inserted, CSS would start them at 0). */
export function carryKitCard(from, to) {
  if (!from || !to || from === to) return;
  for (const el of from.querySelectorAll(":scope > .gph-rcard")) {
    el.style.setProperty("--gph-cwait", `${Math.round(+el.dataset.t0 - performance.now())}ms`);
    to.append(el);
  }
}

/** Reaper's card (kits/card.mjs): it slides up out of `anchor` (the gauge)
 *  after `delay` ms, holds, and slides back down into it. It measures, it
 *  decides nothing: what it says is `model`'s. Returns its length. */
export function kitCard(root, model, { anchor = null, delay = 0 } = {}) {
  if (!root || !model || !anchor?.isConnected) return 0;
  const ms = token(root, CARD.length, CARD.fallback) * CARD.span;
  for (const old of root.querySelectorAll(":scope > .gph-rcard")) old.remove();
  const tpl = document.createElement("template");
  tpl.innerHTML = cardMarkup(model);
  const el = tpl.content.firstElementChild;
  if (!el) return 0;
  const g = inRoot(root, anchor), z = cssZoom(root) || 1;
  /* its left is the gauge's name slot, right of the ikons, so the light over
     the ikons is never under it */
  const slot = anchor.querySelector?.(":scope > :is(.is-transcend, .gph-kname, .gph-rkstamp)");
  if (slot) { const sl = inRoot(root, slot); g.x = sl.x - 2; }
  /* it stands on the gauge's top edge, its left on the gauge's left, slid
     inwards when that would put its far end off the screen. It never lies
     over the party's seats or the turn bar: it stands on top of the turn
     bar where the two share a column, and steps right of a seat it would
     touch (or, with no room for that, up over it) */
  const room = innerWidth / z - (root.getBoundingClientRect().left / z) - 12;
  let x = Math.max(0, Math.min(g.x, room - model.width)), y = g.y + g.h;
  el.style.visibility = "hidden";
  root.append(el);
  const h = (el.offsetHeight || 106);
  const across = (r) => r.x < x + model.width && r.x + r.w > x;
  for (const tb of root.querySelectorAll("[data-turnbar]")) { const r = inRoot(root, tb); if (across(r)) y = Math.max(y, r.y + r.h); }
  for (const seat of root.querySelectorAll(".gph-seat")) {
    const r = inRoot(root, seat);
    if (!(across(r) && r.y < y + h && r.y + r.h > y)) continue;
    if (r.x + r.w + 8 + model.width <= room) x = r.x + r.w + 8;
    else y = Math.max(y, r.y + r.h + 4);
  }
  el.style.visibility = "";
  el.style.setProperty("--gph-cx", `${Math.round(x)}px`);
  el.style.setProperty("--gph-cy", `${Math.round(y)}px`);
  el.style.setProperty("--gph-kcard", `${Math.round(ms)}ms`);
  el.style.setProperty("--gph-cwait", `${Math.round(delay)}ms`);
  for (const [k, v] of Object.entries(CARD)) if (typeof v === "number" && k !== "fallback") el.style.setProperty(`--gph-c${k}`, String(v));
  el.dataset.t0 = String(performance.now() + delay);
  setTimeout(() => el.remove(), delay + ms * CARD.gone + 80);
  return ms;
}

/* a light (kits/burst.mjs) over two points of the rail, CSS px in the root */
function lightOver(root, light, kind, { a, b = a, padX, padY = 30, rise, arc = 0, phases, ms, delay = 0, tone }) {
  if (!light) return false;
  const x0 = Math.min(a[0], b[0]) - padX, y0 = Math.min(a[1], b[1]) - padY;
  const box = { x: x0, y: y0, w: Math.abs(a[0] - b[0]) + padX * 2, h: padY + rise + Math.abs(a[1] - b[1]) };
  return light.play(root, kind, { box, a: [a[0] - x0, a[1] - y0], b: [b[0] - x0, b[1] - y0], arc, phases, ms, delay, tone });
}

/** The spark's transcendence on the gauge (kits/spark.mjs TRANSCEND): the
 *  ikon holding it tightens, the column goes up, the ikon is left hollow
 *  and the spark hangs loose over it. `light` is the HUD's KitBurst; where it
 *  cannot play the gauge's CSS carries it. Returns its length. */
export function sparkTranscend(root, { light = null } = {}) {
  const bar = sparkGauge(root), lit = bar?.querySelector("[data-ikon].on");
  if (!bar || !lit) return 0;
  const ms = token(root, TRANSCEND.length, TRANSCEND.fallback);
  bar.style.setProperty("--gph-ktrans", `${Math.round(ms)}ms`);
  bar.style.setProperty("--gph-ktxg", `${(lit.parentElement?.offsetLeft ?? 0) + lit.offsetLeft + lit.offsetWidth / 2}px`);
  for (const k of ["gather", "erupt", "crest", "loose"]) bar.style.setProperty(`--gph-kt${k}`, String(TRANSCEND[k]));
  stageOn(bar, "transcend");
  restart(bar, "is-transcending", ms * TRANSCEND.land);
  const at = inRoot(root, lit), tone = getComputedStyle(bar).getPropertyValue("--gph-kt") || "#a070e0";
  const gl = lightOver(root, light, "transcend", { a: [at.cx, at.cy], padX: 230, padY: 30, rise: 300, phases: [TRANSCEND.gather, TRANSCEND.erupt, TRANSCEND.crest, TRANSCEND.loose], ms, tone });
  bar.toggleAttribute("data-gl", !!gl);
  return ms;
}

/** The gauge's new transcendence deals in after a move's redraw. */
export function kitChipIn(root) {
  const chip = sparkGauge(root)?.querySelector(":scope > .is-transcend");
  if (chip) restart(chip, "is-in", token(root, "--gl-d-swift", 340) + 50);
}

/** A weapon's form re-forming on the forms stage (kits/shift.mjs SHIFT):
 *  one path, re-formed a frame at a time from the shape in hand to the
 *  shape of `to` (the form's key), its seams and its front riding with it.
 *  `light` throws the forge's sparks off the front. */
export function morphForms(root, to, { wait = 0, ms = 0, light = null } = {}) {
  const panel = formsOf(root), svg = panel?.querySelector(".gph-rfsvg");
  const ghost = svg?.querySelector(`.gph-rfgp[data-to="${CSS.escape(String(to))}"]`);
  if (!svg || !ghost) return false;
  const head = (s) => { const [profile, mass, reach] = String(s ?? "").split("|"); return { profile, mass: +mass || 0, reach: reach === "1" }; };
  const m = morphStations(head(svg.dataset.head), head(ghost.dataset.head));
  const body = svg.querySelector(".gph-rfbody"), clip = svg.querySelector(".gph-rfclipp"), edge = svg.querySelector(".gph-rfedge");
  const seams = [...svg.querySelectorAll(".gph-rfseam")], front = svg.querySelector(".gph-rffront");
  const draw = (T) => {
    const f = morphFrame(m, T);
    body?.setAttribute("d", f.d); clip?.setAttribute("d", f.d); edge?.setAttribute("d", f.edge);
    seams.forEach((l, i) => l.setAttribute("transform", `translate(${Math.round(f.seams[i] * 10) / 10} 0)`));
    if (front) { front.setAttribute("transform", `translate(${Math.round((f.front ?? 0) * 10) / 10} 0)`); front.style.visibility = f.front == null ? "hidden" : ""; }
  };
  draw(0);
  const t0 = performance.now() + wait, span = Math.max(1, ms * (SHIFT.formed - SHIFT.wave)), lead = ms * SHIFT.wave;
  let raf = 0;
  const frame = (now) => {
    const T = (now - t0 - lead) / span;
    draw(Math.max(0, Math.min(1, T)));
    if (T < 1 && svg.isConnected) raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  /* a background tab starves animation frames: the shape lands regardless */
  setTimeout(() => { cancelAnimationFrame(raf); if (svg.isConnected) draw(1); }, wait + lead + span + 40);
  /* the forge's light rides the front from the socket to the new tip */
  if (light) {
    const r = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal, z = cssZoom(root) || 1, box = root.getBoundingClientRect();
    const k = Math.min(r.width / vb.width, r.height / vb.height), ox = 0, oy = (r.height - vb.height * k) / 2; /* xMinYMid */
    const P = (gx, gy) => [(r.left + ox + (gx - vb.x) * k - box.left) / z, (box.bottom - (r.top + oy + (gy - vb.y) * k)) / z];
    const tip = Math.max(...m.b.map(([x]) => x)), neck = m.b[m.st.findIndex((st) => st.u >= NECK)]?.[0] ?? 14;
    const tone = getComputedStyle(panel).getPropertyValue("--gph-kt") || "#a070e0";
    const A = P(0, 66), N = P(neck, 66);
    if (lightOver(root, light, "forge", { a: A, b: P(tip, 66), arc: N[0] - A[0], padX: 26, padY: 26, rise: 44, phases: [SHIFT.unlock, SHIFT.wave, SHIFT.formed, SHIFT.lock], ms, delay: wait, tone })) panel.dataset.gl = "";
  }
  return true;
}

/** A class kit's beat (kits/moments.mjs): the gauge takes `is-<beat>` for
 *  one play of its CSS animation; a form change also turns the wheel on the
 *  strike row. Replayed from the start when the same beat comes again.
 *
 *  A load that lands while the breech stands with its round presented (the
 *  `feed` stage) is the whole reload, played on the breech: the round snaps
 *  home and the tag stamps (`long`). Any other load is the gauge's short
 *  form. A shot is the gauge's alone, and quiet. Returns `{ long, ms, wait }`:
 *  the beat's length and how long it holds for the feed to finish, which
 *  its sounds are timed against. */
export function kitBeat(root, beat, { wait = 0, light = null, to = null } = {}) {
  const cls = `is-${beat}`, len = kitLength(beat);
  const ms = token(root, len.length, len.fallback);
  const bar = root?.querySelector?.("[data-kitbar]"), panel = breechOf(root);
  const play = (el, hold) => {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    if (!hold) el.addEventListener("animationend", () => el.classList.remove(cls), { once: true });
    setTimeout(() => el.classList.remove(cls), hold || token(root, "--gl-d-cinematic", 900) * 2);
  };
  /* Aim while its card stands presented: the commit, on the card
     (kits/hold.mjs HOLD): the focus pulls, the corners lock, it settles. */
  const hold = holdOf(root);
  if (beat === "aim" && hold?.dataset.stage === "present") {
    hold.style.setProperty("--gph-mc-lock", String(HOLD.lock));
    hold.dataset.stage = "hold";
    play(hold, ms * 1.2 + 50);
    return { long: true, ms, wait: 0 };
  }
  /* the monk's beats: a stance taken while its slab is presented in the
     drawer is the whole stamp, played on that slab; qi and a landed
     Stunning Blows play in the drawer too while it is up */
  const stances = root?.querySelector?.("[data-stances]"), monk = root?.querySelector?.(".gph-kpanel.is-stances");
  if (beat === "stance" && stances?.dataset.stage === "present") {
    stances.style.setProperty("--gph-kat", String(MONK.stamp.stamp));
    stances.dataset.stage = "stamp";
    play(stances, ms * 1.2 + 50);
    return { long: true, ms, wait: 0 };
  }
  if (monk && (beat === "qi" || beat === "stun")) play(monk, token(root, beat === "stun" ? MONK.land : MONK.pip, 400) * 1.6 + 50);
  /* a form change that lands while the forms drawer stands presented is
     the whole shift, played on its slab: the cut, the bar, the new name */
  const forms = formsOf(root), gauge = sparkGauge(root);
  if (beat === "morph" && forms?.dataset.stage === "present") {
    const wait = stageWait(forms);
    forms.style.setProperty("--gph-kwait", `${wait}ms`);
    forms.dataset.stage = "shift";
    for (const k of ["unlock", "wave", "formed", "lock"]) forms.style.setProperty(`--gph-kf${k}`, String(SHIFT[k]));
    play(forms, wait + ms * 1.2 + 50);
    morphForms(root, to ?? forms.dataset.sel, { wait, ms, light });
    return { long: true, ms, wait };
  }
  /* a spark that moves while the gauge stands presented is the whole seat:
     the diamond runs the gauge from the ikon it left to the target */
  if (beat === "spark" && gauge?.dataset.stage === "present") {
    const wait = stageWait(gauge), triad = gauge.querySelector(".gph-ktriad");
    const ikons = [...gauge.querySelectorAll("[data-ikon]")];
    const from = ikons.find((el) => el.classList.contains("on")) ?? ikons[0], to = ikons.find((el) => el.classList.contains("is-target")) ?? from;
    /* it measures, it decides nothing: where the two ikons stand on the gauge */
    const mid = (el) => el.offsetLeft + el.offsetWidth - 3.5;
    triad?.style.setProperty("--gph-kfx", `${mid(from)}px`);
    triad?.style.setProperty("--gph-ktx", `${mid(to)}px`);
    triad?.style.setProperty("--gph-korg", mid(to) >= mid(from) ? "0%" : "100%");
    ikons.forEach((el) => { el.classList.toggle("is-from", el === from); el.classList.toggle("is-to", el === to); });
    /* the gauge's tone line runs out from the ikon that takes the spark */
    gauge.style.setProperty("--gph-ktxg", `${(triad?.offsetLeft ?? 0) + to.offsetLeft + to.offsetWidth / 2}px`);
    gauge.style.setProperty("--gph-kwait", `${wait}ms`);
    for (const k of ["gather", "leave", "arrive", "fill"]) gauge.style.setProperty(`--gph-ks${k}`, String(SEAT[k]));
    gauge.dataset.stage = "seat";
    play(gauge, wait + ms * 1.2 + 50);
    /* the soul's light: drawn in, out, over the gauge and into the new ikon */
    const fa = inRoot(root, from), ta = inRoot(root, to), tone = getComputedStyle(gauge).getPropertyValue("--gph-kt") || "#a070e0";
    const gl = lightOver(root, light, "travel", { a: [fa.cx, fa.cy], b: [ta.cx, ta.cy], padX: 56, padY: 44, rise: 150, arc: 112, phases: [SEAT.gather, SEAT.leave, SEAT.arrive, SEAT.fill], ms, delay: wait, tone });
    gauge.toggleAttribute("data-gl", !!gl);
    return { long: true, ms, wait };
  }
  if (beat === "load" && panel?.dataset.stage === "feed") {
    const wait = breechWait(root);
    panel.style.setProperty("--gph-klock", String(RELOAD.lock));
    panel.style.setProperty("--gph-ksink", String(RELOAD.sink));
    panel.style.setProperty("--gph-kwait", `${wait}ms`);
    panel.dataset.stage = "seat";
    play(panel, wait + ms * 1.5 + 50);
    breechHero(root, { wait, ms });
    return { long: true, ms, wait };
  }
  /* a mark plays in the gauge's quarry slot: the cut wipes, the reticle
     closes, the tag stamps at MARK.stamp. One that lands on a slot
     presenting the target (the press's, kits/act.mjs) commits it there,
     after `wait`, what is left of the presenting; any other (the sheet, a
     macro, another client) plays the same commit at once */
  /* the press's mark is first the hero beat above the gauge (HERO): the
     slot's eye window unfolds into the quarry card and folds back into it,
     and the slot's own commit starts as the fold does */
  if (beat === "mark" && bar) {
    const slot = slotOf(root), long = slot?.dataset.stage === "present";
    const hero = long ? root.querySelector(".gph-kqhero") : null;
    const heroMs = hero ? token(root, HERO.length, HERO.fallback) : 0;
    const heroWait = long ? Math.max(0, Math.round(wait)) : 0;
    const slotWait = heroWait + Math.round(heroMs * HERO.fold);
    if (long) slot.dataset.stage = "pin";
    let scent = null;
    if (hero) {
      for (const k of ["open", "lock", "fold"]) hero.style.setProperty(`--gph-h${k}`, String(HERO[k]));
      hero.style.setProperty("--gph-hwait", `${heroWait}ms`);
      play(hero, heroWait + heroMs + 50);
      scent = foldQuarryCard(root, hero, slot);
    }
    bar.style.setProperty("--gph-kstamp", String(MARK.stamp));
    bar.style.setProperty("--gph-kwait", `${slotWait}ms`);
    play(bar, slotWait + ms * MARK.land + 50);
    return { long, ms, wait: slotWait, heroWait, heroMs, scent };
  }
  /* an exploit: the press's is first the reading card (READ), unfolded out
     of the EV slot's window and folded back into it; the slot's own commit
     (EXPLOIT) starts as the fold does. One from the sheet, a macro or
     another client plays the slot's commit at once, with no hero. */
  if (beat === "exploit" && bar) {
    const slot = evSlotOf(root), hero = root.querySelector(".gph-tvhero");
    const long = !!hero && slot?.dataset.stage === "read";
    const heroMs = long ? token(root, READ.length, READ.fallback) : 0;
    const heroWait = long ? Math.max(0, Math.round(wait)) : 0;
    const slotWait = heroWait + Math.round(heroMs * READ.fold);
    let scent = null;
    if (long) {
      for (const k of ["open", "meet", "read", "fold"]) hero.style.setProperty(`--gph-v${k}`, String(READ[k]));
      hero.style.setProperty("--gph-vwait", `${heroWait}ms`);
      play(hero, heroWait + heroMs + 50);
      scent = foldEvCard(root, hero, slot);
    }
    bar.style.setProperty("--gph-kstamp", String(EXPLOIT.stamp));
    bar.style.setProperty("--gph-kwait", `${slotWait}ms`);
    play(bar, slotWait + ms * EXPLOIT.land + 50);
    /* the mode's name hung above the slot (TVMODE) stamps with the slot */
    const tab = root.querySelector(".gph-tvmode");
    if (tab) {
      tab.style.setProperty("--gph-kstamp", String(EXPLOIT.stamp));
      tab.style.setProperty("--gph-kwait", `${slotWait}ms`);
      play(tab, slotWait + ms * EXPLOIT.land + 50);
    }
    return { long, ms, wait: slotWait, heroWait, heroMs, scent };
  }
  const chamber = ["load", "fire", "unload"].includes(beat);
  /* a form change from elsewhere: the wheel turns and the strike row's name
     closes on the new one */
  const morph = beat === "morph" ? [...(root?.querySelectorAll?.(".gph-kform") ?? [])].flatMap((f) => [f, f.closest(".gph-stk")]) : [];
  const els = [bar, ...(chamber && panel ? [panel] : []), ...morph].filter(Boolean);
  for (const el of els) play(el, chamber ? ms * 1.2 + 50 : 0);
  return { long: false, ms: chamber ? ms : 0 };
}
