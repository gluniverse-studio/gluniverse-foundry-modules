# 0027 · The Watches pair up by Light

Status: accepted (2026-12-02). Replaces the hours and names in ADR 0016; the six
four-hour Watches, the Light each carries and everything else there stand.

## Context

ADR 0016 centred each Watch on its sun position: Dawn 02–06, Morning 06–10, Midday
10–14, Afternoon 14–18, Dusk 18–22, Midnight 22–02. That gave three Watches of
Daylight, two of Twilight and one of Darkness, so night was a single Watch and the
day half of the clock was longer than the night half. The owner asked for two Watches
of each Light, with hours that make sense for them.

With six four-hour Watches, two of each Light only lays out evenly when the Lights
mirror each other about noon. That puts a boundary at noon and at midnight, not a
Watch centred on either.

## Decision

The day is, from Dawn:

| Watch | Hours | Light |
| --- | --- | --- |
| Dawn | 04–08 | Twilight |
| Morning | 08–12 | Daylight |
| Afternoon | 12–16 | Daylight |
| Dusk | 16–20 | Twilight |
| Night | 20–00 | Darkness |
| Midnight | 00–04 | Darkness |

The sun rises inside Dawn and sets inside Dusk; Morning and Afternoon meet at noon,
and Night and Midnight meet at midnight. These are the same hours as the naval
watches. Midday has no Watch of its own any more, and Night is new. The Day Clock's
day starts at Dawn, now 04:00 (`WATCH_START_HOUR`). Night and Midnight share the deep
blue scene tint; Dawn stays cool and Dusk warm.

The dial turns 30° to match (`FACE_START` in `tension/model.mjs`: segment 0 is centred
at 270°, which is 06:00). Noon stays at the top, now on the line between Morning and
Afternoon. The Hour Clock's face shares the geometry, so its first stretch also moves
to 270°. The dice Sockets, the heat shader and the ticks all read `FACE_START`.

## Consequences

- Worlds keep their `worldTime`, so nothing about *when* it is changes; which Watch an
  hour falls in does.
- `watch-migration.js` `realignWatches` runs once per world, on the active GM, and
  records it in `ct.watchDay`. The GM's Watch names move to the Watch with the same
  key; a custom name for Midday is dropped, with one notice. An event on Midday
  moves to Afternoon, and an event stored by index is stored by key. A weather
  walk on a Watch cadence is re-seeded, since its periods now turn over at 04:00.
  The events (as keys) and the re-seed come first and are safe to repeat, then the
  names, then the marker, then the notice, so a run that fails part way can run
  again. The one gap is a failure between saving the names and saving the marker:
  the retry then moves the names a second time, and the GM renames them.
- The Day Clock's stored fill is not migrated. It is read from the time (ADR 0025) and
  goes right silently on the next change of the time; until then a world loaded
  between 02:00 and 04:00, or mid-morning, can show one die too many or too few.
  A Full Day Clock is the exception: it keeps the Dawn it filled at, stored under the
  old layout (02:00), until the GM rolls its Clearing, so a Take back from it
  rewinds to 01:50 and the clock reads the time from there.
- `tools/time-watches-check.mjs` pins the table, the two-of-each rule and the mirror.
