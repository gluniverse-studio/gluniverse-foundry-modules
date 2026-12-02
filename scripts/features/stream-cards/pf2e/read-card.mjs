/**
 * PF2e chat message -> Roll Card view (`../cards/view-model.mjs`).
 *
 * Pure: no `game`, no DOM. A Roll Card says what the stream login's Chat Card says, never more
 * (docs/adr/0023-roll-cards-read-chat-cards.md): the Degree, the DC, the die, the damage and every
 * Target Row come from Chat Cards' `readCard`, read with the env the stream login would get
 * (`env.js`, `viewerOf()` on that client is "the audience": no truth). This file decides only what
 * is the stream's own:
 *
 *   - which messages are a card at all: never a whisper, never a GM's blind roll (`visibilityOf`),
 *     and only the kinds the GM's Chat Filter lets through (`stream/chat-filter.mjs`);
 *   - which details the filter strips (the Degree, the DC, the target, the player's name);
 *   - who the card is about and which picture it leads with (the snapshot's actor and token, the
 *     GM's framing for that picture, the world's default GM roll art);
 *   - how the Chat Card's model is said on a strip: the head line, the Plate, the damage line, the
 *     Target Rows (capped), the crack.
 *
 * A typed line is the shared text reader's (`../text/read-text.js`), and a plain `/r` the shared
 * plain-roll reader's (`../read-shared.mjs`): neither has a Degree to agree with the log about.
 */

import { isFocus } from "../framing/focus-math.js";
import { DEFAULT_CHAT_FILTER, PF2E_CHECK_ROWS, allows, authorColumn, sanitizeChatFilter, showsDetail } from "../../stream/chat-filter.mjs";
import { isPublicText, isTypedText, readText, speakerNameHidden, textRowOf } from "../text/read-text.js";
import { artFor, fxOf, headingText, readPlainRoll, strongText, usable, visibilityOf } from "../read-shared.mjs";
import { headingOf, readCard } from "../../chat-cards/read.mjs";
import { ATTACK_WORDS, DEGREE_TONES, DEGREE_WORDS, capRows, fromLegacy, label, sealPending, text } from "../cards/view-model.mjs";

/**
 * The check types the stream draws, each with the label key its head falls back to when the check
 * carries no heading (an inline `@Check[flat|dc:11]`, a macro-rolled check). A raw system
 * identifier ("flat-check") is not a phrase to put on a stream.
 */
export const CHECK_TYPE_KEYS = Object.freeze({
  "attack-roll": "Strike",
  "spell-attack-roll": "SpellAttack",
  "skill-check": "SkillCheck",
  "saving-throw": "Save",
  "perception-check": "PerceptionCheck",
  "flat-check": "FlatCheck",
  initiative: "Initiative",
  "counteract-check": "CounteractCheck",
  check: "Check"
});

const CHECK_TYPES = new Set(Object.keys(CHECK_TYPE_KEYS));
const ATTACKS = new Set(["attack-roll", "spell-attack-roll"]);
const DEGREE_INDEX = Object.freeze({ criticalFailure: 0, failure: 1, success: 2, criticalSuccess: 3 });

/**
 * @param {{raw: object, derived: object}} snapshot   `snapshot.js`; `raw` is the stored message
 * @param {object} [env]   Chat Cards' env for the stream login (`env.js`); missing facts read as unknown
 * @param {{pending?: boolean}} [opts]   pending: the dice have not landed, so the card says nothing of them
 * @returns {import("../cards/view-model.mjs").RollCardView|null}  null when the stream must not show it
 */
