/**
 * Tracker rows: the DOM every surface draws.
 *
 * PURE in the sense the check tools pin: it touches `document` and nothing of
 * the world (no `game`, `foundry`, `ui`, `Hooks`, `canvas`). It is handed row
 * views from ./view.js and a localize function `L(key, data)`, and it reports
 * gestures through `onAction`; deciding what a gesture is allowed to do belongs
 * to the shell that owns the store. The dock, the PF2e sheet tab, the editor's
 * live sample and tools/trackers-preview.mjs all mount this one class, so the
 * preview is the code Foundry runs.
 *
 * The list is KEYED. A row that keeps its id and shape keeps its element, so a
 * value change animates in place (the number rolls, the meter fills, a delta
 * chip rises, the row's edge sweeps); a shape change rebuilds that row alone.
 * Animation restarts never force a layout: a one-shot replays by alternating
 * between two identical keyframes (`data-flash="a" | "b"`).
 */

import { escapeHTML as esc, cssZoom } from "../../../core/util.mjs";
import { TYPE_ICON, isDice } from "./tracker-model.js";
import { paintDie } from "./die-mark.js";
import { TAGS, deltaText } from "./view.js";

const SVG = "http://www.w3.org/2000/svg";

/** Resolve a text ref ({ k, d } | { raw } | string) through `L`. */
export function text(ref, L) {
  if (ref === null || ref === undefined) return "";
  if (typeof ref === "string") return ref;
  if ("raw" in ref) return String(ref.raw ?? "");
  return L(ref.k, ref.d);
}

function el(tag, cls, txt) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt !== undefined && txt !== null) e.textContent = txt;
  return e;
}

function icon(cls) {
  const i = el("i", cls);
  i.setAttribute("aria-hidden", "true");
  return i;
}

function button(act, cls, glyph, title) {
  const b = el("button", `trk-btn ${cls}`);
  b.type = "button";
  b.dataset.trkAct = act;
  b.title = title;
  b.setAttribute("aria-label", title);
  b.tabIndex = -1;          // the row is the tab stop; its keys reach these
  b.append(icon(glyph));
  return b;
}

/* --------------------------------- pieces --------------------------------- */

let dialSerial = 0;

/** A stroke as wide as the diameter of its centreline draws a solid pie.
 * One path unit is one slot. Fixed dividers stay above the moving fill. */
export function makePie(n, size) {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "-2 -2 44 44");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("class", "trk-pie");
  svg.setAttribute("aria-hidden", "true");

  function mark(tag, cls, attrs) {
    const node = document.createElementNS(SVG, tag);
    node.setAttribute("class", cls);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    svg.append(node);
    return node;
  }
  const circle = (cls, r) => mark("circle", cls, { cx: 20, cy: 20, r });
  // Each mounted surface owns its paint server, even when a sample and the
  // live tracker have the same id. Shade the face without tinting the rim.
  const id = `glct-dial-${++dialSerial}`;
  const shade = mark("radialGradient", "trk-shade", { id });
  for (const [offset, alpha] of [[0,.48], [.52,.12], [.85,0], [.97,.18], [1,0]]) {
    const stop = document.createElementNS(SVG, "stop");
    stop.setAttribute("offset", String(offset));
    stop.setAttribute("stop-opacity", String(alpha));
    shade.append(stop);
  }
  circle("trk-face", 18);
  circle("trk-track", 20);
  for (const arc of [circle("trk-trail", 9), circle("trk-fill", 9), circle("trk-rim", 20)]) {
    arc.setAttribute("transform", "rotate(-90 20 20)");
    arc.setAttribute("pathLength", String(n));
    arc.setAttribute("stroke-dasharray", `${n} ${n}`);
  }
  circle("trk-glaze", 18).setAttribute("fill", `url(#${id})`);
  circle("trk-bevel", 17.1);
  const cuts = [], ticks = [], minor = [];
  const step = Math.max(1, Math.round(48 / n));
  for (let i = 0; i < n * step; i++) {
    const angle = i * 2 * Math.PI / (n * step);
    const at = radius => [20 + radius * Math.sin(angle), 20 - radius * Math.cos(angle)]
      .map(v => v.toFixed(3)).join(" ");
    if (i % step) {
      minor.push(`M${at(21.6)}L${at(22.6)}`);
      continue;
    }
    if (n > 1) cuts.push(`M20 20L${at(18.5)}`);
    ticks.push(`M${at(18.5)}L${at(21.1)}`);
  }
  mark("path", "trk-cuts", { d: cuts.join("") });
  mark("path", "trk-index", { d: ticks.join("") });
  mark("path", "trk-minor", { d: minor.join("") });
  mark("path", "trk-hand", { d: "M20 20L19.25 3L20 1.5L20.75 3Z M20 -3.6L22.2 -.4L20 2.3L17.8 -.4Z" });
  circle("trk-hub", 1.65);
  return svg;
}

