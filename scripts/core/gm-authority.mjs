/**
 * Which GM is "the GM" — with the stream login left out.
 *
 * The stream login is a user with GM rights whose screen is broadcast to the
 * players (`stream.streamUserId`). Foundry's `game.users.activeGM` picks by role
 * then id, so a full-Gamemaster stream account can become the designated GM,
 * and every dialog, warning and whisper meant for the GM then lands on the
 * broadcast. These helpers answer the questions features actually ask:
 *
 *   - `isStreamLogin(user)`  is this the broadcast account?
 *   - `seesTruth(user)`      a GM who is not the stream login (GM-only UI)
 *   - `authorityGM()`        the one client that writes: the designated GM
 *                            among the GMs who see the truth, falling back to
 *                            Foundry's activeGM only when no other GM is online
 *   - `isAuthority(user)`    is this client that writer?
 *   - `truthGMIds()`         whisper recipients: every GM but the stream login
 *
 * Reads the stream setting directly (no feature import), so it stays
 * importable under plain Node and works whether or not stream is enabled.
 */

import { SUITE_ID } from "./const.mjs";

const STREAM_USER_KEY = "stream.streamUserId";

export function isStreamLogin(user) {
  if (!user?.id) return false;
  try {
    const id = globalThis.game?.settings?.get?.(SUITE_ID, STREAM_USER_KEY);
    return typeof id === "string" && id !== "" && id === user.id;
  } catch {
    return false;
  }
}

/** A GM who is not the stream login. */
export function seesTruth(user = globalThis.game?.user) {
  return !!user?.isGM && !isStreamLogin(user);
}

const byDesignation = (a, b) => (Number(b?.role ?? 0) - Number(a?.role ?? 0)) || String(a?.id ?? "").localeCompare(String(b?.id ?? ""));

/** The designated GM among those who see the truth; Foundry's activeGM only if none is online. */
export function authorityGM() {
  const users = globalThis.game?.users;
  const active = users?.activeGM ?? null;
  if (active && !isStreamLogin(active)) return active;
  const pick = (u) => !!u?.active && !!u?.isGM && !isStreamLogin(u);
  let truth = null;
  if (typeof users?.getDesignatedUser === "function") {
    truth = users.getDesignatedUser(pick);
  } else {
    const list = typeof users?.filter === "function" ? users.filter(pick) : [];
    truth = [...list].sort(byDesignation)[0] ?? null;
  }
  return truth ?? active;
}

/** Is `user` (default: this client) the authority? */
export function isAuthority(user = globalThis.game?.user) {
  if (!user?.id) return false;
  const gm = authorityGM();
  if (gm) return gm.id === user.id;
  // A world with no designated GM in view: trust Foundry's own flag.
  return !!user.isActiveGM && !isStreamLogin(user);
}

/** Every GM but the stream login: the recipients of a GM-only whisper. */
export function truthGMIds() {
  const users = globalThis.game?.users;
  const list = typeof users?.filter === "function" ? users.filter((u) => seesTruth(u)) : [];
  return list.map((u) => u.id);
}