export function readStreamCard(snapshot, env = {}, { pending = false } = {}) {
  const raw = snapshot?.raw;
  const derived = snapshot?.derived;
  if (!raw || !derived) return null;

  const visibility = visibilityOf(raw, derived);
  if (!visibility) return null;

  const pf2e = raw.flags?.pf2e ?? {};
  const context = pf2e.context ?? null;
  const kind = kindOf(pf2e, context, derived, raw);
  if (!kind) return null;
  // A player's own blind *roll* still shows that they rolled; a blind or whispered *line* is nothing.
  if (kind === "text" && !isPublicText(raw)) return null;
  const filter = filterOf(derived);
  const author = authorColumn(!!derived.authorIsGM);
  if (!allows(filter, rowOf(kind, context, raw), author)) return null;

  const who = whoOf(derived);
  let view;
  if (kind === "text") {
    const legacy = readText(raw, { actor: legacyActor(who, derived), authorName: derived.authorName ?? null });
    if (!legacy) return null;
    view = fromLegacy({ id: raw._id, kind: "text", visibility, player: who.player ? { name: who.player } : null, ...legacy });
  } else if (kind === "roll") {
    view = fromLegacy({ id: raw._id, kind: "roll", visibility, actor: legacyActor(who, derived), player: who.player ? { name: who.player } : null, ...readPlainRoll(raw, derived) });
    // A blind roll keeps that it was rolled and nothing of how: no faces, no natural, no crack.
    if (visibility === "ownBlind" && view.plate) {
      view.plate = { ...view.plate, faces: null, die: view.plate.die ? { ...view.plate.die, natural: null } : null };
      view.fx = null;
    }
  } else {
    view = buildView(kind, raw, context, derived, env, visibility, who);
  }
  if (!view) return null;
  view = applyDetails(view, filter, author);
  return pending ? sealPending(view) : view;
}

/* ── which messages are a card ─────────────────────────────────────────────── */

function kindOf(pf2e, context, derived, raw) {
  const type = context?.type;
  // PF2e posts Treat Wounds' healing (and its critical failure's damage) with the check's flags copied
  // on, plus `origin.messageId`: the context says skill-check over a DamageRoll, which is no check.
  if (type && CHECK_TYPES.has(type) && pf2e.origin?.messageId && Array.isArray(derived.rolls?.[0]?.instances)) return "damage";
  if (type && CHECK_TYPES.has(type)) return derived.rollCount > 0 ? "check" : null;
  if (type === "damage-roll") return derived.rollCount > 0 ? "damage" : null;
  // A Chat Cards merge (or PF2e Toolbelt's) stores no type: it is a damage roll all the same.
  if (!type && Array.isArray(derived.rolls?.[0]?.instances) && derived.rollCount > 0) return "damage";
  if (type === "spell-cast" || pf2e.casting) return "cast";
  if (!type && pf2e.origin && derived.rollCount === 0 && /^(action|feat)$/.test(pf2e.origin.type ?? "")) return "action";
  // Anything left that carries dice is a plain roll; anything left without is a card only if typed.
  if (derived.rollCount > 0) return "roll";
  return isTypedText(raw) ? "text" : null;
}

/**
 * The GM's chat filter, with the defaults standing in for a snapshot that carries none: an absent
 * filter must read as the shipped defaults rather than as rows of `undefined`, which every gate
 * would read as off.
 */
function filterOf(derived) {
  const stored = derived?.chatFilter;
  return stored && typeof stored === "object" ? sanitizeChatFilter(stored) : DEFAULT_CHAT_FILTER;
}

/** The filter row a card kind answers to. One vocabulary with the cloned-card path's `classifyMessage`. */
export function rowOf(kind, context, raw) {
  switch (kind) {
    case "check": return PF2E_CHECK_ROWS[context?.type] ?? "check";
    case "damage": return "damage";
    case "cast": return "spell";
    case "action": return "action";
    case "roll": return "roll";
    case "text": return textRowOf(raw);
    default: return null;
  }
}

/* ── who the card is about ─────────────────────────────────────────────────── */

function whoOf(derived) {
  const actor = derived.actor ?? {};
  const token = derived.token ?? {};
  const npc = !!derived.authorIsGM && !actor.hasPlayerOwner;
  // The one hidden-name rule, shared with every text card and with Roleplay Chat's bubbles and log.
  const hidden = speakerNameHidden({
    authorIsGM: derived.authorIsGM,
    hasPlayerOwner: actor.hasPlayerOwner,
    nameVisibility: derived.nameVisibilitySetting,
    playersCanSeeName: token.playersCanSeeName
  });
  const tokenImg = usable(token.textureSrc);
  const own = artFor(actor.img, token.textureSrc, npc);
  // A GM roll with nothing of its own to show falls back to the world's default roll art.
  const fallback = own ? null : defaultArtOf(derived.authorIsGM ? derived.defaultArt : null);
  const img = own ?? fallback?.src ?? null;
  return {
    name: hidden ? null : token.name ?? actor.name ?? "",
    nameKey: hidden ? "Unknown" : null,
    player: derived.authorIsGM ? null : derived.authorName ?? null,
    npc,
    badgeKey: npc ? "NPC" : null,
    img,
    imgKind: (img ? img === tokenImg : npc) ? "token" : "portrait",
    focus: fallback ? fallback.focus : focusFor(actor.focusOverrides, img),
    narrator: false
  };
}

