# 0031 · A Cutscene plays over the scene, to an audience, and changes nothing

Status: accepted (2026-12-08). Asked for while preparing Aegis Fallen S02E25.
Design reviewed by Fable before the build (studio rule: design is Fable's call);
its must-change list is folded in below.

## Context

Theatre (ADR 0028) cuts a picture into the scene's own background for everyone.
The table needs two things it cannot do:

- **A Vision**: one player sees what their character sees (Reaper: golden chains
  pulling the souls of the dead up over a ruined station) while everyone else
  keeps playing on the scene. Later the GM may show it to everyone, or to the
  stream.
- **A short cinematic beat**: the party crests a ridge and sees the Thumper.
  One to four stills, letterbox bars, a slow push or pan, a caption per panel,
  then back to the live scene with tokens, background and camera untouched.

## Decision

**A separate feature, `cutscene` (`cut.`, `GLCUT.*`, `glcut-`).** It never writes
the scene, a token, the camera or Stage. It is a full-screen overlay mounted on
the clients of the Audience and taken away again.

**The library is a world setting** (`cut.library`), read and written only
through `store.mjs` with total normalisers. A Cutscene is prepared before the
session on any GM's machine and played from another. Every Foundry document
and world setting reaches every client, so the library is not a secrecy
boundary: a player who opens the console can read it. What is enforced is
the Run: its pictures, captions and sound travel on the suite socket with
`recipients`, which the server filters. A player outside the Audience gets no
message about a Run at all, not even that one exists. Players get the Run
without the audience list; GMs get it with the list, for the Monitor.

Considered and rejected: journal pages and document flags (they reach every
client as well, and a builder over journal sheets is slower to prepare); a
client setting (prepping on one machine and playing on another breaks).

**The Run lives in memory and keeps its own time.** A Run is `{ panels, index,
at }`, where `at` is the server time the panel began. Every client turns that
into the panel on screen (`model.mjs` `clockAt`): timed panels advance on their
own, a Hold waits for the GM, and a timed last panel ends the Run. A client that
loads late asks the GMs (`ask`) and lands on the right panel at the right
camera position. Steps carry an absolute index, so two GMs pressing Next is
last-write-wins, never a double step.

**Authority is `seesTruth`, never `isGM`.** The stream login holds GM rights and
is watched by the players. It is only ever Audience, chosen by its own Stream
switch. It never gets the Monitor, never answers `ask`, and its messages are
never honoured. run, step and end are honoured only from a server-attested
truth GM.

**Safety nets.** These are for a four-hour live stream, where each failure
below would show:
- The GM who starts a Run keeps it in `sessionStorage` and sends it again after
  a reload. Without that, a Hold would sit on a player's screen with no one
  left to press Next.
- An audience client ends its own overlay once no truth GM has been online for
  20 s.
- **Clear all screens** (`end { all }`, the builder's footer and a key) clears
  every screen in the world, whether or not a Run is known.
- Starting a Run ends the one playing, on its own recipients, first.
- Each audience client acknowledges the Run once panel 1 has decoded, so the
  Monitor can show who actually has it on screen.

**Defaults lean safe.** A new Cutscene reaches nobody; Play is disabled until
the GM chooses. A new Panel is a Hold: the GM narrates live, and a Vision
that ends mid-sentence is the worst failure. Stream is amber whenever it is
chosen.

**The overlay swallows input.** The pointer, the wheel and (on a player's
screen) Foundry's keys stop at the overlay. Otherwise a player would drag a
token they cannot see. The Monitor says that dialogs and roll prompts are
hidden from the Audience while a Run plays.

**Look: Ink and Signal, no hue.** DESIGN.md says new work uses Ink and Signal;
Etched Glass is legacy. The skin aliases `--gl-is-*` as `--glcut-*` on the
feature's own roots (ADR 0012) and writes nothing on `:root`.
- **The frame (Endfield).** A 2.39:1 scope between film-black bars, each
  `max(7cqh, (100cqh − 100cqw/2.39)/2)`.
- **The caption is split.** A full caption does not fit the bar (138 px at
  1080p). The eyebrow on a paper tab cut at 115° and the title (800 weight,
  `clamp(28px, 3.4cqw, 64px)`) sit on the picture, lower left, over a
  film-black shade. The line sits in the bottom bar in paper, 500 weight,
  `clamp(16px, 1.15cqw, 24px)`, because dim text dies in stream compression.
- **No UI on the film.** The panel clock lives on the Monitor, never on the
  Audience's screen.
- **Container units only.** Every length is a container unit of the overlay's
  root, never vh/vw. The Monitor mounts the same player in a 1920×1080 box
  scaled down, so its miniature is the Audience's frame, not a lookalike.

**Motion (P3R): one hard gesture, repeated.** A slab train crosses the frame on
the 115° cut, leaning like the brand's tags: a paper wedge leads and film black
follows. The next picture is revealed in its wake. The same gesture is used:
- on open: bars slam in (240 ms, the bottom 40 ms after the top), then 80 ms of
  black, then a 520 ms wipe;
- between panels: a 400 ms wipe, mirrored for a step back;
- on close: in reverse, taking the picture away to the live scene (400 ms),
  then the bars retract.

The caption's tab slashes in, and the title slides 24 px with no overshoot. The
camera is linear and never settles:
- push: 1.04 → 1.10 over a timed panel;
- a Hold keeps pushing at 0.4 %/s up to 1.18;
- pan: ±3 % at 1.10, clamped by the focus point so no edge ever shows.

Every duration is `TIMING` × the motion scale. As the repo rules require,
the OS reduced-motion preference is not read.

**Stacking.** `#glcut-overlay` is at z 100002. That puts it over Theatre's live
overlay, Combat Intro and Insight (the splash band), Foundry's windows, the
stream overlay (100000: roll cards must not sit on a Vision) and the crit cut-in
(100001: a crit during a cutscene is hidden on purpose). The Monitor is at
100003, so a GM watching full screen keeps the transport. On the capture
page the overlay is mounted on `body` and is not in stream's hidden list, so it
renders there when the Stream is chosen.

## Consequences

- A Vision is private on the wire and not in storage, and the docs say so.
- Video panels play muted and looped, with no camera move. A per-Cutscene sound
  cue plays once on each audience client (Foundry's AudioHelper, local only).
- Choosing an audience by actor is reserved in the model (`audience.actors`,
  resolved to the actor's player owners). v1's builder chooses players by a chip
  labelled with their character.
- Not in v1: drag-reorder (◀ ▶ buttons instead), a player skip, a quick "show
  this picture" from the file browser, a pull-out move.
- `tools/cutscene-check.mjs` pins all of the above that can fail silently.
