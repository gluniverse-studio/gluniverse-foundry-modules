# 0025 · The clocks are read from the time

Status: accepted (2026-12-02)

As shipped, the Hour Clock only ever gained dice. A rewind (a step backwards, set time,
another module) moved the hand and the minutes back and left every die seated, so the
clock said forty minutes had passed while the time said twenty. A rewind across Dawn also
brought back five faceless dice on the Day Clock, and a second Clearing when the time
moved forward again. We now make each clock's fill a function of the time and its own
start, in both directions.

- The **Hour Clock** counts from its own start: when it became the Active Clock, after a
  Clearing (the press, ADR 0024), or wherever a rewind past the start leaves it. The start
  snaps down to a stretch, so the segments fall on :x0. Its dice are the stretches since
  that start, at most six. A rewind takes dice off exactly as an advance seats them.
- The **Day Clock** is the Watches passed since Dawn.
- A rewind past a Clearing never undoes its throw. If the time crosses that boundary
  again, the clock fills again.
- *Take back last die* is "rewind one segment" and goes through the same rule. It has no
  path of its own.

## Considered Options

- **The Hour Clock is the clock hour** (dice = stretches since :00, Clearing at every :00).
  It is always in step, but it was rejected: walking into a dungeon at 14:35 would start
  the clock with three dice, and Angry's clock starts empty.
