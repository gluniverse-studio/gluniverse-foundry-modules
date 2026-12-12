# Domain Docs

How the engineering skills should consume this repo's domain documentation when
exploring the codebase.

**Layout: single-context.** One `GLOSSARY.md` at the repo root, one `docs/adr/`
directory for decisions. There is no `GLOSSARY-MAP.md` and no per-context split —
this is one Foundry package, not a monorepo.

## Project guidance

`AGENTS.md` is authoritative. For feature work, find the matching section of `docs/feature-checks.md` and the relevant design document in `docs/`. Consult `GLOSSARY.md` for terms and `docs/adr/` for decisions. Raise conflicts with project guidance.

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a
hypothesis, a test name), use the term as defined in `GLOSSARY.md`. Don't drift to
synonyms the glossary explicitly avoids.

Follow the vocabulary in `docs/feature-checks.md`, including
*feature*, *adapter*, *sub-feature*, *promoted node*, *shed order*, *budget*,
*token*, *liquid*, *band*, *rung*, *dial*, *grade*, *look*. Use those words.
Inventing a synonym for one of them is a drift the design docs exist to prevent.

If the concept you need isn't in the glossary yet, that's a signal: either you're
inventing language the project doesn't use (reconsider) or there's a real gap
(note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than
silently overriding:

> _Contradicts ADR-0007 (…), but worth reopening because…_

The same applies, more strongly, to `AGENTS.md` and the `docs/*.md` design
documents: many of their rules are written down precisely because breaking them
fails **silently**. Contradicting one is never a quiet decision.
