/**
 * Theatre — the data model.
 *
 * Pure. Every normaliser is TOTAL: it returns a complete object with every key
 * present whatever it is handed, because Foundry merges a flag update and a key
 * a value lacked would otherwise survive the write. Every normaliser also
 * reads the shapes older builds stored (Frame mode, the interlude style, the
 * Black cue), so an old world reads as the new model with nothing written.
 *
 * Entry (an entry of flags[SUITE_ID].th.shots): a Shot or a Prepared Hold.
 * {
 *   id:        string (stable, unique within the scene),
 *   kind:      "shot" | "hold",
 *   src:       a Shot's picture, image or video ("" = no picture yet; always "" on a Hold),
 *   eyebrow, title, subtitle: a Shot's title card,
 *   line:      a Prepared Hold's line over Limbo ("" = none),
 *   notes:     GM only, never drawn for a player,
 *   style:     STYLES key | null (null = the scene's default),
 *   face:      FACES key  | null (null = the scene's default),
 *   hold:      ms | null — how long the title stays (null = the scene's default),
 *   focus:     { x: 0..1, y: 0..1 } — the point kept in view wherever the picture is cropped,
 *   grade:     Stage light dials | null — the light this entry relights the cast to (null = leave it),
 *   folder:    Folder id | null,
 * }
 *
 * Folder (flags[SUITE_ID].th.folders, ordered): { id, name, color: "#rrggbb" | null }
 *
 * The Reel is always stored in PLAY order, and play order is folder order:
 * every folder's entries in turn, then the unfiled ones (`orderShots`).
 *
 * SceneConfig (flags[SUITE_ID].th.config):
 * { style: STYLES key, face: FACES key | null (null = the GM's default), hold: ms, tag: boolean, v: CONFIG_VERSION }
 *
 * PlayState (flags[SUITE_ID].th.state):
 * { shotId: string | null   — the Shot on air (null in Limbo, or before the first cut),
 *   limbo: Limbo | null     — set while a Hold rests,
 *   cue: Cue | null         — the last thing the GM fired,
 *   drawn: integer | null   — the cue seq whose picture is now the scene background }
 *
 * Limbo: { from: Shot id | null (the Shot left, which Return cuts back to),
 *          holdId: Prepared Hold id | null, line: string, hue: "#rrggbb" | null }
 *
 * Cue: { seq: integer (monotonic), at: server-time ms the cue starts,
 *        kind: CUE_KINDS, shotId: string | null, holdId: string | null, style: STYLES key,
 *        text: string, fromLimbo: boolean (the screen was resting in Limbo when it fired),
 *        draws: boolean (the scene background changes: clients reveal only once it is drawn) }
 *
 * RestoreData (flags[SUITE_ID].th.restore):
 * { background, backgroundColor, width, height, padding, gridType, tokenVision } | null
 */

import { escapeHTML, foldText, matchesQuery } from "../../core/util.mjs";
import { CUE_KINDS, DEFAULT_FACE, DEFAULT_STYLE, ENTRY_KINDS, FACES, STYLES, TIMING, VIDEO_RE } from "./constants.mjs";

