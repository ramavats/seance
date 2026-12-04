---
inclusion: always
---
# Structure

- `src/core/`: the capsule format (`capsule.ts`), the xlsx loader (`workbook.ts`), the oracle (`oracle.ts`) and the Node loader (`load.ts`).
- `src/diff/`: differential property-based testing. It builds generators from capsule.json, compares an implementation with the oracle, shrinks failures and writes quirks.
- `src/mcp/`: the séance MCP server.
- `src/replacements/`: code rebuilt from a capsule, one folder per capsule. A save here triggers the divergence hook.
- `capsules/<id>/`: `capsule.json` plus the dead system (`workbook.xlsx`).
- `examples/`: the naive rewrite and the spike that proves the demo moment.
- `playground/`: the hosted, deterministic demo.
- `docs/BUILD-LOG.md`: log each Kiro event worth telling (a spec change, a hook catching something, a steering change) as it happens. This feeds the submission write-up.
