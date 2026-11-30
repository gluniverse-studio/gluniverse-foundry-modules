/**
 * Chat Cards — merging two damage rolls into one damage instance, and splitting them back.
 * Pure: no `game`, no DOM, no Foundry classes; stored message JSON in, message data out.
 *
 * Rules like Double Slice, Flurry of Blows and Twin Takedown combine two Strikes' damage "for the
 * purpose of resistances and weaknesses": one instance per damage type, so a resistance applies
 * once. A merged message is ONE ghost DamageRoll whose InstancePool sums each type's instances
 * (their terms joined under one Grouping, so every die face stays readable), with persistent
 * damage kept apart and only its larger formula kept, as PF2e Toolbelt does; that is the shape
 * PF2e's own Apply reads. The sources are stored whole on the merged message (`cc.merged`), so
 * Split recreates them exactly. A message PF2e Toolbelt merged (`pf2e-toolbelt.mergeDamage`) is
 * read the same way, so the table sees one merged card whichever module made it.
 *
 * The host does the writing (delete the two, then create the merged message; or the reverse),
 * behind `mergeOffer()`'s test, which it runs again at the press.
 */

import { SUITE_ID } from "../../core/const.mjs";
import { FLAGS, ownFlag } from "./constants.mjs";
import { flavorParts } from "./rolls.mjs";

export const TOOLBELT_ID = "pf2e-toolbelt";

const asRoll = (r) => {
  if (!r) return null;
  if (typeof r === "string") { try { return JSON.parse(r); } catch { return null; } }
  return typeof r.toJSON === "function" ? r.toJSON() : r;
};
const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
const unique = (list) => [...new Set(list)];

/**
 * The expected value of a damage formula: each die at its mean, then the arithmetic
 * ("2d8 + 4" → 13, "2 * (2d8 + 4)" → 26). Anything it cannot read counts as 0.
 */
export function expectedValue(formula) {
  const text = String(formula ?? "").replace(/\[[^\]]*\]/g, "").replace(/(\d*)d(\d+)/gi, (_, n, f) => String((Number(n || 1) * (Number(f) + 1)) / 2));
  if (!/^[\d\s.+\-*/()]*$/.test(text)) return 0;
  const tokens = text.match(/\d+(?:\.\d+)?|[+\-*/()]/g) ?? [];
  let i = 0;
  const atom = () => {
    const t = tokens[i++];
    if (t === "(") { const v = sum(); i++; return v; }
    if (t === "-") return -atom();
    return Number(t) || 0;
  };
  const product = () => { let v = atom(); while (tokens[i] === "*" || tokens[i] === "/") { const op = tokens[i++]; const r = atom(); v = op === "*" ? v * r : (r ? v / r : 0); } return v; };
  const sum = () => { let v = product(); while (tokens[i] === "+" || tokens[i] === "-") { const op = tokens[i++]; const r = product(); v = op === "+" ? v + r : v - r; } return v; };
  const v = tokens.length ? sum() : 0;
  return Number.isFinite(v) ? v : 0;
}

/** An instance's formula without its trailing flavour: "(2d8 + 4)[slashing]" → "(2d8 + 4)". */
const bareFormula = (f) => String(f ?? "").replace(/\[[^\]]*\]\s*$/, "").trim();

/** Terms joined left to right under one Grouping, as Foundry stores `(a + b + c)`. */
function joinTerms(terms) {
  if (terms.length < 2) return terms[0] ?? null;
  const [head, ...rest] = terms;
  return {
    class: "Grouping", options: {}, evaluated: true,
    term: { class: "ArithmeticExpression", options: {}, evaluated: true, operator: "+", operands: [head, rest.length > 1 ? joinTerms(rest) : rest[0]] }
  };
}

const poolOf = (roll) => (roll?.terms ?? []).find((t) => t?.class === "InstancePool") ?? null;

