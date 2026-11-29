# Tension Clock — sound credits

The verdicts (`safe`, `one`) and the Severity's reveal (`omen`) are from the Boombox
Studio library (Mt. Mograph), as Stream Pacer's cues are: picked with earshot (`rank`
against "an ominous dreadful dark low cinematic impact"), trimmed so the hit lands on the
die, and loudness-matched. The two seating sounds (`seat`, `seat-heavy`) are a die set into
its Socket and the clock moving on, not a threat: Boombox board-game foley (picked with
`earshot rank` against "a single die set down firmly into a wooden slot") mixed with an
earshot clock tick, below. They are kept soft and dark: a rounded onset, no top end, well
under the verdicts' level. The other three were made with
[earshot](https://github.com/Leonxlnx/earshot) 1.0.0 (main, 2026-11-30) (`earshot make --recipe <recipe>.json`);
what earshot renders is free to use, commercial use included, with no credit required.
No Freesound or Epidemic Sound material is used.

## Boombox

| File | Source (trim) |
|---|---|
| `safe.ogg` | Evil Presence – Impact 01 (0.01 s, 1.8 s long, 0.7 s fade-out) |
| `one.ogg` | Doom Hit 03 (0.125 s, 3.0 s long, 1.2 s fade-out) |
| `omen.ogg` | Dark Prayer Gong (0.025 s, 3.4 s long, 1.4 s fade-out) |

## The seating sounds (Boombox + earshot, mixed with ffmpeg)

| File | Layers (all start at 0 s, the die's contact) |
|---|---|
| `seat.ogg` | Board Game – Place Token 04 at 0.85× speed, twice under 2.2 kHz, a 6 ms rounded onset; Place Token 02 at 0.6×, under 800 Hz, −3 dB (the Socket's body); `tension_tick` under 3 kHz, −12 dB (tick at 0.16 s, tock at 0.50 s); a 35 ms room echo at 0.18 |
| `seat-heavy.ogg` | Place Token 04 at 0.78×, twice under 1.8 kHz, an 8 ms rounded onset; Place Token 02 at 0.45×, under 600 Hz; Latched Cabinet A – Shut 01 from 0.24 s, delayed 0.14 s, under 2.5 kHz, −4 dB (the clock locks full); `tension_hum` −14 dB; `tension_tick` from 0.4 s, delayed 0.2 s, at 0.85×, under 2.5 kHz, −13 dB |

## earshot

| File | Made from (earshot recipe layers) |
|---|---|
| `fill.ogg` | rise/hit −5 st (a reversed hall slam), gong/hit reversed −7 st under 2 kHz, sub/swell −3 st, all cut to end on the swell; hall |
| `throw.ogg` | four dice/throw takes (seeds 0–3) staggered over 0.32 s, dice/roll scattered 9 → 1.5 a second over 1.2 s, three tock/wood settles; room |
| `roll.ogg` | two dice/throw takes cut to 0.75 s, two tock/wood settles at 0.58 s and 0.64 s; room |

## Mastering

Each earshot render was trimmed after its last sample above −62 dB (relative to peak) plus
30 ms, given a 25 ms cosine fade-out and a 1 ms fade-in guard, set to its momentary
loudness target (max M, 400 ms window) with ffmpeg `volume` and
`alimiter=limit=-1.6 dBFS`, and encoded with ffmpeg `libvorbis -q:a 6`, 48 kHz stereo.

Targets (max momentary LUFS): seat −23, seat-heavy −20 (soft on purpose: time passing is not an alarm), one −13.5, fill −16,
throw −16.5, roll −17, safe −17, omen −14. The Boombox files were mastered the same way from the trim.

## Recipes

```json
{"name":"tension_tick","says":"a mechanical clock ticks once and tocks, time moving on","space":"room","dur":0.95,"layers":[{"sound":"clock/tick","at":0.16,"gain":0},{"sound":"clock/tick","at":0.50,"pitch":-3,"gain":-5,"seed":1}]}
```

```json
{"name":"tension_hum","says":"a low warm gong hum fading","space":"hall","dur":1.8,"layers":[{"sound":"gong/hit","pitch":-3,"cut":[0,1.8],"lowpass":700,"fade_out":0.9,"gain":0}]}
```

The earshot sounds' recipes. Render any of these with
`earshot make --recipe <file>.json -o <name>.wav`; the
renders are deterministic.

```json
{"name":"tension_fill","says":"a dark low tension swell rising to a stop","space":"hall","dur":1.25,"layers":[{"sound":"rise/hit","pitch":-5,"cut":[0.45,1.6],"fade_in":0.2,"fade_out":0.03,"gain":-2},{"sound":"gong/hit","reverse":true,"pitch":-7,"cut":[5.9,7.05],"fade_in":0.3,"lowpass":2000,"gain":0},{"sound":"sub/swell","pitch":-3,"cut":[1.0,2.17],"fade_out":0.04,"gain":-6}]}
```

```json
{"name":"tension_throw","says":"six dice thrown onto a hard wooden table, clattering and tumbling to a stop","space":"room","dur":2.2,"layers":[{"sound":"dice/throw","seed":0,"gain":0},{"sound":"dice/throw","seed":1,"at":0.04,"pitch":-1,"gain":-1},{"sound":"dice/throw","seed":2,"at":0.1,"pitch":1,"gain":-2},{"sound":"dice/throw","seed":3,"at":0.32,"pitch":-2,"gain":-5},{"sound":"dice/roll","scatter":{"rate":9,"rate_to":1.5,"dur":1.2,"pitch":1.5,"gain":8},"at":0.45,"gain":-9},{"sound":"tock/wood","pitch":2,"at":1.35,"gain":-19},{"sound":"tock/wood","pitch":-1,"at":1.62,"gain":-21,"seed":1},{"sound":"tock/wood","pitch":1,"at":1.84,"gain":-24,"seed":2}]}
```

```json
{"name":"tension_roll","says":"a few dice rattled on a wooden table and set back down","space":"room","dur":0.85,"layers":[{"sound":"dice/throw","seed":0,"cut":[0,0.75],"fade_out":0.2,"gain":0},{"sound":"dice/throw","seed":3,"at":0.04,"pitch":1,"cut":[0,0.7],"fade_out":0.2,"gain":-3},{"sound":"tock/wood","pitch":1,"at":0.58,"gain":-15},{"sound":"tock/wood","pitch":-1,"at":0.64,"gain":-17,"seed":1}]}
```
