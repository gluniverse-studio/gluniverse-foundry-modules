# Theatre

Theatre of the mind on any scene. The GM keeps a **Reel** on the scene: an
ordered list of **Shots** (an image or video with an eyebrow, a title and a
subtitle) and **Prepared Holds** (a line of text for Limbo). A **Cut** makes a
Shot's picture the scene's own background, under a full-screen cinematic
transition and a typographic title. A **Hold** rests the screen in **Limbo**, a
living dark, between pictures. The players never leave the scene, and the scene
stays a scene: tokens, drawings, notes, rulers and everyone's camera keep
working on top of the picture.

Feature id `theatre`, settings and flags `th.`, i18n `GLTH.*`, CSS `glth-`.
The words are in `GLOSSARY.md` (Theatre); the decision is
`docs/adr/0028-theatre-cuts-the-scene-background.md`.

## Starting and stopping

One scene-control tool, **Theatre** (the suite's group, GM only, on every
scene), opens the **Theatre window**. On a scene without Theatre it offers
**Start Theatre here**:

- the picture the scene already shows becomes Shot 1, untitled and on air, so
  nothing changes on screen and Previous can always come back to it;
- the grid goes off and token vision goes off (a painting is not a map);
- the scene keeps its size until the first Cut;
- everything Start changed is kept in `th.restore`.

**Stop** gives the scene back exactly as Start found it (background, colour,
size, padding, grid, token vision) and keeps the Reel for the next Start. Stage's
light stops drawing a Shot's picture (or Limbo) and keeps its dials.

| Flag         | Holds |
|--------------|-------|
| `th.enabled` | Theatre runs on this scene |
| `th.shots`   | the Reel, stored in play order (`model.mjs`): Shots and Prepared Holds |
| `th.folders` | the ordered folder list: `{ id, name, color }` |
| `th.config`  | the Reel's defaults: style, face (`null` = the GM's default), hold, corner tag (`v: 3`) |
| `th.state`   | the Shot on air or the Limbo resting, the last cue, and the cue whose picture is drawn |
| `th.restore` | what Start changed |

Every normaliser in `model.mjs` is total. Foundry merges a flag update, so a key
an entry lacked would otherwise survive the write; the store writes every map
as a forced replacement and reads it back off the document. Nothing but
`store.mjs` and `scene-setup.mjs` writes the scene.

## A Cut

At full motion the compass and its inner dial counter-rotate behind a level ink
band. Fine horizontal rules cross the band for a few frames and leave the title
still. The chapter and wipe use the left and right ends of the band as
anchors. Cut uses a smaller type stamp, and Credits builds the type one
grapheme at a time. Reduced motion fades in the settled lettering. None removes
the timed reveal. Every style keeps the GM's chosen typeface and title hold.

A Cut lays the scene out for the Shot (`layout.mjs`, `scene-setup.mjs`
`writeShotLayout`): the picture as the background, at one fixed scale
(`LAYOUT.area`, about 3840 × 2160 in area, keeping the picture's aspect), padded,
on its **Surround** — a near-black in the picture's own hue (OKLab lightness
`SURROUND.lightness`), so the padding reads as the picture's dark, not as a hole.
A picture that cannot be measured still goes up, at the scene's size, on the
plain fallback Surround.

Changing the background redraws Foundry's whole canvas, which is a flash and a
stall on every client. So a Cut is two halves around a **cover**
(`timeline.mjs`):

| Style    | Out-half covers with        | In-half reveals by |
|----------|-----------------------------|--------------------|
| centre   | a dip to black              | black lifting, opening compass and centred title |
| credits  | letterbox bars closing      | bars opening onto the new picture, typed title in the lower bar |
| chapter  | a still of the view         | the still easing back and dissolving, chapter title lower left |
| wipe     | a still of the view         | a soft horizontal wipe, title rising upper right |
| cut      | a still of the view         | a near-instant fade, centred title |

The still is a freeze-frame of each client's own canvas, captured in the same
task the canvas renders (`main.mjs` `captureView`), so a still style still shows
every client its own view of the scene going by. A client that cannot capture
one dips to black instead. From Limbo, Limbo is already the cover.

The protocol (`store.mjs`, `main.mjs`):

1. The GM writes `th.state` once: the Shot on air, a cue stamped
   `at = serverTime + TIMING.cueLead`, and Stage's light in the same update with
   the relight timing in the update options. `cue.draws` says whether the
   picture changes.
2. Every client plays the out-half from `at` (a client more than
   `TIMING.lateGrace` late settles instead).
3. At the cover time the GM lays the scene out, then writes
   `th.state.drawn = seq`. A picture that cannot be loaded is still marked drawn,
   so no client waits for it.
4. Each client reveals only once the cue is drawn, its own canvas is ready and
   not loading, and its cover has landed; a safety timer reveals anyway after
   two load timeouts. The view is put on the Shot about its focus point first
   (`coverView`), then the in-half plays.

