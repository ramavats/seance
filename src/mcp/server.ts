/**
 * The séance MCP server: let an agent consult a dead system over stdio.
 *
 *   npm run mcp
 *
 * Nothing here calls an LLM or the network. Every answer comes from a capsule
 * on disk, so the same question always gets the same answer.
 *
 * Tools: list_capsules, describe_capsule, ask_the_dead, compare,
 * explain_divergence, record_quirk.
 *
 * record_quirk is the only tool that writes, and all it can write is a quirk
 * ruled `undecided`: no tool rules on a quirk, only a person does.
 */
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { DEFAULT_NUM_RUNS, DEFAULT_SEED } from "../diff/compare.js";
import { CapsuleRegistry } from "./registry.js";
import { askTheDead } from "./ask.js";
import { compareReplacement } from "./compare.js";
import { explainDivergence } from "./explain.js";
import { recordQuirk } from "./record.js";

/** Capsules live next to the repo, not next to whatever cwd the client used. */
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const capsulesRoot = process.env.SEANCE_CAPSULES ?? resolve(repoRoot, "capsules");

export function createServer(registry = new CapsuleRegistry(capsulesRoot)): McpServer {
  const server = new McpServer(
    { name: "seance", version: "0.1.0" },
    { instructions: "Consult a dead system through its capsule. Start with list_capsules, then describe_capsule before writing replacement code." },
  );

  server.registerTool(
    "list_capsules",
    {
      title: "List capsules",
      description: "List every sealed capsule: its id, title, when the original system died, and how many quirks are on record.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => json(registry.list()),
  );

  server.registerTool(
    "describe_capsule",
    {
      title: "Describe a capsule",
      description:
        "The specification of a dead system: its inputs, its outputs, and the full quirks ledger with each ruling (reproduce, fix or undecided). Read this before writing replacement code.",
      inputSchema: { id: z.string().describe("Capsule id, as returned by list_capsules.") },
      annotations: { readOnlyHint: true },
    },
    async ({ id }) => {
      try {
        return json(registry.describe(id));
      } catch (err) {
        return failure(err);
      }
    },
  );

  server.registerTool(
    "ask_the_dead",
    {
      title: "Ask the dead",
      description:
        "Ask a capsule what the original system would have answered for these inputs. Inputs you leave out keep the value the workbook was saved with; null means a blank cell; dates are ISO strings. Outputs come back with dates as ISO strings and spreadsheet errors as their codes. Use this instead of guessing how the old system handled blanks, boundaries, negatives, rounding or dates.",
      inputSchema: {
        id: z.string().describe("Capsule id, as returned by list_capsules."),
        inputs: z
          .record(z.string(), z.union([z.number(), z.string(), z.boolean(), z.null()]))
          .optional()
          .describe("Input values by name, as listed by describe_capsule."),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ id, inputs }) => {
      try {
        return json(askTheDead(registry, id, inputs ?? {}));
      } catch (err) {
        return failure(err);
      }
    },
  );

  server.registerTool(
    "compare",
    {
      title: "Compare a replacement with the dead system",
      description:
        "Run differential testing: generate inputs from the capsule's own declarations, ask both the dead system and your replacement module, and report the smallest input where they disagree. The module must export run(inputs) returning the capsule's outputs by name; the path is relative to the repo root. Quirks ruled `fix` excuse the inputs their example names; undecided quirks excuse nothing. Call this after every change to the replacement and treat a divergence as a failing test. Nothing is written: a new divergence comes back as the quirk it would become, for record_quirk to append.",
      inputSchema: {
        id: z.string().describe("Capsule id, as returned by list_capsules."),
        modulePath: z
          .string()
          .describe("Path to a module exporting run(inputs), e.g. src/replacements/pumpkin-pricing/index.ts, relative to the repo root."),
        numRuns: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe(`How many inputs to generate. Default ${DEFAULT_NUM_RUNS}.`),
        seed: z
          .number()
          .int()
          .optional()
          .describe(`Seed for the generators. Default ${DEFAULT_SEED}, so a counterexample is reproducible.`),
      },
      // It imports and runs the module it is given, so it is not auto-approved:
      // the user sees the call, and the path in it, first.
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ id, modulePath, numRuns, seed }) => {
      try {
        return json(await compareReplacement(registry, id, modulePath, { numRuns, seed, root: repoRoot }));
      } catch (err) {
        return failure(err);
      }
    },
  );

  server.registerTool(
    "explain_divergence",
    {
      title: "Explain a divergence",
      description:
        "Why did the dead system answer that? For these inputs, returns each output's formula and the value of every cell that formula read, one level deep. Pass `expected` with what your own implementation produced and only the outputs that disagree are explained; leave it out and every output is explained. Use this when ask_the_dead gave an answer you did not expect.",
      inputSchema: {
        id: z.string().describe("Capsule id, as returned by list_capsules."),
        inputs: z
          .record(z.string(), z.union([z.number(), z.string(), z.boolean(), z.null()]))
          .optional()
          .describe("Input values by name, as listed by describe_capsule. Omitted inputs keep the workbook's saved values."),
        expected: z
          .record(z.string(), z.union([z.number(), z.string(), z.boolean(), z.null()]))
          .optional()
          .describe("Output values your implementation produced, by name. Only outputs that disagree with the capsule get explained."),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ id, inputs, expected }) => {
      try {
        return json(explainDivergence(registry, id, inputs ?? {}, expected));
      } catch (err) {
        return failure(err);
      }
    },
  );

  server.registerTool(
    "record_quirk",
    {
      title: "Record a quirk",
      description:
        "Put a surprising behaviour of the dead system on the capsule's quirks ledger, for a person to rule on. Use this instead of quietly copying or quietly fixing behaviour that looks like a bug. The quirk is appended with ruling `undecided` and nothing already on the ledger is changed. You cannot set a ruling: whether the replacement reproduces the behaviour or fixes it is a human decision.",
      inputSchema: {
        id: z.string().describe("Capsule id, as returned by list_capsules."),
        summary: z.string().describe("One sentence on what the dead system does that surprises you, e.g. \"ROUND(-10.5,0) = -11, away from zero\"."),
        example: z
          .record(z.string(), z.union([z.number(), z.string(), z.boolean(), z.null()]))
          .optional()
          .describe("A minimal input that shows the quirk, by input name, as listed by describe_capsule."),
      },
      // It writes to capsule.json, so it is not auto-approved: the user sees it first.
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async ({ id, summary, example }) => {
      try {
        return json(recordQuirk(registry, id, summary, example));
      } catch (err) {
        return failure(err);
      }
    },
  );

  return server;
}

function json(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] };
}

/** Errors go back as tool results, not protocol faults: the agent can read and act on them. */
function failure(err: unknown) {
  return {
    isError: true,
    content: [{ type: "text" as const, text: err instanceof Error ? err.message : String(err) }],
  };
}

async function main() {
  await createServer().connect(new StdioServerTransport());
  // stdout is the protocol channel; anything we want to say goes to stderr.
  process.stderr.write(`seance MCP server listening on stdio (capsules: ${capsulesRoot})\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main().catch((err) => {
    process.stderr.write(`seance MCP server failed to start: ${err instanceof Error ? err.stack : String(err)}\n`);
    process.exit(1);
  });
}
