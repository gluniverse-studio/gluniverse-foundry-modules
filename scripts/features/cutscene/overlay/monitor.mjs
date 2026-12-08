/**
 * Cutscene — the Monitor: a GM's live picture of what the audience sees, and
 * the transport.
 *
 * PURE DOM: no `game`, `foundry` or `Hooks`. It is handed a translator and an
 * action callback; the runtime (or the preview page) owns the Run. The
 * miniature is the shipped player mounted `contained` in a 1920×1080 stage and
 * scaled down, so the GM sees exactly the audience's frame.
 *
 * Only for GMs who see the truth (core/gm-authority seesTruth): never the
 * stream login, which is only ever audience.
 *
 * Actions (data-action): prev, next, end, watch, reveal-everyone,
 * reveal-stream, dismiss.
 */

import { escapeHTML } from "../../../core/util.mjs";
import { CutscenePlayer } from "./player.mjs";

export const MONITOR_ID = "glcut-monitor";

const pad2 = (n) => String(n).padStart(2, "0");

/**
 * The Monitor's markup for a view (pure, for the check and the preview).
 * @param {object} v
 * @param {(key: string, data?: object) => string} t
 */
export function monitorChrome(v, t) {
  const chips = (v.audience ?? []).map((a) => `
      <span class="glcut-chip" data-state="${escapeHTML(a.state)}"${a.stream ? " data-stream" : ""}>
        ${escapeHTML(a.label)}<span class="glcut-chip-state">${escapeHTML(t(`GLCUT.monitor.state.${a.state}`))}</span>
      </span>`).join("");
  const who = v.preview
    ? `<span class="glcut-chip" data-state="wait">${escapeHTML(t("GLCUT.monitor.previewOnly"))}</span>`
    : chips || `<span class="glcut-chip" data-state="off">${escapeHTML(t("GLCUT.monitor.nobody"))}</span>`;
  const count = v.count ? `${pad2(v.index + 1)} / ${pad2(v.count)}` : "";
  const live = !v.ended;
  // a Preview that ends offers no Reveal: one press would play a Vision to everyone
  const buttons = live
    ? `
      <button type="button" class="glcut-btn is-icon" data-action="prev" title="${escapeHTML(t("GLCUT.monitor.prev"))}" ${v.index > 0 ? "" : "disabled"}><i class="fa-solid fa-backward-step"></i></button>
      <button type="button" class="glcut-btn${v.hold ? " is-primary" : ""}" data-action="next">${escapeHTML(t(v.index + 1 >= v.count ? "GLCUT.monitor.finish" : "GLCUT.monitor.next"))} <i class="fa-solid fa-forward-step"></i></button>
      <button type="button" class="glcut-btn is-icon" data-action="watch" title="${escapeHTML(t(v.watching ? "GLCUT.monitor.unwatch" : "GLCUT.monitor.watch"))}"><i class="fa-solid ${v.watching ? "fa-compress" : "fa-expand"}"></i></button>
      <button type="button" class="glcut-btn is-icon is-danger" data-action="end" title="${escapeHTML(t("GLCUT.monitor.end"))}"><i class="fa-solid fa-stop"></i></button>`
    : v.preview ? `
      <button type="button" class="glcut-btn is-icon" data-action="dismiss" title="${escapeHTML(t("GLCUT.monitor.dismiss"))}"><i class="fa-solid fa-xmark"></i></button>`
    : `
      <button type="button" class="glcut-btn" data-action="reveal-everyone"><i class="fa-solid fa-users"></i> ${escapeHTML(t("GLCUT.monitor.revealEveryone"))}</button>
      <button type="button" class="glcut-btn" data-action="reveal-stream"><i class="fa-solid fa-video"></i> ${escapeHTML(t("GLCUT.monitor.revealStream"))}</button>
      <button type="button" class="glcut-btn is-icon" data-action="dismiss" title="${escapeHTML(t("GLCUT.monitor.dismiss"))}"><i class="fa-solid fa-xmark"></i></button>`;
  return {
    head: `
      <span class="glcut-monitor-label">${escapeHTML(t(v.preview ? "GLCUT.monitor.preview" : v.ended ? "GLCUT.monitor.ended" : "GLCUT.monitor.live"))}</span>
      <span class="glcut-monitor-name">${escapeHTML(v.name || t("GLCUT.untitled"))}</span>
      <span class="glcut-monitor-count">${count}</span>`,
    audience: who,
    note: live && !v.preview ? escapeHTML(t("GLCUT.monitor.note")) : "",
    buttons,
  };
}

