/**
 * tools/pf2e-rail-preview.mjs — write a live preview page for the PF2e HUD.
 *
 * The page imports the SHIPPED modules (view.mjs, drive.mjs, shape.mjs) and
 * the shipped stylesheets over a preview server, and draws the rail on a
 * stand-in Foundry screen (map, scene controls, sidebar) from the synthetic
 * models in tools/pf2e-rail-fixtures.mjs. A small host stands in for the
 * Foundry wiring: presses peek, open drawers, step ranks, mark Hero Points,
 * raise the shield, frame the portrait, switch the deck's tabs, count the
 * turn's actions and drive the skill finder; a roll only says what PF2e
 * would have been asked for, and echoes an invented result on the press.
 *
 *   node tools/pf2e-rail-preview.mjs [--out=.preview/pf2e-rail.html] [--pf2e=<system dir>]
 *   node tools/preview-server.mjs        # then open /.preview/pf2e-rail.html
 *
 * SERVE it: a file:// page does not execute its module script.
 *
 * The art is PF2e's own (iconics, spell and condition icons), copied from a
 * local system install into .preview/pf2e-rail-art/ (gitignored). Without an
 * install the rail draws its empty fields.
 *
 *   ?state=martial | prepared | spontaneous | kineticist | companion | dying
 *          | trauma | trauma-deep | gm | hazard | gm-empty | stress | gm-horde   (default martial)
 *   &tw=t0|t1|t2|t3|t4|t5|drained|both|blow   Trauma on a player's rail,
 *          read through the shipped reader from the fixtures' table (TRAUMA_CASES);
 *          &twsp=1 with Stamina on the plate (the pips ride the numeral's line)
 *   &pin=1   the GM's plinth pinned (press the pin to toggle it)
 *   &w=1920&h=1080   the stand-in screen (default: the window)
 *   &sidebar=0       collapse the sidebar (default open, 300px)
 *   &peek=strike|spell|action|item   open that peek (item wants &tab=items)
 *   &fly=skill:athletics             a skill's actions over its key (wants &tab=skills)
 *   &hp=-12      open the Hit Point field with that typed in it
 *   &tab=spells|actions|skills|items   the deck's tab
 *   &finder=1&q=tri&group=maneuvers   the skill finder, open
 *   &map=0|1|2   the MAP step   &turn=ignite   play the turn ignition
 *   &light=in|out|home&lt=0.3   play the rail light (light.mjs), frozen at lt for a still
 *   &tone=hostile|friendly|neutral   …in a disposition's colour (the GM's)
 *   &next=1   you are up next (the on-deck bar)
 *   &open=1   show commands this turn  &keep=1   keep them between turns
 *   &portrait=1   a custom portrait framing saved for this fixture
 *   &moment=home|call|hero|burn|exhale|gmturn|trauma|severe   play that moment once,
 *          through the shipped moments.mjs (hero streaks to an echoed press;
 *          trauma lands the Trauma of &tw= on the one before it, severe a
 *          Severe Blow on Trauma 1; keys 6 and 7 play them again)
 *   &echo=<selector>,<total>,<degree 0-3>   a roll echo on that press
 *   &drawer=inventory|effects|rest|macros|ranks|party (the GM's; &called=1 a call out,
 *          &who=kyra,ezren the characters picked, &mode=public|gm|blind)
 *   &kit=chamber|panache|ikons|quarry|monk   a class kit over the vitals (and a glyph
 *          on each seat); &drawer=kit&panel=ammo|forms|trophies|stances its panel;
 *   &treat=treat|battle|natural   the Treat Wounds window (treat-view.mjs) over the rail,
 *          from a stand-in healer; &tr=<rank> the card picked, &tmod=<n> the DC modifier;
 *          &ff=1 with Flatfinder deciding the healing (its competence table, no DC),
 *          &risky=1 &mortal=1 its switches on
 *   &medic=ready|immune|bypass|none|ff|treat|visit|notools   the Medic's Battle Medicine bar over the deck
 *          (medic.mjs, from stand-in actors); &drawer=medic its patients;
 *          &patient=<name> renames the patient on the bar (a long name is never cut);
 *          &beat=load|fire|unload|aim|ignite|spend|spark|morph|mark|stance|flurry plays a beat
 *   &kit=chamber is PLAYED, on a stand-in sniper pressed through the shipped
 *          kits/act.mjs: press the slot (or R) for the breech drawer, choose a row with
 *          the arrows, the wheel or a press, Enter / Load / a press on the chosen row loads,
 *          B (or a Strike with the rifle) fires. &loaded=fire|none the round it
 *          starts with, &lag=90 PF2e's answer in ms, &kinds=11 a bandolier past one page, &fail=1 PF2e refuses the
 *          attach (the load backs out), &sel=<ammo id>&stage=feed|seat a still of
 *          a stage, &mute=1 no sound, &vol=0.6. Every sound is logged with its
 *          time in window.__kitBeats. &heroseek=0..1 freezes the deed's hero
 *          beat at that fraction of its length (with &deed=1).
 *   &kit=quarry is PLAYED too, on a stand-in slayer (Spectre): press the empty
 *          reticle (or Q) to mark the target as your quarry; the slot presents
 *          the target, PF2e answers and the tag stamps. Y cycles
 *          how many creatures you target (&targets=0|1|2, default 1),
 *          &hidden=1 a target whose name you may not say, &broken=1 one whose image fails, &marked=1 starts
 *          marked (press the reticle to let go), &lag &fail as for the sniper,
 *          &stage=present|pin|deny|refused a still of the slot; &noscent=1 without the
 *          WebGL wisp (its CSS afterimage); &face=0 the stylesheet's eye crop, not the
 *          face locator's (stand-in entries). Every kit press is a tooltip on hover
 *          (stood in for Foundry's); &tip=<selector> opens one for a still.
 *   &kit=panache is PLAYED too, on a stand-in swashbuckler (KIT_SWASH): the
 *          gauge plays its own moments. Keys: 1 a bravado success, 2 a
 *          bravado failure (the brief flame), 3 a finisher that hit, 4 one that
 *          missed, 5 the brief flame expiring, A arms the finisher. &lit=full|brief
 *          the state it starts in; &play=full|brief|stoke|release|lost|gutter
 *          sets that up and plays it once (&seek=0..1 holds it there, for
 *          stills); &noflame=1 without the WebGL flame (shed); &noshed=1 holds the flame and the
 *          hero against the frame budget (headless stills).
 *          window.__rail.panache.seek(k) holds a moment at k.
 *   &kit=monk is PLAYED too (DRAFT), on a stand-in monk: the stance slab opens
 *          the stances drawer, a press on a stance presents it and PF2e's answer
 *          stamps it HELD; Flurry arms its two slots and each fills when its
 *          Strike's dice land. &hits=2|1|0 how many Strikes hit, &letgo=0|1 a
 *          Strike whose dialog is closed, &dice=900 how long the dice tumble,
 *          &shown=0 this viewer may not see the degrees, &lag=90, &stun=0
 *          Stunning Blows down. &save=fail|crit|pass|hidden|none the Fortitude
 *          save PF2e rolls from the damage card, as the creature, &savein ms
 *          after the Flurry (1400); &dcs=0 this viewer may not see the DC. Stills: &drawer=kit&panel=stances&sel=cr
 *          &stage=present, &flurry=arm|one|two. Keys: Q spend a qi, W Refocus,
 *          S the stances drawer, Shift+F a Flurry.
 *   &kit=ikons is PLAYED too, on a stand-in Reaper (fixtures KIT_REAPER): press
 *          another ikon on the gauge to move the spark (Shift Immanence, once a
 *          round; M gives it back), the spark tag for the ikons' list, a
 *          transcendence to let the spark loose; the wheel cell on the Black
 *          Scythe's row opens its forms (arrows, the wheel, Enter / Shift).
 *          &lag &fail as above, &spark=<ikon> the ikon it starts in,
 *          &form=<key> the form, &panel=forms|spark&sel=<key>&stage=present a
 *          still of a stage, &loose=1 the spark let loose, &combat=1 an
 *          encounter (Shift Immanence's once a round is enforced only in one).
 *   &kit=thaum is PLAYED too, on a stand-in thaumaturge (Spectre, fixtures
 *          KIT_THAUM) with a stand-in pf2e-thaum-vuln api: press the EV slot (or V) to
 *          exploit the one target; 1 the mirror cell (draw, Mirror's Reflection, Shatter),
 *          2 the dagger cell (Spectral Dagger), 3 Implement's Empowerment, 4 Intensify
 *          (&level=9). &result=success|critical|failure|crit|cancel what the check does
 *          (C cycles it), &choice=mortal|anti picks in the module's window after &choosein
 *          ms, &held=none|mirror|weapon|both, &up=mortal|anti starts exploited,
 *          &reflected=1, &intense=mirror|weapon, &spent=1, &gm=0 no GM online, &module=0
 *          without the module, Y cycles the targets (&targets=0|1|2), L a new round.
 *          Stills: &stage=present|choose|deny|refused|botch (&why=target|held|gm|spent|token).
 *   &call=1|dc &callmode=gm|blind   a call on a player's rail (dc: the DC shown)
 *   &folded=1  &readonly=1  &bright=1 (a parchment map)
 *   &still=1   no animation, for screenshots
 *   &bench=1   time a full render against the live setters
 *
 * Keys on the page: / the finder (↑↓ Enter 1–3 Esc inside it), N a new turn,
 * E encounter/exploration, H lose 7 HP, J heal 7, T temp HP, P a Hero Point,
 * O spend a Hero Point, D dying, K / F a recovery check passed / failed,
 * X end the turn, U up next, G (GM) the next creature's turn.
 * `window.__rail` exposes { model, render, drive } for headless use.
 */
import { copyFile, mkdir, writeFile, access } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { STATES, PEEKS, DRAWER_BODIES, KIT_MODELS, KIT_FORMS, KIT_SNIPER, KIT_SLAYER, KIT_SWASH, KIT_REAPER, KIT_THAUM } from "./pf2e-rail-fixtures.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const OUT = resolve(ROOT, arg("out") ?? ".preview/pf2e-rail.html");
const ART_DIR = resolve(ROOT, ".preview/pf2e-rail-art");
const PF2E = arg("pf2e") ?? [
  join(homedir(), ".local/share/FoundryVTT/Data/systems/pf2e"),
  join(process.env.LOCALAPPDATA ?? "", "FoundryVTT/Data/systems/pf2e"),
  join(homedir(), "Library/Application Support/FoundryVTT/Data/systems/pf2e"),
].find(Boolean);

/* Every art path the fixtures can ask for: run each builder with a recorder. */
const wanted = new Set();
const record = (p) => { wanted.add(p); return p; };
const tStub = (k) => k;
const V = new Proxy({}, { get: () => () => "" });
for (const build of Object.values(STATES)) {
  const m = build(record);
  for (const d of Object.values(DRAWER_BODIES)) d(V, tStub, record, m);
}
for (const p of Object.values(PEEKS)) p(record, tStub);
KIT_MODELS(record); KIT_FORMS(record); KIT_SNIPER(record); KIT_SLAYER(record); KIT_REAPER(record); KIT_THAUM(record);

const have = [];
for (const rel of wanted) {
  const src = join(PF2E, "icons", rel);
  try {
    await access(src);
    await mkdir(dirname(join(ART_DIR, rel)), { recursive: true });
    await copyFile(src, join(ART_DIR, rel));
    have.push(rel);
  } catch { /* not in this install: the rail draws the empty field */ }
}
console.log(`art: ${have.length}/${wanted.size} from ${PF2E}`);

/* the rail's strings, with Flatfinder's band names the Treat Wounds window prints (PF2E-FLATFINDER.Competence.*) */
const LANG = JSON.stringify({ ...JSON.parse(await readFile(resolve(ROOT, "lang/pf2e-rail.en.json"), "utf8")),
  ...Object.fromEntries(Object.entries(JSON.parse(await readFile(resolve(ROOT, "lang/flatfinder.en.json"), "utf8"))).filter(([k]) => k.startsWith("PF2E-FLATFINDER.Competence."))) });

