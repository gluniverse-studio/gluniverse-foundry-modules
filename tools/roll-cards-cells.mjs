/**
 * tools/roll-cards-cells.mjs — the Roll Card gallery's cells, as views: what
 * `tools/roll-cards-preview.mjs` draws and `tools/stream-check.mjs` measures.
 *
 * The PF2e cells are Chat Cards' captured world read as the stream login (`roll-cards-fixtures.mjs`
 * through the shipped `readStreamCard`), so a cell shows what the live card would. A card with its
 * damage or saves folded in is folded by the shipped `foldDamage`. The typed-line and Daggerheart
 * cells are the older models those readers still build, through the shipped `fromLegacy`. Art is
 * PF2e's own, linked under `.preview/systems/pf2e` (never copied).
 */

import { streamFixtures } from "./roll-cards-fixtures.mjs";
import { readStreamCard } from "../scripts/features/stream-cards/pf2e/read-card.mjs";
import { capRows, foldDamage, fromLegacy } from "../scripts/features/stream-cards/cards/view-model.mjs";

const SYS = "/.preview/systems/pf2e/icons/";
const ART = {
  Valeros: SYS + "iconics/portraits/valeros.webp",
  Ezren: SYS + "iconics/portraits/ezren.webp",
  Kyra: SYS + "iconics/portraits/kyra.webp",
  "Goblin Warrior 1": SYS + "ancestries/goblin.webp",
  "Goblin Warrior 2": SYS + "ancestries/goblin.webp",
  "Goblin Pyro": SYS + "ancestries/goblin.webp",
  "Skeleton Guard": SYS + "ancestries/skeleton.webp"
};

function views() {
  const out = {};
  for (const f of streamFixtures()) {
    const d = f.snapshot.derived;
    const art = ART[f.alias];
    if (art && d.actor) d.actor.img = art;
    if (art && d.token) d.token.textureSrc = art;
    out[f.id] = { f, view: readStreamCard(f.snapshot, f.env), pending: readStreamCard(f.snapshot, f.env, { pending: true }) };
  }
  return out;
}

const legacyText = (name, player, img, style, body, runs = null) => ({
  id: `text-${style}`, kind: "text", visibility: "public", actor: { name, isNpc: false, img, imgKind: "portrait" }, player: player ? { name: player } : null,
  action: { labelKey: { speech: "Says", emote: "Emotes", thought: "Thinks", narration: "Narration", ooc: "OutOfCharacter" }[style] },
  text: { style, body, runs }
});
const dh = (name, player, img, out, hope, fear, extra = {}) => ({
  id: `dh-${out}`, kind: "check", visibility: "public", actor: { name, isNpc: false, img, imgKind: "portrait" }, player: { name: player },
  tone: out === "crit" ? "crit-success" : out === "none" ? "none" : out,
  action: { label: "Agility", sub: "Sneak past" },
  roll: { total: hope + fear + 2, outcomeKey: { hope: "WithHope", fear: "WithFear", crit: "Critical", none: null }[out], dc: 14, dcVisible: true },
  duality: { hope, fear, hopeDie: "d12", fearDie: "d12", out },
  ...extra
});

