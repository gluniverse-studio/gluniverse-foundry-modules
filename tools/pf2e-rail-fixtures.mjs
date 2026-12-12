/**
 * tools/pf2e-rail-fixtures.mjs — synthetic rail models for the PF2e HUD.
 *
 * Every state the preview page draws, in exactly the shape the view takes
 * (scripts/features/pf2e-rail/view.mjs). SYNTHETIC: the characters are
 * PF2e's iconics with invented sheets, the rules text is paraphrased, and
 * nothing here was read off a real actor. The art is the PF2e system's own,
 * copied by the preview script from a local install when one exists; with
 * none, `art()` returns null and the rail draws its empty fields.
 *
 * Pure. Each state is `build(art)` → a model; `sk` on a player model is the
 * skill finder's input (skills, the target as the party knows it, pins),
 * which the host turns into `deck.skills` and the finder through
 * scripts/features/pf2e-rail/skill-actions.mjs, exactly as Foundry will.
 */
import { CALL_LIFE, outModel, partyChecks } from "../scripts/features/pf2e-rail/calls.mjs";
import { KITPANEL } from "../scripts/features/pf2e-rail/kits/view.mjs";
import { medicOf } from "../scripts/features/pf2e-rail/medic.mjs";

/* Each seat's player (read.mjs playerOf): online in their own colour, or
   away (Merisiel's player has not joined yet). */
const PLAYERS = {
  kyra: { id: "u-ploy", name: "Ploy", on: true, color: "#d9534f" },
  ezren: { id: "u-tan", name: "Tan", on: true, color: "#5b8def" },
  merisiel: { id: "u-mint", name: "Mint", on: false, color: "#3fb27f" },
  valeros: { id: "u-bank", name: "Bank", on: true, color: "#e0a83a" },
};
const party = (art, skip) => [
  { id: "kyra", name: "Kyra", img: art("iconics/Kyra.webp"), hp: [61, 61], ac: 22, hero: [1, 3] },
  { id: "ezren", name: "Ezren", img: art("iconics/Ezren.webp"), hp: [29, 52], temp: 6, ac: 20, hero: [2, 3] },
  { id: "merisiel", name: "Merisiel", img: art("iconics/Merisiel.webp"), hp: [11, 58], ac: 24, hero: [0, 3], note: "Frightened 2" },
  { id: "valeros", name: "Valeros", cutout: art("iconics/ValerosFull.webp"), frame: { x: 0, y: 6, scale: 1.2 }, hp: [68, 76], temp: 5, ac: 23, hero: [2, 3] },
].filter((s) => s.id !== skip).map((s) => ({ ...s, player: PLAYERS[s.id] }));
/* Everyone the seats do not stand for (read.mjs othersOf): on a player's
   screen the GM and the stream login, and two players with no character
   who are away. */
export const USERS_FIX = { on: [{ id: "u-gm", name: "Feem", on: true, color: "#9b7bd4", gm: true }, { id: "u-stream", name: "Stream", on: true, color: "#8a8f98" }], away: ["Guest", "Spare seat"] };

/* ── skills ─────────────────────────────────────────────────────────
   A character's skills as the finder takes them: the sixteen, plus
   Perception and the saves (Seek rolls Perception, Grab an Edge Reflex). */
const SKILL_NAMES = {
  acrobatics: "Acrobatics", arcana: "Arcana", athletics: "Athletics", crafting: "Crafting", deception: "Deception", diplomacy: "Diplomacy",
  intimidation: "Intimidation", medicine: "Medicine", nature: "Nature", occultism: "Occultism", performance: "Performance", religion: "Religion",
  society: "Society", stealth: "Stealth", survival: "Survival", thievery: "Thievery",
};
const skillSet = (ranks, { perception, saves, unarmed }) => {
  const out = {};
  for (const [slug, name] of Object.entries(SKILL_NAMES)) {
    const [rank, mod] = ranks[slug] ?? [0, 1];
    out[slug] = { slug, name, rank, mod, kind: "skill" };
  }
  out.perception = { slug: "perception", name: "Perception", rank: 2, mod: perception };
  for (const [k, v] of Object.entries(saves)) out[k] = { slug: k, name: k[0].toUpperCase() + k.slice(1), rank: 2, mod: v };
  if (unarmed != null) out.unarmed = { slug: "unarmed", name: "Unarmed", rank: 2, mod: unarmed };
  return out;
};

/* The Ogre Warrior as the party knows it: Reflex learned exactly from a
   save, Will narrowed to a range, Fortitude never tested. */
const OGRE = (art) => ({
  name: "Ogre Warrior", img: art("iconics/Ulka.webp"), known: "AC 17 · Ref 16 · Will 13–15",
  defences: { fortitude: null, reflex: 16, will: { lo: 13, hi: 15 }, perception: 17, stealth: null, deception: null },
  recallSkill: "society", recallDC: 18,
});

const ITEMS = (art) => [
  { id: "elixir", name: "Minor Elixir of Life", img: art("equipment/alchemical-items/alchemical-elixirs/elixir-of-life.webp"), cost: 1, qty: 2 },
  { id: "potion", name: "Healing Potion", img: art("equipment/consumables/potions/healing-potion.webp"), cost: 1, qty: 1 },
  { id: "fire", name: "Alchemist's Fire", img: art("equipment/alchemical-items/alchemical-bombs/alchemists-fire.webp"), cost: 1, qty: 3 },
  { id: "smoke", name: "Smokestick", img: art("equipment/alchemical-items/alchemical-tools/smokestick.webp"), cost: 1, qty: 1 },
  { id: "holy", name: "Holy Water", img: art("equipment/consumables/other-consumables/holy-water.webp"), cost: 1, qty: 2 },
  { id: "antidote", name: "Antidote", img: art("equipment/alchemical-items/alchemical-elixirs/antidote.webp"), cost: 1, qty: 1 },
  { id: "scroll", name: "Scroll of Heal", img: art("equipment/consumables/other-consumables/spell-scroll.webp"), cost: 2, qty: 1 },
];

const tabs = (o) => [
  ...(o.spells ? [{ key: "spells", count: o.spells.cards.filter((c) => !c.socket && !c.spent).length }] : []),
  { key: "actions", count: o.actions?.list?.length ?? 0 },
  { key: "skills" },
  { key: "items", count: o.items?.list?.length ?? 0 },
];
const deck = (tab, o) => ({ tab, ...o, tabs: tabs(o) });

const EXPLORE = [{ id: "search", name: "Search", on: true }, { id: "avoid-notice", name: "Avoid Notice" }, { id: "detect-magic", name: "Detect Magic" }, { id: "scout", name: "Scout" }];

/* ── the martial: Valeros, a fighter with a shield, on his turn after one
   Strike — two actions left and the next attack at −5 ── */
function martial(art, o = {}) {
  return {
    role: "player", mode: "encounter",
    turnbar: { mode: "encounter", mine: true, round: 2, economy: { max: 3, spent: 1, reaction: true }, map: 1 },
    plinth: {
      kind: "character", name: "Valeros", sub: "Fighter 5", speed: "25 ft", cutout: art("iconics/ValerosFull.webp"),
      frameable: true, hero: [2, 3], hp: [68, 76], turn: true,
      conds: [{ slug: "off-guard", name: "Off-Guard", icon: art("conditions/off-guard.webp"), tone: "danger" }],
    },
    vitals: {
      ac: 23, hp: { value: 68, max: 76, temp: 5 }, classDC: 21, perception: 12,
      saves: { fortitude: 13, reflex: 11, will: 9 },
      shield: { name: "Steel Shield", hp: 14, max: 20, hardness: 5, bt: 10, ac: 2, raised: false },
    },
    strikes: { list: [
      { id: "longsword", name: "Longsword", img: art("equipment/weapons/longsword.webp"), variants: ["+14", "+9", "+4"], damage: "1d8+4 slashing", critical: "2d8+8 slashing" },
      { id: "shortbow", name: "Shortbow", img: art("equipment/weapons/shortbow.webp"), variants: ["+12", "+7", "+2"], damage: "1d6 piercing", critical: "2d6 piercing", ready: false },
      { id: "fist", name: "Fist", img: art("unarmed-attacks/fist.webp"), variants: ["+12", "+8", "+4"], damage: "1d4+4 bludgeoning", critical: "2d4+8 bludgeoning" },
    ] },
    deck: deck("skills", {
      actions: { toggles: [], list: [
        { id: "sudden-charge", name: "Sudden Charge", cost: 2 },
        { id: "exacting-strike", name: "Exacting Strike", cost: 1 },
        { id: "aoo", name: "Reactive Strike", cost: "r" },
        { id: "shield-block", name: "Shield Block", cost: "r" },
        { id: "intimidating-strike", name: "Intimidating Strike", cost: 2 },
        { id: "power-attack", name: "Power Attack", cost: 2 },
        { id: "knockdown", name: "Knockdown", cost: 2 },
      ] },
      skills: { query: "" },
      items: { list: ITEMS(art) },
    }),
    sk: {
      skills: skillSet({ acrobatics: [1, 10], athletics: [2, 15], intimidation: [2, 13], crafting: [1, 8], diplomacy: [1, 7], medicine: [1, 6], society: [1, 6], survival: [1, 8], stealth: [1, 10] },
        { perception: 12, saves: { fortitude: 13, reflex: 11, will: 9 }, unarmed: 12 }),
      lores: [{ slug: "warfare-lore", name: "Warfare Lore", rank: 1, mod: 8 }],
      target: OGRE(art), pins: ["demoralize"],
    },
    util: {},
    stack: party(art, "valeros"),
    users: USERS_FIX,
    ...o,
  };
}

/* ── the prepared caster: Ezren, wizard 7, waiting for Kyra to finish ── */
const SP = (id, name, rank, cost, extra = {}) => ({ id, name, rank, cost, img: null, ...extra });
function prepared(art, o = {}) {
  const img = (n) => art(`spells/${n}.webp`);
  return {
    role: "player", mode: "encounter",
    turnbar: { mode: "encounter", mine: false, current: "Kyra", round: 2, economy: { max: 3, spent: 0, reaction: true }, map: 0 },
    plinth: { kind: "character", name: "Ezren", sub: "Wizard 7", speed: "25 ft", cutout: art("iconics/EzrenFull.webp"), frameable: true, hero: [1, 3], hp: [29, 52] },
    vitals: { ac: 21, hp: { value: 29, max: 52, temp: 6 }, classDC: 25, perception: 13, saves: { fortitude: 11, reflex: 13, will: 16 } },
    strikes: { list: [
      { id: "staff", name: "Staff", img: art("equipment/weapons/staff.webp"), variants: ["+9", "+4", "−1"], damage: "1d4 bludgeoning", critical: "2d4 bludgeoning" },
    ] },
    deck: deck("spells", {
      spells: {
        rank: 3, dc: 25, atk: 15, focus: [1, 1],
        ranks: [
          { key: "c", cards: 5 }, { key: 1, cards: 3, slots: [2, 3] }, { key: 2, cards: 3, slots: [3, 3] },
          { key: 3, cards: 4, slots: [2, 4] }, { key: 4, cards: 3, slots: [3, 3] }, { key: "f", cards: 1 },
        ],
        cards: [
          SP("electric-arc", "Electric Arc", "c", 2, { img: img("electric-arc") }), SP("tkp", "Telekinetic Projectile", "c", 2, { img: img("telekinetic-projectile") }),
          SP("shield", "Shield", "c", 1, { img: img("shield") }),
          SP("fireball-a", "Fireball", 3, 2, { img: img("fireball"), slot: 0 }), SP("fireball-b", "Fireball", 3, 2, { img: img("fireball"), slot: 1, spent: true }),
          SP("haste", "Haste", 3, 2, { img: img("haste"), slot: 2, spent: true }), SP("slow", "Slow", 3, 2, { img: img("slow"), slot: 3 }),
          SP("mm", "Force Barrage", 1, "1-3", { img: img("magic-missile") }), SP("grease", "Grease", 1, 2, { img: img("grease") }), SP("mm2", "Force Barrage", 1, "1-3", { img: img("magic-missile"), spent: true }),
          SP("invis", "Invisibility", 2, 2, { img: img("invisibility") }), SP("dispel", "Dispel Magic", 2, 2, { img: img("dispel-magic") }), SP("soothe", "Soothe", 2, 2, { img: img("soothe") }),
          SP("lb", "Lightning Bolt", 4, 2, { img: img("lightning-bolt"), heightened: 4 }), SP("fear", "Fear", 4, 2, { img: img("fear"), heightened: 4 }), SP("fb4", "Fireball", 4, 2, { img: img("fireball"), heightened: 4 }),
          SP("force-bolt", "Force Bolt", "f", 1, { img: img("magic-missile") }),
        ],
      },
      actions: { toggles: [], list: [
        { id: "drain", name: "Drain Bonded Item", cost: "f", freq: { used: 0, max: 1, per: "day" } },
        { id: "reach", name: "Reach Spell", cost: 1 },
        { id: "widen", name: "Widen Spell", cost: 1 },
        { id: "counterspell", name: "Counterspell", cost: "r" },
      ] },
      skills: { query: "" },
      items: { list: ITEMS(art).slice(1, 4) },
    }),
    sk: {
      skills: skillSet({ arcana: [3, 17], crafting: [2, 15], occultism: [2, 15], society: [2, 15], nature: [1, 11], religion: [1, 11], diplomacy: [1, 9], medicine: [1, 10] },
        { perception: 13, saves: { fortitude: 11, reflex: 13, will: 16 } }),
      target: OGRE(art), pins: ["recall-knowledge"],
    },
    util: {},
    stack: party(art, "ezren"),
    ...o,
  };
}

