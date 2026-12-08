// Stream Pacer — the HUD: a small black panel the GM drives the table from, and
// the player raises a hand or a light from.
//
// A plain DOM component over model.hudModel(). It redraws only when what it
// would draw changes, so a hover, an open tooltip or keyboard focus survives the
// constant trickle of presence and flag updates. Reads no `game`.
//
// The GM's backstage note composer is the one piece of state the HUD owns: the
// draft, its caret and the picked targets live here, not in the model, because
// nothing is sent until Send. A redraw keeps the very same <input> element (it
// is moved into the fresh markup), so a presence tick in the middle of a
// sentence never drops a keystroke, the caret or the focus.

import { hudHTML } from './render.js';
import { NOTE_MAX_LENGTH } from './const.js';
import { cssZoom } from '../../core/util.mjs';

const NOTE_INPUT = '[data-sp-note-input]';

export class PacerHud {
  /**
   * @param {object} o
   * @param {(k:string, d?:object) => string} o.L
   * @param {(action:string, data:DOMStringMap, ev:Event) => void} o.onAction
   * @param {{left:number|null, top:number|null}} [o.position]
   * @param {(pos:{left:number, top:number}) => void} [o.onMove]
   * @param {HTMLElement} [o.parent]
   */
  constructor({ L, onAction, position = null, onMove = null, parent = document.body }) {
    this.L = L;
    this.onAction = onAction;
    this.onMove = onMove;
    this.root = document.createElement('aside');
    this.root.id = 'stream-pacer-hud';
    this.root.className = 'sp-root sp-hud gl-type';
    this.root.setAttribute('aria-label', L('STREAM_PACER.Hud.Title'));
    parent.appendChild(this.root);
    this._html = '';
    this._vm = null;
    /** Backstage note targets picked in the composer; empty means Everyone. */
    this._noteTargets = new Set();
    if (position && Number.isFinite(position.left) && Number.isFinite(position.top)) this._place(position.left, position.top);

    this._onClick = (ev) => {
      const pill = ev.target.closest('[data-sp-note-target]');
      if (pill) {
        ev.preventDefault();
        this._pickTarget(pill.dataset.spNoteTarget, ev);
        return;
      }
      const btn = ev.target.closest('[data-sp-action]');
      if (!btn || btn.disabled) return;
      ev.preventDefault();
      const action = btn.dataset.spAction;
      // the composer's own controls are answered here: Send carries the draft,
      // and a row's note button only points the composer at that player
      if (action === 'send-note') return void this._sendNote();
      if (action === 'focus-note') return void this.focusNote(btn.dataset.user || null);
      this.onAction(action, btn.dataset, ev);
    };
    this._onKey = (ev) => {
      if (!ev.target.matches?.(NOTE_INPUT)) return;
      // Foundry's keybindings must not see a GM typing a sentence
      ev.stopPropagation();
      if (ev.key === 'Enter' && !ev.isComposing) {
        ev.preventDefault();
        this._sendNote();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.target.blur();
      }
    };
    this._onInput = (ev) => { if (ev.target.matches?.(NOTE_INPUT)) this._syncNoteDraft(); };
    this._onContext = (ev) => {
      const btn = ev.target.closest('[data-sp-action="mark"]');
      if (!btn) return;
      ev.preventDefault();
      this.onAction('unmark', btn.dataset, ev);
    };
    this._onDown = (ev) => this._dragStart(ev);
    this.root.addEventListener('click', this._onClick);
    this.root.addEventListener('contextmenu', this._onContext);
    this.root.addEventListener('pointerdown', this._onDown);
    this.root.addEventListener('keydown', this._onKey);
    this.root.addEventListener('input', this._onInput);
    this._onResize = () => this._clamp();
    window.addEventListener('resize', this._onResize);
  }

  update(vm) {
    this._vm = vm;
    // a target who left, or became note-exempt, has no pill to show it is picked
    if (this._noteTargets.size) {
      const pickable = new Set((vm.gm && vm.showNote ? vm.rows ?? [] : []).filter((r) => r.active && !r.noteExempt).map((r) => r.id));
      for (const id of this._noteTargets) if (!pickable.has(id)) this._noteTargets.delete(id);
    }
    const html = hudHTML({ ...vm, noteTargets: [...this._noteTargets] }, this.L);
    this.root.classList.toggle('is-gm', !!vm.gm);
    this.root.classList.toggle('is-collapsed', !!vm.collapsed);
    if (html === this._html) return;
    const active = document.activeElement && this.root.contains(document.activeElement) ? document.activeElement : null;
    const focusKey = active ? focusId(active) : null;
    // the draft survives the redraw as the same element: value, caret, undo
    const draft = this.root.querySelector(NOTE_INPUT);
    const caret = draft && active === draft ? [draft.selectionStart, draft.selectionEnd, draft.selectionDirection] : null;
    this.root.innerHTML = html;
    this._html = html;
    const slot = this.root.querySelector(NOTE_INPUT);
    if (draft && slot) {
      slot.replaceWith(draft);
      if (caret) {
        draft.focus({ preventScroll: true });
        try { draft.setSelectionRange(...caret); } catch { /* a detached caret is not worth a throw */ }
      }
    }
    if (slot) this._syncNoteDraft();
    if (focusKey) this.root.querySelector(focusKey)?.focus({ preventScroll: true });
    this._clamp();
  }

  /* ── the backstage note composer ── */