/* Static imports and inlined strings: the rail is drawn while the module
   evaluates, before the load event, so a headless `--screenshot` (which
   fires on load and does not wait for a top-level await) sees it. */
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>PF2e HUD preview</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/styles/gl-fonts.css">
<link rel="stylesheet" href="/styles/gl-tokens.css">
<link rel="stylesheet" href="/styles/gl-motion.css">
<link rel="stylesheet" href="/styles/pf2e-rail.css">
<style>
  html, body { margin: 0; height: 100%; background: #000; overflow: hidden; font-family: "Signika", system-ui, sans-serif; }
  /* the stand-in Foundry screen: a map under a grid, the scene controls, the sidebar */
  .screen { position: relative; overflow: hidden; }
  .map { position: absolute; inset: 0; background:
    linear-gradient(rgb(255 255 255 / 0.04) 1px, transparent 1px) 0 0 / 100px 100px,
    linear-gradient(90deg, rgb(255 255 255 / 0.04) 1px, transparent 1px) 0 0 / 100px 100px,
    radial-gradient(30% 40% at 30% 40%, #3b4a33, transparent 70%),
    radial-gradient(35% 40% at 68% 30%, #4a3b28, transparent 70%),
    radial-gradient(40% 35% at 50% 85%, #2d3a40, transparent 70%),
    radial-gradient(70% 70% at 50% 50%, #20261e, #0d100c); }
  .screen.is-bright .map { background:
    linear-gradient(rgb(0 0 0 / 0.06) 1px, transparent 1px) 0 0 / 100px 100px,
    linear-gradient(90deg, rgb(0 0 0 / 0.06) 1px, transparent 1px) 0 0 / 100px 100px,
    radial-gradient(40% 50% at 40% 30%, #e3d3ad, transparent 70%), linear-gradient(#c9b58b, #9c865d); }
  .controls { position: absolute; left: 10px; top: 10px; display: flex; flex-direction: column; gap: 5px; }
  .controls i { width: 34px; height: 34px; background: #16161bdd; border: 1px solid #ffffff1c; border-radius: 4px; }
  .sidebar { position: absolute; right: 0; top: 0; bottom: 0; width: 300px; background: #111114f0; border-left: 1px solid #ffffff14; }
  .sidebar::before { content: ""; position: absolute; left: 0; right: 0; top: 0; height: 34px; background: #1a1a1f; border-bottom: 1px solid #ffffff12; }
  .screen.no-sidebar .sidebar { width: 34px; }
  #interface { position: absolute; inset: 0; pointer-events: none; }
  .toast { position: absolute; left: 50%; top: 16px; translate: -50% 0; padding: 7px 12px; font: 600 12px/1 "Google Sans Flex", sans-serif;
    color: #f4f4f7; background: #0a0b11; box-shadow: inset 0 0 0 1px #ffffff29; opacity: 0; transition: opacity .2s; pointer-events: none; }
  .toast.on { opacity: 1; }
  /* the pf2e-thaum-vuln module's own choice window, stood in (not ours: plain Foundry-ish chrome) */
  .tv-evdialog { position: fixed; left: 50%; top: 30%; translate: -50% 0; z-index: 50; width: 340px; padding: 0 0 10px; background: #1e1e24; color: #ddd; font: 13px/1.4 sans-serif; box-shadow: 0 6px 30px #000a; border: 1px solid #555; }
  .tv-evdialog header { display: flex; gap: 6px; align-items: center; padding: 6px 10px; background: #2c2c34; font-weight: 700; }
  .tv-evdialog header i { font-weight: 400; color: #999; font-size: 11px; } .tv-evdialog header button { margin-left: auto; }
  .tv-evdialog p { margin: 8px 10px; } .tv-evdialog div { display: flex; gap: 8px; padding: 0 10px; } .tv-evdialog div button { flex: 1; padding: 6px; }
  #err { position: fixed; left: 8px; top: 8px; color: #ff6b6b; font: 12px monospace; white-space: pre; z-index: 999; }
  /* a stand-in for Foundry's tooltip: the host turns "title" into
     "data-tooltip-text" (host.mjs tips()), and Foundry draws it here with the
     class a press names ("data-tooltip-class") */
  #tooltip { position: fixed; z-index: 1000; max-width: 300px; padding: 4px 8px; background: #0b0a13ee; border: 1px solid #45434f; border-radius: 4px; color: #e7e7ef; font: 14px/1.4 "Signika", system-ui, sans-serif; pointer-events: none; display: none; }
  #tooltip.active { display: block; }
  #bench { position: fixed; right: 320px; top: 10px; color: #f4f4f7; font: 12px/1.5 monospace; background: #000c; padding: 8px 10px; z-index: 999; white-space: pre; }
</style></head>
<body>
<pre id="err"></pre>
<aside id="tooltip" role="tooltip"></aside>
<div class="screen" id="screen"><div class="map"></div><div class="controls"><i></i><i></i><i></i><i></i><i></i></div><div class="sidebar"></div><div id="interface"></div><div class="toast" id="toast"></div></div>
<script type="module">
import * as V from '/scripts/features/pf2e-rail/view.mjs';
import * as D from '/scripts/features/pf2e-rail/drive.mjs';
import * as S from '/scripts/features/pf2e-rail/shape.mjs';
import { RailLight } from '/scripts/features/pf2e-rail/light.mjs';
import { KitBurst } from '/scripts/features/pf2e-rail/kits/burst.mjs';
import { QuarryScent } from '/scripts/features/pf2e-rail/kits/scent.mjs';
import { withEyes } from '/scripts/features/pf2e-rail/kits/mark.mjs';
import { KitScope } from '/scripts/features/pf2e-rail/kits/scope.mjs';
import { momentsOf, playMoments } from '/scripts/features/pf2e-rail/moments.mjs';
import { TIMING } from '/scripts/features/pf2e-rail/const.mjs';
import * as K from '/scripts/features/pf2e-rail/skill-actions.mjs';
import * as G from '/scripts/core/pf2e-degree.mjs';
import { paint } from '/scripts/features/pf2e-rail/risk-marks.mjs';
import { STATES, PEEKS, DRAWER_BODIES, KIT_MODELS, KIT_SEATS, KIT_SNIPER, KIT_SLAYER, KIT_SWASH, KIT_MONK, KIT_REAPER, KIT_THAUM, KIT_NECRO, TRAUMA_CASES, MEDIC_MODEL } from '/tools/pf2e-rail-fixtures.mjs';
import { dedicationsAt, dedicationsOf } from '/scripts/features/pf2e-rail/kits/dedication.mjs';
import { DEDPANEL } from '/scripts/features/pf2e-rail/kits/dedication-view.mjs';
import { dedPress, dedStagesNow, playThrallBeats } from '/scripts/features/pf2e-rail/kits/dedication-act.mjs';
import { thrallBeats, THRALL_BEAT } from '/scripts/features/pf2e-rail/kits/thralls.mjs';
import { chooseExploit } from '/scripts/features/pf2e-rail/kits/ev-choice.mjs';
import { exploited } from '/scripts/features/pf2e-rail/kits/exploit.mjs';
import { traumaRowOf } from '/scripts/features/pf2e-rail/read.mjs';
import { treatHTML, treatModel, treatPatient } from '/scripts/features/pf2e-rail/treat-view.mjs';
import { pf2eTreatRows } from '/scripts/core/pf2e-medicine.mjs';
import { tcStrip } from '/scripts/features/pf2e-rail/treat-condition.mjs';
import { exploitAnswer, kitPress, playDeedHero, playKitSound, playLoose, stunSave } from '/scripts/features/pf2e-rail/kits/act.mjs';
import { aimed, deedSpends, kitOf, formsOf } from '/scripts/features/pf2e-rail/kits/read.mjs';
import { PanacheFlame } from '/scripts/features/pf2e-rail/kits/flame.mjs';
import { spendCause } from '/scripts/features/pf2e-rail/kits/panache.mjs';
import { KITPANEL } from '/scripts/features/pf2e-rail/kits/view.mjs';
import { MonkHero } from '/scripts/features/pf2e-rail/kits/monk-hero.mjs';
const report = (e) => { document.getElementById('err').textContent += (e?.stack ?? e) + '\\n'; };
window.addEventListener('error', (e) => report(e.error ?? e.message));
window.addEventListener('unhandledrejection', (e) => report(e.reason));
const q = new URLSearchParams(location.search);
const HAVE = new Set(${JSON.stringify(have)});
const art = (p) => (HAVE.has(p) ? '/.preview/pf2e-rail-art/' + p : null);
/* the face locator's entries for the slayer's targets, marked by hand on the art (head box, eye line) */
const QUARRY_FACES = { "Fumbus.webp": { k: "s", w: 512, h: 512, b: [0.42, 0.29, 0.38, 0.35], e: [0.654, 0.445], ep: 1 }, "Harsk.webp": { k: "s", w: 512, h: 512, b: [0.46, 0.09, 0.24, 0.3], e: [0.57, 0.2], ep: 1 } };
try {
  const lang = ${LANG};
  const t = (k, d) => { let s = lang[k] ?? k; if (d) for (const [a, b] of Object.entries(d)) s = s.replaceAll('{' + a + '}', b); return s; };

  const screen = document.getElementById('screen');
  const W = +q.get('w') || innerWidth, H = +q.get('h') || innerHeight;
  Object.assign(screen.style, { width: W + 'px', height: H + 'px' });
  if (q.get('sidebar') === '0') screen.classList.add('no-sidebar');
  if (q.get('bright') === '1') screen.classList.add('is-bright');
  if (q.get('still') === '1') { const s = document.createElement('style'); s.textContent = '.gph *, .gph *::before, .gph *::after, .gph { animation: none !important; transition: none !important; }'; document.head.appendChild(s); }
  const host = document.getElementById('interface');
  const gutter = () => (q.get('sidebar') === '0' ? 34 : 300) + 12;

  const stateName = q.get('state') || 'martial';
  let model = STATES[stateName](art);
  if (q.get('portrait') === '1') model.plinth.frame = { x: 0, y: 32, scale: 1.32 };
  if (q.get('folded') === '1') model.folded = true;
  /* Trauma: a case of the fixtures' table through the shipped
     reader, as the host's reading reaches it. */
  const twModel = (m, key) => {
    const c = TRAUMA_CASES[key];
    if (!c || m.role !== 'player') return m;
    const r = c.reading, n = structuredClone(m);
    n.plinth.hp = [c.hp, r.base, r.ceiling];
    n.vitals.hp = { value: c.hp, max: r.base, temp: 0, cap: r.ceiling };
    n.vitals.tw = traumaRowOf({ type: 'character' }, { trauma: r });
    if (q.get('twsp') === '1') n.vitals.sp = { value: 14, max: 22 };
    return n;
  };
  if (q.get('tw')) model = twModel(model, q.get('tw'));
  /* a class kit over the vitals, and a kit glyph on every seat */
  /* the chamber is PLAYED: a stand-in PF2e sniper, read by the shipped
     kits/read.mjs and pressed through the shipped kits/act.mjs, so a reload
     here runs the host's own code. Every sound is logged with its time in
     window.__kitBeats (a recording has no audio; the times mux the WAVs). */
  window.__kitBeats = [];
  let refreshT = 0;
  const sniper = q.get('kit') === 'chamber' && model.role === 'player'
    ? KIT_SNIPER(art, { lag: +(q.get('lag') ?? 90), fail: q.get('fail') === '1', failAim: q.get('failaim') === '1', aimed: q.get('aimed') === '1', armed: q.get('deed') === '1', loaded: q.get('loaded') ?? 'fire', kinds: +(q.get('kinds') ?? 6), changed: () => { clearTimeout(refreshT); refreshT = setTimeout(() => refreshKit(), 16); } }) : null;
  const slayer = q.get('kit') === 'quarry' && model.role === 'player'
    ? KIT_SLAYER(art, { lag: +(q.get('lag') ?? 90), fail: q.get('fail') === '1', marked: q.get('marked') === '1', changed: () => { clearTimeout(refreshT); refreshT = setTimeout(() => refreshKit(), 16); } }) : null;
  if (slayer) slayer.target(+(q.get('targets') ?? 1));
  if (slayer && q.get('broken') === '1') slayer.creatures.goblin.document.texture.src = '/missing.webp';
  /* Panache is PLAYED: a stand-in swashbuckler read by the shipped reader;
     its beats play on the shipped gauge (kits/flame.mjs) */
  const PLAYS = { full: [null, (w) => w.bravado(true)], brief: [null, (w) => w.bravado(false)], stoke: ['brief', (w) => w.bravado(true)], release: ['full', (w) => w.finish(true)], lost: ['full', (w) => w.finish(false)], gutter: ['brief', (w) => w.expire()] };
  const play = PLAYS[q.get('play')] ?? null;
  const swash = q.get('kit') === 'panache' && model.role === 'player'
    ? KIT_SWASH(art, { lit: play ? play[0] : q.get('lit'), changed: () => { clearTimeout(refreshT); refreshT = setTimeout(() => refreshKit(), 16); } }) : null;
  const panache = new PanacheFlame();
  if (q.get('noflame') === '1') panache.failed = true;
  /* headless Chrome runs slowly enough that the frame budget sheds the flame
     and the hero; &noshed=1 holds every rung for stills */
  if (q.get('noshed') === '1') panache.ladder = { allows: () => true };
  const monk = q.get('kit') === 'monk' && model.role === 'player'
    ? KIT_MONK(art, { lag: +(q.get('lag') ?? 90), hits: +(q.get('hits') ?? 2), letGo: q.get('letgo') != null ? +q.get('letgo') : null, changed: () => { clearTimeout(refreshT); refreshT = setTimeout(() => refreshKit(), 16); } }) : null;
  if (monk && q.get('stun') === '0') monk.toggle.checked = false;
  const reaper = q.get('kit') === 'ikons' && model.role === 'player'
    ? KIT_REAPER(art, { lag: +(q.get('lag') ?? 90), fail: q.get('fail') === '1', spark: q.get('spark') ?? 'barrows-edge', form: q.get('form') ?? 'scythe', changed: () => { clearTimeout(refreshT); refreshT = setTimeout(() => refreshKit(), 16); } }) : null;
  /* the thaumaturge is PLAYED: a stand-in Spectre with a stand-in
     pf2e-thaum-vuln api (fixtures KIT_THAUM) */
  const thaum = q.get('kit') === 'thaum' && model.role === 'player'
    ? KIT_THAUM(art, { lag: +(q.get('lag') ?? 90), result: q.get('result') ?? 'success', held: q.get('held') ?? 'mirror', up: q.get('up'), level: +(q.get('level') ?? 8), reflected: q.get('reflected') === '1', intense: q.get('intense'), spent: q.get('spent') === '1', changed: () => { clearTimeout(refreshT); refreshT = setTimeout(() => refreshKit(), 16); } }) : null;
  if (thaum) {
    thaum.target(+(q.get('targets') ?? 1));
    globalThis.CONFIG = { PF2E: { damageTypes: { slashing: '', piercing: '', bludgeoning: '' } } };
  }
  const played = sniper ?? slayer ?? swash ?? monk ?? reaper ?? thaum;
  /* the strike row the reaper's weapon stands on, as the host reads it */
  const formRow = (strikes) => { if (!reaper) return strikes; const f = formsOf(reaper.weapon); return { ...strikes, list: strikes.list.map((s, i) => (i ? s : { ...s, id: '0', name: reaper.weapon.name, short: reaper.weapon.name, img: reaper.weapon.img, form: { key: f.key, n: f.list.length } })) }; };
  /* the one creature targeted (&targets=0: none), as game.user.targets holds it */
  globalThis.ui = { notifications: { info: (m) => toast(m) } };
  globalThis.game = { user: { id: 'pl', get targets() { return new Set(thaum ? thaum.targets : slayer ? slayer.targets ?? [] : sniper && q.get('targets') !== '0' ? [sniper.mark] : []); } },
    users: { activeGM: q.get('gm') === '0' ? null : { id: 'gm', active: true, isGM: true }, filter: () => [], get: () => null },
    get messages() { return thaum ? thaum.messages : []; }, ...(thaum && q.get('module') !== '0' ? { pf2eThaumVuln: thaum.api } : {}), combat: q.get('combat') === '1' ? { started: true } : null, dice3d: monk ? { waitFor3DAnimationByMessageID: () => new Promise((r) => setTimeout(r, +(q.get('dice') ?? 900))) } : undefined, settings: { get: () => +(q.get('vol') ?? 0.6) }, i18n: { localize: (k) => t(k), format: (k, d) => t(k, d) }, pf2e: { rollItemMacro: async (uuid) => { reaper?.use(uuid); toast('game.pf2e.rollItemMacro(' + uuid + ')'); } } };
  globalThis.fromUuid = async (u) => (sniper ? sniper.aimSource() : { toObject: () => ({ type: 'effect', flags: { src: u } }) });
  globalThis.foundry = { applications: { instances: { get: (id) => (id === 'ev-dialog' && thaum?.dialog ? {} : undefined) } }, audio: { AudioHelper: { play: ({ src, volume }) => {
    const file = src.split('/').slice(2).join('/');
    window.__kitBeats.push({ id: file.split('/').pop().replace('.wav', ''), t: Math.round(performance.now()), volume });
    if (q.get('mute') !== '1') { const a = new Audio('/' + file); a.volume = Math.min(1, volume); a.play().catch(() => {}); }
  } } } };
  /* Aim's mark as the host resolves it (host.markOf), and the Aim whose
     held breath a shot let go (host.aimLoose) */
  const aimLoose = new Map();
  function markOf(uuid) {
    if (thaum) { const c = Object.values(thaum.creatures).find((x) => x.document.uuid === uuid); return c ? { name: q.get('hidden') === '1' ? t('GLRAIL.skill.target') : c.name, img: c.document.texture.src } : null; }
    return sniper && uuid === sniper.mark.document.uuid ? { name: sniper.mark.name, img: sniper.mark.document.texture.src } : null;
  }
  if (q.get('kit') && model.role === 'player') {
    const kit = sniper ? aimed(kitOf(sniper.actor), { markOf: markOf, loose: q.get('loosed') === '1' ? kitOf(sniper.actor).aim?.effect : null }) : slayer ? kitOf(slayer.actor) : swash ? kitOf(swash.actor) : monk ? kitOf(monk.actor) : reaper ? kitOf(reaper.actor) : thaum ? kitOf(thaum.actor, { evModule: q.get('module') !== '0' }) : KIT_MODELS(art)[q.get('kit')];
    if (sniper && q.get('loosed') === '1' && kit.aim?.effect) aimLoose.set('pc', kit.aim.effect);
    model = { ...model, kit, stack: (model.stack ?? []).map((s) => ({ ...s, kit: KIT_SEATS[s.id] })) };
    if (reaper) model.strikes = formRow(model.strikes);
    else if (kit?.form) model.strikes = { ...model.strikes, list: model.strikes.list.map((s, i) => (i ? s : { ...s, name: kit.form.name, form: { key: 'scythe', n: kit.form.n } })) };
  }
  if (q.get('pin') === '1' && model.plinth?.pin) model.plinth.pin = { on: true };
  /* the Medic: Battle Medicine's bar over the deck (&medic=ready|immune|bypass|none|ff; &drawer=medic its patients) */
  if (q.get('medic') && model.role === 'player') model = { ...model, medic: MEDIC_MODEL(art, q.get('medic')) };
  /* &patient=<name>: the patient's name on the bar, for a long one (names are never cut) */
  if (q.get('patient') && model.medic?.target) model.medic = { ...model.medic, target: { ...model.medic.target, name: q.get('patient') } };
  if (q.get('readonly') === '1') { model.readonly = true; if (model.turnbar?.mode === 'encounter') model.turnbar = { ...model.turnbar, observer: model.plinth.name }; }
  if (q.get('tab') && model.deck) model.deck = { ...model.deck, tab: q.get('tab') };
  if (q.get('map') && model.turnbar) model.turnbar = { ...model.turnbar, map: +q.get('map') };
  if (q.get('next') === '1' && model.turnbar?.mode === 'encounter') model.turnbar = { ...model.turnbar, mine: false, current: model.turnbar.current ?? 'Kyra', map: 0, next: true };
  let open = { drawer: q.get('drawer'), peek: q.get('peek'), fly: q.get('fly'), panel: q.get('panel') };
  /* the finder's own state: open, what is typed, the group, the selection */
  let fs = { open: q.get('finder') === '1', query: q.get('q') ?? '', sel: +(q.get('sel') ?? 0), settled: false };
  let prev = null;
  /* the thralls' dedication tab (kits/dedication.mjs), PLAYED on a stand-in
     necromancer exemplar (fixtures KIT_NECRO) through the shipped
     kits/dedication-act.mjs: press the tab for the drawer; Raise and Create
     Thrall ask for squares on the map (a stand-in canvas, 50px squares,
     the caster's 30 feet outlined), the "GM" makes each thrall after &lag;
     Shift-click for a Small one; Muscle Barrier asks for the thrall, then
     the creature within 15 feet of it (Hangedman, or yourself); Command's
     verbs log what they would post or roll; T lets a round pass.
     &thralls=0|1|2 standing, &focus=0..2, &tstage=place|bthrall|btarget|raise|barrier
     with &tseek=0..1 freezes that beat for a still, &dtype= the damage type. */
  const necro = q.get('ded') === 'thralls' && model.role === 'player'
    ? KIT_NECRO(art, { lag: +(q.get('lag') ?? 260), n: +(q.get('thralls') ?? 1), focus: +(q.get('focus') ?? 2), changed: () => { clearTimeout(refreshT); refreshT = setTimeout(() => refreshDed(), 16); } }) : null;
  const DH = {
    subj: { actor: necro?.actor ?? null }, dedStages: {}, dedPanel: 'thralls', combatNow: null, thrallTurn: new Map(),
    get model() { return model; }, get root() { return host.firstElementChild; }, get open() { return open; },
    deny: (el) => deny(el), spendCtx: () => null, spend: (cost, attack) => spend(cost, attack), render: () => render(), nameOf: (tk) => tk?.name ?? '',
    openDed(id) { const same = open.drawer === 'ded'; fs.open = false; open.peek = null; open.drawer = same ? null : 'ded'; this.dedPanel = id; render(); },
  };
  const dedModel = () => dedicationsOf(necro.actor, { thralls: { tokens: necro.world.tokens, now: necro.world.now, inCombat: false } });
  if (necro) {
    model = { ...model, deds: dedModel() };
    const board = document.querySelector('.map'); board.id = 'board';
    const sr = () => screen.getBoundingClientRect();
    /* the board's tokens: Reaper, an ally within reach of the first thrall, the thralls */
    const ally = { id: 'hangedman-token', name: 'Hangedman', x: 850, y: 300 };
    const placeable = (d) => ({ id: d.id, name: d.name, document: { x: d.x, y: d.y, width: 1, height: 1, uuid: 'Scene.scene.Token.' + d.id }, center: { x: d.x + 25, y: d.y + 25 }, isOwner: true, control: () => toast('control ' + d.name), visible: true });
    globalThis.canvas = { ready: true, scene: { id: 'scene', grid: { distance: 5 } },
      tokens: { get placeables() { return [necro.token, ally, ...necro.world.tokens].map(placeable); }, get: (id) => [necro.token, ally, ...necro.world.tokens].map(placeable).find((x) => x.id === id) ?? null },
      grid: { size: 50, getOffset: (p) => ({ i: Math.floor(p.y / 50), j: Math.floor(p.x / 50) }), getCenterPoint: (o) => ({ x: o.j * 50 + 25, y: o.i * 50 + 25 }) },
      canvasCoordinatesFromClient: ({ x, y }) => ({ x: x - sr().left, y: y - sr().top }) };
    Object.assign(globalThis.game, { users: { activeGM: { id: 'gm', isGM: true, active: true, isSelf: false } }, time: { worldTime: necro.world.now },
      socket: { emit: (_c, msg) => { toast('GM: ' + msg.op + (msg.op === 'raise' ? ' at ' + msg.x + ',' + msg.y : ' ' + msg.token)); if (msg.op === 'raise') necro.raise(msg); if (msg.op === 'spend') necro.spend(msg); } } });
    globalThis.ui.notifications.warn = (m) => toast(m);
    globalThis.ui.notifications.info = (m) => toast(m);
    /* PF2e's DamageRoll and the speaker, logged: the preview posts nothing */
    globalThis.CONFIG = { ...(globalThis.CONFIG ?? {}), Dice: { rolls: [class DamageRoll { constructor(f) { this.formula = f; } async toMessage(o) { necro.world.log.push('damage ' + this.formula); toast('DamageRoll ' + this.formula + ' · ' + o.flavor); } }] } };
    globalThis.ChatMessage = { getSpeaker: ({ actor }) => ({ alias: actor?.name }) };
    necro.world.allyDrawn = ally;
    if (q.get('dtype')) DH.dedStages = { thralls: { dtype: q.get('dtype') } };
    if (q.get('target') === '1') globalThis.game.user = { ...globalThis.game.user, targets: new Set([{ name: 'Hangedman', actor: { uuid: 'Actor.hm', name: 'Hangedman' } }]) };
    if (q.get('tstage')) {
      const st = q.get('tstage'), last = necro.world.tokens.at(-1)?.id;
      DH.dedStages = { thralls: { ...(DH.dedStages.thralls ?? {}), stage: st, at: Date.now() - +(q.get('tseek') ?? 0.5) * (THRALL_BEAT[st]?.ms ?? 0), left: 2, casterName: 'Reaper',
        ...(st === 'raise' ? { ids: last ? [last] : [] } : {}), ...(st === 'barrier' ? { gone: [{ id: 'gone', how: 'spend', frac: 0.7 }], who: 'Hangedman', temp: 40 } : {}) } };
      if (q.get('tseek') != null) { const s = document.createElement('style'); s.textContent = '.gph-ded, .gph-ded * { animation-play-state: paused !important; }'; document.head.appendChild(s); }
    }
  }
  /* the stand-in canvas: the caster, the 30 feet a thrall may rise in, the thralls */
  function drawBoard() {
    if (!necro) return;
    let layer = document.getElementById('ded-board');
    if (!layer) { layer = document.createElement('div'); layer.id = 'ded-board'; layer.style.cssText = 'position:absolute;inset:0;pointer-events:none'; document.getElementById('board').append(layer); }
    const sq = (x, y, w, css) => '<i style="position:absolute;left:' + x + 'px;top:' + y + 'px;width:' + w + 'px;height:' + w + 'px;' + css + '"></i>';
    const tk = necro.token;
    layer.innerHTML = sq(tk.x - 300, tk.y - 300, 650, 'box-shadow:inset 0 0 0 1px oklch(0.66 0.17 302 / 0.45)')
      + sq(tk.x + 3, tk.y + 3, 44, 'border-radius:50%;background:oklch(0.5 0.05 260);box-shadow:0 0 0 2px oklch(0.85 0.02 260)')
      + sq(necro.world.allyDrawn.x + 3, necro.world.allyDrawn.y + 3, 44, 'border-radius:50%;background:oklch(0.5 0.08 150);box-shadow:0 0 0 2px oklch(0.85 0.02 150)')
      + necro.world.tokens.map((x) => sq(x.x + (x.flag.size === 'sm' ? 11 : 6), x.y + (x.flag.size === 'sm' ? 11 : 6), x.flag.size === 'sm' ? 28 : 38, 'background:oklch(0.3 0.06 302);box-shadow:0 0 0 2px oklch(0.66 0.17 302);clip-path:polygon(0 0,100% 0,100% 80%,80% 100%,0 100%)')).join('');
  }
  function refreshDed() {
    const th = (m) => m?.deds?.find((d) => d.id === 'thralls') ?? null;
    globalThis.game.time.worldTime = necro.world.now;
    const was = th(model), deds = dedModel();
    model = { ...model, deds };
    const beats = thrallBeats(was, th(model), { spent: DH.thrallSpent ?? new Set() });
    render(); drawBoard();
    if (beats.length) playThrallBeats(DH, beats);
  }

  const toast = (msg) => { const el = document.getElementById('toast'); el.textContent = msg; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 1600); };

  /* The finder and the Skills tab, built from the fixture's inputs by the
     shipped pure module, exactly as the Foundry host will. */
  let commandsOpen = q.get('open') === '1', keepOpen = q.get('keep') === '1';
  const mapNow = () => model.turnbar?.map ?? 0;
  function finder(query = fs.query) {
    if (!model.sk) return null;
    return { ...K.finderModel({ ...model.sk, query, sel: fs.sel, mode: model.mode, map: mapNow(), t }) };
  }
  /* the party's checks: the GM's pick and mode, and whether a call is out;
     on a player's rail, the call that came in (&call=1|dc &callmode=gm|blind) */
  const pc = { called: q.get('called') === '1', who: (q.get('who') ?? '').split(',').filter(Boolean), mode: q.get('mode') ?? 'public', fresh: q.get('still') !== '1',
    call: q.get('call'), callMode: q.get('callmode') ?? 'public', callFresh: q.get('still') !== '1' };
  function compose() {
    const o = { ...model, commandsOpen, keepOpen, util: { ...(model.util ?? {}), open: open.drawer }, ...(model.medic ? { medic: { ...model.medic, open: open.drawer === 'medic' } } : {}) };
    if (KH.marking && o.kit?.id === 'quarry') o.kit = { ...o.kit, marking: KH.marking };
    /* the quarry's eyes, as the host aims them from the face locator: hand-marked
       stand-in entries for the two targets' art (&face=0 the stylesheet's crop) */
    if (o.kit?.id === 'thaum') o.kit = exploited(o.kit, { markOf, exploiting: KH.exploiting });
    if (o.kit?.id === 'thaum' && q.get('face') !== '0') o.kit = withEyes(o.kit, (src) => QUARRY_FACES[String(src).split('/').pop()] ?? null, { dpr: devicePixelRatio || 1 });
    if (o.kit?.id === 'quarry' && q.get('face') !== '0') o.kit = withEyes(o.kit, (src) => QUARRY_FACES[String(src).split('/').pop()] ?? null, { dpr: devicePixelRatio || 1 });
    if (o.kit?.id === 'monk') o.kit = { ...o.kit, flurryAt: KH.kitFlurry ?? null, stunAt: KH.kitStun ?? null };
    if (o.deck && model.sk) {
      const all = finder('');
      o.deck = { ...o.deck, skills: { ...o.deck.skills, target: all.target, checks: K.checksOf(all), suggested: K.suggested(all, { mode: model.mode }) } };
    }
    if (KH.aimHold && o.kit) o.kit = aimed(o.kit, { hold: KH.aimHold });
    if (necro && o.deds?.length) { o.dedStages = dedStagesNow(DH); o.deds = dedicationsAt(o.deds, { map: model.turnbar?.mine ? model.turnbar.map ?? 0 : 0, stages: o.dedStages }); }
    if (fs.open && model.sk) o.overlay = V.FINDER(finder(), t);
    else if (KH.stancesOpen) {
      const p = KH.kitPanel, d = KITPANEL({ ...model.kit, flurryAt: KH.kitFlurry, stunAt: KH.kitStun }, 'stances', t, { stances: { sel: p.sel, stage: p.stage ?? null } });
      if (d) o.overlay = V.DRAWER(d);
    }
    else if (KH.formsOpen) { const p = KH.kitPanel, d = KITPANEL(model.kit, 'forms', t, { forms: formsOf(reaper.weapon), shift: { sel: p.sel, stage: p.stage ?? null } }); if (d) o.overlay = V.DRAWER({ ...d, close: t('GLRAIL.close') }); }
    else if (KH.sparkOpen) { const d = KITPANEL(model.kit, 'spark', t, { spark: { sel: KH.kitPanel.sel, loose: KH.sparkLoose.has('pc') } }); if (d) o.overlay = V.DRAWER({ ...d, close: t('GLRAIL.close') }); }
    else if (KH.breechOpen) {
      const p = KH.kitPanel, d = KITPANEL(model.kit, 'ammo', t, { breech: { sel: p.sel, stage: p.stage ?? null, fresh: !!p.fresh, fed: p.stage === 'feed' && p.fedAt ? Date.now() - p.fedAt : null } });
      p.fresh = false;
      if (d) o.overlay = V.DRAWER(d);
    }
    else if (open.drawer === 'ded' && necro) { const st = dedStagesNow(DH); const d = DEDPANEL(dedicationsAt(model.deds, { map: model.turnbar?.mine ? model.turnbar.map ?? 0 : 0, stages: st }).find((x) => x.id === DH.dedPanel), t, st[DH.dedPanel] ?? {}); if (d) o.overlay = V.DRAWER(d); }
    else if (open.drawer && DRAWER_BODIES[open.drawer]) { const d = DRAWER_BODIES[open.drawer](V, t, art, model, { panel: open.panel, called: pc.called, who: pc.who, mode: pc.mode, fresh: pc.fresh }); if (d) o.overlay = V.DRAWER(d); }
    if (pc.call && model.role !== 'gm') { o.call = { id: 'c1', check: 'skill:athletics', name: 'Athletics', mod: 15, mode: pc.callMode, life: 120000, left: 85000, fresh: pc.callFresh, ...(pc.call === 'dc' ? { dc: 20 } : {}) }; pc.callFresh = false; }
    if (pc.called && model.role === 'gm') o.calling = { name: 'Athletics', n: 2, of: 4 };
    pc.fresh = false;
    return o;
  }
  /* the host's side of the kits, as kits/act.mjs asks for it */
  const KH = {
    subj: { actor: played?.actor ?? null }, kitPanel: null, kitBusy: false, lastRound: new Map(), sparkLoose: new Set(q.get('loose') === '1' ? ['pc'] : []), sparkMove: null,
    aimHold: null, aimLoose, markOf, nameOf: (tk) => tk.name, render: () => render(), heroUntil: 0, deedAt: 0,
    get formsOpen() { return reaper && open.drawer === 'kit' && this.kitPanel?.panel === 'forms' ? this.kitPanel : null; },
    get sparkOpen() { return reaper && open.drawer === 'kit' && this.kitPanel?.panel === 'spark' ? this.kitPanel : null; },
    get model() { return model; }, get root() { return host.firstElementChild; },
    get breechOpen() { return sniper && open.drawer === 'kit' && this.kitPanel?.panel === 'ammo' ? this.kitPanel : null; },
    get stancesOpen() { return monk && open.drawer === 'kit' && this.kitPanel?.panel === 'stances' ? this.kitPanel : null; },
    get stancesBusy() { return !!this.stancesOpen?.stage; },
    kitFlurry: q.get('flurry') || null,
    degreeShown: (m) => q.get('shown') !== '0' && !m?.hidden,
    dcShown: () => q.get('dcs') !== '0',
    /* Stunning Blows waiting on its save: the stand-in rolls it as the
       creature after &savein ms (&save=fail|crit|pass|hidden|none) */
    kitStun: null, _sw: null,
    kitStunWait(on) { this.kitStun = on ? 'wait' : null; D.stunChip(host.firstElementChild, this.kitStun); },
    get stunWatch() { return this._sw; },
    set stunWatch(w) { this._sw = w; if (w && monk && q.get('save') !== 'none') setTimeout(() => stunSave(KH, monk.save(q.get('save') ?? 'fail')), +(q.get('savein') ?? 1400)); },
    monkHero(beat, words) { this.monkHeroes ??= new MonkHero(); return this.monkHeroes.play(host.firstElementChild, beat, words); },
    deny: (el) => deny(el), spendCtx: () => null, spend: (cost) => spend(cost), beat: (name) => D.kitBeat(host.firstElementChild, name),
    openKit(panel, strike = null, { sel = null, stage = null } = {}) {
      const same = open.drawer === 'kit' && open.panel === panel;
      fs.open = false; open.peek = null;
      this.kitPanel = same ? null : { panel, strike, fresh: true, stage, sel: sel ?? (panel === 'ammo' ? this.lastRound.get('pc') ?? null : null) };
      open.drawer = same ? null : 'kit'; open.panel = panel;
      if (!same && panel === 'ammo' && sniper) playKitSound('breech');
      render();
    },
    marking: null,
    get markBusy() { return !!this.marking; },
    /* the thaumaturge's stand in the EV slot, and the GM's half of the
       reflection (installMirror), stood in for */
    exploiting: null,
    chooseExploit(reading, loc) {
      const result = chooseExploit(reading, loc), pick = q.get('choice');
      const dialog = document.querySelector('dialog.gph-ev');
      if (pick) setTimeout(() => dialog?.querySelector(pick === 'anti' ? '[data-personal]' : '[data-weak]')?.click(), +(q.get('choosein') ?? 700));
      return result;
    },
    presentExploit({ stage = null, card = null, why = null } = {}) { if (!model.kit) return null; this.exploiting = { at: Date.now(), stage, card, ...(why ? { why } : {}) }; render(); return this.exploiting; },
    endExploit(p) { if (p && this.exploiting === p) { this.exploiting = null; this.held = false; render(); } },
    pickSquare: () => new Promise((r) => { toast('Mirror’s Reflection: click a space within 15 feet you can see (stood in: picked)'); setTimeout(() => r({ x: 600, y: 500 }), +(q.get('pick') ?? 500)); }),
    askMirror(p) { toast('GM client ← ' + JSON.stringify(p)); if (p.op === 'reflect') thaum?.reflect(p.x, p.y); if (p.op === 'end') thaum?.endReflection({ swap: !!p.swap }); return true; },
    rollShatter: async (actor, k) => toast('PF2e damage roll: ' + k.reflection.shatter.dmg + '[slashing], area-damage'),
    presentMark({ stage = null, card = null } = {}) { if (!model.kit) return null; this.marking = { at: Date.now(), stage, card }; render(); return this.marking; },
    endMark(p) { if (p && this.marking === p) { this.marking = null; this.held = false; render(); } },
    nameOf: (tk) => (q.get('hidden') === '1' ? '' : tk.name),
    closeKit() { if (open.drawer === 'kit') { open.drawer = null; this.kitPanel = null; this.held = false; render(); } },
    get breechBusy() { const st = this.breechOpen?.stage, f = this.formsOpen?.stage; return st === 'feed' || st === 'seat' || f === 'present' || f === 'shift' || !!this.sparkMove; },
    held: false,
    flushHeld() { if (this.held) { this.held = false; render(); } },
  };
  if (sniper && open.drawer === 'kit' && (open.panel ?? 'ammo') === 'ammo') KH.kitPanel = { panel: 'ammo', strike: null, fresh: q.get('still') !== '1', sel: q.get('sel'), stage: q.get('stage') };
  if (thaum && q.get('stage')) { const g = thaum.creatures.ghoul; KH.exploiting = { at: 0, stage: q.get('stage'), ...(q.get('why') ? { why: q.get('why') } : {}), card: q.get('stage') === 'deny' ? null : { name: g.name, img: g.document.texture.src } }; }
  if (slayer && q.get('stage')) { const g = slayer.creatures.goblin; KH.marking = { at: 0, stage: q.get('stage'), card: q.get('stage') === 'deny' ? null : { name: q.get('hidden') === '1' ? t('GLRAIL.skill.target') : g.name, img: q.get('broken') === '1' ? '/missing.webp' : g.document.texture.src } }; }
  if (monk && open.drawer === 'kit' && open.panel === 'stances') KH.kitPanel = { panel: 'stances', strike: null, sel: q.get('sel'), stage: q.get('stage') };
  if (reaper && open.drawer === 'kit' && ['forms', 'spark'].includes(open.panel)) KH.kitPanel = { panel: open.panel, strike: open.panel === 'forms' ? '0' : null, fresh: q.get('still') !== '1', sel: q.get('sel'), stage: open.panel === 'forms' ? q.get('stage') : null };
  function refreshKit() { update({ ...model, kit: sniper ? aimed(kitOf(sniper.actor), { markOf, loose: aimLoose.get('pc') ?? null }) : thaum ? kitOf(thaum.actor, { evModule: q.get('module') !== '0' }) : kitOf(played.actor), strikes: formRow(model.strikes) }); drawEvDialog(); }
  /* the module's own choice window (its ApplicationV2 "ev-dialog"), stood in
     for: the two modes, or closed with none. &choice=mortal|anti picks one
     after &choosein ms (for recordings) */
  function drawEvDialog() {
    document.querySelector('.tv-evdialog')?.remove();
    if (!thaum?.dialog) return;
    const el = document.createElement('div');
    el.className = 'tv-evdialog';
    el.innerHTML = '<header>Exploit Vulnerability <i>(pf2e-thaum-vuln, stood in)</i><button data-x>×</button></header><p>' + thaum.dialog.target.name + ': greatest weakness fire 10</p><div><button data-m="mortal-weakness">Mortal Weakness</button><button data-m="personal-antithesis">Personal Antithesis</button></div>';
    el.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.m) thaum.choose(b.dataset.m); else { thaum.closeDialog(); } el.remove(); });
    document.body.append(el);
    const pick = q.get('choice');
    if (pick) setTimeout(() => { if (thaum.dialog) { thaum.choose(pick === 'anti' ? 'personal-antithesis' : 'mortal-weakness'); el.remove(); } }, +(q.get('choosein') ?? 700));
  }
  /* a shot on the rifle: PF2e spends the round; a deed armed is spent by the
     hit's damage (the shipped decider), once the dice have landed */
  function shoot() {
    if (!sniper?.fire()) return;
    const ctx = { type: 'damage-roll', domains: ['strike-damage'], options: sniper.deed.checked ? ['one-shot-one-kill'] : [] };
    /* as the watcher: once the dice land the owner's rail plays the hero, and the writer turns PF2e's toggle off */
    if (deedSpends(ctx) && q.get('miss') !== '1') setTimeout(() => { playDeedHero(KH, model.kit, deedMessage()); sniper.actor.toggleRollOption('strike-damage', 'one-shot-one-kill', 'deed', false); }, +(q.get('dice') ?? 900));
  }
  const light = new RailLight();
  const burst = KH.burst = new KitBurst();
  const scent = KH.scent = new QuarryScent();
  if (q.get('noscent') === '1') scent.failed = true;
  const scope = KH.scope = new KitScope();
  /* the hit's damage message, as PF2e posts it: its total and the token it landed on (&dmg=) */
  const deedMessage = () => ({ rolls: [{ total: +(q.get('dmg') ?? 27), formula: '{(3d8 + 1d6[precision] + 4)[piercing]}' }], flags: { pf2e: { context: { type: 'damage-roll', target: { token: sniper.mark.document.uuid } } } } });
  let drawn = null;
  /* the Treat Wounds window (treat-view.mjs) over the rail: &treat=treat|battle|natural,
     &tr=<rank> the card picked, &tmod=<n> the DC modifier, &ff=1 Flatfinder's table (&risky=1, &mortal=1).
     Drawn from a stand-in healer through the shipped model. */
  const TREAT_STATE = { skill: q.get('tskill'), rank: q.get('tr') ? +q.get('tr') : null, modifier: +(q.get('tmod') ?? 0),
    feats: q.get('risky') || q.get('mortal') ? { 'risky-surgery': q.get('risky') === '1', 'mortal-healing': q.get('mortal') === '1' } : null };
  function drawTreat() {
    const kind = q.get('treat');
    document.querySelector('.gph-trw')?.remove();
    if (!kind) return;
    const feat = (slug) => ({ id: slug, type: 'feat', slug, system: { slug } });
    const skills = { medicine: { rank: 3, mod: 17, label: 'Medicine' }, ...(kind === 'natural' ? { nature: { rank: 2, mod: 14, label: 'Nature' } } : {}) };
    const healer = { id: 'vital', name: 'Kyra', img: art('iconics/Kyra.webp'), type: 'character', level: 7, skills, items: ['battle-medicine', 'medic-dedication', 'risky-surgery', 'mortal-healing', ...(kind === 'natural' ? ['natural-medicine'] : [])].map(feat), getRollOptions: () => [] };
    const pc = (id, name, img, effects = []) => ({ id, name, img: art(img), type: 'character', items: effects, itemTypes: { effect: effects } });
    const ezren = { ...pc('ezren', 'Ezren', 'iconics/Ezren.webp'), synthetics: { modifiers: { 'healing-received': [() => ({ label: 'Robust Health', type: 'circumstance', modifier: 3 })] } } };
    const pats = kind === 'battle' ? [ezren] : [ezren, pc('merisiel', 'Merisiel', 'iconics/Merisiel.webp', [{ id: 'tw', type: 'effect', slug: 'effect-treat-wounds-immunity', system: {} }])];
    const rowsAt = (rank) => pf2eTreatRows({ rank, medic: true, level: 7 });
    const m = treatModel({ actor: healer, kind: kind === 'battle' ? 'battle' : 'treat', rowsAt, patients: pats.map((p) => treatPatient(p, healer, { kind: kind === 'battle' ? 'battle' : 'treat' })), state: TREAT_STATE, flatfinder: q.get('ff') === '1' });
    const el = document.createElement('div');
    el.className = 'gph-trw is-in';
    el.innerHTML = treatHTML(m, t);
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-twd-rank], [data-twd-skill], [data-twd-mod], [data-twd-feat]');
      if (!b) return;
      if (b.dataset.twdRank) TREAT_STATE.rank = +b.dataset.twdRank;
      if (b.dataset.twdSkill) { TREAT_STATE.skill = b.dataset.twdSkill; TREAT_STATE.rank = null; }
      if (b.dataset.twdMod) TREAT_STATE.modifier += +b.dataset.twdMod;
      if (b.dataset.twdFeat) TREAT_STATE.feats = { ...m.selection.feats, [b.dataset.twdFeat]: !m.selection.feats[b.dataset.twdFeat] };
      drawTreat();
    });
    document.body.append(el);
  }
  /* ?risks=1: a foe who could react, a concealed target, one that resists; ?risks=atk the red light alone */
  const wight = { kind: 'reaction', who: 'Barrow Wight', name: 'Reactive Strike', img: art('iconics/Kyra.webp') ?? '' };
  const sampleRisks = (key) => {
    const [kind, id] = key.split(':');
    const attack = kind === 'strike' || ['trip', 'grapple', 'shove', 'disarm', 'reposition', 'escape'].includes(id) || (kind === 'spell' && /.$/.test(id) && id.length % 2 === 0);
    if (q.get('risks') === 'atk') return { attack, risks: [] };
    const flat = { kind: 'flat', why: 'concealed', dc: 5 };
    const risks = kind === 'strike' ? [...(id === '1' ? [wight] : id === '2' ? [{ kind: 'reach', by: 10 }] : []), flat] : kind === 'spell' ? [wight, flat] : kind === 'item' ? [wight, wight, { kind: 'flat', why: 'grabbed', dc: 5 }] : kind === 'skill' ? (attack ? [flat] : ['pick-a-lock', 'administer-first-aid'].includes(id) ? [wight] : []) : [wight, flat, { kind: 'defense', how: 'resist', what: 'cold 5' }];
    return { attack, risks };
  };
  function render({ arrive = false } = {}) {
    /* Reaper's card still playing is carried over, as the host does */
    const cards = [...(host.firstElementChild?.querySelectorAll(':scope > .gph-rcard') ?? [])];
    for (const c of cards) c.remove();
    if (model.turnbar?.mine || model.turnbar?.mode !== 'encounter' || model.folded) commandsOpen = false;
    const before = host.firstElementChild?.dataset.commands;
    host.innerHTML = V.RAIL(compose(), t);
    const root = host.firstElementChild;
    if (!arrive) D.switchCommands(root, before);
    drawTreat();
    if (cards.length) { const box = document.createElement('div'); box.append(...cards); D.carryKitCard(box, root); }
    light.attach(root);
    panache.attach(root);
    KH.monkHeroes?.attach(root);
    burst.attach(root);
    scent.attach(root);
    scope.attach(root);
    root.style.setProperty('--gph-gutter-r', gutter() + 'px');
    if (arrive) { root.classList.add('is-arriving'); setTimeout(() => root.classList.remove('is-arriving'), 900); }
    if (open.drawer && !fs.open) D.placeDrawer(root);
    drawn = D.drawerAgain(root, open.drawer && !fs.open ? open.drawer + ":" + (KH.kitPanel?.panel ?? open.panel ?? "") : null, drawn);
    if (KH.breechOpen && !fs.open) D.bindBreech(root, { onSel: (id) => { if (KH.kitPanel) KH.kitPanel.sel = id; }, sound: playKitSound });
    if ((KH.formsOpen || KH.sparkOpen) && !fs.open) D.bindKitList(root, { onSel: (id) => { if (KH.kitPanel) KH.kitPanel.sel = id; }, sound: playKitSound });
    if (KH.sparkMove) D.sparkStage(root, KH.sparkMove.stage === 'seat' ? 'present' : KH.sparkMove.stage, { to: KH.sparkMove.to, free: KH.sparkMove.free });
    else if (KH.sparkLoose.has('pc')) D.sparkStage(root, 'loose');
    if (open.peek) showPeek(open.peek);
    if (open.fly) showFly(open.fly);
    if (fs.open) settleFinder(root);
    if (q.get('risks')) paint(root, sampleRisks, t);
    prev = model;
    return root;
  }
  /* The host's one decision: values are driven, anything else redraws;
     then whatever moved plays its moment, decided by the shipped module. */
  let echoed = null;
  function update(next, { fresh = false } = {}) {
    const root = host.firstElementChild, was = model, aimCard = root?.querySelector('.gph-kholdw') ?? null;
    if (prev && S.shapeOf(prev) === S.shapeOf(next)) {
      D.drive(root, S.liveOf(next), { raised: t('GLRAIL.shield.raised'), raise: t('GLRAIL.shield.raise') });
      if (S.tookHit(prev.vitals ?? prev.creature, next.vitals ?? next.creature)) D.flinch(root);
      model = next; prev = next;
    } else if (KH.markBusy || KH.exploiting || KH.breechBusy || KH.stancesBusy || KH.aimHold || Date.now() < KH.heroUntil) { model = next; KH.held = true; }
    else { model = next; render(); }
    const mo = momentsOf(was, next, { fresh });
    /* as the host: a load in flight is seated by PF2e's answer, not the diff */
    if (KH.breechBusy && mo.kit?.length) mo.kit = mo.kit.filter((b) => b !== 'load' && b !== 'unload' && b !== 'morph' && b !== 'spark');
    if (KH.markBusy && mo.kit?.length) mo.kit = mo.kit.filter((b) => b !== 'mark');
    if (KH.exploiting && mo.kit?.length) mo.kit = exploitAnswer(KH, mo.kit, next.kit);
    if (KH.aimHold && mo.kit?.length) mo.kit = mo.kit.filter((b) => b !== 'aim');
    if (Date.now() - KH.deedAt < 3000 && mo.kit?.length) mo.kit = mo.kit.filter((b) => b !== 'cut');
    if (mo.kit?.includes('loose') && next.kit?.aim?.effect) { aimLoose.set('pc', next.kit.aim.effect); next.kit.aim.loosed = true; if (!KH.held) render(); }
    if (KH.stancesBusy && mo.kit?.length) mo.kit = mo.kit.filter((b) => b !== 'stance');
    playMoments(host.firstElementChild, mo, { light, heroAt: echoed?.isConnected ? echoed : null, sound: playKitSound, t,
      ...(swash && next.kit?.id === 'panache' ? { panache, kit: next.kit, t, cause: () => spendCause(swash.messages, 'pc') } : {}) });
    if (mo.kit?.includes('loose')) playLoose(KH);
    if (mo.kit?.includes('unaim')) D.aimEnds(host.firstElementChild, aimCard);
  }

  /* ── the finder ── typing redraws the panel only, and keeps the caret */
  function settleFinder(root) {
    const f = root.querySelector('[data-finder]');
    if (!f) return;
    if (fs.settled) f.setAttribute('data-settled', '');
    else setTimeout(() => { fs.settled = true; f.setAttribute('data-settled', ''); }, 900);
    const input = f.querySelector('[data-find]');
    if (input && q.get('still') !== '1') { input.focus(); const n = input.value.length; input.setSelectionRange(n, n); }
    f.querySelector('[data-k].is-sel')?.scrollIntoView({ block: 'nearest' });
  }
  function redrawFinder({ slide = false, pinned = null } = {}) {
    const root = host.firstElementChild, old = root.querySelector('[data-finder]');
    if (!old) return render();
    const from = slide ? old.querySelector('[data-k].is-sel')?.getBoundingClientRect() : null;
    const scroll = old.querySelector('.gph-results')?.scrollTop ?? 0;
    old.insertAdjacentHTML('afterend', V.FINDER(finder(), t));
    old.remove();
    const f = root.querySelector('[data-finder]');
    f.querySelector('.gph-results').scrollTop = scroll;
    settleFinder(root);
    if (from) D.slideSel(f, from);
    if (pinned) f.querySelectorAll('[data-skill-action="' + pinned + '"]').forEach((b) => b.closest('.gph-fa')?.classList.add('is-pinning'));
  }
  function openFinder(query = '') { fs = { ...fs, open: true, query, sel: 0, settled: false }; open.drawer = null; open.peek = null; render(); }
  function closeFinder() {
    const f = host.querySelector('[data-finder]');
    fs.open = false;
    if (!f) return;
    f.classList.add('is-closing');
    setTimeout(() => render(), 130);
  }
  const shownCards = () => [...host.querySelectorAll('[data-finder] [data-k]')];
  const pressOf = (key) => (key.matches('button') ? key : key.querySelector('button'));
  function togglePin(id) { const m = clone(model), p = new Set(m.sk.pins); p.has(id) ? p.delete(id) : p.add(id); m.sk.pins = [...p]; model = m; fs.settled = true; redrawFinder({ pinned: p.has(id) ? id : null }); toast('ph.pins ← ' + JSON.stringify(m.sk.pins)); }

  /* ── a roll ── the toast names the PF2e call; the echo shows a made-up
     result on the press, as the chat message would hand it back. */
  const WORDS = ['Crit fail', 'Failure', 'Success', 'Critical'];
  function roll(button, mod, dc, call) {
    toast(call);
    const nat = 1 + Math.floor(Math.random() * 20), total = nat + mod;
    const degree = dc == null ? null : G.degreeOf(total, dc, nat);
    setTimeout(() => { D.echo(button, { total, degree, word: degree == null ? '' : WORDS[degree] }); echoed = button; }, 260);
  }
  const parseMod = (s) => parseInt(String(s).replace('−', '-'), 10) || 0;
  /* a costed press drains its diamonds; an attack advances the MAP step */
  function spend(cost, attack) {
    if (model.mode !== 'encounter' || !model.turnbar?.mine) return;
    const m = clone(model), e = m.turnbar.economy;
    if (cost === 'r') e.reaction = false;
    else if (/^[123]$/.test(String(cost))) e.spent = Math.min(e.max, e.spent + +cost);
    if (attack) m.turnbar.map = Math.min(2, (m.turnbar.map ?? 0) + 1);
    update(m);
  }
  function newTurn() {
    if (!model.turnbar || model.mode !== 'encounter') return;
    const m = clone(model);
    m.turnbar = { ...m.turnbar, mine: true, next: false, map: 0, economy: { ...m.turnbar.economy, spent: 0, reaction: true } };
    update(m, { fresh: true });
  }
  function endTurn() {
    if (model.turnbar?.mode !== 'encounter' || !model.turnbar.mine) return;
    const m = clone(model);
    m.turnbar = { ...m.turnbar, mine: false, current: 'Kyra', map: 0 };
    update(m);
  }
  function upNext() {
    if (model.turnbar?.mode !== 'encounter' || model.turnbar.mine) return;
    const m = clone(model);
    m.turnbar = { ...m.turnbar, next: !m.turnbar.next };
    update(m);
  }
  function spendHero() {
    if (!model.plinth.hero?.[0]) return;
    const m = clone(model);
    m.plinth.hero[0] -= 1;
    update(m);
  }
  function recovery(passed) {
    const d = model.plinth.dying;
    if (!d) return;
    const m = clone(model), v = d.value + (passed ? -1 : 1);
    if (v <= 0) { m.plinth.dying = null; m.plinth.conds = (m.plinth.conds ?? []).filter((c) => c.slug !== 'unconscious'); }
    else if (v >= d.max) { m.plinth.dying = null; m.plinth.dead = true; }
    else m.plinth.dying = { ...d, value: v };
    update(m);
  }
  /* the GM's screen: the turn passes to the next creature in the hand */
  function gmTurn() {
    const foes = model.foes?.foes;
    if (!foes?.length) return;
    const m = clone(model), at = m.foes.foes.findIndex((f) => f.turn);
    m.foes.foes.forEach((f) => delete f.turn);
    m.foes.foes[(at + 1) % m.foes.foes.length].turn = true;
    update(m, { fresh: true });
  }
  function rollSkillAction(id, variant, stat, button) {
    const f = finder('');
    const a = (stat ? f.rows.find((r) => r.key === stat)?.actions.find((x) => x.id === id) : null) ?? f.actions.find((x) => x.id === id);
    if (!a) return;
    if (a.locked) { toast(t('GLRAIL.prof.1') + ' only'); return; }
    const b = button ?? host.querySelector('[data-finder] [data-skill-action="' + id + '"]') ?? host.querySelector('[data-skill-action="' + id + '"]');
    const mod = a.skill.mod - (a.attack ? (variant ?? mapNow()) * 5 : 0);
    const dc = typeof a.vs?.dc === 'number' ? a.vs.dc : null;
    roll(b, mod, a.secret ? null : dc, 'game.pf2e.actions.get("' + a.slug + '").use({ statistic: "' + a.skill.slug + '"' + (a.attack ? ', multipleAttackPenalty: ' + (variant ?? mapNow()) : '') + ' })');
    spend(a.cost, a.attack);
  }

  /* peeks: a fixture peek by name */
  function showPeek(kind, anchorEl) {
    const root = host.firstElementChild;
    root.querySelector('.gph-peek')?.remove();
    root.querySelectorAll('.is-peek').forEach((x) => x.classList.remove('is-peek'));
    const p = PEEKS[kind]?.(art, t);
    if (!p) return;
    const anchor = anchorEl ?? root.querySelector(p.anchor);
    if (!anchor) return;
    root.insertAdjacentHTML('beforeend', V.PEEK(p.model, t));
    const peek = root.querySelector('.gph-peek');
    (anchor.closest('.gph-held') ?? anchor.closest('.gph-row') ?? anchor).classList.add('is-peek');
    D.placePeek(root, anchor, peek);
    open.peek = kind;
  }
  /* a skill's fly: its row of the sheet, on its key (the host's peekSkill) */
  function showFly(check) {
    const root = host.firstElementChild, anchor = root.querySelector('.gph-ck[data-check="' + check + '"]');
    const row = model.sk ? K.flyOf(K.finderModel({ ...model.sk, query: '', sel: 0, mode: 'exploration', map: mapNow(), t }), check) : null;
    if (!anchor || !row || fs.open || open.drawer) return;
    root.querySelector('.gph-peek')?.remove();
    root.querySelectorAll('.is-peek').forEach((x) => x.classList.remove('is-peek'));
    root.insertAdjacentHTML('beforeend', V.SKILLFLY(row, t));
    anchor.classList.add('is-peek');
    D.placeFly(root, anchor, root.querySelector('.gph-peek'));
    open.peek = null; open.fly = check;
  }
  function closePeek() {
    open.fly = null;
    const root = host.firstElementChild, peek = root?.querySelector('.gph-peek');
    if (!peek) return;
    root.querySelectorAll('.is-peek').forEach((x) => x.classList.remove('is-peek'));
    peek.classList.add('is-closing'); setTimeout(() => peek.remove(), 160);
    open.peek = null;
  }
  /* the Hit Point field: what the host hands PF2e, applied to the model */
  function editHp(b) {
    return D.editMeter(b.closest('[data-meter]'), { label: t('GLRAIL.hp.field'), onCommit: (text) => {
      const e = S.hpEntry(text); if (!e) return false;
      const m = clone(model), hp = (m.vitals ?? m.creature ?? m.hazard).hp;
      if (e.set != null) hp.value = Math.max(0, Math.min(hp.max, e.set));
      else if (e.delta < 0) { const t0 = Math.min(hp.temp ?? 0, -e.delta); if (hp.temp != null) hp.temp -= t0; hp.value = Math.max(0, hp.value + e.delta + t0); }
      else hp.value = Math.min(hp.max, hp.value + e.delta);
      toast(e.set != null ? 'actor.update({ "system.attributes.hp.value": ' + hp.value + ' })' : 'actor.modifyTokenAttribute("attributes.hp", ' + e.delta + ', true)');
      update(m); return true;
    } });
  }
  const deny = (el) => { el.classList.remove('is-denied'); void el.offsetWidth; el.classList.add('is-denied'); };

  const clone = (o) => structuredClone(o);
  host.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || model.readonly && !b.matches('[data-drawer],[data-act="fold"]')) return;
    const d = b.dataset;
    if (d.kit && swash && d.kit === 'panache') { if (swash.state) swash.expire(); else swash.bravado(true); return; }
    if (d.kit && played) { kitPress(KH, d.kit, b, e); return; }
    if (d.ded && necro) { dedPress(DH, d.ded, b, e); return; }
    /* Treat Condition: the Visitation's switch, and a treatment's roll as the GM's card */
    if (d.medic === 'visit2' && model.medic) { model = { ...model, medic: { ...model.medic, visitArmed: !model.medic.visitArmed } }; render(); return; }
    if (d.medic?.startsWith('tc:') && model.medic) { if (b.getAttribute('aria-disabled') === 'true') { deny(b); toast(t('GLRAIL.medic.tcNoTools')); return; } const [, pid, slug] = d.medic.split(':'); const p = model.medic.patients.find((x) => x.id === pid); const c = p?.conds?.find((x) => x.slug === slug); tcCard({ name: c?.name, value: c?.value, patientName: p?.name, slug }); model = { ...model, medic: { ...model.medic, visitArmed: false } }; render(); return; }
    if (d.kit) { const [v, p] = d.kit.split(':'); if (v === 'open') { open.drawer = 'kit'; open.panel = p; render(); return; } toast('kitPress(' + d.kit + ')'); return; }
    if (d.act === 'keep-open') { keepOpen = !keepOpen; commandsOpen = false; render(); return; }
    if (d.act === 'commands') {
      commandsOpen = !commandsOpen;
      if (d.page) model = { ...model, deck: { ...model.deck, tab: d.page } };
      render(); return;
    }
    if (d.act === 'fold') { model = { ...model, folded: !model.folded }; render(); return; }
    if (d.act === 'close') { if (fs.open) closeFinder(); else { open.drawer = null; KH.kitPanel = null; KH.held = false; render(); } return; }
    if (d.act === 'hp') { editHp(b); return; }
    if (d.act === 'call-all') { pc.who = []; render(); return; }
    if (d.callWho) { pc.who = pc.who.includes(d.callWho) ? pc.who.filter((x) => x !== d.callWho) : [...pc.who, d.callWho]; render(); return; }
    if (d.callMode) { pc.mode = d.callMode; render(); return; }
    if (d.call) { pc.called = true; pc.fresh = true; render(); toast('emitSocket(call ' + d.call + ', ' + pc.mode + ') to ' + (pc.who.length ? pc.who.join(', ') : 'everyone')); return; }
    if (d.act === 'call-end') { pc.called = false; render(); return; }
    if (d.act === 'call-dismiss') { pc.call = null; render(); return; }
    if (d.answer) { pc.call = null; render(); toast('statistic.roll({ messageMode: "' + pc.callMode + '" })'); return; }
    if (d.pcheck) { toast('statistic.roll({ messageMode: "gm" }) for ' + d.actor); return; }
    if (d.act === 'pin' && model.plinth?.pin) { model.plinth.pin = { on: !model.plinth.pin.on }; render(); toast('ph.pinned ← ' + (model.plinth.pin.on ? 'the creature' : '""')); return; }
    if (d.act === 'frame') { const p = host.querySelector('[data-plinth]'); D.framePlinth(p, model.plinth.frame, { onCommit: (f) => { model.plinth.frame = f; toast('ph.frame ← ' + JSON.stringify(f)); } }); return; }
    if (d.hero) { const n = +d.hero, m = clone(model); m.plinth.hero[0] = m.plinth.hero[0] === n ? n - 1 : n; update(m); return; }
    if (d.pip != null) { const m = clone(model), e2 = m.turnbar.economy; if (d.pip === 'r') e2.reaction = !e2.reaction; else { const i = +d.pip, left = e2.max - e2.spent; e2.spent = e2.max - (i < left ? i : i + 1); } update(m); return; }
    if (d.explore) { const m = clone(model); m.turnbar.activities.forEach((x) => { x.on = x.id === d.explore ? !x.on : false; }); model = m; render(); toast('actor.update({ "system.exploration": [...] })'); return; }
    if (d.act === 'raise') { if (b.getAttribute('aria-disabled') === 'true') return deny(b); const m = clone(model); m.vitals.shield.raised = !m.vitals.shield.raised; update(m); toast('game.pf2e.actions.raiseAShield'); spend(1); return; }
    if (d.tab) { if (d.tab === model.deck.tab) return; const from = model.deck.tabs.findIndex((x) => x.key === model.deck.tab); model = { ...model, deck: { ...model.deck, tab: d.tab } }; render(); D.travelTab(host.firstElementChild, from); return; }
    if (d.act === 'expand') { const tab = model.deck.tab; if (tab === 'skills') openFinder(''); else { open.drawer = tab === 'items' ? 'inventory' : 'effects'; render(); } return; }
    if (d.act === 'finder') { openFinder(''); return; }
    if (d.drawer) { if (d.drawer === 'sheet') { toast('actor.sheet.render(true)'); return; } fs.open = false; open.drawer = open.drawer === d.drawer ? null : d.drawer; open.peek = null; render(); return; }
    if (d.act === 'ranks') { open.drawer = open.drawer === 'ranks' ? null : 'ranks'; render(); return; }
    const sp = model.deck?.spells;
    if (d.rankStep) { const i = sp.ranks.findIndex((r) => r.key === sp.rank), j = Math.max(0, Math.min(sp.ranks.length - 1, i + +d.rankStep)); if (i === j) return; model = { ...model, deck: { ...model.deck, spells: { ...sp, rank: sp.ranks[j].key } } }; render(); return; }
    if (d.row?.startsWith('rank:')) { const k = d.row.slice(5); model = { ...model, deck: { ...model.deck, spells: { ...sp, rank: /^\\d+$/.test(k) ? +k : k } } }; open.drawer = null; render(); return; }
    if (d.foe) { model = { ...model, foes: { ...model.foes, selected: d.foe } }; render(); toast('token.control()'); return; }
    if (d.skillAction) { rollSkillAction(d.skillAction, d.variant != null ? +d.variant : undefined, d.stat, b); return; }
    if (d.variant != null && d.strike) {
      const row = b.closest('.gph-stk, .gph-nstk');
      if (b.getAttribute('aria-disabled') === 'true') return deny(row);
      roll(b, parseMod(b.textContent), model.sk?.target ? 17 : null, 'strike.variants[' + d.variant + '].roll({ event })');
      spend(1, true);
      /* the rifle's row: PF2e spends the round on the Strike */
      if (sniper && d.strike === model.kit?.strike) shoot();
      return;
    }
    if (d.dmg) { toast('strike.damage({ event })'); return; }
    if (d.crit) { toast('strike.critical({ event })'); return; }
    if (d.act === 'peek-strike') { open.peek === 'strike' ? closePeek() : showPeek('strike', b); return; }
    if (d.check) { const mod = parseMod(b.querySelector('b, em:last-child')?.textContent); roll(b, mod, null, d.check.startsWith('skill:') ? 'actor.skills.' + d.check.slice(6) + '.roll({ event })' : 'actor.' + (d.check === 'perception' ? 'perception' : 'saves.' + d.check) + '.roll({ event })'); return; }
    if (d.toggle) { const m = clone(model); const g = m.deck.actions.toggles.find((x) => x.id === d.toggle); g.on = !g.on; model = m; render(); toast('actor.toggleRollOption(…)'); return; }
    if (d.row?.startsWith('page:')) { toast('ui.hotbar.cyclePage(' + d.row.slice(5) + ')'); return; }
    if (d.item) { closePeek(); const m = clone(model), it = m.deck.items.list.find((x) => x.id === d.item); if (!it.qty) return deny(b); it.qty -= 1; toast('consumable.consume()'); spend(it.cost); model = m; render(); return; }
    if (d.action || d.stance) { open.peek === 'action' ? closePeek() : showPeek('action', b); return; }
    if (d.spell) { const c = b, leaves = c.dataset.slot != null && model.deck.spells.cards.find((x) => x.id === d.spell)?.rank !== "c"; D.castCard(c, { leaves }).then(() => { if (!leaves) return; const m = clone(model); const card = m.deck.spells.cards.find((x) => x.id === d.spell); card.spent = true; model = m; render(); }); toast('entry.cast(spell, { rank })'); spend(+(b.dataset.cost ?? 0)); return; }
    if (d.pa) { toast(d.pa === 'cast' ? 'entry.cast(spell, { rank })' : d.pa === 'post' ? 'item.toMessage()' : d.pa); closePeek(); return; }
  });
  /* typing in the Skills tab opens the finder with what was typed; typing
     in the finder narrows it */
  host.addEventListener('input', (e) => {
    const inp = e.target.closest('[data-find]'); if (!inp) return;
    if (!fs.open) { openFinder(inp.value); return; }
    fs = { ...fs, query: inp.value, sel: 0, settled: true }; redrawFinder();
  });
  /* right-click a finder action to pin it */
  host.addEventListener('contextmenu', (e) => { const c = e.target.closest('[data-finder] .gph-fa'); if (!c) return; e.preventDefault(); togglePin(pressOf(c).dataset.skillAction); });
  /* the hover peek: rest 140ms to open, leave for 250ms to close */
  let peekT = 0;
  host.addEventListener('pointerover', (e) => {
    const k = e.target.closest('.gph-ck[data-check]');
    if (k && !fs.open) { if (open.fly === k.dataset.check) { clearTimeout(peekT); return; } clearTimeout(peekT); peekT = setTimeout(() => showFly(k.dataset.check), open.fly ? TIMING.peekOpen : TIMING.flyOpen); return; }
    const c = e.target.closest('[data-spell], .gph-card[data-item]'); if (!c || fs.open) return;
    clearTimeout(peekT); peekT = setTimeout(() => showPeek(c.dataset.spell ? 'spell' : 'item', c), TIMING.peekOpen);
  });
  host.addEventListener('pointerout', (e) => {
    if (!e.target.closest('[data-spell], .gph-card[data-item], .gph-ck[data-check], .gph-peek')) return;
    clearTimeout(peekT); peekT = setTimeout(() => { if (!host.querySelector('.gph-peek:hover, [data-spell]:hover, .gph-card[data-item]:hover, .gph-ck[data-check]:hover')) closePeek(); }, TIMING.peekClose);
  });
  document.addEventListener('keydown', (e) => {
    const inField = e.target.closest?.('[data-find]');
    if (fs.open) {
      const cards = shownCards();
      if (e.key === 'Escape') { e.preventDefault(); closeFinder(); return; }
      const go = (i) => { fs.sel = Math.max(0, Math.min(cards.length - 1, i)); fs.settled = true; redrawFinder({ slide: true }); };
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { if (inField && e.target.value) return; e.preventDefault(); go(fs.sel + (e.key === 'ArrowRight' ? 1 : -1)); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const rows = [...host.querySelectorAll('[data-finder] .gph-skrow')].filter((r) => r.querySelector('[data-k]'));
        const at = rows.findIndex((r) => r.contains(cards[fs.sel]));
        const first = rows[Math.max(0, Math.min(rows.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]?.querySelector('[data-k]');
        if (first) go(+first.dataset.k);
        return;
      }
      const c = cards[fs.sel], free = !inField || !e.target.value;
      if (e.key === 'Enter') { e.preventDefault(); if (c) pressOf(c).click(); return; }
      if (/^[123]$/.test(e.key) && free) { const step = c?.querySelector('[data-variant="' + (+e.key - 1) + '"]'); if (step) { e.preventDefault(); step.click(); } return; }
      if ((e.key === 'p' || e.key === 'P') && free) { const id = c ? pressOf(c).dataset.skillAction : null; if (id) { e.preventDefault(); togglePin(id); } return; }
      return;
    }
    if (inField) return;
    if (e.key === '/') { e.preventDefault(); openFinder(''); return; }
    if (e.key === 'Escape' && DH.dedCancel) { DH.dedCancel(); return; }
    if (e.key === 'T' && necro) { necro.tick(6); toast('a round passes: world time +6 s'); return; }
    if (e.key === 'Escape') { closePeek(); if (open.drawer) { open.drawer = null; KH.kitPanel = null; render(); } return; }
    if (e.key === 'b' && sniper) { shoot(); return; }
    if (e.key === 'a' && sniper) { host.querySelector('[data-kit="aim"]')?.click(); return; }
    if (e.key === 'z' && sniper) { sniper.endAim(); return; }
    if (e.key === 'r' && sniper) { KH.openKit('ammo'); return; }
    if (e.key === 'q' && slayer) { host.querySelector('.gph-kq')?.click(); return; }
    if (e.key === 'y' && slayer) { slayer.target((slayer.targets.length + 1) % 3); toast('targets: ' + (slayer.targets.map((x) => x.name).join(', ') || 'none')); return; }
    if (swash && /^[1-5a]$/.test(e.key)) { ({ 1: () => swash.bravado(true), 2: () => swash.bravado(false), 3: () => swash.finish(true), 4: () => swash.finish(false), 5: () => swash.expire(), a: () => swash.arm() })[e.key](); return; }
    if (monk && e.key === 'q') { monk.qi(-1); return; }
    if (monk && e.key === 'w') { monk.qi(+1); return; }
    if (monk && e.key === 's') { KH.openKit('stances'); return; }
    if (monk && e.key === 'F') { host.querySelector('.gph-kit [data-kit="flurry"]')?.click(); return; }
    if (thaum && e.key === 'v') { host.querySelector('.gph-tv')?.click(); return; }
    if (thaum && /^[1-4]$/.test(e.key)) { host.querySelector(['[data-imp="mirror"]', '[data-imp="weapon"]', '.is-empower', '.is-intensify'][+e.key - 1])?.click(); return; }
    if (thaum && e.key === 'y') { thaum.target((thaum.targets.length + 1) % 3); toast('targets: ' + (thaum.targets.map((x) => x.name).join(', ') || 'none')); return; }
    if (thaum && e.key === 'l') { thaum.newRound(); toast('a new round: Exploit Vulnerability is ready; the reflection and the mirror’s intensify end'); return; }
    if (thaum && e.key === 'c') { thaum.result = ['success', 'failure', 'crit', 'cancel', 'critical'][(['success', 'failure', 'crit', 'cancel', 'critical'].indexOf(thaum.result) + 1) % 5]; toast('the next check: ' + thaum.result); return; }
    if (e.key === 'm' && reaper) { reaper.round(); toast('a new round: Shift Immanence is ready'); return; }
    if (e.key === 'n') { newTurn(); return; }
    if (e.key === 'x') { endTurn(); return; }
    if (e.key === 'u') { upNext(); return; }
    if (e.key === 'o') { spendHero(); return; }
    if (e.key === 'k') { recovery(true); return; }
    if (e.key === 'f') { recovery(false); return; }
    if (e.key === 'g') { gmTurn(); return; }
    if (e.key === '6') { traumaLands(); return; }
    if (e.key === '7') { severeBlow(); return; }
    if (e.key === 'e' && model.turnbar) { const m = clone(model), enc = m.mode !== 'encounter'; m.mode = enc ? 'encounter' : 'exploration'; m.turnbar = enc ? { mode: 'encounter', mine: false, current: 'Kyra', economy: { max: 3, spent: 0, reaction: true }, map: 0 } : { mode: 'exploration', activities: [{ id: 'search', name: 'Search', on: true }, { id: 'avoid-notice', name: 'Avoid Notice' }, { id: 'scout', name: 'Scout' }] }; model = m; render(); return; }
    const m = clone(model), hp = m.vitals?.hp ?? m.creature?.hp; if (!hp) return;
    if (e.key === 'h') { const dmg = 7, soak = Math.min(hp.temp ?? 0, dmg); hp.temp = (hp.temp ?? 0) - soak; hp.value = Math.max(0, hp.value - (dmg - soak)); if (m.plinth.hp) m.plinth.hp[0] = hp.value; update(m); }
    if (e.key === 'j') { hp.value = Math.min(hp.max, hp.value + 7); if (m.plinth.hp) m.plinth.hp[0] = hp.value; update(m); }
    if (e.key === 't') { hp.temp = (hp.temp ?? 0) ? 0 : 8; update(m); }
    if (e.key === 'p' && m.plinth.hero) { m.plinth.hero[0] = (m.plinth.hero[0] + 1) % (m.plinth.hero[1] + 1); update(m); }
    if (e.key === 'd') { m.plinth.dying = m.plinth.dying ? null : { value: 1, max: 4 }; update(m); }
  });

  /* The Trauma moments, as two rails of one subject: the Trauma of &tw= lands
     on the one before it; a Severe Blow lands on Trauma 1, the Trauma first
     and its logged event on the next rail. */
  const TW_ORDER = ['t0', 't1', 't2', 't3', 't4', 't5'];
  function traumaLands() {
    const to = TW_ORDER.includes(q.get('tw')) && q.get('tw') !== 't0' ? q.get('tw') : 't3';
    model = twModel(model, TW_ORDER[TW_ORDER.indexOf(to) - 1]); render();
    update(twModel(model, to));
  }
  function severeBlow() {
    model = twModel(model, 't1'); render();
    update(twModel(model, 't2'));
    setTimeout(() => update(twModel(model, 'blow')), 60);
  }
  /* the GM's copy of a Treat Condition roll (treat-condition.mjs tcStrip), as a
     chat card at a real log's 14px: &tcgm=1 (or a treatment's press); &tcgm=done its answer given */
  function tcCard(flag, done = null) {
    document.querySelector('.pv-tccard')?.remove();
    const card = document.createElement('div'); card.className = 'pv-tccard';
    card.style.cssText = 'position:fixed;right:24px;top:24px;width:300px;font:14px/1.3 var(--gl-font-body, sans-serif);color:#e8e6e3;background:#1b1d22;border:1px solid #3a3d44;padding:8px;z-index:50';
    card.innerHTML = '<div style="font-weight:700">Valeros</div><div style="opacity:.7;font-size:12px">Treat Condition · Medicine check</div><div style="font:700 22px/1.2 monospace;margin:6px 0">1d20 + 12 = 27</div>' + tcStrip(flag, done, t);
    card.addEventListener('click', (e) => { const b = e.target.closest('[data-tc-apply]'); if (b) tcCard(flag, b.dataset.tcApply); });
    document.body.append(card);
  }
  if (q.get('tcgm')) tcCard({ name: 'Sickened', value: 2, patientName: 'Kyra', slug: 'sickened' }, q.get('tcgm') === 'done' ? 'crit' : null);
  render({ arrive: q.get('still') !== '1' });
  drawBoard();
  if (q.get('turn') === 'ignite') newTurn();
  if (q.get('hp') != null) { const b = host.querySelector('[data-act="hp"]'); if (b) { editHp(b); const i = host.querySelector('.gph-hpin'); if (i) i.value = q.get('hp'); } }
  if (q.get('echo')) { const [sel, total, degree] = q.get('echo').split(','); const el = host.querySelector(sel); if (el) { D.echo(el, { total, degree: +degree, word: WORDS[+degree] }); echoed = el; } }
  const mo = q.get('moment');
  if (mo) {
    light.ensure();
    if (mo === 'home') { const m = clone(model); m.turnbar = { ...m.turnbar, mode: 'encounter', mine: true, next: false }; model = m; render(); endTurn(); }
    if (mo === 'call') { const m = clone(model); m.turnbar = { ...m.turnbar, mode: 'encounter', mine: false, current: m.turnbar.current ?? 'Kyra', next: false, map: 0 }; model = m; render(); upNext(); }
    if (mo === 'hero') { if (!echoed) { const el = host.querySelector('[data-variant="0"]'); if (el) { D.echo(el, { total: 21, degree: 1, word: WORDS[1] }); echoed = el; } } spendHero(); }
    if (mo === 'burn') recovery(false);
    if (mo === 'exhale') recovery(true);
    if (mo === 'gmturn') gmTurn();
    if (mo === 'trauma') traumaLands();
    if (mo === 'severe') severeBlow();
  }
  /* a still of the deed's hero beat at a fraction of its length (&heroseek=0..1):
     the hero is taken away on a real-time timer and the held redraw flushed
     after it, so both are frozen and every animation is paused and seeked */
  if (sniper && q.get('heroseek') != null && model.kit?.deed) {
    const heroT0 = performance.now();
    const heroMs = playDeedHero(KH, model.kit, deedMessage());
    KH.flushHeld = () => {};
    /* the scope's light frozen at the same moment, once it has started */
    setTimeout(() => scope.seekAt(heroT0 + heroMs * Math.min(1, Math.max(0, +q.get('heroseek')))), heroMs + 100);
    const w = host.querySelector('.gph-kherow');
    if (w) {
      w.remove = () => {};
      const anims = w.getAnimations({ subtree: true }), len = Math.max(0, ...anims.map((x) => x.effect.getComputedTiming().duration));
      for (const x of anims) { x.pause(); x.currentTime = len * Math.min(1, Math.max(0, +q.get('heroseek'))); }
    }
  }
  /* a still of Exploit Vulnerability's reading (&evseek=0..1, with &up=mortal|anti):
     the module's answer committed, the beat played once with no wait, then every
     animation of the kit and its card paused and seeked to that fraction of the
     longest. The wisp is WebGL on its own clock and is not in a seek. */
  if (thaum && q.get('evseek') != null) {
    const g = thaum.creatures.ghoul, anti = q.get('up') === 'anti';
    KH.exploiting = { at: 0, stage: 'read', card: { name: g.name, img: g.document.texture.src }, reading: { mode: anti ? 'personal-antithesis' : 'mortal-weakness', value: anti ? 6 : 10, type: anti ? null : 'fire' } };
    render();
    setTimeout(() => {
      D.kitBeat(host, 'exploit', { wait: 0 });
      const els = [host.querySelector('.gph-kit'), host.querySelector('.gph-tvhero'), host.querySelector('.gph-tvmode')].filter(Boolean);
      for (const el of els) el.classList.remove = () => {};
      const anims = els.flatMap((el) => el.getAnimations({ subtree: true }));
      const len = Math.max(0, ...anims.map((x) => x.effect.getComputedTiming().endTime));
      for (const x of anims) { x.pause(); x.currentTime = len * Math.min(1, Math.max(0, +q.get('evseek'))); }
      window.__evLength = len;
    }, 120);
  }
  /* a still of the hold: &hold=present|hold */
  if (sniper && q.get('hold')) { KH.aimHold = { stage: q.get('hold'), name: sniper.mark.name, img: sniper.mark.document.texture.src, fresh: false }; render(); }
  if (q.get('beat')) { const play = () => D.kitBeat(host, q.get('beat')); play(); if (q.get('still') !== '1') setInterval(play, 1600); }
  if (q.get('light')) { light.ensure(); light.play(host.firstElementChild, q.get('light'), { tone: q.get('tone') }); }
  if (q.get('lt')) light.seek(+q.get('lt'));
  if (swash && play) {
    if (play[0]) swash.arm();
    setTimeout(() => { play[1](swash); if (q.get('seek') != null) setTimeout(() => panache.seek(+q.get('seek')), 60); }, +(q.get('at') ?? 700));
  }
  /* the host's tips() and Foundry's tooltip, stood in: titles become
     data-tooltip-text after every draw, and a resting pointer shows it.
     ?tip=<selector> opens it on that element for a still; a press puts it
     away, as Foundry does */
  const tipEl = document.getElementById('tooltip');
  let tipT = 0;
  const tips = () => { for (const n of host.querySelectorAll('[title]')) { const s = n.getAttribute('title'); n.removeAttribute('title'); if (s) n.dataset.tooltipText = s; } };
  new MutationObserver(tips).observe(host, { subtree: true, childList: true, attributes: true, attributeFilter: ['title'] });
  tips();
  const showTip = (n) => {
    if (n?.hasAttribute('title')) tips();
    if (!n?.dataset.tooltipText) return;
    const cls = n.closest('[data-tooltip-class]')?.dataset.tooltipClass;
    tipEl.className = 'active' + (cls ? ' ' + cls : '');
    tipEl.textContent = n.dataset.tooltipText;
    /* the direction the host's sideTip() writes, placed the way Foundry's
       _setAnchor places it (beside the press, centred on it) */
    const r = n.getBoundingClientRect(), b = tipEl.getBoundingClientRect();
    const dir = n.closest('[data-tooltip-direction]')?.dataset.tooltipDirection ?? D.tipSide(r, innerWidth);
    const clampX = (x) => Math.max(4, Math.min(innerWidth - b.width - 4, x)), clampY = (y) => Math.max(4, Math.min(innerHeight - b.height - 4, y));
    if (dir === 'LEFT' || dir === 'RIGHT') {
      tipEl.style.left = clampX(dir === 'LEFT' ? r.left - b.width - 5 : r.right + 5) + 'px';
      tipEl.style.top = clampY(r.top + r.height / 2 - b.height / 2) + 'px';
    } else {
      tipEl.style.left = clampX(r.left + r.width / 2 - b.width / 2) + 'px';
      tipEl.style.top = Math.max(4, r.top - b.height - 6) + 'px';
    }
  };
  host.addEventListener('pointerover', (e) => { const n = e.target.closest('[data-tooltip-text]'); clearTimeout(tipT); if (!n) { tipEl.className = ''; return; } tipT = setTimeout(() => showTip(n), 300); });
  host.addEventListener('pointerleave', () => { clearTimeout(tipT); tipEl.className = ''; });
  document.addEventListener('pointerdown', () => { clearTimeout(tipT); tipEl.className = ''; }, true);
  if (q.get('tip')) setTimeout(() => showTip(host.querySelector(q.get('tip'))), +(q.get('tipat') ?? 300));
  window.__tip = (el) => (typeof el === 'string' ? showTip(document.querySelector(el)) : el ? showTip(el) : (tipEl.className = ''));
  window.__rail = { sniper, slayer, swash, monk, reaper, thaum, panache, KH, shoot, get model() { return model; }, render, update, V, D, S, K, t, openFinder, newTurn, endTurn, upNext, spendHero, recovery, gmTurn, light, burst, scent };

  if (q.get('bench') === '1') {
    const N = 60, o = compose();
    let t0 = performance.now();
    for (let i = 0; i < N; i++) { host.innerHTML = V.RAIL(o, t); void host.offsetHeight; }
    const full = (performance.now() - t0) / N;
    const root = render();
    t0 = performance.now();
    for (let i = 0; i < N; i++) { D.setMeter(root.querySelector('[data-meter="hp"]'), { value: 20 + (i % 40), max: o.vitals?.hp?.max ?? 50, temp: i % 7 }); void root.offsetHeight; }
    const meter = (performance.now() - t0) / N;
    t0 = performance.now();
    for (let i = 0; i < N; i++) { D.setHero(root, i % 4); void root.offsetHeight; }
    const hero = (performance.now() - t0) / N;
    document.body.insertAdjacentHTML('beforeend', '<div id="bench">full render  ' + full.toFixed(2) + ' ms\\nsetMeter     ' + meter.toFixed(3) + ' ms\\nsetHero      ' + hero.toFixed(3) + ' ms\\n(each with a forced layout)</div>');
  }
} catch (e) { report(e); }
</script>
</body></html>
`;

await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, html);
console.log("wrote " + OUT);
