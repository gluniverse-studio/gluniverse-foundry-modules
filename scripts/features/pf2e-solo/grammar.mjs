/**
 * Solo Monsters — the import grammar.
 *
 * The solo parts of the stat block Markdown `statsblock-import` reads
 * (docs/STATBLOCK_GRAMMAR.md, "Solo monsters"). Pure, so the importer, the
 * profile window, the check tool and the preview share one parser and one
 * emitter, and the grammar cannot drift between them.
 *
 *   ## Break Gauge          Pips: 6, then one ### block per weak point:
 *                           On: (repeatable), While:, Icon:, Hint:
 *   ## States               one ### block per state: Public:, Ends:, Hint:
 *   ## Actions / Attacks    an ability block may add Recharge: and Sets:
 *   ## Legendary Actions    Pool:, Blocked:, XP:, Option: (repeatable)
 *   ## Phases              a phase block may add At:, Speed:, Reach:,
 *                           Recharge:, Gauge:, HP:, Enable:, Disable:,
 *                           Reversible:
 *   ## Recall Knowledge     a line ending "(Reveals Cold.)" is the line that
 *                           reveals that weak point
 *
 * Everything else in the document is the importer's, and is skipped here.
 */

import { MOVES, STATE_ENDS } from "./constants.mjs";
import { normalizeDie, normalizeProfile, slug } from "./profile.mjs";

export const SECTIONS = Object.freeze({
  gauge: ["break-gauge", "break-bar", "break", "weak-points"],
  states: ["states", "solo-states"],
  legendary: ["legendary-actions", "legendary"],
  phases: ["phases", "phase", "boss-phases"],
  abilities: ["actions", "abilities", "reactions", "free-actions", "passives", "attacks", "strikes", "melee-attacks", "ranged-attacks"],
  recall: ["recall-knowledge", "recallknowledge", "knowledge", "lore"],
});

/** The sections only this feature reads: the importer stays quiet about them. */
export const SOLO_ONLY_SECTIONS = Object.freeze([...SECTIONS.gauge, ...SECTIONS.states, ...SECTIONS.legendary]);

/** Phase fields this grammar adds to the importer's phase blocks. */
export const PHASE_FIELDS = Object.freeze(["at", "speed", "reach", "recharge", "gauge", "hp", "enable", "disable", "reversible"]);

const KV_RE = /^[-*]?\s*([A-Za-z][A-Za-z0-9 /_-]*):\s*(.*)$/;
const kv = (line) => {
  const m = String(line).match(KV_RE);
  return m ? { key: slug(m[1]), value: m[2].trim() } : null;
};
const list = (value) => String(value ?? "").split(/,|;/).map((p) => p.trim()).filter(Boolean);
const yes = (value) => /^(yes|true|on|public|y)$/i.test(String(value ?? "").trim());
const MULTILINE = new Set(["description", "effect", "text", "ruleelements", "rules", "rule-elements", "rulehelpers", "rule-helpers"]);

/** Strip a code fence around the whole document, as the importer does. */
function unfence(text) {
  const lines = String(text ?? "").replace(/\r\n?/g, "\n").split("\n");
  let a = 0, b = lines.length;
  while (a < b && !lines[a].trim()) a++;
  while (b > a && !lines[b - 1].trim()) b--;
  if (a >= b || !/^```/.test(lines[a].trim())) return lines;
  if (b - 1 > a && /^```\s*$/.test(lines[b - 1].trim())) b--;
  return lines.slice(a + 1, b);
}

/**
 * Split the document into sections and blocks. Every field keeps every value
 * it was given (`On:` repeats), and the text under a multi-line key is
 * skipped, so a description line that happens to read "Note: …" is not taken
 * for a field. A field line ends a multi-line block, as in the importer.
 */
