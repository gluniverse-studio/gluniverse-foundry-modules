# Portrait Framing

One button on an actor sheet's header, **Portrait Framing** (in the suite's
GLUniverse menu on an AppV1 sheet), opens one window for every place the suite
draws that actor's portrait. It replaced the initiative's "Initiative Portrait"
dialog and the stream's "Frame For Stream" button.

| Surface | Panel | Stored as |
|---|---|---|
| Initiative cards by turn state and boss tier | `initiative` | `init.portraitFrame` on the actor |
| PF2e HUD plinth (and its party seat) | `pf2e-rail` | `ph.frame` on the actor, with the picture's `src` |
| Critical eye strip | `critical` | `crit.iris` on the base actor, tied to the resolved portrait path |
| Stream roll card | `stream-cards` | `stream.card.portraitFocus` on the base actor, per picture |

A surface is in the window only while its feature is on and its own permission
test passes (owner or GM for the cards and the HUD, a stream director for the
roll card). The button shows when at least one surface is there.

Initiative has separate crops for later, next, active, delayed and defeated
turns. Bosses use their tier’s resting and active sizes and extra turns in
place of Up next. Older frames keep their shared positions until edited.
The guide and fade follow the selected edge.

In Critical settings, GMs can frame the NPC default image and set its tint.
The world setting `crit.gmIris` follows that image only. A matching actor
crop takes priority. Automatic returns an NPC to the GM frame when it
uses the default image. PCs and portrait overrides keep their own framing.

Critical also shows the same frame in **Critical Cinematic**, where the
actor owner can change the portrait, adjust its tint and test the unsaved
cut-in. Unsaved art and private rolls use only cached detections or a manual
crop so their image path stays off the face locator socket. The shared window edits its crop and preserves the portrait tint
when moving it. Automatic clears the manual override. A video uses its own
framing, so it has no eye strip panel.

## The window

The canvas holds the selected surface's frame still in its middle and moves the
art under it. Outside the frame the art is dimmed, not hidden, so what is about
to come into the shot stays in view. On the right, every surface is drawn at
true size with its own feature's markup, and says whether it is Automatic, Set
(a hand frame is stored) or Changed.

- Drag (left or middle button) moves the art with the cursor, at any zoom.
- The wheel zooms about the cursor; the slider, + / − and the keys zoom about
  the surface's eye line (its guide ring), so a face framed on its eyes stays on
  them.
- Arrows nudge one screen pixel (Shift: ten). 0 fills the frame.
- **Fill** spans the picture's width or height; **Fit** shows all of it;
  **Eyes** puts the face locator's eye point on the guide; **Automatic** goes
  back to the feature's own framing (a double-click does too); **Look again**
  forgets the locator's answer for this picture and analyses it again.
- Nothing is written until Save. A surface left on Automatic stores nothing.

The art is never held to the picture: a frame may sit anywhere, and zoom from
1/40 of the picture's width to 12 times it (`CROP_ZOOM`). Where the art does not
reach, each surface shows its own bed.

## One geometry

Every surface is edited as a crop, `{ x, y, w, h }` in the picture's pixels and
shaped like the surface's box (`core/portrait-crop.mjs`, pure, covered by
`tests/portrait-crop.test.mjs`). Each panel converts crops to what it stores,
and every pair is an exact inverse and linear in position:

- **Initiative cards** draw a cover-fitted `<img>` with `object-position` and
  `transform-origin` at p, then `translate(t) scale(S)`. The face locator's eye
  frames use p with no translate (`coverPlacement`). A frame written in the
  window is `v: 2`: p stays 50% and position is the translate
  (`--gluni-portrait-*-tx/-ty`), because with p alone a crop as wide as the
  picture has no position at all, and near that zoom p runs to thousands of
  percent, which made the old dialog's drag and zoom swing and reverse. Frames
  from before read exactly as they drew. The boss mask of a `v: 2` frame sits on
  the point drawn in the strip's middle. The magic move tweens the translate with
  the rest of `PORTRAIT_VARS`.
- **The HUD's plinth** draws a contained background standing on the box's foot,
  then `translate(dx%, dy%) scale(z)` about the foot (`containToCrop`). The
  rail's own frame gesture zooms about the cursor too (`zoomFrameAt`).
- **The roll card** keeps a focus in picture widths (`focusToCrop`); `isFocus`
  accepts any focus up to the widest zoom-out.

## Adding a surface

A feature registers a panel from its `onInit` with `registerPortraitPanel`
(`core/portrait-panels.mjs` documents the contract): its surfaces, each with a
picture, a box and an optional eye guide; how to read the current crop and the
automatic one; a true-size preview and how to paint a crop on it; and one save
for all its surfaces. The window does the rest.
