# 0023 · Roll Cards read through Chat Cards' reader; the attack or cast is the card

Status: accepted (2026-12-01). Amends 0007.

The audio decision below was superseded by the silent release. Cards no longer
ship sound files or a player. The hidden volume key remains for compatibility.
See [Stream](../STREAM.md#roll-cards) for the current layout and behaviour.

## Context

The stream's Roll Cards had a PF2e reader of their own (`stream-cards/pf2e/read-message.js`), written
before Chat Cards existed. Chat Cards (ADR 0021) now reads every PF2e message into a model that
already settles who may see what: the DC, the degree, a hidden name, a blind roll, which targets a
save belongs to, what a row took and why. Two readers of one message disagree sooner or later, and
on the stream that disagreement is a leak or a wrong degree in front of the audience while the GM's
own chat looks right.

The old card was also one line per message. A Fireball with four saves and its damage was six cards
racing up the stack; an attack and its damage were two. On the table's own screen Chat Cards already
draws that as one card with a Plate and a row per target.

## Decision

- **PF2e is read through Chat Cards' `readCard`, as the stream login.** The stream is a viewer with
  no truth (`seesTruth()` is false for it), so every privacy answer is the one Chat Cards gives a
  player. `pf2e/read-card.mjs` only turns that model into the card's view (`cards/view-model.mjs`);
  it restates no rule. The old reader is retired. Daggerheart keeps its own reader, which reads the
  system's own plate and now emits the same view through `fromLegacy`.
- **The attack or the cast is the card.** Its saves fold in as Target Rows and its damage as the
  damage tier while the card is up. A card whose rows are still waiting on saves stays up longer, to
  at most twice the overlay's lifetime, and then those rows say No save. Anything that arrives after
  the card has left gets a card of its own. Rows are capped at four, then "+N more", and a card
  arrives at its final height with its rows reserved, so the stack never jumps.
- **The card arrives at post and stamps at `diceSettled`.** It shows a pending Plate (a tumbling
  blank die, a hatched stamp) while Dice So Nice rolls, and strikes the result when the dice land,
  as every other suite surface does (`core/dice-wait.mjs`). A row stamps when its own save's dice
  land.
- **One shape for every kind:** a strip whose hero is the Plate (the die, the total, the Degree in
  words, the DC), an eye-band portrait framed like the Cutline rail, Target Rows and damage under it.
  A critical's crack is a beat behind the stamp and stays inside the result tier.
- **Legibility is a floor, not a preference:** nothing on the card is under 12px at 1080p at the
  shipped size (`--glus-t-min`, 1.25u), and a name of under 20 characters is never cut. Names are
  fitted (`cards/fit.mjs`): the player tag gives way first, then the type steps down to the floor,
  then a Target Row takes a second line inside its own height.
- **Sound is the stream login's, and ships off.** The card's beats play short earshot-made sounds
  on the stream login only (never a player's screen, which has its own dice), at a Control Room
  volume that ships at 0 (`stream.card.soundVolume`). A blind roll never sounds its critical.
- **Target recording is shared.** The author's targets and turn (`cc.targets`, `cc.turn`) can only be
  recorded on the creating client, before the message is stored. Both features bind the one writer
  (`core/pf2e-message-flags.mjs`, latched), so a table that keeps PF2e's own chat log still gets
  Target Rows on the stream.

## Consequences

- A PF2e privacy fix lands in one place, `chat-cards/read.mjs`, and the stream inherits it.
  `stream-check` pins that `read-card.mjs` stays pure and calls `readCard`.
- Status cards stay separate cards, at the roll card's width. Chat text stays on the shared text
  reader. A merged damage message rewrites its card in place.
- The gallery (`tools/roll-cards-preview.mjs`) draws every state from Chat Cards' captured PF2e world
  through the shipped reader, so it cannot drift from what a live stream reads.
- A live session is still the only proof of the dice timing and of Chat Cards' flags arriving on the
  stream login.
