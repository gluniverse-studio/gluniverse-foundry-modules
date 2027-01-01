# PF2e HUD (`pf2e-rail`) — the wiring

The original wiring was exercised in Foundry v14 / PF2e 8.7. The adaptive
command deck below supersedes the static tab and layout guidance in ADR 0013.
The visual fixtures and browser checks run without a live game.

| | |
|---|---|
| Feature | `pf2e-rail`, prefix `ph.`, i18n `GLRAIL.*`, PF2e only, off by default |
| Check | `node tools/pf2e-rail-check.mjs` (zero problems) |
| Preview | `node tools/pf2e-rail-preview.mjs && node tools/preview-server.mjs` |

## Commands in an encounter

The character, AC dial, segmented HP bar, Perception and saves stay in the
same place. Raising a shield brightens the inner ring of the dial. The turn strip carries the action diamonds and the reaction. On
your turn, the available tabs run along the foot of the deck, leaving the
whole width above them for the active hand. A narrow screen raises the hand
above the other controls. The empty area beside the compact HUD passes input
through to the map.

Between turns, choose **Commands** to reopen the deck, or press any tab icon
to jump straight to it. The back arrow stows it. A manual opening lasts until
your next turn, a change of character, a manual fold or the end of combat.
An open drawer stays available. **Keep commands open** (`ph.keepOpen`, off
by default) pins the full deck on this client across turn changes. It does
not pin an actor or change skill shortcuts. A manual fold (`ph.folded`) wins
even when a turn starts.

In the preview, use `?state=prepared&next=1` for the short deck, `&open=1`
to open it once and `&keep=1` to pin it. Press N for a new turn and X to end
it. The `portrait=1` switch supplies a sample manual crop.

## Who gets which rail

`subject.mjs` decides, from what the screen has in hand:

