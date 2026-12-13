# Chat Cards

Feature id `chat-cards`, settings prefix `cc.`, i18n `GLCC.*`, CSS prefix `glcc-`.
PF2e only, Foundry v14 only (`minimumGeneration: 14`), off by default.

Every message in the PF2e chat log in the suite's own look, with the play in front: the Degree and
the total first, one Target Row per creature with what it takes and one press to apply it, and
Turn Groups that keep a Strike, its damage and its saves under one header. The words are in
`GLOSSARY.md` ("Chat Cards"); the decisions that are hard to reverse are ADR 0021 (one ink look,
PF2e's own buttons pressed per target), ADR 0020 (another feature's strip is a section inside a
Chat Card, not a plate), ADR 0022 (merged damage replaces two messages with one) and ADR 0026 (the
opposed DC's modifiers are recorded when the check is made).

## What the table sees

**One look.** An Ink and Signal plate, the Tension Clock card's language: `--glcc-*` aliases of the
core `--gl-is-*` tokens on the feature's own roots (`li.chat-message.glcc-msg`, `.glcc-card`). No
themes. The only per-player choice is density (`cc.density`, comfortable or compact).

**Reading a card.** A fixed crop keeps the speaker’s portrait beside the name as that name
wraps. Below the item, the result leads straight to its targets. The buttons stay on the
creatures they affect. The working and traits follow the actions so a long list of modifiers
cannot push a target away from its result.

**Reading a roll.** The total leads. Its action and Degree sit beside it, with the actual d20
and modifier on the right. Gold signals a critical success, paper a success, ink a failure and red
a critical failure. Strikes use PF2e’s words (Critical Hit, Hit, Miss, Critical Miss). Escape
(`action:escape`) uses the check words even when rolled on an attack modifier. In compact mode
the d20 opens the arithmetic and traits. After damage answers a Strike, its result and target
stay visible. Open the result to access the original buttons again. PF2e’s notes, reroll and
degree adjustments remain outside that fold.

On a fresh landing the engraved ring turns, the sloped edge prints across the total, then a
single glint crosses it. The portrait takes its tint from disposition. A critical briefly passes
the tint across the image. Reduced motion leaves the inlays still. No historic card replays it.

A damage total sits in the same column, on paper at face value, gold when a critical doubled it
or green when it heals. A roll with no Degree (initiative or a check against no DC) fits on one
line with the total on steel. Competence checks have their own band.

When something moved the
Degree past the total against the DC, a line per step says what and from what, in PF2e's order: a
natural ("Natural 20 · raised Hit to Critical Hit") and then PF2e's degree adjustment, an ability
such as Evasion or Juggernaut, or incapacitation ("Confident Evasion · raised Success to Critical
Success"). PF2e names the adjustment it applied only in its result line's tooltip
(`resultAdjustment` in `rolls.mjs`; `context.dosAdjustments` lists every candidate) and stores
`unadjustedOutcome` beside the outcome; `degreeSteps` in `read.mjs` is the one reading of both. The
lines follow the Degree's visibility, and a natural's needs the natural shown. A GM roll whispers to
every GM, the stream login too, so on a GM-only card only the truth reads them, and a row tells what
moved a save only from a save its viewer may read (public, their own, or whispered to them as a
player).

**How it was made.** Three quiet rows, all lighter than the Plate and the Target Rows (`working.mjs`):
- *The trait row* follows the working on a roll and the identity on a cast or item. It shows every trait PF2e wrote on the roll, in its words and
  order, PF2e's divider between the action's traits and the item's ("ATTACK | MAGICAL · VERSATILE
  P"), rarity in PF2e's colours (unique is a violet struck from the info and red tokens), the rules
  text on hover. It is read from what PF2e stored when the roll was made: a check's or a damage
  roll's flavor, an item card's header. A save shows the traits of what it resists (Fireball's), from
  its origin item, because "+2 vs fear" keys on them. A damage card under its own Strike repeats
  none. In compact, checks with a disclosure show their traits when the die opens. Other cards fit the row to one line once the card is laid out (`takeover.mjs` `fitTraits`) and
  the rest wait behind "+N".
- *The working* lists the roller's modifiers (`Str +4 · Master +11 · Potency +1 ·
  MAP −5`), then the opposed DC's own, led by whose ("Goblin Warrior 1's AC Off-guard −2"), then a
  damage roll's parts (`2d8 Slashing · Sneak Attack 1d6 precision · Str +4`). Only what counted is
  drawn: a toggle left off, a predicate that failed or a bonus out-stacked is left out (the
  Decisive Modifiers still re-stack with an out-stacked one). Comfortable shows it; compact folds it
  behind the die, which becomes a boxed press with a chevron (a damage card's is a chevron after its
  dice). A lone "Modifier +7" (an NPC) or a lone "6d6 Fire" is not broken down.
- *Decisive Modifiers* (GLOSSARY.md): a circumstance, status or untyped modifier on either side that,
  taken away alone, would have given another Degree. It gets a line among "what moved the Degree",
  first, in PF2e's order, in the help tone (paper, gold on a critical) or red: "⇈ OFF-GUARD −2 ·
  Goblin Warrior 1's AC · raised Miss to Hit". The line never folds; its pair in the working is
  boxed (the hurting one in steel there, so it says red once). Taking one away is re-stacked as PF2e
  stacks (the highest bonus and lowest penalty of each type, untyped all add), so a Heroism +2 over a
  Bless +1 counts only for the one point between them. The words are the bands before the natural's
  step, which says its own line. Ability, proficiency and item modifiers, PF2e's NPC lump (slug
  `base`) and pf2e-flatten's Flattened Level Proficiency (the level taken off every number under
  Proficiency without Level) are never decisive.

The working's roller side follows the breakdown's visibility (the truth, or PF2e's `showBreakdown`).
The DC's own modifiers and every Decisive line follow the margin's ("beat AC 16 by 18"): naming one
tells how close the roll came. On a GM-only roll only the truth reads them, as for the natural's line.

**Fortune, rerolls, Assurance.** A roll made twice draws the d20 PF2e set aside, faint and struck,
before the kept one (`rollTwice`, under the breakdown's visibility). A reroll says why in PF2e's words
and the other result, struck ("Rerolled with a Hero Point · other roll ~~12~~"), read off the reroll
message's content (`reroll-discard`). A fixed-value check names what it was rolled with where the die
would be ("ASSURANCE"). A spell's stat lines (Range, Targets, Duration, Defense) all stay above the
description's fold.

**Identity.** The speaker's eye band (the Cutline's framing) and a disposition medallion (friendly
star, hostile chevron, neutral diamond, boss crown, secret `?`); the item, spell or feat's own art
and name on the card's first line, and a kind line under it ("STRIKE · MAP −5", "SAVE · DC 21 · VS
FIREBALL"). A damage card right under its own Strike or cast in a Turn Group says the name once: no
title line. A spell's or item's description folds to its first two lines, with a chevron to open it.

**Damage.** The plate, then one chip per damage instance coloured from PF2e Areas' material table
(`MATERIAL_COLORS`; bleed is `DAMAGE_ONLY_COLORS`, a log-only colour) and named in words (three
or more types show icon and amount, the name in the tooltip), persistent and precision marked, then
the dice as they landed as thin outlines (so they never read as buttons) and the flat part ("+4").
A critical says ×2 once more in gold type.

**Presses.** Every press is a small icon button (28px, 24px compact) with a tooltip and an
aria-label; a mark beside the icon is a number or a mark ("×2", "20", "ALL", "USE"), never a
sentence. PF2e's own buttons are moved in and keep their words, out of sight. The paper press is the
card's next one: the Damage a Hit earned, the Critical a Critical Hit earned; ink is a lesser press,
an outline a toggle or an undo. A Strike's Damage and Critical sit on its target's row; Block and
Apply on the creature's row; Roll all saves and Apply all on the "N targets" line; a cast's Roll
Damage and Place template on its targets line; an item's Use beside its name.

**Target Rows.** On a Strike, a spell attack, a spell cast and their damage cards, one row per
target the creator had (`cc.targets`), plus every creature whose save links to the cast. Under the
name, a Strike shows the visible defence and signed margin ("beat AC 16 by 18" on hover). For an area the row
shows the save’s Degree, total and multiplier (basic saves: ×0, ×½, ×1, ×2). A save something moved says so under it, on a
quiet line of its own: "⇈ Confident Evasion · was ~~Success~~", every step on hover. Apply carries its amount ("♥ 15"). A row the
viewer may act on carries Roll save; the GM also gets Roll all saves and Apply all, and Undo per row
("took 11") and Undo all once applied. The target count toggles the list independently of the arithmetic. Where there is room, marks beside the count follow each visible result in order. Once a cast's
damage is rolled its rows fold behind that line and the damage card holds them. A damage card with
no rows applies to the selected tokens with PF2e's own strip, and says so.

**Saves from anything that calls for one.** A spell's cast card, a creature's own action (Breath
Weapon), a feat or a consumable whose card has an inline save link (one save; several links to the
same save count as one), and damage that calls for a save with no card before it (a sheet's
`@Damage`) each anchor the saves rolled after them. Roll save presses PF2e's own roller, in that
order: the spell's save button, the action's inline link, PF2e Toolbelt's row, and last the item's
own `@Check[...]` rolled through PF2e's Statistic. "Basic" comes from the spell, from the item's
`@Check` text, from Toolbelt's flag or from the link's label in PF2e's words.

**What it took, and why** (`iwr.mjs`). Once applied, a row says what really got through, PF2e's own
number: the offer is struck and the real one stands in the direction's tone ("took ~~18~~ 23", ember
when a weakness added, info blue when a defence took some off, steel when none of it landed). Under
the name, one line says why in PF2e's list: "▲ Weak to fire +5", "▼ Resists fire 3 −3", "⛨ Shield −5",
"⊘ Immune to fire", with the damage type in its PF2e Areas colour and PF2e's own wording on hover.
The why is a creature's secret: the GM sees it, everyone sees it on a creature with a player owner
(PF2e's own rule), and a player sees it once their party has truly learned the creature's Defense
section in the Creaturedex (a section held as a lie does not count). Before Apply the GM gets a
hint: a dashed "Weak to fire" with no number and a mark on the Apply press (▲ ▼ ⊘ ±), from PF2e's own
`test()` on the creature's defences; how much is PF2e's to work out on Apply. "Takes no damage"
folds into its row too, with no Undo (PF2e has nothing to revert).

**Merged damage** (ADR 0022). When the same creature rolls damage against the same targets twice in
one Turn Group (Double Slice, Flurry of Blows, Twin Takedown), the newer card offers Merge on a tab
hanging from its seam, carrying both totals ("32 + 15 = 47"). The merged card says the sum first, on
paper, with the summed per-type chips; then each source as a quiet line with its Degree and amount;
one Target Row and one Apply. Its dice belong to the sources, so it draws none; Split, on its title
line, gives the two rolls back. A message PF2e Toolbelt merged is drawn as the same card.

**Turn Groups.** Messages from one speaker in one encounter turn (`cc.turn`) share one header and a
spine; outside combat a two-minute window stands in. Whispers and takeover cards never join. A
grouped card's own time and delete surface in its corner on hover or focus.

**Privacy.** A whisper wears an info-blue strip naming its readers. A blind roll the viewer may not
read is one sealed line. A GM-only roll is one amber eye-slash mark. Degrees show only under
`seesTruth()` or PF2e's metagame results; a hidden breakdown hides the natural and the modifier.
The stream login is a player here.

**Competence (Flatfinder).** While Flatfinder is on with its badge setting at "skills" or "all", a
skill check (and Perception, under "all") carries its competence band as a section of the card
(ADR 0020), in place of the badge Flatfinder draws on PF2e's own card. A check against a DC keeps the
Degree on its stamp, and the band is named in its own section under the Degree's lines and the
working, set off by one hairline: the caption, the band in its tone, and a ladder of eight steps
sheared on the card's cut, lit to the band. A check with no Degree to show (no DC, which is what a
competence check proper and Flatfinder's Treat Wounds and Battle Medicine are; or a player PF2e shows
no results to) has the band as its result: the stamp says "17 / Solid" on steel, never in a Degree's
colour, and the section is the ladder alone under it. A Lore check and a natural 20 or 1 move the
band one step, and each says so in a chip. The band says the total, so it is in the model only where
the total is: a sealed card (a blind roll, a whisper to others) has none, for the stream login as
for a player. A natural's chip needs the die shown to that viewer; the band is the result either
way. It waits for the dice with the stamp, and its ladder climbs once as the card lands.

**Roleplay Chat.** Say, Do, Think, Narrator and OOC lines keep Roleplay Chat's body treatment; the
card gives each its own head (Say a quote node, Do an amber fist plate, Think a dashed thought
bubble, Narrator a book rule, OOC an outlined tag).

## How it works

Pure modules (no `game`, no DOM), which the check and the preview import:

| Module | Job |
| --- | --- |
| `rolls.mjs` | A stored roll's natural, modifier, total, Degree and damage instances |
| `working.mjs` | How it was made: `traitsIn` (PF2e's stored trait rows), `modifiersOf`, `damagePartsOf`, `stackSum` and `decisiveOf` (the Decisive Modifiers), `rerollOf`, `substitutionOf`, `rollTwiceOf` |
| `read.mjs` | `readCard(message, env)`: the card model for one viewer. Every privacy decision is made here; a field the viewer may not see is not in the model. `headingOf` splits PF2e's check titles short |
| `groups.mjs` | `summarize`, `turnGroups`, `areaLinks` (a cast, its saves and its damage cards) |
| `iwr.mjs` | What an applied row took and why (`readAppliedMessage`, `appliedView`), who may read why, and the GM's pre-apply hint (`iwrHint`) |
| `toolbelt.mjs` | PF2e Toolbelt's Target Helper saves, read off its flag (`toolbeltSaves`) |
| `merge.mjs` | `mergeOffer` (when Merge is offered), `mergeRolls` and `mergedMessageData` (the merged message), `sourcesOf` (ours or Toolbelt's), `splitData` |
| `render.mjs` | `renderCard(card, opts)`: markup only |
| `constants.mjs` | Names and tables, and `ownFlag` |

World glue: `env.mjs` (viewer, speaker, item, targets), `takeover.mjs` (moves PF2e's buttons and
Foundry's time and delete into the card's slots as icon buttons, folds a long description),
`apply.mjs` (a row's Apply and Undo), `host.mjs` (hooks, actions, Merge and Split, redraws),
`index.mjs` (the adapter).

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
The flavor is the only place PF2e stores a roll's notes, so a merged message writes its sources'
notes back into its own flavor, once each (`mergedMessageData`): without them a merged Flurry of
Blows has no Stunning Blows save to roll.
A GM-only note (a creature's affliction on its Strike) reaches only a viewer who sees the truth,
and says so: the GM tag in words on its own line, an amber spine and a dashed amber rim on the
card's ink. PF2e grounds every `[data-visibility="gm"]` mark in its light theme's `#e8e8ef`, which
under the card's pale type is unreadable, so the card restyles them all (a hidden DC too).
`venom=1&theme=light` on the preview shows it.
The body follows the same rule. A description the GM set "GM only" in PF2e's editor (a homebrew
creature's Breath Weapon) is removed unless the viewer sees the truth, since PF2e removes it only for
a non-GM and the stream login holds GM rights; for the truth it is a set-off block with the amber spine,
the GM tag leading its first line, at the body's own line height (PF2e's `inline-block` at `1em`
pressed the text against the rim and let the fold show a third line). The fold is stated in lines
(`2lh`), never pixels, and a template link ("40-foot cone") is a chip like the other inline links.

**Flags** are written on the creator's own message at creation (core `pf2e-message-flags.mjs`):
`cc.targets` (PF2e keeps only one target), `cc.turn` (when an encounter has started) and `cc.dc`
(the opposed DC's modifiers, ADR 0026); a message that already carries them (a merge, a split) keeps
its own. `cc.dc` is held from PF2e's `Check.roll`, wrapped through the suite's registry: its
context's DC is a live StatisticDifficultyClass built against the roll's own options (a flanked
goblin's off-guard is there and nowhere else), and PF2e stores only its number. Two checks can be in
flight at once (two roll dialogs), so each call marks its context (`gluniverseCheck`); PF2e stores the
context spread into `flags.pf2e.context`, and a message takes the breakdown of its own call only. A
PF2e reroll deletes the message and posts a new one with PF2e's flags alone (a deep copy, the mark
included), so the three are carried from the deleted message to its reroll, matched by that mark. A merged message carries `cc.merged`, its sources whole.

**Merge and Split are the only writes to the log.** Both delete first and create after. Foundry's
server deletes a batch all or nothing and refuses it whole when a message is already gone, so a
second press, or a second client merging the same pair, is refused instead of making a second
copy of the damage. If the create is then refused, the originals come back with their own ids.
Split is refused while damage applied from the merge stands (its Undo lives on that message) and
when the user could not recreate every source as its author. The offer's test runs again at the
press, on the log as it is then.

## What fails silently

- **"Took" is PF2e's `damageTaken`, never a sum.** PF2e passes it to its own actor update between
  Apply and its message, after IWR, hardness, a shield and temporary Hit Points, uncapped by the
  Hit Points the creature had; it is stored nowhere else. `noteTaken` catches it in
  `preUpdateActor`. An HP delta is capped at 0 HP and would read a killing blow as resistance.
- **PF2e's IWR list is in its message's content only** (`.iwr[data-applications]`, Handlebars
  escaped, `data-visibility` all or gm). The check pins the template and PF2e's bundle.
- **"Takes no damage" stores no `appliedDamage`.** A tag that waited for it never tagged an immune
  row, which then stood unapplied with Apply still offered.
- **Toolbelt's saves post no message.** Its Target Helper keeps them in its flag on the damage
  message, so a row that read only save messages waited forever on a save the table could see. Its
  own rows stand down under ours (`:has(.glcc-rows)`).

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
- **A merge that keeps two instances of one type** applies a resistance twice, and one that keeps
  both persistent formulas burns twice. `mergeRolls` sums by type (persistent and bleed apart,
  the larger persistent formula kept), and the check drives it on two captured rolls.
- **A merged card that keeps a source's critical** paints the whole sum gold. The reader clears it;
  each source keeps its own Degree on its line.
- **A merged roll that forgets it was a critical** gets past critical-hit immunity. PF2e reads that
  immunity off the roll's `degreeOfSuccess` and works out the doubled part from each term's own
  `crit` mark, so the merge keeps the higher degree and every term as it was. Two things PF2e
  applies to a whole roll cannot be kept for half of one, so those pairs are not offered
  (`mergeConflict`): rolls that bypass IWR differently, and a critical beside a hit when either
  carries precision (PF2e halves the precision of a critical roll).
- **A merge that widens an audience.** Two messages merge only when they were for the same people
  (blind or not, the same whisper list). A Toolbelt merge made in public can still hold a private
  source, so a source the viewer could not read on its own draws as "rolled in secret", with no
  item, total or Degree.
- **A redraw during a delete brings the card back.** Foundry queues `updateMessage`, and when the
  message's element is gone by the time it runs it posts the message as new. A merge deletes two
  messages and each one's hook redraws the other, so the host gathers redraws and runs them a task
  later, only for messages still in the log and still drawn (`flushRedraws`).
- **A moved Apply button applies the first roll.** PF2e finds a button's roll with
  `closest("[data-roll-index]")` on the box the button leaves, so the takeover copies the index
  onto the button. Clear templates is never hidden by the takeover: PF2e shows and hides it with
  its `hidden` class as areas come and go.
- **Early results.** Pending checks and damage cards conceal totals, dice, working, notes,
  target actions and merge offers. A linked cast waits for the save to settle too, including
  when another save redraws the cast mid-throw. Only a newly landed card plays the reveal.
- **A GM-only body reaching the stream.** PF2e strips `[data-visibility="gm"]` only for a non-GM, after
  the render hook, so a GM-only description drawn as it arrives is on the stream login's screen. The
  takeover removes the body's GM marks (and the notes') unless the viewer sees the truth.
- **A natural's line that names the adjusted Degree.** A natural 20 under Evasion moved the Degree
  twice; read against the final outcome it says "Natural 20 raised Failure to Critical Success".
  `degreeSteps` reads the natural against the Degree before the adjustment and the adjustment as its
  own step.
- **A reroll's stale `unadjustedOutcome`.** PF2e's reroll rewrites the outcome and the result line and
  keeps the first roll's `unadjustedOutcome`. The result line says whether there was an adjustment;
  when it says so, the Degree before it is worked out as PF2e does, from PF2e's natural (the d20, or
  a fixed-value check's number, such as Assurance's 10: `readCheck`'s `face`), the total and the DC.
- **Traits read from `context.traits`** are the action's alone: a Strike's is `["attack"]`, and the
  weapon's Magical, Versatile P or Deadly d8 are only in the flavor's `.tags.traits`. Read the flavor.
- **A modifier type read as a damage type.** A modifier's `type` ("untyped", "status") shares words
  with damage types; a damage part's type is `dtype`. Read the wrong one and every MAP says "Untyped".
- **Decisive without re-stacking** marks a status +2 that a status +1 would mostly have replaced, and
  without the NPC lump's exclusion every NPC save says its whole modifier decided it.
- **The DC's modifiers read live at render time** would be wrong the moment off-guard ends, and on
  every client that cannot resolve the creature. They are recorded at creation (ADR 0026); messages
  from before carry none and show the roller's side only.
- **A compact row clamped before it is fitted** hides traits behind no press. Only a row
  `fitTraits` measured (`glcc-traits--fit`) is clamped; an unfitted one wraps.
- **A competence band outside the reader** is a total handed out. `read.mjs` puts
  `card.competence` in the model beside `card.roll` and nowhere else; the host only passes
  Flatfinder's badge setting (`env.competence`), the renderer calls Flatfinder's own pure
  `competenceSectionHTML`, and the section's rules live in `flatfinder.css` under `.glcc-card`.
  Its only motion is under `.glcc-landed`, so the log on load and a redrawn card sit still, and it
  is hidden under `.glcc-pending`. Flatfinder's badge stands down while the body carries `glcc-on`.
- **A press with no handler** does nothing. Every `data-glcc-action` the renderer draws has a branch
  in the host's click handler; the description fold binds its own (it sits outside the card root).
  The check walks both.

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
(`pf2e-8.7.2-applied.json`), a Breath Weapon whose Reflex save Confident Evasion raised
(`pf2e-8.7.2-adjusted.json`), the flag shapes, the headings and PF2e's bundle seams. It merges
Valeros's two captured damage rolls and splits them back, reads a Toolbelt merge, and pins the
plates, every press's handler and every `GLCC.*` key the markup uses. It also pins Flatfinder's
competence section: who is handed a band (every message, every viewer), that nothing stored holds
one, that only a landing card moves, and a check with no DC.

To see it:

```bash
node tools/chat-cards-preview.mjs && node tools/preview-server.mjs
```

then `/.preview/chat-cards.html` (`as=gm|player|stream`, `w=400`, `compact=1`, `open=1` for every
fold open, `pending=1` for the beat, `merged=1` for Valeros's two damage rolls merged, `dcs=1` for
PF2e's "show DCs", `comp=skills|all` for Flatfinder's competence band (`bands=1` swaps the log for
the competence cases: with a DC and without, Lore, a natural 20 and 1, Treat Wounds, a blind roll;
`results=0` for a player PF2e shows no results to), `decisive=1` for a made-up `cc.dc` (the target off-guard −2) on every Strike, since
the captured messages predate it, `only=<ids>`). It runs the shipped reader, renderer and takeover on PF2e's real markup under
Foundry's and PF2e's stylesheets; PF2e's art and Foundry's icons are linked, never copied.
The preview cannot press a button: Apply, Roll save, Undo, Merge and Split need a live session.

## Not yet

- The eye framing waits on the Cutline branch: the band uses face framing's head crop until then,
  and the medallion and eye helpers move into core with it.
- Item, spell and action description cards keep PF2e's body under the card's header, folded to two
  lines (the rest of phase 2: traits folded, inline links as chips).
- A save rolled from a roll note (Stunning Blows' Fortitude save) is not yet linked back to the
  damage card's Target Row: PF2e's inline check carries no item origin, so `areaLinks` cannot pair
  it. Proposed: the row presses the note's check for its own token and tags the save it creates
  (`cc.savedFrom`, as `cc.appliedFrom`), the row shows the save's Degree, and the GM gets Apply
  Stunned 1 or 3 by that Degree, with Undo.