/* ── the spontaneous caster: Seoni, exploring; rank 2 with a socket ──── */
function spontaneous(art, o = {}) {
  const base = prepared(art);
  const img = (n) => art(`spells/${n}.webp`);
  const spells = {
    rank: 2, dc: 26, atk: 16, focus: [2, 2],
    ranks: [{ key: "c", cards: 5 }, { key: 1, cards: 4, slots: [4, 4] }, { key: 2, cards: 3, slots: [1, 4] }, { key: 3, cards: 4, slots: [4, 4] }, { key: 4, cards: 2, slots: [2, 3] }, { key: "f", cards: 2 }],
    cards: [
      SP("invis", "Invisibility", 2, 2, { img: img("invisibility") }), SP("blessing", "Blessing of Defiance", 2, 2, { img: img("blessing-of-defiance") }),
      SP("hymn", "Hymn of Healing", 2, 2, { img: img("hymn-of-healing") }), { socket: true, rank: 2, id: "s1" },
    ],
  };
  return {
    ...base, mode: "exploration",
    turnbar: { mode: "exploration", activities: [{ id: "detect-magic", name: "Detect Magic", on: true }, ...EXPLORE.filter((x) => x.id !== "detect-magic").map((x) => ({ ...x, on: false })), { id: "std:hustle", name: "Hustle", on: false, std: true }] },
    plinth: { kind: "character", name: "Seoni", sub: "Sorcerer 7", speed: "25 ft", cutout: art("iconics/SeoniFull.webp"), frameable: true, hero: [3, 3], hp: [44, 52] },
    vitals: { ac: 21, hp: { value: 44, max: 52 }, classDC: 26, perception: 12, saves: { fortitude: 12, reflex: 13, will: 15 } },
    deck: deck("spells", { ...base.deck, spells }),
    sk: { ...base.sk, target: null },
    /* exploring, every seat says what its character is doing */
    stack: party(art, null).slice(0, 3).map((s, i) => ({ ...s, explore: ["Scout", "Search", "Avoid Notice"][i] })),
    ...o,
  };
}

/* ── the kineticist: Nahoa, Quickened — four actions this turn ───────── */
function kineticist(art, o = {}) {
  return {
    role: "player", mode: "encounter",
    turnbar: { mode: "encounter", mine: true, round: 3, economy: { max: 4, spent: 0, reaction: true, note: "Quickened", tone: "good" }, map: 0 },
    plinth: { kind: "character", name: "Nahoa", sub: "Kineticist 6", speed: "30 ft", cutout: art("iconics/NahoaFull.webp"), frameable: true, hero: [0, 3], hp: [71, 78], turn: true },
    vitals: { ac: 23, hp: { value: 71, max: 78 }, classDC: 24, perception: 13, saves: { fortitude: 15, reflex: 12, will: 11 } },
    strikes: { list: [
      { id: "blast-water", kind: "blast", name: "Elemental Blast · Water", short: "Water", img: art("actions/elemental-blast/water.webp"), variants: ["+15", "+10", "+5"], damage: "2d8+4 bludgeoning", critical: "4d8+8 bludgeoning" },
      { id: "blast-water-r", kind: "blast", name: "Water Blast · Ranged", short: "Water 30 ft", img: art("actions/elemental-blast/water.webp"), variants: ["+15", "+10", "+5"], damage: "2d8 bludgeoning", critical: "4d8 bludgeoning" },
      { id: "fist", name: "Fist", img: art("unarmed-attacks/fist.webp"), variants: ["+12", "+8", "+4"], damage: "1d4+2 bludgeoning", critical: "2d4+4 bludgeoning" },
      { id: "dagger", name: "Dagger", img: art("equipment/weapons/dagger.webp"), variants: ["+12", "+8", "+4"], damage: "1d4+2 piercing", critical: "2d4+4 piercing" },
    ] },
    deck: deck("actions", {
      actions: {
        toggles: [{ id: "aura", label: "Kinetic Aura", on: true }, { id: "overflow", label: "Overflow", on: false }, { id: "two-hand", label: "Two-Element", on: false }],
        list: [
          { id: "channel", name: "Channel Elements", cost: 1 },
          { id: "oceans-balm", name: "Ocean's Balm", cost: 1, freq: { used: 1, max: 1, per: "10 min" } },
          { id: "tidal-hands", name: "Tidal Hands", cost: 2 },
          { id: "shard-strike", name: "Hail of Splinters", cost: 2 },
          { id: "base-kinesis", name: "Base Kinesis", cost: 1 },
          { id: "timber-sentinel", name: "Timber Sentinel", cost: 1 },
          { id: "dash-of-herbs", name: "Dash of Herbs", cost: 1, freq: { used: 0, max: 1, per: "hour" } },
          { id: "stance-kinetic", name: "Aura Junction", stance: true, active: true, cost: 1 },
        ],
      },
      skills: { query: "" },
      items: { list: ITEMS(art).slice(0, 3) },
    }),
    sk: {
      skills: skillSet({ athletics: [2, 14], acrobatics: [1, 11], nature: [2, 12], survival: [1, 10], diplomacy: [1, 8], medicine: [1, 9] },
        { perception: 13, saves: { fortitude: 15, reflex: 12, will: 11 }, unarmed: 12 }),
      target: OGRE(art), pins: [],
    },
    util: {},
    stack: party(art, null).slice(1),
    ...o,
  };
}

/* ── the companion: Droogami, on the slim creature rail ──────────────── */
function companion(art, o = {}) {
  return {
    role: "player", slim: true, mode: "encounter",
    turnbar: { mode: "encounter", mine: false, current: "Lini", round: 1, economy: { max: 2, spent: 0, reaction: false }, map: 0 },
    plinth: { kind: "npc", name: "Droogami", sub: "Snow Leopard · Lini's companion", cutout: art("iconics/DroogamiFull.webp"), frameable: true, hp: [48, 54] },
    vitals: { ac: 22, hp: { value: 48, max: 54 }, perception: 12, saves: { fortitude: 13, reflex: 14, will: 10 } },
    strikes: { list: [
      { id: "jaws", name: "Jaws", img: art("unarmed-attacks/jaws.webp"), variants: ["+13", "+8", "+3"], damage: "1d10+4 piercing", critical: "2d10+8 piercing" },
      { id: "claw", name: "Claw", img: art("unarmed-attacks/claw.webp"), variants: ["+13", "+9", "+5"], damage: "1d6+4 slashing", critical: "2d6+8 slashing" },
    ] },
    deck: deck("actions", { actions: { toggles: [], list: [{ id: "support", name: "Support", cost: 1 }, { id: "pounce", name: "Feline Pounce", cost: 1 }] }, skills: { query: "" }, items: { list: [] } }),
    sk: { skills: skillSet({ acrobatics: [1, 12], athletics: [1, 11], stealth: [2, 14], survival: [1, 9] }, { perception: 12, saves: { fortitude: 13, reflex: 14, will: 10 }, unarmed: 13 }), target: OGRE(art), pins: [] },
    stack: [{ id: "lini", name: "Lini", img: art("iconics/Lini.webp"), hp: [40, 52], ac: 21, hero: [1, 3] }],
    ...o,
  };
}

/* ── Trauma: Valeros carrying Trauma ──────────────────────────────────
   What trauma/vitality.mjs reads for the stand-in of
   tools/trauma-fixtures.mjs (a level 5 fighter whose whole maximum is 49), in
   the shape the host hands the reader (trauma.mjs traumaOf). `spec` is that
   stand-in's recipe: pf2e-rail-check rebuilds every row through the shipped
   Trauma readers and holds this table to them, so no number here can drift
   from the feature's rules. `hp` is the Hit Points the case stands at. */
const TW_TRACK = [false, false, true, true, true].map((zone) => ({ zone }));
const twReading = (o = {}) => ({ trauma: 0, doomed: 0, drained: 0, tone: "steel", penalty: false, track: TW_TRACK, base: 49, drainedMax: 49, ceiling: 49, event: null, ...o });
export const TRAUMA_CASES = {
  t0: { spec: {}, hp: 49, reading: twReading() },
  t1: { spec: { trauma: 1, hp: 41 }, hp: 41, reading: twReading({ trauma: 1, tone: "amber", ceiling: 44 }) },
  t2: { spec: { trauma: 2, hp: 33 }, hp: 33, reading: twReading({ trauma: 2, tone: "amber", ceiling: 39 }) },
  t3: { spec: { trauma: 3, hp: 30 }, hp: 30, reading: twReading({ trauma: 3, tone: "ember", penalty: true, ceiling: 34 }) },
  t4: { spec: { trauma: 4 }, hp: 29, reading: twReading({ trauma: 4, tone: "ember", penalty: true, ceiling: 29 }) },
  t5: { spec: { trauma: 5, traumaDoomed: 1 }, hp: 24, reading: twReading({ trauma: 5, doomed: 1, tone: "red", penalty: true, ceiling: 24 }) },
  drained: { spec: { drained: 2, hp: 35 }, hp: 35, reading: twReading({ drained: 2, drainedMax: 39, ceiling: 39 }) },
  both: { spec: { trauma: 2, drained: 1, hp: 30 }, hp: 30, reading: twReading({ trauma: 2, drained: 1, tone: "amber", drainedMax: 44, ceiling: 35 }) },
  /* a Severe Blow: a critical hit took Valeros from Trauma 1 to 2 */
  blow: { spec: { trauma: 2, hp: 26, events: [{ id: "e0", reason: "droppedToZero", at: 500 }, { id: "e1", reason: "severeBlow", at: 1000 }] }, hp: 26, reading: twReading({ trauma: 2, tone: "amber", ceiling: 39, event: { id: "e1", after: ["e0"], severe: true } }) },
};
const twPips = (n) => TW_TRACK.map((p, i) => ({ on: i < n, ...(p.zone ? { zone: true } : {}) }));

/* Trauma 2 and Drained 1: the ceiling has closed in twice over, and each
   share is drawn. Exploring, where Treat Wounds is offered. */
function trauma(art, o = {}) {
  const m = martial(art);
  m.mode = "exploration";
  m.turnbar = { mode: "exploration", activities: EXPLORE };
  m.plinth = { ...m.plinth, turn: false, hp: [30, 49, 35], conds: [{ slug: "drained", name: "Drained", value: 1, icon: art("conditions/drained.webp"), tone: "danger" }] };
  m.vitals = { ...m.vitals, hp: { value: 30, max: 49, temp: 0, cap: 35 },
    tw: { trauma: 2, pips: twPips(2), tone: "amber", heals: 35, base: 49, drained: { n: 1, at: 44 }, event: null } };
  return { ...m, ...o };
}

/* Trauma 5 and one more, after a Severe Blow: the penalty zone, the track
   full, the sixth carried as Doomed. */
function traumaDeep(art, o = {}) {
  const m = martial(art);
  m.plinth = { ...m.plinth, hp: [18, 49, 24] };
  m.vitals = { ...m.vitals, hp: { value: 18, max: 49, temp: 0, cap: 24 },
    tw: { trauma: 5, pips: twPips(5), tone: "red", penalty: true, doomed: 1, heals: 24, base: 49, event: { id: "e1", after: ["e0"], severe: true } } };
  return { ...m, ...o };
}

/* ── dying: Valeros knocked out on the ogre's turn ───────────────────── */
function dying(art) {
  const m = martial(art);
  m.turnbar = { mode: "encounter", mine: false, current: "Ogre Warrior", round: 3, economy: { max: 3, spent: 0, reaction: false }, map: 0 };
  m.plinth = { ...m.plinth, turn: false, hp: [0, 76], dying: { value: 2, max: 4 },
    conds: [{ slug: "unconscious", name: "Unconscious", icon: art("conditions/unconscious.webp"), tone: "danger" },
      { slug: "wounded", name: "Wounded", value: 1, icon: art("conditions/wounded.webp"), tone: "danger" },
      { slug: "prone", name: "Prone", icon: art("conditions/prone.webp") }] };
  m.vitals = { ...m.vitals, hp: { value: 0, max: 76, temp: 0 } };
  m.deck = { ...m.deck, tab: "actions" };
  return m;
}

