# 0030 · Trauma's skin

Status: accepted (2026-12-06). Builds on 0001, 0012 and 0013.

## Context

Trauma (`trauma`) was part of Trueworld and now stands alone on PF2e's own Hit
Points. It draws three things of its own: a strip on the PF2e character sheet
(parchment by default), a chat card in the log, and the GM's rest window. The
resource bars and the PF2e HUD already draw Trauma in four tones (steel, amber,
ember, red) from the Ink and Signal palette; the feature's own surfaces must say
the count in the same colours.

## Decision

- **Ink and Signal, scoped.** `styles/trauma.css` declares `--gltr-*` aliases of
  the core `--gl-is-*` tokens on `.gltr` and nowhere else. Nothing is written on
  `:root`, no foundation token is redeclared, there is no raw hex, no text under
  11px, every duration is a `--gl-d-*` token and every keyframe is `gltr-`.
- **The tones are the bars' and the HUD's.** steel with no Trauma, amber at 1–2,
  ember in the penalty zone (3–4), red at a full track, from the same
  `traumaTone`. The five pips lean on the cut and the penalty zone is set apart,
  as on the HUD's row.
- **The plates are always ink**, on a parchment sheet as in the chat log
  (ADR 0010's precedent). The sheet strip is one row; the GM's −/+ sit at its
  end and are drawn only for a GM who sees the truth.
- **A Severe Blow is paper.** The card's reason tag is a paper slab for a Severe
  Blow and red for dropping to 0, as the HUD's beat tag.

## Consequences

`tools/trauma-check.mjs` refuses a `:root` rule, raw hex, a raw duration, a
keyframe without the prefix, text under 11px, and a `--gltr-*` read that is not
declared.
