/**
 * Trueworld PF2e v2.0 — pure PC-side rules (§1.2, §1.4, §1.5, §1.6, §7.1).
 *
 * Martial caps (Fundamental Striking 3-die cap, one damaging property rune, Weapon
 * Specialization, Deadly/Forceful via the capped dice, party status-buff cap), the class
 * `LvT` / `Half-LvT` substitutions and the explicit per-feature overrides, Branch 2
 * `S_spell` scaling for class blasts and battle forms, Treat Wounds, healing items, the
 * Shield cantrip and Sturdy/Reinforced shields.
 *
 * Zero Foundry globals: `pc-automation.mjs` is the only reader of PF2e, and every decision
 * it makes is one of these functions, so `tools/trueworld-check.mjs` drives the exact
 * shipped rules against PF2e-8.7.0-shaped rule elements.
 */

import { clamp } from "../../core/util.mjs";
import { convertShield, halfLvt, lvt, parseDiceFormula, rankFromLevel, rhu, sHp, sSpell, shieldCantripHardness, TREAT_WOUNDS_TABLE } from "./rules.mjs";

const int = (v, d = 0) => {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) ? n : d;
};

/* ── §1.2 "your level" → LvT, "half your level" → Half-LvT ──────────────── */

/** Functions whose arguments are level *gates* (comparisons), never magnitudes. */
const GATE_FUNCTIONS = new Set(["gte", "gt", "lte", "lt", "eq", "ne", "btwn", "when", "match"]);

function enclosingCall(src, index) {
  let depth = 0;
  for (let i = index - 1; i >= 0; i--) {
    const ch = src[i];
    if (ch === ")") depth += 1;
    else if (ch === "(") {
      if (depth === 0) {
        const m = /([A-Za-z_]+)\s*$/.exec(src.slice(0, i));
        return m ? m[1].toLowerCase() : "";
      }
      depth -= 1;
    }
  }
  return null;
}

function prevSignificant(src, index) {
  for (let i = index - 1; i >= 0; i--) if (!/\s/.test(src[i])) return src[i];
  return "";
}

function nextSignificantIndex(src, index) {
  for (let i = index; i < src.length; i++) if (!/\s/.test(src[i])) return i;
  return -1;
}

/** True when `)` at `closeIdx` is followed by a division (`(L)/3`), i.e. not a bare magnitude. */
function followedByDivision(src, closeIdx) {
  let i = closeIdx;
  while (i >= 0 && i < src.length && src[i] === ")") {
    const n = nextSignificantIndex(src, i + 1);
    if (n < 0) return false;
    if (src[n] === "/") return true;
    if (src[n] !== ")") return false;
    i = n;
  }
  return false;
}

/**
 * Substitute one level token inside a PF2e rule-element formula. Half-level patterns become
 * `half`; a bare arithmetic level becomes `full`. Level used as a gate (`gte(@actor.level,5)`,
 * `match(when(btwn(...)))`) or inside another division/step (`floor(@actor.level/4)`,
 * `(@actor.level - 1)/4`) is left alone: those are bracketed progressions, not "your level".
 */
