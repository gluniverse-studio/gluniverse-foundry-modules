/**
 * The env Chat Cards' `readCard` takes, looked up in the world for the stream login: the same
 * functions Chat Cards' own host calls (`chat-cards/env.mjs`), so a Roll Card's Degree, DC, die and
 * Target Rows are what that login's Chat Card says. On the capture client `viewerOf()` is the
 * audience (`viewsAsAudience`): no truth, PF2e's metagame settings as the players have them.
 *
 * It reads the world, so it is the host's half; the reader (`read-card.mjs`) stays pure.
 */

import { SUITE_ID } from "../../../core/const.mjs";
import { areaLinks, summarize } from "../../chat-cards/groups.mjs";
import { FLAGS, ownFlag } from "../../chat-cards/constants.mjs";
import { basicLinkIn, itemOf, opposerOwnedOf, rpModeFor, speakerOf, targetsFor, toolbeltFor, usersOf, viewerOf } from "../../chat-cards/env.mjs";
import { appliedFor } from "../../chat-cards/apply.mjs";
import { sourcesOf } from "../../chat-cards/merge.mjs";

const ROW_TYPES = new Set(["spell-cast", "damage-roll", "attack-roll", "spell-attack-roll"]);

/** The messages the relations are read over: the log as this client has it, read in place (never copied). */
function summaries() {
  return (game.messages?.contents ?? []).filter((m) => m.visible !== false).map((m) => summarize(m._source));
}

/** The area links once per pass: every card the feed refreshes in one pass reads the same log. */
export function linksNow() {
  return areaLinks(summaries());
}

/** Chat Cards' env for `message`, as the stream login would get it. */
export function streamEnvOf(message, links = null) {
  const viewer = viewerOf();
  const item = itemOf(message);
  const turn = ownFlag(message, SUITE_ID, FLAGS.turn);
  const env = {
    viewer,
    users: usersOf(),
    speaker: speakerOf(message),
    item,
    rpMode: rpModeFor(message),
    round: Number.isInteger(turn?.round) ? turn.round : null,
    opposerOwned: opposerOwnedOf(message)
  };
  const type = message.flags?.pf2e?.context?.type ?? (sourcesOf(message) ? "damage-roll" : null);
  if (ROW_TYPES.has(type)) {
    const all = links ?? linksNow();
    const castId = type === "spell-cast" ? message.id : all.of[message.id];
    const linked = castId ? all.casts[castId] : null;
    const toolbelt = type === "damage-roll" ? toolbeltFor(message) : null;
    env.targets = sealPrivateSaves(targetsFor(message, viewer, { linked, applied: type === "damage-roll" ? appliedFor(message.id) : {}, toolbelt }), linked);
    const anchor = linked?.kind === "action" ? game.messages?.get(castId) : null;
    env.basic = !!item?.basic || !!toolbelt?.basic || (anchor ? basicLinkIn(anchor, linked.save?.statistic) : false);
    env.saveDefense = !!item?.save;
  }
  return env;
}

/**
 * A save rolled privately (whispered, or blind) is in this client's log only because the stream login
 * holds GM rights: no player received it. Chat Cards still hands its outcome and total to a row the
 * viewer may not read in full; on the stream that would put a GM's secret save in front of the whole
 * audience. Its row keeps that it was rolled, and nothing of how, as a Toolbelt private save does.
 */
export function sealPrivateSaves(rows, linked) {
  if (!linked?.saves?.length) return rows;
  return rows.map((row) => {
    const save = linked.saves.find((s) => s.token === row.key || (!s.token && s.actor && s.actor === row.actorUuid));
    const msg = save ? game.messages?.get(save.message) : null;
    const secret = !!msg && (msg.blind || (Array.isArray(msg.whisper) && msg.whisper.length > 0));
    return secret && row.save ? { ...row, save: { outcome: null, total: null } } : row;
  });
}
