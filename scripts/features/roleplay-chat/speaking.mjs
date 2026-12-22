/**
 * Roleplay Chat — who the GM is voicing right now.
 *
 * At a table you see which face the GM is talking through. Online, over a top-down map with a dozen
 * NPCs on it, nobody can. The GM marks a token as speaking and every client rings it, with a plate
 * underneath naming it (as that viewer may read the name), until the GM stops.
 *
 * **The key** (`rp.speak`, Alt+E). A tap latches the token under the pointer (else the selected one);
 * a hold is push-to-talk and ends with the key; a tap on the latched speaker, or at nothing, stops it.
 * The rules are `speakDown` / `speakUp` in `model.mjs`. Foundry runs no keybinding while the chat box
 * has focus, so the composer matches the same binding on the box's keydowns, and the release is heard
 * on the window: a push-to-talk whose release went unheard would stay on the air.
 *
 * **The wire.** Only GMs speak, and every receiver checks that the server attests a GM sent it
 * (`acceptSpeaking`). A start or stop carries a scene and a token id and whether the GM's mic drives the
 * level; while a mic does, the level follows at 10 Hz as a whole number of hundredths. Nothing is kept:
 * a client that loads late asks, and the GM who is speaking answers it alone. A GM who leaves takes
 * their speaker with them.
 *
 * **What each viewer sees** is decided on their screen (`speakingRoute`): the ring on a token they can
 * see on screen, a plate in the caption lane for one on another scene, out of sight or off screen, and
 * nothing for a hidden token. Marking a token also pins the composer to it, so a line typed meanwhile
 * comes from that speaker; stopping puts back whatever the pin was, unless the GM has moved it since.
 */

import { emitSocket } from "../../core/socket.mjs";
import { CSS, FEATURE_ID, HOOKS, KEYBINDINGS } from "./constants.mjs";
import {
  SPEAK_IDLE,
  acceptSpeaking,
  bindingMatches,
  levelWire,
  sameSpeaker,
  speakDown,
  speakToggle,
  speakUp
} from "./model.mjs";
import { identityOf } from "./identity.mjs";
import { overlay } from "./overlay.mjs";
import { closeMic, onLevel, openMic, wakeMic } from "./mic.mjs";
import { bindingsFor, getGmPin, micOn, setGmPin, speakingCameraOn, speakingOn } from "./settings.mjs";
import { scheduleRender } from "./composer.mjs";

const loc = (key) => game.i18n.localize(key);

/**
 * What this client shows: the speaker, the user who announced it, whether a mic drives it, its level.
 * On the GM's own client it is also what they are announcing.
 */
let shown = null;
/** The GM's own press state (`model.speakDown`). */
let press = SPEAK_IDLE;
/** The composer pin as it was before the first speaker, and the pin this feature then set. */
let pinBefore;
let pinOurs = null;
let lastWire = -1;
let lastWireAt = 0;
let unhookLevel = null;

/* ── the GM's side ─────────────────────────────────────────────────────────── */

/** The token the speak key acts on: under the pointer, else the first selected one. */
function target() {
  if (!canvas?.ready) return null;
  const token = canvas.tokens?.hover ?? canvas.tokens?.controlled?.[0] ?? null;
  const doc = token?.document;
  if (!doc?.id || !canvas.scene?.id) return null;
  return { scene: canvas.scene.id, token: doc.id, doc };
}

/** The speak key went down (on the board, or in the chat box). */
export function speakKeyDown() {
  if (!game.user?.isGM || !speakingOn()) return;
  wakeMic();
  const t = target();
  if (t?.doc?.hidden && !(press.latched && sameSpeaker(press.speaker, t))) {
    ui.notifications?.info?.(loc("GLRP.speaking.hiddenToken"));
    return;
  }
  const { state, change } = speakDown(press, t, Date.now());
  press = state;
  if (press.press) watchRelease();
  apply(change);
}

/** The speak key came up. Harmless when nothing is held. */
export function speakKeyUp() {
  if (!press.press) return;
  const { state, change } = speakUp(press, Date.now());
  press = state;
  unwatchRelease();
  apply(change);
}

/** The token HUD's button: latch this token, or stop it if it is the speaker. */
export function speakToggleToken(doc) {
  if (!game.user?.isGM || !speakingOn() || !doc?.id || !doc.parent?.id) return;
  const t = { scene: doc.parent.id, token: doc.id };
  if (doc.hidden && !sameSpeaker(press.speaker, t)) {
    ui.notifications?.info?.(loc("GLRP.speaking.hiddenToken"));
    return;
  }
  const { state, change } = speakToggle(press, t);
  press = state;
  apply(change);
}

