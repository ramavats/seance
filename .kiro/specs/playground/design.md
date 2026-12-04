# Design: playground

- Vite with vanilla TypeScript in `playground/`. It imports `src/core` and `src/diff` directly; both are isomorphic.
- The workbook is fetched as an ArrayBuffer from `/capsules/pumpkin-pricing/workbook.xlsx`, copied into `playground/public` at build time.
- Differential testing runs in a Web Worker so the UI stays responsive.
- Deploy as a static site to GitHub Pages or Netlify, which never sleeps. There are no environment variables.
- Layout: left, the dead system (form plus answers); right, the rewrite. Below: the séance (the test run) and the ruling cards.
