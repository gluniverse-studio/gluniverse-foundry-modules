/**
 * PF2e's Treat Wounds and Battle Medicine — the rules every surface reads.
 *
 * Pure and dependency-free (plain data in, plain data out), so the check
 * tools and the tests load it under plain Node. The glue that writes is
 * features/pf2e-rail/medicine.mjs; the seam it rides is core/pf2e-treat-seam.mjs.
 *
 * What PF2e 8.7.2 states and does not automate (verified against its packs):
 *
 *   Battle Medicine   "The target is then immune to your Battle Medicine for
 *                     1 day" — after any attempt, success or not, and only to
 *                     THIS healer. PF2e's card links the effect
 *                     (`feat-effects` 2XEYQNZTCGpdkyR6, 1 day) and leaves the
 *                     drag to the table.
 *   Treat Wounds      "The target is then temporarily immune to Treat Wounds
 *                     actions for 1 hour" — to anyone's, after any attempt
 *                     (`feat-effects` Lb4q2bBAgxamtix5, 1 hour).
 *   Continual Recovery (the healer's) — the patient of YOUR Treat Wounds is
 *                     immune for 10 minutes instead.
 *   Godless Healing, Robust Health (the patient's) — Battle Medicine on you
 *                     leaves you immune for 1 hour instead of 1 day.
 *   Shielded Recovery (the healer's) — Battle Medicine on an ally while
 *                     wielding a shield gives them Effect: Shielded Recovery
 *                     (feat-effects KOVUFiN6nkttuiRb), which PF2e only links.
 *   Robust Health, Godless Healing also add Hit Points to the healing: PF2e
 *                     applies those itself (`healing-received`), on Apply.
 *   Medic Dedication  NOT a shorter immunity: once per day (once per hour at
 *                     master Medicine) you may use Battle Medicine on a
 *                     creature already immune to it. Its healing bonus is
 *                     5 / 10 / 15 HP at DC 20 / 30 / 40.
 *
 * A feat is matched by its slug, or by the slug with a reprint tag after it
 * (`medic-dedication-ff`, which a world on Flatfinder's compendium carries):
 * PF2e's own `CheckFeat` reads the exact slug only, so it misses those.
 */

/** PF2e's own effects, by uuid and slug. */
export const BM_EFFECT = Object.freeze({ uuid: "Compendium.pf2e.feat-effects.Item.2XEYQNZTCGpdkyR6", slug: "effect-battle-medicine-immunity" });
export const TW_EFFECT = Object.freeze({ uuid: "Compendium.pf2e.feat-effects.Item.Lb4q2bBAgxamtix5", slug: "effect-treat-wounds-immunity" });
/** Shielded Recovery's effect: +1 circumstance to AC and Reflex until the start of the healer's next turn. */
export const SR_EFFECT = Object.freeze({ uuid: "Compendium.pf2e.feat-effects.Item.KOVUFiN6nkttuiRb", slug: "effect-shielded-recovery" });
/** The suite's marks on an effect it wrote: `{ healer: actorId, message: id }`. */
export const MED_FLAG = "med.immunity";
/** Breath and Blood's own Battle Medicine mark (breath-and-blood/medicine.mjs). */
const BAB_HEALER = "bmHealer";
/** The mark a Medic Dedication healer carries once they treated an immune patient. */
export const BYPASS_SLUG = "gl-medic-immune-treated";

export const RANKS = Object.freeze(["untrained", "trained", "expert", "master", "legendary"]);
/** PF2e's printed Treat Wounds: DC and the Hit Points the DC adds, by rank 1-4. */
export const PF2E_TREAT = Object.freeze({ 1: { dc: 15, add: 0 }, 2: { dc: 20, add: 10 }, 3: { dc: 30, add: 30 }, 4: { dc: 40, add: 50 } });

const list = (v) => (Array.isArray(v) ? v : v ? Array.from(v) : []);
const int = (v, d = 0) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) ? n : d; };
const slugOf = (i) => i?.slug ?? i?.system?.slug ?? null;
const itemsOf = (actor) => list(actor?.items?.contents ?? actor?.items);
const effectsOf = (actor) => list(actor?.itemTypes?.effect ?? itemsOf(actor).filter((i) => i?.type === "effect"));

/** A feat slug, or a reprint of it (`<slug>-ff`, `<slug>-xx`). */
export const featMatches = (slug, want) => typeof slug === "string" && (slug === want || new RegExp(`^${want}-[a-z]{1,4}$`).test(slug));
export const hasFeat = (actor, want) => itemsOf(actor).some((i) => (i?.type === "feat" || i?.type === "action") && featMatches(slugOf(i), want));

