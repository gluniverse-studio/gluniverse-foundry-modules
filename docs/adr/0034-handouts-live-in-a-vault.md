# 0034 · Handouts live in a Vault, not in Foundry's documents

Status: accepted (2027-01-01). Brought over from the studio's own VTT.

## Context

A handout that was slipped to one player, or has not been given yet, must not be
readable by the others, also not from the browser console. We read Foundry
14.371's server code to see what it really sends:

| Where | Who gets it |
| --- | --- |
| World documents, whatever their ownership; flags; whispers | every browser |
| World settings, and settings with `scope: "user"` | every browser |
| Compendium documents, also in a "GM only" pack | anybody who asks (`get` is not checked) |
| A socket message with `recipients` | only those users; the server names the sender |
| A file | anybody who knows its exact name |
| The list of files in a folder marked private | assistants and the GM only |

So a journal page with ownership None hides a handout from the interface and from
nobody else. Cutscene (ADR 0031) lives with that; a handout can't.

## Decision

**The Vault.** Every handout and who has it is one JSON file in
`worlds/<world>/handouts-private/`, a folder the suite marks private. Its name
holds 32 random characters, kept in a second file name only an assistant or GM
can list. Two files take turns, so a write that is cut short loses nothing.
Pictures a GM adds are files of their own there, under random names.

**All of them end in `.json`, also the pictures.** Foundry lets the owner of an
actor list the images in a folder (wildcard token art), private or not. It lists
images and videos only.

**One GM's browser is the authority.** It applies each operation
(`model.mjs` `apply`, pure and checked), judged by the sender the server names,
saves, and tells each user what they may know by socket with `recipients`. Other
GMs get the whole state; a player gets their own Desk and what they hold.

**Two things are world settings**: the party's Desk, which every player may read,
and the marks on the maps, which carry a place, a kind and a template, and no id,
name or word.

**Words in `||bars||` become █ before they leave the GM's browser.**

**The stream login gets** the front of the first page of something shown to
everyone, and that somebody picked something up. It holds GM rights, so it could
read the folder; nothing on its screen ever does.

## Considered and rejected

- Journal pages with ownership: see the table.
- A setting encrypted with a key only some have: the key has to reach them by
  socket anyway, and every browser would hold the cipher text for good.
- Sending pictures by socket: several megabytes to each player at the moment of
  the reveal.

## What remains

- Whoever was sent a picture can pass its address on. So can anybody who was
  given something and had it taken back.
- A picture chosen from Foundry's own files stays where it was, under its old
  name. Only the copy is private.
- Any assistant GM can read everything.
- A browser can't delete files in Foundry. What is deleted leaves the Vault; an
  old picture file stays on disk until somebody with access removes it.
- A player's own Desk is kept in that browser, so it can be read on a night
  without the GM. Two players on one computer and one browser profile could find
  each other's.
- Nothing can change hands while no GM is connected.