function substituteToken(src, tokenRe, full, half) {
  const T = tokenRe;
  const halfPatterns = [
    new RegExp(`max\\(\\s*1\\s*,\\s*floor\\(\\s*${T}\\s*\\/\\s*2\\s*\\)\\s*\\)`, "g"),
    new RegExp(`max\\(\\s*floor\\(\\s*${T}\\s*\\/\\s*2\\s*\\)\\s*,\\s*1\\s*\\)`, "g"),
    new RegExp(`floor\\(\\s*${T}\\s*\\/\\s*2\\s*\\)`, "g"),
    new RegExp(`ceil\\(\\s*${T}\\s*\\/\\s*2\\s*\\)`, "g"),
    new RegExp(`\\(\\s*${T}\\s*\\/\\s*2\\s*\\)`, "g"),
  ];
  let out = src;
  for (const re of halfPatterns) out = out.replace(re, String(half));

  const bare = new RegExp(`${T}(?![\\w.])`, "g");
  let result = "";
  let last = 0;
  let m;
  while ((m = bare.exec(out)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    const prev = prevSignificant(out, start);
    const nIdx = nextSignificantIndex(out, end);
    const next = nIdx < 0 ? "" : out[nIdx];
    const call = enclosingCall(out, start);
    let substitute = ["", "+", "-", "*", "(", ","].includes(prev) && ["", "+", "*", ")", ","].includes(next);
    if (substitute && call && GATE_FUNCTIONS.has(call)) substitute = false;
    if (substitute && next === ")" && followedByDivision(out, nIdx)) substitute = false;
    if (substitute && next === "-") substitute = false;
    result += out.slice(last, start) + (substitute ? String(full) : m[0]);
    last = end;
  }
  return result + out.slice(last);
}

const ACTOR_LEVEL = "@actor\\.(?:level|system\\.details\\.level\\.value)";
const ORIGIN_LEVEL = "@item\\.origin\\.(?:level|system\\.details\\.level\\.value)";
const ITEM_LEVEL = "@item\\.level";

/**
 * Rewrite a non-d20 rule-element formula so "your level" reads `LvT` and "half your level"
 * reads `Half-LvT` (§1.2). `originLevel` covers effects granted by another creature
 * (`@item.origin.level`, e.g. Champion's Resistance); `itemLevel` is substituted only when
 * the caller opts in (Thermal Nimbus / Deflecting Wave store the kineticist's level there).
 */
export function substituteLevelTokens(formula, { level = 1, originLevel = null, itemLevel = null, includeItemLevel = false } = {}) {
  if (typeof formula !== "string" || !formula.includes("@")) return formula;
  let out = substituteToken(formula, ACTOR_LEVEL, lvt(level), halfLvt(level));
  if (originLevel != null) out = substituteToken(out, ORIGIN_LEVEL, lvt(originLevel), halfLvt(originLevel));
  if (includeItemLevel && itemLevel != null) out = substituteToken(out, ITEM_LEVEL, lvt(itemLevel), halfLvt(itemLevel));
  return out;
}

/* ── §1.4 Martial caps ───────────────────────────────────────────────────── */

export const STRIKE_DICE_CAP = 3;
export const MAJOR_STRIKING_IGNORE = 5;

/**
 * Fundamental Weapon Striking hard cap on BASE weapon dice: Base 1, Striking 2, Greater 3,
 * Major 3 + 1/die. The same rule covers Alchemist bombs (1/2/3 dice, Major 3 + 1/die).
 * `rawDice` is what PF2e derived; `sourceDice` the item's printed base (a weapon printed above
 * the cap keeps its printed dice).
 */
export function capStrikeDice(rawDice, sourceDice = 1) {
  const raw = Math.max(0, int(rawDice));
  const cap = Math.max(STRIKE_DICE_CAP, int(sourceDice, 1));
  const dice = Math.min(raw, cap);
  const overflow = raw > cap;
  return { dice, overflow, perDieBonus: overflow ? 1 : 0, flatBonus: overflow ? dice : 0 };
}

/** Deadly: 1 die (Base/Striking), 2 (Greater/Major). PF2e derives it from the capped dice. */
export function deadlyDice(strikingRune, printedDeadlyDice = 1) {
  const s = clamp(int(strikingRune), 0, 3);
  const extra = Math.min(STRIKE_DICE_CAP, 1 + s) - 1;
  return extra > 1 ? extra * printedDeadlyDice : printedDeadlyDice;
}

/** Forceful: +1/+2 per base die, read off the capped dice. */
export function forcefulBonus(cappedDice, attackNumber = 2) {
  return attackNumber >= 3 ? 2 * cappedDice : attackNumber === 2 ? cappedDice : 0;
}

/** Backstabber: +1, +2 with a +3 potency rune (max +2). */
export function backstabberBonus(potency) {
  return int(potency) > 2 ? 2 : 1;
}

/**
 * One damaging property rune per weapon. Every rune whose dice reach the roll is either the
 * PRIMARY rune (the first in slot order: its main dice become one d4; critical-only and
 * persistent riders, and every bypass, are kept) or a SUPPRESSED one (all its dice off).
 */
export function propertyRuneDiceVerdict({ diceSlug, firstSlug, critical = false, mainTaken = false }) {
  if (!diceSlug) return { action: "keep" };
  if (firstSlug && diceSlug !== firstSlug) return { action: "suppress" };
  // A Greater rune's critical rider is kept; its one everyday die becomes the d4, any other drops.
  if (critical === true) return { action: "keep" };
  if (mainTaken) return { action: "suppress" };
  return { action: "d4", diceNumber: 1, dieSize: "d4" };
}

/** Weapon Specialization +1 E / +2 M / +3 L (Greater +2 / +3 / +4). */
export function weaponSpecializationValue(rank, { greater = false } = {}) {
  const r = clamp(int(rank), 0, 4);
  if (r < 2) return 0;
  return r - 1 + (greater ? 1 : 0);
}

/**
 * Party-wide / strike-repeated status damage buffs cap at +1 (+2 Fortissimo/Greater). Self-only
 * spell riders (§7.1 Unleash Psyche, Sorcerous Potency) are exempt. Returns the cap, or null when
 * the modifier is not a capped party buff.
 */
export const STATUS_CAP_EXEMPT = Object.freeze(["unleash-psyche", "sorcerous-potency", "two-action-elemental-blast"]);
export const PARTY_BUFF_SLUGS = Object.freeze(["courageous-anthem", "rallying-anthem", "song-of-strength", "inspire-courage", "inspire-heroics", "stoke-the-heart", "dread-marshal-stance", "regalia"]);

export function statusDamageCap({ type, value, slug = "", sourceSlug = "", label = "", shared = false } = {}) {
  if (type !== "status" || !(Number(value) > 0)) return null;
  const hay = `${slug} ${sourceSlug} ${label}`.toLowerCase();
  if (STATUS_CAP_EXEMPT.some((s) => hay.includes(s))) return null;
  const known = PARTY_BUFF_SLUGS.some((s) => hay.includes(s));
  if (!shared && !known) return null;
  return /fortissimo|greater|heroics/.test(hay) ? 2 : 1;
}

/* ── §7.1 Class tables ───────────────────────────────────────────────────── */

/** Barbarian Rage damage +2/+4/+6 (Giant +4/+6/+9) at base / Weapon Spec / Greater Weapon Spec. */
export function rageDamage(level, { giant = false, greater = false, specialization = null } = {}) {
  const ws = specialization ?? int(level) >= 7;
  const tier = greater ? 3 : ws ? 2 : 1;
  return (giant ? [4, 6, 9] : [2, 4, 6])[tier - 1];
}

/** Instinct (Raging) Resistance 2 + Half-LvT. */
export const ragingResistance = (level) => 2 + halfLvt(level);
/** Rage Temp HP LvT + Con. */
export const rageTempHp = (level, con = 0) => lvt(level) + int(con);
/** Renewed Vigor Half-LvT + Con (the full-level choice reads LvT). */
export const renewedVigor = (level, con = 0, { fullLevel = false } = {}) => (fullLevel ? lvt(level) : halfLvt(level)) + int(con);
/** Champion Reaction & Thaumaturge Amulet 2 + LvT. */
export const championReaction = (level) => 2 + lvt(level);
export const amuletResistance = championReaction;
/** Personal Antithesis & Barbarian Instinct Res 2 + Half-LvT. */
export const personalAntithesis = (level) => 2 + halfLvt(level);
/** Ancestry/Heritage & Cosmos Oracle resistance Half-LvT. */
export const ancestryResistance = (level) => halfLvt(level);

/** Sneak Attack / Strategic Strike 1/2/3/4d6. */
export const sneakAttackDice = (level) => (int(level) >= 17 ? 4 : int(level) >= 11 ? 3 : int(level) >= 5 ? 2 : 1);
export const strategicStrikeDice = (level) => clamp(Math.floor((int(level) + 3) / 4), 1, 4);
/** Finishers 2/3/4/5d6; flat Precise +1/+2/+3 (stepping with the 4d6 and 5d6 finishers). */
export const finisherDice = (level) => clamp(Math.ceil(int(level, 1) / 4) + 1, 2, 5);
export const preciseStrikeFlat = (level) => clamp(finisherDice(level) - 2, 1, 3);
/** Precision Ranger 1/2/3d8. */
export const precisionEdgeDice = (level) => (int(level) >= 19 ? 3 : int(level) >= 11 ? 2 : 1);
/** Implement's Empowerment +1 per base die (max +3). */
export const implementsEmpowerment = (baseDice) => clamp(int(baseDice, 1), 1, 3);

/** Kineticist Elemental Blast: 1/2/3 dice at Lv 1/5/9, +1/die at Lv 13, +2/die at Lv 17. */
export function elementalBlast(level) {
  const L = int(level, 1);
  const dice = clamp(1 + Math.floor((L - 1) / 4), 1, 3);
  const perDie = L >= 17 ? 2 : L >= 13 ? 1 : 0;
  return { dice, perDie, flat: perDie * dice };
}

/** Inventor Overdrive +1/+2/+3 (Crit +2/+4/+6) at Lv 1 / 7 / 15. */
export function overdriveDamage(level, { critical = false } = {}) {
  const L = int(level, 1);
  const base = L >= 15 ? 3 : L >= 7 ? 2 : 1;
  return critical ? 2 * base : base;
}

/** Unleash Psyche +1 × Rank status damage (max +10). */
export const unleashPsyche = (rank) => clamp(int(rank, 1), 1, 10);
/** Sorcerous Potency +1 per 2 ranks (min +1). */
export const sorcerousPotency = (rank) => Math.max(1, Math.floor(clamp(int(rank, 1), 1, 10) / 2));

/** Branch 2 rank for §7.1 spell-scaled class blasts: clamp(ceil(L/2), 1, 10). */
export const classBlastRank = (level) => rankFromLevel(level);

/** Branch 2 scaling of one evaluated term: dice round half-up (min 1), flat rhu. */
export function scaleBranch2Term({ dice = null, modifier = 0 }, rank) {
  const S = sSpell(rank);
  if (dice && int(dice.number) > 0) return { dice: { ...dice, number: Math.max(1, rhu(int(dice.number) * S)) }, modifier };
  return { dice, modifier: rhu(Number(modifier) * S) };
}

/**
 * Unamped cantrips: base dice unchanged, heighten +1 step at Ranks 3, 5, 7, 9. Returns how many
 * of PF2e's interval steps to REMOVE from a cantrip cast at `castRank`.
 */
export function cantripStepsToRemove(castRank, { baseRank = 1, interval = 1 } = {}) {
  const R = clamp(int(castRank, 1), 1, 10);
  const k = Math.max(1, int(interval, 1));
  const vanilla = Math.max(0, Math.floor((R - int(baseRank, 1)) / k));
  const trueworld = Math.min(vanilla, Math.floor((R - 1) / 2));
  return vanilla - trueworld;
}

/** Remove `steps` copies of a heightening increment (`1d4`) from an instance formula. */
export function removeHeighteningSteps(formula, increment, steps) {
  const n = int(steps);
  if (n <= 0) return String(formula);
  const inc = parseDiceFormula(increment);
  const cur = parseDiceFormula(formula);
  const dice = cur.dice.map((d) => ({ ...d }));
  for (const step of inc.dice) {
    const hit = dice.find((d) => d.face === step.face);
    if (hit) hit.count = Math.max(1, hit.count - step.count * n);
  }
  const flat = cur.flat - inc.flat * n;
  const parts = dice.map((d) => `${d.count}d${d.face}`);
  if (flat > 0) parts.push(String(flat));
  else if (flat < 0) parts.push(String(flat));
  return parts.join("+").replace(/\+-/g, "-") || "0";
}

/** Add (or subtract) a flat amount to a dice formula, keeping its dice untouched. */
export function shiftFlat(formula, delta) {
  const d = int(delta);
  if (!d) return String(formula);
  const p = parseDiceFormula(formula);
  const flat = p.flat + d;
  const parts = p.dice.map((x) => `${x.count}d${x.face}`);
  if (flat !== 0 || !parts.length) parts.push(String(flat));
  return parts.join("+").replace(/\+-/g, "-");
}

/* ── §1.5 Healing, Forms & the Shield cantrip ───────────────────────────── */

export const TREAT_WOUNDS_VANILLA_BONUS = Object.freeze({ trained: 0, expert: 10, master: 30, legendary: 50 });
const TW_DC_RANK = Object.freeze({ 14: "trained", 18: "expert", 22: "master", 26: "legendary", 15: "trained", 20: "expert", 30: "master", 40: "legendary" });

export function treatWoundsRankFromDc(dc) {
  const v = int(dc, 0);
  if (TW_DC_RANK[v]) return TW_DC_RANK[v];
  const ladder = [[26, "legendary"], [22, "master"], [18, "expert"], [14, "trained"]];
  return (ladder.find(([d]) => v >= d) ?? [0, "trained"])[1];
}

/**
 * Treat Wounds / Battle Medicine: Trained 2d6, Expert 2d6+6, Master 3d6+12, Legendary 4d6+26;
 * a critical success doubles the healing DICE only. `extra` carries PF2e's non-rank bonuses
 * (Medic Dedication) already converted by the caller.
 */
export function treatWoundsFormula(rank, { critical = false, extra = 0 } = {}) {
  const row = TREAT_WOUNDS_TABLE[rank] ?? TREAT_WOUNDS_TABLE.trained;
  const p = parseDiceFormula(row.formula);
  const dice = p.dice.map((d) => `${critical ? 2 * d.count : d.count}d${d.face}`);
  const flat = p.flat + int(extra);
  return flat > 0 ? `${dice.join("+")}+${flat}` : dice.join("+");
}

/** Read PF2e 8.7.0's Treat Wounds healing roll `{(2d8+10)[healing]}` → { dice, face, bonus }. */
/**
 * PF2e 8.7.0's Treat Wounds bonus is `Kp[rank] + (Medic Dedication ? (rankIndex − 1) × 5 : 0)`
 * (+ level with Magic Hands, already taken off by the caller). The sums never collide, so the
 * rank and the Medic extra come back exactly, whatever DC modifier the GM chose in the prompt.
 */
export function treatWoundsRankFromBonus(bonus) {
  const b = int(bonus);
  const table = { 0: ["trained", 0], 10: ["expert", 0], 30: ["master", 0], 50: ["legendary", 0], 15: ["expert", 5], 40: ["master", 10], 65: ["legendary", 15] };
  const hit = table[b];
  return hit ? { rank: hit[0], medic: hit[1] } : null;
}

export function parseVanillaTreatWounds(formula) {
  const m = /(\d+)d(\d+)\s*(?:\+\s*(\d+))?/.exec(String(formula ?? ""));
  if (!m) return null;
  return { count: int(m[1]), face: int(m[2]), bonus: int(m[3] ?? 0) };
}

/** Elixir of Life tiers by slug suffix: minor/lesser/moderate/greater/major/true. */
const ELIXIR_TIERS = ["minor", "lesser", "moderate", "greater", "major", "true"];
const ELIXIR_FORMULAS = ["1d6", "2d6+4", "3d6+8", "4d6+14", "5d6+20", "6d6+26"];

export function elixirOfLifeTier(slug) {
  const m = /^elixir-of-life-(minor|lesser|moderate|greater|major|true)$/.exec(String(slug ?? ""));
  return m ? ELIXIR_TIERS.indexOf(m[1]) + 1 : 0;
}

/**
 * Healing / Temp-HP consumable formula: Elixir of Life is a Branch 1 override; every other
 * healing item is Branch 2 `S_spell(R)` with R = clamp(ceil(itemLevel/2), 1, 10).
 */
export function healingItemFormula({ slug = "", formula = "", level = 1 } = {}) {
  const tier = elixirOfLifeTier(slug);
  if (tier) return { branch: 1, formula: ELIXIR_FORMULAS[tier - 1] };
  const R = rankFromLevel(level);
  const S = sSpell(R);
  const p = parseDiceFormula(formula);
  if (!p.dice.length && !p.flat) return { branch: 2, formula: String(formula) };
  const parts = p.dice.map((d) => `${Math.max(1, rhu(d.count * S))}d${d.face}`);
  const flat = p.dice.length ? rhu(p.flat * S) : Math.max(1, rhu(p.flat * S));
  if (flat > 0) parts.push(String(flat));
  return { branch: 2, rank: R, formula: parts.join("+") };
}

/** Replace the healing `@Damage[...]` in an item description with the Trueworld formula. */
export function rewriteHealingEnricher(html, formula) {
  if (typeof html !== "string" || !formula) return html;
  let done = false;
  return html.replace(/@Damage\[((?:[^[\]]|\[[^\]]*\])+)\]/g, (whole, inner) => {
    if (done || !/healing/.test(inner)) return whole;
    done = true;
    return `@Damage[(${formula})[healing]]`;
  });
}

