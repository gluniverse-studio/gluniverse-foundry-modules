/**
 * Roll Cards — the card view model: what one card on the stream says, already decided.
 *
 * Pure: no `game`, no DOM, no Foundry. Every reader hands the card one of these (PF2e's through
 * Chat Cards' `readCard`, `../pf2e/read-card.mjs`; Daggerheart's and the typed-text reader's
 * through `fromLegacy` below), and the card (`view.mjs`, `roll-card.js`) draws it and nothing else.
 * A field the stream login may not see is not in the model, so nothing downstream can draw it.
 *
 * Words are parts: `{ t }` is text as it stands (a name, a heading PF2e wrote), `{ k, d }` a label
 * key under `GLUNIVERSE_STREAM.rollCard.*` the card localises (`d` fills its `{n}`-style holes; a hole may itself be a part).
 * A reader is pure and cannot localise; a raw system identifier is not a phrase to put on a stream.
 *
 * @typedef {{t: string}|{k: string, d?: Record<string, string|number>}} Part
 *
 * @typedef {object} RollCardView
 * @property {string} key          the card's message id
 * @property {"check"|"damage"|"cast"|"action"|"roll"|"text"} kind
 * @property {"crit"|"success"|"failure"|"fumble"|"heal"|"blind"|"hope"|"fear"|"none"} tone
 *           the Plate's colour and the card's top rule
 * @property {"gold"|"red"|"pop"|null} fx  the crack (gold, red) or the damage pop
 * @property {boolean} pending     the dice have not landed: no total, no word, no die face anywhere
 * @property {{name: string|null, nameKey: string|null, player: string|null, npc: boolean,
 *   badgeKey: string|null, img: string|null, imgKind: "token"|"portrait",
 *   focus: {x: number, y: number, w: number}|null, narrator: boolean}} who
 * @property {{id: string, labelKey: string}[]} chips   beside the player's name (Blind, Reroll, +1 Fear)
 * @property {{name: Part|null, meta: Part[], glyph: 1|2|3|"reaction"|"free"|null}} head
 *           what was done: "+1 Striking Longsword", then "STRIKE · MAP −5 · VS OGRE"
 * @property {Plate|null} plate     the hero: a check's total and Degree, a cast's DC
 * @property {Why[]} [why]         what decided the Degree: a Decisive Modifier a line, where the
 *           stream login may see the margin (Chat Cards' reader decides; GLOSSARY.md)
 * @property {Damage|null} damage   the damage line (folded under its attack, or the hero alone)
 * @property {Row[]} rows           Target Rows, at most ROW_CAP
 * @property {number} more          rows past the cap
 * @property {{body: string, style: string, runs?: object[]}|null} text   a typed line
 *
 * @typedef {object} Plate
 * @property {number|string|null} n     the big number ("?" for a sealed roll)
 * @property {Part|null} lead           a word before the number ("DC" on a cast)
 * @property {Part|null} word           the Degree in words, or what the number is
 * @property {Die|null} die             the die that made it
 * @property {{label: Part, value: number|string}|null} tag  a detail at the far end ("MAP −5", "Rank 3")
 * @property {{label: Part, value: number}|null} dc   what it was measured against, where shown
 * @property {string|null} formula      a plain roll's formula
 * @property {string|null} faces        a plain roll's faces ("4 · 6 · 3")
 *
 * @typedef {{kind: "d20", natural: number|null}|{kind: "duality", hope: number|null, fear: number|null,
 *   hopeDie: string, fearDie: string, out: "hope"|"fear"|"crit"|"none"}} Die
 *
 * @typedef {{name: Part, value: number, up: boolean, whose: Part|null, from: Part, to: Part}} Why
 *           "⇈ Off-guard −2 · Goblin's AC · raised Miss to Hit"
 *
 * @typedef {object} Damage
 * @property {number|string|null} total
 * @property {"dealt"|"crit"|"heal"} tone
 * @property {Part} word                 "Damage", "Healing", "Critical"
 * @property {{type: string, icon: string|null, material: string|null, amount: number|null, persistent: boolean, label?: string}[]} chips
 *
 * @typedef {object} Row
 * @property {string} key
 * @property {string|null} name
 * @property {string|null} nameKey      "Unknown" for a creature whose name the table cannot see
 * @property {"friendly"|"hostile"|"neutral"|"boss"|"secret"} kind
 * @property {"waiting"|"rolled"|"ready"|"nosave"} state
 * @property {{key: string, tone: string}|null} degree   the save's Degree, where shown
 * @property {number|null} total        the save's total
 * @property {number|null} amount       what it takes from the damage
 * @property {number|null} mult         the basic save's multiplier (0, 0.5, 1, 2)
 */

