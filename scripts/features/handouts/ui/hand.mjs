/**
 * Handouts: one in your hand. Turn it over, page through it, read it, put it down.
 *
 * One at a time: what is shown while you read another comes up in its place, and two shown at
 * once come one after the other. In a fight nothing comes up by itself: a small card asks.
 */

import { SUITE_ID } from "../../../core/const.mjs";
import { isStreamLogin } from "../../../core/gm-authority.mjs";
import { motionScale, scaledMs } from "../../../core/theme.mjs";
import { SETTINGS, TIMES } from "../constants.mjs";
import { plainOf } from "../model.mjs";
import { cssZoom, escapeHTML } from "../../../core/util.mjs";
import { act, nameList, nameOfUser, playerUsers, titleOf, view } from "../runtime.mjs";
import { btn, h, icon, inFight, measure, t, thing, words } from "./parts.mjs";

let now = null;
const queue = [];

export const held = () => now?.handout?.id ?? null;

/**
 * Hold a Handout up. `how`: "found" (just picked up), "own", "party", "shown", "slipped", "look"
 * (a GM's, or a page a player shows the GM), "stream".
 */
export function hold(handout, how, o = {}) {
  if (now && how === "shown" && now.how === "shown" && now.handout.id !== handout.id) { queue.push([handout, how, o]); now.more(); return; }
  if (now) close({ keepQueue: true });
  now = new Hand(handout, how, o);
}

/** Put down whatever is held (not an answer to where it goes: that is a button). */
export function close({ keepQueue = false, id = null } = {}) {
  if (!now || (id && now.handout.id !== id)) return;
  const was = now;
  now = null;
  was.leave();
  if (!keepQueue && queue.length) { const next = queue.shift(); hold(...next); }
}

/** It changed, was taken back, or moved while it was held. */
export function refresh() {
  if (!now || ["look", "stream", "shown", "slipped"].includes(now.how) && !view.find(now.handout.id)) return;
  const h_ = view.find(now.handout.id);
  if (h_ && h_.ver !== now.handout.ver) { now.handout = h_; now.page = Math.min(now.page, h_.pages.length - 1); now.draw(); }
}
export function gone(id) {
  for (let i = queue.length - 1; i >= 0; i--) if (queue[i][0].id === id) queue.splice(i, 1);
  if (now?.handout.id !== id) return;
  now.say(t("GLHO.hand.gone"));
  const was = now;
  setTimeout(() => { if (now === was) close(); }, 2000);
}
export function away(id) { for (let i = queue.length - 1; i >= 0; i--) if (queue[i][0].id === id) queue.splice(i, 1); if (now?.how === "shown" || now?.how === "stream") close({ id }); }

class Hand {
  constructor(handout, how, { onPut = null, by = null } = {}) {
    Object.assign(this, { handout, how, onPut, by, page: 0, back: false, size: 0, angle: 0, readAt: 0 });
    this.stream = isStreamLogin(game.user);
    this.fight = inFight();
    this.plain = !this.stream && !!game.settings.get(SUITE_ID, SETTINGS.plain);
    this.root = h("section.glho-hand", { id: "glho-hand", role: "dialog", "aria-modal": this.fight ? null : "true", tabindex: "-1", data: { how } });
    if (this.fight) this.root.classList.add("is-fight");
    if (this.stream) this.root.classList.add("is-stream");
    this.stage = h("div.glho-hand-stage");
    this.info = h("aside.glho-hand-info");
    this.root.append(h("div.glho-hand-scrim", { on: { click: () => this.size || this.default() } }), this.stage, this.info);
    document.body.append(this.root);
    this.focusWas = document.activeElement;
    this.keys = (e) => this.key(e);
    this.fitNow = () => this.lay();
    window.addEventListener("keydown", this.keys, true);
    window.addEventListener("resize", this.fitNow);
    this.draw();
    // In a fight the keyboard stays with the fight.
    if (!this.stream && !this.fight) this.root.focus({ preventScroll: true });
    if (this.stream) this.timer = setTimeout(() => now === this && close(), this.fight ? TIMES.streamCard : TIMES.streamShow);
    requestAnimationFrame(() => this.root.classList.add("is-up"));
  }

  leave() {
    clearTimeout(this.timer); clearTimeout(this.reading);
    window.removeEventListener("keydown", this.keys, true);
    window.removeEventListener("resize", this.fitNow);
    this.root.classList.remove("is-up");
    this.root.classList.add("is-away");
    const node = this.root;
    node.removeAttribute("id");
    setTimeout(() => node.remove(), scaledMs(260));
    if (!this.fight && this.focusWas?.isConnected) this.focusWas.focus?.({ preventScroll: true });
  }

