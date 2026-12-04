# Design: capsule oracle

## Components
- `src/core/capsule.ts`: types for the manifest, inputs, outputs and quirks.
- `src/core/workbook.ts`: reads .xlsx bytes with SheetJS (`cellFormula: true`) into a grid (`"=FORMULA"` or a literal) plus Excel's cached values per formula cell.
- `src/core/oracle.ts`: builds HyperFormula from the grid. `ask()` sets inputs and reads outputs; `fidelity()` compares cached values with a fresh engine.
- `src/core/load.ts`: the only Node-specific file; reads a capsule folder from disk.

## Key decisions
- **HyperFormula 3.5 (GPLv3), not 4.x.** 4.0 is proprietary (`gpl-v3` key, then `#LIC!` everywhere). The project is GPL-3.0 to match.
- **Date system.** `leapYear1900: true` together with `nullDate: 1899-12-31`. Verified: DATE(1900,3,1) = 61 and EOMONTH(43769,1) = 43799, as in Excel. With `leapYear1900` alone, results were off by one.
- **Smart rounding stays on**, so equality uses 15 significant digits as Excel does.
- **Known engine gap.** ROUND(1.005,2): HyperFormula gives 1, Excel gives 1.01. It is listed in steering. A fidelity mismatch on cached values will reveal any others.

## Error handling
`DetailedCellError` is mapped to `{ error: code }`. An unknown sheet or a bad address throws when the capsule is opened, not later during a call.
