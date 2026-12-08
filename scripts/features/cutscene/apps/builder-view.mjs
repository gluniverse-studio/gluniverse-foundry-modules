/**
 * Cutscene — the builder's markup. PURE: returns a string from a context, so
 * the preview draws the shipped markup over the shipped sheet
 * (tools/cutscene-preview.mjs) and the check can walk every `data-action`
 * against the handlers in builder.mjs.
 *
 * Context:
 *   list      [{ id, name, count, who }]     the library, in order
 *   selected  Cutscene | null
 *   panelId   the selected panel's id
 *   people    [{ id, label, stream }]        players and the stream login, for the audience chips
 *   playing   { cutsceneId, ended } | null    this client's Run
 *   t(key, data)
 *
 * Fields carry a `name` the app reads on `change`: `name`, `sound`, and the
 * selected panel's `src`, `eyebrow`, `title`, `line`, `seconds`.
 */

import { escapeHTML as h } from "../../../core/util.mjs";
import { DIRS, LENGTHS, MOVES } from "../constants.mjs";
import { isEmptyAudience, isVideo } from "../model.mjs";

const ICON_MOVE = { none: "fa-square", push: "fa-magnifying-glass-plus", pan: "fa-arrows-left-right" };
const ICON_DIR = { left: "fa-arrow-left", right: "fa-arrow-right", up: "fa-arrow-up", down: "fa-arrow-down" };

/** Who a Cutscene plays to, in words ("Reaper · Stream"). */
export function audienceWords(audience, people, t) {
  const a = audience ?? {};
  const out = [];
  if (a.everyone) out.push(t("GLCUT.audience.everyone"));
  for (const id of a.users ?? []) {
    const p = people.find((x) => x.id === id);
    if (p && !p.stream) out.push(p.short ?? p.label);
  }
  if (a.stream) out.push(t("GLCUT.audience.stream"));
  return out;
}

function thumb(p, i, selected) {
  const pic = !p.src
    ? `<span class="glcut-thumb-empty"><i class="fa-solid fa-image"></i></span>`
    : isVideo(p.src)
      ? `<video src="${h(p.src)}" muted preload="metadata"></video>`
      : `<img src="${h(p.src)}" alt="" loading="lazy" draggable="false">`;
  const len = p.seconds > 0 ? `${p.seconds}s` : "HOLD";
  return `
    <button type="button" class="glcut-thumb${selected ? " is-selected" : ""}" data-action="panel" data-panel="${h(p.id)}">
      ${pic}
      <span class="glcut-thumb-n">${String(i + 1).padStart(2, "0")}</span>
      <span class="glcut-thumb-len${p.seconds > 0 ? "" : " is-hold"}">${h(len)}</span>
    </button>`;
}