The relight is pinned to the clock, not to any client's redraw, and lands
behind the cover (`outHalf().relight`). Nothing rests over the scene after a
half: no letterbox, no black. The corner tag (the Shot's title, top left) is
the one thing that stays, when the Reel turns it on.

## Holds and Limbo

**Hold** rests the screen in Limbo: the out-half of the Shot on air plays (or
the Prepared Hold's own style), then Limbo is revealed. Limbo is a living dark:
smoke banks drifting in the departed Shot's hue (`layout.mjs` `limboHue`),
two planes of dust, a thin horizon, grain, a vignette and optionally a **line**
set centred in the Reel's typeface
in its quieter companion voice, easing in once Limbo is uncovered. It sits under
Foundry's UI, so the table can still chat, and under Stage's cast. The line
sits above the cast. Quiet motion tiers hold the air and grain still.

- An **ad-hoc Hold** (the Hold button, or the Hold key on a Shot) holds on the
  spot with no line. The GM can type a line live; it is committed on Enter and
  crossfades in.
- A **Prepared Hold** is an entry of the Reel with its own line, style and
  optionally its own Stage light. Playing it holds with its style; going from one
  Hold to another keeps Limbo and crossfades the line.
- **Return** goes back to the Shot that was on air before the Hold. Leaving
  Limbo plays only the in-half: Limbo is the cover.

The scene's background never changes during a Hold, so Return to the same Shot
does not redraw.

## Stage

Theatre reaches Stage only through its feature api (`stage-bridge.mjs`), and
only while Stage is enabled. On a Shot the light carries the Shot's picture and
focus point, so Stage draws what the table was looking at behind the cast. In
Limbo the light carries `limbo: "#rrggbb"` and no picture: Stage draws no
backdrop, so Limbo shows through behind the cast, lit by Stage's built-in Limbo
room (one rim lamp in Limbo's hue, `LIMBO_DIALS`); a Prepared Hold may carry its
own dials. The cast stays on stage through a Hold. While the stage is up it owns
the screen; Theatre's overlay (titles, black, bars) sits above it, Theatre's
cover (the still and Limbo) below it. See docs/STAGE.md.

## The stream

The stream login holds the **Shot framing**: the on-air Shot filling the screen
about its focus point (`coverView`), and an auto-reframe (a token moving, a
turn) puts it back there instead of chasing tokens. A director who takes the
camera (an explicit reframe) releases the hold until the next cue; every Cut or
Hold frames the Shot again. Players and the GM keep a free camera; a Cut frames
their view once, after the redraw. Stream never imports Theatre: the guard in
`stream/camera/controller.js` reads the registry and the scene flags.

## The Theatre window

One window (`apps/window.mjs`, its pure view `apps/window-view.mjs`), floating,
draggable and remembered per client.

- **Start**: on a scene without Theatre, the one button that starts it.
- **The Deck** shows the live frame on the left in red and the cued frame on
  the right in green. **Go** sits between them, moving under them in a narrow
  window. The GM's notes only occupy space when the cue has notes. Search and
  folder filters sit directly above the filmstrip. Click to cue. **Go**, Enter
  or a double-click airs it. A one-off transition beside Go overrides the
  entry's style for that Cut only. **Hold** / **Return**, the live line field
  while in Limbo, and search over titles, lines, notes, file names and folders.
  The Deck collapses to one line (on air, cued, Go).
- **Edit**: the Reel and one entry's form (picture, titles, line, style, face,
  hold, focus point, Stage light, notes), folders, drag to reorder, and the
  Reel's defaults. Save writes the entry through the store.

Without the window: **PageDown** / **PageUp** play the next or previous entry
directly; the Hold, Return, title-again and window keys are unbound by default.
A play key does nothing outside a running Theatre, so PageDown keeps its usual
meaning elsewhere. **Ctrl+K** finds any entry: Go airs it, Cue lines it up in
the Deck, Edit opens it in the window.

## Older worlds

A scene saved by the build before ADR 0028 is moved once, by the active GM, when
its canvas attaches (`scene-setup.mjs` `migrateScene`): interlude Shots become
Prepared Holds with their title as the line; the treatment, shake and resting
letterbox are dropped; Frame mode goes (a Frame scene is laid out the new way at
its next Cut); a stored Black becomes Limbo left from the Shot it hid. The
normalisers read every old shape the same way before the move lands, so nothing
plays wrong in between.

## Checks and previews

```bash
node tools/theatre-check.mjs
node tools/theatre-preview.mjs && node tools/preview-server.mjs   # /.preview/theatre.html
node tools/theatre-apps-preview.mjs                                # /.preview/theatre-apps.html
```

The player preview drives the shipped overlay and cover over a stand-in board
(`scene=cut|hold|return|limbo|rest`, `style`, `t`, `face`, `tag=1`, `stage=1`,
`ui=1`, `line=`). Neither proves Foundry's redraw, the still capture or the
camera: those need a live session.
