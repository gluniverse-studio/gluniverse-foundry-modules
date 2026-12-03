/**
 * Theatre — the Theatre window. The GM's one Theatre panel.
 *
 * One frameless, draggable window with four faces (window-view.mjs):
 *
 *   Start      on a scene without Theatre: one action, Start Theatre here.
 *   Deck       in play: what is on air, Previous / Go / Next, Hold or Return,
 *              the Reel as thumbnails. Clicking a thumbnail CUES it (only the
 *              GM sees it); Go, Enter or a double-click puts it on air. While
 *              the screen rests in Limbo a line can be typed over it.
 *   collapsed  the Deck as one line.
 *   Edit       the same window, wider: the Reel as a list (reorder, folders,
 *              Add Shot, New Hold, Import folder, drops) and the selected
 *              entry's form.
 *
 * It follows the viewed scene and never closes on a scene switch. Players
 * never see it: it refuses to open for a non-GM.
 *
 * When the entry the GM had cued goes on air (by Go, Next or a key), the cue
 * steps to the entry after it, so the Deck always shows what is next.
 *
 * The entry form is a DRAFT. Typing never writes: the draft is read back from
 * the form on every input, so a re-render caused by someone else's write keeps
 * what the GM typed, and Save writes ONE `store.updateShot(id, patch)`. A dirty
 * draft is saved when the GM selects another entry, leaves Edit or closes the
 * window: losing typed notes is worse than an unasked save. An entry's folder
 * is not part of the draft: filing writes at once. The scene's defaults are few
 * and coarse, so they write on change.
 *
 * Search and the folder filter work on the rendered items, never by
 * re-rendering, so typing keeps its caret; Next and Previous always walk the
 * whole Reel. Every write goes through the store.
 */

import { escapeHTML } from "../../../core/util.mjs";
import { anchorId, isHold, matchesQuery, normalizeShot } from "../model.mjs";
import { TheatreAppBase } from "./base.mjs";
import { ALL, coverCrop, patchFromForm, renderWindow, windowModel } from "./window-view.mjs";
import {
  FOLDER_MIME, L, SHOT_MIME, browseMedia, confirmDialog, currentStore, dragLooksUseful, dropSlot,
  faceSecondaryStyle, faceSpecimenStyle, folderNameFromPath, folderOf, gmFace, guarded, isVideoSrc, loadStore,
  partialFromSrc, pathsFromDrop, pickFile, pickFolder, promptFolder, stageEnabled, storeModule,
} from "./shared.mjs";

export const WINDOW_ID = "glth-window";

/* ── what the window remembers (this client, this session; the place and the fold across sessions) ── */

/** The cued / edited entry per scene. */
const selection = new Map();
/** Folder filter per scene: ALL, "" (unfiled) or a folder id. */
const filters = new Map();
/** Collapsed folder ids in the Edit list, per scene ("" is the unfiled group). */
const shutFolders = new Map();
const shutSet = (sceneId) => {
  if (!shutFolders.has(sceneId)) shutFolders.set(sceneId, new Set());
  return shutFolders.get(sceneId);
};
let view = "deck";
let collapsed = false;
/** The transition for the next Go: "" is the entry's own. One-off: it goes back to "" once used. */
let goStyle = "";
let query = "";
let settingsOpen = false;
/** Where the GM left the window: { x, y, anchor } in screen px; y is measured from the anchored edge. */
let place = null;

const PREFS_KEY = "gluniverse.theatre.window";
const MARGIN = 8;
let _prefsRead = false;

function readPrefs() {
  if (_prefsRead) return;
  _prefsRead = true;
  try {
    const p = JSON.parse(globalThis.localStorage?.getItem(PREFS_KEY) ?? "null");
    if (!p || typeof p !== "object") return;
    collapsed = p.collapsed === true;
    const q = p.place;
    if (q && Number.isFinite(q.x) && Number.isFinite(q.y)) place = { x: q.x, y: q.y, anchor: q.anchor === "top" ? "top" : "bottom" };
  } catch { /* storage refused, or not JSON: the defaults stand */ }
}

function writePrefs() {
  try { globalThis.localStorage?.setItem(PREFS_KEY, JSON.stringify({ collapsed, place })); } catch { /* private mode */ }
}

function readForm(form) {
  if (!form) return {};
  const FDE = foundry.applications?.ux?.FormDataExtended ?? globalThis.FormDataExtended;
  return foundry.utils.expandObject(new FDE(form).object);
}

const typing = (el) => !!el?.closest?.("input, textarea, select, button, [contenteditable='true']");

let _sceneSetup = null;
/** The scene's own background, for the Start panel's one line. Never throws. */
function sceneHasPicture(scene) {
  try { return !!(_sceneSetup?.bgRead?.(scene)?.src ?? scene?.background?.src); } catch { return false; }
}

let _Window = null;

