import { INK_SIGNAL } from "../../core/theme.mjs";

export const stacks = ["add", "higher", "replace"];
export const selectors = ["ac", "attack-roll", "damage", "saving-throw", "perception", "skill-check"];
export const types = ["status", "circumstance", "item", "untyped"];
export const units = ["unlimited", "encounter", "rounds", "minutes", "hours", "days"];
export const blank = () => ({
  name: "", icon: "star", color: INK_SIGNAL.amber, note: "", count: null, cap: null,
  stacking: "add", duration: "unlimited", hidden: false, modifiers: [], rules: [],
});
export const L = (key, data) => data ? game.i18n.format("GLCS." + key, data) : game.i18n.localize("GLCS." + key);
export const fold = name => name.trim().normalize().toLowerCase();
const positive = n => Number.isSafeInteger(n) && n > 0;

export function durationOf(text) {
  if (text === "unlimited" || text === "encounter") {
    return { unit: text, value: text === "unlimited" ? -1 : 1, expiry: null, sustained: false };
  }
  const match = /^(\d+) (rounds?|minutes?|hours?|days?)$/.exec(text);
  if (!match || !positive(Number(match[1]))) return null;
  return { value: Number(match[1]), unit: match[2].replace(/s?$/, "s"), expiry: "turn-start", sustained: false };
}

export function ruleKeys() {
  const all = globalThis.game?.pf2e?.RuleElements?.all;
  return new Set(all instanceof Map ? all.keys() : Object.keys(all ?? {}));
}

export function validate(d, keys = ruleKeys()) {
  if (!d.name?.trim() || /[\r\n|]/.test(d.name)) return "badName";
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(d.icon) || !/^#[a-f0-9]{6}$/i.test(d.color)) return "badIcon";
  if (d.count != null && !positive(d.count)) return "badCount";
  if (d.cap != null && (!positive(d.cap) || d.count == null || d.cap < d.count)) return "badCap";
  if (!stacks.includes(d.stacking)) return "badStack";
  if (!durationOf(d.duration)) return "badDuration";
  for (const m of d.modifiers) {
    if (!selectors.includes(m.selector) || !types.includes(m.type) || !Number.isSafeInteger(m.amount)
      || !m.amount || (m.perCount && d.count == null)) return "badModifier";
  }
  if (!Array.isArray(d.rules)) return "badRule";
  for (const rule of d.rules) {
    if (!rule?.key || typeof rule.key !== "string" || (keys.size && !keys.has(rule.key))) return "badRule";
    if (rule.key === "FlatModifier" && (!rule.selector?.length || rule.value == null || rule.value === "")) return "badModifier";
    if (d.count == null && JSON.stringify(rule).includes("@item.badge.value")) return "badCount";
  }
  return null;
}

export function rulesOf(d) {
  const quick = d.modifiers.map(({ selector, type, amount, perCount }) => ({
    key: "FlatModifier", selector, type, value: perCount ? amount + " * @item.badge.value" : amount,
  }));
  return [...quick, ...structuredClone(d.rules)].map((rule, index) => {
    // PF2e deduplicates by slug before comparing modifier types. Labels,
    // particularly the shared hidden label, cannot identify a modifier.
    if (rule.key === "FlatModifier" && !rule.slug) rule.slug = "glcs-" + (d.id || "preview").toLowerCase() + "-" + index;
    if (d.hidden) rule.label = L("neutral");
    return rule;
  });
}

// Initial quantities belong to the application. Only a switch between
// counted and uncounted changes the definition's mechanics.
export function signature(d) {
  const { id, start, ...fields } = d;
  return JSON.stringify({ ...fields, count: d.count != null }, (_, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]])) : value);
}

export function combine(d, current, incoming) {
  if (d.count == null) return null;
  const value = incoming ?? d.count;
  const result = current == null || d.stacking === "replace" ? value
    : d.stacking === "higher" ? Math.max(current, value) : current + value;
  return Math.min(result, d.cap ?? Number.MAX_SAFE_INTEGER);
}