  /* ── what it looks like ── */

  draw() {
    const p = this.handout.pages[this.page];
    const size = measure(this.handout, this.page);
    const flip = h("div.glho-flip", {}, h("div.glho-face.is-front", {}, thing(p.front, size.w)),
      h("div.glho-face.is-behind", {}, p.back ? thing(p.back, size.w * Math.min(1, size.h / measure({ pages: [{ front: p.back }] }).h)) : thing(p.front, size.w, { back: true })));
    flip.style.width = `${size.w}px`; flip.style.height = `${size.h}px`;
    this.flip = flip;
    this.thing = h("div.glho-held", {}, flip);
    this.stage.replaceChildren(this.thing);
    if (this.handout.pages.length > 1) this.stage.append(this.pager());
    this.angle = this.back ? 180 : 0;
    this.turnTo(this.angle, false);
    if (!this.stream) this.handle();
    this.drawInfo();
    this.lay();
    this.reads();
  }

  pager() {
    const n = this.handout.pages.length;
    return h("div.glho-pager", {}, btn("", () => this.goPage(-1), { ico: "chevron-left", title: t("GLHO.hand.prev"), disabled: this.page === 0 }),
      h("span.glho-num", { text: t("GLHO.hand.page", { n: this.page + 1, of: n }) }),
      btn("", () => this.goPage(1), { ico: "chevron-right", title: t("GLHO.hand.next"), disabled: this.page === n - 1 }));
  }

  lay() {
    const s = measure(this.handout, this.page);
    const W = innerWidth, H = innerHeight;
    const side = this.fight ? 24 : this.stream ? 60 : 320 * cssZoom(this.info) + 20;
    const room = this.fight ? Math.min(360, W * 0.4) : W - side - 60;
    const fit = Math.min(1.5, (H * (this.fight ? 0.56 : 0.84)) / s.h, room / s.w);
    const k = this.size === 0 ? fit : Math.max(fit * 1.15, (H * 0.96) / s.h) * (this.size === 2 ? 2 : 1);
    this.k = k;
    this.thing.style.setProperty("--k", k);
    this.thing.style.width = `${s.w * k}px`; this.thing.style.height = `${s.h * k}px`;
    this.root.classList.toggle("is-large", this.size > 0);
  }

  drawInfo() {
    const d = this.handout;
    if (this.stream) { this.info.replaceChildren(h("h2.glho-hand-name", { text: titleOf(d) })); return; }
    const withWhom = view.own.with?.[d.id];
    const over = { found: "found", party: "party", shown: "party" }[this.how];
    const line = over ? t(`GLHO.hand.${over}`) : this.how === "look" ? (this.by ? t("GLHO.hand.by", { who: nameOfUser(this.by) }) : "")
      : withWhom?.length ? t("GLHO.hand.with", { who: nameList(withWhom) }) : t("GLHO.hand.only");
    const from = d.from || (d.by ? t("GLHO.hand.by", { who: nameOfUser(d.by) }) : "");
    const go = [];
    const put = (label, fn) => { this.main = fn; go.push(btn(label, fn, { kind: "main" })); };
    if (this.how === "found") {
      put(t("GLHO.hand.toDesk"), () => this.answer("party"));
      go.push(btn(t("GLHO.hand.keep"), () => this.answer("own")), btn(t("GLHO.hand.back"), () => this.answer("back")));
    } else put(this.how === "shown" ? t("GLHO.card.desk") : t("GLHO.hand.put"), () => this.down());

    const turn = h("div.glho-acts", {},
      btn(t("GLHO.hand.turn"), () => this.turnOver(), { ico: "rotate" }),
      btn(this.size < 2 ? t("GLHO.hand.larger") : t("GLHO.hand.smaller"), () => this.larger(), { ico: this.size < 2 ? "magnifying-glass-plus" : "magnifying-glass-minus" }));
    const pass = h("div.glho-acts", {});
    if (this.how === "own" || this.how === "slipped") {
      pass.append(btn(t("GLHO.hand.show"), () => this.pass("show"), { ico: "users" }));
      pass.append(btn(t("GLHO.hand.toParty"), () => this.pass("party"), { ico: "table" }));
      const others = playerUsers().filter((u) => u.id !== game.user.id);
      if (others.length) {
        const sel = h("select.glho-field", { "aria-label": t("GLHO.hand.give"), on: { change: (e) => e.target.value && this.pass(e.target.value) } },
          h("option", { value: "", text: `${t("GLHO.hand.give")}…` }), others.map((u) => h("option", { value: u.id, text: nameOfUser(u.id) })));
        pass.append(sel);
      }
      if (d.by === game.user.id) {
        pass.append(btn(t("GLHO.hand.toGM"), () => this.pass("gm"), { ico: "crown" }));
        if (!withWhom?.length) pass.append(d.edited ? "" : btn(t("GLHO.write.change"), () => { close(); import("./write.mjs").then((m) => m.write(d)); }, { ico: "pen-nib" }), btn(t("GLHO.write.remove"), () => this.tear(), { ico: "trash", kind: "quiet" }));
      }
    } else if (this.how === "party" && !game.user.isGM) {
      pass.append(btn(t("GLHO.hand.show"), () => this.pass("show"), { ico: "users" }), btn(t("GLHO.hand.mine"), () => this.pass("mine"), { ico: "hand" }));
    }
    const text = this.plain ? h("div.glho-plain", { tabindex: "0", text: plainOf(d, words.def) || t("GLHO.hand.nothing") }) : null;
    this.info.replaceChildren(...[
      line ? h("p.glho-hand-for", { text: line }) : null,
      h("h2.glho-hand-name", { text: titleOf(d) }),
      from ? h("p.glho-hand-from", { text: from }) : null,
      this.note = h("p.glho-hand-note", { role: "status" }),
      h("div.glho-go", {}, go), turn, pass.childElementCount ? pass : null,
      btn(t(this.plain ? "GLHO.hand.plainOff" : "GLHO.hand.plain"), () => this.togglePlain(), { kind: "quiet", ico: "align-left", pressed: this.plain }), text,
    ].filter(Boolean));
    this.more();
  }

