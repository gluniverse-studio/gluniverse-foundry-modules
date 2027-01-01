# Emotes

Feature id `emotes`, settings prefix `em.`, i18n `GLEM.*`, CSS prefix `glem-`.
Any system, off by default. Thirty cute, full-colour emotes of our own, two
presses away, shown at whoever makes them.

## At the table

- **`.` and a key.** The picker is the keyboard: three rows of ten, each emote
  where its key is. Over them, on `1` to `0`, the ten used last; a new one takes
  the place of the one unused for longest, so the others never move. `Tab` finds
  by name (also "555" and "ไหว้"). Shift keeps the picker open. Keys go by their
  place (`event.code`), so a Thai layout works.
- **At your hero** for 2.6 s, each with its own motion: at the token; at your
  portrait in the PF2e HUD when your token isn't on your screen; for one of the
  party who isn't on a viewer's screen, with a face and a name at the foot.
- **In a line**, `:joy:`. `:la` offers Laughing; Tab or Enter takes it. Alone in
  a line it is large. Roleplay Chat's bubbles and lane and the stream's cards
  draw it too.
- **As an answer.** The smile at a line in chat answers it. An emote shown within
  six seconds of a line said, done or told goes to that line by itself, never to
  a thought. It stays there with the face of who answered; press one to join,
  press your own to take it back.
- **Not now.** The GM's button in the picker rests all emotes for a quiet moment.
  Everyone can turn them off on their own screen (`em.show`).
- No sound, and nothing in the log for an emote that answered nothing. One a
  second of each person.

**With Roleplay Chat**, the emote is shown by whoever its chip says you are, and
a smile beside the chip opens the picker. The narrator has no face: then a GM
shows it at the token they selected. Without it: the selected token, else your
own hero.

## Secrets

| What | Who has it |
| --- | --- |
| An emote of a token the GM has hidden | GMs only. It is sent to them by name; no other browser gets a message. The picker says so |
| An emote of a token a player can't see (darkness, a wall) | Their screen shows nothing. Their browser does receive the token's id and the emote, as it already has every token that isn't hidden. A GM who wants it unseen hides the token |
| An answer | As private as the line it is on. It holds ids, and each reader finds the name they may read ("Unknown" stays Unknown). A hidden token can't answer |
| The stream login | Emotes at tokens and faces as a player sees them, if `em.stream` is on; never the answers, and no picker |

Everybody who receives one holds the sender, as the server names them, to their
own actors. Answers are written by the one GM who is the authority
(`core/gm-authority.mjs`), after checking that the sender can read the line, so
with no GM online a line keeps no answers.

## The one playful thing

Emotes may bounce, squash and be round. That is their exception from
`DESIGN.md`; the picker, the plates and everything round them stay Ink and
Signal. At a motion tier under full they are simply there.

## Files

```
scripts/core/emotes.mjs          the thirty, `:joy:` in a line, drawing a line (shared)
scripts/features/emotes/
  model.mjs     pure: the last ten, messages, answers, where a viewer sees it
  runtime.mjs   showing and answering, the socket, the message flag
  who.mjs       whose face, hidden tokens, names
  at.mjs        at tokens, the HUD, the foot; also over Diorama
  draw.mjs      one that moves      picker.mjs   the keyboard
  chat.mjs      in the log          suggest.mjs  `:la`
styles/emotes.css                assets/emotes/ (48 and 128 px)
```

`emotesDrawn()` is false while the feature is off, and every reader then shows
the line as typed.

Check: `node tools/emotes-check.mjs`. It cannot show Foundry's chat or a second
client: for changes to the wire, try a GM, two players and the stream login.