export function parseDefinition(block, rules) {
  const f = block.fields;
  return {
    ...blank(), name: block.name, icon: f.icon?.replace(/^fa-/, "") ?? "star",
    color: f.color ?? INK_SIGNAL.amber, note: block.description.join("\n").trim(),
    count: f.count == null ? null : Number(f.count), cap: f.cap == null ? null : Number(f.cap),
    stacking: f.stacking?.toLowerCase().replace("keep higher", "higher") ?? "add",
    duration: f.duration?.toLowerCase() ?? "unlimited", hidden: f.visibility?.toLowerCase() === "gm",
    start: f.start?.toLowerCase() === "yes", rules,
  };
}

function readReference(ref, defs) {
  const quoted = /^(".*")(?:\s+(\d+))?$/.exec(ref);
  if (quoted) {
    let name;
    try { name = JSON.parse(quoted[1]); } catch { return {}; }
    const d = defs.get(fold(name));
    return { d, count: quoted[2] ? Number(quoted[2]) : d?.count };
  }
  const match = /^(.+?)\s+(\d+)$/.exec(ref);
  const exact = defs.get(fold(ref));
  const counted = match && defs.get(fold(match[1]));
  if (exact && counted) return {};
  return exact ? { d: exact, count: exact.count } : { d: counted, count: Number(match?.[2]) };
}

export function resolveGrants(npc, errors, keys) {
  const defs = new Map();
  for (const d of npc.customStatuses ?? []) {
    const key = fold(d.name);
    const problem = defs.has(key) ? "duplicate" : validate(d, keys);
    if (problem) errors.push(d.name + " — " + L(problem));
    defs.set(key, d);
  }
  for (const entry of [...npc.attacks, ...npc.actions]) {
    if (!entry.statusLines) continue;
    entry.grants = [];
    for (const line of entry.statusLines) {
      const [ref, recipient = "targets", ...extra] = line.split("|").map(s => s.trim());
      const { d, count } = readReference(ref, defs);
      if (!d || extra.length || !["targets", "self"].includes(recipient)
          || (count != null && (!positive(count) || d.count == null))) {
        errors.push(L("badGrant", { line }));
      } else entry.grants.push({ name: d.name, count, recipient });
    }
    delete entry.statusLines;
  }
}

export function definitionLines(definitions) {
  return definitions.flatMap(d => [
    "### " + d.name, "Icon: " + d.icon, "Color: " + d.color,
    d.count != null && "Count: " + d.count, d.cap != null && "Cap: " + d.cap,
    d.count != null && "Stacking: " + d.stacking, d.start && "Start: yes",
    d.hidden && "Visibility: gm", "Duration: " + d.duration,
    d.note && "Description: " + d.note,
    d.rules.length && "RuleElements:", ...d.rules.map(r => "- " + JSON.stringify(r)),
  ].filter(Boolean));
}

export function grantLines(grants = [], definitions = []) {
  const defs = new Map(definitions.map(d => [fold(d.name), d]));
  return grants.map(g => {
    const d = defs.get(fold(g.name));
    const amount = g.count == null || g.count === d?.count ? "" : " " + g.count;
    const bare = readReference(g.name + amount, defs);
    const name = bare.d === d && bare.count === g.count ? g.name : JSON.stringify(g.name);
    return "Apply Status: " + name + amount + (g.recipient === "self" ? " | self" : "");
  });
}

// Keep the original stat block untouched for a later retry in a different
// update mode. An appended ability must point at the incoming definition.
export function appendSetup(npc, existing, warn) {
  const old = new Map(existing.map(d => [fold(d.name), d]));
  const reserved = new Set(npc.customStatuses.map(d => fold(d.name)));
  const result = structuredClone(npc);
  for (const d of result.customStatuses) {
    const name = d.name;
    let suffix = 1;
    while (old.has(fold(d.name)) && signature(old.get(fold(d.name))) !== signature(d)) {
      do { d.name = name + " (" + ++suffix + ")"; } while (reserved.has(fold(d.name)));
    }
    if (name === d.name) continue;
    reserved.add(fold(d.name));
    warn(name, d.name);
    for (const entry of [...result.actions, ...result.attacks]) {
      for (const grant of entry.grants ?? []) if (grant.name === name) grant.name = d.name;
    }
  }
  return result;
}
