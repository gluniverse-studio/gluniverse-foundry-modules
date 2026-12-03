# 0028 · Theatre cuts the scene's own background

Status: accepted (2026-12-03). The console skin of ADR 0008 stands, and now
covers the one Theatre window that replaces the filmstrip and the shot editor.

## Context

Theatre had two modes. Frame mode drew its own picture layer on a fixed 16:9
frame laid over the scene, locked every player's camera to it, filled a
non-16:9 screen with a blurred copy of the picture, swayed the picture with a
camera shake, and graded each shot with its own treatment. Canvas mode made each
cut the scene background and left the camera free, but every cut in it was a dip
to black, whatever transition style was picked, because writing a background
redraws the whole canvas.

At the table the owner wants Theatre to be a quicker way of moving the story
between pictures on an ordinary scene: tokens placed and dragged on the picture,
cameras free, and only the transition itself taking over the screen.

## Decision

- A Cut writes the scene's real background. There is no Theatre layer, no frame,
  no camera lock for players, no framing or backdrop, no shake and no per-shot
  treatment. Every picture is laid out at one fixed scale (its own shape, about
  3840 × 2160) so tokens and the grid read the same in every Shot, on a
  near-black Surround carrying the picture's hue.
- The canvas redraw is hidden, not avoided. The client freezes its canvas into
  a still laid over the canvas (or dips to black, or closes the bars), the
  background is swapped under it, and the transition dissolves, wipes or pushes
  the still away to reveal the redrawn canvas. Every style keeps its
  full-screen look over the interface. While the stage is up, Stage owns the
  frame: its own opaque backdrop cross-fades to the new picture above
  Theatre's still, and the titles, black and bars play over both.
- The stream login is the one viewer whose camera Theatre still directs: a Shot
  framing that holds until the director takes the camera.

## Considered options

- **Keep Theatre's own layer with a free camera.** Transitions would need no
  freeze, but the picture would not be the scene's background: other features,
  scene thumbnails and anything reading the background would see a black scene,
  and the layer would have to re-implement panning, padding and sizing that
  Foundry already does.
- **Dip to black on every cut.** The cheapest way through the redraw, and what
  Canvas mode did; it flattens six transition styles into one.

## Consequences

The Shot's treatment and shake data, the framing, padding, backdrop-blur and
shake settings, and the interlude style are removed; a one-time migration on the
active GM's client lays old Frame-mode scenes out the new way and turns
interlude Shots into Prepared Holds. The frozen still holds Foundry's canvas
only. A full-screen layer the players see above it has to hide the redraw
itself: Stage does, with its own opaque backdrop cross-fading to the new picture
on the relight the Cut writes, and a new such layer has to do the same.
