# Flatfinder

Flatfinder is a Proficiency without Level ruleset for PF2e. This feature does
the parts of it a table would otherwise do by hand: it names a skill check's
competence band, rates a fight against the PWoL XP table, applies Flatfinder's
incapacitation rule, and takes the level out of static DCs.

## What it draws

- **The competence badge**, on a skill check's chat card (and Perception, in
  the "all" mode). A ladder of eight bars, lit up to the band, and the band's
  name. Lore checks go up a band, a natural 20 up one and a natural 1 down one;
  each shift is a chip on the card, so a 19 reading Impressive says why. A card
  that just arrived climbs its ladder once; the log drawing old cards on load
  does not. The bands are shown under Flatfinder v2.2's names (Unbelievably bad,
  Gross, Poor, Decent, Solid, Impressive, Amazing, Extraordinary); their keys
  (`disastrous` … `phenomenal`) are data Recall Knowledge stores under, and
  stay.
- **The competence section**, the same reading with Chat Cards on. The badge
  stands down and the band is a section of the Chat Card (ADR 0020), drawn by
  Chat Cards from `competenceSectionHTML` for exactly the viewers its reader
  shows the total to (docs/CHAT_CARDS.md). Beside a Degree it names the band
  under the Degree; on a check with no Degree to show (no DC: a competence
  check proper, Treat Wounds, Battle Medicine) the band is the card's stamp
  and the section is the ladder under it.
- **The threat strip**, at the top of the combat tracker, for the GM. The
  rating, the XP against that rating's budget, a meter with one equal segment
  per rating, the party it was rated for and how far the fight is from the
  next rating. Click it for what each creature is worth (Elite, Weak, boss,
  hazard, minion and "off the table" tags) and the XP award.
- **The encounter planner**, a window for building a fight before it is on the
  board. Drop creatures, hazards or a whole folder in from the Actors sidebar
  or a compendium, set counts and Elite/Weak, set the party by hand or let it
  follow the Party, or copy the tracker's fight. Open it from the strip, the
  quick palette (Ctrl+K) or `game.modules.get("gluniverse-foundry-modules").api.features.flatfinder.openPlanner()`.
  The plan is kept per GM client.

## The rules

All of them are pure functions in `rules.mjs`, held to PF2e's own numbers by
`tools/flatfinder-check.mjs`.

- **Creature XP** is the PWoL table (GMG), keyed by the creature's level minus
  the party's, clamped at ±7. A complex hazard counts as a creature; a simple
  hazard is a fifth of one, the same ratio as PF2e's standard tables.
- **Budgets** are 40/60/80/120/160 for four characters, ±10/15/20/30/40 per
  character more or fewer.
- **The rating** is the mildest budget that holds the XP: 70 XP for four is
  Moderate. The standalone module rounded the other way.
- **Elite and Weak** count as ±2 levels from the level the creature was built
  at. PF2e's own button moves the live level by 1 (by 2 at the edges), so the
  standalone module's "live level ± 1" read +3 for an Elite level 0.
- **Bosses** reach the budget through their XP factor (×2 Greater, ×3 Supreme)
  and never through their level bump, which is for incapacitation only. A
  boss's extra turns are real combatants carrying its own actor; each creature
  counts once (docs/BOSS_RULES.md).
- **The party** is the player characters in the encounter (minions, familiars
  and eidolons excluded), else the Party actor's, else an assumed level 1 party
  of four. The strip says which.
- **Incapacitation** replaces the core rule whenever the levels are known: a
  target that outlevels the source gains twice the difference, max +10, and
  PF2e's degree step goes either way. A spell is twice its rank; an NPC ability
  with no level of its own is its creature's Flatfinder level.

PWoL in these worlds is pf2e-flatten's `all`-selector modifier, not PF2e's
`variants.pwol` setting, which stays off. Nothing here reads that setting.
PF2e's own tracker metrics read the standard XP table for the same reason, so
the strip hides them while it is drawn.

## Treat Wounds and Battle Medicine

While the feature is on and its `ff.healing` setting is ticked (the default),
Treat Wounds and Battle Medicine follow Flatfinder v2.2 on every road: the
sheet's skill action, an inline `[[/act treat-wounds]]` (Battle Medicine's own
card), `game.pf2e.actions`, and the PF2e HUD's Medic and Treat Wounds window.
All of them run through PF2e's `TreatWoundsActionVariant#use`, and the one seam
on it (`core/pf2e-treat-seam.mjs`) lets `treat-wounds.mjs` roll in PF2e's place
(`setTreatRoller`).

