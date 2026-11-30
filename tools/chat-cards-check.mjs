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
import { readCheck, readDamage, flavorParts } from "../scripts/features/chat-cards/rolls.mjs";
import { headingOf, readCard, rowAmount } from "../scripts/features/chat-cards/read.mjs";
import { areaLinks, summarize, turnGroups } from "../scripts/features/chat-cards/groups.mjs";
import { BASIC_SAVE_MULTIPLIER, DAMAGE_TYPES, DEGREES, FLAGS, PREFIX, SETTINGS, ownFlag } from "../scripts/features/chat-cards/constants.mjs";
import { DAMAGE_ONLY_COLORS, MATERIAL_COLORS } from "../scripts/features/pf2e-aoe/render/look.mjs";
import { expectedValue, mergeConflict, mergeOffer, mergeRolls, mergeable, mergedMessageData, sourcesOf, splitData, targetKeys, TOOLBELT_ID } from "../scripts/features/chat-cards/merge.mjs";
import { renderCard } from "../scripts/features/chat-cards/render.mjs";
import { SUITE_ID } from "../scripts/core/const.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (p) => readFileSync(ROOT + p, "utf8").replace(/\r\n/g, "\n");
const problems = [];
let passed = 0;
const ok = (cond, msg) => { if (cond) passed++; else problems.push(msg); };
const eq = (a, b, msg) => ok(Object.is(a, b) || JSON.stringify(a) === JSON.stringify(b), `${msg}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);

const GM = JSON.parse(read("tools/fixtures/chat-cards/pf2e-8.7.2-gm.json"));
const PLAYER = JSON.parse(read("tools/fixtures/chat-cards/pf2e-8.7.2-player.json"));
const APPLIED = JSON.parse(read("tools/fixtures/chat-cards/pf2e-8.7.2-applied.json"));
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
    if (card.shift) ok(card.degree != null && card.roll?.natural != null, `${where}: a shift line needs the Degree and the natural shown`);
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
  eq(shifted.shift, { from: "success", to: "criticalSuccess", natural: 20 }, "a natural 20 that raised a Hit is named");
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
    const saver = src.match(/static async #n\(\{ event: e, saveType: t, origin: n, item: r, dc: i \}\) \{[\s\S]{0,400}/)?.[0] ?? null;
    ok(saver && beforeAwait(saver, "game.user.getActiveTokens()"), "PF2e's spell-save roller must read the selection before any await");
    ok(saveAt >= 0 || /case `spell-save`/.test(src), "PF2e's chat card still has a spell-save action");
    ok(/revertDamage:\s*ChatLogPF2e\.#\w/.test(src), "PF2e's chat log still answers revertDamage (row Undo presses it)");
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
  ok(/env\.canSplit = mayRewrite\(message\) && !hasApplied\(message\.id\)/.test(host), "Split is not offered while applied damage stands (its Undo lives on the merged message)");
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
  ok(!/glcc-btn/.test(render) && /glcc-ib/.test(render), "every press is an icon button: no full-width rows");

  const css = read("styles/chat-cards.css");
  for (const tone of ["crit", "heal"]) ok(new RegExp(`\\.glcc-plate--${tone} \\{ background: var\\(--glcc-`).test(css), `the ${tone} plate's ground is a --glcc-* token`);
  ok(/\.glcc-plate \{[^}]*background: var\(--glcc-paper\)/.test(css), "a damage plate is paper at face value");
  ok(/\.glcc-tone-failure \.glcc-stamp::before/.test(css), "a Failure's ink stamp has its drawn edge (it would not stand out of the card without one)");
  ok(/\.glcc-total--plate \{[^}]*background: var\(--glcc-steel\)/.test(css), "a roll with no Degree stands on steel");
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
  const notesFor = (truth, { extra = [], owner = null } = {}) => {
    const items = [{ name: "all", dataset: { visibility: "all" } }, { name: "gm", dataset: { visibility: "gm" } }, ...extra].map((x) => ({ ...x, dataset: { ...x.dataset }, gone: false }));
    const live = () => items.filter((x) => !x.gone);
    const el = (x) => ({ dataset: x.dataset, remove: () => { x.gone = true; } });
    const notes = { querySelectorAll: (sel) => { const v = /^\[data-visibility="(\w+)"\]$/.exec(sel)?.[1]; return v ? live().filter((x) => x.dataset.visibility === v).map(el) : []; }, querySelector: (sel) => (sel === "li" ? live()[0] ?? null : null) };
    const moved = [];
    const rules = { append: (n) => moved.push(n) };
    const li = { querySelector: (sel) => (sel === ".message-header ul.notes" ? notes : null) };
    const root = { querySelector: (sel) => (sel === '[data-glcc-slot="rules"]' ? rules : null) };
    fillSlots(li, root, {}, { truth, owner });
    return { moved: moved.length, kept: live().map((x) => x.name).join(",") };
  };
  /* a check whose Degree this viewer is not shown is the one-line layout: it carries the slot too,
     or a note (Confident Finisher's half damage) stays buried in the hidden header */
  const { renderCard } = await import("../scripts/features/chat-cards/render.mjs");
  const bare = readCard(byId(GM, "fivjUpIuWbv2596R"), { viewer: VIEW.playerNoResults, users });
  ok(bare.degree == null && /glcc-sec--line/.test(renderCard(bare)) && /data-glcc-slot="rules"/.test(renderCard(bare)), "a one-line check (no Degree shown, no Target Rows) still carries the notes' slot");
  eq(notesFor(false), { moved: 1, kept: "all" }, "a GM-only roll note never reaches the card of a viewer short of the truth (the stream login)");
  eq(notesFor(true), { moved: 1, kept: "all,gm" }, "the truth keeps a GM-only roll note on the card");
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
}

if (problems.length) {
  console.error(`chat-cards-check: ${problems.length} problem(s)\n  - ${problems.join("\n  - ")}`);
  process.exit(1);
}
console.log(`chat-cards-check: ${passed} checks passed.`);