// The strike belongs to the destination, never to the moving fill. Replace
// it on interruption so an abandoned slot can't flash after a reversal.
function strikeDial(parts, full) {
  if (parts.pie.closest(".is-compact, .gl-motion-reduced, .gl-motion-none")
    || document.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const strike = document.createElementNS(SVG, "path");
  strike.setAttribute("class", "trk-strike");
  strike.setAttribute("d", full
    ? "M20 0a20 20 0 1 1 0 40a20 20 0 1 1 0 -40"
    : "M20 -2v-4 M16 -1l-1 -2.4 M24 -1l1 -2.4 M12 1.7Q20 -1.7 28 1.7");
  strike.onanimationend = strike.onanimationcancel = () => strike.remove();
  parts.pie.append(strike);
  parts.strike = strike;
}

/** Per-digit reels: each digit is a strip of 0–9 moved into place. */
function setReel(host, value) {
  const s = String(value);
  const layout = s.replace(/\d/g, "#");
  const digits = s.replace(/\D/g, "");
  if (host._layout !== layout) {
    host.replaceChildren();
    host._strips = [];
    let d = 0;
    for (const ch of s) {
      if (ch >= "0" && ch <= "9") {
        const reel = el("span", "trk-reel");
        const strip = el("span", "trk-strip");
        for (let n = 0; n <= 9; n++) strip.appendChild(el("span", null, String(n)));
        // Placed before the reel joins the DOM, so its first value never rolls.
        strip.style.transform = `translateY(-${Number(digits[d++]) * 10}%)`;
        reel.appendChild(strip);
        host.appendChild(reel);
        host._strips.push(strip);
      } else {
        host.appendChild(el("span", "trk-sign", ch === "-" ? "−" : ch));
      }
    }
    host._layout = layout;
    host.setAttribute("aria-label", s);
    return false;
  }
  host._strips.forEach((strip, i) => { strip.style.transform = `translateY(-${Number(digits[i]) * 10}%)`; });
  host.setAttribute("aria-label", s);
  return true;
}

/** Replay a one-shot without a forced layout: flip between twin keyframes. */
function flash(node, attr = "flash") {
  node.dataset[attr] = node.dataset[attr] === "a" ? "b" : "a";
}

/* ---------------------------------- list ---------------------------------- */

export class TrackerList {
  /**
   * @param {HTMLElement} host  An element this list owns outright.
   * @param {object} o
   * @param {(k:string,d?:object)=>string} o.L
   * @param {(a:{act:string,id:string,ev:Event,row:HTMLElement})=>void} [o.onAction]
   * @param {"dock"|"sheet"|"sample"} [o.variant]
   */
  constructor(host, { L, onAction = null, variant = "dock" } = {}) {
    this.host = host;
    this.L = L ?? ((k) => k);
    this.onAction = onAction;
    this.variant = variant;
    this.rows = new Map();     // id -> { el, view, parts }
    host.classList.add("trk-list");
    if (onAction) this.#wire();
  }

  /** Draw `view` (./view.js listView). `animate: false` for a first paint. */
  update(view, { animate = true } = {}) {
    const want = view.rows;
    const next = new Map();
    let prev = null;
    for (const r of want) {
      let rec = this.rows.get(r.id);
      let fresh = false;
      if (rec && rec.view.sig !== r.sig) { rec.el.remove(); rec = null; }
      if (!rec) { rec = this.#build(r); fresh = true; }
      else this.#patch(rec, r, animate);
      const slot = prev ? prev.nextSibling : this.host.firstChild;
      if (rec.el !== slot) this.host.insertBefore(rec.el, slot);
      if (fresh && animate && this.rows.size) flash(rec.el, "enter");
      prev = rec.el;
      next.set(r.id, rec);
    }
    for (const [id, rec] of this.rows) if (!next.has(id)) rec.el.remove();
    this.rows = next;
  }

  /** The element for a tracker id (drag-reorder, menus). */
  rowEl(id) { return this.rows.get(id)?.el ?? null; }

  destroy() {
    this._off?.();
    this.host.replaceChildren();
    this.rows.clear();
  }

  /* -------------------------------- build -------------------------------- */

  #build(r) {
    const L = this.L;
    const row = el("div", "trk-row");
    row.dataset.id = r.id;
    row.dataset.type = r.type;
    const parts = { row };

    if (r.type === "separator") {
      row.classList.add("trk-sep");
      parts.name = el("span", "trk-sep-label");
      row.append(el("i", "trk-sep-line"), parts.name, el("i", "trk-sep-line"));
      if (r.menu && this.variant !== "sample") {
        row.tabIndex = 0;
        if (this.variant === "dock") row.prepend(this.#grip());
        row.append(el("span", "trk-tools", null));
        row.lastChild.append(button("menu", "trk-btn-more", "fa-solid fa-ellipsis", L("GLCT.tracker.ctx.more")));
      }
      const rec = { el: row, view: r, parts };
      this.#paint(rec, r);
      return rec;
    }

    if (r.prominent) row.classList.add("is-prominent");
    if (r.menu && this.variant === "dock") row.append(this.#grip());

    // Keep the action on the same mark even when the command strip opens.
    const dial = el("div", "trk-dial");
    if (isDice(r)) {
      parts.die = el("span", "trk-solid");
      parts.die.setAttribute("aria-hidden", "true");
      if (r.rollable && this.variant !== "sample") {
        parts.roll = button("roll", "trk-btn-roll", TYPE_ICON[r.type], L("GLCT.tracker.roll"));
        parts.roll.replaceChildren(parts.die);
        dial.append(parts.roll);
      } else dial.append(parts.die);
    } else if (r.meter?.kind === "pie") {
      parts.pie = makePie(r.meter.n, r.prominent ? 56 : 38);
      dial.append(parts.pie);
      if (r.canStep) dial.dataset.trkAct = "value";
    } else if (r.type !== "point") {
      dial.append(icon(TYPE_ICON[r.type]));
    }
    if (r.type !== "point") row.append(dial);

    const main = el("div", "trk-main");
    const nameLine = el("div", "trk-name");
    parts.eye = icon("fa-solid fa-eye-slash trk-eye");
    parts.eye.title = L("GLCT.tracker.ctx.hiddenMark");
    parts.name = el("span", "trk-name-text");
    nameLine.append(parts.eye, parts.name);
    main.append(nameLine);
    // the second line: the state tag ("Filled", "Doom"…) and the subtitle
    const subline = el("div", "trk-subline");
    parts.subline = subline;
    parts.tag = el("span", "trk-tag");
    parts.tag.setAttribute("aria-live", "polite");
    subline.append(parts.tag);
    if (r.sub) { parts.sub = el("span", "trk-sub"); subline.append(parts.sub); }
    main.append(subline);
    row.append(main);

    // The dial carries the clock value. #tag keeps its exact count accessible.
    if (!parts.pie) {
      const val = el("div", "trk-val");
      parts.reel = el("span", "trk-num");
      parts.cap = el("span", "trk-cap");
      val.append(parts.reel, parts.cap);
      if (isDice(r) ? r.rollable : r.canStep) val.dataset.trkAct = "value";
      parts.val = val;
      const side = el("div", "trk-side");
      side.append(val);
      row.append(side);
    }

    if (r.menu && this.variant !== "sample") {
      const tools = el("div", "trk-tools");
      if (isDice(r)) tools.append(button("reset", "trk-btn-reset", "fa-solid fa-rotate-left", L("GLCT.tracker.ctx.refill")));
      else {
        tools.append(button("dec", "trk-btn-dec", "fa-solid fa-minus", L("GLCT.tracker.ctx.dec")));
        tools.append(button("inc", "trk-btn-inc", "fa-solid fa-plus", L("GLCT.tracker.ctx.inc")));
      }
      tools.append(button("menu", "trk-btn-more", "fa-solid fa-ellipsis", L("GLCT.tracker.ctx.more")));
      row.append(tools);
    }

    // The meter shares the name column, leaving a stable target for the value.
    if (r.meter && r.meter.kind !== "pie") {
      const meter = el("div", `trk-meter trk-meter-${r.meter.kind}`);
      meter.setAttribute("aria-hidden", "true");
      if (r.meter.kind === "bar") {
        parts.bar = el("i", "trk-bar-fill");
        meter.append(parts.bar);
      } else {
        parts.cells = [];
        for (let i = 0; i < r.meter.n; i++) {
          const c = el("i", r.meter.kind === "cells" ? "trk-cell" : "trk-pip");
          meter.append(c);
          parts.cells.push(c);
        }
      }
      main.insertBefore(meter, subline);
      parts.meter = meter;
    }

    if (!parts.pie) row.append(el("i", "trk-sweep"));
    if (r.canStep || r.canRoll || r.menu) row.tabIndex = 0;

    const rec = { el: row, view: r, parts };
    this.#paint(rec, r);
    return rec;
  }

  #grip() {
    const g = el("span", "trk-grip");
    g.dataset.trkAct = "grip";
    g.setAttribute("aria-hidden", "true");
    return g;
  }

  /* -------------------------------- paint -------------------------------- */

  /** Paint every field of a freshly built row (no motion). */
  #paint(rec, r) {
    const { parts } = rec;
    const L = this.L;
    this.#classes(rec, r);
    if (r.type === "separator") {
      const label = String(r.name ?? "").trim();
      parts.name.textContent = label;
      parts.name.hidden = !label;
      return;
    }
    parts.name.textContent = r.name || L(`GLCT.tracker.types.${r.type}`);
    if (parts.sub) parts.sub.textContent = text(r.sub, L);
    if (parts.reel) {
      if (r.type === "point") parts.reel.textContent = String(r.value);
      else setReel(parts.reel, r.type === "die" && r.size ? `d${r.size}` : r.value ?? 0);
      parts.cap.textContent = r.cap ?? "";
    }
    this.#meter(rec, r, null);
    this.#tag(rec, r, false);
    if (parts.roll) parts.roll.disabled = !r.canRoll;
  }

  /** Patch a kept row to a new view, animating what moved. */
  #patch(rec, r, animate) {
    const before = rec.view;
    const { parts } = rec;
    rec.view = r;
    this.#classes(rec, r);
    if (r.type === "separator") {
      const label = String(r.name ?? "").trim();
      parts.name.textContent = label;
      parts.name.hidden = !label;
      return;
    }
    parts.name.textContent = r.name || this.L(`GLCT.tracker.types.${r.type}`);
    if (parts.sub) parts.sub.textContent = text(r.sub, this.L);
    if (parts.pie) {
      if (before.value !== r.value) this.#meter(rec, r, animate ? before : null);
      this.#tag(rec, r, false);
      return;
    }
    parts.cap.textContent = r.cap ?? "";
    if (parts.roll) parts.roll.disabled = !r.canRoll;

    const moved = before.value !== r.value;
    let rolled = true;
    if (r.type === "point") {
      if (moved) {
        const next = el("span", "trk-current", String(r.value));
        if (animate && !rec.el.closest(".gl-motion-reduced, .gl-motion-none")) {
          const old = el("span", "trk-previous", String(before.value));
          old.setAttribute("aria-hidden", "true");
          old.addEventListener("animationend", () => old.remove(), { once: true });
          parts.reel.replaceChildren(old, next);
        } else parts.reel.replaceChildren(next);
      }
    } else rolled = setReel(parts.reel, r.type === "die" && r.size ? `d${r.size}` : r.value ?? 0);
    this.#meter(rec, r, animate && moved ? before : null);
    this.#tag(rec, r, animate && before.tag !== r.tag);
    if (!animate || !moved) return;

    rec.el.dataset.dir = r.value > before.value ? "up" : "down";
    flash(rec.el);
    if (!rolled) flash(parts.reel, "pop");
    this.#delta(rec, before.value, r.value);
  }

  #classes(rec, r) {
    const row = rec.el;
    row.classList.toggle("is-hidden", !!r.hidden);
    row.dataset.tone = r.tone;
    row.classList.toggle("is-long", String(r.value).length + (r.cap?.length ?? 0) > 6);
    row.classList.toggle("can-step", !!r.canStep);
    row.classList.toggle("is-tagged", !!r.tag);
    if (rec.parts.eye) rec.parts.eye.hidden = !r.hidden;
  }

  #meter(rec, r, from) {
    const { parts } = rec;
    if (parts.die) paintDie(parts.die, r.size);
    const filled = r.meter?.filled ?? 0;
    if (parts.pie) {
      // CSS retargets an interrupted sweep from the current angle.
      parts.strike?.remove();
      const degrees = filled * 360 / r.meter.n;
      parts.pie.dataset.motion = !from ? "none" : filled > from.value ? "gain" : "lose";
      parts.pie.style.setProperty("--trk-angle", `${degrees}deg`);
      parts.pie.style.setProperty("--trk-remaining", r.meter.n - filled);
      if (from) strikeDial(parts, filled === r.meter.n);
    }
    if (parts.cells) {
      parts.cells.forEach((c, i) => {
        const on = i < filled;
        c.classList.toggle("is-on", on);
        c.classList.toggle("is-head", on && i === filled - 1 && filled < parts.cells.length);
        if (from && on && i >= (from.meter?.filled ?? 0)) flash(c, "pop");
      });
    }
    if (parts.bar) {
      const span = Math.max(1, r.max - (r.min ?? 0));
      parts.meter.style.setProperty("--trk-unit", 100 / Math.min(20, span) + "%");
      parts.bar.style.width = `${r.meter.fill * 100}%`;
    }
  }

  #tag(rec, r, animate) {
    const tag = rec.parts.tag;
    tag.textContent = r.tag ? this.L(TAGS[r.tag]) : "";
    const count = r.type === "clock" ? `${r.value}/${r.max}` : null;
    rec.el.title = [rec.parts.name.textContent, count, rec.parts.sub?.textContent, tag.textContent].filter(Boolean).join(" · ");
    if (count) {
      rec.el.setAttribute("role", "group");
      rec.el.setAttribute("aria-label", rec.el.title);
    }
    tag.dataset.tag = r.tag ?? "";
    tag.hidden = !r.tag;
    if (rec.parts.sub) rec.parts.sub.hidden = r.tag === "empty";
    if (rec.parts.subline) rec.parts.subline.hidden = !r.tag && !(rec.parts.sub?.textContent);
    if (animate && r.tag) flash(tag, "pop");
  }

  /** A "+1" chip that rises off the value and fades (one at a time). */
  #delta(rec, from, to) {
    const t = deltaText(from, to);
    if (!t || rec.el.closest(".gl-motion-reduced, .gl-motion-none")) return;
    rec.parts.delta?.remove();
    const chip = el("span", "trk-delta", t);
    chip.dataset.dir = to > from ? "up" : "down";
    chip.setAttribute("aria-hidden", "true");
    chip.addEventListener("animationend", () => chip.remove(), { once: true });
    rec.parts.val.append(chip);
    rec.parts.delta = chip;
  }

  /* ------------------------------- gestures ------------------------------- */

  #wire() {
    const host = this.host;
    const fire = (act, ev) => {
      const row = ev.target.closest?.(".trk-row");
      if (!row || !host.contains(row)) return false;
      this.onAction({ act, id: row.dataset.id, ev, row });
      return true;
    };
    const rowOf = (ev) => this.rows.get(ev.target.closest?.(".trk-row")?.dataset.id ?? "");

    const onClick = (ev) => {
      const hit = ev.target.closest?.("[data-trk-act]");
      if (!hit || !host.contains(hit)) return;
      const rec = rowOf(ev);
      if (!rec) return;
      let act = hit.dataset.trkAct;
      if (act === "grip") return;
      if (act === "value") act = isDice(rec.view) ? "roll" : "inc";
      if (act === "roll" && !rec.view.canRoll) return;
      ev.preventDefault();
      ev.stopPropagation();
      fire(act, ev);
    };
    const onContext = (ev) => {
      const rec = rowOf(ev);
      if (!rec) return;
      ev.preventDefault();
      ev.stopPropagation();
      const onValue = ev.target.closest?.("[data-trk-act='value']");
      // The value keeps its old shortcut: right-click steps it down (a pool's
      // refills). Anywhere else opens the menu for whoever may manage the row.
      if (onValue && rec.view.canStep) fire(isDice(rec.view) ? "reset" : "dec", ev);
      else if (rec.view.menu) fire("menu", ev);
    };
    const onKey = (ev) => {
      const row = ev.target.closest?.(".trk-row");
      if (!row || ev.target !== row) return;
      const rec = this.rows.get(row.dataset.id);
      if (!rec) return;
      const v = rec.view;
      const key = ev.key;
      let act = null;
      if ((key === "ArrowUp" || key === "ArrowRight" || key === "+" || key === "=") && v.canStep && !isDice(v)) act = "inc";
      else if ((key === "ArrowDown" || key === "ArrowLeft" || key === "-") && v.canStep && !isDice(v)) act = "dec";
      else if ((key === "Enter" || key === " ") && isDice(v) && v.canRoll) act = "roll";
      else if ((key === "Enter" || key === " ") && v.canStep && !isDice(v)) act = "inc";
      else if ((key === "ContextMenu" || (key === "F10" && ev.shiftKey)) && v.menu) act = "menu";
      if (!act) return;
      ev.preventDefault();
      this.onAction({ act, id: row.dataset.id, ev, row });
    };
    const onDown = (ev) => {
      const grip = ev.target.closest?.("[data-trk-act='grip']");
      if (!grip || ev.button !== 0) return;
      fire("grip", ev);
    };
    host.addEventListener("click", onClick);
    host.addEventListener("contextmenu", onContext);
    host.addEventListener("keydown", onKey);
    host.addEventListener("pointerdown", onDown);
    this._off = () => {
      host.removeEventListener("click", onClick);
      host.removeEventListener("contextmenu", onContext);
      host.removeEventListener("keydown", onKey);
      host.removeEventListener("pointerdown", onDown);
    };
  }
}

