/**
 * GLUniverse Suite — the Interface Scale window.
 *
 * One slider for the whole suite (core.uiScale) and one for every running
 * feature that draws something on screen (core.uiScaleFeatures). A feature is
 * drawn at the global scale times its own factor, so the global slider still
 * moves everything together and a feature's slider only fine-tunes it.
 *
 * Dragging a slider previews live (applyUiScale with the unsaved scales);
 * letting go saves. Both settings are per-client, so every user can open it.
 *
 * Drawn in Foundry's own form vocabulary, like the Control Center that opens
 * it, and left out of SCALE_SURFACES on purpose: it hosts the sliders, and must
 * not resize under the cursor. Built without a template, and it never
 * re-renders on interaction, so the scroll position survives a drag.
 */

import { SUITE_ID, SETTING_UI_SCALE, SETTING_UI_SCALE_FEATURES } from "./const.mjs";
import { Suite } from "./registry.mjs";
import {
  SCALED_FEATURES, UI_SCALE_MIN, UI_SCALE_MAX, FEATURE_SCALE_MIN, FEATURE_SCALE_MAX, SCALE_STEP,
  applyUiScale, rescaleWindows, currentScales, effectiveScale, sanitizeFactors, clampGlobalScale, defaultFactor,
} from "./ui-scale.mjs";

const { ApplicationV2 } = foundry.applications.api;

const T = (k, fallback) => {
  const s = game.i18n.localize(k);
  return s === k ? fallback ?? k : s;
};
const F = (k, data) => game.i18n.format(k, data);

const icon = (cls) => {
  const i = document.createElement("i");
  i.className = cls;
  i.inert = true;
  return i;
};

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};

const percent = (v) => `${Math.round(v * 100)}%`;
const GLOBAL = "global";

/** The running features that have a surface to scale, in the Control Center's order. */
function listedFeatures() {
  const scaled = new Set(SCALED_FEATURES);
  return Suite.all().filter((def) => scaled.has(def.id) && Suite.enabled(def.id));
}