/** PF2e's degree on a damage roll (3 is a critical hit), or null. */
const degreeOf = (roll) => (Number.isInteger(roll?.options?.degreeOfSuccess) ? roll.options.degreeOfSuccess : null);

/** A roll's IWR bypass (adamantine, "ignore resistance") as a comparable key; "" when it bypasses nothing. */
function bypassKey(roll) {
  const b = roll?.options?.bypass;
  if (!b || typeof b !== "object") return "";
  const lists = [b.immunity?.ignore, b.immunity?.downgrade, b.immunity?.redirect, b.resistance?.ignore, b.resistance?.redirect];
  return lists.every((l) => !Array.isArray(l) || !l.length) ? "" : JSON.stringify(lists.map((l) => l ?? []));
}

/** Whether any of a roll's instances carries precision damage. */
const hasPrecision = (roll) => /"flavor":"[^"]*\bprecision\b/.test(JSON.stringify(poolOf(roll)?.rolls ?? []));

/**
 * Why two damage rolls cannot be one instance, or null when they can. PF2e applies a roll's
 * bypass and its critical-hit immunity to the whole roll, so a merge keeps them only when they
 * mean the same for both: the same bypass, and no critical beside a hit when either carries
 * precision (PF2e halves the precision of a roll it treats as critical, which would undercount
 * the hit's on a creature immune to both).
 */
export function mergeConflict(older, newer) {
  const a = asRoll(older);
  const b = asRoll(newer);
  if (!poolOf(a) || !poolOf(b)) return "shape";
  if (bypassKey(a) !== bypassKey(b)) return "bypass";
  const crit = [degreeOf(a), degreeOf(b)].map((d) => d === 3);
  if (crit[0] !== crit[1] && (hasPrecision(a) || hasPrecision(b))) return "precision";
  return null;
}

/**
 * Two stored DamageRolls (older first) as one: one instance per type (persistent apart, and only
 * the larger persistent formula kept), the totals summed. Returns roll JSON, or null when either is
 * not a damage roll.
 */
export function mergeRolls(older, newer) {
  const a = asRoll(older);
  const b = asRoll(newer);
  const pools = [poolOf(a), poolOf(b)];
  if (!pools[0] || !pools[1] || mergeConflict(a, b)) return null;
  const groups = [];
  for (const pool of pools) {
    for (const inst of pool.rolls ?? []) {
      const tags = String(inst.options?.flavor ?? "").split(",").map((s) => s.trim()).filter(Boolean);
      // PF2e counts bleed as persistent too (DamageInstance#persistent)
      const { type, persistent: tagged } = flavorParts(inst.options?.flavor);
      const persistent = tagged || type === "bleed";
      const total = Number(inst.total);
      const term = (inst.terms ?? []).length === 1 ? inst.terms[0] : joinTerms(clone(inst.terms ?? []));
      const part = { formula: bareFormula(inst.formula), term: clone(term), total: Number.isFinite(total) ? total : 0 };
      const at = groups.find((g) => g.type === type && g.persistent === persistent);
      if (at) {
        at.parts.push(part);
        for (const t of tags) if (!at.tags.includes(t)) at.tags.push(t);
      } else groups.push({ type, persistent, tags: [...tags], parts: [part] });
    }
  }
  const rolls = groups.map((g) => {
    // persistent damage is not summed: the larger formula is the one that keeps burning
    const parts = g.persistent ? [g.parts.reduce((best, p) => (expectedValue(p.formula) > expectedValue(best.formula) ? p : best))] : g.parts;
    const flavor = g.tags.length ? g.tags.join(",") : g.type;
    const joined = parts.map((p) => p.formula).join(" + ");
    const formula = `${parts.length === 1 && /^\(.*\)$/.test(joined) ? joined : `(${joined})`}[${flavor}]`;
    const total = parts.reduce((s, p) => s + p.total, 0);
    return { class: "DamageInstance", options: { flavor }, dice: [], formula, total, terms: [joinTerms(parts.map((p) => p.term))], evaluated: true };
  });
  // a persistent instance's stored total is 0 (PF2e totals it only when it is evaluated as persistent)
  const total = rolls.reduce((s, r) => s + r.total, 0);
  const degrees = [degreeOf(a), degreeOf(b)].filter((d) => d != null);
  const degree = degrees.length ? Math.max(...degrees) : null;
  return {
    class: "DamageRoll",
    options: {
      critRule: b.options?.critRule ?? a.options?.critRule ?? null,
      // PF2e reads critical-hit immunity off the roll's degree, and each term's own `crit` says how
      // much of it was doubled, so a hit merged with a critical loses only the critical's doubling
      ...(degree == null ? {} : { degreeOfSuccess: degree }),
      ...(bypassKey(a) ? { bypass: clone(a.options.bypass) } : {}),
      ignoredResistances: [...(a.options?.ignoredResistances ?? []), ...(b.options?.ignoredResistances ?? [])],
      showBreakdown: a.options?.showBreakdown !== false && b.options?.showBreakdown !== false
    },
    ghost: true,
    dice: [],
    formula: `{${rolls.map((r) => r.formula).join(", ")}}`,
    total,
    evaluated: true,
    terms: [{
      class: "InstancePool", options: {}, evaluated: true, modifiers: [],
      terms: rolls.map((r) => r.formula), rolls,
      results: rolls.map((r) => ({ result: r.total, active: true }))
    }]
  };
}

