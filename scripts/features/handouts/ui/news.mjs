/**
 * Handouts: what to put on this screen when something happens.
 *
 * What everyone is shown comes up in your hands; what is slipped to you asks with a small card,
 * so nobody sees you get something big. In a fight everything asks with a card.
 */

import { isStreamLogin } from "../../../core/gm-authority.mjs";
import { nameList, nameOfUser, titleOf, view } from "../runtime.mjs";
import { away, card, dropCard, gone, held, hold, line } from "./hand.mjs";
import { inFight, t } from "./parts.mjs";

const fresh = (h_) => view.find(h_.id) ?? h_;

export function news(n) {
  const stream = isStreamLogin(game.user);
  const who = n.who || n.by ? nameOfUser(n.who ?? n.by) : "";
  switch (n.t) {
    case "shown": {
      if (stream) { hold(n.h, "stream"); return; }
      // Whoever shows it has just had it in their hands.
      if (n.by === game.user.id) return;
      const key = `shown-${n.h.id}`;
      const look = () => hold(fresh(n.h), game.user.isGM ? "look" : "shown");
      if (game.user.isGM) { if (n.by) card({ key, handout: n.h, over: t("GLHO.card.shown"), title: titleOf(n.h), ms: 12000, acts: [{ label: t("GLHO.card.look"), fn: look, main: true }] }); return; }
      if (inFight()) card({ key, handout: n.h, over: t("GLHO.card.shown"), title: titleOf(n.h), acts: [{ label: t("GLHO.card.look"), fn: look, main: true }, { label: t("GLHO.card.desk") }] });
      else look();
      return;
    }
    case "slipped": {
      const also = view.own.with?.[n.h.id];
      const over = n.by ? t("GLHO.card.from", { who }) : also?.length ? t("GLHO.card.shared", { who: nameList(also) }) : t("GLHO.card.slipped");
      card({ key: `slip-${n.h.id}`, handout: n.h, over, title: titleOf(n.h), acts: [{ label: t("GLHO.card.look"), fn: () => hold(fresh(n.h), "slipped"), main: true }, { label: t("GLHO.card.later") }] });
      return;
    }
    case "picked": hold(n.h, "found"); return;
    case "picks": line(t("GLHO.line.picks", { who })); return;
    case "went": line(t(`GLHO.line.${n.where}`, { who, name: n.name || t("GLHO.line.something") })); return;
    case "gone": gone(n.id); return;
    case "taken": for (const k of ["shown", "slip"]) dropCard(`${k}-${n.id}`); gone(n.id); return;
    case "away": dropCard(`shown-${n.id}`); away(n.id); return;
    case "forGM": card({ key: `gm-${n.h.id}`, handout: n.h, over: t("GLHO.card.forGM", { who }), title: titleOf(n.h), acts: [{ label: t("GLHO.card.look"), fn: () => hold(n.h, "look", { by: n.by }), main: true }, { label: t("GLHO.card.later") }] }); return;
    default:
  }
}

/** After a reload, or when the GM is back: what you were holding is still in your hand. */
let asked = false;
export function still() {
  if (!view.gmHere) { asked = false; return; }
  if (asked || game.user.isGM || !view.sure) return;
  asked = true;
  if (!view.own.held) return;
  const h_ = view.own.handouts[view.own.held.id];
  if (h_ && held() !== h_.id) hold(h_, "found");
}