export { shieldCantripHardness };

/**
 * Battle Forms (§1.5): strip only `+ your level` from AC, subtract `2×Rank − 1` from static
 * Strike attack and Athletics modifiers, Temp HP × S_hp(2×Rank), and Strike damage by Branch 2
 * `S_spell(Rank)`. Pure: returns a transformed copy of PF2e's `overrides` object.
 */
export function transformBattleForm(overrides, rank) {
  if (!overrides || typeof overrides !== "object") return overrides;
  const R = clamp(int(rank, 1), 1, 10);
  const minus = 2 * R - 1;
  const S = sSpell(R);
  const out = structuredClone(overrides);
  const ac = out.armorClass?.modifier;
  if (typeof ac === "string") {
    out.armorClass.modifier = ac.replace(/\s*\+\s*@actor\.(?:level|system\.details\.level\.value)\b/g, "").trim();
  }
  for (const strike of Object.values(out.strikes ?? {})) {
    if (!strike || typeof strike !== "object") continue;
    if (typeof strike.modifier === "number") strike.modifier -= minus;
    const dmg = strike.damage;
    if (dmg && typeof dmg === "object") {
      if (typeof dmg.dice === "number" && dmg.dice > 0) dmg.dice = Math.max(1, rhu(dmg.dice * S));
      if (typeof dmg.modifier === "number") dmg.modifier = rhu(dmg.modifier * S);
    }
  }
  const ath = out.skills?.athletics;
  if (ath && typeof ath.modifier === "number") ath.modifier -= minus;
  if (typeof out.tempHP === "number" && out.tempHP > 0) out.tempHP = rhu(out.tempHP * sHp(2 * R));
  return out;
}