/* ── what a merged message was made of ──────────────────────────────────── */

const rollTotal = (raw) => { const t = Number(asRoll(raw)?.total); return Number.isFinite(t) ? t : null; };

/**
 * The sources a merged message carries, as `[{ name, outcome, total, origin, source }]` (`source`
 * is the message data Split recreates), from ours or from PF2e Toolbelt's flag; null on a message
 * that is not a merge.
 */
export function sourcesOf(message) {
  const own = ownFlag(message, SUITE_ID, FLAGS.merged);
  if (Array.isArray(own?.sources) && own.sources.length) return own.sources;
  const tb = message?.flags?.[TOOLBELT_ID]?.mergeDamage;
  if (tb?.merged && Array.isArray(tb.data) && tb.data.length) {
    return tb.data.map((d) => ({
      name: String(d?.name ?? ""),
      outcome: d?.outcome ?? null,
      total: rollTotal(d?.source?.rolls?.[0]),
      origin: d?.source?.flags?.pf2e?.origin?.uuid ?? null,
      source: d?.source ?? null
    }));
  }
  return null;
}

/** The message data a source is kept as: everything but its id and its time. */
function keepable(message) {
  const data = clone(typeof message?.toObject === "function" ? message.toObject() : message) ?? {};
  delete data._id;
  delete data.timestamp;
  return data;
}

/** One message's own entries in a merge: its sources when it is itself a merge, else itself. */
function entriesOf(message, name) {
  const inner = sourcesOf(message);
  if (inner) return inner;
  const ctx = message?.flags?.pf2e?.context ?? {};
  return [{ name: String(name ?? ""), outcome: ctx.outcome ?? null, total: rollTotal(message?.rolls?.[0]), origin: message?.flags?.pf2e?.origin?.uuid ?? null, source: keepable(message) }];
}

const OPTION_KEPT = /^(item|self):/;

/** The balanced element that opens at `at` in `html` (`<tag ...>` to its own `</tag>`), or "". */
function elementAt(html, at, tag) {
  const open = new RegExp(`<${tag}\\b|</${tag}\\s*>`, "gi");
  open.lastIndex = at;
  let depth = 0;
  for (let m = open.exec(html); m; m = open.exec(html)) {
    depth += m[0][1] === "/" ? -1 : 1;
    if (!depth) return html.slice(at, m.index + m[0].length);
  }
  return "";
}

