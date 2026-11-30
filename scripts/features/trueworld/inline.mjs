/**
 * Trueworld PF2e v2.0 — inline damage and healing rolls in item descriptions.
 *
 * PF2e prints most non-weapon damage as `@Damage[...]` (and a few `[[/r ...]]`) inside an item's
 * description, with the level or rank baked into the formula (`(ceil(@actor.level/2))d8`,
 * `(@item.rank)d6`). None of it passes through `SpellPF2e#getDamage` or a Strike, so it is rescaled
 * here, in the description an item hands to the sheet and the chat card: every formula is folded
 * against the item's roll data to the dice PF2e would roll, then scaled by the rule its source
 * falls under (`policyFor`):
 *
 *   - a PC's spell (leveled, focus or amped cantrip): Branch 2 `S_spell(cast rank)` on every roll;
 *   - a PC's unamped cantrip: no scalar, heightening steps only at ranks 3, 5, 7 and 9;
 *   - a PC's class blast (impulse, Explode, runesmith, exemplar, transcendence): Branch 2
 *     `S_spell(ceil(L/2))` on every roll (§7.1);
 *   - any other PC feat, action or effect: Branch 2 on a roll whose formula is level- or
 *     rank-scaled ("your level"), at the rank that level or rank stands for; a fixed roll is
 *     a non-spell class feature (Branch 7) and is kept;
 *   - a PC's magic item: Branch 2 `S_spell(ceil(item level/2))` ("a damaging magic item"); its
 *     printed d20 DCs lose the item's level (Proficiency Without Level);
 *   - a PC's damaging non-magical item (a poison, an alchemical tool, a gadget, gear), and every
 *     snare and talisman, magical or not: the same, damage only (the owner's ruling: the book's
 *     Branch 7 kept a high-level poison at its printed dice against creatures whose Hit Points
 *     Trueworld shrinks). Their healing rolls are kept, as before;
 *   - a PC's weapon, bomb and ammunition: Branch 7, kept (their damage is the Strike's, under the
 *     striking cap and the bomb tier rule);
 *   - a converted NPC's or hazard's spell, item, or tokened ability (Lv 2+): Branch 3, dice ×
 *     `S_mob(L)`. Its plain abilities were already converted in its source (`buildItemConversionPlan`).
 *
 * Every rewritten roll carries the roll option `trueworld:scaled`, so the one runtime fallback
 * (`classBlastAlteration`, for a description rendered without passing through here) never scales
 * it a second time. Zero Foundry globals: the coverage tool and the checks drive this exact module.
 */

import { clamp } from "../../core/util.mjs";
import { clampLevel, rankFromLevel, rhu, sMob, sSpell, stripInlineDCs } from "./rules.mjs";

export const SCALED_OPTION = "trueworld:scaled";

/* ── Formula AST ─────────────────────────────────────────────────────────── */

const FUNCS = {
  floor: (a) => Math.floor(a),
  ceil: (a) => Math.ceil(a),
  round: (a) => Math.round(a),
  abs: (a) => Math.abs(a),
  max: (...a) => Math.max(...a),
  min: (...a) => Math.min(...a),
  gte: (a, b) => (a >= b ? 1 : 0),
  gt: (a, b) => (a > b ? 1 : 0),
  lte: (a, b) => (a <= b ? 1 : 0),
  lt: (a, b) => (a < b ? 1 : 0),
  eq: (a, b) => (a === b ? 1 : 0),
  ne: (a, b) => (a !== b ? 1 : 0),
  ternary: (c, a, b) => (c ? a : b),
  btwn: (x, a, b) => (x >= a && x <= b ? 1 : 0),
  // Foundry's Math.clamp(value, min, max).
  clamp: (v, lo, hi) => Math.min(hi, Math.max(v, lo)),
  // PF2e's match(when(c, v), …, default): the first case that holds, else the bare default.
  when: (c, v) => (c ? v : Number.NaN),
  match: (...cases) => cases.find((x) => Number.isFinite(x)) ?? Number.NaN,
};

