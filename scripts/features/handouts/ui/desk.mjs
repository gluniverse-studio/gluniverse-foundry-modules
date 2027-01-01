/**
 * The Desk: a drawer from the foot of the screen with what the party found on it, and what only
 * you have. Pieces shrink until each has a place. What anybody moves on the party's side moves
 * for everybody.
 */

import { isStreamLogin, seesTruth } from "../../../core/gm-authority.mjs";
import { foldText } from "../../../core/util.mjs";
import { scaledMs } from "../../../core/theme.mjs";
import { HOOK_VIEW } from "../constants.mjs";
import { fitScale, freeSpot } from "../desk-math.mjs";
import { isKept, kindOf, tilt } from "../model.mjs";
import { act, nameOfUser, playerUsers, titleOf, view } from "../runtime.mjs";
import { btn, h, icon, inFight, measure, searchText, t, thing } from "./parts.mjs";
import { hold } from "./hand.mjs";

let desk = null;
export const isOpen = () => !!desk;
export function toggle() { if (desk) desk.close(); else open(); }
export function open(side = null) {
  if (isStreamLogin(game.user)) return;
  if (!desk) desk = new Desk();
  if (side) desk.side = side;
  desk.draw();
}
export function shut() { desk?.close(); }

/** How many pieces a player has not read: for the button at the edge. */
export function newCount() {
  if (game.user.isGM) return 0;
  const ids = new Set();
  for (const d of [...Object.values(view.party), ...Object.values(view.own.handouts)]) if (view.isNew(d) && !view.own.desk[d.id]?.aside) ids.add(d.id);
  return ids.size;
}

class Desk {
  constructor() {
    this.side = "party";
    this.find = "";
    this.aside = false;
    this.nodes = new Map();
    this.gm = seesTruth();
    this.root = h("section.glho-desk", { id: "glho-desk", "aria-label": t("GLHO.desk.title") });
    this.bar = h("header.glho-desk-bar");
    this.table = h("div.glho-table", { role: "list" });
    this.root.append(this.bar, this.table);
    this.scrim = h("div.glho-desk-scrim", { on: { click: () => this.close() } });
    document.body.append(this.scrim, this.root);
    this.hook = Hooks.on(HOOK_VIEW, () => this.draw());
    this.fight = Hooks.on("updateCombat", () => this.draw());
    this.size = new ResizeObserver(() => this.lay());
    this.size.observe(this.table);
    this.keys = (e) => this.key(e);
    window.addEventListener("keydown", this.keys, true);
    requestAnimationFrame(() => { this.root.classList.add("is-up"); this.scrim.classList.add("is-up"); });
  }

  close() {
    if (desk === this) desk = null;
    Hooks.off(HOOK_VIEW, this.hook); Hooks.off("updateCombat", this.fight);
    window.removeEventListener("keydown", this.keys, true);
    this.size.disconnect();
    this.root.classList.remove("is-up"); this.scrim.classList.remove("is-up");
    this.root.removeAttribute("id");
    setTimeout(() => { this.root.remove(); this.scrim.remove(); }, scaledMs(340));
  }

