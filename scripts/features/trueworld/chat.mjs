/**
 * Trueworld PF2e v2.0 — Ink-and-Signal chat cards & GM action bindings.
 */

import { SUITE_ID, warn } from "../../core/const.mjs";
import { FLAGS } from "./constants.mjs";
import { cardHTML } from "./view.mjs";
import { seesTruth, truthGMIds } from "../../core/gm-authority.mjs";

const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
/**
 * GM-only whisper recipients: every GM but the stream login (whose screen the
 * players watch), plus the poster when they see the truth.
 */
export function gmIds() {
  const ids = new Set(truthGMIds());
  if (seesTruth(game.user) && game.user?.id) ids.add(game.user.id);
  return [...ids];
}

export async function postCard(kind, model, { whisper = null, speaker = null } = {}) {
  const data = {
    content: cardHTML(kind, model, { t }),
    speaker: speaker ?? { alias: t("GLTW.card.speaker") },
    flags: { [SUITE_ID]: { [FLAGS.card]: { kind, model } } },
  };
  if (whisper) {
    // An empty whisper list posts to everyone: a GM-only card with nobody to
    // read it (only the stream login online) is not posted at all.
    if (!whisper.length) return null;
    data.whisper = whisper;
  }
  return ChatMessage.implementation.create(data);
}

export const postTraumaCard = (model) => postCard("trauma", model);
export const postRestCard = (model) => postCard("rest", model);
export const postPartBrokenCard = (model) => postCard("partBroken", model);
export const postTelegraphCard = (model) => postCard("telegraph", model);
export const postTelegraphResolveCard = (model) => postCard("telegraphResolve", model);
export const postTelegraphCancelCard = (model) => postCard("telegraphCancel", model);
export const postMoraleCard = (model) => postCard("morale", model, { whisper: gmIds() });
export const postXpCard = (model) => postCard("xp", model);
export const postSignalOpeningCard = (model) => postCard("signalOpening", model);
export const postUndoNoticeCard = (model) => postCard("undo", model, { whisper: gmIds() });
export const postSoloCapCard = (model) => postCard("soloCap", model, { whisper: gmIds() });

export function onRenderChatMessage(_message, html) {
  const root = html instanceof HTMLElement ? html : html?.[0];
  const card = root?.querySelector?.(".gltw-card");
  if (!card) return;

  for (const button of card.querySelectorAll("button[data-tw-action]")) {
    if (!seesTruth(game.user)) {
      button.remove();
      continue;
    }
    if (button.dataset.twBound) continue;
    button.dataset.twBound = "1";
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      button.disabled = true;
      const action = button.dataset.twAction;
      try {
        if (action === "undoSnapshot" && button.dataset.eventId) {
          const { undoEvent } = await import("./damage.mjs");
          await undoEvent(button.dataset.eventId);
        } else if (action === "cancelSignature" && button.dataset.bossUuid) {
          const boss = await globalThis.fromUuid?.(button.dataset.bossUuid);
          if (boss) {
            const { cancelSignature } = await import("./combat.mjs");
            await cancelSignature(boss, "GM Cancelled");
          }
        }
      } catch (error) {
        warn(`trueworld | chat button ${action} failed`, error);
      } finally {
        button.disabled = false;
      }
    });
  }
}