  more() { if (queue.length && this.note && !this.stream) this.say(t("GLHO.hand.more", { n: queue.length })); }
  say(text) { if (this.note) this.note.textContent = text; }

  /* ── turning and moving it ── */

  turnTo(angle, moving = true) {
    this.angle = angle;
    this.flip.classList.toggle("is-still", !moving);
    this.flip.style.setProperty("--turn", `${angle}deg`);
  }
  turnOver(dir = 1) {
    this.back = !this.back;
    this.turnTo(Math.round(this.angle / 180) * 180 + 180 * dir);
    this.reads();
  }
  goPage(d) {
    const n = Math.min(this.handout.pages.length - 1, Math.max(0, this.page + d));
    if (n === this.page) return;
    this.page = n; this.back = false;
    this.draw();
  }
  larger() { this.size = (this.size + 1) % 3; this.lay(); this.drawInfo(); this.stage.scrollTo({ left: (this.stage.scrollWidth - this.stage.clientWidth) / 2, top: 0 }); }

  handle() {
    const el = this.thing;
    const still = motionScale(this.root) === 0;
    let raf = 0;
    el.addEventListener("pointermove", (e) => {
      if (this.size || still || this.dragging || raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const r = el.getBoundingClientRect();
        el.style.setProperty("--tilt-y", `${((e.clientX - r.left) / r.width - 0.5) * 9}deg`);
        el.style.setProperty("--tilt-x", `${(0.5 - (e.clientY - r.top) / r.height) * 7}deg`);
      });
    });
    el.addEventListener("pointerleave", () => { el.style.removeProperty("--tilt-x"); el.style.removeProperty("--tilt-y"); });
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const x0 = e.clientX, y0 = e.clientY, a0 = this.angle, sx = this.stage.scrollLeft, sy = this.stage.scrollTop;
      const w = el.getBoundingClientRect().width || 1;
      this.dragging = true;
      el.setPointerCapture(e.pointerId);
      const move = (m) => {
        if (this.size) { this.stage.scrollLeft = sx - (m.clientX - x0); this.stage.scrollTop = sy - (m.clientY - y0); return; }
        this.turnTo(a0 + Math.max(-180, Math.min(180, ((m.clientX - x0) / w) * 180)), false);
      };
      const up = () => {
        el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up);
        this.dragging = false;
        if (this.size) return;
        const to = Math.round(this.angle / 180) * 180;
        this.back = Math.abs(to / 180) % 2 === 1;
        this.turnTo(to);
        this.reads();
      };
      el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
    });
  }

  key(e) {
    if (e.target?.closest?.("dialog")) return;
    if (this.stream || (this.fight && !this.root.contains(e.target))) return;
    const field = e.target?.closest?.("input, select, textarea, [contenteditable]:not([contenteditable='false'])");
    if (field && field.tagName !== "SELECT" && e.key !== "Escape") return;
    const press = e.target?.closest?.("button, select") && this.root.contains(e.target);
    const fn = { Escape: () => this.default(), ArrowLeft: () => this.turnOver(-1), ArrowRight: () => this.turnOver(1), PageUp: () => this.goPage(-1), PageDown: () => this.goPage(1), Enter: () => this.main?.() }[e.key];
    if (!fn || (press && (e.key === "Enter" || e.target.tagName === "SELECT"))) { if (!press && e.key !== "Tab" && !e.ctrlKey && !e.metaKey) e.stopPropagation(); return; }
    e.preventDefault(); e.stopPropagation();
    fn();
  }

  /* ── what happens to it ── */

  default() { if (this.how === "found") this.answer("party"); else this.down(); }
  down() { const fn = this.onPut; close(); fn?.(); }
  async answer(where) {
    const r = await act({ t: "put", where });
    if (!r.error && now === this) close();
    // Without a GM it can't go anywhere. It is asked again when one is back.
    else if (["gone", "noGM"].includes(r.error) && now === this) close();
  }
  async pass(to) {
    const r = await act({ t: "pass", id: this.handout.id, to });
    if (!r.error && now === this && to !== "gm") close();
  }
  /** Throw away a page of your own. */
  async tear() {
    const ok = await foundry.applications.api.DialogV2.confirm({ modal: true, window: { title: t("GLHO.write.remove") }, content: `<p>${escapeHTML(t("GLHO.write.removeAsk"))}</p>` });
    if (!ok) return;
    const r = await act({ t: "unwrite", id: this.handout.id });
    if (!r.error && now === this) close();
  }
  togglePlain() {
    this.plain = !this.plain;
    game.settings.set(SUITE_ID, SETTINGS.plain, this.plain);
    this.drawInfo();
  }

  /** Held up in front for two seconds is read. */
  reads() {
    clearTimeout(this.reading);
    if (this.stream || game.user.isGM || this.how === "look") return;
    const { page, back } = this;
    this.reading = setTimeout(() => {
      if (now !== this || !view.gmHere) return;
      const key = `${this.handout.ver}.${page}.${back}`;
      if ((this.seen ??= new Set()).has(key)) return;
      this.seen.add(key);
      act({ t: "read", id: this.handout.id, page, back }, { quiet: true });
    }, TIMES.read);
  }
}

