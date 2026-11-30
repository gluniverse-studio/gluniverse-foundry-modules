/**
 * Chat Cards — reading a stored PF2e roll. Pure: no `game`, no Foundry classes.
 *
 * Rolls arrive as the JSON a ChatMessage stores (`message.toObject().rolls`, one string or object
 * per roll), so the check tool reads exactly what a live message carries. Nothing here recomputes a
 * number PF2e already decided: the total, the degree and each instance's total are read back.
 */

const asRoll = (r) => {
  if (!r) return null;
  if (typeof r === "string") {
    try { return JSON.parse(r); } catch { return null; }
  }
  return typeof r.toJSON === "function" ? r.toJSON() : r;
};

/** Every Die term under a term tree, in order, each with the nearest flavour above it. */
function walkDice(node, flavor, out, flags) {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const n of node) walkDice(n, flavor, out, flags);
    return out;
  }
  const own = node.options?.flavor;
  const here = typeof own === "string" && own ? own : flavor;
  if (typeof own === "string") {
    for (const tag of own.split(",")) {
      if (tag === "precision") flags.precision = true;
      if (tag === "splash") flags.splash = true;
    }
  }
  if (node.class === "Die" || (typeof node.faces === "number" && Array.isArray(node.results))) {
    const faces = node.faces;
    for (const r of node.results ?? []) {
      if (r.active === false || r.discarded) continue;
      out.push({ faces, result: r.result, flavor: here ?? null });
    }
    return out;
  }
  for (const key of ["term", "terms", "operands", "rolls"]) {
    if (node[key]) walkDice(node[key], here, out, flags);
  }
  return out;
}

/** The sum of the numeric terms at the top level of a check: its modifier, as PF2e printed it. */
function flatModifier(roll, natural) {
  const total = Number(roll.total);
  if (!Number.isFinite(total) || natural == null) return null;
  return total - natural;
}

/**
 * A d20 check as stored: its total, the natural on the kept d20 (null when the roll has no single
 * kept d20, e.g. a fortune roll keeping two, which has no one natural), the modifier and the degree
 * PF2e resolved (0–3, or null when no DC was known).
 */
export function readCheck(raw) {
  const roll = asRoll(raw);
  if (!roll) return null;
  const d20 = (roll.terms ?? []).find((t) => t?.faces === 20 && Array.isArray(t.results));
  const kept = d20 ? d20.results.filter((r) => r.active !== false && !r.discarded) : [];
  const rolled = d20 ? d20.results.map((r) => ({ result: r.result, kept: r.active !== false && !r.discarded })) : [];
  const natural = kept.length === 1 ? kept[0].result : null;
  // PF2e's own natural (CheckRoll#naturalResult), which its DegreeOfSuccess reads: the d20's face, or
  // for a check with no dice at all (a fixed-value check such as Assurance) its first number. Only the Degree's
  // working reads it (read.mjs degreeSteps); a deterministic check shows no die.
  const deterministic = !JSON.stringify(roll.terms ?? []).includes('"faces"');
  const face = deterministic ? Number((roll.terms ?? []).find((t) => t?.class === "NumericTerm")?.number ?? NaN) : natural;
  const total = Number.isFinite(Number(roll.total)) ? Number(roll.total) : null;
  const degree = Number.isInteger(roll.options?.degreeOfSuccess) ? roll.options.degreeOfSuccess : null;
  return {
    total,
    natural,
    face: Number.isFinite(face) ? face : null,
    rolled,
    modifier: flatModifier(roll, natural),
    formula: typeof roll.formula === "string" ? roll.formula : "",
    degree,
    breakdown: roll.options?.showBreakdown !== false
  };
}

