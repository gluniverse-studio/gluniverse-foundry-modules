/**
 * Cutscene — the builder window (GMs who see the truth).
 *
 * An ApplicationV2 built in a memoised factory, never at module scope: this
 * folder has to stay importable under plain Node (the check), where `foundry`
 * does not exist. No template: it renders the pure `builderView` to a string,
 * which the preview draws too.
 *
 * Every edit saves on `change` through store.mjs; there is no Save button.
 * Every `data-action` the view draws has a branch in `onAction` below
 * (tools/cutscene-check.mjs pins it).
 */

import { warn } from "../../../core/const.mjs";
import { isStreamLogin, seesTruth } from "../../../core/gm-authority.mjs";
import { HOOK_LIBRARY, HOOK_RUN } from "../constants.mjs";
import { clamp01, escapeHTML } from "../../../core/util.mjs";
import {
  addPanels, createCutscene, deleteCutscene, deletePanel, duplicateCutscene, movePanel,
  readLibrary, updateCutscene, updatePanel,
} from "../store.mjs";
import { api as runtime, panic, play } from "../runtime.mjs";
import { audienceWords, builderView } from "./builder-view.mjs";

const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

/** Players and the stream login, for the audience chips. */
export function people() {
  return game.users.contents
    .filter((u) => !u.isGM || isStreamLogin(u))
    .map((u) => {
      const stream = isStreamLogin(u);
      const ch = u.character?.name ?? null;
      return { id: u.id, stream, label: stream ? t("GLCUT.audience.stream") : ch ? `${ch} · ${u.name}` : u.name, short: ch ?? u.name };
    });
}

/** A picture path out of anything dropped on the builder: the FilePicker, a Tile, a URL. */
export function srcFromDrop(dt) {
  const text = dt?.getData?.("text/plain") ?? "";
  try {
    const d = JSON.parse(text);
    const src = d?.src ?? d?.texture?.src ?? d?.path ?? d?.img ?? null;
    if (typeof src === "string" && src) return src;
  } catch { /* not JSON */ }
  const uri = (dt?.getData?.("text/uri-list") || text || "").split(/\r?\n/).find((l) => l && !l.startsWith("#"));
  return uri && /^(https?:|\/|[\w-]+\/)/.test(uri.trim()) ? uri.trim() : null;
}

function filePicker(type, current, callback) {
  const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
  if (!FP) return;
  new FP({ type, current: current || "", callback }).render(true);
}

let _Builder = null;
let _instance = null;

