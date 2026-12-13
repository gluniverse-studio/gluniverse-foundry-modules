# Stream Pacer

Table pacing for a GM running a live game, a stream or a long session. It answers
four questions on every screen at once: who wants to talk, what the GM is asking
for, how the room feels, and whether everyone is still okay.

## What players and the GM see

**The signal band** is a stack of lanes across the top of the screen. Each lane
is one thing the table needs to know right now, with running text, the people it
is about and the buttons that answer it. Highest priority first:

| Lane | Who sees it | What it says |
| --- | --- | --- |
| Safety | GM | Raised yellow and red lights, by name. A red the GM has not acknowledged frames the whole screen. |
| Check-in | GM and players | The GM asked how everyone is doing. Players answer with their lamp; the GM sees the tally. |
| Dire Peril | everyone not peril-exempt | The stakes are real. Opens with a full-screen splash. |
| Backstage note | GM and targeted players (never stream/exempt) | A live, off-stream GM text note (e.g. "Please resolve X within this scene"), sent to everyone or chosen players. |
| Call | everyone, loudest for the people asked | Wrap up, a countdown, or a ready check. A call can name players. |
| Hands | GM | The queue of raised hands, then holds ("Need time"). |
| Mine | a player | Your own hand or hold, and your place in line. |
| Campfire | everyone | A slow scene. Take your time. |

The first active lane **leads** with a still headline beside the dial.
On a countdown, the rim and digits update together from server time. The
segmented bottom edge drains continuously without crossing the controls.
The queue keeps a smaller dial. Active text pauses on hover and keyboard
focus and stays still at reduced and zero motion. Quiet calls show one
phrase. A calm room with no actions contracts to a short strip.

The lead keeps its size as it leaves. A calm lane stays small unless
everyone answered and the GM can move on. At narrow widths responses
move underneath the headline and the HUD clears the stack.

The lead arrives as one hard wipe with its light on the edge and its headline
rising out of it; a queue row only drops into its slot, and every lane opens and
closes its slot so the stack slides instead of jumping. A few moments are played
on the transition, never on arrival (a late joiner sees the state, not a
celebration of it): a tally that moves knocks its number, everyone answering
locks the faces in one after another, a countdown's clock knocks once a second
in its last ten, and time up lands as a hit. Every length is in `MOTION`.

The dial and its outer marks turn in opposite directions on a new lead.
One reflection travels along its top edge. Updating an existing tally leaves
the dial in place.

**The HUD** starts as a draggable command strip. GMs open Calls for
countdown presets and prompts, Table for the hand queue and spotlight marks,
Room for moods and check-ins, or the message icon for backstage notes. Only
one group opens at a time. Escape closes it and returns focus to its button.
Choosing a player’s message icon in Table opens a note addressed to that
player. Changes to the roster, switching groups and collapsing the HUD keep
the current draft.

Players have one-touch controls for hand and time, a desktop alert toggle
when supported and a row of named private safety responses when enabled.

**The Dire Peril splash** is the old feature's full-screen stage, with the old
beats and timing, set in the skin's `--sp-font` and shot like a film: a
letter-by-letter montage, then the two words slam in over a WebGL danger field
(crimson plasma with hot filaments, light rays and embers, a one-pixel hex
lattice, hairline shock rings and an anamorphic streak on both hits) with corner
brackets, running hazard text and an outline marquee in depth. The title is a
wide cut letter with a lit lip, closes a lens fringe as it lands, and pushes in
slower than its room. It lasts `TIMING.perilStage`; every beat is a CSS
keyframe laid out as a share of that one length, which `playPerilSplash` writes
as `--sp-peril-stage` and unmounts at. It never takes a click. Ending the peril
ends the splash at once. The field (`peril-field.js`) is a suite surface, built
only on a client that can see the splash, warmed at idle, and the first thing
the frame budget sheds (`SHED_ORDER`); each client can turn it off
(`sp.perilWebGLEnabled`), and without it the splash plays as CSS with its own
shockwave ring.

**Spotlight is marks, not time.** Click a player's row to mark that they had the
spotlight; mark twice for a big one; right-click to take one back. The row two
or more marks behind everyone else is tagged Quiet.

## Reaching a player who is not looking

The old feature drew its prompts and hoped. A player with the tab in the
background never saw a wrap-up. Now:

- When the window is not focused, the tab title flashes and, if the player turned
  desktop alerts on, a silent system notification shows the call.
- Every client reports its presence to the GMs (here, idle, away). The GM's call
  lane and HUD show who it reached: offline, away, idle, here, seen, or answered.
  A client marks a call seen after it has been visible and focused for 1.2 s; an
  answer to a ready check also counts. **Nudge unseen** knocks on exactly the
  people it has not reached.

