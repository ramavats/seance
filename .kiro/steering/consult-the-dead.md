---
inclusion: fileMatch
fileMatchPattern: ["src/replacements/**", "examples/**", "capsules/**"]
---
# Consult the dead before you write

You are working on logic that a capsule records. The capsule is the specification. Your intuition is not.

1. Call `describe_capsule` on the séance MCP server before writing or changing replacement code.
2. When unsure how the old system behaved for any input (blanks, boundaries, negative numbers, rounding, dates), call `ask_the_dead`. Never guess.
3. After every change, call `compare` on the replacement. Treat a divergence as a failing test, not a suggestion.
4. If the old system's behaviour looks like a bug, do not silently fix it or silently copy it. Record a quirk with ruling `undecided` and explain the choice. A human rules on it.
5. The quirks ledger in capsule.json is binding. `reproduce` means match the old system exactly. `fix` means follow the ruling's reason and exclude that case from comparison.

Excel semantics that catch people out (all verified against this engine):
- `ROUND` rounds halves away from zero: ROUND(-10.5,0) = -11. JavaScript's `Math.round(-10.5)` gives -10.
- A blank cell equals `""` and counts as 0 in arithmetic.
- Comparisons use 15 significant digits, so `0.1+0.2=0.3` is TRUE.
- Dates are serial numbers in the 1900 system, which includes a fictional 29 Feb 1900.
- Engine limit: HyperFormula's ROUND(1.005,2) gives 1, while Excel gives 1.01. Where binary-float halves matter, check the capsule's fidelity report.

#[[file:src/core/capsule.ts]]