export function BuilderApp() {
  if (_Builder) return _Builder;
  const { ApplicationV2 } = foundry.applications.api;

  _Builder = class CutsceneBuilder extends ApplicationV2 {
    static DEFAULT_OPTIONS = {
      id: "glcut-builder",
      classes: ["glcut-app", "gl-type"],
      tag: "section",
      window: { title: "GLCUT.builder.windowTitle", icon: "fa-solid fa-film", resizable: true },
      position: { width: 920, height: 720 },
    };

    selectedId = null;
    panelId = null;
    _hooks = [];
    _raf = 0;

    get selected() {
      const list = readLibrary();
      const c = list.find((x) => x.id === this.selectedId) ?? list[0] ?? null;
      this.selectedId = c?.id ?? null;
      return c;
    }

    async _prepareContext() {
      const list = readLibrary();
      const ppl = people();
      const selected = this.selected;
      if (selected && !selected.panels.some((p) => p.id === this.panelId)) this.panelId = selected.panels[0]?.id ?? null;
      return {
        list: list.map((c) => ({ id: c.id, name: c.name, count: c.panels.length, who: audienceWords(c.audience, ppl, t).join(" · ") })),
        selected,
        panelId: this.panelId,
        people: ppl,
        playing: runtime.current,
        t,
      };
    }

    async _renderHTML(context) { return builderView(context); }

    _replaceHTML(result, content) {
      const keep = new Map();
      content.querySelectorAll("[data-keep-scroll]").forEach((n) => keep.set(n.dataset.keepScroll, [n.scrollLeft, n.scrollTop]));
      const focus = content.querySelector(":focus");
      content.innerHTML = result;
      content.querySelectorAll("[data-keep-scroll]").forEach((n) => {
        const at = keep.get(n.dataset.keepScroll);
        if (at) [n.scrollLeft, n.scrollTop] = at;
      });
      if (focus?.name) content.querySelector(`[name="${CSS.escape(focus.name)}"]`)?.focus({ preventScroll: true });
    }

    async _onFirstRender(context, options) {
      await super._onFirstRender(context, options);
      const on = (name, fn) => this._hooks.push([name, Hooks.on(name, fn)]);
      on(HOOK_LIBRARY, () => this._schedule());
      on(HOOK_RUN, () => this._schedule());
      on("updateUser", () => this._schedule());
      const el = this.element;
      el.addEventListener("click", (e) => {
        const b = e.target.closest("[data-action]");
        if (!b || b.disabled || !el.contains(b)) return;
        this.onAction(b.dataset.action, b, e).catch((err) => warn(`cutscene | ${b.dataset.action} failed`, err));
      });
      el.addEventListener("change", (e) => {
        const f = e.target;
        if (!f?.name) return;
        this.onField(f.name, f.value).catch((err) => warn(`cutscene | saving ${f.name} failed`, err));
      });
      el.addEventListener("dragover", (e) => {
        if (e.target.closest("[data-drop]")) { e.preventDefault(); e.target.closest("[data-drop]").classList.add("is-drop"); }
      });
      el.addEventListener("dragleave", (e) => e.target.closest?.("[data-drop]")?.classList.remove("is-drop"));
      el.addEventListener("drop", (e) => {
        const zone = e.target.closest("[data-drop]");
        if (!zone) return;
        e.preventDefault();
        zone.classList.remove("is-drop");
        const src = srcFromDrop(e.dataTransfer);
        if (src) this.onDrop(zone.dataset.drop, src).catch((err) => warn("cutscene | drop failed", err));
      });
    }

    _onClose(options) {
      super._onClose(options);
      for (const [name, id] of this._hooks) Hooks.off(name, id);
      this._hooks = [];
      if (this._raf) cancelAnimationFrame(this._raf);
      this._raf = 0;
      if (_instance === this) _instance = null;
    }

    _schedule() {
      if (this._raf) return;
      this._raf = requestAnimationFrame(() => { this._raf = 0; if (this.rendered) this.render(); });
    }

    /* ── edits ─────────────────────────────────────────────────────── */

    async onField(name, value) {
      const c = this.selected;
      if (!c) return;
      if (name === "name") return updateCutscene(c.id, (x) => ({ ...x, name: value }));
      if (name === "sound") return updateCutscene(c.id, (x) => ({ ...x, sound: value.trim() ? { src: value.trim(), volume: x.sound?.volume ?? 0.8 } : null }));
      if (!this.panelId) return;
      if (name === "seconds") return updatePanel(c.id, this.panelId, (p) => ({ ...p, seconds: Number(value) || 0 }));
      if (["src", "eyebrow", "title", "line"].includes(name)) return updatePanel(c.id, this.panelId, (p) => ({ ...p, [name]: name === "src" ? value.trim() : value }));
      return null;
    }

    async onDrop(zone, src) {
      const c = this.selected;
      if (!c) return;
      const p = c.panels.find((x) => x.id === this.panelId);
      if (zone === "panel" && p && !p.src) return updatePanel(c.id, p.id, (x) => ({ ...x, src }));
      const [id] = await addPanels(c.id, [src], this.panelId);
      if (id) this.panelId = id;
      return this._schedule();
    }

    async onAction(action, btn, event) {
      const c = this.selected;
      const pid = this.panelId;
      const toggle = (fn) => c && updateCutscene(c.id, (x) => { fn(x.audience); return x; });
      switch (action) {
        case "select": this.selectedId = btn.dataset.id; this.panelId = null; return this._schedule();
        case "new": {
          const n = await createCutscene(t("GLCUT.builder.newName", { n: readLibrary().length + 1 }));
          this.selectedId = n.id; this.panelId = null;
          return this._schedule();
        }
        case "duplicate": { const d = c && await duplicateCutscene(c.id, t("GLCUT.builder.copySuffix")); if (d) this.selectedId = d.id; return this._schedule(); }
        case "delete": {
          if (!c) return null;
          const ok = await foundry.applications.api.DialogV2.confirm({
            window: { title: t("GLCUT.builder.delete") },
            content: `<p>${escapeHTML(t("GLCUT.builder.deleteConfirm", { name: c.name || t("GLCUT.untitled") }))}</p>`,
          });
          if (ok) { await deleteCutscene(c.id); this.selectedId = null; }
          return this._schedule();
        }
        case "panel": this.panelId = btn.dataset.panel; return this._schedule();
        case "add": return c && filePicker("imagevideo", "", (path) => this.onDrop("strip", path));
        case "browse": {
          const p = c?.panels.find((x) => x.id === pid);
          return p && filePicker("imagevideo", p.src, (path) => updatePanel(c.id, p.id, (x) => ({ ...x, src: path })));
        }
        case "browse-sound": return c && filePicker("audio", c.sound?.src, (path) => updateCutscene(c.id, (x) => ({ ...x, sound: { src: path, volume: x.sound?.volume ?? 0.8 } })));
        case "length": return c && pid && updatePanel(c.id, pid, (p) => ({ ...p, seconds: Number(btn.dataset.seconds) || 0 }));
        case "move": return c && pid && updatePanel(c.id, pid, (p) => ({ ...p, move: { ...p.move, kind: btn.dataset.move } }));
        case "dir": return c && pid && updatePanel(c.id, pid, (p) => ({ ...p, move: { ...p.move, dir: btn.dataset.dir } }));
        case "focus": {
          const pic = btn.querySelector("img, video");
          if (!c || !pid || !pic) return null;
          const r = pic.getBoundingClientRect();
          const x = clamp01((event.clientX - r.left) / r.width);
          const y = clamp01((event.clientY - r.top) / r.height);
          return updatePanel(c.id, pid, (p) => ({ ...p, focus: { x, y } }));
        }
        case "panel-left": return c && pid && movePanel(c.id, pid, -1);
        case "panel-right": return c && pid && movePanel(c.id, pid, 1);
        case "panel-delete": {
          if (!c || !pid) return null;
          const i = c.panels.findIndex((p) => p.id === pid);
          await deletePanel(c.id, pid);
          this.panelId = c.panels[i + 1]?.id ?? c.panels[i - 1]?.id ?? null;
          return this._schedule();
        }
        case "aud-everyone": return toggle((a) => { a.everyone = !a.everyone; });
        case "aud-stream": return toggle((a) => { a.stream = !a.stream; });
        case "aud-user": return toggle((a) => {
          const id = btn.dataset.user;
          a.users = a.users.includes(id) ? a.users.filter((x) => x !== id) : [...a.users, id];
        });
        case "preview": return c && play(c, { preview: true });
        case "play": return c && play(c);
        case "panic": return panic();
        default: return null;
      }
    }
  };
  return _Builder;
}

export function openBuilder({ cutsceneId = null } = {}) {
  if (!seesTruth(game.user)) return null;
  const App = BuilderApp();
  if (!_instance) _instance = new App();
  if (cutsceneId) _instance.selectedId = cutsceneId;
  _instance.render({ force: true });
  return _instance;
}

export function toggleBuilder() {
  if (_instance?.rendered) { _instance.close(); return null; }
  return openBuilder();
}
