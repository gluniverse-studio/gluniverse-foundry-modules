/**
 * Trueworld PF2e v2.0 — pure, deterministic rules & math engine.
 *
 * Zero Foundry globals: imports only pure helpers and constants so `tools/trueworld-check.mjs`
 * and `tools/trueworld-preview.mjs` execute the exact shipped engine under Node and browsers.
 * Every rounded integer uses half-up rounding (`Math.floor(x + 0.5)`); scalars are always
 * computed at full unrounded floating-point precision from canonical baselines.
 */

import { clamp } from "../../core/util.mjs";
import { SUITE_ID } from "../../core/const.mjs";

/** Set on an item Trueworld converted, cleared on revert: an item dragged from one converted creature to another carries it and is not converted twice. */
export const ITEM_MARK = `flags.${SUITE_ID}.tw.itemConverted`;
import {
  ACTION_DENYING_CONDITIONS,
  EVENT_LOG_LIMIT,
  PART_TEMPLATES,
  SIGNATURE_TEMPLATES,
  TOTAL_LOCKOUT_CONDITIONS,
  WORLD_LADDER_OPTIONS,
} from "./constants.mjs";

/* ── Global Rounding ─────────────────────────────────────────────────────── */

/** Exact integer half-up rounding matching Python `math.floor(x + 0.5)`. */
export function rhu(x) {
  return Math.floor(Number(x) + 0.5);
}

/** Exact one-decimal half-up rounding: identical in Python & JS. */
export function rhu1(x) {
  return Math.floor(10 * Number(x) + 0.5) / 10;
}

/** Compressed prices round to nearest 1 gp if >= 10 gp, nearest 1 sp (0.1 gp) if < 10 gp. */
export function roundPriceGp(gp) {
  const v = Number(gp);
  if (!Number.isFinite(v) || v <= 0) return 0;
  return v >= 10 ? rhu(v) : rhu1(v);
}

/* ── Canonical 27-Level Calibration Baselines (Lv -1..25*) ───────────────── */

export const RAW_MOD_HP = Object.freeze({
  "-1": 8, 0: 15, 1: 20, 2: 30, 3: 45, 4: 60, 5: 75, 6: 95, 7: 115, 8: 135, 9: 155,
  10: 175, 11: 195, 12: 215, 13: 235, 14: 255, 15: 275, 16: 295, 17: 315, 18: 335,
  19: 355, 20: 375, 21: 400, 22: 430, 23: 460, 24: 500, 25: 540,
});

export const RAW_MOD_DMG = Object.freeze({
  "-1": 3.0, 0: 4.0, 1: 5.5, 2: 8.0, 3: 10.0, 4: 12.0, 5: 13.0, 6: 15.0, 7: 17.0, 8: 19.0,
  9: 20.5, 10: 22.0, 11: 23.5, 12: 25.0, 13: 26.5, 14: 28.5, 15: 30.0, 16: 31.5,
  17: 33.0, 18: 34.5, 19: 36.0, 20: 37.5, 21: 39.5, 22: 41.5, 23: 43.0, 24: 44.0, 25: 46.5,
});

export const STD_ITEM_PRICE = Object.freeze({
  "-1": 15, 0: 15, 1: 15, 2: 35, 3: 60, 4: 100, 5: 160, 6: 250, 7: 360, 8: 500, 9: 700,
  10: 1000, 11: 1400, 12: 2000, 13: 3000, 14: 4500, 15: 6500, 16: 10000, 17: 15000,
  18: 24000, 19: 40000, 20: 70000, 21: 110000, 22: 175000, 23: 275000, 24: 430000, 25: 680000,
});

export const clampLevel = (L) => clamp(Math.trunc(Number(L) || 0), -1, 25);

/* ── All 5 Exact Unrounded Scalars ───────────────────────────────────────── */

export function lvt(level) {
  const L = Math.trunc(Number(level) || 0);
  return L <= 0 ? 0 : Math.ceil(L * 0.4);
}

export function halfLvt(level) {
  const L = Math.trunc(Number(level) || 0);
  return L <= 0 ? 0 : Math.max(1, Math.floor(lvt(L) / 2));
}

export function targetModHp(level) {
  const L = clampLevel(level);
  if (L <= 1) return RAW_MOD_HP[L];
  return rhu(14 + 8.5 * Math.pow(L, 0.95));
}

export function targetModDmg(level) {
  const L = clampLevel(level);
  if (L <= 1) return RAW_MOD_DMG[L];
  return rhu1(5.0 + 0.75 * L);
}

export function sHp(level) {
  const L = clampLevel(level);
  if (L <= 1) return 1.0;
  return targetModHp(L) / RAW_MOD_HP[L];
}

export function sMob(level) {
  const L = clampLevel(level);
  if (L <= 1) return 1.0;
  return targetModDmg(L) / RAW_MOD_DMG[L];
}

export function sPc(level) {
  const L = clampLevel(level);
  if (L <= 1) return 1.0;
  return Math.max(0.6, 0.92 - 0.012 * L);
}

export function sSpell(rank) {
  const R = clamp(Math.trunc(Number(rank) || 1), 1, 10);
  return (2 * R + 3) / (3 * R + 2);
}

export function rankFromLevel(level) {
  return clamp(Math.ceil(Math.max(1, Number(level) || 1) / 2), 1, 10);
}

export function tierOfLevel(level) {
  const L = Math.trunc(Number(level) || 0);
  if (L <= 4) return 1;
  if (L <= 10) return 2;
  if (L <= 16) return 3;
  return 4;
}

export function tierOfSpellRank(rank) {
  const R = clamp(Math.trunc(Number(rank) || 1), 1, 10);
  if (R <= 2) return 1;
  if (R <= 5) return 2;
  if (R <= 8) return 3;
  return 4;
}

export function powerRating(level) {
  const L = clampLevel(level);
  return rhu(0.91 * Math.sqrt(targetModHp(L) * targetModDmg(L)) * Math.pow(1.045, Math.max(0, L)));
}

export function cGp(level) {
  const L = clampLevel(level);
  const raw = Math.min(1.0, Math.sqrt(15 / STD_ITEM_PRICE[L]));
  const places = L <= 16 ? 1000 : 10000;
  return rhu(raw * places) / places;
}

/** Generate full 27-row master table (-1..25*) for UI & verification. */
export function calibrationTable() {
  const rows = [];
  for (let L = -1; L <= 25; L++) {
    rows.push({
      level: L,
      tier: `T${tierOfLevel(L)}`,
      lvt: lvt(L),
      halfLvt: halfLvt(L),
      rawHp: RAW_MOD_HP[L],
      targetHp: targetModHp(L),
      sHp: sHp(L),
      rawDmg: RAW_MOD_DMG[L],
      targetDmg: targetModDmg(L),
      sMob: sMob(L),
      sPc: sPc(L),
      pr: powerRating(L),
      stdPrice: STD_ITEM_PRICE[L],
      itemPrice: convertItemPrice(STD_ITEM_PRICE[L], "permanent"),
      cGp: cGp(L),
    });
  }
  return rows;
}

/* ── PC Vitality & Monster HP Conversion ─────────────────────────────────── */

export function pcBaseMaxHp({ ancestryHp = 8, classHp = 8, conMod = 0, level = 1, toughness = false, extras = 0 }) {
  const L = Math.max(1, Math.trunc(Number(level) || 1));
  const anc = Math.max(0, Math.trunc(Number(ancestryHp) || 0));
  const cls = Math.max(4, Math.trunc(Number(classHp) || 6));
  const con = Math.trunc(Number(conMod) || 0);
  const base = anc + Math.floor(1.5 * cls) + 2 * con + (L - 1) * Math.ceil(0.45 * cls);
  const bonus = toughness ? lvt(L) + 2 : 0;
  return Math.max(1, base + bonus + (Math.trunc(Number(extras) || 0)));
}

export function convertMonsterHp(rawHp, level, { adjustment = "none" } = {}) {
  const L = clampLevel(level);
  let hp = Math.max(1, Number(rawHp) || 1);
  // PF2e's own step: Weak's level bands are not Elite's (−10 at 1–2, −15 at 3–5).
  if (adjustment === "elite" || adjustment === "weak") hp = Math.max(1, hp + pf2eHpStep(L, adjustment));
  if (L <= 1) return Math.max(1, rhu(hp));
  return Math.max(4, rhu(hp * sHp(L)));
}

/** PF2e's own Elite/Weak Hit Point step (`getHpAdjustment`), by the printed level. */
export function pf2eHpStep(baseLevel, adjustment) {
  const L = Math.trunc(Number(baseLevel) || 0);
  if (adjustment === "elite") return L >= 20 ? 30 : L >= 5 ? 20 : L >= 2 ? 15 : 10;
  if (adjustment === "weak") return L >= 21 ? -30 : L >= 6 ? -20 : L >= 3 ? -15 : L >= 1 ? -10 : 0;
  return 0;
}

/**
 * Trueworld's Elite/Weak Hit Point step: the step PF2e adds, measured on the
 * Trueworld ruler (the converted Elite maximum less the converted plain one).
 * A converted creature stores the plain conversion and PF2e adds its own step
 * at prepare time, so this is what that step is corrected to
 * (`actors.mjs` correctAdjustedHp). PF2e's own step at level 1 and below, where nothing scales.
 * Damage has no such correction: PF2e's ±2 is added at roll time, unscaled, on
 * top of the plain converted formula (a choice: the step is small either way).
 */
