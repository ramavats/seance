# Tasks: capsule oracle

- [x] 1. Capsule manifest types
  - _Requirements: 1.1, 1.2, 1.3, 1.4_
- [x] 2. xlsx loader returning formulas, literals and cached values
  - _Requirements: 1.1, 3.2, 3.4_
- [x] 3. Oracle `ask()` with blank and ISO-date handling
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_
- [x] 4. Fix the date offset: leapYear1900 together with nullDate 1899-12-31
  - _Requirements: 3.1_
- [x] 5. `fidelity()` that reports "no cached values" honestly
  - _Requirements: 3.2, 3.3_
- [x] 6. Unit tests for the Excel semantics in test/oracle.test.ts (rounding halves, blank tier, the >= boundary, EOMONTH in a leap year)
  - _Requirements: 2.2, 3.1_
- [ ] 6b. Test that a formula error comes back as `{ error }` and doesn't throw (needs a capsule with a division)
  - _Requirements: 2.4_
- [ ] 7. Property-based test: ask() is deterministic. The same random inputs, asked twice in any order, give identical outputs.
  - _Requirements: 2.5_
- [ ] 8. Open the demo workbook in Excel, save it, commit it, and run `npm run fidelity`. Record any mismatches as quirks.
  - _Requirements: 3.2_
