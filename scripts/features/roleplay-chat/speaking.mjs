/**
 * Roleplay Chat — who the GM is voicing right now.
 *
 * At a table you see which face the GM is talking through. Online, over a top-down map with a dozen
 * NPCs on it, nobody can. The GM marks a token as speaking and every client tags it, its name (as that
 * viewer may read it) between two live voice meters, until the GM stops.
 *
 * **The key** (`rp.speak`, Alt+E). A tap latches the token under the pointer (else the selected one);
 * a hold is push-to-talk and ends with the key; pressing the latched speaker ends it when the key comes
 * up, and a tap at nothing stops it.
 * The rules are `speakDown` / `speakUp` in `model.mjs`. Foundry runs no keybinding while the chat box
 * has focus, so the composer matches the same binding on the box's keydowns, and the release is heard
 * on the window, for the physical key that went down: a push-to-talk whose release went unheard would
 * stay on the air.
 *
 * **The wire.** Only GMs speak, and every receiver checks that the server attests a GM sent it
 * (`acceptSpeaking`). A start carries a scene and a token id, an order stamp and whether the GM's mic
 * drives the level; a stop carries the ids and the stamp. While a mic drives it, the level follows at
 * 10 Hz as a whole number of hundredths. Nothing is stored: a client that loads late, or comes back
 * from a dropped connection, asks, and the GM who is speaking answers it alone. A GM who leaves takes
 * their speaker with them.
 *
 * **What each viewer sees** is decided on their screen (`speakingRoute`): the tag over a token they can
 * see on screen, a plate in the caption lane for one on another scene, out of sight or off screen, and
 * nothing for a hidden token. Marking a token also pins the composer to it, so a line typed meanwhile
 * comes from that speaker. The hold is in memory only, so the saved pin is never touched.
 */

import { emitSocket, socketConnected } from "../../core/socket.mjs";
import { CSS, FEATURE_ID, HOOKS, KEYBINDINGS } from "./constants.mjs";
import {
  SPEAKING,
  SPEAK_IDLE,
  acceptSpeaking,
  levelWire,
  sameSpeaker,
  speakDown,
  speakSupersedes,
  speakToggle,
  speakUp
} from "./model.mjs";
import { identityOf } from "./identity.mjs";
import { overlay } from "./overlay.mjs";
import { motionScale } from "../../core/theme.mjs";
import { closeMic, micOpen, onLevel, onMicState, openMic, wakeMic } from "./mic.mjs";
import { bindingsFor, micOn, speakingCameraOn, speakingOn } from "./settings.mjs";
import { setSpeakingOverride } from "./speaker.mjs";
import { scheduleRender } from "./composer.mjs";

const loc = (key) => game.i18n.localize(key);

/**
 * What this client shows: `{ scene, token, from, at, mic, level }`, or null. `from` is the GM who
 * announced it and `at` when they started, which is how every client settles on the same speaker
 * when two GMs start at once (`speakSupersedes`). On a GM's own client it is also what they announce.
 */
let shown = null;
/**
 * The order of the last speaking message this client took, `{ from, at }`, kept after a stop: a start
 * that comes in late, older than a start and stop already seen, stays out (`speakSupersedes`).
 */
let floor = null;
/** The GM's own press state (`model.speakDown`). */
let press = SPEAK_IDLE;
/** When this GM started the speaker they hold, the order their announcements carry. */
let myAt = 0;
let lastWire = -1;
let lastWireAt = 0;
let unhookLevel = null;
let unhookState = null;
let pulse = 0;
/** The physical key whose release ends the press, from the keydown that started it. */
let pressCode = null;

/**
 * Now, on the server's clock: Foundry keeps every client's estimate of it in step, so two GMs whose
 * own clocks disagree still stamp their starts in the order they made them.
 */
const serverNow = () => {
  const t = Number(game.time?.serverTime);
  return Number.isFinite(t) ? t : Date.now();
};

/** Cut off from the server: a message sent now would go out stale when the connection comes back. */
const offline = () => !socketConnected();

