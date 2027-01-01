/**
 * Roleplay Chat — every piece of markup this feature draws, as strings.
 *
 * Pure: no `game`, no `canvas`, no DOM. The Foundry glue and `tools/roleplay-chat-preview.mjs` both
 * build from these, so the preview page shows exactly what ships; a preview built on a second copy of
 * the markup flatters whichever copy was touched last.
 *
 * Every value that reaches markup here is escaped. A chat body is arbitrary markup from any client in
 * the world, so the overlays never take it as HTML: they draw `textOf(body)`, escaped. Only the chat
 * log keeps the body's markup, and that is Foundry's own enriched content, already in the log.
 */

import { escapeHTML } from "../../core/util.mjs";
import { wordsHTML } from "../../core/emotes.mjs";
import { asideRuns, leadJoint, modeTabs, quoteEdges, speakerTagParts } from "./model.mjs";

const esc = (value) => escapeHTML(value ?? "");

/* ── shared pieces ─────────────────────────────────────────────────────────── */

/** Paired quotes, a pause or a pen nib identify the delivery without colour. */
function voiceMark(mode) {
  const strokes = mode === "say" ? "M3 17v-6Q3 5 11 4v3Q7 8 7 11h4v6ZM14 17v-6Q14 5 22 4v3q-4 1-4 4h4v6Z"
    : mode === "think" ? "M1 9h5v5H1Zm8 0h5v5H9Zm8 0h5v5h-5Z"
    : "M1 21 8 7 22 1l-5 14L4 20l9-10Z";
  return `<svg class="glrp-voice" viewBox="0 0 24 22" aria-hidden="true" focusable="false">`
    + `<path fill="currentColor" d="${strokes}"/></svg>`;
}

/** A cut-corner portrait, or a monogram where there is none (the Narrator, a creature with no art). */
export function avatarHTML({ img, name, cls = "glrp-avatar" }) {
  if (img) return `<img class="${cls}" src="${esc(img)}" alt="" draggable="false">`;
  const initial = String(name ?? "").trim().charAt(0).toUpperCase() || "·";
  return `<span class="${cls} glrp-mono" aria-hidden="true">${esc(initial)}</span>`;
}

/**
 * Plain text for an overlay, escaped, with a Say line's `*asides*` set apart as actions. Only Say has
 * asides: a Do line is all action already, and in a thought the stars are the writer's own emphasis.
 */
export function lineHTML(mode, text) {
  if (mode !== "say") return wordsHTML(text, true);
  const runs = asideRuns(String(text ?? ""));
  if (runs.length === 1 && !runs[0].aside) return wordsHTML(text, true);
  return runs.map((run) => (run.aside ? asideHTML(run) : wordsHTML(run.text))).join("");
}

/** One aside. `data-closes` / `data-opens`: words before / after it, where a quoted line draws a mark. */
export function asideHTML(run) {
  return `<span class="glrp-aside"${run.closes ? " data-closes" : ""}${run.opens ? " data-opens" : ""}>${wordsHTML(run.text)}</span>`;
}

/** The attributes a quoted Say line takes when it starts or ends on an aside rather than on words. */
export function quoteEdgeAttrs(mode, text) {
  if (mode !== "say") return "";
  const edges = quoteEdges(asideRuns(String(text ?? "")));
  return `${edges.opens ? "" : " data-glrp-open=\"aside\""}${edges.closes ? "" : " data-glrp-close=\"aside\""}`;
}

/** The speaker's name in bold, then the rest of a Do line. */
export function leadHTML(name, restHTML) {
  return `<b class="glrp-lead">${esc(name)}</b>${leadJoint(restHTML)}${restHTML}`;
}

/* ── the switch ────────────────────────────────────────────────────────────── */

/** One glyph per tab, so the deliveries read apart at a glance and without colour. */
export const SUB_ICONS = Object.freeze({ say: "fa-comment", do: "fa-hand", think: "fa-cloud" });
export const MODE_ICONS = Object.freeze({ ...SUB_ICONS, ooc: "fa-mug-hot", narrator: "fa-feather" });

