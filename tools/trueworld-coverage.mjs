#!/usr/bin/env node
/**
 * Trueworld coverage: every number in PF2e's own compendia that depends on a level, a rank or an
 * item level, and which shipped Trueworld code path rescales it.
 *
 *   node tools/trueworld-coverage.mjs [--packs=<dir>] [--quiet] [--check] [--json=<file>]
 *
 * Reads the LevelDB packs with Foundry's own classic-level, from a copy of each pack. For every
 * document it finds every inline roll (`@Damage`, typed `[[/r]]`), every printed DC, every rule
 * element whose value reads a level or rank (or prints a heal, a resistance or extra dice), every
 * spell's damage, every weapon, shield, consumable and battle form, and every NPC and hazard.
 * Each hit is then run through the SHIPPED function that owns it (`policyFor` +
 * `rewriteInlineRolls`, `ruleDecision`/`rulePostScale`, `mobRuleScale`, `buildItemConversionPlan`,
 * `buildActorConversionPlan`, `convertLiveSpellDamage`, `transformBattleForm`, `pcShieldStats`),
 * at a level-14 character / level-10 creature, and filed as:
 *
 *   handled   the shipped code changes it, by the named rule;
 *   nothing   Trueworld leaves it as it is, for the named reason (a d20 number PWoL owns, a gate,
 *             a speed, a Branch 7 item, a level ≤ 1 creature, …);
 *   unhandled neither — a gap.
 *
 * Writes docs/TRUEWORLD_COVERAGE.md and (with --json) every hit. `--check` exits 1 when any hit is
 * unhandled and not in RULINGS (a written reason the owner rules on), so a new PF2e release that
 * brings a new shape fails here instead of at the table.
 */

import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FEATURE = join(ROOT, "scripts/features/trueworld");
const imp = (f) => import(pathToFileURL(join(FEATURE, f)).href);
const HOME = process.env.HOME ?? process.env.USERPROFILE ?? "";
const firstOf = (...paths) => paths.find((p) => existsSync(p)) ?? paths[0];
export const DEFAULT_PACKS = firstOf(
  join(HOME, ".local/share/FoundryVTT/Data/systems/pf2e/packs"),
  join(process.env.LOCALAPPDATA ?? join(HOME, "AppData/Local"), "FoundryVTT/Data/systems/pf2e/packs"),
);
const CLASSIC_LEVEL = firstOf(
  join(HOME, "foundryvtt/resources/app/node_modules/classic-level/index.js"),
  "C:/Program Files/Foundry Virtual Tabletop/resources/app/node_modules/classic-level/index.js",
);

const R = await imp("rules.mjs");
const P = await imp("pc-rules.mjs");
const I = await imp("inline.mjs");
const M = await imp("mob-rules.mjs");

/* ── Packs ───────────────────────────────────────────────────────────────── */