  /**
   * Point the composer at one player (or keep its targets, with no id) and put
   * the caret in the box with the draft selected, so the GM types and presses
   * Enter. Returns false when this HUD has no composer (no desk, or collapsed).
   */
  focusNote(userId = null) {
    if (userId && this._vm?.rows?.some((r) => r.id === userId && r.active && !r.noteExempt)) {
      this._noteTargets = new Set([userId]);
      this._redraw();
    }
    const input = this.root.querySelector(NOTE_INPUT);
    if (!input) return false;
    input.focus({ preventScroll: true });
    input.select();
    return true;
  }

  _pickTarget(id, ev) {
    if (id === 'all') this._noteTargets.clear();
    else if (this._noteTargets.has(id)) this._noteTargets.delete(id);
    else this._noteTargets.add(id);
    this._redraw();
    // A click picks and then types: the caret goes back to the box. A key
    // press (detail 0) stays on its pill, where the redraw put it back.
    if (ev?.detail) this.root.querySelector(NOTE_INPUT)?.focus({ preventScroll: true });
  }

  /**
   * Send what is typed to the picked targets (null: everyone). The targets are
   * kept after a send: a private line meant for one player must not turn into
   * one for the whole table because the GM sent a second one.
   */
  _sendNote() {
    const input = this.root.querySelector(NOTE_INPUT);
    if (!input) return;
    const text = input.value.replace(/\s+/g, ' ').trim();
    if (!text) { input.focus({ preventScroll: true }); return; }
    this.onAction('send-note', { text, targets: this._noteTargets.size ? [...this._noteTargets] : null });
    input.value = '';
    this._syncNoteDraft();
    input.focus({ preventScroll: true });
  }

  /** The draft's length near the cap, and Send armed only with words to send. */
  _syncNoteDraft() {
    const input = this.root.querySelector(NOTE_INPUT);
    if (!input) return;
    const n = input.value.length;
    const count = this.root.querySelector('[data-sp-note-count]');
    if (count) count.textContent = n >= NOTE_MAX_LENGTH * 0.75 ? String(NOTE_MAX_LENGTH - n) : '';
    this.root.querySelector('.sp-hud-note')?.classList.toggle('has-draft', !!input.value.trim());
  }

  _redraw() {
    if (!this._vm) return;
    this._html = null;
    this.update(this._vm);
  }

  destroy() {
    this.root.removeEventListener('click', this._onClick);
    this.root.removeEventListener('contextmenu', this._onContext);
    this.root.removeEventListener('pointerdown', this._onDown);
    this.root.removeEventListener('keydown', this._onKey);
    this.root.removeEventListener('input', this._onInput);
    window.removeEventListener('resize', this._onResize);
    this.root.remove();
  }

  /* ── dragging by the header ── */

  _dragStart(ev) {
    if (ev.button !== 0 || !ev.target.closest('[data-sp-drag]') || ev.target.closest('button, input')) return;
    const rect = this.root.getBoundingClientRect();
    const dx = ev.clientX - rect.left;
    const dy = ev.clientY - rect.top;
    this.root.classList.add('is-dragging');
    this.root.setPointerCapture?.(ev.pointerId);
    const move = (e) => this._place(e.clientX - dx, e.clientY - dy);
    const up = (e) => {
      this.root.releasePointerCapture?.(e.pointerId);
      this.root.removeEventListener('pointermove', move);
      this.root.removeEventListener('pointerup', up);
      this.root.removeEventListener('pointercancel', up);
      this.root.classList.remove('is-dragging');
      const r = this.root.getBoundingClientRect();
      this.onMove?.({ left: Math.round(r.left), top: Math.round(r.top) });
    };
    this.root.addEventListener('pointermove', move);
    this.root.addEventListener('pointerup', up);
    this.root.addEventListener('pointercancel', up);
  }

  /** `left`/`top` are screen pixels; the panel is zoomed by the Interface
   *  Scale, so they are written in its own pixels. */
  _place(left, top) {
    const z = cssZoom(this.root);
    this.root.style.left = `${Math.round(left / z)}px`;
    this.root.style.top = `${Math.round(top / z)}px`;
    this.root.style.right = 'auto';
    this.root.style.bottom = 'auto';
    this._clamp();
  }

  /** Keep the panel on screen after a resize or a taller redraw. */
  _clamp() {
    if (!this.root.style.left) return;
    const r = this.root.getBoundingClientRect();
    const maxL = Math.max(0, window.innerWidth - r.width - 4);
    const maxT = Math.max(0, window.innerHeight - Math.min(r.height, 120) - 4);
    const left = Math.min(Math.max(4, r.left), maxL);
    const top = Math.min(Math.max(4, r.top), maxT);
    const z = cssZoom(this.root);
    if (left !== r.left) this.root.style.left = `${Math.round(left / z)}px`;
    if (top !== r.top) this.root.style.top = `${Math.round(top / z)}px`;
  }
}

/** A selector that finds the same control after a redraw. */
function focusId(el) {
  const pill = el.closest('[data-sp-note-target]');
  if (pill) return `[data-sp-note-target="${CSS.escape(pill.dataset.spNoteTarget)}"]`;
  const btn = el.closest('[data-sp-action]');
  if (!btn) return null;
  const parts = [`[data-sp-action="${btn.dataset.spAction}"]`];
  for (const k of ['user', 'light', 'status', 'seconds']) if (btn.dataset[k]) parts.push(`[data-${k}="${btn.dataset[k]}"]`);
  return parts.join('');
}