/** The `actor` shape the shared text and plain-roll readers take. */
function legacyActor(who) {
  return { name: who.name, nameKey: who.nameKey, isNpc: who.npc, img: who.img, imgKind: who.imgKind, focus: who.focus };
}

/** The world's picture for GM rolls with no art, with the framing the GM set for it. */
function defaultArtOf(defaultArt) {
  const src = typeof defaultArt?.src === "string" ? defaultArt.src.trim() : "";
  if (!src) return null;
  const focus = defaultArt.focus;
  return { src, focus: isFocus(focus) ? { x: focus.x, y: focus.y, w: focus.w } : null };
}

/** A GM's framing for this exact image, if one was set. */
function focusFor(overrides, img) {
  if (!img || !Array.isArray(overrides)) return null;
  const match = overrides.find((o) => o?.src === img && isFocus(o));
  return match ? { x: match.x, y: match.y, w: match.w } : null;
}

/* ── the Chat Card's model, said on a strip ────────────────────────────────── */

function buildView(kind, raw, context, derived, env, visibility, who) {
  const base = {
    key: String(raw._id ?? ""),
    kind,
    tone: "none",
    fx: null,
    pending: false,
    who,
    chips: visibility === "ownBlind" ? [{ id: "blind", labelKey: "Blind" }] : [],
    head: { name: null, meta: [], glyph: null },
    plate: null,
    damage: null,
    rows: [],
    more: 0,
    text: null
  };
  if (kind === "action") return actionView(base, derived);
  // A player's own blind roll: Chat Cards seals it for the stream login, as Foundry hides it from its
  // own author. The card says that they rolled and what, never how it went.
  if (visibility === "ownBlind") return blindView(base, kind, raw, context, derived);

  const card = readCard(raw, env);
  if (!card || card.privacy?.sealed) return null;
  if (kind === "check") return checkView(base, card, context);
  if (kind === "damage") return damageView(base, card, raw, derived);
  if (kind === "cast") return castView(base, card, derived);
  return null;
}

const meta = (...parts) => parts.filter(Boolean);
const targetName = (card) => (card.targets?.length === 1 ? card.targets[0].name || null : null);

/**
 * The Plate's tag for the multiple attack penalty: "MAP −5" where the stream login may read the
 * penalty, else which attack it is ("MAP ×2"). It sits at the Plate's far end, where a Strike's
 * hidden AC leaves room, so the weapon's name keeps the head.
 */
function mapTag(card) {
  if (!card.map) return null;
  const mod = (card.fold?.modifiers ?? []).find((m) => m.value < 0 && /multiple attack/i.test(m.label));
  return { label: label("MapTag"), value: mod ? `−${Math.abs(mod.value)}` : `×${card.map + 1}` };
}

/**
 * What was done, for the head: the weapon or the skill, then one line of detail. The creature it was
 * aimed at is not here: it is a Target Row, where there is room for the whole name. A save is the
 * exception: what it answers ("vs Fireball") is its detail.
 */
function checkHead(card, context) {
  const it = card.identity;
  const type = card.type ?? "check";
  const kindKey = CHECK_TYPE_KEYS[type] ?? "Check";
  const h = card.heading ?? headingOf(context?.title) ?? { name: null, aside: null, actions: null };
  if (ATTACKS.has(type)) {
    const name = it?.name || h.aside || h.name || null;
    return { name: text(name) ?? label(kindKey), meta: meta(name ? null : label(kindKey)), glyph: it?.actions ?? null };
  }
  if (type === "saving-throw") {
    const vs = targetName(card);
    return { name: text(h.name) ?? label(kindKey), meta: meta(label(kindKey), it?.name ? label("VersusName", { name: it.name }) : vs ? label("VersusName", { name: vs }) : null), glyph: null };
  }
  const name = it?.name || h.name || null;
  const lead = it?.name && h.name && h.name !== it.name ? text(h.name) : h.aside ? text(h.aside) : name ? label(kindKey) : null;
  return { name: text(name) ?? label(kindKey), meta: meta(lead), glyph: it?.actions ?? h.actions ?? null };
}

