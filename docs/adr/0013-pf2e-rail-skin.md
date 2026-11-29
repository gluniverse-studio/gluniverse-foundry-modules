# 0013 · The PF2e HUD rail's skin

Status: proposed (2026-11-09). Builds on 0001 and 0012.

## Context

`pf2e-rail` ("PF2e HUD") is a bottom rail for playing a PF2e turn without the
sheet: the character on a plinth, vitals, strikes, a tabbed deck (Spells,
Actions, Skills, Items), a utility column, and the skill finder, the rail's
hero. On the GM's screen the rail shows the creature or hazard panel and a hand
of every non-PC token on the scene. It started from gluniverse-daggerheart's
bottom HUD and was deliberately not held to it: PF2e's turn is three actions
and a reaction, so the rail is laid out around the action economy.

It sits over the canvas on every player's screen and on the stream capture, so
it has to read over any map, dark or parchment, and never move the scene.

## Decision

- The skin is Ink and Signal (0012), aliased as `--gph-*` on the `.gph` root.
  Every rule sits under `.gph`, nothing is written on `:root`, no foundation
  token is redeclared, and every keyframe and registered property is prefixed
  `gph-` / `--gph-`.
- **Signals have one job each.** Amber is the Hero Points and nothing else.
  Red is danger: Hit Points under a quarter (`LOW_HEALTH_AT`, shared with the
  resource bars), dying, a broken shield, a hostile creature, and a critical
  failure in the odds bar. Green is a friendly creature, a critical success,
  and the extra action Quickened grants. Info blue is temporary Hit Points.
  Paper is whatever is active or selected: your turn, the actions you have
  left, the MAP step the next attack rolls at, the open tab, a stance you are
  in.
- **Proficiency ranks wear PF2e's own hues** (the system sheet's
  `--color-proficiency-*`): untrained slate, trained navy, expert purple,
  master bronze, legendary oxblood, lifted in OKLCH from the sheet's parchment
  darks so they read on ink, as `--gph-rank-0…4` on `.gph`. Purple breaks
  the No Violet Rule and bronze and oxblood sit near amber and red, so the
  exception is held narrow: the hues appear only as PF2e's rank badge (a
  filled letter, T/E/M/L, white on the hue) and as the 2px rule under a skill
  column's head. Numbers stay white, as on the sheet. The letter carries the
  rank; the hue makes it findable at a glance and matches what every PF2e
  player already reads on their sheet. They are identity, not signals, and
  nothing else may borrow them.
- **No light at rest; one light as a moment.** An amber halo behind the
  figure once drew the Hero Point pool as light; it was removed at the
  author's request, because it tinted every portrait gold and the gems already
  say the count. Hero Points are the gems alone, and at rest the rail holds no
  light at all. The one exception is the turn's light (`light.mjs`), asked
  for as the rail's broadcast moment: when your turn comes round a paper spark
  runs the plates' top edges with lit smoke rising behind it, when it ends the
  light runs home into the portrait, dimmer and quicker, and when you go down
  the same pass runs in red as the plates dim. On the GM's screen a creature's
  turn plays it in the creature's disposition (red, green, steel: the same
  signals its card edge already carries). It is never a state: the pass is
  over within one and a half cinematic beats and leaves the canvas clear. It stands behind the rail, so it never lies over a face or a card,
  and its colours are the skin's paper, red and ink. A second light on the
  rail, or this one held as a state, is a change to this record.
- **On deck is paper, and not light.** While the turn after the current one
  is yours, the turn bar's label is "You're next" in an outlined paper slab
  (the filled slab is your turn), the diamonds you are about to have are drawn
  in paper and its top edge breathes; becoming next knocks the bar twice.
  Paper because it is your turn, coming. It is a state, so it is CSS on the
  bar and never the canvas light.
- **A Hero Point spent is amber in motion**: the gem cracks, and its light
  streaks to the press whose roll it rerolls and lands there amber for a
  beat. That is still the Hero Points' one signal, on the roll it bought.
