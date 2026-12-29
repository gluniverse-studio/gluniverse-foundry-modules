/**
 * Actors whose data still has to be rebuilt, one per frame.
 *
 * An actor that is waiting is never read stale where it counts: the first call to one of FRESH_METHODS rebuilds it
 * on the spot. A rebuild that comes from anywhere else (an update, an effect) takes it off the queue.
 */

/** What rolls and other actors ask a waiting actor for. */
export const FRESH_METHODS = Object.freeze([
  "getRollOptions", "getSelfRollOptions", "getStatistic", "getContextualClone", "applyDamage",
]);

/** The next frame, or 100 ms where frames don't come (a hidden or covered window). */
function nextFrame(callback) {
  let done = false;
  const once = () => { if (!done) { done = true; callback(); } };
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => setTimeout(once, 0));
  setTimeout(once, 100);
}

export class ResetQueue {
  #waiting = new Set();
  #scheduled = false;
  #schedule;
  #onError;

  constructor({ schedule = nextFrame, onError = console.error } = {}) {
    this.#schedule = schedule;
    this.#onError = onError;
  }

  get size() { return this.#waiting.size; }

  has(actor) { return this.#waiting.has(actor); }

  add(actor) {
    if (this.#waiting.has(actor)) return;
    this.#waiting.add(actor);
    // Own properties, so an actor that isn't waiting pays nothing.
    const guard = (name, before) => {
      if (typeof actor[name] !== "function" || Object.hasOwn(actor, name)) return;
      Object.defineProperty(actor, name, {
        configurable: true, enumerable: false, writable: true,
        value: (...args) => { before(); return actor[name](...args); },
      });
    };
    guard("reset", () => this.#release(actor));
    for (const name of FRESH_METHODS) guard(name, () => this.flush(actor));
    this.#wake();
  }

  /** Rebuild one waiting actor now. */
  flush(actor) {
    if (!this.#release(actor)) return;
    try { actor.reset(); } catch (error) { this.#onError(error); }
  }

  #release(actor) {
    if (!this.#waiting.delete(actor)) return false;
    for (const name of ["reset", ...FRESH_METHODS]) if (Object.hasOwn(actor, name)) delete actor[name];
    return true;
  }

  #wake() {
    if (this.#scheduled || !this.#waiting.size) return;
    this.#scheduled = true;
    this.#schedule(() => {
      this.#scheduled = false;
      const [actor] = this.#waiting;
      if (actor) this.flush(actor);
      this.#wake();
    });
  }
}
