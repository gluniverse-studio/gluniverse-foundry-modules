# 0017 · The Tension Clock replaces Delving mode

Status: accepted (2026-11-29)

## Context

The time engine had a Delving mode: a turn counter that passed a set length of time,
rolled each delve resource's depleting pool (torches, rations) every turn, drew a delve
atmosphere on the right of the HUD and posted a turn card. Its job was to make time in a
dungeon cost something.

The Tension Clock now does that job, and does it the way the table already plays: the
Hourly Clock is six 10-minute segments, a time-consuming action seats a Tension Die,
and a full clock is rolled. Keeping Delving beside it would give a dungeon two turn
counters, two sets of per-turn rolls and two right-hand strips on one HUD.

## Decision

Delving mode is removed with the time tracker's remake.

- Which Tension Clock is active (Hourly or Daily) is a GM toggle on the HUD with a
  per-scene default, not a mode.
- Delve resources become ordinary Resource Trackers pools, which already do depleting
  dice pools. Existing delve data is converted into tracker pools once; after that the
  GM rolls them by hand.
- The delve atmosphere, the delve strip, the turn card and the delving editor go.

## Consequences

- A resource no longer rolls by itself every turn. A GM who wants that rolls the pools
  when the Hourly Clock moves.
- The conversion must be one-time and idempotent, and must not touch a world whose
  delve data is empty.
- The weather renderer's `.bar-dx` layer and the delve looks are deleted with it.
