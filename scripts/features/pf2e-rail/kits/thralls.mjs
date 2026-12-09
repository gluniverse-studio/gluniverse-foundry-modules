/**
 * PF2e HUD — the necromancer's thralls: the model of the
 * first dedication tab (kits/dedication.mjs). Pure: no world, canvas or UI.
 *
 * PF2e models nothing about a thrall: no actor, token, effect or count. What
 * its packs do say (PF2e 8.7.2, Pathfinder Impossible Magic), and all this
 * file relies on:
 *
 *   Necromancer Dedication  "Once per turn you can use a single action to
 *                           create a single thrall within 30 feet." (the
 *                           concentrate, manipulate, necromancer, occult and
 *                           thrall traits), and Command a Thrall.
 *   Create Thrall           cantrip, 1 action, range 30 feet, duration
 *                           1 minute: "create 2 thralls in unoccupied squares
 *                           within range or create 1 thrall and immediately
 *                           Command that Thrall".
 *   Command a Thrall        1 action: the thrall Crawls, Drops Prone,
 *                           Escapes, Interacts, Stands, Strides or Strikes;
 *                           Escape uses the caster's spell attack and MAP.
 *   Muscle Barrier          focus spell, 2 actions, range 30 feet, target
 *                           1 of your thralls: it is destroyed, and a willing
 *                           creature within 15 feet of it gains 10 temporary
 *                           Hit Points per rank (Spell Effect: Muscle Barrier,
 *                           `@item.level*10`) and +1 status to Athletics.
 *
 * The thrall trait itself (Impossible Magic p. 31, the owner's confirmed
 * reading, 2026-12-10): a level −1 mindless undead with 1 Hit Point, immune
 * to bleed, death effects, disease, mental and poison, Speed 15 feet, Small
 * or Medium as chosen when it is made, in an unoccupied space. It
 * automatically fails every check and every check against it automatically
 * succeeds, so it has NO AC or saves to derive: `THRALL_TRAIT` is all the
 * world NPC carries, and nothing on it follows the caster. Its Strike is the
 * caster's: a melee unarmed Strike at the caster's spell attack modifier and
 * multiple attack penalty, 1d6 bludgeoning, piercing or slashing, +1d6 at
 * 5th level and every 4 levels after (`strikeDice`); its Escape is the
 * caster's spell attack and MAP too. No maximum number, no leash.
 *
 * The live thralls are tokens of one world NPC per caster, each carrying
 * `THRALL_FLAG` ({ owner, at, until, via }) in world time; the host hands
 * them here as plain rows.
 */

/** On a thrall token: who raised it and when its minute ends (world time, s). */
export const THRALL_FLAG = "ph.thrall";
/** On the world NPC the tokens are made from: the caster's uuid. */
export const THRALL_OF = "ph.thrallOf";
/** The suite folder the NPCs are kept in. */
export const THRALL_FOLDER = "GLUniverse: Thralls";

/** The thrall trait's fixed statistics (the rule, the same for every
 *  caster): what the world NPC is made with, and nothing else. */
export const THRALL_TRAIT = Object.freeze({
  level: -1, hp: 1, speed: 15,
  immune: Object.freeze(["bleed", "death-effects", "disease", "mental", "poison"]),
  traits: Object.freeze(["mindless", "thrall", "undead"]),
});
/** Medium on a click, Small on a Shift-click (PF2e's token scale for Small). */
export const THRALL_SIZES = Object.freeze({ med: { scale: 1 }, sm: { scale: 0.8 } });
/** Command a Thrall's seven verbs, each PF2e's own action (actions pack);
 *  Strike has no action item: it is the caster's roll. */