/** The Decisive Modifiers as the card says them: the modifier, whose DC it was, the band it moved. */
function whyOf(card) {
  const kind = card.attack ? ATTACK_WORDS : DEGREE_WORDS;
  const isAC = card.dc?.slug === "armor" || card.dc?.slug === "ac";
  return (card.decisive ?? []).map((d) => ({
    name: text(d.label) ?? { t: "" },
    value: d.value,
    up: !!d.up,
    whose: d.side === "dc" ? label("Whose", { name: card.working?.dc?.name || label("TargetWord"), dc: label(isAC ? "AC" : "DC") }) : null,
    from: label(kind[d.from]),
    to: label(kind[d.to])
  }));
}

function checkView(base, card, context) {
  const degree = card.degree?.key ?? null;
  const natural = Number.isInteger(card.roll?.natural) ? card.roll.natural : null;
  const isAC = card.dc?.slug === "armor" || card.dc?.slug === "ac";
  const view = {
    ...base,
    tone: degree ? DEGREE_TONES[degree] : "none",
    fx: fxOf(degree ? DEGREE_INDEX[degree] : null, natural),
    head: checkHead(card, context),
    plate: {
      n: Number.isFinite(card.roll?.total) ? card.roll.total : null,
      lead: null,
      word: degree ? label((card.attack ? ATTACK_WORDS : DEGREE_WORDS)[degree]) : null,
      die: { kind: "d20", natural },
      tag: ATTACKS.has(card.type) ? mapTag(card) : null,
      dc: card.dc?.shown && Number.isFinite(card.dc.value) ? { label: label(isAC ? "AC" : "DC"), value: card.dc.value } : null,
      formula: null,
      faces: null
    }
  };
  // What decided the Degree: Chat Cards' Decisive Modifiers, only where the stream login sees the margin
  view.why = whyOf(card);
  // Every creature it was aimed at is a Target Row (a save's "vs Fireball" is its head's detail).
  if (card.type !== "saving-throw" && card.targets?.length) Object.assign(view, capRows(card.targets.map(rowView)));
  return view;
}

function damageOf(card) {
  const d = card.damage;
  if (!d) return null;
  return {
    total: Number.isFinite(d.total) ? d.total : null,
    tone: d.healing ? "heal" : d.critical ? "crit" : "dealt",
    word: label(d.healing ? "Healing" : d.critical ? "Critical" : "Damage"),
    chips: (d.chips ?? []).map((c) => ({ type: c.type, icon: c.icon ?? null, material: c.material ?? null, amount: Number.isFinite(c.total) ? c.total : null, persistent: !!c.persistent }))
  };
}


function damageView(base, card, raw, derived) {
  const damage = damageOf(card);
  if (!damage) return null;
  const it = card.identity;
  const name = it?.name || derived.item?.name || headingText(raw.flavor) || strongText(raw.flavor) || null;
  const view = {
    ...base,
    tone: damage.tone === "heal" ? "heal" : damage.tone === "crit" ? "crit" : "none",
    fx: damage.tone === "crit" ? "pop" : null,
    head: { name: text(name) ?? label(damage.tone === "heal" ? "Healing" : "Damage"), meta: meta(card.merged ? label("Merged", { n: card.merged.sources.length }) : null), glyph: null },
    damage
  };
  if (card.targets?.length) Object.assign(view, capRows(card.targets.map(rowView)));
  return view;
}

function castView(base, card, derived) {
  const it = card.identity ?? {};
  const item = derived.item ?? {};
  const rank = Number.isFinite(it.rank) ? it.rank : Number.isFinite(item.rank) ? item.rank : null;
  const cantrip = !!item.isCantrip || (it.traits ?? []).includes("cantrip");
  const defense = item.defense ?? {};
  const save = defense.save ?? null;
  // An NPC caster's spell DC is the GM's number, as a check's DC is: shown only under the metagame setting.
  const dcKnown = derived.actor?.hasPlayerOwner === true || derived.metagameDcs === true;
  let plate = null;
  if (save && dcKnown && Number.isFinite(item.spellDC)) {
    plate = { n: item.spellDC, lead: label("DC"), word: label(save.basic ? "BasicSave" : "SaveName", { save: label(save.statistic) }), die: null, dc: null, formula: null, faces: null };
  } else if (!save && defense.passive?.statistic === "ac" && Number.isFinite(item.spellAttack)) {
    plate = { n: item.spellAttack >= 0 ? `+${item.spellAttack}` : String(item.spellAttack), lead: null, word: label("SpellAttack"), die: null, dc: null, formula: null, faces: null };
  }
  const view = {
    ...base,
    head: {
      name: text(it.name || item.name) ?? label("CastsSpell"),
      // A cast with a Plate says its rank at the Plate's far end; one without keeps it in the head.
      meta: meta(rank != null && !plate ? label(cantrip ? "CantripN" : "RankN", { n: rank }) : null, it.name || item.name ? null : label("CastsSpell")),
      glyph: it.actions ?? null
    },
    plate: plate && rank != null ? { ...plate, tag: { label: label(cantrip ? "Cantrip" : "Rank"), value: rank } } : plate
  };
  if (card.targets?.length) Object.assign(view, capRows(card.targets.map(rowView)));
  return view;
}

