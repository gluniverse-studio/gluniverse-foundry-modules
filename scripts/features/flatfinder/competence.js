/**
 * Competence-check result badges — the world side.
 *
 * Flatfinder resolves many skill checks against the "Competence Check thresholds"
 * table instead of a fixed DC. Because the Proficiency-without-Level variant already
 * strips character level from skill modifiers, a PF2e skill-check roll total maps
 * directly onto the Flatfinder competence band. This module reads the total, the
 * natural d20 and whether it was a Lore check off the message; the band itself is
 * competence-model.mjs (over rules.mjs `competence()`) and the markup is view.mjs
 * `competenceHTML()`.
 *
 * This is the badge on PF2e's own card. While Chat Cards draws the log it stands
 * down: the band is then a section of the Chat Card, read from the same model by
 * chat-cards/read.mjs, which decides who sees it.
 *
 * Rules implemented (rules.mjs):
 *  - Bands per the Competence Check thresholds table.
 *  - A natural 20 shifts the band up one step; a natural 1 shifts it down one step.
 *  - Lore skills automatically gain a one-step band increase (equivalent to +5).
 *    Flatfinder v2.2's text does not state this one; it is kept from the
 *    standalone module until the owner rules on it.
 */

import { FRESH_CARD_MS } from "./constants.js";
import { asElement, getSetting } from "./settings.js";
import { competenceOf, isLoreCheck, naturalD20 } from "./competence-model.mjs";
import { competenceHTML } from "./view.mjs";
import { CSS as CHAT_CARDS_CSS } from "../chat-cards/constants.mjs";

const CHAT_CARDS_ON = CHAT_CARDS_CSS.bodyOn;

export { isLoreCheck, naturalD20 };

const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

/**
 * Compute the competence band for a chat message, or null when the message is not
 * an applicable skill/perception check.
 */
export function computeCompetence(message, mode = getSetting("competenceBadge")) {
  const roll = message?.rolls?.[0];
  if (!roll) return null;
  return competenceOf({ context: message?.flags?.pf2e?.context, total: roll.total, natural: naturalD20(roll) }, mode);
}

/**
 * Whether Chat Cards is drawing this client's log. It marks the body only once
 * it is (after ready, and never beside Dorako UI), and from then on every card
 * is its own: the band is a section of that card (chat-cards/read.mjs decides
 * who sees it), and a badge here would say it twice.
 */
export function chatCardsDraws() {
  return globalThis.document?.body?.classList?.contains(CHAT_CARDS_ON) === true;
}

/**
 * Whether the current user may see a result derived from this message.
 *
 * `visible` controls access to the message itself (for whispers), while
 * `isContentVisible` controls access to its roll content.  Blind rolls are the
 * important distinction: Foundry renders a message shell to the rolling player,
 * but sets `isContentVisible` false so the result remains GM-only.
 */
export function isCompetenceResultVisible(message) {
  return message?.visible !== false && message?.isContentVisible !== false;
}

/** Render (or refresh) the competence badge on a chat card. */
export function renderCompetenceBadge(message, html) {
  const root = asElement(html);
  if (!root?.querySelector) return;

  // Remove first so a visibility-changing re-render cannot retain a stale result.
  root.querySelector(".flatfinder-competence")?.remove();
  // with Chat Cards drawing the log the band is a section of its card, never this badge
  if (chatCardsDraws()) return;
  if (!isCompetenceResultVisible(message)) return;

  const result = computeCompetence(message);
  if (!result) return;

  // Only a card that just arrived climbs its ladder: the log drawing fifty old
  // cards on load, or a card re-rendered later, should sit still.
  const age = Date.now() - (Number(message.timestamp) || 0);
  const holder = document.createElement("div");
  holder.innerHTML = competenceHTML(result, { t, fresh: age >= 0 && age < FRESH_CARD_MS });
  const badge = holder.firstElementChild;
  if (!badge) return;

  const content = root.querySelector(".message-content") ?? root;
  const diceRoll = content.querySelector(".dice-roll");
  if (diceRoll) diceRoll.insertAdjacentElement("afterend", badge);
  else content.appendChild(badge);
}