// Only a number, or a string that spells one, is a value: `Number(null)` is 0,
// which turned a null focus into the top-left corner.
const num = (v, lo, hi, fallback) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};
const str = (v, fallback = "") => (typeof v === "string" ? v : fallback);
const hex = (v, fallback) => (/^#[0-9a-f]{6}$/i.test(String(v)) ? String(v).toLowerCase() : fallback);
const oneOf = (v, list, fallback) => (list.includes(v) ? v : fallback);
const orNull = (v, fn) => (v === null || v === undefined || v === "" ? null : fn(v));
const idOf = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** The retired "interlude" style: a text card over black. It reads as a Prepared Hold now. */
const LEGACY_INTERLUDE = "interlude";

/**
 * The scene config's shape version. v2 made a null face mean "the GM's
 * default"; v3 dropped Frame mode (`mode`) and the resting letterbox.
 */
export const CONFIG_VERSION = 3;

export const DEFAULT_CONFIG = Object.freeze({
  style: DEFAULT_STYLE, face: null, hold: TIMING.hold, tag: false, v: CONFIG_VERSION,
});

/**
 * Deterministic id for an entry that arrived without one: derived from its
 * position and source so every client mints the same id without a write.
 */
export function mintShotId(index, src = "") {
  let h = 2166136261;
  const s = `${index}|${src}`;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return `s${(h >>> 0).toString(36)}`;
}

/** A fresh, random id for an entry the GM is adding now. */
export function newShotId() {
  return `s${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

export function normalizeShot(raw, index = 0) {
  const s = raw && typeof raw === "object" ? raw : {};
  const legacyCard = s.style === LEGACY_INTERLUDE && s.kind !== "shot";
  const kind = legacyCard ? "hold" : oneOf(s.kind, ENTRY_KINDS, "shot");
  const rawSrc = str(s.src).trim();
  const focus = s.focus && typeof s.focus === "object" ? s.focus : {};
  // An interlude card's words were its title (or subtitle): they are the Hold's line now.
  const line = kind === "hold"
    ? str(s.line) || (legacyCard ? (str(s.title) || str(s.subtitle) || str(s.eyebrow)) : "")
    : "";
  return {
    id: typeof s.id === "string" && s.id.trim() ? s.id.trim() : mintShotId(index, rawSrc),
    kind,
    src: kind === "hold" ? "" : rawSrc,
    eyebrow: kind === "hold" ? "" : str(s.eyebrow),
    title: kind === "hold" ? "" : str(s.title),
    subtitle: kind === "hold" ? "" : str(s.subtitle),
    line,
    notes: str(s.notes),
    style: orNull(s.style, (v) => oneOf(v, STYLES, null)),
    face: orNull(s.face, (v) => (Object.hasOwn(FACES, v) ? v : null)),
    hold: orNull(s.hold, (v) => num(v, TIMING.holdMin, TIMING.holdMax, null)),
    focus: { x: num(focus.x, 0, 1, 0.5), y: num(focus.y, 0, 1, 0.5) },
    grade: s.grade && typeof s.grade === "object" ? s.grade : null,
    folder: idOf(s.folder),
  };
}

/** Normalise a whole Reel; duplicate ids are re-minted deterministically. */
export function normalizeShots(raw) {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? Object.values(raw) : [];
  const seen = new Set();
  return list.map((r, i) => {
    const shot = normalizeShot(r, i);
    if (seen.has(shot.id)) shot.id = mintShotId(i, `${shot.src}#dup`);
    seen.add(shot.id);
    return shot;
  });
}

export const isHold = (entry) => entry?.kind === "hold";
export const isShot = (entry) => !!entry && entry.kind !== "hold";

/* ── Folders ────────────────────────────────────────────────────────────── */

/** Deterministic id for a folder that arrived without one (same rule as entries). */
export function mintFolderId(index, name = "") {
  return `f${mintShotId(index, name).slice(1)}`;
}

/** A fresh, random id for a folder the GM is adding now. */
export function newFolderId() {
  return `f${newShotId().slice(1)}`;
}

export function normalizeFolder(raw, index = 0) {
  const f = raw && typeof raw === "object" ? raw : {};
  const name = str(f.name).trim();
  return {
    id: typeof f.id === "string" && f.id.trim() ? f.id.trim() : mintFolderId(index, name),
    name,
    color: orNull(f.color, (v) => hex(v, null)),
  };
}

/** Normalise the folder list; duplicate ids are re-minted deterministically. */
export function normalizeFolders(raw) {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? Object.values(raw) : [];
  const seen = new Set();
  return list.map((r, i) => {
    const folder = normalizeFolder(r, i);
    if (seen.has(folder.id)) folder.id = mintFolderId(i, `${folder.name}#dup`);
    seen.add(folder.id);
    return folder;
  });
}

