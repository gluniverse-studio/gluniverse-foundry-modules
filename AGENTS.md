# GLUniverse Suite

- Foundry loads source directly. Follow `docs/FEATURE_CONTRACT.md` for adapters. Register settings even when disabled. Install hooks and open UI only in enabled lifecycle callbacks.
- Use the suite ID, feature prefixes and `emitSocket`/`onSocket`. Preserve saved keys, CSS prefixes and parser vocabulary. Localize UI strings, including dynamic keys.
- For styling follow `docs/DESIGN_SYSTEM.md`. Scope skins to feature roots, keep the JS palette aligned with tokens and use in-app motion tiers independently of OS settings.
- Search `docs/feature-checks.md` for the affected feature and run its checks. For parser changes include `node tools/parse-check.mjs --samples`. For issues and domain conventions see `docs/agents/`.
