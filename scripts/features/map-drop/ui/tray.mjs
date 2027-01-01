/**
 * Drop a map in: the list of what became of it. It says how the squares are known, and a guess
 * looks like one and can be put right with one press.
 */

import { SUITE_ID, warn } from "../../../core/const.mjs";
import { cssZoom } from "../../../core/util.mjs";
import { CLOSES_AFTER, SETTINGS } from "../constants.mjs";
import { squaresOn } from "../look/lining.mjs";
import { create, guessOn, isMap, isRight, look, plan, sorted } from "../maps.mjs";
import { btn, h, t } from "./parts.mjs";

let root = null, list = null, timer = 0, busy = 0;

function open() {
  if (!root) {
    list = h("div.glmd-rows");
    root = h("section.glmd-tray", { id: "glmd-tray", "aria-label": t("GLMD.tray.title") }, h("header", {}, h("h2", { text: t("GLMD.tray.title") }), btn("", close, { ico: "xmark", title: t("GLMD.tray.close") })), list);
    document.body.append(root);
    hook ??= Hooks.on("collapseSidebar", () => setTimeout(place, 300));
  }
  place();
  clearTimeout(timer);
  return root;
}
/** Beside the sidebar, open or closed. */
let hook = null;
function place() {
  if (!root) return;
  const bar = document.getElementById("sidebar")?.getBoundingClientRect();
  root.style.right = `${((bar?.width ? innerWidth - bar.left : 0) + 16) / cssZoom(root)}px`;
}
export function close() { clearTimeout(timer); root?.remove(); root = null; }
/** Nothing left to check: it goes by itself. */
function settle() {
  clearTimeout(timer);
  if (!root || busy || root.querySelector(".is-guess, .is-bad, .glmd-pick")) return;
  timer = setTimeout(() => (root?.matches(":hover, :focus-within") ? settle() : close()), CLOSES_AFTER);
}

/** Put a row where it is seen, also if the list was closed meanwhile. */
const add = (el) => { open(); list.append(el); return el; };

/** With nothing dropped yet: choose a picture. */
export function choose() {
  open();
  list.querySelector(".glmd-pick")?.remove();
  const box = h("div.glmd-pick", {}, h("p", { text: t("GLMD.tray.hint") }), h("div.glmd-acts", {},
    btn(t("GLMD.tray.computer"), () => { const i = h("input", { type: "file", accept: "image/*,video/webm,video/mp4", multiple: true, on: { change: () => { box.remove(); take(sorted([...i.files].filter(isMap).map((file) => ({ file, path: file.name })))); } } }); i.click(); }, { main: true, ico: "upload" }),
    btn(t("GLMD.tray.foundry"), () => {
      const P = CONFIG.ux?.FilePicker ?? foundry.applications.apps.FilePicker.implementation;
      new P({ type: "imagevideo", callback: async (src) => {
        box.remove();
        try { const b = await (await fetch(foundry.utils.getRoute(src))).blob(); take([{ file: new File([b], decodeURIComponent(src.split("/").pop()), { type: b.type }), path: decodeURIComponent(src), src }]); } catch (e) { warn("map-drop | file", e); ui.notifications.error(t("GLMD.row.broken")); }
      } }).render(true);
    }, { ico: "folder-open" })));
  list.prepend(box);
}

/** Look at each, and make the Scenes. */
export async function take(files) {
  if (!files.length) return;
  open();
  busy++;
  const wait = h("p.glmd-wait", { role: "status", text: t("GLMD.tray.looking", { n: files.length }) });
  list.prepend(wait);
  const looks = await Promise.all(files.map(async ({ file, path, src }) => ({ ...(await look(file, path)), file, path, src })));
  for (const l of looks.filter((x) => x.broken)) { warn("map-drop | picture", l.path, l.broken); add(row({ title: l.path.split("/").pop() }, "bad", t("GLMD.row.broken"))); }
  const maps = plan(looks);
  wait.textContent = t("GLMD.tray.adding");
  for (const map of maps) {
    try {
      const scene = await create(map);
      made(map, scene);
      if (maps.length === 1 && game.settings.get(SUITE_ID, SETTINGS.open)) await scene.view();
    } catch (e) { warn("map-drop | scene", e); add(row(map, "bad", t("GLMD.row.failed"))); }
  }
  wait.remove();
  busy--;
  settle();
}

function row(map, state, says, more = null, acts = []) {
  const url = map.picture ? URL.createObjectURL(map.picture) : null;
  const img = url ? h("img", { src: url, alt: "", on: { load: () => URL.revokeObjectURL(url) } }) : map.thumb ? h("img", { src: map.thumb, alt: "" }) : h("i.fa-solid.fa-triangle-exclamation");
  return h(`article.glmd-row.is-${state}`, {}, h("div.glmd-pic", {}, img), h("div.glmd-says", {}, h("h3", { text: map.title }), h("p", { role: "status", text: says }), more ? h("p.glmd-more", { text: more }) : null, acts.length ? h("div.glmd-acts", {}, acts) : null));
}

const known = new Set(); // Scenes that have a row
function made(map, scene, isNew = true) {
  known.add(scene.id);
  let el;
  const draw = (squares, sure) => {
    const n = squaresOn(map.size, squares);
    const count = t("GLMD.row.count", { across: n.across, down: n.down });
    const says = sure ? t("GLMD.row.sure", { count }) : t(`GLMD.row.guess.${squares.from === "hand" ? "nothing" : squares.from}`, { count });
    const more = [map.floors?.length > 1 ? t("GLMD.row.floors", { n: map.floors.length }) : "", map.spare ? t("GLMD.row.spare", { n: map.spare }) : ""].filter(Boolean).join(" ");
    const fresh = row(map, sure ? "sure" : "guess", says, more, [
      btn(t("GLMD.row.lineUp"), async () => {
        const { lineUpScene } = await import("./line-up.mjs");
        const got = await lineUpScene(scene);
        if (got) { draw({ ...got, from: "hand" }, true); settle(); }
      }, { main: !sure, ico: "border-all" }),
      sure ? null : btn(t("GLMD.row.right"), async () => { const now = game.scenes.get(scene.id); if (now) { await isRight(now); draw(squares, true); settle(); } }, { ico: "check" }),
      btn(t("GLMD.row.open"), () => game.scenes.get(scene.id)?.view(), { ico: "eye" }),
      // Later there may be walls and tokens on it: then it isn't ours to take back.
      !isNew ? null : btn(t("GLMD.row.undo"), async () => { await game.scenes.get(scene.id)?.delete(); el.replaceWith(row(map, "gone", t("GLMD.row.undone"))); settle(); }, { ico: "rotate-left" }),
    ].filter(Boolean));
    if (el) el.replaceWith(fresh); else if (sure && !root) return; else add(fresh);
    el = fresh;
  };
  draw(map.squares, map.squares.isSure);
}

/** A Scene whose squares are still a guess says so whenever a GM opens it, until somebody looked. */
export function remind(scene) {
  if (!scene || (root && known.has(scene.id))) return;
  const guess = guessOn(scene);
  if (guess) made(guess, scene, false);
}
