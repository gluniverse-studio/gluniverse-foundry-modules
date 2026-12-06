/**
 * Trauma — the GM's rest window (`#gltr-rest`).
 *
 * Built on first use, not at import time: settings.mjs hands the class to
 * `registerMenu` at init, and the check tool loads this file under plain
 * Node, where `foundry` does not exist. Templateless: view.mjs `restHTML`
 * returns the markup, which is what the preview draws.
 *
 * The window shows what the rest will do before it is pressed (each row's
 * Trauma after, from the same `restOutcome` the rest applies) and keeps its
 * choices in a draft until then, so nothing is written by looking.
 */

import { seesTruth } from "../../core/gm-authority.mjs";
import { REST_SITES, SURGERY_DEGREES } from "./constants.mjs";
import { restOutcome } from "./rules.mjs";
import { pcVitality } from "./vitality.mjs";
import { restHTML } from "./view.mjs";
import { rest, restingCandidates } from "./store.mjs";

export const REST_APP_ID = "gltr-rest";

const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

/** The window's model from a draft and the candidates. Pure; exported for the check tool and the preview. */
export function restModel(draft, actors) {
  const site = REST_SITES.includes(draft?.site) ? draft.site : "camp";
  const off = new Set(draft?.off ?? []);
  const degree = SURGERY_DEGREES.includes(draft?.degree) && draft.degree !== "none" ? draft.degree : "success";
  const pcs = (actors ?? []).map((a) => {
    const v = pcVitality(a);
    if (!v) return null;
    const restHere = !off.has(a.id);
    const surgery = site === "camp" && draft?.patient === a.id ? degree : "none";
    return {
      id: a.id, name: a.name, img: a.img ?? "", rest: restHere,
      trauma: v.trauma, traumaDoomed: v.traumaDoomed, hp: Math.max(0, Math.trunc(Number(a.system?.attributes?.hp?.value) || 0)), ceiling: v.ceiling, base: v.base,
      after: restHere ? restOutcome({ site, trauma: v.trauma, traumaDoomed: v.traumaDoomed, surgery }) : null,
    };
  }).filter(Boolean);
  const patient = pcs.some((p) => p.rest && p.id === draft?.patient) ? draft.patient : "";
  return { site, patient, degree, pcs };
}

let _app = null;

export function RestApp() {
  if (_app) return _app;
  const { ApplicationV2 } = foundry.applications.api;

  _app = class TraumaRest extends ApplicationV2 {
    static DEFAULT_OPTIONS = {
      id: REST_APP_ID,
      tag: "form",
      classes: ["gltr-rest-app"],
      window: { title: "GLTR.rest.title", icon: "fa-solid fa-bed", resizable: false },
      position: { width: 460, height: "auto" },
      form: { handler: TraumaRest.#onSubmit, closeOnSubmit: true, submitOnChange: false },
    };

    #draft = { site: "camp", patient: "", degree: "success", off: [] };
    #bound = false;

    /** Open with a site chosen (the quick palette's rows). */
    static open({ site } = {}) {
      if (!seesTruth()) return null;
      const app = foundry.applications.instances.get(REST_APP_ID) ?? new TraumaRest();
      if (REST_SITES.includes(site)) app.#draft.site = site;
      return app.render({ force: true });
    }

    async _renderHTML() {
      return restHTML(restModel(this.#draft, restingCandidates()), t);
    }

    _replaceHTML(result, content) {
      content.innerHTML = result;
    }

    _onRender(context, options) {
      super._onRender?.(context, options);
      if (this.#bound) return;
      this.#bound = true;
      this.element.addEventListener("change", () => {
        this.#draft = this.#read();
        this.render();
      });
    }

    #read() {
      const form = this.element;
      const site = form.querySelector('input[name="site"]:checked')?.value ?? this.#draft.site;
      const off = [...form.querySelectorAll('input[type="checkbox"][name^="rest."]')].filter((i) => !i.checked).map((i) => i.name.slice(5));
      return { site, off, patient: form.querySelector('select[name="patient"]')?.value ?? "", degree: form.querySelector('select[name="degree"]')?.value ?? "success" };
    }

    static async #onSubmit() {
      if (!seesTruth()) return;
      const draft = this.#read();
      const m = restModel(draft, restingCandidates());
      const ids = new Set(m.pcs.filter((p) => p.rest).map((p) => p.id));
      const actors = restingCandidates().filter((a) => ids.has(a.id));
      const rows = await rest(actors, { site: m.site, patient: m.patient || null, degree: m.degree });
      if (rows.length) ui.notifications?.info(t("GLTR.rest.done", { n: rows.length }));
    }
  };
  return _app;
}

/** Open the rest window (the api, the quick palette, the Control Center). */
export function openRest(opts = {}) {
  return RestApp().open(opts);
}
