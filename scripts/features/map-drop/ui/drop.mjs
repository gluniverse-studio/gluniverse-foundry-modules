/** Drop a map in: where files may be dropped, and the word that says so while they are dragged. */

import { seesTruth } from "../../../core/gm-authority.mjs";
import { filesIn } from "../maps.mjs";
import { h, t } from "./parts.mjs";
import { take } from "./tray.mjs";

let layer = null;
let quiet = 0;

/** The map and the empty screen around it, and the list of Scenes. Every window keeps its own drops. */
function takes(target) {
  const el = target instanceof Element ? target : null;
  if (!el) return false;
  if (el.closest("#scenes, .scenes-sidebar")) return true;
  return !el.closest("#sidebar, .application, .app, dialog, input, textarea, [contenteditable], #chat, #ui-right");
}
/** A drag that began on this page is something of Foundry's: an actor by its portrait looks like a picture file. */
let ours = false;
const carries = (e) => {
  const d = e.dataTransfer;
  if (ours) return false;
  if (!d || ![...d.types].includes("Files")) return false;
  const items = [...(d.items ?? [])];
  return !items.length || items.some((i) => i.kind === "file" && (!i.type || /^(image|video)\//.test(i.type)));
};

function show() {
  clearTimeout(quiet);
  // `dragleave` fires between elements too, so it is the drags that stop coming that end it.
  quiet = setTimeout(hide, 400);
  if (layer) return;
  layer = h("div.glmd-layer", { id: "glmd-layer" }, h("p", {}, h("i.fa-solid.fa-map"), h("span", { text: t("GLMD.drop.here") }), h("small", { text: t("GLMD.drop.hidden") })));
  document.body.append(layer);
}
function hide() { clearTimeout(quiet); layer?.remove(); layer = null; }

export function start() {
  const over = () => { ours = false; };
  window.addEventListener("dragstart", () => {
    ours = true;
    // No pointer moves during a drag: the first that does says it is over, also if what was dragged is gone.
    window.addEventListener("pointermove", over, { once: true, capture: true });
  }, true);
  window.addEventListener("dragend", over, true);
  window.addEventListener("dragover", (e) => {
    if (!carries(e) || !seesTruth(game.user) || !takes(e.target)) { if (layer) hide(); return; }
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    show();
  }, true);
  window.addEventListener("drop", async (e) => {
    hide();
    if (!carries(e) || !seesTruth(game.user) || !takes(e.target)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const files = await filesIn(e.dataTransfer);
    if (files.length) take(files); else ui.notifications.warn(t("GLMD.drop.none"));
  }, true);
}