export function twHpStep(rawMax, level, adjustment) {
  if (adjustment !== "elite" && adjustment !== "weak") return 0;
  const L = clampLevel(level);
  if (L <= 1) return pf2eHpStep(L, adjustment);
  return convertMonsterHp(rawMax, L, { adjustment }) - convertMonsterHp(rawMax, L);
}

/**
 * Repair a creature converted before the Elite/Weak step stopped being folded
 * into the stored numbers. Detected by equality, so it is idempotent: the
 * stored maximum (and a Strike's first damage roll) is exactly what the old
 * conversion wrote for this adjustment, and differs from the plain one.
 * Returns null when nothing is baked in.
 *   stored: { max, value, items: [{ _id, damageRolls }] } as the actor holds them now
 */
export function bakedAdjustmentRepair({ rawBackup, adjustment, stored }) {
  const L = clampLevel(rawBackup?.level ?? 0);
  const rawMax = Number(rawBackup?.hp?.max);
  if (L <= 1 || !(rawMax > 0)) return null;
  const actorUpdate = {};
  const plain = convertMonsterHp(rawMax, L);
  /* What the old conversion wrote, for EITHER step: a creature baked as Elite
     and switched since keeps the Elite numbers. Weak also used Elite's bands. */
  const old = Math.abs(L <= 1 ? 10 : L <= 4 ? 15 : L <= 19 ? 20 : 30);
  const baked = [
    convertMonsterHp(rawMax, L, { adjustment: "elite" }), convertMonsterHp(rawMax, L, { adjustment: "weak" }),
    Math.max(4, rhu(Math.max(1, rawMax - old) * sHp(L))),
  ];
  if (baked.includes(Number(stored?.max)) && Number(stored?.max) !== plain) {
    actorUpdate["system.attributes.hp.max"] = plain;
    // Measured against the corrected prepared maximum (plain + Trueworld's step).
    // A creature that was full on the old prepared maximum is full again: the old
    // conversion's value write was clamped by PF2e's own step, low for Weak.
    const top = plain + twHpStep(rawMax, L, adjustment);
    const wasFull = Number(stored?.value) >= Number(stored?.max) + pf2eHpStep(L, adjustment);
    actorUpdate["system.attributes.hp.value"] = wasFull ? top : Math.max(0, Math.min(Number(stored?.value) || 0, top));
  }
  const itemUpdates = [];
  for (const backup of rawBackup?.items ?? []) {
    const first = Object.entries(backup?.damageRolls ?? {})[0];
    if (!first || typeof first[1]?.damage !== "string") continue;
    const [key, roll] = first;
    const now = (stored?.items ?? []).find((i) => i._id === backup._id)?.damageRolls?.[key]?.damage;
    const was = ["elite", "weak"].map((a) => convertDamage({ branchHint: "mobStrike", level: L, formula: roll.damage, adjustment: a }).formula);
    const fix = convertDamage({ branchHint: "mobStrike", level: L, formula: roll.damage }).formula;
    if (was.includes(now) && now !== fix) itemUpdates.push({ _id: backup._id, [`system.damageRolls.${key}.damage`]: fix });
  }
  return Object.keys(actorUpdate).length || itemUpdates.length ? { actorUpdate, itemUpdates } : null;
}

export function convertResistance(rawValue, level) {
  const v = Number(rawValue) || 0;
  if (v <= 0) return 0;
  const L = clampLevel(level);
  if (L <= 1) return rhu(v);
  return Math.max(1, rhu(v * sPc(L)));
}

export function convertRegen(rawValue, level) {
  const v = Number(rawValue) || 0;
  if (v <= 0) return 0;
  const L = clampLevel(level);
  if (L <= 1) return rhu(v);
  return Math.max(1, rhu(v * sHp(L)));
}

const HP_DETAIL_RE = /\b(regeneration|fast healing)(\s+)(\d+)/gi;

/** "regeneration 30 (deactivated by acid)" → the HP % column on every printed number (GM Guide §4 step 4). */
export function convertHpDetails(text, level) {
  const L = clampLevel(level);
  if (L <= 1 || typeof text !== "string" || !text) return text;
  return text.replace(HP_DETAIL_RE, (_m, word, sp, n) => `${word}${sp}${convertRegen(Number(n), L)}`);
}

/* ── Dice Expression Parsing & Nearest-Die Step-Down Re-Synthesizer ──────── */

const DIE_FACES = [4, 6, 8, 10, 12];

/** Parse simple dice expression like "2d8+9", "4d4 + 1d12", "50", "1d6". */
export function parseDiceFormula(formula) {
  const s = String(formula ?? "").trim();
  const dice = [];
  let flat = 0;
  const tokenRe = /([+-]?\s*\d+d\d+|[+-]?\s*\d+)/gi;
  let m;
  while ((m = tokenRe.exec(s)) !== null) {
    const tok = m[1].replace(/\s+/g, "");
    if (/d/i.test(tok)) {
      const [cStr, fStr] = tok.toLowerCase().split("d");
      const count = parseInt(cStr, 10);
      const face = parseInt(fStr, 10);
      if (count > 0 && face > 1) dice.push({ count, face });
    } else {
      flat += parseInt(tok, 10) || 0;
    }
  }
  const average = dice.reduce((acc, d) => acc + d.count * ((d.face + 1) / 2), flat);
  return { dice, flat, average };
}

/** Select primary die face F by largest expected raw damage; ties pick larger face. */
export function selectPrimaryDie(dice) {
  if (!Array.isArray(dice) || !dice.length) return null;
  const byFace = new Map();
  for (const d of dice) {
    const expected = d.count * ((d.face + 1) / 2);
    byFace.set(d.face, (byFace.get(d.face) ?? 0) + expected);
  }
  let bestFace = null;
  let bestExp = -1;
  for (const [face, exp] of byFace.entries()) {
    if (exp > bestExp || (exp === bestExp && face > bestFace)) {
      bestExp = exp;
      bestFace = face;
    }
  }
  return bestFace;
}

/** Nearest-Die Step-Down Re-Synthesizer for Lv 2+ Monster Strike/Single-Target instances. */
export function resynthStrike(targetAvg, primaryFace) {
  const T = Math.max(1, Number(targetAvg) || 1);
  const F = DIE_FACES.includes(primaryFace) ? primaryFace : 6;
  const avgF = (F + 1) / 2;
  if (T < avgF) {
    if (T < 2.0) return String(Math.max(1, rhu(T)));
    const candidates = DIE_FACES.filter((d) => d <= F);
    let best = candidates[0];
    let bestDiff = Infinity;
    for (const d of candidates) {
      const diff = Math.abs((d + 1) / 2 - T);
      if (diff < bestDiff - 1e-9 || (Math.abs(diff - bestDiff) <= 1e-9 && d < best)) {
        bestDiff = diff;
        best = d;
      }
    }
    return `1d${best}`;
  }
  const n = Math.max(1, rhu((0.55 * T) / avgF));
  const flat = Math.max(0, rhu(T - n * avgF));
  return flat > 0 ? `${n}d${F}+${flat}` : `${n}d${F}`;
}

/* ── Exhaustive 7-Branch Single-Route Damage Precedence Tree ─────────────── */

export const UUID_OVERRIDES = Object.freeze({
  heal: ({ rank = 1, actions = 2, mode = "healing" }) => {
    const R = clamp(Math.trunc(rank), 1, 10);
    if (mode === "damage" || actions !== 2) {
      return R === 1 ? "1d8" : `1d8+${R - 1}d6`;
    }
    return R === 1 ? "1d8+6" : `1d8+${R - 1}d6+${6 + 2 * (R - 1)}`;
  },
  harm: ({ rank = 1, actions = 2, mode = "damage" }) =>
    UUID_OVERRIDES.heal({ rank, actions, mode }),
  soothe: ({ rank = 1 }) => {
    const R = clamp(Math.trunc(rank), 1, 10);
    return R === 1 ? "1d10+4" : `1d10+${R - 1}d6+${4 + 2 * (R - 1)}`;
  },
  layOnHands: ({ rank = 1 }) => String(6 + 3 * (clamp(Math.trunc(rank), 1, 10) - 1)),
  wholenessOfBody: ({ rank = 1 }) => String(8 + 4 * (clamp(Math.trunc(rank), 1, 10) - 1)),
  protectorTree: ({ rank = 1 }) => String(6 + 4 * (clamp(Math.trunc(rank), 1, 10) - 1)),
  elixirOfLife: ({ tier = 1 }) => {
    const table = ["1d6", "2d6+4", "3d6+8", "4d6+14", "5d6+20", "6d6+26"];
    return table[clamp(Math.trunc(tier), 1, 6) - 1];
  },
  forceBarrage: ({ rank = 1, actions = 1 }) => {
    const R = clamp(Math.trunc(rank), 1, 10);
    const a = clamp(Math.trunc(actions), 1, 3);
    const rawMissiles = a * (1 + Math.floor((R - 1) / 2));
    const missiles = Math.max(a, rhu(rawMissiles * sSpell(R)));
    return `${missiles}d4+${missiles}`;
  },
});

export const TREAT_WOUNDS_TABLE = Object.freeze({
  trained: { dc: 14, formula: "2d6" },
  expert: { dc: 18, formula: "2d6+6" },
  master: { dc: 22, formula: "3d6+12" },
  legendary: { dc: 26, formula: "4d6+26" },
});

