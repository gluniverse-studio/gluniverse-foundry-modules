# 0026 · Chat Cards records the opposed DC's modifiers when a check is made

Status: accepted (2026-12-02). Amends 0021.

## Context

A Chat Card names its Decisive Modifiers: the modifiers that, taken away on their own, would have
given the check a different Degree. Half of what decides a check is on the side it was rolled
against: off-guard or flanking on a creature's AC, frightened on a caster's spell DC. PF2e keeps
the roller's modifiers on the message (`flags.pf2e.modifiers`) but stores the DC only as
`{ scope, slug, value }`. The breakdown of that DC exists only on the opposing actor at the moment
of the roll.

## Decision

The client that creates a check message writes the opposed statistic's modifiers onto it, in
`preCreateChatMessage` beside `cc.targets`, as the `cc.dc` flag. They are held from PF2e's
`Check.roll`, wrapped through the suite's wrapper registry, because its context's DC is the only
place they exist: a StatisticDifficultyClass built against the roll's own options, so a flanked
goblin's off-guard is in it. Each call marks its context with a key of its own, which PF2e stores
with the rest of the context on the message, so a message takes only its own call's breakdown even
with two checks in flight or a later wrapper moving the DC. For a Strike or a skill check
against a creature that is the target's statistic; for a save it is the origin's DC. They are read
with the same visibility as the margin, so a hidden DC hides its modifiers and every Decisive line
that depends on them.

## Considered options

- **Read the live opposing actor at render time.** Needs no new flag, but it is wrong as soon as
  anything changes. The goblin stops being off-guard, a reload redraws the log, and every earlier
  Strike now says flanking decided nothing. It is also wrong on every client that cannot resolve
  the actor.
- **The roller's side only.** Computable from what PF2e stores, but it leaves out off-guard and
  flanking, which decide most Strikes.

## Consequences

Messages created before this change have no `cc.dc` and only ever show the roller's side. A PF2e
reroll deletes the message and posts a new one carrying PF2e's flags only, so core carries `cc.dc`
(with `cc.targets` and `cc.turn`) from the deleted message to its reroll.
`cc.dc` is read through `ownFlag` like every suite flag. It carries a creature's defence breakdown,
which is a secret, so the reader decides who sees it, never the renderer.
