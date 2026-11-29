/**
 * Creature Scale — the average of a Strike's damage. Pure.
 *
 * Reads the formula PF2e's own `damage({ getFormula: true })` returns, or
 * the stored rolls as a fallback. PF2e 8.7 returns that formula as words
 * ("1d10 + 7 piercing", "1d4 bludgeoning + 1 fire", "1d6 persistent fire");
 * a raw DamageRoll formula (instances in `{…}`, comma separated, type tags
 * in `[…]`) is read as well. Every die counts
 * `count × (faces + 1) / 2`, flats are added, all damage types summed.
 * Persistent damage counts ×1.5 (it usually ticks more than once but does
 * not stack); splash counts ×1.
 */

export const PERSISTENT_WEIGHT = 1.5;

/** Split on commas that are not inside (), [] or {}. */
function splitTop(s) {
  const out = [];
  let depth = 0, cur = "";
  for (const ch of s) {
    if ("([{".includes(ch)) depth++;
    else if (")]}".includes(ch)) depth--;
    if (ch === "," && depth === 0) { out.push(cur); cur = ""; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

/** Evaluate + − × ÷ and parentheses over numbers. Null when anything else is left. */
function arithmetic(expr) {
  const s = expr.replace(/\s+/g, "");
  if (!s || /[^0-9.+\-*/()]/.test(s)) return null;
  let i = 0;
  const peek = () => s[i];
  const num = () => {
    if (peek() === "(") { i++; const v = sum(); if (s[i] !== ")") throw new Error("paren"); i++; return v; }
    if (peek() === "-") { i++; return -num(); }
    if (peek() === "+") { i++; return num(); }
    const m = /^\d+(\.\d+)?/.exec(s.slice(i));
    if (!m) throw new Error("num");
    i += m[0].length;
    return Number(m[0]);
  };
  const product = () => {
    let v = num();
    while (peek() === "*" || peek() === "/") { const op = s[i++]; const r = num(); v = op === "*" ? v * r : v / r; }
    return v;
  };
  const sum = () => {
    let v = product();
    while (peek() === "+" || peek() === "-") { const op = s[i++]; const r = product(); v = op === "+" ? v + r : v - r; }
    return v;
  };
  try {
    const v = sum();
    return i === s.length && Number.isFinite(v) ? v : null;
  } catch { return null; }
}

/** One instance's average, with its tags read off. */
function instanceAverage(raw) {
  const tags = [...raw.matchAll(/\[([^\]]*)\]/g)].map((m) => m[1].toLowerCase());
  const persistent = tags.some((t) => t.split(",").map((x) => x.trim()).includes("persistent"));
  const body = raw.replace(/\[[^\]]*\]/g, "").replace(/(\d+)d(\d+)/gi, (_, c, f) => `(${Number(c) * (Number(f) + 1) / 2})`)
    .replace(/\b(min|max|floor|ceil|round)\b/gi, "");
  const v = arithmetic(body);
  if (v == null) return null;
  return Math.max(0, v) * (persistent ? PERSISTENT_WEIGHT : 1);
}

/**
 * A formula written in words, split into instances: a new instance starts at
 * a sign that follows a damage type ("bludgeoning + 1 fire"), never at one
 * inside the arithmetic ("1d10 + 7 piercing"). Null when it is not that form.
 * @returns {{expr: string, words: string[]}[] | null}
 */
function wordInstances(s) {
  if (/[[\]{}]/.test(s) || !/[a-z]{2,}/i.test(s)) return null;
  const out = [];
  for (const piece of s.split(/(?<=[a-z])\s*\+\s*/i)) {
    const m = /^([0-9d+\-*/().\s]*?)\s*((?:[a-z][a-z-]*\s*)*)$/i.exec(piece.trim());
    if (!m || !m[1].trim()) return null;
    out.push({ expr: m[1].trim(), words: m[2].toLowerCase().split(/\s+/).filter(Boolean) });
  }
  return out.length ? out : null;
}

/**
 * The average of a DamageRoll formula, or null when it cannot be read.
 * "1d4 bludgeoning + 1 fire" → 3.5; "1d6 persistent fire" → 5.25.
 * "(2d12 + 12)[piercing]" → 25; "{(2d6+4)[slashing],(1d6)[persistent,fire]}" → 11 + 5.25.
 */
export function formulaAverage(formula) {
  let s = String(formula ?? "").trim();
  if (!s) return null;
  const words = wordInstances(s);
  if (words) {
    let total = 0;
    for (const w of words) {
      const v = instanceAverage(w.expr);
      if (v == null) return null;
      // Bleed is persistent by definition, and PF2e prints it without the word.
      total += v * (w.words.some((x) => x === "persistent" || x === "bleed") ? PERSISTENT_WEIGHT : 1);
    }
    return total;
  }
  if (s.startsWith("{") && s.endsWith("}")) s = s.slice(1, -1);
  const parts = splitTop(s).map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return null;
  let total = 0;
  for (const p of parts) {
    const v = instanceAverage(p);
    if (v == null) return null;
    total += v;
  }
  return total;
}

/**
 * The fallback: a melee item's stored `system.damageRolls`, summed, with the
 * Elite/Weak ±2 on the first roll only (as PF2e applies it).
 * @param {Record<string, {damage: string, category?: string|null}>} rolls
 */
export function storedAverage(rolls, adjustment = 0) {
  const list = Object.values(rolls ?? {}).filter((r) => r && typeof r.damage === "string" && r.damage.trim());
  if (!list.length) return null;
  let total = 0;
  list.forEach((r, idx) => {
    const v = formulaAverage(r.damage);
    if (v == null) return;
    const w = r.category === "persistent" ? PERSISTENT_WEIGHT : 1;
    total += Math.max(0, v + (idx === 0 ? 2 * adjustment : 0)) * w;
  });
  return total > 0 ? total : null;
}

/** The formula as the sheet prints it: type tags and grouping removed. */
export function formulaText(formula) {
  const words = wordInstances(String(formula ?? "").trim());
  if (words) return words.map((w) => w.expr.replace(/\s+/g, "").replace(/^\((.*)\)$/, "$1")).join(" + ");
  return String(formula ?? "").replace(/\[[^\]]*\]/g, "").replace(/[{}]/g, "").replace(/\(([^()]*)\)/g, "$1")
    .replace(/\s+/g, "").replace(/,/g, " + ").replace(/\+/g, "+").trim();
}