/**
 * The composer: one plate above Foundry's chat box. The top row is who is speaking (the chip, or why
 * nobody can be); the bottom row is the mode strip, one tab per thing a line can be. The pressed tab
 * sits on a slab of the mode's tone (`.glrp-ink`, placed under tab `--glrp-at`), which the composer
 * slides from the old tab when the mode changes.
 *
 * @param {object} s
 * @param {string} s.mode              the effective mode: say | do | think | narrator | ooc
 * @param {boolean} s.canIc            false locks the strip to OOC (no speaker)
 * @param {string} s.sub               say | do | think
 * @param {object|null} s.speaker      `{ name, img, source: "auto"|"pinned"|null, narrator }`
 * @param {boolean} s.pickerOpen
 * @param {object|null} s.picker       from `pickerModel`
 * @param {{toggle?: string, cycle?: string}} [s.keys]   the configured bindings, humanized
 * @param {boolean} [s.onMic]          GM: the speaker is marked as speaking (the ON MIC tag)
 * @param {boolean} [s.emotes]         the Emotes feature is on: a button opens its picker
 * @param {object} L                   localized strings
 */
export function barHTML(s, L) {
  const tabs = modeTabs({ mode: s.mode, canIc: s.canIc, narrator: Boolean(s.speaker?.narrator) });
  const keys = s.keys ?? {};
  const top = s.canIc && s.speaker
    ? speakerChipHTML(s.speaker, L, s.pickerOpen) + (s.onMic ? onMicHTML(L) : "") + (s.pickerOpen && s.picker ? pickerHTML(s.picker, L) : "")
    : `<p class="glrp-locked"><i class="fa-solid fa-lock" aria-hidden="true"></i><span>${esc(L.noSpeaker)}</span></p>`;
  const at = tabs.findIndex((t) => t.pressed);
  const strip = tabs.map((t) => {
    const key = t.id === "ooc" || t.id === "narrator" ? keys.toggle : keys.cycle;
    const hint = t.id === "ooc" || t.id === "narrator" ? L.toggleHint : L.cycleHint;
    const tip = key ? `${key} · ${hint}` : hint;
    const action = t.id === "ooc" ? "ooc" : t.id === "narrator" ? "ic" : "sub";
    return `<button type="button" class="glrp-mode" data-glrp-action="${action}"${action === "sub" ? ` data-glrp-sub="${t.id}"` : ""}`
      + ` data-glrp-tone="${t.id}" aria-pressed="${t.pressed}"${t.disabled ? " disabled" : ""}`
      + ` data-tooltip="${esc(tip)}"${key ? ` aria-keyshortcuts="${esc(key.replace(/\s/g, ""))}"` : ""}>`
      + `<i class="glrp-ico fa-solid ${MODE_ICONS[t.id]}" aria-hidden="true"></i><span>${esc(t.id === "narrator" ? L.narrate : t.id === "ooc" ? L.ooc : L.sub[t.id])}</span></button>`;
  }).join("");
  const ink = at >= 0 ? `<span class="glrp-ink" style="--glrp-at: ${at}" aria-hidden="true"></span>` : "";
  const emote = s.emotes ? `<button type="button" class="glrp-emote" data-glrp-action="emote" data-tooltip="${esc(L.emote)}" aria-label="${esc(L.emote)}"><i class="fa-regular fa-face-smile" aria-hidden="true"></i></button>` : "";
  return `<div class="glrp-row">${top}${emote}</div>`
    + `<div class="glrp-modes" role="group" aria-label="${esc(L.switchLabel)}" data-at="${at}" style="--glrp-tabs: ${tabs.length}">${ink}${strip}</div>`;
}

/**
 * The GM's ON MIC badge beside the chip while the speaker is marked: the same paper slab and meter the
 * token's plate wears, so the bar and the map say it the same way. The sidebar is narrow, so the words
 * are its name and tooltip, not its face.
 */
function onMicHTML(L) {
  const tip = [L.onMic, L.onMicHint].filter(Boolean).join(" · ");
  return `<span class="glrp-onmic" role="status" aria-label="${esc(tip)}" data-tooltip="${esc(tip)}">${meterHTML()}</span>`;
}

