/**
 * GLUniverse Suite: the thirty emotes, as every reader of a line sees them.
 *
 * Pure but for `drawEmotes`. Our own drawings: three rows of ten, as the letters on a keyboard are,
 * so each has one key that never moves. In a line `:joy:` is one. Roleplay Chat's bubbles, the chat
 * log and the stream's cards all draw a line's emotes through here; while the Emotes feature is off
 * they show what was typed.
 */

import { SUITE_ID } from "./const.mjs";
import { escapeHTML } from "./util.mjs";

const row = (...all) => Object.freeze(all.map(([slug, code, words]) => Object.freeze({ slug, code, words: Object.freeze(words.split(", ")) })));

/** `code` is the place of its key, whatever stands on it; `words` is what it is found by besides its name. */
export const EMOTE_ROWS = Object.freeze([
  row(
    ["joy", "KeyQ", "happy, smile, yay, ดีใจ"],
    ["laughing", "KeyW", "haha, lol, 555, ขำ"],
    ["love", "KeyE", "heart, aww, รัก"],
    ["proud", "KeyR", "smug, cool, ภูมิใจ"],
    ["relief", "KeyT", "phew, โล่งอก"],
    ["anger", "KeyY", "angry, mad, grr, โกรธ"],
    ["sorrow", "KeyU", "sad, cry, เศร้า, ร้องไห้"],
    ["fear", "KeyI", "scared, afraid, กลัว"],
    ["disgust", "KeyO", "yuck, eww, แหวะ"],
    ["shame", "KeyP", "blush, oops, เขิน, อาย"],
  ),
  row(
    ["surprise", "KeyA", "wow, shock, gasp, ตกใจ"],
    ["awe", "KeyS", "amazing, stars, ว้าว"],
    ["thinking", "KeyD", "hmm, wonder, คิด"],
    ["idea", "KeyF", "aha, got it, ปิ๊ง"],
    ["confused", "KeyG", "what, huh, งง"],
    ["doubt", "KeyH", "sus, really, สงสัย"],
    ["unmoved", "KeyJ", "meh, bored, เฉย"],
    ["sly", "KeyK", "smirk, wink, plan, เจ้าเล่ห์"],
    ["tired", "KeyL", "sleepy, zzz, ง่วง"],
    ["hurt", "Semicolon", "ouch, pain, เจ็บ"],
  ),
  row(
    ["yes", "KeyZ", "ok, agree, thumb up, โอเค"],
    ["no", "KeyX", "nope, stop, ไม่"],
    ["wait", "KeyC", "hold on, hang on, เดี๋ยว"],
    ["look", "KeyV", "eyes, watch, ดู"],
    ["hush", "KeyB", "quiet, shh, เงียบ"],
    ["go", "KeyN", "run, there, ไป"],
    ["help", "KeyM", "sos, heal me, ช่วยด้วย"],
    ["cheer", "Comma", "clap, bravo, เก่งมาก"],
    ["thanks", "Period", "ty, ขอบคุณ, ไหว้"],
    ["sorry", "Slash", "my bad, ขอโทษ"],
  ),
]);

const ALL = EMOTE_ROWS.flat();
export const EMOTES = Object.freeze(ALL.map((e) => e.slug));
const KNOWN = new Set(EMOTES);
export const isEmote = (v) => typeof v === "string" && KNOWN.has(v);
export const emoteOfCode = (code) => ALL.find((e) => e.code === code)?.slug ?? null;

/** Those whose name begins like this (in the reader's language or ours), then those with another such word. */
export function findEmotes(words, nameOf = (s) => s) {
  const q = String(words ?? "").trim().toLowerCase();
  if (!q) return [];
  const byName = ALL.filter((e) => e.slug.startsWith(q) || String(nameOf(e.slug)).toLowerCase().startsWith(q));
  const byWord = ALL.filter((e) => !byName.includes(e) && e.words.some((w) => w.startsWith(q)));
  return [...byName, ...byWord].map((e) => e.slug);
}

const MARK = /:([a-z]+):/g;
/** A line cut into its words and its emotes: [{ text }] and [{ emote }]. */
export function emoteRuns(text) {
  const s = String(text ?? ""), out = [];
  let at = 0;
  for (const m of s.matchAll(MARK)) {
    if (!isEmote(m[1])) continue;
    if (m.index > at) out.push({ text: s.slice(at, m.index) });
    out.push({ emote: m[1] });
    at = m.index + m[0].length;
  }
  if (at < s.length || !out.length) out.push({ text: s.slice(at) });
  return out;
}
export const hasEmotes = (text) => emoteRuns(text).some((r) => r.emote);
/** The emote a line is, if it is one and nothing else. */
export function loneEmote(text) {
  const runs = emoteRuns(String(text ?? "").trim());
  return runs.length === 1 ? runs[0].emote ?? null : null;
}

/* ── drawing ───────────────────────────────────────────────────────────── */

let nameOf = null;
/** The Emotes feature says that emotes are drawn here, and what each is called. Null: they aren't. */
export function drawEmotes(names) { nameOf = names; }
export const emotesDrawn = () => !!nameOf;
export const emoteName = (slug) => nameOf?.(slug) ?? slug;

export const emoteSrc = (slug, size = 48) => `modules/${SUITE_ID}/assets/emotes/${size > 48 ? 128 : 48}/${slug}.webp`;

/** One emote, still, as in a line. `cls` is added to its class. */
export const emoteHTML = (slug, { cls = "", size = 48 } = {}) =>
  `<img class="glem-in${cls ? ` ${cls}` : ""}" src="${emoteSrc(slug, size)}" alt="${escapeHTML(emoteName(slug))}" data-emote="${slug}" draggable="false">`;

/** Plain words, escaped, with their emotes drawn if they are. `whole`: this is all of a line, so one emote alone in it is large. */
export function wordsHTML(text, whole = false) {
  if (!nameOf) return escapeHTML(text ?? "");
  const lone = whole ? loneEmote(text) : null;
  if (lone) return emoteHTML(lone, { cls: "is-lone", size: 128 });
  return emoteRuns(text).map((r) => (r.emote ? emoteHTML(r.emote) : escapeHTML(r.text))).join("");
}

/** The same as nodes, for a reader that builds no markup: words go in as text. */
export function wordNodes(text, whole = false) {
  const out = document.createDocumentFragment();
  if (!nameOf) { out.append(String(text ?? "")); return out; }
  const lone = whole ? loneEmote(text) : null;
  for (const r of lone ? [{ emote: lone }] : emoteRuns(text)) {
    if (!r.emote) { out.append(r.text); continue; }
    const img = document.createElement("img");
    img.className = lone ? "glem-in is-lone" : "glem-in";
    img.src = emoteSrc(r.emote, lone ? 128 : 48);
    img.alt = emoteName(r.emote);
    img.draggable = false;
    out.append(img);
  }
  return out;
}
