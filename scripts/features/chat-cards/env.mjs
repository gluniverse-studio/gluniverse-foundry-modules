/**
 * Chat Cards — the facts `readCard` needs, looked up in the world for this viewer.
 *
 * This is the only file that turns Foundry documents into the plain env `read.mjs` takes. Names go
 * through Roleplay Chat's `identityOf`, which is the stream roll cards' rule, so a creature whose name
 * the table cannot see is "Unknown" on a Chat Card exactly as it is in a bubble and on the stream.
 */

import { SUITE_ID } from "../../core/const.mjs";
import { rpModeOf } from "../../core/rp-mode.mjs";
import { seesTruth } from "../pf2e-odds/view.mjs";
import { metagame } from "../pf2e-odds/observe.mjs";
import { identityOf, viewsAsAudience } from "../roleplay-chat/identity.mjs";
import { isBoss } from "../pf2e-variant-rules/boss/profile.mjs";
import { FLAGS, ownFlag } from "./constants.mjs";

const D = () => globalThis.CONST?.TOKEN_DISPOSITIONS ?? { SECRET: -2, HOSTILE: -1, NEUTRAL: 0, FRIENDLY: 1 };

/** The viewer: the truth is a GM who is not the stream login (pf2e-odds' rule, never `isGM`). */
export function viewerOf(user = game.user) {
  return {
    id: user?.id ?? null,
    isGM: !!user?.isGM && !viewsAsAudience(),
    truth: seesTruth(user),
    metagame: { results: metagame("results"), dcs: metagame("dcs"), breakdowns: metagame("breakdowns") }
  };
}

export function usersOf() {
  const out = {};
  for (const u of game.users ?? []) out[u.id] = { name: u.name, isGM: !!u.isGM };
  return out;
}

/** A medallion kind for a token: the Cutline rail's set. */
export function medalKind(tokenDoc, actor, { unknown = false } = {}) {
  if (unknown) return "secret";
  try { if (actor && isBoss(actor)) return "boss"; } catch { /* the variant rules may be absent */ }
  const d = tokenDoc?.disposition ?? (actor?.hasPlayerOwner ? D().FRIENDLY : null);
  if (d === D().SECRET) return "secret";
  if (d === D().FRIENDLY) return "friendly";
  if (d === D().HOSTILE) return "hostile";
  return "neutral";
}

const tokenImg = (tokenDoc, actor) => tokenDoc?.texture?.src || actor?.prototypeToken?.texture?.src || actor?.img || null;

/** The speaker as this viewer may see them. */
export function speakerOf(message) {
  const who = identityOf(message);
  const actor = who.tokenDoc?.actor ?? message?.actor ?? null;
  return {
    name: who.name,
    img: who.narrator ? null : (tokenImg(who.tokenDoc, actor) ?? who.img),
    kind: who.narrator ? "neutral" : medalKind(who.tokenDoc, actor, { unknown: who.unknown }),
    owned: !!actor?.isOwner,
    narrator: !!who.narrator
  };
}

/** PF2e's action cost as the identity line prints it: 1–3, "reaction", "free" or null. */
function actionsOf(item) {
  const sys = item?.system ?? {};
  const type = sys.actionType?.value;
  if (type === "reaction" || type === "free") return type;
  const cast = sys.time?.value;
  if (typeof cast === "string") {
    if (/^[123]$/.test(cast)) return Number(cast);
    if (cast === "reaction" || cast === "free") return cast;
  }
  const n = Number(sys.actions?.value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** The message's origin item, resolved. */
export function itemOf(message) {
  let item = null;
  try { item = message?.item ?? null; } catch { item = null; }
  if (!item) {
    const uuid = message?.flags?.pf2e?.origin?.uuid;
    try { item = uuid ? fromUuidSync(uuid) : null; } catch { item = null; }
  }
  if (!item) return null;
  const traits = [...(item.system?.traits?.value ?? [])];
  const rank = Number.isFinite(Number(message?.flags?.pf2e?.origin?.castRank)) ? Number(message.flags.pf2e.origin.castRank)
    : item.type === "spell" ? (item.rank ?? null) : null;
  return {
    name: item.name ?? "",
    img: item.img ?? null,
    type: item.type ?? null,
    actions: actionsOf(item),
    rank,
    level: item.level ?? null,
    traits,
    basic: !!item.system?.defense?.save?.basic,
    save: item.system?.defense?.save?.statistic ?? null
  };
}

/** A token document from a uuid, if it still exists. */
function tokenFrom(uuid) {
  try { const doc = uuid ? fromUuidSync(uuid) : null; return doc?.documentName === "Token" ? doc : null; } catch { return null; }
}

/** May this viewer see this token on the map? A hidden token is the GM's alone. */
function visibleTo(tokenDoc, viewer) {
  if (!tokenDoc) return false;
  if (viewer.truth) return true;
  return !tokenDoc.hidden;
}

/** One Target Row's facts for a token, as this viewer may see them. */
export function targetOf(tokenDoc, viewer) {
  const actor = tokenDoc.actor ?? null;
  const pseudo = { speaker: { token: tokenDoc.id, scene: tokenDoc.parent?.id, actor: actor?.id, alias: tokenDoc.name }, author: game.user, flags: {} };
  let name = tokenDoc.name;
  let unknown = false;
  try {
    const who = identityOf({ ...pseudo, author: game.users?.activeGM ?? game.user });
    name = who.name;
    unknown = who.unknown;
  } catch { /* keep the token name */ }
  if (!viewer.truth && game.system?.id === "pf2e" && tokenDoc.playersCanSeeName === false && !actor?.hasPlayerOwner) {
    name = game.i18n.localize("GLRP.unknown");
    unknown = true;
  }
  return {
    key: tokenDoc.uuid,
    name,
    img: tokenImg(tokenDoc, actor),
    kind: medalKind(tokenDoc, actor, { unknown }),
    owned: !!actor?.isOwner,
    actorUuid: actor?.uuid ?? null,
    gone: !tokenDoc.parent || tokenDoc.parent.id !== canvas?.scene?.id
  };
}

/** The targets recorded on a message: our flag first, PF2e's single context target as a fallback. */
export function recordedTargets(message) {
  const own = ownFlag(message, SUITE_ID, FLAGS.targets);
  if (Array.isArray(own) && own.length) return own.map((t) => t?.token).filter(Boolean);
  const one = message?.flags?.pf2e?.context?.target?.token;
  return one ? [one] : [];
}

/**
 * The Target Rows for a card. `linked` is the area's saves (`groups.mjs` areaLinks) when the card is
 * part of one, `applied` the damage already applied from this card by row key.
 */
export function targetsFor(message, viewer, { linked = null, applied = {} } = {}) {
  const uuids = new Set(recordedTargets(message));
  for (const s of linked?.saves ?? []) if (s.token) uuids.add(s.token);
  const rows = [];
  for (const uuid of uuids) {
    const tokenDoc = tokenFrom(uuid);
    if (!tokenDoc || !visibleTo(tokenDoc, viewer)) continue;
    const row = targetOf(tokenDoc, viewer);
    const save = linked?.saves?.find((s) => s.token === uuid) ?? null;
    if (save) {
      const msg = game.messages?.get(save.message);
      const roll = msg?.rolls?.[0];
      row.save = { outcome: save.outcome, total: Number.isFinite(roll?.total) ? roll.total : null };
    }
    if (applied[uuid]) row.applied = applied[uuid];
    rows.push(row);
  }
  return rows;
}

export const rpModeFor = (message) => rpModeOf(message?.flags);