/* ── the GM: an ogre and its goblins, the party above ────────────────── */
const FOES = (art) => [
  { id: "ogre", name: "Ogre Warrior", level: 3, img: art("iconics/Ulka.webp"), hp: [50, 50], disp: "hostile" },
  { id: "g1", name: "Goblin Warrior", level: -1, img: art("iconics/Fumbus.webp"), hp: [6, 6], disp: "hostile" },
  { id: "g2", name: "Goblin Warrior", level: -1, img: art("iconics/Fumbus.webp"), hp: [1, 6], disp: "hostile" },
  { id: "g3", name: "Goblin Warrior", level: -1, img: art("iconics/Fumbus.webp"), hp: [0, 6], disp: "hostile", state: "dead" },
  { id: "pyro", name: "Goblin Pyro", level: 1, img: art("iconics/Whirp.webp"), hp: [14, 18], disp: "hostile" },
  { id: "guard", name: "Watch Officer", level: 2, img: art("iconics/Seelah.webp"), hp: [30, 32], disp: "friendly" },
];
function gm(art, o = {}) {
  return {
    role: "gm",
    plinth: { kind: "npc", name: "Ogre Warrior", sub: "Level 3 · Large Giant", img: art("iconics/UlkaFull.webp"), cutout: art("iconics/UlkaFull.webp"), hp: [50, 50], fold: true, pin: { on: false } },
    creature: {
      name: "Ogre Warrior", level: 3, ac: 17, hp: { value: 50, max: 50 }, perception: 7, saves: { fortitude: 13, reflex: 6, will: 4 }, recallDC: 18,
      strikes: [
        { id: "0", name: "Ogre Hook", variants: ["+12", "+7", "+2"], damage: "1d10+7 piercing" },
        { id: "1", name: "Javelin", variants: ["+8", "+3", "−2"], damage: "1d6+7 piercing" },
      ],
      abilities: [
        { id: "aoo", name: "Reactive Strike", cost: "r" },
        { id: "sweep", name: "Sweeping Hook", cost: 2 },
        { id: "menace", name: "Brutal Menace", cost: 1 },
      ],
      /* invented for the page: an ogre this well defended is nobody's ogre */
      stat: {
        iwr: [{ k: "immune", type: "fear-effects", text: "fear" }, { k: "weak", type: "cold-iron", text: "cold iron 5" }, { k: "resist", type: "physical", text: "physical 3 (except bludgeoning)" }],
        passives: [
          { id: "ferocity", name: "Thick Hide", text: "The first time each round the ogre takes physical damage, it reduces that damage by 3." },
          { id: "stench", name: "Reeking Aura", text: "10 feet. A creature that enters the aura or starts its turn there attempts a DC 18 Fortitude save or is sickened 1." },
          { id: "grip", name: "Crushing Grip", text: "A creature the ogre has grabbed takes 1d6 bludgeoning damage at the start of each of its turns." },
        ],
        skills: [{ check: "skill:athletics", name: "Athletics", mod: 12 }, { check: "skill:intimidation", name: "Intimidation", mod: 7 }, { check: "skill:survival", name: "Survival", mod: 5 }],
        senses: ["Low-light vision", "Scent (imprecise) 30 ft"],
        speeds: ["Land 25 ft", "Climb 15 ft"],
        languages: ["Jotun", "Common"],
      },
      /* Creature Scale's bands (pf2e-scale railScale), the GM's rail only: what
         that feature's judge makes of this ogre at level 3 */
      scale: {
        ac: { n: 3, tone: "mod", word: "moderate" }, hp: { n: 3, tone: "mod", word: "moderate" }, perception: { n: 3, tone: "mod", word: "moderate" },
        saves: { fortitude: { n: 5, tone: "ext", word: "extreme" }, reflex: { n: 2, tone: "low", word: "low" }, will: { n: 2, tone: "low", word: "low" } },
        strikes: {
          /* keyed by the Strike's index in system.actions, as strikeRows keys the rows */
          0: { attack: { n: 4, tone: "high", word: "high" }, damage: { n: 5, tone: "ext", off: "over", word: "extreme" } },
          1: { attack: { n: 2, tone: "low", word: "low" }, damage: { n: 5, tone: "ext", off: "over", word: "extreme" } },
        },
        iwr: [{ k: "weak", type: "cold-iron", n: 4, tone: "ter", word: "high" }, { k: "resist", type: "physical", n: 2, tone: "low", word: "low" }],
        role: "Brute", warnings: 2,
      },
    },
    foes: { foes: FOES(art), selected: "ogre" },
    /* the GM sees every defence: the finder is the creature's own skill actions against the targeted PC */
    sk: {
      skills: skillSet({ athletics: [2, 12], intimidation: [1, 7], survival: [1, 5] }, { perception: 7, saves: { fortitude: 13, reflex: 6, will: 4 }, unarmed: 12 }),
      target: { name: "Valeros", img: art("iconics/Valeros.webp"), known: "AC 23 · Fort 23 · Ref 21 · Will 19", defences: { fortitude: 23, reflex: 21, will: 19, perception: 22, stealth: 20, deception: 11 }, recallSkill: null },
      pins: [],
    },
    /* a table of five: the GM's two columns */
    stack: [...party(art, null), { id: "seoni", name: "Seoni", cutout: art("iconics/SeoniFull.webp"), hp: [44, 52], ac: 21, hero: [3, 3] }],
    users: { on: [{ id: "u-stream", name: "Stream", on: true, color: "#8a8f98" }], away: ["Guest"] },
    ...o,
  };
}
function hazard(art) {
  return gm(art, {
    plinth: { kind: "hazard", name: "Spear Launcher", sub: "Level 2 · Mechanical Trap", img: art("hazards/serpent-ward-curse-of-potent-poison.webp"), fold: true },
    creature: null,
    hazard: { name: "Spear Launcher", level: 2, stealthDC: 20, ac: 18, hardness: 8, hp: { value: 32, max: 32 },
      disable: "Thievery DC 18 (trained) on the floor plate, or Thievery DC 20 on the wall slot.",
      abilities: [{ id: "spear", name: "Spear", cost: "r" }, { id: "rearm", name: "Rearm", cost: 3 }] },
    foes: { foes: FOES(art).slice(0, 4), selected: null },
  });
}
function gmEmpty(art) {
  return { role: "gm", plinth: { kind: "npc", name: "Game Master", sub: "No creature selected", fold: true }, stack: party(art, null) };
}

/* ── stress states: the cases a real world brings and a tidy sample hides.
   Long names everywhere, a crowded deck, many lores, no target, low Hit
   Points with a stack of conditions, and a GM hand of a dozen creatures. ── */
function stress(art) {
  const m = martial(art);
  const img = (n) => art(`spells/${n}.webp`);
  return {
    ...m,
    turnbar: { mode: "encounter", mine: true, round: 11, economy: { max: 3, spent: 2, reaction: false }, map: 2 },
    plinth: {
      kind: "character", name: "Seraphine Valcourt-Ashenmoor", sub: "Champion 14", speed: "20 ft", cutout: art("iconics/SeelahFull.webp"),
      frameable: true, hero: [0, 3], hp: [14, 212], turn: true,
      conds: [
        { slug: "frightened", name: "Frightened", value: 3, icon: art("conditions/frightened.webp"), tone: "danger" },
        { slug: "clumsy", name: "Clumsy", value: 2, icon: art("conditions/clumsy.webp"), tone: "danger" },
        { slug: "persistent", name: "Persistent Fire", value: 2, icon: art("conditions/persistent-damage.webp"), tone: "danger" },
        { slug: "off-guard", name: "Off-Guard", icon: art("conditions/off-guard.webp"), tone: "danger" },
        { slug: "quickened", name: "Quickened", icon: art("conditions/quickened.webp"), tone: "good" },
      ],
    },
    vitals: {
      ac: 36, hp: { value: 14, max: 212, temp: 0 }, classDC: 33, perception: 24,
      saves: { fortitude: 28, reflex: 22, will: 27 },
      shield: { name: "Sturdy Shield (Major)", hp: 0, max: 240, hardness: 20, bt: 120, ac: 2, raised: true, broken: true },
    },
    strikes: { list: [
      { id: "greatsword", name: "+2 Greater Striking Holy Greatsword", short: "Greatsword", img: art("equipment/weapons/greatsword.webp"), variants: ["+28", "+23", "+18"], damage: "3d12+11 slashing, 1d6 spirit", critical: "6d12+22 slashing, 2d6 spirit" },
      { id: "crossbow", name: "+2 Greater Striking Heavy Crossbow", short: "Heavy Crossbow", img: art("equipment/weapons/heavy-crossbow.webp"), variants: ["+26", "+21", "+16"], damage: "3d10+4 piercing", critical: "6d10+8 piercing", reload: { cost: 2, loaded: false } },
      { id: "javelin", name: "Returning Javelin", short: "Javelin", img: art("equipment/weapons/javelin.webp"), variants: ["+24", "+19", "+14"], damage: "3d6+9 piercing", critical: "6d6+18 piercing", ready: false },
      { id: "fist", name: "Fist", img: art("unarmed-attacks/fist.webp"), variants: ["+24", "+20", "+16"], damage: "1d4+9 bludgeoning", critical: "2d4+18 bludgeoning" },
      { id: "shield-bash", name: "Shield Bash", img: art("equipment/shields/steel-shield.webp"), variants: ["+24", "+19", "+14"], damage: "1d6+9 bludgeoning", critical: "2d6+18 bludgeoning" },
      { id: "dagger", name: "Silver Dagger", img: art("equipment/weapons/dagger.webp"), variants: ["+22", "+18", "+14"], damage: "1d4+9 piercing", critical: "2d4+18 piercing" },
    ] },
    deck: deck("actions", {
      spells: { rank: "f", dc: 33, atk: 23, focus: [1, 3], ranks: [{ key: "f", cards: 3 }], cards: [
        SP("lay", "Lay on Hands", "f", 1, { img: img("lay-on-hands") }), SP("shields", "Shields of the Spirit", "f", 1, { img: img("shields-of-the-spirit") }),
        SP("litany", "Litany Against Wrath", "f", 1, { img: img("litany-against-wrath"), spent: true }),
      ] },
      actions: {
        toggles: [{ id: "aura", label: "Aura of Righteousness", on: true }, { id: "blade", label: "Blade of Justice", on: false }],
        list: [
          { id: "retributive", name: "Retributive Strike", cost: "r" },
          { id: "shield-block", name: "Shield Block", cost: "r" },
          { id: "champions-reaction", name: "Glimpse of Redemption", cost: "r", freq: { used: 1, max: 1, per: "round" } },
          { id: "lay-on-hands", name: "Lay on Hands", cost: 1 },
          { id: "divine-grace", name: "Divine Grace", cost: "r" },
          { id: "smite", name: "Smite Evil", cost: 1, freq: { used: 0, max: 1, per: "10 min" } },
          { id: "attack-of-opportunity", name: "Reactive Strike", cost: "r" },
          { id: "quick-shield", name: "Quick Shield Block", cost: "f" },
          { id: "shield-warden", name: "Shield Warden", cost: "r" },
          { id: "aura-of-faith", name: "Aura of Faith", cost: "f" },
          { id: "loyal-warhorse", name: "Command Loyal Warhorse", cost: 1 },
          { id: "dive", name: "Divine Reflexes", cost: "r" },
          { id: "sacred-shield", name: "Sacred Defender", cost: 2, freq: { used: 1, max: 1, per: "day" } },
          { id: "stance-unbreakable", name: "Unbreakable Bulwark Stance", stance: true, active: true, cost: 1 },
        ],
      },
      skills: { query: "" },
      items: { list: [...ITEMS(art), ...ITEMS(art).map((i) => ({ ...i, id: `${i.id}-2`, name: `Greater ${i.name}`, qty: 1 }))] },
    }),
    sk: {
      skills: skillSet({ athletics: [4, 30], diplomacy: [3, 24], religion: [3, 25], intimidation: [2, 21], medicine: [2, 22], society: [1, 15], acrobatics: [1, 14], crafting: [1, 15], survival: [1, 16], occultism: [1, 15] },
        { perception: 24, saves: { fortitude: 28, reflex: 22, will: 27 }, unarmed: 24 }),
      lores: [
        { slug: "warfare-lore", name: "Warfare Lore", rank: 2, mod: 21 }, { slug: "iomedae-lore", name: "Iomedae Lore", rank: 2, mod: 21 },
        { slug: "absalom-lore", name: "Absalom Lore", rank: 1, mod: 15 }, { slug: "heraldry-lore", name: "Heraldry Lore", rank: 1, mod: 15 },
        { slug: "fiend-lore", name: "Fiend Lore", rank: 1, mod: 15 }, { slug: "mercantile-lore", name: "Mercantile Lore", rank: 1, mod: 15 },
      ],
      target: null, pins: ["demoralize", "grapple", "trip", "treat-wounds", "request"],
    },
    stack: [...party(art, "valeros"),
      { id: "harsk", name: "Harsk", img: art("iconics/Harsk.webp"), hp: [0, 88], ac: 30, hero: [0, 3], note: "Dying 3" },
      { id: "lem", name: "Lem", img: art("iconics/Lem.webp"), hp: [96, 96], ac: 31, hero: [3, 3] }],
  };
}

function gmHorde(art) {
  const foes = [];
  const kinds = [["Goblin Warrior", -1, "Fumbus"], ["Hobgoblin Archer Sergeant", 3, "Ulka"], ["Bugbear Thug", 2, "Ulka"], ["Goblin War Chanter", 1, "Whirp"]];
  for (let i = 0; i < 14; i++) {
    const [name, level, art_] = kinds[i % kinds.length];
    const max = 8 + level * 12 + 8;
    foes.push({ id: `f${i}`, name, level, img: art(`iconics/${art_}.webp`), hp: [Math.max(0, max - i * 5), max], disp: i === 13 ? "friendly" : "hostile", ...(i === 5 ? { state: "dead" } : {}) });
  }
  return gm(art, {
    plinth: { kind: "npc", name: "Hobgoblin Archer Sergeant", sub: "Level 3 · Medium Humanoid", img: art("iconics/UlkaFull.webp"), cutout: art("iconics/UlkaFull.webp"), hp: [38, 52], fold: true },
    creature: {
      name: "Hobgoblin Archer Sergeant", level: 3, ac: 19, hp: { value: 38, max: 52 }, perception: 10, saves: { fortitude: 11, reflex: 12, will: 7 }, recallDC: 20,
      strikes: [
        { id: "composite", name: "Composite Longbow", variants: ["+12", "+7", "+2"], damage: "1d8+3 piercing, deadly d10" },
        { id: "shortsword", name: "Shortsword", variants: ["+11", "+7", "+3"], damage: "1d6+4 piercing" },
        { id: "dagger", name: "Dagger (thrown)", variants: ["+11", "+7", "+3"], damage: "1d4+4 piercing" },
        { id: "fist", name: "Fist", variants: ["+11", "+7", "+3"], damage: "1d4+4 bludgeoning" },
        { id: "kick", name: "Kick", variants: ["+10", "+6", "+2"], damage: "1d4+4 bludgeoning" },
      ],
      abilities: [
        { id: "volley", name: "Volley Fire Command", cost: 2 }, { id: "formation", name: "Formation Training", cost: "f" },
        { id: "aoo", name: "Reactive Strike", cost: "r" }, { id: "rally", name: "Rallying Bark", cost: 1 }, { id: "point-blank", name: "Point-Blank Shot", cost: 1 },
      ],
    },
    foes: { foes, selected: "f1" },
  });
}

