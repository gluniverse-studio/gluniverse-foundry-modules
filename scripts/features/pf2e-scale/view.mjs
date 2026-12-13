/**
 * Creature Scale — markup, as strings. Pure.
 *
 * `t(key, data)` is the caller's localiser (Foundry's in the game, the lang
 * file in the check and the preview). Every creature-supplied string — a
 * strike's name, a lore's name, a damage type — passes through `esc` here.
 *
 * Every root carries `glsc`, which declares the skin's aliases ON that
 * element: a `var()` resolves where it is declared, so a rung inside a paper
 * host re-reads the paper hues rather than inheriting a dark ancestor's.
 */

import { escapeHTML as esc } from "../../core/util.mjs";
import { BANDS, SAVES, STAT_KINDS } from "./const.mjs";
import { marksFor, markText } from "./marks.mjs";

const sign = (n) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);
const SIGNED = new Set(["perception", "save", "skill", "attack", "spellAttack", "ability"]);
/** A statistic's number the way the sheet prints it. */
export const valueText = (j) => (SIGNED.has(j.kind) ? sign(j.value) : markText(j.value));

/* ── the rung ─────────────────────────────────────────────────────── */

/**
 * Five level segments, lit up to the band, toned by how hard
 * the number is on the party. A spike past the fifth when off the top, a
 * hollow first when off the bottom.
 */
export function RUNG(j, { size = "", extra = "" } = {}) {
  if (!j) return "";
  const cls = ["glsc", "glsc-rung", size ? `is-${size}` : "", extra].filter(Boolean).join(" ");
  return `<span class="${cls}" data-n="${j.n}" data-tone="${j.tone}"${j.off ? ` data-off="${j.off}"` : ""} aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>`;
}

export const BAND = (j, t) => (j ? `<span class="glsc-band" data-tone="${j.tone}">${esc(t(`GLSC.band.${j.word}`))}</span>` : "");

/* ── the tooltip ──────────────────────────────────────────────────── */

const ROW_KIND = { save: "save", perception: "perception" };

/** "1 over the Moderate mark, 2 under High." */
export function saySentence(j, t) {
  if (j.off) return t(`GLSC.tip.off.${j.off}`);
  const band = t(`GLSC.band.${j.word}`);
  const d = markText(Math.abs(j.delta));
  const first = j.delta === 0 ? t("GLSC.tip.on", { band })
    : t(j.delta > 0 ? "GLSC.tip.overMark" : "GLSC.tip.underMark", { n: d, band });
  if (!j.near || j.delta === 0) return first;
  const near = t(j.near.delta > 0 ? "GLSC.tip.overNear" : "GLSC.tip.underNear", { n: markText(Math.abs(j.near.delta)), band: t(`GLSC.band.${j.near.word}`) });
  return t("GLSC.tip.pair", { first, near });
}

/** Place the actual value BETWEEN the five bands. The first and last
 * half-steps are reserved for values beyond the printed marks. */
export function benchmarkTrack(j, t) {
  const x = Math.max(0, Math.min(100, 10 + 20 * j.p));
  return `<div class="glsc-track" aria-hidden="true" style="--glsc-x:${x}%">
    <div class="glsc-line"><i></i></div>
    ${BANDS.map((key, i) => `<span${j.band === i ? ' class="is-here"' : ""}><small>${esc(t(`GLSC.bandShort.${key}`))}</small><b>${esc(markText(j.m[i]))}</b></span>`).join("")}
  </div>`;
}

const tableRow = (label, m, hit, cls = "") => `<tr${cls ? ` class="${cls}"` : ""}><td>${esc(label)}</td>${m.map((x, i) => `<td${i === hit ? ' class="hit"' : ""}>${esc(markText(x))}</td>`).join("")}</tr>`;

/**
 * The tooltip's inner markup: the statistic, its number, band word and rung;
 * one sentence; the level's row with the creature's column lit and the rows
 * either side dimmed; the book's row under a converted one; the dagger note.
 */