export const COMMAND_VERBS = Object.freeze([
  ["stride", "Compendium.pf2e.actionspf2e.Item.Bcxarzksqt9ezrs6"],
  ["strike", null],
  ["escape", "Compendium.pf2e.actionspf2e.Item.SkZAQRkLLkmBQNB9"],
  ["crawl", "Compendium.pf2e.actionspf2e.Item.Tj055UcNm6UEgtCg"],
  ["drop-prone", "Compendium.pf2e.actionspf2e.Item.HYNhdaPtF1QmQbR3"],
  ["interact", "Compendium.pf2e.actionspf2e.Item.pvQ5rY2zrtPI614F"],
  ["stand", "Compendium.pf2e.actionspf2e.Item.OdIUybJ3ddfL7wzj"],
]);
/** Command verbs that roll from the caster (spell attack, MAP). */
export const ROLLED_VERBS = Object.freeze(["strike", "escape"]);
/** The Strike's damage types, the player's pick. */
export const STRIKE_TYPES = Object.freeze(["bludgeoning", "piercing", "slashing"]);
/** The thrall's unarmed Strike is not agile: −5 / −10. */
export const MAP_STEP = 5;

export const RAISE_RANGE = 30;
export const BARRIER_REACH = 15;
/** A thrall's minute, and a round of it, in world seconds. */
export const MINUTE = 60;
export const ROUND = 6;
/** The muscle barrier's effect (spell-effects), at the spell's rank. */
export const BARRIER_EFFECT = "Compendium.pf2e.spell-effects.Item.MfwP114GZ1Vn8aDL";
/** Command a Thrall, which PF2e has in its actions pack but grants nobody. */
export const COMMAND_UUID = "Compendium.pf2e.actionspf2e.Item.Gja1hFvwLUVkcQC9";

/** The beats, as fractions of one length each (the stylesheet reads the
 *  lengths as --gl-d-* tokens; nothing here is a raw duration). `raise` and
 *  `barrier` are the long forms a press on this rail answers; `seat`,
 *  `spend` and `end` the gauge's short forms for a change from anywhere. */
export const THRALL_BEAT = Object.freeze({
  /* --gl-d-splash (720 ms): the pip climbs out of the floor on the cut
     (0..rise), the tab's slab lifts its card (open), the minute rolls in
     (roll), the card folds back into the tab (fold..1) */
  raise: { token: "--gl-d-splash", ms: 720, rise: 0.32, open: 0.18, roll: 0.42, fold: 0.7 },
  /* --gl-d-splash: the pip splits on the cut (split), its halves are drawn
     off towards the barrier card (pull), which stamps the temporary Hit
     Points (stamp) and folds (fold..1) */
  barrier: { token: "--gl-d-splash", ms: 720, split: 0.22, pull: 0.45, stamp: 0.55, fold: 0.74 },
  seat: { token: "--gl-d-move", ms: 420 },
  spend: { token: "--gl-d-move", ms: 420 },
  end: { token: "--gl-d-brisk", ms: 260 },
});

const list = (v) => (Array.isArray(v) ? v : v ? Array.from(v) : []);
const num = (v, d = null) => (v === null || v === undefined || v === "" || !Number.isFinite(+v) ? d : +v);
const itemsOf = (actor) => list(actor?.items?.contents ?? actor?.items);
const slugOf = (i) => i?.slug ?? i?.system?.slug ?? null;
const bySlug = (actor, slug, type = null) => itemsOf(actor).find((i) => slugOf(i) === slug && (!type || i.type === type)) ?? null;
const costOf = (i) => {
  const t = i?.system?.actionType?.value;
  if (t === "free") return "f";
  if (t === "reaction") return "r";
  if (t === "action") return num(i.system?.actions?.value, 1);
  const time = String(i?.system?.time?.value ?? "");
  return /^[123]$/.test(time) ? +time : time === "free" ? "f" : time === "reaction" ? "r" : null;
};

/** The spellcasting a thrall's Strike and Escape roll from: the entry that
 *  holds Create Thrall, else the first occult entry, else the first. */
