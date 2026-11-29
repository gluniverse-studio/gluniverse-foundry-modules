# Tension Clock — sound credits

The four landing sounds (`seat`, `seat-heavy`, `safe`, `one`) and the Severity's reveal
(`omen`) are from the Boombox
Studio library (Mt. Mograph), as Stream Pacer's cues are: picked with earshot (`rank`
against "an ominous dreadful dark low cinematic impact"), trimmed so the hit lands on the
die, and loudness-matched. The other three were made with
[earshot](https://github.com/Leonxlnx/earshot) 1.0.0 (`earshot make --recipe <recipe>.json`);
what earshot renders is free to use, commercial use included, with no credit required.
No Freesound or Epidemic Sound material is used.

## Boombox

| File | Source (trim) |
|---|---|
| `seat.ogg` | Evil Presence – Impact 03 (0.03 s, 1.2 s long, 0.6 s fade-out) |
| `seat-heavy.ogg` | Doom Hit 01 (0.075 s, 2.2 s long, 0.9 s fade-out) |
| `safe.ogg` | Evil Presence – Impact 01 (0.01 s, 1.8 s long, 0.7 s fade-out) |
| `one.ogg` | Doom Hit 03 (0.125 s, 3.0 s long, 1.2 s fade-out) |
| `omen.ogg` | Dark Prayer Gong (0.025 s, 3.4 s long, 1.4 s fade-out) |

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

Targets (max momentary LUFS): seat −16, seat-heavy −13.5, one −13.5, fill −16,
throw −16.5, roll −17, safe −17, omen −14. The Boombox files were mastered the same way from the trim.

## Recipes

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
