# Tension Clock and the time tracker remake

The time tracker (`clocks-tracker`) is remade around The Angry GM's Tension Clock
([Part II](https://theangrygm.com/time-2-tension-clock/),
[Part III](https://theangrygm.com/time-iii-using-tension-clocks/), 2026), which replaced
his Tension Pool ([Definitive, Final Guide](https://theangrygm.com/definitive-tension-pool/),
2021). The HUD *is* the clock: its six segments are the Active Clock's six parts, each
with a Socket where a Tension Die seats. The dice are 3D and meant to be felt; the HUD is
crisp Ink and Signal. Vocabulary: `GLOSSARY.md`, "Tension Clock". Decisions:
ADR 0015 (the dice throw themselves), 0016 (six Watches), 0017 (Delving removed).

Status: designed and the look picked (2026-11-29); steps 1 and 2 done. Research:
`docs/research/tension-mechanics.md`.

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
| **Dangerous** | As Risky; a Complication it brings is one Severity worse. |
| **Clearing** | Forced by the sixth die: all six are lifted out, thrown on every screen, and the clock starts again empty. Never skipped. |

- **Time is the only truth.** Time Passes *is* a time advance, and every other advance
  (the step buttons, set time, a rest from another module) seats dice: one per stretch
  on the Hourly Clock, one per Watch boundary on the Daily Clock. However large, one
  advance causes at most one Clearing; dice beyond it are dropped.
- Any 1 is a **Complication**, approaching: it lands when the GM chooses and never
  changes the result of the action that caused the roll. Severity is Trivial, Minor,
  Moderate or Major.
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
- **Complications**: every screen calls *Complication* and lights the 1s. The GM alone
  gets the result of a linked RollTable, one per Severity (world defaults, overridable
  per scene); with none linked the GM narrates.
- **Chat**: after the dice settle, one public line records the roll (how many dice,
  *Complication* or *Safe, for now*); the RollTable result is whispered to the GM. The
  line is off by default on the stream overlay, which already shows the throw.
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
the sixth segment is ominous; players never read a number. On the Daily face only the
rim warms, so each segment keeps showing its Watch's Light. Hex Flower weather, its
shader looks and the weather window stay, moved and restyled into the new HUD.
Delving's strip, atmosphere and turn card are gone (ADR 0017).

The scene tint follows Light, and the two Twilights differ: Dawn is cool (blue-grey),
Dusk warm (amber), Midnight deep blue, Daylight clear.

## The Tension Dice

3D, in a 2D HUD (ADR 0015): three.js from `scripts/vendor/three`, Rapier physics
vendored, no Dice So Nice. A die drops into its Socket, bounces and seats. For a
Clearing the dice leap out of the HUD and are thrown across the middle of the screen,
settle on their faces (remapped after a hidden pre-run to the GM's result), the 1s
light and the call-out lands. A 1 at rest never looks lit.

The look is **dark resin with a lit core** (the drafts' "resin v2"); a 1 glows red from
inside. Machined metal is the fallback if resin does not hold up inside Foundry.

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

## Sound

A die seating, the fill, a throw and a 1 each have a sound, with one volume setting per
client. The repository is public, so every sound is CC0 (Freesound) or built with
earshot, and credited. No Epidemic Sound.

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

Steps 1 and 2 do not depend on the look.

## Later

From the research behind this doc: dice faces that say *what* went wrong
(Necropraxis's overloaded encounter die); dice in the party's favour that cancel tension
dice (Errant); a single die that grows d4 → d20 (Prismatic Wasteland's Alarm Die);
tension as the GM's visible ammunition (Cortex's Doom Pool, Daggerheart's Fear). Angry's
own Adventure Complication system, still unreleased, may replace the Severity tables.