/**
 * Put entries in play order: each folder's entries in folder order, then the
 * unfiled ones, keeping the stored order inside every group. An entry filed in
 * a folder that no longer exists reads as unfiled. Returns new objects.
 */
export function orderShots(shots, folders) {
  const rank = new Map((folders ?? []).map((f, i) => [f.id, i]));
  const last = rank.size;
  return (shots ?? [])
    .map((s, i) => ({ s: { ...s, folder: rank.has(s.folder) ? s.folder : null }, i }))
    .sort((a, b) => (rank.get(a.s.folder) ?? last) - (rank.get(b.s.folder) ?? last) || a.i - b.i)
    .map(({ s }) => s);
}

/**
 * Entries grouped for display, in play order: one group per folder (empty ones
 * included), then the unfiled group when it has entries or there are no
 * folders. Each entry carries its index in the whole play order.
 */
export function groupShots(shots, folders) {
  const ordered = orderShots(shots, folders);
  const groups = (folders ?? []).map((folder) => ({ folder, shots: [] }));
  const byId = new Map(groups.map((g) => [g.folder.id, g]));
  const unfiled = { folder: null, shots: [] };
  ordered.forEach((shot, index) => (byId.get(shot.folder) ?? unfiled).shots.push({ shot, index }));
  if (unfiled.shots.length || !groups.length) groups.push(unfiled);
  return groups;
}

/* ── Search ─────────────────────────────────────────────────────────────── */

export { foldText, matchesQuery };

/** Everything a GM might search an entry by: its title lines or line, notes, file name and folder. */
export function searchText(shot, folderName = "") {
  const file = String(shot?.src ?? "").split(/[\\/]/).pop();
  let decoded = file;
  try { decoded = decodeURIComponent(file); } catch { /* keep the raw name */ }
  return foldText([shot?.eyebrow, shot?.title, shot?.subtitle, shot?.line, shot?.notes, decoded, folderName].filter(Boolean).join(" "));
}

/* ── Config and state ───────────────────────────────────────────────────── */

export function normalizeConfig(raw) {
  const c = raw && typeof raw === "object" ? raw : {};
  const v = Number(c.v) || 1;
  return {
    style: oneOf(c.style, STYLES, DEFAULT_CONFIG.style),
    // Before v2 every scene stored the then-default face: it reads as following the GM's default.
    face: Object.hasOwn(FACES, c.face) && (v >= 2 || c.face !== DEFAULT_FACE) ? c.face : null,
    hold: num(c.hold, TIMING.holdMin, TIMING.holdMax, DEFAULT_CONFIG.hold),
    tag: c.tag === true,
    v: CONFIG_VERSION,
  };
}

/** True when a stored config predates this model (Frame mode, a resting letterbox). */
export const configNeedsMigration = (raw) => !raw || typeof raw !== "object" || (Number(raw.v) || 1) < CONFIG_VERSION;

export function normalizeCue(raw) {
  if (!raw || typeof raw !== "object") return null;
  const seq = Math.trunc(Number(raw.seq));
  const at = Number(raw.at);
  // A retired cue (black, clear, card) has nothing to play: the state it left is settled.
  if (!Number.isFinite(seq) || !Number.isFinite(at) || !CUE_KINDS.includes(raw.kind)) return null;
  return {
    seq,
    at,
    kind: raw.kind,
    shotId: idOf(raw.shotId),
    holdId: idOf(raw.holdId),
    style: oneOf(raw.style, STYLES, DEFAULT_STYLE),
    text: str(raw.text),
    fromLimbo: raw.fromLimbo === true,
    draws: raw.draws === true,
  };
}

export function normalizeLimbo(raw) {
  if (!raw || typeof raw !== "object") return null;
  return {
    from: idOf(raw.from),
    holdId: idOf(raw.holdId),
    line: str(raw.line),
    hue: orNull(raw.hue, (v) => hex(v, null)),
    // The GM's Stage dials on the Shot left, so a Return (or a Stop) gives them back.
    dials: raw.dials && typeof raw.dials === "object" && !Array.isArray(raw.dials) ? raw.dials : null,
  };
}

