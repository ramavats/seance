---
inclusion: always
---
# Product: Séance

Séance seals a dead system into a **capsule**: a runnable record of how it behaved. AI agents consult the capsule over MCP ("ask the dead") instead of guessing how the old system worked.

- **First capsule type:** spreadsheets (.xlsx), evaluated by HyperFormula.
- **The problem:** when a system is replaced, the old system is the only true specification. It is usually deleted, and the new code drifts from it without anyone noticing. AI agents make this worse. Code an agent wrote has no living author from day one, because the session that knew why is gone.
- **Who it's for:**
  - Developers rebuilding logic that lived in a spreadsheet or a retired service.
  - The business owner who has to sign off that the new system agrees with the old one.
- **The demo story:**
  1. A pumpkin wholesaler's pricing spreadsheet (2019–2024) was deleted.
  2. A naive rewrite passes its unit tests.
  3. Property-based testing against the capsule finds where it lies: ROUND of -40.5, on the 14th input with seed 42.
  4. The analyst rules on each quirk: reproduce it or fix it.
  5. Kiro rebuilds the logic while consulting the capsule, and every property passes.
- **Hackathon:** Kiroween 2026, Resurrection category. The dead system isn't revived; it's made able to testify.

Product rules:
- The core path (capsule → ask → compare) must be deterministic and must not call an LLM. Judges test it in January.
- Every quirk gets an explicit ruling. "Undecided" is a visible state, never silently passed.