/** Every cell: `{ id, caption, view }`, or `{ id, caption, status }` for a status card. */
export function galleryCells() {
  const v = views();
  const get = (id) => v[id]?.view;
  const fireball = get("p3tkuar0K7zV2mo2");
  const fireballDamage = get("9qy3EHuE2nXrgWnr");
  const crowd = (() => {
    const rows = [...fireballDamage.rows];
    for (let i = 3; i <= 7; i++) rows.push({ ...rows[i % 2], key: `g${i}`, name: `Goblin Warrior ${i}` });
    return { ...foldDamage(fireball, fireballDamage), key: "crowd", ...capRows(rows) };
  })();

  return [
    { id: "crit-fold", caption: "Strike, critical hit, its damage folded in", view: foldDamage(get("fivjUpIuWbv2596R"), get("glmXjYt7eI7oFLXb")) },
    { id: "pending", caption: "The same Strike while its die tumbles", view: v.fivjUpIuWbv2596R.pending },
    { id: "hit", caption: "Hit at MAP −10", view: get("2d09qZ4vaVQog2Hi") },
    { id: "miss", caption: "Miss", view: get("S2I5V7WWTipvShKf") },
    { id: "npc-fumble", caption: "A creature's critical miss (no natural shown)", view: get("u1JQeJAY0y5QtWTK") },
    { id: "cast-waiting", caption: "Fireball cast, saves still to come", view: { ...fireball, rows: fireball.rows.map((r) => ({ ...r, state: "waiting", degree: null, total: null })) } },
    { id: "cast-fold", caption: "Fireball with every save and its damage", view: foldDamage(fireball, fireballDamage) },
    { id: "crowd", caption: "Seven targets: four rows and the count", view: crowd },
    { id: "spell-attack", caption: "A cantrip's spell attack", view: get("U9lsVIRJgQkPZRO4") },
    { id: "heal", caption: "Heal, folded into its cast", view: foldDamage(get("7eFT3iiTuNUxUmF5"), get("wdPKfMIasccfmHo2")) },
    { id: "skill", caption: "Demoralize, success", view: get("dXSv1w2fL0G0seHt") },
    { id: "save-crit", caption: "A Will save, critical success", view: get("HTprfIZfoznQMTEr") },
    { id: "late-save", caption: "A save that came after its cast had gone", view: get("Xs3R3rABEZMp4iCg") },
    { id: "blind", caption: "A player's own blind roll", view: get("pJA0ZffIZ78B0zPg") },
    { id: "initiative", caption: "Initiative: no Degree", view: get("8cFyICzX0ogDoYzh") },
    { id: "action", caption: "An action from a sheet", view: get("l32vBjH27xNRg7xV") },
    {
      id: "noart", caption: "No art, the longest name", view: {
        ...get("urOMnZA4Fe1nfiCw"), key: "noart",
        who: { ...get("urOMnZA4Fe1nfiCw").who, name: "Wren of Hollow Oak", player: "Pim", img: null }
      }
    },
    { id: "roll", caption: "A plain roll", view: fromLegacy({ id: "roll", kind: "roll", visibility: "public", actor: { name: "Ezren", img: ART.Ezren }, player: { name: "Tee" }, action: { labelKey: "PlainRoll", sub: "4, 6" }, roll: { total: 13, formula: "2d6+3", natural: null } }) },
    { id: "speech", caption: "Speech with an aside", view: fromLegacy(legacyText("Kyra", "Pim", ART.Kyra, "speech", "Stay behind me, the light holds. raises the shield Now!", [{ text: "Stay behind me, the light holds." }, { text: "raises the shield", aside: true, closes: true, opens: true }, { text: "Now!" }])) },
    { id: "emote", caption: "An emote", view: fromLegacy(legacyText("Valeros", "Mint", ART.Valeros, "emote", "leans on the longsword and laughs.")) },
    { id: "thought", caption: "A thought", view: fromLegacy(legacyText("Ezren", "Tee", ART.Ezren, "thought", "If the pyro lights that oil, we are all done for.")) },
    { id: "narration", caption: "Narration", view: fromLegacy(legacyText("Narrator", null, null, "narration", "The archive doors groan open.")) },
    { id: "dh-hope", caption: "Daggerheart: with Hope", view: fromLegacy(dh("Seri Valen", "Mint", ART.Valeros, "hope", 9, 4)) },
    { id: "dh-fear", caption: "Daggerheart: with Fear, the GM took it", view: fromLegacy(dh("Bram Holt", "Tee", ART.Ezren, "fear", 3, 11, { chips: [{ id: "fear", labelKey: "PlusFear" }] })) },
    { id: "dh-crit", caption: "Daggerheart: critical", view: fromLegacy(dh("Jo", "Pim", ART.Kyra, "crit", 7, 7, { fx: "gold", damage: { total: 19, crit: true, critKey: "CritMax", parts: [{ type: "magical", icon: "wand-sparkles", amount: 19 }] } })) },
    { id: "status-npc", caption: "Status: conditions arriving on a creature", status: { key: "gob", actor: { name: "Goblin Pyro", isNpc: true, img: ART["Goblin Pyro"], imgKind: "portrait", focus: null }, changes: [{ id: "off-guard", slug: "off-guard", name: "Off-Guard", kind: "condition", img: null, value: null, direction: "gained" }, { id: "frightened", slug: "frightened", name: "Frightened", kind: "condition", img: null, value: 2, direction: "gained" }] } },
    { id: "status-clear", caption: "Status: easing and ending", status: { key: "val", actor: { name: "Valeros", isNpc: false, img: ART.Valeros, imgKind: "portrait", focus: null }, changes: [{ id: "frightened", slug: "frightened", name: "Frightened", kind: "condition", img: null, value: 1, direction: "lowered", eased: true }, { id: "prone", slug: "prone", name: "Prone", kind: "condition", img: null, value: null, direction: "lost", eased: true }] } }
  ].filter((c) => c.status || c.view);
}