export class UiScaleApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "gls-ui-scale",
    classes: ["gls-ui-scale"],
    tag: "div",
    window: {
      title: "GLS.uiScale.title",
      icon: "fa-solid fa-up-right-and-down-left-from-center",
      resizable: true,
    },
    position: { width: 520, height: "auto" },
    actions: {
      resetFeature: UiScaleApp.#onResetFeature,
      resetAll: UiScaleApp.#onResetAll,
    },
  };

  /** The scales as this window shows them (saved, or mid-drag). */
  #scales = currentScales();
  /** Set while a reset moves the pickers: their change events save nothing. */
  #quiet = false;

  #picker(name, value, min, max) {
    const field = new foundry.data.fields.NumberField({ required: true, nullable: false, min, max, step: SCALE_STEP });
    return field.toInput({ name, value });
  }

  #row({ name, label, iconCls, hint, value, min, max, feature }) {
    const input = this.#picker(name, value, min, max);
    const group = foundry.applications.fields.createFormGroup({ label, hint, input, rootId: this.id });
    group.classList.add("gls-sc-row");
    group.dataset.key = name;
    if (feature) group.dataset.feature = feature;
    const labelEl = group.querySelector(":scope > label");
    if (labelEl && iconCls) labelEl.prepend(icon(`gls-sc-icon ${iconCls}`));
    const fields = group.querySelector(".form-fields");
    const out = el("output", "gls-sc-eff");
    out.setAttribute("aria-live", "off");
    fields.append(out);
    const reset = el("button", "gls-sc-reset icon");
    reset.type = "button";
    reset.dataset.action = "resetFeature";
    reset.dataset.key = name;
    reset.dataset.tooltip = T("GLS.uiScale.reset", "Reset");
    reset.setAttribute("aria-label", T("GLS.uiScale.reset", "Reset"));
    reset.append(icon("fa-solid fa-arrow-rotate-left"));
    fields.append(reset);
    return group;
  }

  async _renderHTML() {
    this.#scales = currentScales();
    const { global, factors } = this.#scales;
    const wrap = el("div", "standard-form gls-sc");
    wrap.append(el("p", "hint", T("GLS.uiScale.intro", "Size the GLUniverse Suite for your screen. Only you see these.")));

    const all = el("fieldset", "gls-sc-global");
    all.append(el("legend", null, T("GLS.uiScale.global.legend", "Everything")));
    all.append(this.#row({
      name: GLOBAL,
      label: T("GLS.config.uiScale.name", "Interface Scale"),
      iconCls: "fa-solid fa-earth-americas",
      hint: T("GLS.uiScale.global.hint", "Sizes every GLUniverse window, HUD and overlay together."),
      value: global,
      min: UI_SCALE_MIN,
      max: UI_SCALE_MAX,
    }));
    wrap.append(all);

    const features = listedFeatures();
    const per = el("fieldset", "gls-sc-features");
    per.append(el("legend", null, T("GLS.uiScale.features.legend", "Each feature")));
    per.append(el("p", "hint", T("GLS.uiScale.features.hint", "Fine-tune one feature on top of the Interface Scale. 100% follows it exactly.")));
    const list = el("div", "gls-sc-list scrollable");
    for (const def of features) {
      list.append(this.#row({
        name: def.id,
        feature: def.id,
        label: T(def.title, def.id),
        iconCls: def.icon ?? "fa-solid fa-cube",
        value: factors[def.id] ?? 1,
        min: FEATURE_SCALE_MIN,
        max: FEATURE_SCALE_MAX,
      }));
    }
    if (!features.length) list.append(el("p", "hint", T("GLS.uiScale.features.none", "No running feature draws anything to scale.")));
    per.append(list);
    per.append(el("p", "hint", T("GLS.uiScale.features.offNote", "Features that are switched off are not listed.")));
    wrap.append(per);

    const foot = el("footer", "form-footer");
    const resetAll = el("button");
    resetAll.type = "button";
    resetAll.dataset.action = "resetAll";
    resetAll.append(icon("fa-solid fa-arrow-rotate-left"), el("span", null, T("GLS.uiScale.resetAll", "Reset all to 100%")));
    foot.append(resetAll);
    wrap.append(foot);

    this.#refreshReadouts(wrap);
    return wrap;
  }

  _replaceHTML(result, content) {
    content.replaceChildren(result);
  }

  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    // A drag previews; the picker's own change (on release) saves.
    this.element?.addEventListener("input", (event) => {
      const picker = event.target.closest?.("range-picker");
      if (picker?.name) this.#preview(picker.name, picker.value);
    });
    this.element?.addEventListener("change", (event) => {
      const picker = event.target;
      if (this.#quiet || picker?.tagName !== "RANGE-PICKER" || !picker.name) return;
      this.#save(picker.name, picker.value);
    });
  }

  /** Leaving with a drag unsaved puts the saved scales back. */
  _onClose(options) {
    super._onClose?.(options);
    applyUiScale();
    rescaleWindows();
  }

  /* ------------------------------- the scales ------------------------------ */

  #next(name, value) {
    const global = this.#scales.global;
    const factors = { ...this.#scales.factors };
    if (name === GLOBAL) return { global: clampGlobalScale(value), factors };
    factors[name] = Number(value);
    return { global, factors: sanitizeFactors(factors) };
  }

  // HUDs follow a drag live; windows wait for the release. Foundry clamps and
  // stores a window's size and offsets on every setPosition, so a window
  // rescaled each frame of a drag up and back down keeps the clamped size.
  #preview(name, value) {
    this.#scales = this.#next(name, value);
    applyUiScale(this.#scales);
    this.#refreshReadouts();
  }

  async #save(name, value) {
    this.#scales = this.#next(name, value);
    this.#refreshReadouts();
    try {
      if (name === GLOBAL) await game.settings.set(SUITE_ID, SETTING_UI_SCALE, this.#scales.global);
      else await game.settings.set(SUITE_ID, SETTING_UI_SCALE_FEATURES, this.#scales.factors);
    } catch (e) {
      ui.notifications?.error(F("GLS.config.err.setSetting", { message: e.message }));
    }
    // The setting's onChange re-applies the saved scales; this covers a value
    // that did not change, where no onChange fires and the preview would stay.
    applyUiScale();
    rescaleWindows();
  }

  /** Each feature's "drawn at" readout and reset button, and every picker's value. */
  #refreshReadouts(root = this.element) {
    if (!root) return;
    const { global, factors } = this.#scales;
    for (const row of root.querySelectorAll(".gls-sc-row[data-key]")) {
      const key = row.dataset.key;
      const isGlobal = key === GLOBAL;
      const drawn = percent(isGlobal ? global : effectiveScale(global, factors, key));
      const out = row.querySelector(".gls-sc-eff");
      if (out) {
        out.value = out.textContent = drawn;
        out.dataset.tooltip = F("GLS.uiScale.drawnAt", { scale: drawn });
      }
      const reset = row.querySelector(".gls-sc-reset");
      if (reset) reset.disabled = isGlobal ? global === 1 : (factors[key] ?? 1) === defaultFactor(key);
    }
  }

  /** The saved scales changed elsewhere (the Control Center's slider, another
   *  tab of this client): show them without re-rendering. */
  syncFromSettings() {
    this.#scales = currentScales();
    this.#setPicker(GLOBAL, this.#scales.global);
    for (const id of SCALED_FEATURES) this.#setPicker(id, this.#scales.factors[id] ?? 1);
    this.#refreshReadouts();
  }

  #setPicker(name, value) {
    const picker = this.element?.querySelector(`range-picker[name="${CSS.escape(name)}"]`);
    if (!picker || Number(picker.value) === value) return;
    this.#quiet = true;
    try { picker.value = value; } finally { this.#quiet = false; }
  }

  static async #onResetFeature(_event, target) {
    const key = target.dataset.key;
    if (!key) return;
    this.#setPicker(key, defaultFactor(key));
    await this.#save(key, defaultFactor(key));
  }

  static async #onResetAll() {
    this.#scales = { global: 1, factors: sanitizeFactors({}) };
    this.#setPicker(GLOBAL, 1);
    for (const id of SCALED_FEATURES) this.#setPicker(id, defaultFactor(id));
    this.#refreshReadouts();
    try {
      await game.settings.set(SUITE_ID, SETTING_UI_SCALE, 1);
      await game.settings.set(SUITE_ID, SETTING_UI_SCALE_FEATURES, {});
    } catch (e) {
      ui.notifications?.error(F("GLS.config.err.setSetting", { message: e.message }));
    }
    applyUiScale();
    rescaleWindows();
  }
}

/** Bring an open Interface Scale window up to the saved scales. */
export function syncScaleWindow() {
  const app = foundry.applications.instances?.get?.(UiScaleApp.DEFAULT_OPTIONS.id);
  if (app?.rendered) app.syncFromSettings();
  // The Control Center's own Interface Scale slider edits the same setting.
  // Assigning a picker fires its change, and the picker rounds to its step, so
  // the move is marked and the Control Center saves nothing for it: otherwise
  // a stored 1.03 would come back as the 1.05 the picker shows.
  const global = currentScales().global;
  const cc = document.querySelector(`#gls-control-center range-picker[name="${SETTING_UI_SCALE}"]`);
  if (!cc || Number(cc.value) === global) return;
  cc.dataset.glSync = "1";
  try { cc.value = global; } finally { delete cc.dataset.glSync; }
}