/** Tokenise a PF2e roll formula. `@paths` are kept whole; a flavor `[...]` is one token. */
function tokenize(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i += 1;
    } else if (ch === "[") {
      let depth = 0;
      let j = i;
      for (; j < src.length; j++) {
        if (src[j] === "[") depth += 1;
        else if (src[j] === "]" && --depth === 0) break;
      }
      if (j >= src.length) throw new Error("unclosed flavor");
      out.push({ t: "flavor", v: src.slice(i + 1, j) });
      i = j + 1;
    } else if (/\d/.test(ch) || (ch === "." && /\d/.test(src[i + 1] ?? ""))) {
      const m = /^\d*\.?\d+/.exec(src.slice(i));
      out.push({ t: "num", v: Number(m[0]) });
      i += m[0].length;
    } else if (ch === "@") {
      const m = /^@[A-Za-z0-9_.-]+/.exec(src.slice(i));
      if (!m) throw new Error("bad token");
      out.push({ t: "ref", v: m[0].slice(1).replace(/\.+$/, "") });
      i += m[0].length;
    } else if (/[A-Za-z_]/.test(ch)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
      out.push({ t: "id", v: m[0] });
      i += m[0].length;
    } else if ("+-*/(){},".includes(ch)) {
      out.push({ t: ch });
      i += 1;
    } else {
      throw new Error(`unexpected ${ch}`);
    }
  }
  return out;
}

/** `5d6` reads as num 5, id `d6`; split an id that is a die (`d6`, `d10`) into the die operator. */
function splitDiceIds(tokens) {
  const out = [];
  for (const tk of tokens) {
    const m = tk.t === "id" ? /^d(\d+)$/.exec(tk.v) : null;
    if (m) out.push({ t: "d" }, { t: "num", v: Number(m[1]) });
    else if (tk.t === "id" && /^d$/.test(tk.v)) out.push({ t: "d" });
    else out.push(tk);
  }
  return out;
}

function parse(src) {
  const tk = splitDiceIds(tokenize(String(src ?? "")));
  let p = 0;
  const peek = () => tk[p];
  const eat = (t) => {
    if (tk[p]?.t !== t) throw new Error(`expected ${t}`);
    return tk[p++];
  };
  const withFlavor = (node) => {
    while (peek()?.t === "flavor") node = { k: "flav", a: node, f: eat("flavor").v };
    return node;
  };
  function primary() {
    const t = peek();
    if (!t) throw new Error("unexpected end");
    if (t.t === "num") return withFlavor({ k: "num", v: eat("num").v });
    if (t.t === "ref") return withFlavor({ k: "ref", v: eat("ref").v });
    if (t.t === "(") {
      eat("(");
      const e = expr();
      eat(")");
      return withFlavor({ k: "grp", a: e });
    }
    if (t.t === "{") {
      eat("{");
      const items = [expr()];
      while (peek()?.t === ",") {
        eat(",");
        items.push(expr());
      }
      eat("}");
      return withFlavor({ k: "pool", items });
    }
    if (t.t === "id") {
      const name = eat("id").v;
      if (peek()?.t !== "(") throw new Error(`bare identifier ${name}`);
      eat("(");
      const args = [expr()];
      while (peek()?.t === ",") {
        eat(",");
        args.push(expr());
      }
      eat(")");
      return withFlavor({ k: "call", name, args });
    }
    if (t.t === "d") return withFlavor(dice({ k: "num", v: 1 }));
    throw new Error(`unexpected ${t.t}`);
  }
  function dice(count) {
    eat("d");
    // The faces are a bare number or a group; a flavor after them belongs to the whole die.
    let faces;
    if (peek()?.t === "num") faces = { k: "num", v: eat("num").v };
    else if (peek()?.t === "(") {
      eat("(");
      faces = { k: "grp", a: expr() };
      eat(")");
    } else if (peek()?.t === "ref") faces = { k: "ref", v: eat("ref").v };
    else throw new Error("bad die faces");
    return { k: "dice", n: count, f: faces };
  }
  function postfix() {
    let node = primary();
    while (peek()?.t === "d") node = withFlavor(dice(node));
    return node;
  }
  function unary() {
    if (peek()?.t === "-") {
      eat("-");
      return { k: "neg", a: unary() };
    }
    if (peek()?.t === "+") {
      eat("+");
      return unary();
    }
    return postfix();
  }
  function term() {
    let node = unary();
    while (peek()?.t === "*" || peek()?.t === "/") {
      const op = tk[p++].t;
      node = { k: "bin", op, a: node, b: unary() };
    }
    return node;
  }
  function expr() {
    let node = term();
    while (peek()?.t === "+" || peek()?.t === "-") {
      const op = tk[p++].t;
      node = { k: "bin", op, a: node, b: term() };
    }
    return node;
  }
  const root = expr();
  if (p !== tk.length) throw new Error("trailing tokens");
  return root;
}

