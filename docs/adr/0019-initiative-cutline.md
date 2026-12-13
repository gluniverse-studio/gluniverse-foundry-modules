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
- **Size follows turn order.** The actor gets a panoramic crop over a separate
  name and health line, 300 × 102 px in all. The first eligible visible
  successor gets a 250 × 46 px eye strip. Later turns fit a circular face,
  score, name and current health on one 218 × 34 px line. Focus or hover
  opens that line toward the map to show the full reading. No other actor
  moves. Boss, delayed and defeated rows have their own sizes.
- **Framing follows the row.** `eyeFrames()` in `cutline.mjs` uses the shared
  head locator (docs/FACE_FRAME.md). A hand-set crop wins. `presentCards` can
  apply the same rank and framing to Combat Intro's final order.
- **Hit points follow Resource Bars' ramp** for viewers Foundry already
  shows them to. Hidden readings show a hatch, with “HP hidden” on reveal.
  A mystery row contains no reading.
- **One flag per state**, flown from the cut: TURN in paper, NEXT, BOSS in
  ember, BREAK in the fracture's gold, DYING in red, DELAYED in info blue.
- **Delayed cards dock under the stack.** The side column and its setting
  (`init.delayedPlacement`) are retired, as is the vertical condition strip
  (`init.conditionBadgeLayout`); both keys stay registered and unread. The turn
  controls ride the header.
- **The rail fits the screen.** A stack taller than the room under it is
  scaled down (`--gluni-fit`, floor 0.6).
- **The round dial** places the turn around the round number. It only uses
  the order visible to this viewer. Above 24 turns the track becomes
  continuous and the fraction beside it still gives the exact position.
- **The turn is paper.** The acting row floods from the cut. At full motion
  the eyes pass through six [Signal Iris](../CRITICAL.md) frames on the
  same crop, two on paper and four in the disposition colour. Fine rules
  register above and below the eyes as the natural colour returns. Two
  engraved arcs turn in opposite directions while a shutter opens and its
  glint travels off the edge. The score stays in front throughout. Reduced
  and zero motion keep the natural colour. The number stays still on ink.
  The active name and disposition sit together below the picture. On the
  following rows, the disposition marks connect beside the portraits.
  Conditions take space only when present.
- **On deck is a second cut** in paper inside the disposition wedge. It stays
  visible even when another state takes the NEXT flag's place.
- Round and guard-break cues use a short two-column band over a dial, leaving
  the surrounding map visible. Guard breaks are silent. The legacy sound
  path and volume keys are still registered but hidden and unused.
- The Aegis skin (0001) keeps its palette, halftone, tape and type and takes
  Cutline's geometry; it restates none of it. Its turn stays an accent plate:
  it points the `--gluni-turn-*` tokens back at its own bone text.

## Consequences

- A boss is ember here, not the suite's tyrant purple: on an ink rail neither
  purple is free (violet is hidden, orchid was dying). The card accent is still
  routed through `--gluni-tyrant`, which the variant-rules check pins.
- Dying is red on the rail and stays orchid on the token bar (Resource Bars);
  the WebGL veins on the strip keep their own palette.
- The eye band enlarges art far more than a portrait crop did. Small token art
  is widened instead of enlarged past `MAX_UPSCALE`; it is still softer than
  full portraits.