  key(e) {
    // What is held up in a fight, or a question, answers its own keys.
    if (e.target?.closest?.("#glho-hand, dialog")) return;
    if (document.querySelector("#glho-hand:not(.is-fight), .glho-write") || e.ctrlKey || e.metaKey) return;
    const typing = e.target?.closest?.("input, textarea, [contenteditable]:not([contenteditable='false'])");
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (this.find) { this.find = ""; this.draw(); } else this.close(); return; }
    if (e.key === "/" && !typing) { e.preventDefault(); e.stopPropagation(); this.bar.querySelector("input")?.focus(); return; }
    const piece = e.target?.closest?.(".glho-piece");
    if (!piece || !this.table.contains(piece)) return;
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d) return;
    e.preventDefault(); e.stopPropagation();
    if (e.shiftKey) { if (this.movable) this.move(piece.dataset.id, +piece.dataset.x + d[0] * 0.03, +piece.dataset.y + d[1] * 0.05); return; }
    const all = [...this.table.querySelectorAll(".glho-piece")];
    const at = { x: +piece.dataset.x, y: +piece.dataset.y };
    const to = all.filter((n) => n !== piece).map((n) => ({ n, dx: +n.dataset.x - at.x, dy: +n.dataset.y - at.y }))
      .filter((o) => (d[0] ? o.dx * d[0] > 0.01 : o.dy * d[1] > 0.01)).sort((a, b) => (Math.abs(a.dx) + Math.abs(a.dy) * (d[0] ? 2 : 1)) - (Math.abs(b.dx) + Math.abs(b.dy) * (d[0] ? 2 : 1)))[0];
    to?.n.focus();
  }

  get movable() { return this.side !== "private" && !this.strip && view.gmHere; }

  /** [{ id, h, spot, who }] on the side that is up. */
  pieces() {
    if (this.side === "party") return Object.values(view.party).map((d) => ({ id: d.id, h: d, spot: view.layout[d.id] ?? { at: d.at } }));
    if (this.side === "own") return Object.entries(view.own.desk).filter(([id, p]) => view.own.handouts[id] && !!p.aside === this.aside).map(([id, p]) => ({ id, h: view.own.handouts[id], spot: p }));
    return Object.entries(view.state?.own ?? {}).flatMap(([who, d]) => Object.entries(d).filter(([id]) => !this.kept(id)).map(([id, p]) => ({ id, h: view.state.handouts[id], spot: { at: p.at }, who })));
  }
  kept(id) { return isKept(view.state, view.state.handouts[id]); }

  draw() {
    this.strip = inFight();
    this.root.classList.toggle("is-fight", this.strip);
    this.drawBar();
    const list = this.pieces().sort((a, b) => (b.spot.at ?? 0) - (a.spot.at ?? 0) || a.id.localeCompare(b.id));
    this.list = list;
    const q = foldText(this.find).trim();
    const keep = new Set();
    for (const p of list) {
      const key = `${p.who ?? ""}${p.id}`;
      keep.add(key);
      let n = this.nodes.get(key);
      const stamp = `${p.h.ver}.${JSON.stringify(p.h.pages[0].front).length}.${titleOf(p.h)}`;
      if (!n || n.dataset.stamp !== stamp) {
        const fresh = this.piece(p);
        fresh.dataset.stamp = stamp;
        if (n) n.replaceWith(fresh); else this.table.append(fresh);
        this.nodes.set(key, n = fresh);
      }
      n.classList.toggle("is-new", view.isNew(p.h));
      n.classList.toggle("is-dim", !!q && !searchText(p.h, titleOf(p.h)).includes(q));
    }
    for (const [key, n] of this.nodes) if (!keep.has(key)) { n.remove(); this.nodes.delete(key); }
    // Taken back while it was being dragged.
    if (this.drag && !this.drag.isConnected) this.drag = null;
    this.table.querySelector(".glho-none")?.remove();
    const notes = [];
    if (!list.length) notes.push(t({ party: "GLHO.desk.emptyParty", own: "GLHO.desk.emptyOwn", private: "GLHO.desk.emptyPrivate" }[this.side]));
    if (this.side === "private") for (const [who, d] of Object.entries(view.state?.own ?? {})) { const n = Object.keys(d).filter((id) => this.kept(id)).length; if (n) notes.push(t("GLHO.desk.pagesKept", { who: nameOfUser(who), n })); }
    if (q && list.length && ![...this.nodes.values()].some((n) => !n.classList.contains("is-dim"))) notes.push(t("GLHO.desk.noMatch"));
    if (notes.length) this.table.append(h("p.glho-none", { text: notes.join("\n") }));
    this.lay();
  }

  drawBar() {
    const sides = this.gm ? ["party", "private"] : ["party", "own"];
    const held = this.gm ? Object.values(view.state?.own ?? {}).reduce((n, d) => n + Object.keys(d).length, 0) : Object.values(view.own.desk).filter((p) => !p.aside).length;
    const counts = { party: Object.keys(view.party).length, own: held, private: held };
    const away = Object.values(view.own.desk).filter((p) => p.aside).length;
    const focus = this.bar.contains(document.activeElement) && document.activeElement.tagName === "INPUT";
    const input = focus ? document.activeElement : h("input.glho-field", { type: "search", placeholder: `${t("GLHO.desk.find")}  /`, "aria-label": t("GLHO.desk.find"), on: { input: (e) => { this.find = e.target.value; this.draw(); } } });
    if (!focus) input.value = this.find;
    const tidy = h("select.glho-field", { "aria-label": t("GLHO.desk.tidy"), disabled: !this.movable, on: { change: (e) => { this.tidy(e.target.value); e.target.value = ""; } } },
      h("option", { value: "", text: t("GLHO.desk.tidy") }), ["byTime", "byKind", "byName"].map((k) => h("option", { value: k, text: t(`GLHO.desk.${k}`) })));
    const parts = [
      h("div.glho-tabs", { role: "tablist" }, sides.map((s) => h("button.glho-tabb", { role: "tab", "aria-selected": String(this.side === s), on: { click: () => { this.side = s; this.aside = false; this.undo = null; this.reset(); } } }, h("span", { text: t(`GLHO.desk.${s}`) }), h("b.glho-num", { text: String(counts[s]) })))),
      !view.gmHere && !this.gm ? h("p.glho-away", { text: t("GLHO.desk.away") }) : h("span.glho-grow"),
      this.side === "own" && (away || this.aside) ? btn(this.aside ? t("GLHO.desk.asideOff") : t("GLHO.desk.aside", { n: away }), () => { this.aside = !this.aside; this.reset(); }, { kind: "quiet" }) : null,
      input,
      this.side !== "private" && !this.strip ? tidy : null,
      this.undo ? btn(t("GLHO.desk.undo"), () => { const u = this.undo; this.undo = null; act(u); }, { ico: "rotate-left" }) : null,
      this.gm ? null : btn(t("GLHO.desk.write"), () => import("./write.mjs").then((m) => m.write()), { ico: "pen-nib", disabled: !view.gmHere }),
      btn(t("GLHO.desk.close"), () => this.close(), { kind: "main" }),
    ].filter(Boolean);
    if (focus) { for (const n of [...this.bar.children]) if (n !== input) n.remove(); const i = parts.indexOf(input); input.before(...parts.slice(0, i)); input.after(...parts.slice(i + 1)); } else this.bar.replaceChildren(...parts);
  }
  reset() { for (const n of this.nodes.values()) n.remove(); this.nodes.clear(); this.draw(); }

  piece(p) {
    const size = measure(p.h);
    const el = h("button.glho-piece", { role: "listitem", data: { id: p.id } },
      h("span.glho-lies", {}, thing(p.h.pages[0].front, size.w)),
      h("span.glho-piece-name", { text: titleOf(p.h) }), h("span.glho-piece-new", { text: t("GLHO.desk.new") }),
      p.who ? h("span.glho-piece-who", { text: nameOfUser(p.who) }) : null);
    el.style.setProperty("--pw", size.w); el.style.setProperty("--ph", size.h);
    el.style.setProperty("--r", `${p.spot.r ?? tilt(p.id)}deg`);
    const up = () => hold(view.find(p.id) ?? p.h, this.gm ? "look" : this.side, { onPut: () => el.isConnected && el.focus({ preventScroll: true }) });
    let dragged = false;
    el.addEventListener("click", () => { if (!dragged) up(); dragged = false; });
    el.addEventListener("pointerenter", () => { clearTimeout(this.point); this.point = setTimeout(() => this.s < 0.4 && !this.drag && el.classList.add("is-near"), 150); });
    el.addEventListener("pointerleave", () => { clearTimeout(this.point); el.classList.remove("is-near"); });
    el.addEventListener("contextmenu", (e) => { if (this.side !== "own") return; e.preventDefault(); act({ t: "aside", id: p.id, on: !this.aside }); });
    if (this.side === "own") el.title = t(this.aside ? "GLHO.desk.asideBack" : "GLHO.desk.asideOn");
    if (el.title) { el.title = ""; el.append(h("span.glho-piece-x", { role: "button", title: t(this.aside ? "GLHO.desk.asideBack" : "GLHO.desk.asideOn"), on: { click: (e) => { e.stopPropagation(); act({ t: "aside", id: p.id, on: !this.aside }); } } }, icon(this.aside ? "arrow-rotate-left" : "xmark"))); }
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || !this.movable || e.target.closest(".glho-piece-x")) return;
      const r = this.table.getBoundingClientRect(), b = el.getBoundingClientRect();
      const ox = e.clientX - (b.left + b.width / 2), x0 = e.clientX, y0 = e.clientY;
      const cx = +el.dataset.x * r.width, cy = +el.dataset.y * r.height;
      const move = (m) => {
        if (!this.drag && Math.hypot(m.clientX - x0, m.clientY - y0) < 6) return;
        if (!this.drag) { this.drag = el; dragged = true; el.classList.remove("is-near"); el.classList.add("is-dragged"); el.style.zIndex = 99999; el.setPointerCapture(e.pointerId); }
        el.style.left = `${cx + m.clientX - x0}px`; el.style.top = `${cy + m.clientY - y0}px`;
      };
      const end = (m) => {
        el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", end); el.removeEventListener("pointercancel", end);
        if (this.drag !== el) return;
        this.drag = null;
        el.classList.remove("is-dragged");
        this.move(p.id, (cx + m.clientX - x0) / r.width, (cy + m.clientY - y0) / r.height);
      };
      void ox;
      el.addEventListener("pointermove", move); el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
    });
    return el;
  }

  /** Where each piece lies: where somebody put it, or the next free place. */
  lay() {
    if (!this.list || this.drag) return;
    const W = this.table.clientWidth, H = this.table.clientHeight;
    if (!W || !H) return;
    const sizes = this.list.map((p) => measure(p.h));
    const pad = 26;
    let s, spots;
    if (this.strip) {
      s = Math.min(0.5, (H - 62) / Math.max(1, ...sizes.map((z) => z.h)));
      let x = pad;
      spots = sizes.map((z) => { const w = Math.max(74, z.w * s); const at = { x: (x + w / 2) / W, y: 0.44 }; x += w + 20; return at; });
    } else {
      const got = fitScale(sizes, W - pad * 2, H - pad * 2);
      s = got.s;
      spots = got.spots.map((p) => ({ x: (p.x * (W - pad * 2) + pad) / W, y: (p.y * (H - pad * 2) + pad) / H }));
    }
    this.s = s;
    this.table.style.setProperty("--s", s);
    this.table.style.setProperty("--near", Math.max(1, Math.min(0.56 / s, (innerHeight * 0.5) / (560 * s))));
    const taken = [];
    const box = (i) => ({ w: sizes[i].w * s * 0.8, h: sizes[i].h * s * 0.8 });
    const at = new Array(this.list.length);
    if (!this.strip) this.list.forEach((p, i) => { if (p.spot.set) { at[i] = { x: p.spot.x, y: p.spot.y }; taken.push({ ...at[i], ...box(i) }); } });
    const none = !taken.length;
    this.list.forEach((p, i) => {
      at[i] ??= none ? spots[i] : freeSpot(taken, spots, box(i), W, H);
      if (!p.spot.set && !none) taken.push({ ...at[i], ...box(i) });
      const n = this.nodes.get(`${p.who ?? ""}${p.id}`);
      n.dataset.x = at[i].x; n.dataset.y = at[i].y;
      n.style.left = `${at[i].x * W}px`; n.style.top = `${at[i].y * H}px`;
      n.style.zIndex = (p.spot.z ?? 0) + 1;
    });
    this.at = at;
  }

  move(id, x, y) {
    x = Math.min(0.98, Math.max(0.02, x)); y = Math.min(0.96, Math.max(0.04, y));
    const loose = this.list.some((p) => !p.spot.set);
    const i = this.list.findIndex((p) => p.id === id);
    if (i < 0) return;
    const el = this.nodes.get(id);
    const W = this.table.clientWidth, H = this.table.clientHeight;
    el.style.left = `${x * W}px`; el.style.top = `${y * H}px`; el.dataset.x = x; el.dataset.y = y;
    // The first time somebody moves one, the others stay where everybody sees them now.
    if (loose) {
      const top = Math.max(0, ...this.list.map((p) => p.spot.z ?? 0)) + 1;
      act({ t: "tidy", desk: this.side, spots: this.list.map((p, k) => ({ id: p.id, ...(k === i ? { x, y, z: top } : { ...this.at[k], z: p.spot.z ?? 0 }), r: p.spot.r ?? tilt(p.id) })) });
    } else act({ t: "move", desk: this.side, id, x, y });
  }

  async tidy(by) {
    if (!by) return;
    const was = this.list.map((p, k) => ({ id: p.id, ...this.at[k], z: p.spot.z ?? 0, r: p.spot.r ?? 0 }));
    const sorted = [...this.list].sort(by === "byName" ? (a, b) => titleOf(a.h).localeCompare(titleOf(b.h)) : by === "byKind" ? (a, b) => kindOf(a.h).localeCompare(kindOf(b.h)) || (b.spot.at ?? 0) - (a.spot.at ?? 0) : (a, b) => (b.spot.at ?? 0) - (a.spot.at ?? 0));
    const W = this.table.clientWidth, H = this.table.clientHeight, pad = 26;
    const { spots } = fitScale(sorted.map((p) => measure(p.h)), W - pad * 2, H - pad * 2);
    const r = await act({ t: "tidy", desk: this.side, spots: sorted.map((p, k) => ({ id: p.id, x: (spots[k].x * (W - pad * 2) + pad) / W, y: (spots[k].y * (H - pad * 2) + pad) / H, z: k, r: 0 })) });
    if (!r.error) { for (const n of this.nodes.values()) n.style.setProperty("--r", "0deg"); this.undo = { t: "tidy", desk: this.side, spots: was }; this.draw(); }
  }
}
export { playerUsers };
