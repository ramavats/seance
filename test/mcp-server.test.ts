import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

/** Requirement 2.3: the server runs over stdio, started the way mcp.json starts it. */
async function connect(capsules?: string) {
  const client = new Client({ name: "seance-test", version: "0.0.0" });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ["--import", "tsx", "src/mcp/server.ts"],
      cwd: process.cwd(),
      // A write test must not touch the real capsules, so point the server elsewhere.
      env: { ...(process.env as Record<string, string>), ...(capsules ? { SEANCE_CAPSULES: capsules } : {}) },
    }),
  );
  return client;
}

function payload(result: unknown) {
  const content = (result as { content: { type: string; text: string }[] }).content;
  return JSON.parse(content[0].text);
}

test("the server answers list_capsules and describe_capsule over stdio", async () => {
  const client = await connect();
  try {
    const names = (await client.listTools()).tools.map((t) => t.name).sort();
    assert.deepEqual(names, ["ask_the_dead", "compare", "describe_capsule", "explain_divergence", "list_capsules", "record_quirk"]);

    // The read tools are declared read-only; the ones that write or run code are not.
    const byName = new Map((await client.listTools()).tools.map((t) => [t.name, t]));
    assert.equal(byName.get("ask_the_dead")?.annotations?.readOnlyHint, true);
    assert.equal(byName.get("record_quirk")?.annotations?.readOnlyHint, false);
    assert.equal(byName.get("compare")?.annotations?.readOnlyHint, false);

    const listed = payload(await client.callTool({ name: "list_capsules", arguments: {} }));
    assert.ok(listed.some((c: { id: string }) => c.id === "pumpkin-pricing"));

    const described = payload(await client.callTool({ name: "describe_capsule", arguments: { id: "pumpkin-pricing" } }));
    assert.equal(described.sheet, "Pricing");
    assert.ok(described.inputs.length > 0 && described.outputs.length > 0);
  } finally {
    await client.close();
  }
});

/** Requirement 1.3 over the wire. */
test("ask_the_dead answers over stdio, with the date output as an ISO string", async () => {
  const client = await connect();
  try {
    const answer = payload(
      await client.callTool({
        name: "ask_the_dead",
        arguments: { id: "pumpkin-pricing", inputs: { quantity: 120, unitPrice: 4.25, tier: "silver", orderDate: "2019-10-31", returnedUnits: 3 } },
      }),
    );
    assert.equal(answer.outputs.subtotal, 510);
    assert.equal(answer.outputs.paymentDue, "2019-11-30");
  } finally {
    await client.close();
  }
});

/** Requirement 2.1: a bad input name is a readable tool result, not a protocol fault. */
test("ask_the_dead on an unknown input name returns an error listing the valid inputs", async () => {
  const client = await connect();
  try {
    const result = await client.callTool({ name: "ask_the_dead", arguments: { id: "pumpkin-pricing", inputs: { pumpkins: 3 } } });
    assert.equal(result.isError, true);
    const text = (result.content as { text: string }[])[0].text;
    assert.match(text, /pumpkins/);
    assert.match(text, /quantity/);
  } finally {
    await client.close();
  }
});

test("describe_capsule on an unknown id returns an error naming the real capsules", async () => {
  const client = await connect();
  try {
    const result = await client.callTool({ name: "describe_capsule", arguments: { id: "nope" } });
    assert.equal(result.isError, true);
    const text = (result.content as { text: string }[])[0].text;
    assert.match(text, /pumpkin-pricing/);
  } finally {
    await client.close();
  }
});

