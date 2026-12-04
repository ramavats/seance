import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CapsuleRegistry, UnknownCapsuleError } from "../src/mcp/registry.js";

const registry = new CapsuleRegistry("capsules");

test("list_capsules reports id, title, diedOn and quirk count", () => {
  const listed = registry.list();
  const pumpkin = listed.find((c) => c.id === "pumpkin-pricing");
  assert.ok(pumpkin, `pumpkin-pricing missing from ${JSON.stringify(listed)}`);
  assert.equal(pumpkin.title, "Pumpkin Patch Wholesale: order pricing");
  assert.equal(pumpkin.diedOn, "2024-11-01");
  assert.equal(typeof pumpkin.quirks, "number");
});

test("describe_capsule returns the inputs, outputs and quirks ledger", () => {
  const d = registry.describe("pumpkin-pricing");
  assert.deepEqual(
    d.inputs.map((i) => i.name),
    ["quantity", "unitPrice", "tier", "orderDate", "returnedUnits"],
  );
  assert.ok(d.outputs.some((o) => o.name === "paymentDue" && o.type === "date"));
  assert.ok(Array.isArray(d.quirks));
  // Every quirk still awaiting a human ruling is named, never silently passed.
  assert.deepEqual(d.undecidedQuirks, d.quirks.filter((q) => q.ruling === "undecided").map((q) => q.id));
});

test("an unknown capsule id errors and lists the valid ids", () => {
  assert.throws(
    () => registry.describe("ghost-of-christmas-past"),
    (err: unknown) => {
      assert.ok(err instanceof UnknownCapsuleError);
      assert.match(err.message, /pumpkin-pricing/);
      return true;
    },
  );
});

test("the oracle is cached per capsule and still answers", () => {
  const first = registry.oracle("pumpkin-pricing");
  assert.equal(registry.oracle("pumpkin-pricing"), first, "expected the cached oracle");
  assert.equal(first.manifest.id, "pumpkin-pricing");
});

test("editing capsule.json invalidates the cache", () => {
  const dir = mkdtempSync(join(tmpdir(), "seance-"));
  const capsule = join(dir, "pumpkin-pricing");
  mkdirSync(capsule);
  copyFileSync("capsules/pumpkin-pricing/workbook.xlsx", join(capsule, "workbook.xlsx"));
  const manifestPath = join(capsule, "capsule.json");
  copyFileSync("capsules/pumpkin-pricing/capsule.json", manifestPath);

  const temp = new CapsuleRegistry(dir);
  const before = temp.oracle("pumpkin-pricing");
  assert.equal(temp.list()[0].quirks, 0);

  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  manifest.quirks = [{ id: "round-half-away-from-zero", summary: "ROUND(-10.5,0) = -11", ruling: "undecided" }];
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

  assert.equal(temp.list()[0].quirks, 1);
  assert.deepEqual(temp.describe("pumpkin-pricing").undecidedQuirks, ["round-half-away-from-zero"]);
  assert.notEqual(temp.oracle("pumpkin-pricing"), before, "expected a rebuilt oracle after the edit");
});

test("a missing capsules folder lists nothing instead of throwing", () => {
  const empty = new CapsuleRegistry(join(tmpdir(), "seance-does-not-exist"));
  assert.deepEqual(empty.list(), []);
  assert.throws(() => empty.describe("pumpkin-pricing"), /no capsules found/);
});
