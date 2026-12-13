/**
 * Chat Cards — the card root's markup. Pure: no `game`, no DOM, no Foundry; strings in, strings
 * out, importable under plain Node (the check and the preview draw with it).
 *
 * `renderCard(card, opts)` takes the model `readCard()` returns (read.mjs) and draws the card
 * root. The host inserts it between Foundry's hidden `.message-header` and `.message-content`;
 * `.message-content` stays where it is and is the card's body (a chat line, PF2e's description,
 * other features' strips), styled by the sheet. Nothing here decides who may see what: a field the
 * viewer may not see is not in the model. Every string from the model is escaped here.
 *
 * A check leads with its total. Its action, degree and equation share
 * the same line, followed immediately by each permitted next action.
 * When damage answers a check in compact mode the spent check becomes a
 * one-line disclosure. Its original controls and roll notes stay bound.
 *
 * Slots, each an empty element marked `data-glcc-slot`, filled by the takeover (takeover.mjs)
 * with Foundry's and PF2e's own nodes (PF2e binds listeners per element, so its buttons are moved,
 * never redrawn):
 *   meta    Foundry's time and delete, in the header corner
 *   press   PF2e's buttons, as icon buttons
 *   strip   PF2e's apply strip, on a damage card with no Target Rows ("Selected tokens")
 *   error   hidden until the host has something to say: the host sets the text on its
 *           `[data-glcc-error-text]` child and unhides it
 *
 * The working follows `glcc-open`. Target lists use the count's own
 * aria-expanded, independently of the roll’s working.
 *
 * This feature's own controls carry `data-glcc-action` (and a row's `data-glcc-key`):
 *   fold · targets · traits · roll-save · roll-all-saves · apply · apply-all · undo · undo-all · merge · split ·
 *   dismiss-error
 * and are drawn only where the model allows them (`canRoll`, `canApply`, `state`, `merge`,
 * `canSplit`).
 *
 * The beat: with `opts.state.pending` the root carries `glcc-pending`; the host lands it by
 * swapping that class for `glcc-landed`, which is the only thing the sheet animates on.
 *
 * Turn Groups are the host's: the header is always drawn, and the host marks the `<li>` with
 * `glcc-cont` and `glcc-tail-no`. A damage card right under its own Strike or cast in a group
 * (`opts.said`) says the name once: no title line.
 */

import { escapeHTML } from "../../core/util.mjs";
import { reasonTone } from "./iwr.mjs";
import { DAMAGE_TYPES, DEGREES, SHORT_MODS } from "./constants.mjs";
import { competenceSectionHTML } from "../flatfinder/view.mjs";

