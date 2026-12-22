/**
 * tools/chat-cards-check.mjs — consistency check for Chat Cards.
 *
 *   node tools/chat-cards-check.mjs
 *
 * Everything here fails silently in a live world. A Degree drawn for a viewer PF2e would not show
 * it to tells a player the hidden DC's answer; a natural printed beside a total whose breakdown
 * PF2e hides hands them the NPC's modifier by subtraction; a halved row that rounds the total
 * rather than each instance prints a number that is not what Apply takes; a whispered card that
 * joins a Turn Group hides under a public header; a save that does not link to its cast leaves
 * the area's row "pending" forever. The reader (`read.mjs`), the roll reader (`rolls.mjs`) and the
 * relations (`groups.mjs`) are pure, so they are driven here against real PF2e 8.7.2 messages
 * (tools/fixtures/chat-cards/, captured from a live world as the GM and as a player).
 *
 * Merging fails as quietly: a merged roll that sums two instances of one type into two instances
 * applies a resistance twice; one that keeps both persistent formulas burns twice; a merged card
 * that keeps a source's critical paints the whole sum gold; a Split that loses a source deletes a
 * roll from the log. The merge (`merge.mjs`) is pure too, and is driven on Valeros's two real
 * damage rolls (a Hit and a Critical Hit with one longsword: Double Slice's shape).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resultAdjustment, readCheck, readDamage, flavorParts } from "../scripts/features/chat-cards/rolls.mjs";
import { borrowedContext, degreeSteps, headingOf, readCard, rowAmount, saveFacts } from "../scripts/features/chat-cards/read.mjs";
import { areaLinks, isTakeover, summarize, turnGroups } from "../scripts/features/chat-cards/groups.mjs";
import { BASIC_SAVE_MULTIPLIER, DAMAGE_TYPES, DEGREES, FLAGS, PREFIX, SETTINGS, ownFlag } from "../scripts/features/chat-cards/constants.mjs";
import { DAMAGE_ONLY_COLORS, MATERIAL_COLORS } from "../scripts/features/pf2e-aoe/render/look.mjs";
import { expectedValue, mergeConflict, mergeOffer, mergeRolls, mergeable, mergedMessageData, rollNotesOf, sourcesOf, splitData, targetKeys, TOOLBELT_ID } from "../scripts/features/chat-cards/merge.mjs";
import { renderCard } from "../scripts/features/chat-cards/render.mjs";
import { SUITE_ID } from "../scripts/core/const.mjs";
import { adjustedDegree, damagePartsOf, decisiveOf, modifiersOf, stackSum, traitsIn, worthBreaking } from "../scripts/features/chat-cards/working.mjs";
import { CREATION_FLAGS, dcSnapshot } from "../scripts/core/pf2e-message-flags.mjs";
import { SHORT_MODS } from "../scripts/features/chat-cards/constants.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (p) => readFileSync(ROOT + p, "utf8").replace(/\r\n/g, "\n");
const problems = [];
let passed = 0;
const ok = (cond, msg) => { if (cond) passed++; else problems.push(msg); };
const eq = (a, b, msg) => ok(Object.is(a, b) || JSON.stringify(a) === JSON.stringify(b), `${msg}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);

const GM = JSON.parse(read("tools/fixtures/chat-cards/pf2e-8.7.2-gm.json"));
const PLAYER = JSON.parse(read("tools/fixtures/chat-cards/pf2e-8.7.2-player.json"));
const APPLIED = JSON.parse(read("tools/fixtures/chat-cards/pf2e-8.7.2-applied.json"));
const pick = (x) => [x.taken, x.tone, x.reasons.map((r) => r.category)];
const LANG_CC = JSON.parse(read("lang/chat-cards.en.json"));
const byId = (set, id) => set.messages.find((m) => m.id === id)?.raw;
const users = { "8UB9mKQki6GwgMyL": { name: "Gamemaster", isGM: true } };
for (const m of PLAYER.messages) if (m.raw.author && !users[m.raw.author]) users[m.raw.author] = { name: "Player", isGM: false };

const VIEW = {
  gm: { id: "8UB9mKQki6GwgMyL", isGM: true, truth: true, metagame: { results: true, dcs: false, breakdowns: false } },
  stream: { id: "stream", isGM: true, truth: false, metagame: { results: true, dcs: false, breakdowns: false } },
  player: { id: "player", isGM: false, truth: false, metagame: { results: true, dcs: false, breakdowns: false } },
  playerNoResults: { id: "player", isGM: false, truth: false, metagame: { results: false, dcs: false, breakdowns: false } }
};

/* ── the roll reader, against PF2e's stored rolls ─────────────────────── */

{
  const strike = byId(GM, "fivjUpIuWbv2596R");
  const c = readCheck(strike.rolls[0]);
  eq([c.natural, c.modifier, c.total, c.degree], [18, 16, 34, 3], "Valeros's Strike reads nat 18 + 16 = 34, critical");
  const crit = readDamage(byId(GM, "glmXjYt7eI7oFLXb").rolls[0]);
  eq([crit.total, crit.instances.length, crit.instances[0].type, crit.instances[0].dice.map((d) => d.result)], [26, 1, "slashing", [3, 6]],
    "critical damage reads 26 slashing with its two d8 faces");
  const fire = readDamage(byId(GM, "9qy3EHuE2nXrgWnr").rolls[0]);
  eq([fire.total, fire.instances[0].type, fire.instances[0].dice.length], [23, "fire", 6], "Fireball reads 23 fire on six d6");
  const heal = readDamage(byId(GM, "wdPKfMIasccfmHo2").rolls[0]);
  ok(heal.healing === true && heal.instances[0].type === "vitality", "Heal's [healing,vitality] roll reads as healing, typed vitality");
  ok(fire.healing === false && crit.healing === false, "damage is never read as healing");
  eq(flavorParts("persistent,fire"), { type: "fire", persistent: true, healing: false }, "a persistent instance keeps its type");
  eq(flavorParts("precision,piercing").type, "piercing", "precision is a modifier on a type, not a type");
  eq(flavorParts("damage,healing"), { type: "untyped", persistent: false, healing: false }, "an untyped instance's two kinds (Treat Wounds' critical failure, read live) are damage, not healing");
  eq(flavorParts("healing").healing, true, "an instance of healing alone heals");
  eq(flavorParts("damage,healing,vitality"), { type: "vitality", persistent: false, healing: true }, "three-action Heal's typed damage-and-healing instance still reads as healing");
}

/* ── privacy: what each viewer is handed ──────────────────────────────── */

for (const m of GM.messages) {
  for (const [who, viewer] of Object.entries(VIEW)) {
    let card;
    try { card = readCard(m.raw, { viewer, users }); } catch (e) { ok(false, `${m.id} (${who}) threw: ${e.message}`); continue; }
    const where = `${m.id} ${card.type ?? card.kind} as ${who}`;
    if (card.privacy.sealed) {
      ok(card.roll == null && card.degree == null && card.damage == null && card.targets.length === 0 && card.text == null,
        `${where}: a sealed card carries nothing but its frame`);
    }
    if (!viewer.truth && !viewer.metagame.results) ok(card.degree == null, `${where}: no Degree without the truth or "show results"`);
    if (!viewer.truth && card.dc) ok(card.dc.shown === false, `${where}: the DC is not shown without "show DCs"`);
    const check = m.raw.rolls?.[0] && card.kind === "check" ? readCheck(m.raw.rolls[0]) : null;
    if (check && !viewer.truth && !check.breakdown) {
      ok(card.roll?.natural == null && card.roll?.modifier == null && card.fold.modifiers.length === 0,
        `${where}: a hidden breakdown hides the natural and the modifiers (total minus natural is the modifier)`);
    }
    if (card.shifts?.length) ok(card.degree != null, `${where}: a shift line needs the Degree shown`);
    if (card.shifts?.some((x) => x.cause === "natural")) ok(card.roll?.natural != null, `${where}: a natural's shift line needs the natural shown`);
  }
}

{
  const blind = byId(GM, "pJA0ZffIZ78B0zPg");
  ok(readCard(blind, { viewer: VIEW.player, users }).privacy.sealed, "a blind roll is sealed for a player");
  ok(readCard(blind, { viewer: VIEW.stream, users }).privacy.sealed, "a blind roll is sealed for the stream login");
  const gmView = readCard(blind, { viewer: VIEW.gm, users });
  ok(!gmView.privacy.sealed && gmView.privacy.gmOnly && gmView.degree?.key === "success", "the GM reads a blind roll, marked GM only");
  const stealth = readCard(byId(GM, "K2cOhmSQ4xA3cE51"), { viewer: VIEW.gm, users });
  ok(stealth.privacy.gmOnly && stealth.privacy.whisperTo == null, "a GM roll is GM only, not a whisper");
  const whisper = readCard(byId(GM, "9Nk6vQvUvJCaV4ns"), { viewer: VIEW.gm, users });
  eq(whisper.privacy.whisperTo, ["Player"], "a whisper names its recipients");
  ok(!whisper.privacy.gmOnly, "a whisper to a player is not GM only");
  const npcStrike = readCard(byId(GM, "u1JQeJAY0y5QtWTK"), { viewer: VIEW.player, users });
  ok(npcStrike.roll?.total === 7 && npcStrike.roll?.natural == null, "a player sees an NPC Strike's total but not its natural");
  const npcGM = readCard(byId(GM, "u1JQeJAY0y5QtWTK"), { viewer: VIEW.gm, users });
  eq([npcGM.roll.natural, npcGM.roll.nat, npcGM.degree.key], [1, "nat1", "criticalFailure"], "the GM sees the natural 1 on the Skeleton's Strike");
}

/* ── Degrees and attack wording ───────────────────────────────────────── */

{
  const strike = readCard(byId(GM, "fivjUpIuWbv2596R"), { viewer: VIEW.gm, users });
  ok(strike.attack && strike.degree.tone === "crit", "a critical Strike is an attack with the gold tone");
  eq(strike.fold.modifiers.map((m) => m.value), [4, 11, 1], "the fold lists the enabled modifiers only (Double Slice was off)");
  eq(strike.dc, { value: 16, shown: true, slug: "armor" }, "the GM sees the AC");
  ok(DEGREES.success.tone === "success" && DEGREES.failure.tone === "failure" && DEGREES.criticalFailure.tone === "fumble",
    "paper success, dim failure, red fumble");
  const shifted = readCard({ ...byId(GM, "fivjUpIuWbv2596R"), rolls: [JSON.stringify({ ...JSON.parse(byId(GM, "fivjUpIuWbv2596R").rolls[0]),
    total: 21, terms: [{ class: "Die", faces: 20, results: [{ result: 20, active: true }] }, { class: "NumericTerm", number: 1 }] })] },
  { viewer: VIEW.gm, users });
  eq(shifted.shifts, [{ cause: "natural", from: "success", to: "criticalSuccess", up: true, natural: 20 }], "a natural 20 that raised a Hit is named");
  // An Escape rolls an attack modifier (here a thrall's, from the caster's spell attack) and is no Strike
  const raw = byId(GM, "fivjUpIuWbv2596R"), c0 = raw.flags.pf2e.context;
  const escRaw = { ...raw, flags: { ...raw.flags, pf2e: { ...raw.flags.pf2e, context: { ...c0, title: "Command a Thrall: Escape", options: [...(c0.options ?? []).filter((o) => o !== "action:strike"), "action:escape"] } } } };
  const esc = readCard(escRaw, { viewer: VIEW.gm, users });
  ok(esc.type === "attack-roll" && !esc.attack, "an Escape on an attack modifier is not an attack card");
  const escHtml = renderCard(esc, { t: (k) => LANG_CC[k] ?? k });
  ok(/Escape/.test(escHtml) && !/>Strike</.test(escHtml) && !/GLCC\.degree\.attack/.test(escHtml), "the Escape card reads Escape, never Strike, in success words");
  ok(/>Strike</.test(renderCard(strike, { t: (k) => LANG_CC[k] ?? k })), "a Strike still reads Strike");
}

/* ── Target Rows and basic saves ──────────────────────────────────────── */

{
  const dmg = { total: 23, chips: [{ total: 23 }] };
  eq(rowAmount(dmg, "success", true), { multiplier: 0.5, amount: 11 }, "a success on a basic save halves, rounding down");
  eq(rowAmount(dmg, "criticalFailure", true), { multiplier: 2, amount: 46 }, "a critical failure doubles");
  eq(rowAmount(dmg, "criticalSuccess", true), { multiplier: 0, amount: 0 }, "a critical success takes nothing");
  eq(rowAmount(dmg, "success", false), { multiplier: 1, amount: 23 }, "a save that is not basic never changes the row");
  eq(rowAmount({ total: 8, chips: [{ total: 7 }, { total: 1 }] }, "success", true).amount, 3,
    "halving rounds each instance down, as PF2e's DamageRoll#alter does (7 fire + 1 splash halves to 3)");
  eq(Object.keys(BASIC_SAVE_MULTIPLIER), ["criticalSuccess", "success", "failure", "criticalFailure"], "every degree has a basic-save multiplier");

  const fireball = byId(GM, "9qy3EHuE2nXrgWnr");
  const targets = [
    { key: "a", name: "Goblin Warrior 1", kind: "hostile", save: { outcome: "failure", total: 15 } },
    { key: "b", name: "Goblin Warrior 2", kind: "hostile", save: { outcome: "criticalFailure", total: 10 } },
    { key: "c", name: "Goblin Pyro", kind: "hostile" }
  ];
  const gm = readCard(fireball, { viewer: VIEW.gm, users, targets, basic: true });
  eq(gm.targets.map((t) => [t.state, t.amount, t.canApply, t.canRoll]),
    [["rolled", 23, true, false], ["rolled", 46, true, false], ["pending", 23, false, true]],
    "Fireball's rows: failure takes all, critical failure double, an unrolled save waits and offers Roll save");
  const pc = readCard(fireball, { viewer: VIEW.player, users, targets, basic: true });
  ok(pc.targets.every((t) => !t.canApply && !t.canRoll), "a player cannot apply to or roll for creatures they do not own");
  const own = readCard(fireball, { viewer: VIEW.player, users, basic: true, targets: [{ key: "v", name: "Valeros", kind: "friendly", owned: true }] });
  ok(own.targets[0].canRoll && !own.targets[0].canApply, "a player rolls their own save, and cannot apply before it");
  const rolling = readCard(fireball, { viewer: VIEW.gm, users, basic: true, targets: [{ ...targets[2], pendingSave: true }] });
  ok(!rolling.targets[0].canRoll && !rolling.targets[0].canApply && !rolling.targets[0].save,
    "an in-flight save cannot be rolled twice or applied and reveals no result");
  const hidden = readCard(fireball, { viewer: VIEW.playerNoResults, users, targets, basic: true });
  ok(hidden.targets.every((t) => t.save == null || t.save.degree == null), "a save's Degree on a row follows \"show results\" too");
}

/* ── relations: Turn Groups and area links ────────────────────────────── */

{
  const sums = GM.messages.map((m) => summarize(m.raw));
  const groups = turnGroups(sums);
  ok(groups.fivjUpIuWbv2596R.head && !groups.wYoHSHG4Ud8B2Lb3.head && groups.wYoHSHG4Ud8B2Lb3.group === "fivjUpIuWbv2596R",
    "Valeros's Strike heads a group his damage joins");
  ok(groups["9Nk6vQvUvJCaV4ns"].head && groups["9Nk6vQvUvJCaV4ns"].tail, "a whisper stands alone");
  const take = sums.map((s, i) => (i === 3 ? { ...s, takeover: true } : s));
  const g2 = turnGroups(take);
  ok(g2[take[3].id].head && g2[take[3].id].tail, "a takeover card never joins a group");
  const turned = sums.slice(2, 4).map((s, i) => ({ ...s, turn: { combat: "c", round: 1, turn: i } }));
  ok(turnGroups(turned)[turned[1].id].head, "a new turn starts a new group");

  const links = areaLinks(sums);
  const cast = links.casts.p3tkuar0K7zV2mo2;
  eq(cast?.saves.map((s) => s.outcome), ["failure", "criticalFailure"], "Fireball's cast learns both goblins' saves");
  eq(cast?.damages, ["9qy3EHuE2nXrgWnr"], "Fireball's damage links to its cast");
  ok(links.of.Xs3R3rABEZMp4iCg === "p3tkuar0K7zV2mo2", "a save links to its cast");
  const reroll = areaLinks([...sums, { ...sums.find((s) => s.id === "Xs3R3rABEZMp4iCg"), id: "reroll", outcome: "success" }]);
  eq(reroll.casts.p3tkuar0K7zV2mo2.saves.map((s) => s.outcome), ["success", "criticalFailure"], "a reroll replaces the saver's earlier save");
}

/* ── tables, keys and the shared palette ──────────────────────────────── */

for (const [type, meta] of Object.entries(DAMAGE_TYPES)) {
  ok(/^fa-[a-z0-9-]+$/.test(meta.icon), `damage type ${type} has a Font Awesome icon`);
  ok(meta.material in MATERIAL_COLORS || meta.material in DAMAGE_ONLY_COLORS, `damage type ${type} wears a palette colour (${meta.material})`);
}
ok(Object.values(SETTINGS).every((k) => k.startsWith(PREFIX)) && Object.values(FLAGS).every((k) => k.startsWith(PREFIX)),
  "every setting and flag key carries the cc. prefix");
