# 0019 · The initiative rail is Cutline

Status: accepted (2026-11-29). Builds on 0001 and 0012.

## Context

The initiative rail was the suite's last large Etched Glass surface that every
player watches all session, and the one that sits over the map: a column of
glass cards with a portrait crop, a small initiative badge and a tag row. The
owner approved a redesign, **Cutline**, from a motion draft: sheared slabs on
the brand's 115° cut, a band across each creature's eyes, the initiative as a
hero numeral, hit points on the row.

## Decision

- The default skin is Ink and Signal (0012), aliased as `--gluni-*` on the
  rail's own roots. The setting's id stays `etched` (stored world data); only
  its label changed.
- **One slab per combatant, sheared on the 115° cut.** The disposition is the
  wedge on the cut edge, the eye strip runs past the slab and fades into a
  40px margin at the screen edge, and the numeral hangs off the cut on the
  inner side. A row's footprint is its slab plus that overhang.
- **Eyes, not portraits.** The strip is framed on the eye line by
  `cutline.mjs` `eyeFrames()` from the shared head locator (docs/FACE_FRAME.md),
  the same two numbers on every row. A hand-set frame still wins.
- **Hit points are on the row**, stepped green, amber, red on Resource Bars'
  ramp (and its colour-safe ramp), for viewers Foundry already shows them to.
  Everyone else reads "HP hidden" over a hatch, never an empty gauge.
- **One flag per state**, flown from the cut: TURN in paper, NEXT, BOSS in
  ember, BREAK in the fracture's gold, DYING in red, DELAYED in info blue.
- **Delayed cards dock under the stack.** The side column and its setting
  (`init.delayedPlacement`) are retired, as is the vertical condition strip
  (`init.conditionBadgeLayout`); both keys stay registered and unread. The turn
  controls ride the header.
- **The rail fits the screen.** A stack taller than the room under it is
  scaled down (`--gluni-fit`, floor 0.6).
- Approved bends of the brand rules, held to this feature: whole slabs sheared
  (the cut is otherwise a corner), a synthetic slant and an ink stroke on the
  Oxanium numerals.
- The Aegis skin (0001) keeps its palette, halftone, tape and type and takes
  Cutline's geometry; it restates none of it.

## Consequences

- A boss is ember here, not the suite's tyrant purple: on an ink rail neither
  purple is free (violet is hidden, orchid was dying). The card accent is still
  routed through `--gluni-tyrant`, which the variant-rules check pins.
- Dying is red on the rail and stays orchid on the token bar (Resource Bars);
  the WebGL veins on the strip keep their own palette.
- The eye band enlarges art far more than a portrait crop did. Small token art
  is widened instead of enlarged past `MAX_UPSCALE`; it is still softer than
  full portraits.