/* ── peeks and drawer bodies the preview opens on request ────────────── */
export const PEEKS = {
  strike: (art, t) => ({
    anchor: '[data-strike="longsword"].gph-stn', model: {
      name: "Longsword", from: "Strike · held in one hand · <b>+14</b>",
      traits: ["Versatile P", "Sword"], lines: [["Damage", "1d8+4 slashing"], ["Critical", "2d8+8 slashing"], ["Range", "Melee"]],
      actions: [{ id: "grip", label: "Two hands", cost: 1 }, { id: "post", label: "Post" }],
    } }),
  spell: () => ({
    anchor: '[data-spell="fireball-a"]', model: {
      name: "Fireball", from: "Rank 3 · Arcane prepared · <b>DC 25</b>",
      traits: ["Concentrate", "Fire", "Manipulate"], lines: [["Range", "500 feet"], ["Area", "20-foot burst"], ["Defense", "basic Reflex"]],
      text: "<p>A roaring blast of fire detonates at a spot you designate, dealing <strong>6d6 fire damage</strong>.</p><p><strong>Heightened (+1)</strong> The damage increases by 2d6.</p>",
      actions: [{ id: "cast", label: "Cast", cost: 2, primary: true }, { id: "post", label: "Post" }],
    } }),
  action: () => ({
    anchor: '[data-action="sudden-charge"]', model: {
      name: "Sudden Charge", from: "Fighter feat 1",
      traits: ["Flourish", "Open"], text: "<p>With a quick sprint, you dash up to your foe and swing. Stride twice. If you end your movement within melee reach of at least one enemy, you can make a melee Strike against that enemy.</p>",
      actions: [{ id: "use", label: "Use", cost: 2, primary: true }, { id: "post", label: "Post" }],
    } }),
  item: () => ({
    anchor: '.gph-card[data-item]', model: {
      name: "Minor Elixir of Life", from: "Item 1",
      traits: ["Alchemical", "Consumable", "Elixir", "Healing"], lines: [["Left", "×2"]],
      text: "<p>Elixirs of life accelerate a living creature's natural healing processes. Upon drinking one, you regain <strong>1d6 Hit Points</strong> and gain a +1 item bonus to saving throws against diseases and poisons for 10 minutes.</p>",
      actions: [{ id: "use", label: "Use", primary: true }, { id: "post", label: "Post" }],
    } }),
};

/* The party as the host hands it to calls.mjs: actors with the statistics
   a check key rolls. Modifiers and ranks per character, by check. */
const NAMES = { perception: "Perception", fortitude: "Fortitude", reflex: "Reflex", will: "Will", acrobatics: "Acrobatics", arcana: "Arcana", athletics: "Athletics", crafting: "Crafting",
  deception: "Deception", diplomacy: "Diplomacy", intimidation: "Intimidation", medicine: "Medicine", nature: "Nature", occultism: "Occultism", performance: "Performance",
  religion: "Religion", society: "Society", stealth: "Stealth", survival: "Survival", thievery: "Thievery" };
export const checkNameOf = (check) => NAMES[String(check).replace(/^skill:/, "")] ?? check;
const pc = (id, name, img, per, saves, skills) => ({ id, name, img, perception: { mod: per[0], rank: per[1] },
  saves: Object.fromEntries(["fortitude", "reflex", "will"].map((k, i) => [k, { mod: saves[i][0], rank: saves[i][1] }])),
  skills: Object.fromEntries(Object.keys(NAMES).slice(4).map((k) => [k, { mod: skills[k]?.[0] ?? skills._, rank: skills[k]?.[1] ?? 0 }])) });
export const PARTY_ACTORS = (art) => [
  pc("valeros", "Valeros", art("iconics/ValerosFull.webp"), [12, 2], [[13, 2], [11, 2], [9, 1]], { _: 1, acrobatics: [10, 1], athletics: [15, 2], crafting: [8, 1], diplomacy: [7, 1], intimidation: [13, 2], medicine: [6, 1], society: [6, 1], stealth: [10, 1], survival: [8, 1] }),
  pc("ezren", "Ezren", art("iconics/EzrenFull.webp"), [13, 1], [[11, 1], [13, 2], [16, 2]], { _: 1, arcana: [17, 3], crafting: [15, 2], diplomacy: [9, 1], medicine: [10, 1], nature: [11, 1], occultism: [15, 2], religion: [11, 1], society: [15, 2] }),
  pc("kyra", "Kyra", art("iconics/KyraFull.webp"), [14, 2], [[12, 2], [9, 1], [15, 2]], { _: 2, athletics: [9, 1], diplomacy: [11, 1], medicine: [14, 2], religion: [14, 2], society: [8, 1], survival: [10, 1] }),
  pc("merisiel", "Merisiel", art("iconics/MerisielFull.webp"), [12, 2], [[9, 1], [15, 3], [10, 1]], { _: 2, acrobatics: [14, 2], athletics: [9, 1], deception: [11, 1], diplomacy: [9, 1], society: [8, 1], stealth: [15, 3], thievery: [15, 3] }),
].map((actor) => ({ actor }));

/* A call that is out, forty seconds in: two have rolled (one total in, one
   critical), one is waiting, one has nobody connected. */
export const CALLED = (art, o = {}) => {
  const members = PARTY_ACTORS(art).map((m) => ({ id: m.actor.id, name: m.actor.name, img: m.actor.img }));
  const targets = o.who?.length ? o.who : members.map((m) => m.id);
  const answered = new Map([["valeros", { total: 31, degree: 3 }], ["kyra", { total: 17, degree: 1 }]].filter(([id]) => targets.includes(id)));
  return { ...outModel({ check: "skill:athletics", mode: o.mode ?? "public", until: CALL_LIFE - 40000, targets, away: ["merisiel"], answered }, members, { name: checkNameOf, now: 0 }), fresh: !!o.fresh };
};

export const DRAWER_BODIES = {
  party: (V, t, art, model, o = {}) => (model.role === "gm" ? { title: t("GLRAIL.call.open"), wide: true, body: V.PARTYCHECKS(partyChecks(PARTY_ACTORS(art), { name: checkNameOf }), t,
    { mode: o.mode ?? "public", who: o.who ?? [], ...(o.called ? { dc: "20", showDc: true, call: CALLED(art, o) } : {}) }) } : null),
  inventory: (V, t, art) => ({ title: t("GLRAIL.drawer.inventory"), note: "4 Bulk of 9", body: V.DLIST({ rows: [
    { head: "Consumables" }, { key: "i:elixir", act: true, name: "Minor Elixir of Life", icon: art("equipment/consumables/elixirs/elixir-of-life.webp"), n: "×2", meta: "Use" },
    { key: "i:potion", act: true, name: "Lesser Healing Potion", n: "×1", meta: "Use" },
    { head: "Worn and held" }, { key: "i:longsword", act: true, name: "+1 Striking Longsword", meta: "Held, one hand", n: "1" },
    { key: "i:shield", act: true, name: "Steel Shield", meta: "Held", n: "1" }, { key: "i:armor", act: true, name: "Full Plate", meta: "Worn", n: "4" },
  ] }, t) }),
  effects: (V, t, art) => ({ title: t("GLRAIL.drawer.effects"), body: V.DLIST({ rows: [
    { key: "e:inspire", name: "Courageous Anthem", icon: art("spells/courageous-anthem.webp"), meta: "+1 status to attacks and damage", tag: "1 rd" },
    { key: "e:offguard", name: "Off-Guard", icon: art("conditions/off-guard.webp"), meta: "−2 circumstance to AC", tag: "Flanked" },
  ] }, t) }),
  rest: (V, t) => ({ title: t("GLRAIL.drawer.rest"), body: V.REST(t) }),
  kit: (V, t, art, model, o = {}) => (model.kit ? KITPANEL(model.kit, o.panel ?? { chamber: "ammo", quarry: "trophies", monk: "stances", ikons: "forms" }[model.kit.id], t, { forms: KIT_FORMS(art) }) : null),
  medic: (V, t, art, model) => (model.medic ? { title: t("GLRAIL.medic.name"), note: `Medicine +${model.medic.mod}`, body: V.MEDICDRAWER(model.medic, t) } : null),
  macros: (V, t, art) => ({ title: t("GLRAIL.drawer.macros"), body: V.MACROS({ page: 1, slots: [
    { id: "m1", name: "Demoralize", img: art("actions/Empty.webp") }, { id: "m2", name: "Treat Wounds", img: null }, { id: "m3", name: "Group Perception", img: null },
    null, null, null, null, null, null, null] }, t) }),
  foes: (V, t, art, model) => ({ title: t("GLRAIL.drawer.foes"), note: String(model.foes?.foes?.length ?? 0), body: V.DLIST({ rows: (model.foes?.foes ?? []).map((f) => ({
    key: `foe:${f.id}`, act: true, name: f.name, icon: f.img, meta: `Level ${f.level} · ${f.disp}`, n: f.hp ? `${f.hp[0]}/${f.hp[1]}` : null })) }, t) }),
  statblock: (V, t, art, model) => (model.creature ? { title: model.creature.name, note: t("GLRAIL.drawer.statblock"), wide: true, body: V.STATBLOCK(model.creature, t) } : null),
  ranks: (V, t, art, model) => ({ title: t("GLRAIL.spell.hand"), note: "DC 25 · +15", body: V.RANKS(model.deck?.spells, t) }),
};

export const STATES = { martial, prepared, spontaneous, kineticist, companion, dying, trauma, "trauma-deep": traumaDeep, gm, hazard, "gm-empty": gmEmpty, stress, "gm-horde": gmHorde };

/* ── class kits ─────────────────────────────────────────────────────
   One model per kit, in the shape kits/read.mjs reads, for the preview's
   &kit= (the gauge over the vitals, the seat glyphs, &drawer=kit&panel=).
   The kits check drives the readers themselves (tools/pf2e-kits-check.mjs). */
const AMMO = (art, f) => art(`equipment/consumables/ammunition/${f}.webp`);
export const KIT_MODELS = (art) => ({
  chamber: { id: "chamber", tone: "info", strike: "0", weapon: "Arquebus", img: art("equipment/weapons/arquebus.webp"), capacity: 1, remaining: 1, reload: 1,
    loaded: { name: "Elemental Ammunition (Moderate, Fire)", short: "Elemental Fire", img: AMMO(art, "corrosive-ammunition") },
    reserve: [{ id: "a1", name: "Accelerator Ammunition", short: "Accelerator", img: AMMO(art, "beacon-shot"), qty: 10 },
      { id: "a2", name: "Elemental Ammunition (Moderate, Fire)", short: "Elemental Fire", img: AMMO(art, "corrosive-ammunition"), qty: 5, on: true },
      { id: "a3", name: "Ooze Ammunition (Moderate)", short: "Ooze", img: AMMO(art, "dreaming-round"), qty: 4 },
      { id: "a4", name: "Drift Pulse Ammunition", short: "Drift Pulse", img: AMMO(art, "dispersing-bullet"), qty: 0 }],
    aim: { id: "aim", cost: 1, on: false, mark: { id: "all|sniper-first-mark-strike|x", on: true } }, deed: { id: "strike-damage|one-shot-one-kill|d", label: "One Shot, One Kill", on: false } },
  panache: { id: "panache", tone: "ember", on: true, precise: 3, finisher: { id: "all|finisher|f", list: [{ value: "confident", name: "Confident Finisher", armed: true }, { value: "bleeding", name: "Bleeding Finisher", armed: false }] } },
  ikons: { id: "ikons", tone: "void", toggle: "all|divine-spark|s", spark: "barrows-edge", energy: "Void",
    ikons: [{ value: "barrows-edge", name: "Barrow's Edge", on: true, img: art("equipment/weapons/scythe.webp"), transcend: { id: "t1", name: "Drink of my Foes", cost: 1 } },
      { value: "scar-of-the-survivor", name: "Scar of the Survivor", on: false, transcend: { id: "t2", name: "No Scar but This", cost: 1 } },
      { value: "victors-wreath", name: "Victor's Wreath", on: false, transcend: { id: "t3", name: "One Moment till Glory", cost: 1 } }],
    shift: { id: "sh", cost: 1, freq: { left: 1, max: 1, per: "round" } }, form: { strike: "0", name: "Black Scythe", n: 8 } },
  quarry: { id: "quarry", tone: "red", mark: { id: "mq", cost: null }, quarry: { effect: "q", name: "Goblin Warrior", img: null },
    trophies: [{ id: "t1", name: "The Whispering Shard", traits: "Undead or Aberration", damage: "Cold or Spirit", tradition: "Occult" },
      { id: "t2", name: "Prophet's Spore-Heart", traits: "Fungus, Humanoid, Undead", damage: "Bludgeoning, Acid, Poison", tradition: "Arcane" }],
    claim: { id: "ct" }, reinforce: { id: "ra" }, blade: { id: "all|bloodseeking-blade-specialized-arsenal|b", chosen: "fearsome", choices: [{ value: "fearsome", label: "Fearsome", on: true }, { value: "shifting", label: "Shifting", on: false }] } },
  monk: { id: "monk", tone: "green", flurry: { id: "fl", cost: 1 }, stance: { id: "ti", name: "Tiger", on: true, cost: 1 }, qi: [2, 3], stun: { id: "damage|stunning-blows|s", label: "Stunning Blows", on: true } },
});
/* The forms wheel of the ikons kit's weapon (kits/read.mjs formsOf). */
export const KIT_FORMS = (art) => ({ weapon: "w", key: "scythe", list: [
  ["scythe", "Black Scythe", "1d10", "slashing", ["deadly-d10", "trip"]], ["greatsword", "Black Greatsword", "1d12", "slashing", ["versatile-p"]],
  ["maul", "Black Maul", "1d12", "bludgeoning", ["shove"]], ["fauchard", "Black Fauchard", "1d8", "slashing", ["reach", "sweep", "trip"]],
  ["greataxe", "Black Greataxe", "1d12", "slashing", ["sweep"]], ["combat-grapnel", "Black Grapnel", "1d6", "piercing", ["grapple", "tethered"]],
  ["lance", "Black Lance", "1d8", "piercing", ["deadly-d8", "jousting-d6"]], ["bo-staff", "Blackstaff", "1d8", "bludgeoning", ["parry", "reach"]],
].map(([key, name, die, type, traits]) => ({ key, name, img: art(`equipment/weapons/${key}.webp`), die, type, traits, on: key === "scythe" })) });
/* The seats' glyphs, one kit each, as kits/read.mjs seatKitOf words them. */
export const KIT_SEATS = { kyra: { id: "monk", tone: "green", on: true, word: "Tiger" }, ezren: { id: "ikons", tone: "void", on: true, word: "Barrow's Edge" }, merisiel: { id: "panache", tone: "ember", on: false }, valeros: { id: "chamber", tone: "info", on: false } };

