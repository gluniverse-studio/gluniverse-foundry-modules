# Cutscene

Full-screen cutscenes played over the scene to the players the GM chooses. A
**Vision** is shown to one player while everyone else keeps playing. A short
**cinematic beat** is shown to the whole table. Either way the scene is left
exactly as it was: tokens, the background, everyone's camera and Stage are
never touched.

Feature id `cutscene`, settings `cut.`, i18n `GLCUT.*`, CSS `glcut-`. The words
are in `GLOSSARY.md` (Cutscene). The decision is
`docs/adr/0031-cutscene-plays-over-the-scene.md`.

## For the GM

**Cutscenes** in the suite's scene-control group (GMs only) opens the builder.
The Ctrl+K palette also lists every Cutscene: Enter plays it, Shift+Enter
previews it, Ctrl+Enter opens it.

### Preparing one

1. **New**, then name it.
2. **Who sees it**:
   - Everyone: every player.
   - Each player: their chip reads *Character · Player*.
   - Stream: the stream login. The chip is amber, because the broadcast will
     see it.
   - A new Cutscene reaches nobody, and Play stays off until you choose.
3. **Panels**:
   - Add a picture: **Add** (the file browser, S3 included), or drop pictures
     from the file browser onto the strip.
   - Click a thumbnail to edit that panel.
   - ◀ ▶ reorder panels.
4. **Each panel**:
   - picture;
   - eyebrow (small caps on a paper tab);
   - title (large, on the picture);
   - line (in the bottom bar);
   - length: **Hold** (waits for Next; the default) or 4 to 12 s (any number in
     the field);
   - camera: Still, Push in, or Pan ← → ↑ ↓;
   - focus point: click the picture. It is the part the camera keeps in view.
5. **Sound cue** (optional): plays once when the cutscene starts.

Everything saves as you type; there is no Save button.

### Playing one

- **Preview** plays it on your screen only.
- **Play to …** plays it to the audience it names.

While it plays you get the **Monitor**: a small live picture of exactly what
the audience sees, the panel counter, the panel's clock, and a chip per viewer:
- *sees it*: the picture is on their screen;
- *loading*;
- *offline*;
- *picture failed*: the file did not load for them.

Its controls:
- **Previous** and **Next** (Next is **Finish** on the last panel);
- **Watch** puts the full cutscene on your own screen;
- **End**.

When a cutscene ends, the Monitor stays up for a few seconds with **Reveal to
everyone** and **Reveal to stream**. Both play the same cutscene again to that
audience.

**Clear all screens** in the builder's footer takes every cutscene off every
screen in the world, even one the builder has lost track of. Keys (unbound by
default, Configure Controls): next, previous, end, clear all screens, open the
builder.

The players who see a cutscene cannot see dialogs or roll prompts while it
plays, and cannot click the board (the overlay takes the pointer).

## What the audience sees

- **The frame.** A 2.39:1 scope between film-black bars.
- **Open.** The bars slam in, a beat of black, then a slab train on the brand's
  115° cut (a paper wedge leading, black behind it) crosses the frame and
  reveals the first panel.
- **Between panels.** The same wipe; a step back wipes the other way.
- **Close.** The wipe in reverse takes the picture away to the live scene,
  and the bars retract.
- **The caption.** The eyebrow's tab and the title sit on the picture, lower
  left; the line sits in the bottom bar.
- **The counter.** `02 / 04`, faint, in the top bar, only when there is more
  than one panel.
- **The camera.** Linear and never still:
  - push 1.04 → 1.10 over a timed panel;
  - a Hold keeps pushing slowly up to 1.18;
  - a pan travels ±3 % at 1.10, clamped by the focus point so no edge shows.
- **Video panels** play muted and looped, without a camera move.

## How it works

| File | Does |
|------|------|
| `constants.mjs` | ids, settings, socket types, `TIMING`, `CAMERA`, `WIPE`, `SAFETY` (pure) |
| `model.mjs` | normalisers, `resolveAudience`, the clock `clockAt`, `cameraFor`, `wipeGeometry`, the payloads (pure) |
| `store.mjs` | the only reader and writer of `cut.library` (queued writes) |
| `runtime.mjs` | the Run: socket protocol, clock, sound, keys, the safety nets |
| `overlay/player.mjs` | the overlay (pure DOM): full screen, or contained for the Monitor |
| `overlay/monitor.mjs` | the Monitor (pure DOM) |
| `apps/builder-view.mjs` | the builder's markup (pure) |
| `apps/builder.mjs` | the builder's ApplicationV2 (memoised factory) |

### The protocol

Socket `cutscene`. Every message has `recipients`, filtered by the server,
except the panic.

| `t` | From → to | Carries |
|-----|-----------|---------|
| `run` | truth GM → audience, other truth GMs | the Run (players: no audience list), `index`, `at` |
| `step` | truth GM → same | `runId`, `index`, `at` |
| `end` | truth GM → same, or everyone with `all` | `runId` |
| `ask` | any client on load → truth GMs | nothing |
| `ack` | audience → truth GMs | `runId`, `loaded` |

- `at` is server time (`game.time.serverTime`). A Run is stamped 800 ms
  ahead, and the first wipe also waits for panel 1 to decode (at most 4 s).
- run, step and end are honoured only from a server-attested user who
  `seesTruth` (never `isGM`: the stream login is a GM).
- `ask` is answered by the Run's owner, or by another truth GM when the owner
  is offline, and only to an audience member (or a GM).
- The owner keeps the Run in `sessionStorage` and sends it again after a
  reload.
- An audience client ends its own overlay when no truth GM has been online
  for 20 s.

### Privacy

The library is a world setting, so it reaches every client. A player who opens
the browser console could read file paths and captions from it. Nothing a Run
sends reaches a player outside its audience. Keep a Vision's pictures out of
other places a player can open (a shared journal, a tile).

## Checks and previews

```bash
node tools/cutscene-check.mjs
node tools/cutscene-preview.mjs && node tools/preview-server.mjs   # /.preview/cutscene.html
```

The preview draws the shipped player, Monitor and builder over a stand-in
table:
- `view=overlay|monitor|builder`;
- `panel=N&t=MS` for stills;
- `k=8` plays every beat eight times slower for frame checks;
- `assets=` takes picture URLs; the default is any stills in
  `/.preview/cutscene-assets/`.

In the overlay view, ← → step through the panels and Esc closes. The preview
does not exercise the socket, the stream login's capture page, the sound cue
or Foundry's file browser. Those need a live session.
