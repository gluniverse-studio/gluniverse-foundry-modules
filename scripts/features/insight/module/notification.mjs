// module/notification.mjs — the arrival.
//
// One anime.js timeline owns every beat, so a beat is
// either on that clock or it does not happen; CSS holds only resting states.
// Nothing here reads a stylesheet keyframe, which is what used to let a renamed
// class drop a beat on somebody else's screen with nothing reported.
//
// The order is the point. The SCREEN EDGE lands first and alone: a player
// looking at their sheet, or at the far side of the map, gets the alert in the
// corner of their eye a beat before anything asks to be read. Then the cut
// draws, the iris stamps the band open, and the words arrive in reading order.

import { SUITE_ID, featurePath } from "../../../core/const.mjs";
import { animate, createTimeline, stagger, motionDuration, createMotionOwner } from "../../../core/motion.mjs";
import { applyTheme } from "./themes.mjs";

const notificationDisposers = new WeakMap();

/** Dispose a stage at once and release its queue slot exactly once. */
export function disposeNotification(el) { notificationDisposers.get(el)?.(); }

/**
 * When each beat starts (ms from arrival, before the motion tier).
 * Exported so tools/insight-preview.mjs prints the shipped clock, never its own.
 */
export const TIMINGS = Object.freeze({
  normal: Object.freeze({ edge: 0, line: 112, card: 284, contentStart: 396, contentStagger: 52 }),
  fast: Object.freeze({ edge: 0, line: 56, card: 142, contentStart: 198, contentStagger: 26 }),
  instant: Object.freeze({ edge: 0, line: 0, card: 0, contentStart: 0, contentStagger: 0 }),
});

/** How long each beat runs (ms, before the motion tier). */
export const DURATIONS = Object.freeze({
  glow: 420, veil: 700, rim: 320, cut: 280, open: 424, sweep: 460, content: 320,
  dial: 872, closeEye: 76, blink: 210, iris: 412, burst: 336,
  breathe: 2400, exitCard: 260, exitCut: 220, exitEdge: 480,
});

/** The speed setting scales the suite's motion tier; instant skips it. */
const SPEED_SCALE = Object.freeze({ normal: 1, fast: 0.5, instant: 0 });

/** Client setting → the class that scales the edge light. */
export const INTENSITY_CLASS = Object.freeze({
  full: null,
  subtle: "insight-intensity-subtle",
  off: "insight-intensity-off",
});

/** Content, in the order it arrives: the order it is read. */
export const CONTENT_ORDER = Object.freeze([
  ".insight-tag",
  ".insight-private",
  ".insight-title",
  ".insight-image",
  ".insight-body",
  ".insight-foot",
]);

/**
 * Read a client setting, tolerating one that is not registered (a world
 * upgraded from a build before it existed still has to render).
 */
function setting(key, fallback) {
  try {
    const value = game.settings.get(SUITE_ID, key);
    return value === undefined ? fallback : value;
  } catch {
    return fallback;
  }
}

function localize(key, data) {
  const i18n = globalThis.game?.i18n;
  if (!i18n) return key;
  return data ? i18n.format(key, data) : i18n.localize(key);
}

/**
 * Show how many cards are waiting behind this one. The count is written, never
 * animated, so a burst of sends cannot stack motion on the card being read.
 * @param {HTMLElement} el - the stage
 * @param {number} count
 */
export function setPending(el, count) {
  const slot = el?.querySelector?.(".insight-queue");
  if (!slot) return;
  const n = Math.max(0, Number(count) || 0);
  slot.hidden = n === 0;
  slot.textContent = n ? localize("INSIGHT.Queued", { count: n }) : "";
}

/**
 * Render a notification: the screen edge, the cut, the card.
 * @param {object} data - card data (module/socket.mjs `cardData`) plus `pending`
 * @param {Function} [onDismiss] - called once, when the stage is gone
 * @returns {Promise<HTMLElement>} the stage
 */