## State, and why the reset works now

| Where | What |
| --- | --- |
| User flag `flags[SUITE_ID].spPacer` (undotted, written whole) | `{ status, at, seen, answer }`: hand, hold, what the player has seen and answered |
| World settings `sp.call`, `sp.mood`, `sp.spotlight` | The GM's call, the room's mood, the marks |
| Socket, with `recipients` | Presence, nudges, safety lights, check-ins, backstage notes |

Documents converge: a reload or a late join draws the real state rather than
whatever was broadcast while it was away, and a late joiner receives no alert
for anything older than 20 s. The old reset was a broadcast that missed anyone
not connected at that moment. Now the active GM alone resets the hands, holds,
call and mood when a scene is activated (`sp.resetOnSceneChange`), by writing
the documents every client reads. Marks only reset from the HUD, behind a confirm.

Hands and holds count only players who are online, so the GM is never offered
"Call on" for an empty chair. A disconnected player's flag stays stored and
comes back with them, silently.

## Backstage notes (off-stream)

When pacing calls are not enough during a live stream, the GM can send a short
free-text **Backstage note** from the Pacer HUD (or press `Alt+N`) to all
players or to specific chosen players. Notes appear on screen in the Signal Band
with seen/Got it reach tracking and nudge support, and clear automatically on
scene change (`sp.resetOnSceneChange`) or when the GM clicks Clear.

Notes are strictly off-stream: they are never written to a world setting, a User
flag, or Chat. They travel exclusively over the suite socket with server-filtered
`recipients` managed by `NoteDesk`, which is never constructed on any client
that is bars-exempt (`sp.exemptUsers`), safety-exempt (`sp.safetyExemptUsers`),
configured as GLUniverse Stream's capture login (`stream.streamUserId`), or
running in active Stream Mode (including tearing itself down if Stream Mode
activates mid-session).

## Safety

The traffic light is private. A light is never written to a document or setting,
both of which reach every client. It rides the socket to the active GMs who are
not safety-exempt, and a GM files it under the server-attested sender only.

The capture login is usually exempted from three things, separately: the band
and HUD (`sp.exemptUsers`), the Dire Peril splash (`sp.perilExemptUsers`, so a
stream can still show the splash while hiding the pacing), and the whole safety
tool (`sp.safetyExemptUsers`). A safety-exempt client never constructs the
`SafetyDesk`, so it draws no lamp, lane, frame or cue and is left out of every
recipient list. Exempting a real person from safety removes their way to signal
distress; both hints say so and the check holds them to it.

## Silent alerts

Pacer ships without audio files or playback. The legacy `sp.sound` and
`sp.volume` client keys remain registered and hidden for compatibility.

## What changed from the old feature

Removed: time-based spotlight tracking, the dossier card, the hand-raise sidebar,
the appearance and theme settings, the campfire's WebGL renderer, and the
pacer's own socket handler. The Dire Peril splash and its WebGL field were
brought back after the remake, in the skin's type. Kept and rebuilt: countdowns, wrap-up, ready
check, hand raise, Need time, campfire, Dire Peril with its GM-editable text, the
safety lights and check-in, and all three exemption lists. Added: named calls,
reach tracking and nudges, title flash and desktop alerts, spotlight
marks, keybindings (Alt+H raise hand, Alt+W wrap up, Alt+R ready check, and an
unbound End call), and quick-search entries.

Settings carried over from the standalone module by the suite's migration: the
four Dire Peril texts, the peril WebGL toggle, the default countdown, reset on scene change, the bars and
peril exemption lists, and the HUD position. Old appearance settings are left
behind on purpose: there is one look now (docs/adr/0003-stream-pacer-skin.md).

## Checking it

```bash
node tools/stream-pacer-check.mjs
node tools/clocks-pacer-motion-check.mjs
node tools/pacer-preview.mjs && node tools/preview-server.mjs
```

Then open `/.preview/pacer.html?scene=gm` (also `countdown`, `ready`, `player`,
`checkin`, `peril`, `calm`; add `&live=1` to watch lanes arrive one by one).
`moments` plays a 24 s GM session that runs every band moment once. `peril`
replays the splash on a loop; `&at=<ms>` freezes it at that moment instead. The motion
workshop's browser checks (`tools/templates/motion-preview.html`) cover the band's
lane order, countdown rim on skipped ticks and extensions, and the splash. Nothing here proves the socket round trip, presence
or the desktop notification; those need a session with a second login.