function WindowApp() {
  if (_Window) return _Window;
  const Base = TheatreAppBase();

  _Window = class TheatreWindow extends Base {
    static DEFAULT_OPTIONS = {
      id: WINDOW_ID,
      classes: ["glth-app", "glth-window"],
      tag: "section",
      window: { frame: false, positioned: false, minimizable: false, resizable: false },
      actions: {
        start: TheatreWindow.#onStart,
        stop: TheatreWindow.#onStop,
        close: function () { this.close(); },
        view: TheatreWindow.#onView,
        collapse: TheatreWindow.#onCollapse,
        settings: TheatreWindow.#onSettings,
        select: TheatreWindow.#onSelect,
        filter: TheatreWindow.#onFilter,
        go: TheatreWindow.#onGo,
        prev: TheatreWindow.#onPrev,
        next: TheatreWindow.#onNext,
        hold: TheatreWindow.#onHold,
        ret: TheatreWindow.#onReturn,
        reannounce: TheatreWindow.#onReannounce,
        addShot: TheatreWindow.#onAddShot,
        addHold: TheatreWindow.#onAddHold,
        importFolder: TheatreWindow.#onImportFolder,
        duplicate: TheatreWindow.#onDuplicate,
        remove: TheatreWindow.#onRemove,
        addFolder: TheatreWindow.#onAddFolder,
        editFolder: TheatreWindow.#onEditFolder,
        removeFolder: TheatreWindow.#onRemoveFolder,
        toggleFolder: TheatreWindow.#onToggleFolder,
        browseSrc: TheatreWindow.#onBrowseSrc,
        resetFocus: TheatreWindow.#onResetFocus,
        save: TheatreWindow.#onSave,
        revert: TheatreWindow.#onRevert,
        playThis: TheatreWindow.#onPlayThis,
        captureGrade: TheatreWindow.#onCaptureGrade,
        resampleGrade: TheatreWindow.#onResampleGrade,
        clearGrade: TheatreWindow.#onClearGrade,
      },
    };

    /** { id, values }: the entry form as typed, or null when clean. */
    _draft = null;
    /** The last store seen, so a dirty draft can still be saved while closing. */
    _lastStore = null;
    /** The entry the table was on at the last render, to notice a new one going on air. */
    _anchor = null;
    /** What had the focus before a re-render: { kind, start, end }. */
    _refocus = null;
    /** A line typed over Limbo and not yet committed. */
    _lineDraft = null;
    _reveal = false;
    /** Put the caret in a new Prepared Hold's line once it is drawn. */
    _focusLine = false;
    _onResize = null;
    _paintFocus = null;

    /* ── state ───────────────────────────────────────────────────────── */

    get filter() {
      const f = filters.get(this.sceneId);
      if (f === undefined || f === ALL) return ALL;
      return f === "" || this.store?.folder(f) ? f : ALL;
    }

    set filter(v) { filters.set(this.sceneId, v); }

    get selectedId() {
      const store = this.store;
      if (!store) return null;
      const id = selection.get(this.sceneId);
      if (id && store.shot(id)) return id;
      // Nothing (or a deleted entry) selected: what follows the entry the table is on, else the first.
      const shots = store.shots;
      const at = store.indexOf(anchorId(store.state));
      const fallback = (shots[at + 1] ?? shots[Math.max(0, at)] ?? null)?.id ?? null;
      if (fallback) selection.set(this.sceneId, fallback);
      return fallback;
    }

    set selectedId(id) {
      if (id) selection.set(this.sceneId, id);
      else selection.delete(this.sceneId);
    }

    get dirty() { return !!this._draft && this._draft.id === selection.get(this.sceneId); }

    /* ── render ──────────────────────────────────────────────────────── */

    async _prepareContext(options) {
      const context = await super._prepareContext(options);
      const store = this.store;
      const scene = this.scene;
      if (!store) {
        this._draft = null;
        const kept = scene ? storeModule()?.readShots?.(scene) ?? [] : [];
        return { ...context, model: windowModel({ running: false, sceneName: scene?.name ?? "", hasPicture: sceneHasPicture(scene), shots: kept }, L) };
      }
      this._lastStore = store;
      if (this._draft && !store.shot(this._draft.id)) this._draft = null;
      if (!store.inLimbo) this._lineDraft = null;
      const model = windowModel({
        running: true,
        sceneName: store.scene?.name ?? "",
        shots: store.shots,
        folders: store.folders,
        config: store.config,
        state: store.state,
        selectedId: this.selectedId,
        view,
        collapsed,
        goStyle,
        filter: this.filter,
        query,
        draft: this._draft,
        shut: shutSet(this.sceneId),
        stage: stageEnabled(),
        face: gmFace(),
        settings: settingsOpen,
      }, L);
      this._anchor = anchorId(store.state);
      return { ...context, model };
    }

    _renderView(context) {
      return renderWindow(context.model, L);
    }

    async _preRender(context, options) {
      await super._preRender?.(context, options);
      const a = document.activeElement;
      const root = this.element;
      this._refocus = null;
      if (!root || !a || !root.contains(a)) return;
      const caret = () => { try { return { start: a.selectionStart, end: a.selectionEnd }; } catch { return {}; } };
      if (a.matches("[data-search]")) this._refocus = { kind: "search", ...caret() };
      else if (a.matches("[data-limbo-line]")) this._refocus = { kind: "line", ...caret() };
      else if (a === root || a.matches(".glth-w-frame")) this._refocus = { kind: "reel" };
    }

    async _onFirstRender(context, options) {
      await super._onFirstRender(context, options);
      const root = this.element;
      root.tabIndex = -1;
      // These two outlive every re-render: the content is replaced, the element is not.
      root.addEventListener("keydown", (ev) => this.#onKey(ev));
      root.addEventListener("dblclick", (ev) => {
        const frame = ev.target?.closest?.(".glth-w-frame[data-id]");
        if (!frame || !root.contains(frame)) return;
        ev.preventDefault();
        this.#go(frame.dataset.id);
      });
      this._onResize = () => this.#place();
      window.addEventListener("resize", this._onResize);
    }

    async _onRender(context, options) {
      await super._onRender(context, options);
      const root = this.element;
      const m = context.model;
      root.dataset.mode = m.mode;
      root.classList.toggle("is-collapsed", !!m.collapsed);
      this.#place();
      this.#bindDrag(root.querySelector("[data-drag]"));
      if (m.mode === "start") return;

      const goSel = root.querySelector("[data-go-style]");
      goSel?.addEventListener("change", () => { goStyle = goSel.value; });
      this.#bindSearch(root.querySelector("[data-search]"));
      this.#bindLine(root.querySelector("[data-limbo-line]"));
      this.#bindChips(root);
      this.#bindReel(root.querySelector("[data-reel]"));
      this.#bindList(root.querySelector("[data-list]"));
      this.#applyFilter();
      this.#bindDetail(root.querySelector("form[data-entry-form]"));
      this.#bindConfig(root.querySelector("form[data-config-form]"));

      // Keep the cued entry in view without yanking a Reel the GM is scrolling.
      if (options?.isFirstRender || this._reveal) {
        root.querySelector(".glth-w-frame.is-cued, .glth-w-row.is-selected")?.scrollIntoView({ block: "nearest", inline: "nearest" });
        this._reveal = false;
      }
      if (this._refocus?.kind === "reel") (root.querySelector(".glth-w-frame.is-cued") ?? root).focus({ preventScroll: true });
      if (this._focusLine) {
        this._focusLine = false;
        const line = root.querySelector('form[data-entry-form] [name="line"]');
        line?.focus({ preventScroll: true });
      }
      this._refocus = null;
    }

    /* ── where the window sits ───────────────────────────────────────── */

    /** The suite's interface zoom on this window: a zoomed element's own insets are multiplied by it. */
    #zoom() {
      const z = Number(getComputedStyle(this.element).zoom);
      return Number.isFinite(z) && z > 0 ? z : 1;
    }

    /** Above the hotbar, centred: where a Deck is out of the way of the scene. */
    #defaultPlace(rect) {
      const bar = document.getElementById("hotbar")?.getBoundingClientRect?.();
      const y = bar && bar.height > 0 ? Math.max(MARGIN, window.innerHeight - bar.top + 10) : 20;
      return { x: Math.round((window.innerWidth - rect.width) / 2), y: Math.round(y), anchor: "bottom" };
    }

    /**
     * Put the window where the GM left it, inside the screen. It hangs from the
     * edge it was nearer to, so collapsing a Deck at the bottom of the screen
     * folds it down, and one at the top folds it up.
     */
    #place() {
      const el = this.element;
      if (!el) return;
      const z = this.#zoom();
      const r = el.getBoundingClientRect();
      const p = place ?? this.#defaultPlace(r);
      const clamp = (v, max) => Math.min(Math.max(MARGIN, max), Math.max(MARGIN, v));
      const x = clamp(p.x, window.innerWidth - r.width - MARGIN);
      const y = clamp(p.y, window.innerHeight - r.height - MARGIN);
      el.style.left = `${x / z}px`;
      el.style.top = p.anchor === "top" ? `${y / z}px` : "auto";
      el.style.bottom = p.anchor === "top" ? "auto" : `${y / z}px`;
    }

    #bindDrag(handle) {
      if (!handle) return;
      handle.addEventListener("pointerdown", (ev) => {
        if (ev.button !== 0 || typing(ev.target)) return;
        const el = this.element;
        const z = this.#zoom();
        const start = el.getBoundingClientRect();
        const dx = ev.clientX - start.left, dy = ev.clientY - start.top;
        let moved = false;
        handle.setPointerCapture(ev.pointerId);
        const move = (e) => {
          if (!moved && Math.hypot(e.clientX - ev.clientX, e.clientY - ev.clientY) < 3) return;
          moved = true;
          const x = Math.min(Math.max(MARGIN, e.clientX - dx), Math.max(MARGIN, window.innerWidth - start.width - MARGIN));
          const y = Math.min(Math.max(MARGIN, e.clientY - dy), Math.max(MARGIN, window.innerHeight - start.height - MARGIN));
          el.style.left = `${x / z}px`;
          el.style.top = `${y / z}px`;
          el.style.bottom = "auto";
          el.classList.add("is-dragging");
        };
        const up = () => {
          handle.removeEventListener("pointermove", move);
          handle.removeEventListener("pointerup", up);
          handle.removeEventListener("pointercancel", up);
          el.classList.remove("is-dragging");
          if (!moved) return;
          const r = el.getBoundingClientRect();
          const top = r.top + r.height / 2 < window.innerHeight / 2;
          place = { x: Math.round(r.left), y: Math.round(top ? r.top : window.innerHeight - r.bottom), anchor: top ? "top" : "bottom" };
          writePrefs();
          this.#place();
        };
        handle.addEventListener("pointermove", move);
        handle.addEventListener("pointerup", up);
        handle.addEventListener("pointercancel", up);
      });
    }

    /* ── keys ────────────────────────────────────────────────────────── */

    #onKey(ev) {
      if (ev.key === "Escape" && settingsOpen) {
        ev.preventDefault();
        ev.stopPropagation();
        settingsOpen = false;
        this.render();
        return;
      }
      if (view !== "deck" || !this.store || typing(ev.target) || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (ev.key === "Enter") {
        ev.preventDefault();
        ev.stopPropagation();
        this.#go(this.selectedId);
      } else if (ev.key === "ArrowLeft" || ev.key === "ArrowRight") {
        // Walk the cue along the frames that are showing.
        const frames = [...this.element.querySelectorAll(".glth-w-frame[data-id]:not([hidden])")];
        if (!frames.length) return;
        ev.preventDefault();
        ev.stopPropagation();
        const at = frames.findIndex((f) => f.dataset.id === this.selectedId);
        const to = frames[Math.min(frames.length - 1, Math.max(0, at + (ev.key === "ArrowRight" ? 1 : -1)))];
        if (!to || to.dataset.id === this.selectedId) return;
        this.selectedId = to.dataset.id;
        this._reveal = true;
        this._refocus = { kind: "reel" };
        this.render();
      }
    }

    /* ── search + folder filter ──────────────────────────────────────── */

    #bindSearch(input) {
      if (!input) return;
      if (this._refocus?.kind === "search") {
        input.focus({ preventScroll: true });
        try { input.setSelectionRange(this._refocus.start, this._refocus.end); } catch { /* not a text input */ }
      }
      input.addEventListener("input", () => { query = input.value; this.#applyFilter(); });
      input.addEventListener("keydown", async (ev) => {
        if (ev.key === "Enter") {
          // Cue the first match; Go stays a deliberate second press, or Shift+Enter plays it.
          ev.preventDefault();
          ev.stopPropagation();
          const first = this.element?.querySelector(":is(.glth-w-frame, .glth-w-row)[data-id]:not([hidden])");
          if (!first) return;
          const id = first.dataset.id;
          if (ev.shiftKey && view === "deck") {
            this.selectedId = id;
            this._reveal = true;
            await this.#go(id);
          } else if (id !== this.selectedId) {
            await this.#flushDraft();
            this.selectedId = id;
            this._reveal = true;
            this.render();
          }
        } else if (ev.key === "Escape") {
          ev.preventDefault();
          ev.stopPropagation();
          if (input.value) { input.value = ""; query = ""; this.#applyFilter(); } else input.blur();
        }
      });
    }

    /**
     * Show what the folder filter and the search allow. In the Deck a slate
     * heads only the whole Reel; in Edit a folder also hides its rows while it
     * is collapsed, unless a search is running.
     */
    #applyFilter() {
      const root = this.element;
      if (!root) return;
      const filter = this.filter;
      const shut = shutSet(this.sceneId);
      const frames = [...root.querySelectorAll(".glth-w-frame[data-id]")];
      const rows = [...root.querySelectorAll(".glth-w-row[data-id]")];
      const hits = new Set();
      let n = 0;
      for (const f of frames) {
        const ok = (filter === ALL || f.dataset.folder === filter) && matchesQuery(f.dataset.haystack ?? "", query);
        f.hidden = !ok;
        if (ok) { n++; hits.add(f.dataset.folder); }
      }
      for (const sl of root.querySelectorAll("[data-slate]")) sl.hidden = filter !== ALL || !hits.has(sl.dataset.folder);
      const grouped = !!root.querySelector("[data-group]");
      for (const r of rows) {
        const match = matchesQuery(r.dataset.haystack ?? "", query);
        if (match) { n++; hits.add(r.dataset.folder); }
        r.hidden = !match || (!query && grouped && shut.has(r.dataset.folder));
      }
      for (const g of root.querySelectorAll("[data-group]")) {
        const closed = shut.has(g.dataset.folder) && !query;
        g.hidden = !!query && !hits.has(g.dataset.folder);
        g.classList.toggle("is-collapsed", closed);
        g.setAttribute("aria-expanded", closed ? "false" : "true");
      }
      for (const c of root.querySelectorAll(".glth-chip[data-folder-filter]")) {
        const on = c.dataset.folderFilter === filter;
        c.classList.toggle("is-active", on);
        c.setAttribute("aria-pressed", on ? "true" : "false");
      }
      const total = frames.length + rows.length;
      const none = root.querySelector("[data-no-match]");
      if (none) none.hidden = !(total && !n);
      const count = root.querySelector("[data-count]");
      if (count) count.textContent = n === total ? L("GLTH.deck.count", { n: total }) : L("GLTH.deck.countOf", { n, total });
      root.querySelector(".glth-search")?.classList.toggle("is-active", !!query);
    }

    /** Folder chips take a dropped frame: it is refiled at the end of that folder. */
    #bindChips(root) {
      for (const chip of root.querySelectorAll("[data-drop-folder]")) {
        chip.addEventListener("dragover", (ev) => {
          if (!ev.dataTransfer?.types?.includes(SHOT_MIME)) return;
          ev.preventDefault();
          ev.dataTransfer.dropEffect = "move";
          chip.classList.add("is-drop");
        });
        chip.addEventListener("dragleave", () => chip.classList.remove("is-drop"));
        chip.addEventListener("drop", async (ev) => {
          chip.classList.remove("is-drop");
          const id = ev.dataTransfer?.getData(SHOT_MIME);
          if (!id) return;
          ev.preventDefault();
          const store = this.store;
          if (store) await guarded(() => store.moveShot(id, null, { folder: chip.dataset.dropFolder || null }));
        });
      }
    }

    /* ── the live line over Limbo ────────────────────────────────────── */

    #bindLine(input) {
      if (!input) return;
      if (this._lineDraft != null) input.value = this._lineDraft;
      if (this._refocus?.kind === "line") {
        input.focus({ preventScroll: true });
        try { input.setSelectionRange(this._refocus.start, this._refocus.end); } catch { /* not a text input */ }
      }
      const stored = () => this.store?.limbo?.line ?? "";
      const mark = () => input.closest(".glth-w-liveline")?.classList.toggle("is-pending", input.value !== stored());
      mark();
      input.addEventListener("input", () => { this._lineDraft = input.value; mark(); });
      input.addEventListener("keydown", async (ev) => {
        if (ev.key === "Enter") {
          // Committed on Enter only: a line is on every player's screen the moment it is written.
          ev.preventDefault();
          ev.stopPropagation();
          const store = this.store;
          const text = input.value.trim();
          this._lineDraft = null;
          if (store?.inLimbo && text !== stored()) await guarded(() => store.line(text));
          else { input.value = stored(); mark(); }
        } else if (ev.key === "Escape") {
          ev.preventDefault();
          ev.stopPropagation();
          this._lineDraft = null;
          if (input.value !== stored()) { input.value = stored(); mark(); } else input.blur();
        }
      });
    }

    /* ── Deck: reorder + drop on the Reel ────────────────────────────── */

    #bindReel(reel) {
      if (!reel) return;
      const frames = () => [...reel.querySelectorAll(".glth-w-frame[data-id]:not([hidden])")];
      const marked = () => reel.querySelectorAll(".glth-w-frame, [data-slate]");
      const clearMarks = () => {
        for (const f of marked()) f.classList.remove("is-drop-before", "is-drop-after", "is-dragging", "is-drop");
        reel.classList.remove("is-drop");
      };
      /**
       * Where a drop at pointer x lands: the play index (0..n) and the folder.
       * A slate takes the entry to the end of its folder; between frames, the
       * nearest frame decides both (so the last slot of a folder is reachable).
       */
      const slot = (ev) => {
        const slate = ev.target?.closest?.("[data-slate]");
        if (slate) return { el: slate, slate: true, index: null, folder: folderOf(slate) };
        const s = dropSlot(frames(), ev.clientX, "x");
        if (!s.el) {
          const f = this.filter;
          return { el: null, index: null, folder: f === ALL ? undefined : (f || null) };
        }
        const i = Number(s.el.dataset.index);
        return { el: s.el, side: s.side, index: s.side === "before" ? i : i + 1, folder: folderOf(s.el) };
      };

      for (const f of reel.querySelectorAll(".glth-w-frame[data-id]")) {
        f.addEventListener("dragstart", (ev) => {
          ev.dataTransfer.setData(SHOT_MIME, f.dataset.id);
          ev.dataTransfer.effectAllowed = "move";
          f.classList.add("is-dragging");
        });
        f.addEventListener("dragend", clearMarks);
      }
      // A wheel over the strip walks it sideways.
      reel.addEventListener("wheel", (ev) => {
        if (ev.deltaX || !ev.deltaY || reel.scrollWidth <= reel.clientWidth) return;
        ev.preventDefault();
        reel.scrollLeft += ev.deltaY;
      }, { passive: false });
      reel.addEventListener("dragover", (ev) => {
        const internal = ev.dataTransfer?.types?.includes(SHOT_MIME);
        if (!internal && !dragLooksUseful(ev)) return;
        ev.preventDefault();
        ev.dataTransfer.dropEffect = internal ? "move" : "copy";
        for (const fr of marked()) fr.classList.remove("is-drop-before", "is-drop-after", "is-drop");
        const s = slot(ev);
        s.el?.classList.add(s.slate ? "is-drop" : s.side === "before" ? "is-drop-before" : "is-drop-after");
        reel.classList.toggle("is-drop", !internal);
      });
      reel.addEventListener("dragleave", (ev) => { if (!reel.contains(ev.relatedTarget)) clearMarks(); });
      reel.addEventListener("drop", async (ev) => {
        ev.preventDefault();
        const s = slot(ev);
        clearMarks();
        await this.#dropEntry(ev, s);
      });
    }

    /** A dropped entry is moved; anything else is read as pictures to add. */
    async #dropEntry(ev, s) {
      const store = this.store;
      if (!store) return;
      const id = ev.dataTransfer?.getData(SHOT_MIME);
      if (id) {
        const from = store.indexOf(id);
        if (from < 0) return;
        const to = s.index == null ? null : s.index > from ? s.index - 1 : s.index;
        await guarded(() => store.moveShot(id, to, { folder: s.folder }));
        return;
      }
      await this.#addPaths(await pathsFromDrop(ev), s.index, s.folder);
    }

    async #addPaths(paths, at, folder) {
      const store = this.store;
      if (!store) return;
      if (!paths?.length) { ui.notifications.warn(L("GLTH.edit.dropNothing")); return; }
      await this.#flushDraft();
      const ids = await guarded(() => store.addShots(paths.map(partialFromSrc), { at: at ?? null, folder }));
      if (ids?.length) {
        this.selectedId = ids[0];
        this._reveal = true;
        ui.notifications.info(L("GLTH.edit.added", { n: ids.length }));
      }
      this.render();
    }

    /* ── Edit: the list (select, reorder, drop, folders) ─────────────── */

    #bindList(list) {
      if (!list) return;
      const rows = () => [...list.querySelectorAll(".glth-w-row[data-id]:not([hidden])")];
      const heads = () => [...list.querySelectorAll("[data-group]:not([hidden]):not(.is-unfiled)")];
      const marked = () => list.querySelectorAll(".glth-w-row, [data-group]");
      const clearMarks = () => {
        for (const r of marked()) r.classList.remove("is-drop-before", "is-drop-after", "is-dragging", "is-drop");
        list.classList.remove("is-drop");
      };
      /** On a folder header: the end of that folder. Between rows: beside the nearest row, in its folder. */
      const slot = (ev) => {
        const head = ev.target?.closest?.("[data-group]");
        if (head) return { el: head, head: true, index: null, folder: folderOf(head) };
        const s = dropSlot(rows(), ev.clientY, "y");
        if (!s.el) return { el: null, index: null, folder: undefined };
        const i = Number(s.el.dataset.index);
        return { el: s.el, side: s.side, index: s.side === "before" ? i : i + 1, folder: folderOf(s.el) };
      };
      for (const r of list.querySelectorAll(".glth-w-row[data-id]")) {
        r.addEventListener("dragstart", (ev) => {
          ev.dataTransfer.setData(SHOT_MIME, r.dataset.id);
          ev.dataTransfer.effectAllowed = "move";
          r.classList.add("is-dragging");
        });
        r.addEventListener("dragend", clearMarks);
      }
      for (const h of list.querySelectorAll("[data-group][draggable='true']")) {
        h.addEventListener("dblclick", (ev) => {
          if (ev.target.closest("button")) return;
          ev.preventDefault();
          TheatreWindow.#onEditFolder.call(this, ev, h);
        });
        h.addEventListener("dragstart", (ev) => {
          ev.dataTransfer.setData(FOLDER_MIME, h.dataset.folder);
          ev.dataTransfer.effectAllowed = "move";
          h.classList.add("is-dragging");
        });
        h.addEventListener("dragend", clearMarks);
      }
      list.addEventListener("dragover", (ev) => {
        const types = ev.dataTransfer?.types ?? [];
        const folderDrag = types.includes(FOLDER_MIME);
        const internal = folderDrag || types.includes(SHOT_MIME);
        if (!internal && !dragLooksUseful(ev)) return;
        ev.preventDefault();
        ev.dataTransfer.dropEffect = internal ? "move" : "copy";
        for (const r of marked()) r.classList.remove("is-drop-before", "is-drop-after", "is-drop");
        if (folderDrag) {
          const s = dropSlot(heads(), ev.clientY, "y");
          s.el?.classList.add(s.side === "before" ? "is-drop-before" : "is-drop-after");
        } else {
          const s = slot(ev);
          s.el?.classList.add(s.head ? "is-drop" : s.side === "before" ? "is-drop-before" : "is-drop-after");
        }
        list.classList.toggle("is-drop", !internal);
      });
      list.addEventListener("dragleave", (ev) => { if (!list.contains(ev.relatedTarget)) clearMarks(); });
      list.addEventListener("drop", async (ev) => {
        ev.preventDefault();
        const store = this.store;
        const folderId = ev.dataTransfer?.getData(FOLDER_MIME);
        if (folderId) {
          const s = dropSlot(heads(), ev.clientY, "y");
          clearMarks();
          if (!store || !s.el) return;
          const from = store.folders.findIndex((f) => f.id === folderId);
          const at = store.folders.findIndex((f) => f.id === s.el.dataset.folder);
          if (from < 0 || at < 0) return;
          const target = s.side === "before" ? at : at + 1;
          const to = target > from ? target - 1 : target;
          if (to !== from) await guarded(() => store.moveFolder(folderId, to));
          return;
        }
        const s = slot(ev);
        clearMarks();
        await this.#dropEntry(ev, s);
      });
    }

    /* ── Edit: the draft ─────────────────────────────────────────────── */

    #bindDetail(form) {
      this._paintFocus = null;
      if (!form) return;
      form.addEventListener("submit", (ev) => { ev.preventDefault(); this.#save(); });
      const id = form.dataset.entryId;
      const kind = form.dataset.kind === "hold" ? "hold" : "shot";
      const capture = () => {
        this._draft = { id, values: patchFromForm(readForm(form), kind, this.store?.shot(id) ?? normalizeShot({})) };
        this.element.querySelector(".glth-w")?.classList.add("is-dirty");
        this.element.querySelector(`.glth-w-row[data-id="${CSS.escape(id)}"]`)?.classList.add("is-dirty");
      };
      const organise = (el) => !!el?.matches?.("[data-folder-select]");
      form.addEventListener("input", (ev) => { if (organise(ev.target)) return; this.#liveOutputs(form, ev.target); capture(); });
      form.addEventListener("change", async (ev) => {
        if (organise(ev.target)) {
          // Filing is organisation, not a draft edit: it writes now and leaves the draft alone.
          const store = this.store;
          if (store && id) await guarded(() => store.moveShot(id, null, { folder: ev.target.value || null }));
          return;
        }
        this.#liveOutputs(form, ev.target);
        capture();
        if (ev.target?.name === "src") this.#swapFocusMedia(form);
      });
      // Enter in a field saves, and Ctrl+Enter in a text area (where Enter is a new line).
      form.addEventListener("keydown", (ev) => {
        if (ev.key !== "Enter") return;
        if (ev.ctrlKey || ev.metaKey || ev.target?.matches?.("input:not([type='hidden'])")) { ev.preventDefault(); ev.stopPropagation(); this.#save(); }
      });
      this.#bindFocus(form);
      this.#bindPicDrop(form);
    }

    /** The type specimen follows the fields, without a re-render. */
    #liveOutputs(form, el) {
      const store = this.store;
      const spec = form.querySelector("[data-specimen]");
      if (!store || !spec || !["face", "title", "eyebrow", "subtitle", "line"].includes(el?.name)) return;
      const faceKey = form.elements.face?.value || store.face;
      const t = spec.querySelector("[data-spec-title]");
      const s = spec.querySelector("[data-spec-sub]");
      const l = spec.querySelector("[data-spec-line]");
      if (t) { t.setAttribute("style", faceSpecimenStyle(faceKey)); t.textContent = form.elements.title?.value || L("GLTH.edit.specimen"); }
      if (s) { s.setAttribute("style", faceSecondaryStyle(faceKey)); s.textContent = form.elements.subtitle?.value || form.elements.eyebrow?.value || ""; }
      if (l) { l.setAttribute("style", faceSecondaryStyle(faceKey)); l.textContent = form.elements.line?.value ?? ""; }
    }

    /**
     * The focus picker: the whole picture, the Focus point, and the 16:9 crop
     * the stream login frames (`coverCrop`). Click or drag to move the point.
     *
     * Bound ONCE per rendered form. A new source swaps only the media element
     * (`#swapFocusMedia`); the box keeps its one pointer listener, and the paint
     * reads whichever media is in it now.
     */
    #bindFocus(form) {
      const box = form.querySelector("[data-focus]");
      if (!box) return;
      const dot = box.querySelector("[data-focus-dot]");
      const crop = box.querySelector("[data-focus-crop]");
      const fx = form.elements["focus.x"], fy = form.elements["focus.y"];
      const mediaOf = () => box.querySelector(".glth-w-focus-media");
      const size = (m) => (m.tagName === "VIDEO" ? [m.videoWidth, m.videoHeight] : [m.naturalWidth, m.naturalHeight]);
      const paint = () => {
        const x = Number(fx.value), y = Number(fy.value);
        dot.style.left = `${x * 100}%`;
        dot.style.top = `${y * 100}%`;
        const media = mediaOf();
        const [iw, ih] = media ? size(media) : [0, 0];
        if (!(iw > 0 && ih > 0)) { crop.hidden = true; return; }
        box.style.setProperty("--glth-w-ar", String(iw / ih));
        const c = coverCrop(iw, ih, { x, y });
        crop.hidden = false;
        crop.style.left = `${c.left * 100}%`;
        crop.style.top = `${c.top * 100}%`;
        crop.style.width = `${c.width * 100}%`;
        crop.style.height = `${c.height * 100}%`;
      };
      // load / loadedmetadata do not bubble; a capturing listener on the box hears every media it will hold.
      box.addEventListener("load", paint, true);
      box.addEventListener("loadedmetadata", paint, true);
      paint();
      // A picture that was already loaded fires no load event, and may not have its size yet.
      const first = mediaOf();
      if (first?.tagName === "IMG") first.decode?.().then(paint, () => {});
      this._paintFocus = paint;

      const set = (ev) => {
        const b = box.getBoundingClientRect();
        if (!b.width || !b.height) return;
        const clamp = (v) => Math.min(1, Math.max(0, v));
        fx.value = clamp((ev.clientX - b.left) / b.width).toFixed(3);
        fy.value = clamp((ev.clientY - b.top) / b.height).toFixed(3);
        paint();
      };
      box.addEventListener("pointerdown", (ev) => {
        if (ev.button !== 0 || !mediaOf()) return;
        ev.preventDefault();
        box.setPointerCapture(ev.pointerId);
        set(ev);
        const move = (e) => set(e);
        const up = () => {
          box.removeEventListener("pointermove", move);
          box.removeEventListener("pointerup", up);
          box.removeEventListener("pointercancel", up);
          fx.dispatchEvent(new Event("change", { bubbles: true }));
        };
        box.addEventListener("pointermove", move);
        box.addEventListener("pointerup", up);
        box.addEventListener("pointercancel", up);
      });
    }

    /** The source field changed: put the new picture in the picker, keep its listeners. */
    #swapFocusMedia(form) {
      const box = form.querySelector("[data-focus]");
      if (!box) return;
      const src = form.elements.src?.value?.trim() ?? "";
      const old = box.querySelector(".glth-w-focus-media");
      box.classList.toggle("is-blank", !src);
      if (!src) { old?.remove(); this._paintFocus?.(); return; }
      const isVid = isVideoSrc(src);
      const fresh = document.createElement(isVid ? "video" : "img");
      if (isVid) Object.assign(fresh, { muted: true, loop: true, autoplay: true, playsInline: true });
      else Object.assign(fresh, { alt: "", draggable: false });
      fresh.className = "glth-w-focus-media";
      fresh.src = src;
      if (old) old.replaceWith(fresh); else box.prepend(fresh);
      this._paintFocus?.();
    }

    /** Dropping a picture onto the picker replaces this Shot's source. */
    #bindPicDrop(form) {
      const box = form.querySelector("[data-focus]");
      const input = form.elements.src;
      if (!box || !input) return;
      box.addEventListener("dragover", (ev) => {
        if (ev.dataTransfer?.types?.includes(SHOT_MIME) || !dragLooksUseful(ev)) return;
        ev.preventDefault();
        ev.stopPropagation();
        box.classList.add("is-drop");
      });
      box.addEventListener("dragleave", () => box.classList.remove("is-drop"));
      box.addEventListener("drop", async (ev) => {
        if (ev.dataTransfer?.types?.includes(SHOT_MIME)) return;
        ev.preventDefault();
        ev.stopPropagation();
        box.classList.remove("is-drop");
        const [path] = await pathsFromDrop(ev);
        if (!path) { ui.notifications.warn(L("GLTH.edit.dropNothing")); return; }
        input.value = path;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });
    }

    async #save() {
      const store = this.store ?? (this._lastStore?.scene?.id === this.sceneId && this._lastStore.enabled ? this._lastStore : null);
      const draft = this._draft;
      if (!store || !draft) return;
      this._draft = null;
      if (!store.shot(draft.id)) return;
      await guarded(() => store.updateShot(draft.id, draft.values));
    }

    /** Save a dirty draft before the selection moves, the view changes or the window closes. */
    async #flushDraft() {
      if (this._draft) await this.#save();
    }

    /* ── the scene's defaults: write on change ───────────────────────── */

    #bindConfig(form) {
      if (!form) return;
      form.addEventListener("submit", (ev) => ev.preventDefault());
      form.addEventListener("change", async (ev) => {
        const store = this.store;
        if (!store || !ev.target?.name) return;
        const f = readForm(form);
        const holdSec = Number(f.hold);
        await guarded(() => store.setConfig({
          style: f.style,
          face: f.face || null,
          hold: Number.isFinite(holdSec) && String(f.hold ?? "").trim() !== "" ? holdSec * 1000 : store.config.hold,
          tag: !!f.tag,
        }));
      });
    }

    /* ── store and scene ─────────────────────────────────────────────── */

    _onStoreChange(store) {
      // The entry the GM had cued just went on air: cue the one after it.
      if (store && view === "deck") {
        const was = this._anchor;
        const now = anchorId(store.state);
        if (now && now !== was && selection.get(this.sceneId) === now) {
          const next = store.shots[store.indexOf(now) + 1];
          if (next) { this.selectedId = next.id; this._reveal = true; }
        }
        this._anchor = now;
      }
      this._scheduleRender();
    }

    /** The window follows the GM to another scene: nothing typed for the old one comes along. */
    _onSceneChanged() {
      const store = this._lastStore;
      const draft = this._draft;
      this._draft = null;
      this._lineDraft = null;
      this._anchor = null;
      this._reveal = true;
      settingsOpen = false;
      if (draft && store?.enabled && store.shot(draft.id)) guarded(() => store.updateShot(draft.id, draft.values));
      this._lastStore = null;
    }

    async close(options = {}) {
      // Save BEFORE the base tears down its hooks and the element goes away.
      await this.#flushDraft();
      return super.close(options);
    }

    _onClose(options) {
      if (this._onResize) window.removeEventListener("resize", this._onResize);
      this._onResize = null;
      settingsOpen = false;
      super._onClose(options);
    }

    /** Bring the window to one entry: cued in the Deck, or open in Edit. */
    async showEntry(shotId, { edit = false } = {}) {
      const store = this.store;
      if (edit !== (view === "edit") || (shotId && shotId !== this.selectedId)) await this.#flushDraft();
      if (store) {
        view = edit ? "edit" : "deck";
        if (shotId && store.shot(shotId)) this.selectedId = shotId;
        if (shotId || edit) collapsed = false;
      }
      this._reveal = true;
      await this.render({ force: true });
    }

    /** Put an entry on air: cut to a Shot, or go to a Prepared Hold. */
    async #go(id) {
      const store = this.store;
      if (!store || !id) { ui.notifications.info(L("GLTH.deck.nothingCued")); return; }
      const style = goStyle || null;
      const cue = await guarded(() => store.play(id, { style }));
      // The override is for one Go.
      if (cue && goStyle) { goStyle = ""; if (this.rendered) this.render(); }
    }

    /* ── actions ─────────────────────────────────────────────────────── */

    static async #onStart() {
      const scene = this.scene;
      const mod = storeModule();
      if (!scene || !mod?.TheatreStore) return;
      let ok = false;
      try {
        ok = await mod.TheatreStore.start(scene);
      } catch (err) {
        console.error("GLUniverse Suite | theatre start", err);
      }
      if (!ok) { ui.notifications.error(L("GLTH.notify.sceneFailed")); return; }
      view = "deck";
      collapsed = false;
      writePrefs();
      ui.notifications.info(L("GLTH.notify.started", { name: scene.name }));
      this.render();
    }

    static async #onStop() {
      const store = this.store;
      if (!store) return;
      const name = store.scene?.name ?? "";
      const ok = await confirmDialog(L("GLTH.app.stopTitle"), L("GLTH.app.stopBody", { name: escapeHTML(name) }));
      if (!ok || !this.store) return;
      await this.#flushDraft();
      settingsOpen = false;
      const done = await guarded(() => this.store.stop());
      if (done) ui.notifications.info(L("GLTH.notify.stopped", { name }));
      else if (done === false) ui.notifications.error(L("GLTH.notify.sceneFailed"));
      this.render();
    }

    static async #onView(event, target) {
      const to = target.dataset.view === "edit" ? "edit" : "deck";
      if (to === view) return;
      await this.#flushDraft();
      view = to;
      collapsed = false;
      settingsOpen = false;
      this._reveal = true;
      this.render();
    }

    static #onCollapse() {
      collapsed = !collapsed;
      settingsOpen = false;
      writePrefs();
      this.render();
    }

    static #onSettings() {
      settingsOpen = !settingsOpen;
      this.render();
    }

    static async #onSelect(event, target) {
      const id = target.closest("[data-id]")?.dataset.id;
      if (!id || id === this.selectedId) return;
      await this.#flushDraft();
      this.selectedId = id;
      if (view === "deck") this._refocus = { kind: "reel" };
      this.render();
    }

    static #onFilter(event, target) {
      const v = target.closest("[data-folder-filter]")?.dataset.folderFilter;
      if (v === undefined) return;
      // A second click on the active folder goes back to the whole Reel.
      this.filter = v === this.filter && v !== ALL ? ALL : v;
      this.#applyFilter();
      this.element?.querySelector("[data-reel]")?.scrollTo({ left: 0 });
    }

    static async #onGo() { await this.#go(this.selectedId); }
    static async #onPrev() { const s = this.store; if (s) await guarded(() => s.prev()); }
    static async #onNext() { const s = this.store; if (s) await guarded(() => s.next()); }
    static async #onReannounce() { const s = this.store; if (s) await guarded(() => s.reannounce()); }
    static async #onReturn() { const s = this.store; if (s) await guarded(() => s.ret()); }

    static async #onHold() {
      const s = this.store;
      if (!s) return;
      const style = goStyle || null;
      const cue = await guarded(() => s.hold(null, { style }));
      if (cue && goStyle) { goStyle = ""; if (this.rendered) this.render(); }
    }

    static async #onAddShot() {
      const path = await pickFile();
      if (!path || !this.store) return;
      const sel = this.store.shot(this.selectedId);
      const at = sel ? this.store.indexOf(sel.id) + 1 : null;
      await this.#addPaths([path], at, sel ? sel.folder : undefined);
    }

    /** A Prepared Hold, placed after the selected entry and opened with the caret in its line. */
    static async #onAddHold() {
      const store = this.store;
      if (!store) return;
      await this.#flushDraft();
      const sel = store.shot(this.selectedId);
      const at = sel ? store.indexOf(sel.id) + 1 : null;
      const id = await guarded(() => store.addHold({ line: "", at, ...(sel ? { folder: sel.folder } : {}) }));
      if (typeof id === "string") {
        this.selectedId = id;
        this._reveal = true;
        this._focusLine = true;
      }
      this.render();
    }

    static async #onImportFolder() {
      const picked = await pickFolder();
      if (!picked || !this.store) return;
      let paths = [];
      try {
        paths = await browseMedia(picked);
      } catch (err) {
        console.error("GLUniverse Suite | theatre import folder", err);
        ui.notifications.error(L("GLTH.edit.importFailed"));
        return;
      }
      if (!paths.length) { ui.notifications.warn(L("GLTH.edit.importEmpty", { path: picked.path })); return; }
      // A directory arrives as a folder of its own, named after it.
      const store = this.store;
      if (!store) return;
      const folder = await guarded(() => store.addFolder({ name: folderNameFromPath(picked.path) || L("GLTH.folders.untitled") }));
      await this.#addPaths(paths, null, typeof folder === "string" ? folder : undefined);
    }

    static async #onDuplicate(event, target) {
      const store = this.store;
      const id = target.closest("[data-id]")?.dataset.id ?? this.selectedId;
      if (!store || !id) return;
      await this.#flushDraft();
      const newId = await guarded(() => store.duplicateShot(id));
      if (typeof newId === "string") { this.selectedId = newId; this._reveal = true; }
      this.render();
    }

    static async #onRemove(event, target) {
      const store = this.store;
      const id = target.closest("[data-id]")?.dataset.id ?? this.selectedId;
      const entry = id ? store?.shot(id) : null;
      if (!entry) return;
      const hold = isHold(entry);
      const name = hold ? entry.line || L("GLTH.deck.noLine") : entry.title || entry.eyebrow || entry.subtitle || L("GLTH.app.untitled");
      const ok = await confirmDialog(L(hold ? "GLTH.edit.removeHoldTitle" : "GLTH.edit.removeTitle"), L(hold ? "GLTH.edit.removeHoldBody" : "GLTH.edit.removeBody", { name: escapeHTML(name) }));
      if (!ok || !this.store) return;
      if (this._draft?.id === id) this._draft = null;
      const i = store.indexOf(id);
      await guarded(() => this.store.removeShot(id));
      if (selection.get(this.sceneId) === id) this.selectedId = this.store?.shots[Math.max(0, i - 1)]?.id ?? null;
      this.render();
    }

    static async #onAddFolder() {
      if (!this.store) return;
      const data = await promptFolder();
      if (!data || !this.store) return;
      await guarded(() => this.store.addFolder(data));
    }

    static async #onEditFolder(event, target) {
      const id = target.closest("[data-group]")?.dataset.folder;
      const folder = id ? this.store?.folder(id) : null;
      if (!folder) return;
      const data = await promptFolder(folder);
      if (!data || !this.store) return;
      await guarded(() => this.store.updateFolder(id, data));
    }

    static async #onRemoveFolder(event, target) {
      const id = target.closest("[data-group]")?.dataset.folder;
      const store = this.store;
      const folder = id ? store?.folder(id) : null;
      if (!folder) return;
      const n = store.shots.filter((s) => s.folder === id).length;
      const name = escapeHTML(folder.name || L("GLTH.folders.untitled"));
      const ok = await confirmDialog(L("GLTH.folders.removeTitle"), L("GLTH.folders.removeBody", { name, n }));
      if (!ok || !this.store) return;
      shutSet(this.sceneId).delete(id);
      await guarded(() => this.store.removeFolder(id));
    }

    static #onToggleFolder(event, target) {
      const id = target.closest("[data-group]")?.dataset.folder;
      if (id === undefined || query) return;
      const set = shutSet(this.sceneId);
      if (set.has(id)) set.delete(id); else set.add(id);
      this.#applyFilter();
    }

    static async #onBrowseSrc() {
      const input = this.element.querySelector("form[data-entry-form]")?.elements.src;
      if (!input) return;
      const path = await pickFile(input.value);
      if (!path) return;
      input.value = path;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }

    static #onResetFocus() {
      const form = this.element.querySelector("form[data-entry-form]");
      const fx = form?.elements["focus.x"], fy = form?.elements["focus.y"];
      if (!fx || !fy) return;
      fx.value = "0.5";
      fy.value = "0.5";
      this._paintFocus?.();
      fx.dispatchEvent(new Event("change", { bubbles: true }));
    }

    static async #onSave() { await this.#save(); }

    static #onRevert() {
      this._draft = null;
      this.render();
    }

    /** Play this: the draft is saved first, so what goes on air is what the form says. */
    static async #onPlayThis() {
      const store = this.store;
      const id = this.selectedId;
      if (!store || !id) return;
      await this.#flushDraft();
      await guarded(() => store.play(id));
    }

    static async #onCaptureGrade() {
      const store = this.store;
      const id = this.selectedId;
      if (!store || !id || !stageEnabled()) return;
      const ok = await guarded(() => store.captureStageGrade(id));
      if (ok) ui.notifications.info(L("GLTH.edit.gradeCaptured"));
    }

    static async #onResampleGrade() {
      const store = this.store;
      const id = this.selectedId;
      if (!store || !id || !stageEnabled()) return;
      const ok = await guarded(() => store.resampleStageGrade(id));
      if (ok) ui.notifications.info(L("GLTH.edit.gradeResampled"));
    }

    static async #onClearGrade() {
      const store = this.store;
      const id = this.selectedId;
      if (!store || !id) return;
      await guarded(() => store.updateShot(id, { grade: null }));
    }
  };

  return _Window;
}