- **The MAP steps keep still**: three equal presses, none lit by the step
  you are on (the turn bar prints the MAP). A sized, sliding live step was
  tried and removed: too many moving parts to read a bonus by.
- **The rail is 112px and never taller**: four rows of 24px presses in every
  plate (strikes, actions with their toggles), which is what a PF2e character
  reaches for in a turn. It was 96px (three rows) and was raised once, on
  purpose, for that fourth row. Every plate stands on the same four rows
  (24px, 2px apart, 5px in from the top and the foot), so a baseline runs
  straight across the rail; a plate with fewer rows starts at the top one.
  Only objects rise above it: the figure on the
  plinth, the held spell cards, the turn bar (a 26px tab on the strikes
  plate), and panels a press opens (the finder, a drawer, a peek).
- **The skill finder is grouped by skill, and compact.** One column per skill
  the character has an action in, best modifier first; the column head is the
  plain skill check, so the modifier is printed once; each action is one
  24px line (picture, name, cost, the chance on the right). A trained-only
  action under an untrained skill is not drawn. A column shows six (pins
  first) and the untrained column starts folded; typing opens everything.
  The chance is the only coloured text in it: green at 70% or better, red at
  30% or worse, plain between (a range is green only when all of it clears
  70%, red only when all of it is under 30%), ?? where the party has not
  learned the DC. The foot says the selected action in words (its roll,
  the defence and DC or "not yet learned", the chance, a secret roll), so
  the keyboard gets what the pointer gets from a tooltip. A pin is its own
  mark, a pin beside the chance, never a round pip by the cost.
- **Action pictures are game-icons.net silhouettes** (CC BY 3.0), filled with
  `currentColor` so they take the rail's ink and paper, generated into
  `action-icons.mjs` by `tools/gen-pf2e-rail-icons.mjs` and credited in
  `assets/pf2e-rail/CREDITS.md`. PF2e ships no picture per skill action.
- **A strike prints what the weapon is**, PF2e's base item ("Greatsword"),
  or a blast's element and range ("Water 30 ft"); the runed name is the
  title and the peek. Cut from its end, a runed name loses exactly the word
  that tells two rows apart.
- **The GM's hand holds ten.** Past that the last card is a count that opens
  the whole list; the selected creature always keeps its card, sits on top,
  and the cards after it step aside so no pennant or name start is covered.
  A duplicate's number is glued to its last word, and a crowded hand sets
  names small and three lines deep so each card's name shows whole.
- **Action costs are PF2e's diamonds and nothing else is.** One, two and three
  actions are filled diamonds, the reaction PF2e's arrow, the free action a
  hollow diamond, and the turn bar's pips are the same mark. Every other count
  on the rail (spell slots, frequency, dying beads) is a round pip, so a cost
  is never read as a count. Hero Points are amber diamonds because the system
  prints them that way.
- **Motion is from the shared tokens and plays for everyone** (no
  `prefers-reduced-motion`, per CLAUDE.md). The authored moment is the turn
  ignition: when the turn comes round, the light runs the rail's edges (above),
  the bar's edge sweeps paper and the diamonds light in turn. Under load the
  light is the first thing shed and the CSS half still plays. Around it: a diamond drains when an action is spent,
  the next-MAP marker and the strike columns slide, a lost length of Hit
  Points stays lit red and drains after the fill, a heal sweeps up from green,
  the deck's tab marker travels, a cast card leaves the hand upward, a roll
  echoes its total on the press that made it, and the dying beads beat (a bead lit burns while the edges flicker red, one put out exhales). The
  finder rises with its columns arriving in turn and each rank rule drawing
  in; its selection slides between actions rather than jumping; a fresh pin
  pops. The numeral and chip-trail tweens read `--gl-d-*` from the element, so the motion
  tier reaches them too.

### The narrow order

The grilling agreed an order for narrow screens: the drawers fold to one tile,
then the actions plate folds, then the hand tightens; the plinth, the vitals
and the strikes never collapse. The tabbed deck replaced the drawers and the
separate actions plate, so the order is restated for the rail as built:

