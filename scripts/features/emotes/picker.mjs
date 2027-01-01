/**
 * Emotes: choosing one. The picker is the keyboard: three rows of ten, each emote where its key is,
 * and over them the ten used last on the number keys. So `.` and a key is all it takes, and the hand
 * learns it. Keys go by their place, so it works whatever language is being typed.
 */
import { SUITE_ID } from "../../core/const.mjs";
import { EMOTE_ROWS, emoteName, emoteOfCode, emoteSrc, findEmotes } from "../../core/emotes.mjs";
import { escapeHTML as esc } from "../../core/util.mjs";
import { seesTruth } from "../../core/gm-authority.mjs";
import { HOOK, SETTINGS } from "./constants.mjs";
import { movingHTML } from "./draw.mjs";
import { cleanRecent } from "./model.mjs";
import { resting, setting, show } from "./runtime.mjs";
import { faceOf, isHidden, me } from "./who.mjs";

const t = (k, d) => (d ? game.i18n.format(k, d) : game.i18n.localize(k));
const CAPS = { Semicolon: ";", Comma: ",", Period: ".", Slash: "/" };
const cap = (code) => CAPS[code] ?? code.replace(/^Key|^Digit/, "");
let root = null, line = null, query = "", writing = null;

const keyHTML = (slug, label, n) => `<button type="button" class="glem-key" data-slug="${slug}" style="--n:${n}" aria-label="${esc(emoteName(slug))}"${label ? ` aria-keyshortcuts="${esc(label)}"` : ""}><img src="${emoteSrc(slug, 48)}" alt="" draggable="false"><kbd>${esc(label)}</kbd></button>`;

function headHTML() {
  const w = me(), face = w ? faceOf(w, game.user) : null;
  const said = resting() ? t("GLEM.resting") : !w ? t(game.user.isGM ? "GLEM.noFaceGM" : "GLEM.noFace")
    : isHidden(w) ? t("GLEM.onlyGMs") : !setting(SETTINGS.show, true) ? t("GLEM.offHere") : "";
  const of = line ? game.messages.get(line) : null;
  return `${face?.img ? `<img class="glem-me" src="${esc(face.img)}" alt="">` : ""}<b class="glem-who">${esc(of ? t("GLEM.answerAs", { who: face?.name ?? "" }) : face?.name ?? t("GLEM.title"))}</b>
    <span class="glem-said" role="status">${esc(said)}</span><span class="glem-named" aria-hidden="true"></span>
    <label class="glem-find"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input type="text" placeholder="${esc(t("GLEM.find"))}" aria-label="${esc(t("GLEM.find"))}" autocomplete="off" spellcheck="false" value="${esc(query)}"><kbd>Tab</kbd></label>
    ${seesTruth(game.user) ? `<button type="button" class="glem-rest" aria-pressed="${resting()}" data-tooltip="${esc(t("GLEM.restHint"))}">${esc(t("GLEM.rest"))}</button>` : ""}`;
}
function keysHTML() {
  if (query.trim()) {
    const found = findEmotes(query, emoteName).slice(0, 10);
    return `<div class="glem-keys is-found">${found.length ? found.map((s, i) => keyHTML(s, i ? "" : "Enter", i)).join("") : `<p>${esc(t("GLEM.none"))}</p>`}</div>`;
  }
  const recent = cleanRecent(setting(SETTINGS.recent, []));
  return `<div class="glem-keys is-recent" role="group" aria-label="${esc(t("GLEM.recent"))}">${recent.map((r, i) => keyHTML(r.s, String((i + 1) % 10), i)).join("")}</div>`
    + EMOTE_ROWS.map((r, n) => `<div class="glem-keys" data-row="${n}">${r.map((e, i) => keyHTML(e.slug, cap(e.code), i)).join("")}</div>`).join("");
}
function draw({ all = true } = {}) {
  if (!root) return;
  if (all) root.querySelector(".glem-head").innerHTML = headHTML();
  root.querySelector(".glem-board").innerHTML = keysHTML();
}

