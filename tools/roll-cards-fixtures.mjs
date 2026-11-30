/**
 * tools/roll-cards-fixtures.mjs — the stream login's view of Chat Cards' captured PF2e world, under
 * plain Node: for `tests/pf2e-read-card.test.mjs`, `tools/stream-check.mjs` and the card gallery
 * (`tools/roll-cards-preview.mjs`).
 *
 * The capture (`tools/fixtures/chat-cards/pf2e-8.7.2-gm.json`) was played by one GM moving every
 * token. Here the three iconics are given back to players (Mint, Tee, Pim), so their rolls are a
 * player's rolls: the player's name on the card, PF2e's rules for what a player sees. The env is the
 * one `stream-cards/pf2e/env.js` builds live, read off the stored data: the stream login is the
 * audience (no truth), PF2e's "show results" on and "show DCs" off, as PF2e ships.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { areaLinks, summarize } from "../scripts/features/chat-cards/groups.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (rel) => JSON.parse(readFileSync(ROOT + rel, "utf8"));

export const GM_ID = "8UB9mKQki6GwgMyL";
export const PLAYERS = Object.freeze({ Valeros: { id: "pMint", name: "Mint" }, Ezren: { id: "pTee", name: "Tee" }, Kyra: { id: "pPim", name: "Pim" } });
export const STREAM_VIEWER = Object.freeze({ id: "stream", isGM: false, truth: false, metagame: Object.freeze({ results: true, dcs: false, breakdowns: false }) });

/** PF2e's own icons for the items the captured world used (its item images were Foundry core icons). */
const ITEM_ART = {
  "+1 Striking Longsword": "systems/pf2e/icons/equipment/weapons/longsword.webp",
  Fireball: "systems/pf2e/icons/spells/fireball.webp",
  Heal: "systems/pf2e/icons/spells/heal.webp",
  "Telekinetic Projectile": "systems/pf2e/icons/spells/telekinetic-projectile.webp"
};
const SPELLS = {
  Fireball: { rank: 3, actions: 2, traits: ["arcane", "concentrate", "fire", "manipulate"], basic: true, save: "reflex", dc: 24 },
  Heal: { rank: 3, actions: 2, traits: ["healing", "vitality"], basic: false, save: null, dc: null },
  "Telekinetic Projectile": { rank: 3, actions: 2, traits: ["cantrip", "concentrate", "manipulate"], basic: false, save: null, dc: null, attack: true }
};