/** The actor's Medicine rank, 0-4. */
export const medicineRank = (actor) => int(actor?.skills?.medicine?.rank ?? actor?.system?.skills?.medicine?.rank, 0);

/** An effect still running. PF2e answers `isExpired`; a plain fixture has none. */
const live = (e) => !!e && !e.isExpired && e.system?.expired !== true;
/** The suite's mark on an effect, read whichever shape the flag was stored in. */
export function medMark(e, suite) {
  const f = e?.flags?.[suite];
  return f?.[MED_FLAG] ?? f?.med?.immunity ?? null;
}

/**
 * Is `patient` immune to `healer`'s Battle Medicine? The effect PF2e links, or
 * Breath and Blood's own. An effect this suite wrote names its healer; one a
 * player dragged from the card names its origin (`system.context.origin`) or
 * nobody, and an unattributed one is read as immune to everyone (the table
 * dragged it on for a reason). Returns the effect, or null.
 */
export function bmImmunity(patient, healer, { suite = "gluniverse-foundry-modules" } = {}) {
  const id = healer?.id ?? null, uuid = healer?.uuid ?? null;
  for (const e of effectsOf(patient)) {
    if (!live(e)) continue;
    const bab = e.flags?.[suite]?.bab?.[BAB_HEALER];
    if (bab) { if (bab === id) return e; continue; }
    if (slugOf(e) !== BM_EFFECT.slug) continue;
    const mark = medMark(e, suite);
    /* by uuid first: two unlinked tokens of one creature share an actor id */
    if (mark?.uuid) { if (mark.uuid === uuid) return e; continue; }
    if (mark?.healer) { if (mark.healer === id) return e; continue; }
    const origin = e.system?.context?.origin?.actor ?? null;
    if (origin && uuid && origin !== uuid) continue;
    return e;
  }
  return null;
}

/** Is `patient` immune to Treat Wounds (anyone's)? The effect, or null. */
export const twImmunity = (patient) => effectsOf(patient).find((e) => live(e) && slugOf(e) === TW_EFFECT.slug) ?? null;

/** How many patients one Treat Wounds check treats: one, or Ward Medic's two, four and eight at expert, master and legendary. */
export function treatCap(healer) {
  if (!hasFeat(healer, "ward-medic")) return 1;
  const r = medicineRank(healer);
  return r >= 4 ? 8 : r >= 3 ? 4 : r >= 2 ? 2 : 1;
}

/** How long Battle Medicine leaves `patient` immune: a day, an hour with Godless Healing or Robust Health. */
export const bmDuration = (patient) => (hasFeat(patient, "godless-healing") || hasFeat(patient, "robust-health") ? { value: 1, unit: "hours" } : { value: 1, unit: "days" });
/** How long `healer`'s Treat Wounds leaves a patient immune: an hour, ten minutes with Continual Recovery. */
export const twDuration = (healer) => (hasFeat(healer, "continual-recovery") ? { value: 10, unit: "minutes" } : { value: 1, unit: "hours" });

/**
 * Medic Dedication's "use Battle Medicine on a creature that's temporarily
 * immune": null without the dedication, else `{ per, ready }` — once per day,
 * once per hour at master Medicine — `ready` false while its mark is on the
 * healer.
 */
export function medicBypass(healer) {
  if (!hasFeat(healer, "medic-dedication")) return null;
  const per = medicineRank(healer) >= 3 ? "hour" : "day";
  const used = effectsOf(healer).some((e) => live(e) && slugOf(e) === BYPASS_SLUG);
  return { per, ready: !used };
}
export const bypassDuration = (bypass) => (bypass?.per === "hour" ? { value: 1, unit: "hours" } : { value: 1, unit: "days" });

/**
 * Where a patient stands with this healer's Battle Medicine:
 *   "ready"   not immune
 *   "bypass"  immune, and the healer's Medic Dedication can treat them anyway
 *   "immune"  immune, and nothing lets this healer treat them
 */
export function bmState(patient, healer, opts = {}) {
  if (!bmImmunity(patient, healer, opts)) return "ready";
  return medicBypass(healer)?.ready ? "bypass" : "immune";
}

/** Does `healer`'s Battle Medicine on `patient` give Shielded Recovery's bonus (the feat, a shield in hand, an ally)? */
export const shieldedRecovery = (healer, patient) => !!healer && !!patient && patient.id !== healer.id && hasFeat(healer, "shielded-recovery") && !!(healer.heldShield ?? healer.attributes?.shield?.itemId);

