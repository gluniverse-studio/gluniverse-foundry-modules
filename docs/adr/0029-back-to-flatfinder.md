# 0029 · Back to Flatfinder; the variant rule sets leave, Trauma stays

Status: accepted (2026-12-06). Supersedes ADR 0014.

## Context

The suite carried three variant rule sets of the owner's: Level Ground (flat
accuracy, 2026-11-16), Breath and Blood (Stamina, the same day) and Trueworld
(a bounded sandbox engine, 2026-11-29). Trueworld's arrival retired Flatfinder
and Flatten Proficiency, the Proficiency-without-Level pair the campaigns had
played on before. The owner has decided to play Flatfinder again (v2.2,
homebrewery.naturalcrit.com/share/06XtwTtHk5kx) and to keep one piece of
Trueworld: Trauma.

## Decision

- Flatfinder and pf2e-flatten come back as they were just before 115f90e
  (settings, flags, pack and lang keys unchanged, so a world that ran them
  finds its configuration where it left it).
- Level Ground, Breath and Blood and Trueworld are deleted: code, packs, lang,
  styles, checks, docs.
- Trauma is its own feature, `trauma`, on PF2e's own Hit Points. It keeps
  Trueworld's rules (a Trauma on 0 HP or a Severe Blow, a tenth of the maximum
  held back per Trauma, penalties from Trauma 3, Trauma-Doomed past 5) and its
  stored flags (`tw.trauma`, the event log), so the campaign's counts carry
  over. Recovery is the Safe Haven rest (clears all) and Camp Surgery (one
  patient, -1 or -2); both rests restore Hit Points to the maximum.
- What the removed features had rewritten is put back once
  (`core/legacy-variants.mjs`): every Trueworld conversion from its
  `rawBackup`, every Level Ground Strip, role and item rewrite from its own
  record, on the active GM's next load, with a whisper listing what changed.
- The PF2e HUD's Treat Wounds and Battle Medicine follow Flatfinder's
  competence table while Flatfinder runs; Chat Cards draws a check's competence
  band in its own style.

## Consequences

- Trueworld had removed Flatten Proficiency's modifier from every actor when it
  was switched on. Only converted creatures kept it (in `rawBackup`), so the
  restore brings it back for them alone; other actors must be flattened again
  from the Actors sidebar. The restore's whisper says so.
- Combat Intro's threat is Flatfinder's rating again; the Sizing Up words are gone.
- Creature Scale has one ruler, the book's.
- Lasting Wounds no longer stands down for Breath and Blood; the Boss DC reads
  only pf2e-flatten's modifier.
