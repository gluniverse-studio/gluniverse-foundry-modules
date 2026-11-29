/**
 * Trueworld PF2e v2.0 — Ink-and-Signal chat cards & GM action bindings.
 */

import { SUITE_ID, warn } from "../../core/const.mjs";
import { FLAGS } from "./constants.mjs";
import { cardHTML } from "./view.mjs";

const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const gmIds = () => (game.users?.filter((u) => u.isGM).map((u) => u.id) ?? []);

export async function postCard(kind, model, { whisper = null, speaker = null } = {}) {
  const data = {
    content: cardHTML(kind, model, { t }),
    speaker: speaker ?? { alias: t("GLTW.card.speaker") },
    flags: { [SUITE_ID]: { [FLAGS.card]: { kind, model } } },
  };
  if (whisper) data.whisper = whisper;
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
    if (!game.user?.isGM) {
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