export function TIP(j, { t, stat, name = "", formula = "", extra = "", flatten = false } = {}) {
  if (!j) return "";
  const kind = ROW_KIND[j.kind] ?? j.kind;
  const head = [t(`GLSC.stat.${stat ?? j.kind}`), name, t("GLSC.tip.level", { n: j.level })].filter(Boolean).join(" · ");
  const shown = formula ? `${esc(formula)}<span>≈ ${esc(markText(j.value))}</span>` : esc(valueText(j));
  const near = (L) => marksFor(kind, L, j.reading, { at: (j.at ?? j.level) + (L - j.level) });
  const rows = [];
  const below = j.level > -1 ? near(j.level - 1) : null;
  const above = j.level < 24 ? near(j.level + 1) : null;
  if (below) rows.push(tableRow(t("GLSC.tip.lv", { n: j.level - 1 }), below.m, -1));
  rows.push(tableRow(t("GLSC.tip.lv", { n: j.level }), j.m, j.band, "now"));
  if (j.dice) rows.push(`<tr class="dice"><td></td>${j.dice.map((d) => `<td>${esc(d ?? "")}</td>`).join("")}</tr>`);
  if (above) rows.push(tableRow(t("GLSC.tip.lv", { n: j.level + 1 }), above.m, -1));
  const dagger = j.derived.some(Boolean);
  const heads = BANDS.map((b, i) => `<th${i === j.band ? ' class="hit"' : ""}>${esc(t(`GLSC.bandShort.${b}`))}${j.derived[i] ? "†" : ""}</th>`).join("");
  const lines = [extra, kind === "damage" ? t("GLSC.tip.average") : "", flatten && STAT_KINDS[kind]?.d20 ? t("GLSC.tip.flatten") : ""].filter(Boolean);
  return `<div class="glsc glsc-tipbody" data-tone="${j.tone}">
  <header><small>${esc(head)}</small><b>${shown}</b><span class="glsc-tipband">${BAND(j, t)}${RUNG(j, { size: "lg" })}</span></header>
  ${benchmarkTrack(j, t)}
  <p class="glsc-say"><b>${esc(saySentence(j, t))}</b>${lines.length ? ` ${esc(lines.join(" "))}` : ""}</p>
  <table><tr><th></th>${heads}</tr>${rows.join("")}</table>
  <footer><b>${esc(t(`GLSC.table.${kind}`))}</b>${dagger ? `<span>${esc(t("GLSC.tip.derived"))}</span>` : ""}</footer>
</div>`;
}

/* ── words for a model ────────────────────────────────────────────── */

export function roleText(model, t) {
  const r = model.role;
  return {
    role: t(`GLSC.role.${r.id}`),
    leans: r.leans ? t("GLSC.role.leans", { role: t(`GLSC.role.${r.leans}`) }) : "",
    boss: r.boss ? t("GLSC.role.boss") : "",
  };
}

/** "Read as Vanilla · Level 7", "Elite: read as level 8", "read as level 24". */
export function readingText(model, t) {
  const reading = t(`GLSC.reading.${model.reading}`);
  if (model.adjustment === "elite" || model.adjustment === "weak") return t(`GLSC.read.${model.adjustment}`, { reading, n: model.level });
  if (model.clamped) return t("GLSC.read.clamped", { reading, n: model.level });
  return t("GLSC.read.as", { reading, n: model.level });
}

export function flagText(model, t) {
  const n = model.warnings?.length ?? 0;
  return n === 0 ? t("GLSC.flag.none") : n === 1 ? t("GLSC.flag.one") : t("GLSC.flag.many", { n });
}

const statName = (t, stat, name) => (name ? `${name} · ${t(`GLSC.stat.${stat}`)}` : t(`GLSC.stat.${stat}`));
const factText = (f, t) => `${statName(t, f.stat, f.name)} ${f.stat === "damage" || f.stat === "hp" || f.stat === "resistance" || f.stat === "weakness" || f.stat === "ac" || f.stat === "dc" ? markText(f.value) : sign(f.value)} ${t(`GLSC.band.${f.word}`)}`;

/** A warning's sentence key: notes keyed `trait.x` read `GLSC.note.trait.x.text`. */
const entryKey = (e) => (e.tier === "note" ? `GLSC.note.${e.id}` : `GLSC.warn.${e.id}`);

