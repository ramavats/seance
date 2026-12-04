# Requirements: capsule oracle

## Introduction
A capsule seals a dead spreadsheet so it can still answer questions. The oracle loads it and answers "what would the old system have said for these inputs?", deterministically and without an LLM.

## Requirement 1: Capsule format
**User story:** As a developer retiring a spreadsheet, I want to describe its inputs, outputs and known quirks in one file, so that the record outlives the spreadsheet.

1.1 THE SYSTEM SHALL read a capsule from a folder containing `capsule.json` and the workbook it names.
1.2 THE SYSTEM SHALL describe each input with a name, an A1 cell, a type (number, integer, text, date, boolean) and optional bounds, decimals, options and an allow-blank flag.
1.3 THE SYSTEM SHALL describe each output with a name, an A1 cell, a type and an optional numeric tolerance.
1.4 THE SYSTEM SHALL keep a quirks ledger in which each quirk has an id, a summary, a minimal example and a ruling of `reproduce`, `fix` or `undecided`.

## Requirement 2: Asking the dead
**User story:** As an agent rebuilding the logic, I want to ask the old system for its answer to any input, so that I don't have to guess its behaviour.

2.1 WHEN given values for named inputs THE SYSTEM SHALL write them to the input cells, recalculate and return every output.
2.2 WHEN an input value is null or "" THE SYSTEM SHALL leave the cell blank, as a person clearing the cell in Excel would.
2.3 WHEN an input is a date THE SYSTEM SHALL accept ISO `YYYY-MM-DD` and convert it to an Excel 1900-system serial number.
2.4 WHEN a formula results in an error THE SYSTEM SHALL return `{ error: "#DIV/0!" }` (or the matching code) instead of throwing.
2.5 THE SYSTEM SHALL give the same answer for the same inputs on every call.

## Requirement 3: Fidelity to Excel
**User story:** As a reviewer, I want proof that the capsule's engine agrees with Excel, so that I can trust its answers.

3.1 THE SYSTEM SHALL reproduce Excel's 1900 date serial numbers, including the fictional 29 Feb 1900.
3.2 WHEN the workbook carries cached values saved by Excel THE SYSTEM SHALL compare each one with the engine's result and report every mismatch.
3.3 WHEN the workbook carries no cached values THE SYSTEM SHALL say so, not report success.
3.4 THE SYSTEM SHALL run in both Node and the browser, taking bytes rather than file paths in its core.
