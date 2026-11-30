# Creature Scale (`pf2e-scale`)

A GM-only read of where each NPC statistic sits on PF2e's Building Creatures scale
(Terrible, Low, Moderate, High, Extreme), what the creature is built to do, and where
its build breaks the book. It replaces `pf2e-see-simple-scale-statistics` and works for
vanilla PF2e, Level Ground and Trueworld. The skin is
docs/adr/0018-creature-scale-skin.md; the check is `node tools/pf2e-scale-check.mjs` and the
preview `node tools/pf2e-scale-preview.mjs && node tools/preview-server.mjs`, then
`/.preview/scale.html`.

Words used below: a **mark** is one benchmark number (the Low mark for AC at level 7 is 22).
A **reading** is the ruler a creature is measured with (vanilla, flat, Trueworld). The
**rung** is the five-segment glyph. The **read** is the role, the tells and the warnings.

## 1. Identity

| | |
|---|---|
| Feature id | `pf2e-scale` |
| Title | Creature Scale |
| `settingPrefix` | `scale.` (free; add the row to the matrix in `docs/FEATURE_CONTRACT.md`) |
| System | `pf2e` |
| Default | off |
| CSS class prefix | `glsc-` |
| Keyframe prefix | `glsc-` |
| i18n namespace | `GLSC.*` in `lang/pf2e-scale.en.json` |
| Import order | directly after `pf2e-creaturedex` in `features/index.mjs` |
| Docs | `docs/PF2E_SCALE.md`, `docs/adr/0018-creature-scale-skin.md`, a CLAUDE.md section, the skin added to CLAUDE.md's exception list |

Settings, all **client** scope (it is the GM's own view; nothing is world state). The four
switches are shown in the Control Center; `scale.plateOpen` is not:

| Key | Type | Default | What |
|---|---|---|---|
| `scale.sheet` | Boolean | true | Marks and read plate on NPC sheets. The Scale switch in the sheet's GLUniverse menu writes it. |
| `scale.rail` | Boolean | true | Rungs on the PF2e HUD's creature panel and the target peek. |
| `scale.dex` | Boolean | true | The Scale plate in the Creaturedex GM view. |
| `scale.notes` | Boolean | true | Show the consistency notes (section 7, tier `note`) as well as the balance warnings. |
| `scale.plateOpen` | Boolean | false | Whether the warning list under the read plate is expanded. |

It stores nothing else: no flags, no world settings, no socket traffic, no chat.

## 2. Files

```
scripts/features/pf2e-scale/
  index.mjs      adapter: Suite.register, settings, hooks inside onInit/onReady only
  const.mjs      BANDS, TONES, OFFSCALE, STAT_KINDS, ROLES, WARNINGS, HP_STEP, TIMING  (pure)
  marks.mjs      marksFor(stat, level, reading) -> five marks + which are derived      (pure)
  readings.mjs   readingOf(snapshot), the three rulers                                 (pure)
  judge.mjs      position, band, off-scale; judge(snapshot) -> model                   (pure)
  role.mjs       roleOf(model)                                                         (pure)
  warnings.mjs   warningsOf(model, snapshot)                                           (pure)
  view.mjs       markup strings: RUNG, READ, TIP, PEEK lines, DEX plate                (pure)
  snapshot.mjs   the ONLY reader of a PF2e actor; returns a plain object (async)
  live.mjs       gate + per-actor cache: scaleFor(actor) -> model | null
  sheet.mjs      the NPC sheet surface (DOM)
styles/pf2e-scale.css
lang/pf2e-scale.en.json
tools/pf2e-scale-check.mjs, tools/pf2e-scale-preview.mjs, tools/fixtures/pf2e-scale/
```

Pure modules reach no `game`, `canvas`, `foundry`, `ui`, `Hooks` or DOM and import under plain Node.
`readings.mjs` imports Trueworld's pure `rules.mjs` and `constants.mjs` directly (a pure
feature-to-feature import, as `pf2e-fx` does with pf2e-odds), so the Trueworld ruler exists
whether or not the Trueworld feature is switched on: a converted creature stays converted.

The benchmark tables stay in `features/statsblock-import/benchmarks.js`, the one copy.
Three tables it lacks are **added there** (appendix A): `ability`, `hp`, `resistance`.
Read them only through `Benchmarks.rawRow()`, never `resolve()` (it subtracts level under
PWoL). Re-run `reflavor-check` after touching that file.

## 3. The scale model

### 3.1 Bands and marks

Five bands, index 0 to 4: `terrible`, `low`, `moderate`, `high`, `extreme`.
Every statistic at every level has five marks `m[0..4]`. Printed marks come from the
book's table. A mark the book does not print is **derived**, flagged, and shown with a
dagger in the tooltip:

| Statistic | Printed | Derived |
|---|---|---|
| Perception, saves | T L M H E | none |
| AC, strike attack, skills | L M H E | `T = L − (M − L)` |
| Spell DC, spell attack | M H E | `L = M − (H − M)`, `T = L − (H − M)` |
| Ability modifier | L M H E (E missing at −1 and 0) | `T = L − (M − L)`; a missing E is `H + (H − M)` |
| Strike damage | L M H E as dice; the mark is the **average** of the expression | `T = max(1, L − (M − L))` |
| Hit Points | High, Moderate, Low **ranges**; the mark is each range's midpoint | `step = H − M`; `E = H + step`, `T = max(1, L − step)` |
| Resistance, weakness | minimum, maximum | `L = min`, `H = max`, `M = (min + max) / 2`, `step = max(1, (max − min) / 2)`, `E = H + step`, `T = max(0, L − step)` |