/** Battle-form temp HP alone (used where PF2e reads `overrides.tempHP` outside preparation). */
export const battleFormTempHp = (tempHp, rank) => (Number(tempHp) > 0 ? rhu(Number(tempHp) * sHp(2 * clamp(int(rank, 1), 1, 10))) : tempHp);

/* ── §1.6 Shields on PC inventory ───────────────────────────────────────── */

/** Reinforcing rune item levels (Minor..Supreme) — the Sturdy tiers share them. */
export const REINFORCING_RUNE_LEVELS = Object.freeze({ 1: 4, 2: 7, 3: 10, 4: 13, 5: 16, 6: 19 });

/**
 * PC shield derived stats: Reinforcing runes are already applied to the raw stats by PF2e; convert
 * with `L = max(ShieldLv, RuneLv)` (Hardness × S_mob(L), HP/BT × S_hp(L)), Sturdy shields floored at
 * the previous Sturdy tier (GV-17). Lv 0–1 shields read Hardness 3.
 */
export function pcShieldStats({ hardness = 5, hpMax = 20, itemLevel = 0, reinforcing = 0, slug = "" } = {}) {
  const runeLevel = REINFORCING_RUNE_LEVELS[int(reinforcing)] ?? 0;
  const sturdy = /^sturdy-shield/.test(String(slug ?? ""));
  const res = convertShield({ rawHardness: hardness, rawHp: hpMax, shieldLevel: int(itemLevel), runeLevel, sturdy });
  return { ...res, level: Math.max(int(itemLevel), runeLevel), sturdy };
}

