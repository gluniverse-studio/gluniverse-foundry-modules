/**
 * tools/pf2e-dedications-pins.mjs — the dedication tabs, Treat Condition and
 * One Shot, One Kill's arm. Run from
 * `tools/pf2e-kits-check.mjs`, which hands it its `ok` and `section`.
 *
 * Everything here fails without a word. A `data-ded` verb with no branch in
 * `dedPress` is a press that does nothing. A thrall written by anyone but the
 * authority GM, or from a payload the GM did not re-derive, is a player
 * placing tokens. A thrall has the trait's fixed numbers and nothing else
 * (Impossible Magic: it fails every check, so it has no AC or saves to
 * derive); a number that follows the caster, or campaign data in this public
 * package, is wrong. Its Strike and Escape are the caster's spell attack at
 * the caster's MAP; a Muscle Barrier the GM does not re-measure is a barrier
 * flung across the map. An ellipsis is a name the player cannot read. A Treat
 * Condition press that writes the condition itself decides a counteract the
 * GM alone can judge (the source's DC and rank are theirs). And One Shot, One
 * Kill armed on a Perception initiative, or armed twice into an off state,
 * is a deed the player did not earn or lost.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DED_IDS, DED_VERBS, DEDICATIONS, dedVerb, dedicationsOf } from "../scripts/features/pf2e-rail/kits/dedication.mjs";
import { DEDPANEL, DEDTABS } from "../scripts/features/pf2e-rail/kits/dedication-view.mjs";
import { BARRIER_REACH, COMMAND_VERBS, MAP_STEP, RAISE_RANGE, STRIKE_TYPES, THRALL_BEAT, THRALL_SIZES, THRALL_TRAIT, barrierAllowed, strikeDice, strikeFormula, thrallBeats, thrallStrike, thrallsAt, thrallsOf, withinFeet, raiseAllowed } from "../scripts/features/pf2e-rail/kits/thralls.mjs";
import { MEDICBAR } from "../scripts/features/pf2e-rail/view.mjs";
import { TC_ANSWERS, tcStrip } from "../scripts/features/pf2e-rail/treat-condition.mjs";
import { TREATABLE, treatableOf } from "../scripts/features/pf2e-rail/medic.mjs";
import { OSOK, armOneShot, osokToggle, stealthInitiative } from "../scripts/core/pf2e-osok.mjs";
import { KIT_NECRO, MEDIC_MODEL } from "./pf2e-rail-fixtures.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (p) => readFileSync(ROOT + p, "utf8").replace(/\r\n/g, "\n");
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const lang = JSON.parse(read("lang/pf2e-rail.en.json"));
const ciLang = JSON.parse(read("lang/combat-intro.en.json"));
const t = (k, d) => { let s = lang[k] ?? `‹${k}›`; if (d) for (const [a, b] of Object.entries(d)) s = s.replaceAll(`{${a}}`, String(b)); return s; };
/** The body of `name`'s function in `src` (to its first closing brace at column 0). */
const fnBody = (src, name) => { const i = src.search(new RegExp(`(?:async\\s+)?function\\s+${name}\\s*\\(`)); if (i < 0) return ""; const j = src.indexOf("\n}\n", i); return src.slice(i, j < 0 ? undefined : j); };

