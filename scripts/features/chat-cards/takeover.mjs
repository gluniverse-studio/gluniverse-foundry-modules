/**
 * Chat Cards — the takeover of one rendered message. DOM only: no `game`, no Foundry.
 *
 * `mountCard(li, markup, card, opts)` puts the card root between Foundry's (hidden) header and
 * `.message-content`, then MOVES Foundry's time-and-delete node and PF2e's buttons into the root's
 * slots. Moving matters: PF2e binds its click listeners to its own buttons, so a redrawn button
 * would be dead. `.message-content` is left in place as the card's body, so other features' strips
 * and Roleplay Chat's text treatment keep working on it. The host and the preview page both call
 * this, so the preview takes over PF2e's real markup exactly as a live client does.
 */

/** PF2e's buttons by role. Anything not listed stays where PF2e put it. */
export const PRIMARY_ACTIONS = Object.freeze(["strike-damage", "spell-damage", "spell-attack", "spell-attack-2", "spell-attack-3",
  "consume", "elemental-blast-damage", "spell-counteract", "affliction-save"]);
export const SECONDARY_ACTIONS = Object.freeze(["spell-template", "spell-template-clear", "shieldBlock"]);
export const SAVE_ACTIONS = Object.freeze(["spell-save", "save", "roll-area-save"]);
/** The boxes PF2e draws its buttons in; one left empty by the move is marked so it takes no room. */
export const BUTTON_BOXES = ".message-buttons, .card-buttons, .spell-button, .damage-application";

const PRIMARY = new Set(PRIMARY_ACTIONS);
const SECONDARY = new Set(SECONDARY_ACTIONS);
const SAVE = new Set(SAVE_ACTIONS);

export function fillSlots(li, root, card, { spent = false, truth = false } = {}) {
  const slot = (name) => root.querySelector(`[data-glcc-slot="${name}"]`);
  const meta = li.querySelector(".message-header .message-metadata");
  if (meta && slot("meta")) slot("meta").append(meta);
  /* PF2e's roll notes ride the flavor, in the header the card hides: moved,
     never redrawn, so an inline check in one (Stunning Blows' Fortitude save,
     a critical specialization) keeps PF2e's own listener. PF2e removes a
     GM-only note (or a hidden DC in one) only for a non-GM, so the stream
     login still holds them: they go unless this viewer sees the truth */
  const notes = li.querySelector(".message-header ul.notes");
  if (notes && slot("rules")) {
    if (!truth) for (const el of notes.querySelectorAll('[data-visibility="gm"]')) el.remove();
    if (notes.querySelector("li")) slot("rules").append(notes);
  }
  const content = li.querySelector(".message-content");
  if (!content) return;
  const rows = (card?.targets?.length ?? 0) > 0;
  for (const button of content.querySelectorAll("button[data-action]")) {
    const action = button.dataset.action;
    if (action === "applyDamage") {
      button.classList.add("glcc-sq");
      if (!rows && slot("strip")) slot("strip").append(button);
      continue;
    }
    // With Target Rows, a save is rolled from its row; PF2e's button stays (hidden) for the host to press.
    if (SAVE.has(action) && rows) { button.hidden = true; continue; }
    if (PRIMARY.has(action) || SAVE.has(action)) {
      button.classList.add("glcc-btn", "glcc-btn--primary");
      if (spent) button.classList.add("glcc-btn--spent");
      slot("primary")?.append(button);
    } else if (SECONDARY.has(action)) {
      button.classList.add("glcc-btn", "glcc-btn--secondary");
      slot("secondary")?.append(button);
    }
  }
  for (const box of content.querySelectorAll(BUTTON_BOXES)) {
    if (!box.querySelector("button:not([hidden])")) box.classList.add("glcc-emptied");
  }
}

/** Mounts a card's markup onto a rendered message. Returns the root, or null when the markup is empty. */
export function mountCard(li, markup, card, { pending = false, spent = false, truth = false, msgClass = "glcc-msg" } = {}) {
  const doc = li.ownerDocument;
  const holder = doc.createElement("div");
  holder.innerHTML = String(markup ?? "").trim();
  const root = holder.firstElementChild;
  if (!root) return null;
  li.dataset.glccDone = "1";
  li.classList.add(msgClass);
  root.classList.add(pending ? "glcc-pending" : "glcc-settled");
  const content = li.querySelector(".message-content");
  if (content) li.insertBefore(root, content); else li.append(root);
  fillSlots(li, root, card, { spent, truth });
  return root;
}
