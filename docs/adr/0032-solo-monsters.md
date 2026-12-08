# 0032 · Solo Monsters

Status: accepted (2026-12-08). Builds on 0001, 0013, 0019 and 0029.

## Context

Aegis Fallen's S02E25 fight is one creature against five level 8 characters:
the Brother, a level 12 solo with a Break Gauge, weak points, a state its
abilities switch on, a recharge, two phases and three legendary actions a
round. The GM was running all of it from notes beside the stat block. The suite
already had most of the parts: the initiative rail's Break Gauge and Broken
(guard break), Flatfinder's XP factor, the stat block importer, Insight, and a
Boss Creatures rule (`vr-boss-creatures`) from *Adventures+* with its own turns,
level bump and Downfalls.

## Decision

- **A new feature, `pf2e-solo`**, PF2e only, needing the initiative rail. Its
  setup is one profile flag on the actor, written by the importer through the
  feature's api or by the Solo profile window; both use one parser
  (`grammar.mjs`), so the grammar cannot drift between them.
- **The gauge and Broken stay the rail's.** The feature never writes
  `init.breakGauge`; it calls the rail's api (`setBreakGauge`,
  `applyGuardBreak`, `clearGuardBreak`), so 0 pips is the guard break every
  table already knows. A phase that resizes the gauge never ends Broken.
- **The rail never imports the feature.** A small registry in core
  (`core/rail-decor.mjs`) lets a feature hand the rail a card's size, classes,
  kicker and a strip of markup. The rail asks it per card (never for a mystery
  or an ad hoc card) and prints what comes back.
- **A solo's card is the boss size, without the boss's liquid**
  (`gluni-card--boss-plain`): the size is the cue that survives a glance; the
  miasma belongs to Boss Creatures.
- **The cap is per action.** One action or effect takes at most one pip (two on
  a critical), keyed by the message it belongs to, so a Strike and its damage
  are one action. A condition within a minute of a hit on the same weak point
  is that hit's effect. A GM's press is uncapped.
- **Privacy is in the models.** The player and stream model of the strip holds
  no name, icon or hint of an unfound weak point, no private state and no
  recharge; the markup prints only what the model holds. "Who sees the truth"
  is `seesTruth()`, never `isGM`. It is a screen, not a secrecy boundary: the
  profile is a flag on an Actor every client receives.
- **Only the authority writes.** Damage is read as Trauma reads it: the
  damaging client tags PF2e's own update, and the authority decides on
  `updateActor` from PF2e's `damageTaken`. Attacks, checks and saves are read
  off their chat messages after the dice land.
- **Phases write the actor directly and keep the inverse.** Each entered phase
  records what it replaced (`solo.applied`), so Undo and Reset put the creature
  back exactly; abilities a phase brings in wait in `solo.dormant`. Phases are
  one-way unless marked reversible. At combat end the GM is asked whether to
  reset, Keep being the default.
- **Legendary actions are a GM prompt, never automatic.** The pool refreshes at
  the start of its turn; the prompt appears on the screens of the GMs who see
  the truth at the end of every other creature's turn, re-checked from the
  stored state at the press. The pool is public by default, a setting away
  from GM-only.
- **The skin is Ink and Signal, scoped** (DESIGN.md): `styles/pf2e-solo.css`
  aliases `--gl-is-*` as `--glsolo-*` on `.glsolo` and `.glsolo-strip` only,
  with `glsolo-` keyframes, token durations and nothing under 11px. Amber is a
  found weak point or a state that is on, ember the phase, paper the pool, blue
  a recharge (GM only), steel the quiet.
- **Boss Creatures becomes legacy.** It stays for one more release, labelled
  "(legacy)" in the Control Center, and nothing new is built on it. Its
  Flatfinder XP seam is reused: a solo's `XP: ×2` reaches the budget through
  the same factor, and a creature marked both counts the larger factor once.

## Consequences

- A world that turns the feature off keeps every flag; the rail draws ordinary
  cards and Flatfinder stops counting the solo factor.
- The rail gained one seam (`railDecorFor`) and one api (`railApi`); both are
  inert without a provider.
- Boss Creatures' removal, a later release, deletes `vr-boss-creatures` and its
  Flatfinder read; worlds still using it should move to a solo profile first.
- `tools/pf2e-solo-check.mjs` holds the rules, the grammar's round trip, the
  privacy of every model, the lang families and the skin.
