import { registerWrapper } from "../../core/wrapper.mjs";
import { Suite } from "../../core/registry.mjs";
import { SUITE_ID } from "../../core/const.mjs";
import { seesTruth } from "../../core/gm-authority.mjs";
import { sheetTool } from "../../core/sheet-tools.mjs";
import { escapeHTML as esc } from "../../core/util.mjs";
import { originItem } from "../pf2e-variant-rules/pf2e.mjs";
import { fold, L } from "./model.mjs";
import { applyStatus, authored, importSetup, LIBRARY, preflight, statusOf } from "./store.mjs";
import { openPicker } from "./picker.mjs";
import { installBadges } from "./badges.mjs";

let enabled = false;
const icon = "fa-solid fa-tags";
const supports = actor => ["npc", "character", "familiar"].includes(actor?.type);
const grantsOf = item => item?.flags?.[SUITE_ID]?.cs?.grants ?? [];
const element = html => html instanceof HTMLElement ? html : html?.[0];

export function recipients(actor, grants, targets) {
  const definitions = authored(actor);
  const unique = new Map();
  const needsTargets = grants.some(grant => grant.recipient !== "self");
  for (const token of needsTargets ? targets : []) {
    if (!supports(token.actor)) throw new Error(L("badTarget"));
    unique.set(token.actor.uuid, { actor: token.actor, name: token.name ?? token.actor.name });
  }
  return grants.flatMap(grant => {
    const d = definitions.find(def => fold(def.name) === fold(grant.name));
    if (!d) throw new Error(L("badGrant", { line: grant.name }));
    const rows = grant.recipient === "self" ? [{ actor, name: actor.name }] : [...unique.values()];
    if (!rows.length) throw new Error(L("noTargets"));
    return rows.map(row => ({ ...row, d, count: grant.count }));
  });
}

function addButton(host, label, action, compact = false) {
  if (!host || host.querySelector(".glcs-button")) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "glcs-button";
  button.title = label;
  button.setAttribute("aria-label", label);
  button.innerHTML = `<i class="${icon}"></i>${compact ? "" : esc(label)}`;
  button.addEventListener("click", async event => {
    event.preventDefault();
    event.stopPropagation();
    if (!seesTruth() || button.disabled) return;
    button.disabled = true;
    try { await action(); }
    catch (error) { ui.notifications.error(error.message); }
    finally { button.disabled = false; }
  });
  host.append(button);
  return button;
}

function addGrantButton(host, actor, item) {
  const grants = grantsOf(item);
  if (!grants.length || !actor || !host) return;
  addButton(host, L("apply"), async () => {
    const rows = recipients(actor, grants, game.user.targets);
    const content = rows.map(({ d, count, name }) =>
      `<li>${esc(d.name)} ${count ?? ""} → <strong>${esc(name)}</strong></li>`).join("");
    for (const row of rows) preflight(row.actor, row.d);
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: L("confirm", { name: item.name }) },
      content: `<ul>${content}</ul>`, yes: { label: L("apply") },
    });
    if (ok) for (const row of rows) await applyStatus(row.actor, row.d, row.count);
  });
}

// PF2e shows unidentified effects to every GM, including a stream login.
// Deletion floaters only carry a name, so filter at the effect itself.
function installVisibility() {
  if (CONFIG.PF2E.Item?.documentClasses?.effect?.prototype.handleChange) {
    registerWrapper("CONFIG.PF2E.Item.documentClasses.effect.prototype.handleChange", function (wrapped, ...args) {
      if (!seesTruth() && statusOf(this) && this.system.unidentified) return;
      return wrapped(...args);
    });
  }
  const hide = (actor, html) => {
    if (seesTruth() || !actor) return;
    for (const row of element(html)?.querySelectorAll("[data-item-id]") ?? []) {
      const item = actor.items.get(row.dataset.itemId);
      if (item?.system.unidentified && statusOf(item)) row.remove();
    }
  };
  Hooks.on("renderActorSheetPF2e", (app, html) => hide(app.actor, html));
}

function onInit() {
  if (game.system.id !== "pf2e") return;
  enabled = true;
  installBadges();
  installVisibility();
  Hooks.on("getActorSheetHeaderButtons", (app, buttons) => {
    if (seesTruth() && supports(app.actor)) buttons.unshift(sheetTool({
      class: "glcs-open", icon, label: L("title"), onclick: () => openPicker(app.actor),
    }));
  });
  Hooks.on("renderTokenHUD", (hud, html) => {
    const actor = hud.object?.actor;
    if (!seesTruth() || !supports(actor)) return;
    const root = element(html);
    const host = root?.querySelector(".col.right") ?? root?.querySelector(".control-icons");
    addButton(host, L("title"), () => openPicker(actor), true)?.classList.add("control-icon");
  });
  Hooks.on("renderActorSheetPF2e", (app, html) => {
    if (!seesTruth() || app.actor?.type !== "npc") return;
    for (const row of element(html)?.querySelectorAll("li[data-item-id]") ?? []) {
      addGrantButton(row.querySelector(".controls") ?? row, app.actor, app.actor.items.get(row.dataset.itemId));
    }
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    if (!seesTruth() || message.isContentVisible === false) return;
    const item = originItem(message);
    if (!item || !["action", "melee"].includes(item.type)) return;
    const actor = message.actor ?? item.actor;
    if (!actor || !actor.items.has(item.id)) return;
    addGrantButton(element(html)?.querySelector(".message-content"), actor, actor.items.get(item.id));
  });
}

export const api = {
  enabled: () => enabled,
  authored, statusOf, grantsOf,
  validateImport(definitions) {
    if (!enabled) return;
    const preview = new CONFIG.Actor.documentClass({ type: "npc", name: L("title") });
    for (const d of definitions) preflight(preview, d);
  },
  attachGrants(source, grants) {
    if (enabled) source.flags[SUITE_ID].cs = { grants };
  },
  importSetup: (...args) => enabled && importSetup(...args),
  open: actor => enabled && openPicker(actor),
};

Suite.register({
  id: "pf2e-status", title: "GLS.feature.pf2e-status.title", hint: "GLS.feature.pf2e-status.hint",
  icon, system: "pf2e", settingPrefix: "cs.", requires: [], core: false, defaultEnabled: false,
  registerSettings() {
    game.settings.register(SUITE_ID, LIBRARY, { scope: "world", config: false, type: Array, default: [] });
  },
  onInit, api,
});
