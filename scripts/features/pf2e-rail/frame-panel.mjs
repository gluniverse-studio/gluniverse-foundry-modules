/**
 * PF2e HUD — the HUD's panel in the sheet's Portrait Framing window.
 *
 * The crop button on an actor sheet's header opens one window for every
 * surface that frames the portrait (core/portrait-panels.mjs,
 * core/portrait-cropper.mjs). This is the HUD's: the plinth's figure box,
 * previewed as the plinth at true size and a party seat beside it, both
 * drawn with the plinth's own markup and the same art the HUD draws
 * (`artOf`), framed with the owner's `ph.frame`. The window edits a crop;
 * this panel turns it into the plinth's translate and zoom
 * (core/portrait-crop.mjs `cropToContain`). Save writes the frame with the
 * picture it was made on (`src`, read.mjs `frameFor`).
 *
 * `framePanelBody` is pure (the preview and the check draw it); the rest
 * touches the actor only when the window calls it.
 */
import { SUITE_ID } from "../../core/const.mjs";
import { escapeHTML as esc } from "../../core/util.mjs";
import { registerPortraitPanel } from "../../core/portrait-panels.mjs";
import { containToCrop, cropToContain } from "../../core/portrait-crop.mjs";
import { FRAME0, FRAME_LIMITS, normalizeFrame, setFrame } from "./drive.mjs";
import { artOf, artSrc, FIG_BOX, frameFor, restFrame } from "./read.mjs";
import { frameVars } from "./view.mjs";
import { FLAGS } from "./settings.mjs";

export { FRAME_LIMITS, normalizeFrame };

const figure = (art) => {
  const src = artSrc(art);
  return `<span class="gph-plate"></span><span class="gph-fig"><span class="gph-img"${src ? ` style="background-image:url('${esc(src)}')"` : ""}></span></span>`;
};

/** The panel's preview: the plinth and a seat, framed as the HUD frames them. */
export function framePanelBody(art, frame, t, rest = null) {
  const f = normalizeFrame(frame ?? rest ?? FRAME0);
  const vars = frameVars(f), cut = art?.cutout ? " is-cut" : "";
  return `
<div class="gph gph-fp" data-gph-fp data-fp-src="${esc(artSrc(art) ?? "")}" data-fp-rest="${esc(JSON.stringify(normalizeFrame(rest ?? FRAME0)))}" style="${vars}">
  <div class="gph-fp-stage">
    <section class="gph-plinth${cut}" data-fp-plinth aria-hidden="true">${figure(art)}</section>
    <div class="gph-fp-seat"><span class="gph-sfig${cut}" aria-hidden="true"><span class="gph-sfig-in">${figure(art)}</span></span><small>${esc(t("GLRAIL.frame.seat"))}</small></div>
  </div>
</div>`;
}

/** The art the HUD draws for this actor: its token on the viewed scene, else
 *  the prototype (the same answer the party seats give). */
const hudToken = (actor) => actor.getActiveTokens?.(false, true)?.[0] ?? null;
const hudArt = (actor) => artOf(actor, hudToken(actor));
const storedFrame = (actor) => frameFor(actor.getFlag(SUITE_ID, FLAGS.frame), hudArt(actor));
const restOf = (actor) => normalizeFrame(restFrame(actor, hudToken(actor)) ?? FRAME0);

/** Called from the adapter's onInit. */
export function registerFramePanel() {
  const t = (k) => game.i18n.localize(k);
  registerPortraitPanel({
    id: "pf2e-rail",
    label: "GLRAIL.frame.panelTitle",
    /* the actors that stand on a plinth or in a seat: characters, and a
       creature a player owns (a companion's slim rail) */
    applies: (actor) => (actor?.type === "character" || (actor?.type === "npc" && !!actor.hasPlayerOwner)) && !!actor.isOwner,
    surfaces: (actor) => [{
      key: "plinth",
      label: "GLRAIL.frame.plinth",
      sub: "GLRAIL.frame.panelSub",
      src: artSrc(hudArt(actor)),
      box: FIG_BOX,
    }],
    async start(actor, _key, img) {
      const stored = storedFrame(actor);
      return { crop: containToCrop(normalizeFrame(stored ?? restOf(actor)), img, FIG_BOX), set: !!stored };
    },
    auto: async (actor, _key, img) => containToCrop(restOf(actor), img, FIG_BOX),
    preview: (actor) => framePanelBody(hudArt(actor), storedFrame(actor), t, restFrame(actor, hudToken(actor))),
    paint(el, _key, crop, img) {
      const root = el?.querySelector?.("[data-gph-fp]");
      if (root) setFrame(root, normalizeFrame(cropToContain(crop, img, FIG_BOX)));
    },
    async save(actor, { plinth }) {
      if (!plinth) return;
      const f = normalizeFrame(cropToContain(plinth.crop, plinth.img, FIG_BOX));
      /* the frame the art stands in unframed is no frame at all */
      const rest = restOf(actor);
      const atRest = ["x", "y", "scale"].every((k) => Math.abs(f[k] - rest[k]) < 0.01);
      if (plinth.auto || atRest) await actor.unsetFlag(SUITE_ID, FLAGS.frame);
      /* the picture the window previewed, not one resolved again at save */
      else await actor.setFlag(SUITE_ID, FLAGS.frame, { ...f, src: plinth.src || null });
    },
  });
}