const instance = () => globalThis.foundry?.applications?.instances?.get(WINDOW_ID) ?? null;

export const isWindowOpen = () => !!instance();

/**
 * Open the Theatre window on the viewed scene (GM only). With `shotId` the
 * entry is cued in the Deck; with `edit` the window opens in Edit on it. On a
 * scene without Theatre it offers Start.
 */
export async function openWindow({ shotId = null, edit = false } = {}) {
  if (!game.user?.isGM || !globalThis.canvas?.scene) return null;
  readPrefs();
  await loadStore();
  if (!_sceneSetup) {
    try { _sceneSetup = await import("../scene-setup.mjs"); } catch { _sceneSetup = {}; }
  }
  const existing = instance();
  if (existing) {
    existing._onSceneSwitch();
    await existing.showEntry(shotId, { edit });
    return existing;
  }
  const store = currentStore();
  if (store) {
    if (edit) view = "edit";
    else if (shotId) view = "deck";
    if (shotId && store.shot(shotId)) selection.set(store.scene.id, shotId);
    if (shotId || edit) collapsed = false;
  }
  const Cls = WindowApp();
  const app = new Cls();
  await app.render({ force: true });
  return app;
}

export function closeWindow() {
  return instance()?.close() ?? null;
}

export function toggleWindow() {
  return instance() ? closeWindow() : openWindow();
}
