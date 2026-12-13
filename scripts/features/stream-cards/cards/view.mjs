/**
 * Roll Cards — a card's markup, part by part. Pure: strings in, strings out, no `game`, no DOM, so
 * the check and the gallery draw with it under plain Node.
 *
 *   HEAD    a portrait, the action, the roller and their player
 *   PLATE   a contrasting total directly above the verdict. The die, DC and MAP
 *           occupy their own column, clear of the artwork and of the total.
 *   DAMAGE  what it dealt    the total on paper (gold for a critical, green for healing) and one chip
 *                            per damage type in PF2e Areas' colours
 *   ROWS    against whom     one Target Row per creature it was aimed at, even one: its mark, its
 *                            name (whole), its save's Degree and total, what it took; at most
 *                            ROW_CAP, then "+N more"
 *   QUOTE   a typed line     what was said, done or thought
 *
 * Each part is drawn by its own function, so `roll-card.js` can redraw one (a row landing, the
 * damage folding in) without touching the others or the art. Every string from the model is escaped
 * here; a typed line is the one exception that is never markup at all (`roll-card.js` sets it as
 * text nodes).
 *
 * `say(part)` resolves a word part: `{t}` as it stands, `{k, d}` through the card's localiser.
 */

import { escapeHTML } from "../../../core/util.mjs";