function speakerChipHTML(speaker, L, open) {
  const source = speaker.source && L.source[speaker.source];
  const tip = [L.chipTitle, speaker.name, source].filter(Boolean).join(" · ");
  return `<button type="button" class="glrp-chip" data-glrp-action="picker" aria-haspopup="listbox" aria-expanded="${Boolean(open)}"`
    + ` data-tooltip="${esc(tip)}" aria-label="${esc(tip)}">${avatarHTML({ img: speaker.img, name: speaker.name })}`
    + `<span class="glrp-chip-name">${esc(speaker.name)}</span>`
    + `</button>`;
}

/**
 * The speaker picker.
 * @param {{groups: {heading: string, rows: {key: string, name: string, img: string|null, selected: boolean, tag?: string}[]}[]}} picker
 */
export function pickerHTML(picker, L) {
  const groups = (picker.groups ?? []).filter((g) => g.rows?.length);
  const body = groups.map((g) => `<h4 class="glrp-picker-head">${esc(g.heading)}</h4>${g.rows.map((r) => (
    `<button type="button" class="glrp-picker-row" role="option" data-glrp-action="pick" data-glrp-key="${esc(r.key)}" aria-selected="${Boolean(r.selected)}">`
    + `${avatarHTML({ img: r.img, name: r.name })}<span class="glrp-picker-name">${esc(r.name)}</span>`
    + `${r.tag ? `<small class="glrp-picker-tag">${esc(r.tag)}</small>` : ""}</button>`
  )).join("")}`).join("");
  return `<div class="glrp-picker" role="listbox" aria-label="${esc(L.pickerLabel)}">${body}</div>`;
}

/* ── the chat log ──────────────────────────────────────────────────────────── */

/**
 * The head of an in-character entry in the chat log, which replaces Foundry's sender line: the
 * portrait, then the name and what kind of line it is on one line.
 *
 * @param {object} v
 * @param {string} v.mode    say | do | think | narrator
 * @param {string} v.name    what this viewer may read: the name, or "Unknown"
 * @param {string|null} v.img
 * @param {string} v.label   Says, Does, Thinks, Narrator
 * @param {boolean} [v.hiddenFromPlayers]  GM only: players read "Unknown" for this speaker
 * @param {string} [v.hiddenHint]
 */
export function logHeadHTML(v) {
  if (v.mode === "narrator") return `<div class="glrp-rule">${esc(v.label)}</div>`;
  const hidden = v.hiddenFromPlayers
    ? ` <i class="glrp-hidden fa-solid fa-eye-slash" data-tooltip="${esc(v.hiddenHint ?? "")}" aria-label="${esc(v.hiddenHint ?? "")}"></i>`
    : "";
  return `<div class="glrp-head">${avatarHTML({ img: v.img, name: v.name, cls: "glrp-portrait" })}`
    + `<div class="glrp-who"><span class="glrp-name">${esc(v.name)}${hidden}</span><span class="glrp-label">${voiceMark(v.mode)}${esc(v.label)}</span></div></div>`;
}

/** The small OOC tag beside an out-of-character entry's sender. */
export function oocTagHTML(label) {
  return `<span class="glrp-ooc-tag">${esc(label)}</span>`;
}

/* ── over the canvas ───────────────────────────────────────────────────────── */

/**
 * One line over a token: a balloon for Say and Think, a caption for Do.
 * `text` is plain text; it is escaped here.
 */
export function bubbleLineHTML({ mode, name, text, img }) {
  if (mode === "do") return `<div class="glrp-cap-line">${voiceMark(mode)}${leadHTML(name, wordsHTML(text, true))}</div>`;
  const cameo = img ? `<span class="glrp-cameo" aria-hidden="true">${avatarHTML({ img, name })}</span>` : "";
  return `<div class="glrp-balloon">${cameo}<span class="glrp-balloon-who">${voiceMark(mode)}${esc(name)}</span><span class="glrp-balloon-txt">${lineHTML(mode, text)}</span></div>`;
}

