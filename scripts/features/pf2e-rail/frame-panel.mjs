/**
 * PF2e HUD — the HUD's panel in the actor sheet's framing dialog.
 *
 * The crop button on an actor sheet's header opens one dialog for every
 * surface that frames the portrait (core/portrait-panels.mjs). This is the
 * HUD's: the plinth at true size and a party seat beside it, both drawn with
 * the plinth's own markup and the same art the HUD draws (`artOf`), framed
 * with the owner's `ph.frame`. Drag pans, the wheel zooms, a double-click
 * puts it back, exactly as on the rail; Save writes the frame with the
 * picture it was made on (`src`, read.mjs `frameFor`).
 *
 * `framePanelBody` is pure (the preview draws it); the rest touches the DOM
 * and the actor only when the dialog calls it.
 */
import { SUITE_ID } from "../../core/const.mjs";
import { escapeHTML as esc } from "../../core/util.mjs";
import { registerPortraitPanel } from "../../core/portrait-panels.mjs";
import { FRAME0, setFrame } from "./drive.mjs";
import { artOf, artSrc, frameFor, restFrame } from "./read.mjs";
import { frameVars } from "./view.mjs";
import { FLAGS } from "./settings.mjs";

/** The limits the rail's own gesture keeps (drive.mjs `framePlinth`). */
export const FRAME_LIMITS = Object.freeze({ x: [-400, 400], y: [-400, 400], scale: [0.1, 8] });
const clampTo = ([lo, hi], v) => Math.min(hi, Math.max(lo, v));
const r2 = (n) => Math.round(n * 100) / 100;

export function normalizeFrame(f) {
  const x = Number(f?.x), y = Number(f?.y), s = Number(f?.scale);
  return {
    x: r2(clampTo(FRAME_LIMITS.x, Number.isFinite(x) ? x : 0)),
    y: r2(clampTo(FRAME_LIMITS.y, Number.isFinite(y) ? y : 0)),
    scale: Math.round(clampTo(FRAME_LIMITS.scale, Number.isFinite(s) && s > 0 ? s : 1) * 1000) / 1000,
  };
}

const figure = (art) => {
  const src = artSrc(art);
  return `<span class="gph-plate"></span><span class="gph-fig"><span class="gph-img"${src ? ` style="background-image:url('${esc(src)}')"` : ""}></span></span>`;
};

const field = (prop, label, value, step) => {
  const [min, max] = FRAME_LIMITS[prop];
  return `<label class="gph-fp-field"><span>${esc(label)}</span><input type="number" data-fp="${prop}" min="${min}" max="${max}" step="${step}" value="${value}"></label>`;
};

/** The panel body: the plinth, a seat, the hint and the three numbers. */
export function framePanelBody(art, frame, t, rest = null) {
  const f = normalizeFrame(frame ?? rest ?? FRAME0);
  const vars = frameVars(f), cut = art?.cutout ? " is-cut" : "";
  return `
<div class="gph gph-fp" data-gph-fp data-fp-src="${esc(artSrc(art) ?? "")}" data-fp-was="${esc(JSON.stringify(f))}" data-fp-rest="${esc(JSON.stringify(normalizeFrame(rest ?? FRAME0)))}" style="${vars}">
  <div class="gph-fp-stage">
    <section class="gph-plinth${cut}" data-fp-plinth title="${esc(t("GLRAIL.frame.panelHint"))}">${figure(art)}</section>
    <div class="gph-fp-seat"><span class="gph-sfig${cut}" aria-hidden="true"><span class="gph-sfig-in">${figure(art)}</span></span><small>${esc(t("GLRAIL.frame.seat"))}</small></div>
  </div>
  <p class="gph-fp-hint">${esc(t("GLRAIL.frame.panelHint"))}</p>
  <div class="gph-fp-fields">
    ${field("x", t("GLRAIL.frame.x"), f.x, 0.5)}
    ${field("y", t("GLRAIL.frame.y"), f.y, 0.5)}
    ${field("scale", t("GLRAIL.frame.zoom"), f.scale, 0.01)}
  </div>
</div>`;
}

/** The art the HUD draws for this actor: its token on the viewed scene, else
 *  the prototype (the same answer the party seats give). */