/* ── the GM's side ─────────────────────────────────────────────────────────── */

/** The token the speak key acts on: under the pointer, else the first selected one. */
function target() {
  if (!canvas?.ready) return null;
  const token = canvas.tokens?.hover ?? canvas.tokens?.controlled?.[0] ?? null;
  const doc = token?.document;
  if (!doc?.id || !canvas.scene?.id) return null;
  return { scene: canvas.scene.id, token: doc.id, doc };
}

/** The speak key went down (on the board, or in the chat box). `event` is the keydown, when known. */
export function speakKeyDown(event = null) {
  if (!game.user?.isGM || !speakingOn() || offline()) return;
  wakeMic();
  const t = target();
  if (t?.doc?.hidden && !(press.latched && sameSpeaker(press.speaker, t))) {
    ui.notifications?.info?.(loc("GLRP.speaking.hiddenToken"));
    return;
  }
  const before = press.speaker;
  const { state, change } = speakDown(press, t, Date.now());
  press = state;
  if (press.press) watchRelease(event?.code ?? null);
  apply(change, before);
}

/**
 * The speak key came up. Harmless when nothing is held. Only the window's own keyup and blur call
 * this: Foundry also runs a keybinding's release when a text box takes focus, with the key still down,
 * which would end a push-to-talk the moment the GM clicks into the chat box.
 */
export function speakKeyUp() {
  if (!press.press) return;
  const before = press.speaker;
  const { state, change } = speakUp(press, Date.now());
  press = state;
  unwatchRelease();
  apply(change, before);
}

/** The token HUD's button: latch this token, or stop it if it is the speaker. */
export function speakToggleToken(doc) {
  if (!game.user?.isGM || !speakingOn() || offline() || !doc?.id || !doc.parent?.id) return;
  // The click is a gesture too: a mic whose audio started suspended can wake on it.
  wakeMic();
  const t = { scene: doc.parent.id, token: doc.id };
  if (doc.hidden && !sameSpeaker(press.speaker, t)) {
    ui.notifications?.info?.(loc("GLRP.speaking.hiddenToken"));
    return;
  }
  // A click replaces whatever press was held: its release has nothing left to decide.
  unwatchRelease();
  const before = press.speaker;
  const { state, change } = speakToggle({ ...press, press: null }, t);
  press = state;
  apply(change, before);
}

/** Stop whatever is being voiced. Every automatic end comes through here. */
export function stopSpeaking() {
  if (!press.speaker) return;
  unwatchRelease();
  const before = press.speaker;
  press = SPEAK_IDLE;
  apply("stop", before);
}

/** Whether this GM has a speaker up: the composer shows ON MIC. */
export const onMic = () => Boolean(game.user?.isGM && press.speaker);

/** Whether the GM's mic is actually listening, not merely switched on: a refused mic is no mic. */
const micLive = () => micOn() && micOpen();

/**
 * A start pins the composer to the speaker for as long as it lasts (in memory only, `speaker.mjs`),
 * and tells everybody. A stop names the speaker it ends, so a late stop cannot end somebody else's.
 */
function apply(change, before) {
  if (change === "start") {
    const s = press.speaker;
    // Later than anything this GM can see, so a start they make always takes the air (`speakSupersedes`)
    // even when another GM's clock runs ahead of theirs.
    myAt = Math.max(Math.round(serverNow()), myAt + 1, (shown?.at ?? 0) + 1, (floor?.at ?? 0) + 1);
    setSpeakingOverride({ kind: "token", sceneId: s.scene, tokenId: s.token });
    announce({ on: true, scene: s.scene, token: s.token, at: myAt, mic: micLive() });
  } else if (change === "stop" && before) {
    setSpeakingOverride(null);
    announce({ on: false, scene: before.scene, token: before.token, at: myAt });
  }
}

/** Tell every client, and show it here the same way they will. */
function announce(payload) {
  emitSocket(FEATURE_ID, { t: "speak", ...payload });
  lastWire = -1;
  receive({ ...payload, from: game.user.id });
}