/* ── Rule-element override table (PF2e 8.7.0 shapes) ────────────────────── */

const NON_D20_KEYS = new Set(["Resistance", "Weakness", "TempHP", "FastHealing", "LoseHitPoints"]);
/** ActiveEffectLike paths that hold a non-d20 magnitude (Temp HP, resistance, healing on rest). */
const PHYSICAL_TYPES = new Set(["weapon", "armor", "shield", "equipment", "consumable", "ammo", "backpack", "treasure"]);
const LVT_AEL_PATHS = new Set(["flags.system.rageTempHP", "flags.system.elementalBulwark.value", "system.attributes.hp.recoveryAddend", "flags.system.cloisterRobeResistance"]);
export const isDamageSelector = (s) => /(^|-)damage$|(^|-)healing$|^healing-received$/.test(String(s ?? ""));
/** A selector a d20 roll reads (attack, AC, saves, Perception, skills, initiative, DCs). */
export const isD20Selector = (s) =>
  /^(?:ac|attack|attack-roll|[\w{}|.-]*-attack(?:-roll)?|saving-throw|fortitude|reflex|will|perception|initiative|skill-check|[\w{}|.-]+-check|[\w{}|.-]+-dc|dc|acrobatics|arcana|athletics|crafting|deception|diplomacy|intimidation|medicine|nature|occultism|performance|religion|society|stealth|survival|thievery|[\w-]+-lore|lore|all)$/.test(String(s ?? ""));
/** A damage selector PF2e folds into a spell's own roll, which `SpellPF2e#getDamage` rescales whole. */
const isSpellDamageSelector = (s) => /(^|-)spell-(damage|healing)$/.test(String(s ?? ""));
/** Keys whose value is a non-d20 magnitude the rank ruler applies to. */
const MAGNITUDE_KEYS = new Set(["TempHP", "FastHealing", "Resistance", "Weakness", "LoseHitPoints"]);
const ITEM_LEVEL_SLUGS = new Set(["effect-thermal-nimbus", "stance-thermal-nimbus", "deflecting-wave"]);

function predicateHas(predicate, needle) {
  try {
    return JSON.stringify(predicate ?? []).includes(needle);
  } catch {
    return false;
  }
}

/**
 * Decide the Trueworld value data for one PF2e rule element, or `undefined` to leave it alone.
 * The value goes to PF2e's own `resolveValue`; `rulePostScale` then rescales what PF2e resolved.
 *
 * `ctx`: { itemSlug, itemType, key, slug, path, selectors, mode, property, predicate, field, value,
 * level, originLevel, itemLevel, con, selections, features (Set of feature slugs), actorType,
 * converted (a Trueworld-converted creature), equipmentEffect, spellEffect }.
 */