/* --------------------------------- menu ---------------------------------- */

/**
 * A small context menu at a viewport point, inside `root` (which must sit
 * outside anything that clips). Items: { icon, label, run, danger } or
 * { sep: true }. Returns a close function; Escape and an outside press close it.
 */
export function openMenu(root, x, y, items) {
  const menu = el("div", "trk-menu");
  menu.setAttribute("role", "menu");
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    off();
    menu.remove();
  };
  for (const it of items) {
    if (it.sep) { menu.append(el("div", "trk-menu-sep")); continue; }
    const b = el("button", `trk-menu-item${it.danger ? " is-danger" : ""}`);
    b.type = "button";
    b.setAttribute("role", "menuitem");
    b.append(icon(it.icon), el("span", null, it.label));
    b.addEventListener("click", (e) => { e.stopPropagation(); close(); it.run(); });
    menu.append(b);
  }
  menu.style.visibility = "hidden";
  root.append(menu);
  /* the dock is zoomed by the Interface Scale: x/y and the viewport are screen
     pixels, the menu's own lengths are its zoomed ones */
  const z = cssZoom(menu);
  const w = menu.offsetWidth * z, h = menu.offsetHeight * z;
  const vw = root.ownerDocument.defaultView;
  menu.style.left = `${Math.round(Math.max(6, Math.min(x, vw.innerWidth - w - 6)) / z)}px`;
  menu.style.top = `${Math.round(Math.max(6, Math.min(y, vw.innerHeight - h - 6)) / z)}px`;
  menu.style.visibility = "";
  menu.querySelector("button")?.focus({ preventScroll: true });

  const onDown = (e) => { if (!menu.contains(e.target)) close(); };
  const onKey = (e) => {
    if (e.key === "Escape") { e.preventDefault(); close(); return; }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const btns = [...menu.querySelectorAll("button")];
    const i = btns.indexOf(root.ownerDocument.activeElement);
    btns[(i + (e.key === "ArrowDown" ? 1 : btns.length - 1)) % btns.length]?.focus();
  };
  // Armed on the next turn, so the press that opened the menu cannot close it.
  const timer = setTimeout(() => {
    if (closed) return;
    vw.addEventListener("pointerdown", onDown, true);
    vw.addEventListener("contextmenu", onDown, true);
    vw.addEventListener("keydown", onKey, true);
  }, 0);
  const off = () => {
    clearTimeout(timer);
    vw.removeEventListener("pointerdown", onDown, true);
    vw.removeEventListener("contextmenu", onDown, true);
    vw.removeEventListener("keydown", onKey, true);
  };
  return close;
}