/* The release is heard on the window, whatever has focus when the key comes up. Losing the window
   (alt-tab mid-sentence) counts as letting go. The key watched is the physical one that went down:
   with universal keybindings a binding's letter may sit on another key of this layout. */
const onWindowKeyUp = (event) => {
  const codes = pressCode ? [pressCode] : bindingsFor(KEYBINDINGS.speak).map((b) => b.key);
  if (codes.includes(event.code)) speakKeyUp();
};
const onWindowBlur = () => speakKeyUp();
function watchRelease(code = null) {
  pressCode = code;
  addEventListener("keyup", onWindowKeyUp, true);
  addEventListener("blur", onWindowBlur);
}
function unwatchRelease() {
  pressCode = null;
  removeEventListener("keyup", onWindowKeyUp, true);
  removeEventListener("blur", onWindowBlur);
}

/* ── the mic ───────────────────────────────────────────────────────────────── */

/**
 * Open or close the mic to match the client setting (GM only). Whatever the browser answers, a
 * speaker already up is told again whether a mic drives it: a refused mic, or one switched off
 * mid-scene, sends every tag back to its rest rather than leaving it on its last reading.
 */
export async function syncMic() {
  if (!game.user?.isGM || !speakingOn() || !micOn()) {
    unhookLevel?.();
    unhookState?.();
    unhookLevel = unhookState = null;
    closeMic();
  } else {
    closeMic();
    unhookLevel ??= onLevel(onMicLevel);
    unhookState ??= onMicState(onMicStateChange);
    await openMic();
  }
  reannounce();
  barLevel();
}

/** Tell everybody again about this GM's speaker, now with whether a mic really drives it. */
function reannounce() {
  if (!press.speaker || offline()) return;
  const s = press.speaker;
  announce({ on: true, scene: s.scene, token: s.token, at: myAt, mic: micLive() });
}

/** The mic woke, or its device went away: tags follow a live mic and rest without one. */
function onMicStateChange() {
  if (press.speaker && shown?.from === game.user?.id && Boolean(shown.mic) !== micLive()) reannounce();
  barLevel();
}

function onMicLevel(level) {
  if (!press.speaker || !shown || !micLive()) return;
  shown.level = level;
  overlay.speakingLevel(level);
  barLevel(level);
  // Send a change worth seeing, and a reading at least once a second so a late joiner catches up.
  const wire = levelWire(level);
  const now = Date.now();
  if (Math.abs(wire - lastWire) < 3 && now - lastWireAt < 1000) return;
  lastWire = wire;
  lastWireAt = now;
  emitSocket(FEATURE_ID, { t: "level", scene: press.speaker.scene, token: press.speaker.token, v: wire });
}

/**
 * The ON MIC badge's meter in the GM's own bar follows the same level, under the same rule as the
 * tag: full and still at zero motion, and back to full when the mic is not driving it.
 */
function barLevel(level = null) {
  const bar = document.getElementById(CSS.bar);
  if (!bar) return;
  if (level === null || !press.speaker || !micLive() || motionScale(bar) === 0) bar.style.removeProperty("--glrp-level");
  else bar.style.setProperty("--glrp-level", level.toFixed(2));
}

/* ── every client ──────────────────────────────────────────────────────────── */

/** A speaking message from another client. Routed here by `socket.mjs`. */
export function onSpeakMessage(payload, meta) {
  if (!speakingOn()) return;
  const sender = game.users?.get(meta?.attested ?? "");
  // Anybody the server attests may ask who is speaking; only a GM may say.
  if (payload.t === "speakQuery") return sender ? answerQuery(sender) : undefined;
  if (!acceptSpeaking({ attested: Boolean(sender), senderIsGM: Boolean(sender?.isGM) })) return;
  if (payload.t === "level") {
    if (!shown || !shown.mic || shown.from !== sender.id || !sameSpeaker(shown, payload)) return;
    shown.seen = Date.now();
    shown.level = payload.v / 100;
    overlay.speakingLevel(shown.level);
    return;
  }
  const msg = { ...payload, from: sender.id };
  if (!speakSupersedes(shown, msg, floor)) return;
  // Anything taken from the wire that is not this window's own speaker told again ends the press held
  // here: another GM's later start, or this same login in another window starting or stopping.
  const handedOver = press.speaker && !(msg.on && sameSpeaker(press.speaker, msg) && msg.at === myAt && sender.id === game.user?.id);
  if (handedOver) {
    unwatchRelease();
    press = SPEAK_IDLE;
    setSpeakingOverride(null);
  }
  receive(msg);
  // Taken over on the same token, `receive` only redraws the tag: the composer and its badge follow too.
  if (handedOver) {
    barLevel();
    scheduleRender();
  }
}

