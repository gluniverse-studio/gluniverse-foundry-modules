/**
 * Chat Cards — PF2e Toolbelt's Target Helper, read. Pure: no `game`, no DOM.
 *
 * Beside Toolbelt, a save called for by a damage card is often rolled from Toolbelt's own rows, and
 * Toolbelt posts no message for it: the result lives only in its flag on the damage message
 * (`flags["pf2e-toolbelt"].targetHelper.saveVariants.null.saves[tokenId]`, Toolbelt 3.6x). A Target
 * Row that read only save messages would wait forever on a save the table can see was rolled. So the
 * rows read Toolbelt's saves too, and Toolbelt's own rows stand down under ours (the sheet hides them
 * where a card draws Target Rows).
 */

import { TOOLBELT_ID } from "./merge.mjs";

const SAVES = ["fortitude", "reflex", "will"];
const DEGREES = ["criticalSuccess", "success", "failure", "criticalFailure"];

/**
 * What Toolbelt's Target Helper says about a message's save:
 * `{ statistic, dc, basic, targets: [tokenUuid], saves: { [tokenId]: { outcome, total, private } } }`,
 * or null when it tracks no save there. Anything that does not read as Toolbelt's shape is dropped.
 */
export function toolbeltSaves(message) {
  const th = message?.flags?.[TOOLBELT_ID]?.targetHelper;
  const variant = th?.saveVariants?.null;
  if (!variant || typeof variant !== "object") return null;
  const saves = {};
  for (const [id, s] of Object.entries(variant.saves ?? {})) {
    if (!s || typeof s !== "object" || !DEGREES.includes(s.success)) continue;
    saves[id] = { outcome: s.success, total: Number.isFinite(s.value) ? s.value : null, private: !!s.private };
  }
  const dc = Number(variant.dc);
  return {
    statistic: SAVES.includes(variant.statistic) ? variant.statistic : null,
    dc: Number.isFinite(dc) ? dc : null,
    basic: !!variant.basic,
    targets: (Array.isArray(th.targets) ? th.targets : []).filter((u) => typeof u === "string" && u),
    saves
  };
}
