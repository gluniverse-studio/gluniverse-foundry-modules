/**
 * Handouts: typing on the paper itself.
 *
 * The side is drawn as it will be read. Press a place and type; while you do, its words show
 * with their marks (`*slanted*`, `||blacked out||`), and get smaller as they run out of room.
 */

import { slotsOf, templateOf } from "../templates.mjs";
import { fit, rewrite, scaled, settle, sideEl } from "../thing.mjs";
import { pictures } from "../vault.mjs";
import { words } from "./parts.mjs";

const typedIn = (n) => n.innerText.replace(/\u00a0/g, " ").replace(/\r/g, "").replace(/\n$/, "");

export class Paper {
  /** `onType(slot)` after each change to `side.f`; `onPicture(slot)` when a picture's place is pressed; `onOver(slots)` with what doesn't fit. */
  constructor(host, { onType = null, onPicture = null, onOver = null, zoom = 1 } = {}) {
    Object.assign(this, { host, onType, onPicture, onOver, zoom });
  }

  draw(side, { focus = null } = {}) {
    this.side = side;
    const el = sideEl(side, { ...words, edit: true, sample: null, pictures });
    this.el = el;
    el.classList.add("is-typed");
    const box = scaled(el, this.room().width, "is-live");
    this.host.replaceChildren(box);
    for (const n of el.querySelectorAll(".glho-s")) this.wire(n);
    for (const n of el.querySelectorAll(".glho-p")) {
      n.tabIndex = 0; n.setAttribute("role", "button");
      n.addEventListener("click", () => this.onPicture?.(n.dataset.pic));
      n.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); this.onPicture?.(n.dataset.pic); } });
    }
    settle(el).then((over) => this.onOver?.(over));
    if (focus) this.focus(focus);
  }

  /** The window was made larger or smaller: the same paper, and the caret stays. */
  resize() {
    const box = this.host.firstElementChild;
    if (!box) return;
    const { w, h: hh, width } = this.room();
    if (Math.abs(width - box.offsetWidth) < 2) return;
    box.style.width = `${width}px`; box.style.height = `${(width / w) * hh}px`;
    this.el.style.transform = `scale(${width / w})`;
  }
  room() {
    const W = this.host.clientWidth - 24, H = this.host.clientHeight - 24;
    const w = parseFloat(this.el.style.width), h_ = parseFloat(this.el.style.height);
    return { w, h: h_, width: Math.max(120, w * Math.min(1.35, W / w, H / h_)) };
  }

  value(slot) { return this.side.f[slot] ?? words.def(this.side.t, slot); }

  wire(n) {
    const slot = n.dataset.slot;
    n.contentEditable = "plaintext-only";
    if (n.contentEditable !== "plaintext-only") n.contentEditable = "true";
    n.spellcheck = false;
    n.setAttribute("role", "textbox");
    n.setAttribute("aria-label", words.hint(this.side.t, slot) || slot);
    n.addEventListener("focus", () => {
      n.classList.remove("is-blank");
      n.textContent = this.value(slot);
      const r = document.createRange(); r.selectNodeContents(n); r.collapse(false);
      // After a press the browser puts the caret where it was pressed; a key press comes in at the end.
      if (!this.pressed) { const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
    });
    n.addEventListener("pointerdown", () => { this.pressed = true; setTimeout(() => { this.pressed = false; }, 0); });
    n.addEventListener("input", () => {
      this.side.f[slot] = typedIn(n);
      this.onType?.(slot);
      cancelAnimationFrame(this.raf);
      this.raf = requestAnimationFrame(() => this.onOver?.(fit(this.el)));
    });
    n.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.stopPropagation(); n.blur(); }
      if (e.key === "Enter" && n.dataset.kind === "line") { e.preventDefault(); this.next(n); }
    });
    n.addEventListener("blur", () => { rewrite(n, this.value(slot)); this.onOver?.(fit(this.el)); });
  }

  next(n) { const all = [...this.el.querySelectorAll(".glho-s")]; const to = all[all.indexOf(n) + 1]; if (to) to.focus(); else n.blur(); }
  focus(slot = null) {
    const t_ = templateOf(this.side.t);
    const first = slot ?? ["body", "title", "head", "name", "cap"].find((k) => slotsOf(t_, this.side.v).includes(k) && t_.slots[k].kind !== "pic");
    this.el.querySelector(`.glho-s[data-slot="${first}"]`)?.focus({ preventScroll: true });
  }
}