export function shieldCantripHardness(rank) {
  const tier = tierOfSpellRank(rank);
  return [3, 5, 7, 9][tier - 1];
}

function scaleDiceTermsByScalar(parsed, scalar, { sumSameFace = false } = {}) {
  const out = [];
  let dice = parsed.dice;
  if (sumSameFace) {
    const merged = new Map();
    for (const d of dice) merged.set(d.face, (merged.get(d.face) ?? 0) + d.count);
    dice = [...merged.entries()].map(([face, count]) => ({ count, face }));
  }
  for (const d of dice) {
    const n = Math.max(1, rhu(d.count * scalar));
    out.push(`${n}d${d.face}`);
  }
  if (parsed.flat !== 0) {
    const scaledFlat = dice.length ? rhu(parsed.flat * scalar) : Math.max(1, rhu(parsed.flat * scalar));
    if (scaledFlat > 0) out.push(String(scaledFlat));
  }
  return out.length ? out.join("+") : "1";
}

/**
 * Single-route 7-branch damage/healing converter.
 */
export function convertDamage(entry) {
  const kind = entry?.branchHint ?? "default";

  // Branch 1: Explicit UUID Override
  if (kind === "override" || (entry?.overrideKey && UUID_OVERRIDES[entry.overrideKey])) {
    const fn = UUID_OVERRIDES[entry.overrideKey];
    return { branch: 1, formula: fn ? fn(entry) : String(entry.formula ?? "") };
  }

  // Branch 2: PC-Cast Spell, Focus, Amped Cantrip, Class Blast, Battle-Form Strike, Unlisted Heal/Temp-HP
  if (kind === "pcSpell") {
    const R = entry.rank != null ? clamp(Math.trunc(entry.rank), 1, 10) : rankFromLevel(entry.level ?? 1);
    const scalar = sSpell(R);
    if (Array.isArray(entry.instances) && entry.instances.length) {
      const grouped = new Map();
      for (const inst of entry.instances) {
        const key = `${inst.type ?? "untyped"}|${inst.persistent ? "p" : "n"}`;
        const cur = grouped.get(key) ?? { type: inst.type ?? "untyped", persistent: !!inst.persistent, dice: [], flat: 0 };
        const p = parseDiceFormula(inst.formula);
        cur.dice.push(...p.dice);
        cur.flat += p.flat;
        grouped.set(key, cur);
      }
      const instances = [...grouped.values()].map((g) => ({
        type: g.type,
        persistent: g.persistent,
        formula: scaleDiceTermsByScalar(g, scalar, { sumSameFace: true }),
      }));
      return { branch: 2, scalar, instances };
    }
    const parsed = parseDiceFormula(entry.formula);
    return { branch: 2, scalar, formula: scaleDiceTermsByScalar(parsed, scalar, { sumSameFace: true }) };
  }

  // Branch 5: Hazards (Exclusive Owner)
  if (kind === "hazard") {
    const L = clampLevel(entry.level ?? 1);
    const spc = sPc(L);
    const hp = entry.hazardHp != null ? (L <= 1 ? rhu(entry.hazardHp) : Math.max(1, rhu(entry.hazardHp * spc))) : undefined;
    const bt = entry.hazardBt != null ? (L <= 1 ? rhu(entry.hazardBt) : Math.max(1, rhu(entry.hazardBt * spc))) : undefined;
    const hardness = entry.hazardHardness != null ? (L <= 1 ? rhu(entry.hazardHardness) : Math.max(0, rhu(entry.hazardHardness * spc))) : undefined;
    const dmgRes = entry.formula || entry.instances
      ? convertDamage({ ...entry, branchHint: entry.isArea ? "mobArea" : "mobStrike" })
      : null;
    return {
      branch: 5,
      hp,
      bt,
      hardness,
      formula: dmgRes?.formula,
      instances: dmgRes?.instances,
    };
  }

  // Branch 6: Conjured Walls & Objects
  if (kind === "wall") {
    const R = clamp(Math.trunc(entry.rank ?? 1), 1, 10);
    const L = clampLevel(2 * R);
    return {
      branch: 6,
      hp: Math.max(1, rhu((entry.wallHp ?? 10) * sHp(L))),
      hardness: Math.max(1, rhu((entry.wallHardness ?? 5) * sMob(L))),
    };
  }

  // Branch 3: Non-Hazard Monster Spell, Breath, Area Ability, Area Death Burst
  if (kind === "mobArea") {
    const L = clampLevel(entry.level ?? 1);
    const scalar = sMob(L);
    if (L <= 1) {
      return { branch: 3, scalar: 1.0, formula: entry.formula, instances: entry.instances };
    }
    if (Array.isArray(entry.instances) && entry.instances.length) {
      return {
        branch: 3,
        scalar,
        instances: entry.instances.map((inst) => ({
          type: inst.type ?? "untyped",
          persistent: !!inst.persistent,
          formula: scaleDiceTermsByScalar(parseDiceFormula(inst.formula), scalar),
        })),
      };
    }
    return {
      branch: 3,
      scalar,
      formula: scaleDiceTermsByScalar(parseDiceFormula(entry.formula), scalar),
    };
  }

  // Branch 4: Non-Hazard Monster Strikes, Poisons, Persistent, Non-Area Specials
  if (kind === "mobStrike") {
    const L = clampLevel(entry.level ?? 1);
    const scalar = sMob(L);
    const adjFlat = entry.adjustment === "elite" ? 2 : entry.adjustment === "weak" ? -2 : 0;
    const convertOne = (formula, isPrimary = true) => {
      if (L <= 1) return String(formula ?? "").trim();
      const parsed = parseDiceFormula(formula);
      const rawAvg = Math.max(1, parsed.average + (isPrimary ? adjFlat : 0));
      const T = Math.max(1, rawAvg * scalar);
      if (!parsed.dice.length) return String(Math.max(1, rhu(T)));
      const F = selectPrimaryDie(parsed.dice);
      return resynthStrike(T, F);
    };
    if (Array.isArray(entry.instances) && entry.instances.length) {
      return {
        branch: 4,
        scalar,
        instances: entry.instances.map((inst, idx) => ({
          type: inst.type ?? "untyped",
          persistent: !!inst.persistent,
          formula: convertOne(inst.formula, idx === 0),
        })),
      };
    }
    return { branch: 4, scalar, formula: convertOne(entry.formula, true) };
  }

  // Branch 7: Default (PC Weapons, Bombs, Ammo, Non-Spell Class Features; a PC item's inline damage is
  // inline.mjs `policyFor`'s, where snares, talismans and non-magical gear roll on their rank)
  return { branch: 7, scalar: 1.0, formula: entry?.formula, instances: entry?.instances };
}

/* ── Pure Idempotent NPC / Hazard Conversion & Revert Planner ────────────── */

