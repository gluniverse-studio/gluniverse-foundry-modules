# 0024 · The Clearing waits for the GM

Status: accepted (2026-12-02)

Angry's Tension Clock is rolled the moment its sixth die seats, and the clock shipped
that way. At the table that throw kept landing in the middle of something else, so the
sixth die now makes a **Full Clock** that waits for the GM to press *Roll the Clearing*.

- While the clock is full, time still passes, but it seats nothing: the dice beyond six
  are dropped. *Risky* and *Dangerous* give way to the Clearing (the Risky key and Ctrl+K
  call it too), because any roll of a full clock is its Clearing. *Take back* takes the
  sixth die off. Leaving a full Hour Clock asks *Clear now / Let it go* as before.
- A late press starts the new Hour Clock at the press, not when the clock filled, so the
  wait costs no dice. A Day Clock left full past Dawn stays full until the press, then
  reads the time of day again. Dawn passing under the Hour Clock still empties the Day
  Clock silently.
- Players and the stream login see only the full, burning clock.

## Consequences

- A Clearing is no longer one batch. The sixth die's `seat` (`heavy`) ends one batch, and
  the press starts another (`roll` → `settled` → `cleared`). A renderer must not treat a
  heavy seat as the start of a throw.
- "At most one Clearing per advance" stops being a rule of its own: a full clock takes
  nothing more until it is cleared.