/** A number, or a flavored number (`2[fire]`), as { v, f }; else null. */
function numeric(node) {
  if (node.k === "num") return { v: node.v, f: null };
  if (node.k === "flav" && node.a.k === "num") return { v: node.a.v, f: node.f };
  return null;
}

/**
 * Fold every deterministic subtree to a number, resolving `@paths` with `resolve` (null = unknown).
 * Returns the folded tree; collects unresolved paths in `missing`.
 */
function fold(node, resolve, missing) {
  switch (node.k) {
    case "num":
      return node;
    case "ref": {
      const v = resolve(node.v);
      if (typeof v === "number" && Number.isFinite(v)) return { k: "num", v };
      missing.add(node.v);
      return node;
    }
    case "flav":
      return { ...node, a: fold(node.a, resolve, missing) };
    case "grp": {
      const a = fold(node.a, resolve, missing);
      return a.k === "num" ? a : { k: "grp", a };
    }
    case "pool":
      return { ...node, items: node.items.map((n) => fold(n, resolve, missing)) };
    case "neg": {
      const a = fold(node.a, resolve, missing);
      return a.k === "num" ? { k: "num", v: -a.v } : { k: "neg", a };
    }
    case "bin": {
      const a = fold(node.a, resolve, missing);
      const b = fold(node.b, resolve, missing);
      // `5*2[electricity]`: a flavored number is still a number; the product keeps the flavor.
      const va = numeric(a);
      const vb = numeric(b);
      // Two numbers of different types (`2[fire]+3[cold]`) are two instances, never one sum.
      if (va && vb && !(va.f && vb.f && va.f !== vb.f)) {
        const v = node.op === "+" ? va.v + vb.v : node.op === "-" ? va.v - vb.v : node.op === "*" ? va.v * vb.v : va.v / vb.v;
        const f = vb.f ?? va.f;
        return f ? { k: "flav", a: { k: "num", v }, f } : { k: "num", v };
      }
      return { ...node, a, b };
    }
    case "call": {
      const args = node.args.map((n) => fold(n, resolve, missing));
      const fn = FUNCS[node.name];
      if (fn && args.every((x) => x.k === "num")) return { k: "num", v: fn(...args.map((x) => x.v)) };
      return { ...node, args };
    }
    case "dice": {
      const n = fold(node.n, resolve, missing);
      const f = fold(node.f, resolve, missing);
      return { k: "dice", n: n.k === "num" ? { k: "num", v: Math.trunc(n.v) } : n, f: f.k === "num" ? { k: "num", v: Math.trunc(f.v) } : f };
    }
    default:
      return node;
  }
}

function print(node) {
  switch (node.k) {
    case "num":
      return String(Number.isInteger(node.v) ? node.v : Math.trunc(node.v));
    case "ref":
      return `@${node.v}`;
    case "flav":
      return `${print(node.a)}[${node.f}]`;
    case "grp":
      return `(${print(node.a)})`;
    case "pool":
      return `{${node.items.map(print).join(",")}}`;
    case "neg":
      return `-${print(node.a)}`;
    case "bin":
      return `${print(node.a)}${node.op}${print(node.b)}`;
    case "call":
      return `${node.name}(${node.args.map(print).join(",")})`;
    case "dice": {
      const n = node.n.k === "num" ? print(node.n) : `(${print(node.n)})`;
      const f = node.f.k === "num" ? print(node.f) : `(${print(node.f)})`;
      return `${n}d${f}`;
    }
    default:
      return "";
  }
}

