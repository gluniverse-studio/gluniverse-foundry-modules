---
version: 1
slug: "ures-initiative-gluniverse-initiative-mjs-d01ae91f"
primary_target: "scripts/features/initiative/gluniverse-initiative.mjs"
related_targets: ["styles/initiative.css","styles/initiative-aegis.css","scripts/features/initiative/cutline.mjs","tools/initiative-preview.mjs"]
---

# Surface: the initiative rail (Cutline) and its Aegis skin

Mode: Operate (a live combat HUD every player and the stream watch all session), held to an Experience-level bar. Refinement of a shipped world (ADR 0019), never a redesign.

## Brief
- Audience: the GM (controls, staging, visibility), every player, and the stream's viewers through the capture login. Read at a glance over a battle map, at 1080p and 900p.
- Job: say whose turn it is, who is next, where everyone sits in the order and how each is doing, without anyone opening the combat tracker.
- Constraints: 10 combatants + the delayed dock + GM controls fit 1600x900 in the right ~27% (rows may not widen or grow materially); a left rail mirrors geometry, never text or art; tokens only (`--gluni-*` aliasing `--gl-is-*`), nothing under 11px, no glow at rest, no OS reduced-motion handling, no raw durations, prefixed keyframes; every skinned rule under the feature's own roots (ADR 0001).
- Privacy: a masked creature is "Unknown" with no art, name or HP; a hidden HP reading carries no number; the stream login is watched by players.
- Pinned by the owner: Cutline (ADR 0019): one slab per combatant sheared on the 115deg cut, a band across the eyes, the initiative as a hero numeral hung off the cut, HP on the row, one flag per state, delayed cards docked under the stack, the rail scaled to fit. The Aegis skin keeps its own palette and takes Cutline's geometry.

## Direction contract
THESIS: A party list with a point of view: Metaphor ReFantazio's party-list energy (hard diagonals, a hero numeral, the acting member thrown forward in a block of light) said in Ink and Signal and the brand's 115deg cut. The rail is ink; the turn is paper.
OWN-WORLD: Ink and Signal (ADR 0012). Paper is the only chrome; a hue is always a meaning (disposition on the cut, HP steps, BOSS ember, BREAK gold, DYING red, DELAYED info blue). Google Sans Flex small caps for names, Oxanium numerals with a synthetic slant and an ink stroke (an approved bend, ADR 0019).
STORY: A viewer glances right: one paper slab says whose turn, a double cut says who is next, the numerals say the order, and a flag says what is wrong with anyone.
SIGNATURE: the turn change. The card that acted leaves through the screen edge; the next card grows as real lengths, then paper floods its slab from the cut and the TURN flag stamps in. P3R-snappy: one cue list (`TURN_BEATS`), every duration a row of `BEAT`.
MOTION: anime.js timelines owned by the rail (docs/MOTION.md); one overshoot (the TURN flag); nothing springs a length.
FINISH: verified in the preview at 1080p, 900p x10, left rail, Aegis, player and GM views, plus the motion workshop's browser suite.
