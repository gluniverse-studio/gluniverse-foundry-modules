# Critical · Signal Iris

A critical hit has already been decided. Give the table a moment with the character who rolled it. **One portrait fills a horizontal strip. The expression carries the moment.** The result, numbers and any permitted names stay with the roll. The overlay adds no words, logos, emblems from a campaign or extra character assets.

The approved baseline is [v2.38.0](https://github.com/gluniverse-studio/gluniverse-foundry-modules/releases/tag/v2.38.0). Compare a change against the hold first, then against the transition into it. At a glance the viewer should remember the eyes.

![Ten samples of the horizontal cut-in, from the opening diamond through monochrome, green print, full colour and closing shutters](images/critical-signal-iris.png)

These are ten independent seeks of the production portrait renderer with an AI-generated study portrait and a neutral backdrop. Times and labels sit outside the effect. The study uses focus (0.616, 0.27), zoom 1 and tint 0.82. The sample portrait, captions and contact sheet are documentation only. Live play uses the actor's resolved art over the actual table.

## What makes it read

- **Hold the horizon.** Centre a 1600 × 900 design proportionally in the viewport. The resting aperture spans 1600 × 420. Its top and bottom edges stay level throughout. Use the 115° cut inside the strip for seams and shutters. Let the engraved rings turn independently behind it.
- **Preserve one expression.** The guide sits at (810, 444) in the design, six units above the centre line. Derive every crop, print and side plate from the same image. The wider insert changes scale and height deliberately. Lock the returning print to the impact crop so the reveal feels like detail arriving in place.
- **Place detail in layers.** At small size the band, eyes and diamond must read. At full size the second read is the tinted side plates and counter-rotating discs. Fine ticks, inlaid rules, grain and travelling glints reward a close look. Leave the central gaze clear during the hold. A repeat of an eye at an edge, type-like noise, a permanent glow or an opaque full-screen flash breaks this hierarchy.
- **Keep it portable.** Ink and paper form the structure. Green signals a PC critical and red an NPC critical. The natural colour of the centre returns on impact. The actor's tint adjusts the print. Keep the machinery abstract so a painted fantasy portrait works as readily as a science-fiction one.

## Timing reference

At full motion and the 1,200 ms default, one score unit is 33⅓ ms. The clock samples fractional positions from elapsed time. These are editing landmarks, independent of the monitor refresh rate. The seek column gives instants safely inside each interval.

| Score | Seek (ms) | What changes | What to inspect |
| --- | ---: | --- | --- |
| 0–1 | 40 | A line extends from the four-part diamond. | The mark establishes the centre before the face arrives. |
| 2–4 | 105 | A narrow monochrome close-up opens behind the shutters. | Two displaced rows stay at the edges. |
| 5 | 167 | The first glimpse of natural colour lasts one unit. | Compare 160 and 167 ms. Keep the short interruption. |
| 6–7 | 250 | A wider, higher view returns to paper and ink. | Side plates begin to frame the centre. |
| 8–9 | 300 | The wide image regains colour. | The seams make the next change of scale legible. |
| 10–11 | 365 | Narrow columns assemble a pale print. | The eye line is already aligned with impact. |
| 12–13 | 435 | The signal tone gains ink shadows and fine dots. | On Canvas, compare the sliced tint and silhouette. |
| 14–15 | 517 | A bright seam releases colour from the centre out. | The gaze stays aligned when the texture changes. |
| 16–22 | 545, 715 | Full colour lands. The band opens past its resting height, the crop settles and edge lights run outwards. | Impact stays at the margins. All movement finishes before the hold. |
| 23–28 | 800, 940 | The clock reuses the settled frame at F24. | Both samples have the same pixels with unchanged theme and size. |
| 29–31 | 1033 | Opposing shutters narrow the band. | The centre remains recognisable as the sides close. |
| 32–33 | 1095 | A final tinted inset contracts to the line. | The face disappears before the opening mark. |
| 34–36 | 1150, 1200 | The mark retracts. The veil clears and playback releases the layer. | No visible residue or interception of input. |

The saved duration wins (600–3,000 ms). At full motion, shorter durations compress the score and longer ones extend the still hold. Cinematic allows more time for movement within the saved duration. Reduced fades the settled frame. None shows it immediately and holds it for the chosen duration. A video keeps its own aspect, time and audio rules.

## Editing and privacy

1. In **Critical Cinematic**, inspect the same settled crop the table will see. Drag or use the arrow keys to reposition, Shift for larger steps. Zoom around the guide. Check the tint, then use the local test before saving. Changing the image must invalidate the previous image's framing.
2. The [shared cropper](PORTRAIT_FRAMING.md) edits that same focus and zoom. Retain tint when repositioning, including crops that extend past an image edge. Automatic clears the manual override. Only a matching `crit.iris` flag wins. Video overrides hide the crop controls.
3. Use a [cached eye point](FACE_FRAME.md), then a head estimate or the fixed fallback. Never delay a roll for detection. Recheck after editor decode, respect manual edits and ignore superseded loads. Drafts, local tests and private rolls must not initiate shared detection requests. Even a URL in a background request can disclose an image.
4. The origin snapshots the framing for a public event. Receivers can draw it without access to the actor. A late detection may improve a later roll. It must never shift the current one. Keep local test, GM broadcast and save distinct.

## Maintenance and proof

| Change | Production owner |
| --- | --- |
| Timing, zoom, focus bounds, video geometry | [cut-in.mjs](../scripts/features/critical/cut-in.mjs) |
| Layers, masks, light and settled frame | [iris.mjs](../scripts/features/critical/iris.mjs) |
| Six-unit print treatment, texture and context limits | [iris-print.mjs](../scripts/features/critical/iris-print.mjs) |
| Mount, scaling, redraw, visibility, teardown | [iris-overlay.mjs](../scripts/features/critical/iris-overlay.mjs) and [critical.css](../styles/critical.css) |
| Draft and saved focus, crop conversion | [iris-framing.mjs](../scripts/features/critical/iris-framing.mjs) |
| Event, permissions, queue, sound and playback | [module.js](../scripts/features/critical/module.js) |

Run the [Critical checks](feature-checks.md#critical-reference) and generate the [production preview](../tools/critical-preview.mjs) with `node tools/critical-preview.mjs`. Open `/.preview/critical.html` through the repository's preview server. The built-in geometric faces make clipping easy to see. For a fidelity review also inspect representative art you can use privately.

- **Normal speed.** Use `?only=live`. Watch twice with sound off. Check the first read, the pause and the empty interval between plays. Compare `?only=pc-hold`, `?only=npc-hold` and `?only=pc-small`.
- **Frame comparison.** Use `?only=pc-hold&seek=517`, then 545 and 800. Repeat for the table above. Test without WebGL. Simpler shading is acceptable, a blank interval or a different hold is a regression.
- **Editing.** Use `?only=actor-pc` and `?only=actor-npc`. In Foundry test a square portrait, a tall figure, wide art, transparent edges, an off-centre face and a missing file. Compare the editor, local test, saved and reopened crop, and receiving client. Try changing the image while the first is loading.
- **Runtime.** Verify reduced and zero motion, resize, a hidden tab and consecutive events. A stable hold skips redundant draws. The layer, listeners and callbacks release on exit. The print context may stay warm until idle release. Check a permitted GM broadcast with player and stream clients in a test world, then a private roll. The video preview uses a poster, so verify actual audio and duration with a clip in Foundry.

### Research lineage

The [RPG study](research/critical-cut-ins.md) informed the eye crop and pause. The [Endfield frame study](research/critical-endfield.md) informed the six-unit print and abrupt return to detail. Earlier drafts tried tilted strips, names and result lettering. The approved version keeps the graphic density, levels the strip and gives the whole centre to the artwork.
