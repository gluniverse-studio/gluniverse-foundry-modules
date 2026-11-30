/**
 * Roll Cards — what every system's reader shares. Pure: no `game`, no DOM.
 *
 * Who may be shown at all (`visibilityOf`), which picture a card leads with (`artFor`), and the
 * plain dice roll every system posts (`readPlainRoll`). Moved here from the PF2e reader when it was
 * rebuilt on Chat Cards' `readCard` (`pf2e/read-card.mjs`): Daggerheart's reader and the framing
 * windows read them too, and they say nothing of a Degree.
 */

import { decodeEntities, plainText, shorten } from "./text/read-text.js";

/** A formula longer than this is cut: it sits on one line under the total. */
const MAX_FORMULA = 22;
/** Individual dice shown under a plain roll before the rest are summarised away. */
const MAX_DICE_SHOWN = 8;

const DEFAULT_TOKEN_ICON = /(^|\/)(icons\/svg\/mystery-man\.svg|systems\/pf2e\/icons\/default-icons\/)/;

/**
 * "public", "ownBlind" (a player's own blind roll), or null for anything the stream must not show.
 * The stream login holds GM rights, so what Foundry would hide from a player is decided here, before
 * any reader looks at the content: a whisper is never a card, and neither is a GM's blind roll.
 */
export function visibilityOf(raw, derived) {
  const whispered = (raw.whisper?.length ?? 0) > 0;
  if (raw.blind) return derived.authorIsGM ? null : "ownBlind";
  if (whispered) return null;
  return "public";
}

/** The art a card shows: creatures lead with their token, characters with their portrait. Default icons never count. */
export function artFor(actorImg, tokenImg, preferToken) {
  const portrait = usable(actorImg);
  const token = usable(tokenImg);
  return preferToken ? token ?? portrait : portrait ?? token;
}

export function usable(src) {
  return src && !DEFAULT_TOKEN_ICON.test(src) ? src : null;
}

/**
 * A plain dice roll.
 *
 * It says the three things such a roll has to say and nothing else: what was rolled (the formula), what
 * each die came up (the faces), and the total. There is no degree of success because the system
 * resolved none: the card is deliberately silent about outcome rather than inventing one.
 *
 * The natural d20 is shown only when the roll has exactly one d20 rolling exactly once, i.e. the
 * classic `1d20+N`. A `10d20` has no "natural" and a die drawn with one of its ten results on it would
 * be a lie about the roll.
 */
export function readPlainRoll(raw, derived) {
  const roll = derived.rolls[0] ?? {};
  const natural = singleD20Of(roll);
  const heading = headingText(raw.flavor) || plainText(raw.flavor) || null;
  return {
    action: { label: heading, labelKey: heading ? null : "PlainRoll", sub: diceFaces(roll), map: 0 },
    roll: {
      natural,
      total: Number.isFinite(roll.total) ? roll.total : null,
      dc: null,
      dcVisible: false,
      degree: null,
      // Only a plain roll carries this; the card draws the formula from this field's presence alone.
      formula: shorten(roll.formula, MAX_FORMULA)
    },
    fx: fxOf(null, natural)
  };
}

/** The d20 a plain `1d20+N` came up, or null when the roll is not that shape. */
export function singleD20Of(roll) {
  const d20s = (roll?.dice ?? []).filter((d) => d.faces === 20 && Array.isArray(d.results));
  if (d20s.length !== 1 || d20s[0].results.length !== 1) return null;
  const result = d20s[0].results[0];
  return Number.isFinite(result) ? result : null;
}

/** "4 · 6 · 3" — what each die actually came up, under the total. */
export function diceFaces(roll) {
  const faces = [];
  for (const die of roll?.dice ?? []) {
    for (const result of die?.results ?? []) {
      if (!Number.isFinite(result)) continue;
      if (faces.length >= MAX_DICE_SHOWN) return `${faces.join(" · ")} …`;
      faces.push(String(result));
    }
  }
  return faces.length ? faces.join(" · ") : null;
}

/** Cracks: gold on a critical success, red on a critical failure. With no Degree, a natural 20 or 1 decides. */
export function fxOf(degree, natural) {
  if (degree === 3) return "gold";
  if (degree === 0) return "red";
  if (degree === null && natural === 20) return "gold";
  if (degree === null && natural === 1) return "red";
  return null;
}

/** Text of the first heading in a flavor or content HTML ("Reflex Saving Throw", "Melee Strike: Club"). */
export function headingText(html) {
  if (typeof html !== "string") return null;
  const match = html.match(/<h[34][^>]*>([\s\S]*?)<\/h[34]>/i);
  if (!match) return null;
  const inner = match[1].replace(/<span[^>]*(?:pf2-icon|action-glyph)[^>]*>[\s\S]*?<\/span>/gi, " ");
  const text = decodeEntities(inner.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").trim();
  return text || null;
}

/** The first `<strong>` of a flavour, as text, or null. */
export function strongText(html) {
  const inner = typeof html === "string" ? html.match(/<strong[^>]*>([\s\S]*?)<\/strong>/i)?.[1] : null;
  const text = inner ? decodeEntities(inner.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim() : "";
  return text || null;
}