/** True when a tree still holds a reference or a non-literal dice count (cannot be scaled exactly). */
function opaque(node) {
  switch (node.k) {
    case "ref":
      return true;
    case "dice":
      return node.n.k !== "num" || node.f.k !== "num";
    case "flav":
    case "grp":
    case "neg":
      return opaque(node.a);
    case "pool":
      return node.items.some(opaque);
    case "bin":
      return opaque(node.a) || opaque(node.b);
    case "call":
      return true;
    default:
      return false;
  }
}

/**
 * Scale a folded instance by `S`: every die count rhu(n·S) (min 1), every additive number
 * rhu(v·S); an instance with no dice keeps at least 1. A multiplied term scales once, on its
 * non-literal side. Pool entries are instances of their own.
 */
function scaleTree(node, S) {
  if (node.k === "pool") return { ...node, items: node.items.map((n) => scaleInstance(n, S)) };
  return scaleInstance(node, S);
}

function hasDice(node) {
  switch (node.k) {
    case "dice":
      return true;
    case "flav":
    case "grp":
    case "neg":
      return hasDice(node.a);
    case "bin":
      return hasDice(node.a) || hasDice(node.b);
    case "pool":
      return node.items.some(hasDice);
    default:
      return false;
  }
}

function scaleInstance(node, S) {
  const diced = hasDice(node);
  const walk = (n) => {
    switch (n.k) {
      case "num": {
        const v = rhu(n.v * S);
        return { k: "num", v: !diced && n.v > 0 ? Math.max(1, v) : v };
      }
      case "dice":
        return { ...n, n: { k: "num", v: Math.max(1, rhu(n.n.v * S)) } };
      case "flav":
      case "grp":
      case "neg":
        return { ...n, a: walk(n.a) };
      case "pool":
        return { ...n, items: n.items.map((x) => scaleInstance(x, S)) };
      case "bin":
        if (n.op === "*" || n.op === "/") {
          // `2*1d6` or `3d6*2`: scale the dice side only; a literal product was folded already.
          if (n.a.k === "num") return { ...n, b: walk(n.b) };
          return { ...n, a: walk(n.a) };
        }
        return { ...n, a: walk(n.a), b: walk(n.b) };
      default:
        return n;
    }
  };
  return walk(node);
}

/** Every literal number left inside one die term after the fold. */
function diceOf(node, out = []) {
  if (!node || typeof node !== "object") return out;
  if (node.k === "dice") out.push(`${node.n.v}d${node.f.v}`);
  for (const key of ["a", "b"]) if (node[key]) diceOf(node[key], out);
  for (const x of node.items ?? []) diceOf(x, out);
  return out;
}

/**
 * Fold `formula` against `resolve` and scale it by `S` (or remap ranks first, for cantrips).
 * Returns `{ ok, formula, folded, missing }`; `ok` false leaves the caller to keep the original.
 */
export function scaleFormula(formula, { S = 1, resolve = () => null } = {}) {
  // `@Damage[2d6[fire],2d6[piercing]]`: one roll of several instances, each scaled on its own.
  const parts = splitInstances(formula);
  if (parts.length > 1) {
    const each = parts.map((p) => scaleFormula(p.trim(), { S, resolve }));
    const failed = each.find((r) => !r.ok);
    if (failed) return { ok: false, formula, folded: each.map((r) => r.folded).join(","), missing: [...new Set(each.flatMap((r) => r.missing ?? []))] };
    return { ok: true, formula: each.map((r) => r.formula).join(","), folded: each.map((r) => r.folded).join(","), missing: [], dice: each.flatMap((r) => r.dice ?? []) };
  }
  let tree;
  try {
    tree = parse(formula);
  } catch (error) {
    return { ok: false, formula, folded: formula, missing: [], error: String(error?.message ?? error) };
  }
  const missing = new Set();
  const folded = fold(tree, resolve, missing);
  if (opaque(folded)) return { ok: false, formula, folded: print(folded), missing: [...missing] };
  const scaled = S === 1 ? folded : scaleTree(folded, S);
  return { ok: true, formula: print(scaled), folded: print(folded), missing: [], dice: diceOf(scaled) };
}

