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
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readCheck, readDamage, flavorParts } from "../scripts/features/chat-cards/rolls.mjs";
import { headingOf, readCard, rowAmount } from "../scripts/features/chat-cards/read.mjs";
import { areaLinks, summarize, turnGroups } from "../scripts/features/chat-cards/groups.mjs";
import { BASIC_SAVE_MULTIPLIER, DAMAGE_TYPES, DEGREES, FLAGS, PREFIX, SETTINGS, ownFlag } from "../scripts/features/chat-cards/constants.mjs";
import { DAMAGE_ONLY_COLORS, MATERIAL_COLORS } from "../scripts/features/pf2e-aoe/render/look.mjs";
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
  ok(/const rules = SLOT\("rules", "glcc-rules"\);/.test(ren) && (ren.match(/\$\{rules\}|\+ rules\b/g) ?? []).length === 4, "a check (in both its layouts), a damage and an item card each carry the notes' slot");
  ok(/li\.chat-message\.glcc-msg > \.message-header \{ display: none; \}/.test(css) && /\.glcc-rules:empty \{ display: none; \}/.test(css) && /\.glcc-rules a:is\(\.inline-check, \.inline-roll\)/.test(css), "the header stays hidden, an empty notes slot takes no room, and an inline check in a note is a press in the card's look");
}

if (problems.length) {
  console.error(`chat-cards-check: ${problems.length} problem(s)\n  - ${problems.join("\n  - ")}`);
  process.exit(1);
}
console.log(`chat-cards-check: ${passed} checks passed.`);
