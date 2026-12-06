# Trauma

Lasting injury for PF2e player characters, on PF2e's own Hit Points. It was a
part of Trueworld; when Trueworld was retired (2026-12-06) the owner kept every
Trauma rule and nothing else of it.

Feature id `trauma`, settings `trauma.*`, strings `GLTR.*`, skin `.gltr`
(`styles/trauma.css`, ADR 0030). Check: `node tools/trauma-check.mjs`.

## The rules (`rules.mjs`, pure)

- **Gaining one.** At most one Trauma per damage event, for a player character
  only: when it drops from above 0 to 0 Hit Points, or takes a **Severe Blow**:
  Hit Points actually lost (after resistances, a shield and temporary Hit
  Points) of at least half its **base** maximum, from a critical hit or a
  critically failed save. Dropping to 0 wins when both hold.
- **The track** is five long. At Trauma 5 a further Trauma adds one
  **Trauma-Doomed** instead.
- **The ceiling.** Each Trauma holds back a tenth:
  `ceiling = max(1, floor(drainedMax × (10 − T) / 10))`. `drainedMax` is PF2e's
  own maximum (Drained already off); the base maximum is
  `drainedMax + Drained × max(1, level)`, what it would be without Drained.
- **Trauma 3+**: −1 to AC and saves, −5 ft to every Speed.
- **Trauma-Doomed** counts with Doomed toward death:
  `effective doomed = min(3, doomed + Trauma-Doomed)`. Ordinary rest does not
  clear it.
- **Rest.** A Safe Haven clears all Trauma and Trauma-Doomed. At Camp they
  stay, except Camp Surgery on one patient: Success −1 Trauma, Critical Success
  −2; Trauma-Doomed stays. Both rests restore every rested character to the new
  maximum.
- **The GM's hand.** +1 is a gain (so it overflows at 5); −1 is its exact
  inverse (a Trauma-Doomed first, then the pips).

## How it reaches PF2e (`prepare.mjs`, `vitality.mjs`)

One wrapper on `CharacterPF2e#prepareDerivedData`:

- before PF2e builds statistics, the Trauma 3+ penalties are pushed as real
  synthetic modifiers (`ac`, `saving-throw`, `all-speeds`; slugs
  `trauma-penalty`, `trauma-speed`), so they show and roll as PF2e modifiers;
- after, `sealPrepared` records PF2e's maximum, sets the prepared `hp.max` to
  the ceiling and clamps `hp.value` to it. PF2e's own healing
  (`calculateHealthDelta`) and `CreaturePF2e#_preUpdate` then stop Hit Points at
  the ceiling with no further code. Trauma-Doomed lowers `dying.max` by what it
  adds over PF2e's own doomed (`dyingShift`) and `doomed.value` shows the
  effective value, so PF2e's sheet, `core/pf2e-dying.mjs`, the bars' flatline
  and the initiative rail all read death at the right step. PF2e itself never
  kills at the dying maximum; nothing here does either.

Nothing is written by preparation. `pcVitality(actor)` is the one reading
every surface prints: `{ trauma, traumaDoomed, drained, tone, penalty, base,
drainedMax, ceiling, event }`. `live()` is true only once the wrapper is in
place (after the reload that follows ticking the feature).

## Who writes (`damage.mjs`, `store.mjs`)

Only the authority (`isAuthority()`: the designated GM among those who see the
truth) writes, and every write is `store.mjs`'s.

- **The damaging client** wraps `applyDamage` on characters and learns the
  degree: `args.outcome` (what PF2e's `applyDamageFromMessage` passes), the chat
  message the user just clicked, and for a basic save the saver's own saving
  throw (matched by origin item and cast rank). On `preUpdateActor`, on that
  client only, PF2e's own damage update (`options.damageTaken`) is tagged
  `options.glTrauma = { hp, messageId, saveId, crit, critFailSave }`.
- **The authority** acts in `updateActor` on an update carrying `damageTaken`.
  The Hit Points before come from its own record of the character (every client
  keeps one; the tag's `hp` only when there is none, never above the base). A
  GM's critical is trusted; a player's is re-derived from the message the tag
  names: fresh (2 minutes), naming this character as the one hit or the saver,
  and vouching for one Severe Blow per character. Dropping to 0 needs no claim.
- **One write per event**: the flag, the event log entry and Hit Points brought
  down to a ceiling that closed in, in one update, then a public chat card. A
  write that raises the ceiling (rest) writes the Hit Points in a second update,
  after PF2e has re-prepared the character.

The `trauma.automation` setting turns damage-driven Trauma off; the GM's hand
and rest still work.

## The flags

`flags["gluniverse-foundry-modules"]`:

- `tw.trauma` — `{ trauma, traumaDoomed, … }` (anything else on it is kept).
- `tw.eventLog` — `[{ eventId, timestamp, reason }]`, the newest 50.

They keep Trueworld's `tw.` keys on purpose: the live campaign stored its
counts there, and reading the same keys carries them over. Older entries also
hold Trueworld's `snapshots`; nothing reads them.

`lastTraumaEvent` is the newest entry with a reason, with the ids logged before
it (`after`). The bars and the HUD fire a Severe Blow on an event that follows
the last one they saw, by the log's order, never by `timestamp` (the writing
client's clock).

## The surfaces

- **Sheet strip** (`panel.mjs`): the count, pips, Trauma-Doomed, the penalty and
  what Hit Points heal to; −/+ for a GM who sees the truth only.
- **Chat cards** (`chat.mjs`, `view.mjs`): a Trauma gained (Severe Blow, dropped
  to 0, or the GM), one cleared, and each rest.
- **Rest window** (`rest-app.mjs`, `#gltr-rest`): Safe Haven or Camp, who rests,
  Camp Surgery's patient and result, a preview of each row. It runs PF2e's
  Rest for the Night (no dialog) for the party first, then the Trauma change
  and the Hit Point top-up. Reached from the quick palette (Ctrl+K: "rest",
  "haven", "camp"), the Control Center (Rest menu) and
  `game.modules.get("gluniverse-foundry-modules").api.features.trauma.openRest()`.
- **Resource Bars** and **the PF2e HUD** read `vitality.mjs` lazily, only while
  the feature is enabled (`resource-bars/trauma.mjs`, `pf2e-rail/trauma.mjs`).

## Known limits

- An HP change typed into the sheet's field is not `applyDamage`, but PF2e marks
  it as damage taken, so dropping to 0 that way still gives a Trauma; it is never
  a Severe Blow (no critical rides it). PF2e's Undo is never a hit.
- Damage with no chat message or outcome behind it (a bar drag, a macro
  calling `applyDamage` without `outcome`) is not known to be critical, so it
  gives a Trauma only by dropping to 0; a Severe Blow there is the GM's +1.
- There is no Undo button; the GM's −1 takes a Trauma back.
