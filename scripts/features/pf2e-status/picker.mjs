import { seesTruth } from "../../core/gm-authority.mjs";
import { escapeHTML as esc } from "../../core/util.mjs";
import { scanIcons } from "../hexcrawl/apps/icon-picker.mjs";
import { blank, durationOf, L, selectors, stacks, types, units } from "./model.mjs";
import { adjust, applyStatus, effects, library, preflight, remember, statusOf } from "./store.mjs";

const opts = (list, selected) => list.map(v => `<option value="${v}" ${v === selected ? "selected" : ""}>${L(v)}</option>`).join("");
const glyph = d => `<i class="fa-solid fa-${esc(d.icon)}" style="color:${esc(d.color)}"></i>`;
const tool = (op, icon, label) => `<button type="button" data-cs="${op}" title="${L(label)}" aria-label="${L(label)}"><i class="fa-solid fa-${icon}"></i></button>`;

function modifierRow(m = { amount: -1 }) {
  return `<div class="glcs-mod">
    <select aria-label="${L("stat")}">${opts(selectors, m.selector)}</select>
    <select aria-label="${L("type")}">${opts(types, m.type)}</select>
    <input aria-label="${L("amount")}" type="number" step="1" value="${m.amount}" required>
    <label><input type="checkbox" ${m.perCount ? "checked" : ""}>${L("perCount")}</label>
    ${tool("drop", "xmark", "remove")}
  </div>`;
}

function activeRows(actor) {
  return effects(actor).map(item => {
    const d = statusOf(item).definition;
    const count = item.system.badge?.value;
    return `<div class="glcs-row" data-id="${esc(item.id)}">
      ${glyph(d)}<span title="${esc(d.note)}">${esc(d.name)}</span>
      ${d.hidden ? '<i class="fa-solid fa-eye-slash"></i>' : ""}
      ${count == null ? "" : tool("minus", "minus", "minus") + "<b>" + count + "</b>" + tool("plus", "plus", "plus")}
      ${tool("remove", "trash-can", "remove")}
    </div>`;
  }).join("");
}

function recentRows(filter = "") {
  const entries = library().filter(d => d.name.toLowerCase().includes(filter.trim().toLowerCase()));
  return entries.map(d => `<div class="glcs-row" data-id="${esc(d.id)}">
      <button type="button" data-cs="reuse" title="${esc(d.note || L("apply"))}">
        ${glyph(d)}<span>${esc(d.name)}</span>${d.hidden ? '<i class="fa-solid fa-eye-slash"></i>' : ""}
        ${d.count == null ? "" : `<b>${d.count}</b>`}
      </button>${tool("edit", "pen", "edit")}
    </div>`).join("");
}

const favorites = ["fire", "bolt", "skull", "droplet", "snowflake", "eye", "shield", "heart", "star", "moon", "ghost", "sun"];
function iconButtons(search) {
  const query = search.toLowerCase().replace(/^fa-/, "").trim().replaceAll(" ", "-");
  const list = query ? [...new Set([...favorites, ...scanIcons()])].filter(n => n.includes(query)) : favorites;
  return list.slice(0, 120).map(n => `<button type="button" data-cs="icon" data-icon="${n}" title="${n}" aria-label="${n}"><i class="fa-solid fa-${n}"></i></button>`).join("") || L("noIcons");
}

function editor(d) {
  const { value, unit } = durationOf(d.duration);
  const timed = units.indexOf(unit) >= 2;
  return `<form class="glcs-form" data-id="${esc(d.id)}">
    <div class="glcs-line">
      <strong class="glcs-preview">${glyph(d)}</strong>
      <input type="text" name="name" placeholder="${L("new")}" aria-label="${L("name")}" value="${esc(d.name)}" required>
      <input type="color" aria-label="${L("color")}" name="color" value="${esc(d.color)}">
      <button type="submit" class="glcs-apply">${L(d.id ? "saveApply" : "apply")}</button>
    </div>
    <input name="icon" type="hidden" value="${esc(d.icon)}">
    <input type="search" name="search" placeholder="${L("search")}" aria-label="${L("search")}">
    <div class="glcs-icons">${iconButtons("")}</div>
    <div class="glcs-line">
      <label>${L("count")}<input type="number" name="count" min="1" placeholder="—" value="${d.count ?? ""}"></label>
      <label>${L("stack")}<select name="stacking">${opts(stacks, d.stacking)}</select></label>
      <label>${L("cap")}<input type="number" name="cap" min="1" placeholder="—" value="${d.cap ?? ""}"></label>
    </div>
    <div class="glcs-line">
      <label>${L("duration")}<select name="unit">${opts(units, unit)}</select></label>
      <input aria-label="${L("length")}" name="length" type="number" min="1" value="${timed ? value : 1}" ${timed ? "" : "hidden"}>
      <label class="glcs-check"><input name="hidden" type="checkbox" ${d.hidden ? "checked" : ""}>${L("gmOnly")}</label>
    </div>
    <small class="glcs-warning" ${d.hidden ? "" : "hidden"}>${L("privacy")}</small>
    <input name="note" placeholder="${L("note")}" aria-label="${L("note")}" value="${esc(d.note)}">
    <div class="glcs-mods">${d.modifiers.map(modifierRow).join("")}</div>
    <button type="button" data-cs="modifier"><i class="fa-solid fa-plus"></i> ${L("modifier")}</button>
    <details ${d.rules.length ? "open" : ""}><summary>${L("rules")}</summary>
      <textarea name="rules" rows="5" aria-label="${L("rules")}" spellcheck="false">${esc(JSON.stringify(d.rules, null, 2))}</textarea>
    </details>
    ${d.id ? `<div class="glcs-line"><button type="button" data-cs="save">${L("save")}</button><button type="button" data-cs="reset">${L("cancel")}</button></div>` : ""}
  </form>`;
}

