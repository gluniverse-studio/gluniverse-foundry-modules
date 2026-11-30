# Chat Cards

Feature id `chat-cards`, settings prefix `cc.`, i18n `GLCC.*`, CSS prefix `glcc-`.
PF2e only, Foundry v14 only (`minimumGeneration: 14`), off by default.

Every message in the PF2e chat log in the suite's own look, with the play in front: the Degree and
the total first, one Target Row per creature with what it takes and one press to apply it, and
Turn Groups that keep a Strike, its damage and its saves under one header. The words are in
`GLOSSARY.md` ("Chat Cards"); the two decisions that are hard to reverse are ADR 0021 (one ink look,
PF2e's own buttons pressed per target) and ADR 0020 (another feature's strip is a section inside a
Chat Card, not a plate).

## What the table sees

**One look.** An Ink and Signal plate, the Tension Clock card's language: `--glcc-*` aliases of the
core `--gl-is-*` tokens on the feature's own roots (`li.chat-message.glcc-msg`, `.glcc-card`). No
themes. The only per-player choice is density (`cc.density`, comfortable or compact).

**Degree first.** A check card leads with its Degree as a slab: Critical Success gold (it glows only
during its beat, flat at rest), Success paper, Failure dim ink, Critical Failure red. Strikes use
PF2e's words (Critical Hit, Hit, Miss, Critical Miss). Green is for healing only. Beside the Degree:
the natural d20 (gold on a 20, red on a 1), the modifier and the total, large. When a natural shifts
the Degree a line says so ("Natural 20 · Hit raised to Critical Hit"). A check with no Degree (an
initiative roll, a check against no DC) is one line.

**Identity.** The speaker's eye band (the Cutline's framing) and a disposition medallion (friendly
star, hostile chevron, neutral diamond, boss crown, secret `?`); the item, spell or feat's own art
and name on the card's first line.

**Damage.** The total, then one chip per damage instance coloured from PF2e Areas' material table
(`MATERIAL_COLORS`; bleed is `DAMAGE_ONLY_COLORS`, a log-only colour), the type told apart by its
icon, persistent and precision marked.

**Target Rows.** On a Strike, a spell attack, a spell cast and their damage cards, one row per
target the creator had (`cc.targets`), plus every creature whose save links to the cast. A row
carries the target's save Degree and total, the multiplier it earned (basic saves: ×0, ×½, ×1, ×2),
the amount, and a square Apply. A row the viewer may act on carries Roll save; the GM also gets Roll
all saves and Apply all, and Undo per row and Undo all once applied. Once a cast's damage is rolled
its rows fold to a one-line tally and the damage card holds them.

**Turn Groups.** Messages from one speaker in one encounter turn (`cc.turn`) share one header and a
spine; outside combat a two-minute window stands in. Whispers and takeover cards never join. A
grouped card's own time and delete surface in its corner on hover or focus.

**Privacy.** A whisper wears an info-blue strip naming its readers. A blind roll the viewer may not
read is one sealed line. A GM-only roll is one amber eye-slash mark. Degrees show only under
`seesTruth()` or PF2e's metagame results; a hidden breakdown hides the natural and the modifier.
The stream login is a player here.

**Roleplay Chat.** Say, Do, Think, Narrator and OOC lines keep Roleplay Chat's body treatment; the
card gives each its own head (Say a quote node, Do an amber fist plate, Think a dashed thought
bubble, Narrator a book rule, OOC an outlined tag).

## How it works

Pure modules (no `game`, no DOM), which the check and the preview import:

| Module | Job |
| --- | --- |
| `rolls.mjs` | A stored roll's natural, modifier, total, Degree and damage instances |
| `read.mjs` | `readCard(message, env)`: the card model for one viewer. Every privacy decision is made here; a field the viewer may not see is not in the model. `headingOf` splits PF2e's check titles short |
| `groups.mjs` | `summarize`, `turnGroups`, `areaLinks` (a cast, its saves and its damage cards) |
| `render.mjs` | `renderCard(card, opts)`: markup only |
| `constants.mjs` | Names and tables, and `ownFlag` |

