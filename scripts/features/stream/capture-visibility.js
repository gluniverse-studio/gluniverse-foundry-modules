/**
 * The capture login is on air whether or not its page says it is visible.
 *
 * An OBS browser source can report its page as hidden (`document.hidden`,
 * `visibilityState: "hidden"`) while OBS is still compositing every frame of it,
 * and a capture window behind another window reports the same. Dice So Nice
 * reads that flag before every roll: on a hidden page it parks the roll
 * (`queue.deferHidden`) until a `visibilitychange` says the page is visible
 * again, so the 3D dice of every roll made by somebody else (the GM's above
 * all; a player's interactive throw takes another road) never reach the stream
 * while every player's screen shows them. Nothing reports it.
 *
 * While stream mode runs, this login is the broadcast, so the document answers
 * "visible" here: an own property on `document` shadows the prototype's getter,
 * and removing it gives the browser's answer back. Turning it on announces a
 * `visibilitychange`, which flushes any roll Dice So Nice parked before it.
 * The browser's own throttling of a hidden page is untouched; only what pages
 * and modules read changes.
 */

const PROPS = Object.freeze({ hidden: false, visibilityState: "visible" });

let held = false;

/** True while the page itself reports hidden (the browser's answer, not ours). */
export function pageReportsHidden(doc = globalThis.document) {
  // The getter lives on Document.prototype, below HTMLDocument's: walk past our own property to it.
  for (let proto = doc && Object.getPrototypeOf(doc); proto; proto = Object.getPrototypeOf(proto)) {
    const getter = Object.getOwnPropertyDescriptor(proto, "hidden")?.get;
    if (getter) return getter.call(doc) === true;
  }
  return false;
}

/**
 * Hold the capture page visible (`on`) or give the browser's answer back.
 * Idempotent; returns whether the hold is in place.
 */
export function holdCaptureVisible(on, doc = globalThis.document) {
  if (!doc) return false;
  if (on && !held) {
    const wasHidden = pageReportsHidden(doc);
    for (const [key, value] of Object.entries(PROPS)) {
      Object.defineProperty(doc, key, { configurable: true, enumerable: false, get: () => value });
    }
    held = true;
    if (wasHidden) doc.dispatchEvent(new Event("visibilitychange"));
  } else if (!on && held) {
    for (const key of Object.keys(PROPS)) delete doc[key];
    held = false;
    if (pageReportsHidden(doc)) doc.dispatchEvent(new Event("visibilitychange"));
  }
  return held;
}
