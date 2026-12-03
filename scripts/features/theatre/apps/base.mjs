/**
 * Theatre window — the shared ApplicationV2 base.
 *
 * Built in a memoised factory, never at module scope: this folder has to stay
 * importable under plain Node (check tools) where `foundry` does not exist.
 *
 * The window FOLLOWS the viewed scene (`sceneId` is always `canvas.scene`'s),
 * and it renders on a scene without Theatre too, where it offers Start. It
 * reads that scene's store fresh on every render (`this.store`, null while
 * Theatre is not running there), re-renders on the store's change hook and on
 * any update of the viewed scene (Start and Stop are scene updates), and closes
 * only when there is no scene to view.
 *
 * Hooks are registered in `_onFirstRender` and removed in `_onClose`, so a
 * closed window leaves nothing listening.
 *
 * No templates: the window renders a pure view module to a string
 * (`_renderView`), which the preview page renders too. A re-render keeps every
 * column marked `data-keep-scroll` where the GM left it.
 */

import { currentStore, storeModule } from "./shared.mjs";

let _Base = null;

const viewedSceneId = () => globalThis.canvas?.scene?.id ?? null;

export function TheatreAppBase() {
  if (_Base) return _Base;
  const { ApplicationV2 } = foundry.applications.api;

  _Base = class TheatreApp extends ApplicationV2 {
    /** The viewed scene's id. */
    sceneId = null;
    _hooks = [];
    _raf = 0;

    constructor(options = {}) {
      super(options);
      this.sceneId = viewedSceneId();
    }

    /** The viewed scene (with or without Theatre), or null. */
    get scene() {
      const scene = globalThis.canvas?.scene ?? null;
      return scene && scene.id === this.sceneId ? scene : null;
    }

    /** The store for the viewed scene, only while Theatre runs on it. */
    get store() {
      const s = currentStore();
      return s && s.scene?.id === this.sceneId ? s : null;
    }

    async _onFirstRender(context, options) {
      await super._onFirstRender(context, options);
      const mod = storeModule();
      const on = (name, fn) => this._hooks.push([name, Hooks.on(name, fn)]);
      if (mod?.HOOK_CHANGED) {
        on(mod.HOOK_CHANGED, (store, detail) => {
          if (!store || store.scene?.id === this.sceneId) this._onStoreChange(store, detail);
        });
      }
      on("canvasReady", () => this._onSceneSwitch());
      // Start and Stop are plain scene updates: the window turns into the Deck, or back into Start.
      on("updateScene", (scene) => { if (scene?.id === this.sceneId) this._onStoreChange(this.store, null); });
      on("deleteScene", (scene) => { if (scene?.id === this.sceneId && !viewedSceneId()) this.close(); });
    }

    /** The markup for a prepared context. */
    _renderView() { return ""; }

    async _renderHTML(context) {
      return this._renderView(context);
    }

    _replaceHTML(result, content) {
      const keep = new Map();
      content.querySelectorAll("[data-keep-scroll]").forEach((n) => keep.set(n.dataset.keepScroll, [n.scrollLeft, n.scrollTop]));
      // A named field keeps focus across the swap: a re-render caused by someone
      // else's write must not take the caret out of the form.
      const focus = content.querySelector(":focus");
      const caret = focus && "selectionStart" in focus ? (() => { try { return [focus.selectionStart, focus.selectionEnd]; } catch { return null; } })() : null;
      content.innerHTML = result;
      content.querySelectorAll("[data-keep-scroll]").forEach((n) => {
        const at = keep.get(n.dataset.keepScroll);
        if (at) [n.scrollLeft, n.scrollTop] = at;
      });
      if (focus?.name) {
        const again = content.querySelector(`${focus.tagName}[name="${CSS.escape(focus.name)}"]`);
        again?.focus({ preventScroll: true });
        if (again && caret && caret[0] != null) { try { again.setSelectionRange(caret[0], caret[1]); } catch { /* not a text field */ } }
      }
    }

    _onClose(options) {
      super._onClose(options);
      for (const [name, id] of this._hooks) Hooks.off(name, id);
      this._hooks = [];
      if (this._raf) cancelAnimationFrame(this._raf);
      this._raf = 0;
    }

    /** The viewed scene's Theatre data changed (or Theatre started or stopped on it). */
    _onStoreChange() { this._scheduleRender(); }

    /** The viewed scene changed: follow it, or close when there is none. */
    _onSceneSwitch() {
      const id = viewedSceneId();
      if (!id) { this.close(); return; }
      if (id !== this.sceneId) {
        const from = this.sceneId;
        this.sceneId = id;
        this._onSceneChanged(from, id);
      }
      this._scheduleRender();
    }

    /** Hook for the window: the scene it follows is now another one. */
    _onSceneChanged() {}

    /** Coalesce bursts of changes into one render per frame. */
    _scheduleRender() {
      if (this._raf) return;
      this._raf = requestAnimationFrame(() => {
        this._raf = 0;
        if (this.rendered) this.render();
      });
    }
  };

  return _Base;
}