/* ── a sniper who can be played ─────────────────────────────────────
   A stand-in PF2e character for the chamber kit, mutable the way PF2e's is:
   a reload-1 rifle under PF2e's own ammunition (sub-items, `attach`,
   `detach`, a fired round left attached at quantity 0) and six kinds of
   round. The preview reads it with the shipped kits/read.mjs and presses it
   with the shipped kits/act.mjs, so a reload there runs the host's code;
   the kits check drives the same object. `lag` is how long PF2e takes to
   answer, `fail` makes it refuse (the load must back out), `changed` is
   called after every change, as Foundry's update hooks would. */
export function KIT_SNIPER(art = () => null, { lag = 0, fail = false, failAim = false, aimed = false, armed = false, loaded = "fire", kinds = 6, changed = () => {} } = {}) {
  const wait = () => (lag > 0 ? new Promise((r) => setTimeout(r, lag)) : Promise.resolve());
  const stack = (id, name, icon, quantity) => ({ id, name, type: "ammo", img: AMMO(art, icon), quantity, system: {} });
  const ammo = [
    stack("proj", "Projectile Ammo", "rounds-small", 24), stack("drift", "Drift Pulse Ammunition", "dispersing-bullet", 3),
    stack("acc", "Accelerator Ammunition", "beacon-shot", 10), stack("fire", "Elemental Ammunition (Moderate, Fire)", "energized-cartridge-fire", 5),
    stack("ooze", "Ooze Ammunition (Moderate)", "glue-bullet", 4), stack("paint", "Painter Ammunition", "shining-ammunition", 0),
  ];
  /* a bandolier past one page of the rack (`kinds`, the preview's &kinds=) */
  const more = [["frost", "Elemental Ammunition (Moderate, Cold)", "energized-cartridge-cold", 3], ["shock", "Elemental Ammunition (Moderate, Electricity)", "energized-cartridge-electricity", 2],
    ["acid", "Elemental Ammunition (Moderate, Acid)", "energized-cartridge-acid", 2], ["bola", "Bola Shot", "bola-shot", 6], ["dream", "Dreaming Round", "dreaming-round", 2], ["silv", "Awakened Silver Shot", "awakened-silver-shot", 12]];
  for (const [id, name, icon, n] of more.slice(0, Math.max(0, kinds - ammo.length))) ammo.push(stack(id, name, icon, n));
  const subs = [];
  const sub = (from, quantity) => {
    const s = { id: `in-${from.id}`, type: "ammo", name: from.name, img: from.img, quantity,
      detach: async () => { await wait(); subs.splice(subs.indexOf(s), 1); from.quantity += s.quantity; changed(); } };
    return s;
  };
  const weapon = {
    id: "rifle", name: "Assassin Rifle", type: "weapon", img: art("equipment/weapons/arquebus.webp"), system: { reload: { value: "1" }, ammo: { capacity: 1 } }, subitems: subs,
    attach: async (from, { quantity = 1 } = {}) => {
      await wait();
      if (state.fail) throw new Error("PF2e refused the attach");
      from.quantity -= quantity;
      const had = subs.find((s) => s.name === from.name);
      if (had) had.quantity += quantity; else subs.push(sub(from, quantity));
      changed();
    },
  };
  const effects = [];
  /* the creature Aim is taken at: a token PF2e's TokenMark names */
  const mark = { id: "ogre", name: "Ogre Warrior", actor: { id: "ogre", name: "Ogre Warrior", img: art("iconics/Ulka.webp") }, document: { uuid: "Scene.s.Token.ogre", texture: { src: art("iconics/Ulka.webp") } } };
  let fxn = 0;
  /* SF2e's Effect: Aim, as the compendium hands it over: its TokenMark open */
  const aimEffect = (uuid = null) => {
    const e = { id: `aimfx${++fxn}`, type: "effect", name: "Effect: Aim", slug: "aim", sourceId: "Compendium.x.Item.aim", system: { rules: [{ key: "TokenMark", slug: "aim", ...(uuid ? { uuid } : {}) }] }, flags: {},
      delete: async () => { await wait(); effects.splice(effects.indexOf(e), 1); changed(); } };
    return e;
  };
  /* the rules text is a stand-in (the hover tips read the item's own) */
  const aim = { id: "aim", slug: "aim", name: "Aim", type: "action", uuid: "Actor.pc.Item.aim", system: { actionType: { value: "action" }, actions: { value: 1 }, traits: { value: [] }, selfEffect: { uuid: "Compendium.x.Item.aim", name: "Aim" },
    description: { value: "<p>You steady your weapon and pick out one creature you can see as your mark.</p><p>Until the start of your next turn, your ranged Strikes against your mark gain the benefits of your sniper training. @UUID[Compendium.x.Item.aim]{Effect: Aim}</p>" } }, flags: {} };
  const sniperWay = { id: "deed", slug: "way-of-the-sniper", name: "Way of the Sniper", type: "feat", system: { description: { value: "<p><strong>One Shot, One Kill</strong> When you roll Stealth for initiative, your first successful Strike in the encounter deals an additional [[/r 1d6]]{1d6 precision damage}.</p>" } }, flags: {} };
  const deed = { itemId: "deed", label: "One Shot, One Kill", checked: !!armed };
  const strike = {
    type: "strike", ready: true, item: weapon,
    get ammunition() { const n = subs.reduce((a, s) => a + s.quantity, 0); return { compatible: ammo.map((a) => ({ id: a.id })), loaded: subs.map((s) => ({ id: s.id, name: s.name, img: s.img, quantity: s.quantity, max: 1 })), capacity: 1, remaining: 1 - n }; },
  };
  const actor = {
    type: "character", id: "pc", name: "Aaron", flags: {},
    itemTypes: { action: [aim], feat: [sniperWay], effect: effects, ammo, treasure: [], equipment: [], weapon: [weapon] },
    items: { get: (id) => [weapon, aim, sniperWay, ...ammo].find((x) => x.id === id) ?? null },
    synthetics: { toggles: { "strike-damage": { "one-shot-one-kill": deed } } },
    system: { actions: [strike], resources: {} },
    toggleRollOption: async (domain, option, itemId, on) => { deed.checked = !!on; changed(); },
    createEmbeddedDocuments: async (type, data) => {
      await wait();
      if (state.failAim) return [];
      const e = aimEffect(data?.[0]?.system?.rules?.find?.((r) => r.key === "TokenMark")?.uuid ?? null);
      effects.push(e); changed(); return [e];
    },
    getActiveTokens: () => [],
  };
  const state = {
    actor, weapon, ammo, subs, fail, failAim, mark, deed,
    /** PF2e spends the round on the Strike: it stays attached at quantity 0.
     *  Aim stands (SF2e: until the operative's next turn). */
    fire() { const s = subs.find((x) => x.quantity > 0); if (!s) return false; s.quantity -= 1; changed(); return true; },
    /** The operative's next turn: SF2e ends Effect: Aim. */
    endAim() { if (!effects.length) return false; effects.length = 0; changed(); return true; },
    /** The effect as the compendium hands it to fromUuid. */
    aimSource: () => ({ toObject: () => ({ type: "effect", name: "Effect: Aim", system: { slug: "aim", rules: [{ key: "TokenMark", slug: "aim" }] } }) }),
  };
  if (aimed) effects.push(aimEffect(mark.document.uuid));
  const first = ammo.find((a) => a.id === loaded);
  if (first) { first.quantity -= 1; subs.push(sub(first, 1)); }
  return state;
}

/* ── a slayer who can be played ─────────────────────────────────────
   A stand-in PF2e character for the quarry kit (Spectre), mutable the way
   PF2e's is: Mark Quarry as a free action, the effect it writes (with its
   TokenMark) created and deleted through the actor, two trophies and the
   Bloodseeking Blade's arsenal toggle. The preview reads it with the shipped
   kits/read.mjs and presses it with the shipped kits/act.mjs; the kits check
   drives the same object. `targets` is the creatures this user targets
   (a stand-in for `game.user.targets`), `lag` how long PF2e takes to answer,
   `fail` makes it refuse the effect (the card must slide back out). */
export function KIT_SLAYER(art = () => null, { lag = 0, fail = false, marked = false, changed = () => {} } = {}) {
  const wait = () => (lag > 0 ? new Promise((r) => setTimeout(r, lag)) : Promise.resolve());
  /* the rules text is a stand-in for the preview's hovers; a live tooltip reads the item's own */
  const desc = (html) => ({ description: { value: html } });
  const mark = { id: "mq", slug: "mark-quarry", name: "Mark Quarry", type: "action", uuid: "Actor.sp.Item.mq", system: { actionType: { value: "free" }, actions: { value: null }, traits: { value: ["slayer"] }, ...desc("<p><strong>Requirements</strong> You can see the creature.</p><hr /><p>You single out one creature as your quarry. Your slayer abilities that name your quarry apply to it until you mark another or it dies. You can have only one quarry at a time.</p>") }, flags: {} };
  const claim = { id: "ct", slug: "claim-trophy", name: "Claim Trophy", type: "action", uuid: "Actor.sp.Item.ct", system: { actionType: { value: "action" }, actions: { value: 1 }, traits: { value: ["manipulate"] }, ...desc("<p><strong>Requirements</strong> Your quarry died within your reach this round.</p><hr /><p>You take a trophy from your fallen quarry and set it in your case. Note its traits, damage type and tradition; your arsenal draws on them.</p>") }, flags: {} };
  const reinforce = { id: "ra", slug: "reinforce-arsenal", name: "Reinforce Arsenal", type: "action", uuid: "Actor.sp.Item.ra", system: { actionType: { value: "action" }, actions: { value: 2 }, traits: { value: ["concentrate"] }, frequency: { max: 1, value: 1, per: "day" }, ...desc("<p>You tune your signature tool against what your trophies have taught you, choosing a specialized arsenal for the day.</p>") }, flags: {} };
  const bladeItem = { id: "bb", name: "Bloodseeking Blade", type: "feat", system: { ...desc("<p>Your signature tool hungers for your quarry. Choose a specialized arsenal; it shapes how your Strikes against your quarry land.</p>") }, flags: {} };
  const trophy = (id, name, img, traits, damage, tradition) => ({ id, name: `Trophy: ${name}`, type: "treasure", img, system: { description: { value: `<p><strong>Traits:</strong> ${traits}</p><p><strong>Damage Type:</strong> ${damage}</p><p><strong>Tradition:</strong> ${tradition}</p>` } } });
  const treasure = [
    trophy("t1", "The Whispering Shard", art("equipment/consumables/other-consumables/holy-water.webp"), "Undead or Aberration", "Cold or Spirit", "Occult"),
    trophy("t2", "Prophet's Spore-Heart", art("equipment/alchemical-items/alchemical-elixirs/antidote.webp"), "Fungus, Humanoid, Undead", "Bludgeoning, Acid, Poison", "Arcane"),
  ];
  const effects = [];
  let made = 0;
  const effectOf = (d) => {
    const fx = { id: `fx${++made}`, type: "effect", slug: d.system?.slug ?? null, name: d.name, img: d.img, system: d.system ?? {}, flags: d.flags ?? {} };
    fx.getFlag = (scope, key) => fx.flags?.[scope]?.[key];
    fx.delete = async () => { await wait(); effects.splice(effects.indexOf(fx), 1); changed(); };
    return fx;
  };
  const blade = { itemId: "bb", label: "Specialized Arsenal", checked: true, suboptions: [{ value: "fearsome", label: "Fearsome", selected: true }, { value: "shifting", label: "Shifting", selected: false }] };
  const creature = (id, name, img) => ({ id, name, actor: { id: `a-${id}`, name, img }, document: { uuid: `Scene.s.Token.${id}`, name, texture: { src: img } } });
  const goblin = creature("gob", "Goblin Warrior", art("iconics/Fumbus.webp"));
  const ogre = creature("ogre", "Ogre Glutton", art("iconics/Harsk.webp"));
  const actor = {
    type: "character", id: "sp", name: "Spectre", flags: {},
    itemTypes: { action: [mark, claim, reinforce], feat: [bladeItem], effect: effects, ammo: [], treasure, equipment: [], weapon: [] },
    items: { get: (id) => [mark, claim, reinforce, bladeItem, ...treasure, ...effects].find((x) => x.id === id) ?? null },
    synthetics: { toggles: { all: { "bloodseeking-blade-specialized-arsenal": blade } } },
    system: { actions: [], resources: {} },
    toggleRollOption: async (domain, option, itemId, on, sub) => { blade.checked = !!on; for (const s of blade.suboptions) s.selected = s.value === sub; changed(); },
    createEmbeddedDocuments: async (type, data) => {
      await wait();
      if (state.fail) throw new Error("PF2e refused the effect");
      const made = data.map(effectOf);
      effects.push(...made); changed(); return made;
    },
    getActiveTokens: () => [],
  };
  const state = {
    actor, fail, targets: [goblin], creatures: { goblin, ogre },
    /** Who this user targets: none, one, or both creatures. */
    target(n) { state.targets = n === 0 ? [] : n === 2 ? [goblin, ogre] : [goblin]; },
  };
  if (marked) effects.push(effectOf({ name: "Quarry: Goblin Warrior", img: goblin.document.texture.src, system: { slug: "effect-quarry", rules: [{ key: "TokenMark", slug: "quarry", uuid: goblin.document.uuid }] }, flags: { "gluniverse-foundry-modules": { "ph.quarry": { name: "Goblin Warrior", img: goblin.document.texture.src } } } }));
  return state;
}

/**
 * A stand-in PF2e swashbuckler for the preview's played Panache
 * (`?kit=panache`): Hangedman, in the shapes PF2e 8.7 prepares, read by the
 * shipped kits/read.mjs. `lit` is how it starts ("full", "brief" or none).
 * The rolls are what PF2e and the watcher (kits/act.mjs watchKits) would do
 * once the dice land: a bravado success lights Panache (or makes a brief one
 * full), a failure lights it until the end of the next turn, a finisher's
 * damage or its miss spends it and leaves its chat message behind (which is
 * how every client reads why it went out), and `expire` is the brief flame
 * running out with no message at all.
 */
