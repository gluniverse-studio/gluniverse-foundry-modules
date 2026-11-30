/**
 * The surfaces the sheet's Portrait Framing window frames.
 *
 * One button on an actor sheet's header (core/portrait-cropper.mjs) opens one
 * window for every place the suite draws that actor's portrait. Each feature
 * that draws one adds a panel here from its `onInit`; a disabled feature adds
 * none, and its surfaces are simply not in the window. The window edits every
 * surface as a crop (core/portrait-crop.mjs); a panel converts crops to and
 * from what it stores, owns its flag and does its own writes.
 *
 *   {
 *     id, label                   unique id; i18n key of the panel's heading
 *     applies(actor) → bool       may this user frame anything here
 *     surfaces(actor) → [{
 *       key, label, sub           the surface's id within the panel; i18n keys
 *       src                       the picture this surface shows
 *       box: { w, h }             the surface's frame, CSS px (its aspect, and the preview's size)
 *       guide?: { x, y }          where the eyes belong, as fractions of the frame
 *       bleed?                    the share of the frame's far end that fades out
 *     }]
 *     start(actor, key, img) → Promise<{ crop, set }>   what the surface shows now; set: a hand frame is stored
 *     auto(actor, key, img, { detect }) → Promise<crop> the automatic framing (detect: analyse the art again)
 *     preview(actor, key) → html                        the surface at true size
 *     paint(el, key, crop, img)                         show a crop on that preview
 *     save(actor, states) → Promise                     states[key] = { crop, auto, touched, set, img, src }
 *   }
 *
 * `img` is the picture's natural size, `{ w, h }`. A surface in `auto` shows
 * the automatic framing and should store nothing; `touched` says the GM moved
 * it in this window.
 *
 * Pure and dependency-free: no Foundry globals at import time.
 */
const PANELS = new Map();

export function registerPortraitPanel(panel) {
  if (!panel?.id) return;
  PANELS.set(panel.id, panel);
}

/** The panels that frame something on this actor, in registration order. */
export function portraitPanels(actor) {
  return [...PANELS.values()].filter((p) => {
    try { return !!p.applies?.(actor); } catch { return false; }
  });
}