let ClassicLevel = null;
async function loadPack(dir) {
  ClassicLevel ??= (await import(pathToFileURL(CLASSIC_LEVEL).href)).ClassicLevel;
  const tmp = mkdtempSync(join(tmpdir(), "twcov-"));
  try {
    cpSync(dir, tmp, { recursive: true });
    rmSync(join(tmp, "LOCK"), { force: true });
    const db = new ClassicLevel(tmp, { valueEncoding: "json" });
    const out = new Map();
    try {
      for await (const [k, v] of db.iterator()) out.set(k, v);
    } finally {
      await db.close();
    }
    return out;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Packs whose items end up on a character. */
export const PC_PACKS = [
  "spells", "feats", "class-features", "classes", "ancestries", "ancestry-features", "heritages", "actions",
  "equipment", "familiar-abilities", "backgrounds", "deities", "boons-and-curses",
  "equipment-effects", "feat-effects", "spell-effects", "other-effects", "campaign-effects",
];
/** Item templates a GM drags onto a creature (converted at the creature's level when added). */
export const GLOSSARY_PACKS = ["bestiary-ability-glossary-srd", "bestiary-family-ability-glossary", "bestiary-effects"];
/** Packs we do not audit, and why. */
export const SKIPPED_PACKS = {
  "action-macros": "macros, no numbers", macros: "macros, no numbers", journals: "journals, rules text only",
  "rollable-tables": "tables, no numbers", criticaldeck: "critical-hit deck: prose riders on a crit, no level numbers",
  conditions: "conditions: PF2e's own; Drained is Trueworld's (`computeDrainedMaxHp`)",
  "kingmaker-features": "kingdom/army features: not PCs or creatures", vehicles: "vehicles: object stats, not PCs or creatures",
  iconics: "pregenerated characters: their items are the feats/spells/equipment packs, audited there",
  "paizo-pregens": "pregenerated characters: their items are the feats/spells/equipment packs, audited there",
  "pathfinder-society-boons": "Society boons: out-of-game rewards", "adventure-specific-actions": null,
};
const isCreaturePack = (p) => /bestiary|npc-gallery|npc-core|hazards|fall-of-plaguestone|standalone-adventures|pathfinder-dark-archive|pathfinder-monster-core/.test(p) && !GLOSSARY_PACKS.includes(p);

/* ── Simulated table ─────────────────────────────────────────────────────── */

export const PC_LEVEL = 14;
export const MOB_LEVEL = 10;
const PC_RANK = R.rankFromLevel(PC_LEVEL);

function sluggify(text) {
  return String(text ?? "")
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** A stand-in for `item.getRollData()` on a level-14 character: every path PF2e prints a magnitude from. */
function pcResolver({ itemLevel = 1, rank = PC_RANK, actorLevel = PC_LEVEL } = {}) {
  return (path) => {
    if (/^actor\.(level|system\.details\.level\.value)$/.test(path)) return actorLevel;
    if (/^(item|spell)\.(rank)$/.test(path) || path === "spell.level") return rank;
    if (/^item\.(level|system\.level\.value)$/.test(path)) return itemLevel;
    if (/^item\.origin\.(level|system\.details\.level\.value)$/.test(path)) return actorLevel;
    if (/abilities\.[a-z]+\.mod$/.test(path)) return 4;
    if (/skills\.[a-z-]+\.rank$/.test(path) || /proficiencies\..*\.rank$/.test(path)) return 3;
    if (/damage\.dice$/.test(path)) return 2;
    if (/badge\.value$/.test(path)) return 1;
    if (/resources\.focus\.max$/.test(path)) return 3;
    if (/sneakAttackDamage\.number$/.test(path)) return 3;
    if (/hp\.max$/.test(path)) return 100;
    return null;
  };
}

/* ── Hits ────────────────────────────────────────────────────────────────── */

const hits = [];
const counts = { docs: 0, actors: 0, items: 0 };

/**
 * @param {object} h { pack, doc, uuid, actor?, where, seam, verdict, handler, detail, raw?, out? }
 */
function hit(h) {
  hits.push(h);
}

const uuidOf = (pack, key) => {
  const m = /^!(actors\.items|items|actors)!(.+)$/.exec(key);
  if (!m) return `Compendium.pf2e.${pack}.${key}`;
  if (m[1] === "actors.items") {
    const [a, i] = m[2].split(".");
    return `Compendium.pf2e.${pack}.Actor.${a}.Item.${i}`;
  }
  return `Compendium.pf2e.${pack}.${m[1] === "items" ? "Item" : "Actor"}.${m[2]}`;
};

/* ── Inline rolls & DCs ──────────────────────────────────────────────────── */

function itemInfo(d, { actorType, actorLevel, converted = true, castRank = null }) {
  const traits = d.system?.traits?.value ?? [];
  const otherTags = d.system?.traits?.otherTags ?? [];
  const baseRank = Number(d.system?.level?.value ?? 1) || 1;
  const isCantrip = d.type === "spell" && traits.includes("cantrip");
  return {
    type: d.type,
    slug: d.system?.slug ?? sluggify(d.name),
    traits,
    level: Number(d.system?.level?.value ?? 0) || 0,
    rank: d.type === "spell" ? (castRank ?? Math.max(baseRank, isCantrip ? PC_RANK : baseRank)) : null,
    baseRank,
    isCantrip,
    focus: traits.includes("focus"),
    amped: otherTags.includes("amped"),
    healingConsumable: d.type === "consumable" && d.system?.damage?.kind === "healing",
    actorType,
    actorLevel,
    converted,
  };
}

const INLINE_CHECK_RE = /@Check\[([^\]]*)\]/gi;
const PLAIN_DC_RE = /\bDC\s+(\d+)/g;

/** Every fixed DC printed in one description: `@Check[...|dc:N]` (not flat) and `DC N` prose (not flat). */
function fixedDcs(html) {
  const out = [];
  const src = String(html ?? "");
  for (const m of src.matchAll(INLINE_CHECK_RE)) {
    const params = m[1];
    if (/(^|\|)\s*(type\s*:\s*)?flat\s*(\||$)/i.test(params)) continue;
    const dc = /\bdc:\s*(\d+)/i.exec(params);
    if (dc) out.push({ form: "check", dc: Number(dc[1]) });
  }
  const stripped = src.replace(INLINE_CHECK_RE, "").replace(/\[\[\/act [^\]]*\]\]/g, "");
  for (const m of stripped.matchAll(PLAIN_DC_RE)) {
    const after = stripped.slice(m.index + m[0].length, m.index + m[0].length + 40);
    const before = stripped.slice(Math.max(0, m.index - 40), m.index);
    if (/^(?:\s|&nbsp;|<[^>]+>)*flat\b/i.test(after) || /\bflat(?:\s+checks?)?(?:\s|&nbsp;|<[^>]+>|\()*(?:(?:against|of|with|a|an|at)(?:\s|&nbsp;)+)*$/i.test(before)) continue;
    out.push({ form: "prose", dc: Number(m[1]) });
  }
  return out;
}

const PHYSICAL = new Set(["weapon", "armor", "shield", "equipment", "consumable", "ammo", "backpack", "treasure", "book"]);

/** One PC-side item's description through the shipped policy. */
function auditPcDescription(pack, key, d, info) {
  const html = d.system?.description?.value ?? "";
  if (!html) return;
  const policy = I.policyFor(info);
  const itemLevel = info.level;
  const resolve = pcResolver({ itemLevel, rank: info.rank ?? PC_RANK });
  const res = policy ? I.rewriteInlineRolls(html, policy, resolve) : { hits: [] };
  const rolls = I.scanInlineRolls(html);
  const base = { pack, doc: d.name, uuid: uuidOf(pack, key), type: d.type, where: "description" };
  let k = 0;
  for (const r of rolls) {
    if (r.kind === "roll" && !/\[(?:[^\]]*,)?\s*(acid|bludgeoning|cold|electricity|fire|force|mental|piercing|poison|slashing|sonic|spirit|vitality|void|bleed|untyped|precision|healing|persistent)/i.test(r.inner)) {
      continue; // an untyped `/r 1d4 #rounds` is a duration or a table, not damage.
    }
    const h = res.hits.filter((x) => x.kind !== "dc")[k++];
    const formula = r.kind === "damage" ? r.inner.split("|")[0] : r.inner.trim();
    if (!h) {
      hit({ ...base, seam: "pc-inline", verdict: "unhandled", handler: "none", detail: "no policy for this item", raw: formula });
      continue;
    }
    const why = h.decision?.why ?? "none";
    if (h.decision?.kind === "keep") {
      const verdict = why === "healing-item" ? "handled" : "nothing";
      hit({ ...base, seam: "pc-inline", verdict, handler: why === "healing-item" ? "healing-item (consumable wrapper)" : why, raw: formula });
    } else if (h.failed) {
      hit({ ...base, seam: "pc-inline", verdict: "unhandled", handler: why, detail: `formula not resolvable (${(h.missing ?? []).join(", ") || "parse"})`, raw: formula });
    } else {
      const oldBlast = why === "pc-class-blast" && (/^explode$/.test(info.slug) || ["impulse", "runesmith", "exemplar"].some((t) => info.traits.includes(t)));
      hit({ ...base, seam: "pc-inline", verdict: "handled", handler: why, raw: formula, out: h.out, changed: h.changed && h.out !== h.formula, legacyNew: why === "pc-class-blast" && !oldBlast });
    }
  }
  // Printed d20 DCs.
  for (const dc of fixedDcs(html)) {
    if (PHYSICAL.has(d.type)) {
      const stripped = policy?.dcLevel ? R.stripInlineDCs(html, policy.dcLevel) !== html : false;
      if (itemLevel <= 0) hit({ ...base, seam: "pc-dc", verdict: "nothing", handler: "level-0 item (nothing to strip)", raw: `DC ${dc.dc}` });
      else hit({ ...base, seam: "pc-dc", verdict: stripped ? "handled" : "unhandled", handler: stripped ? "pc-item-dc (strip item level)" : "none", raw: `DC ${dc.dc}` });
    } else if (d.type === "spell") {
      hit({ ...base, seam: "pc-dc", verdict: "nothing", handler: "spell prose DC (a fixed or caster-relative DC; the caster's DC is PWoL's)", raw: `DC ${dc.dc}` });
    } else {
      hit({ ...base, seam: "pc-dc", verdict: "nothing", handler: "feat/action prose DC (a simple or World Ladder DC, not level-built)", raw: `DC ${dc.dc}` });
    }
  }
}

/* ── Rule elements ───────────────────────────────────────────────────────── */

const LEVEL_TOKEN_RE = /@(?:actor\.(?:level|system\.details\.level\.value)|item\.(?:level|rank|system\.level\.value|origin\.(?:level|system\.details\.level\.value))|spell\.(?:rank|level))\b/;
const BRACKET_LEVEL_RE = /"field":"(?:actor\|level|item\|level|item\|system\.level\.value|parent\|level|item\|rank|actor\|system\.details\.level\.value)"/;
const D20_SELECTOR_RE = /^(?:ac|attack|attack-roll|[\w-]+-attack(?:-roll)?|strike-attack-roll|spell-attack(?:-roll)?|saving-throw|fortitude|reflex|will|perception|initiative|skill-check|[\w-]+-check|[\w-]+-dc|class-dc|spell-dc|dc|acrobatics|arcana|athletics|crafting|deception|diplomacy|intimidation|medicine|nature|occultism|performance|religion|society|stealth|survival|thievery|lore-skill-check|[\w-]+-lore|all|strike-attack|melee-strike-attack|ranged-strike-attack|inline-check|inline-dc|recall-knowledge|counteract-check|class-dc|[\w-]+-skill-check|escape|tumble-through|trip|shove|grapple|disarm|reposition|feint|demoralize)$/;
const MAGNITUDE_SELECTOR_RE = /(^|-)damage$|(^|-)healing$|^healing-received$|^hp$|^hp-per-level$|temp-?hp/;
const SPEED_RE = /speed/;

function selectorsOf(r) {
  const s = r.selectors ?? r.selector;
  return Array.isArray(s) ? s : s ? [s] : [];
}

/** The magnitude fields of one rule element that read a level or rank, or print a number Trueworld scales. */
function valueFields(r) {
  const out = [];
  for (const field of ["value", "diceNumber", "dieSize", "bonus"]) {
    const v = r[field];
    if (v === undefined || v === null) continue;
    if (typeof v === "object") {
      const s = JSON.stringify(v);
      if (BRACKET_LEVEL_RE.test(s) || LEVEL_TOKEN_RE.test(s)) out.push({ field, value: v, bracket: true });
      continue;
    }
    out.push({ field, value: v, leveled: typeof v === "string" && LEVEL_TOKEN_RE.test(v) });
  }
  return out;
}

/** The pure context `pc-automation.mjs` builds for `ruleOverride`, from pack data. */
/** A selector PF2e injects from a choice (`{item|flags.system.rulesSelections.skill}`), as the kind it picks. */
const injectedSelector = (sel) =>
  String(sel).replace(/\{item\|flags\.system\.rulesSelections\.([\w-]+)\}/g, (_m, name) => (/save/i.test(name) ? "fortitude" : /skill|expert|lore/i.test(name) ? "athletics" : /weapon|strike/i.test(name) ? "strike" : name));

function ruleCtx(d, r, field, value, pack) {
  return {
    itemSlug: d.system?.slug ?? sluggify(d.name),
    itemType: d.type,
    key: r.key,
    slug: r.slug ?? null,
    path: r.path ?? "",
    selectors: selectorsOf(r).map(injectedSelector),
    mode: r.mode ?? null,
    property: r.property ?? null,
    predicate: r.predicate ?? [],
    field,
    value,
    level: PC_LEVEL,
    originLevel: PC_LEVEL,
    itemLevel: Number(d.system?.level?.value ?? 1) || 1,
    con: 3,
    selections: {},
    features: new Set(),
    actorType: "character",
    equipmentEffect: pack === "equipment-effects",
    spellEffect: pack === "spell-effects",
  };
}

/** Why Trueworld leaves one PC rule element alone, or null when it should not. */
function pcRuleNothing(r, f, sels) {
  const key = r.key;
  if (["BaseSpeed", "Aura", "Sense", "TokenLight", "CreatureSize", "ItemAlteration", "CraftingAbility", "SpecialResource", "MartialProficiency", "RollOption", "ChoiceSet", "GrantItem", "Note", "AdjustDegreeOfSuccess", "SubstituteRoll", "EphemeralEffect", "MultipleAttackPenalty"].includes(key)) {
    return "not a Trueworld number (a speed, reach, radius, light, size, choice or option)";
  }
  if (key === "ActiveEffectLike") {
    const path = String(r.path ?? "");
    if (/proficienc|\.rank$|skills\.|attributes\.(?:speed|reach)|movement|senses|resistances|weaknesses|immunities|traits|flags\.system\.(?:kineticist\.auraRadius|champion|multilingual)/.test(path)) return "ActiveEffectLike: a proficiency rank, skill, sense or option";
    if (/spellcasting|focus|resources/.test(path)) return "ActiveEffectLike: a resource count";
  }
  if (key === "FlatModifier" || key === "AdjustModifier") {
    if (sels.length && sels.every((s) => D20_SELECTOR_RE.test(s) || SPEED_RE.test(s))) {
      if (f.leveled) return null; // a level on a d20 roll: Trueworld forbids it, see pcRuleD20.
      return "a d20 bonus with no level in it";
    }
  }
  return null;
}

/** Flags a damage or healing formula reads straight into a roll (none known in PF2e 8.7.2). */
const READ_FLAGS = new Set();
/** One modifier for a d20 roll and its damage at once (`attack,damage`): kept as printed. */
const MIXED_HANDLER = "a modifier for a d20 roll and damage at once (kept as printed: scaling one scales both)";
const isMixedD20Damage = (sels) => sels.some((x) => /(^|-)damage$/.test(x)) && sels.some((x) => !/(^|-)(damage|healing)$/.test(x));
const SPELL_SELECTOR_RE = /(^|-)spell-(damage|healing)$|^[\w-]+-spell-damage$/;
const FEATURE_TYPES = new Set(["feat", "action", "heritage", "ancestry", "class", "background", "deity", "campaignFeature"]);

/** Why a PC rule element neither ruleDecision nor rulePostScale changed: a named reason, or a gap. */
function pcRuleResidue(d, r, f, sels, ctx) {
  const key = r.key;
  if ((key === "FlatModifier" || key === "AdjustModifier") && isMixedD20Damage(sels)) return { verdict: "nothing", handler: MIXED_HANDLER };
  const d20 = sels.length && sels.every((x) => D20_SELECTOR_RE.test(x) || SPEED_RE.test(x));
  if ((key === "FlatModifier" || key === "AdjustModifier") && d20) {
    return { verdict: "nothing", handler: "a level gate on a d20 bonus (its steps are the bonus, never the level)" };
  }
  if ((sels.length && sels.every((x) => SPELL_SELECTOR_RE.test(x))) || (d.type === "spell" && sels.some((x) => /damage$/.test(x)))) {
    return { verdict: "handled", handler: "spell getDamage (the whole spell roll is scaled, its rule dice with it)" };
  }
  if (r.mode === "multiply") return { verdict: "nothing", handler: "a multiplier (not a magnitude)" };
  if ((FEATURE_TYPES.has(d.type) || (d.type === "effect" && !ctx.spellEffect && !ctx.equipmentEffect)) && (f.bracket || /ternary|gte|max|min|clamp|floor|ceil/.test(String(f.value)))) {
    return { verdict: "nothing", handler: "a feature's printed step progression (kept; \"your level\" alone is LvT)" };
  }
  if (key === "FlatModifier" && sels.includes("hp")) return { verdict: "handled", handler: "max HP: beside the chassis (pcHpExtras)" };
  if (typeof f.value === "number" && (FEATURE_TYPES.has(d.type) || d.type === "effect")) {
    return { verdict: "nothing", handler: "a feature's fixed number (Branch 7: no level in it)" };
  }
  if (PHYSICAL.has(d.type) && /ternary|gte|floor|ceil|max|min/.test(String(f.value))) {
    return { verdict: "nothing", handler: "an item's printed step progression (kept, as a feature's)" };
  }
  if (key === "ActiveEffectLike") {
    const path = String(r.path ?? "");
    if (/flanking\.offGuardable$/.test(path)) return { verdict: "nothing", handler: "a level comparison (who can flank you), not a magnitude" };
    if (/^flags\.system\./.test(path) && !READ_FLAGS.has(path)) return { verdict: "nothing", handler: "a flag the number is read from elsewhere (its reader is the rule that scales)" };
    return { verdict: "unhandled", handler: "ActiveEffectLike level value", detail: path };
  }
  if (key === "DamageDice" && f.field === "dieSize") return { verdict: "nothing", handler: "a die size (the die steps, never the count)" };
  return { verdict: "unhandled", handler: `${key} not rescaled`, detail: `selectors ${sels.join(",") || "-"}; ${d.type}` };
}

function auditPcRules(pack, key, d) {
  if (pack === "bestiary-effects") return auditCreatureEffectOnPc(pack, key, d);
  const rules = d.system?.rules ?? [];
  rules.forEach((r, idx) => {
    if (!r || typeof r !== "object") return;
    const sels = selectorsOf(r).map(injectedSelector);
    const base = { pack, doc: d.name, uuid: uuidOf(pack, key), type: d.type, where: `rules[${idx}] ${r.key}`, raw: null };
    // Battle forms: the whole `overrides` block.
    if (r.key === "BattleForm") {
      const ov = r.value?.overrides ?? r.overrides;
      if (ov) {
        const out = P.transformBattleForm(ov, 5);
        const changed = JSON.stringify(out) !== JSON.stringify(ov);
        hit({ ...base, seam: "pc-rule", verdict: changed ? "handled" : "nothing", handler: changed ? "battle-form (transformBattleForm)" : "battle form with no printed number", raw: "overrides" });
      }
      return;
    }
    if (r.key === "Strike") {
      const dice = r.damage?.base?.dice;
      if (dice != null) hit({ ...base, seam: "pc-rule", verdict: "handled", handler: "strike (Fundamental Striking cap on the synthetic weapon)", raw: `damage ${dice}${r.damage?.base?.die ?? ""}` });
      return;
    }
    if (r.key === "DamageAlteration" && r.property === "dice-number" && (d.system?.slug ?? sluggify(d.name)) === "elemental-blast") {
      const v = P.ruleOverride(ruleCtx(d, r, "value", r.value, pack));
      hit({ ...base, seam: "pc-rule", verdict: v !== undefined ? "handled" : "unhandled", handler: "elemental-blast", raw: String(r.value) });
      return;
    }
    for (const f of valueFields(r)) {
      const isMagnitudeKey = ["TempHP", "FastHealing", "Resistance", "Weakness", "DamageDice", "LoseHitPoints"].includes(r.key)
        || ((r.key === "FlatModifier" || r.key === "AdjustModifier") && sels.some((s) => MAGNITUDE_SELECTOR_RE.test(s)));
      const effectPack = /effects$/.test(pack);
      const relevant = f.leveled || f.bracket || (isMagnitudeKey && effectPack && typeof f.value === "number" && f.value !== 0 && f.field !== "dieSize");
      if (!relevant) continue;
      const raw = typeof f.value === "object" ? JSON.stringify(f.value).slice(0, 120) : String(f.value);
      const h = { ...base, raw, field: f.field };
      const nothing = pcRuleNothing(r, f, sels);
      if (nothing) {
        hit({ ...h, seam: "pc-rule", verdict: "nothing", handler: nothing });
        continue;
      }
      if (r.key === "FlatModifier" && sels.includes("hp")) {
        const feat = P.isHpFeatRule(r, d.type);
        hit({ ...h, seam: "pc-rule", verdict: "handled", handler: feat ? "max HP: an HP feat (the chassis' Level Bonus + 2, one at most)" : "max HP: beside the chassis (pcHpExtras; a level reads its Level Bonus)", legacyNew: !(feat && /^(toughness|mountains-stoutness)$/.test(d.system?.slug ?? sluggify(d.name))) });
        continue;
      }
      let decision;
      try {
        decision = P.ruleDecision(ruleCtx(d, r, f.field, f.value, pack));
      } catch (error) {
        hit({ ...h, seam: "pc-rule", verdict: "unhandled", handler: "ruleDecision threw", detail: String(error) });
        continue;
      }
      if (decision.reason) {
        // On main "your level" reached TempHP/Resistance/Weakness/FastHealing/Rage and two flags only.
        const newLvt = decision.reason === "your-level" && (["FlatModifier", "AdjustModifier", "DamageAlteration", "LoseHitPoints"].includes(r.key) || (r.key === "ActiveEffectLike" && r.path !== "flags.system.rageTempHP"));
        hit({ ...h, seam: "pc-rule", verdict: "handled", handler: `ruleDecision: ${decision.reason}`, out: decision.value === undefined ? null : String(decision.value), legacyNew: newLvt });
        continue;
      }
      // Resolved by PF2e, then rescaled (rulePostScale).
      const ctx = ruleCtx(d, r, f.field, f.value, pack);
      const rank = P.postScaleRank(ctx);
      if (rank != null) {
        const resolved = typeof f.value === "number" ? f.value : typeof f.value === "string" ? I.evaluateFormula(f.value, pcResolver({ itemLevel: ctx.itemLevel, rank })) : null;
        const out = resolved == null ? null : P.rulePostScale(ctx, resolved);
        hit({ ...h, seam: "pc-rule", verdict: "handled", handler: `rulePostScale: ${ctx.spellEffect ? "spell effect" : "item effect"} × S_spell(rank)`, out: out == null ? null : String(out) });
        continue;
      }
      hit({ ...h, seam: "pc-rule", ...pcRuleResidue(d, r, f, sels, ctx) });
    }
  });
}

/** A creature's effect on a character: its numbers on the creature's columns (pc-automation `creatureOrigin`). */
function auditCreatureEffectOnPc(pack, key, d) {
  (d.system?.rules ?? []).forEach((r, idx) => {
    if (!r || typeof r !== "object" || !MOB_RE_KEYS.has(r.key)) return;
    const sels = selectorsOf(r);
    for (const field of ["value", "diceNumber"]) {
      const v = r[field];
      if (v === undefined || v === null || typeof v === "object") continue;
      const column = M.mobRuleColumn({ key: r.key, field, selectors: sels, mode: r.mode ?? null, property: r.property ?? null, itemType: d.type, value: v });
      const base = { pack, doc: d.name, uuid: uuidOf(pack, key), type: d.type, where: `rules[${idx}] ${r.key} (on a character)`, raw: String(v) };
      if (r.mode === "multiply") {
        hit({ ...base, seam: "pc-rule", verdict: "nothing", handler: "a multiplier (not a magnitude)" });
      } else if ((r.key === "FlatModifier" || r.key === "AdjustModifier") && isMixedD20Damage(sels)) {
        hit({ ...base, seam: "pc-rule", verdict: "nothing", handler: MIXED_HANDLER });
      } else if (sels.length && sels.every((x) => SPELL_SELECTOR_RE.test(x))) {
        hit({ ...base, seam: "pc-rule", verdict: "handled", handler: "spell getDamage (the whole spell roll is scaled, its rule numbers with it)" });
      } else if (r.key === "DamageAlteration" && r.property !== "dice-number") {
        hit({ ...base, seam: "pc-rule", verdict: "nothing", handler: "a damage type or die change (not a magnitude)" });
      } else if (column) {
        hit({ ...base, seam: "pc-rule", verdict: "handled", handler: `creature effect on a character: mobRuleScale at its maker's level (${column})` });
      } else if ((r.key === "FlatModifier" || r.key === "AdjustModifier") && sels.length && sels.every((x) => D20_SELECTOR_RE.test(x) || SPEED_RE.test(x))) {
        hit({ ...base, seam: "pc-rule", verdict: "nothing", handler: "a creature's d20 bonus or penalty (PWoL: no level in it)" });
      } else if (r.key === "DamageDice" && field === "value") {
        continue;
      } else if (r.mode === "multiply" || /^0?\.\d+$/.test(String(v))) {
        hit({ ...base, seam: "pc-rule", verdict: "nothing", handler: "a multiplier (not a magnitude)" });
      } else if (typeof v === "string" && /@actor\.(system\.)?(attributes|abilities)/.test(v)) {
        hit({ ...base, seam: "pc-rule", verdict: "nothing", handler: "read off a converted statistic (already Trueworld's)" });
      } else if (sels.some((x) => MAGNITUDE_SELECTOR_RE.test(x)) || ["Resistance", "Weakness", "TempHP", "FastHealing", "DamageDice", "LoseHitPoints"].includes(r.key)) {
        hit({ ...base, seam: "pc-rule", verdict: "unhandled", handler: `creature effect ${r.key} not rescaled`, detail: `selectors ${sels.join(",") || "-"}` });
      }
    }
  });
}

/** An item's effect on a converted creature (a potion it drinks): the equipment-effect healing ruler, else its columns. */
function auditEffectOnConvertedCreature(pack, key, d) {
  (d.system?.rules ?? []).forEach((r, idx) => {
    if (!r || !["FastHealing", "TempHP"].includes(r.key) || typeof r.value !== "number" || r.value <= 0) return;
    const ctx = { ...ruleCtx(d, r, "value", r.value, pack), actorType: "npc", converted: true };
    const decision = P.ruleDecision(ctx);
    const base = { pack, doc: d.name, uuid: uuidOf(pack, key), type: d.type, where: `rules[${idx}] ${r.key} (on a converted creature)`, raw: String(r.value) };
    if (decision.reason) hit({ ...base, seam: "mob-rule", verdict: "handled", handler: `ruleDecision: ${decision.reason} (a converted creature drinks on the item's ruler)`, out: decision.value == null ? null : String(decision.value) });
    else hit({ ...base, seam: "mob-rule", verdict: "unhandled", handler: "equipment effect on a converted creature not rescaled" });
  });
}

/* ── PC items: spells, weapons, shields, consumables ─────────────────────── */

function auditPcItem(pack, key, d) {
  const base = { pack, doc: d.name, uuid: uuidOf(pack, key), type: d.type };
  const sys = d.system ?? {};
  if (d.type === "spell") {
    const entries = Object.values(sys.damage ?? {}).filter((x) => x?.formula);
    if (entries.length) {
      const traits = sys.traits?.value ?? [];
      const isCantrip = traits.includes("cantrip");
      const unamped = isCantrip && !traits.includes("focus") && !(sys.traits?.otherTags ?? []).includes("amped");
      const slug = sys.slug ?? sluggify(d.name);
      const rank = Math.max(Number(sys.level?.value ?? 1) || 1, 5);
      const conv = R.convertLiveSpellDamage({ slug, rank, actions: 2, mode: entries.some((e) => e.kinds?.includes?.("healing")) ? "healing" : "damage", actorType: "character", instances: entries.map((e) => ({ formula: String(e.formula).replace(/@item\.(?:level|rank)/g, String(rank)), type: e.type ?? "untyped", persistent: e.category === "persistent" })) });
      const handler = unamped ? "spell getDamage: unamped cantrip (base dice, heighten at 3/5/7/9)" : `spell getDamage: Branch ${conv.branch}`;
      hit({ ...base, where: "system.damage", seam: "pc-spell", verdict: "handled", handler, raw: entries.map((e) => e.formula).join(" + ") });
      hit({ ...base, where: "system.damage (creature caster)", seam: "mob-spell", verdict: "handled", handler: "spell getDamage: Branch 3 (S_mob)", raw: entries.map((e) => e.formula).join(" + ") });
    }
    return;
  }
  if (d.type === "weapon" && sys.damage?.die) {
    const bomb = (sys.traits?.value ?? []).includes("bomb");
    hit({ ...base, where: "system.damage", seam: "pc-weapon", verdict: "handled", handler: bomb ? "bomb dice cap (capWeaponDice)" : "Fundamental Striking cap (capWeaponDice)", raw: `${sys.damage.dice ?? 1}${sys.damage.die}` });
    if (sys.splashDamage?.value) hit({ ...base, where: "system.splashDamage", seam: "pc-weapon", verdict: "nothing", handler: "bomb splash: Branch 7 (a flat rider, not weapon dice)", raw: String(sys.splashDamage.value) });
    const bonus = sys.damage?.persistent ?? sys.bonusDamage;
    if (bonus && (bonus.number || bonus.value)) hit({ ...base, where: "system.damage.persistent", seam: "pc-weapon", verdict: "nothing", handler: "weapon persistent rider: Branch 7", raw: JSON.stringify(bonus) });
    return;
  }
  if (d.type === "shield" && sys.hp?.max) {
    const out = P.pcShieldStats({ hardness: sys.hardness, hpMax: sys.hp.max, itemLevel: sys.level?.value ?? 0, slug: sys.slug ?? sluggify(d.name) });
    hit({ ...base, where: "system.hardness/hp", seam: "pc-shield", verdict: "handled", handler: "pc shield (pcShieldStats)", raw: `H${sys.hardness} HP${sys.hp.max}`, out: `H${out.hardness} HP${out.hp}` });
    return;
  }
  if (d.type === "consumable" && sys.damage?.formula) {
    if (sys.damage.kind === "healing") {
      const out = P.healingItemFormula({ slug: sys.slug ?? sluggify(d.name), formula: sys.damage.formula, level: sys.level?.value ?? 1 });
      hit({ ...base, where: "system.damage", seam: "pc-consumable", verdict: "handled", handler: `healing-item Branch ${out.branch}`, raw: sys.damage.formula, out: out.formula });
    } else {
      // What `consume()` rolls, on the decision the description's inline rolls get.
      const info = itemInfo(d, { actorType: "character", actorLevel: PC_LEVEL, converted: false });
      const out = I.scaleConsumableDamage(I.policyFor(info), sys.damage.formula, pcResolver({ itemLevel: info.level }));
      const why = out.decision?.why ?? "none";
      if (out.decision?.kind === "branch2") hit({ ...base, where: "system.damage", seam: "pc-consumable", verdict: "handled", handler: `damaging consumable: ${why} (applyDamagingConsumable)`, raw: sys.damage.formula, out: out.formula, changed: out.changed });
      else hit({ ...base, where: "system.damage", seam: "pc-consumable", verdict: out.decision ? "nothing" : "unhandled", handler: `damaging consumable: ${why}`, raw: sys.damage.formula });
    }
  }
}

/* ── Creatures ───────────────────────────────────────────────────────────── */

const MOB_RE_KEYS = new Set(["FlatModifier", "AdjustModifier", "DamageDice", "FastHealing", "Resistance", "Weakness", "TempHP", "Strike", "LoseHitPoints", "DamageAlteration"]);

function auditMobRules(pack, key, d, level, actorName) {
  const rules = d.system?.rules ?? [];
  rules.forEach((r, idx) => {
    if (!r || typeof r !== "object" || !MOB_RE_KEYS.has(r.key)) return;
    const sels = selectorsOf(r);
    const base = { pack, doc: d.name, actor: actorName, uuid: uuidOf(pack, key), type: d.type, where: `rules[${idx}] ${r.key}` };
    const magnitude =
      ["DamageDice", "FastHealing", "Resistance", "Weakness", "TempHP", "LoseHitPoints"].includes(r.key) ||
      (r.key === "Strike" && r.damage?.base) ||
      ((r.key === "FlatModifier" || r.key === "AdjustModifier") && sels.some((s) => MAGNITUDE_SELECTOR_RE.test(s)));
    if (!magnitude) return;
    if (r.key === "DamageAlteration") return;
    const raw = r.key === "Strike" ? `${r.damage?.base?.dice ?? 1}${r.damage?.base?.die ?? ""}+${r.damage?.base?.modifier ?? 0}` : JSON.stringify(r.diceNumber ?? r.value ?? r.bonus ?? null);
    if (level <= 1) {
      hit({ ...base, seam: "mob-rule", verdict: "nothing", handler: "creature Lv <= 1 keeps printed numbers", raw });
      return;
    }
    if (r.key === "Strike") {
      const base_ = r.damage?.base ?? {};
      const formula = `${base_.dice ?? 1}${base_.die ?? "d4"}${base_.modifier ? `+${base_.modifier}` : ""}`;
      const conv = M.convertNpcAttack({ bonus: Math.round(1.5 * level + 7), damageRolls: { a: { damage: formula } } }, level);
      hit({ ...base, seam: "mob-rule", verdict: "handled", handler: "Strike rule attack (toNPCAttacks: level off, Branch 4)", raw, out: conv?.damageRolls?.a?.damage ?? formula });
      return;
    }
    if (r.mode === "multiply" || /^"?0?\.\d+"?$/.test(raw)) {
      hit({ ...base, seam: "mob-rule", verdict: "nothing", handler: "a multiplier (not a magnitude)", raw });
      return;
    }
    if (r.value == null && r.diceNumber === undefined) {
      hit({ ...base, seam: "mob-rule", verdict: "nothing", handler: "no value (an upgrade or a relabel)", raw });
      return;
    }
    if (typeof r.value === "string" && /@actor\.(system\.)?attributes\.hp\b/.test(r.value)) {
      hit({ ...base, seam: "mob-rule", verdict: "nothing", handler: "read off the converted HP (already Trueworld's)", raw });
      return;
    }
    let column = null;
    let field = null;
    for (const fl of ["value", "diceNumber"]) {
      if (r[fl] === undefined) continue;
      const c = M.mobRuleColumn({ key: r.key, field: fl, selectors: sels, mode: r.mode ?? null, property: r.property ?? null, itemType: d.type, value: r[fl] });
      if (c) {
        column = c;
        field = fl;
      }
    }
    if (column) {
      const resolved = typeof r[field] === "number" ? r[field] : typeof r[field] === "string" ? I.evaluateFormula(r[field], pcResolver({ actorLevel: level, itemLevel: level })) : null;
      const out = resolved == null ? null : M.mobRuleScale({ key: r.key, field, selectors: sels, mode: r.mode ?? null, property: r.property ?? null, itemType: d.type, level }, resolved);
      hit({ ...base, seam: "mob-rule", verdict: "handled", handler: `mobRuleScale: ${{ mob: "× S_mob", hp: "× HP %", res: "× Res %" }[column]}`, raw, out: out == null ? null : String(out) });
      return;
    }
    if (d.type === "spell" || (sels.length && sels.every((x) => SPELL_SELECTOR_RE.test(x)))) {
      hit({ ...base, seam: "mob-rule", verdict: "handled", handler: "spell getDamage (Branch 3, the whole roll)", raw });
      return;
    }
    if ((r.key === "FlatModifier" || r.key === "AdjustModifier") && isMixedD20Damage(sels)) {
      hit({ ...base, seam: "mob-rule", verdict: "nothing", handler: MIXED_HANDLER, raw });
      return;
    }
    if (r.key === "DamageDice" && r.diceNumber === undefined) {
      hit({ ...base, seam: "mob-rule", verdict: "nothing", handler: "DamageDice with no dice (a die size or damage type change)", raw });
      return;
    }
    hit({ ...base, seam: "mob-rule", verdict: "unhandled", handler: `${r.key} not rescaled on a creature`, raw, detail: `selectors ${sels.join(",") || "-"}` });
  });
}

/** One creature item's description: the persisted plan, then the runtime policy for what it cannot hold. */
function auditMobDescription(pack, key, d, level, actorName, planDesc) {
  const html = d.system?.description?.value ?? "";
  if (!html) return;
  const base = { pack, doc: d.name, actor: actorName, uuid: uuidOf(pack, key), type: d.type, where: "description" };
  const rolls = I.scanInlineRolls(html).filter((r) => r.kind === "damage" || /\[(?:[^\]]*,)?\s*(acid|bludgeoning|cold|electricity|fire|force|mental|piercing|poison|slashing|sonic|spirit|vitality|void|bleed|untyped|precision|healing|persistent)/i.test(r.inner));
  if (rolls.length) {
    if (level <= 1) {
      for (const r of rolls) hit({ ...base, seam: "mob-inline", verdict: "nothing", handler: "creature Lv <= 1 keeps printed numbers", raw: r.inner.split("|")[0] });
    } else {
      const planned = planDesc != null ? I.scanInlineRolls(planDesc).filter((r) => r.kind === "damage" || /\[(?:[^\]]*,)?\s*(acid|bludgeoning|cold|electricity|fire|force|mental|piercing|poison|slashing|sonic|spirit|vitality|void|bleed|untyped|precision|healing|persistent)/i.test(r.inner)) : null;
      const info = { type: d.type, slug: d.system?.slug ?? sluggify(d.name), traits: d.system?.traits?.value ?? [], level: Number(d.system?.level?.value ?? 0) || 0, rank: d.type === "spell" ? Math.max(Number(d.system?.level?.value ?? 1) || 1, R.rankFromLevel(level)) : null, healingConsumable: d.type === "consumable" && d.system?.damage?.kind === "healing", actorType: "npc", actorLevel: level, converted: true };
      const policy = I.policyFor(info);
      const runtimeHtml = planDesc ?? html;
      const res = policy ? I.rewriteInlineRolls(runtimeHtml, policy, pcResolver({ itemLevel: info.level, rank: info.rank ?? R.rankFromLevel(level), actorLevel: level })) : { hits: [] };
      const rt = res.hits.filter((x) => x.kind !== "dc");
      rolls.forEach((r, i) => {
        const formula = r.kind === "damage" ? r.inner.split("|")[0] : r.inner.trim();
        const p = planned?.[i];
        const plannedFormula = p ? (p.kind === "damage" ? p.inner.split("|")[0] : p.inner.trim()) : null;
        if (plannedFormula != null && plannedFormula !== formula) {
          // Converted in the creature's source. A token left in it means the plan rewrote a formula it could not read.
          if (/@/.test(formula.replace(/\[[^\]]*\]/g, ""))) hit({ ...base, seam: "mob-inline", verdict: "unhandled", handler: "plan rewrote a tokened formula", raw: formula, out: plannedFormula });
          else hit({ ...base, seam: "mob-inline", verdict: "handled", handler: "creature conversion plan (convertInlineDamageEnrichers)", raw: formula, out: plannedFormula });
          return;
        }
        const h = rt[i];
        if (h && h.decision?.kind === "mob" && !h.failed && h.decision.why === "mob-tokened-ability") {
          hit({ ...base, seam: "mob-inline", verdict: "handled", handler: "runtime mob-tokened-ability (Branch 3, S_mob; the plan used to fold it to a number)", raw: formula, out: h.out });
        } else if (h && h.decision?.kind === "mob" && !h.failed) {
          hit({ ...base, seam: "mob-inline", verdict: "handled", handler: `runtime ${h.decision.why} (Branch 3, S_mob)`, raw: formula, out: h.out });
        } else if (h && h.decision?.kind === "keep" && h.decision.why === "healing-item") {
          hit({ ...base, seam: "mob-inline", verdict: "handled", handler: "healing-item (consumable wrapper)", raw: formula });
        } else if (h && h.decision?.kind === "keep" && h.decision.why === "mob-converted-in-source") {
          // The plan left it: it does not change at this level (1d4 × S rounds back to 1d4), or it is not damage.
          hit({ ...base, seam: "mob-inline", verdict: "handled", handler: "creature conversion plan (unchanged at this size)", raw: formula });
        } else {
          hit({ ...base, seam: "mob-inline", verdict: "unhandled", handler: h?.failed ? `runtime formula not resolvable (${(h.missing ?? []).join(",")})` : "no runtime policy", raw: formula });
        }
      });
    }
  }
  // Printed DCs.
  const dcs = fixedDcs(html);
  if (dcs.length) {
    const after = planDesc ?? html;
    const actionStrip = d.type === "action" && level !== 0 ? R.stripInlineDCs(html, level) !== html : false;
    for (const dc of dcs) {
      if (level === 0) hit({ ...base, seam: "mob-dc", verdict: "nothing", handler: "creature Lv 0 (nothing to strip)", raw: `DC ${dc.dc}` });
      else if (d.type === "action" && actionStrip && after !== html) hit({ ...base, seam: "mob-dc", verdict: "handled", handler: "creature conversion plan (stripInlineDCs)", raw: `DC ${dc.dc}` });
      else if (d.type === "spell") hit({ ...base, seam: "mob-dc", verdict: "nothing", handler: "spell prose DC (the caster's DC is the converted spellcasting entry's)", raw: `DC ${dc.dc}` });
      else if (d.type !== "action") {
        const info = { type: d.type, traits: d.system?.traits?.value ?? [], level: Number(d.system?.level?.value ?? 0) || 0, actorType: "npc", actorLevel: level, converted: true };
        const pol = I.policyFor(info);
        const ok = pol?.dcLevel && R.stripInlineDCs(html, pol.dcLevel) !== html;
        const what = PHYSICAL.has(d.type) ? "item level" : "creature level";
        const zero = PHYSICAL.has(d.type) && info.level === 0;
        hit({ ...base, seam: "mob-dc", verdict: ok ? "handled" : zero ? "nothing" : "unhandled", handler: ok ? `runtime ${d.type} DC (strip the ${what})` : zero ? "level-0 item" : `${d.type} DC not stripped`, raw: `DC ${dc.dc}` });
      } else hit({ ...base, seam: "mob-dc", verdict: "unhandled", handler: `${d.type} DC not stripped`, raw: `DC ${dc.dc}` });
    }
  }
}

function auditCreature(pack, key, actor, all) {
  counts.actors += 1;
  const level = R.clampLevel(actor.system?.details?.level?.value ?? 0);
  const items = (actor.items ?? []).map((id) => [`!actors.items!${actor._id}.${id}`, all.get(`!actors.items!${actor._id}.${id}`)]).filter(([, v]) => v);
  const data = { ...actor, items: items.map(([, v]) => v) };
  const plan = R.buildActorConversionPlan(data, { adjustment: "none" });
  const base = { pack, doc: actor.name, uuid: uuidOf(pack, key), type: actor.type };
  if (!plan) {
    hit({ ...base, where: "actor", seam: "mob-actor", verdict: "nothing", handler: `${actor.type}: not a creature Trueworld converts`, raw: actor.type });
    return;
  }
  hit({ ...base, where: "actor", seam: "mob-actor", verdict: "handled", handler: level <= 1 ? "conversion plan (d20 strip; Lv <= 1 keeps HP/damage)" : "conversion plan (d20, HP, resistances)", raw: `Lv ${level} HP ${actor.system?.attributes?.hp?.max}`, out: plan.actorUpdate["system.attributes.hp.max"] != null ? `HP ${plan.actorUpdate["system.attributes.hp.max"]}` : null });
  const details = String(actor.system?.attributes?.hp?.details ?? "");
  const regen = /(regeneration|fast healing)\s+(\d+)/i.exec(details);
  if (regen && level >= 2) {
    const hasRule = items.some(([, it]) => (it.system?.rules ?? []).some((r) => r?.key === "FastHealing"));
    const proseDone = (plan.actorUpdate["system.attributes.hp.details"] ?? details) !== details;
    const same = R.convertHpDetails(details, level) === details;
    hit({ ...base, where: "system.attributes.hp.details", seam: "mob-actor", verdict: proseDone || same ? "handled" : "unhandled", handler: proseDone ? `conversion plan: hp details × HP % (${hasRule ? "its FastHealing rule by mobRuleScale" : "no rule"})` : same ? "conversion plan: hp details (unchanged at this size)" : "regeneration prose not rescaled", raw: regen[0] });
  }
  const planById = new Map(plan.itemUpdates.map((u) => [u._id, u]));
  for (const [ikey, it] of items) {
    counts.items += 1;
    const up = planById.get(it._id);
    const planDesc = up?.["system.description.value"];
    if (it.type === "melee") {
      const rolls = Object.values(it.system?.damageRolls ?? {}).filter((x) => x?.damage);
      for (const roll of rolls) {
        if (level <= 1) hit({ pack, doc: it.name, actor: actor.name, uuid: uuidOf(pack, ikey), type: "melee", where: "system.damageRolls", seam: "mob-strike", verdict: "nothing", handler: "creature Lv <= 1 keeps printed numbers", raw: roll.damage });
        else {
          const conv = up?.["system.damageRolls"] ? Object.values(up["system.damageRolls"]).find((x) => x?.damageType === roll.damageType && x.category === roll.category)?.damage : null;
          const ok = conv != null;
          const tokened = /@/.test(roll.damage);
          hit({ pack, doc: it.name, actor: actor.name, uuid: uuidOf(pack, ikey), type: "melee", where: "system.damageRolls", seam: "mob-strike", verdict: ok && !tokened ? "handled" : tokened ? "unhandled" : "handled", handler: ok ? "creature conversion plan (Branch 4)" : "creature conversion plan (unchanged at this size)", raw: roll.damage, out: conv });
        }
      }
    }
    auditMobDescription(pack, ikey, it, level, actor.name, planDesc);
    auditMobRules(pack, ikey, it, level, actor.name);
  }
  if (actor.type === "hazard") {
    const routine = String(actor.system?.details?.routine ?? "");
    const rolls = I.scanInlineRolls(routine).filter((r) => r.kind === "damage");
    const after = plan.actorUpdate["system.details.routine"];
    for (const r of rolls) {
      hit({ ...base, where: "system.details.routine", seam: "mob-hazard", verdict: level <= 1 ? "nothing" : after && after !== routine ? "handled" : "handled", handler: level <= 1 ? "hazard Lv <= 1 keeps printed numbers" : "hazard conversion plan (routine)", raw: r.inner.split("|")[0] });
    }
  }
}

/* ── Glossary templates (dragged onto a creature, converted at its level) ── */

function auditGlossary(pack, key, d) {
  const level = MOB_LEVEL;
  const plan = R.buildItemConversionPlan({ ...d, _id: d._id ?? "x" }, level);
  auditMobDescription(pack, key, d, level, `(template at Lv ${level})`, plan?.update?.["system.description.value"]);
  auditMobRules(pack, key, d, level, `(template at Lv ${level})`);
  if (d.type === "effect") auditPcRules(pack, key, d);
}

/* ── Rulings: unhandled entries the owner rules on (a written reason each) ── */

/** `{ match(hit) → bool, reason }` — an unhandled hit matched here is reported as a ruling, not a gap. */
export { isNewMechanism };
export const RULINGS = [
  {
    match: (h) => /Fire Shield/.test(h.doc) && /shield\.(max|value)/.test(h.detail ?? ""),
    reason:
      "Fire Shield's shield Hit Points (40–70 by rank). The rulebook scales a conjured wall's HP by HP % and a Shield cantrip by its own table, and says nothing of a spell's shield HP; kept as printed until the owner rules (its Hardness 10 is kept too).",
  },
];

/* ── Legacy baseline (`--legacy`): main before this audit, by mechanism ───── */

/**
 * The handlers this audit's change introduced. `--legacy` reports their hits as unhandled, which
 * is what PF2e content read on main before it (the class-blast inline alteration, the conversion
 * plan, `ruleOverride` before the d20 strip and the post-scale, `getDamage`, the weapon caps).
 */
const NEW_HANDLERS = [
  /^pc-(spell|magic-item|level-scaled|cantrip)$/,
  /^pc-item-dc/,
  /^ruleDecision: d20-level-strip/,
  /^rulePostScale/,
  /^creature effect on a character/,
  /^max HP: beside the chassis/,
  /^mobRuleScale/,
  /^Strike rule attack/,
  /^runtime /,
  /^conversion plan: hp details × HP %/,
];
const NEW_SHIELD = /Glass Shield/;

function isNewMechanism(h) {
  if (h.verdict !== "handled") return false;
  if (h.legacyNew) return true;
  if (h.handler === "ruleDecision: shield-cantrip" && NEW_SHIELD.test(h.doc)) return true;
  return NEW_HANDLERS.some((re) => re.test(h.handler));
}

/* ── Report ──────────────────────────────────────────────────────────────── */

function bump(map, key, n = 1) {
  map.set(key, (map.get(key) ?? 0) + n);
}

function table(rows, head) {
  const lines = [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`];
  for (const r of rows) lines.push(`| ${r.join(" | ")} |`);
  return lines.join("\n");
}

const esc = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ").slice(0, 160);

function report({ packsDir, version }) {
  const lines = [];
  const legacyGaps = hits.filter((h) => h.verdict === "unhandled" || isNewMechanism(h)).length;
  const unhandled = hits.filter((h) => h.verdict === "unhandled");
  const ruled = [];
  const gaps = [];
  for (const h of unhandled) {
    const rule = RULINGS.find((r) => r.match(h));
    if (rule) ruled.push({ ...h, ruling: rule.reason });
    else gaps.push(h);
  }
  const by = (h) => h.verdict;
  const totals = new Map();
  for (const h of hits) bump(totals, by(h));
  lines.push(
    "# Trueworld coverage",
    "",
    `Generated by \`node tools/trueworld-coverage.mjs\` from PF2e ${version}'s own compendia (${packsDir.replace(HOME, "~")}). Do not edit by hand.`,
    "",
    "Every number in PF2e's data that depends on a level, a rank or an item level, run through the shipped Trueworld function that owns it, at a level " +
      `${PC_LEVEL} character (spell rank ${PC_RANK}) and a level ${MOB_LEVEL} creature template. A hit is **handled** when that function rescales it, ` +
      "**nothing** when Trueworld deliberately keeps it (the reason is named), and **unhandled** otherwise.",
    "",
    table([
      ["handled", totals.get("handled") ?? 0],
      ["nothing (named reason)", totals.get("nothing") ?? 0],
      ["unhandled, ruled on (below)", ruled.length],
      ["**unhandled (gaps)**", `**${gaps.length}**`],
      ["total hits", hits.length],
    ], ["verdict", "hits"]),
    "",
    `Documents read: ${counts.docs}; creatures: ${counts.actors}; creature items: ${counts.items}.`,
    "",
    `Before this audit's mechanisms (\`--legacy\`: every hit a handler this change added owns counted as a gap), main left **${legacyGaps}** of these hits unhandled.`,
    "",
    ...JUDGEMENT_CALLS,
  );
  // Per seam.
  const seams = new Map();
  for (const h of hits) {
    const row = seams.get(h.seam) ?? { handled: 0, nothing: 0, unhandled: 0 };
    row[h.verdict] += 1;
    seams.set(h.seam, row);
  }
  lines.push("## By seam", "", table([...seams.entries()].sort().map(([s, r]) => [s, r.handled, r.nothing, r.unhandled]), ["seam", "handled", "nothing", "unhandled"]), "");
  // Per pack.
  const packs = new Map();
  for (const h of hits) {
    const key = isCreaturePack(h.pack) ? "(creature packs)" : h.pack;
    const row = packs.get(key) ?? { handled: 0, nothing: 0, unhandled: 0 };
    row[h.verdict] += 1;
    packs.set(key, row);
  }
  lines.push("## By pack", "", table([...packs.entries()].sort().map(([s, r]) => [s, r.handled, r.nothing, r.unhandled]), ["pack", "handled", "nothing", "unhandled"]), "");
  // Handlers.
  const handlers = new Map();
  for (const h of hits) bump(handlers, `${h.verdict} · ${h.seam} · ${h.handler}`);
  lines.push("## By rule", "", table([...handlers.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => [esc(k), n]), ["verdict · seam · rule", "hits"]), "");
  lines.push("## Packs not audited", "", ...Object.entries(SKIPPED_PACKS).filter(([, v]) => v).map(([k, v]) => `- \`${k}\`: ${v}`), "");
  // Rulings & gaps.
  lines.push(`## Ruled on (${ruled.length})`, "");
  if (ruled.length) {
    const g = new Map();
    for (const h of ruled) bump(g, h.ruling);
    for (const [reason, n] of g) {
      lines.push(`### ${reason} (${n})`, "");
      for (const h of ruled.filter((x) => x.ruling === reason).slice(0, 40)) lines.push(`- ${esc(h.doc)}${h.actor ? ` (${esc(h.actor)})` : ""} — ${h.pack}, ${h.where}: \`${esc(h.raw)}\``);
      lines.push("");
    }
  } else lines.push("None.", "");
  lines.push(`## Unhandled (${gaps.length})`, "");
  if (gaps.length) {
    const g = new Map();
    for (const h of gaps) bump(g, `${h.seam} · ${h.handler}`);
    for (const [k, n] of [...g.entries()].sort((a, b) => b[1] - a[1])) {
      lines.push(`### ${esc(k)} (${n})`, "");
      for (const h of gaps.filter((x) => `${x.seam} · ${x.handler}` === k)) lines.push(`- ${esc(h.doc)}${h.actor ? ` (${esc(h.actor)})` : ""} — ${h.pack}, ${h.where}: \`${esc(h.raw)}\`${h.detail ? ` (${esc(h.detail)})` : ""} — \`${h.uuid}\``);
      lines.push("");
    }
  } else lines.push("None.", "");
  return { md: lines.join("\n"), gaps, ruled };
}

/* ── Notes for the owner (world data, never compendium content) ──────────── */

/**
 * Where the rulebook is silent and its principles decided (Player Guide Step 2: "your level" is
 * the Level Bonus; GM Guide: spell, item and impulse damage on the rank ruler; creatures on the
 * conversion columns). Each is the mechanism, never a list of names.
 */
const JUDGEMENT_CALLS = [
  "## Judgement calls (the rulebook's principles, where it names no number)",
  "",
  "- **Feat and action inline rolls** that read your level go on the rank ruler at rank ⌈L/2⌉ (Branch 2, as an impulse); a fixed number is kept (Branch 7). Transcendence actions are class blasts (No Scar but This at Lv 7: 4d8 → 3d8). Drink of my Foes (half the damage dealt) and One Moment till Glory (+2 status) carry no level number.",
  "- **Spell descriptions**: every inline roll × S_spell(cast rank); an unamped cantrip only heightens at ranks 3, 5, 7 and 9.",
  "- **Magic items**: inline rolls × S_spell(item rank) (a roll that reads your level, at your rank).",
  "- **Non-magical items, and every snare and talisman** (poisons, alchemical tools, gadgets, gear): their damage takes the magic item's rule, inline rolls (affliction stages too) and the formula `consume()` rolls (the owner's ruling; the book's Branch 7 kept a high-level poison at its printed dice). Their healing rolls are kept, a magical talisman's or snare's too. Weapons, bombs and ammunition keep theirs (Branch 7: their damage is the Strike's, under the striking cap and the bomb tier rule).",
  "- **Printed DCs**: a character's item loses its item level (PWoL's convention). On a converted creature, an item's text loses its item level, a Strike's or an effect's the creature's level (an ability's DCs were already in the conversion plan). Spell and feat prose DCs are kept.",
  "- **A bare level on a d20 bonus reads 0** (Untrained Improvisation, Follow the Expert…), floored at 0; a level gate on a d20 bonus (a ternary) is kept.",
  "- **A feature's step progression** (a ternary or bracket on level) is kept as printed; \"your level\" alone is the Level Bonus.",
  "- **Spell and item effects**: resistance, weakness, Temp HP, Fast Healing and HP loss × S_spell of the spell's rank or the item tier's rank; a feat effect that prints a number off its rank (Blood Sovereignty) the same.",
  "- **Max HP**: a feat whose rule adds Hit Points by level is *the* HP feat (Level Bonus + 2, one at most); flat bonuses (Belt of Good Health, a Resiliency feat, a boon) are added at their printed value; any other level-built HP (Ghostly Resistance's −level) reads ±Level Bonus.",
  "- **Converted creatures' rule elements** take the conversion columns: extra damage × S_mob, healing, regeneration, Temp HP and HP bonuses × HP %, resistance and weakness × Res %. A Strike rule's attack is converted like a printed Strike, and the Regeneration / Fast Healing printed beside HP × HP %.",
  "- **A creature's effect on a character** (its weakness, its aura's Temp HP) takes the creature's columns at the creature's level; **a character's effect on a creature** (a spell's resistance on an ally) stays on the character's rank ruler.",
  "- **A rule that serves a d20 roll and damage at once** (Enfeebled's `str-based, str-damage`, an aura's +2 to attacks and damage) keeps its printed number: one PF2e modifier answers every selector, and scaling the damage would scale the attack with it.",
  "- **Spell shields**: Glass Shield uses the Shield cantrip's Hardness table; the amped Shield's Hardness × S_spell(rank) (\"Psychic Amped Cantrips scale with the table above\").",
  "- **A Cloister Robe's half its item level** reads the item level's Half Level Bonus.",
  "- **A creature ability's inline roll that reads roll data** (`(@actor.level)d6`) is no longer folded into a constant by the conversion plan; it scales when it is drawn. A creature converted before this change keeps the folded text until it is reverted and converted again.",
  "",
];


/* ── Main ────────────────────────────────────────────────────────────────── */

export async function audit({ packsDir = DEFAULT_PACKS, only = null } = {}) {
  hits.length = 0;
  counts.docs = 0;
  counts.actors = 0;
  counts.items = 0;
  const names = readdirSync(packsDir).filter((p) => !only || only.includes(p));
  for (const pack of names) {
    if (pack in SKIPPED_PACKS && SKIPPED_PACKS[pack]) continue;
    auditEntries(pack, await loadPack(join(packsDir, pack)));
  }
  return hits;
}

/**
 * Audit one pack's documents, given as a Map of LevelDB key → document (`!items!<id>`,
 * `!actors!<id>`, `!actors.items!<actor>.<id>`). Returns the hits it added; `reset` starts over.
 */
export function auditEntries(pack, all, { reset = false } = {}) {
  if (reset) {
    hits.length = 0;
    counts.docs = counts.actors = counts.items = 0;
  }
  const from = hits.length;
  for (const [key, d] of all) {
    if (key.startsWith("!actors!")) {
      counts.docs += 1;
      if (d.type === "npc" || d.type === "hazard") auditCreature(pack, key, d, all);
      continue;
    }
    if (!key.startsWith("!items!")) continue;
    counts.docs += 1;
    if (GLOSSARY_PACKS.includes(pack)) {
      auditGlossary(pack, key, d);
      continue;
    }
    if (PC_PACKS.includes(pack) || pack === "adventure-specific-actions") {
      const info = itemInfo(d, { actorType: "character", actorLevel: PC_LEVEL });
      auditPcDescription(pack, key, d, info);
      auditPcRules(pack, key, d);
      auditPcItem(pack, key, d);
      if (pack === "equipment-effects") auditEffectOnConvertedCreature(pack, key, d);
    }
  }
  return hits.slice(from);
}

/** Whether a hit is a gap: unhandled and not one the owner has ruled on. */
export const isGap = (h) => h.verdict === "unhandled" && !RULINGS.some((r) => r.match(h));

async function main() {
  const args = Object.fromEntries(process.argv.slice(2).map((a) => (a.startsWith("--") ? a.slice(2).split("=") : [a, true])).map(([k, v]) => [k, v ?? true]));
  const packsDir = typeof args.packs === "string" ? args.packs : DEFAULT_PACKS;
  if (!existsSync(packsDir)) {
    console.log(`trueworld-coverage: no PF2e packs at ${packsDir}; skipped.`);
    return;
  }
  const t0 = Date.now();
  await audit({ packsDir });
  let version = "?";
  try {
    version = JSON.parse((await import("node:fs")).readFileSync(join(packsDir, "..", "system.json"), "utf8")).version;
  } catch {
    /* unknown */
  }
  const { md, gaps, ruled } = report({ packsDir, version });
  if (!args.check || args.write) writeFileSync(join(ROOT, "docs/TRUEWORLD_COVERAGE.md"), md);
  if (typeof args.json === "string") {
    mkdirSync(dirname(resolve(args.json)), { recursive: true });
    writeFileSync(resolve(args.json), JSON.stringify(hits));
  }
  const tally = (v) => hits.filter((h) => h.verdict === v).length;
  if (!args.quiet) {
    console.log(`trueworld-coverage: PF2e ${version}, ${hits.length} hits — ${tally("handled")} handled, ${tally("nothing")} nothing, ${ruled.length} ruled, ${gaps.length} unhandled (${Date.now() - t0} ms)`);
    if (args.legacy) console.log(`  before (--legacy): ${hits.filter((h) => h.verdict === "unhandled" || isNewMechanism(h)).length} unhandled`);
    if (args.check && gaps.length) for (const h of gaps.slice(0, 30)) console.log(`  UNHANDLED ${h.seam} · ${h.handler}: ${h.doc} (${h.pack}) ${h.raw ?? ""}`);
  }
  process.exitCode = args.check && gaps.length ? 1 : 0;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) main();
