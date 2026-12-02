import { LOCALIZATION_FALLBACKS } from "./constants.mjs";
import { clamp, escapeHTML } from "../../core/util.mjs";

export { clamp, escapeHTML };

// Pure, framework-light helpers: localization, formatting, escaping, math.

export function normalizeInitiativeNumber(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return NaN;
  return Math.round(number * 10) / 10;
}

export function getDisposition(combatant, mystery) {
  if (mystery) return "secret";

  const disposition = combatant.token?.disposition;
  const tokenDispositions = globalThis.CONST?.TOKEN_DISPOSITIONS ?? {};

  if (disposition === tokenDispositions.FRIENDLY || disposition === 1) return "friendly";
  if (disposition === tokenDispositions.HOSTILE || disposition === -1) return "hostile";
  if (disposition === tokenDispositions.SECRET || disposition === -2) return "secret";
  return "neutral";
}

export function formatRound(round) {
  const value = Number(round) || 1;
  if (value < 100) return String(value).padStart(2, "0");
  return String(value);
}

export function formatInitiative(initiative) {
  if (initiative === null || initiative === undefined) return "--";
  const value = Number(initiative);
  if (!Number.isFinite(value)) return String(initiative);
  const rounded = normalizeInitiativeNumber(value);
  if (Number.isInteger(rounded)) return String(rounded);
  return rounded.toFixed(1);
}

export function localize(key) {
  const value = game.i18n?.localize(key);
  return value && value !== key ? value : LOCALIZATION_FALLBACKS[key] ?? key;
}

export function formatLocalized(key, data = {}) {
  const value = game.i18n?.format?.(key, data);
  const template = value && value !== key ? value : LOCALIZATION_FALLBACKS[key] ?? key;
  return String(template).replace(/\{([^}]+)\}/g, (_match, field) => data[field] ?? "");
}

export function modulo(value, divisor) {
  return ((value % divisor) + divisor) % divisor;
}

export function wait(ms) {
  return new Promise(resolve => window.setTimeout(resolve, ms));
}

export function escapeAttr(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;");
}

export function escapeCSSIdentifier(value) {
  const raw = String(value ?? "");
  if (globalThis.CSS?.escape) return CSS.escape(raw);
  return raw.replace(/[^a-zA-Z0-9_-]/g, match => `\\${match}`);
}

// Where a dragged rail may go. The rail is free to leave the screen on any
// side, however long the order runs: only its drag handle is held inside the
// viewport, so it can always be grabbed and brought back. Clamping the whole
// rail instead pinned a long one to the window, and a rail taller than the
// window had a negative bound that snapped it upward on the first move.
// `handle` is the handle's box relative to the rail's top left corner, in
// screen px; without one, a corner of KEEP px stays on screen.
const DRAG_KEEP = 24;
export function dragPlacement(x, y, handle, viewport) {
  const h = handle && handle.w > 0 && handle.h > 0 ? handle : { x: 0, y: 0, w: DRAG_KEEP, h: DRAG_KEEP };
  const vw = Math.max(0, Number(viewport?.w) || 0);
  const vh = Math.max(0, Number(viewport?.h) || 0);
  return {
    x: clamp(x, -h.x, Math.max(-h.x, vw - h.x - h.w)) + 0,
    y: clamp(y, -h.y, Math.max(-h.y, vh - h.y - h.h)) + 0
  };
}

// The rail's shell is scaled by a transform (the Interface Scale times the
// rail's fit), so a card measured on screen is `scale` times its layout size.
// Anything written back inside the shell (a drag offset, a reorder gap) is in
// layout px and must be divided by it, or it moves `scale` times the pointer.
export function drawnScale(el, rect = el?.getBoundingClientRect?.()) {
  const w = el?.offsetWidth;
  const k = w && rect?.width ? rect.width / w : 1;
  return Number.isFinite(k) && k > 0 ? k : 1;
}

// A card being dragged follows the pointer: `delta` screen px is this many
// layout px inside a shell drawn at `scale`.
export function cardDragOffset(delta, scale = 1) {
  const k = Number(scale) > 0 ? Number(scale) : 1;
  return Math.round((Number(delta) || 0) / k) + 0;
}
