/** Exploit Vulnerability without pf2e-thaum-vuln. PF2e rolls the statistic
 * and resolves damage. The only persisted document is the owner's effect. */
import { SUITE_ID } from "../../../core/const.mjs";
import { EV_FLAG, EV_MARK, EV_SLUGS } from "./exploit.mjs";

// PF2e's standard DCs by level, starting at −1. Rarity never adjusts EV.
const DCS = [13, 14, 15, 16, 18, 19, 20, 22, 23, 24, 26, 27, 28, 30, 31, 32, 34, 35, 36, 38, 39, 40, 42, 44, 46, 48, 50];
export function exploitDC(level, pwol) {
  if (!Number.isInteger(level)) return null;
  const dc = DCS[level + 1];
  return dc == null ? null : dc - (pwol ? Math.max(0, level) : 0);
}

export function esotericCheck(actor) {
  for (const slug of ["esoteric-lore", "esoteric", "lore-esoteric"]) {
    const stat = actor.getStatistic?.(slug) ?? actor.skills?.[slug];
    if (stat?.check?.roll) return stat.check;
  }
  return null;
}

const antithesis = (actor) => 2 + Math.floor(actor.level / 2);
const attributes = (actor) => actor.attributes ?? actor.system?.attributes ?? {};
const label = (w) => w.label || [w.typeLabel ?? w.type, w.value].filter(Boolean).join(" ");

/** Keep hidden defences out of the choice model altogether. A tie reveals
 * one weakness on success, every tied option on critical success. */
export function readingFor(actor, target, degree) {
  const personal = antithesis(actor);
  if (degree < 2) return { degree, personal, mortal: [] };
  const { weaknesses = [], resistances = [], immunities = [] } = attributes(target);
  const highest = Math.max(0, ...weaknesses.map((w) => w.value));
  const best = weaknesses.filter((w) => highest > 0 && w.value === highest);
  const mortal = (degree === 3 ? best : best.slice(0, 1)).map((w) => ({
    type: w.type, name: w.typeLabel || w.type, value: w.value,
  }));
  return { degree, personal, mortal, ...(degree === 3 ? {
    weaknesses: weaknesses.map(label), resistances: resistances.map(label), immunities: immunities.map(label),
  } : {}) };
}

/** PF2e supplies the actor signature both to the roll and to the contextual
 * clone at Apply. Unlinked copies share a base actor id but have distinct
 * signatures. Match by source or base actor only for same-kind benefits. */
function affected(actor, target, weak, peers) {
  const sympathetic = actor.itemTypes.feat.some((f) => f.slug === "sympathetic-vulnerabilities");
  const sameKind = !!weak || (sympathetic && !target.traits?.has("humanoid"));
  const seen = new Set([actor.signature, target.signature]);
  const groups = new Map();
  const add = (sig, value) => {
    if (!groups.has(value)) groups.set(value, []);
    groups.get(value).push(`self:signature:${sig}`);
  };
  add(target.signature, weak?.value ?? antithesis(actor));
  for (const other of peers) {
    if (!other?.signature || seen.has(other.signature)) continue;
    seen.add(other.signature);
    const same = sameKind && ((target.sourceId && other.sourceId === target.sourceId) || (target.id && other.id === target.id));
    if (!same && !(weak && sympathetic)) continue;
    const match = weak && attributes(other).weaknesses?.find((w) =>
      w.type === weak.type && (w.type !== "custom" || w.typeLabel === weak.name));
    if (match) add(other.signature, match.value);
    else if (!weak && same) add(other.signature, antithesis(actor));
  }
  return groups;
}

/** PF2e extracts EphemeralEffect on the origin at damage-received and
 * prepares the referenced effect on the recipient's contextual clone.
 * The Weakness only activates there. Match the Strike's base damage instance
 * so runes cannot trigger it again, and let PF2e choose the highest applicable
 * weakness before resistance. No target writes, damage edits or HP arithmetic. */
export function exploitEffect({ actor, token, item, degree, weak, peers, damageTypes, t }) {
  const botch = degree === 0;
  const mode = botch ? "botch" : weak ? "mortal-weakness" : "personal-antithesis";
  const name = t(botch ? "GLRAIL.kit.thaum.offGuard" : weak ? "GLRAIL.kit.thaum.mode.mortal" : "GLRAIL.kit.thaum.mode.antithesis");
  const state = { mode };
  const rules = [];
  if (botch) {
    rules.push({ key: "GrantItem", uuid: "Compendium.pf2e.conditionitems.Item.AJh5ex99aV6VTggg", inMemoryOnly: true });
  } else {
    state.value = weak?.value ?? antithesis(actor);
    if (weak) state.type = weak.name;
    const owner = `self:signature:${actor.signature}`;
    const groups = affected(actor, token.actor, weak, peers);
    const recipients = [...groups.values()].flat().map((s) => s.replace("self:", "target:"));
    rules.push(
      { key: "TokenMark", slug: EV_MARK, uuid: token.document.uuid },
      { key: "AdjustStrike", property: "weapon-traits", mode: "add", value: "magical",
        definition: ["item:type:weapon"], predicate: [owner, `target:mark:${EV_MARK}`] },
      { key: "EphemeralEffect", selectors: ["damage-received"], uuid: "{item|uuid}", adjustName: false,
        predicate: [owner, "action:strike", "item:type:weapon", { or: recipients }] },
    );
    const base = damageTypes.map((type) => ({ and: [`damage:type:${type}`, `item:damage:type:${type}`] }));
    for (const [value, signatures] of groups) {
      rules.push({ key: "Weakness", type: "custom", label: weak ? `${name} (${weak.name})` : name, value,
        predicate: [`origin:signature:${actor.signature}`, { or: signatures }],
        definition: [{ not: "damage:category:persistent" }, { or: base }] });
    }
  }
  return {
    type: "effect", name, img: item.img || "icons/svg/target.svg",
    system: { slug: botch ? "exploit-off-guard" : EV_SLUGS[mode], rules, tokenIcon: { show: true },
      duration: botch ? { value: 1, unit: "rounds", expiry: "turn-start", sustained: false }
        : { value: -1, unit: "unlimited", expiry: null, sustained: false } },
    flags: { [SUITE_ID]: { [EV_FLAG]: state } },
  };
}