function choose(slug, stay) {
  const id = line;
  if (!stay) close();
  show(slug, { line: id });
}

function onKey(e) {
  if (!root) return;
  const typing = e.target?.closest?.(".glem-find input");
  if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.key === "Tab" && !typing && !root.contains(document.activeElement)) { e.preventDefault(); e.stopImmediatePropagation(); root.querySelector(".glem-find input").focus(); return; }
  if (typing) {
    if (e.key === "Enter") { e.preventDefault(); const s = findEmotes(query, emoteName)[0]; if (s) choose(s, e.shiftKey); }
    e.stopImmediatePropagation();
    return;
  }
  // Somebody went on writing: those keys are theirs.
  if (e.target?.closest?.("input, textarea, [contenteditable]:not([contenteditable='false'])")) return;
  const n = /^Digit(\d)$/.exec(e.code)?.[1];
  const slug = n ? cleanRecent(setting(SETTINGS.recent, []))[(+n + 9) % 10].s : emoteOfCode(e.code);
  if (!slug) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (!e.repeat) choose(slug, e.shiftKey);
}
/** What opens it also closes it, by its own press. */
const OPENERS = ".glrp-emote, .glem-react, [data-tool='gls-emotes']";
const onOutside = (e) => { if (root && !root.contains(e.target) && !e.target.closest?.(OPENERS)) close(false); };

/** Move the one that is pointed at, and say its name. */
function onOver(e) {
  const key = e.target.closest?.(".glem-key");
  const named = root?.querySelector(".glem-named");
  if (!named) return;
  root.querySelector(".glem-key .glem-one")?.replaceWith(Object.assign(new Image(), { src: emoteSrc(root.querySelector(".glem-key:has(.glem-one)").dataset.slug, 48), alt: "", draggable: false }));
  named.textContent = key ? `${emoteName(key.dataset.slug)}  :${key.dataset.slug}:` : "";
  if (!key) return;
  const box = document.createElement("template");
  box.innerHTML = movingHTML(key.dataset.slug, 36, { label: "" });
  key.querySelector("img").replaceWith(box.content);
}

export function open({ line: id = null } = {}) {
  if (root) { if (line === id) return close(); close(); }
  line = id; query = "";
  root = document.createElement("section");
  root.id = "glem-pick";
  root.className = "glem-pick gl-type";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", t("GLEM.title"));
  root.innerHTML = '<header class="glem-head"></header><div class="glem-board"></div>';
  root.addEventListener("click", (e) => {
    const key = e.target.closest(".glem-key");
    if (key) return choose(key.dataset.slug, e.shiftKey);
    if (e.target.closest(".glem-rest")) game.settings.set(SUITE_ID, SETTINGS.rest, !resting());
  });
  root.addEventListener("input", (e) => { query = e.target.value; draw({ all: false }); });
  let over = null;
  root.addEventListener("pointerover", (e) => { const k = e.target.closest?.(".glem-key") ?? null; if (k !== over) { over = k; onOver(e); } });
  // A press must not take the caret out of a line somebody is in the middle of.
  root.addEventListener("pointerdown", (e) => { if (!e.target.closest("input")) e.preventDefault(); });
  root.addEventListener("mousedown", (e) => { if (!e.target.closest("input")) e.preventDefault(); });
  document.body.append(root);
  draw();
  addEventListener("keydown", onKey, true);
  addEventListener("pointerdown", onOutside, true);
  // Opened from the chat box: the keys are the picker's until it closes.
  writing = document.activeElement?.closest?.("#chat-message") ? document.activeElement : null;
  writing?.blur();
}
/** `back`: somebody was in the middle of a line, and goes on writing it. */
export function close(back = true) {
  if (!root) return;
  removeEventListener("keydown", onKey, true);
  removeEventListener("pointerdown", onOutside, true);
  root.remove();
  root = null;
  if (back && writing?.isConnected) writing.focus();
  writing = null;
}
export const toggle = () => (root ? close() : open());
Hooks.on(HOOK, () => draw());
