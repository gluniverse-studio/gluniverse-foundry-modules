/**
 * Theatre window — its view: the model and the markup.
 *
 * PURE: no `game`, `canvas`, `foundry`, `ui` or `Hooks`, and no DOM. The app
 * (window.mjs) reads the store and hands the values here; the preview page
 * (tools/theatre-apps-preview.mjs) hands it fixtures and renders the same
 * markup.
 *
 *   windowModel(input, L)   what the window shows
 *   renderWindow(model, L)  its markup (a string)
 *   patchFromForm(f, kind)  the patch Save writes, from the entry form's fields
 *   coverCrop(iw, ih, focus) the 16:9 crop the stream login frames, as fractions
 *
 * One window, four faces: Start (a scene without Theatre), the Deck (in play),
 * the Deck collapsed to one line, and Edit (the Reel and one entry's form).
 *
 * It reads like a vision mixer: PROGRAM is what the table sees (red), the CUED
 * entry is the one the GM has lined up (green), and Go takes cued to program.
 * A Hold rests the screen in Limbo, which is neither: quiet steel, no hue.
 *
 * Every name the entry form carries is one `patchFromForm` reads, so the draft
 * and the form cannot disagree. Every typed value is escaped here; a tooltip
 * that carries one is `data-tooltip-text`, which Foundry never reads as markup.
 */

import { escapeHTML } from "../../../core/util.mjs";
import { FACE_KEYS, STYLES, TIMING } from "../constants.mjs";
import {
  anchorId, groupShots, isHold, isShot, normalizeShot, resolveFace, resolveHold, resolveStyle, searchText,
} from "../model.mjs";
import { faceSecondaryStyle, faceSpecimenStyle, folderStyle, isVideoSrc } from "./shared.mjs";

/** The folder filter's "whole Reel" value. */
export const ALL = "*";
/** The two sizes of the window while Theatre runs. */
export const VIEWS = Object.freeze(["deck", "edit"]);
/** The shape the stream login frames a Shot in. */
export const BROADCAST_ASPECT = 16 / 9;