export function KIT_SWASH(art = () => null, { lit = null, changed = () => {} } = {}) {
  const effects = [];
  const messages = [];
  const panache = (brief) => ({ id: "pan-fx", slug: "effect-panache", name: "Effect: Panache", type: "effect", system: { duration: brief ? { value: 1, unit: "rounds", expiry: "turn-end" } : { unit: "unlimited" }, rules: [] }, flags: {} });
  const finisher = { itemId: "fin", label: "Finisher", checked: false, enabled: false, suboptions: [{ value: "confident", label: "Confident", selected: true }, { value: "bleeding", label: "Bleeding", selected: false }] };
  const feat = (id, slug, name, traits = [], actionType = "action", text = "") => ({ id, slug, name, type: "feat", system: { traits: { value: traits }, actionType: { value: actionType }, actions: { value: 1 }, description: { value: text } } });
  /* the finishers' rules as PF2e's compendium words them (Player Core 2), inline syntax and all */
  const CONFIDENT = "<p><strong>Requirements</strong> You have panache.</p><hr /><p>You make an incredibly graceful attack, piercing your foe's defenses. Make a Strike. If it misses, you deal half your @UUID[Compendium.pf2e.classfeatures.Item.Precise Strike]{precise strike} damage to the target. This damage has the same type as your weapon's damage.</p>";
  const BLEEDING = "<p><strong>Requirements</strong> You have panache and are wielding an agile or finesse weapon or unarmed attack that deals slashing or piercing damage.</p><hr /><p>Your blow inflicts profuse bleeding. Make a slashing or piercing Strike. If you hit, the target also takes [[/r (@actor.flags.pf2e.swashbuckler.preciseStrike)d6[persistent,bleed]]]{persistent bleed damage} equal to your precise strike damage.</p>";
  const actor = {
    type: "character", id: "pc", name: "Hangedman", isOwner: true, level: 5,
    flags: { pf2e: { swashbuckler: { preciseStrike: 3 } } },
    itemTypes: { action: [], feat: [feat("pan", "panache", "Panache", [], "passive"), feat("cf", "confident-finisher", "Confident Finisher", ["finisher"], "action", CONFIDENT), feat("bf", "bleeding-finisher", "Bleeding Finisher", ["finisher"], "action", BLEEDING)], effect: effects, ammo: [], treasure: [], equipment: [], weapon: [] },
    synthetics: { toggles: { all: { finisher } } },
    system: { actions: [], resources: {} },
    toggleRollOption: async (domain, option, itemId, on, sub) => { finisher.checked = !!on; if (sub) finisher.suboptions.forEach((s) => { s.selected = s.value === sub; }); changed(); },
  };
  const set = (state) => {
    effects.length = 0;
    if (state) effects.push(panache(state === "brief"));
    finisher.enabled = !!state;
    if (!state) finisher.checked = false;
  };
  const say = (context) => messages.push({ timestamp: Date.now(), speaker: { actor: "pc" }, flags: { pf2e: { context } } });
  set(lit);
  return {
    actor, messages,
    get state() { return effects[0] ? (effects[0].system.duration.unit === "rounds" ? "brief" : "full") : null; },
    /** a bravado check landed: success lights it full, failure brief */
    bravado(success) {
      say({ type: "skill-check", outcome: success ? "success" : "failure", options: ["trait:bravado"] });
      if (success) set("full"); else if (!this.state) set("brief");
      changed();
    },
    /** arm the first finisher (PF2e's toggle) */
    arm() { if (this.state) { finisher.checked = true; changed(); } },
    /** a finisher's Strike: its damage was rolled (hit), or it missed */
    finish(hit) {
      if (!this.state) return false;
      say(hit ? { type: "damage-roll", domains: ["strike-damage"], options: ["finisher", "finisher:confident"] } : { type: "attack-roll", outcome: "failure", options: ["finisher", "finisher:confident"] });
      set(null); changed(); return true;
    },
    /** the brief flame runs out at the end of the turn: no message */
    expire() { if (!this.state) return false; messages.length = 0; set(null); changed(); return true; },
  };
}

/* ── a monk who can be played (DRAFT: the monk's instrument) ──────────
   A stand-in PF2e monk for the monk kit, mutable the way PF2e's is: three
   stances (an action with a self effect each; taking one ends the one held,
   as the stance trait does), Flurry of Blows, the Stunning Blows toggle, a
   focus pool as qi, and a fist whose Strike variants post a message through
   PF2e's own roll callback after `lag` ms. `hits` is how many of the two
   Strikes hit (2, 1 or 0), `letGo` the Strike whose dialog is closed (0 or 1,
   it rolls nothing). The preview reads it with the shipped kits/read.mjs and
   presses it with the shipped kits/act.mjs; the dice wait is the preview's
   stand-in for Dice So Nice. */
export function KIT_MONK(art = () => null, { lag = 0, hits = 2, letGo = null, changed = () => {} } = {}) {
  const wait = () => (lag > 0 ? new Promise((r) => setTimeout(r, lag)) : Promise.resolve());
  /* the rules text a hover reads (paraphrased stand-ins, with the enrichers PF2e writes) */
  const RULES = {
    ti: "<p><strong>Requirements</strong> You are unarmored.</p><hr /><p>You enter the stance of a tiger and can make @UUID[Compendium.pf2e.feat-effects.Item.x]{Tiger Claw} attacks: 1d8 slashing, agile, finesse, nonlethal, unarmed. While in Tiger Stance, when you Step you can move 10 feet if your Speed is at least 20 feet.</p>",
    cr: "<p><strong>Requirements</strong> You are unarmored.</p><hr /><p>You hold your arms like a crane's wings. You gain a +1 circumstance bonus to AC, but the only Strikes you can make are crane wing attacks: 1d6 bludgeoning, agile, finesse, nonlethal, unarmed. While in Crane Stance, reduce the DC for High Jump and Long Jump by 5.</p>",
    mo: "<p><strong>Requirements</strong> You are unarmored and touching the ground.</p><hr /><p>You gain a +4 status bonus to AC and a +2 circumstance bonus to saves against being Shoved or Tripped, your Dexterity modifier to AC is capped at +0, and your Speeds take a –5-foot penalty. You can make falling stone attacks: 1d8 bludgeoning, forceful, nonlethal, unarmed.</p>",
  };
  const stance = (id, slug, name) => ({ id, slug, name, type: "action", uuid: `Actor.pc.Item.${id}`, img: null, flags: {}, description: RULES[id],
    system: { actionType: { value: "action" }, actions: { value: 1 }, traits: { value: ["stance"] }, description: { value: RULES[id] }, selfEffect: { uuid: `Compendium.x.Item.${slug}`, name: `Stance: ${name}` } } });
  const stances = [stance("ti", "tiger-stance", "Tiger Stance"), stance("cr", "crane-stance", "Crane Stance"), stance("mo", "mountain-stance", "Mountain Stance")];
  const flurry = { id: "fl", slug: "flurry-of-blows", name: "Flurry of Blows", type: "action", uuid: "Actor.pc.Item.fl", flags: {}, system: { actionType: { value: "action" }, actions: { value: 1 }, traits: { value: ["flourish", "monk"] } } };
  const effects = [];
  const toggle = { itemId: "sb", label: "Stunning Blows", checked: true };
  let rolled = 0, mid = 0;
  const variant = (i) => ({ label: ["+14", "+10", "+6"][i], roll: async ({ callback } = {}) => {
    const n = rolled++ % 2;
    await wait();
    if (state.letGo === n) return null;
    const outcome = n < state.hits ? "success" : "failure";
    const roll = { total: 20, dice: [{ faces: 20, results: [{ result: 12 }] }] };
    const message = { id: `m${++mid}`, rolls: [roll], speaker: { actor: "pc" }, flags: { pf2e: { context: { type: "attack-roll", outcome, target: { token: "Scene.s.Token.goblin" } } } } };
    await callback?.(roll, outcome, message);
    return roll;
  } });
  const fist = { type: "strike", ready: true, label: "Fist", item: { id: "fist", name: "Fist", category: "unarmed", system: { traits: { value: ["agile", "finesse", "unarmed"] } } }, variants: [0, 1, 2].map(variant) };
  const actor = {
    type: "character", id: "pc", uuid: "Actor.pc", name: "Vital", flags: {}, classDC: { dc: { value: 21 } },
    itemTypes: { action: [flurry, ...stances], feat: [], effect: effects, ammo: [], treasure: [], equipment: [], weapon: [] },
    items: { get: (id) => [flurry, ...stances].find((x) => x.id === id) ?? null },
    synthetics: { toggles: { damage: { "stunning-blows": toggle } } },
    system: { actions: [fist], resources: { focus: { value: 2, max: 3 } } },
    toggleRollOption: async (domain, option, itemId, on) => { await wait(); toggle.checked = !!on; changed(); },
    createEmbeddedDocuments: async (type, data) => {
      await wait();
      if (state.refuse) return [];
      /* a new stance ends the one held */
      effects.length = 0;
      const s = stances.find((x) => x.system.selfEffect.uuid === data?.[0]?.flags?.src) ?? stances[0];
      effects.push({ id: `fx-${s.id}`, type: "effect", slug: `stance-${s.slug}`, sourceId: s.system.selfEffect.uuid, system: { rules: [] }, flags: {} });
      changed();
      return [effects.at(-1)];
    },
    getActiveTokens: () => [],
  };
  const state = {
    actor, stances, effects, toggle, hits, letGo, refuse: false,
    /** a focus spell cast from the sheet, or a Refocus */
    qi(delta) { const f = actor.system.resources.focus; f.value = Math.max(0, Math.min(f.max, f.value + delta)); changed(); },
    /** the Fortitude save PF2e rolls from the Stunning Blows note on the damage
     *  card (an inline check: origin the monk, DC his class DC), as the
     *  creature struck: `fail`, `crit` (a critical failure), `pass`, or
     *  `hidden` (a degree this viewer may not see) */
    save(kind = "fail") {
      const outcome = { fail: "failure", crit: "criticalFailure", pass: "success", hidden: "failure" }[kind] ?? "failure";
      return { id: `s${++mid}`, hidden: kind === "hidden", rolls: [{ total: 15, dice: [{ faces: 20, results: [{ result: 9 }] }] }], speaker: { token: "goblin" },
        flags: { pf2e: { context: { type: "saving-throw", domains: ["fortitude", "saving-throw", "all"], outcome, origin: { actor: "Actor.pc" }, dc: { slug: "monk", value: 21, label: "Monk DC" } } } } };
    },
  };
  /* in Tiger Stance to start */
  effects.push({ id: "fx-ti", type: "effect", slug: "stance-tiger-stance", sourceId: stances[0].system.selfEffect.uuid, system: { rules: [] }, flags: {} });
  return state;
}

/* ── a reaper who can be played ─────────────────────────────────────
   A stand-in PF2e exemplar for the ikons kit and a shifting weapon, mutable
   the way PF2e's is: the divine-spark toggle with its three ikon
   suboptions, Shift Immanence with a once-a-round frequency that PF2e
   spends when the action is used, a transcendence per ikon, and the Black
   Scythe carrying eight captured forms (ph.forms) that `update` changes as
   PF2e would. The preview reads it with the shipped kits/read.mjs and
   presses it with the shipped kits/act.mjs; the kits check drives the same
   object. `lag` is how long PF2e takes to answer, `fail` makes it refuse,
   `changed` is called after every change, as Foundry's update hooks are. */
