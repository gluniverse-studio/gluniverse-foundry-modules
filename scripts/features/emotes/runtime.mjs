/**
 * Emotes: showing one, and answering a line with one.
 *
 * Shown at somebody, an emote is a socket message and nothing is kept. Foundry's server says who
 * sent it, and every receiver holds them to their own people and to one a second. For a token the
 * GM has hidden it goes to the GMs alone, so no player's browser ever has it.
 *
 * An answer is kept on the message (`flags…em.a.<user>`), written by the one GM who is the
 * authority, because nobody else may change a line that isn't theirs. It is as private as the line.
 */
import { SUITE_ID, warn } from "../../core/const.mjs";
import { authorityGM, isAuthority, isStreamLogin, seesTruth, truthGMIds } from "../../core/gm-authority.mjs";
import { rpModeOf } from "../../core/rp-mode.mjs";
import { emitSocket, onSocket } from "../../core/socket.mjs";
import { isEmote } from "../../core/emotes.mjs";
import { FEATURE_ID, HOOK, SETTINGS, TIMES } from "./constants.mjs";
import { answersOf, cleanMessage, mayAnswer, useRecent } from "./model.mjs";
import { clear, show as showHere } from "./at.mjs";
import { isHidden, mayBe, me } from "./who.mjs";

export const setting = (k, d) => { try { return game.settings.get(SUITE_ID, k); } catch { return d; } };
export const resting = () => setting(SETTINGS.rest, false) === true;
const onThisScreen = () => (isStreamLogin(game.user) ? setting(SETTINGS.stream, true) : setting(SETTINGS.show, true)) && !resting();

const last = new Map(); // user → when their last one came
const tooSoon = (user, ms) => { const now = performance.now(); if (now - (last.get(user) ?? -1e9) < ms) return true; last.set(user, now); return false; };

/** The line that an emote now would answer: the last one said, done or told that this user can read. */
let heard = null;
export function onLine(message) {
  const mode = rpModeOf(message.flags);
  // What somebody thinks, nobody has heard: an emote never goes to it by itself.
  if (!["say", "do", "narrator"].includes(mode) || !message.isContentVisible || message.author?.id === game.user.id) return;
  heard = { id: message.id, at: performance.now() };
}

/** Show one, as whoever this client is. `line`: answer that message with it. Returns false if nobody can. */
export function show(slug, { line = null } = {}) {
  if (!isEmote(slug) || isStreamLogin(game.user)) return false;
  const w = me();
  if (!w) { ui.notifications.warn(game.i18n.localize(game.user.isGM ? "GLEM.noFaceGM" : "GLEM.noFace")); return false; }
  if (resting()) { ui.notifications.info(game.i18n.localize("GLEM.resting")); return false; }
  if (!line && tooSoon(game.user.id, TIMES.apart)) return true;
  game.settings.set(SUITE_ID, SETTINGS.recent, useRecent(setting(SETTINGS.recent, []), slug, Date.now()));
  if (line) { answer(line, slug, w); return true; }
  const to = isHidden(w) ? truthGMIds() : game.users.filter((u) => u.active && (!isStreamLogin(u) || setting(SETTINGS.stream, true))).map((u) => u.id);
  const others = to.filter((id) => id !== game.user.id);
  if (others.length) emitSocket(FEATURE_ID, { t: "show", s: slug, ...w }, { recipients: others });
  if (onThisScreen()) showHere(w, slug, game.user);
  if (heard && performance.now() - heard.at < TIMES.answers && !isHidden(w)) answer(heard.id, slug, w, { keep: true });
  return true;
}

/** Answer a line with one, or take one's own back: pressing the same again. `keep`: never take back. */
export function answer(id, slug, w = me(), { keep = false } = {}) {
  const message = game.messages.get(id);
  if (!message || !w) return;
  if (isHidden(w)) { ui.notifications.info(game.i18n.localize("GLEM.hiddenAnswer")); return; }
  const mine = answersOf(message.flags).find((a) => a.user === game.user.id)?.s ?? null;
  if (keep && mine === slug) return;
  if (resting() && mine !== slug) { if (!keep) ui.notifications.info(game.i18n.localize("GLEM.resting")); return; }
  const msg = { t: "answer", id, s: mine === slug ? null : slug, ...w };
  if (isAuthority()) return void write(msg, game.user);
  const gm = authorityGM();
  if (!gm?.active) { if (!keep) ui.notifications.warn(game.i18n.localize("GLEM.noGM")); return; }
  emitSocket(FEATURE_ID, msg, { recipients: [gm.id] });
}

async function write({ id, s, scene, token, actor }, user) {
  const message = game.messages.get(id);
  if (!message || !mayAnswer({ whisper: (message.whisper ?? []).map((u) => u?.id ?? u), blind: message.blind, authorId: message.author?.id }, user)) return;
  if (s && resting()) return;
  if (s && !mayBe({ scene, token, actor }, user)) return;
  if (isHidden({ scene, token })) return;
  await message.update({ [`flags.${SUITE_ID}.em.a.${user.id}`]: s ? { s, scene, token, actor } : null }).catch((e) => warn("emotes | answer", e));
}

function receive(raw, _claimed, { attested }) {
  const user = attested ? game.users.get(attested) : null;
  const msg = cleanMessage(raw);
  if (!user || !msg || isStreamLogin(user)) return;
  if (msg.t === "answer") { if (isAuthority() && !tooSoon(`a:${user.id}`, 150)) write(msg, user); return; }
  if (!mayBe(msg, user) || (isHidden(msg) && !seesTruth()) || !onThisScreen() || tooSoon(user.id, TIMES.apartHeard)) return;
  showHere(msg, msg.s, user);
}

export function onRest() { if (resting()) clear(); Hooks.callAll(HOOK); }
export function start() {
  onSocket(FEATURE_ID, receive);
  Hooks.on("createChatMessage", onLine);
  Hooks.on("canvasTearDown", clear);
}