const e = escapeHTML;
const attr = (name, on) => (on ? ` ${name}` : "");
const icon = (cls) => `<i class="${e(cls)}" aria-hidden="true"></i>`;
const hexOr = (v) => (/^#[0-9a-f]{6}$/i.test(String(v ?? "")) ? String(v) : "");
const pct = (v) => `${Math.round((Number(v) || 0) * 100)}%`;
const focusCss = (f) => `${pct(f?.x ?? 0.5)} ${pct(f?.y ?? 0.5)}`;

export const sec = (ms) => Math.round((ms / 1000) * 10) / 10;

/**
 * The part of a picture the stream login shows: the broadcast is covered, and
 * the Focus point is kept as near the middle as the picture's edges allow.
 * Resolves fractions of the picture ({ left, top, width, height }, 0..1).
 */
export function coverCrop(iw, ih, focus = { x: 0.5, y: 0.5 }, aspect = BROADCAST_ASPECT) {
  if (!(iw > 0 && ih > 0)) return { left: 0, top: 0, width: 1, height: 1 };
  const w = Math.min(1, (ih * aspect) / iw);
  const h = Math.min(1, iw / aspect / ih);
  const clamp = (v, span) => Math.min(1 - span, Math.max(0, v - span / 2));
  return { left: clamp(Number(focus?.x ?? 0.5), w), top: clamp(Number(focus?.y ?? 0.5), h), width: w, height: h };
}

/**
 * Every field the entry form edits. The patch Save writes is exactly these:
 * a Shot's picture, title card, notes, transition, typeface, title hold and
 * Focus point; a Prepared Hold's line, notes, transition and typeface. The
 * folder is not here: filing writes at once.
 */
export function patchFromForm(f, kind = "shot", base = null) {
  const b = base ?? normalizeShot({});
  const num = (v, fb) => (v === "" || v == null || !Number.isFinite(Number(v)) ? fb : Number(v));
  if (kind === "hold") {
    return {
      line: String(f.line ?? ""),
      notes: String(f.notes ?? ""),
      style: f.style || null,
      face: f.face || null,
    };
  }
  const holdSec = String(f.hold ?? "").trim();
  return {
    src: String(f.src ?? "").trim(),
    eyebrow: String(f.eyebrow ?? ""),
    title: String(f.title ?? ""),
    subtitle: String(f.subtitle ?? ""),
    notes: String(f.notes ?? ""),
    style: f.style || null,
    face: f.face || null,
    hold: holdSec === "" || !Number.isFinite(Number(holdSec)) ? null : Number(holdSec) * 1000,
    focus: { x: num(f.focus?.x, b.focus.x), y: num(f.focus?.y, b.focus.y) },
  };
}

/* ── model ──────────────────────────────────────────────────────────────── */

/**
 * @param {object} input
 * @param {boolean} input.running     Theatre runs on the viewed scene
 * @param {string} input.sceneName
 * @param {boolean} [input.hasPicture] the scene has a background of its own (Start)
 * @param {object[]} input.shots      the Reel, in play order (kept entries too, before Start)
 * @param {object[]} input.folders    @param {object} input.config   @param {object} input.state
 * @param {string|null} input.selectedId  the cued entry (Deck) / the entry being edited (Edit)
 * @param {"deck"|"edit"} input.view  @param {boolean} input.collapsed
 * @param {string} input.goStyle      "" (the entry's own) or a style key, for the next Go
 * @param {string} input.filter       ALL, "" (unfiled) or a folder id
 * @param {string} input.query        the search text
 * @param {{ id: string, values: object }|null} input.draft
 * @param {Set<string>} input.shut    collapsed folder ids in the Edit list ("" = unfiled)
 * @param {boolean} input.stage       the Stage feature is running
 * @param {string} input.face         the GM's default title typeface
 * @param {boolean} input.settings    the scene-defaults panel is open
 * @param {(key: string, data?: object) => string} L
 */
export function windowModel(input, L) {
  const {
    running = false, sceneName = "", hasPicture = false, shots = [], folders = [], config = {}, state = {},
    selectedId = null, view = "deck", collapsed = false, goStyle = "", filter = ALL, query = "", draft = null,
    shut = new Set(), stage = false, face: gmFace, settings = false,
  } = input;

  if (!running) {
    return { mode: "start", sceneName, hasPicture, kept: shots.length };
  }

  const styleName = (k) => L(`GLTH.style.${k}.name`);
  const faceName = (k) => L(`GLTH.face.${k}`);
  const labelOf = (s) => (isHold(s) ? s.line || L("GLTH.deck.noLine") : s.title || s.eyebrow || s.subtitle || L("GLTH.app.untitled"));
  const untitledOf = (s) => (isHold(s) ? !s.line : !(s.title || s.eyebrow || s.subtitle));
  const byId = (id) => (id ? shots.find((s) => s.id === id) ?? null : null);
  const indexOf = (id) => shots.findIndex((s) => s.id === id);
  const mode = view === "edit" ? "edit" : "deck";

  const limbo = state.limbo ?? null;
  const inLimbo = !!limbo;
  const onAir = !inLimbo && isShot(byId(state.shotId)) ? byId(state.shotId) : null;
  const resting = inLimbo && isHold(byId(limbo.holdId)) ? byId(limbo.holdId) : null;
  const back = inLimbo && isShot(byId(limbo.from)) ? byId(limbo.from) : null;
  /** The entry the table is on: the Shot on air, or the Prepared Hold resting. */
  const liveId = onAir?.id ?? resting?.id ?? null;
  const anchor = indexOf(anchorId(state));
  const hasFolders = folders.length > 0;
  const dirtyId = draft?.id ?? null;

  const entry = (s, i, folderName) => {
    const hold = isHold(s);
    return {
      id: s.id,
      pos: i,
      index: i + 1,
      hold,
      folder: s.folder ?? "",
      search: searchText(s, folderName),
      src: s.src,
      hasSrc: !!s.src,
      video: isVideoSrc(s.src),
      focus: focusCss(s.focus),
      label: labelOf(s),
      untitled: untitledOf(s),
      style: styleName(resolveStyle(s, config)),
      styleOverride: s.style != null,
      live: s.id === liveId,
      returns: !!back && s.id === back.id,
      cued: s.id === selectedId,
      hasNotes: !!String(s.notes ?? "").trim(),
      hasGrade: !!s.grade,
      dirty: s.id === dirtyId,
      sub: hold ? L("GLTH.kind.hold") : (s.title ? [s.eyebrow, s.subtitle].filter(Boolean).join(" · ") : ""),
    };
  };

  /* The Reel in play order. With folders, each group opens with a slate (Deck) or a header (Edit). */
  const grouped = groupShots(shots, folders);
  const entries = [];
  const reel = [];
  const groups = [];
  const chips = [{ value: ALL, label: L("GLTH.folders.all"), count: shots.length, all: true, active: filter === ALL }];
  for (const g of grouped) {
    const name = g.folder ? (g.folder.name || L("GLTH.folders.untitled")) : L("GLTH.folders.unfiled");
    const style = g.folder ? folderStyle(g.folder.color) : "";
    const value = g.folder?.id ?? "";
    const rows = g.shots.map(({ shot: s, index }) => entry(s, index, g.folder?.name ?? ""));
    if (hasFolders) {
      chips.push({ value, label: name, count: rows.length, style, unfiled: !g.folder, active: filter === value });
      if (rows.length) reel.push({ slate: true, folder: value, name, style, unfiled: !g.folder, count: rows.length });
    }
    for (const r of rows) { entries.push(r); reel.push(r); }
    groups.push({ id: value, name, style, unfiled: !g.folder, real: !!g.folder, count: rows.length, shut: shut.has(value), rows, head: hasFolders });
  }

  /* Program: what the table sees. */
  let program;
  if (inLimbo) {
    program = {
      kind: "limbo",
      line: limbo.line,
      hue: hexOr(limbo.hue),
      prepared: !!resting,
      index: resting ? indexOf(resting.id) + 1 : null,
      back: back ? { index: indexOf(back.id) + 1, label: labelOf(back) } : null,
    };
  } else if (onAir) {
    program = { kind: "live", label: labelOf(onAir), index: indexOf(onAir.id) + 1, src: onAir.src, video: isVideoSrc(onAir.src), focus: focusCss(onAir.focus) };
  } else {
    program = { kind: "idle" };
  }

  /* The cued entry: only the GM sees it. */
  const sel = byId(selectedId);
  const selFace = resolveFace(sel, config, gmFace);
  const cued = sel ? {
    id: sel.id,
    hold: isHold(sel),
    index: indexOf(sel.id) + 1,
    src: sel.src,
    hasSrc: !!sel.src,
    video: isVideoSrc(sel.src),
    focus: focusCss(sel.focus),
    eyebrow: sel.eyebrow,
    title: sel.title,
    subtitle: sel.subtitle,
    hasTitle: !!(sel.eyebrow || sel.title || sel.subtitle),
    line: sel.line,
    label: labelOf(sel),
    untitled: untitledOf(sel),
    notes: sel.notes,
    live: sel.id === liveId,
    style: styleName(resolveStyle(sel, config)),
    titleStyle: faceSpecimenStyle(selFace),
    secondaryStyle: faceSecondaryStyle(selFace),
  } : null;

  const transport = {
    canPrev: anchor > 0,
    canNext: shots.length > 0 && anchor < shots.length - 1,
    // Go has nothing to do on the entry the table is already on.
    canGo: !!sel && sel.id !== liveId,
    canHold: !inLimbo,
    canReturn: inLimbo && !!back,
    canTitle: !!onAir,
    inLimbo,
    goStyles: [
      { value: "", label: L("GLTH.deck.goOwn"), selected: !goStyle },
      ...STYLES.map((k) => ({ value: k, label: styleName(k), selected: goStyle === k })),
    ],
  };

  const cfgFace = config.face ?? null;
  const scene = {
    open: settings,
    styles: STYLES.map((k) => ({ value: k, label: styleName(k), selected: config.style === k })),
    styleHint: L(`GLTH.style.${config.style}.hint`),
    faces: [
      { value: "", label: L("GLTH.edit.worldFace", { name: faceName(gmFace) }), selected: !cfgFace },
      ...FACE_KEYS.map((k) => ({ value: k, label: faceName(k), selected: cfgFace === k })),
    ],
    holdSec: sec(config.hold ?? TIMING.hold),
    holdMin: sec(TIMING.holdMin),
    holdMax: sec(TIMING.holdMax),
    tag: !!config.tag,
  };

  /* Edit: the selected entry's form. The draft wins over what is stored. */
  let detail = null;
  if (mode === "edit" && sel) {
    const hold = isHold(sel);
    const d = draft && draft.id === sel.id ? normalizeShot({ ...sel, ...draft.values, id: sel.id, kind: sel.kind }) : sel;
    const dFace = resolveFace(d, config, gmFace);
    const reelFace = config.face ?? gmFace;
    detail = {
      id: sel.id,
      hold,
      index: indexOf(sel.id) + 1,
      label: labelOf(d),
      live: sel.id === liveId,
      dirty: !!draft && draft.id === sel.id,
      src: d.src,
      hasSrc: !!d.src,
      video: isVideoSrc(d.src),
      focusX: d.focus.x,
      focusY: d.focus.y,
      eyebrow: d.eyebrow,
      title: d.title,
      subtitle: d.subtitle,
      line: d.line,
      notes: d.notes,
      styles: [
        { value: "", label: L("GLTH.edit.reelDefault", { name: styleName(config.style) }), selected: d.style == null },
        ...STYLES.map((k) => ({ value: k, label: styleName(k), selected: d.style === k })),
      ],
      faces: [
        { value: "", label: L("GLTH.edit.reelDefault", { name: faceName(reelFace) }), selected: d.face == null },
        ...FACE_KEYS.map((k) => ({ value: k, label: faceName(k), selected: d.face === k })),
      ],
      holdSec: d.hold == null ? "" : sec(d.hold),
      holdDefault: sec(resolveHold(null, config)),
      holdMin: sec(TIMING.holdMin),
      holdMax: sec(TIMING.holdMax),
      folderId: sel.folder ?? "",
      folders: [
        { value: "", label: L("GLTH.folders.unfiled"), selected: !sel.folder },
        ...folders.map((f) => ({ value: f.id, label: f.name || L("GLTH.folders.untitled"), selected: sel.folder === f.id })),
      ],
      titleStyle: faceSpecimenStyle(dFace),
      secondaryStyle: faceSecondaryStyle(dFace),
      specimen: d.title || L("GLTH.edit.specimen"),
      specimenSub: d.subtitle || d.eyebrow || "",
      stage,
      hasGrade: !!sel.grade,
    };
  }

  return {
    mode,
    collapsed: mode === "deck" && collapsed,
    sceneName,
    empty: !shots.length,
    count: entries.length,
    countLabel: L("GLTH.deck.count", { n: entries.length }),
    query,
    hasFolders,
    entries,
    reel,
    groups,
    chips,
    program,
    cued,
    transport,
    scene,
    detail,
    dirty: !!detail?.dirty,
  };
}

/* ── markup: shared pieces ──────────────────────────────────────────────── */

const tipText = (label) => ` data-tooltip-text="${e(label)}" aria-label="${e(label)}"`;

/** A square icon button. `on` (true/false) makes it a toggle. */
function tbtn(action, iconCls, label, { disabled = false, on = null, cls = "", extra = "" } = {}) {
  return `<button type="button" class="glth-w-tbtn${cls ? ` ${cls}` : ""}${on ? " is-on" : ""}" data-action="${action}"${attr("disabled", disabled)}`
    + `${on === null ? "" : ` aria-pressed="${on ? "true" : "false"}"`}${tipText(label)}${extra}>${icon(iconCls)}</button>`;
}

function mini(action, iconCls, label, cls = "") {
  return `<button type="button" class="glth-mini${cls ? ` ${cls}` : ""}" data-action="${action}"${tipText(label)}>${icon(iconCls)}</button>`;
}

function options(list) {
  return list.map((o) => `<option value="${e(o.value)}"${attr("selected", o.selected)}>${e(o.label)}</option>`).join("");
}

function media(src, video, focus, { play = false, lazy = false } = {}) {
  if (!src) return `<span class="glth-w-blank">${icon("fa-regular fa-image")}</span>`;
  const pos = ` style="object-position: ${e(focus)}"`;
  if (video) {
    return play
      ? `<video class="glth-w-media" src="${e(src)}" muted loop autoplay playsinline${pos}></video>`
      : `<video class="glth-w-media" src="${e(src)}#t=0.1" muted preload="metadata" playsinline${pos}></video>`;
  }
  return `<img class="glth-w-media" src="${e(src)}" alt=""${lazy ? ` loading="lazy"` : ""} decoding="async" draggable="false"${pos}>`;
}

/** Limbo, drawn small: the living dark, with its line. Never a picture. */
function limboFace(line, L, { hue = "", style = "", empty = true } = {}) {
  const text = line
    ? `<span class="glth-w-limbo-line"${style ? ` style="${e(style)}"` : ""}>${e(line)}</span>`
    : (empty ? `<span class="glth-w-limbo-none">${e(L("GLTH.deck.noLine"))}</span>` : "");
  return `<span class="glth-w-limbo"${hue ? ` style="--glth-w-hue: ${e(hue)}"` : ""}><span class="glth-w-limbo-glow" aria-hidden="true"></span>${text}</span>`;
}

function search(m, L) {
  return `<label class="glth-search${m.query ? " is-active" : ""}">${icon("fa-solid fa-magnifying-glass")}`
    + `<input type="search" class="glth-search-input" data-search value="${e(m.query)}" spellcheck="false" autocomplete="off"`
    + ` placeholder="${e(L("GLTH.search.placeholder"))}" aria-label="${e(L("GLTH.search.label"))}" data-tooltip="${e(L(m.mode === "edit" ? "GLTH.search.hintEdit" : "GLTH.search.hint"))}"></label>`;
}

/* ── header and transport ───────────────────────────────────────────────── */

function programLine(m, L) {
  const p = m.program;
  if (p.kind === "limbo") {
    const back = p.back ? L("GLTH.deck.returnsTo", { n: p.back.index, name: p.back.label }) : L("GLTH.deck.returnsNowhere");
    return { cls: "is-limbo", kicker: L("GLTH.deck.inLimbo"), index: p.index, main: p.line || L("GLTH.deck.noLine"), mute: !p.line, sub: back };
  }
  if (p.kind === "live") return { cls: "is-live", kicker: L("GLTH.deck.onAir"), index: p.index, main: p.label, mute: false, sub: "" };
  return { cls: "is-idle", kicker: L("GLTH.deck.offAir"), index: null, main: L("GLTH.deck.nothingOnAir"), mute: true, sub: "" };
}

function program(m, L) {
  const p = m.program;
  const t = programLine(m, L);
  const thumb = p.kind === "limbo" ? limboFace("", L, { hue: p.hue, empty: false })
    : p.kind === "live" ? media(p.src, p.video, p.focus, { play: true }) : "";
  return `<div class="glth-w-program ${t.cls}" aria-live="polite">`
    + `<span class="glth-w-program-thumb" aria-hidden="true">${thumb}</span>`
    + `<span class="glth-w-program-text"><span class="glth-w-program-kicker"><span class="glth-w-onair">${e(t.kicker)}</span>`
    + `${t.index ? `<span class="glth-w-program-index">${t.index}</span>` : ""}</span>`
    + `<span class="glth-w-program-main${t.mute ? " is-mute" : ""}" data-tooltip-text="${e(t.main)}">${e(t.main)}</span>`
    + `${t.sub ? `<span class="glth-w-program-sub">${icon("fa-solid fa-rotate-left")}${e(t.sub)}</span>` : ""}</span></div>`;
}

/** Hold while a Shot is on air; Return while the screen rests in Limbo. */
function holdButton(m, L, compact = false) {
  const t = m.transport;
  if (t.inLimbo) {
    return `<button type="button" class="glth-w-cue glth-w-cue--return" data-action="ret" aria-label="${e(L("GLTH.deck.return"))}"${attr("disabled", !t.canReturn)} data-tooltip="${e(L("GLTH.deck.returnHint"))}">`
      + `${icon("fa-solid fa-rotate-left")}${compact ? "" : `<span>${e(L("GLTH.deck.return"))}</span>`}</button>`;
  }
  return `<button type="button" class="glth-w-cue glth-w-cue--hold" data-action="hold" aria-label="${e(L("GLTH.deck.hold"))}"${attr("disabled", !t.canHold)} data-tooltip="${e(L("GLTH.deck.holdHint"))}">`
    + `${icon("fa-solid fa-moon")}${compact ? "" : `<span>${e(L("GLTH.deck.hold"))}</span>`}</button>`;
}

function goButton(m, L, withStyle = true) {
  const t = m.transport;
  return `<span class="glth-w-take${withStyle ? "" : " is-bare"}"><button type="button" class="glth-w-go" data-action="go"${attr("disabled", !t.canGo)} data-tooltip="${e(L("GLTH.deck.goHint"))}">`
    + `${icon("fa-solid fa-play")}<span>${e(L("GLTH.deck.go"))}</span></button>`
    + (withStyle ? `<select class="glth-w-go-style" data-go-style aria-label="${e(L("GLTH.deck.goStyle"))}" data-tooltip="${e(L("GLTH.deck.goStyleHint"))}">${options(t.goStyles)}</select>` : "")
    + `</span>`;
}

function tools(m, L) {
  const edit = m.mode === "edit";
  return `<span class="glth-w-tools">`
    + (m.collapsed ? "" : tbtn("settings", "fa-solid fa-gear", L("GLTH.app.settings"), { on: m.scene.open }))
    + (m.collapsed ? "" : (edit
      ? tbtn("view", "fa-solid fa-down-left-and-up-right-to-center", L("GLTH.app.toDeck"), { extra: ` data-view="deck"` })
      : tbtn("view", "fa-solid fa-pen-ruler", L("GLTH.app.toEdit"), { extra: ` data-view="edit"` })))
    + (edit ? "" : tbtn("collapse", m.collapsed ? "fa-solid fa-chevron-up" : "fa-solid fa-chevron-down", L(m.collapsed ? "GLTH.app.expand" : "GLTH.app.collapse"), { extra: ` aria-expanded="${m.collapsed ? "false" : "true"}"` }))
    + tbtn("close", "fa-solid fa-xmark", L("GLTH.app.close"))
    + `</span>`;
}

function header(m, L) {
  if (m.collapsed) {
    const t = programLine(m, L);
    return `<header class="glth-w-head glth-w-head--line" data-drag>`
      + `<span class="glth-w-grip" aria-hidden="true">${icon("fa-solid fa-clapperboard")}</span>`
      + `<span class="glth-w-line-program ${t.cls}"><span class="glth-w-onair">${e(t.kicker)}</span>`
      + `<span class="glth-w-line-main${t.mute ? " is-mute" : ""}">${e(t.main)}</span></span>`
      + (m.cued && !m.cued.live ? `<span class="glth-w-line-cued" data-tooltip-text="${e(m.cued.label)}">${icon("fa-solid fa-angle-right")}<span>${e(m.cued.label)}</span></span>` : "")
      + `<span class="glth-w-line-take">`
      + tbtn("prev", "fa-solid fa-backward-step", L("GLTH.deck.prev"), { disabled: !m.transport.canPrev })
      + tbtn("next", "fa-solid fa-forward-step", L("GLTH.deck.next"), { disabled: !m.transport.canNext })
      + goButton(m, L, false) + holdButton(m, L, true) + `</span>`
      + tools(m, L) + `</header>`;
  }
  return `<header class="glth-w-head" data-drag>`
    + `<span class="glth-w-brand">${icon("fa-solid fa-clapperboard")}<span class="glth-w-name">${e(L("GLTH.app.title"))}</span>`
    + `${m.sceneName ? `<span class="glth-w-scene">${e(m.sceneName)}</span>` : ""}</span>`
    + (m.mode === "edit" ? editStatus(m, L) : "")
    + tools(m, L) + `</header>`;
}

/** Edit keeps one quiet line of what the table is on, so the GM never loses it. */
function editStatus(m, L) {
  const t = programLine(m, L);
  return `<span class="glth-w-status ${t.cls}"><span class="glth-w-onair">${e(t.kicker)}</span><span class="glth-w-status-main${t.mute ? " is-mute" : ""}">${e(t.main)}</span></span>`;
}

function bus(m, L) {
  const t = m.transport;
  return `<div class="glth-w-bus">${program(m, L)}`
    + `<div class="glth-w-transport"><div class="glth-w-bus-take">`
    + tbtn("prev", "fa-solid fa-backward-step", L("GLTH.deck.prev"), { disabled: !t.canPrev })
    + goButton(m, L)
    + tbtn("next", "fa-solid fa-forward-step", L("GLTH.deck.next"), { disabled: !t.canNext })
    + `</div><div class="glth-w-bus-cues">`
    + holdButton(m, L)
    + tbtn("reannounce", "fa-solid fa-heading", L("GLTH.deck.reannounce"), { disabled: !t.canTitle })
    + `</div></div>${monitor(m, L)}</div>`;
}

/** The live line: typed over Limbo, committed with Enter. */
function limboLine(m, L) {
  if (m.program.kind !== "limbo") return "";
  return `<label class="glth-w-liveline">${icon("fa-solid fa-moon")}<span class="glth-w-liveline-label">${e(L("GLTH.deck.lineLabel"))}</span>`
    + `<input type="text" class="glth-w-liveline-input" data-limbo-line value="${e(m.program.line)}" spellcheck="true" autocomplete="off" maxlength="240"`
    + ` placeholder="${e(L("GLTH.deck.linePlaceholder"))}" aria-label="${e(L("GLTH.deck.lineLabel"))}">`
    + `<span class="glth-w-key" aria-hidden="true">${e(L("GLTH.deck.lineKey"))}</span></label>`;
}

/* ── Deck: the cue monitor and the Reel ─────────────────────────────────── */

function monitor(m, L) {
  const s = m.cued;
  if (!s) {
    return `<aside class="glth-w-monitor" aria-label="${e(L("GLTH.deck.cuedHint"))}"><p class="glth-empty">${icon("fa-regular fa-hand-pointer")}${e(L("GLTH.deck.nothingCued"))}</p></aside>`;
  }
  const screen = s.hold ? limboFace("", L, { empty: false }) : media(s.src, s.video, s.focus, { play: true });
  const mark = L(s.live ? (s.hold ? "GLTH.deck.resting" : "GLTH.deck.onAir") : "GLTH.deck.cued");
  const title = [s.eyebrow, s.label, s.subtitle].filter(Boolean).join(" · ");
  return `<aside class="glth-w-monitor" aria-label="${e(L("GLTH.deck.cuedHint"))}" data-tooltip-text="${e(title)}">`
    + `<div class="glth-w-screen${s.live ? " is-live" : ""}${s.hold ? " is-hold" : ""}">${screen}</div>`
    + `<div class="glth-w-monitor-meta"><span class="glth-w-mark ${s.live ? "glth-w-mark--live" : "glth-w-mark--cue"}">${e(mark)}</span>`
    + `<span class="glth-w-num">${s.index}</span><span class="glth-w-monitor-style">${icon(s.hold ? "fa-solid fa-moon" : "fa-solid fa-film")}${e(s.hold ? L("GLTH.kind.hold") : s.style)}</span></div>`
    + `<span class="glth-w-monitor-label${s.untitled ? " is-untitled" : ""}">${e(s.label)}</span></aside>`;
}

function notes(m) {
  const text = m.cued?.notes?.trim();
  return text ? `<div class="glth-w-notes glth-scroll">${icon("fa-solid fa-note-sticky")}<p class="glth-w-notes-text">${e(text)}</p></div>` : "";
}

function flagsOf(f, L) {
  return [
    f.video ? `<i class="fa-solid fa-video" data-tooltip="${e(L("GLTH.app.video"))}"></i>` : "",
    f.styleOverride ? `<i class="fa-solid fa-wand-magic-sparkles" data-tooltip-text="${e(f.style)}"></i>` : "",
    f.hasGrade ? `<i class="fa-solid fa-lightbulb" data-tooltip="${e(L("GLTH.app.hasGrade"))}"></i>` : "",
    f.hasNotes ? `<i class="fa-solid fa-note-sticky" data-tooltip="${e(L("GLTH.app.hasNotes"))}"></i>` : "",
  ].join("");
}

function markOf(f, L) {
  if (f.live) return `<span class="glth-w-mark glth-w-mark--live">${e(L(f.hold ? "GLTH.deck.resting" : "GLTH.deck.onAir"))}</span>`;
  if (f.cued) return `<span class="glth-w-mark glth-w-mark--cue">${e(L("GLTH.deck.cued"))}</span>`;
  if (f.returns) return `<span class="glth-w-mark glth-w-mark--back">${e(L("GLTH.deck.return"))}</span>`;
  return "";
}

function frameHTML(f, L) {
  const flags = flagsOf(f, L);
  const pic = f.hold ? limboFace(f.untitled ? "" : f.label, L) : media(f.src, f.video, f.focus, { lazy: true });
  return `<li class="glth-w-frame${f.hold ? " is-hold" : ""}${f.live ? " is-live" : ""}${f.cued ? " is-cued" : ""}${f.returns ? " is-back" : ""}" data-id="${e(f.id)}" data-index="${f.pos}" data-folder="${e(f.folder)}"`
    + ` data-haystack="${e(f.search)}" draggable="true" tabindex="0" data-action="select" data-tooltip-text="${e(f.label)} · ${e(f.hold ? L("GLTH.kind.hold") : f.style)}" aria-current="${f.live ? "true" : "false"}">`
    + `<div class="glth-w-frame-pic">${pic}<span class="glth-w-frame-index">${f.index}</span>`
    + `${flags ? `<span class="glth-w-frame-flags">${flags}</span>` : ""}${markOf(f, L)}</div>`
    + `<span class="glth-w-frame-label${f.untitled ? " is-untitled" : ""}">${f.hold ? icon("fa-solid fa-moon") : ""}${e(f.label)}</span></li>`;
}

function chipsHTML(m, L) {
  if (!m.hasFolders) return "";
  return `<nav class="glth-w-chips glth-scroll" data-keep-scroll="chips" aria-label="${e(L("GLTH.folders.label"))}">`
    + m.chips.map((c) => `<button type="button" class="glth-chip${c.active ? " is-active" : ""}${c.unfiled ? " is-unfiled" : ""}" data-action="filter" data-folder-filter="${e(c.value)}"`
      + `${c.style ? ` style="${e(c.style)}"` : ""} aria-pressed="${c.active ? "true" : "false"}"${c.all ? "" : ` data-drop-folder="${e(c.value)}"`}>`
      + `${c.all ? icon("fa-solid fa-layer-group") : `<span class="glth-chip-dot" aria-hidden="true"></span>`}`
      + `<span class="glth-chip-name">${e(c.label)}</span><span class="glth-chip-count">${c.count}</span></button>`).join("")
    + `</nav>`;
}

function strip(m, L) {
  const reel = m.reel.length ? m.reel.map((r) => (r.slate
    ? `<li class="glth-w-slate${r.unfiled ? " is-unfiled" : ""}" data-slate data-folder="${e(r.folder)}" data-action="filter" data-folder-filter="${e(r.folder)}"`
      + `${r.style ? ` style="${e(r.style)}"` : ""} data-tooltip-text="${e(r.name)}"><span class="glth-w-slate-name">${icon("fa-solid fa-folder")}<span>${e(r.name)}</span></span><span class="glth-w-slate-count">${r.count}</span></li>`
    : frameHTML(r, L))).join("")
    : `<li class="glth-w-reel-empty">${icon("fa-solid fa-file-import")}<span>${e(L("GLTH.deck.empty"))}</span></li>`;
  return `<div class="glth-w-strip"><div class="glth-w-strip-head"><span class="glth-kicker">${e(L("GLTH.deck.reel"))}</span>`
    + search(m, L)
    + `${chipsHTML(m, L)}<span class="glth-w-count" data-count>${e(m.countLabel)}</span></div>`
    + `<ol class="glth-w-reel glth-scroll" data-reel data-keep-scroll="reel" aria-label="${e(L("GLTH.deck.reel"))}">${reel}`
    + `<li class="glth-w-reel-empty" data-no-match hidden>${icon("fa-solid fa-magnifying-glass")}<span>${e(L("GLTH.search.none"))}</span></li></ol></div>`;
}

/* ── Edit: the Reel list ────────────────────────────────────────────────── */

function rowHTML(r, g, L) {
  const thumb = r.hold ? `<span class="glth-w-row-thumb is-hold">${icon("fa-solid fa-moon")}</span>`
    : `<span class="glth-w-row-thumb">${r.hasSrc ? media(r.src, r.video, r.focus, { lazy: true }) : icon("fa-regular fa-image")}</span>`;
  return `<li class="glth-w-row${r.hold ? " is-hold" : ""}${r.cued ? " is-selected" : ""}${r.live ? " is-live" : ""}${r.dirty ? " is-dirty" : ""}${g.head ? " is-filed" : ""}"`
    + ` data-id="${e(r.id)}" data-index="${r.pos}" data-folder="${e(r.folder)}" data-haystack="${e(r.search)}" draggable="true" data-action="select"`
    + `${g.style ? ` style="${e(g.style)}"` : ""} aria-current="${r.cued ? "true" : "false"}">`
    + `<span class="glth-w-row-index">${r.index}</span>${thumb}`
    + `<span class="glth-w-row-main"><span class="glth-w-row-name${r.untitled ? " is-untitled" : ""}">${r.live ? `<span class="glth-w-live-dot" aria-hidden="true"></span>` : ""}${e(r.label)}</span>`
    + `${r.sub ? `<span class="glth-w-row-sub">${e(r.sub)}</span>` : ""}</span>`
    + `<span class="glth-w-row-dirty" aria-hidden="true"></span>`
    + `<span class="glth-w-row-acts">${mini("duplicate", "fa-regular fa-clone", L("GLTH.edit.duplicate"))}${mini("remove", "fa-solid fa-trash", L("GLTH.edit.remove"), "glth-danger")}</span></li>`;
}

function groupHTML(g, L) {
  if (!g.head) return "";
  const acts = g.real ? `<span class="glth-w-row-acts">${mini("editFolder", "fa-solid fa-pen", L("GLTH.folders.edit"))}${mini("removeFolder", "fa-solid fa-trash", L("GLTH.folders.remove"), "glth-danger")}</span>` : "";
  return `<li class="glth-w-group${g.unfiled ? " is-unfiled" : ""}${g.shut ? " is-collapsed" : ""}" data-group data-folder="${e(g.id)}" data-action="toggleFolder"`
    + `${g.real ? ` draggable="true"` : ""}${g.style ? ` style="${e(g.style)}"` : ""} aria-expanded="${g.shut ? "false" : "true"}">`
    + `<i class="fa-solid fa-chevron-down glth-w-group-caret" aria-hidden="true"></i><span class="glth-w-group-dot" aria-hidden="true"></span>`
    + `<span class="glth-w-group-name">${e(g.name)}</span><span class="glth-w-group-count">${g.count}</span>${acts}</li>`;
}

function side(m, L) {
  const list = m.empty && !m.hasFolders
    ? `<li class="glth-w-list-empty">${icon("fa-solid fa-file-import")}<span>${e(L("GLTH.edit.empty"))}</span></li>`
    : m.groups.map((g) => groupHTML(g, L) + g.rows.map((r) => rowHTML(r, g, L)).join("")).join("");
  return `<aside class="glth-w-side">`
    + `<div class="glth-w-side-head"><span class="glth-kicker">${e(L("GLTH.deck.reel"))}</span><span class="glth-w-count">${m.count}</span>`
    + mini("addFolder", "fa-solid fa-folder-plus", L("GLTH.folders.new")) + `</div>`
    + search(m, L)
    + `<div class="glth-w-adds">`
    + `<button type="button" class="glth-btn" data-action="addShot" data-tooltip="${e(L("GLTH.edit.addShotHint"))}">${icon("fa-solid fa-plus")}<span>${e(L("GLTH.edit.addShot"))}</span></button>`
    + `<button type="button" class="glth-btn" data-action="addHold" data-tooltip="${e(L("GLTH.edit.addHoldHint"))}">${icon("fa-solid fa-moon")}<span>${e(L("GLTH.edit.addHold"))}</span></button>`
    + `<button type="button" class="glth-btn glth-w-adds-wide" data-action="importFolder" data-tooltip="${e(L("GLTH.edit.importFolderHint"))}">${icon("fa-solid fa-folder-open")}<span>${e(L("GLTH.edit.importFolder"))}</span></button>`
    + `</div>`
    + `<ol class="glth-w-list glth-scroll" data-list data-keep-scroll="list" aria-label="${e(L("GLTH.deck.reel"))}">${list}`
    + `<li class="glth-w-list-empty" data-no-match hidden>${icon("fa-solid fa-magnifying-glass")}<span>${e(L("GLTH.search.none"))}</span></li></ol>`
    + `<p class="glth-w-drop-hint">${icon("fa-solid fa-arrow-down")}<span>${e(L("GLTH.edit.dropHint"))}</span></p>`
    + `</aside>`;
}

/* ── Edit: the entry form ───────────────────────────────────────────────── */

const field = (label, body, cls = "") => `<label class="glth-w-field${cls ? ` ${cls}` : ""}"><span class="glth-label">${e(label)}</span>${body}</label>`;
const block = (head, body, cls = "") => `<section class="glth-w-block${cls ? ` ${cls}` : ""}"><h3 class="glth-w-block-head">${head}</h3>${body}</section>`;

function playbackFields(d, L) {
  const style = field(L(d.hold ? "GLTH.edit.styleOut" : "GLTH.edit.style"), `<select name="style" class="glth-input">${options(d.styles)}</select>`);
  const face = field(L("GLTH.edit.face"), `<select name="face" class="glth-input">${options(d.faces)}</select>`);
  const hold = d.hold ? "" : field(L("GLTH.edit.hold"), `<input type="number" name="hold" class="glth-input" value="${e(d.holdSec)}" min="${d.holdMin}" max="${d.holdMax}" step="0.5"`
    + ` placeholder="${e(L("GLTH.edit.holdDefault", { n: d.holdDefault }))}" inputmode="decimal">`);
  // Filing is organisation, not part of the draft: no name, written the moment it is picked.
  const folder = `<label class="glth-w-field"><span class="glth-label">${e(L("GLTH.edit.folder"))}</span>`
    + `<select class="glth-input" data-folder-select aria-label="${e(L("GLTH.edit.folder"))}">${options(d.folders)}</select></label>`;
  return `<div class="glth-w-grid">${style}${face}${hold}${folder}</div>`
    + `${d.hold ? `<p class="glth-note">${e(L("GLTH.edit.styleOutNote"))}</p>` : ""}`;
}

function stageBlock(d, L) {
  if (!d.stage) return "";
  const state = `<span class="glth-w-grade${d.hasGrade ? " is-set" : ""}">${icon("fa-solid fa-lightbulb")}${e(L(d.hasGrade ? "GLTH.edit.gradeSet" : (d.hold ? "GLTH.edit.gradeNoneHold" : "GLTH.edit.gradeNone")))}</span>`;
  const btns = `<span class="glth-w-btn-row">`
    + `<button type="button" class="glth-btn" data-action="captureGrade" data-tooltip="${e(L("GLTH.edit.gradeCaptureHint"))}">${icon("fa-solid fa-camera")}<span>${e(L("GLTH.edit.gradeCapture"))}</span></button>`
    + (d.hold ? "" : `<button type="button" class="glth-btn" data-action="resampleGrade"${attr("disabled", !d.hasSrc)} data-tooltip="${e(L("GLTH.edit.gradeResampleHint"))}">${icon("fa-solid fa-eye-dropper")}<span>${e(L("GLTH.edit.gradeResample"))}</span></button>`)
    + `<button type="button" class="glth-btn glth-btn--danger" data-action="clearGrade"${attr("disabled", !d.hasGrade)}>${icon("fa-solid fa-xmark")}<span>${e(L("GLTH.edit.gradeClear"))}</span></button></span>`;
  return block(e(L("GLTH.edit.stage")), `<div class="glth-w-stage">${state}${btns}</div>`, "glth-w-block--stage");
}

function shotForm(d, L) {
  const pic = d.hasSrc
    ? (d.video ? `<video class="glth-w-focus-media" src="${e(d.src)}" muted loop autoplay playsinline></video>`
      : `<img class="glth-w-focus-media" src="${e(d.src)}" alt="" draggable="false">`)
    : "";
  const picture = block(
    `${e(L("GLTH.edit.picture"))}<button type="button" class="glth-link-btn" data-action="resetFocus">${icon("fa-solid fa-crosshairs")}${e(L("GLTH.edit.focusReset"))}</button>`,
    `<div class="glth-w-focus${d.hasSrc ? "" : " is-blank"}" data-focus data-tooltip="${e(L("GLTH.edit.focusHint"))}">${pic}`
    + `<span class="glth-w-focus-crop" data-focus-crop hidden></span><span class="glth-w-focus-dot" data-focus-dot style="left: ${Number(d.focusX) * 100}%; top: ${Number(d.focusY) * 100}%"></span>`
    + `<span class="glth-w-focus-blank">${icon("fa-regular fa-image")}${e(L("GLTH.edit.noPicture"))}</span></div>`
    + `<input type="hidden" name="focus.x" value="${e(d.focusX)}"><input type="hidden" name="focus.y" value="${e(d.focusY)}">`
    + `<div class="glth-w-pic-row"><input type="text" name="src" class="glth-input" value="${e(d.src)}" placeholder="${e(L("GLTH.edit.srcPlaceholder"))}" spellcheck="false" aria-label="${e(L("GLTH.edit.src"))}">`
    + `<button type="button" class="glth-mini glth-mini--field" data-action="browseSrc"${tipText(L("GLTH.edit.browse"))}>${icon("fa-solid fa-folder-open")}</button></div>`
    + `<p class="glth-note">${e(L("GLTH.edit.focusNote"))}</p>`,
    "glth-w-block--pic",
  );
  const card = block(e(L("GLTH.edit.card")),
    field(L("GLTH.edit.eyebrow"), `<input type="text" name="eyebrow" class="glth-input" value="${e(d.eyebrow)}" placeholder="${e(L("GLTH.edit.eyebrowPlaceholder"))}">`)
    + field(L("GLTH.edit.title"), `<input type="text" name="title" class="glth-input glth-input--title" value="${e(d.title)}" placeholder="${e(L("GLTH.edit.titlePlaceholder"))}">`)
    + field(L("GLTH.edit.subtitle"), `<input type="text" name="subtitle" class="glth-input" value="${e(d.subtitle)}" placeholder="${e(L("GLTH.edit.subtitlePlaceholder"))}">`)
    + `<div class="glth-w-specimen" data-specimen aria-hidden="true">`
    + `<span class="glth-w-spec-title" data-spec-title style="${e(d.titleStyle)}">${e(d.specimen)}</span>`
    + `<span class="glth-w-spec-sub" data-spec-sub style="${e(d.secondaryStyle)}">${e(d.specimenSub)}</span></div>`,
    "glth-w-block--card");
  const notes = block(`${e(L("GLTH.edit.notes"))}<span class="glth-w-gm">${icon("fa-solid fa-eye-slash")}${e(L("GLTH.edit.gmOnly"))}</span>`,
    `<textarea name="notes" class="glth-input glth-w-notes-field" rows="3" placeholder="${e(L("GLTH.edit.notesPlaceholder"))}">${e(d.notes)}</textarea>`, "glth-w-block--notes");
  const play = block(e(L("GLTH.edit.playback")), playbackFields(d, L), "glth-w-block--play");
  return `<div class="glth-w-detail glth-w-detail--shot glth-scroll" data-keep-scroll="detail">${picture}${card}${notes}${play}${stageBlock(d, L)}</div>`;
}

function holdForm(d, L) {
  const line = block(e(L("GLTH.edit.line")),
    `<textarea name="line" class="glth-input glth-input--title glth-w-line-field" rows="2" maxlength="240" placeholder="${e(L("GLTH.edit.linePlaceholder"))}" aria-label="${e(L("GLTH.edit.line"))}">${e(d.line)}</textarea>`
    + `<p class="glth-note">${e(L("GLTH.edit.lineNote"))}</p>`, "glth-w-block--line");
  const sample = block(e(L("GLTH.edit.limbo")),
    `<div class="glth-w-specimen glth-w-specimen--limbo" data-specimen aria-hidden="true"><span class="glth-w-limbo"><span class="glth-w-limbo-glow"></span>`
    + `<span class="glth-w-limbo-line" data-spec-line style="${e(d.secondaryStyle)}">${e(d.line)}</span></span></div>`, "glth-w-block--limbo");
  const notes = block(`${e(L("GLTH.edit.notes"))}<span class="glth-w-gm">${icon("fa-solid fa-eye-slash")}${e(L("GLTH.edit.gmOnly"))}</span>`,
    `<textarea name="notes" class="glth-input glth-w-notes-field" rows="3" placeholder="${e(L("GLTH.edit.notesPlaceholder"))}">${e(d.notes)}</textarea>`, "glth-w-block--notes");
  const play = block(e(L("GLTH.edit.playback")), playbackFields(d, L), "glth-w-block--play");
  return `<div class="glth-w-detail glth-w-detail--hold glth-scroll" data-keep-scroll="detail">${line}${sample}${notes}${play}${stageBlock(d, L)}</div>`;
}

function main(m, L) {
  const d = m.detail;
  if (!d) {
    return `<div class="glth-w-main"><p class="glth-w-main-empty">${icon("fa-solid fa-clapperboard")}<span>${e(L(m.empty ? "GLTH.edit.emptyMain" : "GLTH.edit.nothingSelected"))}</span></p></div>`;
  }
  const head = `<div class="glth-w-main-head"><span class="glth-w-entry"><span class="glth-w-kind${d.hold ? " is-hold" : ""}">${icon(d.hold ? "fa-solid fa-moon" : "fa-regular fa-image")}${e(L(d.hold ? "GLTH.edit.kindHold" : "GLTH.kind.shot"))}</span>`
    + `<span class="glth-w-num">${d.index}</span></span><span class="glth-w-main-label">${e(d.label)}</span>`
    + `${d.live ? `<span class="glth-w-mark glth-w-mark--live">${e(L(d.hold ? "GLTH.deck.resting" : "GLTH.deck.onAir"))}</span>` : ""}</div>`;
  const foot = `<footer class="glth-w-foot">`
    + `<button type="button" class="glth-btn glth-btn--take" data-action="playThis"${attr("disabled", d.live)} data-tooltip="${e(L(d.hold ? "GLTH.edit.playHoldHint" : "GLTH.edit.playHint"))}">${icon("fa-solid fa-play")}<span>${e(L("GLTH.edit.play"))}</span></button>`
    + `<span class="glth-w-spacer"></span>`
    + `<span class="glth-w-dirty-note"><span class="glth-w-dirty-dot" aria-hidden="true"></span>${e(L("GLTH.edit.unsaved"))}</span>`
    + `<button type="button" class="glth-btn" data-action="revert">${e(L("GLTH.edit.revert"))}</button>`
    + `<button type="button" class="glth-btn glth-btn--primary" data-action="save">${icon("fa-solid fa-check")}<span>${e(L("GLTH.edit.save"))}</span></button>`
    + `</footer>`;
  return `<form class="glth-w-main" data-entry-form data-entry-id="${e(d.id)}" data-kind="${d.hold ? "hold" : "shot"}" autocomplete="off" novalidate>`
    + `${head}${d.hold ? holdForm(d, L) : shotForm(d, L)}${foot}</form>`;
}

/* ── the scene's defaults (the gear) ────────────────────────────────────── */

function scenePanel(m, L) {
  const c = m.scene;
  if (!c.open) return "";
  return `<aside class="glth-w-pop" data-pop role="dialog" aria-label="${e(L("GLTH.edit.sceneTitle"))}">`
    + `<div class="glth-w-pop-head"><span class="glth-kicker">${e(L("GLTH.edit.sceneTitle"))}</span>${mini("settings", "fa-solid fa-xmark", L("GLTH.app.close"))}</div>`
    + `<form class="glth-w-pop-form" data-config-form autocomplete="off" novalidate>`
    + field(L("GLTH.edit.sceneStyle"), `<select name="style" class="glth-input">${options(c.styles)}</select>`)
    + `<p class="glth-note">${e(c.styleHint)}</p>`
    + field(L("GLTH.edit.sceneFace"), `<select name="face" class="glth-input">${options(c.faces)}</select>`)
    + field(L("GLTH.edit.sceneHold"), `<input type="number" name="hold" class="glth-input" value="${e(c.holdSec)}" min="${c.holdMin}" max="${c.holdMax}" step="0.5" inputmode="decimal">`)
    + `<label class="glth-check glth-check--row"><input type="checkbox" name="tag"${attr("checked", c.tag)}>`
    + `<span><span class="glth-check-title">${e(L("GLTH.edit.sceneTag"))}</span><span class="glth-note">${e(L("GLTH.edit.sceneTagNote"))}</span></span></label>`
    + `</form>`
    + `<div class="glth-w-pop-foot"><p class="glth-note">${e(L("GLTH.app.stopNote"))}</p>`
    + `<button type="button" class="glth-btn glth-btn--danger" data-action="stop">${icon("fa-solid fa-power-off")}<span>${e(L("GLTH.app.stop"))}</span></button></div>`
    + `</aside>`;
}

/* ── Start: a scene without Theatre ─────────────────────────────────────── */

function startPanel(m, L) {
  const kept = m.kept ? `<p class="glth-note">${icon("fa-solid fa-film")}${e(L("GLTH.app.startKept", { n: m.kept }))}</p>` : "";
  return `<div class="glth-root glth-w gl-type is-start">`
    + `<header class="glth-w-head" data-drag><span class="glth-w-brand">${icon("fa-solid fa-clapperboard")}<span class="glth-w-name">${e(L("GLTH.app.title"))}</span>`
    + `${m.sceneName ? `<span class="glth-w-scene">${e(m.sceneName)}</span>` : ""}</span>`
    + `<span class="glth-w-tools">${tbtn("close", "fa-solid fa-xmark", L("GLTH.app.close"))}</span></header>`
    + `<div class="glth-w-start"><p class="glth-w-start-lead">${e(L(m.hasPicture ? "GLTH.app.startLead" : "GLTH.app.startLeadBlank"))}</p>${kept}`
    + `<button type="button" class="glth-w-start-btn" data-action="start">${icon("fa-solid fa-play")}<span>${e(L("GLTH.app.start"))}</span></button></div>`
    + `</div>`;
}

/* ── the whole window ───────────────────────────────────────────────────── */

export function renderWindow(m, L) {
  if (m.mode === "start") return startPanel(m, L);
  const cls = `glth-root glth-w gl-type is-${m.mode}${m.collapsed ? " is-collapsed" : ""}${m.program.kind === "limbo" ? " is-limbo" : ""}${m.dirty ? " is-dirty" : ""}`;
  if (m.collapsed) return `<div class="${cls}">${header(m, L)}</div>`;
  if (m.mode === "edit") {
    return `<div class="${cls}">${header(m, L)}<div class="glth-w-edit">${side(m, L)}${main(m, L)}</div>${scenePanel(m, L)}</div>`;
  }
  return `<div class="${cls}">${header(m, L)}${bus(m, L)}${limboLine(m, L)}`
    + `${notes(m)}${strip(m, L)}${scenePanel(m, L)}</div>`;
}