No extra "−1" on any derived mark (the book's own save table spaces Terrible by the
Low-to-Moderate gap or less, so the original module's `−1` reads creatures as too healthy).
Marks are forced strictly increasing after derivation, so position is always defined.
Moderate stays where the book put it and a tie is pushed outward from it (ε = 0.01): at
level −1 the damage table prints 1d4 for both Low and Moderate, and a 1d4 strike there is an
ordinary one.

### 3.2 Position, band, off-scale

For value `v` and marks `m`:

- **Position** `p`: piecewise linear, `p = i + (v − m[i]) / (m[i+1] − m[i])` between marks;
  below `m[0]` it extends with the first gap, above `m[4]` with the last gap. A real number.
- **Band**: `clamp(round(p), 0, 4)`. A value exactly halfway between two marks goes to the
  band **nearer Moderate** (the book's tables leave gaps; a 23 between Low 22 and Moderate 24
  is an ordinary creature, not a weak one).
- **Delta**: `v − m[band]`, printed in the tooltip ("1 over the Moderate mark, 2 under High").
- **Off-scale**: `over` or `under` when the value passes the last mark by the stat's margin:

| Kind | `over` when | `under` when |
|---|---|---|
| AC, saves, Perception | `v ≥ E + 3` | `v ≤ T − 3` |
| Strike attack, spell attack, spell DC | `v ≥ E + 2` | `v ≤ T − 5` |
| Skills | `v ≥ E + 3` | never |
| Hit Points, strike damage | `p ≥ 5` | `p ≤ −1` |
| Abilities, resistances, weaknesses | never | never |

An off-scale value keeps band Extreme or Terrible and carries the flag: the rung draws a
spike past the fifth segment (`over`) or a hollow first segment (`under`).

Levels below −1 or above 24 use the nearest row and the model carries `clamped: true`; the
plate says "read as level 24".

### 3.3 Tone

Two channels, never merged. **Segments** (how many are lit: 1 to 5) say how big the number is
on the book's scale. **Tone** says how hard it is on the party:

| Tone | Token | Normal statistic | Weakness |
|---|---|---|---|
| `ext` | `--gl-is-red` | Extreme | never |
| `high` | `--gl-is-amber` | High | never |
| `mod` | `--gl-is-steel` | Moderate | Low or Terrible |
| `low` | `--gl-is-info` | Low | Moderate |
| `ter` | `--gl-is-green` | Terrible | High or Extreme |

A weakness is never hard on the party, so it never wears amber or red. A weakness of 10 at
level 7 lights four segments in green: a big number that is an opening. This replaces the original's flipped table, where the size itself was inverted.
Colour is never the only channel: the segment count and the band word carry the same fact.

## 4. Readings

`readingOf(snapshot)` picks one ruler per **actor**, from the actor's own flags, never from a
world setting (an unconverted creature in a Trueworld world must still read correctly):

| Reading | Applies when | Marks |
|---|---|---|
| `trueworld` | `readFlag(flags, FLAGS.state)?.sourceState === "converted"` | section 4.1 |
| `flat` | the actor carries Level Ground's `lvg.strip` record | d20 marks minus the level; everything else vanilla |
| `vanilla` | otherwise | the book's rows |

`sourceState === "converting"` yields no model (the plate says the conversion is unfinished).
pf2e-flatten keeps numbers un-flattened on disk, so such actors read `vanilla` on their stored
numbers; the tooltip adds one line saying pf2e-flatten takes the level off at roll time.
PF2e's own PWoL variant leaves NPC data untouched, so it needs no reading of its own.

The level in every reading is **`L = actor.level`** (PF2e's prepared level, which already
includes the Elite or Weak step), clamped to −1..24.

### 4.1 The Trueworld ruler

Owner's suggestion adopted: every vanilla mark goes through the same converter that changed
the creature, so the ruler cannot drift from the conversion. Printed marks are converted
first, **then** the missing ones are derived from the converted marks with the rules of 3.1.

| Kind | Converted mark |
|---|---|
| AC, saves, Perception, skills, strike attack, spell attack, spell DC | `m − L` |
| Hit Points | `convertMonsterHp(m, L)` on each range midpoint (no `adjustment`) |
| Resistance, weakness | `convertResistance(m, L)` on min, max and the unrounded middle |
| Strike damage | average of `parseDiceFormula(convertDamage({ branchHint: "mobStrike", level: L, formula: cell }).formula)` for each printed cell |
| Ability modifiers | unchanged |

Level 1 and below: Trueworld leaves HP, damage and resistances raw, and the converters
already return the input there, so no special case is written here.

Why this and not "judge the raw backup against vanilla": a GM who edits a converted
creature's numbers by hand must be judged in Trueworld's terms, and the tooltip must print
a row in the numbers on the sheet. For an untouched conversion both routes give the same
band, and the check pins that (section 12).

## 5. What is read, and from where (`snapshot.mjs`, PF2e 8.7.2)

Numbers are the creature's **printed** values plus its Elite/Weak adjustment, never the
prepared totals: a frightened creature must not drop a band. `a = +1` Elite, `−1` Weak, `0`
otherwise, from `actor.system.attributes.adjustment`.

| Statistic | Path | Adjustment |
|---|---|---|
| Level | `actor.level`; base is `actor._source.system.details.level.value` | — |
| AC | `_source.system.attributes.ac.value` | `+2a` |
| Hit Points | `_source.system.attributes.hp.max` | `+ HP_STEP` (below); under `trueworld`, Trueworld's step instead (`twHpStep`, what the sheet shows) |
| Perception | `_source.system.perception.mod` | `+2a` |
| Saves | `_source.system.saves.{fortitude,reflex,will}.value` | `+2a` |
| Abilities | `_source.system.abilities.{str..cha}.mod` | none |
| Skills | `_source.system.skills[slug].base`; lore items `system.mod.value` | `+2a` |
| Strike attack | each `melee` item, `_source.system.bonus.value` | `+2a` |
| Strike damage | `await action.damage({ getFormula: true })` on `actor.system.actions[i]` (the call the PF2e HUD already makes), averaged. PF2e 8.7 returns it in words (`1d4 bludgeoning + 1 fire`; bleed counts as persistent). This is the one prepared number: it keeps rule-element riders the stored rolls lack, so a damage effect on the creature (enfeebled, a status bonus) moves it. Fallback: the item's stored `system.damageRolls` summed, `+2a` on the first roll | in the formula |
| Strike facts | `item.isRanged`, traits `system.traits.value` (`agile`) | — |
| Spell DC, spell attack | each `spellcastingEntry` item, `_source.system.spelldc.dc` and `.value`; skip an entry with no DC (rituals) | `+2a` |
| Resistances, weaknesses | `_source.system.attributes.resistances` / `.weaknesses`, `{ type, value }` | none |
| Immunities, traits | `_source.system.attributes.immunities`, `system.traits.value` | — |
| Speeds | `system.movement.speeds` (land, fly) | — |
| Remaster | `system.details.publication.remaster` | — |
| Boss | `isBoss(actor)` (variant rules, `boss/profile.mjs`) or Trueworld's `tw.apex.enabled` | — |

`HP_STEP` is PF2e's own (keyed on the **base** level): Elite `+10` at ≤1, `+15` at 2 to 4,
`+20` at 5 to 19, `+30` at 20+; Weak `−10` at 1 to 2, `−15` at 3 to 5, `−20` at 6 to 20,
`−30` at 21+. The check compares it to `getHpAdjustment` in the installed PF2e bundle when
one is present.

Damage average: every dice term is `count × (faces + 1) / 2`, flats added, all damage types
summed. Persistent damage counts **×1.5** (it usually ticks more than once but does not
stack); splash counts ×1. A formula the parser cannot read falls back to the stored rolls,
and a strike with no damage (a web) gets an attack mark only.

Elite and Weak are therefore handled, not refused: an Elite level-7 creature is measured as
the level-8 creature PF2e says it is, with its +2 numbers, and the plate says "Elite: read as
level 8".

The snapshot is plain data (numbers, strings, arrays) so the pure modules and the check
never see a document. `live.mjs` caches one model per actor uuid and drops it on
`updateActor`, `createItem`, `updateItem`, `deleteItem` for that actor.

## 6. The role read (`role.mjs`)

Seven roles, the book's road maps. `b(x)` is a band index 0 to 4. "Best melee" and "best
ranged" are the strikes with the highest `position(attack) + position(damage)`. `mental` is
the highest of Int, Wis, Cha. `fast` is a land Speed of 35 feet or more. `skillsHigh` counts
skills at High or Extreme. `hit(atk, dmg)` is `(b(atk) ≥ 3 and b(dmg) ≥ 3) or (b(atk) = 2 and b(dmg) = 4)`.

| Role | Gate (must hold) | Criteria (one point each) |
|---|---|---|
| `spellcaster` | has a spell DC | `b(mental) ≥ 3` · `b(fort) ≤ 1` · `b(will) ≥ 3` · `b(hp) ≤ 1` · `b(dc) ≥ 3` · no strike, or best strike `b(atk) ≤ 2 and b(dmg) ≤ 2` |
| `sniper` | has a ranged strike | `b(per) ≥ 3` · `b(dex) ≥ 3` · `b(fort) ≤ 1` · `b(ref) ≥ 3` · `b(hp) ≤ 2` · `hit(ranged)` · best ranged beats best melee |
| `skirmisher` | none | `b(dex) ≥ 3` · `b(fort) ≤ 1` · `b(ref) ≥ 3` · `fast` |
| `soldier` | has a melee strike | `b(str) ≥ 3` · `b(ac) ≥ 3` · `b(fort) ≥ 3` · `b(atk) ≥ 3` · `b(dmg) ≥ 3` · has a reaction |
| `brute` | has a melee strike with `b(atk) ≥ 3` or `b(dmg) ≥ 3` | `b(per) ≤ 2` · `b(str) ≥ 3` · `b(con) ≥ 2` · `b(dex) ≤ 2` · `b(ac) ≤ 2` · `b(fort) ≥ 3` · `b(ref) ≤ 1 or b(will) ≤ 1` · `b(hp) ≥ 3` · `hit(melee)` |
| `magicalStriker` | has a spell DC and a strike | `b(atk) ≥ 3` · `b(dmg) ≥ 3` · `2 ≤ b(dc) ≤ 3` |
| `skillParagon` | `skillsHigh ≥ 3` or any skill Extreme | best ability `≥ 3` · `b(ref) ≥ 3 or b(will) ≥ 3` · `b(fort) ≤ 1` · `skillsHigh ≥ 3` · any skill Extreme |

Score = points ÷ criteria. A role **qualifies** when its gate holds and its score is ≥ 0.6.
The role is the best-scoring qualifier (ties go to the earlier row). The runner-up, if it
qualifies, is printed as "leans X". No qualifier: `none`, printed "No clear road map".
A boss carries the tag `Boss` beside the role.

**Tells**, each a stat with its number and rung:

- `aimAt`: the lowest position among AC, Fortitude, Reflex, Will (ties: saves before AC). Always shown.
- `wall`: the highest position among the same four, shown when its band is High or Extreme.
- `leadsWith`: the best strike (its damage formula and damage band); with no strike, the best spell DC.
- `opening`: the weakness with the highest position, when there is one.

**The Recall line** (Creaturedex plate only) is built from fixed fragments, never generated:
one shape sentence (`GLSC.say.shape.{bodyOverMind,mindOverBody,quick,even}`: Fort ≥ High and
Will ≤ Low; Will ≥ High and Fort ≤ Low; Reflex ≥ High and Fort ≤ Low; otherwise omitted),
then `GLSC.say.aim`, `GLSC.say.opening`, `GLSC.say.leads`. It states bands, never numbers,
so the GM can read it aloud after a Recall Knowledge check.

## 7. Warnings (`warnings.mjs`)

"Core" statistics are AC, HP, the three saves, the first three strikes' attack and damage,
spell DC and spell attack. "Defences" are AC and the three saves. Every warning prints one
plain sentence, the numbers behind it, and the book's reason. The reason strings live in the
lang file. Where the book has a sentence for the rule it is quoted **verbatim** (Archives of
Nethys, Rules ID 2874 and its sections 2876–2897) and drawn in italics with "Building
Creatures" after it (`QUOTED` in `view.mjs`). Four rules have no sentence of their own in the
book: `over`, `under`, `extremeAcLowLevel` and the ooze and swarm notes. Their reason is our
own plain sentence and is never drawn as a quotation.

Tier `warn` (counted in the flag):

| id | Rule | Book reason |
|---|---|---|
| `over` | a core statistic or Perception is off-scale `over` (one warning, listing each) | outside the bounds of the tables |
| `under` | the same for `under`; skipped for an ooze's AC and Reflex | outside the bounds of the tables |
| `wall` | all four defences High or Extreme | "Almost no creature has great defenses in all areas…" |
| `threeHigh` | three defences High or Extreme and none Low or Terrible; not with `wall` or `twoExtremeSaves` | statistics should be balanced overall |
| `twoExtremeSaves` | two or more saves Extreme | "Almost no creature should have more than one extreme save…" |
| `extremeAcLowLevel` | `L ≤ 5` and AC Extreme | extreme AC at low levels needs exceptionally high rolls to hit |
| `acAndHp` | `L ≥ 1`, one of AC and HP Extreme and the other High or Extreme | no extreme AC with high HP |
| `broadResist` | a resistance to `physical` or `all-damage` at band Low or more, with HP High or Extreme | a broad or physical resistance usually means fewer HP |
| `attackAndDamage` | a strike with one of attack and damage Extreme and the other High or Extreme, **or** attack High with damage Extreme (named per strike, one warning) | extreme damage goes with a moderate attack bonus |
| `agileExtreme` | `L ≥ 2`, an agile strike with Extreme damage | agile melee strikes use moderate damage |
| `rangedExtreme` | `L ≥ 2`, a ranged strike with Extreme damage | ranged attacks use moderate or low damage |
| `uncompensated` | `2 ≤ L ≤ 9`, a core Extreme, no core Terrible and fewer than two core Low | an extreme statistic needs low or terrible ones to pay for it |
| `noHigh` | no core statistic High or Extreme and at least one Low or Terrible | just about all creatures have at least one high value |

Tier `note` (listed under the warnings, hollow marker, not counted, hidden by `scale.notes` off):

| id | Rule |
|---|---|
| `flyRanged` | `L ≤ 5`, a fly Speed and a ranged strike (the book: wait until about 7th level) |
| `oozeAc` | trait `ooze` and AC not Terrible |
| `swarmHp` | trait `swarm` and HP High or Extreme |
| `trait.*` | the family table below |

Family table (`TRAIT_RULES` in `const.mjs`; each row is one of `needsTrait`, `needsWeakness`,
`needsResistance`, `needsImmunity`, `needsImmunityOrResistance`): aeon→monitor; angel, archon,
azata→celestial and holy; celestial→holy, weakness unholy; daemon, demon, devil→fiend and
unholy; fiend→unholy, weakness holy; demon→weakness cold-iron; devil→weakness holy, immunity
fire; daemon→immunity death-effects; protean→monitor, resistance precision;
psychopomp→monitor, immunity death-effects and disease, resistance poison and void;
undead→unholy; swarm→immunity precision; fire→immunity or resistance fire; cold→immunity or
resistance cold; azata, fey→weakness cold-iron; wood→weakness fire or slashing.
Every holy/unholy row is skipped when `publication.remaster` is false (pre-Remaster
creatures use alignment damage instead).

Suppressed for a **boss** (variant-rules boss or Trueworld apex): HP `over`, `acAndHp`,
`broadResist`. Their Hit Points are multiplied on purpose.

The new-actor guard: all three saves at 0 means an empty sheet; no model.

## 8. Who sees what

One gate, `mayRead(user)` in `live.mjs`: the feature is enabled **and** `seesTruth(user)`
(import it from `features/pf2e-odds/view.mjs`; it is `isGM` minus the stream login). Never
`game.user.isGM`. Every surface asks it and draws nothing on false:

- Players: nothing, on any surface, including an NPC sheet they own (a companion, a minion).
- The stream login: nothing. It holds GM rights and the table watches it.
- Nothing about the scale is written to an actor, a flag, a world setting, a socket or the
  Creaturedex ledger, so no client can find it in data.

## 9. Surfaces

### 9.1 NPC sheet (`sheet.mjs`)

- **Switch**: "Scale" in the sheet's GLUniverse menu (`getActorSheetHeaderButtons`, class
  `glsc-toggle`, marked with `sheetTool()` so `core/sheet-tools.mjs` files it with the
  suite's other title-bar tools; the menu draws it as a switch from `scale.sheet`). It flips
  `scale.sheet` and re-renders every open NPC sheet.
- **Marks** (on `renderActorSheet` for `actor.type === "npc"`): every statistic of section 5
  that the sheet draws gets class `glsc glsc-host`, `data-tone`, `data-band`, an injected
  `<i class="glsc-rung">` and a tooltip. PF2e's DOM is not restructured and its text colour
  is not changed and no width moves: on a statistic row (AC, HP, Perception, a save, an
  attribute, a spell DC or attack) the rung lies under the number (`is-corner`, in 5px of
  bottom padding the row is given); on a skill pill it follows the text; on a resistance or
  weakness it leads it like a bullet (`is-lead`); on a strike button it follows the label over
  a 2px tone underline and carries the tooltip. A rung appended into a row pushed the number
  into the next cell, which is why rows place it absolutely. Targets, from PF2e's sheet (verify each against 8.7.2; a selector that
  finds nothing is skipped and logged once, never thrown):
  `input[data-property="system.attributes.ac.value"]`, `…hp.max`, `system.perception.mod`,
  `system.saves.<s>.value`, `system.abilities.<a>.mod`; `.skills .skill-entry[data-statistic]`;
  `li[data-weakness]`, `li[data-resistance]`; in `.strikes-list li.item.action[data-action-index]`
  the `button[data-action="strike-attack"][data-variant-index="0"]` and
  `button[data-action="strike-damage"]`; in `.spellcasting-entry[data-item-id]` the spell
  attack and DC labels. The simple sheet gets marks on whatever of these it draws and no plate.