1. Under 1260px of rail, the deck's tabs drop their labels to icons.
2. Under 1080px, the plinth narrows to 128px and the strikes plate to 250px
   (the strike's icon goes; its name and every number stay), the deck's rows
   and keys fit whole columns only, and the spell and item hands close into a
   pile (the spells behind their dial), each card lifting whole under the
   pointer.

The vitals never narrow, because their four checks are the numbers a GM calls
for without warning. A plate never shows a column cut by its edge: the deck's
grids place as many whole columns as fit and leave the rest under the expand
press.
- **A class kit is an object rising from the rail, in its own tone.** The
  kit gauge (`kits/`, 2026-11-30) is a 30px tab on the vitals plate's top
  edge, as the turn bar is a tab on the strikes; nothing on the rail moves
  for it, and a rail without a kit is unchanged. Each kit wears one signal
  tone through `--gph-kt`, set from `data-tone`: the chamber info, Panache
  ember, the ikons void (`--gph-void`, the one new hue), the quarry red, the
  monk green. A character may wear another (`ph.kitTone`, one of the named
  tones, never a colour). Amber stays the call's and is never a kit tone.
  The seats carry one glyph per kit, lit or not, never a number or a name.
- **A kit's deep work is a rail drawer, built from the rail's parts**
  (2026-11-30, superseding the same day's object over the gauge). The
  owner judged the first kits too over the top and too separate from the
  HUD: a kit is a HUD instrument, not a prop. The chamber's reload is the
  breech, a drawer like the deck's and the party's that rises over the
  gauge: the chamber as a slab at its head, the rounds as rail rows with
  their counts, the chosen row framed by a gate in the tone. A load lifts
  the round out of its row to the chamber's mouth, and PF2e's answer snaps
  it home: the cut wipes the slab, a tag stamps, the count rolls. At rest
  the rail is the 30px gauge and nothing else. The answer itself is a hero
  beat (the owner, same day, when the HUD-only form was too quiet): for
  under 900 ms the rail's parts stand up scaled outside the drawer (a tone
  slash, the round's slab driven home, a Loaded stamp) and collapse into
  the gauge's slot. Two limits are the owner's
  (2026-11-30). **Reload only**: a shot is not staged (no report, flash,
  recoil, casing, overlay or scope); when PF2e spends the round the gauge
  says Empty as it shipped. **Chamber only**: no barrel, stock, drum, bolt
  or the silhouette of any one weapon, since the character's may be anything.
- **Form, not material** (2026-11-30). The breech is the frame's own inks
  in hard bands (lit edge, body, shade band), with the kit's tone for the
  gate, the chamber's lip and the round's pip, and paper for the round in
  hand. Feel comes from
  motion and sound. A WebGL steel-and-brass skin was drafted and removed: the
  owner put immersion and tactility above material and shading. WebGL stays
  available to a kit where an effect needs it, never to render a material.
- **A kit is an instrument, not a prop** (the owner, 2026-11-30). It is built
  from the rail's parts (slabs, chips, pips, numerals, tags, the cut, tone
  hairlines) at the rail's scale. Panache's flame is the one emitter a kit
  draws, in the kit's tone, only during a moment (draft); never at rest.
- **A big moment is a hero beat** (the owner, 2026-11-30, RULES 11). The
  readout stays at rest; the moment PF2e answers breaks out of the rail for
  400–900 ms as the gauge's parts at size (a type slab stamped on the cut, a
  rolling numeral, tone slashes, the flame at size) and collapses into the
  readout. Scaled to the moment, on the owner's own screen only, shed through
  `SHED_ORDER` back to the gauge's own beat.

## Consequences

- The rail reads the same over any map and on the stream, since every surface
  is an ink plate with its own hairlines.
- A new signal use (say, a colour for persistent damage) is a change to this
  record, not a local choice.
- Phase 2 (the Foundry wiring) adds `tools/pf2e-rail-check.mjs`, which pins the
  scoping, the signal uses and the narrow order recorded here.
