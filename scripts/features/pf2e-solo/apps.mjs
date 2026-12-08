/**
 * Solo Monsters — the GM's two windows.
 *
 *   SoloConsole (`#glsolo-console-<actor>`)  the fight: gauge, weak points,
 *     states, recharges, legendary pool, phases, the hit log, Reset.
 *   SoloProfile (`#glsolo-profile-<actor>`)  the setup, as the import grammar
 *     in a text box, parsed live; works out of combat.
 *
 * Both classes are built on first use (memoised factory), never at import
 * time: the check tool loads this file's neighbours under plain Node, where
 * `foundry` does not exist. Both are templateless; view.mjs returns the
 * markup, which is what the preview draws. Only a GM who sees the truth may
 * open either.
 */

import { SUITE_ID, warn } from "../../core/const.mjs";
import { Suite } from "../../core/registry.mjs";
import { escapeHTML } from "../../core/util.mjs";
import { seesTruth } from "../../core/gm-authority.mjs";
import { CONSOLE_ID, FLAGS, PROFILE_ID } from "./constants.mjs";
import { parseSolo, soloMarkdown } from "./grammar.mjs";
import { gmHit, toggleState } from "./rules.mjs";
import {
  appliedOf, clearProfile, combatantsOf, conditionsOf, currentTurnKey, enterPhase, ensureGauge, hpOf, knownOf, liveOf, mutateLive,
  profileOf, rail, recordHits, resetEncounter, rollRecharge, setKnown, takePips, undoLogEntry, undoPhase, writeProfile,
} from "./store.mjs";
import { consoleHTML, consoleModel, profileHTML } from "./view.mjs";
import { adjustLegendary, promptNow } from "./turns.mjs";

const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

const REDRAW_HOOKS = ["updateActor", "updateCombatant", "updateCombat", "createItem", "deleteItem", "updateItem", "deleteCombat", "createCombatant"];

let _console = null;
let _profile = null;