- **Ground**: PF2e's sheet is light by default. A mark on a light sheet also carries
  `gl-is-paper` (decided once per render from the sheet body's computed text colour), which
  swaps the tones for their paper values. The tone aliases are declared on `.glsc` itself, so
  the class pair must sit on the **same element**: a `var()` resolves where it is declared,
  and an alias inherited from a dark ancestor keeps the dark hue.
- **Read plate** (`.glsc-read`), inserted after the sheet's header block, a strip two or three
  lines high: the role slab ("Built as BRUTE, leans Soldier"), the tells one per line as a
  `<dl>` (Aim at, Its wall, Leads with; two columns once the plate is wide enough), the
  warning flag ("2 warnings") and the reading under it ("Vanilla · Level 7", or "Trueworld",
  "Flat", "Elite: read as level 8"). PF2e styles `dl`, `dt`, `dd` and `b` on its sheet, so
  the plate states every colour and margin of its own. Pressing the flag expands the list (`scale.plateOpen`). The plate and
  the tooltip are always **ink** plates, on any sheet theme (ADR 0010's precedent).
- **Tooltip** (`data-tooltip-html` with `data-tooltip-class="glsc glsc-tip"`): the statistic,
  its number, band word and large rung; one sentence ("1 over the Moderate mark, 2 under
  High"); the level's row with the creature's column lit, the rows for the level below and
  above dimmed; for damage the row's dice under the averages; for a non-vanilla reading the
  book's row under the converted one; the table's name; the dagger note when a mark is
  derived. Every creature-supplied string (strike names, lore names, damage types) is escaped
  in `view.mjs`.

### 9.2 PF2e HUD (`features/pf2e-rail/`)

The rail stays pure: its host asks `scaleFor(actor)` and hands the model in as `ctx.scale`;
`read.mjs` copies the bands it needs into the fixture shape (`scale` on the creature and on
the target, absent when the gate fails); `tools/pf2e-rail-fixtures.mjs` gains the field.

- **Creature panel** (`CREATURE`, GM rail, a controlled NPC): a small rung under the AC,
  on the HP meter, under Perception and each save, under each strike's first MAP button and
  its damage press, and beside each weakness and resistance on the stat bar. The `gph-know`
  line gains the role chip and the warning count ("BRUTE · 2"). No new rows: the panel keeps
  its height.
- **Target peek** (`scalePeek(model, { t })` in `pf2e-scale/view.mjs`, drawn by `PEEK`'s host on
  rest over the target chip in the skill finder, `gph-tgt[data-scale]`, which itself gains a
  small AC rung): the name, "Level 7 ·
  Trueworld · 2 warnings", the role chip; four cells (AC, Fort, Ref, Will, the `aimAt` cell
  tinted green and tagged "aim"); three lines (Hit Points, Leads with, Opening). No presses,
  so `PEEK_PRESSES` is unchanged. It opens only for an NPC target and only through the gate;
  a player's rail never receives `scale`.
- Skin: the rail's own (ADR 0013). The rung is the shared `.glsc-rung`; everything else uses
  `--gph-*`.

### 9.3 Creaturedex GM view (`features/pf2e-creaturedex/`)

- One **Scale plate** (`.glsc-plate`) between the detail header and the section plates:
  header row (rung glyph, "Scale", a "GM only" tag, the role, the warning flag, the reading),
  a grid of cells (AC, HP, Fort, Ref, Will, Perception, best strike attack, best strike
  damage, best ability, best skill, each weakness and resistance up to twelve cells), and the
  Recall line. Pressing the flag lists the warnings.
- It is injected by `app.mjs` after render, from `scaleFor(actor)` for the entry's live actor.
  No actor in the world (a kind known only from a compendium source): no plate.
- **It must never touch the store.** Sections are stored snapshots read by every client.
  `ledger.mjs`, `sections.mjs`, `model.mjs` and `render.mjs` do not import this feature, a
  player's model carries no `scale` key, and no per-row tag is written into a section's HTML.
- Skin: the dex's own (ADR 0005) plus the shared rung.

## 10. Skin

Ink and Signal, scoped (new ADR 0018). `styles/pf2e-scale.css` declares `--glsc-*` aliases of
`--gl-is-*` on `.glsc` and nowhere else: nothing on `:root`, no foundation token redeclared,
no raw hex, no text under 11px, no Etched Glass token or utility.

| Token | Alias of |
|---|---|
| `--glsc-ink-0..5`, `--glsc-text`, `--glsc-paper`, `--glsc-dim`, `--glsc-faint`, `--glsc-steel`, `--glsc-on-slab` | the same `--gl-is-*` |
| `--glsc-line`, `--glsc-line-2` | `--gl-is-line`, `--gl-is-line-strong` |
| `--glsc-font`, `--glsc-num` | `--gl-is-font`, `--gl-is-num` |
| `--glsc-t-ter`, `-low`, `-mod`, `-high`, `-ext` | `--gl-is-green`, `-info`, `-steel`, `-amber`, `-red` |
| `--glsc-tone` | set from `data-tone`; default `--glsc-t-mod` |
| `--glsc-lean` | `-25deg`, the cut (a 115° wedge) |

Components: the **rung** (five segments leaning on the cut; three sizes: 5×3, 7×4, 11×6 px,
stated in px so it never scales with a host's type); the **read plate** (ink plate, 8px cut
corner, the role on a paper slab cut at the wedge); the **flag** (amber slab, wedge cut);
the **tooltip**; the **Scale plate**. Washes are `color-mix()` against `--glsc-tone`, struck
inline (never `--gl-accent-soft` and its kin, which resolve at `:root`). Type: 11, 12, 13, 15
and 22px only; numbers in `--glsc-num`.

## 11. Motion

Small and decisive (the Persona 3 Reload half of the lineage: things strike in, they do not
drift). Every duration is a `--gl-d-*` token, so the motion tier scales it; no
`prefers-reduced-motion`.

| Beat | When | What |
|---|---|---|
| Strike-in | the switch turns the marks on (not on an ordinary re-render) | each rung's lit segments fill from the left, `glsc-fill`, `--gl-d-quick`, `--gl-ease-sharp`, staggered by `--gl-d-flash` ÷ 2 per mark, capped at 12 |
| Plate | the read plate first appears | the role slab slides in along the cut (12px, clipped), `--gl-d-brisk`, `--gl-ease` |
| Step | a number edited on an open sheet changes its band | that rung blinks twice, `glsc-step`, `steps(2)`, `--gl-d-tap` |
| List | the warning list opens or closes | height and opacity, `--gl-d-quick`, `--gl-ease-inout` |

The HUD and the Creaturedex add no motion of their own. Nothing loops, so the feature takes
no frame-budget ladder and claims no motion.

## 12. What `tools/pf2e-scale-check.mjs` must pin

Zero problems required. Everything here fails silently (a wrong band is a plausible band).

1. **Tables**: `ability`, `hp`, `resistance` exist in `benchmarks.js` for levels −1 to 24 and
   equal appendix A; marks are read through `rawRow` (no `resolve(` in the feature).
2. **Marks**: strictly increasing for every statistic, level and reading; derived flags right.
3. **Position and band**: a value on a mark is that band with delta 0; a half-way value goes
   toward Moderate; brute-force agreement with "nearest mark" for every integer in range.
4. **Off-scale** margins of 3.2, per kind.
5. **Trueworld invariance**: for every level and every printed mark, a vanilla creature built
   on the mark and then run through `buildActorConversionPlan` lands in the **same band** on
   the Trueworld ruler (HP, AC, saves, Perception, attack, damage, resistance). This is the
   proof the two rulers cannot drift.
6. **Reading choice** is per actor: a converted actor, a `converting` actor, a stripped actor,
   a plain actor in a Trueworld world.
7. **Elite/Weak**: the level is `actor.level`, d20 values move by 2, `HP_STEP` matches the
   bundle; under `trueworld` no step is added.
8. **Printed, not prepared**: `snapshot.mjs` reads `_source` for every row of section 5 that
   says so (a fixture with a frightened creature keeps its AC band).
9. **Damage parser** against real `getFormula` strings captured from a live 8.7.2 session
   into `tools/fixtures/pf2e-scale/` (plain, two types, persistent, splash, Elite), and the
   fallback.
10. **Tone**: the weakness column of 3.3 applies to weaknesses only; a weakness is never
    `high` or `ext`; the segment count never flips.
11. **Roles**: one fixture per role, a `none` fixture, a "leans" fixture, tie order.
12. **Warnings**: one firing and one not-firing fixture per id; the ooze, pre-Remaster and
    boss suppressions; `threeHigh` never beside `wall`.
13. **The gate**: every surface entry point calls `mayRead`; no `isGM` in the feature; the
    rail's player fixtures and the dex's player model carry no `scale`; `ledger.mjs`,
    `sections.mjs`, `model.mjs`, `render.mjs` of the dex do not import the feature.
14. **No writes**: no `setFlag`, `update(`, `emitSocket`, `ChatMessage` or world-scope setting
    in the feature.
15. **Purity**: the pure modules import under Node and name no world global.
16. **i18n**: every literal key and every runtime family resolves: `GLSC.band.*`,
    `GLSC.stat.*`, `GLSC.role.*`, `GLSC.tell.*`, `GLSC.reading.*`, `GLSC.warn.<id>.{text,why}`,
    `GLSC.note.*`, `GLSC.say.*`, `GLSC.tip.*`; no key is also the head of another.
17. **Markup**: every creature-supplied string passes through `escapeHTML`; a strike named
    `<img onerror>` comes out inert in the tooltip and the plate.
18. **Skin**: no `:root` rule, no raw hex, no text under 11px, every `--glsc-*` read is
    declared, keyframes are `glsc-`, no literal duration or easing, the rung is sized in px,
    the tone aliases are declared on `.glsc`.
19. **Rail and dex seams**: the rail's markup carries a rung wherever the fixture carries a
    band; `PEEK_PRESSES` is unchanged.

`tools/pf2e-scale-preview.mjs` writes `/.preview/scale.html`: the shipped `view.mjs` over the
shipped sheet, on a light and a dark host, for the fixtures (`?fixture=`, `?reading=`,
`?ground=paper|ink`). Also re-run `pf2e-rail-check`, `creaturedex-check`, `reflavor-check`
and `trueworld-check`.

Only a live v14 session proves the sheet selectors, the sheet-menu switch, the tooltip class
and `damage({ getFormula: true })`.

## 13. Known seams

- An Elite or Weak creature under a Trueworld conversion stores the plain conversion; PF2e
  adds its step at prepare time and Trueworld puts that step on its own ruler
  (`trueworld/actors.mjs` correctAdjustedHp). The scale reads the stored maximum plus
  Trueworld's step (`twHpStep`), the number the sheet shows. Damage is not corrected:
  Elite's +2 (Weak's −2) on a converted Strike is PF2e's own roll-time term, unscaled,
  so a converted Elite deals the printed +2 over the plain conversion.
- PF2e's dark sheet theme, if a table uses one: marks must drop `gl-is-paper`.
- `system.movement.speeds.fly` on 8.7.2 (the fly note reads it).

## 14. Non-goals

- Hazards, PCs, familiars, vehicles. NPCs only.
- Area and limited-use damage (breath weapons, spells' own damage), Regeneration, fast
  healing, Sneak Attack, strike traits such as deadly or fatal. Strike damage is the average
  of what the Strike rolls.
- Conditional defences (AC with a shield raised, +2 against magic).
- Any player-facing or stream-facing output, and any automatic Recall Knowledge answer.
- Editing: it never changes a creature, and offers no "fix" button.
- Starfinder (`sf2e`), and the border-style colour-blind mode of the original (the segment
  count already is the non-colour channel).
- Level Ground roles' own Hit Points: a stripped creature with a role is read `flat`, and its
  HP warnings are the GM's to weigh.

## Appendix A: tables to add to `benchmarks.js`

Indexed by `level − LEVEL_MIN` (−1 to 24), like the tables already there. Transcribed from
Building Creatures; check them against Archives of Nethys once when adding them.

Register them in `STAT_TABLES` as `ability` (cols extreme, high, moderate, low; kind `mod`),
`hp` (cols high, moderate, low; kind `range`, each cell `[top, bottom]`) and `resistance`
(cols max, min; kind `flat`). `rawRow` returns them as it does the others; `resolve` must
never subtract level from them.

```js
// Ability modifier: [Extreme, High, Moderate, Low]; null where the book prints none
const ABILITY = [
  [null,3,2,0],[null,3,2,0],[5,4,3,1],[5,4,3,1],[5,4,3,1],[6,5,3,2],
  [6,5,4,2],[7,5,4,2],[7,6,4,2],[7,6,4,3],[7,6,4,3],[8,7,5,3],
  [8,7,5,3],[8,7,5,4],[9,8,5,4],[9,8,5,4],[9,8,6,4],[10,9,6,5],
  [10,9,6,5],[10,9,6,5],[11,10,6,5],[11,10,7,6],[11,10,7,6],[11,10,8,6],
  [11,10,8,6],[13,12,9,7]
];

// Hit Points: [High, Moderate, Low], each [top, bottom] of the printed range
const HP = [
  [[9,9],[8,7],[6,5]],[[20,17],[16,14],[13,11]],[[26,24],[21,19],[16,14]],[[40,36],[32,28],[25,21]],[[59,53],[48,42],[37,31]],[[78,72],[63,57],[48,42]],
  [[97,91],[78,72],[59,53]],[[123,115],[99,91],[75,67]],[[148,140],[119,111],[90,82]],[[173,165],[139,131],[105,97]],[[198,190],[159,151],[120,112]],[[223,215],[179,171],[135,127]],
  [[248,240],[199,191],[150,142]],[[273,265],[219,211],[165,157]],[[298,290],[239,231],[180,172]],[[323,315],[259,251],[195,187]],[[348,340],[279,271],[210,202]],[[373,365],[299,291],[225,217]],
  [[398,390],[319,311],[240,232]],[[423,415],[339,331],[255,247]],[[448,440],[359,351],[270,262]],[[473,465],[379,371],[285,277]],[[505,495],[405,395],[305,295]],[[544,532],[436,424],[329,317]],
  [[581,569],[466,454],[351,339]],[[633,617],[508,492],[383,367]]
];

// Resistance and weakness: [maximum, minimum]
const RESISTANCE = [
  [1,1],[3,1],[3,2],[5,2],[6,3],[7,4],
  [8,4],[9,5],[10,5],[11,6],[12,6],[13,7],
  [14,7],[15,8],[16,8],[17,9],[18,9],[19,9],
  [19,10],[20,10],[21,11],[22,11],[23,12],[24,12],
  [25,13],[26,13]
];
```

## Appendix B: the mockup's creature, as a check fixture

Ashfen Mauler, level 7 (an invented creature). Vanilla marks at level 7 and the bands the
model must return:

| Statistic | Value | T | L | M | H | E | Band |
|---|---|---|---|---|---|---|---|
| AC | 22 | 20† | 22 | 24 | 25 | 28 | Low |
| Hit Points | 150 | 57† | 86 | 115 | 144 | 173† | High |
| Perception | +12 | 10 | 12 | 15 | 18 | 20 | Low |
| Fortitude | +18 | 10 | 12 | 15 | 18 | 20 | High |
| Reflex | +12 | 10 | 12 | 15 | 18 | 20 | Low |
| Will | +9 | 10 | 12 | 15 | 18 | 20 | Terrible |
| Strength | +7 | 0† | 2 | 4 | 6 | 7 | Extreme |
| Athletics | +18 | 11† | 13 | 15 | 17 | 20 | High |
| Jaws attack | +18 | 10† | 13 | 16 | 18 | 20 | High |
| Jaws damage 2d12+12 | 25 | 9† | 13 | 17 | 20 | 25 | Extreme |
| Claw damage 2d8+9 (agile) | 18 | 9† | 13 | 17 | 20 | 25 | Moderate |
| Hurled Rock attack | +15 | 10† | 13 | 16 | 18 | 20 | Moderate |
| Weakness fire | 10 | 2.5† | 5 | 7.5 | 10 | 12.5† | High size, tone `ter` |
| Resistance physical | 5 | 2.5† | 5 | 7.5 | 10 | 12.5† | Low |

Role `brute` (9 of 9), leans `soldier` (4 of 6). Aim at Will; wall Fortitude; leads with Jaws.
Warnings: `attackAndDamage` (Jaws, High attack with Extreme damage) and `broadResist`.

The same creature after `buildActorConversionPlan` (Trueworld, level 7): AC 15, HP 89,
Perception +5, Fort +11, Ref +5, Will +2, Jaws +11 for 1d12+9, weakness fire 8, resistance
physical 4. Trueworld marks: AC 13† 15 17 18 21; HP 34† 51 68 85 102†; Jaws damage averages
7.5 (1d6+4), 10.5 (1d8+6), 12.5 (1d10+7), 15.5 (1d12+9). Every band, the role and both
warnings are unchanged.
