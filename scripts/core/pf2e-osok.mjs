/**
 * One Shot, One Kill (Guns & Gears, sniper's deed).
 *
 * Trigger: "You roll Stealth for initiative." PF2e ships the deed as a
 * toggleable `one-shot-one-kill` roll option in `strike-damage` and a Note on
 * the initiative roll, and arms nothing itself: the player has to remember to
 * tick the toggle. So a Stealth initiative roll ticks it, from two roads:
 * Combat Intro's own roll (it holds the message and posts it later) and any
 * other initiative roll's chat message (the sheet, the tracker), each on one
 * client. Arming is idempotent: a toggle already on is left alone, so the two
 * roads meeting on one roll write once.
 *
 * Pure apart from the actor it is handed; no `game`.
 */

export const OSOK = "one-shot-one-kill";

const list = (v) => (Array.isArray(v) ? v : v ? Array.from(v) : []);

/** The actor's PF2e toggle for the deed: { domain, itemId, checked, … } or null. */
export function osokToggle(actor) {
  for (const [domain, opts] of Object.entries(actor?.synthetics?.toggles ?? {})) {
    const g = opts?.[OSOK];
    if (g && !g.alwaysActive) return { domain, ...g };
  }
  return null;
}

/** Was this check context a Stealth initiative roll? (PF2e's chat flags or a roll's context) */
export function stealthInitiative(ctx) {
  if (!ctx || ctx.type !== "initiative") return false;
  const opts = list(ctx.options), domains = list(ctx.domains);
  return opts.includes("check:statistic:base:stealth") || opts.includes("initiative:stealth") || domains.includes("stealth") || ctx.statistic === "stealth";
}

/** Tick the deed's toggle, if the actor has it and it is off. Returns whether it wrote. */
export async function armOneShot(actor) {
  const g = osokToggle(actor);
  if (!g || g.checked || g.enabled === false || typeof actor?.toggleRollOption !== "function") return false;
  await actor.toggleRollOption(g.domain, OSOK, g.itemId ?? null, true);
  return true;
}
