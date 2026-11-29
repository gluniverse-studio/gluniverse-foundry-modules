/**
 * Extra panels for the actor sheet's portrait framing dialog.
 *
 * The dialog is the initiative feature's (the crop button on an actor sheet's
 * header, `init.portraitFrame`). Another feature that frames the same portrait
 * for a surface of its own adds a panel here from its `onInit`, so the GM and
 * the owner frame every surface from one button. A panel owns its markup, its
 * flag and its writes; the dialog only lays panels out and calls them.
 *
 *   {
 *     id,                       unique, also the panel's `data-frame-panel`
 *     applies(actor) → bool     is there anything to frame on this actor
 *     render(actor) → html      the panel's body (the dialog draws the shell)
 *     label, sub                i18n keys for the shell's head
 *     activate(el, actor)       wire the body once it is in the DOM
 *     save(el, actor) → Promise write what the body holds
 *     reset(actor) → Promise    drop the frame
 *   }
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