export function ruleOverride(ctx = {}) {
  return ruleDecision(ctx).value;
}

/** `ruleOverride` with the rule that decided it: `{ value, reason }` (reason null = none did). */
export function ruleDecision(ctx = {}) {
  const r = decide(ctx);
  return r && typeof r === "object" && "reason" in r ? r : { value: undefined, reason: null };
}

const as = (reason, value) => ({ value, reason });

function decide(ctx) {
  const { itemSlug = "", key, slug = null, path = "", mode = null, property = null, field = "value", value } = ctx;

  // Branch 2 healing granted by an item's effect (e.g. Soothing Tonic's Fast Healing): a property of
  // the item, so a converted creature that drinks it heals on the same ruler as a PC.
  if (
    (ctx.actorType === "character" || ctx.converted === true) &&
    ctx.equipmentEffect && (key === "FastHealing" || key === "TempHP") && field === "value" && typeof value === "number" && value > 0
  ) {
    const tierLevel = sharedEffectTierLevel(ctx.predicate);
    const scaled = Math.max(1, rhu(value * sSpell(rankFromLevel(tierLevel ?? int(ctx.itemLevel, 1)))));
    return as("equipment-effect", scaled === value ? undefined : scaled);
  }

  if (ctx.actorType !== "character") return null;
  const level = int(ctx.level, 1);
  const features = ctx.features instanceof Set ? ctx.features : new Set(ctx.features ?? []);
  const greaterWs = features.has("greater-weapon-specialization") || features.has("greater-weapon-specialization-barbarian");
  const selections = ctx.selections ?? {};

  // Weapon Specialization (+ Greater): the value is the final number; Greater's ×2 is neutralised.
  if (slug === "weapon-specialization") {
    if (key === "AdjustModifier" && mode === "multiply") return as("weapon-specialization", 1);
    if (key === "FlatModifier" && field === "value") return as("weapon-specialization", weaponSpecializationValue(2, { greater: greaterWs }));
    if (key === "AdjustModifier" && field === "value") {
      const rank = predicateHas(ctx.predicate, "item:proficiency:rank:4") ? 4 : predicateHas(ctx.predicate, "item:proficiency:rank:3") ? 3 : 2;
      return as("weapon-specialization", weaponSpecializationValue(rank, { greater: greaterWs }));
    }
  }

  // Barbarian Rage damage +2/+4/+6 (Giant +4/+6/+9); agile halving (multiply) is PF2e's own.
  if (slug === "rage" && field === "value" && (key === "FlatModifier" || (key === "AdjustModifier" && mode === "upgrade"))) {
    return as("rage", rageDamage(level, { giant: predicateHas(ctx.predicate, "item:oversized"), greater: greaterWs }));
  }
  if (itemSlug === "instinct" && key === "ActiveEffectLike" && path === "flags.system.ragingResistance" && mode === "override") {
    return as("raging-resistance", ragingResistance(level));
  }
  if (itemSlug === "effect-renewed-vigor" && key === "TempHP" && field === "value") {
    return as("renewed-vigor", renewedVigor(level, ctx.con, { fullLevel: int(selections.outcome, 2) === 1 }));
  }

  // Swashbuckler: finisher dice 2/3/4/5d6, flat Precise +1/+2/+3.
  if (itemSlug === "precise-strike") {
    if (key === "FlatModifier" && slug === "precise-strike" && field === "value") return as("precise-strike", preciseStrikeFlat(level));
    if (key === "DamageDice" && slug === "finisher" && field === "diceNumber") return as("finisher", finisherDice(level));
  }
  if (itemSlug === "strategic-strike" && key === "DamageDice" && field === "diceNumber") return as("strategic-strike", strategicStrikeDice(level));
  if (itemSlug === "implements-empowerment" && key === "FlatModifier" && field === "value") return as("implements-empowerment", "min(3, @weapon.system.damage.dice)");

  // Kineticist Elemental Blast dice (the +1/+2 per die rides a synthetic modifier).
  if (itemSlug === "elemental-blast" && key === "DamageAlteration" && property === "dice-number" && field === "value") {
    return as("elemental-blast", elementalBlast(level).dice);
  }

  // Inventor Overdrive +1/+2/+3 (Crit +2/+4/+6).
  if (itemSlug === "effect-overdrive" && key === "FlatModifier" && slug === "overdrive" && field === "value") {
    return as("overdrive", overdriveDamage(ctx.originLevel ?? level, { critical: selections.baseDamage === "critical-success" }));
  }

  // Self-only spell riders (exempt from the party cap).
  if (itemSlug === "effect-unleash-psyche" && key === "FlatModifier" && field === "value") return as("unleash-psyche", "min(10, @spell.level)");
  if (itemSlug === "sorcerous-potency" && key === "FlatModifier" && field === "value") return as("sorcerous-potency", "max(1, floor(@spell.level / 2))");

  // Shield cantrip Hardness by rank tier: R1–2 3 | R3–5 5 | R6–8 7 | R9–10 9.
  // Glass Shield is a shield cantrip too: the same table.
  if ((itemSlug === "spell-effect-shield" || itemSlug === "spell-effect-glass-shield") && key === "ActiveEffectLike" && path === "system.attributes.shield.hardness") {
    return as("shield-cantrip", shieldCantripHardness(clamp(int(ctx.itemLevel, 1), 1, 10)));
  }

  // §1.2: "your level" never reaches a d20 roll. A bare level on a d20 bonus reads 0; a level gate stays.
  if (field === "value" && typeof value === "string" && (key === "FlatModifier" || key === "AdjustModifier")) {
    const sels = ctx.selectors ?? [];
    if (sels.length && sels.every(isD20Selector) && !sels.some(isDamageSelector)) {
      const next = substituteLevelTokens(value, { level: 0, originLevel: ctx.originLevel != null ? 0 : null });
      // What is left of a level-built bonus never turns into a penalty (Untrained Improvisation's tail).
      return next === value ? null : as("d20-level-strip", evalArithmetic(`max(0, ${next})`));
    }
  }

  // Generic §1.2 substitution on non-d20 magnitudes.
  if (field !== "value" || typeof value !== "string") return null;
  const sels = ctx.selectors ?? [];
  const generic =
    NON_D20_KEYS.has(key) ||
    ((key === "FlatModifier" || key === "AdjustModifier" || key === "DamageAlteration") && sels.length && sels.every(isDamageSelector)) ||
    (key === "FlatModifier" && sels.includes("hp")) ||
    (key === "ActiveEffectLike" && LVT_AEL_PATHS.has(path));
  if (!generic) return null;
  const next = substituteLevelTokens(value, {
    level,
    originLevel: ctx.originLevel,
    itemLevel: ctx.itemLevel,
    // An item's own "half its level" (a Cloister Robe's resistance) reads the item level's Level Bonus.
    includeItemLevel: ITEM_LEVEL_SLUGS.has(itemSlug) || (key === "ActiveEffectLike" && PHYSICAL_TYPES.has(ctx.itemType)),
  });
  return next === value ? null : as("your-level", evalArithmetic(next));
}