export function readBlocks(markdown) {
  const out = [];
  let section = "core";
  let block = null;
  let head = { section, name: "", fields: {}, top: true };
  out.push(head);
  let inMulti = false;
  const push = (target, key, value) => { (target.fields[key] ??= []).push(value); };
  for (const raw of unfence(markdown)) {
    const line = raw.trimEnd();
    if (/^#\s+/.test(line)) { block = null; inMulti = false; continue; }
    const h2 = line.match(/^##\s+(.+)$/);
    if (h2 && !/^###/.test(line)) {
      section = slug(h2[1]);
      head = { section, name: "", fields: {}, top: true, lines: [] };
      out.push(head);
      block = null;
      inMulti = false;
      continue;
    }
    const h3 = line.match(/^###\s+(.+)$/);
    if (h3) {
      block = { section, name: h3[1].trim(), fields: {}, top: false };
      out.push(block);
      inMulti = false;
      continue;
    }
    if (!line.trim()) continue;
    if (SECTIONS.recall.includes(section) && !block) { head.lines.push(line); continue; }
    const field = kv(line);
    if (inMulti && (!field || /^[-*]\s/.test(line.trim()))) continue;
    if (!field) continue;
    if (MULTILINE.has(field.key)) { inMulti = true; continue; }
    inMulti = false;
    push(block ?? head, field.key, field.value);
  }
  return out;
}

const first = (fields, ...keys) => {
  for (const k of keys) if (fields[k]?.length) return fields[k][fields[k].length - 1];
  return "";
};
const all = (fields, ...keys) => keys.flatMap((k) => fields[k] ?? []);

/** `damage cold`, `action demoralize`, `strike ranged`, `condition frightened`, `manual`. */
export function parseTrigger(text, warnings = [], where = "") {
  const words = String(text ?? "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  const kind = slug(words[0]);
  const value = words.slice(1).join(" ");
  if (kind === "manual" || kind === "gm") return { kind: "manual", value: "" };
  if (["damage", "action", "condition", "check", "save"].includes(kind) && value) return { kind, value: slug(value) };
  if (kind === "strike") return { kind, value: slug(value) || "any" };
  warnings.push(`${where}: "On: ${text}" is not a trigger (damage <type>, action <slug>, condition <slug>, strike [melee|ranged], check <skill>, save <save>, manual).`);
  return null;
}

/**
 * One `On:` line as its triggers. A comma list keeps the kind it started
 * with: `damage cold, fire` is damage cold and damage fire, and
 * `damage cold, action demoralize` is one of each.
 */
export function triggerList(text) {
  let kind = "";
  return list(text).map((part) => {
    const head = slug(part.split(/\s+/)[0]);
    if (["damage", "action", "condition", "strike", "check", "save", "manual", "gm"].includes(head)) { kind = head; return part; }
    return kind ? `${kind} ${part}` : part;
  });
}

/** `start of its turn` → turn-start, and so on. */
export function parseEnds(text) {
  const t = String(text ?? "").toLowerCase();
  if (!t.trim()) return "manual";
  if (STATE_ENDS.includes(slug(t))) return slug(t);
  if (/end of (the )?round/.test(t)) return "round-end";
  if (/start/.test(t)) return "turn-start";
  if (/end/.test(t)) return "turn-end";
  return "manual";
}

/** `Strike Root-Hand -5`, `Stride`, `Stolen Voice`, `Action Stolen Voice`. */
export function parseOption(text, warnings = []) {
  const t = String(text ?? "").trim();
  if (!t) return null;
  const strike = t.match(/^strike\s+(.+?)(?:\s+([+-−–]\s*\d+))?$/i);
  if (strike) {
    const penalty = strike[2] ? Number(strike[2].replace(/[−–]/, "-").replace(/\s+/g, "")) : -5;
    return { kind: "strike", ref: strike[1].trim(), label: strike[1].trim(), penalty: Math.min(0, penalty) };
  }
  const action = t.match(/^(?:action|ability|use)\s+(.+)$/i);
  if (action) return { kind: "item", ref: action[1].trim(), label: action[1].trim() };
  if (MOVES.includes(slug(t))) return { kind: "move", ref: slug(t), label: t };
  return { kind: "item", ref: t, label: t };
}

/** `HP 107`, `107 HP`, `50%`, `manual`. */
export function parseAt(text, warnings = [], where = "") {
  const t = String(text ?? "").trim();
  if (!t || /^(manual|gm|press)/i.test(t)) return { kind: "manual", value: 0 };
  const pct = t.match(/(\d+)\s*%/);
  if (pct) return { kind: "percent", value: Number(pct[1]) };
  const hp = t.match(/(\d+)/);
  if (hp && /hp|hit points?/i.test(t)) return { kind: "hp", value: Number(hp[1]) };
  if (hp && /^\d+$/.test(t)) return { kind: "hp", value: Number(hp[1]) };
  warnings.push(`${where}: "At: ${t}" is not a phase trigger (HP 107, 50%, manual).`);
  return { kind: "manual", value: 0 };
}

const feet = (text) => {
  const m = String(text ?? "").match(/(\d+)/);
  return m ? Number(m[1]) : null;
};

/** `40 feet`, `land 40 feet, climb 30 feet`. */
function parseSpeeds(text) {
  return list(text).map((part) => {
    const value = feet(part);
    const type = slug(part.replace(/\d+.*$/, "")) || "land";
    return value === null ? null : { type: type === "speed" ? "land" : type, value };
  }).filter(Boolean);
}

/** `Root-Hand 15` (feet optional). The name is everything before the number. */
function parseNamedNumber(text) {
  const m = String(text ?? "").trim().match(/^(.+?)\s+(\d+)\s*(?:feet|ft\.?)?$/i);
  return m ? { name: m[1].trim(), value: Number(m[2]) } : null;
}

/** `Bloom Burst 1d2`. */
function parseNamedDie(text) {
  const m = String(text ?? "").trim().match(/^(.+?)\s+(\d+d\d+)$/i);
  return m ? { name: m[1].trim(), die: normalizeDie(m[2]) } : null;
}

/** `8, refill`, `8`. */
function parseGauge(text) {
  const n = feet(text);
  return n ? { pips: n, refill: /refill|full/i.test(String(text)) } : null;
}

/**
 * One label for a rung, whichever form it was written in: the importer reads
 * `DC 30 (Nature)` and `Nature DC 30` alike and exports the first, so the
 * label is canonicalised or a round trip changes it.
 */
export function rungLabel(text) {
  const t = String(text ?? "").trim();
  const a = t.match(/^DC\s*(\d+)\s*\(([^)]+)\)$/i);
  if (a) return `${a[2].trim()} DC ${a[1]}`;
  const b = t.match(/^(.+?)\s+DC\s*(\d+)$/i);
  if (b) return `${b[1].trim()} DC ${b[2]}`;
  return t;
}

/** `(Reveals Cold.)` at the end of a Recall Knowledge line → ["Cold"], and the line without it. */
export function revealsOf(line) {
  const m = String(line ?? "").match(/\(\s*reveals?\s+([^)]+?)\.?\s*\)\s*$/i);
  if (!m) return { names: [], text: String(line ?? "").trim() };
  const names = m[1].split(/\s*(?:,|\band\b)\s*/i).map((s) => s.trim()).filter(Boolean);
  return { names, text: String(line).slice(0, m.index).trim() };
}

/**
 * Parse the solo parts of a stat block. Returns the normalized profile and
 * any warnings (plain English: the parse-check tool and the profile window
 * print them as they are).
 */
export function parseSolo(markdown) {
  const warnings = [];
  const raw = { gauge: null, weakPoints: [], states: [], abilities: [], legendary: null, phases: [], xpFactor: 1 };
  const reveals = new Map();
  for (const b of readBlocks(markdown)) {
    const s = b.section;
    const f = b.fields;
    if (SECTIONS.gauge.includes(s)) {
      if (b.top) {
        const pips = feet(first(f, "pips", "size", "gauge"));
        if (pips) raw.gauge = { pips };
        continue;
      }
      const triggers = all(f, "on", "trigger", "triggers").flatMap(triggerList)
        .map((t) => parseTrigger(t, warnings, `Weak point "${b.name}"`)).filter(Boolean);
      raw.weakPoints.push({
        name: b.name, icon: first(f, "icon"), hint: first(f, "hint"),
        triggers, while: all(f, "while", "requires").flatMap(list),
      });
      continue;
    }
    if (SECTIONS.states.includes(s) && !b.top) {
      raw.states.push({ name: b.name, public: yes(first(f, "public", "shown")), ends: parseEnds(first(f, "ends", "lasts", "until")), hint: first(f, "hint") });
      continue;
    }
    if (SECTIONS.legendary.includes(s)) {
      if (!b.top) continue;
      // XP first: a solo with no legendary actions still prices as one (`Pool: 0`).
      const xp = feet(first(f, "xp", "xp-factor", "price"));
      if (xp) raw.xpFactor = xp;
      const pool = feet(first(f, "pool", "actions", "count"));
      if (!pool) continue;
      const blockedText = first(f, "blocked", "blocked-by");
      const options = all(f, "option", "options").flatMap((o) => (/^strike\b/i.test(o) ? [o] : list(o))).map((o) => parseOption(o, warnings)).filter(Boolean);
      raw.legendary = { pool, options, ...(blockedText ? { blocked: list(blockedText) } : {}) };
      continue;
    }
    if (SECTIONS.phases.includes(s) && !b.top) {
      const hasSolo = PHASE_FIELDS.some((k) => f[k]?.length);
      if (!hasSolo) continue;
      const reach = all(f, "reach").map(parseNamedNumber).filter(Boolean).map((r) => ({ strike: r.name, value: r.value }));
      const recharge = all(f, "recharge").map(parseNamedDie).filter(Boolean).map((r) => ({ ability: r.name, die: r.die }));
      raw.phases.push({
        name: b.name,
        at: parseAt(first(f, "at"), warnings, `Phase "${b.name}"`),
        reversible: yes(first(f, "reversible")),
        changes: {
          speed: all(f, "speed").flatMap(parseSpeeds),
          reach, recharge,
          gauge: parseGauge(first(f, "gauge")),
          hp: f.hp?.length ? feet(first(f, "hp")) : null,
          enable: all(f, "enable").flatMap(list),
          disable: all(f, "disable").flatMap(list),
        },
      });
      continue;
    }
    if (SECTIONS.abilities.includes(s) && !b.top) {
      const recharge = first(f, "recharge");
      const sets = all(f, "sets").flatMap(list);
      if (recharge && !normalizeDie(recharge)) warnings.push(`Ability "${b.name}": "Recharge: ${recharge}" is not a die (1d4).`);
      if (recharge || sets.length) raw.abilities.push({ name: b.name, recharge, sets });
      continue;
    }
    if (SECTIONS.recall.includes(s) && b.top) {
      for (const line of b.lines ?? []) {
        const { names } = revealsOf(line);
        // The rung's label ("Nature DC 30") is what the GM looks for at the table.
        const bare = String(line).replace(/^[-*]\s*/, "").replace(/\(\s*reveals?[^)]*\)\s*$/i, "").trim();
        const colon = bare.indexOf(":");
        const label = rungLabel((colon > 0 ? bare.slice(0, colon) : bare).trim());
        for (const n of names) if (!reveals.has(slug(n))) reveals.set(slug(n), label);
      }
    }
  }
  // State names a weak point or an ability points at must exist.
  const stateIds = new Set(raw.states.map((st) => slug(st.name)));
  for (const w of raw.weakPoints) {
    for (const st of w.while) if (!stateIds.has(slug(st))) warnings.push(`Weak point "${w.name}": "While: ${st}" names no state under ## States.`);
    w.reveal = reveals.get(slug(w.name)) ?? "";
  }
  for (const a of raw.abilities) for (const st of a.sets) if (!stateIds.has(slug(st))) warnings.push(`Ability "${a.name}": "Sets: ${st}" names no state under ## States.`);
  if (raw.weakPoints.length) for (const n of reveals.keys()) if (!raw.weakPoints.some((w) => slug(w.name) === n)) warnings.push(`Recall Knowledge reveals "${n}", which is not a weak point.`);
  if (raw.weakPoints.length && !raw.gauge) warnings.push("Weak points without a gauge: add \"Pips: N\" under ## Break Gauge.");
  return { profile: normalizeProfile(raw), warnings };
}

/* ── Emitting ─────────────────────────────────────────────────────────── */

const triggerText = (t) => (t.kind === "manual" ? "manual" : `${t.kind} ${t.value}`);
const endsText = { "turn-start": "start of its turn", "turn-end": "end of its turn", "round-end": "end of the round", manual: "manual" };
const atText = (at) => (at.kind === "hp" ? `HP ${at.value}` : at.kind === "percent" ? `${at.value}%` : "manual");
const nameOfState = (profile, id) => profile.states.find((s) => s.id === id)?.name ?? id;
const optionText = (o) => (o.kind === "strike" ? `Strike ${o.ref} ${o.penalty}` : o.kind === "move" ? o.label || o.ref : o.ref);

/** The solo-only sections (gauge, states, legendary), as the importer's emitter appends them. */
export function soloSections(profile) {
  const p = normalizeProfile(profile);
  const lines = [];
  if (p.gauge || p.weakPoints.length) {
    lines.push("", "## Break Gauge");
    if (p.gauge) lines.push(`Pips: ${p.gauge.pips}`);
    for (const w of p.weakPoints) {
      lines.push("", `### ${w.name}`);
      for (const t of w.triggers) lines.push(`On: ${triggerText(t)}`);
      if (w.while.length) lines.push(`While: ${w.while.map((id) => nameOfState(p, id)).join(", ")}`);
      lines.push(`Icon: ${w.icon}`);
      if (w.hint) lines.push(`Hint: ${w.hint}`);
    }
  }
  if (p.states.length) {
    lines.push("", "## States");
    for (const st of p.states) {
      lines.push("", `### ${st.name}`, `Public: ${st.public ? "yes" : "no"}`, `Ends: ${endsText[st.ends]}`);
      if (st.hint) lines.push(`Hint: ${st.hint}`);
    }
  }
  if (p.legendary) {
    lines.push("", "## Legendary Actions", `Pool: ${p.legendary.pool}`, `Blocked: ${p.legendary.blocked.join(", ") || "none"}`);
    if (p.xpFactor > 1) lines.push(`XP: ×${p.xpFactor}`);
    for (const o of p.legendary.options) lines.push(`Option: ${optionText(o)}`);
  } else if (p.xpFactor > 1) {
    lines.push("", "## Legendary Actions", "Pool: 0", `XP: ×${p.xpFactor}`);
  }
  return lines;
}

/** The solo lines one ability block carries (Recharge:, Sets:). */
export function abilityLines(profile, name) {
  const p = normalizeProfile(profile);
  const a = p.abilities.find((x) => x.id === slug(name));
  if (!a) return [];
  const out = [];
  if (a.recharge) out.push(`Recharge: ${a.recharge}`);
  if (a.sets.length) out.push(`Sets: ${a.sets.map((id) => nameOfState(p, id)).join(", ")}`);
  return out;
}

/** The solo lines one phase block carries. */
export function phaseLines(profile, name) {
  const p = normalizeProfile(profile);
  const ph = p.phases.find((x) => x.id === slug(name));
  if (!ph) return [];
  const c = ph.changes;
  const out = [`At: ${atText(ph.at)}`];
  for (const sp of c.speed) out.push(`Speed: ${sp.type === "land" ? "" : `${sp.type} `}${sp.value} feet`);
  for (const r of c.reach) out.push(`Reach: ${r.strike} ${r.value}`);
  for (const r of c.recharge) out.push(`Recharge: ${r.ability} ${r.die}`);
  if (c.gauge) out.push(`Gauge: ${c.gauge.pips}${c.gauge.refill ? ", refill" : ""}`);
  if (c.hp !== null) out.push(`HP: ${c.hp}`);
  if (c.enable.length) out.push(`Enable: ${c.enable.join(", ")}`);
  if (c.disable.length) out.push(`Disable: ${c.disable.join(", ")}`);
  if (ph.reversible) out.push("Reversible: yes");
  return out;
}

/**
 * The whole profile as a stand-alone document in the same grammar: what the
 * profile window edits. Ability and phase blocks carry only their solo lines;
 * the importer ignores a block's fields it does not know, and so does this
 * parser, so the two documents read the same way.
 */
export function soloMarkdown(profile) {
  const p = normalizeProfile(profile);
  const lines = [...soloSections(p)];
  if (p.abilities.length) {
    lines.push("", "## Actions");
    for (const a of p.abilities) lines.push("", `### ${a.name}`, ...abilityLines(p, a.name));
  }
  if (p.phases.length) {
    lines.push("", "## Phases");
    for (const ph of p.phases) lines.push("", `### ${ph.name}`, ...phaseLines(p, ph.name));
  }
  const reveals = p.weakPoints.filter((w) => w.reveal);
  if (reveals.length) {
    lines.push("", "## Recall Knowledge");
    for (const w of reveals) lines.push(`${w.reveal} (Reveals ${w.name}.)`);
  }
  return lines.join("\n").replace(/^\n+/, "") + "\n";
}

