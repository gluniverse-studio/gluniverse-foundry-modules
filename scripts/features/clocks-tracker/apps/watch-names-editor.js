/**
 * GM Watch-name editor: rename the six Watches of the day (ADR 0016) used
 * throughout the HUD. Writes to the world `watchNames` setting; a blank field
 * falls back to that Watch's default name (Angry's: Dawn, Morning, Midday,
 * Afternoon, Dusk, Midnight).
 */

import { MODULE_ID, SETTINGS, WATCHES } from "../const.js";
import { HOURS_PER_WATCH, WATCH_START_HOUR } from "../time-math.js";
import { GlctHud } from "./hud.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const hh = (h) => String(h % 24).padStart(2, "0");

export class WatchNamesEditor extends HandlebarsApplicationMixin(ApplicationV2) {
  static instance = null;

  static async show() {
    if (!game.user.isGM) return;
    if (!this.instance) this.instance = new this();
    await this.instance.render(true);
    return this.instance;
  }

  static DEFAULT_OPTIONS = {
    id: "glct-watch-names-editor",
    classes: ["glct", "glct-caledit", "glct-watchedit"],
    tag: "form",
    window: { title: "GLCT.watchNames.title", icon: "fa-solid fa-user-clock", resizable: false },
    position: { width: 460, height: "auto" },
    actions: {
      resetNames: WatchNamesEditor.prototype._onReset,
      saveNames: WatchNamesEditor.prototype._onSave
    }
  };

  static PARTS = { main: { template: `modules/${MODULE_ID}/templates/clocks-tracker/watch-names-editor.hbs` } };

  /** The GM's stored names (blank where a Watch keeps its default). */
  _stored() {
    let stored = null;
    try { stored = game.settings.get(MODULE_ID, SETTINGS.watchNames); } catch { /* ignore */ }
    return Array.isArray(stored) && stored.length === WATCHES.length ? stored : [];
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const stored = this._stored();
    const rows = WATCHES.map((w, i) => {
      const from = WATCH_START_HOUR + i * HOURS_PER_WATCH;
      return {
        index: i,
        key: w.key,
        span: `${hh(from)}–${hh(from + HOURS_PER_WATCH)}`,
        light: game.i18n.localize(`GLCT.light.${w.light}`),
        value: typeof stored[i] === "string" ? stored[i] : "",
        placeholder: game.i18n.localize(`GLCT.watch.${w.key}`)
      };
    });
    return Object.assign(context, { rows });
  }

  async _onReset() {
    await game.settings.set(MODULE_ID, SETTINGS.watchNames, []);
    GlctHud.refreshState();
    ui.notifications.info(game.i18n.localize("GLCT.watchNames.reset"));
    this.render();
  }

  async _onSave() {
    const names = WATCHES.map((_, i) => {
      const input = this.element.querySelector(`[name=watch-${i}]`);
      return (input?.value ?? "").trim();
    });
    await game.settings.set(MODULE_ID, SETTINGS.watchNames, names.some(Boolean) ? names : []);
    GlctHud.refreshState();
    ui.notifications.info(game.i18n.localize("GLCT.watchNames.saved"));
    this.render();
  }
}

/** Register the settings menu that opens this editor. */
export function registerWatchNamesMenu() {
  game.settings.registerMenu(MODULE_ID, "ct.watchNamesEditor", {
    name: "GLCT.watchNames.title",
    label: "GLCT.watchNames.label",
    hint: "GLCT.watchNames.hint",
    icon: "fa-solid fa-user-clock",
    type: WatchNamesEditor,
    restricted: true
  });
}