const esc = (v) => escapeHTML(String(v ?? ""));
const strip = (html) => String(html ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const signed = (n) => (n < 0 ? `−${Math.abs(n)}` : `+${n}`);
const num = (n) => (n < 0 ? `−${Math.abs(n)}` : String(n));
const safeColor = (c) => (typeof c === "string" && /^#[0-9a-f]{3,8}$/i.test(c) ? c : null);
const safeUrl = (u) => (typeof u === "string" && u && !/^\s*javascript:/i.test(u) ? u : null);
const safeFa = (c) => (typeof c === "string" && /^fa-[a-z0-9-]+$/.test(c) ? c : "fa-burst");

const ico = (name, title = "") => `<i class="glcc-ico fa-sharp fa-solid ${name}"${title ? ` title="${esc(title)}"` : ""} inert></i>`;

/**
 * A localised sentence with markup inside it ("beat <b>AC 16</b> by <b>18</b>"): the sentence is
 * escaped whole, then each `{part}` is put back as the markup the caller built (already escaped).
 */
function phrase(t, key, parts) {
  const marks = Object.fromEntries(Object.keys(parts).map((k) => [k, `\u0001${k}\u0001`]));
  return esc(t(key, marks)).replace(/\u0001(\w+)\u0001/g, (_, k) => parts[k] ?? "");
}

/* ── drawn glyphs ──────────────────────────────────────────────────────────── */

const MEDAL_GLYPH = Object.freeze({
  friendly: '<path d="M20 9 22.6 17.4 31 20 22.6 22.6 20 31 17.4 22.6 9 20 17.4 17.4Z" fill="currentColor"/>',
  hostile: '<path d="M12 14H28L24 18 20 28 16 18Z" fill="currentColor"/>',
  neutral: '<path d="M20 10 30 20 20 30 10 20Z" fill="none" stroke="currentColor" stroke-width="2.4"/>',
  boss: '<path d="M10 27V14L15.5 20 20 12 24.5 20 30 14V27Z" fill="currentColor"/>',
  secret: '<path d="M15.2 16.2a4.9 4.9 0 1 1 7.5 4.1c-1.6 1-2.1 1.7-2.1 3.3h-2.9c0-2.7 1-4 2.9-5.2a2.1 2.1 0 1 0-2.6-2.2Zm2.3 9.6h3.2v3.2h-3.2Z" fill="currentColor"/>'
});

export function medallion(kind, cls = "") {
  const k = MEDAL_GLYPH[kind] ? kind : "neutral";
  return `<i class="glcc-medal glcc-medal--${k}${cls}"><svg viewBox="0 0 40 40" aria-hidden="true" focusable="false">`
    + '<circle class="glcc-medal-disc" cx="20" cy="20" r="18.5"/><circle class="glcc-medal-ring" cx="20" cy="20" r="15"/>'
    + '<path class="glcc-medal-nicks" d="M20 1V5M20 35V39M1 20H5M35 20H39"/>'
    + `${MEDAL_GLYPH[k]}</svg></i>`;
}

const HEX = "0,-11.5 9.96,-5.75 9.96,5.75 0,11.5 -9.96,5.75 -9.96,-5.75";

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

function actionGlyph(actions) {
  const g = ACTION_GLYPH[actions] ?? ACTION_GLYPH[String(actions ?? "")] ?? null;
  return g ? `<span class="glcc-glyph" aria-hidden="true">${g}</span>` : "";
}

function artFrame(identity, size, fallbackIcon) {
  const src = safeUrl(identity?.img);
  const cls = size ? ` glcc-art--${size}` : "";
  if (src) return `<i class="glcc-art${cls}"><img src="${esc(src)}" alt="" loading="lazy" inert></i>`;
  return `<i class="glcc-art glcc-art--glyph${cls}">${ico(fallbackIcon)}</i>`;
}

const DEGREE_TONE = Object.freeze({ crit: "crit", success: "success", failure: "failure", fumble: "fumble" });

function degreeWord(degree, attack, t) {
  return t(`GLCC.degree.${attack ? "attack." : ""}${degree.key}`);
}

/** A Degree as a small tag (Target Rows): the word, shortened where the card is narrow. */
function mini(degree, t) {
  const tone = DEGREE_TONE[degree.tone] ?? "success";
  const full = t(`GLCC.degree.${degree.key}`);
  const brief = t(`GLCC.degree.short.${degree.key}`);
  const inner = brief !== full
    ? `<span class="glcc-mini-full">${esc(full)}</span><span class="glcc-mini-short">${esc(brief)}</span>`
    : esc(full);
  return `<span class="glcc-mini glcc-mini--${tone}" title="${esc(full)}">${inner}</span>`;
}

const multLabel = (m) => (m === 0.5 ? "×½" : `×${m}`);
const isAC = (dc) => dc?.slug === "armor" || dc?.slug === "ac";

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

/* ── IDENTITY: what it was ─────────────────────────────────────────────────── */

function traitList(traits, max) {
  const list = (traits ?? []).map((x) => strip(typeof x === "string" ? x : (x?.label ?? x?.name ?? ""))).filter(Boolean);
  const shown = list.slice(0, max);
  if (list.length > max) shown.push(`+${list.length - max}`);
  return shown;
}

function idLine({ name, meta, glyph = "", big = false }) {
  // a part is a word, or { text, cls } for one that is set apart (the DC)
  const parts = meta.filter(Boolean).map((m) => (typeof m === "string" ? { text: m, cls: "" } : m));
  const words = parts.map((m, i) => `<span class="${i ? m.cls : "glcc-idlead"}">${esc(m.text)}</span>`).join("");
  return `<div class="glcc-id${big ? " glcc-id--big" : ""}"><span class="glcc-idname">${esc(name)}</span>${glyph}`
    + (parts.length ? `<span class="glcc-idmeta">${words}</span>` : "")
    + "</div>";
}

function itemIdentity(card, t) {
  const it = card.identity ?? {};
  const type = it.type ?? "item";
  const typeWord = t(`GLCC.type.${type}`);
  const lead = Number.isFinite(it.rank) ? t("GLCC.id.rank", { type: typeWord, rank: it.rank }) : typeWord;
  return artFrame(it, "big", "fa-scroll")
    + idLine({ name: it.name || strip(card.title) || typeWord, meta: card.traits?.list?.length ? [lead] : [lead, ...traitList(it.traits, 2)], glyph: actionGlyph(it.actions), big: true });
}

const CHECK_ICON = Object.freeze({
  "attack-roll": "fa-sword", "spell-attack-roll": "fa-wand-sparkles", "saving-throw": "fa-person-running",
  "perception-check": "fa-eye", initiative: "fa-flag-swallowtail", "flat-check": "fa-coin-blank", "counteract-check": "fa-ban"
});

/** The multiple attack penalty, said in the kind line: "MAP −5". */
function mapWord(card, t) {
  if (!card.map) return "";
  const mod = (card.fold?.modifiers ?? []).find((m) => m.value < 0 && /multiple attack/i.test(m.label));
  return t("GLCC.id.map", { value: mod ? num(mod.value) : `×${card.map}` });
}

/** A check with no single target to say it under: its DC rides the kind line ("SAVE · DC 21 · VS FIREBALL"). */
function dcWord(card, t) {
  if ((card.targets?.length ?? 0) === 1 || !card.dc?.shown || !Number.isFinite(card.dc.value)) return "";
  return { text: t(isAC(card.dc) ? "GLCC.id.ac" : "GLCC.id.dc", { value: card.dc.value }), cls: "glcc-iddc" };
}

function checkIdentity(card, t) {
  const it = card.identity;
  const type = card.type ?? "check";
  const icon = CHECK_ICON[type] ?? "fa-dice-d20";
  const kindWord = t(`GLCC.check.${CHECK_ICON[type] ? type : "check"}`);
  const h = card.heading ?? { name: strip(card.title), aside: null, actions: null };
  if (card.attack) {
    return artFrame(it, "", icon) + idLine({ name: it?.name || h.aside || h.name || kindWord, meta: [kindWord, mapWord(card, t), dcWord(card, t)], glyph: actionGlyph(it?.actions ?? 1) });
  }
  if (type === "saving-throw") {
    return artFrame(it, "", icon) + idLine({ name: h.name || kindWord, meta: [kindWord, dcWord(card, t), it?.name ? t("GLCC.id.versus", { name: it.name }) : ""] });
  }
  const name = it?.name || h.name || kindWord;
  const lead = it?.name && h.name && h.name !== it.name ? h.name : h.aside || (name === kindWord ? t("GLCC.check.check") : kindWord);
  return artFrame(it, "", icon) + idLine({ name, meta: [lead, dcWord(card, t)], glyph: actionGlyph(it?.actions ?? h.actions) });
}

/* ── PRESSES ───────────────────────────────────────────────────────────────── */

/** One icon button. The mark is a number or a mark ("×2", "23", "ALL"), never a sentence. */
function ib({ action = "", icon, label = "", title, cls = "", key = "", attrs = "" }) {
  return `<button type="button" class="glcc-ib${cls ? ` ${cls}` : ""}"${action ? ` data-glcc-action="${action}"` : ""}${key ? ` data-glcc-key="${esc(key)}"` : ""}`
    + ` title="${esc(title)}" aria-label="${esc(title)}"${attrs}>${ico(icon)}${label ? `<b>${esc(label)}</b>` : ""}</button>`;
}

const SLOT = '<span class="glcc-slot" data-glcc-slot="press"></span>';
const press = (inner) => `<span class="glcc-press">${inner}</span>`;

/* ── RESULT: the stamp, and how it was made ────────────────────────────────── */

/** Whether the card has a working to fold behind its die (compact only: comfortable always shows it). */
const hasWork = (card) => !!(card.working?.roller?.length || card.working?.dc?.mods?.length || card.working?.parts?.length);

/** The fold's press: the thing it sits on, boxed, with a chevron that turns when the working is open. */
function opener(inner, t, cls = "") {
  const why = esc(t("GLCC.action.why"));
  return `<button type="button" class="glcc-maths glcc-opens${cls}" data-glcc-action="fold" aria-expanded="false" title="${why}" aria-label="${why}">${inner}`
    + '<i class="glcc-chev fa-sharp fa-solid fa-chevron-down" inert></i></button>';
}

/** Keep the natural in the same die as an unopposed check. */
function naturalFace(face) {
  return `<span class="glcc-natural" data-face="${face}">${die(face)}</span>`;
}

/** The d20 as it landed and the modifier; in compact it is the press that opens the working. */
function maths(card, opts) {
  const r = card.roll ?? {};
  // a fixed-value check has no die: it names what it was rolled with (Assurance)
  if (!Number.isInteger(r.natural)) {
    if (!card.substitution?.label) return opts.compact && hasWork(card) ? opener("", opts.t, " glcc-opens--chev") : "";
    const subst = `<span class="glcc-subst">${esc(card.substitution.label)}</span>`;
    return opts.compact && hasWork(card) ? opener(subst, opts.t) : `<span class="glcc-maths glcc-subst">${esc(card.substitution.label)}</span>`;
  }
  // fortune or misfortune: the d20 PF2e set aside sits faint before the one it kept
  const twice = r.twice ? `<span class="glcc-die2" title="${esc(opts.t(`GLCC.twice.${r.twice.mode}`))}">${num(r.twice.other)}</span>` : "";
  const inner = twice + naturalFace(r.natural) + (Number.isFinite(r.modifier) ? `<span class="glcc-mod">${signed(r.modifier)}</span>` : "");
  return opts.compact && hasWork(card) ? opener(inner, opts.t) : `<span class="glcc-maths">${inner}</span>`;
}

/** Read the total down the left column. The action and verdict stay
 * together in the middle, with the actual throw on the trailing edge. */
function stamp(card, opts) {
  const { t } = opts;
  const r = card.roll ?? {};
  const total = Number.isFinite(r.total) ? num(r.total) : "?";
  // with no Degree to show, a competence check's band is the result: it takes the Degree's place on the stamp
  const word = card.degree ? degreeWord(card.degree, card.attack, t) : card.competence ? t(card.competence.label) : "";
  return `<div class="glcc-res"><span class="glcc-stamp"><b class="glcc-stamp-n">${total}</b>`
    + (word ? `<span class="glcc-stamp-w">${esc(word)}</span>` : "")
    + "</span>" + checkIdentity(card, t) + maths(card, opts) + "</div>";
}

/** The roll against its DC, in words: "beat AC 16 by 18", "missed DC 21 by 6". */
function versus(card, t) {
  if (!card.dc?.shown || !Number.isFinite(card.dc.value)) return "";
  const r = card.roll ?? {};
  const dc = `<b title="${esc(t(`GLCC.dc.${isAC(card.dc) ? "ac" : "dc"}`))}">${esc(t(isAC(card.dc) ? "GLCC.id.ac" : "GLCC.id.dc", { value: card.dc.value }))}</b>`;
  const margin = card.degree && Number.isFinite(r.total) ? r.total - card.dc.value : null;
  if (margin == null) return `<span class="glcc-vs">${phrase(t, "GLCC.vs.against", { dc })}</span>`;
  const description = t(margin >= 0 ? "GLCC.vs.beat" : "GLCC.vs.missed", { dc: strip(dc), margin: Math.abs(margin) });
  return `<span class="glcc-vs" title="${esc(description)}">${dc} <b class="glcc-margin">${signed(margin)}</b></span>`;
}

/** A card with presses and no single target to put them beside: they end a line of their own under the stamp. */
function pressLine(tail) {
  return `<div class="glcc-how">${tail}</div>`;
}

/* ── how it was made: the trait row, the working, the Decisive Modifiers ───── */

/**
 * The trait row: every trait PF2e wrote on the roll, in its words and order, its divider between
 * the action's traits and the item's kept, rarity in PF2e's colours, the rules text on hover. A
 * save's row is what it resists (its kind line already says "vs Fireball", so the row says no "vs"
 * of its own). In compact it is fitted to one line after it is in
 * the document (takeover.mjs fitTraits) and what does not fit waits behind "+N".
 */
function traitRow(card, t) {
  const list = card.traits?.list ?? [];
  if (!list.some((x) => !x.sep)) return "";
  const n = list.filter((x) => !x.sep).length;
  const chips = list.map((x) => (x.sep ? '<i class="glcc-trait-sep" aria-hidden="true"></i>'
    : `<span class="glcc-trait${x.rarity ? ` glcc-trait--${x.rarity}` : ""}" data-slug="${esc(x.slug)}"${x.tip ? ` data-tooltip="${esc(x.tip)}"` : ""}>${esc(x.label)}</span>`)).join("");
  const more = esc(t("GLCC.traits.more", { n }));
  return `<div class="glcc-traits${card.traits.vs ? " glcc-traits--vs" : ""}" data-tooltip-class="pf2e">`
    + chips
    + `<button type="button" class="glcc-tmore" data-glcc-action="traits" aria-expanded="false" title="${more}" aria-label="${more}">`
    + '<span class="glcc-tmore-n"></span><i class="glcc-tmore-less fa-sharp fa-solid fa-chevron-up" inert></i></button></div>';
}

/** A modifier's short name where the suite has one ("Str", "MAP", "Potency"), its full label on hover. */
function modName(m, t) {
  return SHORT_MODS.includes(m.slug) ? t(`GLCC.mod.short.${m.slug}`) : m.label;
}

const DOT = '<i class="glcc-dot" aria-hidden="true">·</i>';

/** One name and number. `mark` is a Decisive Modifier's direction ("up" helped, "down" hurt). */
function modPair(m, t, mark = null, colors = null) {
  const name = m.label ? modName(m, t) : "";
  const value = m.formula ?? signed(m.value);
  const typeWord = m.dtype && DAMAGE_TYPES[m.dtype] ? t(`GLCC.damage.type.${m.dtype}`) : "";
  const cat = m.category === "precision" ? t("GLCC.damage.precision") : m.category === "splash" ? t("GLCC.damage.splash") : m.category === "persistent" ? t("GLCC.damage.persistent") : "";
  const tail = cat ? `${cat}${m.label ? "" : ` ${typeWord}`}`.trim() : typeWord;
  const title = [m.label || typeWord, value].filter(Boolean).join(" ");
  const cls = mark ? ` glcc-mod--${mark}` : "";
  const body = m.dtype && DAMAGE_TYPES[m.dtype] ? safeColor(colors?.[DAMAGE_TYPES[m.dtype].material]?.[0]) : null;
  const style = body ? ` style="--glcc-mat:${body}"` : "";
  return `<span class="glcc-modp${cls}"${style} title="${esc(title)}">`
    + (mark ? ico(mark === "up" ? "fa-angles-up" : "fa-angles-down") : "")
    + (name ? `<span>${esc(name)}</span>` : "")
    + `<b>${esc(value)}</b>` + (tail ? `<em>${esc(tail)}</em>` : "") + "</span>";
}

const modLine = (pairs, lead = "") => (pairs.length ? `<div class="glcc-mods">${lead}${pairs.join(DOT)}</div>` : "");

/** "Goblin Warrior 1's AC", "Ezren's DC": whose DC a line of modifiers belongs to. */
const whoseDc = (card, t) => t("GLCC.work.whose", {
  name: card.working?.dc?.name || t("GLCC.work.opposer"),
  dc: t(isAC(card.dc) ? "GLCC.work.ac" : "GLCC.work.dc")
});

/**
 * The working: the roller's modifiers, then the DC's (led by whose they are), then a damage roll's
 * parts, only what counted (the reader leaves the rest out). A Decisive Modifier's pair is marked in the
 * tone of what it did; the hurting one carries no red here, since its line under the stamp has it.
 */
function working(card, opts) {
  const w = card.working;
  if (!w) return "";
  const { t } = opts;
  const mark = (m, side) => {
    const d = (card.decisive ?? []).find((x) => x.side === side && x.label === m.label && x.value === m.value);
    return d ? (d.up ? "up" : "down") : null;
  };
  let out = "";
  if (w.roller?.length) out += modLine(w.roller.map((m) => modPair(m, t, mark(m, "roller"))));
  if (w.dc?.mods?.length) out += modLine(w.dc.mods.map((m) => modPair(m, t, mark(m, "dc"))), `<span class="glcc-lead">${esc(whoseDc(card, t))}</span>`);
  if (w.parts?.length) out += modLine(w.parts.map((m) => modPair(m, t, null, opts.colors)));
  return out ? `<div class="glcc-work">${out}</div>` : "";
}

/**
 * A Decisive Modifier's line, one of "what moved the Degree": the modifier and its number, whose
 * it was when it was the DC's, and the band it moved the check out of: "⇈ Off-guard −2 · Goblin
 * Warrior 1's AC · raised Miss to Hit". It never folds.
 */
function decisiveLines(card, t) {
  const kind = card.attack ? "attack." : "";
  return (card.decisive ?? []).map((d) => {
    const words = stepWords(d, t, kind);
    const whose = d.side === "dc" ? `<i>${esc(whoseDc(card, t))} ·</i> ` : "";
    return `<div class="glcc-shift glcc-shift--decisive glcc-shift--${d.up ? "help" : "hurt"}" title="${esc(d.label)}">${ico(d.up ? "fa-angles-up" : "fa-angles-down")}${esc(modName(d, t))} <b>${esc(signed(d.value))}</b>`
      + `<span>${whose}<i>${esc(words)}</i></span></div>`;
  }).join("");
}

/** PF2e's own label for what adjusted a Degree: an ability's name, or an i18n key (incapacitation). */
const causeOf = (step, t) => step.cause === "natural"
  ? t(step.natural === 20 ? "GLCC.shift.nat20" : "GLCC.shift.nat1")
  : (step.label ? (/^[A-Z0-9]+(\.[A-Za-z0-9-]+)+$/.test(step.label) ? t(step.label) : step.label) : t("GLCC.shift.adjusted"));

/** One step in words: "raised Success to Critical Success". `kind` picks the degree words. */
const stepWords = (step, t, kind = "") => t(step.up ? "GLCC.shift.raised" : "GLCC.shift.lowered",
  { from: t(`GLCC.degree.${kind}${step.from}`), to: t(`GLCC.degree.${kind}${step.to}`) });

/** What moved the Degree, one line a step: the cause in the Degree's tone, then what it moved. */
function shiftLine(card, t) {
  const steps = card.shifts ?? [];
  if (!steps.length) return "";
  const kind = card.attack ? "attack." : "";
  return steps.map((s) => `<div class="glcc-shift glcc-shift--${s.cause}">${ico(s.up ? "fa-angles-up" : "fa-angles-down")}${esc(causeOf(s, t))}`
    + `<span>${esc(stepWords(s, t, kind))}</span></div>`).join("");
}

/**
 * Flatfinder's competence band (docs/adr/0020-chat-cards-sections.md): that feature's own section,
 * in its own classes and sheet. Beside a Degree it says the band under what the Degree says; with
 * no Degree to show the band is on the stamp, and the section is the ladder alone (`lead`).
 */
function competenceLine(card, t) {
  return card.competence ? competenceSectionHTML(card.competence, { t, lead: !card.degree }) : "";
}

/** A reroll: PF2e's words for why (a Hero Point), and the result it set aside, struck. */
function rerollLine(card, t) {
  const r = card.reroll;
  if (!r || !Number.isFinite(r.other)) return "";
  return `<div class="glcc-shift glcc-shift--reroll">${ico("fa-rotate")}${esc(r.label || t("GLCC.reroll.cause"))}`
    + `<span>${phrase(t, "GLCC.reroll.other", { total: `<s>${num(r.other)}</s>` })}</span></div>`;
}

/** A row whose save something moved (a natural, Evasion, Juggernaut): one quiet line under it, the
 *  cause and the Degree it was, struck ("took ~~18~~ 23" says "was" the same way); every step on hover. */
function wasLine(row, t) {
  const steps = row.save?.shifts ?? [];
  const from = steps[0]?.from, to = steps.at(-1)?.to;
  // steps that cancel out (a natural 1, then incapacitation) leave the Degree where it was: nothing to strike
  if (!steps.length || from === to) return "";
  const up = DEGREES[to].rank > DEGREES[from].rank;
  const title = steps.map((x) => `${causeOf(x, t)}: ${stepWords(x, t)}`).join(" · ");
  const words = phrase(t, "GLCC.shift.was", {
    cause: `<b>${esc(steps.map((x) => causeOf(x, t)).join(", "))}</b>`,
    from: `<s>${esc(t(`GLCC.degree.short.${steps[0].from}`))}</s>`
  });
  return `<span class="glcc-rwas glcc-rwas--${up ? "up" : "down"}" title="${esc(title)}">${ico(up ? "fa-angles-up" : "fa-angles-down")}<span>${words}</span></span>`;
}

/* ── damage ────────────────────────────────────────────────────────────────── */

/** A chip: the type's icon on its colour and the type in words; several types carry their amounts. */
function chip(c, opts, many, tight = false) {
  const { t } = opts;
  const pair = opts.colors?.[c.material];
  const body = safeColor(pair?.[0]);
  const hot = safeColor(pair?.[1]);
  const style = body && hot ? ` style="--glcc-mat:${body};--glcc-mat-hot:${hot}"` : "";
  const typeWord = t(`GLCC.damage.type.${c.type}`);
  const tag = c.persistent ? t("GLCC.damage.persistent") : c.splash ? t("GLCC.damage.splash") : c.precision ? t("GLCC.damage.precision") : "";
  const amount = c.persistent && c.formula ? c.formula : (many && Number.isFinite(c.total) ? num(c.total) : "");
  const title = [amount, typeWord, tag].filter(Boolean).join(" ");
  return `<span class="glcc-chip${c.persistent ? " glcc-chip--persistent" : ""}${many ? " glcc-chip--amt" : ""}" data-type="${esc(c.type)}"${style} title="${esc(title)}">`
    + `<i class="glcc-chip-ico fa-sharp fa-solid ${safeFa(c.icon)}" inert></i>`
    + (amount ? `<b>${esc(amount)}</b>` : "")
    + (c.persistent || tight ? "" : `<span class="glcc-chip-w">${esc(typeWord)}</span>`)
    + (tag ? `<em>${esc(tag)}</em>` : "")
    + "</span>";
}

/** The dice as they landed, grouped by die size, then the flat part: "[4][7] +4". */
function diceRow(d, t) {
  const faces = (d.chips ?? []).filter((c) => !c.persistent).flatMap((c) => (Array.isArray(c.dice) ? c.dice : []));
  if (!faces.length) return "";
  const groups = new Map();
  for (const f of faces.slice(0, 24)) {
    if (!Number.isFinite(f?.result)) continue;
    if (!groups.has(f.faces)) groups.set(f.faces, []);
    groups.get(f.faces).push(f);
  }
  let out = "";
  for (const [size, list] of groups) {
    out += `<span class="glcc-dg" title="${list.length}d${size}">${list.map((f) => `<b${f.result === f.faces ? ' class="glcc-max"' : ""}>${f.result}</b>`).join("")}</span>`;
  }
  const sum = faces.reduce((a, f) => a + (Number.isFinite(f?.result) ? f.result : 0), 0);
  const dealt = (d.chips ?? []).filter((c) => !c.persistent).reduce((a, c) => a + (Number.isFinite(c.total) ? c.total : 0), 0);
  const flat = d.critical ? dealt / 2 - sum : dealt - sum;
  if (Number.isInteger(flat) && flat !== 0 && Math.abs(flat) < 100) out += `<span class="glcc-flat">${signed(flat)}</span>`;
  // the plate is gold already: the doubling is said once more in the working, as type
  if (d.critical) out += `<span class="glcc-x2t" title="${esc(t("GLCC.damage.doubled"))}">×2</span>`;
  return `<span class="glcc-dice">${out}</span>`;
}

/**
 * The plate under a damage or healing total: what the number is worth. Paper at face value, gold
 * when a critical doubled it, green when it heals. The type is the chip's business.
 */
function plate(total, d, t) {
  const tone = d.healing ? "heal" : d.critical ? "crit" : "dealt";
  const title = t(d.healing ? "GLCC.plate.healing" : d.critical ? "GLCC.plate.critical" : "GLCC.plate.damage");
  return `<span class="glcc-plate glcc-plate--${tone}" title="${esc(title)}"><b class="glcc-plate-n">${total}</b></span>`;
}

/** The damage's own line: the total, then what it is in words, then how the dice fell. */
function damageSum(card, opts) {
  const d = card.damage;
  if (!d) return "";
  const chips = d.chips ?? [];
  const now = chips.filter((c) => !c.persistent);
  const many = now.length > 1;
  // persistent damage has not happened yet: it waits at the end, ringed
  const later = chips.filter((c) => c.persistent).map((c) => chip(c, opts, many)).join("");
  // a merged card's dice belong to its sources (Split shows them); it says only what remains to come
  const dice = (card.merged ? "" : diceRow(d, opts.t)) + later;
  // Align the amount with the result it follows.
  const total = `${d.healing ? "+" : ""}${Number.isFinite(d.total) ? num(d.total) : "?"}`;
  const types = now.map((c) => chip(c, opts, many, now.length > 2)).join("");
  const open = opts.compact && card.working?.parts?.length ? opener("", opts.t, " glcc-opens--chev") : "";
  return `<div class="glcc-sum"><span class="glcc-dstamp">${plate(total, d, opts.t)}</span>`
    + `<span class="glcc-types">${types}</span>`
    + (dice || open ? `<span class="glcc-evidence">${dice}${open}</span>` : "") + "</div>";
}

/* ── TARGETS: against whom, and the presses that act on them ───────────────── */

/**
 * What a row took once applied: "took 11", "healed 12". When PF2e's weakness, resistance or
 * immunity moved it, the row's offer is struck before it and the number takes the direction's tone
 * (ember up, info down, steel when none of it landed): "took ~~18~~ 23".
 */
function took(applied, healing, t) {
  const amount = applied?.amount;
  const tone = healing ? null : applied?.tone ?? null;
  const was = tone && Number.isFinite(applied?.offered) ? `<s class="glcc-was">${num(applied.offered)}</s>` : "";
  const n = `${was}<b>${Number.isFinite(amount) ? num(amount) : ""}</b>`;
  const title = tone ? ` title="${esc(t("GLCC.iwr.moved", { from: applied.offered, to: amount }))}"` : "";
  return `<span class="glcc-took${tone ? ` glcc-took--${tone}` : ""}"${title}>${ico("fa-check")}${phrase(t, healing ? "GLCC.row.healed" : "GLCC.row.took", { amount: n })}</span>`;
}

/* ── why a creature took what it took: PF2e's weakness, resistance and immunity ── */

const TONE_ICON = Object.freeze({ up: "fa-caret-up", down: "fa-caret-down", none: "fa-ban" });
const REASON_ICON = Object.freeze({ shield: "fa-shield", reduction: "fa-cube" });
/** PF2e's own wording for each category it writes (its iwr-breakdown.hbs), the tooltip. */
const PF2E_BREAKDOWN = "PF2E.Damage.IWR.ApplicationBreakdown";
const PF2E_CATEGORIES = Object.freeze(["unaffected", "immunity", "weakness", "resistance", "reduction"]);

/** A damage type named in a label ("Fire", "fire 5") wears its PF2e Areas colour. */
function typeStyle(label, opts) {
  const word = String(label ?? "").trim().split(/\s+/)[0]?.toLowerCase();
  const meta = DAMAGE_TYPES[word];
  const body = meta ? safeColor(opts.colors?.[meta.material]?.[0]) : null;
  return body ? ` style="--glcc-mat:${body}"` : "";
}

/** One reason: "▲ Weak to fire +5", "▼ Resists fire 5 −5", "⛨ Shield −5", "⊘ Immune to fire −18". */
function reason(r, opts) {
  const { t } = opts;
  const tone = reasonTone(r);
  const icon = REASON_ICON[r.category] ?? TONE_ICON[tone] ?? "fa-circle-info";
  const key = r.ignored ? "ignored" : r.category;
  const type = r.type ? `<span class="glcc-why-t"${typeStyle(r.type, opts)}>${esc(r.type)}</span>` : "";
  const words = phrase(t, `GLCC.iwr.${PF2E_CATEGORIES.includes(key) || ["ignored", "shield", "other"].includes(key) ? key : "other"}`, { type });
  // a no-break space ties the number to the last word, so a reason that wraps never strands it
  const adj = r.adjustment !== 0 && !r.ignored ? `&nbsp;<b class="glcc-why-n">${signed(r.adjustment)}</b>` : "";
  const pf2e = r.ignored ? `${PF2E_BREAKDOWN}.ignored` : r.redirect ? `${PF2E_BREAKDOWN}.redirect.${r.category}`
    : PF2E_CATEGORIES.includes(r.category) ? `${PF2E_BREAKDOWN}.${r.category}` : null;
  const title = pf2e ? t(pf2e, { type: r.type, redirect: r.redirect ?? "", adjustment: r.adjustment === 0 ? "−0" : signed(r.adjustment) }) : strip(words);
  return `<span class="glcc-why glcc-why--${tone}" title="${esc(title)}">${ico(icon)}${words}${adj}</span>`;
}

/** The reasons an applied row took what it took, in PF2e's order. */
const reasonsOf = (applied, opts) => (applied?.reasons ?? []).map((r) => reason(r, opts)).join("");

/**
 * The GM's hint before Apply: dashed, and with no number, because which defence wins and by how
 * much is PF2e's to work out on Apply. Two at most, then a count.
 */
function hintOf(hint, opts) {
  const { t } = opts;
  if (!hint?.items?.length) return "";
  const shown = hint.items.slice(0, 2).map((i) => {
    const tone = i.category === "weakness" ? "up" : i.category === "resistance" ? "down" : "none";
    const type = `<span class="glcc-why-t"${typeStyle(i.label, opts)}>${esc(i.label)}</span>`;
    return `<span class="glcc-why glcc-why--hint glcc-why--${tone}" title="${esc(t("GLCC.iwr.hint"))}">${ico(TONE_ICON[tone])}${phrase(t, `GLCC.iwr.${i.category}`, { type })}</span>`;
  }).join("");
  const more = hint.items.length > 2 ? `<span class="glcc-why glcc-why--hint">+${hint.items.length - 2}</span>` : "";
  return `<span class="glcc-hint">${shown}${more}</span>`;
}

/** The mark a hint puts on the Apply press: which way PF2e is going to move the amount. */
const HINT_MARK = Object.freeze({ up: "▲", down: "▼", none: "⊘", mixed: "±" });

/** What a row says under its name: the save's Degree in words, its total, the multiplier it earned. */
function rowSub(row, card, t) {
  if (card.kind === "check") { const v = versus(card, t); return v ? `<span class="glcc-rsub">${v}</span>` : ""; }
  if (!row.save?.degree) return "";
  // once applied, the row keeps the Degree and lets go of the working
  if (row.state === "applied") return `<span class="glcc-rsub">${mini(row.save.degree, t)}</span>`;
  const total = Number.isFinite(row.save.total) ? `<span class="glcc-saved" title="${esc(t("GLCC.row.saveTotal"))}">${ico("fa-dice-d20")}${num(row.save.total)}</span>` : "";
  const mult = card.damage && Number.isFinite(row.multiplier) && row.multiplier !== 1 ? `<span class="glcc-mult">${multLabel(row.multiplier)}</span>` : "";
  return `<span class="glcc-rsub">${mini(row.save.degree, t)}${total}${mult}</span>`;
}

/**
 * Why the row took what it took (applied), or what PF2e is about to weigh (the GM's hint): a line of
 * its own across the whole row, under the name and the save, so it never fights the presses for room.
 */
function rowWhy(row, card, opts) {
  if (card.kind === "check") return "";
  const why = row.state === "applied" ? reasonsOf(row.applied, opts) : hintOf(row.hint, opts);
  return why ? `<span class="glcc-rwhy">${why}</span>` : "";
}

/** The right end of a row: what was taken and Undo, or the row's presses. */
function rowSide(row, card, opts, bulk, slot) {
  const { t } = opts;
  const key = row.key;
  const healing = !!card.damage?.healing;
  if (row.state === "applied") {
    // "takes no damage" has nothing for PF2e to revert
    const undo = row.applied?.canUndo === false ? "" : ib({ action: "undo", key, icon: "fa-rotate-left", title: t("GLCC.action.undo"), cls: "glcc-ib--quiet" });
    return took(row.applied, healing, t) + undo;
  }
  if (row.state === "pending") {
    if (row.canRoll) {
      return ib({ action: "roll-save", key, icon: "fa-dice-d20", title: `${t(row.owned ? "GLCC.action.rollYourSave" : "GLCC.action.rollSave")}: ${row.name}`, cls: bulk.soloRoll ? "glcc-ib--primary" : "" });
    }
    return `<span class="glcc-wait" title="${esc(t("GLCC.row.save"))}">${ico("fa-hourglass-half")}</span>`;
  }
  if (card.damage) {
    if (!row.canApply || !Number.isFinite(row.amount)) return Number.isFinite(row.amount) ? `<span class="glcc-took"><b>${num(row.amount)}</b></span>` : "";
    const label = t(healing ? "GLCC.action.heal" : "GLCC.action.apply", { amount: row.amount, name: row.name });
    const mark = row.hint && HINT_MARK[row.hint.kind] ? `<span class="glcc-hmark glcc-hmark--${row.hint.kind}" aria-hidden="true">${HINT_MARK[row.hint.kind]}</span>` : "";
    const press = ib({ action: "apply", key, icon: healing ? "fa-heart" : "fa-heart-crack", label: num(row.amount), title: mark ? `${label} · ${t("GLCC.iwr.hint")}` : label, cls: `glcc-ib--amt ${bulk.applyAll ? "" : "glcc-ib--primary"}` });
    return slot + (mark ? press.replace(/<\/button>$/, `${mark}</button>`) : press);
  }
  return slot;
}

/** One target, one row: medallion on the spine, the name, what it earned, and its presses. */
function targetRow(row, card, opts, bulk, slot = "") {
  const state = row.state === "applied" ? " glcc-row--applied" : row.state === "pending" ? " glcc-row--waiting" : "";
  const sub = rowSub(row, card, opts.t);
  const why = rowWhy(row, card, opts);
  const side = rowSide(row, card, opts, bulk, slot);
  return `<div class="glcc-row${state}${row.owned ? " glcc-row--you" : ""}${sub ? " glcc-row--two" : ""}" data-glcc-key="${esc(row.key)}">`
    + medallion(row.kind, " glcc-medal--row")
    + `<span class="glcc-rname">${esc(row.name)}</span>${sub}${sub ? wasLine(row, opts.t) : ""}${why}`
    + (side ? `<span class="glcc-rside">${side}</span>` : "")
    + "</div>";
}

function targetRows(card, opts, bulk, soloSlot = "") {
  const rows = card.targets ?? [];
  if (!rows.length) return "";
  return `<div class="glcc-rows">${rows.map((row) => targetRow(row, card, opts, bulk, rows.length === 1 ? soloSlot : "")).join("")}</div>`;
}

/** This feature's own "all" presses. */
function bulkPress(card, opts, bulk) {
  const { t } = opts;
  const healing = !!card.damage?.healing;
  let out = "";
  if (bulk.rollAll) out += ib({ action: "roll-all-saves", icon: "fa-dice-d20", label: t("GLCC.action.all"), title: `${t("GLCC.action.rollAllSaves")} (${bulk.rollable.length})`, cls: card.damage ? "" : "glcc-ib--primary" });
  if (bulk.applyAll) out += ib({ action: "apply-all", icon: healing ? "fa-heart" : "fa-heart-crack", label: t("GLCC.action.all"), title: `${t("GLCC.action.applyAll")} (${bulk.appliable.length})`, cls: "glcc-ib--primary" });
  if (bulk.undoAll) out += `<span class="glcc-took" title="${esc(t("GLCC.done.applied", { n: bulk.applied.length }))}">${ico("fa-check-double")}${esc(t("GLCC.done.short"))}</span>` + ib({ action: "undo-all", icon: "fa-rotate-left", label: t("GLCC.action.all"), title: t("GLCC.action.undoAll"), cls: "glcc-ib--quiet" });
  return out;
}

/**
 * Several targets: the zone opens with a line of its own. The count in words on the left (and on a
 * cast, how the saves fell), the presses that act on all of them on the right.
 */
function targetsHead(card, opts, bulk, { folded = false } = {}) {
  const { t } = opts;
  const rows = card.targets ?? [];
  const count = esc(t("GLCC.tally.targets", { n: rows.length }));
  const title = esc(t("GLCC.tally.inspect", { n: rows.length }));
  // Each mark follows the row in visible order. No inference from a
  // multiplier or a stored roll if the save itself was withheld.
  const progress = rows.length > 1 && rows.length <= 10
    ? `<span class="glcc-progress" aria-hidden="true">${rows.map((r) => {
      const status = r.state === "applied" ? "done" : DEGREE_TONE[r.save?.degree?.tone] ?? "waiting";
      return `<i data-status="${status}"></i>`;
    }).join("")}</span>` : "";
  const left = `<button type="button" class="glcc-tally" data-glcc-action="targets" aria-expanded="${!folded}" title="${title}" aria-label="${title}">`
    + `${ico("fa-crosshairs")}<b class="glcc-tally-c">${count}</b>${progress}<i class="glcc-chev fa-sharp fa-solid fa-chevron-down" inert></i></button>`;
  return `<div class="glcc-tline">${left}${press(SLOT + bulkPress(card, opts, bulk))}</div>`;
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

/* ── merged damage ─────────────────────────────────────────────────────────── */

/** What a merged card was made of: one quiet line per roll, its Degree in a word, its amount at the end. */
function mergedSources(card, t) {
  const list = card.merged?.sources ?? [];
  return `<ul class="glcc-srcs">${list.map((s) => {
    const tone = DEGREE_TONE[s.degree?.tone] ?? "success";
    const word = s.degree ? t(`GLCC.degree.src.${s.degree.key}`) : "";
    if (s.sealed) return `<li class="glcc-src glcc-src--sealed"><span class="glcc-src-name">${esc(t("GLCC.sealed.label"))}</span></li>`;
    return `<li class="glcc-src"><span class="glcc-src-name">${esc(s.name)}</span>`
      + (word ? `<span class="glcc-src-deg glcc-src-deg--${tone}" title="${esc(t(`GLCC.degree.attack.${s.degree.key}`))}">${esc(word)}</span>` : "")
      + (Number.isFinite(s.total) ? `<b class="glcc-src-n">${num(s.total)}</b>` : "") + "</li>";
  }).join("")}</ul>`;
}

/* ── the card ──────────────────────────────────────────────────────────────── */

function toneOf(card) {
  if (card.damage?.healing) return "heal";
  if (card.damage?.critical) return "crit";
  return DEGREE_TONE[card.degree?.tone] ?? "none";
}

function section(card, opts) {
  const { t } = opts;
  const bulk = bulkOf(card);
  const dismiss = esc(t("GLCC.action.dismiss"));
  const notes = '<div class="glcc-note glcc-note--error" data-glcc-slot="error" role="alert" hidden>'
    + ico("fa-triangle-exclamation") + "<span data-glcc-error-text></span>"
    + `<button type="button" class="glcc-ib glcc-ib--quiet" data-glcc-action="dismiss-error" title="${dismiss}" aria-label="${dismiss}">${ico("fa-xmark")}</button></div>`;
  const rows = card.targets?.length ?? 0;
  /* PF2e's roll notes (a Strike's critical specialization, Stunning Blows' save, a spell's
     heightened line): PF2e writes them into the flavor, which lives in the header this card
     hides, so the takeover moves PF2e's own list here, its inline checks still bound
     (takeover.mjs fillSlots) */
  const rules = '<div class="glcc-rules" data-glcc-slot="rules"></div>';

  switch (card.kind) {
    case "check": {
      if (!card.degree && !rows && !card.competence) {
        // a roll with no Degree to show (initiative, a check with no DC): one line, as shipped
        // the same die as the stamp's line: fortune's set-aside d20 before it, Assurance in its place
        const r = card.roll ?? {};
        const lead = Number.isInteger(r.natural)
          ? (r.twice ? `<span class="glcc-die2" title="${esc(t(`GLCC.twice.${r.twice.mode}`))}">${num(r.twice.other)}</span>` : "") + die(r.natural)
            + (Number.isFinite(r.modifier) ? `<span class="glcc-mod">${signed(r.modifier)}</span>` : "")
          : card.substitution?.label ? `<span class="glcc-subst">${esc(card.substitution.label)}</span>` : "";
        // compact: a chevron after the line opens the working
        const open = opts.compact && hasWork(card) ? opener("", t, " glcc-opens--chev") : "";
        const body = checkIdentity(card, t) + `<span class="glcc-unit glcc-unit--bare glcc-unit--inline"><span class="glcc-eq">${lead}`
          // the total on a steel plate: no Degree, so no Degree's colour; the plate's cut is the "="
          + `<span class="glcc-total glcc-total--plate">${Number.isFinite(r.total) ? num(r.total) : "?"}</span></span></span>` + open + traitRow(card, t) + rerollLine(card, t) + working(card, opts) + rules;
        return `<section class="glcc-sec glcc-sec--line">${body}</section>`;
      }
      // one target: PF2e's presses sit on its row. None or several: at the end of the quiet line.
      const onRow = rows === 1;
      // the band: under the stamp that says it; beside a Degree, after the Degree's own lines and working
      const comp = competenceLine(card, t);
      const main = stamp(card, opts) + (onRow ? "" : pressLine(press(SLOT))) + targetRows(card, opts, bulk, press(SLOT));
      const help = decisiveLines(card, t) + shiftLine(card, t) + rerollLine(card, t);
      const extra = (card.degree ? "" : comp) + working(card, opts) + (card.degree ? comp : "") + traitRow(card, t);
      // A completed attack in the compact log takes a single line. The
      // notes and any actual degree adjustments remain visible either way.
      const closed = opts.compact && opts.spent && card.attack && card.degree && !opts.state?.pending && rows <= 1;
      let body = main + help + extra;
      if (closed) {
        const label = card.identity?.name || card.heading?.aside || card.heading?.name || strip(card.title) || t("GLCC.check.check");
        const who = card.targets?.[0]?.name;
        const total = Number.isFinite(card.roll?.total) ? num(card.roll.total) : "?";
        const result = degreeWord(card.degree, true, t);
        body = `<details class="glcc-history"><summary><b>${total}</b><span title="${esc(label)}">${esc(label)}</span>`
          + `<strong>${esc(result)}</strong>${ico("fa-chevron-down")}`
          + (who ? `<small>${esc(who)}</small>` : "") + "</summary>" + main + extra + "</details>" + help;
      }
      return `<section class="glcc-sec">${body}${rules}${notes}</section>`;
    }
    case "damage": {
      const it = card.identity;
      const healing = !!card.damage?.healing;
      const kindWord = t(healing ? "GLCC.kind.healing" : "GLCC.kind.damage");
      const merged = !!card.merged;
      const said = !!opts.said && !merged;
      const art = merged ? `<i class="glcc-art glcc-art--glyph glcc-art--small">${ico("fa-merge")}</i>` : artFrame(it, "small", healing ? "fa-heart-pulse" : "fa-burst");
      // a damage card right under its own Strike or cast says the name once: no title line
      const head = said ? art
        : art + `<div class="glcc-title"><span class="glcc-item">${esc(merged ? t("GLCC.merge.title") : (it?.name || strip(card.title) || kindWord))}</span>`
          + `<span class="glcc-kind">${esc(merged ? t("GLCC.merge.rolls", { n: card.merged.sources.length }) : (it?.name || card.title ? kindWord : ""))}</span>`
          + (merged && card.canSplit ? ib({ action: "split", icon: "fa-split", title: t("GLCC.merge.split", { n: card.merged.sources.length }), cls: "glcc-ib--quiet glcc-ib--small" }) : "") + "</div>";
      // Merge hangs from the seam between this roll and the one above: the two totals it would join
      const offer = card.merge ? esc(t("GLCC.merge.offer", { name: card.merge.name, total: card.merge.total })) : "";
      const seam = card.merge
        ? `<button type="button" class="glcc-seam" data-glcc-action="merge" title="${offer}" aria-label="${offer}">`
          + `${ico("fa-merge")}<b>${num(card.merge.total)} + ${num(card.damage.total)} = ${num(card.merge.total + card.damage.total)}</b></button>`
        : "";
      let zone;
      if (rows === 1) zone = targetRows(card, opts, bulk, SLOT);
      else if (rows) zone = targetsHead(card, opts, bulk) + targetRows(card, opts, bulk);
      // no Target Rows: PF2e's own strip applies to whatever is selected, and says so
      else zone = `<div class="glcc-tline glcc-tline--sel"><span class="glcc-tally" title="${esc(t("GLCC.tally.selected"))}">${ico("fa-crosshairs")}<b class="glcc-tally-c">${esc(t("GLCC.tally.selected"))}</b></span>${press(`${SLOT}<span class="glcc-strip" data-glcc-slot="strip"></span>`)}</div>`;
      // a damage card under its own Strike says the name once, and the traits with it
      return `<section class="glcc-sec glcc-sec--dmg${said ? " glcc-sec--said" : ""}${seam ? " glcc-sec--mergeto" : ""}">${seam}${head}${damageSum(card, opts)}${zone}${merged ? mergedSources(card, t) : ""}${working(card, opts)}${said ? "" : traitRow(card, t)}${rules}${notes}</section>`;
    }
    case "cast":
    case "item": {
      if (!rows) return `<section class="glcc-sec glcc-sec--id">${itemIdentity(card, t)}${press(SLOT)}${traitRow(card, t)}${rules}${notes}</section>`;
      const folded = !!opts.tally;
      return `<section class="glcc-sec">${itemIdentity(card, t)}${traitRow(card, t)}${targetsHead(card, opts, bulk, { folded })}`
        + targetRows(card, opts, bulk)
        + `${rules}${notes}</section>`;
    }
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
 * @param {Record<string, [string, string]>} [opts.colors]    material → [body, hot] (pf2e-aoe's pairs)
 * @param {Record<string, string>} [opts.eye]                 image url → CSS object-position that frames the eyes
 * @param {{pending?: boolean}} [opts.state]                  pending: the dice have not settled
 * @param {boolean} [opts.tally]                              fold a cast's Target Rows behind its "N targets" line
 * @param {boolean} [opts.spent]                              recorded damage answers this attack
 * @param {boolean} [opts.said]                               a damage card right under its own Strike or cast
 * @param {boolean} [opts.compact]                            compact density: the working folds behind the die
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
  if (o.state?.pending && !p.sealed && (card.roll || card.damage)) cls.push("glcc-pending");

  let out = `<section class="${cls.join(" ")}"${card.id ? ` data-glcc-id="${esc(card.id)}"` : ""}>`;
  if (p.sealed) return out + header(card, o) + "</section>";
  out += whisperStrip(card, o) + header(card, o);
  out += section(card, o);
  if (RP_ICON[mode]) out += `<b class="glcc-mode" title="${esc(o.t(`GLCC.rp.${mode}`))}">${ico(RP_ICON[mode])}</b>`;
  return out + "</section>";
}

/** The parts, for the preview and the check. */
export const renderParts = Object.freeze({ medallion, die });