/** Split PF2e's instance flavour ("fire", "persistent,fire", "precision,piercing") into its parts. */
export function flavorParts(flavor) {
  const tags = String(flavor ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const persistent = tags.includes("persistent");
  const typed = tags.find((t) => !["persistent", "precision", "splash", "healing", "damage"].includes(t)) ?? null;
  /* the kinds PF2e writes into the flavour: an UNTYPED instance carries both ("damage,healing",
     Treat Wounds' critical failure) and is damage; a typed one with both (three-action Heal's
     "damage,healing,vitality") keeps reading as healing, as it always has */
  const healing = tags.includes("healing") && (!!typed || !tags.includes("damage"));
  const type = typed ?? (healing ? "vitality" : "untyped");
  return { type, persistent, healing };
}

/**
 * A stored DamageRoll: its total and one entry per damage instance (type, total, persistent,
 * splash or precision present, the dice faces that rolled for it). A healing roll is a DamageRoll
 * whose every instance carries the `healing` flavour (PF2e writes `[healing,vitality]`); `healing`
 * says so.
 */
export function readDamage(raw) {
  const roll = asRoll(raw);
  if (!roll) return null;
  const total = Number.isFinite(Number(roll.total)) ? Number(roll.total) : null;
  const pool = (roll.terms ?? []).find((t) => t?.class === "InstancePool") ?? null;
  const instances = [];
  for (const inst of pool?.rolls ?? []) {
    const flags = { precision: false, splash: false };
    const { type, persistent, healing } = flavorParts(inst.options?.flavor);
    const dice = walkDice(inst.terms ?? [], null, [], flags);
    const kinds = Array.isArray(inst.options?.kinds) ? inst.options.kinds : null;
    instances.push({
      type,
      persistent,
      precision: flags.precision,
      splash: flags.splash,
      total: Number.isFinite(Number(inst.total)) ? Number(inst.total) : null,
      formula: typeof inst.formula === "string" ? inst.formula : "",
      dice: dice.map((d) => ({ faces: d.faces, result: d.result })),
      healing,
      kinds
    });
  }
  const kinds = new Set(instances.flatMap((i) => i.kinds ?? []));
  const healing = instances.length > 0 && (instances.every((i) => i.healing)
    || (kinds.size > 0 && kinds.has("healing") && !kinds.has("damage")));
  return {
    total,
    instances,
    healing,
    degree: Number.isInteger(roll.options?.degreeOfSuccess) ? roll.options.degreeOfSuccess : null,
    critRule: roll.options?.critRule ?? null,
    breakdown: roll.options?.showBreakdown !== false
  };
}

const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/**
 * PF2e's result line in a check's flavor (`<div class="result degree-of-success">Result: <span
 * class="unadjusted">Success</span> <span class="criticalSuccess adjusted" data-tooltip="Confident
 * Evasion">…`), read for its degree adjustment. Returns null when the flavor has no result line;
 * otherwise `{ adjusted, label }`: whether PF2e adjusted the Degree, and its own name for what did
 * (a rule element's label, an item's name, or an i18n key: incapacitation is
 * `PF2E.TraitIncapacitation`). PF2e stores the label nowhere else, and a reroll rewrites this line
 * while it keeps the first roll's `unadjustedOutcome`, so this line says whether there was an
 * adjustment. The DC line carries an `adjusted` span of its own (its circumstances) and an action's
 * header a `degree-of-success` subtitle, so only a div that is both `result` and `degree-of-success`
 * is read.
 */
export function resultAdjustment(flavor) {
  const html = String(flavor ?? "");
  for (const m of html.matchAll(/<div\b([^>]*)>/g)) {
    const cls = (/\bclass="([^"]*)"/.exec(m[1])?.[1] ?? "").split(/\s+/);
    if (!cls.includes("result") || !cls.includes("degree-of-success")) continue;
    const end = html.indexOf("</div>", m.index);
    const line = html.slice(m.index, end < 0 ? undefined : end);
    for (const [, attrs] of line.matchAll(/<span\b([^>]*)>/g)) {
      if (!(/\bclass="([^"]*)"/.exec(attrs)?.[1] ?? "").split(/\s+/).includes("adjusted")) continue;
      const tip = /\bdata-tooltip="([^"]*)"/.exec(attrs)?.[1];
      return { adjusted: true, label: tip ? unescape(tip).trim() || null : null };
    }
    return { adjusted: false, label: null };
  }
  return null;
}

/** The roll's class as stored ("CheckRoll", "DamageRoll", "Roll" …). */
export const rollClass = (raw) => asRoll(raw)?.class ?? null;