export async function renderNotification(data, onDismiss) {
  const templatePath = featurePath("insight", "templates/notification.hbs");
  const html = await foundry.applications.handlebars.renderTemplate(templatePath, data);

  const wrapper = document.createElement("div");
  wrapper.innerHTML = html;
  const el = wrapper.firstElementChild;

  const speed = Object.hasOwn(SPEED_SCALE, setting("insight.animationSpeed", "normal"))
    ? setting("insight.animationSpeed", "normal") : "normal";
  const intensityClass = INTENSITY_CLASS[setting("insight.edgeIntensity", "full")];
  if (intensityClass) el.classList.add(intensityClass);
  applyTheme(el, data.theme);
  setPending(el, data.pending);

  document.body.appendChild(el);

  const timing = TIMINGS[speed];
  const scale = SPEED_SCALE[speed];
  // Durations follow the speed setting; positions are already per tier (TIMINGS).
  const ms = (n) => (scale === 0 ? 0 : motionDuration(n * scale, el));
  const at = (n) => (scale === 0 ? 0 : motionDuration(n, el));

  const edge = el.querySelector(".insight-edge");
  const veil = el.querySelector(".insight-edge-veil");
  const glow = el.querySelector(".insight-edge-glow");
  const rim = el.querySelector(".insight-edge-rim");
  const notification = el.querySelector(".insight-notification");
  const seal = el.querySelector(".insight-seal");
  const dial = el.querySelector(".insight-dial");
  const eye = el.querySelector(".insight-eye");
  const burst = el.querySelector(".insight-burst");
  const cut = el.querySelector(".insight-cut");
  const card = el.querySelector(".insight-card");
  const sweep = el.querySelector(".insight-sweep");
  const content = CONTENT_ORDER.map((s) => el.querySelector(s)).filter(Boolean);
  const dismissBtn = el.querySelector(".insight-dismiss");

  // One owner for every animation, so a dismissal or a dispose reverts them all.
  const full = at(100) >= 80;
  const owner = createMotionOwner();
  let ambient = null;
  let dismissed = false;
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    owner.clear();
    notificationDisposers.delete(el);
    el.remove();
    onDismiss?.();
  };
  notificationDisposers.set(el, finish);

  const settle = () => {
    if (dismissed || finished) return;
    el.classList.add("insight-settled");
    // Take the keyboard only when nobody else has it: a player typing in chat
    // keeps their caret, and anyone else can answer with Enter or Space. No
    // ring for a focus nobody asked for; Tab still draws one.
    const active = document.activeElement;
    if (!active || active === document.body) dismissBtn?.focus?.({ preventScroll: true, focusVisible: false });
    const breathe = full ? ms(DURATIONS.breathe) : 0;
    if (breathe > 0) ambient = owner.add(animate(glow, {
      opacity: [1, 0.72], duration: breathe, alternate: true, loop: true, ease: "inOutSine",
    }));
  };

  // With motion disabled the CSS resting state is complete. Avoid queuing
  // zero-duration animations while a frame is delayed or the tab is hidden.
  if (at(100) === 0) {
    dismissBtn?.addEventListener("click", finish, { once: true });
    settle();
    return el;
  }
  const reveal = owner.add(createTimeline({ autoplay: false, onComplete: settle }));

  // 1 · the edge
  reveal.add(edge, { opacity: [0, 1], duration: ms(DURATIONS.rim), ease: "outCubic" }, at(timing.edge));
  reveal.add(glow, { opacity: [0, 1], duration: ms(DURATIONS.glow), ease: "outExpo" }, at(timing.edge));
  reveal.add(veil, { opacity: [0, 1], duration: ms(DURATIONS.veil), ease: "outCubic" }, at(timing.edge));
  reveal.add(rim, { opacity: [0, 1], duration: ms(DURATIONS.rim), ease: "outCubic" }, at(timing.edge));

  // 2 · the cut
  reveal.add(notification, { opacity: [0, 1], duration: ms(DURATIONS.rim), ease: "outCubic" }, at(timing.line));
  reveal.add(cut, { opacity: [0, 1], scaleX: [0, 1], duration: ms(DURATIONS.cut), ease: "outExpo" }, at(timing.line));

  // The dial spins independently. Fragments mark the instant the eye opens.
  reveal.add(seal, {
    opacity: [0, 1], scale: [full ? 0.56 : 1, 1],
    duration: ms(DURATIONS.iris), ease: "outExpo",
  }, at(timing.line));
  if (full) {
    reveal.add(dial, { rotate: [-142, 0], duration: ms(DURATIONS.dial), ease: "outQuint" }, at(timing.line));
    reveal.add(eye, { scaleY: [1, 0.06], duration: ms(DURATIONS.closeEye), ease: "inCubic" },
      at(timing.card) - ms(DURATIONS.closeEye));
    reveal.add(eye, { scaleY: [0.06, 1], duration: ms(DURATIONS.blink), ease: "outBack" }, at(timing.card));
    reveal.add(burst, {
      opacity: [0, 1, 0], scaleX: [0.35, 1.18], duration: ms(DURATIONS.burst), ease: "outCubic",
    }, at(timing.card));
  }

  // 3 · the band opens horizontally from the eye
  reveal.add(card, {
    opacity: [0, 1], "--insight-open": [0, 1], translateX: [full ? -14 : 0, 0],
    duration: ms(DURATIONS.open), ease: "outExpo",
  }, at(timing.card));
  if (full) reveal.add(sweep, { opacity: [0, 1, 0], translateX: ["-120%", "460%"], duration: ms(DURATIONS.sweep), ease: "inOutSine" }, at(timing.card));

  // 4 · the words, in reading order
  reveal.add(content, {
    opacity: [0, 1], translateX: [full ? 10 : 0, 0],
    duration: ms(DURATIONS.content), delay: stagger(at(timing.contentStagger)), ease: "outCubic",
  }, at(timing.contentStart));

  dismissBtn?.addEventListener("click", () => {
    if (dismissed || finished) return;
    dismissed = true;
    dismissBtn.disabled = true;
    el.classList.add("insight-leaving");
    reveal.pause();
    ambient?.pause();
    // From wherever the arrival is: an early acknowledgement leaves from the
    // values on screen, not from the settled ones.
    const exit = owner.add(createTimeline({ autoplay: false, onComplete: finish }));
    exit.add(notification, { opacity: 0, translateY: full ? -10 : 0, duration: ms(DURATIONS.exitCard), ease: "inCubic" }, 0);
    exit.add(cut, { scaleX: 0, duration: ms(DURATIONS.exitCut), ease: "inCubic" }, 0);
    exit.add(edge, { opacity: 0, duration: ms(DURATIONS.exitEdge), ease: "inOutCubic" }, 0);
    exit.play();
  });

  reveal.play();
  return el;
}