export function normalizeState(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  let limbo = normalizeLimbo(s.limbo);
  const shotId = idOf(s.shotId);
  // The retired Black cue held the hidden Shot in cue.shotId: it reads as Limbo, left from that Shot.
  if (!limbo && !shotId && s.cue && typeof s.cue === "object" && s.cue.kind === "black") {
    limbo = { from: idOf(s.cue.shotId), holdId: null, line: "", hue: null, dials: null };
  }
  // The legacy seq is kept (it is monotonic) so the next cue never repeats a number.
  const cue = normalizeCue(s.cue);
  const legacySeq = !cue && s.cue && typeof s.cue === "object" ? Math.trunc(Number(s.cue.seq)) : NaN;
  return {
    shotId: limbo ? null : shotId,
    limbo,
    cue,
    seq: cue?.seq ?? (Number.isFinite(legacySeq) ? legacySeq : 0),
    drawn: typeof s.drawn === "number" && Number.isFinite(s.drawn) ? Math.trunc(s.drawn) : null,
  };
}

/** The state as it is stored (the read-only `seq` is derived, never written). */
export function storedState(state) {
  const { seq: _seq, ...rest } = normalizeState(state);
  return rest;
}

/* ── Resolution: an entry's effective values against its scene ─────────── */

export const resolveStyle = (shot, config) => shot?.style ?? config.style;
/** `fallback` is the GM's default typeface, for a scene that does not pick its own. */
export const resolveFace = (shot, config, fallback = DEFAULT_FACE) => shot?.face ?? config?.face ?? fallback;
export const resolveHold = (shot, config) => shot?.hold ?? config.hold;
export const isVideo = (src) => VIDEO_RE.test(String(src ?? ""));

/** Title fields a viewer is shown. GM notes are never part of it. */
export function titleOf(shot) {
  return { eyebrow: shot?.eyebrow ?? "", title: shot?.title ?? "", subtitle: shot?.subtitle ?? "" };
}

/** A title with no text at all draws nothing (the transition still plays). */
export const hasTitle = (shot) => !!(shot && (shot.eyebrow || shot.title || shot.subtitle));

/** What the GM sees an entry called in the window and the palette. */
export function entryLabel(shot, untitled = "Untitled") {
  if (isHold(shot)) return shot.line || untitled;
  return shot?.title || shot?.eyebrow || shot?.subtitle || untitled;
}

/**
 * The chat line a cut posts (th.chatOnCut): a Shot's title lines, or a Prepared
 * Hold's line, escaped, as the markup styles/theatre.css draws. Pure, so the
 * preview draws this exact string.
 */
export function cutLineMarkup(entry) {
  const line = (cls, v) => (v ? `<div class="glth-chat-${cls}">${escapeHTML(v)}</div>` : "");
  if (isHold(entry)) return `<div class="glth-chat-cut glth-chat-cut--hold gl-type">${line("line", entry.line)}</div>`;
  const t = titleOf(entry);
  return `<div class="glth-chat-cut gl-type">${line("eyebrow", t.eyebrow)}${line("title", t.title)}${line("subtitle", t.subtitle)}</div>`;
}

/**
 * Default title for a Shot imported from a file: the filename, de-slugged.
 * "the-drowned-chapel_02.webp" → "The Drowned Chapel".
 */
export function titleFromFilename(path) {
  const base = String(path ?? "").split(/[\\/]/).pop().replace(/\.[^.]+$/, "");
  let name = base;
  try { name = decodeURIComponent(base); } catch { /* keep it raw */ }
  return name
    .replace(/[_-]+/g, " ")
    .replace(/\s*\d+$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/* ── The next and previous entries in play order ────────────────────────── */

/**
 * Where Next and Previous go from the current state: from the Shot on air, or
 * from the Prepared Hold resting (or, in an ad-hoc Hold, the Shot that was left).
 */
export function anchorId(state) {
  if (state?.limbo) return state.limbo.holdId ?? state.limbo.from ?? null;
  return state?.shotId ?? null;
}