function panelForm(c, p, t) {
  if (!p) {
    return `<div class="glcut-empty glcut-empty--panel">${h(t("GLCUT.builder.noPanel"))}</div>`;
  }
  const i = c.panels.findIndex((x) => x.id === p.id);
  const fx = (p.focus.x * 100).toFixed(1);
  const fy = (p.focus.y * 100).toFixed(1);
  const picture = !p.src
    ? `<div class="glcut-frame-empty"><i class="fa-solid fa-image"></i><span>${h(t("GLCUT.builder.dropHint"))}</span></div>`
    : isVideo(p.src)
      ? `<video src="${h(p.src)}" muted loop autoplay playsinline></video>`
      : `<img src="${h(p.src)}" alt="" draggable="false">`;
  const lengths = LENGTHS.map((s) => `
      <button type="button" class="glcut-seg${p.seconds === s ? " is-on" : ""}" data-action="length" data-seconds="${s}">${s ? `${s}s` : h(t("GLCUT.builder.hold"))}</button>`).join("");
  const moves = MOVES.map((m) => `
      <button type="button" class="glcut-seg${p.move.kind === m ? " is-on" : ""}" data-action="move" data-move="${m}" title="${h(t(`GLCUT.move.${m}`))}"><i class="fa-solid ${ICON_MOVE[m]}"></i> ${h(t(`GLCUT.move.${m}`))}</button>`).join("");
  const dirs = p.move.kind === "pan" ? `
    <div class="glcut-segs glcut-segs--dirs" role="group" aria-label="${h(t("GLCUT.builder.direction"))}">
      ${DIRS.map((d) => `<button type="button" class="glcut-seg${p.move.dir === d ? " is-on" : ""}" data-action="dir" data-dir="${d}" title="${h(t(`GLCUT.dir.${d}`))}"><i class="fa-solid ${ICON_DIR[d]}"></i></button>`).join("")}
    </div>` : "";
  return `
    <div class="glcut-panel-edit">
      <div class="glcut-frame" data-action="focus" title="${h(t("GLCUT.builder.focusHint"))}">
        ${picture}
        ${p.src ? `<span class="glcut-focus" style="left:${fx}%;top:${fy}%"></span>` : ""}
      </div>
      <div class="glcut-fields">
        <label class="glcut-field glcut-field--src">
          <span class="glcut-label">${h(t("GLCUT.builder.picture"))}</span>
          <span class="glcut-input-row">
            <input type="text" name="src" value="${h(p.src)}" placeholder="${h(t("GLCUT.builder.picturePlaceholder"))}" spellcheck="false">
            <button type="button" class="glcut-btn is-icon" data-action="browse" title="${h(t("GLCUT.builder.browse"))}"><i class="fa-solid fa-folder-open"></i></button>
          </span>
        </label>
        <label class="glcut-field">
          <span class="glcut-label">${h(t("GLCUT.builder.eyebrow"))}</span>
          <input type="text" name="eyebrow" value="${h(p.eyebrow)}" placeholder="${h(t("GLCUT.builder.eyebrowPlaceholder"))}">
        </label>
        <label class="glcut-field">
          <span class="glcut-label">${h(t("GLCUT.builder.title"))}</span>
          <input type="text" name="title" value="${h(p.title)}" placeholder="${h(t("GLCUT.builder.titlePlaceholder"))}">
        </label>
        <label class="glcut-field">
          <span class="glcut-label">${h(t("GLCUT.builder.line"))}</span>
          <textarea name="line" rows="2" placeholder="${h(t("GLCUT.builder.linePlaceholder"))}">${h(p.line)}</textarea>
        </label>
        <div class="glcut-field">
          <span class="glcut-label">${h(t("GLCUT.builder.length"))}</span>
          <div class="glcut-segs">${lengths}
            <input type="number" name="seconds" min="0" max="120" step="1" value="${p.seconds}" title="${h(t("GLCUT.builder.secondsHint"))}">
          </div>
        </div>
        <div class="glcut-field">
          <span class="glcut-label">${h(t("GLCUT.builder.move"))}</span>
          <div class="glcut-move-row">
            <div class="glcut-segs">${moves}</div>
            ${dirs}
          </div>
        </div>
        <div class="glcut-panel-tools">
          <button type="button" class="glcut-btn is-icon" data-action="panel-left" title="${h(t("GLCUT.builder.moveEarlier"))}" ${i > 0 ? "" : "disabled"}><i class="fa-solid fa-chevron-left"></i></button>
          <button type="button" class="glcut-btn is-icon" data-action="panel-right" title="${h(t("GLCUT.builder.moveLater"))}" ${i < c.panels.length - 1 ? "" : "disabled"}><i class="fa-solid fa-chevron-right"></i></button>
          <span class="glcut-grow"></span>
          <button type="button" class="glcut-btn is-danger" data-action="panel-delete"><i class="fa-solid fa-trash"></i> ${h(t("GLCUT.builder.deletePanel"))}</button>
        </div>
      </div>
    </div>`;
}

