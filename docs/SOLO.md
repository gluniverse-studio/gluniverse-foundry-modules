# Solo Monsters

One creature built to fight the whole party. Feature id `pf2e-solo`, PF2e only,
needs the Initiative Tracker (`requiresFeature: "initiative"`). Off by default.
Toggle: Control Center → Solo Monsters (PF2e).

A solo is an ordinary PF2e NPC with a **solo profile** on it (`solo.profile`).
The profile comes from the stat block importer (the grammar below), or from the
creature's **Solo profile** window (sheet menu → GLUniverse → Solo profile),
which edits the same grammar. Everything a solo does in a fight runs on its
initiative rail card and in the GM's **Solo console** (the strip under its card,
the sheet menu, or the token HUD).

What it adds, and what it reuses:

| Piece | Where it lives |
|---|---|
| Break Gauge | the rail's own gauge (`init.breakGauge`), written only through the rail's api |
| Broken | the rail's guard break, unchanged: −2 AC and saves, resistances gone, moved before the acting creature |
| Weak points, states, recharges, legendary pool | this feature: `solo.live` on the combatant |
| Found weak points | `solo.known` on the world actor (they stay found across fights) |
| Phases entered | `solo.applied` on the actor, each with the record that undoes it |
| Abilities a phase brings in | `solo.dormant` on the actor, kept out of play until then |
| XP | Flatfinder's existing factor (`bossFactor`), ×2 or ×3 |

## The rail

A solo's card is drawn at the boss size, without the boss's liquid, and a strip
hangs under it:

- **Weak points** as cells. One a player has not found is `?`, with no name,
  icon or hint anywhere in their markup; a found one is amber with its icon,
  its hint in the tooltip. A weak point that has just lost a pip flashes.
- **LEG** and the legendary pool as diamonds, struck through while something
  blocks it.
- **Tags**: the phase it is in (ember) and every public state that is on
  (amber).

A GM who sees the truth also sees the unfound weak points (dimmed), the states
marked private, and each recharge counting down (blue). The stream login never
does: everything here asks `seesTruth()`, never `isGM`. The legendary pool is
public unless the GM switches **Show legendary actions to players** off.

This is a screen, not a secrecy boundary. Foundry hands every client the whole
Actor document, so a player who opens the browser console can read the profile
flag, exactly as they can read the creature's printed weaknesses. What the rail,
the prompt and the windows draw is what the table is meant to see.

## The Break Gauge and weak points

The gauge is the rail's segmented gauge, sized from the profile (`Pips:`) when
the solo joins a combat or the combat starts. A weak point lists what takes a
pip off (`On:`), and may only count while a state is on (`While:`).

| `On:` | Takes a pip when |
|---|---|
| `damage cold` | damage of that type gets through to it (from PF2e's own damage application) |
| `strike ranged` / `strike melee` / `strike` | a Strike against it hits |
| `action demoralize` | a check with that action's roll option succeeds against it |
| `check medicine` | a check with that skill succeeds against it |
| `save will` | it fails that saving throw |
| `condition frightened` | it gains that condition |
| `manual` | only the GM's press |

**The cap.** One action or effect takes at most **1 pip**, or **2** on a
critical hit, a critical success or a critically failed save, however many
weak points it hits and however many messages it arrives as (the Strike, then
its damage). A condition that lands within a minute of a hit on the same weak
point is that hit's effect and takes nothing: a Demoralize that frightens it is
one pip, not two. A GM's press has no cap (Vital's Voice removes 3).

**Found.** A weak point is found when it is hit, or when the GM reveals it in
the console. **Tell** reveals it and sends its name and hint to one player as an
Insight card (Recall Knowledge); a Recall Knowledge line that ends
`(Reveals Cold.)` puts its DC beside that weak point in the console, so the GM
knows which rung pays for which. Found weak points live on the world actor, so
the party keeps them next fight.

**Broken.** At 0 pips the rail breaks it, exactly as a guard break always has.
The gauge refills when Broken ends (the start of its next turn). A phase that
resizes the gauge never ends Broken.

Every hit is in the console's log, and each entry can be undone (the pips come
back).

## States

A state is a checkbox the GM can tick, which abilities switch on by themselves:
an ability with `Sets: Open Ribs` turns Open Ribs on when its chat card is
posted. A state ends at the start of its turn, the end of its turn (not the turn
that set it), the end of the round, or only by hand (`Ends:`). A public state is
a tag on the rail for everyone; a private one is the GM's.

## Recharge

An ability with `Recharge: 1d4` rolls its die when it is used (the roll is
whispered to the GMs), and comes back at the start of the solo's turn that many
rounds later. The GM sees the countdown on the rail and is told when it is
ready. Using it while it is recharging posts a warning to the GMs, and nothing
else: the GM is still in charge. A phase can change the die
(`Recharge: Bloom Burst 1d2`).

## Phases

A phase starts when the Hit Points first fall to its threshold (`At: HP 107` or
`At: 50%`) or when the GM presses it (`At: manual`). Entering one can change:

| Field | Change |
|---|---|
| `Speed: 40 feet`, `Speed: fly 0` | the land Speed, or another movement (0 takes it away) |
| `Reach: Root-Hand 15` | a Strike's reach trait |
| `Recharge: Bloom Burst 1d2` | an ability's recharge die |
| `Gauge: 8, refill` | the gauge's size, refilled if `refill` |
| `HP: 60` | sets the Hit Points (Not Yet) |
| `Enable: Graft`, `Disable: Stolen Voice` | brings an ability into play, or takes one out |

Phases are one-way: healing back above the threshold does not change it back,
unless the phase says `Reversible: yes`. Every write is recorded with what it
replaced, so the console's **Undo** puts the creature back exactly (the last
phase first), and **Reset encounter** undoes them all, empties the fight's
state, refills the gauge and keeps the found weak points. When a combat with a
solo ends, the GM is asked whether to reset (Keep is the default; the prompt
can be switched off).

The phase's own item (from the importer's `## Phases`) is posted to chat when it
is entered.

## Legendary actions

The pool (`Pool: 3`) refreshes at the start of the solo's turn. At the end of
each other creature's turn, the GM gets a prompt beside the rail, listing the
options; one press takes it (a Strike at its penalty, an ability's card, or a
move posted to chat) and spends one. Once per other creature's turn, never at
the end of its own, and never while it is Broken, grabbed or restrained
(`Blocked:`). A spend at the end of the turn just before its own is taken from
the pool as it was before the refresh. The console can add or take back one,
and open the prompt by hand.

## XP

`XP: ×2` (under `## Legendary Actions`) reaches Flatfinder's encounter budget
through the factor the legacy Boss Creatures rule already uses. A creature
marked both counts the larger factor once.

## The import grammar

The full grammar, with the Brother as the example, is in
`docs/STATBLOCK_GRAMMAR.md`, "Solo monsters". The parser is
`scripts/features/pf2e-solo/grammar.mjs`, shared by the importer, the profile
window and the check tool, and the exporter writes the same sections back.

## Boss Creatures

The Boss Creatures rule (`vr-boss-creatures`, docs/BOSS_RULES.md) is **legacy**:
it stays for one more release so worlds that marked a boss keep it, and nothing
new is built on it. See docs/adr/0032-solo-monsters.md.

## Checks and preview

```bash
node tools/pf2e-solo-check.mjs
node tools/pf2e-solo-preview.mjs && node tools/preview-server.mjs
```

then `/.preview/solo.html` (`as=player|gm|stream`, `edge=left`, `phase=1`,
`broken=1`, `found=cold,…`, `hit=<weak point>`, `panel=console|prompt|profile`).