/** Requirement 1.5 over the wire: the formula, and the values it read. */
test("explain_divergence explains only the output that disagrees, over stdio", async () => {
  const client = await connect();
  try {
    const explanation = payload(
      await client.callTool({
        name: "explain_divergence",
        arguments: {
          id: "pumpkin-pricing",
          inputs: { quantity: 1, unitPrice: 7, tier: "silver", orderDate: "2019-10-31", returnedUnits: 3 },
          // What a JavaScript rewrite produces: Math.round(-10.5) is -10, Excel's ROUND gives -11.
          expected: { damageCredit: -10 },
        },
      }),
    );
    assert.equal(explanation.explained.length, 1);
    const [only] = explanation.explained;
    assert.equal(only.output, "damageCredit");
    assert.equal(only.value, -11);
    assert.equal(only.expected, -10);
    assert.equal(only.differs, true);
    assert.match(only.formula, /ROUND/);
  } finally {
    await client.close();
  }
});

/** Requirement 1.4 over the wire: differential testing, reported where an agent can read it. */
test("compare reports the naive rewrite's divergence over stdio, writing nothing", async () => {
  const dir = mkdtempSync(join(tmpdir(), "seance-impl-"));
  const modulePath = join(dir, "impl.ts");
  const naive = pathToFileURL(resolve("examples/naive-impl.ts")).href;
  writeFileSync(modulePath, `import { priceOrder } from ${JSON.stringify(naive)};\nexport const run = (inputs) => priceOrder(inputs);\n`, "utf8");

  const client = await connect();
  try {
    const report = payload(
      await client.callTool({ name: "compare", arguments: { id: "pumpkin-pricing", modulePath, numRuns: 200 } }),
    );
    assert.equal(report.result.ok, false);
    assert.equal(report.result.seed, 42);
    assert.ok(report.result.diffs.length > 0);
    // Offered as an open question, never appended.
    assert.equal(report.offer.quirk.ruling, "undecided");
    assert.deepEqual(JSON.parse(readFileSync("capsules/pumpkin-pricing/capsule.json", "utf8")).quirks, []);
  } finally {
    await client.close();
  }
});

/** Requirement 1.6 over the wire, against a throwaway copy of the capsule. */
test("record_quirk appends an undecided quirk over stdio and cannot be told a ruling", async () => {
  const root = mkdtempSync(join(tmpdir(), "seance-stdio-"));
  const dir = join(root, "pumpkin-pricing");
  mkdirSync(dir);
  copyFileSync("capsules/pumpkin-pricing/workbook.xlsx", join(dir, "workbook.xlsx"));
  copyFileSync("capsules/pumpkin-pricing/capsule.json", join(dir, "capsule.json"));

  const client = await connect(root);
  try {
    const recorded = payload(
      await client.callTool({
        name: "record_quirk",
        arguments: {
          id: "pumpkin-pricing",
          summary: "Order total goes negative when the damage credit exceeds the order",
          example: { quantity: 1, unitPrice: 7, returnedUnits: 3 },
          // Not part of the schema: there is no way to rule on a quirk from a tool call.
          ruling: "reproduce",
        },
      }),
    );
    assert.equal(recorded.quirk.ruling, "undecided");
    assert.deepEqual(recorded.undecidedQuirks, [recorded.quirk.id]);

    const described = payload(await client.callTool({ name: "describe_capsule", arguments: { id: "pumpkin-pricing" } }));
    assert.deepEqual(described.undecidedQuirks, [recorded.quirk.id]);
    assert.equal(JSON.parse(readFileSync(join(dir, "capsule.json"), "utf8")).quirks[0].ruling, "undecided");
  } finally {
    await client.close();
  }
});

test("record_quirk on an unknown id errors and writes nothing", async () => {
  const client = await connect();
  try {
    const result = await client.callTool({ name: "record_quirk", arguments: { id: "nope", summary: "Something strange" } });
    assert.equal(result.isError, true);
    assert.match((result.content as { text: string }[])[0].text, /pumpkin-pricing/);
    assert.deepEqual(JSON.parse(readFileSync("capsules/pumpkin-pricing/capsule.json", "utf8")).quirks, []);
  } finally {
    await client.close();
  }
});