const DAMAGE_ENRICHER_RE = /@Damage\[((?:[^[\]|]|\[[^\]]*\])+)(\|[^\]]*)?\]/gi;
const CHECK_RE = /@Check\[([^\]]*)\]/gi;
const CHECK_PARAM_DC_RE = /(\bdc:)(\d+)/i;
const ACT_DC_RE = /(\[\[\/act [^\]]*?\bdc=)(\d+)/gi;
const PLAIN_DC_RE = /(\bDC\s+)(\d+)/g;
/** Prose right after a DC that makes it a flat check's ("DC 5 flat check", "DC 11 <em>flat</em>"). */
const FLAT_AFTER_RE = /^(?:\s|&nbsp;|<[^>]+>)*flat\b/i;
/** Prose right before a DC that makes it a flat check's ("a flat check (DC 5)", "flat check against DC 11"). */
const FLAT_BEFORE_RE = /\bflat(?:\s+checks?)?(?:\s|&nbsp;|<[^>]+>|\()*(?:(?:against|of|with|a|an|at)(?:\s|&nbsp;)+)*$/i;
/** No shifted DC is written below this: a DC under 1 is not a check anyone can fail. */
const MIN_SHIFTED_DC = 1;

/** Legacy pf2e-flatten modifier identifiers for migration cleanup before enabling native PWL. */
export const LEGACY_FLATTEN_LABEL = "Flattened Level Proficiency";
export const LEGACY_FLATTEN_SLUG = "flattened-level-proficiency";

/** True when an `@Check[...]` parameter list is a flat check (`flat` or `type:flat` anywhere in it). */
function isFlatCheckParams(params) {
  return String(params ?? "")
    .split("|")
    .some((p) => /^(?:type\s*:\s*)?flat$/i.test(p.trim()));
}

/**
 * Shift non-flat inline DCs (`@Check`, `[[/act ... dc=]]`, and `DC N` prose) by `-level`.
 * A flat check's DC is never a function of level, so it is never touched, in any form: an
 * `@Check` with `flat` / `type:flat` anywhere in its parameters, or prose that names a flat check
 * beside the DC. A shifted DC never drops below MIN_SHIFTED_DC.
 */
export function stripInlineDCs(text, level) {
  const L = Math.trunc(Number(level) || 0);
  if (!L || typeof text !== "string" || !text) return text;
  const shift = (v) => Math.max(MIN_SHIFTED_DC, Number(v) - L);
  return text
    .replace(CHECK_RE, (full, params) =>
      isFlatCheckParams(params) ? full : `@Check[${params.replace(CHECK_PARAM_DC_RE, (_m, k, v) => `${k}${shift(v)}`)}]`,
    )
    .replace(ACT_DC_RE, (_m, k, v) => `${k}${shift(v)}`)
    .replace(PLAIN_DC_RE, (full, k, v, offset, whole) => {
      const after = whole.slice(offset + full.length, offset + full.length + 40);
      const before = whole.slice(Math.max(0, offset - 40), offset);
      if (FLAT_AFTER_RE.test(after) || FLAT_BEFORE_RE.test(before)) return full;
      return `${k}${shift(v)}`;
    });
}

/** True when a customModifier entry is the legacy pf2e-flatten modifier. */
export function isLegacyFlattenModifier(mod) {
  if (!mod || typeof mod !== "object") return false;
  return mod.slug === LEGACY_FLATTEN_SLUG || mod.label === LEGACY_FLATTEN_LABEL;
}

/** Split top-level comma-separated entries inside a PF2e `{a[t1],b[t2]}` damage pool. */
function splitTopLevelPool(inner) {
  const parts = [];
  let depth = 0;
  let cur = "";
  for (const ch of inner) {
    if (ch === "[" || ch === "(" || ch === "{") depth += 1;
    else if (ch === "]" || ch === ")" || ch === "}") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      parts.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur);
  return parts;
}

function convertSingleTypedExpr(rawExpr, level, isArea) {
  const m = /^\s*([^[\]]+?)(\[[^\]]*\])?\s*$/.exec(rawExpr);
  if (!m) return rawExpr;
  let formula = m[1].trim();
  const tag = m[2] ?? "";
  const wrappedParens = formula.startsWith("(") && formula.endsWith(")");
  if (wrappedParens) formula = formula.slice(1, -1).trim();
  if (!/\d/.test(formula)) return rawExpr;
  // A formula that reads roll data (`(@actor.level)d6`) has no number until it is rolled; it is
  // scaled at render time instead (inline.mjs), never folded into a constant here.
  if (formula.includes("@")) return rawExpr;
  const res = convertDamage({ branchHint: isArea ? "mobArea" : "mobStrike", level, formula });
  const out = wrappedParens || (tag && /[+-]/.test(res.formula)) ? `(${res.formula})` : res.formula;
  return `${out}${tag}`;
}

/** Convert inline `@Damage[formula[type]]` and `@Damage[{a[t1],b[t2]}]` pool enrichers inside NPC/Hazard text. */
export function convertInlineDamageEnrichers(html, level, { isArea = true } = {}) {
  const L = clampLevel(level);
  if (L <= 1 || typeof html !== "string" || !html.includes("@Damage[")) return html;
  return html.replace(DAMAGE_ENRICHER_RE, (full, expr, tail = "") => {
    const trimmed = expr.trim();
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      const inner = trimmed.slice(1, -1);
      const parts = splitTopLevelPool(inner);
      if (!parts.length) return full;
      const converted = parts.map((p) => convertSingleTypedExpr(p, L, isArea));
      return `@Damage[{${converted.join(",")}}${tail}]`;
    }
    const converted = convertSingleTypedExpr(expr, L, isArea);
    return converted === expr ? full : `@Damage[${converted}${tail}]`;
  });
}

/**
 * Build an idempotent actor + embedded items conversion plan and exact rawBackup.
 *   - Strips printed `level` ONCE from NPC/Hazard d20 stats & DCs (AC, Saves, Perception/Stealth,
 *     Skills, Strikes, Lore, Spellcasting Attack/DC, Hazard Disable/Routine, inline DCs) for ALL levels.
 *   - Removes any legacy `pf2e-flatten` custom modifier so PWL is never subtracted twice.
 *   - Scales HP, Damage, Resistances/Weaknesses, and Hazard Hardness ONLY at Lv 2+ (Lv <= 1 stay raw).
 *   - Reads/writes Hazard Hardness at PF2e's actual `system.attributes.hardness` path.
 * Pure over plain actor object (`actor.toObject()`), so Node tests verify exact round-trips.
 */