/** A late client asked who is speaking; the GM voicing them answers it alone. */
function answerQuery(sender) {
  if (!game.user?.isGM || !press.speaker || !sender || !shown || shown.from !== game.user.id) return;
  const s = press.speaker;
  emitSocket(FEATURE_ID, { t: "speak", on: true, scene: s.scene, token: s.token, at: myAt, mic: micLive() }, { recipients: [sender.id] });
}

/** Ask, once this client is up, whether somebody is already speaking. */
export function askWhoIsSpeaking() {
  emitSocket(FEATURE_ID, { t: "speakQuery" });
}

function receive(msg) {
  if (!speakSupersedes(shown, msg, floor)) return;
  floor = { from: msg.from, at: msg.at };
  if (msg.on && sameSpeaker(shown, msg) && shown.from === msg.from) {
    // The same speaker, told again: whether a mic drives it may have changed.
    shown.at = msg.at;
    shown.seen = Date.now();
    if (shown.mic !== Boolean(msg.mic)) {
      shown.mic = Boolean(msg.mic);
      shown.level = shown.mic ? 0 : 1;
    }
    return refresh();
  }
  shown = msg.on
    ? { scene: msg.scene, token: msg.token, from: msg.from, at: msg.at, mic: Boolean(msg.mic), level: msg.mic ? 0 : 1, seen: Date.now() }
    : null;
  changed();
}

function changed() {
  refresh();
  Hooks.callAll(HOOKS.speakingChanged, shown ? { scene: shown.scene, token: shown.token } : null);
  barLevel();
  scheduleRender();
}

/**
 * Draw (or take down) the marker for what this client knows now: after a message, a scene change, a
 * token hidden, renamed or deleted, or a change to who may read its name. The overlay decides tag or
 * lane frame by frame as the view moves.
 */
export function refresh() {
  relabelPast();
  if (!shown || !speakingOn()) return overlay.speaking(null);
  // Only a GM may hold the marker. One who left the role or the world takes it with them: read with
  // a player's rights, their speaker's hidden name would show.
  if (!game.users?.get(shown.from)?.isGM) {
    shown = null;
    return changed();
  }
  const doc = game.scenes?.get(shown.scene)?.tokens?.get(shown.token) ?? null;
  if (!doc) return overlay.speaking(null);
  // Who the marker names, read the way this viewer reads a line from that token.
  const who = identityOf({ speaker: { scene: shown.scene, token: shown.token }, author: game.users.get(shown.from) });
  overlay.speaking({
    scene: shown.scene, token: shown.token, from: shown.from, at: shown.at,
    name: who.name, img: who.img, unknown: Boolean(who.unknown), mic: shown.mic, level: shown.mic ? shown.level : 1
  });
}

/**
 * The steel tags of those who spoke before read their names again with the live one: a name hidden,
 * an owner lost or a new stream login in the moment they wait out must not leave the old name up.
 */
function relabelPast() {
  overlay.relabelPast((ring) => {
    const author = game.users?.get(ring.from ?? "");
    const doc = game.scenes?.get(ring.scene)?.tokens?.get(ring.token) ?? null;
    if (!speakingOn() || !author?.isGM || !doc || doc.hidden) return null;
    const who = identityOf({ speaker: { scene: ring.scene, token: ring.token }, author });
    return { name: who.name, unknown: Boolean(who.unknown) };
  });
}

