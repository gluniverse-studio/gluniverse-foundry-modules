# 0018 · Creature Scale's skin

Status: accepted (2026-11-30). Builds on 0001, 0005, 0012 and 0013.

## Context

Creature Scale (`pf2e-scale`) puts a GM-only read of an NPC's numbers on three
surfaces it does not own: PF2e's NPC sheet (light parchment by default), the PF2e
HUD's creature panel and target peek (ADR 0013's ink), and the Creaturedex GM view
(ADR 0005). It must read on every one of them, never repaint the host, and say two
different things at once: how big a number is on the book's scale, and how hard it
is on the party. A weakness of 10 at level 7 is a big number and an opening.

## Decision

- **Ink and Signal, scoped.** `styles/pf2e-scale.css` declares `--glsc-*` aliases of
  the core `--gl-is-*` tokens on `.glsc` and nowhere else. Nothing is written on
  `:root`, no foundation token is redeclared, there is no raw hex, no text under 11px
  (type is 11, 12, 13, 15 and 22px only), and every keyframe is `glsc-`.
- **Every mark is its own root.** The rung, the tooltip body, the read plate and the
  dex plate each carry `.glsc`, so the aliases resolve on that element. On a light
  sheet the host and its rung also carry `gl-is-paper`, decided once per render from
  the sheet's computed text colour, and the tones become their paper values. An alias
  inherited from a dark ancestor would keep the dark hue.
- **Two channels, never merged.** The number of lit segments (1 to 5) is the band.
  The tone is how hard the number is on the party: green Terrible, info Low, steel
  Moderate, amber High, red Extreme. A weakness maps Low/Terrible to steel, Moderate
  to info and High/Extreme to green, so it never wears amber or red. This reverses the
  original module's colours, where green meant high and red low (the owner approved
  the reversal on 2026-11-30). Colour is never the only channel: the segment count and
  the band word say the same thing.
- **The rung** is five segments leaning on the cut (`skewX(-25deg)`), sized in px
  (5×3, 7×4, 11×6) so it never scales with a host's type. Off the top of the table it
  grows a spike past the fifth segment; off the bottom its first segment is hollow.
- **The plates are always ink.** The read plate and the tooltip are ink on any sheet
  theme (ADR 0010's precedent). The role sits on a paper slab cut at the wedge; the
  warning count is an amber slab.
- **On the hosts.** On the sheet a mark is the rung alone, on PF2e's own element: under
  the number on a statistic row, after the text on a skill pill, before it on a resistance or
  weakness, and over a 2px tone underline on a strike button. PF2e's text colour and widths
  are not touched (amended 2026-11-30: the leading tone bar and wash were dropped; the bar
  collided with text that starts at the element's edge and the rung already carries the tone). On the HUD the rung is the shared `.glsc-rung` placed by `pf2e-rail.css`;
  everything else there is `--gph-*`. In the Creaturedex the plate is this skin, beside
  the dex's own.
- **Motion** is small and decisive, every duration a `--gl-d-*` token: the lit segments
  fill in when the switch turns the marks on, staggered and capped at 12; the role slab
  slides in along the cut; an edit that moves a band blinks its rung twice
  (`steps(2)`); the warning list opens in height. Nothing loops, so the feature takes
  no frame-budget ladder.

## Consequences

`tools/pf2e-scale-check.mjs` refuses a `:root` rule, raw hex, small or off-scale type,
an undeclared `--glsc-*`, a keyframe without the prefix, a literal duration or easing,
a rung not sized in px, and tone aliases declared anywhere but `.glsc`.