const hudToken = (actor) => actor.getActiveTokens?.(false, true)?.[0] ?? null;
const hudArt = (actor) => artOf(actor, hudToken(actor));
const storedFrame = (actor) => frameFor(actor.getFlag(SUITE_ID, FLAGS.frame), hudArt(actor));
const restOf = (root) => { try { return normalizeFrame(JSON.parse(root.dataset.fpRest)); } catch { return { ...FRAME0 }; } };

function readFields(root) {
  const v = (p) => root.querySelector(`[data-fp="${p}"]`)?.value;
  return normalizeFrame({ x: v("x"), y: v("y"), scale: v("scale") });
}

function writeFields(root, f) {
  for (const p of ["x", "y", "scale"]) {
    const input = root.querySelector(`[data-fp="${p}"]`);
    if (input) input.value = String(f[p]);
  }
  setFrame(root, f);
}

/** Drag, wheel and double-click on the preview plinth, and the numbers. */
export function activateFramePanel(el) {
  const root = el?.querySelector?.("[data-gph-fp]");
  const plinth = root?.querySelector("[data-fp-plinth]");
  if (!root || !plinth) return;
  const fig = plinth.querySelector(".gph-fig") ?? plinth;
  root.addEventListener("input", (e) => { if (e.target.matches?.("[data-fp]")) setFrame(root, readFields(root)); });
  root.addEventListener("change", (e) => { if (e.target.matches?.("[data-fp]")) writeFields(root, readFields(root)); });
  plinth.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const r = fig.getBoundingClientRect();
    const x0 = e.clientX, y0 = e.clientY, from = readFields(root);
    plinth.setPointerCapture?.(e.pointerId);
    plinth.setAttribute("data-framing", "");
    const move = (ev) => writeFields(root, normalizeFrame({ ...from, x: from.x + ((ev.clientX - x0) / r.width) * 100, y: from.y + ((ev.clientY - y0) / r.height) * 100 }));
    const up = (ev) => {
      if (plinth.hasPointerCapture?.(ev.pointerId)) plinth.releasePointerCapture(ev.pointerId);
      plinth.removeAttribute("data-framing");
      plinth.removeEventListener("pointermove", move);
      plinth.removeEventListener("pointerup", up);
      plinth.removeEventListener("pointercancel", up);
    };
    plinth.addEventListener("pointermove", move);
    plinth.addEventListener("pointerup", up);
    plinth.addEventListener("pointercancel", up);
  });
  plinth.addEventListener("wheel", (e) => {
    e.preventDefault();
    const f = readFields(root);
    writeFields(root, normalizeFrame({ ...f, scale: f.scale * (e.deltaY < 0 ? 1.08 : 1 / 1.08) }));
  }, { passive: false });
  plinth.addEventListener("dblclick", (e) => { e.preventDefault(); writeFields(root, restOf(root)); });
}

/** Called from the adapter's onInit. */
export function registerFramePanel() {
  const t = (k) => game.i18n.localize(k);
  registerPortraitPanel({
    id: "pf2e-rail",
    label: "GLRAIL.frame.panelTitle",
    sub: "GLRAIL.frame.panelSub",
    /* the actors that stand on a plinth or in a seat: characters, and a
       creature a player owns (a companion's slim rail) */
    applies: (actor) => actor?.type === "character" || (actor?.type === "npc" && !!actor.hasPlayerOwner),
    render: (actor) => framePanelBody(hudArt(actor), storedFrame(actor), t, restFrame(actor, hudToken(actor))),
    activate: (el) => activateFramePanel(el),
    save: async (el, actor) => {
      const root = el?.querySelector?.("[data-gph-fp]");
      if (!root) return;
      const f = readFields(root);
      /* a dialog saved for the initiative cards alone leaves the HUD's frame be */
      if (JSON.stringify(f) === root.dataset.fpWas) return;
      /* the frame the art stands in unframed is no frame at all */
      if (JSON.stringify(f) === JSON.stringify(restOf(root))) await actor.unsetFlag(SUITE_ID, FLAGS.frame);
      else await actor.setFlag(SUITE_ID, FLAGS.frame, { ...f, src: root.dataset.fpSrc || null });
    },
    reset: (actor) => actor.unsetFlag(SUITE_ID, FLAGS.frame),
  });
}
