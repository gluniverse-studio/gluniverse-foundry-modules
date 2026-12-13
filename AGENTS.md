# GLUniverse Suite

- Foundry loads source directly. Follow `docs/FEATURE_CONTRACT.md` for adapters. Register settings even when disabled. Install hooks and open UI only in enabled lifecycle callbacks.
- Use the suite ID, feature prefixes and `emitSocket`/`onSocket`. Preserve saved keys, CSS prefixes and parser vocabulary. Localize UI strings, including dynamic keys.
- For UI and UX start with `DESIGN.md` and `docs/DESIGN_SYSTEM.md`. Use Ink and Signal on feature roots and keep the JS palette aligned with tokens. For animation see `docs/MOTION.md` and the in-app tiers. For Critical see the frame reference and review checklist in `docs/CRITICAL.md`.
- Search `docs/feature-checks.md` for the affected feature and run its checks. For parser changes include `node tools/parse-check.mjs --samples`. For issues and domain conventions see `docs/agents/`.