/* --------------------------------- shells --------------------------------- */

/** The dock's frame: head, rows host, empty state. Rows are TrackerList's. */
export function dockShellHTML({ canWrite = false, compact = false } = {}, L) {
  const t = (k) => esc(L(k));
  const btn = (action, glyph, title, extra = "") =>
    `<button type="button" class="trk-icon${extra}" data-action="${action}" title="${t(title)}" aria-label="${t(title)}">`
    + `<i class="fa-solid ${glyph}" aria-hidden="true"></i></button>`;
  return `<div class="glct-trk-root">`
    + `<section class="trk-dock${compact ? " is-compact" : ""}" data-dock aria-label="${t("GLCT.tracker.title")}">`
    + `<header class="trk-head" data-drag>`
    + `<span class="trk-head-mark" aria-hidden="true"></span>`
    + `<span class="trk-head-title">${t("GLCT.tracker.title")}</span>`
    + `<span class="trk-head-count" data-count></span>`
    + (canWrite
      ? `<span class="trk-head-hidden" data-hidden title="${t("GLCT.tracker.hiddenCount")}" hidden>`
        + `<i class="fa-solid fa-eye-slash" aria-hidden="true"></i><b></b></span>`
      : "")
    + btn("toggleCompact", compact ? "fa-up-right-and-down-left-from-center" : "fa-down-left-and-up-right-to-center",
      compact ? "GLCT.tracker.expand" : "GLCT.tracker.compact")
    + (canWrite ? btn("addTracker", "fa-plus", "GLCT.tracker.add", " trk-add") : "")
    + `</header>`
    + `<div class="trk-body" data-rows></div>`
    + (canWrite
      ? `<button type="button" class="trk-empty" data-empty data-action="addTracker">`
        + `<i class="fa-solid fa-plus" aria-hidden="true"></i><span>${t("GLCT.tracker.emptyHint")}</span></button>`
      : "")
    + `</section></div>`;
}