const REAPER_SUITE = "gluniverse-foundry-modules";
export const REAPER_FORMS = [
  ["scythe", "Black Scythe", "polearm", "d10", "slashing", ["deadly-d10", "trip"]],
  ["greatsword", "Black Greatsword", "sword", "d12", "slashing", ["versatile-p"]],
  ["maul", "Black Maul", "hammer", "d12", "bludgeoning", ["shove"]],
  ["fauchard", "Black Fauchard", "polearm", "d8", "slashing", ["reach", "sweep", "trip"]],
  ["greataxe", "Black Greataxe", "axe", "d12", "slashing", ["sweep"]],
  ["combat-grapnel", "Black Grapnel", "flail", "d6", "piercing", ["grapple", "tethered"]],
  ["lance", "Black Lance", "spear", "d8", "piercing", ["deadly-d8", "jousting-d6"]],
  ["bo-staff", "Blackstaff", "club", "d8", "bludgeoning", ["parry", "reach"]],
];
/* PF2e 8.7's descriptions of the three ikons and their transcendences */
export const REAPER_IKON_TEXT = {
  "barrows-edge": "<p><strong>Usage</strong> melee weapon that deals slashing or piercing damage</p><hr /><p>This blade subtly rattles in its scabbard, as if it wants to be unsheathed so it can consume violence.</p>\n<p><strong>Immanence</strong> The barrow's edge deals 1 additional spirit damage per weapon damage die to a creature it Strikes. If the creature is below half its maximum Hit Points, the weapon deals 3 additional spirit damage per weapon damage dice instead. Barrow's edge rattles more strongly when an enemy below half its maximum Hit Points is within the weapon's reach to let you know a foe is verging closer to death.</p>\n<p><strong>Transcendence—</strong>@UUID[Compendium.pf2e.actionspf2e.Item.vZwa0PZLQvm3X5ME]{Drink of my Foes} <span class=\"action-glyph\">1</span> (healing, transcendence, vitality)</p>\n<p>@Embed[Compendium.pf2e.actionspf2e.Item.vZwa0PZLQvm3X5ME inline]</p>",
  "scar-of-the-survivor": "<p><strong>Usage</strong> imbued in the skin</p><hr /><p>A scar on your body commemorates a time someone tried to end your story and failed—a testament to your resilience and fortitude.</p>\n<p><strong>Immanence</strong> Divine energy spreads outward from your scar, reinforcing your flesh. You gain the benefits of the Diehard feat and a +1 status bonus to Fortitude saving throws.</p>\n<p><strong>Transcendence—</strong>@UUID[Compendium.pf2e.actionspf2e.Item.JdpUaQeNwoVr2VHL]{No Scar but This} <span class=\"action-glyph\">1</span> (concentrate, healing, transcendence, vitality)</p>",
  "victors-wreath": "<p><strong>Usage</strong> worn headwear or belt (typically a sash)</p><hr /><p>This symbol of victory—whether a laurel worn around the head or a medal that hangs from your neck—reminds you and your allies that victory is the only acceptable outcome.</p>\n<p><strong>Immanence</strong> (aura, emotion, mental) You inspire your allies to greater glory. You and all your allies in a 15-foot emanation gain a +1 status bonus to attack rolls.</p>\n<p><strong>Transcendence—</strong>@UUID[Compendium.pf2e.actionspf2e.Item.IEBBHnI7wWRt44KG]{One Moment till Glory} <span class=\"action-glyph\">1</span> (concentrate, emotion, mental, transcendence)</p>",
};
export const REAPER_TRANSCEND_TEXT = [
  "<p><strong>Requirements</strong> Your last action was a successful Strike with the @UUID[Compendium.pf2e.classfeatures.Item.LfgeEJgJdA8WAKV8]{Barrow's Edge}</p><hr /><p><strong>Effect</strong> Your blade glows as it absorbs your foe's vitality. You regain Hit Points equal to half the damage dealt.</p>",
  "<p>Your wounds knit shut with hardly a scratch. You regain @Damage[(ceil(@actor.level/2))d8[healing,vitality]|shortLabel] Hit Points. At 3rd level and every 2 levels thereafter, the healing increases by 1d8.</p>",
  "<p>You rally your allies, carrying them from the brink of disaster to the verge of victory. Each ally in your aura can immediately attempt a new saving throw with a +2 status bonus against one ongoing negative effect or condition currently affecting it that required a save. Use the result of the new save to determine the outcome of the effect, unless the new save would have a worse result than the original save, in which case nothing happens. Each ally can gain this benefit against a given effect only once.</p>\n<p>@UUID[Compendium.pf2e.feat-effects.Item.xHbMPpYEPwI0tmcV]{Effect: One Moment till Glory}</p>",
];
export function KIT_REAPER(art = () => null, { lag = 0, fail = false, spark = "barrows-edge", form = "scythe", changed = () => {} } = {}) {
  const wait = () => (lag > 0 ? new Promise((r) => setTimeout(r, lag)) : Promise.resolve());
  const state = { fail };
  const table = REAPER_FORMS.map(([key, name, group, die, damageType, traits]) => ({ key, name, img: art(`equipment/weapons/${key}.webp`), baseItem: key, group, category: "martial", damage: { dice: 1, die, damageType }, traits, range: null }));
  const now = table.find((f) => f.key === form) ?? table[0];
  const weapon = {
    id: "scythe", name: now.name, type: "weapon", img: now.img, system: { baseItem: now.baseItem, group: now.group, damage: { ...now.damage }, traits: { value: [...now.traits, "magical"] }, usage: { value: "held-in-two-hands" } },
    _source: { system: { traits: { value: [...now.traits, "magical"] } } },
    flags: { [REAPER_SUITE]: { "ph.forms": table, "ph.form": now.key } },
    getFlag(scope, key) { return this.flags[scope]?.[key]; },
    async update(patch) {
      await wait();
      if (state.fail) throw new Error("PF2e refused the update");
      const key = patch[`flags.${REAPER_SUITE}.ph.form`];
      const f = table.find((x) => x.key === key);
      if (f) { this.flags[REAPER_SUITE]["ph.form"] = f.key; this.name = f.name; this.img = f.img; this.system.group = f.group; this.system.damage = { ...f.damage }; }
      changed();
      return this;
    },
  };
  const IKONS = [["barrows-edge", "Barrow's Edge", "equipment/weapons/scythe.webp", "Drink of my Foes"],
    ["scar-of-the-survivor", "Scar of the Survivor", "conditions/wounded.webp", "No Scar but This"],
    ["victors-wreath", "Victor's Wreath", "equipment/other/spellhearts/five-feather-wreath.webp", "One Moment till Glory"]];
  /* PF2e's own descriptions (class features, actions), so the hover and the card read real text */
  const feats = IKONS.map(([slug, name, img], i) => ({ id: `ik${i}`, slug, name, img: art(img), type: "feat", system: { traits: { value: ["ikon"] }, description: { value: REAPER_IKON_TEXT[slug] } } }));
  const shift = { id: "shift", slug: "shift-immanence", name: "Shift Immanence", type: "action", uuid: "Actor.pc.Item.shift", system: { actionType: { value: "action" }, actions: { value: 1 }, traits: { value: [] }, frequency: { value: 1, max: 1, per: "round" } }, flags: {} };
  const transcends = IKONS.map(([, , , name], i) => ({ id: `tr${i}`, slug: name.toLowerCase().replace(/[^a-z]+/g, "-"), name, type: "action", uuid: `Actor.pc.Item.tr${i}`, system: { actionType: { value: "action" }, actions: { value: 1 }, traits: { value: ["transcendence"] }, description: { value: REAPER_TRANSCEND_TEXT[i] } }, flags: { pf2e: { grantedBy: { id: `ik${i}` } } } }));
  const activation = { id: "act", slug: "activation-shift-weapon", name: "Shift Weapon", type: "action", uuid: "Actor.pc.Item.act", system: { actionType: { value: "action" }, actions: { value: 1 }, traits: { value: [] } }, flags: {} };
  const toggle = { itemId: "spark", label: "Divine Spark", checked: true, suboptions: IKONS.map(([value, label]) => ({ value, label, selected: value === spark })) };
  const strike = { type: "strike", ready: true, item: weapon };
  const actor = {
    type: "character", id: "pc", name: "Reaper", flags: {}, level: 5,
    itemTypes: { action: [shift, ...transcends, activation], feat: feats, effect: [], ammo: [], treasure: [], equipment: [], weapon: [weapon] },
    items: { get: (id) => [weapon, shift, activation, ...transcends, ...feats].find((x) => x.id === id) ?? null },
    synthetics: { toggles: { all: { "divine-spark": toggle } } },
    system: { actions: [strike], resources: {} },
    async toggleRollOption(domain, option, itemId, on, sub) {
      await wait();
      if (state.fail) throw new Error("PF2e refused the toggle");
      if (option === "divine-spark" && sub) for (const s of toggle.suboptions) s.selected = s.value === sub;
      changed();
    },
    getActiveTokens: () => [],
  };
  return Object.assign(state, {
    actor, weapon, toggle, shift,
    /** PF2e uses an action: Shift Immanence spends its frequency. */
    use(uuid) { if (uuid === shift.uuid && shift.system.frequency.value > 0) { shift.system.frequency.value -= 1; changed(); } },
    /** A new round: the frequency comes back. */
    round() { shift.system.frequency.value = shift.system.frequency.max; changed(); },
  });
}

/* A stand-in necromancer exemplar for the thralls' dedication tab
   (kits/thralls.mjs): Necromancer Dedication, Create Thrall and Muscle
   Barrier in a focus entry, 2 Focus Points, level 8, and a small world of
   thrall tokens the "GM" makes and takes after `lag` ms. Numbers here are a
   stand-in caster's (spell DC 24, attack +14), never a thrall's: the reader
   derives those. `n` thralls stand at the start, `now` is world time (s). */
export function KIT_NECRO(art = () => null, { lag = 0, n = 0, focus = 2, changed = () => {} } = {}) {
  const wait = () => (lag > 0 ? new Promise((r) => setTimeout(r, lag)) : Promise.resolve());
  const feat = { id: "nd", type: "feat", slug: "necromancer-dedication", name: "Necromancer Dedication", system: { slug: "necromancer-dedication" } };
  const spell = (id, slug, name, time) => ({ id, type: "spell", slug, name, system: { slug, location: { value: "focus" }, time: { value: time } } });
  const create = spell("ct", "create-thrall", "Create Thrall", "1"), barrier = spell("mb", "muscle-barrier", "Muscle Barrier", "2");
  const world = { now: 600, tokens: [], seq: 0, log: [], rolls: [] };
  const entry = {
    id: "focus", type: "spellcastingEntry", tradition: "occult",
    statistic: { dc: { value: 24 }, check: { mod: 14, async roll(o = {}) { world.log.push(`spell attack: ${o.label} ${o.modifiers?.length ? "with MAP" : ""}`.trim()); world.rolls.push(o); } } },
    async cast(s, o = {}) { world.log.push(`entry.cast(${s.name}, rank ${o.rank ?? "?"})`); if (s === barrier) { actor.system.resources.focus.value = Math.max(0, actor.system.resources.focus.value - 1); changed(); } },
  };
  const token = { id: "reaper-token", name: "Reaper", parent: { id: "scene" }, x: 700, y: 300, object: { center: { x: 725, y: 325 } } };
  const actor = {
    type: "character", id: "necro", uuid: "Actor.necro", name: "Reaper", level: 8, flags: {},
    items: { contents: [feat, create, barrier, entry], get: (id) => [feat, create, barrier, entry].find((x) => x.id === id) ?? null },
    spellcasting: [entry],
    system: { resources: { focus: { value: focus, max: 2 } } },
    getActiveTokens: () => [token],
  };
  const raiseAt = (x, y, via, size = "med") => { world.seq += 1; world.tokens.push({ id: `th${world.seq}`, name: "Thrall (Reaper)", x, y, flag: { owner: actor.uuid, at: world.now, until: world.now + 60, via, size } }); };
  for (let i = 0; i < n; i++) { raiseAt(775 + i * 50, 275, i ? "spell" : "ded", i ? "sm" : "med"); world.tokens[i].flag.at -= 12 * (i + 1); world.tokens[i].flag.until -= 12 * (i + 1); }
  return {
    actor, token, world, entry,
    /** The GM's answer to a raise, after `lag`. */
    async raise(p) { await wait(); raiseAt(p.x - 25, p.y - 25, p.via, p.size); changed(); },
    /** The GM's answer to Muscle Barrier: the thrall is gone. */
    async spend(p) { await wait(); world.tokens = world.tokens.filter((x) => x.id !== p.token); changed(); },
    /** World time moves on (a round is 6 s); a thrall whose minute is over is swept. */
    tick(s = 6) { world.now += s; world.tokens = world.tokens.filter((x) => x.flag.until > world.now); changed(); },
  };
}

/* The Medic (medic.mjs), built by the shipped reader from stand-in actors:
   Valeros, an expert medic with Medic Dedication, and the party, one of them
   immune to his Battle Medicine. `state` is the target: ready (Ezren),
   immune (Kyra), bypass (Kyra, with Medic Dedication's daily use left), none,
   ff (Ezren, with Flatfinder deciding the healing: its competence table).
   treat, visit and notools add Treat Condition: Valeros holds the
   feat, and Kyra is sickened 2, Ezren enfeebled 1 and Merisiel clumsy 1;
   visit is the 2-action Doctor's Visitation armed (the host's state, set
   here), notools the same without healer's tools. */
export const MEDIC_MODEL = (art, state = "ready") => {
  const tc = ["treat", "visit", "notools"].includes(state);
  const feat = (id, slug, o = {}) => ({ id, type: "feat", slug, name: slug, system: { slug, actionType: { value: o.action ? "action" : "passive" }, actions: { value: o.action ? o.action : null } } });
  const cond = (slug, name, value) => ({ id: `c-${slug}`, type: "condition", slug, name: `${name} ${value}`, value, system: { slug, value: { value } } });
  const immune = (healer) => ({ id: "imm", type: "effect", slug: "effect-battle-medicine-immunity", flags: { "gluniverse-foundry-modules": { "med.immunity": { healer } } }, system: {} });
  const pc = (id, name, img, effects = [], items = [], conds = []) => ({ id, name, img, type: "character", items: [...items, ...effects, ...conds], itemTypes: { effect: effects, condition: conds } });
  const tools = { id: "ht", type: "equipment", slug: "healers-toolkit-expanded", system: { slug: "healers-toolkit-expanded", equipped: { carryType: "worn" } } };
  const healer = { ...pc("valeros", "Valeros", art("iconics/Valeros.webp"), [], [feat("bm", "battle-medicine", { action: 1 }), ...(state === "immune" ? [] : [feat("md", "medic-dedication")]), feat("dv", "doctors-visitation", { action: 1 }), ...(tc ? [feat("tc", "treat-condition", { action: 2 })] : []), ...(tc && state !== "notools" ? [tools] : [])]), level: 5, skills: { medicine: { rank: 2, mod: 12 } } };
  const party = [pc("kyra", "Kyra", art("iconics/Kyra.webp"), [immune("valeros")], [], tc ? [cond("sickened", "Sickened", 2)] : []), { ...pc("ezren", "Ezren", art("iconics/Ezren.webp"), [], [feat("rh", "robust-health")], tc ? [cond("enfeebled", "Enfeebled", 1)] : []), synthetics: { modifiers: { "healing-received": [() => ({ label: "Robust Health", type: "circumstance", modifier: 5 })] } } }, pc("merisiel", "Merisiel", art("iconics/Merisiel.webp"), [{ id: "tw", type: "effect", slug: "effect-treat-wounds-immunity", system: {} }], [], tc ? [cond("clumsy", "Clumsy", 1)] : [])];
  const target = { ready: party[1], immune: party[0], bypass: party[0], ff: party[1], none: null, treat: party[1], visit: party[1], notools: party[1] }[state] ?? null;
  const m = medicOf(healer, { party, target, flatfinder: state === "ff", suite: "gluniverse-foundry-modules" });
  return state === "visit" && m ? { ...m, visitArmed: true } : m;
};

/* ── a thaumaturge who can be played (the thaumaturge's kit) ────
   A stand-in for Spectre (level 8 Kitsune; `level` 9 brings Intensify
   Vulnerability), mutable the way PF2e and the pf2e-thaum-vuln module make
   him: Exploit Vulnerability as an action once a round, the module's own
   road (`api.exploitVuln`: the check's message, then by `result` Personal
   Antithesis at once, a success's choice window (`dialog`, closed by
   `choose(mode)` or `closeDialog()`), Off-Guard on a critical failure, or
   a cancelled check dialog that throws and posts nothing), the mirror
   implement (worn) and the Spectral Dagger (worn; conjured by its feat),
   Implement's Empowerment's toggle, Mirror's Reflection and its adept
   Shatter. `gm` false is a world with no GM online; `module` false one
   without the module. The preview reads it with the shipped kits/read.mjs
   and presses it with the shipped kits/act.mjs; the kits check drives the
   same object. Nothing here is the live character's data: the rules text
   is a stand-in. */
