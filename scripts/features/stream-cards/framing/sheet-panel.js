import { MODULE_ID } from "../../stream/constants.js";
import { isDirectorUser } from "../../stream/settings.js";
import { PF2E_SYSTEM } from "../../stream/chat-filter.mjs";
import { registerPortraitPanel } from "../../../core/portrait-panels.mjs";
import { escapeHTML } from "../../../core/util.mjs";
import { cropToFocus, focusToCrop } from "../../../core/portrait-crop.mjs";
import { CARD_FLAGS } from "../settings.js";
import { RollCard } from "../cards/roll-card.js";
import { artFor } from "../pf2e/read-message.js";
import { ART_ASPECT, CARD_HEAD_FRAME, defaultCrop, isFocus, toFocus } from "./focus-math.js";
import { portraitFramer } from "./portrait-framer.js";

/** The roll card's art box at its own size (8.2u x 4.4u at 25px a unit). */
const ART_BOX = Object.freeze({ w: 205, h: Math.round(205 / ART_ASPECT) });

/**
 * The stream's roll card in the sheet's Portrait Framing window
 * (core/portrait-panels.mjs): what the old "Frame For Stream" sheet button
 * opened, folded into the one window. The focus is saved on the actor per
 * picture (`portraitFocus`) and wins over face detection on the stream. The
 * Control Room's framer still lists every character and the default GM art.
 */
export function registerFramingPanel() {
  registerPortraitPanel({
    id: "stream-cards",
    label: "GLUNIVERSE_STREAM.framing.panel",
    applies: (actor) => canFrame(actor) && !!subjectOf(actor).src,
    surfaces: (actor) => [{
      key: "card",
      label: "GLUNIVERSE_STREAM.framing.card",
      sub: "GLUNIVERSE_STREAM.framing.cardSub",
      src: subjectOf(actor).src,
      box: ART_BOX,
      // The head's centre across the crop, the eyes a little above the face's middle (cropForFace).
      guide: { x: CARD_HEAD_FRAME.headX, y: 0.4 },
    }],
    async start(actor, _key, img) {
      const { base, src } = subjectOf(actor);
      const override = overridesOf(base).find((o) => o?.src === src && isFocus(o));
      if (override) return { crop: focusToCrop(override, img, ART_ASPECT), set: true };
      const known = portraitFramer.peek(src);
      return { crop: focusToCrop(isFocus(known) ? known : fallback(img), img, ART_ASPECT), set: false };
    },
    async auto(actor, _key, img, { detect = false } = {}) {
      const { src } = subjectOf(actor);
      if (detect) await portraitFramer.forget(src);
      const focus = await portraitFramer.request(src);
      return focusToCrop(isFocus(focus) ? focus : fallback(img), img, ART_ASPECT);
    },
    preview: (actor) => `<div class="gluniverse-stream-framing glus-framing-preview glus-crop-preview" data-rc-host data-actor="${escapeHTML(actor.uuid)}"></div>`,
    paint(el, _key, crop, img) {
      const host = el?.querySelector?.("[data-rc-host]");
      if (!host) return;
      const focus = cropToFocus(crop, img);
      if (host.rollCard) return host.rollCard.applyFocus(focus);
      const actor = fromUuidSync(host.dataset.actor ?? "");
      if (!actor) return;
      host.rollCard = previewCard(actor, focus);
      host.replaceChildren(host.rollCard.element);
    },
    async save(actor, { card }) {
      if (!card) return;
      const { base } = subjectOf(actor);
      if (!base?.isOwner) return ui.notifications?.warn(game.i18n.localize("GLUNIVERSE_STREAM.framing.notOwner"));
      const others = overridesOf(base).filter((o) => o?.src !== card.src);
      const next = card.auto ? others : [...others, { src: card.src, ...cropToFocus(card.crop, card.img) }];
      if (next.length) await base.setFlag(MODULE_ID, CARD_FLAGS.portraitFocus, next);
      else await base.unsetFlag(MODULE_ID, CARD_FLAGS.portraitFocus);
    },
  });
}

/** Directors frame art; ownership still decides who may write the actor's flag. */
function canFrame(actor) {
  return actor?.documentName === "Actor" && !!actor.isOwner && isDirectorUser();
}

/**
 * The picture this actor's roll card shows, and the actor that keeps its
 * focus. PF2e cards lead a creature with its token; Daggerheart cards lead
 * everyone with the portrait (the Control Room framer's rule).
 */
function subjectOf(actor) {
  const token = actor.token ?? actor.prototypeToken;
  const isNpc = !actor.hasPlayerOwner;
  const base = token?.baseActor ?? actor;
  const tokenFirst = game.system?.id === PF2E_SYSTEM;
  const src = artFor(actor.img, token?.texture?.src, isNpc && tokenFirst);
  const imgKind = tokenFirst ? (isNpc ? "token" : "portrait") : src === token?.texture?.src && src !== actor.img ? "token" : "portrait";
  return { base, isNpc, src, imgKind };
}

const overridesOf = (actor) => {
  const list = actor?.getFlag?.(MODULE_ID, CARD_FLAGS.portraitFocus);
  return Array.isArray(list) ? list : [];
};

const fallback = (img) => toFocus(defaultCrop(img.w, img.h), img.w);

/** A roll card drawn exactly as the stream draws one, framed on `focus`. */
function previewCard(actor, focus) {
  const { isNpc, src, imgKind } = subjectOf(actor);
  const card = new RollCard({
    id: "preview",
    kind: "check",
    visibility: "public",
    actor: { name: actor.name, isNpc, img: src, imgKind, focus },
    player: isNpc ? null : { name: game.user?.name ?? "" },
    target: null,
    action: { label: game.i18n.localize("GLUNIVERSE_STREAM.framing.preview"), sub: null, map: 0 },
    roll: { natural: 14, total: 24, dc: 20, dcVisible: true, degree: 2 },
    spell: null,
    damage: null,
    fx: null,
  });
  const total = card.element.querySelector(".glus-rc-total");
  if (total) total.textContent = "24";
  return card;
}