function ConsoleClass() {
  if (_console) return _console;
  const { ApplicationV2 } = foundry.applications.api;
  _console = class SoloConsole extends ApplicationV2 {
    static DEFAULT_OPTIONS = {
      classes: ["glsolo-app", "glsolo-console-app"],
      window: { title: "GLSOLO.console.title", icon: "fa-solid fa-dragon", resizable: true },
      position: { width: 440, height: 640 },
    };

    #actor;
    #hooks = [];
    #timer = null;

    constructor(actor) {
      super({ id: `${CONSOLE_ID}-${actor.id}${actor.isToken ? `-${actor.token?.id}` : ""}` });
      this.#actor = actor;
    }

    get title() { return t("GLSOLO.console.titleFor", { name: this.#actor.name }); }
    get actor() { return this.#actor; }

    get combatant() { return combatantsOf(this.#actor)[0] ?? null; }

    async _renderHTML() {
      const actor = this.#actor;
      const c = this.combatant;
      const api = rail();
      const live = c ? liveOf(c) : liveOf(null);
      return consoleHTML(consoleModel({
        actor: { name: actor.name, img: actor.img, hp: hpOf(actor) },
        combatant: c, profile: profileOf(actor), live, known: knownOf(actor), applied: appliedOf(actor),
        gauge: c && api ? api.breakGauge(c) : null, broken: !!(c && api?.guardBroken(c)), conditions: conditionsOf(actor),
        round: c?.combat?.round ?? 0, inCombat: !!c,
      }), t);
    }

    _replaceHTML(result, content) { content.innerHTML = result; }

    _onFirstRender(context, options) {
      super._onFirstRender?.(context, options);
      this.element.addEventListener("click", (e) => this.#onClick(e));
      this.element.addEventListener("change", (e) => this.#onChange(e));
      const soon = () => { clearTimeout(this.#timer); this.#timer = setTimeout(() => this.rendered && this.render(), 60); };
      for (const h of REDRAW_HOOKS) this.#hooks.push([h, Hooks.on(h, soon)]);
    }

    _onClose(options) {
      for (const [h, id] of this.#hooks) Hooks.off(h, id);
      this.#hooks = [];
      super._onClose?.(options);
    }

    async #onClick(event) {
      const b = event.target.closest?.("button[data-action]");
      if (!b || !seesTruth()) return;
      const d = b.dataset;
      const actor = this.#actor;
      const c = this.combatant;
      b.disabled = true;
      try {
        switch (d.action) {
          case "open-profile": openProfile(actor); break;
          case "gauge": if (c) await takePips(c, Number(d.delta)); break;
          case "seed-gauge": if (c) await ensureGauge(c); break;
          case "break-now": if (c) await rail()?.applyGuardBreak(c); break;
          case "clear-break": if (c) await rail()?.clearGuardBreak(c); break;
          case "hit": if (c) await recordHits(c, gmHit(profileOf(actor), d.wp, Number(d.pips)), { by: "gm" }); break;
          case "reveal": await setKnown(actor, [d.wp], true); break;
          case "hide": await setKnown(actor, [d.wp], false); break;
          case "tell": await tellWeakPoint(actor, d.wp); break;
          case "recharge-roll": if (c) await rollRecharge(c, d.ability); break;
          case "recharge-clear": if (c) await mutateLive(c, (live) => { delete live.recharge[d.ability]; return live; }); break;
          case "leg-adjust": if (c) await adjustLegendary(c, Number(d.delta)); break;
          case "leg-prompt": if (c) promptNow(c); break;
          case "phase-enter": await enterPhase(actor, d.phase); break;
          case "phase-undo": await undoPhase(actor, d.phase); break;
          case "log-undo": if (c) await undoLogEntry(c, d.entry); break;
          case "reset": await confirmReset(actor); break;
        }
      } catch (error) {
        warn("pf2e-solo | console", error);
      } finally {
        b.disabled = false;
        rail()?.refresh?.();
      }
    }

    async #onChange(event) {
      const box = event.target.closest?.('input[data-action="state"]');
      const c = this.combatant;
      if (!box || !c || !seesTruth()) return;
      await mutateLive(c, (live) => toggleState(live, box.dataset.state, box.checked, currentTurnKey(c.combat)));
      rail()?.refresh?.();
    }
  };
  return _console;
}

async function confirmReset(actor) {
  const ok = await foundry.applications.api.DialogV2.confirm({
    window: { title: t("GLSOLO.reset.title", { name: actor.name }) },
    content: `<p>${t("GLSOLO.reset.confirm", { name: escapeHTML(actor.name) })}</p>`,
    rejectClose: false,
  }).catch(() => false);
  if (ok) await resetEncounter(actor);
}

/** Reveal a weak point and hand its hint to one player as an Insight card. */
async function tellWeakPoint(actor, wpId) {
  const wp = profileOf(actor).weakPoints.find((w) => w.id === wpId);
  if (!wp) return;
  const players = game.users.filter((u) => u.active && !u.isGM);
  if (!players.length) { ui.notifications?.info(t("GLSOLO.tell.nobody")); return; }
  const options = players.map((u) => `<option value="${escapeHTML(u.id)}">${escapeHTML(u.name)}</option>`).join("");
  const target = await foundry.applications.api.DialogV2.prompt({
    window: { title: t("GLSOLO.tell.title", { name: wp.name }) },
    content: `<p>${t("GLSOLO.tell.body")}</p><select name="user">${options}</select>`,
    ok: { label: t("GLSOLO.tell.send"), callback: (_e, button) => button.form.elements.user.value },
    rejectClose: false,
  }).catch(() => null);
  if (!target) return;
  await setKnown(actor, [wp.id], true);
  // Insight draws the card on the player's screen; switched off, nobody is
  // listening, so the weak point is only revealed on the rail.
  if (!Suite.enabled("insight")) { ui.notifications?.warn(t("GLSOLO.tell.noInsight")); return; }
  try {
    const { sendNotification } = await import("../insight/module/socket.mjs");
    const esc = escapeHTML;
    sendNotification({
      target, title: null, sense: t("GLSOLO.tell.sense"),
      body: `<p><strong>${esc(wp.name)}</strong></p>${wp.hint ? `<p>${esc(wp.hint)}</p>` : ""}`,
    });
  } catch (error) {
    warn("pf2e-solo | Insight is not available", error);
    ui.notifications?.warn(t("GLSOLO.tell.noInsight"));
  }
}

export function openConsole(actor) {
  if (!actor || !seesTruth()) return null;
  const C = ConsoleClass();
  const id = `${CONSOLE_ID}-${actor.id}${actor.isToken ? `-${actor.token?.id}` : ""}`;
  const app = foundry.applications.instances.get(id) ?? new C(actor);
  return app.render({ force: true });
}

/* ── The profile window ─────────────────────────────────────────────── */

function ProfileClass() {
  if (_profile) return _profile;
  const { ApplicationV2 } = foundry.applications.api;
  _profile = class SoloProfile extends ApplicationV2 {
    static DEFAULT_OPTIONS = {
      classes: ["glsolo-app", "glsolo-profile-app"],
      window: { title: "GLSOLO.profile.title", icon: "fa-solid fa-dragon", resizable: true },
      position: { width: 560, height: 720 },
    };

    #actor;
    #text = null;

    constructor(actor) {
      super({ id: `${PROFILE_ID}-${actor.id}` });
      this.#actor = actor;
    }

    get title() { return t("GLSOLO.profile.titleFor", { name: this.#actor.name }); }

    #importSource() {
      return this.#actor.getFlag?.(SUITE_ID, "sbi.sourceMarkdown") ?? "";
    }

    async _renderHTML() {
      const stored = profileOf(this.#actor);
      if (this.#text === null) this.#text = soloMarkdown(stored).trim() ? soloMarkdown(stored) : "";
      const { profile, warnings } = parseSolo(this.#text);
      return profileHTML({ name: this.#actor.name, text: this.#text, profile, warnings, hasImport: !!this.#importSource() }, t);
    }

    _replaceHTML(result, content) { content.innerHTML = result; }

    _onFirstRender(context, options) {
      super._onFirstRender?.(context, options);
      this.element.addEventListener("click", (e) => this.#onClick(e));
    }

    async #onClick(event) {
      const b = event.target.closest?.("button[data-action]");
      if (!b || !seesTruth()) return;
      const area = this.element.querySelector("textarea[name=text]");
      if (area) this.#text = area.value;
      switch (b.dataset.action) {
        case "check": return this.render();
        case "load-import": this.#text = soloMarkdown(parseSolo(this.#importSource()).profile); return this.render();
        case "clear": {
          await clearProfile(this.#actor);
          this.#text = "";
          return this.render();
        }
        case "save": {
          const { profile, warnings } = parseSolo(this.#text);
          await writeProfile(this.#actor, profile);
          ui.notifications?.info(t(warnings.length ? "GLSOLO.profile.savedWarn" : "GLSOLO.profile.saved", { name: this.#actor.name, n: warnings.length }));
          return this.render();
        }
      }
    }
  };
  return _profile;
}

export function openProfile(actor) {
  if (!actor || !seesTruth()) return null;
  const base = actor.isToken ? game.actors.get(actor.id) ?? actor : actor;
  const C = ProfileClass();
  const app = foundry.applications.instances.get(`${PROFILE_ID}-${base.id}`) ?? new C(base);
  return app.render({ force: true });
}

export { FLAGS };
