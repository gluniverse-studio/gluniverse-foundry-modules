/** The chooser opens only on the rolling screen. Its input is the reading,
 * never an actor or a stat block. No defence list is posted to chat. */
import { escapeHTML as esc } from "../../../core/util.mjs";

function option(title, detail, value) {
  return `<span><strong>${esc(title)}</strong><small>${esc(detail)}</small></span>${value != null ? `<b>${esc(value)}</b>` : ""}`;
}

export function choiceHTML({ name, degree, personal, mortal, weaknesses, resistances, immunities }, t) {
  const row = (title, labels) => `<div><dt>${esc(title)}</dt><dd>${labels.length ? labels.map(esc).join(" · ") : esc(t("GLRAIL.kit.thaum.none"))}</dd></div>`;
  const details = degree === 3 ? `<dl>${row(t("GLRAIL.stat.weak"), weaknesses)}${row(t("GLRAIL.stat.resist"), resistances)}${row(t("GLRAIL.stat.immune"), immunities)}</dl>`
    : !mortal.length ? `<p>${esc(t("GLRAIL.kit.thaum.noWeakness"))}</p>` : "";
  return `<header><span>${esc(t("GLRAIL.kit.thaum.evName"))}</span><button type="button" aria-label="${esc(t("GLRAIL.close"))}" data-close>×</button></header>
    <section><h2>${esc(name)}</h2><em>${esc(t(degree === 3 ? "GLRAIL.kit.thaum.critical" : "GLRAIL.kit.thaum.success"))}</em>
    ${details}
    <div class="gph-ev-options">
      ${mortal.map((w, i) => `<button type="button" data-weak="${i}">${option(t("GLRAIL.kit.thaum.mode.mortal"), w.name, w.value)}</button>`).join("")}
      <button type="button" data-personal>${option(t("GLRAIL.kit.thaum.mode.antithesis"), t("GLRAIL.kit.thaum.yourStrikes"), personal)}</button>
    </div></section>`;
}

/** null closes without a choice. The browser supplies modal focus trapping
 * and focus restoration, and Escape must not also release the token. */
export function chooseExploit(reading, t) {
  const dialog = document.createElement("dialog");
  dialog.className = "gph-ev gph-ev-native";
  dialog.setAttribute("aria-label", t("GLRAIL.kit.thaum.evName"));
  dialog.innerHTML = choiceHTML(reading, t);
  const key = (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    dialog.close();
  };
  dialog.addEventListener("click", (e) => {
    const button = e.target.closest("button");
    if (button) dialog.close(button.dataset.weak ?? ("personal" in button.dataset ? "personal" : ""));
  });
  document.body.append(dialog);
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => {
      window.removeEventListener("keydown", key, true);
      dialog.remove();
      const pick = dialog.returnValue;
      resolve(!pick ? null : pick === "personal" ? { weak: null } : { weak: reading.mortal[Number(pick)] });
    }, { once: true });
    dialog.showModal();
    window.addEventListener("keydown", key, true);
    dialog.querySelector(".gph-ev-options button").focus();
  });
}

/** Keep the external module's actual buttons, handlers, extra feat choices
 * and information policy. Only decorate its own EV window while mounted. */
export function installExploitSkin() {
  Hooks.on("renderApplicationV2", (app, element, context) => {
    if (app.id !== "ev-dialog" || !element.classList.contains("pf2e-thaum-vuln")) return;
    element.classList.add("gph-ev");
    const ev = context?.evContext;
    if (!ev) return;
    const t = (key) => game.i18n.localize(key);
    const mw = element.querySelector("button.mortal-weakness");
    const pa = element.querySelector("button.personal-antithesis");
    if (mw && app.greatestWeakness) {
      const w = app.greatestWeakness;
      mw.innerHTML = option(t("GLRAIL.kit.thaum.mode.mortal"), w.typeLabel || w.type, ev.hideValues ? null : w.value);
    }
    if (pa) pa.innerHTML = option(t("GLRAIL.kit.thaum.mode.antithesis"), t("GLRAIL.kit.thaum.yourStrikes"), ev.pa?.bonus);
  });
}