export function buildActorConversionPlan(actorData, { adjustment = "none" } = {}) {
  if (!actorData || (actorData.type !== "npc" && actorData.type !== "hazard")) return null;
  const level = clampLevel(actorData.system?.details?.level?.value ?? 0);
  const isHazard = actorData.type === "hazard";
  const attrs = actorData.system?.attributes ?? {};
  const hardnessPath = attrs.hardness != null ? "system.attributes.hardness" : attrs.hp?.hardness != null ? "system.attributes.hp.hardness" : null;
  const rawHardness = hardnessPath === "system.attributes.hardness"
    ? Number(attrs.hardness)
    : hardnessPath === "system.attributes.hp.hardness"
      ? Number(attrs.hp.hardness)
      : null;

  const rawBackup = {
    level,
    hp: {
      max: Number(attrs.hp?.max ?? 1),
      value: Number(attrs.hp?.value ?? 1),
      ...(isHazard && rawHardness != null ? { hardness: rawHardness, hardnessPath } : {}),
      ...(isHazard && attrs.hp?.brokenThreshold != null ? { brokenThreshold: Number(attrs.hp.brokenThreshold) } : {}),
    },
    resistances: Array.isArray(attrs.resistances) ? attrs.resistances.map((r) => ({ ...r })) : null,
    weaknesses: Array.isArray(attrs.weaknesses) ? attrs.weaknesses.map((w) => ({ ...w })) : null,
    d20: {},
    legacyFlattenAll: null,
    items: [],
  };

  const actorUpdate = {};
  const itemUpdates = [];

  // 1. Remove legacy pf2e-flatten modifier if present (prevents double PWL subtraction)
  const allMods = actorData.system?.customModifiers?.all;
  if (Array.isArray(allMods) && allMods.some(isLegacyFlattenModifier)) {
    rawBackup.legacyFlattenAll = allMods.map((m) => ({ ...m }));
    actorUpdate["system.customModifiers.all"] = allMods.filter((m) => !isLegacyFlattenModifier(m));
  }

  // 2. Strip printed level ONCE from NPC/Hazard d20 stats & DCs (PF2e native PWL leaves NPCs intact)
  if (level !== 0) {
    const stripNum = (path, val) => {
      if (typeof val === "number" && Number.isFinite(val) && val !== 0) {
        rawBackup.d20[path] = val;
        actorUpdate[path] = val - level;
      }
    };
    const stripText = (path, val) => {
      if (typeof val !== "string" || !val) return;
      const next = stripInlineDCs(val, level);
      if (next !== val) {
        rawBackup.d20[path] = val;
        actorUpdate[path] = next;
      }
    };

    stripNum("system.attributes.ac.value", attrs.ac?.value);
    for (const save of ["fortitude", "reflex", "will"]) {
      stripNum(`system.saves.${save}.value`, actorData.system?.saves?.[save]?.value);
    }
    if (isHazard) {
      stripNum("system.attributes.stealth.value", attrs.stealth?.value);
      stripText("system.attributes.stealth.details", attrs.stealth?.details);
      stripText("system.details.disable", actorData.system?.details?.disable);
      stripText("system.details.routine", actorData.system?.details?.routine);
    } else {
      stripNum("system.perception.mod", actorData.system?.perception?.mod);
      for (const [slug, sk] of Object.entries(actorData.system?.skills ?? {})) {
        if (!sk || typeof sk !== "object") continue;
        if (typeof sk.base === "number" && Number.isFinite(sk.base)) {
          rawBackup.d20[`system.skills.${slug}.base`] = sk.base;
          actorUpdate[`system.skills.${slug}.base`] = sk.base - level;
        }
        if (Array.isArray(sk.special) && sk.special.some((s) => typeof s?.base === "number")) {
          rawBackup.d20[`system.skills.${slug}.special`] = sk.special.map((s) => ({ ...s }));
          actorUpdate[`system.skills.${slug}.special`] = sk.special.map((s) =>
            typeof s?.base === "number" ? { ...s, base: s.base - level } : { ...s },
          );
        }
      }
    }
  }

  // Embedded items: one rule per item, shared with an item added after conversion.
  for (const item of actorData.items ?? []) {
    const itemPlan = buildItemConversionPlan(item, level);
    if (!itemPlan) continue;
    rawBackup.items.push(itemPlan.backup);
    itemUpdates.push(itemPlan.update);
  }

  // 3. Lv <= 1: HP, Damage, Resistances stay 100% raw unchanged
  if (level <= 1) {
    return { level, rawBackup, actorUpdate, itemUpdates, scaled: false, stripped: level !== 0 };
  }

  // 4. Lv 2+: Scale HP, Resistances/Weaknesses, Hazard Hardness, Strikes & Area abilities
  const rawMax = rawBackup.hp.max;
  const rawVal = rawBackup.hp.value;
  let convertedBt = null;
  if (isHazard) {
    const hz = convertDamage({
      branchHint: "hazard",
      level,
      hazardHp: rawMax,
      hazardBt: rawBackup.hp.brokenThreshold ?? Math.floor(rawMax / 2),
      hazardHardness: rawHardness ?? 0,
    });
    convertedBt = hz.bt;
    actorUpdate["system.attributes.hp.max"] = hz.hp;
    actorUpdate["system.attributes.hp.value"] = rawVal >= rawMax ? hz.hp : Math.min(rawVal, hz.hp);
    if (hardnessPath) actorUpdate[hardnessPath] = hz.hardness;
    actorUpdate["system.attributes.hp.brokenThreshold"] = hz.bt;

    // Also scale inline @Damage[...] enrichers inside Hazard routine text (Branch 5)
    const baseRoutine = actorUpdate["system.details.routine"] ?? actorData.system?.details?.routine;
    if (typeof baseRoutine === "string" && baseRoutine) {
      const isArea = /@Template\[/i.test(baseRoutine) || /\b(cone|burst|line|emanation|area|all creatures)\b/i.test(baseRoutine);
      const nextRoutine = convertInlineDamageEnrichers(baseRoutine, level, { isArea });
      if (nextRoutine !== baseRoutine) {
        if (!("system.details.routine" in rawBackup.d20)) {
          rawBackup.d20["system.details.routine"] = actorData.system.details.routine;
        }
        actorUpdate["system.details.routine"] = nextRoutine;
      }
    }
  } else {
    // The plain conversion only. PF2e adds its Elite/Weak step to the stored
    // maximum at prepare time (and +2 to every Strike's damage at roll time);
    // folding the step in here as well counted it twice. The step itself is
    // put on the Trueworld ruler at prepare time (`twHpStep`). `hp.value` is
    // measured against PF2e's prepared maximum, so it carries the step.
    const newMax = convertMonsterHp(rawMax, level);
    const top = newMax + twHpStep(rawMax, level, adjustment);
    actorUpdate["system.attributes.hp.max"] = newMax;
    actorUpdate["system.attributes.hp.value"] = rawVal >= rawMax + pf2eHpStep(level, adjustment) ? top : Math.max(0, Math.min(rawVal, top));
  }

  if (rawBackup.resistances) {
    actorUpdate["system.attributes.resistances"] = rawBackup.resistances.map((r) => ({
      ...r,
      value: convertResistance(r.value, level),
    }));
  }
  if (rawBackup.weaknesses) {
    actorUpdate["system.attributes.weaknesses"] = rawBackup.weaknesses.map((w) => ({
      ...w,
      value: convertResistance(w.value, level),
    }));
  }
  // The Regeneration / Fast Healing a creature prints beside its HP (its rule element is scaled
  // when PF2e resolves it, mob-rules.mjs).
  const hpDetails = attrs.hp?.details;
  const nextDetails = convertHpDetails(hpDetails, level);
  if (typeof hpDetails === "string" && nextDetails !== hpDetails) {
    rawBackup.d20["system.attributes.hp.details"] = hpDetails;
    actorUpdate["system.attributes.hp.details"] = nextDetails;
  }

  return { level, rawBackup, actorUpdate, itemUpdates, convertedBt, scaled: true, stripped: true };
}

/**
 * One embedded item's conversion at `level`: the level stripped from a Strike's
 * bonus, a Lore, a spellcasting entry's attack and DC and an ability's inline
 * DCs, and (Lv 2+) a Strike's damage and an ability's inline damage scaled.
 * Returns `{ backup, update }` (the printed values, in `rawBackup.items`' shape,
 * and the item update), or null when nothing on the item changes. The whole
 * creature's plan and an item added to a converted creature both come here, so
 * the two can never disagree.
 */
export function buildItemConversionPlan(item, level) {
  const id = item?._id ?? item?.id;
  if (!id) return null;
  level = clampLevel(level);
  const backup = { _id: id };
  const update = { _id: id };

  if (level !== 0) {
    if (item.type === "melee" && typeof item.system?.bonus?.value === "number") {
      backup.bonus = item.system.bonus.value;
      update["system.bonus.value"] = item.system.bonus.value - level;
    } else if (item.type === "lore" && typeof item.system?.mod?.value === "number") {
      backup.mod = item.system.mod.value;
      update["system.mod.value"] = item.system.mod.value - level;
    } else if (item.type === "spellcastingEntry" && item.system?.spelldc) {
      const sd = item.system.spelldc;
      if (typeof sd.value === "number" && sd.value !== 0) {
        backup.spellAtk = sd.value;
        update["system.spelldc.value"] = sd.value - level;
      }
      if (typeof sd.dc === "number" && sd.dc !== 0) {
        backup.spellDc = sd.dc;
        update["system.spelldc.dc"] = sd.dc - level;
      }
    } else if (item.type === "action" && typeof item.system?.description?.value === "string") {
      const origDesc = item.system.description.value;
      const strippedDesc = stripInlineDCs(origDesc, level);
      if (strippedDesc !== origDesc) {
        backup.description = origDesc;
        update["system.description.value"] = strippedDesc;
      }
    }
  }

  if (level >= 2) {
    if (item.type === "melee" && item.system?.damageRolls && typeof item.system.damageRolls === "object") {
      const origRolls = {};
      const nextRolls = {};
      let changed = false;
      for (const [key, roll] of Object.entries(item.system.damageRolls)) {
        if (!roll || typeof roll.damage !== "string") continue;
        origRolls[key] = { ...roll };
        const conv = convertDamage({ branchHint: "mobStrike", level, formula: roll.damage, adjustment: "none" });
        nextRolls[key] = { ...roll, damage: conv.formula };
        if (conv.formula !== roll.damage) changed = true;
      }
      if (changed) {
        backup.damageRolls = origRolls;
        update["system.damageRolls"] = nextRolls;
      }
    } else if (item.type === "action" && typeof item.system?.description?.value === "string") {
      const baseDesc = update["system.description.value"] ?? item.system.description.value;
      const traits = item.system?.traits?.value ?? [];
      const isArea = traits.includes("area") || /@Template\[/i.test(baseDesc) || /\b(cone|burst|line|emanation|breath)\b/i.test(baseDesc);
      const nextDesc = convertInlineDamageEnrichers(baseDesc, level, { isArea });
      if (nextDesc !== baseDesc) {
        if (backup.description === undefined) backup.description = item.system.description.value;
        update["system.description.value"] = nextDesc;
      }
    }
  }

  if (Object.keys(update).length <= 1) return null;
  update[ITEM_MARK] = true;
  return { backup, update };
}

/** Build the exact revert plan from a stored `rawBackup`. */
export function buildActorRevertPlan(rawBackup) {
  if (!rawBackup || typeof rawBackup !== "object") return null;
  const actorUpdate = {};
  if (rawBackup.hp) {
    actorUpdate["system.attributes.hp.max"] = rawBackup.hp.max;
    actorUpdate["system.attributes.hp.value"] = rawBackup.hp.value;
    if (rawBackup.hp.hardness != null) {
      actorUpdate[rawBackup.hp.hardnessPath ?? "system.attributes.hardness"] = rawBackup.hp.hardness;
    }
    if (rawBackup.hp.brokenThreshold != null) actorUpdate["system.attributes.hp.brokenThreshold"] = rawBackup.hp.brokenThreshold;
  }
  if (rawBackup.resistances) actorUpdate["system.attributes.resistances"] = rawBackup.resistances.map((r) => ({ ...r }));
  if (rawBackup.weaknesses) actorUpdate["system.attributes.weaknesses"] = rawBackup.weaknesses.map((w) => ({ ...w }));
  // rawBackup.d20 is written with dotted keys, but Foundry stores a flag
  // expanded, so it reads back as { system: { … } }. Left nested, that one
  // "system" key replaces every other path in the update (HP, resistances,
  // weaknesses), and reconstructRawFromBackup replaces the whole system with it.
  const flat = (obj, prefix) => Object.entries(obj ?? {}).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" && !Array.isArray(v) ? flat(v, path) : [[path, v]];
  });
  for (const [path, val] of flat(rawBackup.d20, "")) {
    actorUpdate[path] = Array.isArray(val) ? val.map((v) => (v && typeof v === "object" ? { ...v } : v)) : val;
  }
  if (rawBackup.legacyFlattenAll) {
    actorUpdate["system.customModifiers.all"] = rawBackup.legacyFlattenAll.map((m) => ({ ...m }));
  }
  const itemUpdates = (rawBackup.items ?? []).map((entry) => {
    const out = { _id: entry._id };
    if (entry.damageRolls) out["system.damageRolls"] = entry.damageRolls;
    if (entry.description !== undefined) out["system.description.value"] = entry.description;
    if (entry.bonus !== undefined) out["system.bonus.value"] = entry.bonus;
    if (entry.mod !== undefined) out["system.mod.value"] = entry.mod;
    if (entry.spellAtk !== undefined) out["system.spelldc.value"] = entry.spellAtk;
    if (entry.spellDc !== undefined) out["system.spelldc.dc"] = entry.spellDc;
    out[ITEM_MARK] = false;
    return out;
  });
  return { actorUpdate, itemUpdates };
}

/**
 * Pure 7-branch router for live PF2e spell damage / healing (Branch 1 UUID overrides,
 * Branch 2 PC spells/focus/amped cantrips, Branch 3 NPC spells).
 */
export function convertLiveSpellDamage({
  slug = "",
  rank = 1,
  actions = 2,
  mode = "damage",
  actorType = "character",
  actorLevel = 1,
  instances = [],
} = {}) {
  const norm = String(slug ?? "").toLowerCase().replace(/[^a-z0-9-]/g, "");
  const overrideMap = {
    heal: "heal",
    harm: "harm",
    soothe: "soothe",
    "lay-on-hands": "layOnHands",
    "wholeness-of-body": "wholenessOfBody",
    "force-barrage": "forceBarrage",
    "protector-tree": "protectorTree",
  };
  if (overrideMap[norm]) {
    const overrideKey = overrideMap[norm];
    return convertDamage({ branchHint: "override", overrideKey, rank, actions, mode });
  }
  if (actorType === "npc" || actorType === "hazard") {
    return convertDamage({ branchHint: "mobArea", level: actorLevel, instances });
  }
  return convertDamage({ branchHint: "pcSpell", rank, instances });
}