/** Target Rows drawn on one card; the rest are counted on a "+N more" line. */
export const ROW_CAP = 4;

/** The Degree's word keys, PF2e's outcome key first. Attack rolls read in PF2e's own words. */
export const DEGREE_WORDS = Object.freeze({
  criticalSuccess: "CritSuccess",
  success: "Success",
  failure: "Failure",
  criticalFailure: "CritFailure"
});
export const ATTACK_WORDS = Object.freeze({
  criticalSuccess: "CritHit",
  success: "Hit",
  failure: "Miss",
  criticalFailure: "CritMiss"
});

/** A Degree's tone: gold for a critical success, green for a success, steel, red. */
export const DEGREE_TONES = Object.freeze({
  criticalSuccess: "crit",
  success: "success",
  failure: "failure",
  criticalFailure: "fumble"
});

/** PF2e's degree index (0–3) to its outcome key. */
export const DEGREE_KEYS = Object.freeze(["criticalFailure", "failure", "success", "criticalSuccess"]);

export const text = (t) => (t == null || t === "" ? null : { t: String(t) });
export const label = (k, d) => (d ? { k, d } : { k });

/** Rows past the cap are counted, not drawn: a ten-goblin Fireball stays inside the corner. */
export function capRows(rows) {
  const list = Array.isArray(rows) ? rows : [];
  return { rows: list.slice(0, ROW_CAP), more: Math.max(0, list.length - ROW_CAP) };
}

/** A model with nothing of the roll's result in it: what a card says while its dice still tumble. */
export function sealPending(view) {
  if (!view) return view;
  const out = { ...view, pending: true, fx: null };
  if (out.tone !== "blind" && out.tone !== "none") out.tone = "none";
  if (out.plate) {
    const die = out.plate.die;
    out.plate = {
      ...out.plate,
      n: out.plate.formula || out.kind === "cast" ? out.plate.n : null,
      word: out.kind === "cast" ? out.plate.word : null,
      faces: null,
      die: die ? (die.kind === "duality" ? { ...die, hope: null, fear: null, out: "none" } : { kind: "d20", natural: null }) : null
    };
    if (out.kind !== "cast") out.plate.n = null;
  }
  if (out.damage) out.damage = { ...out.damage, total: null, tone: out.damage.tone === "heal" ? "heal" : "dealt", chips: out.damage.chips.map((c) => ({ ...c, amount: null })) };
  out.rows = (out.rows ?? []).map((r) => ({ ...r, degree: null, total: null, amount: null, mult: null, state: r.state === "rolled" ? "waiting" : r.state }));
  // what decided the Degree says the Degree
  out.why = [];
  return out;
}

/* ── the older model, as Daggerheart's reader and the typed-text reader still build it ───────── */

const LEGACY_TONES = Object.freeze({
  "crit-success": "crit",
  success: "success",
  failure: "failure",
  "crit-failure": "fumble",
  hope: "hope",
  fear: "fear",
  hit: "success",
  miss: "failure"
});

/**
 * The older RollCardModel (`daggerheart/read-message.js`, `text/read-text.js`) as a view. It keeps
 * every decision those readers made: a field they dropped stays dropped.
 */
