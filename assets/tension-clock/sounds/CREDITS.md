# Tension Clock — sound credits

Every sound here was made with [earshot](https://github.com/Leonxlnx/earshot) 1.0.0
(`earshot make --recipe <recipe>.json`). No recorded or licensed audio is in this
folder. earshot computes each sound when asked: its "learned" designs (the dice, the
knocks, the gong, the cajon) are new takes modelled on public-domain recordings, and
what it renders is free to use, commercial use included, with no credit required. No
Freesound or Epidemic Sound material is used.

| File | Made from (earshot recipe layers) |
|---|---|
| `seat.ogg` | knock/wood −2 st, tock/wood −2 st, cajon/bass −3 st (low thump), dumbbell/place +3 st over 2 kHz (metal edge), tock/wood +3 st at 85 ms (the settle); room |
| `seat-heavy.ogg` | the seat's layers 3 st lower, plus impact/slam −7 st and gong/hit −12 st under 1.2 kHz (the low boom tail); room |
| `fill.ogg` | rise/hit −5 st (a reversed hall slam), gong/hit reversed −7 st under 2 kHz, sub/swell −3 st, all cut to end on the swell; hall |
| `throw.ogg` | four dice/throw takes (seeds 0–3) staggered over 0.32 s, dice/roll scattered 9 → 1.5 a second over 1.2 s, three tock/wood settles; room |
| `roll.ogg` | two dice/throw takes cut to 0.75 s, two tock/wood settles at 0.58 s and 0.64 s; room |
| `one.ogg` | cajon/bass −7 st, boom/wide −3 st (tam-tam over bass drum), hit/metal −12 st under 2.5 kHz, gong/hit −5 st under 2.2 kHz; room |
| `safe.ogg` | thump/soft −4 st under 1.2 kHz, gong/hit −12 st under 800 Hz; room |

## Mastering

Each render was trimmed after its last sample above −62 dB (relative to peak) plus
30 ms, given a 25 ms cosine fade-out and a 1 ms fade-in guard, set to its momentary
loudness target (max M, 400 ms window) with ffmpeg `volume` and
`alimiter=limit=-1.6 dBFS`, and encoded with ffmpeg `libvorbis -q:a 6`, 48 kHz stereo.

Targets (max momentary LUFS): seat −16, seat-heavy −13.5, one −13.5, fill −16,
throw −16.5, roll −17, safe −20.5.

## Recipes

Render any of these with `earshot make --recipe <file>.json -o <name>.wav`; the
renders are deterministic.

```json
{"name":"tension_seat","says":"a resin die slammed into a hard wooden socket, a crisp click and a tight low thump","space":"room","dur":0.4,"layers":[{"sound":"knock/wood","pitch":-2,"gain":0},{"sound":"tock/wood","pitch":-2,"gain":-7},{"sound":"cajon/bass","pitch":-3,"cut":[0,0.3],"decay":0.12,"gain":-3},{"sound":"dumbbell/place","pitch":3,"cut":[0.03,0.25],"decay":0.1,"highpass":2000,"gain":-15},{"sound":"tock/wood","pitch":3,"at":0.085,"gain":-17,"seed":2}]}
```

```json
{"name":"tension_seat_heavy","says":"a heavy die slammed into a socket, then a deep ominous low boom","space":"room","dur":1.1,"layers":[{"sound":"knock/wood","pitch":-5,"gain":0},{"sound":"tock/wood","pitch":-5,"gain":-8},{"sound":"cajon/bass","pitch":-6,"cut":[0,0.4],"decay":0.2,"gain":-3},{"sound":"dumbbell/place","pitch":0,"cut":[0.03,0.3],"decay":0.15,"highpass":1800,"gain":-15},{"sound":"tock/wood","pitch":0,"at":0.1,"gain":-18,"seed":2},{"sound":"impact/slam","pitch":-7,"gain":-5},{"sound":"gong/hit","pitch":-12,"cut":[0,1.1],"fade_out":0.5,"lowpass":1200,"gain":-8}]}
```

```json
{"name":"tension_fill","says":"a dark low tension swell rising to a stop","space":"hall","dur":1.25,"layers":[{"sound":"rise/hit","pitch":-5,"cut":[0.45,1.6],"fade_in":0.2,"fade_out":0.03,"gain":-2},{"sound":"gong/hit","reverse":true,"pitch":-7,"cut":[5.9,7.05],"fade_in":0.3,"lowpass":2000,"gain":0},{"sound":"sub/swell","pitch":-3,"cut":[1.0,2.17],"fade_out":0.04,"gain":-6}]}
```

```json
{"name":"tension_throw","says":"six dice thrown onto a hard wooden table, clattering and tumbling to a stop","space":"room","dur":2.2,"layers":[{"sound":"dice/throw","seed":0,"gain":0},{"sound":"dice/throw","seed":1,"at":0.04,"pitch":-1,"gain":-1},{"sound":"dice/throw","seed":2,"at":0.1,"pitch":1,"gain":-2},{"sound":"dice/throw","seed":3,"at":0.32,"pitch":-2,"gain":-5},{"sound":"dice/roll","scatter":{"rate":9,"rate_to":1.5,"dur":1.2,"pitch":1.5,"gain":8},"at":0.45,"gain":-9},{"sound":"tock/wood","pitch":2,"at":1.35,"gain":-19},{"sound":"tock/wood","pitch":-1,"at":1.62,"gain":-21,"seed":1},{"sound":"tock/wood","pitch":1,"at":1.84,"gain":-24,"seed":2}]}
```

```json
{"name":"tension_roll","says":"a few dice rattled on a wooden table and set back down","space":"room","dur":0.85,"layers":[{"sound":"dice/throw","seed":0,"cut":[0,0.75],"fade_out":0.2,"gain":0},{"sound":"dice/throw","seed":3,"at":0.04,"pitch":1,"cut":[0,0.7],"fade_out":0.2,"gain":-3},{"sound":"tock/wood","pitch":1,"at":0.58,"gain":-15},{"sound":"tock/wood","pitch":-1,"at":0.64,"gain":-17,"seed":1}]}
```

```json
{"name":"tension_one","says":"a dark low hit with a dissonant metallic ring","space":"room","dur":1.25,"layers":[{"sound":"cajon/bass","pitch":-7,"cut":[0,0.5],"decay":0.3,"gain":0},{"sound":"boom/wide","pitch":-3,"cut":[0,1.25],"fade_out":0.6,"gain":-3},{"sound":"hit/metal","pitch":-12,"lowpass":2500,"gain":-6},{"sound":"gong/hit","pitch":-5,"cut":[0,1.25],"fade_out":0.6,"lowpass":2200,"gain":-6}]}
```

```json
{"name":"tension_safe","says":"a soft low thump over a quiet low tam-tam hum","space":"room","dur":0.85,"layers":[{"sound":"thump/soft","pitch":-4,"lowpass":1200,"gain":0},{"sound":"gong/hit","pitch":-12,"cut":[0,0.85],"fade_out":0.45,"lowpass":800,"gain":-5}]}
```
