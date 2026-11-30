/**
 * Chat Cards — the card root's markup. Pure: no `game`, no DOM, no Foundry; strings in, strings
 * out, importable under plain Node (the check and the preview draw with it).
 *
 * `renderCard(card, opts)` takes the model `readCard()` returns (read.mjs) and draws the card
 * root: the header (medallion, name, eye band), the identity line, the Degree unit, the damage
 * sum, the Target Rows and this feature's own controls. The host inserts the root between
 * Foundry's hidden `.message-header` and `.message-content`; `.message-content` stays where it is
 * and is the card's body (a chat line, PF2e's description, other features' strips), styled by the
 * sheet. Nothing here decides who may see what: a field the viewer may not see is not in the model.
 *
 * Slots, each an empty element marked `data-glcc-slot`, filled by the host with Foundry's and
 * PF2e's own nodes (PF2e binds listeners per element, so its buttons are moved, never redrawn):
 *   meta       Foundry's time and delete, in the header corner
 *   primary    PF2e's main buttons; the host adds `glcc-btn glcc-btn--primary` (and
 *              `glcc-btn--spent` once their result exists)
 *   secondary  PF2e's small buttons; the host adds `glcc-btn glcc-btn--secondary`
 *   strip      PF2e's apply strip, `glcc-sq` on each; only on a damage card with no Target Rows
 *   error      hidden until the host has something to say (an apply that failed, a token that
 *              left): the host sets the text on its `[data-glcc-error-text]` child and unhides it
 *
 * A fold (the modifiers behind "why", a cast's rows behind its tally) is shown by the sheet while
 * the root carries `glcc-open`, which the host toggles on `fold`.
 *
 * This feature's own controls carry `data-glcc-action` (and a row's `data-glcc-key`):
 *   fold · roll-save · roll-all-saves · apply · apply-all · undo · undo-all · dismiss-error
 * and are drawn only where the model allows them (`canRoll`, `canApply`, `state`).
 *
 * The beat: with `opts.state.pending` the root carries `glcc-pending` and the Degree unit is a
 * hatched ghost. The host lands it by swapping that class for `glcc-landed`, which is the only
 * thing the sheet animates on; a card drawn already settled carries neither and plays nothing.
 *
 * Turn Groups are the host's: the header is always drawn, and the host marks the `<li>` with
 * `glcc-cont` (continues the card above: the sheet hides this header and runs the spine up) and
 * `glcc-tail-no` (another card of the group follows: the spine runs on down).
 *
 * Every string from the model is escaped here: names and text are a player's.
 */

import { escapeHTML } from "../../core/util.mjs";

