# PF2e Custom Statuses

Enable **Custom Statuses (PF2e)** in the suite Control Center. See the [glossary](../GLOSSARY.md#pf2e-custom-statuses)
and [why abilities keep a copy](adr/0033-custom-status-copies.md).

## At the table

The GM opens the same picker from the token HUD or actor sheet. It names the
recipient, shows recent statuses first and accepts a new name immediately.
Search Font Awesome by name, choose a color and see the badge before applying.
The GM can add a note, count, duration and rules. A reminder needs no rules.

Applying a new status remembers it in the world's Status Library automatically.
The colored icon and optional count appear on the token. The GM can change the
count without reopening the editor. A change to one unlinked goblin must leave
the other goblins and the base actor alone.

### Effects panel and token display

With the creature selected, its custom icons and counts appear in PF2e's
top-right Effects panel. Left-click a counted icon to increase it and
right-click to decrease it. Hover over the icon and click **×** to remove
the whole status as GM. A right-click removes an uncounted effect.

The token uses the same colored glyph and count. With PF2e Effects Halo
active, its ring positions these badges alongside native effects.

## Mechanics

Each quick modifier row takes a statistic (AC, attacks, damage, saves,
Perception or skills), a signed amount, a PF2e modifier type and an optional
per-count multiplier. Allow several rows and validate them and any advanced
Rule Elements before applying.
For example, Scorched with a −1 status penalty to AC per count gives −2 at
count 2. Changing the count to 3 changes the penalty to −3, subject to PF2e's
normal modifier rules. The advanced editor accepts PF2e Rule Elements.

### Receiving a status again

One creature has one copy of a given status, even when two different attackers
apply it. An uncounted status refreshes without duplicating its rules.

| Stacking Rule | Scorched 3 receives 2 | With a cap of 4 |
| --- | --- | --- |
| Add (default) | 5 | 4 |
| Keep higher | 3 | 3 |
| Replace | 2 | 2 |

The cap is optional. The GM can adjust the count with + and −. Zero removes
the status. Reapplication always refreshes its duration, even at the cap or
when Keep higher preserves the count. Direct adjustments leave the timer alone.
The default is until removed. For timed statuses use PF2e expiry and world
cleanup settings. Heat 3 lasting two rounds expires even if its count is still 3.

When two versions of the same status meet, warn the GM and combine counts using
the active copy's rules. Offer **Replace definition** separately from the
Replace stacking rule, which only sets the count. Unrelated statuses that
share a name remain independent.

## Visibility

Only the GM gets suite management controls. A public status is visible on a
visible creature. GM-only hides its name, artwork, note and count from normal
player and stream views. Warn the GM that mechanical changes can be inferred
from rolls and that actor data may be inspected. Use a neutral label for
hidden modifiers. Native PF2e tools may still allow an owner to edit effects.

## Imported NPCs

A golem can begin with Heat 3 and have a Strike that gives Scorched to someone
else. Importing it must leave potential targets untouched. After resolving a
hit or save, the GM uses **Apply** on the ability or chat card, checks the
recipients and applies the status to the source or current targets. PF2e then
resolves the status rules.

An imported ability keeps its definition when the library changes. If an
import brings different rules under a familiar name, keep both definitions
and show the GM the conflict.

### Stat block excerpt

```md
## Custom Statuses
### Heat
Icon: fire
Color: #ff8a3d
Count: 3
Start: yes

### Scorched
Icon: fire-flame-curved
Color: #ff4d5a
Count: 1
Stacking: add
Cap: 4
Duration: 2 rounds
RuleElements:
- {"key":"FlatModifier","selector":"ac","type":"status","value":"-1 * @item.badge.value"}

## Actions
### Furnace Blast
Apply Status: Scorched 2
Apply Status: Heat 1 | self
Description: After resolving the blast, apply Scorched to affected targets and add Heat to the golem.
```

Define a status once. Attacks and actions can each carry multiple grants.
The default recipient is the GM's current targets. Preview names before
writing and never guess a recipient when there are no targets. Report missing
or ambiguous references. Keep native condition links, attack `Effects:`,
`## Effects` and Solo States unchanged.

Export the authored starting values and ability definitions, even after Heat
has been spent or removed. Exclude statuses gained in play. Reimport respects
the chosen replacement mode and preserves manual statuses. With the feature
disabled, warn and skip custom status data during import. Existing native
effects continue working.

See the [grammar](STATBLOCK_GRAMMAR.md#custom-statuses) and the importer's Ember Drake Warden sample.