export function casterOf(actor) {
  const entries = list(actor?.spellcasting?.contents ?? actor?.spellcasting).filter((e) => e && e.statistic);
  const spell = bySlug(actor, "create-thrall", "spell");
  const at = spell?.system?.location?.value;
  const e = entries.find((x) => x.id === at) ?? entries.find((x) => x.tradition === "occult" || x.system?.tradition?.value === "occult") ?? entries[0] ?? null;
  const attack = num(e?.statistic?.check?.mod ?? e?.system?.spelldc?.value);
  return { entry: e?.id ?? null, attack, level: num(actor?.level ?? actor?.system?.details?.level?.value, 1) };
}

/** The Strike's d6s at the caster's level: 1, +1 at 5th and every 4 after. */
export const strikeDice = (level) => 1 + (level >= 5 ? 1 + Math.floor((level - 5) / 4) : 0);

/** The thrall's Strike as the caster rolls it: the spell attack at each MAP
 *  step (the turn bar's step picks one), and its dice. Null without one. */
export function thrallStrike(caster, map = 0) {
  if (caster?.attack == null) return null;
  const steps = [0, 1, 2].map((i) => caster.attack - MAP_STEP * i);
  const step = Math.max(0, Math.min(2, map | 0));
  return { entry: caster.entry ?? null, attack: caster.attack, steps, step, mod: steps[step], dice: strikeDice(caster.level ?? 1), types: STRIKE_TYPES };
}

/** The model at this moment's MAP step and damage type (both the host's,
 *  driven between reads: the turn bar's step, the player's pick). */
export function thrallsAt(m, { map = 0, dtype = null } = {}) {
  if (!m?.strike) return m;
  const step = Math.max(0, Math.min(2, map | 0));
  return { ...m, strike: { ...m.strike, step, mod: m.strike.steps[step], dtype: STRIKE_TYPES.includes(dtype) ? dtype : m.strike.dtype } };
}

/** The Strike's damage formula, PF2e's grammar; a critical doubles it. */
export const strikeFormula = (dice, type, crit = false) => (crit ? `(2 * ${dice}d6)[${type}]` : `${dice}d6[${type}]`);

/** Rounds left in a minute, from the world seconds left: a thrall raised
 *  this round reads 10. */
export const roundsLeft = (secs) => Math.max(0, Math.ceil(num(secs, 0) / ROUND));

/** One live thrall as the tab draws it. `row` is the host's: { id, name,
 *  flag: THRALL_FLAG's value }. */
export function thrallRow(row, now) {
  const f = row?.flag ?? {};
  const until = num(f.until), at = num(f.at, until != null ? until - MINUTE : now);
  const left = until == null ? null : Math.max(0, until - now);
  return {
    id: String(row.id), name: String(row.name ?? ""),
    via: f.via === "spell" ? "spell" : "ded",
    size: f.size === "sm" ? "sm" : "med",
    ...(left != null ? { left, rounds: roundsLeft(left), frac: Math.max(0, Math.min(1, left / Math.max(1, until - at))) } : {}),
  };
}

/**
 * The thralls tab's model, or null for a character who cannot raise one.
 * @param {object} actor  the caster (a PF2e character)
 * @param {{ tokens?: object[], now?: number, raisedThisTurn?: boolean, inCombat?: boolean }} ctx
 *   `tokens` the caster's live thralls on this scene ({ id, name, flag }),
 *   `now` world time, `raisedThisTurn` the dedication's once-per-turn raise
 *   already used (the host's memory; out of combat it is never spent).
 */