/** The PF2e sheet tab's panel. */
export function sheetShellHTML({ canWrite = false } = {}, L) {
  const t = (k) => esc(L(k));
  return `<div class="glct-trk-root">`
    + `<section class="trk-dock trk-sheet">`
    + `<header class="trk-head">`
    + `<span class="trk-head-mark" aria-hidden="true"></span>`
    + `<span class="trk-head-title">${t("GLCT.tracker.sheetTitle")}</span>`
    + `<span class="trk-head-count" data-count></span>`
    + (canWrite
      ? `<button type="button" class="trk-icon trk-add" data-add title="${t("GLCT.tracker.add")}" aria-label="${t("GLCT.tracker.add")}">`
        + `<i class="fa-solid fa-plus" aria-hidden="true"></i></button>`
      : "")
    + `</header>`
    + `<div class="trk-body" data-rows></div>`
    + `<div class="trk-empty is-static" data-empty><span>${t(canWrite ? "GLCT.tracker.sheetEmpty" : "GLCT.tracker.sheetEmptyRead")}</span></div>`
    + `</section></div>`;
}

/** Fill a shell's head from a list view (count, hidden count, empty state). */
export function paintShell(root, view) {
  const count = root.querySelector("[data-count]");
  if (count) count.textContent = view.count ? String(view.count) : "";
  const hidden = root.querySelector("[data-hidden]");
  if (hidden) {
    hidden.hidden = !view.hiddenCount;
    hidden.querySelector("b").textContent = String(view.hiddenCount);
  }
  const empty = root.querySelector("[data-empty]");
  if (empty) empty.hidden = !view.empty;
  root.querySelector("[data-dock]")?.classList.toggle("is-compact", !!view.compact);
}

