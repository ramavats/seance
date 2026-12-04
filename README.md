# Séance 🕯️

**Before a system dies, seal it into a capsule. After it dies, it can still answer questions.**

When a spreadsheet or service is replaced, the old system is the only true specification of what the business did, and it usually gets deleted. The rewrite passes its unit tests and quietly disagrees with the old system on the cases nobody thought to test. AI agents make this worse. Code an agent wrote has no living author from day one, because the session that knew *why* is gone.

Séance turns the dead system into a **capsule**: a runnable record of its behaviour that agents consult over MCP instead of guessing.

```
$ npm run naive
unit test {"quantity":120,"unitPrice":4.25,...} -> PASS
unit test {"quantity":10,"unitPrice":2,...}     -> PASS

property-based test FAILED after 30 runs, shrunk 2 times. Minimal order:
  {"quantity":1,"unitPrice":7,"tier":"gold","orderDate":"2019-01-01","returnedUnits":3}
  damageCredit: dead system says -11, rewrite says -10
  orderTotal: dead system says -4.7, rewrite says -3.7
```

The rewrite used `Math.round(-10.5)`, which gives -10. Excel's `ROUND` rounds halves away from zero, which gives -11. Two hand-written unit tests missed it, and the dead spreadsheet caught it in 30 generated cases. The output also raises a question for the business: an order total of -4.70 means the damage credit is larger than the order. Is that a bug to fix, or behaviour to keep? Séance makes someone decide (see "quirk rulings" below).

## How it works

1. **Seal.** `capsules/<id>/capsule.json` names the input and output cells, the shape of valid inputs and a **quirks ledger**. The dead system itself, `workbook.xlsx`, sits beside it.
2. **Ask.** The oracle runs the workbook with HyperFormula: `npm run ask -- capsules/pumpkin-pricing quantity=1000`.
3. **Check fidelity.** If Excel last saved the file, the workbook carries Excel's own answers. `npm run fidelity` compares the engine with them.
4. **Compare.** Property-based tests (fast-check) generate thousands of valid inputs and compare the replacement with the dead system, shrinking any disagreement to a minimal case.
5. **Rule.** Each disagreement becomes a quirk that a person rules on: *reproduce* it or *fix* it. Rulings become requirements in the replacement's Kiro spec.
6. **Consult.** The séance MCP server gives Kiro `describe_capsule`, `ask_the_dead`, `compare`, `explain_divergence` and `record_quirk`, so the agent asks the old system instead of guessing, and puts anything surprising on the ledger for a person to rule on.

## Quick start

```bash
npm install
npm test                 # Excel-semantics tests against the demo capsule
npm run ask -- capsules/pumpkin-pricing quantity=1 unitPrice=7 returnedUnits=3
npm run naive            # unit tests pass, the séance finds the lie
npm run compare -- capsules/pumpkin-pricing src/replacements/pumpkin-pricing/index.ts
```

`compare` holds a replacement against the dead system: the module it names must export `run(inputs)`. It exits 0 when the two agree, 1 on a divergence, and prints the minimal input plus the seed that reproduces it.

Node 20+. The core path calls no LLM and no network service, so the results are deterministic.

## Playground

**Live site: [ramavats.github.io/seance](https://ramavats.github.io/seance/)**

A single page where the dead spreadsheet answers for itself. Type an order and it replies on the keystroke; beside it, the naive rewrite answers the same order and passes its two hand-picked unit tests. Press **Hold the séance** and the differential test runs in the page at seed 42: the order count climbs, the divergence lands at order 14, the input shrinks five times, and both systems' answers sit side by side (`damageCredit` -41 against -40). Each disagreement becomes a ruling card, and ruling on it prints the spec requirement in EARS form.

**No login, no install, no API key and no LLM.** It is a static site that runs the oracle in the browser, so the answers are the same every time and the page cannot go to sleep or run out of credit.

Run it locally:

```bash
npm install
npm run dev            # http://localhost:5173
```

`predev` copies `capsules/` into `playground/public/`, which is generated and gitignored — `capsules/` is the source of truth. `npm run build` does the same copy and emits the static site to `playground/dist`.

It is published from `master` by [`.github/workflows/deploy-playground.yml`](.github/workflows/deploy-playground.yml), which runs the typecheck and the full test suite before it publishes. See [`docs/DEPLOY.md`](docs/DEPLOY.md) to stand it up somewhere else.

## Open question for the business owner

Some orders come out with a **negative total**, because the damage credit is bigger than the order itself. One pumpkin at 27.00 with three returned damaged bills the customer -16.70. The dead spreadsheet allowed it for five years, and `src/replacements/pumpkin-pricing/index.ts` reproduces it rather than quietly correcting it.

It is deliberately **not** on the quirks ledger. Recording it would add its example values to the generators' boundary set, which changes the input sequence and moves the seed-42 counterexample the demo and `test/naive-cases.test.ts` depend on. More to the point, only a person can rule on whether paying a customer for a small order is a bug or the business's actual policy. So the question is written here, in the open, until someone with the authority to answer it does.

## Status

Everything ticked in `.kiro/specs/*/tasks.md` works today. The differential engine and the hosted playground are complete. The MCP server serves its six tools over stdio, and the rehearsal is done: `src/replacements/pumpkin-pricing/index.ts` was rebuilt by asking the capsule and agrees with the dead system on 14,000 generated inputs across five seeds. Three checks on the capsule oracle are still open: that a formula error comes back as `{ error }` instead of throwing, a determinism property for `ask()`, and an Excel round-trip through `npm run fidelity`.

## How Kiro is used

See [`.kiro/`](.kiro) and [`docs/BUILD-LOG.md`](docs/BUILD-LOG.md).
- **Specs:** one spec each for the capsule oracle, differential testing, the MCP server and the playground.
- **Steering:** a file-matched `consult-the-dead.md` makes the agent call the capsule before it touches replacement code.
- **Hooks:** a divergence check when replacement code is saved, a fidelity check when a capsule changes, and a manual hook that turns rulings into spec requirements.
- **MCP:** the product itself is an MCP server.
- **Property-based testing:** the product's core mechanism.

## Licence

GPL-3.0-only. The formula engine, HyperFormula 3.x, is GPLv3; version 4 is proprietary, so it is pinned below 4.