export class CutsceneMonitor {
  /**
   * @param {object} o
   * @param {(key: string, data?: object) => string} o.t
   * @param {(action: string) => void} o.onAction
   * @param {HTMLElement} [o.root=document.body]
   */
  constructor({ t, onAction, root = null }) {
    this.t = t;
    this.onAction = onAction;
    this.root = root;
    this.node = null;
    this.player = null;
    this.view = null;
    this._raf = 0;
    this._clock = null;   // () => { progress: 0..1 | null } read every frame for the progress rule
  }

  mount() {
    if (this.node?.isConnected) return this.node;
    document.getElementById(MONITOR_ID)?.remove();
    const n = document.createElement("section");
    n.id = MONITOR_ID;
    n.className = "glcut-monitor gl-type";
    n.innerHTML = `
      <header class="glcut-monitor-head"></header>
      <div class="glcut-monitor-screen"><div class="glcut-monitor-stage"></div><div class="glcut-monitor-off" hidden></div></div>
      <div class="glcut-monitor-progress"><i></i></div>
      <div class="glcut-monitor-audience"></div>
      <div class="glcut-monitor-note"></div>
      <div class="glcut-monitor-bar"></div>`;
    n.addEventListener("click", (e) => {
      const b = e.target.closest("[data-action]");
      if (b && !b.disabled) this.onAction?.(b.dataset.action);
    });
    this._drag(n);
    (this.root ?? document.body).append(n);
    this.node = n;
    this.player = new CutscenePlayer({ root: n.querySelector(".glcut-monitor-stage"), contained: true, block: false });
    this._tick();
    return n;
  }

  unmount() {
    cancelAnimationFrame(this._raf);
    this._raf = 0;
    this.player?.unmount();
    this.player = null;
    this.node?.remove();
    this.node = null;
    this.view = null;
  }

  get mounted() { return !!this.node?.isConnected; }

  /** Redraw the chrome for a view; the miniature is driven separately through `.player`. */
  update(view, clock = null) {
    this.mount();
    this.view = view;
    this._clock = clock;
    const c = monitorChrome(view, this.t);
    const q = (s) => this.node.querySelector(s);
    q(".glcut-monitor-head").innerHTML = c.head;
    q(".glcut-monitor-audience").innerHTML = c.audience;
    const note = q(".glcut-monitor-note");
    note.innerHTML = c.note;
    note.hidden = !c.note;
    q(".glcut-monitor-bar").innerHTML = c.buttons;
    q(".glcut-monitor-progress").classList.toggle("is-hold", !!view.hold && !view.ended);
    const off = q(".glcut-monitor-off");
    off.hidden = !view.watching;
    off.textContent = view.watching ? this.t("GLCUT.monitor.watching") : "";
  }

  _tick() {
    const bar = this.node?.querySelector(".glcut-monitor-progress > i");
    if (!bar) return;
    const p = this._clock?.()?.progress;
    bar.style.width = Number.isFinite(p) ? `${(Math.max(0, Math.min(1, p)) * 100).toFixed(2)}%` : "";
    this._raf = requestAnimationFrame(() => this._tick());
  }

  /** Drag by the head; the place is kept for the session only. */
  _drag(n) {
    let start = null;
    n.addEventListener("pointerdown", (e) => {
      if (!e.target.closest(".glcut-monitor-head")) return;
      const r = n.getBoundingClientRect();
      start = { x: e.clientX, y: e.clientY, left: r.left, top: r.top };
      n.setPointerCapture(e.pointerId);
    });
    n.addEventListener("pointermove", (e) => {
      if (!start) return;
      const left = Math.max(0, Math.min(window.innerWidth - 80, start.left + e.clientX - start.x));
      const top = Math.max(0, Math.min(window.innerHeight - 40, start.top + e.clientY - start.y));
      Object.assign(n.style, { left: `${left}px`, top: `${top}px`, bottom: "auto" });
    });
    const stop = () => { start = null; };
    n.addEventListener("pointerup", stop);
    n.addEventListener("pointercancel", stop);
  }
}
