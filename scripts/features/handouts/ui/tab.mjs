/** Handouts: the Desk's button at the left edge of the screen. Drag it along the edge. */

import { SUITE_ID } from "../../../core/const.mjs";
import { isStreamLogin } from "../../../core/gm-authority.mjs";
import { clamp, cssZoom } from "../../../core/util.mjs";
import { HOOK_VIEW, SETTINGS } from "../constants.mjs";
import { newCount, toggle } from "./desk.mjs";
import { h, icon, t } from "./parts.mjs";

let tab = null;
const where = () => game.settings.get(SUITE_ID, SETTINGS.tabAt);

export function start() {
  if (isStreamLogin(game.user)) return;
  Hooks.on(HOOK_VIEW, draw);
  window.addEventListener("resize", place);
  draw();
}

/** Show it, and how many pieces are new. */
export function draw() {
  if (!game.settings.get(SUITE_ID, SETTINGS.tab)) { tab?.remove(); tab = null; return; }
  if (!tab) {
    tab = h("button.glho-tab-edge", { id: "glho-tab", on: { pointerdown: drag, click: (e) => { if (!tab.dataset.dragged) toggle(); delete tab.dataset.dragged; e.preventDefault(); } } },
      icon("scroll"), h("span", { text: t("GLHO.desk.title") }), h("b.glho-num"));
    document.body.append(tab);
    place();
  }
  const n = newCount();
  tab.lastChild.textContent = n ? String(n) : "";
  tab.classList.toggle("is-new", n > 0);
  tab.setAttribute("aria-label", n ? `${t("GLHO.desk.title")}, ${t("GLHO.desk.newCount", { n })}` : t("GLHO.desk.title"));
}

function place() {
  if (!tab) return;
  const z = cssZoom(tab);
  const d = tab.offsetHeight * z;
  tab.style.top = `${clamp(where() * innerHeight, d / 2 + 4, innerHeight - d / 2 - 4) / z}px`;
}

function drag(e) {
  if (e.button !== 0) return;
  const y0 = e.clientY;
  const z = cssZoom(tab);
  const from = parseFloat(tab.style.top) * z;
  let y = null;
  const move = (m) => {
    if (y === null && Math.abs(m.clientY - y0) < 6) return;
    if (y === null) { tab.setPointerCapture(e.pointerId); tab.dataset.dragged = "1"; }
    y = clamp(from + m.clientY - y0, (tab.offsetHeight * z) / 2, innerHeight - (tab.offsetHeight * z) / 2);
    tab.style.top = `${y / z}px`;
  };
  const up = () => {
    tab?.removeEventListener("pointermove", move); tab?.removeEventListener("pointerup", up); tab?.removeEventListener("pointercancel", up);
    if (y !== null) game.settings.set(SUITE_ID, SETTINGS.tabAt, Math.round((y / innerHeight) * 1000) / 1000);
  };
  tab.addEventListener("pointermove", move); tab.addEventListener("pointerup", up); tab.addEventListener("pointercancel", up);
}