function editor(ctx) {
  const { selected: c, panelId, people, t } = ctx;
  if (!c) {
    return `<div class="glcut-empty">${h(t(ctx.list.length ? "GLCUT.builder.pick" : "GLCUT.builder.none"))}</div>`;
  }
  const p = c.panels.find((x) => x.id === panelId) ?? c.panels[0] ?? null;
  const chip = (action, on, label, extra = "") => `
      <button type="button" class="glcut-aud${on ? " is-on" : ""}" data-action="${action}" ${extra}><i class="fa-solid ${on ? "fa-square-check" : "fa-square"}"></i> ${h(label)}</button>`;
  const players = people.filter((x) => !x.stream).map((x) => chip("aud-user", c.audience.users.includes(x.id), x.label, `data-user="${h(x.id)}"`)).join("");
  const hasStream = people.some((x) => x.stream);
  return `
    <div class="glcut-edit-head">
      <input type="text" class="glcut-name" name="name" value="${h(c.name)}" placeholder="${h(t("GLCUT.untitled"))}">
      <button type="button" class="glcut-btn is-icon" data-action="duplicate" title="${h(t("GLCUT.builder.duplicate"))}"><i class="fa-solid fa-copy"></i></button>
      <button type="button" class="glcut-btn is-icon is-danger" data-action="delete" title="${h(t("GLCUT.builder.delete"))}"><i class="fa-solid fa-trash"></i></button>
    </div>
    <section class="glcut-sec">
      <h3 class="glcut-label">${h(t("GLCUT.builder.audience"))}</h3>
      <div class="glcut-auds">
        ${chip("aud-everyone", c.audience.everyone, t("GLCUT.audience.everyone"))}
        ${players}
        ${hasStream ? chip("aud-stream", c.audience.stream, t("GLCUT.audience.stream"), 'data-tone="amber"') : ""}
      </div>
    </section>
    <section class="glcut-sec">
      <h3 class="glcut-label">${h(t("GLCUT.builder.panels"))} <span class="glcut-count-n">${c.panels.length}</span></h3>
      <div class="glcut-strip" data-drop="strip" data-keep-scroll="strip">
        ${c.panels.map((x, i) => thumb(x, i, x.id === p?.id)).join("")}
        <button type="button" class="glcut-thumb glcut-thumb--add" data-action="add" title="${h(t("GLCUT.builder.addHint"))}"><i class="fa-solid fa-plus"></i><span>${h(t("GLCUT.builder.add"))}</span></button>
      </div>
    </section>
    <section class="glcut-sec glcut-sec--panel" data-drop="panel">
      ${panelForm(c, p, t)}
    </section>
    <section class="glcut-sec">
      <label class="glcut-field glcut-field--src">
        <span class="glcut-label">${h(t("GLCUT.builder.sound"))}</span>
        <span class="glcut-input-row">
          <input type="text" name="sound" value="${h(c.sound?.src ?? "")}" placeholder="${h(t("GLCUT.builder.soundPlaceholder"))}" spellcheck="false">
          <button type="button" class="glcut-btn is-icon" data-action="browse-sound" title="${h(t("GLCUT.builder.browse"))}"><i class="fa-solid fa-music"></i></button>
        </span>
      </label>
    </section>`;
}

/** The builder's whole markup. */
export function builderView(ctx) {
  const { list, selected: c, people, playing, t } = ctx;
  const rows = list.map((x) => `
      <li>
        <button type="button" class="glcut-row${c?.id === x.id ? " is-selected" : ""}${playing && !playing.ended && playing.cutsceneId === x.id ? " is-live" : ""}" data-action="select" data-id="${h(x.id)}">
          <span class="glcut-row-name">${h(x.name || t("GLCUT.untitled"))}</span>
          <span class="glcut-row-meta">${h(t(x.count === 1 ? "GLCUT.builder.panelCountOne" : "GLCUT.builder.panelCount", { n: x.count }))}${x.who ? ` · ${h(x.who)}` : ""}</span>
        </button>
      </li>`).join("");
  const words = c ? audienceWords(c.audience, people, t) : [];
  const noAudience = !c || isEmptyAudience(c.audience);
  const noPanels = !c || !c.panels.some((p) => p.src);
  const live = playing && !playing.ended;
  const playLabel = noAudience ? t("GLCUT.builder.playNobody") : t("GLCUT.builder.playTo", { who: words.join(" · ") });
  return `
    <div class="glcut-app-body">
      <aside class="glcut-lib">
        <div class="glcut-lib-head">
          <span class="glcut-label">${h(t("GLCUT.builder.library"))}</span>
          <button type="button" class="glcut-btn" data-action="new"><i class="fa-solid fa-plus"></i> ${h(t("GLCUT.builder.new"))}</button>
        </div>
        <ul class="glcut-rows" data-keep-scroll="lib">${rows || `<li class="glcut-empty glcut-empty--lib">${h(t("GLCUT.builder.none"))}</li>`}</ul>
      </aside>
      <main class="glcut-edit" data-keep-scroll="edit">${editor(ctx)}</main>
    </div>
    <footer class="glcut-app-foot">
      <button type="button" class="glcut-btn is-danger" data-action="panic" title="${h(t("GLCUT.builder.panicHint"))}"><i class="fa-solid fa-power-off"></i> ${h(t("GLCUT.builder.panic"))}</button>
      <span class="glcut-grow"></span>
      ${live ? `<span class="glcut-live-tag">${h(t("GLCUT.builder.live"))}</span>` : ""}
      <button type="button" class="glcut-btn" data-action="preview" ${noPanels ? "disabled" : ""}><i class="fa-solid fa-eye"></i> ${h(t("GLCUT.builder.preview"))}</button>
      <button type="button" class="glcut-btn is-primary glcut-play" data-action="play" ${noPanels || noAudience ? "disabled" : ""}><i class="fa-solid fa-play"></i> <span>${h(playLabel)}</span></button>
    </footer>`;
}