export function KIT_THAUM(art = () => null, { lag = 0, result = "success", held = "mirror", up = null, level = 8, reflected = false, intense = null, spent = false, changed = () => {} } = {}) {
  const wait = (ms = lag) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());
  const desc = (html) => ({ description: { value: html } });
  const action = (id, slug, name, cost, html, extra = {}) => ({ id, slug, name, type: "action", uuid: `Actor.th.Item.${id}`, img: null,
    system: { actionType: { value: cost === "f" ? "free" : "action" }, actions: { value: cost === "f" ? null : cost }, traits: { value: [] }, ...desc(html), ...(extra.system ?? {}) }, flags: extra.flags ?? {},
    update: async (u) => { await wait(); if ("system.frequency.value" in u) item(id).system.frequency.value = u["system.frequency.value"]; changed(); } });
  const feat = (id, slug, name, html, extra = {}) => ({ id, slug, name, type: "feat", uuid: `Actor.th.Item.${id}`, system: { actionType: { value: extra.cost ? "action" : "passive" }, actions: { value: extra.cost ?? null }, traits: { value: [] }, ...desc(html) }, flags: {} });
  const ev = action("ev", "exploit-vulnerability", "Exploit Vulnerability", 1,
    "<p><strong>Frequency</strong> once per round</p><p><strong>Requirements</strong> You are holding your implement.</p><hr /><p>You scour your experiences and learning to identify something that might repel your foe. You retrieve an object from your esoterica with the appropriate supernatural qualities, then use your implement to stoke it to life. Attempt an Esoteric Lore check against a standard DC for the creature's level. On a success you can choose Mortal Weakness or Personal Antithesis; on a failure, Personal Antithesis.</p>",
    { system: { frequency: { max: 1, value: spent ? 0 : 1, per: "round" }, traits: { value: ["esoterica", "manipulate", "thaumaturge"] } } });
  const refl = action("mr", "mirrors-reflection", "Mirror's Reflection", 1,
    "<p><strong>Requirements</strong> You're holding your mirror implement.</p><hr /><p>You reflect yourself into a space within 15 feet that you can see. Until the start of your next turn you occupy both spaces; anything that targets or affects either space affects you. If you move, you choose which space you move from and the other reflection ends.</p>");
  const intens = level >= 9 ? action("iv", "intensify-vulnerability", "Intensify Vulnerability", 1,
    "<p><strong>Frequency</strong> once per round</p><p><strong>Requirements</strong> You're benefiting from Exploit Vulnerability and holding an implement.</p><hr /><p>You focus your implement's power on the creature you exploit. You gain the intensified benefit of the implement you hold until the start of your next turn.</p>",
    { system: { frequency: { max: 1, value: 1, per: "round" } } }) : null;
  const conjure = feat("sdf", "spectral-dagger", "Spectral Dagger", "<p>By touching the splinter of finality in your neck, you conjure a Spectral Dagger into your hand. It acts like a +1 ghost touch dagger, and each successful Strike with it deals 1 additional spirit damage (1d6 on a critical hit). If it ever leaves your hand it vanishes.</p>", { cost: 1 });
  const feats = [
    feat("evf", "exploit-vulnerability", "Exploit Vulnerability", "<p>You gain the Exploit Vulnerability action.</p>"),
    feat("mif", "mirror", "Mirror", "<p>A mirror reflects images of the world, and you can use it to project an image of yourself as though you are in two places at once.</p>"),
    feat("wpf", "weapon", "Weapon", "<p>Your implement is a one-handed weapon; you can use it to interrupt a foe's actions.</p>"),
    feat("amb", "adept-benefit-mirror", "Adept Benefit (Mirror)", "<p>When an enemy adjacent to one of your spaces damages you while your reflection stands, you can explode that self as a free action, dealing slashing damage equal to 2 + half your level (or the triggering damage, if lower) to every creature within 5 feet of it. The other space is the real you.</p>"),
    feat("ime", "implements-empowerment", "Implement's Empowerment", "<p>While you hold an implement, your Strikes deal 2 additional damage per weapon damage die.</p>"),
    conjure,
  ];
  const carry = (it, on) => { it.system.equipped.carryType = on ? "held" : "worn"; it.system.equipped.handsHeld = on ? 1 : 0; };
  const mirror = { id: "mir", slug: "mirror-implement", name: "Mirror Implement", type: "equipment", img: art("equipment/held-items/mirror-implement.webp") ?? null, system: { equipped: { carryType: "worn", handsHeld: 0 }, traits: { value: [], otherTags: ["thaumaturge-implement"] }, rules: [{ key: "RollOption", option: "implement-held" }, { key: "RollOption", option: "implement:mirror:equipped" }] }, flags: { pf2e: { grantedBy: { id: "mif" } } } };
  const dagger = { id: "sd", slug: "spectral-dagger", name: "Spectral Dagger", type: "weapon", img: art("equipment/weapons/dagger.webp") ?? null, system: { equipped: { carryType: "worn", handsHeld: 0 }, traits: { value: ["agile", "finesse"] }, rules: [] }, flags: { pf2e: { grantedBy: { id: "sdf" } } } };
  if (held === "mirror" || held === "both") carry(mirror, true);
  if (held === "weapon" || held === "both") carry(dagger, true);
  const effects = [];
  let made = 0;
  const effectOf = (d) => {
    const fx = { id: `tfx${++made}`, type: "effect", slug: d.system?.slug ?? null, name: d.name, img: d.img ?? null, sourceId: d.sourceId ?? null, system: d.system ?? {}, flags: d.flags ?? {} };
    fx.getFlag = (scope, key) => fx.flags?.[scope]?.[key];
    fx.delete = async () => { await wait(); const i = effects.indexOf(fx); if (i >= 0) effects.splice(i, 1); changed(); };
    return fx;
  };
  const empower = { itemId: "ime", label: "Implement's Empowerment", checked: true };
  const creature = (id, name, img) => ({ id, name, actor: { id: `a-${id}`, name, img, signature: id, level: 8,
    attributes: { weaknesses: [{ type: "fire", value: 10 }, { type: "cold", value: 5 }], resistances: [{ type: "physical", value: 3 }], immunities: [{ type: "poison" }] } }, document: { uuid: `Scene.s.Token.${id}`, name, texture: { src: img } } });
  const ghoul = creature("gh", "Ghoul Stalker", art("iconics/Harsk.webp"));
  const wight = creature("wt", "Barrow Wight", art("iconics/Fumbus.webp"));
  const own = { id: "spectre", document: { uuid: "Scene.s.Token.spectre", x: 500, y: 500, getFlag: () => null }, control: () => true, actor: null };
  const messages = [];
  const MW = "Compendium.pf2e-thaum-vuln.thaumaturge-effects.Item.N0jy0FFGS7ViTvs9", PA = "Compendium.pf2e-thaum-vuln.thaumaturge-effects.Item.EGY7Rxcxwv1aEyHL", OG = "Compendium.pf2e-thaum-vuln.thaumaturge-effects.Item.Xuwb7a6jCWkFS0lI";
  const all = () => [ev, refl, ...(intens ? [intens] : []), ...feats, mirror, dagger, ...effects];
  const item = (id) => all().find((x) => x.id === id) ?? null;
  const actor = {
    type: "character", id: "th", name: "Spectre", uuid: "Actor.th", level, isOwner: true, signature: "th",
    skills: { "esoteric-lore": { check: { async roll(options) {
      state.lastRoll = options;
      await wait();
      if (state.result === "cancel") return null;
      const roll = { degreeOfSuccess: { crit: 0, failure: 1, success: 2, critical: 3 }[state.result] };
      await options.callback?.(roll, state.result, { isContentVisible: !state.blind });
      return roll;
    } } } },
    flags: { pf2e: { thaumaturge: { weaponImplement: "sd" } }, "pf2e-thaum-vuln": {} },
    itemTypes: { action: [ev, refl, ...(intens ? [intens] : [])], feat: feats, effect: effects, ammo: [], treasure: [], equipment: [mirror], weapon: [dagger] },
    items: { get: item },
    synthetics: { toggles: { all: { "implements-empowerment": empower } } },
    system: { actions: [], resources: {}, details: { level: { value: level } } },
    toggleRollOption: async (domain, option, itemId, on) => { await wait(); empower.checked = !!on; changed(); },
    changeCarryType: async (it, { carryType }) => { await wait(); carry(it, carryType === "held"); changed(); },
    createEmbeddedDocuments: async (type, data) => { await wait(); const out = data.map(effectOf); effects.push(...out); changed(); return out; },
    getActiveTokens: () => [own],
  };
  own.actor = actor;
  const clearEv = () => { for (const e of [...effects]) if ([MW, PA].includes(e.sourceId) || e.getFlag("gluniverse-foundry-modules", "ph.exploit")) effects.splice(effects.indexOf(e), 1); delete actor.flags["pf2e-thaum-vuln"].EVMode; delete actor.flags["pf2e-thaum-vuln"].EVValue; };
  const writeEv = (mode, target) => {
    clearEv();
    const mortal = mode === "mortal-weakness";
    const rules = [{ key: "TokenMark", slug: "exploit-vulnerability", uuid: target.document.uuid }, ...(mortal ? [{ key: "AdjustStrike", slug: "mortal-weakness-fire", value: "fire", property: "traits" }] : [])];
    effects.push(effectOf({ name: mortal ? "Mortal Weakness" : "Personal Antithesis", sourceId: mortal ? MW : PA, system: { slug: mortal ? "exploit-mortal-weakness" : "exploit-personal-antithesis", rules } }));
    Object.assign(actor.flags["pf2e-thaum-vuln"], { activeEV: true, EVMode: mode, EVValue: mortal ? 10 : Math.floor(level / 2) + 2, primaryEVTarget: target.actor.id });
  };
  const state = {
    actor, ev, mirror, dagger, empower, messages, own, result, targets: [ghoul], creatures: { ghoul, wight },
    dialog: null,
    target(n) { state.targets = n === 0 ? [] : n === 2 ? [ghoul, wight] : n === 3 ? [wight] : [ghoul]; },
    /** the module's api, as `game.pf2eThaumVuln` holds it */
    api: {
      async exploitVuln() {
        const tg = state.targets[0];
        await wait();
        if (state.result === "cancel") throw new Error("PF2e's check dialog was closed");
        /* the server stamps the time; a player's clock may run ahead of it */
        messages.push({ id: `ev${messages.length}`, timestamp: Date.now() - 5000, actor: { id: "th" }, flags: { pf2e: { context: { type: "skill-check", dc: { slug: "exploit-vulnerability" } } } } });
        clearEv();
        changed();
        await wait();
        if (state.result === "failure") { writeEv("personal-antithesis", tg); changed(); }
        else if (state.result === "crit") { effects.push(effectOf({ name: "Off-Guard (EV Critical Failure)", sourceId: OG, system: { slug: "off-guard-ev", rules: [] } })); changed(); }
        else state.dialog = { target: tg, crit: state.result === "critical" };
      },
      async intensifyImplement() { await wait(); effects.push(effectOf({ name: "Intensify Vulnerability (Weapon)", system: { slug: "intensify-vulnerability-weapon", rules: [] } })); changed(); },
    },
    /** the module's choice window: a mode chosen, or closed with none */
    async choose(mode, ms) { const d = state.dialog; if (!d) return false; state.dialog = null; await wait(ms); writeEv(mode, d.target); changed(); return true; },
    closeDialog() { state.dialog = null; },
    /** the GM's half of Mirror's Reflection, as installMirror writes it */
    async reflect(x, y) { effects.push(effectOf({ name: "Mirror's Reflection", system: { slug: "effect-mirrors-reflection", rules: [] }, flags: { "gluniverse-foundry-modules": { "ph.reflection": { token: "Scene.s.Token.refl" } } } })); state.reflectedAt = { x, y }; changed(); },
    async endReflection({ swap = false } = {}) { for (const e of effects.filter((e) => e.flags?.["gluniverse-foundry-modules"]?.["ph.reflection"])) effects.splice(effects.indexOf(e), 1); state.lastEnd = { swap }; if (swap && state.reflectedAt) Object.assign(own.document, state.reflectedAt); changed(); },
    /** a new round: the once-a-round uses come back, the reflection and the
     *  mirror's intensify end (the start of Spectre's turn) */
    newRound() {
      ev.system.frequency.value = 1; if (intens) intens.system.frequency.value = 1;
      for (const e of [...effects]) if (e.flags?.["gluniverse-foundry-modules"]?.["ph.reflection"] || /^intensify-vulnerability-/.test(e.slug ?? "") || e.sourceId === OG || e.slug === "exploit-off-guard") effects.splice(effects.indexOf(e), 1);
      changed();
    },
    /** Exploit Vulnerability ends (the creature dies, a new one is chosen elsewhere) */
    lapse() { clearEv(); changed(); },
    /** put the implement away (the sheet) */
    stow(key) { carry(key === "mirror" ? mirror : dagger, false); changed(); },
  };
  if (up) writeEv(up === "anti" ? "personal-antithesis" : "mortal-weakness", ghoul);
  if (reflected) effects.push(effectOf({ name: "Mirror's Reflection", system: { slug: "effect-mirrors-reflection", rules: [] }, flags: { "gluniverse-foundry-modules": { "ph.reflection": { token: "Scene.s.Token.refl" } } } }));
  if (intense === "mirror") effects.push(effectOf({ name: "Intensify Vulnerability (Mirror)", system: { slug: "intensify-vulnerability-mirror", rules: [] }, flags: { "gluniverse-foundry-modules": { "ph.intensify": "mirror" } } }));
  if (intense === "weapon") effects.push(effectOf({ name: "Intensify Vulnerability (Weapon)", system: { slug: "intensify-vulnerability-weapon", rules: [] } }));
  return state;
}