/** Stop whatever is being voiced. Every automatic end comes through here. */
export function stopSpeaking() {
  if (!press.speaker) return;
  unwatchRelease();
  press = SPEAK_IDLE;
  apply("stop");
}

/** Whether this GM has a speaker up: the composer shows ON MIC. */
export const onMic = () => Boolean(game.user?.isGM && press.speaker);

function apply(change) {
  if (change === "start") {
    const s = press.speaker;
    pinComposer(s);
    announce({ on: true, scene: s.scene, token: s.token, mic: micOn() });
  } else if (change === "stop") {
    unpinComposer();
    announce({ on: false });
  }
}

/** Tell every client, and show it here the same way they will. */
function announce(payload) {
  emitSocket(FEATURE_ID, { t: "speak", ...payload });
  lastWire = -1;
  receive({ ...payload, from: game.user.id });
}

/* The release is heard on the window, whatever has focus when the key comes up. Losing the window
   (alt-tab mid-sentence) counts as letting go. */
const onWindowKeyUp = (event) => {
  const codes = bindingsFor(KEYBINDINGS.speak).map((b) => b.key);
  if (codes.includes(event.code)) speakKeyUp();
};
const onWindowBlur = () => speakKeyUp();
function watchRelease() {
  addEventListener("keyup", onWindowKeyUp, true);
  addEventListener("blur", onWindowBlur);
}
function unwatchRelease() {
  removeEventListener("keyup", onWindowKeyUp, true);
  removeEventListener("blur", onWindowBlur);
}

/** Whether a keydown in the chat box is the speak key (the box runs no Foundry keybinding). */
export const isSpeakKey = (event) => bindingsFor(KEYBINDINGS.speak).some((b) => bindingMatches(event, b));

/* While somebody is marked, a line typed in the box comes from them. The pin a GM had before the first
   speaker comes back when the last one stops, unless they picked another speaker in between. */
function pinComposer(s) {
  if (pinBefore === undefined) pinBefore = getGmPin();
  pinOurs = { kind: "token", sceneId: s.scene, tokenId: s.token };
  setGmPin(pinOurs).then(scheduleRender, () => {});
}

function unpinComposer() {
  const now = getGmPin();
  const ours = pinOurs && now?.kind === "token" && now.sceneId === pinOurs.sceneId && now.tokenId === pinOurs.tokenId;
  if (ours) setGmPin(pinBefore ?? null).then(scheduleRender, () => {});
  else scheduleRender();
  pinBefore = undefined;
  pinOurs = null;
}

/* ── the mic ───────────────────────────────────────────────────────────────── */

/** Open or close the mic to match the client setting (GM only). */
export async function syncMic() {
  if (!game.user?.isGM || !speakingOn() || !micOn()) {
    unhookLevel?.();
    unhookLevel = null;
    closeMic();
    return;
  }
  closeMic();
  unhookLevel ??= onLevel(onMicLevel);
  await openMic();
}

function onMicLevel(level) {
  if (!press.speaker || !shown) return;
  overlay.speakingLevel(level);
  scheduleBarLevel(level);
  // Send a change worth seeing, and a reading at least once a second so a late joiner catches up.
  const wire = levelWire(level);
  const now = Date.now();
  if (Math.abs(wire - lastWire) < 3 && now - lastWireAt < 1000) return;
  lastWire = wire;
  lastWireAt = now;
  emitSocket(FEATURE_ID, { t: "level", scene: press.speaker.scene, token: press.speaker.token, v: wire });
}

/** The ON MIC tag's meter in the GM's own bar follows the same level. */
function scheduleBarLevel(level) {
  document.getElementById(CSS.bar)?.style.setProperty("--glrp-level", level.toFixed(2));
}

/* ── every client ──────────────────────────────────────────────────────────── */

/** A speaking message from another client. Routed here by `socket.mjs`. */
export function onSpeakMessage(payload, meta) {
  const sender = game.users?.get(meta?.attested ?? "");
  // Anybody the server attests may ask who is speaking; only a GM may say.
  if (payload.t === "speakQuery") return sender ? answerQuery(sender) : undefined;
  if (!acceptSpeaking({ attested: Boolean(sender), senderIsGM: Boolean(sender?.isGM) })) return;
  if (payload.t === "level") {
    if (!shown || shown.from !== sender.id || shown.scene !== payload.scene || shown.token !== payload.token) return;
    shown.level = payload.v / 100;
    overlay.speakingLevel(shown.level);
    return;
  }
  // Another GM took over: this one's own press is no longer what is on the air.
  if (game.user?.isGM && sender.id !== game.user.id && press.speaker) {
    unwatchRelease();
    press = SPEAK_IDLE;
    unpinComposer();
  }
  receive({ ...payload, from: sender.id });
}

