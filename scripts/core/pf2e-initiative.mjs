import { warn } from "./const.mjs";
import { osokToggle } from "./pf2e-osok.mjs";

/** Every statistic a creature may roll initiative with: Perception, then skills and lores. */
export function statisticsOf(actor) {
  if (!actor) return [];
  const out = [];
  const perception = actor.perception;
  /* One Shot, One Kill rides Stealth: its chip carries the deed's mark (core/pf2e-osok.mjs) */
  const deed = !!osokToggle(actor);
  if (perception) out.push({ slug: "perception", label: perception.label ?? "Perception", mod: initiativeMod(actor, "perception") });
  for (const [slug, skill] of Object.entries(actor.skills ?? {})) {
    if (!skill) continue;
    out.push({ slug, label: skill.label ?? slug, mod: initiativeMod(actor, slug), ...(deed && slug === "stealth" ? { deed: true } : {}) });
  }
  return out;
}

/** The statistic PF2e itself would use (the sheet's initiative selector). */
export function defaultStatistic(actor) {
  return actor?.system?.initiative?.statistic || actor?.initiative?.statistic?.base?.slug || "perception";
}

/** A fresh ActorInitiative for `slug`, or null. */
export function initiativeFor(actor, slug) {
  const Ctor = actor?.initiative?.constructor;
  if (!Ctor) return null;
  try {
    return new Ctor(actor, { statistic: slug, tiebreakPriority: actor.initiative.tiebreakPriority });
  } catch (e) {
    warn(`pf2e: no initiative statistic "${slug}" on ${actor?.name}`, e);
    return null;
  }
}

function initiativeMod(actor, slug) {
  const init = initiativeFor(actor, slug);
  const mod = init?.statistic?.check?.mod;
  return Number.isFinite(mod) ? mod : 0;
}
