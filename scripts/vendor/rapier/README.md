Rapier 0.21.0 (`@dimforge/rapier3d-compat`), Apache-2.0, Dimforge.

Unmodified. The 3D rigid-body engine behind the Tension Dice
(`scripts/features/clocks-tracker/tension/dice/physics.mjs`, ADR 0015): the hops in the
Sockets, the single die on an empty clock and the Clearing throw are pre-run in it and
replayed. This is the "compat" build: one ES module with its WebAssembly binary inlined
as base64, so there is no second file to serve and no build step. 4.3 MB on disk
(1.7 MB gzipped).

It is never imported statically. `physics.mjs` loads it with a dynamic `import()` the
first time a die is on the clock, so a world that does not use the Tension Clock never
downloads it. The file ends in a `sourceMappingURL` comment for a map that is not
shipped; a browser asks for it only while its developer tools are open.

Files: `rapier.mjs` is `dist/rapier.mjs` from the package; `LICENSE` is the package's.

Source: https://registry.npmjs.org/@dimforge/rapier3d-compat/-/rapier3d-compat-0.21.0.tgz
Integrity (tarball): sha512-tCl1HPGwOhn5aCQbgqWbOH+Nx/5fnr3IPAnzQuR7zIhC/raqi2yxC6LhvZqjdI2El5hQgY5RDAwDrAjAi2FdPA==
Integrity (`rapier.mjs`): sha512-/Mv22GoSL93AF/iAJLpShgFuWjA+nvHgPYQBGIVpk6vsDgbYWUNC5g2BY0l4hDAxwanLwGjz+XtJCWAdU8pJkw==

Retain LICENSE when updating; do not edit the upstream file. `node tools/tension-dice-check.mjs`
runs the real engine under Node and must pass after an update.
