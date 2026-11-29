Rapier 0.21.0 (`@dimforge/rapier3d-compat`), Apache-2.0, Dimforge.

Unmodified but for one line (below). The 3D rigid-body engine behind the Tension Dice
(`scripts/features/clocks-tracker/tension/dice/physics.mjs`, ADR 0015): the hops in the
Sockets, the single die on an empty clock and the Clearing throw are pre-run in it and
replayed. This is the "compat" build: one ES module with its WebAssembly binary inlined
as base64, so there is no second file to serve and no build step. 4.3 MB on disk
(1.66 MB gzipped).

It is never imported statically. `physics.mjs` loads it with a dynamic `import()` the
first time a die is on the clock, so a world that does not use the Tension Clock never
downloads it.

The one change: the upstream file's last line, `//# sourceMappingURL=rapier.mjs.map`, is
removed. The map is not shipped, so with developer tools open every client logged a 404
for it. Nothing else differs; the code is byte for byte the package's.

Files: `rapier.mjs` is `dist/rapier.mjs` from the package, less that last line;
`LICENSE` is the package's.

Source: https://registry.npmjs.org/@dimforge/rapier3d-compat/-/rapier3d-compat-0.21.0.tgz
Integrity (tarball): sha512-tCl1HPGwOhn5aCQbgqWbOH+Nx/5fnr3IPAnzQuR7zIhC/raqi2yxC6LhvZqjdI2El5hQgY5RDAwDrAjAi2FdPA==
Integrity (`dist/rapier.mjs`, upstream): sha512-/Mv22GoSL93AF/iAJLpShgFuWjA+nvHgPYQBGIVpk6vsDgbYWUNC5g2BY0l4hDAxwanLwGjz+XtJCWAdU8pJkw==
Integrity (`rapier.mjs`, as shipped): sha512-sV6OoXWrHYrZtaY8Op7ARtisEwthKKNWVeR3qbrC3+NT2WSfE+m3a73laofp6wHI7s64M+Lk/xwwZJ8lVx3ZTQ==

Retain LICENSE when updating, and make no other edit to the upstream file: drop the
`sourceMappingURL` line again and record both hashes. `node tools/tension-dice-check.mjs`
runs the real engine under Node, refuses the comment coming back, and must pass after an
update.