export function entryText(e, t) {
  const args = { ...e.args };
  if (Array.isArray(args.names)) args.names = args.names.join(", ");
  if (Array.isArray(args.missing)) args.missing = args.missing.join(", ");
  return { text: t(`${entryKey(e)}.text`, args), why: t(`${entryKey(e)}.why`, args), facts: (e.facts ?? []).map((f) => factText(f, t)).join(" · ") };
}

/** The warning list (and the notes, when asked). */
export function WARNS(model, t, { notes = true } = {}) {
  const items = [...(model.warnings ?? []), ...(notes ? model.notes ?? [] : [])];
  if (!items.length) return `<div class="glsc-warns is-empty"><p>${esc(t("GLSC.flag.clean"))}</p></div>`;
  return `<div class="glsc-warns">${items.map((e) => {
    const x = entryText(e, t);
    return `<div class="glsc-warn${e.tier === "note" ? " is-note" : ""}" data-warn="${esc(e.id)}"><div><b>${esc(x.text)}${x.facts ? `<em>${esc(x.facts)}</em>` : ""}</b>${x.why ? `<q${QUOTED.has(e.id) ? ' class="is-book"' : ""}>${esc(x.why)}</q>` : ""}</div></div>`;
  }).join("")}</div>`;
}

/** Reasons that are the book's own words (the rest are ours, and say so by not citing it). */
export const QUOTED = new Set(["wall", "threeHigh", "twoExtremeSaves", "acAndHp", "broadResist", "attackAndDamage", "agileExtreme", "rangedExtreme", "uncompensated", "noHigh", "flyRanged"]);

/* ── the read plate (NPC sheet) ───────────────────────────────────── */

/**
 * Tactical reading order pairs each icon and verb with the named statistic,
 * its value and its band. Only the numbers that exist get a place.
 */
const TELL_ART = {
  aimAt: '<circle cx="10" cy="10" r="6.5"/><path d="M10 0v6m0 8v6M0 10h6m8 0h6"/><circle cx="10" cy="10" r="1"/>',
  wall: '<path d="M10 1 18 4v5q0 6-8 10Q2 15 2 9V4zM6 6l4-1.5L14 6v4l-4 4-4-4z"/>',
  leadsWith: '<path d="M3 18 15 6m-9 5 4 4M8 9l6-6 4-1-1 4-6 6M2 15l3 3"/>',
  opening: '<path d="M11 1 3 12h6l-1 7 9-11h-7z"/>',
};
const tellIcon = (key) => `<svg class="glsc-glyph" viewBox="0 0 20 20" aria-hidden="true" focusable="false">${TELL_ART[key]}</svg>`;

const TELL = (key, x, t) => {
  if (!x?.j) return "";
  const what = x.key === "strike" || x.key === "spell" ? x.name : x.key === "weakness" ? x.name : t(`GLSC.stat.${x.key}`);
  const num = x.key === "strike" && x.formula ? x.formula : valueText(x.j);
  return `<div class="glsc-tell" data-tone="${x.j.tone}" data-tell="${key}"><dt>${tellIcon(key)}${esc(t(`GLSC.tell.${key}`))}</dt><dd><b>${esc(what)}</b><em>${esc(num)}</em>${RUNG(x.j, { size: "sm" })}</dd></div>`;
};

/**
 * The plate under the sheet's name: the role on a
 * paper slab, the tactical tells, the warning flag and the ruler at the
 * end; the warning list opens under it.
 */
const tacticalRead = (tells = {}, t) => `<dl class="glsc-tells">${TELL("aimAt", tells.aimAt, t)}${TELL("opening", tells.opening, t)}${TELL("wall", tells.wall, t)}${TELL("leadsWith", tells.leadsWith, t)}</dl>`;

export function READ(model, t, { open = false, notes = true } = {}) {
  if (!model) return "";
  const r = roleText(model, t);
  const n = model.warnings?.length ?? 0;
  const lean = [r.boss, r.leans].filter(Boolean).join(" · ");
  return `<section class="glsc glsc-read${open ? " is-open" : ""}" data-glsc-read>
  <div class="glsc-row">
    <div class="glsc-role"><small>${esc(t("GLSC.role.builtAs"))}</small><b>${esc(r.role)}</b>${lean ? `<i>${esc(lean)}</i>` : ""}</div>
    ${tacticalRead(model.tells, t)}
    <div class="glsc-meta"><button type="button" class="glsc-flag${n ? "" : " is-clean"}" data-glsc-act="warns" aria-expanded="${open}">${esc(flagText(model, t))}</button><span class="glsc-rd">${esc(readingText(model, t))}</span></div>
  </div>
  <div class="glsc-list">${WARNS(model, t, { notes })}</div>
</section>`;
}