/* ── Max HP beside the chassis ───────────────────────────────────────────── */

const ruleSelectors = (rule) => {
  const s = rule?.selectors ?? rule?.selector;
  return Array.isArray(s) ? s : s ? [s] : [];
};
const ruleValue = (rule) => rule?._source?.value ?? rule?.value;

/**
 * An HP feat: a feat whose rule adds Hit Points by level (Toughness, Mountain's Stoutness, Thick
 * Skin, Fey Skin, Jotun's Heart…). Trueworld counts one of them, as Level Bonus + 2 (Player Guide
 * Step 2: "Toughness adds Level Bonus + 2 Max HP (max 1 HP feat)").
 */
export function isHpFeatRule(rule, itemType = rule?.item?.type) {
  if (itemType !== "feat" || rule?.key !== "FlatModifier" || !ruleSelectors(rule).includes("hp")) return false;
  const v = ruleValue(rule);
  return typeof v === "string" && /@actor\.(level|system\.details\.level\.value)\b/.test(v) && !/^\s*-/.test(v);
}

/** Whether a feat item carries an HP-feat rule that always applies (no predicate). */
export const isStaticHpFeat = (item) =>
  item?.type === "feat" &&
  (item.system?.rules ?? []).some((r) => isHpFeatRule(r, "feat") && !(Array.isArray(r.predicate) ? r.predicate.length : r.predicate));

/**
 * The Hit Points PF2e's own rule elements add on top of the chassis, and whether one of them is an
 * HP feat. `mods`: PF2e's prepared `attributes.hp` modifiers, as
 * `{ modifier, enabled, ignored, fromRule, hpFeat, drained, perLevel }`. The chassis replaces
 * ancestry, class and Constitution HP, so only a rule's modifier is carried: a flat bonus at its
 * printed value (a Belt of Good Health, an archetype's Resiliency, a boon), a level-built one
 * already on the Level Bonus (`ruleDecision` "your-level"), an hp-per-level bonus at Level Bonus
 * per point. Drained is the chassis' own (Level Bonus per value), and the HP feat is its +LvT+2.
 */
export function pcHpExtras(mods = [], level = 1) {
  const L = Math.max(1, Math.trunc(Number(level) || 1));
  let extras = 0;
  let hpFeat = false;
  for (const m of mods) {
    if (!m?.fromRule || m.enabled === false || m.ignored) continue;
    if (m.drained) continue;
    if (m.hpFeat) {
      hpFeat = true;
      continue;
    }
    const v = Number(m.modifier) || 0;
    extras += m.perLevel ? rhu((v / L) * lvt(L)) : v;
  }
  return { extras, hpFeat };
}

/** True when a rule element's raw value reads a level or a rank (anywhere: a magnitude or a gate). */
export const readsLevel = (value) =>
  typeof value === "string" && /@(?:actor\.(?:level|system\.details\.level\.value)|item\.(?:level|rank|system\.level\.value|origin\.(?:level|system\.details\.level\.value))|spell\.(?:rank|level))\b/.test(value);

/**
 * The rank ruler on a resolved value (§1.5, Branch 2): a number printed for a spell's rank or an
 * item's level is a spell's number at that rank. Applies to what PF2e resolved, after
 * `ruleOverride` (which wins: a value it decided is never rescaled again).
 *
 *   - a spell effect's Temp HP, Fast Healing, resistance, weakness, HP loss and damage, at its rank
 *     (the effect's level is the cast rank);
 *   - an item effect's, at `ceil(item level / 2)` (a shared multi-tier effect reads its tier);
 *   - a feat's or class feature's are not: a printed progression keeps its table (§1.2 only
 *     rewrites "your level"), and a spell's own damage is `SpellPF2e#getDamage`'s whole roll.
 *
 * Returns the scaled number, or undefined to keep PF2e's.
 */
