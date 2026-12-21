# Resource Trackers

GM clocks, points, resource dice, pools, tasks and hazards on a dock over the map,
plus private trackers on a PF2e character sheet tab. The feature id is
`clocks-trackers`, a promoted sub-feature of `clocks-tracker` that runs without
the time engine (see the clocks-tracker section of `feature-checks.md`).

## Files

| File | Job |
| --- | --- |
| `trackers/tracker-model.js` | Pure. Types, limits, sanitising, stepping, id repair, pool tally and verification. |
| `trackers/view.js` | Pure. What a row says (tone, tag, meter, cap, which controls) for one viewer. |
| `trackers/tracker-render.js` | Pure DOM. The keyed list, the shells, the menu, the pool card. |
| `trackers/die-mark.js` | Cached CSS 3D face planes for the six standard solids. |
| `trackers/pool-roll.js` | Rolls a resource die or pool (Dice So Nice, then the chat card). |
| `trackers/trackers.js` | The world store (`ct.trackers`) and pool result persistence. |
| `trackers/actor-trackers.js` | A sheet's store (`flags[SUITE_ID].ct.trackers` on the actor). |
| `trackers/delve-conversion.js` | Pure. Turns Delving mode's resources into pools, once (ADR 0017). |
| `apps/tracker-hud.js` | The dock. |
| `apps/tracker-sheet.js` | The PF2e sheet tab. |
| `apps/tracker-editor.js` | One dialog for create and edit, with a live sample row. |
| `styles/clocks-tracker-trackers.css` | The scoped skin (ADR 0004). |

## Types

| Type | Value | Meter | Notes |
| --- | --- | --- | --- |
| point | free, optional min and max | bar when it has a max | a counter |
| clock | 0 to slices | pie | `bad` turns it red and reads DOOM when full |
| die | current die and starting die | steps | a low roll spends one step, including the final d4 |
| pool | dice left (`current`) of `count` | cubes | a roll drops every die at or under `discard` |
| task | 0 to boxes | cells | reads Completed when full |
| hazard | 0 to boxes | cells, red | reads Sprung when full |
| separator | none | none | a labelled divider |

## Rules that fail silently

- Ids are repaired on read, deterministically, by `normalizeList`. Every control
  resolves its tracker by id, so a missing or duplicated id would act on the
  wrong row. Read lists through the stores, never the setting or flag directly.
- Writes are queued per store (per actor UUID on a sheet). Two quick clicks that
  both read 3 would otherwise both write 4.
- A pool result is persisted by the responsible GM from the chat message, and
  only if the faces it carries fit the pool as it stands now
  (`verifyPoolResult`). The count is re-derived from the faces, never read from
  the message. A player's result counts only on a pool the GM opened to players.
- `trackersChanged` fires on every client once per real change, not only on the
  GM's.
- Delving mode was removed (ADR 0017). On the active GM's client, Resource
  Trackers' `onReady` converts each stored delve resource into one pool, as it
  stood: its current stage's dice, the dice it had left, named for the resource
  and that stage (or its end), hidden if the resource was. The stage ladder and
  its atmospheres are not carried over; the GM rolls the pool by hand. It writes
  through `TrackerStore`, then sets `ct.trackersDelveConverted`, so it never runs
  twice; a world with no delve resources is not written to at all, and the old
  `ct.delving` data is left untouched.
- The sheet tab handles its own clicks. Foundry's `Tabs` must never receive its
  name, and leaving it is done by hand.
- Visibility is a presentation flag. The world setting reaches every client, so
  a hidden tracker is not a secret, and the editor says so.

## In play

Each clock occupies one resource row. New shared clocks lead the current
section, after any clocks already there. The GM can drag rows by their grips.
Existing saved order is respected.

The clock face shows progress without a numeric column. Hover for the exact
count, which is also part of the accessible name. The fill and rim sweep
clockwise from twelve on gains and back on losses under fixed dividers.
The hand leads the fill to the next mark. A short trail recedes on losses.
The last step closes the ring as the completion label appears. Prominent
clocks have a stronger rim and larger dial. Compact mode keeps the sweep
and omits the fine marks, hand and impact. Point totals roll up with a green
triangle on gains and down with a red triangle on losses. The dock scrolls
when the list exceeds 65% of the viewport height or 680 pixels.
Bounded points use one division per point up to 20 divisions.

Resource dice start at d12 by default. The editor offers d20, d12, d10, d8,
d6 and d4. A roll of 1 or 2 steps down by default. The threshold can be 1 to 4.
The store keeps `current` and `count` as indices into `DIE_STEPS`, with 0 spent.
New pools discard 1 through 3 by default. Existing thresholds stay intact.
The d6 uses a 32-frame turn rendered from the Tension Clock's Three.js
graphite model with its original shader and studio lights. Rebuild the
shared WebP with `node tools/tracker-d6.mjs` (Playwright and Chrome).
Other dice use a graphite finish with numerals. Nonstandard sizes use
a generic d20 shape. The chat card reports the actual roll.

Normal clocks stay white and ominous clocks stay red, even when prominent
or complete. A second change during a sweep redirects it from its current
position. Reduced and zero motion skip these effects. The GM’s controls
appear on hover or keyboard focus.
Compact mode retains dice rolls. The sheet keeps its editing controls
in view. The editor leads with a live sample.

## Controls

Click a die or its value to roll. Right-click the value to refill a die or pool.
For other trackers click the value to step up and right-click to step down. The
`-` and `+` tools step too, and the `⋯` button or a right-click on the row opens
the menu (edit, duplicate, promote, hide, clear, fill, refill, roll, delete).
Rows reorder by the grip. Keyboard arrows or `+`/`-` step, Enter rolls dice,
the context menu key or Shift+F10 opens the menu.

## Checks

```bash
node tools/resource-trackers-check.mjs
node tools/clocks-tracker-toggle-check.mjs
```

To see it: `node tools/trackers-preview.mjs && node tools/preview-server.mjs`,
then `/.preview/trackers.html?scene=gm|player|compact|sheet|editor|edit|card|empty`
(`&step=1` plays a change, `&live=1` keeps changing). The preview imports the
shipped model, view and renderer. Dice So Nice, the chat round trip, the sheet
tab inside a real PF2e sheet and the dock's saved position need a live session.