/* ------------------------------- chat card ------------------------------- */

/**
 * The pool roll's chat card, as an HTML string (./view.js poolCardView).
 * Chat content is stored, so this markup outlives the code: the classes are
 * `glct-trk-card*` and never renamed.
 */
export function poolCardHTML(card, L) {
  const dice = card.faces
    .map((f) => `<span class="glct-trk-card-die${f.drop ? " is-drop" : ""}">${esc(f.v)}</span>`)
    .join("");
  const kind = card.resourceDie ? "die" : "pool";
  const typeLabel = L(`GLCT.tracker.types.${kind}`);
  const count = card.resourceDie
    ? `<b>${card.after ? "d" + esc(card.after) : "0"}</b>`
    : `<b${card.before > 9 ? ' class="glct-trk-card-wide"' : ""}>${esc(card.after)}</b><i>/${esc(card.before)}</i>`;
  const tally = card.resourceDie
    ? `<span class="glct-trk-card-${card.empty ? "out" : card.gone ? "gone" : "keep"}">${esc(card.empty
      ? L("GLCT.tracker.spent") : card.gone ? L("GLCT.tracker.stepped", { n: card.after }) : L("GLCT.tracker.held"))}</span>`
    : card.empty
    ? `<span class="glct-trk-card-out">${esc(L("GLCT.tracker.poolEmpty"))}</span>`
    : `<span class="glct-trk-card-keep">${esc(L("GLCT.tracker.kept", { n: card.kept }))}</span>`
      + `<span class="glct-trk-card-gone">${esc(L("GLCT.tracker.discarded", { n: card.gone }))}</span>`;
  return `<div class="glct-trk-skin glct-trk-card${card.empty ? " is-empty" : ""}">`
    + `<div class="glct-trk-card-head">`
    + `<span class="glct-trk-card-mark" aria-hidden="true"><i class="${TYPE_ICON[kind]}"></i></span>`
    + `<span class="glct-trk-card-name">${esc(card.name || typeLabel)}</span>`
    + `<span class="glct-trk-card-count">${count}</span>`
    + `</div>`
    + `<div class="glct-trk-card-meta">${esc(typeLabel)} · d${esc(card.size)} · ${esc(L(card.resourceDie ? "GLCT.tracker.stepLE" : "GLCT.tracker.dropLE", { n: card.discard }))}</div>`
    + `<div class="glct-trk-card-dice">${dice}</div>`
    + `<div class="glct-trk-card-tally">${tally}</div>`
    + `</div>`;
}