/**
 * PF2e's roll notes in a stored flavour, each `<li>` as PF2e wrote it. PF2e keeps a damage roll's
 * notes ONLY there (`RollNotePF2e.notesToHTML` into the flavour's `<ul class="notes">`; the message
 * stores no other copy), and one of them is what calls for a save (Stunning Blows' `@Check`): a
 * merge that rewrites the flavour from the headings alone loses the save with nothing reported.
 */
export function rollNotesOf(flavor) {
  const html = String(flavor ?? "");
  const out = [];
  const lists = /<ul\b[^>]*\sclass="(?:[^"]*\s)?notes(?:\s[^"]*)?"[^>]*>/gi;
  for (let m = lists.exec(html); m; m = lists.exec(html)) {
    const ul = elementAt(html, m.index, "ul");
    if (!ul) continue;
    const inner = ul.slice(m[0].length, ul.length - "</ul>".length);
    const items = /<li\b/gi;
    for (let i = items.exec(inner); i; i = items.exec(inner)) {
      const li = elementAt(inner, i.index, "li");
      if (!li) break;
      out.push(li);
      items.lastIndex = i.index + li.length;
    }
    lists.lastIndex = m.index + ul.length;
  }
  return out;
}

/** The sources' notes, once each: both Strikes of a Flurry carry the one Stunning Blows note, and
 *  a merged roll is one damage, so it calls for one save. As PF2e writes the list. */
function mergedNotes(sources) {
  const notes = unique(sources.flatMap((s) => rollNotesOf(s.source?.flavor)));
  return notes.length ? `<ul class="notes">\n${notes.join("\n")}\n</ul>` : "";
}

/**
 * The merged message's data, from two stored damage messages (older first). `names` are what the
 * card calls each source (its item); `label` is the merged flavour's heading. Returns null when
 * the two cannot be merged.
 */
export function mergedMessageData(older, newer, { names = [], label = "Damage Roll", outcomeLabel = (k) => k } = {}) {
  const roll = mergeRolls(older?.rolls?.[0], newer?.rolls?.[0]);
  if (!roll) return null;
  const sources = [...entriesOf(older, names[0]), ...entriesOf(newer, names[1])];
  const ctxA = older?.flags?.pf2e?.context ?? {};
  const ctxB = newer?.flags?.pf2e?.context ?? {};
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  // the stored flavour PF2e and the stream read: one line per source, its Degree in PF2e's words
  const flavor = sources.map((s) => `<h4 class="action"><strong>${esc(label)}: ${esc(s.name)}</strong>`
    + (s.outcome ? ` <span class="subtitle degree-of-success">(<span class="${esc(s.outcome)}">${esc(outcomeLabel(s.outcome))}</span>)</span>` : "")
    + "</h4>").join("") + mergedNotes(sources);
  const own = {};
  const targets = ownFlag(newer, SUITE_ID, FLAGS.targets) ?? ownFlag(older, SUITE_ID, FLAGS.targets);
  const turn = ownFlag(newer, SUITE_ID, FLAGS.turn) ?? ownFlag(older, SUITE_ID, FLAGS.turn);
  if (targets) own[FLAGS.targets] = clone(targets);
  if (turn) own[FLAGS.turn] = clone(turn);
  own[FLAGS.merged] = { sources };
  return {
    speaker: clone(newer?.speaker ?? older?.speaker ?? {}),
    style: newer?.style ?? older?.style,
    whisper: clone(newer?.whisper ?? []),
    blind: !!newer?.blind,
    flavor,
    content: "",
    sound: null,
    rolls: [roll, ...[older, newer].flatMap((m) => (m?.rolls ?? []).slice(1).map(asRoll))],
    flags: {
      pf2e: {
        context: {
          type: "damage-roll",
          sourceType: ctxB.sourceType ?? ctxA.sourceType ?? "attack",
          actor: ctxB.actor ?? ctxA.actor ?? null,
          token: ctxB.token ?? ctxA.token ?? null,
          target: clone(ctxB.target ?? ctxA.target ?? null),
          domains: unique([...(ctxA.domains ?? []), ...(ctxB.domains ?? [])]),
          options: unique([...(ctxA.options ?? []), ...(ctxB.options ?? [])].filter((o) => OPTION_KEPT.test(o)))
        }
      },
      // the dice were thrown when the two were rolled: Dice So Nice does not throw them again
      "dice-so-nice": { skip: true },
      // nested, as an update path stores a dotted key: ownFlag reads it either way
      [SUITE_ID]: { cc: Object.fromEntries(Object.entries(own).map(([k, v]) => [k.slice(3), v])) }
    }
  };
}

/** The messages Split recreates, in their order: each source's data, silent, its dice not thrown again. */
export function splitData(message) {
  const sources = sourcesOf(message);
  if (!sources) return null;
  return sources.map((s) => s.source).filter((s) => s && typeof s === "object").map((s) => {
    const data = clone(s);
    delete data._id;
    delete data.timestamp;
    data.sound = null;
    data.flags = { ...(data.flags ?? {}), "dice-so-nice": { ...(data.flags?.["dice-so-nice"] ?? {}), skip: true } };
    return data;
  });
}

/* ── when a merge is offered ─────────────────────────────────────────────── */

/** The targets a damage message was rolled against, as a sorted list of token uuids. */
export function targetKeys(message) {
  const own = ownFlag(message, SUITE_ID, FLAGS.targets);
  const list = Array.isArray(own) && own.length ? own.map((x) => x?.token).filter(Boolean)
    : [message?.flags?.pf2e?.context?.target?.token].filter(Boolean);
  return [...new Set(list)].sort();
}

/** Who a message was for: blind or not, and its whisper list. */
const audienceKey = (m) => `${m?.blind ? 1 : 0}|${[...(Array.isArray(m?.whisper) ? m.whisper : [])].sort().join(",")}`;

/** Whether a stored message is a damage roll that may be merged at all (not healing, not a save's area). */
export function mergeable(message) {
  const ctx = message?.flags?.pf2e?.context ?? {};
  const raw = asRoll(message?.rolls?.[0]);
  if (raw?.class !== "DamageRoll" || !poolOf(raw)) return false;
  if (ctx.type && ctx.type !== "damage-roll") return false;
  if (ctx.sourceType === "save") return false;
  const healing = (poolOf(raw).rolls ?? []).every((i) => flavorParts(i.options?.flavor).healing);
  return !healing;
}

/**
 * The earlier damage message this one would merge with, or null. `log` is the viewer's visible
 * messages in order (stored data), `groups` their Turn Groups (groups.mjs), `applied(id)` whether
 * damage from a message has been applied. Both cards must be the same speaker's, in one Turn
 * Group, against the same targets and for the same audience, nothing applied from either yet,
 * and no `mergeConflict` between their rolls.
 */
export function mergeOffer(log, id, groups, applied = () => false) {
  const at = log.findIndex((m) => (m?._id ?? m?.id) === id);
  if (at < 1) return null;
  const me = log[at];
  const myGroup = groups?.[id]?.group;
  if (!myGroup || !mergeable(me) || applied(id)) return null;
  const mine = JSON.stringify(targetKeys(me));
  for (let i = at - 1; i >= 0; i--) {
    const m = log[i];
    const mid = m?._id ?? m?.id;
    if (groups?.[mid]?.group !== myGroup) return null;
    const type = m?.flags?.pf2e?.context?.type;
    const isDamage = type === "damage-roll" || asRoll(m?.rolls?.[0])?.class === "DamageRoll";
    if (!isDamage) continue;
    if (!mergeable(m) || applied(mid)) return null;
    if (JSON.stringify(targetKeys(m)) !== mine) return null;
    // one message has one audience: a merge never widens a whisper or a blind roll
    if (audienceKey(m) !== audienceKey(me)) return null;
    if (mergeConflict(m?.rolls?.[0], me?.rolls?.[0])) return null;
    return mid;
  }
  return null;
}
