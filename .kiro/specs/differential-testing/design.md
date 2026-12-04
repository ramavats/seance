# Design: differential testing

- `src/diff/arbitraries.ts`: `arbitraryFor(input: CapsuleInput)` and `inputsArbitrary(manifest)`. Boundary bias uses `fc.oneof({ weight: 1 }, boundaries, { weight: 4 }, uniform)`.
- `src/diff/compare.ts`: `compare(oracle, impl, { numRuns, seed })` returns `{ ok, runs, seed, counterexample?, diffs[], excluded }`. Wraps `fc.check`.
- `src/diff/ledger.ts`: reads and writes the `quirks` in capsule.json and matches a counterexample to existing quirks by output name and example.
- `src/diff/cli.ts`: the `compare` command. The module path must export `run(inputs)`.
- The working proof is `examples/naive-vs-dead.ts`. Built on `compare()`, it finds the away-from-zero rounding — ROUND(-40.5) on `damageCredit`, which carries into `orderTotal` — after 14 inputs with seed 42, shrunk to `quantity=1 unitPrice=20.25 tier=blank orderDate=2019-01-01 returnedUnits=4`. Keep seed 42 as the demo seed.