export function rulePostScale(ctx = {}, resolved) {
  if (ctx.actorType !== "character" || typeof resolved !== "number" || !Number.isFinite(resolved) || resolved === 0) return undefined;
  const rank = postScaleRank(ctx);
  if (rank == null) return undefined;
  const S = sSpell(rank);
  const out = rhu(resolved * S);
  if (resolved > 0) return Math.max(1, out) === resolved ? undefined : Math.max(1, out);
  return out === resolved ? undefined : out;
}

/** The rank `rulePostScale` reads, or null when the rank ruler does not apply. */
export function postScaleRank(ctx = {}) {
  const { key, field = "value", value } = ctx;
  if (ruleDecision(ctx).reason) return null;
  if (ctx.mode === "multiply") return null;
  const sels = ctx.selectors ?? [];
  const magnitude =
    (MAGNITUDE_KEYS.has(key) && field === "value") ||
    // A spell's shield (Shield amped: "Psychic Amped Cantrips scale with the table above").
    (key === "ActiveEffectLike" && field === "value" && ctx.spellEffect && ctx.path === "system.attributes.shield.hardness") ||
    (key === "DamageDice" && field === "diceNumber") ||
    ((key === "FlatModifier" || key === "AdjustModifier") && field === "value" && sels.length && sels.every(isDamageSelector)) ||
    (key === "DamageAlteration" && field === "value" && ctx.property === "dice-number" && sels.length && sels.every(isDamageSelector));
  if (!magnitude) return null;
  if (key !== "TempHP" && key !== "FastHealing" && key !== "LoseHitPoints" && key !== "Resistance" && key !== "Weakness" && sels.length && sels.every(isSpellDamageSelector)) return null;
  if (ctx.itemType === "spell") return null;
  if (ctx.spellEffect) return clamp(int(ctx.itemLevel, 1), 1, 10);
  if (ctx.equipmentEffect) return rankFromLevel(sharedEffectTierLevel(ctx.predicate) ?? int(ctx.itemLevel, 1));
  // A feat's effect that prints its number off the rank it was used at (Blood Sovereignty's
  // 2 × @item.level Hit Points): that rank's ruler.
  if (ctx.itemType === "effect" && typeof value === "string" && /@item\.(level|rank)\b/.test(value)) return clamp(int(ctx.itemLevel, 1), 1, 10);
  return null;
}

/**
 * PF2e 8.7.0 shares one level-1 effect across a consumable's tiers and picks the tier with a
 * ChoiceSet (`soothing-tonic:soothing-tonic-major`). The tier's item level, read from the packs.
 */
export const SHARED_EFFECT_TIER_LEVELS = Object.freeze({
  "life-boosting-oil-lesser": 3, "life-boosting-oil-moderate": 7, "life-boosting-oil-greater": 11, "life-boosting-oil-major": 15,
  "lastwall-soup-greater": 18, "timepiece-standard": 10, "timepiece-standard-major": 20,
  "stalwarts-banner": 7, "stalwarts-banner-greater": 12, "stalwarts-banner-major": 17,
  "sihedron-medallion": 5, "sihedron-medallion-greater": 9, "sihedron-medallion-major": 15,
  "soothing-tonic-lesser": 2, "soothing-tonic-moderate": 5, "soothing-tonic-greater": 10, "soothing-tonic-major": 17,
  "numbing-tonic-minor": 1, "numbing-tonic-lesser": 5, "numbing-tonic-moderate": 9, "numbing-tonic-greater": 13, "numbing-tonic-major": 16, "numbing-tonic-true": 19,
  "healers-gel": 5, "healers-gel-greater": 9, "healers-gel-major": 13,
});

export function sharedEffectTierLevel(predicate = []) {
  for (const term of Array.isArray(predicate) ? predicate : []) {
    if (typeof term !== "string") continue;
    const m = /^[a-z0-9-]+:([a-z0-9-]+)$/.exec(term);
    if (m && m[1] in SHARED_EFFECT_TIER_LEVELS) return SHARED_EFFECT_TIER_LEVELS[m[1]];
  }
  return null;
}

/**
 * PF2e's `resolveValue` returns a string with no `@` verbatim, so a fully substituted
 * formula ("6+2") would reach a numeric rule element as text. Evaluate plain arithmetic
 * (digits, + - * / ( ) and floor/ceil/min/max/round/abs); anything else is returned as is.
 */
export function evalArithmetic(formula) {
  if (typeof formula !== "string" || formula.includes("@")) return formula;
  const src = formula.trim();
  if (!/^[\d\s+\-*/().,a-z]*$/.test(src)) return formula;
  const names = src.match(/[a-z]+/g) ?? [];
  if (!names.every((n) => ["floor", "ceil", "min", "max", "round", "abs"].includes(n))) return formula;
  try {
    const v = Function(`"use strict"; const { floor, ceil, min, max, round, abs } = Math; return (${src});`)();
    return Number.isFinite(v) ? v : formula;
  } catch {
    return formula;
  }
}

/** Feature slugs the override table reads (so the glue only collects what it needs). */
export const OVERRIDE_FEATURES = Object.freeze(["greater-weapon-specialization", "greater-weapon-specialization-barbarian"]);