export function fromLegacy(model) {
  if (!model) return null;
  const actor = model.actor ?? {};
  const blind = model.visibility === "ownBlind";
  const roll = model.roll ?? null;
  const degreeKey = Number.isInteger(roll?.degree) ? DEGREE_KEYS[roll.degree] : null;
  let tone = blind ? "blind" : LEGACY_TONES[model.tone] ?? (degreeKey ? DEGREE_TONES[degreeKey] : "none");
  if (model.kind === "text") tone = "none";
  const chips = [];
  if (blind) chips.push({ id: "blind", labelKey: "Blind" });
  for (const c of model.chips ?? []) chips.push({ id: c.id, labelKey: c.labelKey });

  const action = model.action ?? {};
  const name = action.label ? text(action.label) : action.labelKey ? label(action.labelKey) : null;
  const meta = [];
  if (action.sub) meta.push(text(action.sub));

  let plate = null;
  if (roll) {
    const word = roll.outcomeKey ? label(roll.outcomeKey) : degreeKey ? label(DEGREE_WORDS[degreeKey]) : null;
    const die = model.duality ? { kind: "duality", ...model.duality } : Number.isFinite(roll.natural) || blind ? { kind: "d20", natural: Number.isFinite(roll.natural) ? roll.natural : null } : null;
    plate = {
      n: blind ? "?" : roll.total ?? null,
      lead: null,
      word: blind ? label("Blind") : word,
      die,
      tag: action.map ? { label: label("MapTag"), value: action.map } : null,
      dc: roll.dcVisible && Number.isFinite(roll.dc) ? { label: label(roll.dcKey ?? "DC"), value: roll.dc } : null,
      formula: roll.formula ?? null,
      faces: model.kind === "roll" ? action.sub ?? null : null
    };
    if (model.kind === "roll") meta.length = 0;
  }

  let damage = null;
  if (model.damage) {
    const d = model.damage;
    damage = {
      total: blind ? "?" : d.total ?? null,
      tone: d.labelKey === "Healing" ? "heal" : d.crit ? "crit" : "dealt",
      word: label(d.crit ? d.critKey ?? "Critical" : d.labelKey ?? "Damage"),
      chips: (d.parts ?? []).map((p) => ({ type: p.type ?? "untyped", icon: p.icon ?? null, material: null, amount: p.amount ?? null, persistent: !!p.persistent, label: p.label ?? null }))
    };
  }

  // An action posted from a sheet: its name is the hero, its price under it.
  if (model.kind === "action" && Array.isArray(action.price) && action.price.length) {
    for (const part of action.price) meta.push(label("Price", { verb: label(part.verbKey), n: part.n, unit: label(part.unitKey) }));
  }

  return {
    key: String(model.id ?? ""),
    kind: model.kind === "duality" || model.kind === "adversary" ? "check" : model.kind ?? "check",
    tone,
    fx: blind ? null : model.fx ?? null,
    pending: false,
    who: {
      name: actor.name ?? null,
      nameKey: actor.nameKey ?? null,
      player: model.player?.name ?? null,
      npc: !!actor.isNpc,
      badgeKey: actor.isNpc ? model.badgeKey ?? "NPC" : null,
      img: actor.img ?? null,
      imgKind: actor.imgKind === "token" ? "token" : "portrait",
      focus: actor.focus ?? null,
      narrator: model.text?.style === "narration"
    },
    chips,
    head: { name, meta: meta.filter(Boolean), glyph: null },
    plate,
    damage,
    rows: model.target?.name ? [{ key: "target", name: model.target.name, nameKey: null, kind: actor.isNpc ? "friendly" : "hostile", state: "ready", degree: null, total: null, amount: null, mult: null }] : [],
    more: 0,
    text: model.text ? { ...model.text } : null
  };
}

/**
 * The attack or cast card with its damage folded in (docs/adr/0023): the damage message's total and
 * chips under the Plate, and its Target Rows, which carry what each creature took, in place of the
 * card's own. Pure, so the feed and the gallery fold the same way.
 */
export function foldDamage(view, damageView) {
  if (!view || !damageView?.damage) return view;
  const rows = damageView.rows?.length ? damageView.rows : view.rows;
  const more = damageView.rows?.length ? damageView.more : view.more;
  return { ...view, damage: damageView.damage, rows, more, pending: view.pending || damageView.pending };
}
