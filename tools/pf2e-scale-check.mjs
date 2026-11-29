#!/usr/bin/env node
/**
 * Creature Scale (pf2e-scale) — consistency check.
 *
 * Everything here fails silently: a wrong band is a plausible band, a ruler
 * that drifts from Trueworld's converters reads every converted creature as
 * weak, a gate that asks `isGM` shows the stream login the truth, and a
 * creature's name in a tooltip is markup from the world. Zero problems
 * required. See docs/PF2E_SCALE.md §12 for what each section pins.
 *
 * Usage: node tools/pf2e-scale-check.mjs
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (p) => readFileSync(ROOT + p, "utf8").replace(/\r\n/g, "\n");
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const problems = [];
let passed = 0;
const ok = (cond, msg) => { if (cond) passed++; else problems.push(msg); };
const section = async (title, fn) => {
  const before = problems.length;
  try { await fn(); } catch (e) { problems.push(`${title}: threw ${e?.stack ?? e}`); }
  console.log(`${problems.length === before ? "✓" : "✗"} ${title}`);
};

const DIR = "scripts/features/pf2e-scale/";
const PURE = ["const.mjs", "marks.mjs", "readings.mjs", "judge.mjs", "role.mjs", "warnings.mjs", "view.mjs", "damage.mjs"];
const FILES = readdirSync(ROOT + DIR).filter((f) => f.endsWith(".mjs"));
const src = Object.fromEntries(FILES.map((f) => [f, read(DIR + f)]));

const C = await import("../scripts/features/pf2e-scale/const.mjs");
const M = await import("../scripts/features/pf2e-scale/marks.mjs");
const J = await import("../scripts/features/pf2e-scale/judge.mjs");
const RD = await import("../scripts/features/pf2e-scale/readings.mjs");
const W = await import("../scripts/features/pf2e-scale/warnings.mjs");
const V = await import("../scripts/features/pf2e-scale/view.mjs");
const D = await import("../scripts/features/pf2e-scale/damage.mjs");
const { roleOf } = await import("../scripts/features/pf2e-scale/role.mjs");
const { Benchmarks } = await import("../scripts/features/statsblock-import/benchmarks.js");
const TW = await import("../scripts/features/trueworld/rules.mjs");
const FX = await import("./fixtures/pf2e-scale/creatures.mjs");

const LANG = JSON.parse(read("lang/pf2e-scale.en.json"));
const used = new Set();
const t = (k, d) => {
  used.add(k);
  let s = LANG[k];
  if (s === undefined) { problems.push(`missing lang key ${k}`); return `‹${k}›`; }
  if (d) for (const [a, b] of Object.entries(d)) s = s.replaceAll(`{${a}}`, String(b));
  return s;
};

const KINDS = Object.keys(C.STAT_KINDS);
const LEVELS = Array.from({ length: 26 }, (_, i) => i - 1);

/* ── 1. the tables ─────────────────────────────────────────────────────── */
await section("the three added tables are the book's, read un-flattened", () => {
  const ABILITY = [[null,3,2,0],[null,3,2,0],[5,4,3,1],[5,4,3,1],[5,4,3,1],[6,5,3,2],[6,5,4,2],[7,5,4,2],[7,6,4,2],[7,6,4,3],[7,6,4,3],[8,7,5,3],[8,7,5,3],[8,7,5,4],[9,8,5,4],[9,8,5,4],[9,8,6,4],[10,9,6,5],[10,9,6,5],[10,9,6,5],[11,10,6,5],[11,10,7,6],[11,10,7,6],[11,10,8,6],[11,10,8,6],[13,12,9,7]];
  const HP = [[[9,9],[8,7],[6,5]],[[20,17],[16,14],[13,11]],[[26,24],[21,19],[16,14]],[[40,36],[32,28],[25,21]],[[59,53],[48,42],[37,31]],[[78,72],[63,57],[48,42]],[[97,91],[78,72],[59,53]],[[123,115],[99,91],[75,67]],[[148,140],[119,111],[90,82]],[[173,165],[139,131],[105,97]],[[198,190],[159,151],[120,112]],[[223,215],[179,171],[135,127]],[[248,240],[199,191],[150,142]],[[273,265],[219,211],[165,157]],[[298,290],[239,231],[180,172]],[[323,315],[259,251],[195,187]],[[348,340],[279,271],[210,202]],[[373,365],[299,291],[225,217]],[[398,390],[319,311],[240,232]],[[423,415],[339,331],[255,247]],[[448,440],[359,351],[270,262]],[[473,465],[379,371],[285,277]],[[505,495],[405,395],[305,295]],[[544,532],[436,424],[329,317]],[[581,569],[466,454],[351,339]],[[633,617],[508,492],[383,367]]];
  const RES = [[1,1],[3,1],[3,2],[5,2],[6,3],[7,4],[8,4],[9,5],[10,5],[11,6],[12,6],[13,7],[14,7],[15,8],[16,8],[17,9],[18,9],[19,9],[19,10],[20,10],[21,11],[22,11],[23,12],[24,12],[25,13],[26,13]];
  for (const L of LEVELS) {
    const i = L + 1;
    const a = Benchmarks.rawRow("ability", L), h = Benchmarks.rawRow("hp", L), r = Benchmarks.rawRow("resistance", L);
    ok(a && JSON.stringify([a.extreme, a.high, a.moderate, a.low]) === JSON.stringify(ABILITY[i]), `ability row ${L} differs from appendix A`);
    ok(h && JSON.stringify([h.high, h.moderate, h.low]) === JSON.stringify(HP[i]), `hp row ${L} differs from appendix A`);
    ok(r && JSON.stringify([r.max, r.min]) === JSON.stringify(RES[i]), `resistance row ${L} differs from appendix A`);
  }
  /* resolve() would take the level off under PWoL; the feature never calls it */
  for (const f of FILES) ok(!/Benchmarks\.resolve\(|\.resolve\(/.test(strip(src[f])), `${f} reads a mark through resolve(), which flattens under PWoL`);
  const bm = read("scripts/features/statsblock-import/benchmarks.js");
  ok(/FLATTENED_KINDS = new Set\(\["mod", "dc"\]\)/.test(bm) && /if \(!FLATTENED_KINDS\.has\(spec\.kind\)\) return val;/.test(bm), "resolve() flattens d20 kinds only (never abilities, Hit Points or resistances)");
});

/* ── 2. marks ──────────────────────────────────────────────────────────── */
await section("marks rise strictly and say which were worked out", () => {
  const DERIVED = {
    perception: [0, 0, 0, 0, 0], save: [0, 0, 0, 0, 0], ac: [1, 0, 0, 0, 0], attack: [1, 0, 0, 0, 0], skill: [1, 0, 0, 0, 0],
    dc: [1, 1, 0, 0, 0], spellAttack: [1, 1, 0, 0, 0], damage: [1, 0, 0, 0, 0], hp: [1, 0, 0, 0, 1],
    resistance: [1, 0, 1, 0, 1], weakness: [1, 0, 1, 0, 1],
  };
  for (const reading of C.READINGS) for (const kind of KINDS) for (const L of LEVELS) {
    const r = M.marksFor(kind, L, reading);
    ok(r && r.m.length === 5 && r.m.every(Number.isFinite), `${kind} ${L} ${reading}: five finite marks`);
    ok(r.m.every((x, i) => i === 0 || x > r.m[i - 1]), `${kind} ${L} ${reading}: marks rise strictly (${r.m})`);
    if (kind === "ability") ok(r.derived[0] && r.derived[4] === (L <= 0), `ability ${L}: dagger on Terrible, and on Extreme only where the book prints none`);
    else ok(r.derived.map(Number).join() === DERIVED[kind].join(), `${kind} ${L}: derived flags ${r.derived.map(Number)} (want ${DERIVED[kind]})`);
  }
  ok(M.clampScaleLevel(30) === 24 && M.clampScaleLevel(-4) === -1 && M.marksFor("ac", 30).clamped, "a level past the table reads its nearest row, flagged");
  /* appendix B: the level-7 marks */
  const want = { ac: [20, 22, 24, 25, 28], hp: [57, 86, 115, 144, 173], save: [10, 12, 15, 18, 20], ability: [0, 2, 4, 6, 7], skill: [11, 13, 15, 17, 20], attack: [10, 13, 16, 18, 20], damage: [9, 13, 17, 20, 25], resistance: [2.5, 5, 7.5, 10, 12.5] };
  for (const [k, m] of Object.entries(want)) ok(M.marksFor(k, 7).m.join() === m.join(), `${k} level 7 marks are appendix B's (${M.marksFor(k, 7).m})`);
  const tw = { ac: [13, 15, 17, 18, 21], hp: [34, 51, 68, 85, 102], damage: [4.5, 7.5, 10.5, 12.5, 15.5] };
  for (const [k, m] of Object.entries(tw)) ok(M.marksFor(k, 7, "trueworld").m.join() === m.join(), `${k} level 7 Trueworld marks are appendix B's (${M.marksFor(k, 7, "trueworld").m})`);
  ok(M.marksFor("ac", 7, "flat").m.join() === [13, 15, 17, 18, 21].join() && M.marksFor("hp", 7, "flat").m.join() === want.hp.join(), "the flat ruler takes the level off d20 marks only");
});

/* ── 3. position and band ──────────────────────────────────────────────── */
await section("a number lands on the nearest mark, a dead heat going toward Moderate", () => {
  for (const kind of KINDS) for (const L of LEVELS) {
    const { m } = M.marksFor(kind, L);
    m.forEach((x, i) => {
      const j = J.judgeStat(kind, x, L);
      ok(j.band === i && Math.abs(j.delta) < 1e-9, `${kind} ${L}: the ${C.BANDS[i]} mark reads ${j.word} (delta ${j.delta})`);
    });
    for (let i = 0; i < 4; i++) {
      const half = (m[i] + m[i + 1]) / 2;
      const want = i < C.MODERATE ? i + 1 : i;
      ok(J.judgeStat(kind, half, L).band === want, `${kind} ${L}: halfway ${C.BANDS[i]}–${C.BANDS[i + 1]} goes toward Moderate`);
    }
    for (let v = Math.floor(m[0]) - 10; v <= Math.ceil(m[4]) + 10; v++) {
      const d = m.map((x) => Math.abs(v - x));
      const best = Math.min(...d);
      const ties = d.map((x, i) => (Math.abs(x - best) < 1e-9 ? i : -1)).filter((i) => i >= 0);
      const want = ties.length > 1 ? (ties[0] < C.MODERATE ? ties[1] : ties[0]) : ties[0];
      ok(J.judgeStat(kind, v, L).band === want, `${kind} ${L}: ${v} reads ${J.judgeStat(kind, v, L).word}, nearest mark says ${C.BANDS[want]}`);
    }
  }
});

/* ── 4. off the table ──────────────────────────────────────────────────── */
await section("off-scale margins, per kind", () => {
  const L = 7;
  const m = (k) => M.marksFor(k, L).m;
  const off = (k, v) => J.judgeStat(k, v, L).off;
  for (const k of ["ac", "save", "perception"]) {
    ok(off(k, m(k)[4] + 3) === "over" && off(k, m(k)[4] + 2) === null && off(k, m(k)[0] - 3) === "under" && off(k, m(k)[0] - 2) === null, `${k}: over at E+3, under at T−3`);
  }
  for (const k of ["attack", "spellAttack", "dc"]) {
    ok(off(k, m(k)[4] + 2) === "over" && off(k, m(k)[4] + 1) === null && off(k, m(k)[0] - 5) === "under" && off(k, m(k)[0] - 4) === null, `${k}: over at E+2, under at T−5`);
  }
  ok(off("skill", m("skill")[4] + 3) === "over" && off("skill", -50) === null, "skill: over at E+3, never under");
  for (const k of ["hp", "damage"]) {
    const mm = m(k);
    ok(off(k, mm[4] + (mm[4] - mm[3])) === "over" && off(k, mm[4] + (mm[4] - mm[3]) * 0.9) === null, `${k}: over at position 5`);
    ok(off(k, mm[0] - (mm[1] - mm[0])) === "under", `${k}: under at position −1`);
  }
  for (const k of ["ability", "resistance", "weakness"]) ok(off(k, 999) === null && off(k, -99) === null, `${k}: never off-scale`);
  const j = J.judgeStat("ac", m("ac")[4] + 9, L);
  ok(j.band === 4 && j.off === "over", "an off-scale value keeps band Extreme and carries the flag");
  ok(/data-off="over"/.test(V.RUNG(j)) && /data-off="under"/.test(V.RUNG(J.judgeStat("ac", -9, L))), "the rung draws the spike and the hollow");
});

/* ── 5. the Trueworld ruler cannot drift from the conversion ───────────── */
await section("a book creature converted by Trueworld lands in the same band on the Trueworld ruler", () => {
  let n = 0;
  for (const L of LEVELS) {
    for (let b = 0; b < 5; b++) {
      const v = (k) => M.marksFor(k, L).m[b];
      const derived = (k) => M.marksFor(k, L).derived[b];
      const printed = (k) => !derived(k) && Number.isInteger(v(k));
      const actor = {
        type: "npc",
        system: {
          details: { level: { value: L } },
          attributes: { ac: { value: v("ac") }, hp: { max: v("hp"), value: v("hp") }, resistances: [{ type: "fire", value: v("resistance") }], weaknesses: [] },
          saves: { fortitude: { value: v("save") }, reflex: { value: v("save") }, will: { value: v("save") } },
          perception: { mod: v("perception") },
          skills: {},
        },
        items: [{ _id: "m", type: "melee", system: { bonus: { value: v("attack") }, damageRolls: { a: { damage: M.marksFor("damage", L).dice?.[b] ?? "1" } } } }],
      };
      const plan = TW.buildActorConversionPlan(actor);
      const up = plan.actorUpdate, it = plan.itemUpdates.find((u) => u._id === "m") ?? {};
      const conv = {
        ac: up["system.attributes.ac.value"] ?? v("ac"),
        save: up["system.saves.fortitude.value"] ?? v("save"),
        perception: up["system.perception.mod"] ?? v("perception"),
        attack: it["system.bonus.value"] ?? v("attack"),
        hp: up["system.attributes.hp.max"] ?? v("hp"),
        resistance: up["system.attributes.resistances"]?.[0]?.value ?? v("resistance"),
        damage: D.formulaAverage(it["system.damageRolls"]?.a?.damage ?? M.marksFor("damage", L).dice?.[b] ?? ""),
      };
      for (const k of ["ac", "save", "perception", "attack", "hp", "resistance", "damage"]) {
        if (!printed(k) && !(k === "hp" && b > 0 && b < 4) && !(k === "damage" && b > 0)) continue;
        if (k === "resistance" && (b === 0 || b === 2 || b === 4)) continue;
        /* a mark the book prints twice (level −1: Low and Moderate are both 1d4) was moved off its cell */
        if (k === "damage" && Math.abs(M.marksFor("damage", L).m[b] - D.formulaAverage(M.marksFor("damage", L).dice[b])) > 1e-6) continue;
        const want = J.judgeStat(k, k === "damage" ? M.marksFor("damage", L).m[b] : v(k), L, "vanilla").band;
        const got = J.judgeStat(k, conv[k], L, "trueworld").band;
        ok(want === b && got === want, `level ${L} ${k} ${C.BANDS[b]}: vanilla ${C.BANDS[want]}, converted ${conv[k]} reads ${C.BANDS[got]}`);
        n++;
      }
    }
  }
  ok(n > 600, `the invariance covered every printed mark (${n} cases)`);
});

await section("an Elite or Weak book creature keeps its band on the Trueworld ruler", () => {
  // Trueworld converts at the PRINTED level and stores the plain conversion;
  // PF2e then lays its step on top (+2 on d20s, Trueworld's HP step). The
  // ruler reads the Elite/Weak level's row converted at the printed level.
  let n = 0;
  for (const adj of ["elite", "weak"]) {
    for (let L = 2; L <= 23; L++) {
      const E = adj === "elite" ? L + 1 : L - 1, s = adj === "elite" ? 1 : -1;
      for (let b = 0; b < 5; b++) {
        const mk = (k) => M.marksFor(k, E);
        const printedMark = (k) => !mk(k).derived[b] && Number.isInteger(mk(k).m[b]);
        /* printed numbers that PF2e's step lands exactly on the Elite/Weak row's mark */
        const raw = { ac: mk("ac").m[b] - 2 * s, save: mk("save").m[b] - 2 * s, attack: mk("attack").m[b] - 2 * s, hp: mk("hp").m[b] - TW.pf2eHpStep(L, adj) };
        const actor = {
          type: "npc",
          system: {
            details: { level: { value: L } },
            attributes: { adjustment: adj, ac: { value: raw.ac }, hp: { max: raw.hp, value: raw.hp + TW.pf2eHpStep(L, adj) } },
            saves: { fortitude: { value: raw.save }, reflex: { value: raw.save }, will: { value: raw.save } }, perception: { mod: raw.save }, skills: {},
          },
          items: [{ _id: "m", type: "melee", system: { bonus: { value: raw.attack }, damageRolls: { a: { damage: "1d8+4" } } } }],
        };
        const plan = TW.buildActorConversionPlan(actor, { adjustment: adj });
        const up = plan.actorUpdate, it = plan.itemUpdates.find((u) => u._id === "m") ?? {};
        const prepared = {
          ac: up["system.attributes.ac.value"] + 2 * s, save: up["system.saves.fortitude.value"] + 2 * s, attack: it["system.bonus.value"] + 2 * s,
          hp: up["system.attributes.hp.max"] + TW.twHpStep(raw.hp, L, adj),
        };
        for (const k of ["ac", "save", "attack", "hp"]) {
          if (!printedMark(k) || (k === "hp" && (b === 0 || b === 4))) continue;
          const want = J.judgeStat(k, mk(k).m[b], E, "vanilla").band;
          const got = J.judgeStat(k, prepared[k], E, "trueworld", { at: L }).band;
          ok(got === want, `${adj} level ${L}→${E} ${k} ${C.BANDS[b]}: vanilla ${C.BANDS[want]}, Trueworld ${prepared[k]} reads ${C.BANDS[got]}`);
          n++;
        }
      }
    }
  }
  ok(n > 300, `the Elite/Weak invariance covered the printed marks (${n} cases)`);
});

/* ── 6. which ruler ────────────────────────────────────────────────────── */
await section("a book creature stripped by Level Ground keeps its band on the flat ruler", async () => {
  // The real Strip, not a restatement: it takes off max(level, 0), so a
  // level −1 creature is not shifted at all.
  const { stripActor } = await import("../scripts/features/level-ground/rules.mjs");
  let n = 0;
  for (const L of LEVELS) {
    for (let b = 0; b < 5; b++) {
      const v = (k) => M.marksFor(k, L).m[b];
      const printed = (k) => !M.marksFor(k, L).derived[b] && Number.isInteger(v(k));
      const actor = { type: "npc", system: { details: { level: { value: L } }, attributes: { ac: { value: v("ac") } }, saves: { fortitude: { value: v("save") }, reflex: { value: v("save") }, will: { value: v("save") } }, perception: { mod: v("perception") }, skills: {} }, items: [] };
      const out = stripActor(actor, L).system;
      for (const [k, got] of [["ac", out.attributes.ac.value], ["save", out.saves.fortitude.value], ["perception", out.perception.mod]]) {
        if (!printed(k)) continue;
        const want = J.judgeStat(k, v(k), L, "vanilla").band, flat = J.judgeStat(k, got, L, "flat").band;
        ok(flat === want, `level ${L} ${k} ${C.BANDS[b]}: vanilla ${C.BANDS[want]}, stripped ${got} reads ${C.BANDS[flat]}`);
        n++;
      }
    }
  }
  ok(n > 200, `the Level Ground invariance covered the printed marks (${n} cases)`);
});

await section("the ruler is chosen per actor, from its own record", () => {
  ok(RD.readingOf({ tw: "converted" }) === "trueworld", "a converted actor reads on Trueworld's ruler");
  ok(RD.readingOf({ tw: "converting" }) === RD.CONVERTING && J.judge({ ...FX.ASHFEN, tw: "converting" }).unfinished === true, "a conversion in progress has no scale");
  ok(RD.readingOf({ stripped: true }) === "flat", "a Level Ground strip reads flat");
  ok(RD.readingOf({}) === "vanilla" && RD.readingOf({ tw: null, stripped: false }) === "vanilla", "a plain actor reads vanilla, whatever world it is in");
  ok(!/game\.settings|game\.|setting\(/.test(strip(src["readings.mjs"])), "the reading never asks a world setting");
});

/* ── 7. Elite and Weak ─────────────────────────────────────────────────── */
await section("Elite and Weak are measured at PF2e's level, with PF2e's Hit Point step", () => {
  const bundle = `${process.env.HOME}/.local/share/FoundryVTT/Data/systems/pf2e/pf2e.mjs`;
  if (existsSync(bundle)) {
    const b = readFileSync(bundle, "utf8");
    const fn = /function getHpAdjustment\(e, t\) \{[\s\S]*?\n\}/.exec(b)?.[0];
    ok(!!fn, "the PF2e bundle still has getHpAdjustment");
    if (fn) {
      const getHp = new Function(`${fn}; return getHpAdjustment;`)();
      for (let L = -1; L <= 25; L++) for (const a of ["elite", "weak"]) {
        ok((getHp(L, a) ?? 0) === C.hpStep(L, a), `hpStep(${L}, ${a}) = ${C.hpStep(L, a)}, PF2e says ${getHp(L, a)}`);
      }
    }
  } else console.log("  (no local PF2e bundle: hpStep compared to the printed rule only)");
  ok(C.hpStep(7, "elite") === 20 && C.hpStep(7, "weak") === -20 && C.hpStep(1, "elite") === 10 && C.hpStep(21, "weak") === -30, "hpStep: the printed rule");
  const s = strip(src["snapshot.mjs"]);
  ok(/const d20 = \(x\) => \(num\(x\) == null \? null : num\(x\) \+ 2 \* a\)/.test(s), "d20 values move by 2 per Elite/Weak step");
  ok(/hpStepOf\(actor, adjustment, tw === "converted" \? twState : null, baseLevel\)/.test(s) && /twState && raw \? twHpStep\(raw, baseLevel, adjustment\) : hpStep\(baseLevel, adjustment\)/.test(s), "the step is the one the sheet shows; worked out as Trueworld's or PF2e's when it cannot be read");
  ok(/level: num\(actor\.level\)/.test(s), "the level is actor.level (PF2e's prepared level)");
  const elite = J.judge({ ...FX.ASHFEN, level: 8, adjustment: "elite" });
  ok(elite.level === 8 && /Elite: read as level 8/.test(V.readingText(elite, t)), "the plate says an Elite creature is read as the level PF2e gives it");
});

/* ── 8. printed, not prepared ──────────────────────────────────────────── */
await section("the snapshot reads printed numbers, so a frightened creature keeps its band", async () => {
  globalThis.game = {
    i18n: { localize: (k) => k }, modules: new Map(), settings: { get: () => { throw new Error("no settings"); } },
    pf2e: { system: { sluggify: (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-") } },
  };
  globalThis.CONFIG = { PF2E: { skills: {}, resistanceTypes: { physical: "Physical" }, weaknessTypes: { fire: "Fire" } } };
  const { snapshotOf } = await import("../scripts/features/pf2e-scale/snapshot.mjs");
  const melee = {
    id: "jaws", name: "Jaws", type: "melee", isRanged: false,
    _source: { system: { bonus: { value: 18 }, damageRolls: { a: { damage: "2d12+12", damageType: "piercing" } } } },
    system: { traits: { value: [] }, bonus: { value: 16 } },
  };
  const actor = (o = {}) => ({
    type: "npc", name: "Ashfen", uuid: "Actor.x", level: o.level ?? 7, flags: o.flags ?? {},
    _source: { system: {
      details: { level: { value: 7 } }, attributes: { ac: { value: 22 }, hp: { max: 150 }, resistances: [{ type: "physical", value: 5 }], weaknesses: [{ type: "fire", value: 10 }], immunities: [] },
      perception: { mod: 12 }, saves: { fortitude: { value: 18 }, reflex: { value: 12 }, will: { value: 9 } },
      abilities: { str: { mod: 7 }, dex: { mod: 2 }, con: { mod: 6 }, int: { mod: -3 }, wis: { mod: 2 }, cha: { mod: 0 } },
      skills: { athletics: { base: 18 } }, traits: { value: ["beast"] },
    } },
    /* prepared: frightened 2 took 2 off everything */
    system: { attributes: { adjustment: o.adjustment ?? null, ac: { value: 20 } }, actions: o.actions ?? [], movement: { speeds: { land: { value: 30 } } }, details: { publication: { remaster: true } } },
    skills: { athletics: { label: "Athletics" } },
    itemTypes: { melee: [melee], lore: [], spellcastingEntry: [], action: [] },
  });
  const plain = await snapshotOf(actor());
  ok(plain.ac === 22 && plain.saves.will === 9 && plain.perception === 12 && plain.skills[0].value === 18, "AC, saves, Perception and skills come from _source, not the prepared totals");
  ok(J.judge(plain).ac.word === "low", "the frightened creature's AC still reads Low");
  ok(plain.strikes[0].attack === 18 && plain.strikes[0].average === 25, "a strike's bonus is printed; its damage falls back to the stored rolls");
  const viaPf2e = await snapshotOf(actor({ actions: [{ item: { id: "jaws" }, damage: async () => "(2d12 + 12)[piercing]" }] }));
  ok(viaPf2e.strikes[0].average === 25 && viaPf2e.strikes[0].formula === "2d12+12", "PF2e's own getFormula is read and averaged");
  const elite = await snapshotOf(actor({ level: 8, adjustment: "elite" }));
  ok(elite.ac === 24 && elite.hp === 170 && elite.level === 8 && elite.strikes[0].attack === 20 && elite.abilities.str === 7, "Elite: +2 d20, PF2e's +20 HP at base level 7, abilities unchanged");
  // A converted creature stores the plain conversion; Trueworld puts PF2e's
  // Elite step on its own ruler at prepare time, and the scale reads that step.
  const converted = await snapshotOf(actor({ adjustment: "elite", flags: { "gluniverse-foundry-modules": { tw: { state: { sourceState: "converted", rawBackup: { level: 7, hp: { max: 255 } } } } } } }));
  ok(converted.tw === "converted" && converted.hp === 150 + TW.twHpStep(255, 7, "elite") && TW.twHpStep(255, 7, "elite") < 20, `a Trueworld Elite carries Trueworld's step, not PF2e's (got ${converted.hp})`);
  // Trueworld switched off: the sheet shows PF2e's own +20, and so does the scale.
  const shown = actor({ adjustment: "elite", flags: { "gluniverse-foundry-modules": { tw: { state: { sourceState: "converted", rawBackup: { level: 7, hp: { max: 255 } } } } } } });
  shown.system.attributes.hp = { modifiers: [{ label: "PF2E.NPC.Adjustment.EliteLabel", modifier: 20, enabled: true }] };
  ok((await snapshotOf(shown)).hp === 170, "the scale reads the step the sheet shows (Trueworld off: PF2e's +20)");
  const stripped = await snapshotOf(actor({ flags: { "gluniverse-foundry-modules": { lvg: { strip: { pairs: [] } } } } }));
  ok(stripped.stripped === true && RD.readingOf(stripped) === "flat", "a Level Ground strip is read off the actor");
  // The rail keys a Strike's row by its index in system.actions (strikeRows),
  // and the scale must key its rungs the same way, never by item id, or no
  // Strike on the HUD ever draws a rung. A synthetic Strike (a held torch)
  // lives only on its action and must be read too.
  const { strikeRows } = await import("../scripts/features/pf2e-rail/read.mjs");
  const torch = { id: "QtFwdsixI3MjuE0k", name: "Torch", type: "melee", isRanged: false, _source: { system: { bonus: { value: 9 } } }, system: { traits: { value: ["agile"] }, bonus: { value: 9 } } };
  const acts = [
    { type: "strike", label: "Jaws", item: melee, variants: [], damage: async () => "2d12 + 12 piercing" },
    { type: "strike", label: "Torch", item: torch, variants: [], damage: async () => "1d4 bludgeoning + 1 fire" },
  ];
  const seam = await snapshotOf(actor({ actions: acts }));
  ok(seam.strikes.some((s) => s.name === "Torch" && s.average === 3.5), "a Strike built from held gear is read, with its rule-element rider");
  const rows = strikeRows({ system: { actions: acts } }, { formulas: new Map(), config: {}, loc: (k) => k });
  const keyed = V.railScale(J.judge(seam), (k) => k).strikes;
  ok(rows.length === 2 && rows.every((r) => keyed[r.id]?.attack), `every rail Strike row finds its rungs (rows ${rows.map((r) => r.id)}, scale ${Object.keys(keyed)})`);
  delete globalThis.game; delete globalThis.CONFIG;
});

/* ── 9. damage ─────────────────────────────────────────────────────────── */
await section("a strike's damage is the average of everything it rolls", () => {
  const cases = [
    ["(2d12 + 12)[piercing]", 25], ["{(2d12 + 12)[piercing],(1d6)[fire]}", 28.5], ["{(2d6 + 4)[slashing],(1d6)[persistent,fire]}", 11 + 5.25],
    ["{(1d8 + 3)[bludgeoning],3[splash,fire]}", 10.5], ["(2d8 + 9 + 2)[slashing]", 20], ["2d8+9", 18], ["(1d4)[piercing]", 2.5],
    ["{((2d6 + 6) * 2)[piercing]}", 26],
  ];
  for (const [f, want] of cases) ok(Math.abs(D.formulaAverage(f) - want) < 1e-9, `${f} averages ${want} (got ${D.formulaAverage(f)})`);
  ok(D.formulaAverage("") === null && D.formulaAverage("lots of damage") === null, "an unreadable formula gives no number, so the stored rolls are used");
  ok(D.storedAverage({ a: { damage: "2d12+12" }, b: { damage: "1d6", category: "persistent" } }, 1) === 27 + 5.25, "stored rolls: summed, Elite +2 on the first only, persistent ×1.5");
  ok(D.storedAverage({}) === null, "a strike with no damage gets an attack mark only");
  const fx = `${ROOT}tools/fixtures/pf2e-scale/formulas.json`;
  // PF2e 8.7 hands getFormula back in words ("1d4 bludgeoning + 1 fire"); a
  // reader that only knew the bracket form fell back to the stored rolls on
  // every creature and lost every rule-element rider. These are live strings.
  ok(existsSync(fx), "the live formulas captured from PF2e are present");
  if (existsSync(fx)) {
    const live = JSON.parse(readFileSync(fx, "utf8"));
    ok((live.formulas ?? []).length >= 20 && live.formulas.some((x) => /bleed/.test(x.formula)) && live.formulas.some((x) => /persistent/.test(x.formula)), "the live formulas include bleed and persistent riders");
    for (const x of live.formulas ?? []) ok(Math.abs(D.formulaAverage(x.formula) - x.average) < 1e-9, `live ${live.pf2e} formula ${x.formula} averages ${x.average} (got ${D.formulaAverage(x.formula)})`);
  }
});

/* ── 10. tone ──────────────────────────────────────────────────────────── */
await section("size and tone are two channels: a weakness is never hard on the party", () => {
  for (const L of LEVELS) for (let v = 0; v <= 40; v++) {
    const w = J.judgeStat("weakness", v, L), r = J.judgeStat("resistance", v, L);
    ok(!["high", "ext"].includes(w.tone), `a weakness of ${v} at level ${L} wears ${w.tone}`);
    ok(w.n === r.n && w.band === r.band && w.n === w.band + 1, `weakness ${v} at ${L}: the segment count never flips`);
    ok(r.tone === C.TONES[r.band], "a resistance wears the ordinary tone");
  }
  ok(C.WEAKNESS_TONES.join() === "mod,mod,low,ter,ter" && C.TONES.join() === "ter,low,mod,high,ext", "the tone tables are the spec's");
});

/* ── 11. roles ─────────────────────────────────────────────────────────── */
await section("the road maps", () => {
  for (const [id, snap] of Object.entries(FX.ROLE_FIXTURES)) {
    const m = J.judge(snap);
    ok(m.role.id === id, `the ${id} fixture reads ${m.role.id}`);
  }
  const ash = J.judge(FX.ASHFEN);
  ok(ash.role.id === "brute" && ash.role.points === 9 && ash.role.of === 9 && ash.role.leans === "soldier", `Ashfen: brute 9/9 leaning soldier (got ${ash.role.id} ${ash.role.points}/${ash.role.of} leans ${ash.role.leans})`);
  ok(ash.tells.aimAt.key === "will" && ash.tells.wall.key === "fortitude" && ash.tells.leadsWith.name === "Jaws" && ash.tells.opening.type === "fire", "Ashfen's tells: aim at Will, wall Fortitude, leads with Jaws, opening fire");
  /* ties go to the earlier row */
  const tie = { abilities: {}, saves: {}, strikes: [], skills: [], speeds: {}, best: {} };
  ok(roleOf(tie).id === "none", "nothing qualifies: no clear road map");
  const order = C.ROLES.indexOf("soldier") < C.ROLES.indexOf("brute");
  ok(order && /\.sort\(\(x, y\) => y\.score - x\.score \|\| x\.order - y\.order\)/.test(src["role.mjs"]), "a tie goes to the earlier row");
  ok(J.judge({ ...FX.ASHFEN, boss: true }).role.boss === true, "a boss carries the tag");
});

/* ── 12. warnings ──────────────────────────────────────────────────────── */
await section("every warning fires where the book says, and only there", () => {
  const at = FX.at;
  const ids = (s) => J.judge(s).warnings.map((w) => w.id);
  const notes = (s) => J.judge(s).notes.map((w) => w.id);
  const base = FX.ROLE_FIXTURES.none;
  const ash = ids(FX.ASHFEN);
  ok(ash.join() === "broadResist,attackAndDamage", `Ashfen warns broadResist and attackAndDamage (got ${ash})`);
  ok(ids(base).length === 0, `a plain Moderate creature warns nothing (got ${ids(base)})`);
  const fire = {
    over: { ...base, ac: at("ac", 4) + 3 },
    under: { ...base, ac: at("ac", 0) - 3 },
    wall: { ...base, ac: at("ac", 3), saves: { fortitude: at("save", 3), reflex: at("save", 3), will: at("save", 3) } },
    threeHigh: { ...base, ac: at("ac", 3), saves: { fortitude: at("save", 3), reflex: at("save", 3), will: at("save", 2) } },
    twoExtremeSaves: { ...base, saves: { fortitude: at("save", 4), reflex: at("save", 4), will: at("save", 0) } },
    extremeAcLowLevel: { ...base, level: 3, ac: FX.at("ac", 4, 3), hp: FX.at("hp", 1, 3), saves: { fortitude: FX.at("save", 0, 3), reflex: FX.at("save", 2, 3), will: FX.at("save", 1, 3) } },
    acAndHp: { ...base, ac: at("ac", 4), hp: at("hp", 3) },
    broadResist: { ...base, hp: at("hp", 3), resistances: [{ type: "all-damage", label: "all", value: at("resistance", 1) }] },
    attackAndDamage: { ...base, strikes: [{ id: "a", name: "Axe", attack: at("attack", 4), average: FX.at("damage", 3), formula: "x" }] },
    agileExtreme: { ...base, strikes: [{ id: "a", name: "Claw", agile: true, attack: at("attack", 2), average: M.marksFor("damage", 7).m[4], formula: "x" }] },
    rangedExtreme: { ...base, strikes: [{ id: "a", name: "Bow", ranged: true, attack: at("attack", 2), average: M.marksFor("damage", 7).m[4], formula: "x" }] },
    uncompensated: { ...base, ac: at("ac", 4) },
    noHigh: { ...base, ac: at("ac", 1) },
  };
  for (const id of C.WARNINGS) {
    ok(fire[id] && ids(fire[id]).includes(id), `${id} fires on its fixture (got ${fire[id] ? ids(fire[id]) : "no fixture"})`);
    ok(!ids(base).includes(id), `${id} stays quiet on a plain creature`);
  }
  ok(!ids(fire.wall).includes("threeHigh") && !ids(fire.twoExtremeSaves).includes("threeHigh"), "threeHigh never beside wall or twoExtremeSaves");
  ok(!ids({ ...fire.extremeAcLowLevel, level: 7, ac: at("ac", 4) }).includes("extremeAcLowLevel"), "extreme AC is a low-level warning only");
  ok(!ids({ ...fire.agileExtreme, level: 1 }).includes("agileExtreme"), "agile Extreme damage is not warned below level 2");
  ok(!ids({ ...fire.uncompensated, saves: { ...base.saves, will: at("save", 0) } }).includes("uncompensated"), "a Terrible statistic pays for an Extreme one");
  /* suppressions */
  ok(!ids({ ...fire.under, ac: at("ac", 0) - 3, traits: ["ooze"] }).includes("under"), "an ooze's low AC is not off the table");
  const boss = { ...base, boss: true };
  ok(!ids({ ...fire.acAndHp, ...boss }).includes("acAndHp") && !ids({ ...fire.broadResist, ...boss }).includes("broadResist") && !ids({ ...base, hp: at("hp", 4) * 3, boss: true }).includes("over"), "a boss's multiplied Hit Points break nothing");
  ok(ids({ ...base, hp: at("hp", 4) * 3 }).includes("over"), "the same Hit Points on an ordinary creature are off the table");
  /* notes */
  ok(notes({ ...base, level: 3, speeds: { land: 25, fly: 30 }, strikes: [{ id: "r", name: "Spit", ranged: true, attack: FX.at("attack", 2, 3), average: 5, formula: "x" }] }).includes("flyRanged"), "flyRanged fires at level 3");
  ok(notes({ ...base, traits: ["ooze"] }).includes("oozeAc") && !notes({ ...base, traits: ["ooze"], ac: at("ac", 0) }).includes("oozeAc"), "oozeAc fires unless the AC is Terrible");
  ok(notes({ ...base, traits: ["swarm"], hp: at("hp", 3), immunities: ["precision"] }).includes("swarmHp"), "swarmHp fires on High Hit Points");
  const demon = { ...base, traits: ["demon", "fiend", "unholy"], weaknesses: [] };
  ok(notes(demon).includes("trait.weakness") && !notes({ ...demon, weaknesses: [{ type: "cold-iron", value: 5 }, { type: "holy", value: 5 }] }).includes("trait.weakness"), "a demon with no cold iron or holy weakness gets a family note");
  ok(!notes({ ...base, traits: ["demon", "fiend"], remaster: false, weaknesses: [{ type: "cold-iron", value: 5 }] }).some((n) => n.startsWith("trait")), "a pre-Remaster demon is not asked for holy or unholy");
  ok(notes({ ...base, traits: ["wood"] }).includes("trait.weaknessAny") && !notes({ ...base, traits: ["wood"], weaknesses: [{ type: "slashing", value: 5 }] }).includes("trait.weaknessAny"), "wood needs fire or slashing, either will do");
  ok(J.judge({ ...base, saves: { fortitude: 0, reflex: 0, will: 0 }, strikes: [], spells: [] }) === null, "an empty sheet (all saves 0, nothing written) has no model");
  ok(J.judge({ ...FX.ASHFEN, saves: { fortitude: 0, reflex: 0, will: 0 } }) !== null, "a creature whose saves all come to 0 (a Weak or converted low level) still has a model");
});

/* ── Trueworld's Ashfen: everything unchanged ──────────────────────────── */
await section("appendix B: the same creature under Trueworld keeps every band, its role and both warnings", () => {
  const actor = {
    type: "npc",
    system: {
      details: { level: { value: 7 } },
      attributes: { ac: { value: 22 }, hp: { max: 150, value: 150 }, resistances: [{ type: "physical", value: 5 }], weaknesses: [{ type: "fire", value: 10 }] },
      saves: { fortitude: { value: 18 }, reflex: { value: 12 }, will: { value: 9 } }, perception: { mod: 12 }, skills: { athletics: { base: 18 } },
    },
    items: FX.ASHFEN.strikes.map((s) => ({ _id: s.id, type: "melee", system: { bonus: { value: s.attack }, damageRolls: { a: { damage: s.formula } } } })),
  };
  const plan = TW.buildActorConversionPlan(actor);
  const u = plan.actorUpdate, it = (id) => plan.itemUpdates.find((x) => x._id === id) ?? {};
  const snap = {
    ...FX.ASHFEN, tw: "converted",
    ac: u["system.attributes.ac.value"], hp: u["system.attributes.hp.max"], perception: u["system.perception.mod"],
    saves: { fortitude: u["system.saves.fortitude.value"], reflex: u["system.saves.reflex.value"], will: u["system.saves.will.value"] },
    skills: [{ slug: "athletics", label: "Athletics", value: u["system.skills.athletics.base"] }, ...FX.ASHFEN.skills.slice(1).map((s) => ({ ...s, value: s.value - 7 }))],
    strikes: FX.ASHFEN.strikes.map((s) => { const f = it(s.id)["system.damageRolls"].a.damage; return { ...s, attack: it(s.id)["system.bonus.value"], average: D.formulaAverage(f), formula: f }; }),
    weaknesses: [{ type: "fire", label: "Fire", value: u["system.attributes.weaknesses"][0].value }],
    resistances: [{ type: "physical", label: "Physical", value: u["system.attributes.resistances"][0].value }],
  };
  ok(snap.ac === 15 && snap.hp === 89 && snap.saves.will === 2 && snap.strikes[0].attack === 11 && snap.strikes[0].formula === "1d12+9" && snap.weaknesses[0].value === 8 && snap.resistances[0].value === 4, "the conversion is appendix B's (AC 15, HP 89, Will +2, Jaws +11 1d12+9, fire 8, physical 4)");
  const v = J.judge(FX.ASHFEN), w = J.judge(snap);
  ok(w.reading === "trueworld", "a converted creature reads on the Trueworld ruler");
  const bands = (m) => [m.ac, m.hp, m.perception, ...Object.values(m.saves), ...m.strikes.flatMap((s) => [s.attack, s.damage]), m.weaknesses[0].j, m.resistances[0].j].map((j) => j.word).join();
  ok(bands(v) === bands(w), `every band is unchanged (vanilla ${bands(v)} / trueworld ${bands(w)})`);
  ok(v.role.id === w.role.id && v.role.leans === w.role.leans, "the role is unchanged");
  ok(v.warnings.map((x) => x.id).join() === w.warnings.map((x) => x.id).join(), "both warnings are unchanged");
  const want = FX.ASHFEN_BANDS;
  const got = { ac: v.ac.word, hp: v.hp.word, perception: v.perception.word, fortitude: v.saves.fortitude.word, reflex: v.saves.reflex.word, will: v.saves.will.word, str: v.abilities.str.word, athletics: v.skills[0].j.word,
    "jaws.attack": v.strikes[0].attack.word, "jaws.damage": v.strikes[0].damage.word, "claw.damage": v.strikes[2].damage.word, "rock.attack": v.strikes[1].attack.word, weakness: v.weaknesses[0].j.word, resistance: v.resistances[0].j.word };
  for (const [k, b] of Object.entries(want)) ok(got[k] === b, `Ashfen ${k} reads ${got[k]} (appendix B: ${b})`);
  ok(v.weaknesses[0].j.tone === "ter", "Ashfen's fire weakness is an opening (green)");
});

await section("a world actor's change drops its unlinked tokens' models too", async () => {
  // Foundry refreshes an unlinked token from its world actor through
  // _onUpdateBaseActor, which fires no hook for the token; the token's model
  // is cached under its own uuid, so the world actor's change has to drop it.
  const { Suite } = await import("../scripts/core/registry.mjs");
  const live = await import("../scripts/features/pf2e-scale/live.mjs");
  const was = Suite.enabled;
  Suite.enabled = () => true;
  globalThis.game = { user: { isGM: true }, settings: { get: () => { throw new Error("no settings"); } }, i18n: { localize: (k) => k }, modules: new Map() };
  globalThis.CONFIG = { PF2E: {} };
  const quiet = console.warn; console.warn = () => {};
  try {
    // Each read of a creature reads its _source, so the counter says whether
    // scaleFor read it again or answered from the cache.
    let reads = 0;
    const npc = (o) => Object.defineProperty({ type: "npc", name: "Ogre", ...o }, "_source", { get() { reads++; return {}; } });
    const world = npc({ uuid: "Actor.ogre", id: "ogre", isToken: false });
    const token = npc({ uuid: "Scene.s.Token.t.Actor.ogre", id: "ogre", isToken: true, token: { actorId: "ogre" } });
    const other = npc({ uuid: "Scene.s.Token.u.Actor.imp", id: "imp", isToken: true, token: { actorId: "imp" } });
    const readsOf = async (a) => { const n = reads; await live.scaleFor(a); return reads - n; };
    ok((await readsOf(token)) > 0 && (await readsOf(other)) > 0, "a first look reads the creature");
    ok((await readsOf(token)) === 0, "a token's model is cached");
    live.forget(token);
    ok((await readsOf(token)) > 0, "a token's own change drops its model");
    live.forget(world);
    ok((await readsOf(token)) > 0, "its world actor's change drops it too");
    ok((await readsOf(other)) === 0, "another creature's token keeps its model");
    globalThis.foundry = { utils: { flattenObject: (o, p = "", r = {}) => { for (const [k, v] of Object.entries(o)) { if (v && typeof v === "object" && !Array.isArray(v)) foundry.utils.flattenObject(v, `${p}${k}.`, r); else r[`${p}${k}`] = v; } return r; } } };
    ok(live.bandsUntouched({ _id: "x", system: { attributes: { hp: { value: 12 } } } }) && live.bandsUntouched({ system: { attributes: { hp: { temp: 3 } } } }), "a hit or temporary HP drops no model");
    ok(!live.bandsUntouched({ system: { attributes: { hp: { max: 80 } } } }) && !live.bandsUntouched({ system: { attributes: { hp: { value: 9 }, ac: { value: 20 } } } }) && !live.bandsUntouched({}) && !live.bandsUntouched({ flags: { x: 1 } }), "a change a band reads drops it");
  } finally {
    console.warn = quiet; Suite.enabled = was; live.forgetAll(); delete globalThis.game; delete globalThis.CONFIG; delete globalThis.foundry;
  }
});

/* ── 13. the gate ──────────────────────────────────────────────────────── */
await section("one gate: the feature is on and the viewer sees the truth", () => {
  const live = strip(src["live.mjs"]);
  ok(/export function mayRead\(user = game\.user\) \{\s*if \(!featureOn\(\)\) return false;\s*try \{ return seesTruth\(user\); \}/.test(live), "mayRead is the feature switch and seesTruth");
  ok(/import \{ seesTruth \} from "\.\.\/pf2e-odds\/view\.mjs"/.test(live), "seesTruth is pf2e-odds' own");
  for (const f of FILES) ok(!/\bisGM\b/.test(strip(src[f])), `${f} never asks isGM`);
  const sheet = strip(src["sheet.mjs"]);
  ok(/if \(!mayRead\(\) \|\| !setting\(SETTINGS\.sheet, true\)\) return;/.test(sheet), "the sheet's marks ask the gate");
  ok(/if \(!isNpcSheet\(app\) \|\| !mayRead\(\) \|\|/.test(sheet), "the title-bar switch asks the gate");
  ok(/await scaleFor\(app\.actor\);[\s\S]{0,160}!mayRead\(\)/.test(sheet), "the sheet asks the gate again after its read");
  ok(/scaleFor\(actor\) \{\s*if \(!actor \|\| actor\.type !== "npc" \|\| !mayRead\(\)\) return null;/.test(live), "scaleFor itself refuses a closed gate");
  const app = strip(read("scripts/features/pf2e-creaturedex/app.mjs"));
  ok(/if \(!subject \|\| !scaleMayRead\(\) \|\| !scaleSetting\(SCALE_SETTINGS\.dex, true\)\) return;/.test(app), "the Creaturedex plate asks the gate");
  for (const f of ["ledger.mjs", "sections.mjs", "model.mjs", "render.mjs", "store.mjs"]) {
    ok(!/pf2e-scale/.test(read(`scripts/features/pf2e-creaturedex/${f}`)), `the dex's ${f} imports nothing of Creature Scale (sections are shared snapshots)`);
  }
  const host = strip(read("scripts/features/pf2e-rail/host.mjs"));
  ok(/const scaleOn = \(\) => scaleMayRead\(\) && !!scaleSetting\(SCALE_SETTINGS\.rail, true\);/.test(host) && /if \(!actor \|\| actor\.type !== "npc" \|\| !scaleOn\(\)\) return null;/.test(host), "the HUD asks the gate before it reads a creature");
  ok(/if \(truth\) await this\.scaleTarget\(target\);/.test(host), "a player's rail never asks for a target's scale");
});

/* ── 14. no writes ─────────────────────────────────────────────────────── */
await section("it writes nothing a client could find", () => {
  for (const f of FILES) {
    const s = strip(src[f]);
    ok(!/setFlag|unsetFlag|\.update\(|emitSocket|ChatMessage|createEmbedded/.test(s), `${f} writes no document, flag, socket or chat`);
    ok(!/scope: "world"/.test(s), `${f} registers no world setting`);
  }
  ok((strip(src["index.mjs"]).match(/scope: "client"/g) ?? []).length === 1 && /scope: "client",\n\s*config,/.test(src["index.mjs"]), "every setting is client scope");
});

/* ── 15. purity ────────────────────────────────────────────────────────── */
await section("the pure modules reach no world", () => {
  for (const f of PURE) {
    const s = strip(src[f]);
    ok(!/\b(game|canvas|ui|Hooks|document|window)\.|\bfoundry\.|\bCONFIG\b/.test(s), `${f} names a world global`);
    for (const [, p] of s.matchAll(/from "([^"]+)"/g)) ok(!/live\.mjs|snapshot\.mjs|sheet\.mjs|index\.mjs/.test(p), `${f} imports ${p}, which is not pure`);
  }
});

/* ── 16. i18n ──────────────────────────────────────────────────────────── */
await section("every key resolves, the runtime-built families included", () => {
  const need = [
    ...C.BANDS.flatMap((b) => [`GLSC.band.${b}`, `GLSC.bandShort.${b}`]),
    ...["ac", "hp", "perception", "save", "fortitude", "reflex", "will", ...C.ABILITIES, "ability", "skill", "attack", "damage", "dc", "spellAttack", "weakness", "resistance"].map((k) => `GLSC.stat.${k}`),
    ...[...C.ROLES, "none", "builtAs", "leans", "boss"].map((k) => `GLSC.role.${k}`),
    ...["aimAt", "wall", "leadsWith", "opening"].map((k) => `GLSC.tell.${k}`),
    ...C.READINGS.map((k) => `GLSC.reading.${k}`),
    ...["as", "elite", "weak", "clamped", "unfinished"].map((k) => `GLSC.read.${k}`),
    ...C.WARNINGS.flatMap((id) => [`GLSC.warn.${id}.text`, `GLSC.warn.${id}.why`]),
    ...[...C.NOTES, "trait.trait", "trait.weakness", "trait.weaknessAny", "trait.resistance", "trait.immunity", "trait.either"].flatMap((id) => [`GLSC.note.${id}.text`, `GLSC.note.${id}.why`]),
    ...["bodyOverMind", "mindOverBody", "quick"].map((k) => `GLSC.say.shape.${k}`), ...C.BANDS.map((b) => `GLSC.say.leads.${b}`),
    ...[...new Set(Object.values(C.STAT_KINDS).map((k) => k.table)), "weakness", "resistance"].map((k) => `GLSC.table.${k}`),
    ...[...C.SETTINGS ? Object.values(C.SETTINGS) : []].flatMap((k) => [`GLSC.settings.${k.slice(C.PREFIX.length)}.name`, `GLSC.settings.${k.slice(C.PREFIX.length)}.hint`]),
    "GLS.feature.pf2e-scale.title", "GLS.feature.pf2e-scale.hint",
  ];
  for (const k of need) ok(k in LANG, `missing ${k}`);
  /* every literal key in the feature, the HUD's and the dex's seams */
  for (const f of [...FILES.map((x) => DIR + x)]) for (const [, k] of strip(read(f)).matchAll(/["`](GLSC\.[A-Za-z0-9.]+)["`]/g)) ok(k in LANG, `${f} uses ${k}, which the lang file lacks`);
  const keys = Object.keys(LANG);
  for (const k of keys) ok(!keys.some((o) => o.startsWith(`${k}.`)), `${k} is also the head of another key: Foundry drops the whole file`);
  /* draw everything once so the runtime-built keys are exercised */
  for (const snap of [FX.ASHFEN, ...Object.values(FX.ROLE_FIXTURES)]) {
    const m = J.judge(snap);
    V.READ(m, t, { open: true }); V.DEX(m, t, { open: true }); V.scalePeek(m, { t });
    for (const j of [m.ac, m.hp, ...Object.values(m.saves)]) V.TIP(j, { t });
  }
});

/* ── 17. markup ────────────────────────────────────────────────────────── */
await section("a creature's strings come out inert", () => {
  const evil = '<img src=x onerror="alert(1)">';
  const snap = { ...FX.ASHFEN, name: evil, strikes: [{ ...FX.ASHFEN.strikes[0], name: evil, formula: evil }], skills: [{ slug: "lore", label: evil, value: 18 }], weaknesses: [{ type: "fire", label: evil, value: 10 }] };
  const m = J.judge(snap);
  const html = [V.READ(m, t, { open: true }), V.DEX(m, t, { open: true }), V.scalePeek(m, { t }).text, V.TIP(m.strikes[0].damage, { t, name: evil, formula: evil }), V.TIP(m.skills[0].j, { t, name: evil })].join("");
  ok(!/<img/i.test(html), "no creature-supplied tag survives in the plate, the dex, the peek or the tooltip");
  ok(html.includes("&lt;img"), "the names are there, escaped");
  ok(!/<img/i.test(V.scalePeek(m, { t }).from), "the peek's subtitle (drawn unescaped by the rail) carries no creature string");
});

/* ── 18. the skin ──────────────────────────────────────────────────────── */
await section("the skin is scoped and token-timed", () => {
  const css = read("styles/pf2e-scale.css");
  const body = css.replace(/\/\*[\s\S]*?\*\//g, "");
  ok(!/:root/.test(body), "no :root rule");
  ok(!/#[0-9a-f]{3,8}\b/i.test(body.replace(/#tooltip/g, "")), "no raw hex");
  for (const [, px] of body.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)) ok(Number(px) >= 11, `text at ${px}px is under 11px`);
  for (const [, px] of body.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)) ok([11, 12, 13, 15, 22].includes(Number(px)), `type at ${px}px is off the 11/12/13/15/22 scale`);
  const declared = new Set([...body.matchAll(/(--glsc-[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
  for (const [, v] of body.matchAll(/var\((--glsc-[a-z0-9-]+)/g)) ok(declared.has(v), `${v} is read and never declared`);
  for (const [, k] of body.matchAll(/@keyframes\s+([A-Za-z0-9_-]+)/g)) ok(k.startsWith("glsc-"), `keyframe ${k} is not glsc-`);
  ok(!/\b\d+(\.\d+)?m?s\b/.test(body.replace(/steps\(\d+\)/g, "")), "no literal duration");
  ok(!/cubic-bezier|(?<![-\w])(ease|ease-in|ease-out|ease-in-out|linear)(?![-\w])/.test(body), "no literal easing");
  ok(/\.glsc-rung \{\s*--glsc-w: 7px;\s*--glsc-h: 4px;/.test(body) && /\.glsc-rung\.is-lg \{ --glsc-w: 11px; --glsc-h: 6px;/.test(body) && /\.glsc-rung\.is-sm \{ --glsc-w: 5px; --glsc-h: 3px;/.test(body), "the rung is sized in px (5×3, 7×4, 11×6)");
  const glsc = /\n\.glsc \{([\s\S]*?)\n\}/.exec(body)?.[1] ?? "";
  for (const tone of ["ter", "low", "mod", "high", "ext"]) ok(new RegExp(`--glsc-t-${tone}:`).test(glsc), `the tone alias --glsc-t-${tone} is declared on .glsc itself`);
  ok(!/--gl-(?!is-|d-|ease|display|exit|stagger)[a-z-]+/.test(body.replace(/--glsc-/g, "")), "no Etched Glass token");
  ok(!/prefers-reduced-motion/.test(css) && !/matchMedia/.test(Object.values(src).join("")), "no OS reduced-motion branch");
  ok(/class="\$\{cls\}"/.test(src["view.mjs"]) && /\["glsc", "glsc-rung"/.test(src["view.mjs"]), "every rung is its own .glsc root");
});

/* ── 19. registration ──────────────────────────────────────────────────── */
await section("the adapter registers lazily, after the Creaturedex", () => {
  const idx = read("scripts/features/index.mjs");
  ok(idx.indexOf('"./pf2e-scale/index.mjs"') === idx.indexOf('"./pf2e-creaturedex/index.mjs"') + '"./pf2e-creaturedex/index.mjs";\nimport '.length, "imported directly after the Creaturedex");
  const a = strip(src["index.mjs"]);
  const top = a.replace(/function registerSettings\(\) \{[\s\S]*?\n\}/, "").replace(/onInit\(\) \{[\s\S]*?\},/, "").replace(/onReady\(\) \{[\s\S]*?\},/, "");
  ok(!/Hooks\.on\(/.test(top), "no hook at import time");
  ok(/settingPrefix: PREFIX/.test(a) && C.PREFIX === "scale." && /system: "pf2e"/.test(a) && /defaultEnabled: false/.test(a), "id, prefix, system and default are the spec's");
  const mj = JSON.parse(read("module.json"));
  ok(mj.styles.includes("styles/pf2e-scale.css") && mj.languages.some((l) => l.path === "lang/pf2e-scale.en.json"), "module.json loads the skin and the lang file");
  ok(/\| pf2e-scale\s+\| scale\.\s+\| pf2e/.test(read("docs/FEATURE_CONTRACT.md")), "the feature contract's matrix has the row");
});

console.log(problems.length ? `\n${problems.length} problem(s):\n  ${problems.slice(0, 60).join("\n  ")}${problems.length > 60 ? `\n  … ${problems.length - 60} more` : ""}` : `\npf2e-scale-check: all ${passed} checks passed`);
process.exit(problems.length ? 1 : 0);
