# GLUniverse Suite

One Foundry VTT package of toggleable features for live-streamed tabletop play. This
glossary holds the table-facing language; `CLAUDE.md` holds the engineering words
(feature, adapter, shed order, budget, look).

## Tension Clock

After The Angry GM's Tension Clock (2026), which replaced his Tension Pool.

**Tension Clock**:
A six-segment clock that fills with Tension Dice as the party spends time, standing for
mounting danger; rolled when full, it may bring a Complication. Part of the time
tracker: its HUD is the clock, on every screen.
_Avoid_: Tension Pool (Angry's older, simpler variant), doom pool, Vessel

**Hour Clock**:
The Tension Clock at dungeon scale: six segments of ten minutes, one hour. It starts empty
when it becomes the Active Clock and after its Clearing, and its dice are always the
stretches passed since that start, whichever way the time moves.
_Avoid_: Hourly Clock, delve clock, turn clock, Delve

**Day Clock**:
The Tension Clock at campaign scale: its six segments are the Watches of a day, and its
dice are the Watches passed since Dawn.
_Avoid_: Daily Clock, campaign clock, day tracker

**Active Clock**:
Whichever of the Hour or Day Clock is in play, chosen by the GM with a default per
scene. There is only ever one.
_Avoid_: delving mode (removed)

**Full Clock**:
A Tension Clock with all six Tension Dice seated, waiting for the GM to call its
Clearing. More time passing adds nothing to it.
_Avoid_: filled pool

**Watch**:
One of the six four-hour parts of the in-game day, in order from Dawn (04:00): Dawn,
Morning, Afternoon, Dusk, Night, Midnight; the Day Clock's segments. Each has a Light,
two Watches to each Light.
_Avoid_: shift (the old quarter-day), phase, period

**Light**:
How lit a Watch is: Daylight, Twilight or Darkness.
_Avoid_: light level, visibility

**Socket**:
The place on the Tension Clock's rim beside a segment where its Tension Die seats.
_Avoid_: slot, space

**Tension Die**:
One d6 seated in a Socket; there are never more than six. Dice leave the clock only by
being rolled, or when the time they stood for is rewound.
_Avoid_: token, pip

## The GM's calls

**Time Passes**:
The GM's call for a time-consuming action: one Tension Die seats in the next Socket. The
sixth makes a Full Clock.
_Avoid_: add die, tick

**Risky**:
The GM's call for a risky action: the seated dice are rolled and put back. With an empty
clock a single die is rolled and not kept.
_Avoid_: Reckless (Angry's older word), risk roll

**Dangerous**:
A Risky call for an action worse than risky: rolled the same way, but a Complication it
brings is one step more severe.

**Clearing**:
The roll of a Full Clock, made when the GM calls it: all six Tension Dice are lifted out
and rolled on every screen, and the clock starts again empty. A full clock is never
rolled any other way.
_Avoid_: Roll of the Pool, full roll, roll to clear

**Complication**:
What any 1 on a rolled Tension Die brings: something approaching that will make the
party's situation worse, landing when the GM chooses. It never changes the result of the
action that caused the roll.
_Avoid_: encounter, event, trigger

**Severity**:
How bad a Complication is: Trivial, Minor, Moderate or Severe (stored as `major`). Rolled
on 2d6 against the region's Hostility, Angry's Basic Adventure Complication Table; a
Dangerous action takes the next band up.
_Avoid_: tier, level, intensity roll

**Hostility**:
How dangerous a region is: Not so hostile, Normal or Highly hostile. It picks the column a
Severity's 2d6 is read on. The world has one, and a scene may set its own.
_Avoid_: intensity, danger level

**Secret roll**:
Angry's way of rolling the Tension Dice: every screen sees the dice thrown, but only the
GM sees the faces and whether a Complication came. Off, every roll is open.
_Avoid_: blind roll, hidden roll

## Chat Cards

The suite's own look for every message in the PF2e chat log. Not to be confused with the
stream's Roll Cards, which are drawn on the stream overlay.

**Chat Card**:
One message in the chat log as Chat Cards draws it: an ink plate with a header, a body and
the time and delete controls in its corner.
_Avoid_: chat message (Foundry's word for the stored thing), roll card (the stream's)

**Roll Cards**:
The stream overlay's cards for rolls, chat lines and status changes, drawn from the stored message:
a strip whose hero is a Plate, with a Target Row under it for each creature the roll was aimed
at. A Roll Card says what the stream login's Chat Card says, never more.
_Avoid_: chat cards

**Degree**:
The outcome of a check: Critical Success, Success, Failure or Critical Failure. Said in words
on the check's stamp, beside its total, and shown only to viewers allowed to see it.
_Avoid_: result, outcome, DoS

**Decisive Modifier**:
A situational modifier (circumstance, status or untyped, such as the multiple attack penalty or
off-guard) on either side of a check (the roller's, or the DC's it was rolled against) that,
taken away on its own, would have given the check a different Degree. Ability, proficiency and
item modifiers are never decisive: they are the creature's standing numbers, and so is
pf2e-flatten's untyped Flattened Level Proficiency. Shown only to a
viewer who may see the check's margin, since naming one tells how close the roll was.
_Avoid_: significant modifier, modifier that mattered, essential modifier

**Plate**:
The filled ground a Chat Card's or Roll Card's hero value stands on, so it reads first: a check's stamp in
its Degree's colour, a damage total on paper (gold for a critical, green for healing), a roll
with no Degree on steel.
_Avoid_: badge, pill, chip (a chip is a damage type)

**Merged damage**:
One damage message made from two of one creature's damage rolls against the same targets,
with one instance per damage type, so a resistance or weakness applies once (Double Slice,
Flurry of Blows). Split gives the two rolls back.
_Avoid_: combined roll, injected damage (Toolbelt's other action)

**Target Row**:
One line on a Chat Card or a Roll Card for one creature the roll was aimed at, with that
creature's Degree and, on damage, what it takes (and, on a Chat Card, the button to apply it).
_Avoid_: target line (that is the canvas's targeting line), target chip

**Turn Group**:
Consecutive Chat Cards from one speaker in one turn, drawn under a single header and joined
by a spine: a Strike, its damage and the saves it caused.
_Avoid_: thread, merged messages (that is Merged damage), stack

## Theatre

Theatre of the mind on an ordinary Foundry scene: the GM cuts between pictures with a
full-screen transition, and tokens, the camera and everything else on the scene keep working.

**Reel**:
The ordered list of Shots a scene carries, grouped in folders; folder order is play order.
A scene has a Reel once the GM starts Theatre on it, and stopping Theatre gives the scene back
its own background.
_Avoid_: Theatre scene (there is no special scene any more), shot list, filmstrip (the old panel)

**Shot**:
One entry in a Reel: a picture (image or video) with its title card (eyebrow, title,
subtitle), its transition, its typeface and hold, its focus point, the GM's notes, and
optionally a Stage light.
_Avoid_: slide, frame (the old fixed 16:9 frame is gone)

**Focus point**:
The point of a Shot's picture kept in view wherever the picture is cropped: behind the Stage
cast, and in the stream's Shot framing.
_Avoid_: crop, centre

**Cut**:
Putting a Shot on air: the scene's background becomes the Shot's picture behind a
full-screen transition that every player sees over their whole screen, interface included.
_Avoid_: scene change (the players never change scene), switch

**Surround**:
What a scene shows around a Shot's picture: near-black, carrying the picture's own hue.
_Avoid_: backdrop (the old blurred fill around a fitted frame, removed), letterbox

**Hold**:
Taking the Shot off air without putting another on: the first half of a transition plays
out and the screen rests in Limbo until the GM cuts to a Shot or Returns. A Hold is
pressed on the spot (the GM may type a line onto Limbo while it rests), or prepared.
_Avoid_: black, blackout, interlude (all replaced by Hold)

**Prepared Hold**:
A Hold placed in the Reel like a Shot, with its own line ("Three days later") and optionally
its own Stage light, so playing the Reel in order walks into Limbo and out again.
_Avoid_: interlude, text card

**Limbo**:
The living dark a Hold rests in: near-black, slowly moving, faintly lit in the hue of the
Shot that was left, with an optional single line of type. Never flat black. A Stage cast
on stage stays in Limbo, lit by the Limbo light: a dark room with one faint rim in that hue.
_Avoid_: black screen, void card

**Return**:
Leaving Limbo back into the Shot that was on air before the Hold.

**Shot framing**:
How the stream login frames a Shot: the picture covers the broadcast, and stays put through
token moves and combat until the director takes the camera; every Cut frames again.
_Avoid_: camera lock (players' cameras are never locked)

**Theatre window**:
The GM's single Theatre panel, reached from one tool on every scene; Theatre is started and
stopped there. In play it is the Deck; expanded, it edits Shots and the scene's defaults.
_Avoid_: filmstrip, shot editor (the two old panels it replaced)

**Deck**:
The Theatre window in play: what is on air, the Reel as thumbnails, Go, Hold and Return.
Clicking a thumbnail cues it (only the GM sees it); Go puts the cued Shot on air. It
collapses to a single line.
_Avoid_: filmstrip, mixer

## Handouts

**Handout**:
A thing from the world of the game that somebody can hold: a letter, a map, a photograph, a
carved stone. It has pages, and each page a front and maybe a back.
_Avoid_: document, prop, journal

**Template**:
A kind of thing to type on (Wanted bill, Field order), with a few **variations** of its look.
A handout from **your own picture** has no words of its own.
_Avoid_: theme, preset

**Give** (a handout):
To put it in somebody's hands: **show everyone**, **slip it** to chosen players, or **leave
it on the map**. Before that it is **not given yet**, and no player's browser has it.
_Avoid_: share, send, reveal (Cutscene's word)

**Desk**:
Where what the party found lies, and beside it what is **just yours**. Anybody may move what
lies on the party's side.
_Avoid_: inventory, journal, board

**Hold** (a handout):
To have it up in front of you. Somebody who picked one up decides where it goes: the party's
Desk, their own, or back.

**Vault**:
The two files the GMs' browsers keep every handout in, in a folder players can't browse.
_Avoid_: library (Cutscene's), database

## Cutscene

A full-screen beat played over the scene to the players the GM chooses, then taken away
with the scene exactly as it was. Where Theatre changes the picture everyone plays on,
a Cutscene changes nothing: it is something a character sees.

**Cutscene**:
An ordered list of Panels, who sees it, and an optional sound cue, kept in the world's
library and prepared before the session.
_Avoid_: Shot, Reel, Cut (Theatre's words: they change the scene), slideshow

**Panel**:
One picture (image or video) of a Cutscene, with its length or Hold and its focus point.
Nothing is drawn over it: no caption, no camera move.
_Avoid_: slide, frame, Shot

**Hold** (of a Panel):
A Panel with no length: it stays up until the GM presses Next. Every new Panel holds,
because the GM narrates live.
_Avoid_: pause, wait

**Audience**:
Who sees a Cutscene: Everyone (every player), chosen players, and the Stream (the stream
login, which is only ever chosen on purpose). GMs are never in it; they get the Monitor.
_Avoid_: viewers, targets, recipients

**Vision**:
A Cutscene whose Audience is one player: what their character alone sees.
_Avoid_: private cutscene, whisper

**Run**:
One playing of a Cutscene to one Audience. There is only ever one; playing another ends it.
_Avoid_: session, instance

**Monitor**:
The GM's small live picture of exactly what the Audience sees, with Previous, Next, End and
who has it on screen. Watch blows it up to the GM's whole screen.
_Avoid_: preview window, remote

**Preview**:
A Run with no Audience, played on the GM's own screen only.
_Avoid_: test play, dry run

**Reveal**:
Playing a Cutscene again to another Audience after it ended: a Vision shown to everyone,
or to the Stream.
_Avoid_: share, broadcast

**Clear all screens**:
The panic button: takes every Cutscene off every screen in the world, whether or not this
GM still knows about the Run.
_Avoid_: stop all, kill

## Solo Monsters

One creature built to fight the whole party (docs/SOLO.md).

**Solo**:
A creature with a solo profile: a Break Gauge, weak points, states, recharges, phases and
legendary actions, run from its initiative rail card and the GM's Solo console.
_Avoid_: boss (the legacy Boss Creatures rule is a different thing), elite, mega-monster

**Break Gauge**:
The pips a solo loses to hits on its weak points; at 0 it is Broken. The rail's own gauge.
_Avoid_: Break Bar, stagger meter, poise

**Pip**:
One segment of the Break Gauge. One action or effect takes at most one, or two on a critical.
_Avoid_: point, notch, tick

**Weak Point**:
Something that takes a pip off: a damage type, an action, a condition, a Strike while a state
is on, or the GM's press. Shown to players as `?` until it is found.
_Avoid_: weakness (PF2e's word for extra damage), vulnerability

**Found**:
A weak point the party knows: hit once, revealed by the GM, or told through Recall Knowledge.
It stays found in later fights.
_Avoid_: discovered, unlocked

**Broken**:
The rail's guard break, reached at 0 pips: −2 AC and saves, resistances gone, and it loses its
place in the order. Its gauge refills when Broken ends.
_Avoid_: staggered, stunned (a PF2e condition)

**State**:
A switch on a solo that its abilities can set and a turn boundary can clear (Open Ribs). Public
states are tags on the rail.
_Avoid_: stance, posture (an importer phase), mode

**Recharge**:
The rounds an ability is out of use after it is used, rolled on its die.
_Avoid_: cooldown

**Phase**:
A one-way change a solo goes through at a Hit Point threshold or the GM's press (Second Bloom):
Speed, reach, recharge dice, gauge size, abilities. Undone only by Undo or Reset.
_Avoid_: stage, form, transformation

**Legendary Action**:
One of a pool of single actions a solo takes at the end of another creature's turn, on the GM's
press; the pool refreshes at the start of its turn.
_Avoid_: lair action, extra turn (that is Boss Creatures)

## PF2e Custom Statuses

**Custom Status**:
A named effect the GM creates for a creature, with a colored icon, an optional count
and rules that can change how the creature plays. A creature can start with one or
gain one from an ability.
_Avoid_: custom condition (PF2e has its own conditions), State (a Solo's switch)

**Status Library**:
The world's collection of reusable Custom Statuses. A change to a library entry
leaves existing abilities and statuses already in play unchanged.
_Avoid_: condition list, Solo profile

**Count**:
The current value of a Custom Status on one creature. A count can determine the
strength of a modifier and is independent of how long the status lasts.
_Avoid_: duration, rounds remaining

**Stacking Rule**:
How a counted Custom Status combines its current and incoming counts when a
creature receives it again. The choices are Add, Keep higher and Replace.
_Avoid_: modifier type

**Starting Status**:
A Custom Status a creature begins with as part of its stat block. Its starting
count is independent of the creature's current count during play.
_Avoid_: current status, permanent status