/** What hangs under a stack of balloons: a tail for Say, two beads for Think. */
export function bubbleTailHTML(mode) {
  if (mode === "think") return `<div class="glrp-puffs" aria-hidden="true"><i></i><i></i></div>`;
  if (mode === "say") return `<div class="glrp-tail" aria-hidden="true"></div>`;
  return "";
}

/** The "…" over a token while its player is writing in character. Carries no text at all. */
export function typingHTML() {
  return `<div class="glrp-typing" aria-hidden="true"><i></i><i></i><i></i></div>`;
}

/** A line in the caption lane at the bottom of the screen. */
export function laneLineHTML({ mode, name, img, text }) {
  if (mode === "narrator") return `<div class="glrp-line glrp-line--narr"><div class="glrp-line-txt">${wordsHTML(text, true)}</div></div>`;
  const txt = mode === "do" ? voiceMark(mode) + leadHTML(name, wordsHTML(text, true)) : lineHTML(mode, text);
  const who = mode === "do" ? "" : `<div class="glrp-line-who">${voiceMark(mode)}${esc(name)}</div>`;
  return `<div class="glrp-line">${avatarHTML({ img, name, cls: "glrp-line-art" })}<div class="glrp-line-body">${who}<div class="glrp-line-txt"${quoteEdgeAttrs(mode, text)}>${txt}</div></div></div>`;
}

/* ── who is speaking ───────────────────────────────────────────────────────── */

/** Four bars that rise with the speaker's voice. Each bar's share of the level is its own `--j`. */
export function meterHTML() {
  const bars = [0.55, 0.9, 1, 0.7].map((j) => `<i style="--j: ${j}"></i>`).join("");
  return `<span class="glrp-meter" aria-hidden="true">${bars}</span>`;
}

/** One fan of three bars; the first is the one beside the name. */
function fanHTML(side) {
  return `<span class="glrp-speak-fan glrp-speak-fan--${side}" aria-hidden="true"><i></i><i></i><i></i></span>`;
}

/**
 * The speaking tag over a token: the name this viewer may read between two fans of bars, on a paper
 * rule that runs into the wedge pointing at the token. Placed by JS at the token's top edge. `unknown`
 * sets a hidden name as a label, so "Unknown" reads as a state and not as somebody called that.
 * `name` is shortened (`speakerTagParts`) and escaped here.
 */
export function speakingHTML({ name, unknown = false }) {
  const cls = unknown ? "glrp-speak-name glrp-speak-name--unknown" : "glrp-speak-name";
  return `<div class="glrp-speak"><div class="glrp-speak-tag">${fanHTML("l")}`
    + `<b class="${cls}">${speakingNameHTML(name)}</b>${fanHTML("r")}</div>`
    + `<i class="glrp-speak-wedge" aria-hidden="true"></i></div>`;
}

/** The tag's name: the head, which may clip, and the kept last word apart, which never does. Escaped. */
export function speakingNameHTML(name) {
  const { head, tail } = speakerTagParts(name);
  return `<span class="glrp-speak-head">${esc(head)}</span>${tail ? `<span class="glrp-speak-tail">${esc(tail)}</span>` : ""}`;
}

/**
 * The plate a viewer sees in the caption lane when the speaker is on another scene, out of their sight
 * or off their screen. `label` is "Speaking"; the chevron that points the way is a separate element
 * (`speakingEdgeHTML`), drawn only when the token is on this viewer's scene.
 */
export function speakingLaneHTML({ name, img, label }) {
  return `<div class="glrp-speak-lane">${avatarHTML({ img, name, cls: "glrp-speak-art" })}`
    + `<span class="glrp-speak-body"><small class="glrp-speak-label">${meterHTML()}${esc(label)}</small><b class="glrp-speak-name">${esc(name)}</b></span></div>`;
}

/** The chevron on the screen's edge, pointing toward a speaker off screen. */
export function speakingEdgeHTML() {
  return `<div class="glrp-speak-edge" aria-hidden="true"></div>`;
}
