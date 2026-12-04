# Tasks: differential testing

- [x] 1. arbitraries.ts: one generator per input type, biased toward boundaries
  - _Requirements: 1.1, 1.2, 1.3_
- [x] 2. compare.ts: run both sides, compare with tolerance and ISO dates, shrink, fixed seed
  - _Requirements: 2.1, 2.2, 2.3, 2.5_
- [x] 3. ledger.ts: append undecided quirks, respect fix rulings, never change a ruling
  - _Requirements: 2.4, 3.1, 3.2_
- [x] 4. cli.ts and the `compare` npm script, then enable the divergence hook (.kiro/hooks/divergence-check.json)
  - _Requirements: 4.1_
- [x] 5. Property test of the comparer itself: comparing the oracle with itself never diverges; adding 0.01 to any numeric output always diverges
  - _Requirements: 2.1, 2.3_
- [x] 6. Rewrite examples/naive-vs-dead.ts on top of compare(); its output must stay the same
