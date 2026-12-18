# Custom Statuses keep a copy of their rules

The Status Library remembers a GM's creations automatically. An applied status and
an imported ability each keep the definition they received. Editing a library
entry must leave the mechanics of an ongoing encounter and the meaning of an
already imported stat block intact.

Use an actor-owned PF2e effect for each active Custom Status. This gives PF2e
responsibility for modifier stacking, counter values and expiration. The suite
owns the library and authoring controls. The NPC importer passes definitions
through the feature API and exports the authored setup separately from live
effects.

## Consequences

- Each creature owns its count and duration. Two creatures with Scorched can
  take different penalties from the same per-count rule.
- A display name alone cannot identify a definition. When an import brings
  different rules under an existing name, preserve both definitions and flag
  the conflict for the GM.
- An exported NPC must carry the definitions its abilities need so it can be
  imported into a world with an empty library.
- A later revision of the same definition shares its identity. Reapplication
  preserves the active rules by default, with an explicit choice to replace
  them. An unrelated definition with the same name has its own identity.
- Disabling the feature leaves existing PF2e effects functional. Actor owners
  may edit them through native tools. GM-only visibility protects normal
  presentation, while a client processing a rule can still inspect its data.
