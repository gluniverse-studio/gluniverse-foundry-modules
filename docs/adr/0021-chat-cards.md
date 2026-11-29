# 0021 · Chat Cards: one ink look over PF2e's log, PF2e's own buttons pressed per target

Status: accepted (2026-11-30). Builds on 0012 and 0020.

## Context

Chat Cards gives every message in the PF2e chat log the suite's own look, as Dorako UI does, but
with the play in front: the Degree and the total first, one Target Row per creature with what it
takes from its save and one press to apply it, Turn Groups that keep a Strike, its damage and its
saves under one header. Two decisions in it are hard to reverse and would surprise a reader.

Dorako UI ships many themes, and most of its open issues are themes clashing with other modules or
with each other. PF2e's own chat cards are parchment, and every suite strip on them is an ink plate
because it does not know its ground (0010, 0012, 0014).

PF2e applies damage from a chat card only to the selected tokens. Its helpers behind that button
(ephemeral effects, the contextual clone, shield block, IWR) are internal to the system bundle and
cannot be called from a module.

## Decision

- **One look, no themes.** A Chat Card is an Ink and Signal ink plate, the Tension Clock card's
  language: `--glcc-*` aliases of the core `--gl-is-*` tokens on the feature's own roots
  (`li.chat-message.glcc-msg`, `.glcc-card`), never on `:root`. The only per-player choice is
  density. Inside a Chat Card another feature's strip is a section, not a plate (0020).
- **Taken over at draw time, never rewritten.** The card root goes between Foundry's hidden header
  and `.message-content`; PF2e's buttons and Foundry's time and delete node are moved into its slots,
  because PF2e binds its listeners to its own elements; `.message-content` stays in place as the
  body. Nothing stored changes: the stream's roll cards read the stored content.
- **A Target Row presses PF2e's own button.** Apply sets the multiplier the row's save earned on
  PF2e's `applyDamage` button and clicks it while `game.user.getActiveTokens` answers with that
  row's TokenDocument (PF2e's own override answers with documents); Roll save does the same with PF2e's save button. PF2e reads the selection once,
  synchronously, before its first await, so the override is restored before the click returns. The
  applied-damage message PF2e posts is tagged with the card and row (`cc.appliedFrom`), folded out
  of the log, and shown on the row with its Undo, which presses that message's own Revert.
- **Two flags at creation, on the creator's own message:** the targets they had (`cc.targets`, since
  PF2e keeps one) and the encounter turn (`cc.turn`, for Turn Groups).
- **Stands down beside Dorako UI.** Two restylers on one log fight each other.

## Consequences

- Damage applied from a row is exactly what PF2e's own button would have applied to that token:
  resistances, weaknesses, shield block and every rule element included. If PF2e moves the
  selection read after an await, rows apply to the selection instead; `chat-cards-check` pins the
  bundle's order where a PF2e install is present.
- A retheme is a token change in core. There is nothing to theme per world or per player.
- A new strip on a PF2e card ships its section form under `.glcc-card` (0020).