export function thrallsOf(actor, { tokens = [], now = 0, raisedThisTurn = false, inCombat = false, map = 0, dtype = null } = {}) {
  if (actor?.type !== "character") return null;
  const ded = bySlug(actor, "necromancer-dedication", "feat");
  const create = bySlug(actor, "create-thrall", "spell");
  if (!ded && !create) return null;
  const barrier = bySlug(actor, "muscle-barrier", "spell");
  const focus = actor.system?.resources?.focus;
  const caster = casterOf(actor);
  const level = caster.level ?? 1;
  const rank = Math.max(1, Math.ceil(level / 2));
  const thralls = list(tokens).map((r) => thrallRow(r, now)).filter((r) => r.left == null || r.left > 0)
    .sort((a, b) => (a.left ?? Infinity) - (b.left ?? Infinity));
  return {
    id: "thralls", tone: "void",
    thralls,
    /* the one that leaves first: the tab's minute */
    ...(thralls[0]?.rounds != null ? { soonest: thralls[0].rounds } : {}),
    ...(ded ? { raise: { id: ded.id, cost: 1, n: 1, spent: !!(inCombat && raisedThisTurn) } } : {}),
    ...(create ? { create: { id: create.id, entry: create.system?.location?.value ?? null, cost: costOf(create) ?? 1, n: 2, rank } } : {}),
    command: { uuid: COMMAND_UUID, cost: 1, verbs: COMMAND_VERBS.map(([v]) => v) },
    ...(caster.attack != null ? { strike: { ...thrallStrike(caster, map), dtype: STRIKE_TYPES.includes(dtype) ? dtype : STRIKE_TYPES[0] } } : {}),
    ...(barrier ? { barrier: { id: barrier.id, entry: barrier.system?.location?.value ?? null, cost: costOf(barrier) ?? 2, rank, temp: 10 * rank, focus: [num(focus?.value, 0), num(focus?.max, 0)] } } : {}),
    trait: THRALL_TRAIT,
    range: RAISE_RANGE,
  };
}

/** What changed between two thrall models: thralls raised (`raise`), used
 *  up (`spend`, the ids the host asked Muscle Barrier to take) or gone at
 *  the end of their minute (`end`). Pure; the host plays them. */
export function thrallBeats(was, now, { spent = new Set() } = {}) {
  const a = new Set((was?.thralls ?? []).map((x) => x.id)), b = new Set((now?.thralls ?? []).map((x) => x.id));
  const up = [...b].filter((id) => !a.has(id)), gone = [...a].filter((id) => !b.has(id));
  const out = [];
  if (up.length && was) out.push({ beat: "raise", ids: up });
  const used = gone.filter((id) => spent.has(id)), ended = gone.filter((id) => !spent.has(id));
  if (used.length) out.push({ beat: "spend", ids: used });
  if (ended.length) out.push({ beat: "end", ids: ended });
  return out;
}

/** Whether a square is a legal raise: within `range` feet of the caster's
 *  token, measured as PF2e measures (5/10/5 diagonals), in grid squares.
 *  `from` and `to` are grid offsets { i, j }. */
export function withinFeet(from, to, range = RAISE_RANGE, size = 5) {
  if (!from || !to) return false;
  const di = Math.abs(to.i - from.i), dj = Math.abs(to.j - from.j);
  const diag = Math.min(di, dj), straight = Math.max(di, dj) - diag;
  const feet = (straight + diag + Math.floor(diag / 2)) * size;
  return feet <= range;
}

/** The thrall Muscle Barrier takes: the one asked for, else the one whose
 *  minute ends first (spending the shortest-lived is never worse). */
export const barrierPick = (m, id = null) => (m?.thralls ?? []).find((x) => x.id === id)?.id ?? m?.thralls?.[0]?.id ?? null;

/** Muscle Barrier's two picks, decided before anything is cast or written:
 *  the thrall is the caster's and within 30 feet of the caster, the willing
 *  creature within 15 feet of that thrall. Grid offsets { i, j }. */
export function barrierAllowed({ owns = false, thrall = null, caster = null, target = null, size = 5 } = {}) {
  if (!owns) return "owner";
  if (!thrall || !caster) return "thrall";
  if (!withinFeet(caster, thrall, RAISE_RANGE, size)) return "range";
  if (!target || !withinFeet(thrall, target, BARRIER_REACH, size)) return "reach";
  return null;
}

/** A GM's answer to a raise, decided before anything is written: the
 *  attested sender must own the caster, the square must be in range and
 *  free. Pure; the host supplies the facts. */
export function raiseAllowed({ owns = false, inRange = false, occupied = false, scene = true } = {}) {
  if (!owns) return "owner";
  if (!scene) return "scene";
  if (!inRange) return "range";
  if (occupied) return "occupied";
  return null;
}
