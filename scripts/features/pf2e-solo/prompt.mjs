/**
 * Solo Monsters — the GM's legendary-action prompt (`#glsolo-prompt`).
 *
 * A floating plate beside the initiative rail, on the screen of every GM who
 * sees the truth and never on the stream login's. It holds one card per solo
 * that may act at the end of the turn that just ended; the next turn change
 * replaces it. It writes nothing itself: a press calls turns.mjs
 * `spendFromPrompt`, which re-checks the pool from the stored state.
 */

import { PROMPT_ID } from "./constants.mjs";
import { promptHTML } from "./view.mjs";

const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

let _spend = async () => false;
let MODELS = [];

function host() {
  let el = document.getElementById(PROMPT_ID);
  if (el) return el;
  el = document.createElement("section");
  el.id = PROMPT_ID;
  el.className = "glsolo glsolo-prompts";
  el.setAttribute("aria-live", "polite");
  el.addEventListener("click", onClick);
  document.body.appendChild(el);
  return el;
}

/**
 * What the rail draws on screen: the union of its cards and everything hung
 * off them. The numerals and the TURN tag overhang the rail's own box by most
 * of a card's width, so docking against `.gluni-rail` alone covers them.
 * Anything off screen (a card leaving through the edge) is left out.
 */
function railBox() {
  const rail = document.getElementById("gluni-initiative");
  if (!rail) return null;
  let left = Infinity, right = -Infinity, top = Infinity;
  for (const node of rail.querySelectorAll(".gluni-rail, .gluni-rail *")) {
    const b = node.getBoundingClientRect();
    if (!b.width || b.right <= 0 || b.left >= window.innerWidth) continue;
    left = Math.min(left, Math.max(0, b.left));
    right = Math.max(right, Math.min(window.innerWidth, b.right));
    top = Math.min(top, b.top);
  }
  return Number.isFinite(left) ? { left, right, top, width: right - left } : null;
}

/**
 * Dock beside the rail, on the side away from its screen edge. The host is
 * zoomed by the Interface Scale (gl-tokens.css), and CSS zoom multiplies an
 * element's own insets, so screen pixels are divided by it.
 */
function place(el) {
  const box = railBox();
  const zoom = Number.parseFloat(getComputedStyle(el).zoom) || 1;
  const px = (v) => `${Math.round(v / zoom)}px`;
  el.style.removeProperty("left");
  el.style.removeProperty("right");
  if (box && box.width > 0) {
    const onRight = box.left + box.width / 2 > window.innerWidth / 2;
    if (onRight) el.style.right = px(Math.max(12, window.innerWidth - box.left + 12));
    else el.style.left = px(Math.max(12, box.right + 12));
    el.style.top = px(Math.max(12, box.top));
  } else {
    el.style.right = px(330);
    el.style.top = px(80);
  }
}

function draw() {
  const el = host();
  el.innerHTML = promptHTML(MODELS, t);
  el.hidden = !MODELS.length;
  if (MODELS.length) place(el);
}

export function showPrompts(models, { append = false } = {}) {
  const fresh = append ? [...MODELS.filter((m) => !models.some((n) => n.combatantId === m.combatantId)), ...models] : models;
  MODELS = fresh;
  draw();
}

export function clearPrompts() {
  MODELS = [];
  const el = document.getElementById(PROMPT_ID);
  if (el) { el.innerHTML = ""; el.hidden = true; }
}

function drop(combatantId) {
  MODELS = MODELS.filter((m) => m.combatantId !== combatantId);
  draw();
}

async function onClick(event) {
  const b = event.target.closest?.("button[data-action]");
  if (!b) return;
  const { action, combatant, option, ended } = b.dataset;
  if (action === "leg-pass") return drop(combatant);
  if (action === "leg-spend") {
    b.disabled = true;
    const ok = await _spend(combatant, option, ended).catch(() => false);
    if (ok) drop(combatant);
    else b.disabled = false;
  }
}

export function installPrompt({ spend }) {
  _spend = spend;
}
