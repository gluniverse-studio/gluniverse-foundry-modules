/**
 * Trauma — posting its chat cards. The cards are public: a Trauma is
 * something the whole table sees happen, and they carry no button, so the
 * stream login draws the same card as everyone else.
 */

import { SUITE_ID } from "../../core/const.mjs";
import { restCardHTML, traumaCardHTML } from "./view.mjs";

const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

/** The flag a card carries, so a reader can tell the card's kind without parsing it. */
export const CARD_FLAG = "trauma.card";

async function post(kind, content) {
  return ChatMessage.implementation.create({
    content,
    speaker: { alias: t("GLTR.card.speaker") },
    flags: { [SUITE_ID]: { [CARD_FLAG]: kind } },
  });
}

export const postTraumaCard = (model) => post(model.cleared ? "cleared" : "trauma", traumaCardHTML(model, t));
export const postRestCard = (model) => post("rest", restCardHTML(model, t));