export function readEditor(form) {
  const f = new FormData(form);
  const modifiers = Array.from(form.querySelectorAll(".glcs-mod"), row => {
    const [stat, type, amount, perCount] = row.querySelectorAll("select,input");
    return { selector: stat.value, type: type.value, amount: Number(amount.value), perCount: perCount.checked };
  });
  let rules;
  try { rules = JSON.parse(f.get("rules").trim() || "[]"); }
  catch { throw new Error(L("badRule")); }
  const unit = f.get("unit");
  return {
    id: form.dataset.id, name: f.get("name").trim(), icon: f.get("icon"), color: f.get("color"),
    note: f.get("note"), count: f.get("count") ? Number(f.get("count")) : null,
    cap: f.get("cap") ? Number(f.get("cap")) : null, stacking: f.get("stacking"),
    hidden: f.has("hidden"), modifiers, rules,
    duration: units.indexOf(unit) < 2 ? unit : f.get("length") + " " + unit,
  };
}

export function pickerHTML(actor) {
  return `<div class="glcs">
    <div class="glcs-active">${activeRows(actor)}</div>
    <section>${editor(blank())}</section>
    <h3>${L("library")}</h3><div class="glcs-recent">${recentRows()}</div>
  </div>`;
}

export function bindPicker(root, actor) {
  const find = selector => root.querySelector(selector);
  const refresh = () => {
    find(".glcs-active").innerHTML = activeRows(actor);
    find(".glcs-recent").innerHTML = recentRows(find('[name="name"]').value);
  };
  const edit = d => {
    find("section").innerHTML = editor(d);
    find('[name="name"]').focus();
  };
  root.addEventListener("input", ({ target: t }) => {
    if (t.name === "name") find(".glcs-recent").innerHTML = recentRows(t.value);
    if (t.name === "color") find(".glcs-preview i").style.color = t.value;
    if (t.name === "search") find(".glcs-icons").innerHTML = iconButtons(t.value);
    if (t.name === "unit") find('[name="length"]').hidden = units.indexOf(t.value) < 2;
    if (t.name === "hidden") find(".glcs-warning").hidden = !t.checked;
  });
  let busy = false;
  async function run(op, button) {
    if (busy || !seesTruth()) return;
    const id = button?.closest("[data-id]")?.dataset.id;
    busy = true;
    try {
      if (op === "icon") {
        find('[name="icon"]').value = button.dataset.icon;
        find(".glcs-preview i").className = "fa-solid fa-" + button.dataset.icon;
        return;
      }
      if (op === "modifier") {
        find(".glcs-mods").insertAdjacentHTML("beforeend", modifierRow());
        return;
      }
      if (op === "drop") return button.closest(".glcs-mod").remove();
      if (op === "edit") return edit(library().find(d => d.id === id));
      if (["remove", "minus", "plus"].includes(op)) {
        await adjust(actor, id, { remove: 0, minus: -1, plus: 1 }[op]);
      } else {
        if (op !== "reset") {
          const draft = op === "reuse" ? library().find(d => d.id === id) : readEditor(find("form"));
          preflight(actor, draft);
          const d = await remember(draft, { edit: op !== "reuse" && !!draft.id });
          if (op !== "save") await applyStatus(actor, d);
        }
        edit(blank());
      }
      refresh();
    } catch (error) { ui.notifications.error(error.message); }
    finally { busy = false; }
  }
  root.addEventListener("click", e => {
    const button = e.target.closest("[data-cs]");
    if (button) run(button.dataset.cs, button);
  });
  root.addEventListener("submit", e => { e.preventDefault(); run("apply"); });
  find('[name="name"]').focus();
  return refresh;
}

export function openPicker(actor) {
  if (!actor || !seesTruth()) return;
  class StatusPicker extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = {
      classes: ["glcs-app"], position: { width: 460, height: 660 },
      window: { title: "GLCS.title", icon: "fa-solid fa-tags", resizable: true },
    };
    get title() { return L("for", { name: actor.name }); }
    async _renderHTML() { return pickerHTML(actor); }
    _replaceHTML(html, content) { content.innerHTML = html; }
    _onRender(context, options) {
      super._onRender(context, options);
      this.refresh = bindPicker(this.element.querySelector(".glcs"), actor);
    }
    _onFirstRender(context, options) {
      super._onFirstRender(context, options);
      this.listeners = ["createItem", "updateItem", "deleteItem"].map(key => [key, Hooks.on(key, item => {
        if (item.actor?.uuid === actor.uuid && statusOf(item)) this.refresh?.();
      })]);
    }
    _onClose(options) {
      for (const [key, id] of this.listeners ?? []) Hooks.off(key, id);
      super._onClose(options);
    }
  }
  return new StatusPicker().render({ force: true });
}
