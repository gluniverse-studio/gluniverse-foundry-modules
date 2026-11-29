/**
 * The Tension Clock's renderer slot.
 *
 * Every client plays each beat of the clock (a die seating, a throw, a
 * Clearing, a die taken back) through one renderer. The default is the time
 * HUD's own 2D fallback: die glyphs in the dial's Sockets. A 3D renderer (the
 * Tension Dice, docs/TENSION_CLOCK.md) registers itself here and takes over
 * whichever beats it implements; a beat it leaves out falls back to the 2D one.
 *
 *   registerTensionRenderer({
 *     drawsDice: true,                 // the HUD stops drawing its 2D die glyphs
 *     seat(evt, ctx)    → Promise?,    // { clock, socket, face|null, heavy }
 *     roll(roll, ctx)   → Promise,     // resolves when the dice are at rest
 *     clear(evt, ctx)   → Promise?,    // { clock } the clock empties
 *     takeback(evt, ctx)→ Promise?,    // { clock, socket }
 *     clock(evt, ctx)   → Promise?,    // { from, to, swap() } the Active Clock changes face;
 *                                      // swap() puts the new face on (the controller calls it after, if not)
 *     lock(locked, ctx) → void
 *   })
 *
 * `ctx` (built by the HUD each beat): { dial: Element, socketPoint(k) →
 * { x, y, angle } in client px, center() → { x, y }, view: the view model,
 * truth: whether this client sees the faces }. When the HUD is closed on a
 * client the beats still play (and their hooks fire) with `ctx.dial` null.
 *
 * Pure apart from holding the registration: importable under plain Node.
 */

let custom = null;
let fallback = null;

/** Register a renderer (null to go back to the 2D fallback). */
export function registerTensionRenderer(renderer) {
  custom = renderer && typeof renderer === "object" ? renderer : null;
}

/** The time HUD installs its 2D fallback here. */
export function setFallbackRenderer(renderer) {
  fallback = renderer && typeof renderer === "object" ? renderer : null;
}

/** Whether the registered renderer draws the dice itself. */
export function rendererDrawsDice() {
  return !!custom?.drawsDice;
}

/** Call one beat on the renderer that implements it. Never throws; resolves when the beat is done. */
export async function playBeat(method, arg, ctx) {
  const r = typeof custom?.[method] === "function" ? custom : typeof fallback?.[method] === "function" ? fallback : null;
  if (!r) return;
  try { await r[method](arg, ctx); } catch (e) { console.warn(`Tension Clock | the ${method} beat failed`, e); }
}