function actionView(base, derived) {
  const item = derived.item ?? {};
  const cost = item.actionCost ?? null;
  const glyph = cost?.type === "reaction" || cost?.type === "free" ? cost.type : Number.isInteger(cost?.value) && cost.value > 0 && cost.value <= 3 ? cost.value : null;
  return { ...base, head: { name: text(item.name) ?? label("UsesAction"), meta: item.name ? [] : [label("UsesAction")], glyph } };
}

/** A player's own blind roll: what was rolled, and "?" where how it went would be. */
function blindView(base, kind, raw, context, derived) {
  const h = headingOf(context?.title);
  const type = context?.type ?? null;
  const name = derived.item?.name || h?.name || headingText(raw.flavor) || null;
  const view = { ...base, tone: "blind", head: { name: text(name) ?? label(CHECK_TYPE_KEYS[type] ?? "Check"), meta: h?.aside ? [text(h.aside)] : [], glyph: null } };
  if (kind === "check") view.plate = { n: "?", lead: null, word: label("Blind"), die: { kind: "d20", natural: null }, dc: null, formula: null, faces: null };
  if (kind === "damage") view.damage = { total: "?", tone: "dealt", word: label("Damage"), chips: [] };
  return view;
}

/** One Target Row, from the Chat Card's own row for the stream login. */
function rowView(r) {
  const degree = r.save?.degree ?? null;
  const applied = r.applied ?? null;
  return {
    key: String(r.key ?? ""),
    name: r.name || null,
    nameKey: r.name ? null : "Unknown",
    kind: r.kind ?? "neutral",
    state: r.state === "pending" ? "waiting" : r.state === "rolled" ? "rolled" : "ready",
    degree: degree ? { key: degree.key, tone: DEGREE_TONES[degree.key] ?? "success" } : null,
    total: Number.isFinite(r.save?.total) ? r.save.total : null,
    amount: Number.isFinite(applied?.amount) ? applied.amount : Number.isFinite(r.amount) ? r.amount : null,
    mult: Number.isFinite(r.multiplier) ? r.multiplier : null
  };
}

/* ── what the GM's filter strips ───────────────────────────────────────────── */

/**
 * Each detail the GM switched off is removed from the model rather than hidden by the card. Hiding
 * the Degree also re-derives the crack from the die alone, as a roll against no DC does, and takes it
 * off every row too: a gold crack, or a row's ×½, says the Degree in everything but words.
 */
function applyDetails(view, filter, author) {
  const out = { ...view };
  if (!showsDetail(filter, "degree", author)) {
    if (out.plate?.word && out.kind === "check") {
      out.plate = { ...out.plate, word: null };
      out.tone = out.tone === "blind" ? "blind" : "none";
      out.fx = out.tone === "blind" ? null : fxOf(null, out.plate.die?.natural ?? null);
    }
    out.rows = (out.rows ?? []).map((r) => ({ ...r, degree: null, mult: null, amount: r.mult != null && r.mult !== 1 ? null : r.amount }));
  }
  if (out.plate?.dc && !showsDetail(filter, "dc", author)) out.plate = { ...out.plate, dc: null };
  // what moved the Degree names it and how close the DC was: gone with either
  if (!showsDetail(filter, "degree", author) || !showsDetail(filter, "dc", author)) out.why = [];
  if (!showsDetail(filter, "target", author)) {
    out.rows = [];
    out.more = 0;
    out.head = { ...out.head, meta: out.head.meta.filter((p) => p?.k !== "VersusName" || (out.kind === "check" && out.head.meta[0]?.k === "Save")) };
  }
  if (out.who.player && !showsDetail(filter, "playerName", author)) out.who = { ...out.who, player: null };
  return out;
}
