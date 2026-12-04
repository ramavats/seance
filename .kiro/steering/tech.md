---
inclusion: always
---
# Tech

- **Language and tools:**
  - TypeScript with ESM (`"type": "module"`), run with `tsx`.
  - Node 20+.
  - Use `.js` extensions in relative imports.
- **Formula engine: HyperFormula 3.x (GPLv3). Never upgrade to 4.x.** 4.0 is proprietary and returns `#LIC!` without a paid key. This is also why the project is GPL-3.0.
- **Excel date system:** always build HyperFormula with both `leapYear1900: true` and `nullDate: {1899-12-31}`. With only the first setting, every date after Feb 1900 is one day off (found and fixed on day 1).
- **Excel reader:** SheetJS from the official CDN tarball (`xlsx-0.20.3`), not the npm `xlsx` package, which is outdated and has open advisories.
- **Property-based tests:** fast-check 4.
- **MCP:** `@modelcontextprotocol/sdk` over stdio, with schemas in zod.
- **Playground:** Vite and vanilla TypeScript, a static build with no backend. It runs the oracle in the browser.
- **Isomorphic core:** `src/core` must stay usable in the browser. No `node:` imports except in `src/core/load.ts`.
- **Commands:**
  - `npm test`
  - `npm run typecheck`
  - `npm run ask -- <capsule> k=v`
  - `npm run fidelity -- <capsule>`
  - `npm run naive`
  - `npm run dev`