/* ── Shields, Reinforcing Runes & Bounded Economy ────────────────────────── */

const STURDY_FLOOR_TIERS = [
  { level: 4, rawHp: 64 },
  { level: 7, rawHp: 80 },
  { level: 10, rawHp: 104 },
  { level: 13, rawHp: 120 },
  { level: 16, rawHp: 136 },
  { level: 19, rawHp: 160 },
];

export function convertShield({ rawHardness = 5, rawHp = 20, shieldLevel = 0, runeLevel = 0, sturdy = false }) {
  const L = clampLevel(Math.max(Number(shieldLevel) || 0, Number(runeLevel) || 0));
  if (L <= 1 && !sturdy) {
    return { hardness: 3, hp: Math.max(1, rhu(rawHp)), bt: Math.floor(Math.max(1, rhu(rawHp)) / 2) };
  }
  const hardness = Math.max(1, rhu(rawHardness * sMob(L)));
  let hp = Math.max(1, rhu(rawHp * sHp(L)));
  if (sturdy) {
    let prevFloor = 0;
    for (const tier of STURDY_FLOOR_TIERS) {
      const converted = Math.max(prevFloor, rhu(tier.rawHp * sHp(tier.level)));
      if (tier.level <= L) prevFloor = converted;
    }
    hp = Math.max(hp, prevFloor);
  }
  return { hardness, hp, bt: Math.floor(hp / 2) };
}

export function convertItemPrice(rawGp, kind = "permanent", { silverStandard = false } = {}) {
  const raw = Math.max(0, Number(rawGp) || 0);
  let out;
  if (kind === "consumable") {
    if (raw <= 15) {
      out = Math.min(raw, Math.max(0.1, raw * 0.5));
    } else {
      out = 0.5 * 15 * Math.sqrt(raw / 15);
    }
  } else {
    out = raw <= 15 ? raw : 15 * Math.sqrt(raw / 15);
  }
  if (silverStandard) out /= 10;
  return roundPriceGp(out);
}

export function convertCoinHoard(rawGp, sourceLevel, { silverStandard = false } = {}) {
  const raw = Math.max(0, Number(rawGp) || 0);
  let out = raw * cGp(sourceLevel);
  if (silverStandard) out /= 10;
  return roundPriceGp(out);
}

export function upgradePriceDiff(fromRawGp, toRawGp, opts = {}) {
  return Math.max(0, roundPriceGp(convertItemPrice(toRawGp, "permanent", opts) - convertItemPrice(fromRawGp, "permanent", opts)));
}

/* ── Unified World DC Ladder, Scoped Assurance & Tier-Gated Incapacitation ─ */

export const WORLD_LADDER = Object.freeze({
  untrained: { dc: 10, earnGp: 0.1, assurance: null },
  trained: { dc: 14, earnGp: 0.2, assurance: 14 },
  expert: { dc: 18, earnGp: 0.5, assurance: 17 },
  master: { dc: 22, earnGp: 1.5, assurance: 20 },
  legendary: { dc: 26, earnGp: 4.0, assurance: 23 },
});

const PROF_MOD = Object.freeze({ untrained: -2, trained: 2, expert: 4, master: 6, legendary: 8 });

/** Scoped Assurance: 11 + 1.5*Prof ONLY on §2 World Ladder; 10 + Prof everywhere else. */
export function assuranceResult(rank, { onWorldLadder = false } = {}) {
  const prof = PROF_MOD[rank] ?? 0;
  if (prof <= 0) return 10;
  return onWorldLadder ? 11 + Math.round(1.5 * prof) : 10 + prof;
}

/** Determine whether a PF2e check context targets the fixed §2 World DC Ladder (not a creature/hazard/item DC). */
export function isWorldLadderCheck({ options = [], hasTargetActor = false, dcSlug = null } = {}) {
  const optSet = options instanceof Set ? options : new Set(Array.isArray(options) ? options : []);
  if (optSet.has("trueworld:world-ladder")) return true;
  if (hasTargetActor || dcSlug) return false;
  for (const tag of WORLD_LADDER_OPTIONS) {
    if (optSet.has(tag)) return true;
  }
  return false;
}

export function triggersIncapacitation({ effectTier, effectLevel, targetLevel, targetIsApex = false }) {
  const tLv = Math.trunc(Number(targetLevel) || 0);
  const eLv = Math.trunc(Number(effectLevel) || 0);
  const tTier = tierOfLevel(tLv);
  const eTier = effectTier ?? tierOfLevel(eLv);
  if (tTier > eTier) return { triggers: true, reason: "higherTier" };
  if (targetIsApex && tLv > eLv) return { triggers: true, reason: "apexHigherLevel" };
  if (tLv >= eLv + 3) return { triggers: true, reason: "levelGap" };
  return { triggers: false, reason: null };
}

/* ── Armor Weight Identity & 5-Step Damage → Trauma Resolution ───────────── */

export function armorIdentity(weight, potency = 0, { hasArmorSpec = false } = {}) {
  const pot = clamp(Math.trunc(Number(potency) || 0), 0, 3);
  switch (weight) {
    case "unarmored":
      return { speedBonus: 5, areaReflexBonus: hasArmorSpec ? 1 : 0 };
    case "light":
      return { initBonus: 1 + (hasArmorSpec ? 1 : 0), escapeTumbleBonus: 1 + (hasArmorSpec ? 1 : 0) };
    case "medium":
      return { critBuffer: [3, 6, 9, 12][pot] + (hasArmorSpec ? 2 : 0) };
    case "heavy":
      return { spResistance: [1, 1, 2, 3][pot] + (hasArmorSpec ? 1 : 0) };
    default:
      return {};
  }
}

export function computeDrainedMaxHp(baseMaxHp, drained, level) {
  const base = Math.max(1, Math.trunc(Number(baseMaxHp) || 1));
  const d = Math.max(0, Math.trunc(Number(drained) || 0));
  return Math.max(1, base - d * lvt(level));
}

export function computeRecoverableCeiling(baseMaxHp, { trauma = 0, drained = 0, level = 1 } = {}) {
  const t = clamp(Math.trunc(Number(trauma) || 0), 0, 5);
  const drainedMax = computeDrainedMaxHp(baseMaxHp, drained, level);
  return Math.max(1, Math.floor((drainedMax * (10 - t)) / 10));
}

/** Exact Drained 0-HP guard: living PC never drops below 1; 0-HP PC stays at 0. */
export function applyDrainedHpGuard(oldHp, addedDrained, level) {
  const hp = Math.max(0, Math.trunc(Number(oldHp) || 0));
  const add = Math.max(0, Math.trunc(Number(addedDrained) || 0));
  if (add === 0) return hp;
  return Math.min(hp, Math.max(1, hp - add * lvt(level)));
}

export function effectiveDoomed(normalDoomed = 0, traumaDoomed = 0) {
  return Math.min(3, Math.max(0, Math.trunc(normalDoomed)) + Math.max(0, Math.trunc(traumaDoomed)));
}

/**
 * Evaluate Trauma-Doomed death boundary.
 * Newly raised Effective Doomed is checked ONLY when Dying increases (Recovery Success never kills!).
 */
export function checkTraumaDoomedDeath({ oldDying = 0, newDying = 0, effectiveDoomedValue = 0, isKnockout = false, preEventEffectiveDoomed = null }) {
  const eff = isKnockout && preEventEffectiveDoomed != null ? preEventEffectiveDoomed : effectiveDoomedValue;
  const threshold = Math.max(1, 4 - clamp(eff, 0, 3));
  if (!isKnockout && newDying <= oldDying) {
    return { dead: false, threshold };
  }
  return { dead: newDying >= threshold, threshold };
}

/**
 * Canonical 5-Step Damage → Trauma Resolution (Pre-Transform Medium Buffer, No Guardian Double-Dip).
 * Matches GV-19, GV-20, GV-23, GV-24 verbatim.
 */