/**
 * The world switched the marker on or off. Off, a GM voicing somebody stops, and every client lets go
 * of what it shows, steel tags included, without waiting for that stop.
 */
export function onSpeakingSetting() {
  if (!speakingOn()) {
    stopSpeaking();
    shown = null;
    overlay.speakingOff();
    changed();
  } else refresh();
  syncMic();
}

/** The world let the stream camera follow the speaker, or stopped it: the camera reframes now. */
export function onSpeakingCameraSetting() {
  Hooks.callAll(HOOKS.speakingChanged, shown ? { scene: shown.scene, token: shown.token } : null);
}

/**
 * This client lost the server, or got it back. Cut off, it may miss a stop, and every other client
 * drops this GM's speaker as soon as the server says they left; so everything here is let go quietly
 * (a stop sent now would only go out late), and on the way back it asks who is speaking.
 */
export function onConnection(connected) {
  if (connected) return askWhoIsSpeaking();
  unwatchRelease();
  press = SPEAK_IDLE;
  setSpeakingOverride(null);
  shown = null;
  floor = null;
  changed();
}

/**
 * A user's role changed, or the user was deleted. A GM made a player stops voicing here; everyone
 * redraws, which also drops a marker whose sender is no longer a GM (`refresh`).
 */
export function onUserChange(user) {
  if (user?.id === game.user?.id && !game.user?.isGM && press.speaker) {
    unwatchRelease();
    press = SPEAK_IDLE;
    setSpeakingOverride(null);
  }
  refresh();
}

/** A GM who leaves takes their speaker with them. */
export function onUserConnected(user, connected) {
  if (connected || !shown || shown.from !== user?.id) return;
  shown = null;
  changed();
}

/** The scene changed under this client. A GM who moves on stops voicing the one they left. */
export function onCanvasReady() {
  if (press.speaker && canvas?.scene?.id !== press.speaker.scene) stopSpeaking();
  refresh();
}

/** A token went away or was hidden: the GM's client ends the marker for everybody; others redraw. */
export function onTokenChange(doc, change, deleted = false) {
  // A rename, or a new actor behind the token, can change who may read the name.
  const relevant = deleted || TOKEN_NAME_KEYS.some((key) => key in (change ?? {}));
  const hit = shown && doc?.id === shown.token && doc.parent?.id === shown.scene;
  if (!hit) {
    // Not the live speaker, but maybe one whose steel tag is still up with the name it had.
    if (relevant) relabelPast();
    return;
  }
  if (press.speaker && sameSpeaker(press.speaker, { scene: doc.parent.id, token: doc.id }) && (deleted || doc.hidden)) {
    stopSpeaking();
    return;
  }
  if (relevant) refresh();
}

/** The token fields that can change the name a viewer reads on a speaking tag. */
const TOKEN_NAME_KEYS = ["hidden", "name", "displayName", "actorId", "actorLink"];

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

/**
 * Keep the marker honest without a stop. The window voicing a speaker says so again every
 * `SPEAKING.renew`; every other client drops a marker it has heard nothing about for
 * `SPEAKING.expire`, which is how a speaker ends when its window closed but the same login is still
 * connected in another (the server reports no departure then, and nobody is left to send a stop).
 */
export function watchSpeaking() {
  clearInterval(pulse);
  pulse = setInterval(() => {
    if (press.speaker && shown?.from === game.user?.id && shown.at === myAt) reannounce();
    else if (shown && Date.now() - (shown.seen ?? 0) > SPEAKING.expire) {
      shown = null;
      changed();
    }
  }, SPEAKING.renew);
}

/** Everything this client holds, let go (the feature switched off, or the world closing). */
export function teardownSpeaking() {
  clearInterval(pulse);
  pulse = 0;
  unwatchRelease();
  unhookLevel?.();
  unhookState?.();
  unhookLevel = unhookState = null;
  closeMic();
  press = SPEAK_IDLE;
  setSpeakingOverride(null);
  shown = null;
  floor = null;
  overlay.speaking(null);
}