/* ── the small card ────────────────────────────────────────────────────── */

function tray() {
  const box = document.getElementById("glho-cards") ?? document.body.appendChild(h("div.glho-cards", { id: "glho-cards", role: "status" }));
  // Beside the sidebar, open or closed.
  const bar = document.getElementById("sidebar")?.getBoundingClientRect();
  box.style.right = `${((bar?.width ? innerWidth - bar.left : 0) + 16) / cssZoom(box)}px`;
  return box;
}

/**
 * A card that asks, and doesn't cover the map. `acts` is [{ label, fn, main }]. Goes when one is
 * pressed, or after `ms`.
 */
export function card({ key, over, title, handout = null, acts = [], ms = 0 }) {
  const box = tray();
  box.querySelector(`[data-key="${CSS.escape(key)}"]`)?.remove();
  const el = h("div.glho-card", { data: { key } });
  const bye = () => { clearTimeout(timer); el.classList.add("is-away"); setTimeout(() => el.remove(), scaledMs(200)); };
  el.append(handout ? h("div.glho-card-pic", {}, thing(handout.pages[0].front, Math.min(64, (64 * measure(handout).w) / measure(handout).h))) : icon("envelope"),
    h("div.glho-card-text", {}, h("p.glho-card-over", { text: over }), title ? h("p.glho-card-title", { text: title }) : null,
      acts.length ? h("div.glho-card-acts", {}, acts.map((a) => btn(a.label, () => { if (a.stays !== true) bye(); a.fn?.(); }, { kind: a.main ? "main" : "" }))) : null));
  box.append(el);
  const timer = ms ? setTimeout(bye, ms) : 0;
  return bye;
}
export const dropCard = (key) => document.querySelector(`#glho-cards [data-key="${CSS.escape(key)}"]`)?.remove();

/** One line that says what somebody did, and goes. */
export function line(text) {
  const box = tray();
  const el = h("p.glho-line", { text });
  box.append(el);
  setTimeout(() => { el.classList.add("is-away"); setTimeout(() => el.remove(), scaledMs(300)); }, TIMES.line);
}