/** Medic Dedication's healing bonus at a rank (PF2e: `(rank − 1) × 5`, from expert). */
export const medicBonus = (rank) => Math.max(0, (int(rank, 1) - 1) * 5);

/**
 * PF2e's own Treat Wounds by rank, as `treatWoundsMacroCallback` rolls it:
 * 2d8 (4d8 on a critical success), d10s with Magic Hands, plus the DC's added
 * Hit Points, Medic Dedication's bonus and, with Magic Hands, the level.
 * One row per rank the healer holds (1 to `rank`).
 */
export function pf2eTreatRows({ rank = 1, medic = false, magicHands = false, level = 0 } = {}) {
  const top = Math.max(0, Math.min(4, int(rank, 0)));
  return Array.from({ length: top }, (_, i) => {
    const r = i + 1, die = magicHands ? "d10" : "d8";
    const add = PF2E_TREAT[r].add + (medic ? medicBonus(r) : 0) + (magicHands ? Math.max(0, int(level)) : 0);
    const tail = add > 0 ? `+${add}` : "";
    return { rank: r, key: RANKS[r], dc: PF2E_TREAT[r].dc, formula: `2${die}${tail}`, critical: `4${die}${tail}` };
  });
}

/** The chance a d20 check at `mod` meets `dc` or better (success or critical success), natural steps included. */
export function successChance(mod, dc) {
  if (!Number.isFinite(mod) || !Number.isFinite(dc)) return null;
  let n = 0;
  for (let face = 1; face <= 20; face++) {
    const delta = face + mod - dc;
    let d = delta >= 10 ? 3 : delta >= 0 ? 2 : delta <= -10 ? 0 : 1;
    if (face === 20) d = Math.min(3, d + 1);
    if (face === 1) d = Math.max(0, d - 1);
    if (d >= 2) n++;
  }
  return n / 20;
}

/**
 * The rank a one-press Battle Medicine rolls at when nobody picked one: the
 * highest DC the healer meets at least half the time, else the lowest. A
 * critical failure costs the same at every DC, so this is the most healing a
 * press can be expected to buy without making failure the likelier outcome.
 */
export function pickRank(rows, mod) {
  const rs = list(rows).filter(Boolean);
  if (!rs.length) return null;
  const ok = rs.filter((r) => (successChance(mod, r.dc) ?? 0) >= 0.5);
  return (ok.length ? ok[ok.length - 1] : rs[0]).rank;
}

/**
 * The Hit Points a patient's own feats add to Battle Medicine and Treat Wounds
 * (Robust Health's level, Godless Healing's 5): the `healing-received`
 * modifiers PF2e's `applyDamage` adds when the healing is applied, read off
 * the patient's synthetics with the two actions' roll options. PF2e applies
 * them itself (and Trueworld scales Robust Health's level to its Level Bonus);
 * this only says what they come to, for the HUD. Typed bonuses keep the
 * highest of each type, as PF2e stacks them. `{ value, labels }`, or null.
 */
export function healingBonus(patient, { battle = true } = {}) {
  const test = new Set(battle ? ["action:battle-medicine", "action:treat-wounds"] : ["action:treat-wounds"]);
  const best = new Map();
  let untyped = 0;
  const labels = [];
  for (const d of list(patient?.synthetics?.modifiers?.["healing-received"])) {
    let m = null;
    try { m = typeof d === "function" ? d({ test }) : d; } catch { m = null; }
    if (!m || m.enabled === false || m.ignored === true || m.critical === true) continue;
    if (typeof m.predicate?.test === "function" && !m.predicate.test(test)) continue;
    const v = Number(m.modifier ?? m.value);
    if (!Number.isFinite(v) || v === 0) continue;
    const type = m.type ?? "untyped";
    if (type === "untyped") { untyped += v; labels.push(m.label ?? m.slug ?? ""); continue; }
    const cur = best.get(type);
    if (!cur || v > cur.v) best.set(type, { v, label: m.label ?? m.slug ?? "" });
  }
  for (const { label } of best.values()) labels.push(label);
  const value = untyped + [...best.values()].reduce((a, b) => a + b.v, 0);
  return value ? { value, labels: labels.filter(Boolean) } : null;
}

/** Does a check's roll-option list say Battle Medicine? */
export const isBattleMedicine = (options) => list(options).includes("action:battle-medicine");