const esc = (v) => escapeHTML(String(v ?? ""));
const strip = (html) => String(html ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const signed = (n) => (n < 0 ? `−${Math.abs(n)}` : `+${n}`);
const num = (n) => (n < 0 ? `−${Math.abs(n)}` : String(n));
const safeColor = (c) => (typeof c === "string" && /^#[0-9a-f]{3,8}$/i.test(c) ? c : null);
const safeUrl = (u) => (typeof u === "string" && u && !/^\s*javascript:/i.test(u) ? u : null);
const safeFa = (c) => (typeof c === "string" && /^fa-[a-z0-9-]+$/.test(c) ? c : "fa-burst");

/** One icon: Font Awesome sharp solid, as Foundry ships it. */
const ico = (name, title = "") => `<i class="glcc-ico fa-sharp fa-solid ${name}"${title ? ` title="${esc(title)}"` : ""} inert></i>`;

/* ── drawn glyphs ──────────────────────────────────────────────────────────── */

/**
 * The Cutline medallion's glyphs (initiative `cutline.mjs` MEDAL_GLYPH): friendly star, hostile
 * chevron, neutral diamond, boss crown, secret "?". Kept beside the renderer because that module
 * reaches the rail's own world; the paths are the same drawing.
 */
const MEDAL_GLYPH = Object.freeze({
  friendly: '<path d="M20 9 22.6 17.4 31 20 22.6 22.6 20 31 17.4 22.6 9 20 17.4 17.4Z" fill="currentColor"/>',
  hostile: '<path d="M12 14H28L24 18 20 28 16 18Z" fill="currentColor"/>',
  neutral: '<path d="M20 10 30 20 20 30 10 20Z" fill="none" stroke="currentColor" stroke-width="2.4"/>',
  boss: '<path d="M10 27V14L15.5 20 20 12 24.5 20 30 14V27Z" fill="currentColor"/>',
  secret: '<path d="M15.2 16.2a4.9 4.9 0 1 1 7.5 4.1c-1.6 1-2.1 1.7-2.1 3.3h-2.9c0-2.7 1-4 2.9-5.2a2.1 2.1 0 1 0-2.6-2.2Zm2.3 9.6h3.2v3.2h-3.2Z" fill="currentColor"/>'
});

/** The type medallion: an ink disc, a paper ring, a dashed ring in the disposition tone, one glyph. */
export function medallion(kind, cls = "") {
  const k = MEDAL_GLYPH[kind] ? kind : "neutral";
  return `<i class="glcc-medal glcc-medal--${k}${cls}"><svg viewBox="0 0 40 40" aria-hidden="true" focusable="false">`
    + '<circle class="glcc-medal-disc" cx="20" cy="20" r="18.5"/><circle class="glcc-medal-ring" cx="20" cy="20" r="15"/>'
    + `${MEDAL_GLYPH[k]}</svg></i>`;
}

const HEX = "0,-11.5 9.96,-5.75 9.96,5.75 0,11.5 -9.96,5.75 -9.96,-5.75";

/** The d20 as it landed: its natural inside, lit for a 20 or a 1; blank when the face is not known. */
export function die(natural) {
  const known = Number.isInteger(natural);
  const cls = !known ? " glcc-die--blank" : natural === 20 ? " glcc-die--max" : natural === 1 ? " glcc-die--min" : "";
  return `<i class="glcc-die${cls}"><svg viewBox="-12 -12 24 24" aria-hidden="true" focusable="false">`
    + `<polygon class="glcc-die-body" points="${HEX}"/>`
    + (known ? `<text x="0" y="4" text-anchor="middle">${natural}</text>` : "")
    + "</svg></i>";
}

/* ── small parts ───────────────────────────────────────────────────────────── */

const ACTION_GLYPH = Object.freeze({ 1: "1", 2: "2", 3: "3", reaction: "R", free: "F", R: "R", F: "F", r: "R", f: "F" });

/** PF2e's action-cost glyph, in PF2e's own font. */
function actionGlyph(actions) {
  const g = ACTION_GLYPH[actions] ?? ACTION_GLYPH[String(actions ?? "")] ?? null;
  return g ? `<span class="glcc-glyph" aria-hidden="true">${g}</span>` : "";
}

/** Item, spell and feat cards carry the big identity line; everything else the small one. */
const BIG_TYPES = new Set(["spell", "feat", "action", "consumable", "equipment", "weapon", "armor", "shield", "treasure", "backpack"]);

function artFrame(identity, size, fallbackIcon) {
  const src = safeUrl(identity?.img);
  const cls = size ? ` glcc-art--${size}` : "";
  if (src) return `<i class="glcc-art${cls}"><img src="${esc(src)}" alt="" loading="lazy" inert></i>`;
  return `<i class="glcc-art glcc-art--glyph${cls}">${ico(fallbackIcon)}</i>`;
}

const DEGREE_TONE = Object.freeze({ crit: "crit", success: "success", failure: "failure", fumble: "fumble" });

/** A Degree's words: PF2e's own for a Strike (Critical Hit, Hit, Miss, Critical Miss). */
function degreeWord(degree, attack, t) {
  return t(`GLCC.degree.${attack ? "attack." : ""}${degree.key}`);
}

function mini(degree, t, short = false) {
  const tone = DEGREE_TONE[degree.tone] ?? "success";
  const full = t(`GLCC.degree.${degree.key}`);
  const brief = t(`GLCC.degree.short.${degree.key}`);
  const inner = short && brief !== full
    ? `<span class="glcc-mini-full">${esc(full)}</span><span class="glcc-mini-short">${esc(brief)}</span>`
    : esc(full);
  return `<span class="glcc-mini glcc-mini--${tone}">${inner}</span>`;
}

const multLabel = (m) => (m === 0.5 ? "×½" : `×${m}`);

const dcIcon = (dc) => (dc?.slug === "armor" || dc?.slug === "ac" ? "fa-shield-halved" : "fa-bullseye");

/** One-line note the host drops into the `notes` slot: an error (dismissible) or a hint. */
export function renderNote({ tone = "error", text = "", dismiss = true } = {}, t = (k) => k) {
  const error = tone !== "hint";
  return `<div class="glcc-note glcc-note--${error ? "error" : "hint"}" role="${error ? "alert" : "status"}">`
    + ico(error ? "fa-triangle-exclamation" : "fa-hand-pointer")
    + `<span>${esc(text)}</span>`
    + (error && dismiss ? `<button type="button" class="glcc-sq glcc-sq--quiet glcc-sq--mini" data-glcc-action="dismiss-error" title="${esc(t("GLCC.action.dismiss"))}" aria-label="${esc(t("GLCC.action.dismiss"))}">${ico("fa-xmark")}</button>` : "")
    + "</div>";
}

/* ── header ────────────────────────────────────────────────────────────────── */

const META_SLOT = '<span class="glcc-corner" data-glcc-slot="meta"></span>';

function eyeBand(img, opts, cls = "glcc-band") {
  const src = safeUrl(img);
  if (!src) return "";
  const pos = typeof opts.eye?.[img] === "string" && /^[\d.%a-z\s-]+$/i.test(opts.eye[img]) ? opts.eye[img] : null;
  const style = pos ? ` style="object-position:${esc(pos)};transform-origin:${esc(pos)}"` : "";
  return `<span class="${cls} glcc-eye"><img src="${esc(src)}" alt="" loading="lazy" inert${style}></span>`;
}

function header(card, opts) {
  const { t } = opts;
  const p = card.privacy ?? {};
  if (card.rpMode === "narrator") {
    return `<header class="glcc-head glcc-head--narrator"><span class="glcc-narr-rule">${ico("fa-book-open-cover")}${esc(t("GLCC.rp.narrator"))}</span>${META_SLOT}</header>`;
  }
  if (p.sealed) {
    return `<header class="glcc-head">${medallion("secret")}`
      + `<span class="glcc-who"><b class="glcc-name">${esc(card.author ?? card.speaker?.name ?? "")}</b><span class="glcc-by">${esc(t("GLCC.sealed.label"))}</span></span>`
      + `<span class="glcc-sealslab" title="${esc(t("GLCC.sealed.hint"))}">${die(null)}</span>${META_SLOT}</header>`;
  }
  const ooc = !!card.ooc && !card.rpMode;
  const name = ooc ? (card.author ?? card.speaker?.name ?? "") : (card.speaker?.name ?? "");
  const kind = ooc ? "neutral" : (card.speaker?.kind ?? "neutral");
  const title = !ooc && card.author ? ` title="${esc(card.author)}"` : "";
  let tags = "";
  if (ooc) tags += `<span class="glcc-ooc-tag">${ico("fa-comment-slash")}${esc(t("GLCC.rp.ooc"))}</span>`;
  if (p.gmOnly) tags += `<span class="glcc-tag">${ico("fa-eye-slash")}${esc(t("GLCC.gmOnly"))}</span>`;
  return `<header class="glcc-head">${medallion(kind)}`
    + `<span class="glcc-who"><b class="glcc-name"${title}>${esc(name)}</b>${tags}</span>`
    + (ooc ? "" : eyeBand(card.speaker?.img, opts))
    + `${META_SLOT}</header>`;
}

function whisperStrip(card, opts) {
  const to = card.privacy?.whisperTo;
  if (!to?.length) return "";
  return `<div class="glcc-wstrip">${ico("fa-ear-listen")}<span>${esc(opts.t("GLCC.whisper.label"))}</span>${ico("fa-arrow-right")}<b>${esc(to.join(", "))}</b></div>`;
}

/* ── identity ──────────────────────────────────────────────────────────────── */

function traitList(traits, max) {
  const list = (traits ?? []).map((x) => strip(typeof x === "string" ? x : (x?.label ?? x?.name ?? ""))).filter(Boolean);
  const shown = list.slice(0, max);
  if (list.length > max) shown.push(`+${list.length - max}`);
  return shown;
}

function idLine({ name, meta, glyph = "", big = false }) {
  const parts = meta.filter(Boolean);
  return `<div class="glcc-id${big ? " glcc-id--big" : ""}"><span class="glcc-idname">${esc(name)}</span>${glyph}`
    + (parts.length ? `<span class="glcc-idmeta">${parts.map((m, i) => `<span${i ? "" : ' class="glcc-idlead"'}>${esc(m)}</span>`).join("")}</span>` : "")
    + "</div>";
}

/** The identity of a card about an item itself (a spell cast, an item or action posted to chat). */
function itemIdentity(card, t) {
  const it = card.identity ?? {};
  const type = it.type ?? "item";
  const typeWord = t(`GLCC.type.${type}`);
  const lead = Number.isFinite(it.rank) ? t("GLCC.id.rank", { type: typeWord, rank: it.rank }) : typeWord;
  return artFrame(it, "big", "fa-scroll")
    + idLine({ name: it.name || strip(card.title) || typeWord, meta: [lead, ...traitList(it.traits, 2)], glyph: actionGlyph(it.actions), big: true });
}

const CHECK_ICON = Object.freeze({
  "attack-roll": "fa-sword", "spell-attack-roll": "fa-wand-sparkles", "saving-throw": "fa-person-running",
  "perception-check": "fa-eye", initiative: "fa-flag-swallowtail", "flat-check": "fa-coin-blank", "counteract-check": "fa-ban"
});

function checkIdentity(card, t) {
  const it = card.identity;
  const type = card.type ?? "check";
  const icon = CHECK_ICON[type] ?? "fa-dice-d20";
  const kindWord = t(`GLCC.check.${CHECK_ICON[type] ? type : "check"}`);
  // PF2e's title, split short (read.mjs headingOf): "Fortitude" + Save, "Initiative" + Perception.
  const h = card.heading ?? { name: strip(card.title), aside: null, actions: null };
  if (card.attack) {
    return artFrame(it, "", icon) + idLine({ name: it?.name || h.aside || h.name || kindWord, meta: [kindWord, ...traitList(card.fold?.traits?.length ? [] : it?.traits, 2)], glyph: actionGlyph(it?.actions ?? 1) });
  }
  if (type === "saving-throw") {
    return artFrame(it, "", icon) + idLine({ name: h.name || kindWord, meta: [kindWord, it?.name ? t("GLCC.id.versus", { name: it.name }) : ""] });
  }
  const name = it?.name || h.name || kindWord;
  const lead = it?.name && h.name && h.name !== it.name ? h.name : h.aside || (name === kindWord ? t("GLCC.check.check") : kindWord);
  return artFrame(it, "", icon) + idLine({ name, meta: [lead], glyph: actionGlyph(it?.actions ?? h.actions) });
}

/* ── the Degree unit ───────────────────────────────────────────────────────── */

function sum(roll) {
  if (!roll) return "";
  const open = Number.isInteger(roll.natural);
  return `<span class="glcc-eq">${open ? die(roll.natural) : ""}`
    + (open && Number.isFinite(roll.modifier) ? `<span class="glcc-mod">${signed(roll.modifier)}</span><span class="glcc-eqs">=</span>` : "")
    + `<span class="glcc-total">${Number.isFinite(roll.total) ? num(roll.total) : "?"}</span></span>`;
}

function mapPenalty(card, t) {
  if (!card.map) return "";
  const mod = (card.fold?.modifiers ?? []).find((m) => m.value < 0 && /multiple attack/i.test(m.label));
  const text = mod ? num(mod.value) : `×${card.map}`;
  return `<span class="glcc-pen" title="${esc(t("GLCC.map"))}">${ico("fa-swords")}${text}</span>`;
}

function foldToggle(card, t) {
  const has = (card.fold?.modifiers?.length ?? 0) + (card.fold?.traits?.length ?? 0) > 0;
  if (!has) return "";
  return `<button type="button" class="glcc-why" data-glcc-action="fold" aria-expanded="false" title="${esc(t("GLCC.action.why"))}" aria-label="${esc(t("GLCC.action.why"))}"><i class="glcc-chev fa-sharp fa-solid fa-chevron-down" inert></i></button>`;
}

function foldBody(card) {
  const mods = card.fold?.modifiers ?? [];
  const traits = traitList(card.fold?.traits, 12);
  if (!mods.length && !traits.length) return "";
  return '<div class="glcc-fold">'
    + (mods.length ? `<dl class="glcc-mods">${mods.map((m) => `<dt>${esc(m.label)}</dt><dd${m.value < 0 ? ' class="glcc-neg"' : ""}>${signed(m.value)}</dd>`).join("")}</dl>` : "")
    + (traits.length ? `<div class="glcc-traits">${traits.map((x) => `<span class="glcc-trait">${esc(x)}</span>`).join("")}</div>` : "")
    + "</div>";
}

function degreeUnit(card, opts) {
  const { t } = opts;
  if (!card.roll && !card.degree) return "";
  const slab = card.degree ? `<span class="glcc-slab">${esc(degreeWord(card.degree, card.attack, t))}</span>` : "";
  const bare = card.degree ? "" : " glcc-unit--bare";
  return `<div class="glcc-degree"><span class="glcc-unit${bare}">${slab}${sum(card.roll)}</span>`
    + (card.degree ? '<i class="glcc-echo"></i>' : "")
    + mapPenalty(card, t) + foldToggle(card, t) + "</div>";
}

function shiftLine(card, t) {
  const s = card.shift;
  if (!s) return "";
  const up = s.natural === 20;
  const words = (k) => t(`GLCC.degree.${card.attack ? "attack." : ""}${k}`);
  return `<div class="glcc-shift">${ico(up ? "fa-angles-up" : "fa-angles-down")}${esc(t(up ? "GLCC.shift.nat20" : "GLCC.shift.nat1"))}`
    + `<span>${esc(t(up ? "GLCC.shift.raised" : "GLCC.shift.lowered", { from: words(s.from), to: words(s.to) }))}</span></div>`;
}

/* ── damage ────────────────────────────────────────────────────────────────── */

function chip(c, opts, withTotal) {
  const { t } = opts;
  const pair = opts.colors?.[c.material];
  const body = safeColor(pair?.[0]);
  const hot = safeColor(pair?.[1]);
  const style = body && hot ? ` style="--glcc-mat:${body};--glcc-mat-hot:${hot}"` : "";
  const tag = c.persistent ? t("GLCC.damage.persistent") : c.splash ? t("GLCC.damage.splash") : c.precision ? t("GLCC.damage.precision") : "";
  const amount = c.persistent && c.formula ? c.formula : (withTotal && Number.isFinite(c.total) ? num(c.total) : "");
  return `<span class="glcc-chip${c.persistent ? " glcc-chip--persistent" : ""}${body ? "" : " glcc-chip--plain"}" data-type="${esc(c.type)}"${style}>`
    + `<i class="glcc-chip-ico fa-sharp fa-solid ${safeFa(c.icon)}" inert></i>`
    + (amount ? `<b>${esc(amount)}</b>` : "")
    + esc(t(`GLCC.damage.type.${c.type}`))
    + (tag ? `<em>${esc(tag)}</em>` : "")
    + "</span>";
}

function diceRow(damage) {
  const faces = (damage.chips ?? []).flatMap((c) => (Array.isArray(c.dice) ? c.dice : []));
  if (!faces.length) return "";
  const cell = (d) => {
    const v = typeof d === "object" && d ? d.result ?? d.value : d;
    const max = typeof d === "object" && d && Number.isFinite(d.faces) && v === d.faces;
    return Number.isFinite(v) ? `<b${max ? ' class="glcc-max"' : ""}>${v}</b>` : "";
  };
  return `<span class="glcc-dice">${faces.slice(0, 24).map(cell).join("")}</span>`;
}

function damageSum(card, opts) {
  const d = card.damage;
  if (!d) return "";
  const chips = d.chips ?? [];
  const many = chips.length > 1;
  const crit = d.critical ? '<span class="glcc-mini glcc-mini--crit">×2</span>' : "";
  return `<div class="glcc-sum"><span class="glcc-hero">${d.healing ? "+" : ""}${Number.isFinite(d.total) ? num(d.total) : "?"}</span>`
    + `<span class="glcc-chips">${chips.map((c) => chip(c, opts, many)).join("")}</span>${crit}${diceRow(d)}</div>`;
}

/* ── Target Rows ───────────────────────────────────────────────────────────── */

function rowSide(row, card, opts, bulk) {
  const { t } = opts;
  const key = esc(row.key);
  const onDamage = !!card.damage;
  if (row.state === "applied") {
    return `<span class="glcc-took">${ico("fa-check")}<b>${Number.isFinite(row.applied?.amount) ? num(row.applied.amount) : ""}</b></span>`
      + `<button type="button" class="glcc-sq glcc-sq--quiet" data-glcc-action="undo" data-glcc-key="${key}" title="${esc(t("GLCC.action.undo"))}" aria-label="${esc(t("GLCC.action.undo"))}">${ico("fa-rotate-left")}</button>`;
  }
  if (row.state === "pending") {
    if (row.canRoll && !bulk.soloRoll) {
      return `<button type="button" class="glcc-btn glcc-btn--secondary" data-glcc-action="roll-save" data-glcc-key="${key}">${ico("fa-dice-d20")}${esc(t("GLCC.action.rollSave"))}</button>`;
    }
    return `<span class="glcc-wait${row.owned ? " glcc-wait--you" : ""}">${ico(row.owned ? "fa-arrow-down" : "fa-hourglass-half")}${esc(t(row.owned ? "GLCC.row.yourSave" : "GLCC.row.save"))}</span>`;
  }
  if (onDamage) {
    if (!row.canApply || !Number.isFinite(row.amount)) return Number.isFinite(row.amount) ? `<span class="glcc-took"><b>${num(row.amount)}</b></span>` : "";
    const label = t(card.damage.healing ? "GLCC.action.heal" : "GLCC.action.apply", { amount: row.amount, name: row.name });
    return `<button type="button" class="glcc-sq ${bulk.applyAll ? "glcc-sq--apply" : "glcc-sq--primary"}" data-glcc-action="apply" data-glcc-key="${key}" title="${esc(label)}" aria-label="${esc(label)}">`
      + `${ico(card.damage.healing ? "fa-heart" : "fa-heart-crack")}<b>${num(row.amount)}</b></button>`;
  }
  // a check's row: what it was rolled against, and by how much
  if (card.kind === "check" && card.dc?.shown && Number.isFinite(card.dc.value)) {
    const margin = card.degree && Number.isFinite(card.roll?.total) ? `<span class="glcc-margin">${signed(card.roll.total - card.dc.value)}</span>` : "";
    return `<span class="glcc-dc" title="${esc(t(`GLCC.dc.${dcIcon(card.dc) === "fa-shield-halved" ? "ac" : "dc"}`))}">${ico(dcIcon(card.dc))}${card.dc.value}</span>${margin}`;
  }
  // a cast's row once the save is in: its Degree and total
  if (row.save) {
    return (row.save.degree ? mini(row.save.degree, t, true) : "")
      + (Number.isFinite(row.save.total) ? `<span class="glcc-saved" title="${esc(t("GLCC.row.saveTotal"))}">${ico("fa-person-running")}<b>${num(row.save.total)}</b></span>` : "");
  }
  return "";
}

function rowSub(row, card, opts) {
  if (!card.damage || !row.save) return "";
  const { t } = opts;
  return '<span class="glcc-rsub">'
    + (row.save.degree ? mini(row.save.degree, t) : "")
    + (Number.isFinite(row.multiplier) && row.save.degree ? `<span class="glcc-mult">${multLabel(row.multiplier)}</span>` : "")
    + (Number.isFinite(row.save.total) ? `<span class="glcc-saved" title="${esc(t("GLCC.row.saveTotal"))}">${ico("fa-person-running")}${num(row.save.total)}</span>` : "")
    + "</span>";
}

function targetRows(card, opts, bulk) {
  const rows = card.targets ?? [];
  if (!rows.length) return "";
  const body = rows.map((row) => {
    const state = row.state === "applied" ? " glcc-row--applied" : row.state === "pending" ? " glcc-row--waiting" : "";
    return `<div class="glcc-row${state}${row.owned ? " glcc-row--you" : ""}" data-glcc-key="${esc(row.key)}">`
      + medallion(row.kind, " glcc-medal--row")
      + `<span class="glcc-rname">${esc(row.name)}</span>`
      + eyeBand(row.img, opts, "glcc-rband")
      + `<span class="glcc-rside">${rowSide(row, card, opts, bulk)}</span>`
      + rowSub(row, card, opts)
      + "</div>";
  }).join("");
  return `<div class="glcc-rows">${body}</div>`;
}

/** A spell's rows folded to one line, once its damage is rolled (`opts.tally`). */
function tally(card, opts) {
  const { t } = opts;
  const rows = card.targets ?? [];
  const count = (pred) => rows.filter(pred).length;
  const saved = count((r) => r.save?.degree && r.save.degree.rank >= 2);
  const failed = count((r) => r.save?.degree?.rank === 1);
  const fumbled = count((r) => r.save?.degree?.rank === 0);
  const cell = (n, icon, cls, key) => (n ? `<span class="glcc-tally-n${cls}" title="${esc(t(key, { n }))}">${ico(icon)}${n}</span>` : "");
  return `<button type="button" class="glcc-tally" data-glcc-action="fold" aria-expanded="false">${ico("fa-crosshairs")}<span>${esc(t("GLCC.tally.targets", { n: rows.length }))}</span>`
    + cell(saved, "fa-shield-check", "", "GLCC.tally.saved")
    + cell(failed, "fa-shield-slash", " glcc-tally-n--failure", "GLCC.tally.failed")
    + cell(fumbled, "fa-skull", " glcc-tally-n--fumble", "GLCC.tally.fumbled")
    + '<i class="glcc-chev fa-sharp fa-solid fa-chevron-down" inert></i></button>';
}

/** This feature's own full-width presses for the rows, and the done line after them. */
function bulkActions(card, opts, bulk) {
  const { t } = opts;
  let out = "";
  const main = (action, icon, label, n, key = "") => `<button type="button" class="glcc-btn glcc-btn--primary" data-glcc-action="${action}"${key ? ` data-glcc-key="${esc(key)}"` : ""}>`
    + `<span class="glcc-plaque">${ico(icon)}</span>${esc(label)}${n ? `<span class="glcc-count">${n}</span>` : ""}</button>`;
  if (bulk.rollAll) out += main("roll-all-saves", "fa-dice-d20", t("GLCC.action.rollAllSaves"), bulk.rollable.length);
  else if (bulk.soloRoll) out += main("roll-save", "fa-person-running", t("GLCC.action.rollYourSave"), 0, bulk.rollable[0].key);
  if (bulk.applyAll) out += main("apply-all", card.damage?.healing ? "fa-heart" : "fa-heart-crack", t("GLCC.action.applyAll"), bulk.appliable.length);
  if (bulk.undoAll) {
    out += `<div class="glcc-done">${ico("fa-circle-check")}<span>${esc(t("GLCC.done.applied", { n: bulk.applied.length }))}</span>`
      + `<button type="button" class="glcc-btn glcc-btn--secondary" data-glcc-action="undo-all">${ico("fa-rotate-left")}${esc(t("GLCC.action.undoAll"))}</button></div>`;
  }
  return out;
}

function bulkOf(card) {
  const rows = card.targets ?? [];
  const rollable = rows.filter((r) => r.state === "pending" && r.canRoll);
  const appliable = rows.filter((r) => r.canApply && r.state !== "applied" && Number.isFinite(r.amount));
  const applied = rows.filter((r) => r.state === "applied");
  return {
    rollable, appliable, applied,
    rollAll: rollable.length >= 2,
    soloRoll: rollable.length === 1 && rollable[0].owned,
    applyAll: appliable.length >= 2,
    undoAll: applied.length >= 2 && appliable.length === 0 && rollable.length === 0
  };
}

/* ── the card ──────────────────────────────────────────────────────────────── */

const SLOT = (name, cls) => `<div class="${cls}" data-glcc-slot="${name}"></div>`;

function toneOf(card) {
  if (card.damage?.healing) return "heal";
  if (card.damage?.critical) return "crit";
  return DEGREE_TONE[card.degree?.tone] ?? "none";
}

function section(card, opts) {
  const { t } = opts;
  const bulk = bulkOf(card);
  const rows = card.targets?.length ? (opts.tally && card.kind === "cast" ? tally(card, opts) + `<div class="glcc-fold">${targetRows(card, opts, bulk)}</div>` : targetRows(card, opts, bulk)) : "";
  const own = bulkActions(card, opts, bulk);
  const slots = `<div class="glcc-actions">${own}${SLOT("primary", "glcc-slot glcc-slot--primary")}${SLOT("secondary", "glcc-slot glcc-slot--secondary")}</div>`;
  /* PF2e's roll notes (a Strike's critical specialization, Stunning Blows'
     save, a spell's heightened line): PF2e writes them into the flavor, which
     lives in the header this card hides, so the takeover moves PF2e's own list
     here, its inline checks still bound (takeover.mjs fillSlots) */
  const rules = SLOT("rules", "glcc-rules");
  const dismiss = esc(t("GLCC.action.dismiss"));
  const notes = '<div class="glcc-note glcc-note--error" data-glcc-slot="error" role="alert" hidden>'
    + ico("fa-triangle-exclamation") + "<span data-glcc-error-text></span>"
    + `<button type="button" class="glcc-sq glcc-sq--quiet glcc-sq--mini" data-glcc-action="dismiss-error" title="${dismiss}" aria-label="${dismiss}">${ico("fa-xmark")}</button></div>`;

  switch (card.kind) {
    case "check": {
      const oneLine = !card.degree && !card.targets?.length;
      const body = oneLine
        ? checkIdentity(card, t) + `<span class="glcc-unit glcc-unit--bare glcc-unit--inline">${sum(card.roll)}</span>` + foldToggle(card, t) + foldBody(card) + rules
        : checkIdentity(card, t) + degreeUnit(card, opts) + shiftLine(card, t) + foldBody(card) + rows + rules + slots + notes;
      return `<section class="glcc-sec${oneLine ? " glcc-sec--line" : ""}"><i class="glcc-sweep"></i>${body}</section>`;
    }
    case "damage": {
      const it = card.identity;
      const kindWord = t(card.damage?.healing ? "GLCC.kind.healing" : "GLCC.kind.damage");
      const head = artFrame(it, "small", card.damage?.healing ? "fa-heart-pulse" : "fa-burst")
        + `<div class="glcc-title"><span class="glcc-item">${esc(it?.name || strip(card.title) || kindWord)}</span>${it?.name || card.title ? `<span class="glcc-kind">${esc(kindWord)}</span>` : ""}</div>`;
      const stripSlot = card.targets?.length ? "" : SLOT("strip", "glcc-strip");
      return `<section class="glcc-sec">${head}${damageSum(card, opts)}${rows}${stripSlot}${rules}${slots}${notes}</section>`;
    }
    case "cast":
    case "item":
      return `<section class="glcc-sec">${itemIdentity(card, t)}${rows}${rules}${slots}${notes}</section>`;
    default:
      return "";
  }
}

const RP_ICON = Object.freeze({ say: "fa-quote-left", do: "fa-hand-fist", think: "fa-thought-bubble" });

/**
 * The card root for one message.
 *
 * @param {object} card   `readCard()`'s model (read.mjs)
 * @param {object} [opts]
 * @param {(key: string, data?: object) => string} [opts.t]   localiser for `GLCC.*`
 * @param {boolean} [opts.compact]                            drawn for the compact density (the sheet reads `body.glcc-compact`)
 * @param {Record<string, [string, string]>} [opts.colors]    material → [body, hot] (pf2e-aoe's pairs)
 * @param {Record<string, string>} [opts.eye]                 image url → CSS object-position that frames the eyes
 * @param {{pending?: boolean}} [opts.state]                  pending: the dice have not settled
 * @param {boolean} [opts.tally]                              fold a cast's Target Rows to the one-line tally
 * @returns {string}
 */
export function renderCard(card, opts = {}) {
  const o = { t: (k) => k, colors: {}, eye: {}, state: {}, ...opts };
  if (!card) return "";
  const p = card.privacy ?? {};
  const mode = !p.sealed && ["say", "do", "think", "narrator"].includes(card.rpMode) ? card.rpMode : (card.ooc ? "ooc" : null);
  const tone = p.sealed ? "none" : toneOf(card);
  const cls = ["glcc-card", `glcc-card--${card.kind ?? "text"}`, `glcc-tone-${tone}`];
  if (p.sealed) cls.push("glcc-card--sealed");
  if (p.whisperTo?.length) cls.push("glcc-card--whisper");
  if (p.gmOnly) cls.push("glcc-card--gm");
  if (mode) cls.push(`glcc-card--rp-${mode}`);
  if (o.state?.pending && card.degree) cls.push("glcc-pending");

  let out = `<section class="${cls.join(" ")}"${card.id ? ` data-glcc-id="${esc(card.id)}"` : ""}>`;
  if (p.sealed) return out + header(card, o) + "</section>";
  out += whisperStrip(card, o) + header(card, o);
  out += section(card, o);
  // a Roleplay Chat line's mode mark hangs from the root onto the line below it (`.message-content`)
  if (RP_ICON[mode]) out += `<b class="glcc-mode" title="${esc(o.t(`GLCC.rp.${mode}`))}">${ico(RP_ICON[mode])}</b>`;
  return out + "</section>";
}

/** The parts, for the preview and the check. */
export const renderParts = Object.freeze({ medallion, die, renderNote });