export function resolveDamageTrauma({
  rawDamage,
  normalHitDamage = null,
  isCrit = false,
  isCritFailSave = false,
  resistance = 0,
  mediumCritBuffer = 0,
  shieldHardness = 0,
  shieldBlock = false,
  tempHp = 0,
  currentHp,
  baseMaxHp,
  trauma = 0,
  drained = 0,
  normalDoomed = 0,
  traumaDoomed = 0,
  level = 1,
  dying = 0,
  wounded = 0,
  redirectedToGuardian = false,
}) {
  const dmgIn = Math.max(0, Math.trunc(Number(rawDamage) || 0));
  const res = Math.max(0, Math.trunc(Number(resistance) || 0));
  const postRes = Math.max(0, dmgIn - res);

  // Step 1b: Pre-Transform Medium Armor Crit Buffer (Attack Crit only, floored at post-Res normal hit)
  let postBuffer = postRes;
  let bufferAbsorbed = 0;
  if (isCrit && mediumCritBuffer > 0 && postRes > 0) {
    const normRaw = normalHitDamage != null ? Math.max(0, Math.trunc(normalHitDamage)) : Math.floor(dmgIn / 2);
    const postResNormal = Math.max(0, normRaw - res);
    postBuffer = Math.max(postResNormal, postRes - mediumCritBuffer);
    bufferAbsorbed = Math.max(0, postRes - postBuffer);
  }

  // Step 1c: Shield Block (applied AFTER Pre-Transform Medium Buffer)
  let shieldDamage = 0;
  let postShield = postBuffer;
  if (shieldBlock && shieldHardness >= 0 && postBuffer > 0) {
    shieldDamage = Math.max(0, postBuffer - Math.max(0, Math.trunc(shieldHardness)));
    postShield = shieldDamage;
  }

  // Step 1d: Temporary HP
  const tempUsed = Math.min(Math.max(0, Math.trunc(tempHp)), postShield);
  const newTempHp = Math.max(0, Math.trunc(tempHp)) - tempUsed;
  const realHpLoss = Math.max(0, postShield - tempUsed);

  // Step 2: Apply Real-HP Loss
  const oldHp = Math.max(0, Math.trunc(currentHp));
  const newHpRaw = Math.max(0, oldHp - realHpLoss);

  // Step 3: Check Trauma Triggers (Max 1 Trauma per event; User-Locked 50% Severe Blow!)
  const droppedToZero = oldHp > 0 && newHpRaw === 0;
  const severeBlow = !droppedToZero && (isCrit || isCritFailSave) && realHpLoss >= 0.5 * baseMaxHp;
  const traumaGained = droppedToZero || severeBlow ? 1 : 0;

  const preEffDoomed = effectiveDoomed(normalDoomed, traumaDoomed);
  let newTrauma = clamp(Math.trunc(trauma), 0, 5);
  let newTraumaDoomed = Math.max(0, Math.trunc(traumaDoomed));
  if (traumaGained > 0) {
    if (newTrauma >= 5) newTraumaDoomed += 1;
    else newTrauma += 1;
  }

  // Step 4: Integer Recoverable Ceiling & Clamp
  const ceiling = computeRecoverableCeiling(baseMaxHp, { trauma: newTrauma, drained, level });
  const newHp = Math.min(newHpRaw, ceiling);

  // Step 5: Threshold penalties & knockout death check (uses pre-event Effective Doomed!)
  const penaltyAcSave = newTrauma >= 3 ? -1 : 0;
  const penaltySpeed = newTrauma >= 3 ? -5 : 0;
  let newDying = Math.max(0, Math.trunc(dying));
  let dead = false;
  if (droppedToZero) {
    const inc = (isCrit || isCritFailSave ? 2 : 1) + Math.max(0, Math.trunc(wounded));
    newDying = newDying + inc;
    dead = checkTraumaDoomedDeath({
      oldDying: dying,
      newDying,
      effectiveDoomedValue: effectiveDoomed(normalDoomed, newTraumaDoomed),
      isKnockout: true,
      preEventEffectiveDoomed: preEffDoomed,
    }).dead;
  }

  return {
    redirectedToGuardian: !!redirectedToGuardian,
    postRes,
    postBuffer,
    bufferAbsorbed,
    shieldDamage,
    tempUsed,
    newTempHp,
    realHpLoss,
    newHp,
    ceiling,
    traumaGained,
    traumaReason: droppedToZero ? "droppedToZero" : severeBlow ? "severeBlow" : null,
    newTrauma,
    newTraumaDoomed,
    effectiveDoomed: effectiveDoomed(normalDoomed, newTraumaDoomed),
    penaltyAcSave,
    penaltySpeed,
    newDying,
    dead,
  };
}

/** Summoner / Eidolon shared-pool AoE tie-break: highest damage → qualifiesSevereBlow → degree. */
const DEGREE_WEIGHT = Object.freeze({ criticalSuccess: 0, success: 1, failure: 2, criticalFailure: 3 });

export function resolveSummonerAoE(candidates) {
  if (!Array.isArray(candidates) || !candidates.length) return null;
  let best = candidates[0];
  for (let i = 1; i < candidates.length; i++) {
    const c = candidates[i];
    if ((c.damage ?? 0) !== (best.damage ?? 0)) {
      if ((c.damage ?? 0) > (best.damage ?? 0)) best = c;
      continue;
    }
    if (!!c.qualifiesSevereBlow !== !!best.qualifiesSevereBlow) {
      if (c.qualifiesSevereBlow) best = c;
      continue;
    }
    if ((DEGREE_WEIGHT[c.degree] ?? 0) > (DEGREE_WEIGHT[best.degree] ?? 0)) {
      best = c;
    }
  }
  return best;
}

/* ── Exploration Clock & Canonical 4-Step Overnight Rest ───────────────────── */

export function evaluateTensionRoll(site, dieValue, { campExposed = false } = {}) {
  const d = clamp(Math.trunc(Number(dieValue) || 6), 1, 6);
  if (site === "haven") return { die: d, outcome: "clear" };
  if (site === "dungeon" && campExposed) {
    return { die: d, outcome: d <= 2 ? "encounter" : "clear" };
  }
  if (d === 1) return { die: d, outcome: "encounter" };
  if (d === 2) return { die: d, outcome: "complication" };
  return { die: d, outcome: "clear" };
}

export function resolveOvernightRest({
  site = "camp",
  baseMaxHp,
  currentHp,
  trauma = 0,
  traumaDoomed = 0,
  normalDoomed = 0,
  drained = 0,
  level = 1,
  campSurgeryDegree = "none",
  expendedSlotsByRank = {},
  staffMaxCharges = 0,
}) {
  // Step 1: Ordinary condition decay (NOT Trauma-Doomed)
  const newDrained = Math.max(0, Math.trunc(drained) - 1);
  const newNormalDoomed = Math.max(0, Math.trunc(normalDoomed) - 1);

  // Step 2: Trauma clearing / Camp Surgery
  let newTrauma = clamp(Math.trunc(trauma), 0, 5);
  let newTraumaDoomed = Math.max(0, Math.trunc(traumaDoomed));
  if (site === "haven") {
    newTrauma = 0;
    newTraumaDoomed = 0;
  } else if (campSurgeryDegree === "criticalSuccess") {
    newTrauma = Math.max(0, newTrauma - 2);
  } else if (campSurgeryDegree === "success") {
    newTrauma = Math.max(0, newTrauma - 1);
  }

  // Step 3: Recalculate integer ceiling
  const ceiling = computeRecoverableCeiling(baseMaxHp, { trauma: newTrauma, drained: newDrained, level });

  // Step 4: Apply healing & resource recovery
  const hpHeal = site === "haven" ? ceiling : rhu(baseMaxHp * 0.5);
  const newHp = Math.min(ceiling, Math.max(0, Math.trunc(currentHp)) + hpHeal);

  const recoveredSlotsByRank = {};
  for (const [rank, spent] of Object.entries(expendedSlotsByRank)) {
    const s = Math.max(0, Math.trunc(spent));
    if (s === 0) recoveredSlotsByRank[rank] = 0;
    else recoveredSlotsByRank[rank] = site === "haven" ? s : Math.max(1, Math.ceil(s / 2));
  }
  const staffChargesRecovered = site === "haven" ? staffMaxCharges : Math.ceil(Math.max(0, staffMaxCharges) / 2);

  return {
    site,
    newDrained,
    newNormalDoomed,
    newTrauma,
    newTraumaDoomed,
    ceiling,
    newHp,
    recoveredSlotsByRank,
    staffChargesRecovered,
    wandsAndDailyItemsReset: site === "haven",
  };
}

/* ── Sandbox Encounter Engine, Danger Flags, XP & Morale ─────────────────── */

export function rateEncounter({ pcs = [], retainers = [], enemies = [] }) {
  const pcPr = pcs.reduce((s, p) => s + powerRating(p.level), 0);
  const retPr = retainers.reduce((s, r) => s + rhu(powerRating(r.level) * 0.5), 0);
  const previewPartyPr = Math.max(1, pcPr + retPr);

  const enemyPr = enemies.reduce((s, en) => {
    let base = en.customPr != null ? en.customPr : powerRating(en.level);
    if (en.kind === "simpleHazard") base = rhu(base * 0.25);
    if (en.adjustment === "elite") base = rhu(base * 1.5);
    else if (en.adjustment === "weak") base = rhu(base * 0.67);
    if (en.apex && !en.isTroop) base = rhu(base * 1.4);
    if (en.troopCount && en.troopCount >= 4) base = rhu(base * Math.sqrt(en.troopCount));
    return s + base * Math.max(1, Math.trunc(en.count ?? 1));
  }, 0);

  const ratio = enemyPr / previewPartyPr;
  const pct = Math.round(ratio * 1000) / 10;
  let band = "mythic";
  if (pct <= 25) band = "trivial";
  else if (pct <= 40) band = "low";
  else if (pct <= 60) band = "moderate";
  else if (pct <= 85) band = "severe";
  else if (pct <= 125) band = "extreme";

  const soloAdvisoryApex =
    enemies.length === 1 &&
    (enemies[0].count ?? 1) === 1 &&
    !enemies[0].isTroop &&
    !enemies[0].apex &&
    pcPr > 0 &&
    enemyPr / pcPr > 0.6;

  return { pcPr, retPr, previewPartyPr, enemyPr, ratio, pct, band, soloAdvisoryApex };
}