/** A formula's top-level comma-separated instances (commas inside `()`, `[]`, `{}` belong to them). */
function splitInstances(formula) {
  const out = [];
  let depth = 0;
  let cur = "";
  for (const ch of String(formula ?? "")) {
    if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    else if (ch === ")" || ch === "]" || ch === "}") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

/**
 * Evaluate a rule-element formula to a number (null when a path does not resolve or it is not
 * arithmetic). `{item|path}` / `{actor|path}` injections read through `resolve` as `item.path`.
 */
export function evaluateFormula(formula, resolve = () => null) {
  if (typeof formula === "number") return Number.isFinite(formula) ? formula : null;
  if (typeof formula !== "string" || !formula.trim()) return null;
  let missing = false;
  const injected = formula.replace(/\{(actor|item|rule|parent)\|([^}]+)\}/g, (_m, scope, path) => {
    const v = resolve(`${scope}.${path}`);
    if (typeof v !== "number") missing = true;
    return typeof v === "number" ? String(v) : "0";
  });
  if (missing) return null;
  try {
    const tree = fold(parse(injected), resolve, new Set());
    const v = tree.k === "num" ? tree.v : tree.k === "flav" && tree.a.k === "num" ? tree.a.v : null;
    return Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

/** True when a formula's magnitude reads a level or a rank (the token decides the scale's rank). */
export function levelTokens(formula) {
  const src = String(formula ?? "").replace(/\[[^\]]*\]/g, "");
  return {
    actor: /@actor\.(?:level|system\.details\.level\.value)\b/.test(src),
    item: /@item\.(?:level|system\.level\.value)\b/.test(src),
    rank: /@(?:item|spell)\.rank\b|@spell\.level\b/.test(src),
    origin: /@item\.origin\.(?:level|system\.details\.level\.value)\b/.test(src),
    any: /@(?:actor\.(?:level|system\.details\.level\.value)|item\.(?:level|rank|system\.level\.value|origin\.level)|spell\.(?:rank|level))\b/.test(src),
  };
}

/* ── Who rescales what ───────────────────────────────────────────────────── */

const MAGIC_TRAITS = ["magical", "arcane", "divine", "occult", "primal"];
// Weapons, bombs and ammunition: their damage is a Strike's (capWeaponDice, the bomb tier rule).
// Snares and talismans left this list by the owner's ruling and roll on the item's rank.
const BRANCH7_TRAITS = ["bomb", "ammunition"];
const EX_BRANCH7_TRAITS = ["snare", "talisman"];
export const CLASS_BLAST_TRAITS = Object.freeze(["impulse", "runesmith", "exemplar", "transcendence"]);
const PC_TYPES = new Set(["character"]);
const MOB_TYPES = new Set(["npc", "hazard"]);
const PHYSICAL = new Set(["weapon", "armor", "shield", "equipment", "consumable", "ammo", "backpack", "treasure", "book"]);

/** True for an item Trueworld §7.1 scales as a class blast on every inline roll. */
export function isClassBlast({ type, slug = "", traits = [] } = {}) {
  if (!["action", "feat"].includes(type)) return false;
  return slug === "explode" || CLASS_BLAST_TRAITS.some((t) => traits.includes(t));
}

/**
 * The description policy for one item. `info`:
 *   { type, slug, traits, level, rank, baseRank, isCantrip, amped, focus, healingConsumable,
 *     actorType, actorLevel, converted }
 * Returns null when nothing in the description is Trueworld's to change, else
 * `{ owner: "pc" | "mob", decide(formula) → { kind, S, rank, why }, dcLevel }`.
 */
export function policyFor(info = {}) {
  const type = info.type ?? "";
  const traits = Array.isArray(info.traits) ? info.traits : [];
  const actorType = info.actorType ?? null;
  const physical = PHYSICAL.has(type);

  if (PC_TYPES.has(actorType)) {
    const L = Math.max(1, Math.trunc(Number(info.actorLevel) || 1));
    const itemLevel = Math.max(0, Math.trunc(Number(info.level) || 0));
    if (type === "spell") {
      const rank = clamp(Math.trunc(Number(info.rank ?? info.baseRank) || 1), 1, 10);
      if (info.isCantrip && !info.focus && !info.amped) {
        return { owner: "pc", decide: () => ({ kind: "cantrip", S: 1, rank, why: "pc-cantrip" }) };
      }
      return { owner: "pc", decide: () => ({ kind: "branch2", S: sSpell(rank), rank, why: "pc-spell" }) };
    }
    if (physical) {
      const magic = MAGIC_TRAITS.some((t) => traits.includes(t));
      const branch7 = type === "ammo" || BRANCH7_TRAITS.some((t) => traits.includes(t)) || (type === "weapon" && !magic);
      // A healing roll on gear, a snare or a talisman was Branch 7 before the ruling and stays so.
      const keepsHealing = !magic || EX_BRANCH7_TRAITS.some((t) => traits.includes(t));
      const rank = rankFromLevel(itemLevel);
      return {
        owner: "pc",
        dcLevel: itemLevel,
        decide: (formula, kindHint) => {
          if (info.healingConsumable && kindHint === "healing") return { kind: "keep", why: "healing-item" };
          if (branch7) return { kind: "keep", why: "pc-branch7-item" };
          if (keepsHealing && kindHint === "healing") return { kind: "keep", why: "pc-item-healing-kept" };
          const tok = levelTokens(formula);
          const r = tok.actor ? rankFromLevel(L) : rank;
          return { kind: "branch2", S: sSpell(r), rank: r, why: magic ? "pc-magic-item" : "pc-mundane-item" };
        },
      };
    }
    const blast = isClassBlast({ type, slug: info.slug, traits });
    const spellEffect = type === "effect" && /^spell-effect-/.test(String(info.slug ?? ""));
    return {
      owner: "pc",
      decide: (formula) => {
        if (blast) return { kind: "branch2", S: sSpell(rankFromLevel(L)), rank: rankFromLevel(L), why: "pc-class-blast" };
        const tok = levelTokens(formula);
        if (!tok.any) return { kind: "keep", why: "pc-fixed-feature" };
        const r = tok.actor
          ? rankFromLevel(L)
          : spellEffect || tok.rank
            ? clamp(Math.trunc(Number(info.rank ?? itemLevel) || 1), 1, 10)
            : rankFromLevel(tok.origin ? Number(info.originLevel ?? itemLevel) : itemLevel);
        return { kind: "branch2", S: sSpell(r), rank: r, why: "pc-level-scaled" };
      },
    };
  }

  if (MOB_TYPES.has(actorType) && info.converted) {
    const L = clampLevel(info.actorLevel);
    if (type === "lore" || type === "spellcastingEntry") return null;
    // An ability's text was converted in its source (its DCs and its plain damage); only what the
    // source cannot hold is left. Any other text's printed DCs lose the level they were printed
    // at: an item its own, a Strike's or an effect's the creature's.
    const inSource = type === "action";
    const dcLevel = inSource || type === "spell" ? 0 : physical ? Math.max(0, Math.trunc(Number(info.level) || 0)) : L;
    if (L <= 1) {
      return dcLevel ? { owner: "mob", dcLevel, decide: () => ({ kind: "keep", why: "mob-low-level" }) } : null;
    }
    return {
      owner: "mob",
      ...(dcLevel ? { dcLevel } : {}),
      decide: (formula) => {
        if (inSource && !/@/.test(String(formula).replace(/\[[^\]]*\]/g, ""))) return { kind: "keep", why: "mob-converted-in-source" };
        if (info.healingConsumable) return { kind: "keep", why: "healing-item" };
        return { kind: "mob", S: sMob(L), level: L, why: type === "spell" ? "mob-spell" : inSource ? "mob-tokened-ability" : physical ? "mob-item" : "mob-text" };
      },
    };
  }
  return null;
}

/**
 * A consumable's `system.damage.formula` (what `ConsumablePF2e#consume` rolls, as is) on the same
 * decision its description's inline rolls get, so the roll from the sheet and the roll from the
 * text agree. Damage only: a healing consumable is `healingItemFormula`'s. Returns
 * `{ formula, changed, decision }`; `changed` false leaves the printed formula.
 */
export function scaleConsumableDamage(policy, formula, resolve = () => null) {
  const src = String(formula ?? "");
  if (!policy || policy.owner !== "pc" || !src.trim()) return { formula: src, changed: false, decision: null };
  const decision = policy.decide(src, "damage");
  const res = applyDecision(src, decision, resolve);
  return { formula: res.changed ? res.formula : src, changed: !!res.changed && res.formula !== src, decision };
}

/** A cantrip heightens one step at ranks 3, 5, 7 and 9: the rank its numbers are read at. */
export const cantripRank = (rank) => 1 + Math.floor((clamp(Math.trunc(Number(rank) || 1), 1, 10) - 1) / 2);

/* ── Description rewriting ───────────────────────────────────────────────── */

const DAMAGE_TAG_RE = /\[(?:[^\]]*,)?\s*(acid|bludgeoning|cold|electricity|fire|force|mental|piercing|poison|slashing|sonic|spirit|vitality|void|bleed|untyped|precision|healing|persistent)\s*(?:,[^\]]*)?\]/i;

