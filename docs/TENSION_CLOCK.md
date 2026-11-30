# Tension Clock and the time tracker remake

The time tracker (`clocks-tracker`) is remade around The Angry GM's Tension Clock
([Part II](https://theangrygm.com/time-2-tension-clock/),
[Part III](https://theangrygm.com/time-iii-using-tension-clocks/), 2026), which replaced
his Tension Pool ([Definitive, Final Guide](https://theangrygm.com/definitive-tension-pool/),
2021). The HUD *is* the clock: its six segments are the Active Clock's six parts, each
with a Socket where a Tension Die seats. The dice are 3D and meant to be felt; the HUD is
crisp Ink and Signal. Vocabulary: `GLOSSARY.md`, "Tension Clock". Decisions:
ADR 0015 (the dice throw themselves), 0016 (six Watches), 0017 (Delving removed).

Status: built (2026-11-29). The engine and the HUD (#204), the 3D Tension Dice (#205) and
the sounds (#206) ship as one feature, proven in a live Foundry v14 session with a GM and a
player side by side. Research: `docs/research/tension-mechanics.md`.

## The day

Six Watches of four hours, each centred on its sun position (ADR 0016). The Daily face
has noon at the top and time runs clockwise.

| Watch | Hours | Light |
| --- | --- | --- |
| Dawn | 02–06 | Twilight |
| Morning | 06–10 | Daylight |
| Midday | 10–14 | Daylight |
| Afternoon | 14–18 | Daylight |
| Dusk | 18–22 | Twilight |
| Midnight | 22–02 | Darkness |

The stretch (10 minutes) and the hour (six stretches) stay. The shift is gone, and the
scene tint follows Light. The shift names editor becomes a Watch names editor starting
from Angry's names; old custom shift names are dropped with a one-time notice to the GM.
`worldTime` is untouched, so no world changes *when* it is.

## The clocks

| Clock | One segment | Full clock | Starts |
| --- | --- | --- | --- |
| Hourly | one stretch (10 min) | one hour | empty, when it becomes Active |
| Daily | one Watch (4 h) | one day | at Dawn |

- Only one clock is Active. The GM switches with the HUD's *Delve / Day* toggle; each
  scene can set a default, so opening a dungeon scene starts the Hourly Clock.
- Leaving an Hourly Clock with dice seated offers *Clear now* / *Let it go* (Angry's
  rounding), defaulting by whether it is at least half full.
- The Daily Clock's seated dice are the Watches passed since Dawn. While the Hourly
  Clock is Active the Daily Clock fills with the time of day but never rolls, so one
  delve is not punished twice for the same hours.
- Today's calendar events and a mission deadline mark the Watch they fall in on the
  Daily face; an Hourly-scale deadline marks the Hourly face.

## The rules

| The GM calls | What happens |
| --- | --- |
| **Time Passes** | Advances the in-game time one segment of the Active Clock; a die seats. The sixth starts a Clearing. |
| **Risky** | The seated dice are rolled and put back. With an empty clock one die is rolled and not kept. |
| **Dangerous** | As Risky; a Complication it brings takes the next Severity band up. |
| **Clearing** | Forced by the sixth die: all six are lifted out, thrown on every screen, and the clock starts again empty. Never skipped. |

- **Time is the only truth.** Time Passes *is* a time advance, and every other advance
  (the step buttons, set time, a rest from another module) seats dice: one per stretch
  on the Hourly Clock, one per Watch boundary on the Daily Clock. However large, one
  advance causes at most one Clearing; dice beyond it are dropped.
- Any 1 is a **Complication**, approaching: it lands when the GM chooses and never
  changes the result of the action that caused the roll. However many 1s came up, one
  throw brings one Complication.
- Its **Severity** is a roll of its own: 2d6 on Angry's Basic Adventure Complication
  Table, read on the region's hostility, giving Trivial (a non-encounter), Minor (very
  easy), Moderate (easy) or Severe (average). A Dangerous action uses the nearest
  Complication of the next band up, never past Severe.

  | 2d6 | below 2 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | above 12 |
  | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
  | Not so hostile | Sev | Mod | Mod | Min | Min | Triv | Triv | Triv | Min | Min | Mod | Mod | Sev |
  | Normal | Sev | Mod | Mod | Min | Min | Triv | Triv | Min | Min | Mod | Mod | Sev | Sev |
  | Highly hostile | Sev | Sev | Mod | Mod | Min | Min | Triv | Min | Min | Mod | Mod | Sev | Sev |

  The two end rows are for a modified roll; a plain 2d6 never reaches them.
- Dice leave only by being rolled, except the GM's *Take back last die*, a correction
  that also rewinds the time it added.
- While a combat is running on the viewed scene (started, not prepared) the clock dims
  and locks and keeps its dice.
- The odds of a Complication on a Risky roll now (16.7% at one die to 66.5% at six) are
  shown to the GM only.

## Who sees what

- **The GM's client makes every roll** (a Foundry `Roll`); other clients receive faces.
  Intents are honoured only on `meta.attested`.
- **Players and the stream login** see the Watch, its Light and the segments, never the
  exact time; the GM sees the minutes, the odds and the controls. The HUD is always on
  every screen: the player-visibility setting goes, the GM keeps a per-scene hide, and
  the collapsed HUD is the clock alone with its dice still showing.
- **Rolls are open by default**: every screen sees the dice thrown and the 1s light.
  A world setting gives Angry's secret roll: the throw is seen, the faces only by the
  GM.
- **Complications**: every screen calls *Complication* and lights the 1s, then the
  Severity is thrown on the Clearing's band: two dice, the Severity slammed in large in its
  band's tone, what it brings, the 2d6, and the answer of the RollTable linked for that
  Severity (one per Severity, world defaults, overridable per scene; with none linked the
  GM narrates). On an open roll every screen sees all of it, the stream login included.
  The tone climbs with how bad it is, quietest first: Trivial steel, Minor paper,
  Moderate ember, Severe red. A Trivial Severity takes the band's red edges away, and the
  Severity's dice are never lit: a 1 on a Severity die is a low total, not a hazard. The
  band holds for its reading time (longer for a long table result, up to 9 s), opening
  about its centre when the answer needs the room, then a small call-out in the
  Severity's tone stays under the HUD for 45 s so the answer can still be read.
- **Who throws the Severity** is the world setting `tension.severityRoll`: *Automatic*
  (the moment the dice that brought it land), *GM rolls* (the Complication waits on a
  prompt under the HUD until a GM presses *Roll Severity*) or *A player rolls* (the GM
  picks an online player in the prompt; that player gets the press, everyone else reads
  who is throwing). The prompt's *Dismiss* (GM only) drops a waiting Complication without
  a Severity, for a GM who narrates it instead. The 2d6 is still a Foundry `Roll` on the active GM's client: a
  player's press is a request, honoured only from the server-attested player the GM
  asked. **Under the secret roll** nobody else knows a Complication came, so its Severity
  is always thrown at once, on the screens of the GMs who see the truth only.
- **Hostility** is the world setting `tension.hostility` (Normal), which a scene can set
  for itself in *Complications on this scene…* (the HUD's menu), beside its tables.
- **Chat**: after the dice settle, one public card records the roll: the call, the dice
  as they landed (a 1 lit as the hazard plate) and the verdict, *Complication* (Severity
  next) or *Safe, for now*. Under the secret roll its dice are blank and it says only
  *Rolled in secret*, and a second card, tagged GM only, whispers the faces to the GMs who
  see the truth. Once the Severity lands it gets a card of its own: the call, the
  hostility, the Severity, what it brings, the two dice and their total, the Dangerous
  note, the player who threw it and the RollTable's answer; public on an open roll,
  whispered under the secret roll. The cards are off by default on the stream overlay,
  which already shows the throw.
- **The cards** (`tension/chat-card.mjs`, pure) are the HUD's call-out held still, and each
  takes over its whole chat entry: the message is tagged `gltn-msg` from its `tension`
  flag, and `styles/clocks-tracker-tension.css` drops Foundry's parchment and frame and
  floats the time and delete control in the card's corner. Foundry's server strips SVG
  from a message, so a die is stored as an empty span named for its face (`f1`–`f6`,
  `is-sealed`) and drawn from the dial's glyph when the message renders (`hydrateCard`).
  The Severity card's slab takes its band's tone (steel, paper, ember, red).
- **Changing the Active Clock** (Delve / Day) is a beat of its own: the seated dice fade,
  the old face turns out a quarter-turn back as the new one turns in from ahead, and the
  dice come back on the new face. It makes no sound; nothing got worse.
- **Reload or late join** shows the clock as it stands; a throw in progress is never
  replayed.

## GM controls

The primary row is *Time Passes*, *Risky*, *Dangerous* and the *Delve / Day* toggle,
plus two keybindings and Ctrl+K entries. A secondary menu holds the step buttons
(stretch, hour, Watch, day), rewind, set time, next Watch, the mission, the calendar
and *Take back last die*.

## The HUD

Picked from the drafts (shape A+): the bar keeps the date, the Watch, the weather and
the GM's controls, with the round clock, about 180 px, as its centrepiece. Collapsed,
the HUD is the clock alone as a disc, dice still seated. The HUD warms as it fills and
the sixth segment is ominous; players never read a number. On the Daily face the heat
rides the rim: the stretch behind each seated die is lit, with its Socket cut into it, so
each segment keeps showing its Watch's Light while the clock filling reads round the edge
as surely as the Hourly face's lit segments read round the middle.

**The heat is light** (ADR 0023). A seated die lights its own stretch as a black body: white
only at the lip by its Socket, a hot step, the saturated body, cooling to near black at the far
end (`HEAT_RAMP`; the colours are the rung's `--gltn-heat`, `--gltn-heat-hot` and
`--gltn-heat-white`). Every plate is swept (`GEO.slant`); a lit Hourly plate carries three
machined grooves (`HEAT_GROOVES`, staggered so six plates never close a ring, fading with the
heat), the cut's 25° grain, a white lip on its Socket edge and a shade on the hub side, and
the die lights the ground round its Socket. On the Daily face the lit rim falls off toward each
plate's ends, and a lit Watch's lip and its arc of the edge are lit the same way (the ticks are
cut for their ground: dark behind the die, pale beside it). A fuller clock burns further out
by bending the ramp (`HEAT_BURN`), so the hub end stays near black. From three dice up the
plate's body is the rung's `--gltn-tone`. At rest the heat only drifts; the loud motion is the
stir (`HEAT_STIR`), one value a stretch: a pour or a drain stirs its own plate and it settles,
one step from the Clearing every plate simmers and throbs, a heartbeat, and full, the whole
dial burns, with embers (`HEAT_EMBER`, floored in device px). It is the one thing in the suite allowed to glow at rest, because the glow is the
clock's message. The shader is `tension/heat.mjs` (pure); `tension/heat-host.mjs` draws it
on the weather's shared WebGL2 context (`SharedFx`, so the HUD opens no new context) into a
2D canvas the dial seats in a `<foreignObject>` over its ground and under its ticks, segments,
Sockets and hand (`dialSvg` `heat: "gl"`, which leaves the lit stretches clear). It flows at
30 fps while ambient motion is allowed, holds still while combat locks the clock, and sheds
through `clocks-tension-heat` (full rate, flow, resolution). Without WebGL the dial draws the
same plate itself, held still (`heat: "svg"`, the same ramp from `HEAT_RAMP`, `HEAT_REACH` and
`heatNear` in `dial.mjs`).

**The heat pours.** The heat tone is a typed colour (`@property --gltn-tone`), so a rung glides
into the next and the whole dial warms as one. When a die strikes its Socket, its stretch is
held unlit (`dialSvg` `pour`) and, once the hitstop lets go, the heat floods it out of the
Socket to both ends (`pourSvg`, a layer over the dial clipped to the very sector the dial
draws, so it lands exactly on the plate that replaces it; the arcs carry the plate's own
gradient). A Clearing, or a clock let go, runs it the other way: every lit stretch drains back
into its Socket, the sixth first, before the clock empties and the tone cools to grey. Under
the live heat the layer runs both itself, as a tween of each stretch's fill with a white-hot
front leading it; in the SVG path they are Web Animations on stroke offsets. Hex Flower weather, its
shader looks and the weather window stay, moved and restyled into the new HUD.
Delving's strip, atmosphere and turn card are gone (ADR 0017).

The scene tint follows Light, and the two Twilights differ: Dawn is cool (blue-grey),
Dusk warm (amber), Midnight deep blue, Daylight clear.

As built (`apps/hud.js`, `tension/dial.mjs`, `styles/clocks-tracker-{hud,tension}.css`):

- **Two geometries.** The bar's dial is `GEO` (180 px across its rim, in a 196 px box);
  collapsed, the HUD is `GEO_DISC` (214 px: wider, on a moat plate, its hub large enough to
  carry the weather's look and the Watch's Light, since the bar that named them is gone). A
  seated die is 28 px in both, which is the one size the 3D dice are told.
- **Struck.** At a die's contact the Socket it landed in and that Socket's segment are paper
  for the hitstop (`is-hit`); the sixth strikes the whole dial for 34 ms (`is-strike`); a
  Clearing thrown from a clock that was not just filled flashes it full (`is-flash`). A die
  counts as seated at contact, not when its beat starts: until then the dial, the heat and
  the GM's odds show the count before it (`viewWithSeated`).
- **Layers.** The HUD's element is transformed (it is centre-anchored), so nothing
  `position: fixed` can live inside it. Three things are drawn on the page instead, stacked by
  `TN_LAYERS`: the Clearing's band, veil and call-out under the HUD (69), the HUD (70), the 3D
  dice over it (71), the small call-out a Risky roll lands with over the dice (72). All sit
  under Foundry's windows (100). `tension/overlay.mjs` draws the band and the call-outs on
  its own clock (never a CSS animation), in step with the dice at any motion scale.
- **Where it sits.** Top centre, under whatever the game system or another module pins there
  (Foundry's `#ui-top`). In a Daggerheart world that is the system's Fear tracker and its
  tabs: the HUD sits above Foundry's interface, so placed at the very top it hid the tracker
  and left only the tabs peeking out under the bar. A place the user dragged the HUD to is
  kept.
- **The GM's odds** read "3 dice · 42.1%": the count in text, the chance in the heat's tone
  from the fourth die.

## The Tension Dice

3D, in a 2D HUD (ADR 0015): three.js from `scripts/vendor/three`, Rapier physics
vendored, no Dice So Nice. A die drops into its Socket, bounces and seats. For a
Clearing the dice leap out of the HUD and are thrown across the middle of the screen,
settle on their faces (remapped after a hidden pre-run to the GM's result), the 1s
light and the call-out lands. A 1 at rest never looks lit.

The look is **dark resin with a lit core** (the drafts' "resin v2"). Machined metal is the
fallback if resin does not hold up inside Foundry.

**The faces are "Hazard"** (`dice/faces.mjs`). Faces 2 to 6 are the brand's cut pip, a
parallelogram leaning by the 115° cut, inlaid in paper on a sunk floor. The 1 is not a pip: it
is a hazard plate, a paper triangle with a keyline, whose stroke (a cut bar and a cut dot) is
the mark that burns. At rest the stroke is an unlit dark red and nothing glows. Lit, the
plate goes red, the stroke white-hot, the face takes the hazard hatch of the dial's sixth
Socket, and the block glows red from its core. Every mark is a signed distance field baked
once into two atlases and laid into the resin's fragment shader, so a die is the blank block:
one material, two meshes, no pip geometry. The shard that sat under the 1 in the drafts is
retired, and with it the march through the block's interior: the glow of a lit die is a
distance to the core's line, and `SHED_ORDER` has five rungs (sparks, shadowDetail,
resolution, shadows, physics). The HUD's 2D die, drawn where no WebGL context can be had,
wears the same marks (`faceGlyph`): the 1 is the hazard plate there too.

**A die arrives with weight.** The drafts' drop fell and tumbled around before it
seated, and read as weightless. A seating die comes in fast and late, hits its Socket
once and hard, and stops: a short hitstop on contact, the Socket and the dial recoil,
a flash and a ring off the rim, one small bounce at most, then a snap into place. No
wandering tumble on the way in; the tumble belongs to the throw.

The approved preview's numbers, first die to sixth (each hits harder as the clock
fills): it pops in large over its Socket (90 ms), holds 130 → 220 ms, falls in 85 ms on
a cubic ease-in; hitstop 50 → 100 ms with the Socket and segment struck paper; the dial
compresses 3.5 → 7.5 % and shoves 1.5 → 4 px, then one overshoot over 300 ms; the HUD
shakes 1.4 → 7.6 px, decaying over 320 ms; a ring off the Socket (a second in the clock's
heat from the fourth die, a full-rim shock on the sixth); one 150 ms bounce and a 100 ms
snap. The Clearing's lift starts 120 ms after the sixth settles. Risky landings take a
2-frame hitstop, a Socket flash and a small recoil; the Clearing's first contact a
4-frame hitstop and a cut across the band.

One three.js trap: in r169 a material's `envMapIntensity` is ignored when the
environment comes from `scene.environment`, so each die material carries its own
`envMap`.

### The dice in the HUD

`tension/dice/` knows nothing of the world (it is handed geometry and faces, and says when
each beat lands) and the HUD knows nothing of three.js. `tension/dice-host.mjs` is the one
place they meet; it reaches the HUD only through a small port (`apps/hud.js` `_dicePort`),
which is what lets `tools/tension-clock-check.mjs` drive it with a stand-in.

- **Loaded lazily.** The HUD starts the bridge only while the Tension Clock runs, and the
  bridge loads `dice/index.mjs` with a dynamic `import()`. A world with the clock off never
  downloads three.js for it; Rapier loads later still, the first time a die is on the clock.
- **Geometry.** On every render, resize, drag and collapse the bridge measures the real dial
  and hands `setSockets` six Socket centres and the dial (`dial.mjs` `dialLayout`).
- **The renderer.** With a WebGL context the bridge registers as the Tension renderer
  (`drawsDice: true`): `seat` → `seat(socket, face, { heavy })`; `roll` → `risky(faces)`,
  `single(face)` off an empty clock, or `clearing(faces)`; `clear` waits for a Clearing's dice
  to leave, or lifts the dice out one by one for Let it go; `takeback` → `unseat`; `lock` →
  `setLook("combat")`. With no context (`CONTEXT` "unavailable" or "lost") it unregisters and
  the HUD's 2D fallback plays every beat; "restored" takes them back.
- **A state shown as it stands** (a reload, a late join, a scene change, a switched clock, a
  missed batch) is `sync()`: it compares the view's Sockets with the dice on the stage and,
  only when they differ and nothing is playing, calls `setSeated`, which never animates and
  is silent.
- **The HUD is staged from the dice's events**, as the approved preview does. `CONTACT`
  strikes the Socket and segment for its `hold` and counts the die as seated; `RECOIL` moves
  the dial about its centre, the HUD and the band, per frame; a Clearing's `LIFT` dims the
  table and brings the band in, `THROW` dims it further, `SETTLED` puts the verdict on the
  band's call-out (the small call-out for a Risky roll), `EXIT` takes them away and the clock
  empties 140 ms later.
- **What a viewer may see is decided before the dice are told.** A sealed roll (the secret
  roll, on a player's screen) carries no faces, so the dice are handed 0: they are thrown and
  land blank. The verdict's text and sound come from the controller's payload, never from the
  faces the dice were handed. A clock the GM hid from this viewer moves no dice and makes no
  sound.
- **The dice's own load is not a slow machine.** Parsing three.js, building the context and
  compiling its shaders is a burst of long frames, once a session. The shared frame budget
  reads that as a slow machine and sheds, and on a 60 Hz display it cannot recover by itself
  (every interval is 16.7 ms, above the 15 ms it recovers at). The bridge calls
  `Budget.settle()` once, 400 ms after the dice come up, which is what the suite already does
  after a scene load. Without it a player on a 60 Hz screen never sees the dice's shadows,
  sparks or physics.

`tools/tension-dice-check.mjs` drives the dice themselves (the tracks, the physics pre-run,
the faces, the shed ladder, the vendored engine); `node tools/tension-dice-preview.mjs` is
their preview on a stand-in HUD (`/.preview/tension-dice.html`). The shipped HUD with the
dice on it is `/.preview/time.html` (`tools/time-tracker-preview.mjs`): `play=seat|risky|
single|clearing|takeback|letgo` with `delay=2500` (the dice load first), `nogl=1` (no WebGL:
the 2D dice), `lose=4000` (lose the context mid-session), `volume`, `motion`; the sounds it
would have played are listed in `window.__sounds`.

## The engine as built

`scripts/features/clocks-tracker/tension/`, the sub-feature `clocks-tension` (needs the time
engine; settings `tension.`, i18n `GLTN.*`, CSS `gltn-`):

- `model.mjs`: every rule above as pure functions (no `game`, no DOM). Dice faces come in
  through a `draw()`; `facesNeeded` counts them first so the controller rolls exactly that
  many with one Foundry `Roll`.
- `store.mjs`: the world setting `tension.state` (written by the active GM only, read through
  `normalizeState`) and the scene flags `tension.clock` (the default Active Clock),
  `tension.hidden` (the GM's hide), `tension.hostility` (the scene's column) and
  `tension.tables` (per-Severity RollTables, a forced replacement). World settings:
  `tension.secretRoll` (off), `tension.chatLine` (on), `tension.severityRoll` (auto),
  `tension.hostility` (normal), `tension.table.<severity>` (RollTable UUIDs).
- `controller.mjs`: the truth on the active GM's client (every `updateWorldTime`, the calls,
  the rolls, the chat line) and the playback on every client.
- `heat.mjs`: the heat's shader, its uniforms and what each stretch shows (pure);
  `heat-host.mjs`: the live layer in the HUD (ADR 0023).
- `dial.mjs`: the dial's SVG from a view model, in both geometries, and `dialLayout`, the
  hand-over to the 3D dice; `renderer.mjs`: the renderer slot.
- `dice/`: the 3D Tension Dice (`index.mjs` the stage and its moves, `faces.mjs` the marks,
  `look.mjs` the resin, `tracks.mjs` the choreography, `physics.mjs` Rapier's pre-run,
  `scripted.mjs` the throw written by hand when the engine is shed or missing).
- `dice-host.mjs`: the dice in the HUD (above); `overlay.mjs`: the band and the call-outs;
  `sound.mjs`: the sounds. The client setting `tension.volume` (0 to 1, 0.6) is each
  client's own.
- `tools/tension-clock-check.mjs` drives the rules, the dial, the sound player and the
  bridge (with a stand-in for the dice); `tools/tension-dice-check.mjs` drives the dice.

Choices the rules above leave open, as built:

- **Severity** is `model.mjs` `severityFor(total, hostility, { dangerous })` over
  `SEVERITY_TABLE`; a Severity roll is recomputed from its two faces wherever it is read
  (`normalizeSeverityRoll`), so no payload can claim a band its dice did not make. A
  Complication waiting for a hand is `state.pending` (`{ id, roll, call, clock, scene,
  mode, roller }`); one still waiting when the next comes is thrown first, by the GM.
- **Clear now** throws a Clearing of six (the clock rounded up to full); **Let it go** drops
  the dice unthrown.
- **The Daily Clock is the time of day**: after its Clearing the Watches beyond it are seated
  without a throw, and rewinding the time across a Watch boundary moves its fill back. The
  Hourly Clock keeps its dice through any rewind.
- **Take back** rewinds one stretch on the Hourly Clock, and on the Daily Clock to the last
  stretch of the previous Watch.
- **The lock** is decided per client from the scene it views; the active GM's decides whether
  an advance seats. A locked Hourly Clock's start moves with the time, so the combat's rounds
  are not counted against it.
- **Under the secret roll** no rolled face reaches the world setting: the players' copy of a
  roll is sealed (no faces, no Complication), GMs get the faces in their own copy, and the
  public chat card says the dice were rolled in secret. After a reload a GM sees the seated
  dice without their rolled faces.
- An event marks the Daily face only when it names a Watch (`watch` on the event, its index
  or key); one without is a tab.

## Seams

What the 3D Tension Dice (#205) and the sound (#206) are built on, and what any other
renderer or sound set would use. Nothing here reads the store: a renderer listens to the
hooks and draws from their payloads. The suite's own dice register through this same slot
(`tension/dice-host.mjs`).

**Order.** The active GM's client decides a change and sends one batch (the beats and the state
they end on) to every other client, then writes the world setting. Every client plays the
batch's beats in order, one at a time; for each beat it updates the state the HUD draws, fires
the hook, then awaits the renderer's method (`cleared` is the other way round: the renderer's
`clear` first, with the dice still drawn, then the clock empties and the hook fires). A Clearing is `seat` (the sixth, `heavy`) →
`roll` → `settled` → `cleared`. A Risky call is `roll` → `settled`. A Complication's Severity is a
batch of its own once those dice are at rest: `severity` (thrown at once), or `pending` and,
when someone presses, `pending` (null) → `severity`. A reload or a late
join draws the setting as it stands and plays nothing. Between two dice seated by one advance
the controller waits `TN_TIMING.seatGap` for the 2D fallback; a renderer that draws its own
dice (`drawsDice`) keeps its own beat there, and the controller does not add to it.

**Hooks** (`TENSION_HOOKS` in `tension/const.mjs`; `Hooks.callAll` on every client):

| Hook | When | Payload |
| --- | --- | --- |
| `gluniverse.tension.seat` | a die seats | `{ clock, socket, face, heavy }`: `clock` "hourly"/"daily", `socket` 0–5, `face` 1–6 or null, `heavy` for the sixth |
| `gluniverse.tension.roll` | dice are thrown | `{ id, kind, call, clock, count, faces, ones, complication, sealed, truth }`: `kind` risky / dangerous / clearing / single (one die off an empty clock, not kept), `call` risky / dangerous / clearing; under the secret roll a player's copy has `sealed: true` and null `faces`, `ones`, `complication` |
| `gluniverse.tension.settled` | the thrown dice are at rest (after the renderer's `roll` resolves) | the same as `roll` |
| `gluniverse.tension.cleared` | a clock empties (after a Clearing, or let go) | `{ clock }` |
| `gluniverse.tension.takeback` | the GM took the last die back | `{ clock, socket }` |
| `gluniverse.tension.lock` | a combat locked or released the clock on this client | `{ locked }` |
| `gluniverse.tension.clock` | the Active Clock changed | `{ active }` |
| `gluniverse.tension.pending` | a Complication starts or stops waiting for a hand (GM rolls / a player rolls) | `{ pending }`: `{ id, roll, call, clock, scene, mode, roller }` or null |
| `gluniverse.tension.severity` | a Complication's Severity is thrown | `{ id, roll, call, clock, by, faces, total, row, hostility, base, severity, encounter, worse, draw, truth }`: `faces` the 2d6, `severity` trivial / minor / moderate / major (shown as Severe), `encounter` none / veryEasy / easy / average, `draw` `{ table, name, desc }` or null; never sent to a sealed viewer |

**The renderer slot** (`tension/renderer.mjs`; also on the feature's API,
`game.modules.get("gluniverse-foundry-modules").api.features["clocks-tension"].registerTensionRenderer`):

```js
registerTensionRenderer({
  drawsDice: true,              // the HUD stops drawing its 2D die glyphs (it keeps the Sockets)
  seat(evt, ctx),               // evt = the seat payload; may return a Promise
  roll(roll, ctx),              // the roll payload; resolve when the dice are at rest
  clear(evt, ctx),              // { clock }; the dice are still drawn until it resolves
  takeback(evt, ctx),           // { clock, socket }
  clock(evt, ctx),              // { from, to, swap() }: call swap() to put the new face on;
                                // the controller calls it after the beat if the renderer did not
  severity(sev, ctx),           // the severity payload; resolve when it has been read
  lock(locked, ctx)
});
```

A method left out falls back to the HUD's 2D one. `ctx` is `{ dial, center(), socketPoint(k),
view, truth, drawsDice }`: `dial` the dial's element (null while the HUD is closed on that
client), `socketPoint(k)` a Socket's centre and compass angle in client px, `view` the view
model the HUD draws (`model.mjs` `viewFor`), `truth` whether this client sees faces. The faces
a die lands on are always the payload's; a renderer only decides how it gets there. The GM's
chat line waits for `roll` to resolve on the GM's client.

## Sound

Eight sounds (`assets/tension-clock/sounds/`, `TN_SOUNDS`), credited in that folder's
`CREDITS.md`. The four a die lands on (`seat`, `seat-heavy`, `safe`, `one`) and the
Severity's reveal (`omen`, a dark gong) are dark cinematic hits from the Boombox library, as Stream Pacer's cues are, because time passing
and every throw mean things are getting worse; the dice and the Clearing's swell were
made with earshot. No Freesound, no Epidemic Sound.

`tension/sound.mjs` plays them through Foundry's audio on the interface channel, on this
client only. Nothing is broadcast: every client plays its own from the same beats it draws,
so a sound cannot arrive from another screen out of step with the dice on this one.

| When | Sound |
| --- | --- |
| a die's `CONTACT` in its Socket | `seat`; the sixth, `seat-heavy` |
| a Clearing's `PLAN` | `fill`, scheduled so its peak (0.91 s into the file) meets the throw |
| a Clearing's `THROW` | `throw` |
| a Risky or Dangerous roll, or one die off an empty clock, starts | `roll` |
| `SETTLED` | `one` if a 1 came up, else `safe`; nothing on a sealed roll, which would give the verdict away |
| a Severity's `THROW`, then its `SETTLED` | `roll`, then `omen` as the Severity slams in |

With the 2D fallback the same sounds come from its beats (the seat's hit lands with the die;
a Clearing is `throw` and the verdict, with no fill). Nothing sounds on a reload or a state
drawn as it stands, on a move that was flushed (its events land at once), on a clock hidden
from this viewer, or before the page's first gesture (Foundry holds audio until then, and a
held play would land late, on top of everything after it).

One client setting, `tension.volume` (Control Center → Tension Clock → Sound volume, 0 to 1,
0.6 by default): 0 is silent and asks nothing of the audio engine. Foundry's own Interface
volume scales it too. The files are fetched once, when the HUD comes up with the clock on.

## Delving's resources

Delve resources become Resource Trackers pools by a one-time, idempotent conversion
that leaves an empty world alone. The GM rolls them by hand (ADR 0017).

## Names

The clock keeps prefixes of its own inside `clocks-tracker`: settings `tension.`, i18n
`GLTN.*` (`lang/tension-clock.en.json`), CSS and keyframes `gltn-`, assets
`assets/tension-clock/`. They are not `tc.`/`gltc-`, which read too close to the time
engine's `ct.`/`glct-`. Its switch is a sub-feature of the time tracker; it needs the
HUD and does nothing in a world that does not track time.

## Order of work

1. The day: six centred Watches, Light, the tint, the Watch names editor, migration.
2. Delving removed; its resources converted to tracker pools.
3. Drafts: the HUD in both shapes, the four die directions. Done; picked above.
4. The HUD remade with the Tension Clock.
5. The 3D Tension Dice: drop, seat, Clearing.
6. Sound.

All six are done. Steps 1 and 2 did not depend on the look.

## Later

From the research behind this doc: dice faces that say *what* went wrong
(Necropraxis's overloaded encounter die); dice in the party's favour that cancel tension
dice (Errant); a single die that grows d4 → d20 (Prismatic Wasteland's Alarm Die);
tension as the GM's visible ammunition (Cortex's Doom Pool, Daggerheart's Fear). Angry's
own Adventure Complication system, still unreleased, may replace the Severity tables.