const esc = (v) => escapeHTML(String(v ?? ""));
const num = (n) => (typeof n === "number" ? (n < 0 ? `−${Math.abs(n)}` : String(n)) : String(n ?? ""));
const safeFa = (c) => (typeof c === "string" && /^fa-[a-z0-9-]+$/.test(c) ? c : "fa-burst");
const safeColor = (c) => (typeof c === "string" && /^#[0-9a-f]{3,8}$/i.test(c) ? c : null);

/** A word part as text, or "" for none. */
export function sayWith(label) {
  const say = (part) => {
    if (!part) return "";
    if (typeof part.t === "string") return part.t;
    if (typeof part.k !== "string") return "";
    const data = {};
    for (const [key, value] of Object.entries(part.d ?? {})) data[key] = value && typeof value === "object" ? say(value) : value;
    return label(part.k, data);
  };
  return say;
}

/* ── glyphs ───────────────────────────────────────────────────────────────── */

const HEX = "0,-11.5 9.96,-5.75 9.96,5.75 0,11.5 -9.96,5.75 -9.96,-5.75";

/**
 * The d20 as it landed: a 20 filled gold, a 1 filled red. A blank while it tumbles (dashed), and a
 * plain face when the stream login may not see it (a creature's die, a blind roll).
 */
export function d20(natural, pending = false) {
  const known = Number.isInteger(natural);
  const cls = pending ? " glus-rc-die--blank" : !known ? " glus-rc-die--hidden" : natural === 20 ? " glus-rc-die--max" : natural === 1 ? " glus-rc-die--min" : "";
  return `<i class="glus-rc-die${cls}" data-die="d20"><svg viewBox="-12 -12 24 24" aria-hidden="true" focusable="false">`
    + `<polygon class="glus-rc-die-body" points="${HEX}"/>`
    + `<path class="glus-rc-bevel" d="M0-11.5 7-5 10-5.75 8 4 10 5.75 0 11.5 5.7 6.1H-5.7L0 11.5-10 5.75-8 4-10-5.75-7-5ZM0-8 -7-5-8 4-5.7 6.1H5.7L8 4 7-5Z" fill-rule="evenodd"/></svg><b class="glus-rc-die-n">${known ? natural : ""}</b></i>`;
}

/** Daggerheart's two dice in one footprint: Hope's face on the left, Fear's on the right; the winner lit. */
export function duality(die) {
  const out = ["hope", "fear", "crit"].includes(die?.out) ? die.out : "none";
  const face = (side) => (Number.isInteger(die?.[side]) ? die[side] : "");
  return `<i class="glus-rc-die glus-rc-dd" data-die="duality" data-out="${out}"><svg viewBox="-12 -12 24 24" preserveAspectRatio="none" aria-hidden="true" focusable="false">`
    + `<polygon class="glus-rc-dd-half" data-side="hope" points="0,-11.5 -9.96,-5.75 -9.96,5.75 0,11.5"/>`
    + `<polygon class="glus-rc-dd-half" data-side="fear" points="0,-11.5 9.96,-5.75 9.96,5.75 0,11.5"/>`
    + `<polygon class="glus-rc-die-body glus-rc-dd-rim" points="${HEX}"/></svg>`
    + `<b class="glus-rc-dd-n" data-side="hope">${face("hope")}</b><b class="glus-rc-dd-n" data-side="fear">${face("fear")}</b></i>`;
}

const MEDAL = Object.freeze({
  friendly: '<path d="M20 9 22.6 17.4 31 20 22.6 22.6 20 31 17.4 22.6 9 20 17.4 17.4Z" fill="currentColor"/>',
  hostile: '<path d="M12 14H28L24 18 20 28 16 18Z" fill="currentColor"/>',
  neutral: '<path d="M20 10 30 20 20 30 10 20Z" fill="none" stroke="currentColor" stroke-width="2.4"/>',
  boss: '<path d="M10 27V14L15.5 20 20 12 24.5 20 30 14V27Z" fill="currentColor"/>',
  secret: '<path d="M15.2 16.2a4.9 4.9 0 1 1 7.5 4.1c-1.6 1-2.1 1.7-2.1 3.3h-2.9c0-2.7 1-4 2.9-5.2a2.1 2.1 0 1 0-2.6-2.2Zm2.3 9.6h3.2v3.2h-3.2Z" fill="currentColor"/>'
});

/** A creature's mark on a Target Row: the Cutline rail's and the Chat Card's set. */
export function medallion(kind) {
  const k = MEDAL[kind] ? kind : "neutral";
  return `<i class="glus-rc-medal" data-kind="${k}"><svg viewBox="0 0 40 40" aria-hidden="true" focusable="false">`
    + `<circle class="glus-rc-medal-disc" cx="20" cy="20" r="18.5"/><circle class="glus-rc-medal-ring" cx="20" cy="20" r="15"/>${MEDAL[k]}</svg></i>`;
}

const ACTION_GLYPH = Object.freeze({ 1: "1", 2: "2", 3: "3", reaction: "R", free: "F" });

/* ── parts ────────────────────────────────────────────────────────────────── */

/** HEAD's words: the name (or "Unknown"), the player's tag, the chips, and what was done. */
export function whoPart(view, say) {
  const who = view.who ?? {};
  const name = who.name ?? (who.nameKey ? say({ k: who.nameKey }) : "");
  const tag = who.player
    ? `<span class="glus-rc-tag">${esc(who.player)}</span>`
    : who.npc ? `<span class="glus-rc-tag glus-rc-tag--gm">${esc(say({ k: who.badgeKey ?? "NPC" }))}</span>` : "";
  const chips = (view.chips ?? []).map((c) => `<span class="glus-rc-chip" data-chip="${esc(c.id)}">${esc(say({ k: c.labelKey }))}</span>`).join("");
  const head = view.head ?? {};
  const title = say(head.name);
  const glyph = ACTION_GLYPH[head.glyph] ? `<span class="glus-rc-glyph" aria-hidden="true">${ACTION_GLYPH[head.glyph]}</span>` : "";
  const meta = (head.meta ?? []).map(say).filter(Boolean).map((m) => `<span>${esc(m)}</span>`).join("");
  return `<div class="glus-rc-line"><b class="glus-rc-name">${esc(name)}</b>${tag}${chips}</div>`
    + (title || meta ? `<div class="glus-rc-what">${title ? `<span class="glus-rc-title">${esc(title)}</span>${glyph}` : ""}${meta ? `<span class="glus-rc-meta">${meta}</span>` : ""}</div>` : "");
}

/** Two broken rings around a four-cut point. The point and outer marks
 * move independently on contact. They never encode a hidden degree. */
const impression = `<svg class="glus-rc-seal" viewBox="-39 -39 78 78" aria-hidden="true" focusable="false" fill="none" stroke="currentColor">
  <g class="glus-rc-wheel">
    <circle r="39" stroke-width="5" stroke-dasharray="1 3 1 3 1 3 1 3 1 3 1 3 1 3 1 3 1 7 1 3" pathLength="176"/>
    <circle r="44" stroke-width=".9" stroke-dasharray="62 4 3 5" pathLength="296"/>
    <path d="M-43 -4 A43 43 0 0 1 -22 -37 M43 4 A43 43 0 0 1 22 37" stroke-width="2.5"/>
  </g>
  <g class="glus-rc-point">
    <path d="M-34 -2 -2 -34 M2 -34 34 -2 M34 2 2 34 M-2 34 -34 2" stroke-width="2"/>
    <path d="M-33 0 -7 -7 0 -33 7 -7 33 0 7 7 0 33 -7 7Z" fill="currentColor" opacity=".38"/>
    <circle r="28" stroke-dasharray="24 3" pathLength="108"/>
  </g>
</svg>`;

/** PLATE: the die, the stamp ("34 / Critical Hit"), the DC. */
export function platePart(view, say) {
  const p = view.plate;
  if (!p) return "";
  const die = p.die?.kind === "duality" ? duality(p.die) : p.die?.kind === "d20" ? d20(p.die.natural, !!view.pending) : "";
  const lead = p.lead ? `<span class="glus-rc-lead">${esc(say(p.lead))}</span>` : "";
  const word = say(p.word);
  const n = p.n == null ? "" : num(p.n);
  const long = word.length > 13 ? " glus-rc-stamp--long" : "";
  const ghost = view.pending && !word ? `<span class="glus-rc-word glus-rc-word--ghost">${esc(say({ k: "Rolling" }))}</span>` : "";
  const wide = n.length > 2 || word.length > 18 ? " glus-rc-stamp--wide" : "";
  const stamp = `<span class="glus-rc-stamp${long}${wide}">${view.pending ? "" : impression}${lead}<b class="glus-rc-n">${esc(n)}</b>${word ? `<span class="glus-rc-word">${esc(word)}</span>` : ghost}</span>`;
  const formula = p.formula ? `<span class="glus-rc-formula">${esc(p.formula)}${p.faces ? `<em>${esc(p.faces)}</em>` : ""}</span>` : "";
  const tag = p.tag ? `<span class="glus-rc-dc glus-rc-tagl"><span>${esc(say(p.tag.label))}</span><b>${esc(num(p.tag.value))}</b></span>` : "";
  const dc = p.dc ? `<span class="glus-rc-dc"><span>${esc(say(p.dc.label))}</span><b>${esc(num(p.dc.value))}</b></span>` : "";
  // Only the die turns. The DC and MAP stay in place under it.
  const proof = die || dc || tag ? `<span class="glus-rc-proof">${die}${tag}${dc}</span>` : "";
  return `${stamp}${formula}${proof}`;
}

/** One damage chip: the type's icon on its colour, the amount where several types share a total. */
function chip(c, say, many, colors) {
  const pair = colors?.[c.material];
  const body = safeColor(pair?.[0]);
  const hot = safeColor(pair?.[1]);
  const style = body && hot ? ` style="--glus-rc-mat:${body};--glus-rc-mat-hot:${hot}"` : "";
  const word = c.label ?? say({ k: `dmg.${c.type}` });
  const amount = many && c.amount != null ? `<b>${esc(num(c.amount))}</b>` : "";
  const icon = c.icon ? `<i class="glus-rc-chip-ico fa-solid ${safeFa(c.icon.startsWith("fa-") ? c.icon : `fa-${c.icon}`)}" inert></i>` : '<i class="glus-rc-chip-ico" inert></i>';
  return `<span class="glus-rc-dchip${c.persistent ? " glus-rc-dchip--persistent" : ""}" data-type="${esc(c.type)}"${style}>${icon}${amount}<span class="glus-rc-dchip-w">${esc(word)}</span></span>`;
}

/** DAMAGE: the total on its plate, the first chip nested on the plate's cut, then the rest. */
export function damagePart(view, say, colors = {}) {
  const d = view.damage;
  if (!d) return "";
  const chips = d.chips ?? [];
  const many = chips.filter((c) => !c.persistent).length > 1;
  const [first, ...rest] = chips.map((c) => chip(c, say, many, colors));
  const sign = d.tone === "heal" && typeof d.total === "number" ? "+" : "";
  const total = d.total == null ? "" : `${sign}${num(d.total)}`;
  // One gold slab per card: under a critical's Plate the damage stays paper.
  const tone = d.tone === "crit" && view.plate ? "dealt" : d.tone;
  return `<span class="glus-rc-dstamp"><span class="glus-rc-dplate" data-tone="${esc(tone)}"><b class="glus-rc-dn">${esc(total)}</b></span>${first ?? `<span class="glus-rc-dword">${esc(say(d.word))}</span>`}</span>${rest.join("")}`;
}

const multLabel = (m) => (m === 0.5 ? "×½" : `×${m}`);

/** One Target Row. */
export function rowPart(row, say) {
  const name = row.name ?? say({ k: row.nameKey ?? "Unknown" });
  const deg = row.degree ? `<span class="glus-rc-mini" data-tone="${esc(row.degree.tone)}">${esc(say({ k: `short.${row.degree.key}` }))}</span>` : "";
  const total = row.total != null ? `<span class="glus-rc-saved">${esc(num(row.total))}</span>` : "";
  const mult = row.mult != null && row.mult !== 1 ? `<span class="glus-rc-mult">${esc(multLabel(row.mult))}</span>` : "";
  const side = row.state === "waiting"
    ? `<span class="glus-rc-wait" aria-label="${esc(say({ k: "Waiting" }))}"></span>`
    : row.state === "nosave" ? `<span class="glus-rc-nosave">${esc(say({ k: "NoSave" }))}</span>`
      : row.amount != null ? `<b class="glus-rc-amt">${esc(num(row.amount))}</b>` : "";
  const tone = row.degree ? ` data-tone="${esc(row.degree.tone)}"` : "";
  return `<div class="glus-rc-row" data-key="${esc(row.key)}" data-state="${esc(row.state)}"${tone}>${medallion(row.kind)}`
    + `<span class="glus-rc-rname">${esc(name)}</span><span class="glus-rc-rres">${deg}${total}${mult}</span><span class="glus-rc-rside">${side}</span></div>`;
}

/** ROWS: every row, then the count past the cap. */
export function rowsPart(view, say) {
  const rows = view.rows ?? [];
  if (!rows.length) return "";
  const more = view.more > 0 ? `<div class="glus-rc-more">${esc(say({ k: "More", d: { n: view.more } }))}</div>` : "";
  return rows.map((r) => rowPart(r, say)).join("") + more;
}

/** WHY: what decided the Degree, one quiet line a Decisive Modifier, under the Plate. */
export function whyPart(view, say) {
  const list = view.why ?? [];
  if (!list.length || view.pending) return "";
  return list.map((w) => {
    const value = Number.isFinite(w.value) ? (w.value < 0 ? `−${Math.abs(w.value)}` : `+${w.value}`) : "";
    const whose = w.whose ? `<span class="glus-rc-why-whose">${esc(say(w.whose))}</span>` : "";
    const words = say({ k: w.up ? "Raised" : "Lowered", d: { from: say(w.from), to: say(w.to) } });
    return `<div class="glus-rc-why-line" data-dir="${w.up ? "up" : "down"}"><i class="glus-rc-why-ico fa-solid ${w.up ? "fa-angles-up" : "fa-angles-down"}" inert></i>`
      + `<b class="glus-rc-why-name">${esc(say(w.name))} ${esc(value)}</b>${whose}<span class="glus-rc-why-words">${esc(words)}</span></div>`;
  }).join("");
}

/** The parts the card is made of, in order; `roll-card.js` mounts each in its own slot. */
export const PARTS = Object.freeze(["who", "plate", "why", "damage", "rows"]);

/**
 * The whole card's inner markup, for the gallery and the check. The live card builds the same
 * shell (`roll-card.js`) and fills each slot from the part functions above.
 */
export function renderCard(view, { label = (k) => k, colors = {} } = {}) {
  const say = sayWith(label);
  const img = typeof view.who?.img === "string" && view.who.img && !/^\s*javascript:/i.test(view.who.img) ? view.who.img : null;
  const mono = esc((view.who?.name ?? say({ k: view.who?.nameKey ?? "Unknown" })).trim().charAt(0).toUpperCase() || "?");
  const quote = view.text ? `<div class="glus-rc-quote" data-style="${esc(view.text.style)}">${esc(view.text.body)}</div>` : "";
  return `<div class="glus-rc-main">`
    + `<span class="glus-rc-band">${img ? `<img class="glus-rc-art" src="${esc(img)}" alt="" inert>` : ""}<span class="glus-rc-mono">${mono}</span></span>`
    + `<div class="glus-rc-who" data-part="who">${whoPart(view, say)}</div>`
    + `<div class="glus-rc-res" data-part="plate">${platePart(view, say)}</div>`
    + `<div class="glus-rc-why" data-part="why">${whyPart(view, say)}</div>`
    + `<div class="glus-rc-dmg" data-part="damage">${damagePart(view, say, colors)}</div>`
    + `<div class="glus-rc-rows" data-part="rows">${rowsPart(view, say)}</div>`
    + quote
    + `<canvas class="glus-rc-fx"></canvas><i class="glus-rc-glow"></i><i class="glus-rc-hair"></i></div>`;
}
