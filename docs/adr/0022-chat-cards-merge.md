# 0022 · Chat Cards merges damage by replacing the two messages with one

Status: accepted (2026-11-30). Amends 0021.

## Context

Double Slice, Flurry of Blows, Twin Takedown and similar rules combine two Strikes' damage "for the
purpose of resistances and weaknesses": one instance per damage type, so a resistance applies once.
PF2e rolls each Strike's damage as its own message and has no way to combine them. PF2e Toolbelt
(active in the studio's Aegis Fallen world) adds merge and split buttons, but it puts them inside
the dice total, which a Chat Card hides, so in that world merging was unreachable.

PF2e applies damage from a message's first DamageRoll (`applyDamageFromMessage`), with IWR run per
instance. A merge only means what the rule says if one roll carries every instance.

## Decision

- **Chat Cards owns the merge, with or without Toolbelt.** A damage card offers Merge (a tab on the
  seam above it, carrying both totals) when the same speaker rolled damage against the same targets
  earlier in the same Turn Group, neither is healing or an area's damage against saves, nothing has
  been applied from either, and the viewer is the GM or the author of both.
- **A merge replaces the two messages with one.** The merged message carries one ghost DamageRoll
  whose InstancePool sums each type's instances (their terms joined, so every die face stays), with
  persistent damage kept apart and only its larger formula kept: Toolbelt's shape, which PF2e's own
  Apply reads. It keeps the higher `degreeOfSuccess` and every term's `crit` mark, which is what
  PF2e's critical-hit immunity reads. The sources are stored whole on it (`cc.merged`), and Split
  recreates them exactly. Its flavour carries the sources' roll notes, once each: PF2e stores a
  roll's notes only in the flavour, and one of them is Stunning Blows' save (a Flurry merged without
  it leaves the save nowhere to roll).
- **Both writes delete first.** Foundry's server deletes a batch all or nothing and refuses it whole
  when a message is already gone, so it is the lock: a second merge of the same pair is refused
  rather than doubling the damage. If the create is refused after, the originals are created again
  with their own ids. Split is refused while applied damage stands and when the user could not
  recreate each source as its author.
- **A merge keeps one audience and one set of rules.** Only messages for the same people (blind or
  not, the same whispers) merge, and not rolls PF2e would treat differently as one: a different IWR
  bypass, or a critical beside a hit when either carries precision.
  Dice So Nice is told not to throw either again (`flags.dice-so-nice.skip`).
- **A Toolbelt merge is the same card.** Its `pf2e-toolbelt.mergeDamage` flag is read like ours, so
  the table sees one merged card whichever module made it, and our Split takes it apart too.

## Consequences

- This is the one place Chat Cards writes to the log itself. 0021's "never rewritten" still holds
  for every message's stored content: a merge makes a new message and removes two, it never edits
  one, so the stream's roll cards read the merged message's stored content like any other.
- A merged message has no origin item; the Strikes it answers are found through its sources
  (`summarize(...).origins`), so a merged Strike's Damage press still reads as spent.
- Merging depends on PF2e's DamageRoll JSON (`InstancePool`, `DamageInstance`, flavour tags). If PF2e
  changes that shape, `chat-cards-check` fails on the captured rolls before a table does.