World glue: `env.mjs` (viewer, speaker, item, targets), `takeover.mjs` (moves PF2e's buttons and
Foundry's time and delete into the card's slots), `apply.mjs` (a row's Apply and Undo), `host.mjs`
(hooks, actions, redraws), `index.mjs` (the adapter).

**Taken over at draw time, never rewritten.** `renderChatMessageHTML` inserts the card root before
`.message-content` and moves PF2e's own buttons into it, because PF2e binds its listeners to its own
elements. Nothing stored changes, so the stream's roll cards still read the stored content.

**Rows press PF2e's own buttons.** Apply sets the row's multiplier on PF2e's `applyDamage` button and
clicks it while `game.user.getActiveTokens` answers with that row's TokenDocument; Roll save does
the same with PF2e's spell-save button. PF2e reads the selection once, before its first await, so
the override is gone before the click returns. The applied-damage message PF2e posts is tagged in
`preCreateChatMessage` with the card and row (`cc.appliedFrom`), folded out of the log, and shown on
the row; Undo presses that message's own Revert.

**Roll notes.** PF2e writes a roll's notes (a critical specialization, Stunning Blows'
Fortitude save, a heightened line) into the message flavor, which Foundry draws inside
`.message-header`, the header this card hides. The takeover moves PF2e's own `ul.notes` into the
card's `rules` slot (moved, never redrawn), so an inline check in a note keeps PF2e's listener; it
is drawn as one ruled line per note with the check as a press. `stun=1` on the preview shows it.

**Flags** are written on the creator's own message at creation: `cc.targets` (PF2e keeps only one
target) and `cc.turn` (when an encounter has started).

## What fails silently

- **A flag read by its dotted key finds nothing.** `cc.targets` written through an update path is
  stored nested (`{ cc: { targets } }`). Read every suite flag through `ownFlag`, which accepts both
  shapes; the check refuses a bare `flags?.[SUITE_ID]?.[…]` read. Before this every card drew no
  rows and looked otherwise correct.
- **A placeable handed to PF2e throws inside PF2e.** `UserPF2e#getActiveTokens` answers with
  TokenDocuments, and `applyDamageFromMessage` reads `flags.pf2e` off each one. The overrides hand
  it documents; the check pins PF2e's own return shape.
- **A card drawn before `ready` keeps a partial env.** The log's first draw happens before ready,
  when the viewer and settings are not all readable, and `ui.chat.render()` does not redraw it.
  `onRender` leaves that draw to PF2e and `onReady` redraws every logged message (`redrawAll`).
- **PF2e's selection read moving behind an await** would apply every row to the selection instead.
  `chat-cards-check` pins the order in PF2e's bundle where a PF2e install is found
  (`PF2E_BUNDLE=<pf2e.mjs>` to point it elsewhere).
- **A section of another feature drawn as a plate** reads as a second card inside the first. A
  feature's strip on a PF2e card ships its section form under `.glcc-card` (ADR 0020).

Stands down beside Dorako UI (`pf2e-dorako-ui`): two restylers on one log fight each other.
Takeover cards (the Tension Clock's lines, Resource Trackers' pool rolls, the weather card, Loot Gen)
are left alone and never grouped.

## Checking it

```bash
node tools/chat-cards-check.mjs
```

Zero problems required. It drives the reader, privacy for the GM, the stream login and a player,
the rows and their amounts, Turn Groups and area links on 42 messages captured from a live PF2e
8.7.2 world (`tools/fixtures/chat-cards/`), plus a captured live Apply all and Undo all
(`pf2e-8.7.2-applied.json`), the flag shapes, the headings and PF2e's bundle seams.

To see it:

```bash
node tools/chat-cards-preview.mjs && node tools/preview-server.mjs
```

then `/.preview/chat-cards.html` (`as=gm|player|stream`, `w=400`, `compact=1`, `pending=1` for the
beat, `only=<ids>`). It runs the shipped reader, renderer and takeover on PF2e's real markup under
Foundry's and PF2e's stylesheets; PF2e's art and Foundry's icons are linked, never copied.
The preview cannot press a button: Apply, Roll save and Undo need a live session.

## Not yet

- The eye framing waits on the Cutline branch: the band uses face framing's head crop until then,
  and the medallion and eye helpers move into core with it.
- Target Rows do not yet stand down beside PF2e Toolbelt's Target Helper.
- Item, spell and action description cards keep PF2e's body under the card's header (phase 2).
- A save rolled from a roll note (Stunning Blows' Fortitude save) is not yet linked back to the
  damage card's Target Row: PF2e's inline check carries no item origin, so `areaLinks` cannot pair
  it. Proposed: the row presses the note's check for its own token and tags the save it creates
  (`cc.savedFrom`, as `cc.appliedFrom`), the row shows the save's Degree, and the GM gets Apply
  Stunned 1 or 3 by that Degree, with Undo.