export async function dedicationPins({ ok, section }) {
  const KIT = "scripts/features/pf2e-rail/kits/";
  const act = strip(read(KIT + "dedication-act.mjs"));
  const pure = { "thralls.mjs": read(KIT + "thralls.mjs"), "dedication.mjs": read(KIT + "dedication.mjs"), "dedication-view.mjs": read(KIT + "dedication-view.mjs"), "core/pf2e-osok.mjs": read("scripts/core/pf2e-osok.mjs") };

  await section("dedication tabs: one seam, every press answered", () => {
    ok(DEDICATIONS.length >= 1 && DED_IDS.includes("thralls"), "dedication: the thralls tab is registered");
    for (const id of DED_IDS) ok(Array.isArray(DED_VERBS[id]) && DED_VERBS[id].length, `dedication: ${id} lists its verbs`);
    /* every verb the seam lists has a branch in dedPress */
    const press = fnBody(act, "dedPress");
    ok(press.length > 0, "dedication: dedPress is found");
    for (const [id, verbs] of Object.entries(DED_VERBS)) for (const v of verbs) ok(new RegExp(`verb === "${v}"`).test(press), `dedication: ${id}.${v} has no branch in dedPress`);
    /* every data-ded the tab and the drawer draw is a listed verb, at 0, 1 and 2 thralls, every stage */
    const drawn = new Set();
    for (const n of [0, 1, 2]) {
      const necro = KIT_NECRO(() => null, { n });
      const deds = dedicationsOf(necro.actor, { thralls: { tokens: necro.world.tokens, now: necro.world.now } });
      const th = deds.find((d) => d.id === "thralls");
      ok(th && th.thralls.length === n, `dedication: ${n} thrall(s) read as ${th?.thralls.length}`);
      for (const stages of [{}, { thralls: { stage: "place", left: 1 } }, { thralls: { stage: "bthrall" } }, { thralls: { stage: "btarget", casterName: "Reaper" } }, { thralls: { stage: "raise", ids: ["th1"], ago: 100 } }, { thralls: { stage: "barrier", temp: 40, who: "Kyra", ago: 100 } }]) {
        const html = DEDTABS(deds, t, stages) + (DEDPANEL(thrallsAt(th, { map: 1, dtype: "piercing" }), t)?.body ?? "");
        ok(!html.includes("…"), `dedication: an ellipsis drawn at ${n} thrall(s), stage ${stages.thralls?.stage ?? "rest"}`);
        for (const m of html.matchAll(/data-ded="([^"]+)"/g)) drawn.add(m[1]);
        ok(!/‹GLRAIL\./.test(html), `dedication: a key does not resolve at ${n} thrall(s) (${(/‹(GLRAIL[^›]+)›/.exec(html) ?? [])[1]})`);
        ok(!/undefined|NaN/.test(html.replace(/data-[a-z-]+="[^"]*"/g, "")), `dedication: undefined or NaN drawn at ${n} thrall(s)`);
        ok(!/\bdata-tooltip="/.test(html), "dedication: a title becomes data-tooltip-text, never data-tooltip");
      }
    }
    for (const v of drawn) { const { ded, verb } = dedVerb(v); ok(DED_VERBS[ded]?.includes(verb), `dedication: data-ded="${v}" is not a listed verb`); }
    for (const v of ["thralls.open", "thralls.raise", "thralls.create", "thralls.barrier", "thralls.cancel", "thralls.self", "thralls.damage", "thralls.damage:crit", ...STRIKE_TYPES.map((x) => `thralls.dtype:${x}`), ...COMMAND_VERBS.map(([v]) => `thralls.command:${v}`)]) ok(drawn.has(v), `dedication: ${v} is never drawn`);
    for (const [k, v] of Object.entries(lang)) if (k.startsWith("GLRAIL.ded.") || k.startsWith("GLRAIL.medic.")) ok(!v.includes("…"), `dedication: ${k} ends in an ellipsis`);
    /* the runtime-built families resolve */
    for (const [v] of COMMAND_VERBS) ok(`GLRAIL.ded.thralls.verb.${v}` in lang && `GLRAIL.ded.thralls.verbRule.${v}` in lang, `dedication: verb ${v} has no words`);
    for (const ty of STRIKE_TYPES) ok(`GLRAIL.ded.thralls.dtype.${ty}` in lang, `dedication: damage type ${ty} has no word`);
    for (const z of Object.keys(THRALL_SIZES)) ok(`GLRAIL.ded.thralls.size.${z}` in lang, `dedication: size ${z} has no word`);
    /* the host and the preview route data-ded to dedPress, and presses.mjs knows the handle */
    ok(/d\.ded\)\s*return dedPress\(/.test(read("scripts/features/pf2e-rail/host.mjs")), "dedication: host onClick does not route data-ded");
    ok(read("scripts/features/pf2e-rail/presses.mjs").includes('"data-ded"'), "dedication: presses.mjs does not list data-ded");
    /* every GLRAIL.ded.* literal the dedication files name exists */
    for (const f of ["dedication-view.mjs", "dedication-act.mjs", "thralls.mjs"]) for (const m of read(KIT + f).matchAll(/"(GLRAIL\.ded\.[A-Za-z0-9.]+)"/g)) ok(m[1] in lang, `dedication: ${f} names ${m[1]}, which en.json lacks`);
  });

  await section("thralls: pure, beats from the diff, the GM alone writes", () => {
    for (const [f, s] of Object.entries(pure)) ok(!/\b(game|canvas|foundry|ui|Hooks)\s*\./.test(strip(s)), `dedication: ${f} reaches the world`);
    /* the beats */
    ok(THRALL_BEAT.raise && THRALL_BEAT.barrier && THRALL_BEAT.end, "thralls: the beat table");
    for (const [k, b] of Object.entries(THRALL_BEAT)) ok(/^--gl-d-/.test(b.token ?? "") && b.ms > 0, `thralls: ${k}'s duration is a --gl-d-* token`);
    const row = (id, until = 660) => ({ id, flag: { owner: "Actor.necro", at: 600, until, via: "spell" } });
    const caster = KIT_NECRO(() => null, { n: 0 }).actor;
    const at = (tokens, now = 600) => thrallsOf(caster, { tokens, now });
    ok(thrallBeats(at([]), at([row("a")]))[0]?.beat === "raise", "thralls: a new thrall is a raise");
    ok(thrallBeats(at([row("a")]), at([]), { spent: new Set(["a"]) })[0]?.beat === "spend", "thralls: a thrall used up by Muscle Barrier is a spend");
    ok(thrallBeats(at([row("a")]), at([]))[0]?.beat === "end", "thralls: a thrall gone otherwise is an end");
    ok(thrallBeats(at([row("a")]), at([row("a")], 606)).length === 0, "thralls: a redraw plays nothing");
    /* range and placement are the GM's re-derivation */
    ok(withinFeet({ i: 0, j: 0 }, { i: 0, j: 6 }) && !withinFeet({ i: 0, j: 0 }, { i: 0, j: 7 }) && withinFeet({ i: 0, j: 0 }, { i: 4, j: 4 }) && !withinFeet({ i: 0, j: 0 }, { i: 5, j: 5 }), "thralls: 30 feet is six squares, diagonals 5/10/5");
    ok(raiseAllowed({ owns: false, inRange: true }) && raiseAllowed({ owns: true, inRange: false }) && raiseAllowed({ owns: true, inRange: true, occupied: true }) && !raiseAllowed({ owns: true, inRange: true }), "thralls: a raise needs the owner, the range and a free square");
    const ask = fnBody(act, "onAsk");
    ok(/^\s*if \(!isAuthority\(\)\) return;/m.test(ask.split("\n").slice(1, 3).join("\n")), "thralls: onAsk does not begin with the authority gate");
    ok(/meta\?\.attested/.test(ask) && /testUserPermission\?\.\(user, "OWNER"\)/.test(ask), "thralls: onAsk does not re-derive the sender from meta.attested and their ownership");
    ok(/withinFeet\(/.test(ask) && /occupied/.test(ask), "thralls: onAsk does not re-check range and the square");
    ok(/^\s*if \(!isAuthority\(\) \|\| !scene\) return;/m.test(fnBody(act, "sweepThralls")), "thralls: the sweep is the authority's alone");
    /* every write in the glue is inside onAsk (which calls ensureThrallActor) or the sweep */
    const writers = /\b(createEmbeddedDocuments|deleteEmbeddedDocuments|Actor\.create|Folder\.create|\.update\(|\.delete\(\))/;
    const allowed = [fnBody(act, "onAsk"), fnBody(act, "ensureThrallActor"), fnBody(act, "sweepThralls")].join("\n");
    for (const line of act.split("\n")) if (writers.test(line)) ok(allowed.includes(line), `thralls: a write outside the GM's handler: ${line.trim().slice(0, 90)}`);
    ok(/ensureThrallActor\(/.test(ask), "thralls: the thrall actor is made inside the GM's handler");
    ok(/emitSocket\(/.test(act) && !/game\.socket/.test(act), "thralls: the suite socket, never game.socket");
    /* Muscle Barrier: the thrall within 30 feet of the caster, the creature within 15 of the thrall, re-measured by the GM */
    const sq = (i, j) => ({ i, j });
    ok(barrierAllowed({ owns: false, caster: sq(0, 0), thrall: sq(0, 2), target: sq(0, 3) }) === "owner", "barrier: a stranger's ask is refused");
    ok(barrierAllowed({ owns: true, caster: sq(0, 0), thrall: sq(0, 7), target: sq(0, 7) }) === "range", "barrier: a thrall past 30 feet is refused");
    ok(barrierAllowed({ owns: true, caster: sq(0, 0), thrall: sq(0, 2), target: sq(0, 6) }) === "reach", "barrier: a creature past 15 feet of the thrall is refused");
    ok(barrierAllowed({ owns: true, caster: sq(0, 0), thrall: sq(0, 2), target: sq(0, 5) }) === null && barrierAllowed({ owns: true, caster: sq(0, 0), thrall: sq(0, 2), target: sq(0, 0) }) === null, "barrier: the caster, or a creature 15 feet from the thrall, is allowed");
    ok(RAISE_RANGE === 30 && BARRIER_REACH === 15, "barrier: 30 feet to the thrall, 15 from it");
    const spendBranch = ask.slice(ask.indexOf('payload.op === "spend"'));
    const fxAt = spendBranch.indexOf("BARRIER_EFFECT"), delAt = spendBranch.indexOf("tok.delete()"), gateAt = spendBranch.indexOf("barrierAllowed(");
    ok(gateAt > 0 && gateAt < delAt && delAt < fxAt, "barrier: the GM measures before it deletes the thrall, and applies PF2e's effect after");
    ok(/system\.level\.value", Math\.max\(1, Math\.ceil\(casterOf\(caster\)\.level \/ 2\)\)/.test(spendBranch) && !/payload\.rank/.test(spendBranch), "barrier: the effect is heightened to the caster's focus rank, never a rank the ask names");
    ok(/target\.parent\?\.id === scene\.id/.test(spendBranch), "barrier: a creature's token must stand on the thrall's scene");
    const rz = fnBody(act, "raise");
    ok(/!d\.hidden && d\.object\?\.visible !== false/.test(rz), "raise: the taken-square message tests only tokens the player can see (a hidden one is never told)");
    ok(rz.indexOf('"GLRAIL.ded.thralls.occupied"') > 0 && rz.indexOf('"GLRAIL.ded.thralls.occupied"') < rz.indexOf("if (!cast)"), "raise: a taken square is refused on the tab before anything is cast or spent");
    const bar = fnBody(act, "barrier");
    ok(/"bthrall"/.test(bar) && /"btarget"/.test(bar) && bar.indexOf('"bthrall"') < bar.indexOf('"btarget"') && bar.indexOf('"btarget"') < bar.indexOf("castSpell("), "barrier: the press picks the thrall, then the creature, before it casts");
    ok(/pick\.self \? ctok/.test(bar), "barrier: the caster is not the one-press default");
    /* a raise is Medium, or Small on a Shift-click, set on the token */
    ok(/pick\.shift \? "sm" : "med"/.test(fnBody(act, "raise")), "size: Shift does not make a Small thrall");
    ok(/texture\.scaleX", THRALL_SIZES\[tsize\]\.scale/.test(ask) && /linkToActorSize", false/.test(ask) && THRALL_SIZES.sm.scale < 1 && THRALL_SIZES.med.scale === 1, "size: the token is not scaled for a Small thrall");
  });

  await section("thralls: Command's seven verbs, Strike and Escape from the caster", () => {
    ok(COMMAND_VERBS.map(([v]) => v).sort().join() === "crawl,drop-prone,escape,interact,stand,stride,strike", "command: not the book's seven verbs");
    for (const [v, uuid] of COMMAND_VERBS) ok(v === "strike" ? uuid === null : /^Compendium\.pf2e\.actionspf2e\.Item\.[A-Za-z0-9]{16}$/.test(uuid ?? ""), `command: ${v} is not PF2e's action`);
    const cmd = fnBody(act, "command");
    ok(/actor\.items\.get\(s\.entry\)\?\.statistic/.test(cmd), "command: Strike and Escape do not roll the caster's spell attack");
    ok(/slug: "multiple-attack-penalty"[^)]*modifier: -MAP_STEP \* s\.step/.test(cmd) && MAP_STEP === 5, "command: the MAP is not PF2e's modifier at the turn's step");
    ok(/host\.spend\(m\.command\.cost \?\? 1, true, ctx\)/.test(cmd), "command: a rolled verb does not count toward the caster's MAP");
    ok(/dc: \{ slug: "ac" \}/.test(cmd), "command: the Strike is not against the target's AC");
    ok(/STRIKE_TYPES/.test(fnBody(act, "damage")) && /DamageRoll/.test(act), "command: the damage is not PF2e's DamageRoll in the picked type");
    const caster = (attack, level) => thrallStrike({ attack, level, entry: "e" }, 0);
    const a = caster(14, 8), b = caster(21, 13);
    ok(a.steps.join() === "14,9,4" && b.steps.join() === "21,16,11", "command: the Strike does not follow the caster's spell attack and MAP");
    ok([[1, 1], [4, 1], [5, 2], [8, 2], [9, 3], [12, 3], [13, 4], [17, 5], [20, 5]].every(([l, d]) => strikeDice(l) === d), "command: 1d6, +1d6 at 5th and every 4 levels after");
    ok(strikeFormula(2, "piercing") === "2d6[piercing]" && strikeFormula(2, "slashing", true) === "(2 * 2d6)[slashing]", "command: the damage formula");
    const necro = KIT_NECRO(() => null, { n: 1 });
    const m = thrallsOf(necro.actor, { tokens: necro.world.tokens, now: necro.world.now });
    ok(m.strike?.attack === 14 && m.strike.dice === 2 && m.strike.dtype === "bludgeoning", "command: Reaper's thrall Strikes at +14 for 2d6");
    const at2 = thrallsAt(m, { map: 2, dtype: "slashing" });
    ok(at2.strike.mod === 4 && at2.strike.dtype === "slashing" && thrallsAt(m, { map: 0, dtype: "fire" }).strike.dtype === "bludgeoning", "command: the step and the picked type are applied, a type outside B/P/S refused");
  });

  /* found in a scratch world (2026-12-10); none of it shows in the preview */
  await section("thralls: what only a live session showed", () => {
    /* host.model.deds is the raw read: the turn bar's step and the picked
       type exist only through dedicationsAt, so a press that read the raw
       model rolled every Strike at MAP 0 and every damage as bludgeoning */
    const press = fnBody(act, "dedPress");
    ok(/dedicationsAt\(host\.model\?\.deds \?\? \[\], \{ map: tb\?\.mine \? tb\.map \?\? 0 : 0, stages: dedStagesNow\(host\) \}\)/.test(press), "live: dedPress does not read the model at the turn's MAP step and the picked type");
    /* #board is the canvas PIXI listens on: a capture listener on it runs
       after PIXI's, so a click on a token selected it and cancelled the pick */
    const pick = fnBody(act, "pickPoint");
    ok(/window\.addEventListener\("pointerdown", down, \{ capture: true \}\)/.test(pick) && /stopImmediatePropagation\(\)/.test(pick) && /e\.target !== board/.test(pick) && !/board\.addEventListener\("pointerdown"/.test(pick), "live: the board pick is not taken in the window's capture phase, ahead of PIXI");
    ok(/window\.addEventListener\("pointerup", up, \{ capture: true \}\)/.test(pick), "live: the pick's pointerup reaches the board");
    /* an origin inside the caster resolves to nothing: Chat Cards said "Item" */
    const cmd = fnBody(act, "command");
    ok(/data\.flags\.pf2e\.origin\.uuid = row\[1\]/.test(cmd) && /toMessage\?\.\(event, \{ create: false \}\)/.test(cmd), "live: a verb card's origin is not the pack's item");
  });

  await section("thralls: the trait's fixed statistics, nothing from the caster, nothing of a campaign", () => {
    ok(JSON.stringify(THRALL_TRAIT) === JSON.stringify({ level: -1, hp: 1, speed: 15, immune: ["bleed", "death-effects", "disease", "mental", "poison"], traits: ["mindless", "thrall", "undead"] }), "thralls: THRALL_TRAIT is not the trait's rule");
    /* the model draws the trait, never an AC or a save */
    const necro = KIT_NECRO(() => null, { n: 1 });
    const m = thrallsOf(necro.actor, { tokens: necro.world.tokens, now: necro.world.now });
    ok(!("stats" in m) && !/"(ac|save|saves|fortitude|reflex|will)"\s*:/.test(JSON.stringify(m)), "thralls: the model carries an AC or a save");
    ok(m.trait === THRALL_TRAIT, "thralls: the model's numbers are not the trait's");
    /* the world NPC: the trait's numbers, nothing read off the caster */
    const npc = fnBody(act, "ensureThrallActor");
    ok(/THRALL_TRAIT\.level/.test(npc) && /THRALL_TRAIT\.hp/.test(npc) && /THRALL_TRAIT\.speed/.test(npc) && /THRALL_TRAIT\.immune/.test(npc), "thralls: the NPC is not made with the trait's numbers");
    ok(!/\b(?:ac|saves|fortitude|reflex|will)\b\s*[:.]|spelldc|statistic|casterOf|\.update\(/.test(npc), "thralls: the NPC reads or follows the caster, or carries an AC or saves");
    /* source: no other stat typed into the dedication files (the trait's table aside) */
    const statLit = /\b(ac|hp|fortitude|reflex|will|perception|speed|attack|damage)\s*:\s*\{?\s*(?:value\s*:\s*)?(?:[2-9]|\d{2,})\b/i;
    const noTrait = (src) => src.replace(/export const THRALL_TRAIT = Object\.freeze\(\{[\s\S]*?\}\);/, "");
    for (const f of ["thralls.mjs", "dedication-act.mjs"]) for (const line of noTrait(strip(read(KIT + f))).split("\n")) ok(!statLit.test(line), `thralls: a stat literal in ${f}: ${line.trim().slice(0, 90)}`);
    /* data: no thrall actor shipped anywhere (packs, JSON, fixtures carry stand-ins only) */
    const walk = (d, out = []) => { for (const e of readdirSync(ROOT + d)) { if (/^(\.git|\.preview|node_modules|packs)$/.test(e)) continue; const p = `${d}/${e}`; if (statSync(ROOT + p).isDirectory()) walk(p, out); else if (/\.json$/.test(e)) out.push(p); } return out; };
    for (const f of walk(".").map((p) => p.replace(/^\.\//, ""))) { const j = read(f); ok(!(/"name"\s*:\s*"Thrall/i.test(j) && /"(attributes|system)"\s*:/.test(j)), `thralls: ${f} carries a thrall actor`); }
  });

  await section("full names: the Battle Medicine bar never cuts the patient's name", () => {
    const m = MEDIC_MODEL(() => null, "ready");
    const html = MEDICBAR({ ...m, target: { ...m.target, name: "Ilya of the Ninth Gate" } }, t);
    ok(html.includes("Ilya of the Ninth Gate") && !html.includes("…"), "full names: the patient's name is cut in the markup");
    const css = read("styles/pf2e-rail.css");
    const who = /\.gph-mb-who \{[^}]*\}/.exec(css)?.[0] ?? "";
    ok(who && !/ellipsis|overflow:\s*hidden/.test(who), "full names: .gph-mb-who still cuts the name");
    const deds = css.slice(css.indexOf("DEDICATION TABS"), css.indexOf("══ THE MEDIC"));
    ok(deds.length > 100 && !/text-overflow:\s*ellipsis/.test(deds), "full names: the dedication tabs' styles cut a word");
  });

  await section("Treat Condition: PF2e's check, the GM's answer", () => {
    ok(TREATABLE.join() === "clumsy,enfeebled,sickened", "treat condition: the book's three conditions");
    const kyra = { itemTypes: { condition: [{ slug: "sickened", name: "Sickened 2", value: 2 }, { slug: "frightened", name: "Frightened 1", value: 1 }, { slug: "clumsy", name: "Clumsy 1", value: 1 }] } };
    const tc = treatableOf(kyra);
    ok(tc.map((c) => `${c.slug}${c.value}`).join() === "clumsy1,sickened2", `treat condition: the patient's conditions read as ${tc.map((c) => c.slug + c.value).join()}`);
    for (const state of ["treat", "visit", "notools"]) {
      const m = MEDIC_MODEL(() => null, state);
      ok(m.treat && m.visit2?.cost === 2, `treat condition: ${state} carries the feat and the 2-action Visitation`);
      ok((m.treat.tools === (state !== "notools")), `treat condition: ${state}'s tools read wrong`);
      ok(m.patients.filter((p) => p.conds?.length).length === 3, `treat condition: ${state}: three patients carry conditions`);
    }
    ok(!MEDIC_MODEL(() => null, "ready").treat && MEDIC_MODEL(() => null, "ready").patients.every((p) => !p.conds), "treat condition: no feat, no chips");
    /* the strip: four answers, every key, done once */
    const flag = { name: "Sickened", value: 2, patientName: "Kyra", slug: "sickened" };
    const strip4 = tcStrip(flag, null, t);
    ok(TC_ANSWERS.every(([k]) => strip4.includes(`data-tc-apply="${k}"`)) && (strip4.match(/data-tc-apply=/g) ?? []).length === 4, "treat condition: the strip draws the four answers");
    ok(TC_ANSWERS.map(([, s]) => s).join() === "-2,-1,0,1", "treat condition: critical −2, success −1, failure nothing, critical failure +1");
    for (const [k] of TC_ANSWERS) ok(!/‹/.test(tcStrip(flag, k, t)) && !/data-tc-apply/.test(tcStrip(flag, k, t)), `treat condition: the ${k} answer resolves and leaves nothing pressable`);
    ok(!/‹/.test(strip4), "treat condition: a key in the strip does not resolve");
    ok(tcStrip({ ...flag, slug: "doomed", name: "Clumsy" }, null, t) === "" && tcStrip({ ...flag, slug: "dying" }, "crit", t) === "", "treat condition: a flag naming a condition Treat Condition cannot treat draws no strip");
    ok(/Sickened/.test(tcStrip({ ...flag, name: "Clumsy" }, null, t)) && !/Clumsy/.test(tcStrip({ ...flag, name: "Clumsy" }, null, t)), "treat condition: the strip names the condition its slug says, never the flag's words");
    const tcApply = fnBody(strip(read("scripts/features/pf2e-rail/treat-condition.mjs")), "apply");
    ok(/!treatable\(flag\)/.test(tcApply) && tcApply.indexOf("treatable(") < tcApply.indexOf("Condition?.("), "treat condition: the GM's press refuses a condition outside TREATABLE before it writes");
    /* the HUD's press rolls and never writes the condition */
    const host = strip(read("scripts/features/pf2e-rail/host.mjs"));
    const i = host.indexOf('if (v === "tc" || v === "aid")'), j = host.indexOf('if (v === "visit")', i);
    const branch = i >= 0 && j > i ? host.slice(i, j) : "";
    ok(branch && /rollTreatCondition\(/.test(branch) && /administer-first-aid/.test(branch), "treat condition: the host's tc/aid branch is missing");
    ok(!/(decrease|increase)Condition/.test(branch), "treat condition: the HUD's press writes the condition itself");
    ok(/v === "visit2"/.test(host), "treat condition: the 2-action Visitation's switch has no branch");
    const tcSrc = strip(read("scripts/features/pf2e-rail/treat-condition.mjs"));
    ok(/if \(!flag \|\| !seesTruth\(\)\) return;/.test(tcSrc), "treat condition: the GM's strip is drawn for a viewer who does not see the truth");
    ok(/getFlag\(SUITE_ID, TC_DONE\) \|\| applying\.has\(message\.id\)\) return;\s*applying\.add\(message\.id\);/.test(fnBody(tcSrc, "apply")), "treat condition: an answer may be applied twice (done, or a press already applying on this client)");
    ok(/"action:treat-condition"/.test(tcSrc) && /"counteract"/.test(tcSrc) && /skills\?\.medicine/.test(tcSrc), "treat condition: the roll is not PF2e's Medicine with the action's options");
    const medic = read("scripts/features/pf2e-rail/view.mjs");
    const html = medic.includes("TCCHIPS") ? (MEDIC_MODEL(() => null, "treat").patients.flatMap((p) => p.conds?.map((c) => `tc:${p.id}:${c.slug}`) ?? [])) : [];
    ok(html.length === 3, "treat condition: one press per patient condition");
  });

  await section("One Shot, One Kill: armed by a Stealth initiative, once", async () => {
    ok(OSOK === "one-shot-one-kill", "osok: PF2e's option slug");
    ok(stealthInitiative({ type: "initiative", options: ["check:statistic:base:stealth"] }), "osok: a Stealth initiative arms");
    ok(stealthInitiative({ type: "initiative", domains: ["initiative", "stealth", "skill-check"] }), "osok: a Stealth initiative's domains arm");
    ok(!stealthInitiative({ type: "initiative", options: ["check:statistic:base:perception"], domains: ["initiative", "perception"] }), "osok: a Perception initiative arms");
    ok(!stealthInitiative({ type: "skill-check", options: ["check:statistic:base:stealth"], domains: ["stealth"] }), "osok: a plain Stealth check arms");
    const calls = [];
    const aaron = (checked) => ({ synthetics: { toggles: { "strike-damage": { [OSOK]: { itemId: "deed", checked } } } }, toggleRollOption: async (...a) => { calls.push(a); } });
    ok(osokToggle(aaron(false))?.domain === "strike-damage", "osok: the toggle is found in its domain");
    ok(await armOneShot(aaron(false)) === true && calls.at(-1)?.join() === `strike-damage,${OSOK},deed,true`, "osok: arming turns the toggle on, through PF2e's toggleRollOption");
    const before = calls.length;
    ok(await armOneShot(aaron(true)) === false && calls.length === before, "osok: a toggle already on is left alone (never toggled off)");
    ok(await armOneShot({ synthetics: { toggles: {} }, toggleRollOption: async () => calls.push("x") }) === false && calls.length === before, "osok: a character without the deed is left alone");
    const ci = strip(read("scripts/features/combat-intro/main.mjs"));
    ok(/out\?\.statistic === "stealth"\) armOneShot\(actor\)/.test(ci), "osok: Combat Intro's Stealth roll does not arm the deed");
    const kits = strip(read(KIT + "act.mjs"));
    ok(/stealthInitiative\(message\.flags\?\.pf2e\?\.context\) \|\| !writesFor\(actor\)\) return;/.test(kits) && /armOneShot\(actor\)/.test(kits), "osok: any Stealth initiative roll arms it on the one writing client");
    ok(ciLang?.GLCI?.card?.osok, "osok: Combat Intro's chip mark has no words");
    const init = read("scripts/features/combat-intro/pf2e-init.mjs");
    ok(/deed && slug === "stealth" \? \{ deed: true \}/.test(init), "osok: the Stealth chip is not marked");
  });
}