/* ── the Creaturedex GM plate ─────────────────────────────────────── */

const CELL = (label, j, num, { aim = false } = {}) => (j ? `<div class="glsc-c${aim ? " is-aim" : ""}" data-tone="${j.tone}"><small title="${esc(label)}">${aim ? tellIcon("aimAt") : ""}${esc(label)}</small><b>${num}</b>${RUNG(j)}</div>` : "");

/** The plate's cells, up to `cap`. */
export function dexCells(model, t, cap = 12) {
  const aim = model.tells?.aimAt?.key;
  const v = (j) => esc(valueText(j));
  const cells = [
    CELL(t("GLSC.stat.ac"), model.ac, v(model.ac ?? { kind: "ac", value: 0 }), { aim: aim === "ac" }),
    CELL(t("GLSC.stat.hp"), model.hp, model.hp ? v(model.hp) : ""),
    ...SAVES.map((s) => CELL(t(`GLSC.stat.${s}`), model.saves?.[s], model.saves?.[s] ? v(model.saves[s]) : "", { aim: aim === s })),
    CELL(t("GLSC.stat.perception"), model.perception, model.perception ? v(model.perception) : ""),
  ];
  const s = model.best?.strike;
  if (s) {
    cells.push(CELL(`${s.name} · ${t("GLSC.stat.attack")}`, s.attack, v(s.attack)));
    if (s.damage) cells.push(CELL(`${s.name} · ${t("GLSC.stat.damage")}`, s.damage, `${esc(markText(s.damage.value))}${s.formula ? ` <small>${esc(s.formula)}</small>` : ""}`));
  }
  const a = model.best?.ability;
  if (a) cells.push(CELL(t(`GLSC.stat.${a.key}`), a.j, v(a.j)));
  const k = model.best?.skill;
  if (k) cells.push(CELL(k.label, k.j, v(k.j)));
  for (const w of model.weaknesses ?? []) cells.push(CELL(t("GLSC.dex.weak", { type: w.label ?? w.type }), w.j, v(w.j)));
  for (const r of model.resistances ?? []) cells.push(CELL(t("GLSC.dex.resist", { type: r.label ?? r.type }), r.j, v(r.j)));
  return cells.filter(Boolean).slice(0, cap);
}

/** The Recall line: bands, never numbers, so the GM can read it aloud. */
export function recallLine(model, t) {
  const f = model.saves?.fortitude?.band, w = model.saves?.will?.band, r = model.saves?.reflex?.band;
  const parts = [];
  if (f >= 3 && w <= 1) parts.push(t("GLSC.say.shape.bodyOverMind"));
  else if (w >= 3 && f <= 1) parts.push(t("GLSC.say.shape.mindOverBody"));
  else if (r >= 3 && f <= 1) parts.push(t("GLSC.say.shape.quick"));
  const aim = model.tells?.aimAt;
  if (aim) parts.push(t("GLSC.say.aim", { stat: t(`GLSC.stat.${aim.key}`) }));
  const open = model.tells?.opening;
  if (open && open.j.band >= 2) parts.push(t("GLSC.say.opening", { type: open.name }));
  const lead = model.tells?.leadsWith;
  if (lead?.key === "strike" && lead.j) parts.push(t(`GLSC.say.leads.${lead.j.word}`, { name: lead.name }));
  return parts.join(" ");
}