export function dangerFlagsForParty(pcs, enemies) {
  const flags = [];
  for (const pc of pcs) {
    const hp = Math.max(1, Number(pc.currentHp ?? pc.maxHp ?? 1));
    const ac = Number(pc.ac ?? 15);
    const reasons = [];
    for (const en of enemies) {
      const avgStrike = Number(en.avgStrike ?? targetModDmg(en.level));
      const avgArea = Number(en.avgArea ?? 0);
      const atk = Number(en.attack ?? (8 + rhu(0.45 * clampLevel(en.level))));
      if (avgStrike >= 0.5 * hp) reasons.push({ enemy: en.name, type: "strike50", value: avgStrike });
      if (avgArea >= 0.5 * hp) reasons.push({ enemy: en.name, type: "area50", value: avgArea });
      if (en.disablingAffliction) reasons.push({ enemy: en.name, type: "affliction" });
      if (atk + 16 >= ac + 10) reasons.push({ enemy: en.name, type: "crit25", critOn: Math.max(2, ac + 10 - atk) });
    }
    if (reasons.length) flags.push({ pcId: pc.id, name: pc.name, level: pc.level, hp, reasons });
  }
  return flags;
}

export function medianPcLevel(levels) {
  const sorted = [...levels].map((n) => Math.trunc(Number(n) || 1)).sort((a, b) => a - b);
  if (!sorted.length) return 1;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return Math.floor((sorted[mid - 1] + sorted[mid]) / 2);
}

export function catchUpXpMultiplier(pcLevel, sessionMedianLevel) {
  const gap = Math.trunc(sessionMedianLevel) - Math.trunc(pcLevel);
  if (gap >= 4) return 2.0;
  if (gap >= 2) return 1.5;
  return 1.0;
}

export function computeObjectiveXp(tier = "major", { pcLevel = 1, medianLevel = 1 } = {}) {
  const base = tier === "minor" ? 30 : tier === "decisive" ? 120 : 80;
  return rhu(base * catchUpXpMultiplier(pcLevel, medianLevel));
}

export function computeCombatXp(enemyPr, pcOnlyPartyPr, { pcLevel = 1, medianLevel = 1 } = {}) {
  const base = Math.min(200, rhu((160 * Math.max(0, enemyPr)) / Math.max(1, pcOnlyPartyPr)));
  return rhu(base * catchUpXpMultiplier(pcLevel, medianLevel));
}

export function moraleCheckDc({ highestIntimidationRank = "trained", partyTier = 1, enemyTier = 1 }) {
  const rankStep = { untrained: 0, trained: 1, expert: 2, master: 3, legendary: 4 }[highestIntimidationRank] ?? 1;
  return 10 + 2 * rankStep + 2 * (partyTier - enemyTier);
}

/* ── Authored Apex Bosses, Solo Control Cap & Breakable Parts ────────────── */

export function resolveSoloActionLoss({ condition, rawLostActions = 1, finalSaveDegree = "failure", isIncapacitation = false }) {
  const slug = String(condition ?? "").toLowerCase();
  const isDenied = ACTION_DENYING_CONDITIONS.includes(slug);
  if (!isDenied) return { actionsLost: 0, degradedLockout: false, bypassedCap: false, carryoverStunned: 0 };

  const bypassedCap = isIncapacitation && finalSaveDegree === "criticalFailure";
  if (bypassedCap) {
    return { actionsLost: Math.min(3, Math.max(1, rawLostActions)), degradedLockout: false, bypassedCap: true, carryoverStunned: 0 };
  }
  const degradedLockout = TOTAL_LOCKOUT_CONDITIONS.includes(slug);
  const carryoverStunned = slug === "stunned" ? Math.max(0, Math.trunc(rawLostActions) - 1) : 0;
  return { actionsLost: 1, degradedLockout, bypassedCap: false, carryoverStunned };
}

export function buildBossPart(templateId, bossMaxHp, bossLevel) {
  const tpl = PART_TEMPLATES[templateId] ?? PART_TEMPLATES.mobility;
  const threshold = Math.max(1, rhu(bossMaxHp * tpl.thresholdRatio));
  return {
    id: templateId,
    threshold,
    damageTaken: 0,
    broken: false,
    carapaceResDrop: 2 * halfLvt(bossLevel),
  };
}

export function buildSignatureBudget(bossLevel, templateId = "breath") {
  const tpl = SIGNATURE_TEMPLATES[templateId] ?? SIGNATURE_TEMPLATES.breath;
  const avg = rhu1(targetModDmg(bossLevel) * tpl.budgetMultiplier);
  return {
    ...tpl,
    averageDamage: avg,
    tempHpOption: templateId === "roar" ? 2 * lvt(bossLevel) : 0,
    formula: avg > 0 ? resynthStrike(avg, 6) : "",
  };
}

/* ── Ad-Hoc Troops Composer & Retainers ──────────────────────────────────── */

export function composeTroop({ indivHp, indivPr, indivAvgDmg, count = 4, primaryFace = 6 }) {
  const c = clamp(Math.trunc(Number(count) || 4), 4, 12);
  const size = c <= 6 ? "small" : "large";
  const segments = size === "small" ? 2 : 4;
  const hp = Math.max(4, rhu(indivHp * Math.sqrt(c)));
  const pr = Math.max(1, rhu(indivPr * Math.sqrt(c)));
  const volleyFullRaw = indivAvgDmg * (0.8 + 0.15 * c);
  const volleyFull = rhu1(volleyFullRaw);
  const volleyReduced1 = rhu1(volleyFullRaw * 0.67);
  const volleyReduced2 = size === "large" ? rhu1(volleyFullRaw * 0.33) : null;
  const thresholds = size === "small" ? [rhu(hp * 0.5)] : [rhu(hp * 0.66), rhu(hp * 0.33)];

  return {
    size,
    count: c,
    segments,
    hp,
    pr,
    thresholds,
    areaMultiplier: 1.5,
    volleyFull,
    volleyFullFormula: resynthStrike(volleyFullRaw, primaryFace),
    volleyReduced1,
    volleyReduced1Formula: resynthStrike(volleyFullRaw * 0.67, primaryFace),
    volleyReduced2,
    volleyReduced2Formula: volleyReduced2 != null ? resynthStrike(volleyFullRaw * 0.33, primaryFace) : null,
  };
}

export function retainerLevelCap(pcLevels) {
  return Math.max(0, medianPcLevel(pcLevels) - 1);
}

/* ── 4-Step PC-by-PC Cumulative Chase Retreat ────────────────────────────── */

export function evaluateChaseState({ round = 1, totalPcs = 4, cumulativeSuccesses = 0, downedUncarried = 0, unactedConscious = 0 }) {
  const escapedQuota = cumulativeSuccesses >= totalPcs;
  if (escapedQuota && downedUncarried === 0) {
    return { status: "escaped", options: [] };
  }
  if (escapedQuota && downedUncarried > 0) {
    if (unactedConscious > 0) {
      return { status: "needsCarryNow", options: ["carryWithUnacted", "leaveBehind"] };
    }
    if (round < 3) {
      return { status: "forfeitOrLeave", options: ["stayNextRound", "leaveBehind"] };
    }
    return { status: "round3Terminal", options: ["leaveBehind", "stayAndFight", "desperateHaul"] };
  }
  if (round >= 3 && unactedConscious === 0) {
    return { status: "round3Shortfall", options: ["stayAndFight", "desperateCost"] };
  }
  return { status: "inProgress", options: [] };
}

/* ── Deterministic v1 Snapshot Undo Planner ──────────────────────────────── */

export function appendEventLog(log, entry) {
  const next = Array.isArray(log) ? [...log, entry] : [entry];
  if (next.length > EVENT_LOG_LIMIT) return next.slice(next.length - EVENT_LOG_LIMIT);
  return next;
}

/**
 * Verify stateRev across all touched documents and detect downstream logged events.
 * Pure planner so Foundry executor & unit tests share identical undo safety guarantees.
 */
export function planSnapshotUndo({ eventId, eventLog = [], liveRevs = {} }) {
  const idx = eventLog.findIndex((e) => e.eventId === eventId);
  if (idx < 0) return { ok: false, reason: "notFound" };

  const targetEvent = eventLog[idx];
  const touchedUuids = new Set((targetEvent.snapshots ?? []).map((s) => s.documentUuid));
  const laterEvents = eventLog.slice(idx + 1).filter((ev) =>
    (ev.snapshots ?? []).some((s) => touchedUuids.has(s.documentUuid)),
  );

  // Latest logged revision per touched document
  const expectedRev = new Map();
  for (const snap of targetEvent.snapshots ?? []) expectedRev.set(snap.documentUuid, snap.postStateRev ?? snap.stateRev);
  for (const ev of laterEvents) {
    for (const snap of ev.snapshots ?? []) {
      if (touchedUuids.has(snap.documentUuid)) expectedRev.set(snap.documentUuid, snap.postStateRev ?? snap.stateRev);
    }
  }

  const externalDrifts = [];
  for (const [uuid, expected] of expectedRev.entries()) {
    const live = liveRevs[uuid];
    if (live !== undefined && expected !== undefined && live !== expected) {
      externalDrifts.push({ documentUuid: uuid, expectedRev: expected, liveRev: live });
    }
  }

  return {
    ok: true,
    targetEvent,
    externalDrifts,
    needsForceConfirm: externalDrifts.length > 0,
    downstreamEvents: laterEvents.map((e) => ({ eventId: e.eventId, label: e.label ?? e.eventId })),
    snapshotsToRestore: targetEvent.snapshots ?? [],
  };
}