- **The check** is the action's own `SingleCheckActionVariant#use`: the
  healer's Medicine (Nature with Natural Medicine, and so on) through PF2e's
  Statistic, with the action's roll options and **no DC**. PF2e's modifiers,
  the Healer's Toolkit, Assurance and the check dialog all apply, and the
  message is an ordinary skill check, so the competence badge and Chat Cards
  read it. It carries `flatfinder:treat-wounds` (and
  `flatfinder:risky-surgery`) in its roll options.
- **Base Healing** is the healer's rank in the skill rolled and the healer's
  level: Trained 10, Expert 10 + half level, Master 10 + level, Legendary twice
  the level; with Medic Dedication 15 + half, 20 + level, 15 + twice. Halves
  round down.
- **The table** is read by competence band (a natural 1 or 20 moves it one
  step): negative 1d8 damage and Wounded 1, 0-4 1d4 damage, 5-9 nothing, 10-14
  heals 5, then Base, +5, +10, +20. Battle Medicine reads the same table (PF2e:
  "the same DC as Treat Wounds").
- **Risky Surgery** replaces the table (Treat Wounds only) and never adds PF2e's
  +2 or its degree step. An Assurance check reads the usual table: the feat
  forbids the two together. **Mortal Healing** is +4 circumstance to the check
  while its switch is on (Treat Wounds only).
- **The result** posts once the check's dice have landed (`afterTreatCheck`), as
  PF2e posts its own: a DamageRoll with the check's flags and
  `pf2e.origin.messageId`, so PF2e's Apply buttons and Chat Cards work. Healing
  is `[healing]`; the usual table's damage is untyped, like PF2e's critical
  failure; Risky Surgery's is slashing, like PF2e's Risky Surgery. A result with
  no effect posts nothing.
- **Wounded** is written then, on the patients the road named (the HUD's) or the
  check's own target: Wounded 1 on a negative total (a higher value stays), and
  Treat Wounds that restores Hit Points (the patient is below full) ends it.
  Battle Medicine never ends it. A patient the poster may not update is asked of
  the authority GM (`flatfinder.healing`), who re-derives the result from the
  check message (`readTreatCheck`) and writes only for a patient the check aimed
  at, as many as it treats, once (`ff.treated` on the check).
- **Immunity** is unchanged PF2e and stays the HUD's (`pf2e-rail/medicine.mjs`).
  The seam's listeners get `outcome` "success" for healing, "failure" for no
  effect, "criticalFailure" for harm, plus `flatfinder` (the result).
- **Critical** plays nothing for a band: a natural 20 plays as on any skill
  check, and the posted result is skipped as a Treat Wounds follow-up.

Off, everything is PF2e's own DCs and healing. The rules are `healing.mjs`
(pure); the HUD prints them from it (`medic.mjs`, `treat-view.mjs`).

## Files

`rules.mjs`, `healing.mjs`, `competence-model.mjs`, `encounter-model.mjs`, `view.mjs`,
`planner-store.mjs` and `constants.js` are pure: no `game`, no DOM. `encounter.js`, `competence.js`,
`adjustments.js`, `incapacitation.js`, `flatten.js` and `treat-wounds.mjs` read the world;
`planner.mjs` is the window; `flatfinder.js` wires the hooks. The skin is
`styles/flatfinder.css` (docs/adr/0010-flatfinder-skin.md).

## Checks

```bash
node tools/flatfinder-check.mjs
node tools/flatfinder-preview.mjs && node tools/preview-server.mjs 8982
```

Then `/.preview/flatfinder.html` (`?view=chat|tracker|planner`, `fresh=1`
for the entrance motion). The competence section on a Chat Card is drawn by
`node tools/chat-cards-preview.mjs` (`/.preview/chat-cards.html?comp=all&bands=1`,
with `as=gm|player|stream`, `results=0`, `pending=1`), and pinned by
`node tools/chat-cards-check.mjs`. Recall Knowledge reads the band list, so run
`node tools/recall-check.mjs` too after touching `constants.js`.
