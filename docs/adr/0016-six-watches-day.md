# 0016 · The time engine's day is six Watches, not four shifts

Status: accepted (2026-11-29). The hours and names were replaced by ADR 0027 (the
Watches pair up by Light); the rest stands.

## Context

The time engine (`clocks-tracker`) was built on Year Zero Engine time: a 10-minute
stretch, an hour of six stretches, a 6-hour shift, four shifts a day (Night, Dawn, Day,
Dusk), which the HUD showed as "Night Watch", "Dawn Watch" and so on. The meter, the
scene tint, the GM's step buttons and delving's units were all built on it.

The Tension Clock (The Angry GM, 2026) puts the day on a six-segment Daily Clock of
4-hour Watches: Dawn, Morning, Midday, Afternoon, Dusk, Midnight, each with a Light
(Daylight, Twilight, Darkness). With both on screen the HUD would have said "Dawn Watch"
for six hours while the clock beside it said Dawn, then Morning: two days with the same
words and different boundaries.

Three options were weighed: keep the engine's four shifts and draw Angry's six Watches
only on the clock (two vocabularies on one HUD); make the Daily Clock one 6-hour shift
(fits the meter, but rolls four times a day, about eight times Angry's pace); or rebuild
the engine's day as six Watches.

## Decision

The engine's day is six Watches of four hours, named and ordered as Angry names them,
with a Light each. Each Watch is centred on its sun position, so the Daily Clock's face
has noon at the top and time running clockwise: Midday 10–14, Afternoon 14–18, Dusk
18–22, Midnight 22–02, Dawn 02–06, Morning 06–10. Dawn and Dusk are Twilight, Morning to
Afternoon Daylight, Midnight Darkness; the sun rises as Dawn ends and sets as Dusk
begins. The alternative, boundaries on the hour marks (Midday 12–16), put Midday wholly
to one side of north, so the top of the face and the segment named for noon disagreed.

The shift is gone. Everything built on the day follows: the HUD's readout and meter, the GM's step buttons, the scene tint (now driven by Light) and any
setting that named the four shifts.

## Consequences

- The time tracker no longer follows Year Zero Engine's quarter-day shifts. A YZE table
  that wants six-hour shifts reads them off the clock time.
- `ct.shiftNames` and anything else keyed by four shifts needs a migration or a reset;
  worlds keep their `worldTime`, so nothing about when it is changes.
- The day model stays fixed (it still ignores a calendar's `hoursPerDay`).