const idOf = (uuid) => String(uuid ?? "").split(".").pop();
const parse = (r) => (typeof r === "string" ? JSON.parse(r) : r);
const portraitOf = (html) => /class="portrait[^"]*"[^>]*>\s*<img[^>]*src="([^"]+)"/.exec(String(html ?? ""))?.[1] ?? null;

/** A roll as `snapshot.js` summarises it. */
function summarizeRoll(raw) {
  const roll = parse(raw) ?? {};
  const dice = [];
  const walk = (terms) => {
    for (const t of terms ?? []) {
      if (t?.class === "Die" || (Number.isFinite(t?.faces) && Array.isArray(t?.results))) dice.push({ faces: t.faces ?? null, results: (t.results ?? []).filter((r) => r.active !== false).map((r) => r.result) });
      if (t?.term) walk([t.term]);
      if (t?.terms) walk(t.terms);
      if (t?.rolls) for (const r of t.rolls) walk(r.terms);
      if (t?.operands) walk(t.operands);
    }
  };
  walk(roll.terms);
  const d20 = dice.find((d) => d.faces === 20);
  return {
    total: roll.total ?? null,
    formula: roll.formula ?? null,
    dice,
    d20Results: d20 ? d20.results.map((result) => ({ result, active: true })) : null,
    degreeOfSuccess: roll.options?.degreeOfSuccess ?? null,
    instances: roll.class === "DamageRoll" ? (roll.terms?.[0]?.rolls ?? []).map((i) => ({ type: i.options?.flavor ?? null, total: i.total ?? null, persistent: false, kinds: ["damage"] })) : null
  };
}

function itemFor(m, messages) {
  const pf2e = m.raw.flags?.pf2e ?? {};
  if (!pf2e.origin?.type) return null;
  const title = pf2e.context?.title ?? "";
  let name = /class="card-header[^"]*"[\s\S]*?<h3[^>]*>\s*([^<]+)/.exec(m.raw.content ?? "")?.[1]?.trim()
    || (title.includes(":") ? title.split(":").slice(1).join(":").replace(/<[^>]*>/g, "").trim() : null)
    || /<strong>([^<]+)<\/strong>/.exec(m.raw.flavor ?? "")?.[1]?.replace(/^(Melee |Ranged )?Strike:\s*|^Damage Roll:\s*/, "").trim()
    || null;
  // a save names the spell it answers: find the cast from the same origin
  if (pf2e.context?.type === "saving-throw") {
    const cast = messages.find((x) => x.raw.flags?.pf2e?.origin?.uuid === pf2e.origin.uuid && x.raw.flags?.pf2e?.context?.type === "spell-cast");
    if (cast) return itemFor(cast, messages);
  }
  if (!name) return null;
  const base = Object.keys(SPELLS).find((s) => name.startsWith(s));
  const spell = base ? SPELLS[base] : null;
  return {
    name: base && pf2e.origin.type === "spell" ? base : name,
    img: ITEM_ART[base ?? name] ?? null,
    type: pf2e.origin.type,
    actions: spell?.actions ?? null,
    rank: pf2e.origin.castRank ?? spell?.rank ?? null,
    traits: spell?.traits ?? [],
    basic: !!spell?.basic,
    save: spell?.save ?? null,
    spell
  };
}

/**
 * Every captured message as the stream would read it: `{ id, label, message, snapshot, env }`.
 * `messages` is the capture, `links` Chat Cards' area links over it (casts → saves → damage).
 */
export function streamFixtures(file = "tools/fixtures/chat-cards/pf2e-8.7.2-gm.json") {
  const capture = read(file);
  const messages = capture.messages.map((m) => {
    const copy = structuredClone(m);
    const player = PLAYERS[copy.raw.speaker?.alias];
    if (player) copy.raw.author = player.id;
    return copy;
  });
  const links = areaLinks(messages.map((m) => summarize(m.raw)));
  const tokens = {};
  for (const m of messages) {
    const sp = m.raw.speaker ?? {};
    if (sp.token && !tokens[sp.token]) {
      const pc = !!PLAYERS[sp.alias];
      tokens[sp.token] = { name: sp.alias, img: portraitOf(m.html), kind: pc ? "friendly" : "hostile", owned: false, pc };
    }
  }
  const users = { [GM_ID]: { name: "Gamemaster", isGM: true } };
  for (const p of Object.values(PLAYERS)) users[p.id] = { name: p.name, isGM: false };

  return messages.map((m) => {
    const sp = m.raw.speaker ?? {};
    const tok = tokens[sp.token] ?? null;
    const player = PLAYERS[sp.alias] ?? null;
    const item = itemFor(m, messages);
    const rolls = (m.raw.rolls ?? []).map(summarizeRoll);
    const type = m.raw.flags?.pf2e?.context?.type ?? null;
    const snapshot = {
      raw: { ...m.raw, _id: m.id },
      derived: {
        authorName: player?.name ?? "Gamemaster",
        authorIsGM: !player,
        isReroll: false,
        rollCount: rolls.length,
        rolls,
        actor: sp.actor ? { name: sp.alias, type: player ? "character" : "npc", img: tok?.img ?? null, hasPlayerOwner: !!player, focusOverrides: [] } : null,
        token: tok ? { name: tok.name, textureSrc: tok.img, playersCanSeeName: true } : null,
        target: null,
        item: item ? {
          name: item.name, type: item.type, rank: item.rank, isCantrip: item.traits.includes("cantrip"),
          defense: item.spell?.save ? { save: { statistic: item.spell.save, basic: item.spell.basic } } : item.spell?.attack ? { passive: { statistic: "ac" } } : null,
          actionCost: null, spellDC: item.spell?.dc ?? null, spellAttack: item.spell?.attack ? 15 : null
        } : null,
        defaultArt: { src: "", focus: null },
        chatFilter: null,
        nameVisibilitySetting: false,
        metagameDcs: false,
        opposer: null
      }
    };
    const env = { viewer: STREAM_VIEWER, users, speaker: { name: sp.alias ?? "", img: tok?.img ?? null, kind: tok?.kind ?? "neutral", owned: false }, item };
    if (["spell-cast", "damage-roll", "attack-roll", "spell-attack-roll"].includes(type)) {
      const castId = type === "spell-cast" ? m.id : links.of[m.id];
      const linked = castId ? links.casts[castId] : null;
      const ids = [];
      const target = m.raw.flags?.pf2e?.context?.target?.token;
      if (target) ids.push(idOf(target));
      for (const s of linked?.saves ?? []) if (!ids.includes(idOf(s.token))) ids.push(idOf(s.token));
      env.targets = ids.map((id) => {
        const t = tokens[id] ?? { name: id, img: null, kind: "neutral" };
        const save = linked?.saves?.find((s) => idOf(s.token) === id);
        const msg = save ? messages.find((x) => x.id === save.message) : null;
        const total = msg ? parse(msg.raw.rolls[0]).total : null;
        return { key: id, name: t.name, img: t.img, kind: t.kind, owned: false, save: save ? { outcome: save.outcome, total } : undefined };
      });
      env.basic = !!item?.basic;
      env.saveDefense = !!item?.save;
    }
    return { id: m.id, type, alias: sp.alias ?? "", message: m, snapshot, env };
  });
}