/** A late client asked who is speaking; the GM voicing them answers it alone. */
function answerQuery(sender) {
  if (!game.user?.isGM || !press.speaker || !sender) return;
  const s = press.speaker;
  emitSocket(FEATURE_ID, { t: "speak", on: true, scene: s.scene, token: s.token, mic: micOn() }, { recipients: [sender.id] });
}

/** Ask, once this client is up, whether somebody is already speaking. */
export function askWhoIsSpeaking() {
  emitSocket(FEATURE_ID, { t: "speakQuery" });
}

function receive(payload) {
  const next = payload.on ? { scene: payload.scene, token: payload.token, from: payload.from, mic: Boolean(payload.mic), level: payload.mic ? 0 : 1 } : null;
  if (sameSpeaker(shown, next) && shown?.from === next?.from) {
    shown.mic = next.mic;
    return refresh();
  }
  shown = next;
  refresh();
  Hooks.callAll(HOOKS.speakingChanged, shown ? { scene: shown.scene, token: shown.token } : null);
  scheduleRender();
}

/**
 * Draw (or take down) the marker for what this client knows now: after a message, a scene change, a
 * token hidden, renamed or deleted. The overlay decides ring or lane frame by frame as the view moves.
 */
export function refresh() {
  if (!shown || !speakingOn()) return overlay.speaking(null);
  const doc = game.scenes?.get(shown.scene)?.tokens?.get(shown.token) ?? null;
  if (!doc) return overlay.speaking(null);
  // Who the marker names, read the way this viewer reads a line from that token.
  const who = identityOf({ speaker: { scene: shown.scene, token: shown.token }, author: game.users?.get(shown.from) ?? null });
  overlay.speaking({ scene: shown.scene, token: shown.token, name: who.name, img: who.img, level: shown.mic ? shown.level : 1 });
}

/** A GM who leaves takes their speaker with them. */
export function onUserConnected(user, connected) {
  if (connected || !shown || shown.from !== user?.id) return;
  receive({ on: false, from: user.id });
}

/** The scene changed under this client. A GM who moves on stops voicing the one they left. */
export function onCanvasReady() {
  if (press.speaker && canvas?.scene?.id !== press.speaker.scene) stopSpeaking();
  refresh();
}

/** A token went away or was hidden: the GM's client ends the marker for everybody; others redraw. */
export function onTokenChange(doc, change, deleted = false) {
  const hit = shown && doc?.id === shown.token && doc.parent?.id === shown.scene;
  if (!hit) return;
  if (press.speaker && sameSpeaker(press.speaker, { scene: doc.parent.id, token: doc.id }) && (deleted || doc.hidden)) {
    stopSpeaking();
    return;
  }
  if (deleted || "hidden" in (change ?? {}) || "name" in (change ?? {}) || "displayName" in (change ?? {})) refresh();
}

/* ── the token HUD and the api ─────────────────────────────────────────────── */

/** A microphone on the token HUD, lit while that token speaks. GM only. */
export function onRenderTokenHUD(hud, html) {
  if (!game.user?.isGM || !speakingOn()) return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  const doc = hud?.object?.document;
  if (!root || !doc || root.querySelector(".glrp-speak-hud")) return;
  const live = sameSpeaker(press.speaker, { scene: doc.parent?.id, token: doc.id });
  const button = document.createElement("button");
  button.type = "button";
  button.className = `control-icon glrp-speak-hud${live ? " active" : ""}`;
  button.dataset.tooltip = loc(live ? "GLRP.speaking.hudStop" : "GLRP.speaking.hudStart");
  button.setAttribute("aria-label", button.dataset.tooltip);
  button.setAttribute("aria-pressed", String(live));
  button.innerHTML = `<i class="fa-solid fa-microphone" aria-hidden="true"></i>`;
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    speakToggleToken(doc);
    hud.close?.();
  });
  (root.querySelector(".col.left") ?? root.querySelector(".left") ?? root).append(button);
}

/**
 * The speaker's token on this client's canvas, or null. With `forCamera`, null also when the world has
 * the stream camera ignore the speaker (`rp.speakingCamera`). The stream reads this through the api.
 */
export function speakingToken({ forCamera = false } = {}) {
  if (!shown || !speakingOn() || (forCamera && !speakingCameraOn())) return null;
  if (!canvas?.ready || canvas.scene?.id !== shown.scene) return null;
  const token = canvas.tokens?.get(shown.token);
  return token && token.visible && !token.document?.hidden ? token : null;
}

/** Everything this client holds, let go (the feature switched off, or the world closing). */
export function teardownSpeaking() {
  unwatchRelease();
  unhookLevel?.();
  unhookLevel = null;
  closeMic();
  press = SPEAK_IDLE;
  shown = null;
  overlay.speaking(null);
}