/**
 * Every `@Damage[...]` and `[[/r ...]]` in `html`, bracket-balanced (a formula nests flavors:
 * `((2d4)[splash])[poison]`, `[[/r 2d6[fire]]]`). Each: { start, end, kind, inner }.
 */
export function scanInlineRolls(html) {
  const out = [];
  const src = String(html ?? "");
  let i = 0;
  while (i < src.length) {
    const dmg = src.indexOf("@Damage[", i);
    const roll = src.indexOf("[[/", i);
    const next = [dmg, roll].filter((x) => x >= 0).sort((a, b) => a - b)[0];
    if (next === undefined) break;
    if (next === dmg) {
      let depth = 0;
      let j = dmg + 7;
      for (; j < src.length; j++) {
        if (src[j] === "[") depth += 1;
        else if (src[j] === "]" && --depth === 0) break;
      }
      if (j >= src.length) break;
      out.push({ start: dmg, end: j + 1, kind: "damage", inner: src.slice(dmg + 8, j) });
      i = j + 1;
    } else {
      const m = /^\[\[\/(r|br|gmr|pr|sr|publicroll|gmroll|blindroll|selfroll)\s+/i.exec(src.slice(roll));
      if (!m) {
        i = roll + 3;
        continue;
      }
      let depth = 0;
      let j = roll + m[0].length;
      for (; j < src.length; j++) {
        if (src[j] === "[") depth += 1;
        else if (src[j] === "]") {
          if (depth === 0) break;
          depth -= 1;
        }
      }
      if (j + 1 >= src.length || src[j + 1] !== "]") {
        i = roll + 3;
        continue;
      }
      out.push({ start: roll, end: j + 2, kind: "roll", cmd: m[1], inner: src.slice(roll + m[0].length, j) });
      i = j + 2;
    }
  }
  return out;
}

/** Split `formula|param|param` at its top-level bars. */
function splitParams(inner) {
  const parts = [];
  let depth = 0;
  let cur = "";
  for (const ch of inner) {
    if (ch === "[" || ch === "(" || ch === "{") depth += 1;
    else if (ch === "]" || ch === ")" || ch === "}") depth = Math.max(0, depth - 1);
    if (ch === "|" && depth === 0) {
      parts.push(cur);
      cur = "";
    } else cur += ch;
  }
  parts.push(cur);
  return parts;
}

function withScaledOption(params) {
  const out = [...params];
  const idx = out.findIndex((p) => /^\s*options\s*:/i.test(p));
  if (idx < 0) out.push(`options:${SCALED_OPTION}`);
  else if (!out[idx].includes(SCALED_OPTION)) out[idx] = `${out[idx].replace(/\s+$/, "")},${SCALED_OPTION}`;
  return out;
}

const kindOf = (formula) => (/\bhealing\b/i.test(formula) && !/\bdamage\b/i.test(formula) ? "healing" : "damage");

/** Apply one decision to one formula. */
function applyDecision(formula, decision, resolve) {
  if (!decision || decision.kind === "keep") return { formula, changed: false };
  if (decision.kind === "cantrip") {
    const r = cantripRank(decision.rank);
    const remap = (path) => (/^(item|spell)\.(rank|level)$/.test(path) ? r : resolve(path));
    if (!levelTokens(formula).any) return { formula, changed: false };
    const res = scaleFormula(formula, { S: 1, resolve: remap });
    return res.ok ? { formula: res.formula, changed: true, res } : { formula, changed: false, res, failed: true };
  }
  const res = scaleFormula(formula, { S: decision.S, resolve });
  return res.ok ? { formula: res.formula, changed: true, res } : { formula, changed: false, res, failed: true };
}

/**
 * Rewrite every inline damage/healing roll in `html` by `policy`, resolving `@paths` with `resolve`.
 * Returns `{ html, hits }`, one hit per roll: { kind, formula, out, decision, changed, failed, missing }.
 * An `@Damage` already marked `trueworld:scaled` is left exactly as it is, so a second pass over
 * rewritten text leaves those alone. A `[[/r]]` roll has no options to carry the mark, so this is
 * only ever run on the item's prepared or source text, never on its own output.
 */
export function rewriteInlineRolls(html, policy, resolve = () => null) {
  const hits = [];
  if (typeof html !== "string" || !html || !policy) return { html, hits };
  let out = "";
  let last = 0;
  for (const r of scanInlineRolls(html)) {
    out += html.slice(last, r.start);
    last = r.end;
    const whole = html.slice(r.start, r.end);
    if (r.kind === "damage") {
      const params = splitParams(r.inner);
      const formula = params[0];
      if (params.some((p) => p.includes(SCALED_OPTION))) {
        hits.push({ kind: "damage", formula, out: formula, decision: { kind: "keep", why: "already-scaled" }, changed: false });
        out += whole;
        continue;
      }
      const decision = policy.decide(formula, kindOf(formula));
      const res = applyDecision(formula, decision, resolve);
      hits.push({ kind: "damage", formula, out: res.formula, decision, changed: res.changed, failed: !!res.failed, missing: res.res?.missing ?? [] });
      out += res.changed ? `@Damage[${withScaledOption([res.formula, ...params.slice(1)]).join("|")}]` : whole;
      continue;
    }
    // `[[/r 2d6[fire] #flavor]]`: only a typed damage or healing roll is one of ours.
    const m = /^(.*?)(\s+#.*)?$/s.exec(r.inner.trim());
    const formula = (m?.[1] ?? r.inner).trim();
    if (!DAMAGE_TAG_RE.test(formula)) {
      out += whole;
      continue;
    }
    const decision = policy.decide(formula, kindOf(formula));
    const res = applyDecision(formula, decision, resolve);
    hits.push({ kind: "roll", formula, out: res.formula, decision, changed: res.changed, failed: !!res.failed, missing: res.res?.missing ?? [] });
    out += res.changed ? `[[/${r.cmd} ${res.formula}${m?.[2] ?? ""}]]` : whole;
  }
  out += html.slice(last);
  if (policy.dcLevel) {
    const stripped = stripInlineDCs(out, policy.dcLevel);
    if (stripped !== out) hits.push({ kind: "dc", changed: true, decision: { kind: "dc", why: policy.owner === "mob" ? "mob-text-dc" : "pc-item-dc", level: policy.dcLevel } });
    out = stripped;
  }
  return { html: out, hits };
}