- a **player character** (controlled, else the user's own character) → the
  full rail; a **familiar or a player-owned NPC** → the slim rail;
- on the GM's screen, a controlled **NPC or hazard** → the creature or hazard
  panel, plus a hand of every non-PC token on the scene, hostile first; nothing
  controlled → the hand alone (the empty plate is drawn only when the scene has
  no creatures at all). A GM controlling a PC gets that PC's player rail.
- `ph.gmRail` off hides the GM rail on that screen.
- **A GM's pin** wins over all of it: the plinth's pin button (GM only) or the
  Actors directory's right-click (*Pin to the HUD*, `pin-menu.mjs`) holds the
  rail on one character, creature or hazard however the selection moves, and
  the plinth wears a *Pinned* slab until it is pressed again. The pin is the
  client setting `ph.pinned`: an unlinked token's own uuid, else the actor's
  (`pinKeyOf`), so a linked character stays pinned from scene to scene. A pin
  that no longer resolves is no pin, and the rail follows the selection. The
  host's method is `toggleHudPin`; the skill finder owns `togglePin`, and
  the check refuses a host method defined twice.

It never mounts on the **stream login** (`isConfiguredStreamUser`, read through
the stream feature's setting, which exists whether or not that feature is on),
and never beside **pf2e-hud** — the GM is warned once a session.

## Readers (`read.mjs`, pure)

An actor in, the fixture shape out (`tools/pf2e-rail-fixtures.mjs` is the
contract; the check holds every reader to it path for path).

- **Strikes** are `actor.system.actions` (id = index). Each variant's modifier
  is read off PF2e's own label, damage formulas come from
  `damage({ getFormula: true })` (the host caches them per actor until the actor
  or an item on it changes).
- **Blasts** are `new game.pf2e.ElementalBlast(actor).configs`. An actor with no
  `flags.pf2e.kineticist.elementalBlast` gets PF2e's fallback config, whose MAP
  labels are empty: the steps are then the blast statistic's own modifier at
  0/−5/−10.
- **Spells** come from `entry.getSheetData()` for each regular entry, addressed
  `<entry>.<spell>.<rank>.<slot>`; an empty prepared slot is a socket.
- **Items** are physical items with the `consumable` trait and a quantity —
  PF2e files Chalk and Rations as consumables too; the trait is what separates
  a potion from them. They are held as a hand of the same compact card as the
  spells (80 × 112, the Daggerheart card's 1 : 1.4), what is left on the
  pennant where a spell carries its rank, laid nearly flat.
- **Down and observing** are states of the whole rail. A dying or dead
  character's rail carries `data-down`: the strikes and deck dim behind the
  dying plate, and the gems, checks and drawers stay lit. A rail the user
  does not own is `data-readonly`: the host ignores every press but opening
  or closing a drawer and the fold, so every other press stops answering
  the pointer (a spell still peeks on hover) and the nameplate says
  Observing.
- **Reload** is PF2e Ranged Combat's, drawn only while that module runs: a
  weapon whose `system.reload.value` is 1 or more gets a Reload press beside
  its name, lit while it is empty. Loaded is the module's Loaded effect aimed
  at the weapon (`flags["pf2e-ranged-combat"].targetId`), or, under PF2e's own
  ammunition, a round among the weapon's sub-items.
- **Spell cards** are put down (`spent`) only when the card was its own
  resource: a prepared slot cast, or an innate spell out of uses. Cantrips,
  focus spells and a spontaneous or flexible caster's spells stay in the hand;
  PF2e marks a whole spontaneous rank `expended` when its slots run out, and
  that is the rank's count on the pennant, not the cards.
- **A cast throws a card away only when it spends that card**: a prepared
  rank slot (`data-slot` on a ranked card; a prepared cantrip keeps its card)
  leaves the hand upward and the hand redraws it put
  down. Every other cast is *played* — the card lifts and settles back into
  the fan (`is-played`) and stays pressable, because nothing in the hand
  changed and the host does not redraw it. A thrown card that no redraw
  replaces (a cast cancelled or refused) comes back after
  `TIMING.cardReturn`.
- **Party seats** are the plinth in miniature: the same art (`artOf` on the
  member's token on this scene, else its prototype token, so a ring
  cut-out stands over its plate) under the owner's `ph.frame`, drawn with
  the plinth's own figure markup scaled by `--gph-sk`. Hit Points are a bar
  on the plate's foot. Exploring, a seat names the member's exploration
  activity, for the GM and the party alike (it is not a number, so a
  LIMITED seat shows it too). Seats are compact (`--gph-sk: 0.24`, one name
  line and one numbers line).
- **Who is here.** The rail hides Foundry's player list, so the stack says
  it instead. Each seat carries its player (`playerOf`: the user whose
  assigned character it is, connected or not, else a player who owns it, the
  connected one first): a dot in that user's colour while they are online, an
  empty ring and a dimmed seat while they are away. Under the seats one line
  (`othersOf`) names everyone the seats do not stand for, GMs first and
  tagged, and counts the ones away (`+2 away`, named on hover); the viewer is
  left out. The host hands users in plain (`usersNow`) and redraws on
  `userConnected` and on a user's name, colour, role or character changing.
  The colour lands in a style attribute, so only a plain hex is kept.
  While the list is hidden the line ends in a **Players** press
  (`data-act="players"`) that gives Foundry's own list back until it is
  pressed again, with the rail stepping beside it: Foundry's list is the road
  to User Configuration (a user's colour, character and PF2e's per-user roll
  options), and for a GM to every other user's.
- **The portrait's frame** (`ph.frame`: `{ x, y, scale, src }`) is an offset
  and a zoom on one picture, so it names the picture it was made on and is
  drawn on that picture only (`frameFor` in `read.mjs`). The plinth and the
  seats resolve the same art (`artOf`: the token on this scene, else the
  prototype), so one character is one picture everywhere. A frame from before
  `src` is kept on a painting, and on a cut-out only while it keeps the
  cut-out's middle in its box (`keepsCutout`); one that throws it out was
  made on the painting (Aegis Fallen's party hung under their seats from
  exactly that). Unframed, a cut-out rests at its ring subject's scale
  (`restFrame`), zoomed about the square's middle, because a ring subject is
  padded. A cut-out is held to its box in a seat, and at the sides and the
  foot on the plinth. The frame is set on the rail (the frame button; the wheel zooms about the
  cursor, `zoomFrameAt`) or in the actor sheet's Portrait Framing window,
  which carries the plinth beside every other surface
  (`frame-panel.mjs`, registered through `core/portrait-panels.mjs`;
  [PORTRAIT_FRAMING.md](PORTRAIT_FRAMING.md)).
- **Exploration activities** are the character's own exploration items,
  then (world setting `ph.coreExploration`, on by default) PF2e's nine
  standard ones the character does not carry, by slug
  (`STANDARD_EXPLORATION`, ids pinned against PF2e 8.7's Actions pack).
  Picking a standard one copies it from `pf2e.actionspf2e` onto the sheet
  (`game.items.fromCompendium`, so its source is kept) and sets it.
- **Foes**: disposition is read off `token.document`, never the placeable.
- **Hazard Disable** text runs through `inlineText`, so
  `@Check[thievery|dc:18]` reads "Thievery DC 18" instead of printing raw.
- **The target** is the target *as the party knows it*: `knownStat` from
  PF2e Odds' ledger, as a range, unless `seesTruth()` or the target is an ally.

`readPlayer` does not put the skill suggestions on the deck: the host adds
them in `compose()` (`withSkills`), because they follow the MAP step, and the
MAP step is a **driven** value. In the reader it would turn every attack into a
shape change and a re-render.

## The host (`host.mjs`)

Renders on a shape change (`shape.mjs` `shapeOf`), drives on a value change
(`liveOf` → `drive.mjs`). Every hook schedules one refresh per frame, with a
`TIMING.refreshFallback` timer beside the `requestAnimationFrame`: a background
tab starves frames, and without the timer the rail never draws there.

It mounts `#gph-host` at `--gl-z-hud` in the bottom-left corner, running to
the right edge of `#ui-middle`. While a rail is drawn it hides `#hotbar`
(`ph.hideHotbar`; the Macros drawer shows the user's hotbar) and Foundry's
player list `#players` (`ph.hidePlayers`; a kept list keeps the corner and
the rail starts beside it), and gives both back when it is not. `/` opens the skill
sheet from the canvas only (never while somebody types).

**Putting things away.** Escape closes a peek or a drawer and is *eaten* when
it does: left to Foundry the same key also releases the controlled token, and
on the GM's screen the rail with it. A press anywhere off the rail closes a
drawer or a peek too. The skill sheet is the exception and stays open through it,
because targeting a token on the canvas is part of using it; so does the GM's
stat block, which is read while creatures are picked on the canvas.

**Tooltips.** The view states what a press is in `title` (it is pure, and the
preview has nothing else). On Foundry the host moves every `title` to
`data-tooltip-text` as markup lands (one MutationObserver on `#gph-host`), so
they open as Foundry's own tooltips in half the time. They open **beside**
the press, towards the middle of the screen (`sideTip` on pointerover, `D.tipSide`),
never above it: Foundry's own choice at the foot of the screen is upwards, and
the rail's lists, the party seats and the kits' pickers (the breech, the forms,
the stances) all run in columns, so a tip above lay over the row the pointer
went to next. A direction the markup states (the fly's) wins. Always `-text`, never `data-tooltip`: that one is rendered as HTML, and item
and macro names are whatever a player typed. A redraw puts away a tooltip
standing on a node it is about to replace.

**Peeks stand beside.** A card's, a Strike's or an action's peek opens beside the
thing it is a peek of, towards the middle of the rail, and above its plate
(`placePeek`, `besideX`): it covers none of the rail and nothing straight above
what it is about, where the pointer (or the canvas) goes next. A card or key
the pointer crosses on its way into a peek never swaps it.

**Cards stand for tokens.** Resting on a card in the GM's hand or on a party
seat lights that token on the canvas, the way the combat tracker's rows do
(`_onHoverIn`, only for a token the viewer can see); picking a creature the
screen is not showing pans to it. A redraw and an unmount let a lit token go,
since the card that lit it never hears the pointer leave.

**The wheel** over the spell dial or the hand turns the rank, one step a
gesture (`TIMING.wheelStep`). Nowhere else on the rail does it mean anything.

Stored: the portrait frame in the actor flag `ph.frame`; the finder's pins in
the user flag `ph.pins` (`{ [actorId]: slug[] }`); `ph.folded`, `ph.gmRail`,
`ph.hideHotbar` and `ph.hidePlayers` are client settings; `ph.coreExploration` is a world setting. **The action economy is stored nowhere**:
`turn.mjs` keeps a tally per actor on this screen, refilled when the combat's
`id:round:turn` key names a new turn of that actor, spent only in a started
encounter. It is a reminder, never a rule.

## What every press calls

No press opens a dialog of the HUD's own, with one exception: Treat Wounds
(below, "The Treat Wounds window"). Where PF2e shows its
`CheckModifiersDialog`, that is PF2e following the user's own setting.

| Press | PF2e call |
|---|---|
| Perception / save / skill | `actor.perception.roll` / `actor.saves[k].roll` / `actor.skills[slug].roll` |
| Strike step | `strike.variants[i].roll({ event })`; MAP then steps |
| Damage / crit | `strike.damage({ event })` / `strike.critical({ event })` |
| Blast step / damage | `ElementalBlast#attack({ element, damageType, melee, mapIncreases })` / `#damage` |
| Skill action (sheet, deck) | `game.pf2e.actions.get(slug).use({ actors, statistic, multipleAttackPenalty, event })` — `statistic` is the sheet row the press stands in, `multipleAttackPenalty` the MAP step pressed (the action's name rolls at the turn's own step), else PF2e's legacy function of that name; Earn Income → `game.pf2e.actions.earnIncome(actor)` |
| Spell card | `entry.cast(spell, { rank, slotId })` |
| Action / feat (peek Use) | `game.pf2e.rollItemMacro(uuid, event)` — PF2e spends the frequency and applies the self-effect (a turn or round frequency only in an encounter, below) |
| Post (peek) | `item.toMessage` / `spell.toMessage` |
| Toggle / stance | `actor.toggleRollOption(domain, option, itemId, value)` |
| Raise | `game.pf2e.actions.raiseAShield({ actors, event })` |
| Battle Medicine (the Medic bar, its drawer, the deck's peek, the feat card's `[[/act treat-wounds]]`) | `game.pf2e.actions.get("treat-wounds").use({ actors, rollOptions: ["action:battle-medicine"], target, selection? })` — `selection` (the rank) skips PF2e's dialog; the card's link opens it. Under Flatfinder's healing the same call rolls a competence check (below) |
| Treat Wounds (skills, finder) | the same action with no Battle Medicine option; the user's targets are the patients the immunity lands on |
| Reload (PF2e Ranged Combat) | `game.pf2eRangedCombat.reload()` — the module picks the weapon (it asks only when several could be loaded) and the actor (an open sheet, else the controlled token, else the user's character); the actions are spent on its `pf2eRangedCombatReload` hook |
| Item | `item.consume()`; resting on the card peeks (text, what is left, Use and Post), as a spell does |
| Hit Points (the numeral) | a field in the numeral's place: `−12` / `+5` → `actor.modifyTokenAttribute("attributes.hp", ±n, true)`, which is PF2e's `applyDamage` (temporary Hit Points first, dying after), as the token HUD's own field does; a bare number → `actor.update` clamped to 0…max. Owners only; the GM's creature panel has it too |
| Rest | `game.pf2e.actions.restForTheNight` |
| Macro | `macro.execute()`; the drawer's foot steps Foundry's own hotbar pages (`ui.hotbar.cyclePage`) |
| Hero point | `actor.update({ "system.resources.heroPoints.value" })` |
| Exploration activity | `actor.update({ "system.exploration": [id] })` (one at a time); a standard one the character lacks is first `actor.createEmbeddedDocuments("Item", [game.items.fromCompendium(doc)])` from `pf2e.actionspf2e` |
| Seat | GM: control that PC's token; player: open the sheet they can observe |
| Foe | control that token |

**Rounds are counted only in an encounter** (`core/pf2e-frequency.mjs`).
A turn or round frequency (Shift Immanence, Flurry of Blows, any "once per
round" action) is read full while the character is not a combatant of a
started encounter, and a use the HUD makes there spends nothing: the use runs
inside `useHeld`, and `installFrequencyHold` takes the drop PF2e writes out
of that update on `preUpdateItem`, so a use out of a fight never leaves it
spent for the next one. A value typed into the sheet's uses field is kept.
When an encounter starts, the active GM refills every combatant's turn and
round frequencies (`refillUpdates`; the start rides the first update's
options from `preUpdateCombat`), so a use spent from the sheet, a macro or
the last fight is back for round 1, a reaction before the first turn included. In an encounter PF2e counts and refills it as ever. Longer
frequencies (a minute, an hour, a day) are real out of combat and are never
touched. `tests/pf2e-frequency.test.mjs` pins it.

`presses.mjs` lists every `data-*` handle and `data-act` the view draws; the
check refuses one without a handler, and every finder slug PF2e's bundle does
not define.

## The light (`light.mjs`)

The rail's one moment that is not feedback. One WebGL2 canvas is prepended
to the `.gph` root after every render (the node and its context survive a
render) and stacked under `.gph-rail` (`z-index` 1 over 0): the plates are
opaque, so the light shows only on and above their edges, and the figure and
the held cards stay in front of it without a mask.

- **"in"** plays when your turn comes round (beside `D.ignite`) and when you
  get up from dying: a paper spark leaves the portrait, runs every plate's
  top edge left to right (fast, slowing at the far end), and lit smoke and
  sparks rise behind it.
- **"out"** plays when you go down (`relight(was, now)`; dying to dead plays
  nothing): the same pass in red, heavier with smoke, and the strikes and the
  deck dim (`is-going-down`) the moment it reaches them.
- **"home"** plays when your turn ends (going down outranks it): dimmer
  (`HOME_GAIN`) and quicker (`HOME_PACE`), it runs right to left, speeding
  up, and gathers behind the figure on the plinth.
- **On the GM's screen** a creature's turn plays "in" in its disposition's
  colour (`LIGHT_TONE`: red hostile, green friendly, steel neutral), and its
  card in the hand rises (`is-called`) and stays standing while the turn is
  its. The GM's turn key is read every refresh; the first read plays nothing.
- Each plate's edge flashes as the spark arrives: the host writes
  `--gph-lit-d` per plate from the inverse of the shader's own easing, so
  the CSS and the shader agree.
- The plate edges are measured at the start of a pass and handed to the
  shader as spans; every edge lights what stands above it and falls off past
  its ends, and the brightest wins, so no wall appears where two plates meet.
- Shed early (`SHED_ORDER = ["burst", "light", "flame", "hero"]`: only a kit's
  hero burst goes before it), registered with `Surfaces`,
  compiled in idle time after the first attach, motion claimed only while it
  plays, length `--gl-d-cinematic × 1.6` through the motion tier. Never on a
  folded rail or a hidden tab.

`pf2e-rail-check` pins the uniforms (every declared one written and looked
up), the stacking, the shed, the transition table and the purity. It cannot
compile GLSL: serve the preview and look (`&light=in|out&lt=0..1` holds a
frame).

## The moments (`moments.mjs`)

Everything the rail plays once is decided in one place: `momentsOf(was, now,
{ fresh })` compares the rail that was drawn with the one about to be (same
subject only; a change of rail plays nothing), and `playMoments` plays the
answer. `fresh` is the host's "a turn just started" (`Turn#sync` for a
player, a changed turn key for the GM). The preview calls the same two.

| Change | Moment |
|---|---|
| Your turn starts | the ignition and the light "in" |
| Your turn ends | the light goes home |
| You go down / get up | the light "out" / "in" |
| You become next (`upNext`, `turnbar.next`) | the bar knocks twice and its label pops |
| A Hero Point is spent | the gem cracks; with a roll echoed in the last `TIMING.rerollWindow`, its light streaks to that press and lands amber |
| A dying bead is lit / put out | it burns and the rail's edges flicker red / it exhales |
| A Trauma lands | the pip burns in, the span it sealed flashes shut, a tag stands beside the numeral |
| …and it was a Severe Blow | the tag says so, a cut crosses the vitals plate, the rail's edges flicker |
| A creature's turn (GM) | the light in its disposition, its card rises |

**On deck** is a state, not a moment: while the turn after the current one
is yours (`upNext` over `combat.turns`, skipping the defeated where core's
`skipDefeated` does), the turn bar's label reads "You're next" in an
outlined paper slab, the diamonds you are about to have are drawn in paper and
its top edge breathes. Whose turn it is now rides the title and the screen
reader. The canvas light never plays for it. An observer's rail is somebody
else's character, so the bar names them ("Valeros is next", "Valeros's turn",
`turnbar.observer`) and never says "you".

**A Hero Point's reroll** is PF2e's `rerollFromMessage`: it lowers the
points first, deletes the old message and posts a new one whose check context
carries `isReroll`. The host keeps the press the last roll echoed on
(`lastEcho`), so the spend streaks there and the reroll echoes there, both
within `TIMING.rerollWindow`.

**The dying beads** follow the dying value, whatever moved it: a recovery
check, a hit while dying (which burns, as it should), healing. Death plays no
bead; stabilising is the light coming back.

## Trauma (`trauma.mjs`)

While the `trauma` feature (docs/TRAUMA.md) is enabled, a character's Hit
Points show their Trauma. With it off the host imports nothing of it and the
model carries no `vitals.tw`: the rail is what it was. NPCs carry no Trauma.

The host asks the registry, loads `trauma/vitality.mjs` lazily, and hands its
reading to the pure reader as `ctx.trauma`. Every number is the feature's; the
rail restates no rule and reads no Trauma flag itself.

- **The numeral** is Hit Points over the whole maximum (`41 /49`), because
  under Trauma PF2e's prepared maximum is the ceiling and moves with every
  Trauma. `vitals.hp.cap` is the ceiling: low is read against it.
- **The bar** seals the span past the ceiling: a hatched plate and a seam in
  the Trauma's tone, lit in that tone from Trauma 3, with Drained's own share
  hatched in info. The half tick is half of what can be recovered.
- **The row** under it: five pips sheared on the cut, the penalty zone set
  apart, and "heals to 44" once the ceiling has closed in. Past the fifth the
  count is printed (`+1`, carried as Doomed). With Stamina on the plate the
  pips ride the numeral's line instead.
- **A reading with no maximum** draws only the pips; the meter stays PF2e's.
  (The shipped reader always hands one; the reader holds to it anyway.)
- **Before the feature's init** (the GM ticked it and has not reloaded) its
  readers say they are not `live()` and the rail reads none of its numbers.

A Trauma is the count rising; a Severe Blow is the newest logged event being
one, and new when it follows the last rail's event in the log (`after`; a log
rewritten back to an older event does not, and no clock is compared). The event
is kept out of the shape (`shapeOf`) and its beat lands on the rail the Trauma
just redrew. Nothing here is GM-only: a Trauma is posted to the table, and the rail
never mounts on the stream login. To see it:
`/.preview/pf2e-rail.html?state=martial&tw=t0|t1|t2|t3|t4|t5|drained|both`,
`&moment=trauma|severe` (keys 6 and 7).

## The Medic (`medic.mjs`, `medicine.mjs`)

Battle Medicine is not a class kit: any character with the feat (the slug, or
a reprint such as `battle-medicine-ff`) gets a green tab stacked on the turn
bar over the strikes — the press, the rank chip (DC, healing, the chance to
meet it) and the patients count — and a drawer (`drawer=medic`) with every
rank and every party member's standing with **this** healer: Ready, Immune, or
Immune · Medic when Medic Dedication can treat them anyway. Doctor's
Visitation sits at the drawer's foot when held. The model is `medicOf`
(pure); the rows are PF2e's DCs, or, while Flatfinder decides the healing
(`ffHealingOn()`: the feature and its `ff.healing` switch), no rows and
Flatfinder's table instead (`m.ff`, flatfinder/healing.mjs `healingTable`):
the chip says the Base Healing and the chance to reach it, the drawer every
competence band with its chance and what it does. A press then rolls at once
(there is no DC to choose).

One press rolls PF2e's own Treat Wounds action as Battle Medicine on the
target, at the rank picked (else the highest DC met at least half the time,
`pickRank`), with no dialog. The rules every surface reads are
`core/pf2e-medicine.mjs`; the one seam on PF2e's `TreatWoundsActionVariant#use`
is `core/pf2e-treat-seam.mjs`, which Flatfinder's roll rides too (`setTreatRoller`).
When the roll resolves the immunity is written, which PF2e leaves to a drag:

- **Battle Medicine** — PF2e's effect (feat-effects `2XEYQNZTCGpdkyR6`) on the
  patient after any attempt, marked with the healer (`med.immunity` flag and
  `context.origin`), 1 day, or 1 hour on a patient with Godless Healing or
  Robust Health. Another healer is not refused by it; an effect a player
  dragged on with no healer named refuses everyone.
- **Medic Dedication** is not a shorter immunity: once a day (once an hour at
  master Medicine) it treats an immune patient anyway, spent as a marker
  effect on the healer (`gl-medic-immune-treated`).
- **Treat Wounds** — PF2e's effect (`Lb4q2bBAgxamtix5`, 1 hour, 10 minutes with
  the healer's Continual Recovery) on the patients a HUD press named (the
  user's targets). A Treat Wounds rolled from the sheet names nobody and
  writes nothing.

Patients from outside the party (an NPC ally, a prisoner) are patients only
while targeted, listed after the party; a target's actor is used before the
world actor of the same id, so an unlinked token's immunity lands on the token.
A creature whose name is hidden from players (PF2e's `playersCanSeeName`) is
listed as "Unknown creature" with its token's art, never its portrait
(`patientFace`), on the bar, the drawer, the window and every notice.
Each patient row also says what their own feats add (`healingBonus`: Robust
Health's level, Godless Healing's 5, which PF2e adds itself when the healing is
applied) and when Battle Medicine leaves them immune for an hour. A healer with
Shielded Recovery and a shield in hand gives the ally PF2e's Effect: Shielded
Recovery with the immunity.

Who writes: the presser, when they may update the patient; otherwise the
authority GM over the suite socket (`pf2e-rail.medicine`), honoured only when
the attested sender owns the healer and the check message is theirs, recent,
of the right kind and not already spent, and only for a patient that check
aimed at (the message's own target, else the sender's targets, else a party
member with no token on the scene) and only as many as it treats: one for
Battle Medicine, one for Treat Wounds or Ward Medic's 2/4/8 (`treatCap`),
counted from the effects already written with that message. To see it:
`/.preview/pf2e-rail.html?medic=ready|immune|bypass|none|ff`, `&drawer=medic`.

**Treat Condition.** A healer with the feat sees each party patient's
clumsy, enfeebled and sickened under their row (`medic.mjs` `treatableOf`),
one 2-action press per condition (`data-medic="tc:<patient>:<slug>"`, refused
without healer's tools held or worn). The press rolls PF2e's Medicine with
`action:treat-condition` and `counteract` (`treat-condition.mjs`) and tags
the message (`med.tc`); the HUD writes nothing. The GM's copy of that card
(`seesTruth()`, never the stream login) carries a strip with the four degrees,
and the GM, who alone knows the source's DC and rank, presses one: PF2e's
`decreaseCondition` / `increaseCondition` apply it, once (`med.tcDone`).
Doctor's Visitation's 2-action form sits beside the 1-action one as a switch
(`visit2`): armed, the next Treat Condition (or the strip's Administer First
Aid) posts the Visitation's card first and costs two actions in all.
`&medic=treat|visit|notools`, `&tcgm=1|done` for the GM's card.

## The Treat Wounds window (`treat-view.mjs`, `treat-dialog.mjs`)

While the HUD runs, every Treat Wounds that does not already say its DC — the
sheet's skill action, an inline `[[/act treat-wounds]]`, Battle Medicine's
card, a macro, the finder — opens the HUD's own window in place of PF2e's
prompt (`setTreatPrompt` on the seam). It asks PF2e's questions in the rail's
skin: one card per DC the healer can attempt (DC, healing, a critical's
healing, the chance at the modifier PF2e will really roll, `actionMod`: the
Healer's Toolkit counts), the skill when Natural Medicine and the like offer
another, the DC modifier, Risky Surgery and Mortal Healing as switches, the
patients and where they stand, and one press that names what it rolls (1–4
pick a card, Enter rolls, Esc closes). Its answer is PF2e's `selection`, so
PF2e still rolls the check through its Statistic, applies the feats and posts
the healing with its Apply buttons. The patients it listed are the ones it
treats (one for Battle Medicine, the healer's cap for Treat Wounds): rolling
names them to the seam, and their immunity is written. Battle Medicine on a
patient already immune to this healer cannot be rolled; one the Medic
Dedication may still treat spends it. The root is `.gph-trw`; `.gph-twd` is
Trauma's doomed count on the rail and must stay inline. With
the HUD off, or on a client that draws no rail (the stream login, a pf2e-hud
world), PF2e's prompt opens as before (Flatfinder asks its own short question
while its healing is on).

Under Flatfinder's healing the window asks a competence check instead: no DC
cards and no DC modifier, the Base Healing for the skill chosen (Natural
Medicine's Nature rank counts), every band with its chance at the modifier
(Mortal Healing's +4 counted while its switch is on), Risky Surgery's table
while that switch is on, and a press that says "no DC" and what 15+ heals.
Battle Medicine there is Medicine with no switches (v2.2 words both feats for
Treat Wounds). Its answer is still PF2e's `selection` shape; Flatfinder reads
the skill and the switches and ignores the rank. To see it:
`/.preview/pf2e-rail.html?treat=treat|battle|natural`, `&ff=1` (`&risky=1`, `&mortal=1`).

## The MAP steps

The strike row's three MAP steps are three equal presses, and none is lit,
sized or marked by the step you are on: the turn bar prints the MAP, and the
row keeps still while attacks land, so every bonus reads at a glance. (A
live step that grew, faded and slid was tried and taken out: too much moved
to judge a number by.)

## What attacks, and what could go wrong (`risks.mjs`, `risk-read.mjs`, `risk-marks.mjs`)

**Red attacks.** Whatever has the attack trait (Strikes, blasts, attack spells,
Trip and the like) carries a red light at its foot: pressing it moves the MAP.
CSS dims it over the `data-map` the host already drives, so the steps
themselves stay equal and still. Using an attack-trait spell or action from the
HUD steps the tally too (`hasAttack`).

**Amber warns.** Nothing that warns is red. A press can carry, at most three:

| Mark | Says |
|---|---|
| a foe's face and a lit amber edge | that foe could react to this (Reactive Strike against a manipulate, move or ranged attack, and every reaction whose Trigger text names one) |
| "20% fails" and a dashed edge | a flat check stands before it: the target concealed or hidden, yourself grabbed, stupefied, deafened, dazzled or blinded. Several are taken together |
| a small sign | out of reach or range, past the first range increment, or the target is immune or resists every damage type of it |

Cards show them all, rows one (who could react, else the check, else the sign).
The peek, the press's name for screen readers and a skill action's tooltip say
each in words. A flat check all Strikes share is one line under the Strikes.

**A player's marks are made of what they have learnt.** `risk-read.mjs` is the
only file that reads another creature, behind one gate (`factsOf`): the GM and
the owner of a player character read the truth, everybody else the Creaturedex
snapshot handed out to them, a false one included. Reach comes from size and
the learnt Strikes. A foe the viewer can't see, or that is undetected, isn't
there at all. **What is left out is left out without a word**: never add a "?"
or an "unknown" mark, it would tell them that something is hidden.

**Marks are paint.** They are put onto the drawn rail after every draw
(`marks()` in the host) and never enter the model, so a token that walks or a
target that is picked doesn't rebuild the hand. Movement and sight are
debounced (`TIMING.risksAfterMove`), and only a node whose words changed is
touched. The client setting `ph.risks` turns the warnings off; the red light stays.

**What it can't know.** Whether a foe has already used its reaction this round;
cover and line of effect; a trigger that isn't in PF2e's English wording (the
Reactive Strike family is known by name); which of a foe's reactions needs
more than its trigger says. With the Creaturedex off, players see no foe
reactions. So a mark is a "could", and its absence is no promise.

Rules: `node --test tests/pf2e-risks.test.mjs`. To see it:
`/.preview/pf2e-rail.html?risks=1` (`risks=atk` for the red light alone).

## Skills

**The Skills tab is the plain checks.** Every skill and Lore is one press,
named whole, in the sheet's order (by name), three deep; a column is as wide as
its longest name. A Lore is its subject with the word small on a second line.
The keys never move, so nobody has to search for Athletics. Proficiency is the
rule under a key, in PF2e's rank hue; an untrained skill is dimmer. A deck too
narrow for sixteen names cuts none, hides none and scrolls none: the checks
become a block that rises out of the deck, as many columns as full names fit
(`@container gph`), so every skill is one press on a 900p screen with the
sidebar open. The sheet closes its lines up on a short screen
(`@media (max-height)`) and holds every skill at 900p without scrolling. The
tab prints no count, because it always holds every skill. A deck with
room to spare also shows the actions worth reaching for (the pins first, then
the best odds against the target, then the mode's staples) and a key that opens
the sheet.

**A key rested on offers its skill's actions (the fly).** A mouse that stays on
a key for `TIMING.flyOpen` raises that skill's row of the sheet over it
(`flyOf`, `V.SKILLFLY`): the same keys and the same presses as the sheet, so
an action rolled there is `useSkillAction` with that row's skill, MAP steps
included. The key under it is still the plain check. The fly stands beside
its key, edge to edge and foot to foot (`placeFly`), towards the middle of the
rail: the pointer walks sideways into it over no other key, and the keys above
and below stay in reach. Its rows' tooltips open away from the key; it closes `TIMING.peekClose` after the pointer leaves both, and with one
fly up the next key's follows at the card peek's pace. It lists every action
the skill can roll, whatever the mode, and leaves out what the sheet leaves
out (a trained-only action under an untrained skill). A finger's press never
opens it, and a key that flies carries no tooltip.

**The skill sheet** (`/`, the tab's ⤢, the GM's Skills press) is
`finderModel().rows`: Perception, the sixteen skills, the Lores, every one of
them always there. A row's head is that skill's plain check; beside it is every
action that skill can roll. Nothing is folded and nothing has to be opened.
Above them, while nothing is typed, stands one **Pinned** row: the character's
pins, each rolled with its best skill, so a pin is one glance away on any deck
(the rail's own keys show pins only where the deck has room). Its head is a
label, never a check, and the pinned actions keep their places in the rows below.

- An action several skills can roll (Recall Knowledge, Escape, Earn Income)
  stands in each of their rows and is rolled with **that row's** skill
  (`data-stat`). A statistic with no row of its own (Unarmed for Escape, Reflex
  for Grab an Edge) competes inside the rows the action has.
- A trained-only action under an untrained skill is not drawn.
- An encounter shows what can be done in one; exploring adds the exploration
  and downtime actions; typing finds any of them.
- Typing a skill's name keeps its whole row and puts the check first, so
  `/ath⏎` rolls Athletics. Typing an action's name keeps that action, and the
  row's check takes no key, so `/trip⏎` rolls Trip.
- Left and right step through the keys in reading order, up and down change
  row, Enter presses, P pins.

**MAP steps.** An action with the attack trait (Trip, Grapple, Shove, Disarm,
Reposition, Escape, Force Open) carries three presses beside its name, as a
strike's row does: first, second and third attack, each printing its own
modifier, none lit by the turn. A step hands PF2e that step
(`multipleAttackPenalty`), and PF2e applies its own penalty for it (−5, then
−10), which is what the press prints. PF2e's skill actions consult nothing
else: no weapon's agile trait and no rule element (its compendium rules all
select `attack`, a domain a skill check is not in, and Agile Maneuvers has no
rules at all). So `mapStepOf` reads the one thing that can lower it for a
skill, a MultipleAttackPenalty rule element whose selector is one of the
statistic's own domains (`athletics`, `skill-check`), takes the mildest whose
predicate holds, prints it, and hands PF2e the penalty itself as a negative
number, which `use()` applies unchanged. The action's name rolls at the turn's own step; `1`–`3` on the
sheet press a step of the selected action.

## The GM's stat bar

Over the creature panel, always drawn (`STATBAR`, from `statOf`): immunities,
weaknesses and resistances in PF2e's own labels (which already carry the value
and the exceptions), then every ability with no action to take (`actionType`
passive; reactions and free actions are among the moves already), then the senses. Two lines at
most. A passive is a press that peeks its text, as an ability chip does.
**Stat block** opens a drawer with the same facts whole, plus speeds, languages
each passive's text and the creature's listed skills as presses (the same
`data-check` a save uses); it stays open from creature to creature and through a
press on the canvas, and closes on its ✕ or Escape.

## The party's checks, and a call (`calls.mjs`)

**Party checks** (the press under the GM's party stack) is a grid: Perception,
the three saves and the sixteen skills down the side, a column per character,
the best modifier in each row marked. It stays open through a press on the
canvas, as the stat block does.

- **A number rolls that character's check in secret**: PF2e's own statistic
  roll with `messageMode: "gm"` and no event (an event would let a modifier key
  turn it public). The DC field, when filled, is handed to the roll.
- **A name calls for the check.** Each called player's rail shows the call over
  the turn bar: an amber slab, the check named whole at display size, their own
  modifier, the DC only when the GM ticked "show", and a paper Roll press. Its
  foot drains by the time it has left. A call ends when answered or put away,
  when the GM ends it, or after `CALL_LIFE`.

The bar over the grid composes the call as the sentence the GM would say, and the
line under it says it back before anything is sent:

- **To.** The column heads are the picker. Nobody picked is the whole party;
  pressing heads picks those characters (`callTargets`).
- **Roll.** How the roll is posted, in Foundry's own message modes
  (`CALL_MODES`): **Open** (`public`, the table sees it), **Private** (`gm`,
  the roller and the GM), **Blind** (`blind`, the GM alone sees the result).
  The player's bar says which before they roll, and the press hands PF2e that
  `messageMode`, for an open call too (left out, PF2e posts in the player's
  own chat mode). PF2e's check dialog still offers its own mode select, and Ctrl
  still turns any roll blind.
- **DC**, and whether players see it.

While a call stands, that line is the call: a seat per called character
(waiting, rolled and the total, or away with nobody connected), the count, and
the same drain. The total is printed after `diceSettled`; its tone is PF2e's
outcome where the roll carried the DC, else `degreeOf` against the GM's own DC,
which never left the screen. The stack's Party checks press turns amber and
carries the tally while a call is out.

A call is stored nowhere. Five rules keep it honest, and the check pins them:
a call is honoured only when the **server-attested** sender is a GM
(`meta.attested`; the payload's own claim is never read); `readCall` is total
and keeps only the id, a check from `CALL_CHECKS`, a mode from `CALL_MODES`,
the called character ids, a DC in range and the expiry; a hidden DC never leaves
the GM's client, because a DC handed to PF2e is printed on the card; a call for
some of the party is **sent** to those players alone (`callRecipients`: the
player a character is assigned to, else its connected owners; never a GM or the
stream login), one message per player, so no other client hears that it was
made; and each payload names only that player's own called characters.

The arrival plays once (`fresh`, `.is-fresh`): the bar is drawn out from its
left edge, the slab strikes paper and settles to amber, the horn rings, the check
and its press land in turn. A redraw never replays it, and the grid's own
changes (a pick, a mode, an answer) swap the drawer's body in place
(`redrawParty`) so the drawer does not rise again under the GM's hand.

## The echo (`echo.mjs`)

A roll's total (and its degree, where PF2e would show it: `seesTruth()` or the
metagame "results" setting) prints on the press that made it, when the message
arrives within twelve seconds from the same user for the same actor. Never on the stream
login, never for a blind roll (PF2e's secret trait — even on the GM's screen,
where the card already has it), never for a whisper this viewer is not in.

It prints when the message's **dice have landed**, not when the message arrives:
with Dice So Nice the two are seconds apart, and a total printed at once gives the
roll away under the dice still tumbling. The press is matched as the message
arrives (while it is still the pending one); the number waits on
`diceSettled(message)` in `core/dice-wait.mjs` and the button is looked up again
afterwards.

## Class kits (`kits/`)

The one mechanic a character's class plays every turn, drawn as a gauge on
the vitals plate's top edge (ADR 0013), with panels for the deep work. A kit
is keyed on the mechanic, never on a character: the first test in
`kits/read.mjs` `KITS` that holds wins (ikons, panache, quarry, monk, thaum, chamber).

| Kit | What PF2e tracks | What the kit adds | Presses |
|---|---|---|---|
| chamber | the weapon's ammunition sub-items, `strike.ammunition`; SF2e's Effect: Aim and its TokenMark | whether a shot let Aim's breath go (host memory) | the breech: choose a round (`pick`), load it (`weapon.attach`), unload (`detach`); Aim (the action and its self effect, on the one target), the deed toggle (spent by the watcher) |
| panache | `effect-panache`, the `all:finisher` toggle | Panache from bravado, spent by a finisher (the watcher) | the flame, the finisher chips |
| ikons | the `divine-spark` toggle's suboptions, Shift Immanence's frequency | nothing | a spark move (uses Shift Immanence), each ikon's transcendence |
| quarry | the slayer's actions and the playtest toggles | the quarry effect (`ph.quarry` flag + PF2e's TokenMark `quarry`) | mark/unmark, the trophy case, the arsenal choice |
| monk | the stance effect, focus as qi, `stunning-blows` | nothing | the stance, Flurry (two Strikes at the next MAP steps) |
| thaum | the `exploit-vulnerability` action and its frequency, the implements (`implement:<key>:equipped`, `weaponImplement`), the `implements-empowerment` toggle | Mirror's Reflection (a second token, `ph.reflection`), Intensify (`ph.intensify`), Exploit Vulnerability (`ph.exploit` or pf2e-thaum-vuln) | Exploit, draw an implement, Mirror's Reflection / Shatter, Empowerment, Intensify |

**The chamber reads rounds, never `remaining`.** PF2e's
`strike.ammunition.remaining` is the room left in the chamber (capacity less
what is loaded). The rounds are the loaded rows' own count, and a fired
round stays attached at quantity 0, so a reader that trusts `remaining`
draws a loaded rifle as Empty and a fired one as loaded. `loadRound` empties
the chamber when there is no room left, or when it holds another kind.

**The reload is the breech** (draft, 2026-11-30, reworked the same day;
`kits/breech.mjs`, `kits/view.mjs` AMMO). The chamber's panel is a rail
drawer like the deck's and the party's, risen over the gauge on the vitals'
left edge and headed by the weapon's name, built from the rail's own parts:
at its head the chamber, a slab with the round in it (or Empty in the
kit's tone); under it the rack, one rail row per kind of round carried, its
count at the right edge, an empty stack a hollow row. The chosen row is the
paper one, framed by the gate. The owner judged the first breech (a drum of
cartridges, a bolt with a lock lever, a chamber block, all standing over the
map with no plate) too separate from the HUD: a kit is a HUD instrument, not
a prop. **Reload only, chamber only** (the owner's scope): no barrel, stock,
drum, bolt or silhouette of any one weapon, and no shot is staged anywhere
(no report, flash, recoil, casing or scope). The arrow keys and the wheel
step the choice (`drive.mjs` `bindBreech`, `kits/breech.mjs` `rackStep`);
the chosen row is the one press that loads (`load:<id>`: Enter, the key
under the rack, or a press on the row), and every other row is
`pick:<id>`. The round in the chamber is the press that draws it back out
(`unload`).

| Step | What starts it | What plays | Sound |
|---|---|---|---|
| open | a press on the slot or Reload | the drawer rises, the rows deal in | `breech` |
| choose | arrows, wheel, a press on a row; Page Up / Page Down | the gate travels to the row; past seven kinds the rows slide a whole page and the page's pip lights | `detent` |
| feed | the load press | the round lifts out of its row to the chamber's mouth, half inside the slab, and the lip lights; the row stands hollow with its count; the round it replaces slides out | `feed` |
| seat | PF2e's change (the `load` beat) | the round is driven home and runs a hair past its seat on the lock (`RELOAD.lock`), and the detent takes it back; a light runs the chamber's lip on the cut, the scope's `seat` glint catches the round's lit edge at its leading end, the cut wipes the slab and Loaded stamps in the tag column; the row's count rolls to what it now holds and the kind the chamber held rolls back up; from `sink` the drawer goes down and the round itself, at its own size, drops out of the chamber into the gauge's slot, which takes the name (`land`) | `load`, `settle` |
| back out | PF2e refuses the attach | the round returns to its row, the chamber stamps "Won't seat" in red, the press is denied | `unload` |
| spent | PF2e spends the round (the `fire` beat) | the gauge's shipped 3px nudge; the slot reads Empty. Nothing on the breech | `fire` (a tick) |
| unload | the round leaves unspent (the `unload` beat) | it drops from the chamber toward the rack | `unload` |

Four things there fail silently. **A press only presents the round.**
`kitPress` puts the breech in the `feed` stage and asks PF2e; the round is
drawn seated only by the `load` beat, which only PF2e's own change causes, so
a refused attach backs out and a load from the sheet, a macro or another
client plays the gauge's short form. **The stage is the panel's state**, never
only the DOM's: PF2e's answer redraws the rail, usually before the round has
reached the mouth, and the redrawn breech carries the travel on from where it
was (`fed`, `--gph-bfed`) while the seat waits for it (`breechWait`). A stage
kept only in the DOM would snap the round to the mouth on every load. **The
gauge is silent while a load stands on the breech**
(`.gph:has(.gph-breech[data-stage]) .gph-kslot > *`): PF2e answers in a tenth
of a second, and a slot that named the round then would tell the ending
before the round had moved. **A spent round is told from an unload by the
round PF2e leaves attached at quantity 0** (`spent` in the model). If a PF2e
release starts deleting the fired round instead, every shot will play as an
unload.

The timing is one table (`RELOAD` in `kits/breech.mjs`): the stylesheet plays
the seat's steps from `--gph-klock`, which `drive.mjs` writes from it, the
knock's keyframe peaks on the same fraction, and `kitCues` times the sounds
from it on timers (a background tab starves frames). Lengths are `--gl-d-*`
tokens, so the motion tier scales the whole reload. The rack's measures are
the skin's: `--gph-bpitch` (`RACK.pitch`), `--gph-brow0` (row 0 under the
seat) and `--gph-bmouth` (the mouth under the seat). A row's lift
(`--gph-blift`) and the gate's place (`--gph-bat`, the one variable
`bindBreech` writes) are both measured from the pitch, so they cannot drift.

**The instrument moves on the answer, never a poster** (the owner, 2026-11-30,
RULES §12; the polish pass retired the §11 slash, speed lines and display-size
LOADED slab). Everything is the drawer at the rail's scale: the detent on the
lock (`gph-bdetent`), the light along the lip (`gph-blip`), the scope's glint
without its ring (`kits/scope.mjs` `seat`, played by `kits/act.mjs`
`seatBreech` on `RELOAD.lock`, measured by `drive.mjs` `breechTip`; the lip
light stands in where WebGL cannot play), and from `sink` the hand-off:
`drive.mjs` `breechHero` mounts the seated round, the chamber's own paper
slab, on the rail's root over the seat and drops it into the gauge's slot,
measured, as the drawer goes down; the chamber empties as it leaves
(`--gph-ksink`). About 830 ms at the shipped tier, every step a RELOAD
fraction, transforms and opacity only. It plays only on the long load (a
press on the open breech), never for a load from elsewhere.

**Form, not material.** The breech is drawn in the rail's inks in hard bands
(a lit edge, the body, a shade band, as a cel is shaded), never a
turned-metal ramp: the owner wants immersion and tactility over material and
shading, in the look the rail and the other features share (2026-11-30). The
feel is in the press and its answer, the travel, the snap, the count and the
sound. The one hue is the kit's tone, on the gate, the chamber's lip and the
round's pip; the round in hand is paper. While a load is in flight the rail's
redraw is held (`breechBusy`), so the chamber's seat is handed the presented
round in place (`D.breechHand`) before it snaps home.

**Counts, pages and names.** A count rolls only where it moves
(`kits/breech.mjs` `rackAfter`, `rackBack`): a round of the kind already in a
full chamber goes in after the chamber is emptied back into the pack
(`loadRound`), so on a one-round chamber its count stays where it is, while
the kind a chamber held rolls back up when another is seated. Past
`RACK.page` (7) kinds the rack is a window one page tall: the rows slide a
whole page on the pitch (`--gph-bpage`), never scroll, and nothing clips them,
since a presented round rises out of the window. The strip under the rack says
the chosen round's full name, on two lines where it needs them; the owner's
rule is full names on the HUD and no ellipsis. To see it: `?kit=chamber&drawer=kit&panel=ammo`
(`&bright=1` a parchment map, `&lag=3000` holds the feed, `&fail=1` refuses).

**Aim and One Shot, One Kill are an instrument** (draft, 2026-11-30, reworked
the same day under RULES §12; `kits/hold.mjs`, `kits/deed.mjs`, `kits/scope.mjs`,
`kits/view.mjs` LENS, MARKCARD, KILLCARD, CHAMBER_TIPS). SF2e's Aim (`aim`, its self
effect "Effect: Aim") marks one creature until the operative's next turn
(`target:mark:aim`); the reader takes the mark from the effect's TokenMark
(`aim.at.uuid`), and the host resolves it to the face and the name this viewer
may say (`markOf`, `kits/read.mjs` `aimed`). The first pass stamped words
("ONE SHOT / ONE KILL" on a band); the owner judged that cheesy, so now the
instrument itself transforms and the light is the sniper's own. At rest Aim is
the **mark card**, a strip hung on the gauge's top edge: AIM (a tone slab while
the breath is held), the mark's name, and at its right end the mark's face in
the reticle, both ends on the vertical seam.

| Step | What starts it | What plays | Sound |
|---|---|---|---|
| present | a press on the lens, one creature targeted | the card rises into a scope view: the face large and out of focus, the reticle's corners wide and drifting with the breath, a tone line running under the strip | `draw` |
| hold | PF2e's answer to that press (Effect: Aim is on) | over `HOLD.length` (`--gl-d-reveal`): the focus pulls (`focus`), the corners close and lock with the scope's glint, a contracting ring and an anamorphic hairline (`lock`), and the view settles back down into the strip (`settle`..`land`) | `hold` |
| unaim | Aim ends (SF2e takes the effect off) | the card drawn before the redraw is put back for one beat (`drive.mjs` `aimEnds`): the corners spring open, the face greys, AIM drains and the strip wipes off on the cut; the lens settles. No slab | `unaim` (the unpin) |
| refused | no target, several, or no effect | the press is denied; a card in flight shakes, says No mark, goes | `loose` |
| loose | the round is fired while aimed (once per Aim) | the shot's tracer runs down the strip into the face (`playLoose`, impact at `LOOSE_HIT`), the face flashes, the corners spring off, the card kicks and AIM drains; the name stays, in hairline, until SF2e ends the effect | `loose` |
| deed | One Shot, One Kill armed | its slab is struck into the press | `deed` |
| kill (hero) | a Strike's damage that carried the deed has landed (the watcher, after the dice), on the character's own rail | the **kill card** for one splash length (`kits/deed.mjs` DEED_HERO): it wipes up out of the gauge in soft focus on the face the hit landed on (`deedTarget`, else the mark) (`rise`), the focus pulls and it goes still (`still`), the tracer leaves the side slab (`shot`) and lands (`impact`: flash, kick, sparks), the hit's whole damage the message carries rolls up in the rail's numerals beside the deed's name in the rail's own type, the deed's own precision dice noted small under it (`tally`, `deedDamage`, `deedPrecision`), and the card folds into the deed's press, measured (`fold`) | `hold`, `slam`, `stamp` |
| cut | the deed put away by hand | a hairline crosses it on the cut and its top slides off | `cut` |

**The scope** (`kits/scope.mjs`, `KitScope`) is one WebGL2 canvas per HUD laid
over the card for each play: `glint` and `shot`/`kill`, device-pixel hairlines,
registered with `Surfaces`, shed on the kits' `burst` step, motion claimed only
while it draws; where it cannot play the cards keep a CSS line (`data-gl`
absent). **The hover** is Foundry's tooltip, as on every kit (`CHAMBER_TIPS`:
`title` the host turns into `data-tooltip-text`, in `gph-ktip`): the lens and
Aim's card at rest, the slot and Reload, and the deed each say what the part
is, its cost and state, its numbers (mark, how long, breath, first Strike,
round, reserve, reload cost), its rules text as the item states it
(`kits/read.mjs` `ruleOf`; the deed's from the feat that grants its toggle),
and what a press does. A card in flight carries no tip.

Aim's card rises by its clip (`gph-mcrise`, `gph-mcopen`), never its box; the
settle back into the strip still moves the card's height and the face's
width, because a transform would scale the corners' hairlines and the face's
crop, so the card is a layout root (`contain: layout`) while it does.

Aim's benefit is not spent by a shot (it lasts until the next turn), so only
the breath is: whether one was let go is the host's memory per effect
(`aimLoose`), never stored. The press presents and PF2e's answer commits, as
the breech's: a diff never locks the card (`aimHold` filters the `aim` beat,
and the rail's redraw is held while a press is in flight). PF2e leaves the
deed's toggle on, so the watcher turns it off after the dice of a Strike's
damage that carried `one-shot-one-kill` (`deedSpends`), on one client; every
client hears it first (`onDeedSpent`), and the host plays the hero only on that
character's own rail (never the stream login), with the message this viewer
may see, holding its redraw for the length (`heroUntil`) and dropping the
diff's `cut` that follows. To see it: `?kit=chamber`, A aims, B fires, Z ends
the Aim (the next turn), `&aimed=1&deed=1&loosed=1` for stills, `&hold=present`
for the press in flight, `&heroseek=0..1` freezes the kill card, `&dmg=` the
damage it shows, `&targets=0`, `&failaim=1`, `&dice=` (ms before the deed is spent).

**Marking a quarry: the slot's eye window unfolds into a quarry card and folds back**
(reworked 2026-11-30 after the owner judged the v2.21 beat cheesy, RULES 12;
`kits/mark.mjs`, `kits/view.mjs` QUARRY and QHERO, `kits/scent.mjs`). At rest
the slot is an EYE WINDOW: the quarry's eyes in a 30 x 16 band (the token image
as a background, at the eye line), held by four corner brackets in the tone
(`.gph-kbr`, the reticle drawn as HUD parts), the name this player may say
(`host.nameOf`; a hidden name reads Target) and the QUARRY tag. An image that
fails leaves the reticle glyph under it. Marking stays one press on the empty
window. On PF2e's answer the instrument itself transforms for one
`--gl-d-cinematic` (`HERO`): the window unfolds into a card the gauge's width
standing on it, the eyes still unlit, the name coming in dim; a band of the
tone's light runs along the vertical seam and lights them (a sleeve of the unlit eyes
carried off, its face held still, transforms only); the brackets close in from
the band's corners and lock; a glint crosses the eye line; the name brightens
and the slot's own tag stamps beside it. The open and the lock keep a splash's
pace (about 140 and 340 ms in); the length goes to the hold, so the name is on
the card for about 0.9 s and is read. Then the card folds back into the window, and a spectral wisp of the tone
trails the fold and rises away (`QuarryScent`, WebGL2, registered with
`Surfaces`, shed as "burst", a CSS afterimage without it). No poster type, no
slash, no ring.

| Step | What starts it | What plays | Sound |
|---|---|---|---|
| present | a press with one creature targeted | the window takes the target: its eyes grey and dark, the brackets open wide, a tone hairline round the slot, the name dim (`PRESENT`) | `card` |
| hero | PF2e has the effect (`commitMark`, from the answer to the press) | above the gauge: the window unfolds (to `HERO.open`), the light crosses the eyes and the brackets lock (to `HERO.lock`), the glint and the name, then the fold into the window (from `HERO.fold`) with the wisp (`SCENT`) | `card`, `pin` at the lock, `whoosh` at the fold |
| commit | the fold reaching the window | the window comes back, the brackets snap shut, the light crosses the slot once, the tag stamps and the gauge nudges (`MARK.stamp` of `--gl-d-move`) | (none after a hero) |
| deny | the press with none or several targeted | the slot shakes and says "Target one creature" in the tone (`DENY`) | `deny` |
| refused | the effect was not made | the presented target goes back out of the slot; no hero | `deny` |
| unmark | the quarry effect is gone (any client) | the brackets spring back open, the tag is gone | `unpin` |

**Every part of the kit says its whole rule on hover** (RULES 12): the window,
the trophy chip, each trophy, each arsenal choice, Claim Trophy and Reinforce
Arsenal carry a `title` that the host turns into Foundry's tooltip
(`data-tooltip-text`), in the kit's tooltip class (`data-tooltip-class="gph-ktip"`,
`white-space: pre-line`): the action's name, cost and frequency, its rule as
plain text (`kits/read.mjs` `ruleText`: enrichers become their labels, tags go,
cut near 300 characters) and what a press does.

A mark from the sheet, a macro or another client plays the slot's commit at
once, with no hero: the hero is the answer to this player's own press. While a mark stands the host's `marking` is drawn into the kit
(`o.kit.marking`), the rail's redraw is held (`markBusy`) and the diff's
`mark` is dropped, so only the answer to the press commits it. To see it:
`?kit=quarry` (played on a stand-in slayer, `KIT_SLAYER`): press the reticle
or Q, Y cycles the targets (`&targets=0|1|2`), `&hidden=1`, `&broken=1`,
`&marked=1`, `&fail=1`, `&lag=`, `&stage=present|pin|deny|refused` for a still,
`&noscent=1` for the CSS afterimage, `&tip=<selector>` to open a hover (the preview
stands in for Foundry's tooltip).

**The eyes are aimed by the suite's face locator** (`core/face-frame.mjs`,
docs/FACE_FRAME.md) where it has the art: the host's `faceOf` reads its cache
(`peek`) and `kits/mark.mjs` `withEyes` turns the entry into an inline crop for
the window and the card's band (`cropFor(..., { eyes: true })`, `EYE_SHOT`: the
eyes and the bridge in the window, brow to mouth in the band with the eye line
at the locked brackets' 48%; never more than two device pixels a source pixel).
Art not analysed yet is asked for once and keeps the stylesheet's crop (50% 38%,
cover) until it lands, as does art with no head found. The preview stands in
hand-marked entries for its two targets (`&face=0` for the stylesheet's crop).

**A weapon under PF2e's own ammunition** (it has `system.ammo.capacity`) reloads
through the chamber's panel even while PF2e Ranged Combat runs, since PF2e's
sub-items are the truth; that module's Reload stays for weapons without it.
The panel is the pressed row's weapon (`chamberOf(actor, strike)`), held or not.
Forms are captured by a GM with
`game.modules.get("gluniverse-foundry-modules").api.features["pf2e-rail"].captureForms(actor, weapon)`.

**A weapon's forms** are a table on the weapon (`ph.forms`, `ph.form`),
captured once from the copies a player made of it (`captureForms`: the
same-handed melee weapons of another base item). A GM's capture files the
copies in a world folder ("<name>: archived weapon forms") before taking
them off the character. A shift (`formPatch`) writes only `FORM_FIELDS`
(name, img, base item, group, category, damage, traits, range) and keeps
`magical`. The weapon's id, runes and every rule pointing at it (an ikon)
survive, which a copy would not do.

**Panache is the gauge's readout at rest, and the instrument transforms when
PF2e answers** (reworked 2026-11-30 after v2.21, RULES 12; `kits/panache.mjs`,
`kits/flame.mjs`, kits/view.mjs PANACHE and PANACHE_HERO). At rest it is the
rail's own parts: the flame press carries a tone slab cut on the vertical edge
(`.gph-kfill`), the whole press while Panache is full, a stub under the glyph
with its turn stamped on it (`1`) while it is brief. Precise Strike's numeral
rolls in a window (`.gph-kroll`). The finishers are a count chip on the gauge
(lit while one is armed) that opens the finishers' drawer, where every
finisher is named in full, with its cost and the line of rules it plays by,
and armed with one press.

The v2.21 beats stamped poster-sized words (PANACHE, FINISHER) and slashes;
the owner found them cheesy. Now the flame is the fencer's light: a bravado
that lands draws a **flourish** in it (a blade's arc over the press that
curls down into the wick and lights it, shedding embers), and the gauge lifts
a **card** off its own top edge on a hinge, at the rail's own type, saying
what the flame gives (Precise Strike `+N`, the finisher's `+Nd6`) and how
long it lasts, then folds back down into the gauge, where the numeral rolls
in lit and the finishers' count takes the light. A finisher that hits is a
**lunge**: the press draws back, the flame is drawn out of it into a line
along the rail, the finisher's card is written in behind the point, the point
strikes (a four-point star, a ring, embers thrown forward), and the vertical seam
slices the card in two as the gauge's slab is wiped out. A miss lunges short,
sags and drops its embers; with a finisher armed that still deals half Precise
Strike on a failure (Confident Finisher, `half` in kits/read.mjs) it leaves a
dim ½ and its dice where the point fell short, never on a critical miss
(`spendCause` answers `fumble` for one, and `grazeOf` decides). Both cards
are the gauge's width, stand on it and are at most 50px tall, so the whole
moment stays over the vitals column: never over the strikes or the turn bar
beside it, never under the party list above it.

| Moment | What starts it | Length | What plays | Sound |
|---|---|---|---|---|
| full | `ignite`, not brief | splash, 720 ms | the press dips; the flourish; the wick takes (bloom), the slab wipes in, a light runs the gauge's top edge; the card stands up (Panache, Until spent, Precise Strike, Finisher) and folds into the gauge | `strike`, `catch`, `panache-stamp` |
| brief | `ignite`, brief | reveal, 620 ms | the same with a short flick and the short card (Ends next turn, Precise Strike); the gauge lands on its stub | `strike`, `catch-low` |
| stoke | `stoke` (a brief flame made full) | move, 420 ms | on the gauge: the stub fills to the whole slab, the edge light runs | `stoke` |
| release | `spend`, a finisher's damage | slow, 920 ms | the press jets and draws back; the lunge writes the finisher's card (its full name, `+Nd6 precision`); the point strikes; the cut parts the card and wipes the slab | `flare`, `finisher`, `snuff` |
| lost | `spend`, a finisher that missed | reveal, 620 ms | the lunge falls short and sags, embers fall (a dim ½ for Confident Finisher on a failure); the cut wipes the slab, smoke | `finisher`, `snuff` |
| gutter | `spend`, anything else | move, 420 ms | on the gauge: the stub drains back, smoke | `gutter` |

The timing is one table (`PANACHE_BEATS`): `kits/flame.mjs` writes it on the
gauge and the card as `--gph-p<step>` with the moment as `data-pan`, the
shader is driven from `flameFrame`, and `kitCues` times the sounds from the
same rows. The one effect is a WebGL2 canvas over the gauge and the card's
box (286 × 130, the vitals column), drawn only during a moment. It is registered with
`Surfaces`, claims motion only while it draws, and is shed through
`SHED_ORDER`: `flame` (the card still lifts and parts with no light), then
`hero` (the gauge plays its moment alone). Hover says the rules: the flame
(how it is gained, what it gives, what a press does), Precise Strike (its
rule and the finisher's dice), the finishers' count (what a finisher costs the
turn) and each finisher in the drawer (its whole rules text, `rulesText` /
`gistOf` in kits/read.mjs). Why Panache went out is read on every client from
the finisher's own chat message (`spendCause`); the finisher the card names is
the one armed in the kit before the spend (`mo.kitWas`). It plays only on the
character's own rail (`host.panacheFor`), never the GM's, another player's or
the stream login's, and stands down while Critical's cut-in is up. To see it:
`?kit=panache` (keys 1–5, A; `&play=full|brief|stoke|release|lost|gutter`,
`&seek=`, `&noflame=1`; `&noshed=1` holds the flame and the card against the
frame budget, which headless Chrome sheds). Every part's hover is Foundry's tooltip in the kits' class (`data-tooltip-class="gph-ktip"`, a line per fact): the flame's state and how it is gained, Precise Strike at the character's level, the finishers' count with each finisher, and each drawer row's whole rules with its hit and miss damage.

**Panache is written by one client**, after the dice land: the first active
player owner of the character, else the active GM (`writesFor`), and never
the stream login. A success lights it, a failure that is not critical lights
it until the end of the next turn, and a finisher's damage roll (or its
miss) spends it.

**The monk's instrument** (draft, reworked 2026-11-30 after RULES 12; `kits/monk.mjs`,
`kits/monk-hero.mjs`, `kits/view.mjs` MONK, STANCES and MONK_TIPS). On the gauge:
the stance's slab, the qi pips, Stunning Blows as a lens (its mark: two strokes
on the cut meeting a diamond) and the Flurry press with its two Strike slots.
The gauge is as wide as the vitals plate; a worded Stunning Blows chip pushed
Flurry's slots and cost off its right edge, and a stance name longer than eight
letters steps down to the meta size; where it still does not fit (Wild Winds,
Monastic Archer, Clinging Shadows) the slab gives way and the name breaks onto a
second line (printed whole, never cut). The stance slab opens the
stances drawer: a slab per stance, the held one tagged HELD, the Flurry row with
the worded Stunning Blows chip.

A press presents a stance and PF2e's answer commits it: the drawer's slab fills
on the cut while its mark turns a sixth onto itself and HELD slides home; on the
gauge a ghost of the stance slab, at its own size and place (no wider than the
gauge leaves its slab), clears and draws in on itself while the qi (WebGL) is
drawn off the slab's outline into the sigil, fills on the cut behind a paper
edge under the new name, locks with one paper flash as the sigil's arms flare
once, and lets the breath out along the gauge's top edge, then hands over to the
redrawn gauge (which plays no short form of its own under it). Flurry
arms its slots; each fills once its Strike's dice land, and the slot is fired up
the cut (a hit bursts into qi sparks, a miss whiffs as a paper hairline); two
shown hits fuse the slots and hang a small "2 hits" tag.

**Stunning Blows follows PF2e's rule**: both Strikes at one creature and EITHER
hits (and deals damage). The kit never reads the creature. A Flurry that threatens
it arms a watch (`host.stunWatch`; in an encounter until the Flurry's turn ends,
`stunTurnEnded`; outside one `STUN_WATCH` long) and the chip waits
(`data-stun="wait"`). PF2e puts the Fortitude save on the damage card (the feat's
roll note, an inline check against the class DC); the save it rolls is matched by
`isStunSave` (a Fortitude save, origin the monk, DC his class DC (PF2e stores a
save's DC as a bare value), by the creature struck, inside the watch), heard
through `watchKits({ onSave })`, and answered once its dice land
(`stunSave`), as far as PF2e would show this viewer the save: a failure opens the
chip into a card (Stunning Blows, Landed, and "Fortitude failed against DC 21"
only where the viewer may see DCs, `host.dcShown`: seesTruth or PF2e's "show
DCs"; a critical failure a heavier edge and rupture), a success a quiet
"Resisted" tag, a degree this viewer may not see only "Save rolled". The watch is spent and
nothing of the creature is kept. Every beat is `MonkHero`, on this screen only;
the qi is one WebGL canvas shed through `burst`, with a CSS ring under it for the
stun.

Every kit part carries its rules in Foundry's tooltip (`MONK_TIPS`: the stance's
own rules text through `plainRules`, the Flurry Strike's two bonuses, the class
DC, what a press does), in lines (`data-tooltip-class="gph-ktip"`).

To see it: `?kit=monk` (S the drawer, Shift+F a Flurry, Q/W qi; `&hits=2|1|0`,
`&letgo=0|1`, `&dice=`, `&stun=0`, `&save=fail|crit|pass|hidden|none`,
`&savein=`, `&dcs=0`). The preview stands in for Foundry's tooltip.

**Reaper's forms and spark** (2026-11-30; `kits/shift.mjs`,
`kits/spark.mjs`, `kits/card.mjs`, `kits/burst.mjs`, `kits/view.mjs`
FORMSHIFT and SPARKLIST). A shifting weapon's forms are a rail drawer over
the strike row's form cell: one slim slab (52px) reading the form in hand, a
flat silhouette glyph at its cut end built from the form's own PF2e fields
(group, damage type, die, reach), and a row per captured form. The arrows,
the wheel or a press move the selection (its outline lies over the glyph as a
dashed ghost, "into …" in the facts' line); Enter or Shift presents it, and
PF2e's answer morphs the silhouette from the socket to the tip (`SHIFT`, the
forge's light on its front). The stage's hover has the whole form (damage,
group, reach, traits, what a shift does). The divine spark moves on the
gauge: a press on another ikon presents (corner ticks close on it), PF2e's
answer (Shift Immanence, once a round in an encounter, free out of one) carries the spark
across and seats it (`SEAT`), and the immanence card (`CARD`, under two
seconds) slides up out of the gauge, placed clear of the party's seats and
the turn bar. A transcendence (`TRANSCEND`) sends a column of the soul's
light up out of the ikon (`KitBurst`, registered with `Surfaces`, shed
first; a CSS fallback) and lets the spark loose. A press mid-beat is
refused. Every ikon, the spark tag, the transcendence and every form carry
a hover whose first line is the essence and the rest PF2e's rules. Reaper
keeps violet.
To see it: `?kit=ikons` (M a new round; `&panel=forms|spark&sel=&stage=present`,
`&loose=1`, `&combat=1`).

**The thaumaturge** (2026-12-09; `kits/exploit.mjs`, `kits/view.mjs` THAUM
and TVHERO, `kits/act.mjs`). Keyed on the `exploit-vulnerability` action. The
gauge plays two things: Exploit Vulnerability and the implement in hand.

- **The EV slot** holds the mark's eyes in the quarry's window and the value, in
  the rail's numerals. The mode's full name is a tag hung off the gauge's top edge
  above the slot (`TVMODE`): Mortal Weakness a slab, Personal Antithesis an
  outline. At level 9 the lenses leave the slot no room for a full name, and the
  owner's rule is full names, never abbreviated. The mark's name is in the hover
  for the same reason.
- **The implements**: a lens per implement, paper when held. While the reflection
  stands, the mirror's cell is split on the cut into the mirror and its reflection
  (in the tone, mirrored).
- Then Implement's Empowerment and, from level 9, Intensify Vulnerability: one
  lens, or a chip per implement while both are in hand (`intensify:weapon` → the
  module, `intensify:mirror` → the kit's effect).

The mark's face and name come through `host.markOf`, so a hidden name reads
Target; the reader carries only the mark's uuid.

**Exploit Vulnerability** has one engine per press. The HUD uses
`game.pf2eThaumVuln.exploitVuln()` when available so existing tables keep
the module's feats, settings, rerolls and macros. Without that API the
Thaumaturge gauge runs the built-in action. **Use** in the Actions tab
follows the gauge. **Post**, sheet actions and macros keep their usual behavior. End active exploits before switching modules so the old
module can remove its target effects.

`evGuard` checks one visible creature, the owner's token, an implement in
hand, the remaining frequency and, for a built-in roll, Esoteric Lore.
The module can waive the implement requirement. Only the module needs a GM
online and the owner's token controlled, since it reads the selection and
asks a GM to update the target. Both paths spend a rolled check once, with
`useHeld` preserving round frequency outside combat.

**Built-in roll.** The actor's Esoteric Lore statistic rolls against the
standard DC for the target's level, respecting proficiency without level.
Cancelling the check preserves the mark and costs nothing. Once rolled, the
previous mark ends even if the player closes the chooser. If the roll is
hidden from the player, the GM resolves the outcome manually. The rail
also respects the external module's setting to hide weakness values.
For visible checks, failure gives
Personal Antithesis automatically. Critical failure grants Off-Guard until
the next turn. On success the local chooser (`kits/ev-choice.mjs`) offers
Personal Antithesis and the greatest weakness if one exists. Only critical
success shows all immunities, weaknesses and resistances and offers every
tied greatest weakness.

**Damage.** `kits/ev-rules.mjs` builds one self effect with the reading in
`ph.exploit` and the token UUID in PF2e's TokenMark. AdjustStrike makes
Strikes against the mark magical. At Apply, PF2e's EphemeralEffect prepares
a custom Weakness on the recipient's contextual clone, gated by origin
and recipient signatures and the Strike's base damage type. PF2e resolves
weaknesses and resistances. Removing the effect ends the benefit without
any target cleanup. Matching creatures for Mortal Weakness and Sympathetic
Vulnerabilities are captured from visible tokens at the time of the
exploit, using the same base actor or compendium source for same-kind
matches. New arrivals and other feat automation need table adjudication.

**External module.** Its own `ev-dialog` retains the handlers, visibility
policy and feat choices. The mounted rail styles its window and buttons.
A new message with the module's DC slug confirms a roll by message id,
independent of clock skew. The rail waits for its self effect or Off-Guard,
allowing `CHOOSE_SETTLE` after the window closes for remote writes.
`exploitAnswer` suppresses the previous mark's lapse during replacement and
plays the reading for the new effect.

**The reading** (`READ`, one `--gl-d-slow`): the window unfolds into a card the
gauge's width, the face on one side of the vertical seam and its reflection on the
other, dark and offset; the reflection comes into register, the seam flashes and
the brackets lock (`pin`), the foot stamps the mode, the damage type and the
value rolling into its window (`stamp`), and the card folds back into the window
with the quarry's spectral wisp (`whoosh`). The foot never prints the name: the
slot named the creature as it was presented, and 268px holds no name beside the
mode. An EV from the sheet, a macro or another client plays the slot's short
form (`EXPLOIT`).

**The implements.** An implement is keyed on its own roll option
(`implement:<key>:equipped`), the `thaumaturge-implement` tag, or PF2e's
`flags.pf2e.thaumaturge.weaponImplement`, never a slug (a plain mirror in the
pack is not the implement). A conjured implement (the Spectral Dagger) is drawn
by the action that granted it, then held; a weapon by PF2e's own Draw (the
strike's Interact auxiliary action, which posts PF2e's Interact card in an
encounter); the mirror by PF2e's `changeCarryType`, followed by the same
Interact card (`postDraw`: PF2e 8.7's carry change posts nothing, so without it
the table never sees the action). Held is what PF2e then says. Empowerment is
PF2e's toggle, pressable only with an implement in hand.

**Mirror's Reflection is the GM's write.** The press picks a square within 15
feet that this client can see (`host.pickSquare`, PF2e's 5-10-5 diagonal,
never the token's own), posts the action, and asks the authority GM on the
suite socket (`pf2e-rail.thaum`). `onMirrorAsk` re-derives everything: it is
the authority, the attested sender owns the actor, the mirror is held, the token
is Spectre's, the square is in reach. It makes a copy of Spectre's token there
(alpha 0.55, `ph.reflection`, no sight and no light of its own: a copied token
keeps its sight, and a second vision source shows the table what Spectre cannot
see) and a self effect naming it. It is never a combatant. The reflection ends at
the start of Spectre's next turn, when either token moves, when the effect goes,
or on Shatter (the adept benefit: the damage rolled as PF2e `area-damage` on
the card PF2e posts for its own `@Damage` link, the Adept Benefit (Mirror) item
its origin and its traits on the card,
then it ends). A press shatters the reflection. A Shift-press shatters
Spectre's own space: the GM's end carries `swap`, and his token takes the
reflection's place. If the reflection moved (where it went is `changes` or
`_source`, never the hook's animated `doc.x`), the original takes its place
first too. Weapon Intensify uses the module when available, otherwise a
+2 status bonus to attack rolls against the mark. Mirror Intensify tracks
concealment with the kit's own one-round effect (`ph.intensify`).

To see it: `?kit=thaum` (a stand-in Spectre, `KIT_THAUM`, with a stand-in
module api): V exploits, 1–4 press the mirror, dagger, Empowerment and Intensify
cells, Y cycles the targets, L starts a new round, C cycles the check's result;
`&result=success|critical|failure|crit|cancel`, `&choice=mortal|anti`
(`&choosein=` ms), `&held=none|mirror|weapon|both`, `&up=mortal|anti`,
`&reflected=1`, `&level=9`, `&intense=mirror|weapon`, `&spent=1`, `&gm=0`,
`&module=0` for the built-in chooser, `&stage=present|choose|deny|refused|botch` (`&why=`) and
`&evseek=0..1` (with `&up=`) for a still of the reading.

**Sounds and beats.** `kits/moments.mjs` `kitMoments(was, now)` decides the
beats from the model difference, like every rail moment. Each beat adds
`is-<beat>` to the gauge (`drive.mjs` `kitBeat`) and plays its sounds
(`kitCues`: `assets/pf2e-rail/kits/<beat>.wav`, or the step it is aliased to in
`KIT_ALIAS`, and a beat's steps, such as the reload's `settle`) locally at the client setting `ph.kitVolume`, mixed by
`KIT_LEVELS`. The sounds were made with earshot (CREDITS.md). **The kits are silent for now**: `KIT_SFX` in `kits/act.mjs` is false, so `playKitSound` returns at once; the cues, the WAVs and the volume setting stay, and setting it true brings every sound back.

`node tools/pf2e-kits-check.mjs` drives the readers with fake characters
and pins the presses, the keys, the beats, the sounds and the skin. To see
the kits: `node tools/pf2e-rail-preview.mjs && node tools/preview-server.mjs`,
then `/.preview/pf2e-rail.html?kit=chamber|panache|ikons|quarry|monk|thaum`, with
`&drawer=kit&panel=ammo|forms|trophies` for a panel and `&beat=…` for
a beat. `kit=chamber` is played: a stand-in sniper (`KIT_SNIPER` in the
fixtures) is read by the shipped reader and pressed through the shipped
`kitPress`, so a reload there runs the host's code. R opens the breech, B
fires, `&lag=` is PF2e's answer in ms, `&fail=1` makes PF2e refuse (the load
backs out), `&sel=<ammo id>&stage=feed|seat` draws a still of a stage, and
every sound is logged with its time in `window.__kitBeats`.

## Dedication tabs (`kits/dedication*.mjs`)

A dedication with an instrument of its own gets a small tab stacked on the
class kit's gauge, never merged into it: `kits/dedication.mjs` lists them
(`DEDICATIONS`, id → reader) and their verbs (`DED_VERBS`), the reader is
pure, `kits/dedication-view.mjs` draws the tab, its card and its drawer, and
`kits/dedication-act.mjs` is the Foundry glue (`dedPress` answers every
`data-ded="<id>.<verb>[:arg]"`). The host reads them into `model.deds`, the
drawer is `ded`, and a press in flight is cancelled with the subject or Escape.

**Thralls** (`kits/thralls.mjs`). The tab shows a pip per standing thrall
(draining with its minute) and the soonest one's rounds; its drawer lists
them (with their size) and holds Raise (the dedication's once-a-turn action),
Create Thrall and Muscle Barrier, then Command a Thrall's seven verbs.

- **The thrall is the trait, nothing else** (Pathfinder Impossible Magic): a
  level −1 mindless undead with 1 Hit Point, Speed 15 feet, immune to bleed,
  death effects, disease, mental and poison (`THRALL_TRAIT`). It fails every
  check and every check against it succeeds, so it has no AC or saves to
  derive. Thralls are tokens of one world NPC, "Thrall (<caster>)", in the
  `GLUniverse: Thralls` folder, made by the authority GM on first use with
  those fixed statistics only and never updated from the caster.
- **Size.** A click on the board raises a Medium thrall, a Shift-click a Small
  one (`THRALL_SIZES`: a 1×1 token at scale 0.8, `linkToActorSize` off, the
  size kept in `ph.thrall`).
- **Command a Thrall** (1 action) draws its verbs: Stride, Strike, Escape,
  Crawl, Drop Prone, Interact, Stand. Strike and Escape are rolled from the
  caster's spell attack with the rail's multiple attack penalty
  (`thrallStrike`: `statistic.check.roll` with a
  `multiple-attack-penalty` modifier, Strike against the target's AC) and
  advance it; the other five post PF2e's own action card (the pack's item,
  its origin naming the pack's uuid: an origin inside the caster resolves to
  nothing, and Chat Cards then titles the card "Item"). Either way the
  thrall's token is controlled, and the rail stays on the caster: a
  controlled thrall resolves to its `ph.thrall` owner (`subjectOf`'s
  `heldBy`, the host's `thrallCaster`). A press reads the model through
  `dedicationsAt` (the turn bar's MAP step, the type picked): the host's
  `model.deds` is the raw read, and a press that used it rolled every Strike at
  MAP 0 and every damage as bludgeoning. Strike damage is its own press: 1d6, plus 1d6
  at 5th level and every 4 levels after (`strikeDice`), in the type the
  player picks (bludgeoning, piercing, slashing), and a Critical press doubles
  it, posted as PF2e's `DamageRoll`.
- **The board pick** (`pickPoint`) takes the click in the window's capture
  phase (`pointerdown`, and its `pointerup`), ahead of PIXI: `#board` is the
  canvas PIXI listens on, so a listener on it runs after PIXI's, and a click
  on a token selected it, changed the rail's subject and cancelled the pick.
  Escape cancels it and never releases the token.
- **A raise** asks for squares on the board; the press casts through PF2e
  (`entry.cast`, or the feat's own card) and asks the GM over the suite
  socket (`pf2e-rail.thralls`), who re-derives the sender (`meta.attested`),
  their ownership of the caster, the 30 feet and a free square before placing
  the token, flagged `ph.thrall` with its minute.
- **Muscle Barrier** asks for a thrall within 30 feet, then a willing creature
  within 15 feet of it (the caster by default, the slab's own press). The GM
  re-checks both distances (`barrierAllowed`) before it removes the thrall,
  then gives PF2e's Spell Effect: Muscle Barrier at the spell's rank.
- The GM sweeps thralls whose minute is over on `updateWorldTime` and
  `updateCombat`.

Beats (`THRALL_BEAT`): a raise climbs a pip out of the cut and lifts a
one-line card with the minute and the thrall's facts; Muscle Barrier splits
the pip and stamps the temporary Hit Points; an end drops the pip. The stage
is state (`dedStages`) with a negative `--gph-tago` delay, so a redraw
mid-beat carries on. No name or label in the tab, the drawer or the Medic's
bar is cut with an ellipsis: they are laid out to fit at 900p.

**One Shot, One Kill** (`core/pf2e-osok.mjs`). PF2e ships the deed as a
toggle and arms nothing. A Stealth initiative roll turns it on: Combat
Intro's own roll on the GM's client, and any other initiative roll's chat
message on the one writing client (`kits/act.mjs` `writesFor`). A toggle
already on is left alone. Combat Intro marks a sniper's Stealth chip.

`node tools/pf2e-kits-check.mjs` runs `tools/pf2e-dedications-pins.mjs`:
every verb answered, the GM alone writes, the thrall carries only the
trait's fixed statistics, Strike and Escape rolled from the caster with MAP,
Treat Condition never writes from the HUD, the deed armed once. To see it:
`/.preview/pf2e-rail.html?ded=thralls&kit=ikons&thralls=0|1|2`, `&drawer=ded`,
`&tstage=place|bthrall|btarget|raise|barrier&tseek=0..1` for a still,
`&dtype=` the damage type; without `still=1` the
raise is played on a stand-in board (T lets a round pass).
