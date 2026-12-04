# Requirements: differential testing against the dead

## Introduction
Prove that a replacement agrees with the dead system across thousands of generated inputs, not just a few hand-picked ones. Any disagreement is shrunk to a minimal case and becomes a quirk that someone rules on.

## Requirement 1: Generators from the capsule
1.1 THE SYSTEM SHALL build a fast-check arbitrary for every capsule input from its declared type, bounds, decimals, options, allowBlank and date range.
1.2 THE SYSTEM SHALL bias generated values toward boundaries: min, max, declared thresholds, halves (x.5 at the declared decimals), blank, and month ends including 29 Feb.
1.3 WHEN a boolean, text or date input is declared THE SYSTEM SHALL only generate values the dead system accepted.

## Requirement 2: Comparison
2.1 WHEN given an implementation `(inputs) => outputs` THE SYSTEM SHALL run it and the oracle on the same inputs and compare every declared output.
2.2 THE SYSTEM SHALL compare numbers within the output's tolerance (default exact), and dates as ISO strings.
2.3 WHEN outputs differ THE SYSTEM SHALL report the shrunk minimal input, each differing output, the dead system's value and the replacement's value.
2.4 WHEN a quirk is ruled `fix` THE SYSTEM SHALL exclude inputs matching that quirk's condition and report how many were excluded.
2.5 THE SYSTEM SHALL use a fixed, reported seed so that every result can be reproduced.

## Requirement 3: Quirks ledger
3.1 WHEN a divergence is found that matches no existing quirk THE SYSTEM SHALL offer to append a quirk with ruling `undecided` and the minimal example.
3.2 THE SYSTEM SHALL never change an existing ruling.

## Requirement 4: Command line
4.1 THE SYSTEM SHALL provide `npm run compare -- <capsule> <module-path>` that exits 0 on agreement and 1 on divergence, printing the report.