export function DEX(model, t, { open = false, notes = true } = {}) {
  if (!model) return "";
  const r = roleText(model, t);
  const n = model.warnings?.length ?? 0;
  const say = recallLine(model, t);
  return `<section class="glsc glsc-plate${open ? " is-open" : ""}" data-glsc-plate>
  <header><span class="glsc-ey">${esc(t("GLSC.dex.title"))}</span><span class="glsc-gm">${esc(t("GLSC.dex.gmOnly"))}</span><span class="glsc-rolebig">${esc(r.role)}</span>${r.leans || r.boss ? `<span class="glsc-lean">${esc([r.boss, r.leans].filter(Boolean).join(" · "))}</span>` : ""}<span class="glsc-sp"></span><button type="button" class="glsc-flag${n ? "" : " is-clean"}" data-glsc-act="warns" aria-expanded="${open}">${esc(flagText(model, t))}</button><span class="glsc-rd">${esc(readingText(model, t))}</span></header>
  ${tacticalRead(model.tells, t)}
  <div class="glsc-cells">${dexCells(model, t).join("")}</div>
  ${say ? `<p class="glsc-recall"><b>${esc(t("GLSC.say.lead"))}</b> ${esc(say)}</p>` : ""}
  <div class="glsc-list">${WARNS(model, t, { notes })}</div>
</section>`;
}

/* ── the PF2e HUD ─────────────────────────────────────────────────── */

/**
 * The bands the rail draws, in the fixture's shape: plain data the pure
 * rail view turns into rungs. No numbers it does not already show.
 */
export function railScale(model, t) {
  if (!model) return null;
  const pick = (j) => (j ? { n: j.n, tone: j.tone, ...(j.off ? { off: j.off } : {}), word: j.word } : null);
  // Keyed as the rail keys its rows (`strikeRows`): the Strike's index in
  // `actor.system.actions`, never the item id. A Strike with no action has no row.
  const strikes = Object.fromEntries((model.strikes ?? []).filter((s) => s.index != null)
    .map((s) => [String(s.index), { attack: pick(s.attack), damage: pick(s.damage) }]));
  const iwr = [
    ...(model.weaknesses ?? []).map((w) => ({ k: "weak", type: w.type, ...pick(w.j) })),
    ...(model.resistances ?? []).map((r) => ({ k: "resist", type: r.type, ...pick(r.j) })),
  ];
  return {
    ac: pick(model.ac), hp: pick(model.hp), perception: pick(model.perception),
    saves: Object.fromEntries(SAVES.map((s) => [s, pick(model.saves?.[s])])),
    strikes, iwr, role: roleText(model, t).role, warnings: model.warnings?.length ?? 0,
  };
}

/** The target peek's model (drawn by the rail's PEEK). Text is markup the caller does not escape. */
export function scalePeek(model, { t }) {
  if (!model) return null;
  const r = roleText(model, t);
  const aim = model.tells?.aimAt?.key;
  const cell = (key, j) => (j ? `<div class="glsc-pc${aim === key ? " is-aim" : ""}" data-tone="${j.tone}"><small>${esc(t(`GLSC.stat.${key}`))}${aim === key ? ` <em>${esc(t("GLSC.peek.aim"))}</em>` : ""}</small><b>${esc(valueText(j))}</b>${RUNG(j, { size: "sm" })}</div>` : "");
  const line = (label, j, text) => (j ? `<div class="glsc-pl"><dt>${esc(label)}</dt><dd>${esc(text)}${RUNG(j, { size: "sm" })}</dd></div>` : "");
  const lead = model.tells?.leadsWith, open = model.tells?.opening;
  const text = `<div class="glsc glsc-peek">
  <div class="glsc-pgrid">${cell("ac", model.ac)}${SAVES.map((s) => cell(s, model.saves?.[s])).join("")}</div>
  <dl class="glsc-plines">${line(t("GLSC.stat.hp"), model.hp, model.hp ? `${valueText(model.hp)} ${t(`GLSC.band.${model.hp.word}`)}` : "")}${
    lead?.j ? line(t("GLSC.tell.leadsWith"), lead.j, [lead.name, lead.formula].filter(Boolean).join(" ")) : ""}${
    open?.j ? line(t("GLSC.tell.opening"), open.j, `${open.name} ${valueText(open.j)}`) : ""}</dl>
</div>`;
  const n = model.warnings?.length ?? 0;
  return {
    name: model.name,
    from: [t("GLSC.peek.level", { n: model.level }), t(`GLSC.reading.${model.reading}`), n ? flagText(model, t) : ""].filter(Boolean).join(" · "),
    traits: [{ label: r.role, tone: "role" }, ...(r.boss ? [{ label: r.boss }] : [])],
    lines: [], text, actions: [], tone: "scale",
  };
}
