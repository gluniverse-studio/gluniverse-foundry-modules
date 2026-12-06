# 0020 · Inside a Chat Card, a feature's strip is a section, not a plate

Status: accepted (2026-11-30). Amends 0010, 0012 and 0014.

## Context

Chat Cards gives every message in the PF2e chat log the suite's own look: an
Ink and Signal ink plate in place of PF2e's parchment. It takes the message
over at draw time. The frame, the Degree slab and the Target Rows are its own,
PF2e's buttons stay the same elements moved into its layout, and nothing
stored is ever rewritten.

Five features already add a strip to PF2e's cards: Destiny Dice's fate strip,
the variant rules' Chip, Careful and Dents rows, and PF2e Odds' row beside a
save button. ADRs 0010, 0012 and 0014 made each one an ink plate, because the
strip did not know whether it sat on parchment or on a dark sheet, and a plate
reads on both. On an ink Chat Card, a plate on ink is a box inside a box, and
five of them on one Strike read as five separate widgets.

## Decision

- Inside a Chat Card, a strip drops its own plate (ground, border, cut and
  shadow) and becomes a section of the card, set off by one hairline. It keeps
  its tones, its type and its controls.
- Each feature states that rule in its own stylesheet, under the Chat Card
  root (`.glcc-card`), and keeps its own class prefix. Chat Cards writes no
  rule against another feature's classes.
- With Chat Cards off, or on a card Chat Cards does not take over, every strip
  is the ink plate 0010, 0012 and 0014 describe.

## Consequences

- A new strip on a PF2e card ships both forms: the plate, and the section under
  `.glcc-card`.
- Each feature's preview has to draw its strip on a Chat Card as well as on
  parchment, or the section form goes unseen.
- The plate rule itself is unchanged. Only its scope narrows.
- Flatfinder's competence band (2026-12-06) is a section too, with one difference: it says the
  check's total, so the card's reader decides who gets it (`card.competence`, beside the total)
  and the card's renderer calls Flatfinder's own markup function. The classes and the rules stay
  Flatfinder's, and its badge stands down while Chat Cards draws the log.