ok(SUITE_ID === "gluniverse-foundry-modules", "flags live under the suite id");

/* ── PF2e's bundle: the seams a Target Row presses through (ADR 0021) ── */

{
  const { existsSync } = await import("node:fs");
  const { homedir } = await import("node:os");
  const bundle = [process.env.PF2E_BUNDLE, `${homedir()}/.local/share/FoundryVTT/Data/systems/pf2e/pf2e.mjs`].find((p) => p && existsSync(p));
  if (!bundle) {
    console.log("chat-cards-check: no PF2e install found; the bundle seams were not checked (set PF2E_BUNDLE).");
  } else {
    const src = readFileSync(bundle, "utf8");
    const body = (head) => {
      const at = src.indexOf(head);
      return at < 0 ? null : src.slice(at, at + 1600);
    };
    const beforeAwait = (text, needle) => {
      if (!text) return false;
      const n = text.indexOf(needle);
      const a = text.indexOf("await ");
      return n >= 0 && (a < 0 || n < a);
    };
    const apply = body("async function applyDamageFromMessage(");
    ok(beforeAwait(apply, "game.user.getActiveTokens()"),
      "PF2e's applyDamageFromMessage must read the selection before its first await (a row overrides it only for the click)");
    ok(/multiplier:\s*Number\(\w+\.dataset\.multiplier\)/.test(src), "PF2e's applyDamage button must still take its multiplier from data-multiplier");
    const saveAt = src.indexOf("saveType: e,\n\t\t\t\t\t\torigin: s,");
    const saver = src.match(/static async #(?:n|rollActorSaves)\(\{ event: e, saveType: t, origin: n, item: r, dc: i \}\) \{[\s\S]{0,400}/)?.[0] ?? null;
    ok(saver && beforeAwait(saver, "game.user.getActiveTokens()"), "PF2e's spell-save roller must read the selection before any await");
    ok(saveAt >= 0 || /case `spell-save`/.test(src), "PF2e's chat card still has a spell-save action");
    ok(/revertDamage:\s*ChatLogPF2e\.#\w/.test(src), "PF2e's chat log still answers revertDamage (row Undo presses it)");
    // what got through: PF2e hands it to its own actor update, before it posts the applied message
    const upd = src.search(/this\.update\(foundry\.utils\.deepClone\(\w+\.updates\), \{\s*damageTaken: \w+\.totalApplied/);
    const post = src.search(/appliedDamage: \w+,\s*context: \{\s*type: .damage-taken./);
    ok(upd >= 0 && post > upd, "PF2e's applyDamage passes damageTaken to its actor update before it posts the applied-damage message (a row's 'took' is that number)");
    ok(/iwr: \{\s*applications: \w+\.applications,\s*visibility: this\.hasPlayerOwner \? `all` : `gm`/.test(src), "PF2e still writes its IWR list into the applied message, shown to all only for a creature with a player owner");
    const tpl = bundle.replace(/pf2e\.mjs$/, "templates/chat/damage/damage-taken.hbs");
    if (existsSync(tpl)) ok(/class="iwr"[\s\S]*data-visibility="\{\{iwr\.visibility\}\}"[\s\S]*data-applications="\{\{json iwr\.applications\}\}"/.test(readFileSync(tpl, "utf8")), "PF2e's damage-taken template still carries data-visibility and data-applications on .iwr");
    ok(/getActiveTokens\(\) \{\s*return[^}]*\.map\(\(\w\) => \w\.document\)/.test(src), "PF2e's UserPF2e#getActiveTokens still answers with TokenDocuments (the overrides hand it documents)");
  }
}

/* ── flags: a dotted key is stored nested by an update path, literal by setFlag ── */
{
  const nested = { flags: { [SUITE_ID]: { cc: { targets: [{ token: "T" }] } } } };
  const literal = { flags: { [SUITE_ID]: { "cc.targets": [{ token: "T" }] } } };
  eq(ownFlag(nested, SUITE_ID, FLAGS.targets), [{ token: "T" }], "a flag written through an update path (nested) reads back");
  eq(ownFlag(literal, SUITE_ID, FLAGS.targets), [{ token: "T" }], "a flag written by setFlag (literal key) reads back");
  eq(ownFlag({ flags: {} }, SUITE_ID, FLAGS.targets), undefined, "no flag reads as undefined");
  const dir = fileURLToPath(new URL("../scripts/features/chat-cards/", import.meta.url));
  for (const file of ["host.mjs", "env.mjs", "apply.mjs", "groups.mjs", "read.mjs"]) {
    const src = readFileSync(dir + file, "utf8");
    ok(!/flags\?*\.\[SUITE_ID\]\?*\.\[/.test(src), `${file} reads a suite flag by a bare key; go through ownFlag (a dotted key is stored nested)`);
  }
}

/* ── applied: a live Apply all, captured, then reverted (Undo all) ───────────── */
{
  const raw = APPLIED.messages.map((m) => m.raw);
  const [cast, , , dmg, ...applied] = raw;
  const sums = raw.map((m) => summarize(m));
  const links = areaLinks(sums);
  eq(links.of[dmg._id], cast._id, "the live Fireball's damage links back to its cast");
  eq(links.casts[cast._id]?.saves?.map((x) => x.outcome), ["failure", "success"], "the live Fireball's two saves link to its cast in order");
  eq(applied.length, 2, "Apply all posted one applied-damage message per row");
  const damage = readDamage(dmg.rolls[0]);
  for (const a of applied) {
    const tag = ownFlag(a, SUITE_ID, "cc.appliedFrom");
    ok(tag && tag.message === dmg._id, "an applied-damage message names the card it came from (cc.appliedFrom, stored nested)");
    const save = links.casts[cast._id].saves.find((x) => x.token === tag?.key);
    eq(rowAmount(damage, save?.outcome ?? null, true)?.amount, tag?.amount, `the row's promised amount is what PF2e applied (${a.speaker?.alias})`);
    ok(a.flags?.pf2e?.appliedDamage?.isReverted === true, "Undo all reverted each applied message through PF2e's own revert");
  }
}

/* ── the body: PF2e's light-theme blocks restated on ink ─────────────────────
   PF2e styles `.chat-message .addendum` (a rule element's addition to a description) with
   dark-brown type in a parchment frame; left alone it reads 1.2:1 on the card's ground. */
{
  const css = read("styles/chat-cards.css");
  const rule = css.match(/li\.chat-message\.glcc-msg > \.message-content \.addendum \{([^}]*)\}/)?.[1] ?? "";
  ok(/(^|[;\s])color:\s*var\(--glcc-/.test(rule), "the body restates PF2e's .addendum type in a --glcc-* colour (PF2e's is dark brown)");
  ok(/border-image:\s*none/.test(rule), "the body drops PF2e's parchment frame on .addendum");
  ok(/(^|[;\s])background:\s*var\(--glcc-/.test(rule), "the body sets .addendum's ground from a --glcc-* token");
}

/* ── headings: PF2e's check titles, split short for a 300px card ──────────── */
{
  eq(headingOf("Fortitude Saving Throw"), { name: "Fortitude", aside: null, actions: null }, "a save title drops 'Saving Throw'");
  eq(headingOf("Initiative: Perception"), { name: "Initiative", aside: "Perception", actions: null }, "an initiative title keeps its statistic aside");
  eq(headingOf("Arcana Check"), { name: "Arcana", aside: null, actions: null }, "a skill title drops 'Check'");
  const demo = '<h4 class="action"><strong>Demoralize</strong> <span class="action-glyph">1</span> <span class="subtitle degree-of-success">(<span>Intimidation Check</span>)</span></h4>';
  eq(headingOf(demo), { name: "Demoralize", aside: "Intimidation", actions: 1 }, "an action title gives the action, its glyph and its skill");
  eq(headingOf("Jet de Réflexes"), { name: "Jet de Réflexes", aside: null, actions: null }, "a title in another language is kept whole");
  eq(headingOf(null), null, "no title, no heading");
}

/* ── merge: two damage rolls, one damage instance per type ───────────────── */
{
  const hit = byId(GM, "wYoHSHG4Ud8B2Lb3");     // 15 slashing, a Hit
  const crit = byId(GM, "glmXjYt7eI7oFLXb");    // 26 slashing, a Critical Hit
  const roll = mergeRolls(hit.rolls[0], crit.rolls[0]);
  const d = readDamage(roll);
  eq([d.total, d.instances.length, d.instances[0].type], [41, 1, "slashing"], "a Hit's 15 and a Critical Hit's 26 slashing merge into ONE 41 slashing instance (resistance applies once)");
  eq(d.instances[0].dice.map((x) => x.result), [4, 7, 3, 6], "the merged instance keeps every die face, older roll first");
  ok(roll.terms[0].results.length === 1 && roll.terms[0].results[0].result === 41, "the merged pool's results match its instances");
  eq([expectedValue("2d8 + 4"), expectedValue("(2 * (2d8 + 4))"), expectedValue("1d6"), expectedValue("nonsense()")], [13, 26, 3.5, 0], "expected values read dice and arithmetic");

  // persistent damage is kept apart, and only the larger formula survives (Toolbelt's rule)
  const inst = (flavor, formula, total) => ({ class: "DamageInstance", options: { flavor }, formula: `(${formula})[${flavor}]`, total, terms: [{ class: "NumericTerm", number: total }] });
  const roll2 = (...rolls) => ({ class: "DamageRoll", options: {}, total: rolls.reduce((s, r) => s + r.total, 0), terms: [{ class: "InstancePool", rolls }] });
  const a = roll2(inst("slashing", "2d6", 7), inst("persistent,fire", "1d6", 0));
  const b = roll2(inst("fire", "1d6", 4), inst("persistent,fire", "2d6", 0), inst("bleed", "1d4", 0));
  const m = readDamage(mergeRolls(a, b));
  eq(m.instances.map((i) => [i.type, i.persistent, i.formula]), [["slashing", false, "(2d6)[slashing]"], ["fire", true, "(2d6)[persistent,fire]"], ["fire", false, "(1d6)[fire]"], ["bleed", false, "(1d4)[bleed]"]],
    "persistent fire stays apart from fire and keeps only the larger formula (2d6 over 1d6)");
  eq(m.total, 11, "the merged total is the instances' (a persistent instance totals 0, as PF2e stores it)");

  const log = GM.messages.map((x) => x.raw);
  const groups = turnGroups(log.map((x) => summarize(x)));
  eq(mergeOffer(log, crit._id, groups), hit._id, "the newer of Valeros's two damage rolls offers to merge with the earlier one");
  eq(mergeOffer(log, hit._id, groups), null, "the earlier damage roll offers nothing (nothing of his before it in the turn)");
  eq(mergeOffer(log, crit._id, groups, (id) => id === hit._id), null, "no merge once damage from either roll has been applied");
  eq(mergeOffer(log, "9qy3EHuE2nXrgWnr", groups), null, "an area's damage against saves is never offered (Fireball)");
  ok(!mergeable(byId(GM, "wdPKfMIasccfmHo2")), "healing is never merged");
  const elsewhere = log.map((x) => (x._id === hit._id ? { ...x, flags: { ...x.flags, pf2e: { ...x.flags.pf2e, context: { ...x.flags.pf2e.context, target: { token: "Scene.x.Token.other" } } } } } : x));
  eq(mergeOffer(elsewhere, crit._id, groups), null, "two rolls against different targets are not merged");
  const apart = { ...groups, [crit._id]: { ...groups[crit._id], group: "another" } };
  eq(mergeOffer(log, crit._id, apart), null, "a merge never reaches outside the card's Turn Group");
  eq(targetKeys(crit), ["Scene.e7UFqycGAk061APH.Token.IJbukXheyIVVESlo"], "a damage roll's targets fall back to PF2e's own target");

  const data = mergedMessageData(hit, crit, { names: ["Longsword", "Longsword"], label: "Damage Roll", outcomeLabel: (k) => k });
  ok(data.flags["dice-so-nice"]?.skip === true, "a merged message is not thrown again by Dice So Nice");
  ok(data.flags.pf2e.context.type === "damage-roll" && data.flags.pf2e.context.target?.token === crit.flags.pf2e.context.target.token, "a merged message is a damage roll against the same target");
  ok(data.flags.pf2e.context.options.every((o) => /^(item|self):/.test(o)), "a merged message keeps only item: and self: roll options (Toolbelt's rule)");
  const sources = sourcesOf(data);
  eq(sources.map((x) => [x.name, x.outcome, x.total]), [["Longsword", "success", 15], ["Longsword", "criticalSuccess", 26]], "a merge stores its sources in order, with their Degrees and totals");
  const merged = { ...data, _id: "merged", rolls: data.rolls.map((r) => JSON.stringify(r)) };
  ok(summarize(merged).type === "damage-roll" && summarize(merged).origins.includes(hit.flags.pf2e.origin.uuid), "a merged message answers its sources' Strike (the Strike's Damage press reads as spent)");
  const gmCard = readCard(merged, { viewer: VIEW.gm, users, canSplit: true });
  ok(gmCard.merged && gmCard.damage.total === 41 && gmCard.damage.critical === false && gmCard.canSplit, "the merged card is one paper total of 41: no longer one roll's critical");
  eq(gmCard.merged.sources.map((x) => x.degree?.key), ["success", "criticalSuccess"], "the GM sees each source's Degree");
  const hidden = readCard(merged, { viewer: VIEW.playerNoResults, users });
  ok(hidden.merged.sources.every((x) => x.degree == null) && !hidden.canSplit, "a source's Degree follows \"show results\"; Split is not offered without the right");
  const html = renderCard(gmCard, { t: (k) => k });
  ok(/data-glcc-action="split"/.test(html) && !/glcc-dice/.test(html) && /glcc-plate--dealt/.test(html), "the merged card draws Split, a paper plate and no dice (they belong to the sources)");
  ok(!/data-glcc-action="split"/.test(renderCard(hidden, { t: (k) => k })), "no Split for a viewer who may not split");
  const offered = readCard(crit, { viewer: VIEW.gm, users, merge: { name: "Longsword", total: 15 } });
  ok(/data-glcc-action="merge"[\s\S]*15 \+ 26 = 41/.test(renderCard(offered, { t: (k) => k })), "the offer hangs on the newer card, carrying both totals");
  const back = splitData(merged);
  eq(back.length, 2, "Split recreates both sources");
  const strip = (x) => { const c = JSON.parse(JSON.stringify(x)); delete c._id; delete c.timestamp; delete c.sound; if (c.flags) delete c.flags["dice-so-nice"]; return c; };
  eq(strip(back[0]), strip(hit), "Split gives the earlier roll back as it was stored");
  eq(strip(back[1]), strip(crit), "Split gives the later roll back as it was stored");
  ok(back.every((x) => x.flags["dice-so-nice"]?.skip === true), "split rolls are not thrown again");
  // merging a merge flattens: three sources, not a merge inside a merge
  const third = mergedMessageData(merged, crit, { names: ["", "Longsword"] });
  eq(sourcesOf(third).length, 3, "merging a merged card adds to its sources");

  // PF2e keeps a damage roll's notes only in its flavour; one is Stunning Blows' save, which a
  // Flurry's merged damage card must still call for (once: both Strikes carry the same note)
  const STUN = '<li class="roll-note" data-item-id="sb"><strong>Stunning Blows</strong> The target must succeed at a @Check[fortitude|against:monk|name:Monk|traits:incapacitation|overrideTraits:true] save against your class DC or be @UUID[Compendium.pf2e.conditionitems.Item.dfCMdR4wnpbYNTix]{Stunned 1}.</li>';
  const SPEC = '<li class="roll-note" data-visibility="gm"><strong>Brawling</strong> The target is <ul><li>slowed 1</li></ul> until the end of your next turn.</li>';
  const noted = (m, items) => ({ ...m, flavor: `${m.flavor ?? ""}<ul class="notes">\n${items.join("\n")}\n</ul>` });
  eq(rollNotesOf(noted(hit, [STUN, SPEC]).flavor), [STUN, SPEC], "a flavour's roll notes are read whole, a note holding a list of its own included");
  const critSpec = rollNotesOf(crit.flavor);
  eq(critSpec.length, 1, "the fixture's critical carries PF2e's Critical Specialization note");
  ok(rollNotesOf(data.flavor).join() === critSpec.join(), "a merge keeps a source's roll note (the critical's specialization)");
  const flurry = mergedMessageData(noted(hit, [STUN]), noted(crit, [STUN, SPEC]), { names: ["Fist", "Fist"] });
  eq(rollNotesOf(flurry.flavor), [STUN, ...critSpec, SPEC], "a merged damage card keeps its sources' roll notes, Stunning Blows' save once");
  eq((flurry.flavor.match(/<ul class="notes">/g) ?? []).length, 1, "a merged flavour holds one notes list");
  eq(rollNotesOf('<ul class="debug-notes"><li>x</li></ul><ul data-class="notes"><li>y</li></ul>'), [], "only a list whose class is notes is PF2e's");
  ok(/@Check\[fortitude\|against:monk/.test(flurry.flavor) && flurry.flavor.indexOf("</h4>") < flurry.flavor.indexOf('class="notes"'), "the save link rides the merged flavour after the headings, where PF2e puts its notes");
  eq(rollNotesOf(mergedMessageData({ ...flurry, _id: "m2", rolls: flurry.rolls.map((r) => JSON.stringify(r)) }, noted(crit, [STUN]), { names: ["", "Fist"] }).flavor), [STUN, ...critSpec, SPEC], "merging a merge keeps the notes once");
  ok(!/class="notes"/.test(mergedMessageData(hit, hit, { names: ["Longsword", "Longsword"] }).flavor), "two rolls with no notes merge with no notes list");

  // PF2e Toolbelt's merge reads as the same card
  const tb = { ...merged, flags: { pf2e: { context: { options: [] } }, [TOOLBELT_ID]: { mergeDamage: { merged: true, data: [
    { name: "Longsword", outcome: "success", source: hit }, { name: "Longsword", outcome: "criticalSuccess", source: crit }] } } } };
  eq(sourcesOf(tb).map((x) => [x.name, x.outcome, x.total]), [["Longsword", "success", 15], ["Longsword", "criticalSuccess", 26]], "a PF2e Toolbelt merge's sources read like ours");
  ok(summarize(tb).type === "damage-roll" && readCard(tb, { viewer: VIEW.gm, users }).merged?.sources.length === 2, "a Toolbelt merge, which stores no type, is still a merged damage card");
  eq(splitData(tb).length, 2, "a Toolbelt merge splits back too");

  // a critical keeps its meaning through the merge: PF2e reads critical-hit immunity off the roll's
  // degreeOfSuccess and each term's own `crit`, so both have to survive
  const crit2 = JSON.parse(JSON.stringify(roll));
  ok(roll.options.degreeOfSuccess === 3, "a Hit merged with a Critical Hit is a critical roll to PF2e (degreeOfSuccess 3): critical-hit immunity still applies");
  ok(/"crit":2/.test(JSON.stringify(crit2.terms[0].rolls[0].terms)), "the critical's doubled term keeps its crit mark, so PF2e removes only the critical's doubling (critImmuneTotal)");
  eq(mergeRolls(hit.rolls[0], hit.rolls[0]).options.degreeOfSuccess, 2, "two Hits merge as a Hit");
  const raw = (m) => JSON.parse(typeof m.rolls[0] === "string" ? m.rolls[0] : JSON.stringify(m.rolls[0]));
  const withBypass = raw(crit); withBypass.options.bypass = { immunity: { ignore: [], downgrade: [], redirect: [] }, resistance: { ignore: [{ type: "physical", max: null }], redirect: [] } };
  eq(mergeConflict(raw(hit), withBypass), "bypass", "two rolls that bypass IWR differently are not merged (PF2e applies a roll's bypass to every instance in it)");
  eq(mergeRolls(raw(hit), withBypass), null, "mergeRolls refuses them too");
  const both = raw(hit); both.options.bypass = withBypass.options.bypass;
  ok(mergeConflict(both, withBypass) === null && mergeRolls(both, withBypass).options.bypass?.resistance.ignore.length === 1, "the same bypass on both is kept on the merge");
  const precise = raw(hit); precise.terms[0].rolls[0].terms = [{ class: "Grouping", options: { flavor: "precision" }, term: { class: "NumericTerm", number: 3 } }];
  eq(mergeConflict(precise, raw(crit)), "precision", "a Hit with precision is not merged with a Critical Hit (PF2e would halve the Hit's precision on a creature immune to both)");
  ok(mergeConflict(precise, raw(hit)) === null, "precision beside a Hit of the same degree merges");
  const whispered = { ...crit, whisper: ["gm"] };
  eq(mergeOffer([hit, whispered], whispered._id, groups), null, "a whisper is never merged with a public roll (a merge never widens its audience)");
  eq(mergeOffer([hit, { ...crit, blind: true }], crit._id, groups), null, "a blind roll is never merged with an open one");

  // a merge made in public never hands out what a private source hid
  const secret = { ...tb, flags: { ...tb.flags, [TOOLBELT_ID]: { mergeDamage: { merged: true, data: [
    { name: "Longsword", outcome: "success", source: hit }, { name: "Hidden blade", outcome: "criticalSuccess", source: { ...crit, blind: true } }] } } } };
  const asPlayer = readCard(secret, { viewer: { ...VIEW.player, id: "nobody" }, users });
  const lost = asPlayer.merged.sources[1];
  ok(lost.sealed && lost.name === "" && lost.total == null && lost.degree == null, "a blind source of a public merge shows a player no item, no total and no Degree");
  ok(readCard(secret, { viewer: VIEW.gm, users }).merged.sources[1].name === "Hidden blade", "the GM still reads it");
  const toOther = { ...secret, flags: { ...secret.flags, [TOOLBELT_ID]: { mergeDamage: { merged: true, data: [
    { name: "Longsword", outcome: "success", source: hit }, { name: "Whispered", outcome: "success", source: { ...crit, whisper: ["someone-else"], author: "someone-else" } }] } } } };
  ok(readCard(toOther, { viewer: { ...VIEW.player, id: "nobody" }, users }).merged.sources[1].sealed, "a source whispered to somebody else is sealed too");
  ok(/glcc-src--sealed[\s\S]*GLCC\.sealed\.label/.test(renderCard(asPlayer, { t: (k) => k })), "a sealed source draws only \"rolled in secret\"");
}

/* ── the markup: every press has a handler, every string a key, every hero value a plate ─── */
{
  const host = read("scripts/features/chat-cards/host.mjs");
  const render = read("scripts/features/chat-cards/render.mjs");
  const takeover = read("scripts/features/chat-cards/takeover.mjs");
  for (const classes of ["gl-root gsk-spend-card", "gsk-spend-card gsk-award gsk-dawn", "gsk-spend-card gsk-award gsk-doom"]) {
    ok(isTakeover({ content: '<section class="' + classes + '">Point</section>' }), "Stream Kit owns its card outside turn groups: " + classes);
  }
  ok(!isTakeover({ content: "<p>gsk-spend-card</p>" }), "mentioning Stream Kit markup leaves ordinary chat alone");
  const actions = new Set([...render.matchAll(/data-glcc-action="([a-z-]+)"/g), ...render.matchAll(/action: "([a-z-]+)"/g)].map((x) => x[1]));
  for (const a of actions) ok(new RegExp(`case "${a}"`).test(host), `the card's "${a}" press has a branch in the host's click handler`);
  // merge and split take the server as their lock: delete first (a batch is all or nothing and refused
  // whole when a message is gone), create after, and put the originals back by id when the create fails
  const fn = (name) => host.slice(host.indexOf(`function ${name}(`), host.indexOf("\n}\n", host.indexOf(`function ${name}(`)));
  for (const name of ["mergeWithPartner", "splitMerged"]) {
    const body = fn(name);
    ok(body.indexOf("deleteDocuments") > -1 && body.indexOf("deleteDocuments") < body.search(/Message\.create(Documents)?\((data|sources)/), `${name} deletes before it creates (the server refuses a second merge of the same messages)`);
    ok(/gone\.length !==/.test(body), `${name} checks the server really deleted what it asked for`);
    ok(/keepId: true/.test(body), `${name} puts the originals back with their own ids when the create is refused`);
    ok(/exclusive\(/.test(body), `${name} runs one at a time per message on this client`);
  }
  ok(/mayRecreate/.test(fn("splitMerged")) && /hasApplied\(message\.id\)/.test(fn("splitMerged")), "Split is refused while applied damage stands, and when a source could not be recreated as its author");
  ok(/function redraw\(id\) \{[\s\S]*?setTimeout\(flushRedraws/.test(host) && /game\.messages\?\.get\(id\)[\s\S]*?li\.chat-message\[data-message-id/.test(fn("flushRedraws")), "redraws run a task later, only for a message still in the log and drawn (Foundry posts a missing one as new: a deleted card comes back)");
  ok(!/updateMessage\?\.\(/.test(host.replace(fn("flushRedraws"), "")) && /updateMessage\?\.\(/.test(fn("flushRedraws")), "nothing but flushRedraws asks Foundry to redraw a message");
  ok(/env\.canSplit = merged && mayRewrite\(message\) && !hasApplied\(message\.id\)/.test(host), "Split is not offered while applied damage stands (its Undo lives on the merged message)");
  ok(/button\.closest\("\[data-roll-index\]"\)/.test(takeover) && /button\.dataset\.rollIndex = index/.test(takeover), "a moved Apply button carries PF2e's roll index (it applies roll 0 otherwise)");
  ok(!/spell-template-clear"\) \{ button\.hidden/.test(takeover) && /"spell-template-clear"/.test(takeover), "Clear templates is never hidden by the takeover: PF2e toggles its hidden class");
  ok(/button\.glcc-ib\.hidden/.test(read("styles/chat-cards.css")), "a faced button honours PF2e's hidden class");
  ok(/dataset\.glccAction = "body"/.test(takeover) && /addEventListener\("click"/.test(takeover), "the description fold binds its own press (it sits outside the card root)");
  const lang = JSON.parse(read("lang/chat-cards.en.json"));
  for (const src of [render, takeover, host]) {
    for (const [, key] of src.matchAll(/"(GLCC\.[A-Za-z0-9.-]+)"/g)) ok(key in lang, `${key} is in lang/chat-cards.en.json`);
  }
  for (const k of Object.keys(DEGREES)) for (const fam of ["GLCC.degree.", "GLCC.degree.attack.", "GLCC.degree.short.", "GLCC.degree.src."]) ok(`${fam}${k}` in lang, `${fam}${k} is in the lang file (built at runtime)`);
  for (const k of Object.keys(lang)) ok(!Object.keys(lang).some((o) => o.startsWith(`${k}.`)), `${k} is not also the head of another key (Foundry drops the whole file)`);

  const card = (id, env = {}) => renderCard(readCard(byId(GM, id), { viewer: VIEW.gm, users, ...env }), { t: (k) => k });
  ok(/glcc-plate--crit/.test(card("glmXjYt7eI7oFLXb")) && /glcc-x2t/.test(card("glmXjYt7eI7oFLXb")), "a critical's damage stands on a gold plate, its ×2 said once more in the working");
  ok(/glcc-plate--dealt/.test(card("wYoHSHG4Ud8B2Lb3")), "a Hit's damage stands on a paper plate");
  ok(/glcc-plate--heal/.test(card("wdPKfMIasccfmHo2")), "healing stands on a green plate");
  ok(/glcc-total--plate/.test(card("UhZAaM8JmoQyddzE")), "a roll with no Degree (initiative) stands on a steel plate");
  ok(/glcc-stamp-n">34</.test(card("fivjUpIuWbv2596R")) && /glcc-stamp-w">GLCC\.degree\.attack\.criticalSuccess</.test(card("fivjUpIuWbv2596R")), "a Strike's stamp carries its total and its Degree in words");
  const strike = card("fivjUpIuWbv2596R", { targets: [{ key: "foe", name: "Goblin", kind: "hostile" }] });
  ok(/glcc-natural" data-face="18".*glcc-die/.test(strike), "the equation keeps the natural 18 on a die");
  ok(strike.indexOf("glcc-stamp-n") < strike.indexOf("glcc-natural"), "the result leads the natural and modifier");
  ok(/glcc-res.*glcc-rows.*glcc-work.*glcc-traits/.test(strike), "the action stays next to the verdict, ahead of the breakdown");
  const resolved = readCard(byId(GM, "fivjUpIuWbv2596R"), { viewer: VIEW.gm, users });
  const history = (opts = {}) => renderCard(resolved, { compact: true, spent: true, ...opts });
  ok(/glcc-history.*<summary><b>34<.*GLCC.degree.attack.criticalSuccess.*<\/summary>.*glcc-res.*data-glcc-slot="press"/.test(history()), "a completed Strike folds around the original buttons, with its verdict still visible");
  ok(!history({ spent: false }).includes("glcc-history") && !history({ compact: false }).includes("glcc-history"), "a live Strike and comfortable mode retain all actions in place");
  ok(!history({ state: { pending: true } }).includes("glcc-history"), "the compact history never reveals a pending check");
  ok(!renderCard({ kind: "check", degree: { tone: "success", key: "success" }, roll: { total: 21 } }).includes("glcc-natural"), "no dial exposes a withheld die");
  for (const id of ["UhZAaM8JmoQyddzE", "wYoHSHG4Ud8B2Lb3"]) {
    const pending = renderCard(readCard(byId(GM, id), { viewer: VIEW.gm, users }), { state: { pending: true } });
    ok(pending.includes("glcc-pending"), "damage and unopposed rolls wait for their dice too");
  }
  ok(!/glcc-btn/.test(render) && /glcc-ib/.test(render), "every press is an icon button: no full-width rows");

  const css = read("styles/chat-cards.css");
  for (const tone of ["crit", "heal"]) ok(new RegExp(`\\.glcc-plate--${tone} \\{ background: var\\(--glcc-`).test(css), `the ${tone} plate's ground is a --glcc-* token`);
  ok(/\.glcc-plate \{[^}]*background: var\(--glcc-paper\)/.test(css), "a damage plate is paper at face value");
  ok(/\.glcc-tone-failure \.glcc-stamp-n \{ background: var\(--glcc-ink-4\); color: var\(--glcc-paper\)/.test(css), "a failure keeps the total legible in paper on ink");
  ok(/\.glcc-total--plate \{[^}]*background: var\(--glcc-steel\)/.test(css), "a roll with no Degree stands on steel");
  const plain = readCard({ rolls: [JSON.stringify({ class: "Roll", formula: "1d20", total: 17 })] }, { viewer: VIEW.player });
  ok(renderCard(plain).includes("glcc-card--roll") && css.includes(".glcc-card:not(.glcc-card--roll) + .message-content .dice-roll,"),
    "a plain /r 1d20 keeps Foundry's dice block outside the rule hiding replaced rolls");
  ok(!/\.message-content :is\([^{}]*\.dice-roll\b[^{}]*\)\s*\{[^}]*display:\s*none/.test(css),
    "the shared hidden-content list must not hide plain dice");
  ok(css.includes(".glcc-card--roll.glcc-pending + .message-content .dice-roll { visibility: hidden; }"),
    "a plain roll waits for the dice to land before showing its result");
  // the Floor Rule is for type: an icon glyph (an -ico, a chevron) may be drawn smaller
  for (const [, sel, body] of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const px = Number(/font-size:\s*(\d+(?:\.\d+)?)px/.exec(body)?.[1]);
    if (Number.isFinite(px) && !/-ico\b|glcc-chev|> i\b/.test(sel)) ok(px >= 11, `${sel.trim()} sets type under the 11px floor (${px}px)`);
  }
  ok(!/#[0-9a-f]{3,8}\b/i.test(css.replace(/\/\*[\s\S]*?\*\//g, "")), "the sheet carries no raw hex: every colour is a token");
}

// ── PF2e's roll notes ride the flavor, inside the header the card hides: the takeover moves PF2e's
//    own list onto the card, so an inline check in one (Stunning Blows' Fortitude save, a critical
//    specialization) is still there and still bound to PF2e's listener
{
  const take = read("scripts/features/chat-cards/takeover.mjs"), ren = read("scripts/features/chat-cards/render.mjs"), css = read("styles/chat-cards.css");
  ok(/const notes = li\.querySelector\("\.message-header ul\.notes"\);/.test(take) && /slot\("rules"\)\.append\(notes\)/.test(take), "the takeover moves PF2e's roll notes out of the hidden header onto the card (moved, never redrawn)");
  /* PF2e strips a GM-only note only for a non-GM (UserVisibilityPF2e.process), so the stream login
     holds them: driven through fillSlots on a stub DOM, the GM-only note goes unless the viewer is the truth */
  const { fillSlots } = await import("../scripts/features/chat-cards/takeover.mjs");
  // Use the nodes Foundry gave this viewer, including every roll in a multi-roll message.
  const rollRow = (textContent) => {
    const moved = [];
    const node = () => {
      const classes = new Set();
      return { classes, classList: { add: (...names) => names.forEach(n => classes.add(n)) } };
    };
    const formula = { ...node(), textContent }, total = node();
    const slots = { ":scope > .dice-formula": formula, ":scope > .dice-total": total };
    const row = {
      ...node(), moved, formula, total,
      querySelector: s => slots[s],
      insertAdjacentHTML: (_, html) => {
        row.markup = html;
        for (const name of ["glcc-id", "glcc-eq"]) if (html.includes(`class="${name}"`)) {
          slots["." + name] = { append: node => moved.push(node) };
        }
      }
    };
    return row;
  };
  const rolls = [rollRow("1d20"), rollRow("2d6 + 3")];
  const content = { querySelector: () => null, querySelectorAll: s => s === ".dice-roll > .dice-result" ? rolls : [] };
  const draw = card => fillSlots({ querySelector: s => s === ".message-content" ? content : null }, { querySelector: () => null }, card);
  draw({ kind: "roll", privacy: { sealed: true } });
  draw({ kind: "check" });
  ok(rolls.every(r => !r.markup), "sealed and PF2e check cards leave native dice untouched");
  draw({ kind: "roll" });
  ok(rolls.every(r => r.classes.has("glcc-sec--line") && r.formula.classes.has("glcc-idname") && r.total.classes.has("glcc-total--plate")
    && r.moved[0] === r.formula && r.moved[1] === r.total), "each plain roll uses the check line and plate with Foundry's own formula and total");
  ok(rolls[0].markup?.includes("fa-dice-d20") && rolls[1].markup?.includes("fa-dice\""), "a multi-die formula does not wear a d20");
  const notesFor = (truth, { extra = [], owner = null, tagged = false } = {}) => {
    const items = [{ name: "all", dataset: { visibility: "all" } }, { name: "gm", dataset: { visibility: "gm" } }, ...extra].map((x) => ({ ...x, dataset: { ...x.dataset }, gone: false, tags: [] }));
    const live = () => items.filter((x) => !x.gone);
    const doc = { createElement: () => { const n = { className: "", innerHTML: "", text: "", append: (s) => { n.text += s; } }; return n; } };
    const el = (x) => ({ dataset: x.dataset, ownerDocument: doc, remove: () => { x.gone = true; }, prepend: (n) => x.tags.push(n), querySelector: (sel) => (sel === ".glcc-tag" ? x.tags.find((n) => n.className === "glcc-tag") ?? null : null) });
    const notes = { querySelectorAll: (sel) => { const v = /^(?:li)?\[data-visibility="(\w+)"\]$/.exec(sel)?.[1]; return v ? live().filter((x) => x.dataset.visibility === v).map(el) : []; }, querySelector: (sel) => (sel === "li" ? live()[0] ?? null : null) };
    const moved = [];
    const rules = { append: (n) => moved.push(n) };
    const li = { querySelector: (sel) => (sel === ".message-header ul.notes" ? notes : null) };
    const root = { querySelector: (sel) => (sel === '[data-glcc-slot="rules"]' ? rules : null) };
    fillSlots(li, root, {}, { truth, owner, t: (k) => `[${k}]` });
    if (tagged) return live().map((x) => `${x.name}:${x.tags.map((n) => `${n.className}=${n.text}`).join("|")}`).join(",");
    return { moved: moved.length, kept: live().map((x) => x.name).join(",") };
  };
  /* a check whose Degree this viewer is not shown is the one-line layout: it carries the slot too,
     or a note (Confident Finisher's half damage) stays buried in the hidden header */
  const { renderCard } = await import("../scripts/features/chat-cards/render.mjs");
  const bare = readCard(byId(GM, "fivjUpIuWbv2596R"), { viewer: VIEW.playerNoResults, users });
  ok(bare.degree == null && /glcc-sec--line/.test(renderCard(bare)) && /data-glcc-slot="rules"/.test(renderCard(bare)), "a one-line check (no Degree shown, no Target Rows) still carries the notes' slot");
  eq(notesFor(false), { moved: 1, kept: "all" }, "a GM-only roll note never reaches the card of a viewer short of the truth (the stream login)");
  eq(notesFor(true), { moved: 1, kept: "all,gm" }, "the truth keeps a GM-only roll note on the card");
  /* PF2e grounds a GM-only mark in its light theme (#e8e8ef), under the card's pale type: the card
     restyles it, and a GM-only note says so in words, in the GM tag, once and only on the GM's note */
  eq(notesFor(true, { tagged: true }), "all:,gm:glcc-tag=[GLCC.gmOnlyNote]", "a GM-only roll note the truth keeps carries the GM tag, and a note for everyone does not");
  ok(/li\.chat-message\.glcc-msg \[data-visibility="gm"\]:not\(\.dice-result > \*\) \{\s*background:[^}]*var\(--glcc-ink-3\)/.test(css), "a GM-only mark sits on the card's own ink, never PF2e's light-theme ground");
  /* PF2e resolves `owner` only after the render hook (ChatMessagePF2e#renderHTML calls UserVisibilityPF2e.process
     once super.renderHTML, which fires renderChatMessageHTML, has returned), so the card resolves it first */
  const OWN = [{ name: "self", dataset: { visibility: "owner" } }, { name: "opp", dataset: { visibility: "owner", whose: "opposer" } }, { name: "press", dataset: { visibility: "owner", action: "x" } }];
  eq(notesFor(false, { extra: OWN, owner: { isOwner: true, hasPlayerOwner: false, opposer: true } }), { moved: 1, kept: "all,opp,press" }, "an owner-only note of a GM's NPC never reaches the stream login's card (PF2e makes it the GM's after this hook); an opposer's note follows the target, a press its owner");
  eq(notesFor(false, { extra: OWN, owner: { isOwner: false, hasPlayerOwner: true, opposer: false } }), { moved: 1, kept: "all,self" }, "a player-owned speaker's owner note is everyone's, as PF2e makes it; a press is its owner's alone");
  eq(notesFor(false, { extra: OWN }), { moved: 1, kept: "all" }, "with no owner facts an owner note is the GM's: it fails closed");
  ok(/owner: ownerOf\(message\)/.test(read("scripts/features/chat-cards/host.mjs")) && /const doc = message\.speakerActor \?\? message;/.test(read("scripts/features/chat-cards/host.mjs")) && /isOwner: !!doc\?\.isOwner && !viewsAsAudience\(\)/.test(read("scripts/features/chat-cards/host.mjs")), "the host hands the takeover PF2e's owner facts: the speaker's actor, else the message, and the target; the stream login owns no press");
  ok(/\.glcc-card\.glcc-pending \.glcc-rules \{ display: none; \}/.test(css), "PF2e's roll notes (which follow the outcome) are held, room and all, while the dice roll, and shown when they land, as the Degree is");
  ok(/truth: !!env\.viewer\?\.truth/.test(read("scripts/features/chat-cards/host.mjs")), "the host hands the takeover the viewer's truth");
  ok(/const rules = '<div class="glcc-rules" data-glcc-slot="rules"><\/div>';/.test(ren) && (ren.match(/\$\{rules\}|\+ rules\b/g) ?? []).length === 5, "a check (in both its layouts), a damage card and an item card (with and without rows) each carry the notes' slot");
  ok(/li\.chat-message\.glcc-msg > \.message-header \{ display: none; \}/.test(css) && /\.glcc-rules:empty \{ display: none; \}/.test(css) && /\.glcc-rules a:is\(\.inline-check, \.inline-roll\)/.test(css), "the header stays hidden, an empty notes slot takes no room, and an inline check in a note is a press in the card's look");

  /* The body's GM-only marks (a description the GM set "GM only" in PF2e's editor, a hidden DC in
     one) follow the notes' rule: PF2e removes them for a non-GM only, so the stream login would show
     a GM-only Breath Weapon. Driven through fillSlots on a stub card body. */
  const bodyFor = (truth) => {
    const doc = { createElement: () => { const n = { className: "", innerHTML: "", text: "", append: (s) => { n.text += s; } }; return n; } };
    const node = (name, tagName, { gm = false, parentGM = false, first = null } = {}) => {
      const x = { name, tagName, gone: false, classes: [], tags: [], dataset: gm ? { visibility: "gm" } : {}, ownerDocument: doc, firstElementChild: first,
        parentElement: { closest: () => (parentGM ? {} : null) }, classList: { add: (c) => x.classes.push(c) },
        remove: () => { x.gone = true; }, prepend: (n) => x.tags.push(n), matches: () => gm,
        querySelector: (sel) => (sel === ".glcc-tag" ? [x, first].filter(Boolean).flatMap((y) => y.tags).find((n) => n.className === "glcc-tag") ?? null : null) };
      return x;
    };
    const p = node("p", "P");
    const block = node("block", "DIV", { gm: true, first: p });
    const dc = node("dc", "SPAN", { gm: true });
    const inner = node("inner", "SPAN", { gm: true, parentGM: true });
    const gms = [block, dc, inner];
    const bodyClasses = [];
    const body = { textContent: "", querySelector: () => null, classList: { add: (c) => bodyClasses.push(c) },
      querySelectorAll: (sel) => (sel === '[data-visibility="gm"]' ? gms.filter((x) => !x.gone) : []) };
    const content = { querySelectorAll: (sel) => (sel === ".card-content" ? [body] : []), querySelector: () => null, append: () => {}, classList: { add: () => {} } };
    const li = { querySelector: (sel) => (sel === ".message-content" ? content : null), ownerDocument: doc };
    fillSlots(li, { querySelector: () => null }, {}, { truth, t: (k) => `[${k}]` });
    return { kept: gms.filter((x) => !x.gone).map((x) => x.name).join(","), block: block.classes.join(" "), tag: p.tags.map((n) => n.text).join("|"), dcTagged: dc.classes.length + dc.tags.length + inner.classes.length, emptied: bodyClasses.includes("glcc-emptied") };
  };
  eq([bodyFor(false).kept, bodyFor(false).emptied], ["", true], "a GM-only description never reaches the card of a viewer short of the truth (the stream login), and the body it empties takes no room");
  eq(bodyFor(true), { kept: "block,dc,inner", block: "glcc-gm-block", tag: "[GLCC.gmOnlyNote]", dcTagged: 0, emptied: false },
    "the truth keeps a GM-only description, set off as a block with the GM tag leading its first line; an inline mark and a nested one are not tagged");
  ok(/\.card-content \.glcc-gm-block \{[^}]*display: block;[^}]*line-height: inherit;[^}]*box-shadow: inset 2px 0 0 var\(--glcc-amber\)/.test(css),
    "a GM-only body block is full width at the body's line height (PF2e's 1em let the fold show a third line) with the amber spine");
  ok(/\.glcc-clamped:not\(\.glcc-unclamped\) \.card-content:has\(> \.glcc-gm-block:first-child\) \{ max-height: calc\(var\(--glcc-fold-lines, 2\) \* 1lh \+ 1px \+ var\(--glcc-gm-pad\)\); \}/.test(css),
    "a description that opens on a GM-only block folds on the same lines, below its inset");
  ok(/\.glcc-clamped \.card-content \{ max-height: calc\(var\(--glcc-fold-lines, 2\) \* 1lh \+ 1px\);/.test(css) && /item-block-line"\)\.length;\s*\n\s*if \(stats > 2\) content\.style\.setProperty\("--glcc-fold-lines"/.test(read("scripts/features/chat-cards/takeover.mjs")),
    "the fold is stated in lines, two by default and one per stat line where a spell has more (Range, Targets, Duration, Defense stay above it)");
  for (const k of ["GLCC.twice.keep-higher", "GLCC.twice.keep-lower"]) ok(typeof LANG_CC[k] === "string", `${k} exists (built at runtime)`);
}

/* ── weakness, resistance and immunity on a Target Row (iwr.mjs) ─────────────
   Every number is PF2e's: what got through is its own update's damageTaken, why is the list its
   applyIWR wrote into the applied-damage message, and who may read why is its data-visibility. */
{
  const { decodeAttr, readAppliedMessage, appliedView, reasonTone, iwrHint, reasonsShown, IWR_CATEGORIES } = await import("../scripts/features/chat-cards/iwr.mjs");
  // PF2e's damage-taken.hbs: {{json iwr.applications}} inside an attribute, escaped by Handlebars
  const hbs = (v) => String(v).replace(/[&<>"'\x60=]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#x27;", "\x60": "&#x60;", "=": "&#x3D;" })[c]);
  const apps = [{ category: "weakness", type: "Fire", adjustment: 5 }, { category: "resistance", type: "physical 5 (except silver)", adjustment: -5, ignored: false }];
  const content = (list, vis) => '<section class="damage-taken"><span class="statements">x</span><span class="iwr" data-visibility="' + vis + '" data-applications="' + hbs(JSON.stringify(list)) + '"><i class="fa-solid fa-circle-info small"></i></span></section>';
  eq(decodeAttr("&quot;a&#x3D;b&#x27;&amp;&#60;"), "\"a=b'&<", "Handlebars' attribute escapes decode back");
  const said = readAppliedMessage({ content: content(apps, "gm"), flags: { pf2e: { appliedDamage: { updates: [], shield: null } } } });
  eq(said.applications.map((a) => [a.category, a.type, a.adjustment]), [["weakness", "Fire", 5], ["resistance", "physical 5 (except silver)", -5]], "PF2e's IWR list reads back off its applied-damage message");
  eq([said.visibility, said.canUndo, said.shield], ["gm", true, false], "PF2e's visibility, Undo and shield read back");
  const none = readAppliedMessage({ content: '<section class="damage-taken"><span class="statements">takes no damage</span></section>', flags: { pf2e: {} } });
  eq([none.applications, none.visibility, none.canUndo], [[], null, false], "\"takes no damage\" has no list and nothing to revert");
  eq(readAppliedMessage({ content: content([{ category: 1 }, "x", { category: "weakness", type: "fire", adjustment: "5" }], "all") }).applications, [], "anything that is not an application (PF2e's own test) is dropped");

  const v = (o) => appliedView(o);
  eq(pick(v({ offered: 18, taken: 23, applications: [{ category: "weakness", type: "Fire", adjustment: 5 }] })), [23, "up", ["weakness"]], "a weakness: took 23 of 18, up, one reason");
  eq(pick(v({ offered: 18, taken: 0, applications: [{ category: "immunity", type: "fire", adjustment: -18 }] })), [0, "none", ["immunity"]], "an immunity: took nothing, steel");
  eq(pick(v({ offered: 9, taken: 1, shield: true, applications: [{ category: "resistance", type: "fire 3", adjustment: -3 }] })), [1, "down", ["resistance", "shield"]], "a resistance and a shield block: the block is the gap the list does not explain");
  eq(v({ offered: 9, taken: 1, shield: true, applications: [{ category: "resistance", type: "fire 3", adjustment: -3 }] }).reasons.at(-1).adjustment, -5, "the reasons add up to what got through");
  eq(pick(v({ offered: 10, taken: 7, applications: [] })), [7, "down", ["other"]], "a damage-received modifier with no shield is one 'other' line");
  eq(pick(v({ offered: 10, taken: 10, applications: [] })), [10, null, []], "nothing moved: no tone, no reasons");
  eq(pick(v({ offered: 18, taken: null, applications: [{ category: "weakness", type: "Fire", adjustment: 5 }] })), [23, "up", ["weakness"]], "a tag written before taken existed: the offer moved by PF2e's adjustments");
  eq(pick(v({ offered: 5, taken: null, applications: [{ category: "resistance", type: "fire 10", adjustment: -5 }, { category: "reduction", type: "Hardness", adjustment: -3 }] })), [0, "none", ["resistance", "reduction"]], "hardness is taken after IWR and never below 0");
  eq(pick(v({ offered: 12, taken: -12, healing: true })), [12, null, []], "healing says what was healed and nothing else");
  eq([reasonTone({ category: "weakness", adjustment: 5 }), reasonTone({ category: "resistance", adjustment: -5 }), reasonTone({ category: "immunity", adjustment: -7 }), reasonTone({ category: "resistance", adjustment: 0, ignored: true })], ["up", "down", "none", "none"], "each reason's direction");
  for (const c of [...Object.keys(IWR_CATEGORIES), "shield", "other", "ignored"]) ok(typeof LANG_CC["GLCC.iwr." + c] === "string", "the reason word GLCC.iwr." + c + " exists (built at runtime)");
  for (const k of ["GLCC.iwr.moved", "GLCC.iwr.hint"]) ok(typeof LANG_CC[k] === "string", k + " exists");

  // the hint: PF2e's own test() on each instance, no number
  const iw = (type, hit, extra = {}) => ({ type, label: type + " 5", applicationLabel: type, test: (o) => hit(o), ...extra });
  const fireOpts = ["damage", "damage:type:fire", "damage:category:energy"];
  const has = (k) => (o) => o.includes(k);
  const h = (defences, o = {}) => iwrHint({ instances: [{ type: "fire", description: fireOpts }], defences, ...o });
  eq(h({ weaknesses: [iw("fire", has("damage:type:fire"))] })?.kind, "up", "a matching weakness hints up");
  eq(h({ weaknesses: [iw("fire", has("damage:type:fire"))] })?.items[0].label, "fire", "a hint names the defence without its value");
  eq(h({ resistances: [iw("fire", has("damage:type:fire"))] })?.kind, "down", "a matching resistance hints down");
  eq(h({ immunities: [iw("fire", has("damage:type:fire"))] })?.kind, "none", "immunity to all of it hints none");
  eq(h({ weaknesses: [iw("cold", has("damage:type:cold"))] }), null, "a defence that does not match says nothing");
  eq(h({ weaknesses: [iw("fire", has("damage:type:fire"))], resistances: [iw("energy", has("damage:category:energy"))] })?.kind, "mixed", "a weakness and a resistance together hint mixed");
  eq(h({ immunities: [iw("critical-hits", () => true)] }), null, "immunity to critical hits says nothing on a hit");
  eq(h({ immunities: [iw("critical-hits", () => true)] }, { critical: true })?.kind, "down", "on a critical it counts, and the rest still lands");
  eq(h({ immunities: [iw("precision", () => true)] }), null, "precision immunity needs a precision part");
  eq(h({}, { affected: () => false })?.items[0].category, "unaffected", "a creature PF2e says the type does not affect");
  eq(h({ weaknesses: [{ type: "fire", test: () => { throw new Error("x"); } }] }), null, "a defence whose test throws is no hint");
  eq([reasonsShown({ truth: true }), reasonsShown({ visibility: "all" }), reasonsShown({ visibility: "gm" }), reasonsShown({ visibility: "gm", dexDefense: true })], [true, true, false, true], "who reads why: the truth, PF2e's 'all', or a party that learned the Defense section");

  // the reader and the renderer on the live Fireball (two rows), applied with PF2e's IWR
  const raw = APPLIED.messages.map((m) => m.raw);
  const [cast, , , dmg] = raw;
  const links = areaLinks(raw.map((m) => summarize(m)));
  const saves = links.casts[cast._id].saves;
  const [a, b] = saves.map((x) => x.token);
  const base = (t) => ({ key: t, name: t === a ? "Goblin Pyro" : "Kyra", kind: t === a ? "hostile" : "friendly", owned: false, save: { outcome: saves.find((x) => x.token === t).outcome, total: 15 } });
  const applied = { amount: 23, taken: 28, applications: [{ category: "weakness", type: "Fire", adjustment: 5 }], visibility: "gm", canUndo: true, shield: false };
  const envOf = (viewer, extra = {}) => ({ viewer, users, basic: true, targets: [{ ...base(a), applied, ...extra }, { ...base(b), applied: { amount: 11, taken: 0, applications: [{ category: "immunity", type: "fire", adjustment: -11 }], visibility: "all", canUndo: false, shield: false } }] });
  const gm = readCard(dmg, envOf(VIEW.gm));
  eq([gm.targets[0].applied.amount, gm.targets[0].applied.offered, gm.targets[0].applied.tone, gm.targets[0].applied.reasons.length], [28, 23, "up", 1], "the GM's row: took 28 of 23, and why");
  const pl = readCard(dmg, envOf(VIEW.player));
  eq([pl.targets[0].applied.amount, pl.targets[0].applied.reasons], [28, []], "a player sees what an NPC took and never why (PF2e shows that to the GM)");
  eq(pl.targets[1].applied.reasons.length, 1, "a player sees why a character with a player owner took what it took (PF2e's 'all')");
  eq(readCard(dmg, envOf(VIEW.stream)).targets[0].applied.reasons, [], "the stream login is a player here");
  eq(readCard(dmg, envOf(VIEW.player, { dexDefense: true })).targets[0].applied.reasons.length, 1, "a party that learned the creature's Defense section in the Creaturedex reads why");
  const tt = (k, d) => { let x = LANG_CC[k] ?? k; if (d) x = x.replace(/\{(\w+)\}/g, (_, n) => (n in d ? String(d[n]) : "{" + n + "}")); return x; };
  const html = renderCard(gm, { t: tt, colors: { ...MATERIAL_COLORS, ...DAMAGE_ONLY_COLORS } });
  ok(/glcc-took--up/.test(html) && /<s class="glcc-was">23<\/s><b>28<\/b>/.test(html), "the row strikes its offer and prints what got through, toned up");
  ok(/glcc-why--up/.test(html) && /Weak to /.test(html) && /PF2E\.Damage\.IWR\.ApplicationBreakdown\.weakness/.test(html), "the reason is drawn in our words, with PF2e's own wording on hover");
  ok(/glcc-why-t" style="--glcc-mat:#/.test(html), "a damage type in a reason wears its PF2e Areas colour");
  const rows = html.split('data-glcc-key="').slice(1);
  ok(/data-glcc-action="undo"/.test(rows[0]) && !/data-glcc-action="undo"/.test(rows[1]), "\"takes no damage\" offers no Undo (PF2e has nothing to revert)");
  ok(!/glcc-why/.test(renderCard(pl, { t: (k) => k }).split('data-glcc-key="')[1]), "a player's NPC row draws no reason");
  const hinted = { kind: "up", items: [{ category: "weakness", type: "fire", label: "Fire" }] };
  const pre = (viewer) => readCard(dmg, { viewer, users, basic: true, targets: [{ ...base(a), hint: hinted }] });
  ok(pre(VIEW.gm).targets[0].hint && /glcc-why--hint/.test(renderCard(pre(VIEW.gm), { t: (k) => k })) && /glcc-hmark--up/.test(renderCard(pre(VIEW.gm), { t: (k) => k })), "the GM's row hints before Apply, on the line and on the press");
  ok(!pre(VIEW.player).targets[0].hint && !pre(VIEW.stream).targets[0].hint, "only the truth gets the hint");
  ok(!/glcc-why--hint[^"]*"[^>]*>[^<]*\d/.test(renderCard(pre(VIEW.gm), { t: (k) => k })), "a hint carries no number");

  // the world glue: PF2e's numbers, caught where PF2e makes them
  const app = read("scripts/features/chat-cards/apply.mjs"), env = read("scripts/features/chat-cards/env.mjs"), idx = read("scripts/features/chat-cards/index.mjs");
  ok(/Hooks\.on\("preUpdateActor", noteTaken\)/.test(idx) && /options\?\.damageTaken/.test(app), "what got through is PF2e's own damageTaken, caught in preUpdateActor");
  ok(/pf2e\.context\?\.type !== "damage-taken"/.test(app) && /applied \? null : 0/.test(app), "\"takes no damage\" (no appliedDamage) is still tagged, with taken 0");
  ok(/if \(viewer\.truth && damage && !row\.applied\) row\.hint = hintFor/.test(env), "the env builds the hint for the truth only");
  ok(/includes\("defense"\)/.test(env) && /knownSections\(/.test(env) && !/falseSections/.test(env), "the Creaturedex opens why only on a Defense section known truly (a lie does not count)");
}

/* ── a creature's own action that calls for a save (Breath Weapon), and PF2e Toolbelt's saves ── */
{
  const { saveLinkOf } = await import("../scripts/features/chat-cards/groups.mjs");
  const { toolbeltSaves } = await import("../scripts/features/chat-cards/toolbelt.mjs");
  // the Breath Weapon card and the save rolled from its link, as a live PF2e 8.7.2 session stored them
  const LINK = '<a class="inline-check with-repost" data-pf2-traits="arcane,fire" data-pf2-roll-options="area-effect,damaging-effect" data-pf2-label="Breath Weapon DC" data-pf2-check="reflex" data-roller-role="target" data-item-uuid="Scene.S.Token.D.Actor.A.Item.BW" data-pf2-dc="36"><i inert class="fa-solid fa-person-running"></i><span class="label"><span data-visibility="gm">DC 36</span> Basic Reflex</span></a>';
  const ORIGIN = "Scene.S.Token.D.Actor.A.Item.BW";
  const card = { _id: "bw", speaker: { token: "D" }, timestamp: 1, content: "<p>deals damage (" + LINK + " save)</p>", flags: { pf2e: { origin: { uuid: ORIGIN, type: "action" } } } };
  const save = { _id: "sv", speaker: { token: "G" }, timestamp: 2, flags: { pf2e: { origin: { uuid: ORIGIN }, context: { type: "saving-throw", outcome: "criticalFailure", target: { actor: "Scene.S.Token.G.Actor.g", token: "Scene.S.Token.G" } } } } };
  const dmg = { _id: "dm", speaker: { token: "D" }, timestamp: 3, flags: { pf2e: { origin: { uuid: ORIGIN }, context: { type: "damage-roll", sourceType: "save" } } } };
  eq(saveLinkOf(card.content), { statistic: "reflex", dc: 36 }, "an action card's one inline save link reads as its save");
  eq(saveLinkOf(card.content + LINK.replace("reflex", "will")), null, "two save links: which one a row means would be a guess");
  eq(saveLinkOf('<a class="inline-check" data-pf2-check="athletics">x</a>'), null, "a skill check is not a save");
  const links = areaLinks([card, save, dmg].map((m) => summarize(m)));
  eq([links.casts.bw?.kind, links.casts.bw?.save?.statistic, links.of.sv, links.of.dm], ["action", "reflex", "bw", "bw"], "Breath Weapon's card anchors its save and its damage, as a spell's cast does");
  eq(links.casts.bw.saves.map((x) => [x.token, x.outcome]), [["Scene.S.Token.G", "criticalFailure"]], "the save rolled from the link names its saver");
  const bare = areaLinks([{ ...card, content: "<p>no save</p>" }, dmg, { ...save, _id: "sv2", timestamp: 4 }].map((m) => summarize(m)));
  eq([bare.casts.bw, bare.casts.dm?.kind, bare.of.dm, bare.of.sv2], [undefined, "damage", "dm", "dm"], "an action card that calls for no save anchors nothing; damage that calls for a save with no card before it anchors the saves after it (a sheet's @Damage)");
  eq(saveLinkOf(card.content + LINK), { statistic: "reflex", dc: 36 }, "two links to one save are one save");
  const { saveSpecOf } = await import("../scripts/features/chat-cards/groups.mjs");
  eq(saveSpecOf("deals @Damage[15d6[fire]] (@Check[reflex|dc:36|basic|options:area-effect] save)"), { statistic: "reflex", dc: 36, basic: true, options: ["area-effect"] }, "an item's own @Check names its save, basic and DC, in no language");
  eq(saveSpecOf("@Check[type:fortitude|dc:20|basic:true]"), { statistic: "fortitude", dc: 20, basic: true, options: [] }, "the older @Check syntax reads too");
  eq(saveSpecOf("@Check[fortitude|dc:20] then @Check[will|dc:20]"), null, "saves of different statistics: no guess");
  eq(saveSpecOf("@Check[athletics|dc:20]"), null, "a skill check is not a save");

  const tbMsg = { flags: { "pf2e-toolbelt": { targetHelper: { type: "damage", targets: ["Scene.S.Token.V", 3], saveVariants: { null: { basic: true, dc: 36, statistic: "reflex", saves: {
    V: { die: 4, success: "failure", value: 10, private: false, roll: "{}", statistic: "reflex" },
    H: { die: 20, success: "nope", value: 40 },
    P: { die: 12, success: "success", value: 30, private: true, roll: "{}", statistic: "reflex" } } } } } } } };
  eq(toolbeltSaves(tbMsg), { statistic: "reflex", dc: 36, basic: true, targets: ["Scene.S.Token.V"], saves: { V: { outcome: "failure", total: 10, private: false }, P: { outcome: "success", total: 30, private: true } } }, "Toolbelt's Target Helper saves read off its flag; anything not in its shape is dropped");
  eq(toolbeltSaves({ flags: { "pf2e-toolbelt": { targetHelper: { type: "damage", targets: [] } } } }), null, "a Toolbelt message with no save variant is no save");

  const env = read("scripts/features/chat-cards/env.mjs"), host = read("scripts/features/chat-cards/host.mjs"), css = read("styles/chat-cards.css");
  ok(/toolbelt\?\.saves\?\.\[tokenDoc\.id\]/.test(env) && /!tbSave\.private \|\| viewer\.truth \|\| !!tokenDoc\.actor\?\.isOwner/.test(env), "a row takes its save from Toolbelt's flag when no save message links, and a private one only for the truth and its owner");
  ok(/s\.token === uuid \|\| \(!s\.token && s\.actor && s\.actor === tokenDoc\.actor\?\.uuid\)/.test(env), "a save that names only its actor still finds its row");
  ok(/basicLinkIn\(anchor, linked\.save\?\.statistic\)/.test(host) && /PF2E\.InlineCheck\.BasicWithSave/.test(env), "a creature's action is basic when its save link says so in PF2e's own words");
  ok(/a\.inline-check\[data-pf2-check="reflex"\]/.test(host) && /links\.length === 1 \? links\[0\] : null/.test(host), "Roll save presses the action's one inline save link when there is no spell save button");
  ok(/rollFromItem\(message, toks\)/.test(host) && /statistic\.roll\(\{\s*dc: \{ value: spec\.dc \},\s*item,/.test(host), "with no card and no Toolbelt row, the save is rolled through PF2e's own Statistic from the item's @Check, the item as its origin");
  ok(/rollThroughToolbelt\(message, toks, \{ all: bulk \}\)/.test(host) && /named\.length === 1/.test(host), "with no card to roll from, a Toolbelt row is pressed only when exactly one row prints that name");
  ok(/li\.chat-message\.glcc-msg:has\(\.glcc-rows\) \.message-content \.pf2e-toolbelt-target-targetRows \{ display: none; \}/.test(css), "Toolbelt's own target rows stand down where a card draws Target Rows");
  ok(!/spell's card/.test(read("lang/chat-cards.en.json")), "the no-save message does not send a player to a spell card that may not exist");
}

/* ── A Degree an ability moved: Evasion, Juggernaut, incapacitation (live capture) ── */

{
  const ADJ = JSON.parse(read("tools/fixtures/chat-cards/pf2e-8.7.2-adjusted.json"));
  const save = ADJ.messages.find((m) => m.speaker.alias === "Merisiel");
  const plain = ADJ.messages.find((m) => m.speaker.alias === "Kyra");
  const ctx = save.flags.pf2e.context;
  eq([ctx.type, ctx.unadjustedOutcome, ctx.outcome], ["saving-throw", "success", "criticalSuccess"],
    "the capture is a Success PF2e raised to a Critical Success (unadjustedOutcome beside outcome)");
  eq(resultAdjustment(save.flavor), { adjusted: true, label: "Confident Evasion" }, "the adjustment is named from the result line's tooltip, as PF2e drew it");
  eq(resultAdjustment(plain.flavor), { adjusted: false, label: null }, "a result line with no adjusted span says nothing was adjusted");
  eq(resultAdjustment("<strong>Reflex</strong>"), null, "a flavor with no result line says nothing either way");
  eq(resultAdjustment('<div class="target-dc"><span class="adjusted increase" data-tooltip="Cover: +2">DC 22</span></div><div class="result degree-of-success">Result: <span class="success">Success</span></div>'), { adjusted: false, label: null },
    "the DC line's own adjusted span (circumstances) is not an adjustment of the Degree");
  eq(resultAdjustment('<h4 class="action"><span class="subtitle degree-of-success">(Reflex)</span></h4><div class="target-dc"><span class="adjusted" data-tooltip="Cover">DC 22</span></div><div class="result degree-of-success"><span data-tooltip="PF2E.TraitIncapacitation" class="adjusted criticalSuccess">x</span></div>'),
    { adjusted: true, label: "PF2E.TraitIncapacitation" }, "only the div that is both result and degree-of-success is read; attribute order does not matter; an i18n key is kept for the renderer");
  // PF2e's reroll rewrites the outcome and the result line, never unadjustedOutcome (CheckPF2e.rerollFromMessage)
  const reroll = structuredClone(plain);
  reroll.flags.pf2e.context.unadjustedOutcome = "success";
  eq(readCard(reroll, { viewer: VIEW.gm, users }).shifts, [], "a reroll keeping the first roll's unadjustedOutcome draws no step its result line does not show");
  eq(degreeSteps({ outcome: "criticalSuccess", unadjusted: "failure", total: 32, natural: 15, dc: 30, adjusted: true, label: "Evasion" }).map((x) => [x.from, x.to]), [["success", "criticalSuccess"]],
    "with the line confirming an adjustment, the Degree before it is worked out from the kept die, total and DC (a reroll's stored one is stale)");
  const gm = readCard(save, { viewer: VIEW.gm, users });
  eq(gm.shifts, [{ cause: "adjust", from: "success", to: "criticalSuccess", up: true, label: "Confident Evasion" }], "the save card names what raised it");
  ok(/Confident Evasion/.test(renderCard(gm)) && /raised/.test(renderCard(gm, { t: (k, d) => k === "GLCC.shift.raised" ? `raised ${d.from} to ${d.to}` : k })),
    "the save card draws the raise in words");
  eq(readCard(plain, { viewer: VIEW.gm, users }).shifts, [], "a save nothing moved draws no shift line");
  // a GM roll whispers to every GM, the stream login too
  const gmRoll = { ...save, whisper: [VIEW.gm.id, VIEW.stream.id] };
  const gmUsers = { ...users, [VIEW.gm.id]: { name: "GM", isGM: true }, [VIEW.stream.id]: { name: "Stream", isGM: true } };
  eq([readCard(gmRoll, { viewer: VIEW.stream, users: gmUsers }).privacy.gmOnly, readCard(gmRoll, { viewer: VIEW.stream, users: gmUsers }).shifts],
    [true, []], "a GM roll's own card tells the stream login nothing of what moved it");
  eq(readCard(gmRoll, { viewer: VIEW.gm, users: gmUsers }).shifts.length, 1, "the truth still reads it on a GM roll");
  // a whispered roll reaches everyone with its content hidden from non-recipients (Foundry's
  // ChatMessage#visible / #isContentVisible): a player's Self Roll is sealed for the rest of the table
  const selfRoll = { ...save, author: "self-roller", whisper: ["self-roller"] };
  const other = readCard(selfRoll, { viewer: VIEW.player, users });
  eq([other.privacy.sealed, other.degree, other.shifts, other.roll], [true, null, [], null], "another player's Self Roll is sealed: no Degree, no total, nothing of what moved it");
  eq(readCard(selfRoll, { viewer: VIEW.gm, users }).privacy.sealed, true, "Foundry hides a Self Roll from a GM who is not its recipient, and so does the card");
  const own = readCard(selfRoll, { viewer: { ...VIEW.player, id: "self-roller" }, users });
  eq([own.privacy.sealed, own.shifts.length], [false, 1], "the roller reads their own Self Roll and what moved it");
  eq(readCard(save, { viewer: VIEW.playerNoResults, users }).shifts, [], "no shift line where the Degree is not shown (a player without \"show results\")");
  eq(degreeSteps({ outcome: "criticalSuccess", unadjusted: "success", total: 21, natural: 20, dc: 25, naturalShown: true, label: "Evasion" }).map((x) => [x.cause, x.from, x.to]),
    [["natural", "failure", "success"], ["adjust", "success", "criticalSuccess"]], "a natural 20 and Evasion are two steps, in PF2e's order");
  eq(degreeSteps({ outcome: "criticalSuccess", unadjusted: "success", total: 21, natural: 20, dc: 25, naturalShown: false }).map((x) => x.cause), ["adjust"],
    "a natural's step needs the natural shown");
  ok(degreeSteps({ outcome: "failure", unadjusted: "success", label: "PF2E.TraitIncapacitation" })[0]?.up === false, "a lowered Degree reads as lowered");
  const net = renderCard(readCard(ADJ.messages.find((m) => m.flags.pf2e?.context?.type === "damage-roll"), { viewer: VIEW.gm, users, basic: true,
    targets: [{ key: "a", name: "x", save: { outcome: "success", unadjusted: "failure", total: 25, natural: 1, dc: 25, adjusted: true, label: "PF2E.TraitIncapacitation", breakdown: true } }] }));
  ok(!/glcc-rwas/.test(net), "steps that cancel out (a natural 1, then incapacitation) strike nothing on the row");
  ok(/const reads = !whisper\.length \|\| msg\?\.author\?\.id === viewer\.id \|\| \(whisper\.includes\(viewer\.id\) && \(viewer\.truth \|\| !asGM\)\);\s*const open = !!msg && reads && \(!msg\.blind \|\| viewer\.truth\);/.test(read("scripts/features/chat-cards/env.mjs"))
    && /if \(changes && \("whisper" in changes \|\| "blind" in changes\)\) redrawLinked\(message\);/.test(read("scripts/features/chat-cards/host.mjs"))
    && /row\.save = open \? \{ \.\.\.saveFacts\(msg\)/.test(read("scripts/features/chat-cards/env.mjs")),
    "a row tells what moved a save only where its viewer may read the save: never a blind one, a GM roll (whispered to every GM, the stream login too) only to the truth, a Self Roll only to its roller; Conceal and Reveal redraw the rows");
  // a fixed-value check (Assurance's 10 + proficiency) has no d20: PF2e's naturalResult is its first number
  const fixed = readCheck(JSON.stringify({ class: "CheckRoll", total: 28, terms: [{ class: "NumericTerm", number: 10 }, { class: "OperatorTerm", operator: "+" }, { class: "NumericTerm", number: 18 }], options: { degreeOfSuccess: 3 } }));
  eq([fixed.natural, fixed.face], [null, 10], "a check with no dice shows no die, and its first number is PF2e's natural for the Degree's working");
  eq(degreeSteps({ outcome: "criticalSuccess", unadjusted: "failure", total: 28, natural: fixed.natural, face: fixed.face, dc: 25, adjusted: true, label: "Evasion" }).map((x) => [x.from, x.to]),
    [["success", "criticalSuccess"]], "a fixed-value check's Degree before its adjustment is worked out from its fixed 10, never a stored one");
  eq(readCheck(save.rolls[0]).face, readCheck(save.rolls[0]).natural, "a d20 check's face is its natural");
  // the row on the damage card: the Degree it was, struck, the cause on hover
  const facts = saveFacts(save);
  eq([facts.outcome, facts.unadjusted, facts.label, facts.dc], ["criticalSuccess", "success", "Confident Evasion", 30], "saveFacts reads a save message for its row");
  const damage = ADJ.messages.find((m) => m.flags.pf2e?.context?.type === "damage-roll");
  const rowCard = readCard(damage, { viewer: VIEW.gm, users, basic: true, targets: [{ key: "a", name: "Merisiel", save: facts }, { key: "b", name: "Kyra", save: saveFacts(plain) }] });
  eq(rowCard.targets.map((r) => r.save.shifts.length), [1, 0], "the raised row carries its step, the plain one none");
  const tw = (k, d = {}) => (k === "GLCC.shift.was" ? `${d.cause} · was ${d.from}` : k);
  const rowHtml = renderCard(rowCard, { t: tw });
  ok(/class="glcc-rwas glcc-rwas--up" title="Confident Evasion: GLCC\.shift\.raised">.*?<b>Confident Evasion<\/b> · was <s>GLCC\.degree\.short\.success<\/s>/.test(rowHtml)
    && (rowHtml.match(/class="glcc-rwas /g) ?? []).length === 1 && /"GLCC\.shift\.was"/.test(read("lang/chat-cards.en.json")),
    "the raised row names its cause and strikes the Degree it was, on a line of its own; the other row has none");
  eq(readCard(damage, { viewer: VIEW.playerNoResults, users, basic: true, targets: [{ key: "a", name: "Merisiel", save: facts }] }).targets[0].save.shifts, [],
    "a player who may not see the row's Degree is not told what moved it");
}

/* ── Treat Wounds: the healing PF2e posts from a check, with the check's flags copied on ── */

{
  const TW = JSON.parse(read("tools/fixtures/chat-cards/pf2e-8.7.2-treat-wounds.json"));
  const ctx = (m) => m.flags.pf2e.context;
  eq([ctx(TW.heal).type, TW.heal.flags.pf2e.origin?.messageId, JSON.parse(TW.heal.rolls[0]).class], ["skill-check", TW.check._id, "DamageRoll"],
    "PF2e's Treat Wounds healing carries the check's skill-check context, its origin and a DamageRoll (the live capture)");
  ok(borrowedContext(TW.heal, ctx(TW.heal)) && !borrowedContext(TW.check, ctx(TW.check)), "the healing's context is the check's, borrowed; the check's own is not");
  for (const [who, viewer] of Object.entries(VIEW)) {
    const heal = readCard(TW.heal, { viewer, users });
    eq([heal.kind, heal.damage?.healing, heal.degree, heal.roll], ["damage", true, null, null], `Treat Wounds healing draws as healing, not as a second check (${who})`);
    ok(heal.damage?.critical === false, `a healing roll under a critical Treat Wounds is not a critical hit (${who})`);
    eq(heal.title, "Treat Wounds", `the healing is named for the action (${who})`);
    eq(readCard(TW.check, { viewer, users }).kind, "check", `the Treat Wounds check itself stays a check (${who})`);
  }
  const risky = structuredClone(TW.heal);
  risky.flavor = "<strong>Risky Surgery</strong>";
  eq(readCard(risky, { viewer: VIEW.gm, users }).title, "Risky Surgery", "Risky Surgery's damage keeps PF2e's own label");
  const crit = structuredClone(TW.heal);
  crit.flags.pf2e.context.outcome = "criticalSuccess";
  ok(readCard(crit, { viewer: VIEW.gm, users }).damage?.critical === false, "the check's critical success does not paint its healing as a doubled critical");
  const html = renderCard(readCard(TW.heal, { viewer: VIEW.gm, users }));
  ok(/glcc-card--damage/.test(html) && /glcc-tone-heal/.test(html) && !/glcc-card--check/.test(html), "the healing card renders as a heal card");
}

/* ── how it was made: traits, the working, the Decisive Modifiers (ADR 0026) ─── */
{
  // traits are what PF2e wrote when the roll was made, with its divider, labels and tooltip keys
  const strike = byId(GM, "fivjUpIuWbv2596R");
  eq(traitsIn(strike.flavor).map((x) => x.sep ? "|" : x.label), ["Attack", "|", "Magical", "Versatile P"], "a Strike's row is the action's traits, PF2e's divider, then the weapon's (not context.traits' bare \"attack\")");
  eq(traitsIn(strike.flavor)[2].tip, "PF2E.TraitDescriptionMagical", "a trait carries PF2e's rules-text tooltip key");
  eq(traitsIn(byId(GM, "wYoHSHG4Ud8B2Lb3").flavor).length, 4, "a damage roll's plain `tags` row is read, its `tags modifiers` row is not");
  const cast = byId(GM, "p3tkuar0K7zV2mo2");
  eq(readCard(cast, { viewer: VIEW.gm, users }).traits?.list.map((x) => x.label), ["Arcane", "Concentrate", "Fire", "Manipulate"], "a cast's row is its card header's tags");
  eq(traitsIn('<div class="tags paizo-style"> </div><div class="tags modifiers"><span class="tag">Strength +4</span></div>'), [], "an action with no traits has no row (the working row is never read as traits)");
  const rare = traitsIn('<div class="tags traits"><span class="tag" data-slug="rare">Rare</span><span class="tag" data-slug="agile">Agile</span></div>');
  eq(rare.map((x) => x.rarity), ["rare", null], "rarity is marked for its colour");
  const save = byId(GM, "Xs3R3rABEZMp4iCg");
  const tags = [{ label: "Arcane", slug: "arcane", tip: null, rarity: null }, { label: "Fire", slug: "fire", tip: null, rarity: null }];
  const saveCard = readCard(save, { viewer: VIEW.gm, users, item: { name: "Fireball", traitTags: tags } });
  ok(saveCard.traits?.vs === true && saveCard.traits.list.length === 2, "a save shows the traits of what it resists, marked vs");
  ok(!/glcc-tvs|>vs</.test(renderCard(saveCard, { t: (k) => k })), "a save's trait row says no vs of its own (its kind line names what it resists)");

  // the working: modifiersOf keeps what was set aside (the Decisive Modifiers re-stack with it); the card draws only what counted
  const map = byId(GM, "hNPd72msuQq9nE3K");
  const roller = modifiersOf(map.flags.pf2e.modifiers);
  eq(roller.map((m) => [m.label, m.on]), [["Strength", true], ["Master", true], ["Weapon Potency", true], ["Multiple Attack Penalty", true], ["Double Slice", false]], "modifiers that counted come first; a toggle left off comes last, set aside");
  const gm = readCard(map, { viewer: VIEW.gm, users });
  eq(gm.working?.roller?.map((m) => m.label), ["Strength", "Master", "Weapon Potency", "Multiple Attack Penalty"], "the working draws only the modifiers that counted (Double Slice, left off, is not drawn)");
  ok(!/glcc-mod--off|line-through/.test(renderCard(gm, { t: (k) => k })), "nothing in the working is struck");
  ok(!worthBreaking(modifiersOf([{ label: "Strength", modifier: 4, type: "ability" }, { label: "Off", modifier: 2, type: "status", ignored: true }])), "one counted modifier beside a set-aside one is not broken down");
  for (const m of GM.messages) {
    const w = readCard(m.raw, { viewer: VIEW.gm, users }).working;
    if ([...(w?.roller ?? []), ...(w?.dc?.mods ?? []), ...(w?.parts ?? [])].some((x) => x.on === false)) problems.push(`a card's working draws a modifier that did not count (${m.id})`);
  }
  ok(!worthBreaking(modifiersOf([{ label: "Modifier", slug: "base", modifier: 7, type: "untyped" }])), "a lone NPC \"Modifier +7\" is not broken down (it is the number beside the die)");
  const npc = readCard(byId(GM, "Xs3R3rABEZMp4iCg"), { viewer: VIEW.gm, users });
  eq(npc.working?.roller, null, "an NPC save's lump draws no working line");
  for (const m of GM.messages) {
    const raw = m.raw;
    const type = raw.flags?.pf2e?.context?.type;
    if (!type || type === "damage-roll" || !raw.rolls?.length) continue;
    const c = readCheck(raw.rolls[0]);
    const pl = readCard(raw, { viewer: VIEW.player, users });
    if (pl.working?.roller && !c?.breakdown) problems.push(`a player is handed modifiers PF2e hides (${m.id})`);
  }

  // a damage roll's parts, as PF2e's dialog built them
  const dmgRoll = JSON.parse(byId(GM, "wYoHSHG4Ud8B2Lb3").rolls[0]);
  eq(damagePartsOf(dmgRoll.options).map((p) => [p.formula ?? p.value, p.dtype, p.label]), [["2d8", "slashing", null], [4, null, "Strength"]], "Valeros's damage reads 2d8 slashing and Strength +4");
  const crit = { damage: { damage: { base: [{ diceNumber: 1, dieSize: "d8", damageType: "piercing" }],
    dice: [{ label: "Deadly d8", diceNumber: 1, dieSize: "d8", critical: true, enabled: true }, { label: "Sneak Attack", diceNumber: 1, dieSize: "d6", category: "precision", enabled: true }],
    modifiers: [{ label: "Weapon Specialization", modifier: 2, enabled: false }] } } };
  eq(damagePartsOf(crit, { critical: false }).map((p) => p.label), [null, "Sneak Attack", "Weapon Specialization"], "a critical-only part is left out of a hit; a toggle left off comes last");
  eq(damagePartsOf(crit, { critical: true }).map((p) => p.label), [null, "Deadly d8", "Sneak Attack", "Weapon Specialization"], "and kept on a critical");
  eq(readCard(byId(GM, "9qy3EHuE2nXrgWnr"), { viewer: VIEW.gm, users }).working?.parts ?? null, null, "a lone formula (6d6 fire) draws no parts line");

  // Decisive Modifiers: re-stacked as PF2e stacks, on both sides, situational ones only
  const mods = (list) => modifiersOf(list.map(([label, modifier, type, extra = {}]) => ({ label, modifier, type, ...extra })));
  eq(stackSum(mods([["Bless", 1, "status"], ["Heroism", 2, "status"], ["Frightened", -1, "status"], ["Sickened", -2, "status"], ["MAP", -5, "untyped"], ["Aid", 1, "untyped"]])), -4, "stacking: the highest status bonus, the lowest status penalty, every untyped modifier");
  const r = mods([["Strength", 4, "ability"], ["Master", 11, "proficiency"], ["Potency", 1, "item"], ["Bless", 1, "status", { enabled: false }], ["Heroism", 2, "status"]]);
  eq(decisiveOf({ roller: r, total: 26, dcValue: 25, face: 8 }).map((d) => d.label), [], "taking Heroism away brings Bless back: 25 against 25 still succeeds, so nothing decided it");
  eq(decisiveOf({ roller: r, total: 25, dcValue: 25, face: 8 }).map((d) => [d.label, d.from, d.to, d.up]), [["Heroism", "failure", "success", true]], "at the line, Heroism decided it (Bless alone would have left 24)");
  ok(decisiveOf({ roller: r, total: 17, dcValue: 25, face: 2 }).every((d) => d.type !== "ability" && d.type !== "proficiency" && d.type !== "item"), "ability, proficiency and item modifiers are never decisive");
  eq(decisiveOf({ roller: mods([["Modifier", 7, "untyped", { slug: "base" }]]), total: 15, dcValue: 21, face: 8 }), [], "PF2e's NPC lump is the creature's whole number, never decisive");
  // Spectre's Spectral Dagger on Augnagar (feem, 2026-12-10): 20 against AC 22, pf2e-flatten's -14 on the AC read as "raised Critical Miss to Miss"
  const flatAc = mods([["Modifier", 26, "untyped", { slug: "base" }], ["Flattened Level Proficiency", -14, "untyped", { slug: "flattened-level-proficiency" }]]);
  eq(decisiveOf({ dc: flatAc, total: 20, dcValue: 22, face: 11 }), [], "pf2e-flatten's level offset is a standing number, never decisive");
  eq(decisiveOf({ roller: mods([["Flattened Level Proficiency", -9, "untyped"]]), total: 24, dcValue: 25, face: 10 }), [], "and not on the roller's side either, matched by its label where the slug is missing");
  eq(decisiveOf({ dc: [...flatAc, ...mods([["Off-guard", -2, "circumstance"]])], total: 20, dcValue: 20, face: 11 }).map((d) => [d.label, d.from, d.to]), [["Off-guard", "failure", "success"]], "a situational modifier beside it is still tested, with the offset still counted");
  const offGuard = mods([["Off-guard", -2, "circumstance"]]);
  eq(decisiveOf({ dc: offGuard, total: 16, dcValue: 16, face: 5 }).map((d) => [d.side, d.from, d.to, d.up]), [["dc", "failure", "success", true]], "the target's off-guard on its AC decided a hit at the line, and helped the roller");
  eq(decisiveOf({ roller: mods([["Frightened 1", -1, "status"]]), total: 15, dcValue: 16, face: 10 }).map((d) => [d.from, d.to, d.up]), [["success", "failure", false]], "a penalty that cost the Degree hurt the roller");
  eq(decisiveOf({ roller: mods([["Bless", 1, "status"]]), total: 30, dcValue: 20, face: 20 }), [], "a natural 20 on a critical either way: nothing was decided by the modifier");
  eq(decisiveOf({ roller: mods([["Bless", 1, "status"]]), total: 20, dcValue: 20, face: 20 }).map((d) => [d.from, d.to]), [["failure", "success"]], "the words are the bands before the natural's step, which says its own line");

  // who sees it: the margin's visibility, the DC's own modifiers with it
  const rec = structuredClone(byId(GM, "2d09qZ4vaVQog2Hi"));
  (rec.flags[SUITE_ID] ??= {})[FLAGS.dc] = { actor: "a", token: "t", mods: [{ slug: "off-guard", label: "Off-guard", modifier: -2, type: "circumstance", enabled: true, ignored: false }] };
  const asGm = readCard(rec, { viewer: VIEW.gm, users, opposer: { name: "Goblin" } });
  ok(asGm.decisive.some((d) => d.side === "dc") && asGm.working.dc?.name === "Goblin", "the GM sees the target's off-guard and that it decided the Strike");
  const asPlayer = readCard(rec, { viewer: VIEW.player, users, opposer: { name: "Goblin" } });
  ok(!asPlayer.dc?.shown && asPlayer.decisive.length === 0 && asPlayer.working?.dc === null, "a player who may not see the margin is handed no decisive line and no DC modifiers");
  const asShown = readCard(rec, { viewer: { ...VIEW.player, metagame: { ...VIEW.player.metagame, dcs: true } }, users, opposer: { name: "Goblin" } });
  ok(asShown.decisive.some((d) => d.side === "dc"), "under PF2e's \"show DCs\" a player sees what decided it");
  const html = renderCard(asGm, { t: (k) => k });
  ok(/glcc-shift--decisive/.test(html) && /glcc-work/.test(html) && !/data-glcc-action="fold"/.test(html), "comfortable: the decisive line and the working show, nothing to open");
  const compact = renderCard(asGm, { t: (k) => k, compact: true });
  ok(/glcc-opens[^>]*data-glcc-action="fold"/.test(compact) && /glcc-shift--decisive/.test(compact), "compact: the die is the fold's press, the decisive line still shows");
  ok(html.indexOf("glcc-shift--decisive") < html.indexOf("glcc-work"), "the decisive lines come before the working");
  for (const slug of SHORT_MODS) ok(typeof LANG_CC[`GLCC.mod.short.${slug}`] === "string", `GLCC.mod.short.${slug} exists (built at runtime)`);
  ok(/case "traits"/.test(read("scripts/features/chat-cards/host.mjs")), "the trait row's \"+N\" has a branch in the host");
  ok(/glcc-traits--fit:not\(\.glcc-traits--open\)/.test(read("styles/chat-cards.css")), "compact clamps only a row that was fitted (an unfitted row wraps, it never hides traits behind no press)");

  // a reroll's other result, fortune's other d20, Assurance named where the die would be
  const rr = structuredClone(byId(GM, "fivjUpIuWbv2596R"));
  rr.flags.pf2e.context.isReroll = true;
  rr.content = '<div class="reroll-discard"><div class="dice-roll"><h4 class="dice-total">12</h4></div></div><div class="reroll-second "><div class="dice-roll"><h4 class="dice-total">34</h4></div></div>';
  rr.flavor += '<i class="fa-solid fa-circle-h reroll-indicator" data-tooltip="Rerolled with a Hero Point"></i>';
  const rrCard = readCard(rr, { viewer: VIEW.gm, users });
  eq(rrCard.reroll, { other: 12, label: "Rerolled with a Hero Point" }, "a reroll reads the result PF2e set aside and its own words for why");
  const ttr = (k, d) => { let x = LANG_CC[k] ?? k; if (d) x = x.replace(/\{(\w+)\}/g, (_, n) => (n in d ? String(d[n]) : "{" + n + "}")); return x; };
  ok(/glcc-shift--reroll[\s\S]*<s>12<\/s>/.test(renderCard(rrCard, { t: ttr })), "the card says it, the other result struck");
  const tw = structuredClone(byId(GM, "fivjUpIuWbv2596R"));
  const twRoll = JSON.parse(tw.rolls[0]);
  twRoll.terms[0].number = 2; twRoll.terms[0].results = [{ result: 18, active: true }, { result: 5, active: false, discarded: true }];
  tw.rolls[0] = JSON.stringify(twRoll);
  tw.flags.pf2e.context.rollTwice = "keep-higher";
  const twCard = readCard(tw, { viewer: VIEW.gm, users });
  eq(twCard.roll.twice, { mode: "keep-higher", other: 5 }, "fortune: the d20 set aside is read beside the kept one");
  ok(/glcc-die2[^>]*>5</.test(renderCard(twCard, { t: (k) => k })), "and drawn, faint, before it");
  eq(readCard(tw, { viewer: VIEW.player, users }).roll?.twice ?? null, readCheck(tw.rolls[0]).breakdown ? { mode: "keep-higher", other: 5 } : null, "the other d20 follows the breakdown's visibility");
  const as = structuredClone(byId(GM, "urOMnZ7c3Gk6hLwJ") ?? byId(GM, "K2cOhmh2NobHjIvd") ?? GM.messages.find((m) => m.raw.flags?.pf2e?.context?.type === "skill-check").raw);
  as.flags.pf2e.context.substitutions = [{ slug: "assurance", label: "Assurance", value: 10, selected: true, effectType: "fortune" }];
  as.rolls[0] = JSON.stringify({ class: "CheckRoll", formula: "10 + 13", total: 23, terms: [{ class: "NumericTerm", number: 10 }, { class: "OperatorTerm", operator: "+" }, { class: "NumericTerm", number: 13 }], options: {} });
  ok(/glcc-subst">Assurance</.test(renderCard(readCard(as, { viewer: VIEW.gm, users }), { t: (k) => k })), "a fixed-value check names Assurance where the die would be");

  // the one-line card (no DC, no target) draws the same marks: found missing in a live session
  const line = (raw) => { const c = structuredClone(raw); delete c.flags.pf2e.context.dc; c.flags.pf2e.context.outcome = null; delete c.flags.pf2e.context.target; const r = JSON.parse(c.rolls[0]); delete r.options.degreeOfSuccess; c.rolls[0] = JSON.stringify(r); return c; };
  const twLine = renderCard(readCard(line(tw), { viewer: VIEW.gm, users }), { t: (k) => k });
  ok(/glcc-sec--line/.test(twLine) && /glcc-die2[^>]*>5</.test(twLine), "a fortune roll with no DC still draws the set-aside d20");
  const asLine = renderCard(readCard(line(as), { viewer: VIEW.gm, users }), { t: (k) => k });
  ok(/glcc-sec--line/.test(asLine) && /glcc-subst">Assurance</.test(asLine), "Assurance with no DC is still named");
  const initCompact = renderCard(readCard(byId(GM, "UhZAaM8JmoQyddzE"), { viewer: VIEW.gm, users }), { t: (k) => k, compact: true });
  ok(/glcc-sec--line/.test(initCompact) && /glcc-opens--chev/.test(initCompact), "a one-line card's working folds behind a chevron in compact");
  ok(/glcc-sec--line[\s\S]*glcc-shift--reroll[\s\S]*<s>12<\/s>/.test(renderCard(readCard(line(rr), { viewer: VIEW.gm, users }), { t: ttr })), "a one-line card keeps its reroll's other result");
  const asCard = readCard(as, { viewer: VIEW.gm, users });
  asCard.working = { roller: [{ label: "Wis", slug: "wis", value: 3, type: "ability", on: true, ignored: false }, { label: "Expert", slug: "proficiency", value: 6, type: "proficiency", on: true, ignored: false }], dc: null, parts: null };
  ok(/data-glcc-action="fold"[^>]*>[^]*?glcc-subst">Assurance</.test(renderCard(asCard, { t: (k) => k, compact: true })), "compact: Assurance in the die's place is the press that opens the working");

  // PF2e's adjustment is part of the outcome: a +1 that moved a raw success to a critical one decided nothing under Evasion
  const evasion = { success: { label: "Evasion", amount: "criticalSuccess" } };
  const plusOne = modifiersOf([{ slug: "inspire", label: "Courage", modifier: 1, type: "status", enabled: true }]);
  eq(decisiveOf({ roller: plusOne, total: 35, dcValue: 25, face: 9 }).map((d) => d.label), ["Courage"], "without Evasion the +1 decided it");
  eq(decisiveOf({ roller: plusOne, total: 35, dcValue: 25, face: 9, adjustments: evasion }).map((d) => d.label), [], "under Evasion both land on a critical success");
  eq([adjustedDegree(2, { success: { label: "x", amount: 1 } }), adjustedDegree(3, { all: { label: "x", amount: 1 } }), adjustedDegree(0, { all: { label: "x", amount: -1 } }), adjustedDegree(1, { all: { label: "x", amount: 2 } })], [3, 3, 0, 3], "adjustments as PF2e applies them");
  // splash is stored critical: false, never doubled, and still lands on a critical hit
  const parts = { damage: { damage: { base: [], dice: [{ slug: "deadly", label: "Deadly", diceNumber: 1, dieSize: "d8", critical: true, enabled: true }], modifiers: [{ slug: "splash", label: "Splash", modifier: 1, damageType: "fire", damageCategory: "splash", critical: false, enabled: true }, { slug: "x", label: "Not doubled", modifier: 2, critical: false, enabled: true }] } } };
  eq(damagePartsOf(parts, { critical: true, degree: 3 }).map((p) => p.label), ["Deadly", "Splash", "Not doubled"], "a critical keeps every part, critical: false ones undoubled (PF2e's createDamageFormula)");
  eq(damagePartsOf(parts, { critical: false, degree: 2 }).map((p) => p.label), ["Splash", "Not doubled"], "a hit drops what lands on a critical only");
  eq(damagePartsOf(parts, { critical: false, degree: 1 }).map((p) => p.label), ["Splash"], "a miss keeps splash alone");

  // the recorder: a live DC's modifiers, as plain data, from the side whose statistic it is
  const ctx = { type: "attack-roll", target: { actor: { uuid: "Actor.gob" }, token: { uuid: "Scene.s.Token.gob" } },
    dc: { value: 16, statistic: { actor: { uuid: "Actor.gob" }, modifiers: [{ slug: "off-guard", label: "Off-guard", modifier: -2, type: "circumstance", enabled: true }, { slug: "x", label: "Zero", modifier: 0 }] } } };
  eq(dcSnapshot(ctx), { actor: "Actor.gob", token: "Scene.s.Token.gob", mods: [{ slug: "off-guard", label: "Off-guard", modifier: -2, type: "circumstance", enabled: true, ignored: false }] }, "the recorder keeps the DC's modifiers and whose they are");
  eq(dcSnapshot({ dc: { value: 30 } }), null, "a printed DC (no statistic) records nothing");
  eq(CREATION_FLAGS.dc, FLAGS.dc, "Chat Cards reads the flag core writes");
  const core = read("scripts/core/pf2e-message-flags.mjs");
  ok(/registerWrapper\("game\.pf2e\.Check\.roll"/.test(core) && /finally \{[\s\S]*inFlight\.splice/.test(core), "Check.roll is wrapped through the suite's registry and the in-flight entry always leaves");
  ok(/preDeleteChatMessage", rememberReplaced/.test(core) && /context\?\.isReroll/.test(core), "a reroll keeps the creation flags of the message PF2e deleted to make it");
  eq(byId(GM, "fivjUpIuWbv2596R").flags.pf2e.context.actor, "TMDFyqQtryffdHvE", "PF2e 8.7.2 stores the context's actor as a bare id (the captured world)");
  // a spell card's save button hands Check.roll a bare DC; the spell's casting DC is where its modifiers are
  const spellDc = { value: 16, actor: { uuid: "Actor.ez" }, modifiers: [{ slug: "frightened", label: "Frightened 1", modifier: -1, type: "status", enabled: true }] };
  eq(dcSnapshot({ type: "saving-throw", dc: { value: 16 }, item: { spellcasting: { statistic: { dc: spellDc } } }, origin: { actor: { uuid: "Actor.ez" } } })?.mods?.map((m) => m.label), ["Frightened 1"], "a save from a spell's button records the caster's spell DC modifiers");
  eq(dcSnapshot({ type: "saving-throw", dc: { value: 18 }, item: { spellcasting: { statistic: { dc: spellDc } } } }), null, "only while the spell's DC is the one the save is rolled against");
}


/* ── the recorder, driven: Check.roll wrapped, two checks in flight at once, a reroll ─────────── */
{
  const saved = { game: globalThis.game, Hooks: globalThis.Hooks, foundry: globalThis.foundry, libWrapper: globalThis.libWrapper };
  const hooks = {};
  globalThis.Hooks = { on: (n, fn) => { (hooks[n] ??= []).push(fn); }, once: () => {} };
  globalThis.foundry = { utils: { deepClone: (x) => structuredClone(x) } };
  delete globalThis.libWrapper;
  const gates = [];
  const made = [];
  // PF2e's Check.roll as far as the recorder sees it: an await (the roll dialog), then its message,
  // whose context carries what PF2e stores of the check (the roller's bare id, the target token's uuid)
  globalThis.game = { system: { id: "pf2e" }, user: { id: "u1", targets: new Set() }, combat: null, pf2e: { Check: {
    async roll(_check, ctx) {
      await new Promise((go) => gates.push(go));
      // a later wrapper may move the DC (another feature's) before PF2e stores it
      if (ctx.bumpDc) ctx.dc.value += 4;
      // PF2e stores the context spread (pf2e.mjs `E = { ...t, ... }`), the actor as its id, the target as uuids
      const stored = { ...ctx, actor: ctx.actor?.id ?? null, identifier: ctx.identifier ?? null, dc: { value: ctx.dc?.value }, target: ctx.target ? { token: ctx.target.token?.document?.uuid } : null, isReroll: !!ctx.isReroll };
      const data = { flags: { pf2e: { context: stored } } };
      const doc = { flags: data.flags, updateSource(u) { this.made = u; } };
      for (const fn of hooks.preCreateChatMessage ?? []) fn(doc, data, {}, "u1");
      made.push({ ctx, dc: doc.made?.[`flags.${SUITE_ID}.${CREATION_FLAGS.dc}`] ?? null, doc });
      return doc;
    } } } };
  const core = await import("../scripts/core/pf2e-message-flags.mjs?driven");
  core.bindCreationFlags();
  const dcOf = (tok, label, value = 16) => ({ value, statistic: { actor: { uuid: `Actor.${tok}` }, modifiers: [{ slug: label.toLowerCase(), label, modifier: -2, type: "circumstance", enabled: true }] } });
  const strike = (tok, label, value) => ({ type: "attack-roll", actor: { id: "val" }, identifier: "val.longsword.melee", dc: dcOf(tok, label, value), target: { actor: { uuid: `Actor.${tok}` }, token: { document: { uuid: `Scene.s.Token.${tok}` } } } });
  // two Strikes by one creature, both dialogs open, the first one confirmed first
  const r1 = game.pf2e.Check.roll({}, strike("gobA", "Off-guard"));
  const r2 = game.pf2e.Check.roll({}, strike("gobB", "Prone"));
  // and a bare-DC check by the same creature (a printed Breath Weapon DC): it has no breakdown of its own
  const r3 = game.pf2e.Check.roll({}, { type: "attack-roll", actor: { id: "val" }, identifier: "val.longsword.melee", dc: { value: 30 } });
  gates[0](); await r1; gates[2](); await r3; gates[1](); await r2;
  const by = (tok) => made.find((m) => m.ctx.target?.token?.document?.uuid === `Scene.s.Token.${tok}`);
  eq(by("gobA")?.dc?.mods?.map((m) => m.label), ["Off-guard"], "two checks in flight: each message records its own target's DC");
  eq(by("gobB")?.dc?.mods?.map((m) => m.label), ["Prone"], "two checks in flight: the other keeps its own");
  eq(made.find((m) => m.ctx.dc?.value === 30)?.dc ?? null, null, "a bare-DC check borrows no other check's breakdown");
  // a bare check that stores the same keys (same DC, no target) and a DC moved by a later wrapper
  const r4 = game.pf2e.Check.roll({}, { ...strike("gobC", "Off-guard"), bumpDc: true });
  const r5 = game.pf2e.Check.roll({}, { type: "attack-roll", actor: { id: "val" }, identifier: "val.longsword.melee", dc: { value: 16 } });
  gates[4](); await r5; gates[3](); await r4;
  eq(by("gobC")?.dc?.mods?.map((m) => m.label), ["Off-guard"], "a DC a later wrapper moved still finds its own breakdown");
  eq(made.find((m) => m.ctx.dc?.value === 16 && !m.ctx.target)?.dc ?? null, null, "a bare check with the same keys, in flight beside one with a breakdown, borrows nothing");
  ok(made.every((m) => !(core.CHECK_MARK in m.ctx)), "the mark leaves the live context when the call ends");
  // a reroll: PF2e deletes the old message, then posts the new one with its own flags alone
  const old = { flags: { pf2e: { context: { type: "attack-roll", actor: "val", identifier: "val.longsword.melee" } }, [SUITE_ID]: { cc: { dc: { actor: "Actor.gobA", token: null, mods: [] } } } } };
  for (const fn of hooks.preDeleteChatMessage ?? []) fn(old, {}, "u1");
  game.user.targets = new Set([{ document: { uuid: "Scene.s.Token.late" }, actor: { uuid: "Actor.late" } }]);
  const rr = game.pf2e.Check.roll({}, { ...strike("gobA", "Off-guard"), isReroll: true });
  gates[5](); await rr;
  const re = made.at(-1).doc.made ?? {};
  eq(re[`flags.${SUITE_ID}.${CREATION_FLAGS.dc}`]?.actor, "Actor.gobA", "a reroll carries the DC of the message it replaces");
  ok(!(`flags.${SUITE_ID}.${CREATION_FLAGS.targets}` in re), "a reroll takes no targets the old message did not have");
  // the reroll of a message that carried no suite flags at all takes none either
  const bare = { flags: { pf2e: { context: { type: "attack-roll", actor: "val", identifier: "val.longsword.melee" } } } };
  for (const fn of hooks.preDeleteChatMessage ?? []) fn(bare, {}, "u1");
  const rb = game.pf2e.Check.roll({}, { type: "attack-roll", actor: { id: "val" }, identifier: "val.longsword.melee", dc: { value: 16 }, isReroll: true });
  gates[6](); await rb;
  ok(!(`flags.${SUITE_ID}.${CREATION_FLAGS.targets}` in (made.at(-1).doc.made ?? {})), "the reroll of an unflagged message takes no current targets");
  // two rerolls of one Strike, both old messages deleted before either reroll is posted: each takes its own
  const oldOf = (mark, tok) => ({ flags: { pf2e: { context: { type: "attack-roll", actor: "val", identifier: "val.longsword.melee", [core.CHECK_MARK]: mark } }, [SUITE_ID]: { cc: { dc: { actor: `Actor.${tok}`, token: null, mods: [] } } } } });
  for (const fn of hooks.preDeleteChatMessage ?? []) { fn(oldOf("m.1", "first"), {}, "u1"); fn(oldOf("m.2", "second"), {}, "u1"); }
  const reOf = (mark) => { const data = { flags: { pf2e: { context: { type: "attack-roll", actor: "val", identifier: "val.longsword.melee", isReroll: true, [core.CHECK_MARK]: mark } } } }; const doc = { flags: data.flags, updateSource(u) { this.made = u; } }; for (const fn of hooks.preCreateChatMessage ?? []) fn(doc, data, {}, "u1"); return doc.made?.[`flags.${SUITE_ID}.${CREATION_FLAGS.dc}`]?.actor ?? null; };
  eq([reOf("m.1"), reOf("m.2")], ["Actor.first", "Actor.second"], "overlapping rerolls each carry their own message's flags (by the mark PF2e copies)");
  Object.assign(globalThis, saved);
  for (const [k, v] of Object.entries(saved)) if (v === undefined) delete globalThis[k];
}

/* ── Flatfinder's competence band: a section of the card (ADR 0020) ──────────
   The band says the total, so it is in the model exactly where the total is and nowhere else; it
   is drawn at render time and never stored; it climbs only on a card that just landed; and on a
   check with no DC (a competence check proper, and Treat Wounds under Flatfinder) it is the result. */
{
  const { COMPETENCE_CASES, competenceCases } = await import("./chat-cards-preview-env.mjs");
  const { COMPETENCE_BANDS } = await import("../scripts/features/flatfinder/constants.js");
  const FF = JSON.parse(read("lang/flatfinder.en.json"));
  const COMP = { competence: { mode: "all" } };
  const cases = competenceCases(GM.messages);
  eq(cases.length, COMPETENCE_CASES.length, "every competence case is built from the captured skill check");
  const raw = (id) => cases.find((c) => c.id === id)?.raw;
  const bandOf = (id, viewer = VIEW.gm, env = COMP) => readCard(raw(id), { viewer, users, ...env }).competence;
  const t = (k) => FF[k] ?? LANG_CC[k] ?? k;
  const draw = (id, viewer = VIEW.gm, opts = {}) => renderCard(readCard(raw(id), { viewer, users, ...COMP }), { t, ...opts });

  // off with the feature, or with its badge setting: no env, no band, for anyone
  for (const m of [...GM.messages, ...cases]) for (const [who, viewer] of Object.entries(VIEW)) {
    ok(readCard(m.raw, { viewer, users }).competence == null, `${m.id} as ${who}: no competence band without Flatfinder's env`);
    ok(readCard(m.raw, { viewer, users, competence: { mode: "off" } }).competence == null, `${m.id} as ${who}: no competence band with the badge setting off`);
  }
  // privacy: the band is where the total is, for every message and every viewer
  for (const m of [...GM.messages, ...PLAYER.messages, ...cases]) for (const [who, viewer] of Object.entries(VIEW)) {
    const card = readCard(m.raw, { viewer, users, ...COMP });
    const where = `${m.id} ${card.type ?? card.kind} as ${who}`;
    const type = m.raw.flags?.pf2e?.context?.type;
    if (card.privacy.sealed) ok(card.competence == null, `${where}: a sealed card carries no competence band`);
    if (card.competence) {
      ok(Number.isFinite(card.roll?.total), `${where}: a band is in the model only beside the total it says`);
      ok(card.kind === "check" && (type === "skill-check" || type === "perception-check"), `${where}: only a skill or Perception check carries a band`);
      eq(Object.keys(card.competence).sort(), ["index", "key", "label", "shifts"], `${where}: the band's model is the band alone`);
      if (card.competence.shifts.some((x) => x !== "lore")) ok(card.roll.natural != null, `${where}: a natural's chip needs the die shown to this viewer`);
    } else if (!card.privacy.sealed && card.kind === "check" && (type === "skill-check" || type === "perception-check")) {
      ok(false, `${where}: a skill check whose total is shown carries its band`);
    }
  }
  ok(readCard(byId(GM, "pJA0ZffIZ78B0zPg"), { viewer: VIEW.gm, users, competence: { mode: "skills" } }).competence == null, "Perception carries a band only in the badge's all mode");
  ok(readCard(byId(GM, "pJA0ZffIZ78B0zPg"), { viewer: VIEW.gm, users, ...COMP }).competence?.key === "impressive", "the GM reads a blind Perception check's band (22: Impressive)");
  ok(readCard(byId(GM, "fivjUpIuWbv2596R"), { viewer: VIEW.gm, users, ...COMP }).competence == null, "a Strike is not a competence check");
  ok(readCard(byId(GM, "UhZAaM8JmoQyddzE"), { viewer: VIEW.gm, users, ...COMP }).competence == null, "initiative is not a competence check");
  {
    const TW = JSON.parse(read("tools/fixtures/chat-cards/pf2e-8.7.2-treat-wounds.json"));
    ok(readCard(TW.heal, { viewer: VIEW.gm, users, ...COMP }).competence == null, "Treat Wounds' healing borrows the check's context and carries no band");
    ok(readCard(TW.check, { viewer: VIEW.gm, users, ...COMP }).competence != null, "the Treat Wounds check itself carries its band");
  }
  // a blind roll stays sealed: no band in the model, none in the markup
  for (const who of ["player", "playerNoResults", "stream"]) {
    ok(bandOf("ffcompBlind000015", VIEW[who]) == null, `a blind skill check has no band for ${who}`);
    ok(!/ff-csec|Impressive|flatfinder/.test(draw("ffcompBlind000015", VIEW[who])), `a blind skill check draws no band for ${who}`);
  }
  eq(bandOf("ffcompBlind000015")?.key, "impressive", "the GM reads a blind skill check's band");

  // the bands, the shifts and the v2.2 names, through the reader
  eq(["ffcompNoDcNeg0004", "ffcompNoDcGross05", "ffcompNoDcDecent6", "ffcompNoDcSolid07", "ffcompNoDcAmaz008", "ffcompNoDcExtra09"].map((id) => bandOf(id)?.key),
    ["disastrous", "inept", "passable", "solid", "remarkable", "phenomenal"], "each total reads its band");
  eq([bandOf("ffcompLore0000010").key, bandOf("ffcompLore0000010").shifts], ["solid", ["lore"]], "a Lore check (12) reads one band up, and says why");
  eq([bandOf("ffcompNat20000011").key, bandOf("ffcompNat20000011").shifts], ["remarkable", ["nat20"]], "a natural 20 (24) reads one band up, and says why");
  eq([bandOf("ffcompNat10000012").key, bandOf("ffcompNat10000012").shifts], ["inept", ["nat1"]], "a natural 1 (6) reads one band down, and says why");
  eq(bandOf("ffcompDcCrit00003").shifts, ["lore", "nat20"], "a Lore check on a natural 20 carries both shifts, in the order they applied");
  // a roll whose breakdown PF2e hides from this viewer: the band is the result all the same, its natural's chip is not said
  {
    const hidden = structuredClone(raw("ffcompNat20000011"));
    const roll = JSON.parse(hidden.rolls[0]);
    roll.options.showBreakdown = false;
    hidden.rolls = [JSON.stringify(roll)];
    const card = readCard(hidden, { viewer: VIEW.player, users, ...COMP });
    eq([card.roll.natural, card.competence.key, card.competence.shifts], [null, "remarkable", []], "a hidden natural 20 moves the band and prints no chip for it");
    ok(!/Nat 20|data-step="5"/.test(renderCard(card, { t })), "the card of a hidden natural 20 says the band and not the die");
    eq(readCard(hidden, { viewer: VIEW.gm, users, ...COMP }).competence.shifts, ["nat20"], "the GM reads why");
  }

  // with no Degree to show the band is the result: on the stamp, the section the ladder alone
  for (const id of ["ffcompNoDcSolid07", "ffcompTreat000013", "ffcompBattle00014"]) {
    const card = readCard(raw(id), { viewer: VIEW.gm, users, ...COMP });
    const html = renderCard(card, { t });
    ok(card.degree == null && card.dc == null && card.competence != null, `${id}: a check with no DC has no Degree and has a band`);
    ok(new RegExp(`glcc-stamp-w\">${t(card.competence.label)}<`).test(html), `${id}: with no Degree the stamp says the band`);
    ok(/class="ff-root ff-csec [^"]*is-lead/.test(html) && !/ff-label/.test(html), `${id}: the section is the ladder alone (the stamp has said the band)`);
    ok(/glcc-tone-none/.test(html) && !/glcc-sec--line/.test(html), `${id}: the band's stamp stands on steel, never in a Degree's colour`);
    ok(!/undefined|NaN|\[object/.test(html), `${id}: the card prints no undefined`);
  }
  // beside a Degree the stamp is the Degree's, and the band is named in its own section
  for (const id of ["ffcompDc000000001", "ffcompDcFail00002", "ffcompDcCrit00003"]) {
    const card = readCard(raw(id), { viewer: VIEW.gm, users, ...COMP });
    const html = renderCard(card, { t });
    ok(card.degree != null && card.competence != null, `${id}: a check against a DC has its Degree and its band`);
    ok(html.includes(`glcc-stamp-w">${t(`GLCC.degree.${card.degree.key}`)}<`), `${id}: the stamp says the Degree`);
    ok(new RegExp(`class=\"ff-label\">${t(card.competence.label)}<`).test(html) && !/is-lead/.test(html), `${id}: the band is named in its section, under the Degree`);
    ok(html.indexOf("glcc-res") < html.indexOf("ff-csec"), `${id}: the section sits under the stamp`);
  }
  // a player PF2e shows no results to reads no Degree: the band is what the card says
  {
    const card = readCard(raw("ffcompDc000000001"), { viewer: VIEW.playerNoResults, users, ...COMP });
    const html = renderCard(card, { t });
    ok(card.degree == null && /glcc-stamp-w">Amazing</.test(html) && /is-lead/.test(html) && !/Success/.test(html), "without \"show results\" the band stands where the Degree would, and no Degree is said");
  }
  // the ladder: eight steps, lit to the band
  for (const [i, band] of COMPETENCE_BANDS.entries()) {
    const total = Number.isFinite(band.min) ? band.min : -3;
    const one = competenceCases(GM.messages, [{ id: `ffcompLadder${i}`, name: "Arcana", slug: "arcana", d20: 10, mod: total - 10 }])[0].raw;
    const html = renderCard(readCard(one, { viewer: VIEW.gm, users, ...COMP }), { t });
    const ladder = /class="ff-ladder"[^>]*>((?:<i[^>]*><\/i>)+)</.exec(html)?.[1] ?? "";
    eq([(ladder.match(/<i/g) ?? []).length, (ladder.match(/is-on/g) ?? []).length, (ladder.match(/is-at/g) ?? []).length], [8, i, 1], `${band.key}: the ladder is eight steps, ${i} lit under the band's own`);
    ok(html.includes(`flatfinder-tier-${band.key}`) && html.includes(FF[band.label]), `${band.key}: the section carries the band's tone and its name`);
  }

  // never stored: reading and drawing leave the message as PF2e stored it, and nothing writes the markup back
  {
    const before = JSON.stringify(raw("ffcompDcCrit00003"));
    draw("ffcompDcCrit00003");
    eq(JSON.stringify(raw("ffcompDcCrit00003")), before, "reading and drawing a band changes nothing in the stored message");
    for (const m of cases) ok(!/ff-csec|flatfinder-competence|Competence/.test(JSON.stringify(m.raw)), `${m.id}: the stored message holds no band`);
    const host = read("scripts/features/chat-cards/host.mjs");
    ok(!/competence/i.test(host.replace(/competence: competenceEnv\(\)|competenceEnv/g, "")), "the host only looks the badge setting up: who sees a band is read.mjs's decision");
    ok(/competence: competenceEnv\(\)/.test(host), "the host hands the reader Flatfinder's badge setting");
    const envSrc = read("scripts/features/chat-cards/env.mjs");
    ok(/Suite\.enabled\("flatfinder"\)/.test(envSrc) && /ff\.competenceBadge/.test(envSrc), "the env carries a mode only while Flatfinder is on, from its own setting");
    ok(!/content/.test(read("scripts/features/flatfinder/competence-model.mjs").replace(/\/\*[\s\S]*?\*\//g, "")), "the competence model reads rolls and flags, never a message's content");
  }

  // the fresh-card rule: the climb is the card's landing beat, and nothing else animates the section
  {
    const ffCss = read("styles/flatfinder.css").replace(/\/\*[\s\S]*?\*\//g, "");
    const rules = [...ffCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((x) => [x[1].trim(), x[2]])// the band's tone is one rule for the badge and the section; everything else about the section is its own
      .filter(([sel]) => /\.ff-csec/.test(sel.replace(/:is\(\.ff-comp, \.ff-csec\)\.flatfinder-tier-[a-z]+/g, "")));
    ok(rules.length > 8, "flatfinder.css states the section form");
    for (const [sel, body] of rules) {
      ok(/\.glcc-card/.test(sel), `${sel}: the section form lives under the Chat Card root (ADR 0020)`);
      if (/animation|transition/.test(body)) ok(/\.glcc-card\.glcc-landed/.test(sel), `${sel}: the section moves only on a card that just landed`);
    }
    ok(rules.some(([sel, body]) => /\.glcc-card\.glcc-landed .*\.ff-ladder/.test(sel) && /animation:/.test(body)), "a landing card climbs its ladder");
    ok(rules.some(([sel, body]) => /\.glcc-card\.glcc-pending \.ff-csec/.test(sel) && /visibility:\s*hidden/.test(body)), "the band waits for the dice with the stamp: it says the total");
    ok(!/is-fresh/.test(draw("ffcompDcCrit00003")) && !/is-fresh/.test(read("scripts/features/chat-cards/render.mjs")), "the section takes no freshness of its own: a redrawn card or the log on load is never landed");
    ok(/glcc-pending/.test(draw("ffcompDcCrit00003", VIEW.gm, { state: { pending: true } })), "a pending card with a band is pending");
    const pendingCss = read("styles/chat-cards.css");
    ok(/\.glcc-card\.glcc-pending :is\([^)]*\.glcc-stamp/.test(pendingCss), "the stamp, which says the band on a check with no Degree, is hidden while the dice roll");
    ok(!/\.ff-|flatfinder/.test(pendingCss.replace(/\/\*[\s\S]*?\*\//g, "")), "Chat Cards writes no rule against Flatfinder's classes (ADR 0020)");
  }

  // the badge stands down where the card draws the band, and every string the section prints has a key
  {
    const badge = read("scripts/features/flatfinder/competence.js");
    ok(/if \(chatCardsDraws\(\)\) return;/.test(badge) && badge.indexOf("if (chatCardsDraws()) return;") < badge.indexOf("const result = computeCompetence(message)"), "with Chat Cards drawing the log the badge is not drawn beside the section");
    ok(/CHAT_CARDS_CSS\.bodyOn/.test(badge), "the badge reads Chat Cards' own body mark, set only once it draws the log");
    for (const k of ["Competence.Caption", "Competence.Step", ...["Lore", "Nat20", "Nat1"].flatMap((x) => [`Competence.Shift.${x}`, `Competence.Adjust.${x}`])]) ok(`PF2E-FLATFINDER.${k}` in FF, `PF2E-FLATFINDER.${k} is in lang/flatfinder.en.json`);
    for (const b of COMPETENCE_BANDS) ok(b.label in FF, `${b.label} is in lang/flatfinder.en.json`);
    ok(!/PF2E-FLATFINDER\./.test(cases.map((c) => draw(c.id)).join("")), "every Flatfinder string the section prints resolves");
  }
}

if (problems.length) {
  console.error(`chat-cards-check: ${problems.length} problem(s)\n  - ${problems.join("\n  - ")}`);
  process.exit(1);
}
console.log(`chat-cards-check: ${passed} checks passed.`);
