import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CapsuleRegistry, UnknownCapsuleError } from "../src/mcp/registry.js";
import { recordQuirk, freshQuirkId, LedgerWriteError } from "../src/mcp/record.js";
import { UnknownInputError } from "../src/mcp/ask.js";

/**
 * Write tests work on a copy of the real capsule in a temp directory: appending
 * a quirk must never touch the capsules the demo depends on.
 */
function tempCapsule(quirks?: unknown[]): { root: string; manifestPath: string; registry: CapsuleRegistry } {
  const root = mkdtempSync(join(tmpdir(), "seance-record-"));
  const dir = join(root, "pumpkin-pricing");
  mkdirSync(dir);
  copyFileSync("capsules/pumpkin-pricing/workbook.xlsx", join(dir, "workbook.xlsx"));
  const manifestPath = join(dir, "capsule.json");
  copyFileSync("capsules/pumpkin-pricing/capsule.json", manifestPath);

  if (quirks) {
    const raw = readFileSync(manifestPath, "utf8");
    writeFileSync(manifestPath, raw.replace('"quirks": []', `"quirks": ${JSON.stringify(quirks, null, 2).split("\n").join("\n  ")}`));
  }
  return { root, manifestPath, registry: new CapsuleRegistry(root) };
}

const ruledQuirk = {
  id: "round-half-away-from-zero",
  summary: "ROUND(-10.5,0) = -11",
  ruling: "reproduce",
  ruledBy: "Dana (owner)",
  reason: "Customers were credited this way for five years.",
};

/** Requirement 1.6: the quirk lands with ruling undecided. */
test("record_quirk appends a quirk ruled undecided", () => {
  const { manifestPath, registry } = tempCapsule();

  const recorded = recordQuirk(registry, "pumpkin-pricing", "Order total goes negative when the damage credit exceeds the order", {
    quantity: 1,
    unitPrice: 7,
    returnedUnits: 3,
  });

  assert.equal(recorded.quirk.ruling, "undecided");
  assert.equal(recorded.quirk.id, "order-total-goes-negative-when-the-damage-credit");
  assert.deepEqual(recorded.quirk.example, { quantity: 1, unitPrice: 7, returnedUnits: 3 });
  assert.equal(recorded.quirks, 1);
  // "undecided" is a visible state, never silently passed.
  assert.deepEqual(recorded.undecidedQuirks, [recorded.quirk.id]);
  assert.match(recorded.note, /person decides/);

  const written = JSON.parse(readFileSync(manifestPath, "utf8"));
  assert.deepEqual(written.quirks, [recorded.quirk]);
  // The registry answers from the new file at once.
  assert.deepEqual(registry.describe("pumpkin-pricing").undecidedQuirks, [recorded.quirk.id]);
});

/** The hard constraint: append only. Nothing already on the ledger may change. */
test("an existing quirk and its ruling survive an append untouched", () => {
  const { manifestPath, registry } = tempCapsule([ruledQuirk]);
  const before = readFileSync(manifestPath, "utf8");

  const recorded = recordQuirk(registry, "pumpkin-pricing", "Gold tier discount ignores blank tier");

  const after = JSON.parse(readFileSync(manifestPath, "utf8"));
  assert.equal(after.quirks.length, 2);
  assert.deepEqual(after.quirks[0], ruledQuirk, "the ruled quirk must come back byte-identical");
  assert.equal(after.quirks[1].id, recorded.quirk.id);
  assert.equal(after.quirks[1].ruling, "undecided");
  assert.deepEqual(recorded.undecidedQuirks, [recorded.quirk.id]);

  // Everything outside the quirks array keeps the text it had.
  const trim = (raw: string) => raw.slice(0, raw.indexOf('"quirks"'));
  assert.equal(trim(readFileSync(manifestPath, "utf8")), trim(before));
});

test("no ruling can be supplied: extra fields in the example are not a ruling", () => {
  const { manifestPath, registry } = tempCapsule([ruledQuirk]);
  // There is no ruling parameter at all, so the worst a caller can do is name it as an input.
  assert.throws(
    () => recordQuirk(registry, "pumpkin-pricing", "Trying to rule", { ruling: "reproduce" }),
    (err: unknown) => {
      assert.ok(err instanceof UnknownInputError);
      assert.match(err.message, /quantity/);
      return true;
    },
  );
  const after = JSON.parse(readFileSync(manifestPath, "utf8"));
  assert.equal(after.quirks.length, 1, "a rejected call must write nothing");
});

/** Requirement 2.1. */
test("record_quirk on an unknown capsule id errors and lists the valid ids", () => {
  const { registry } = tempCapsule();
  assert.throws(
    () => recordQuirk(registry, "ghost-of-christmas-past", "Something strange"),
    (err: unknown) => {
      assert.ok(err instanceof UnknownCapsuleError);
      assert.match(err.message, /pumpkin-pricing/);
      return true;
    },
  );
});

test("an empty summary is refused rather than recorded", () => {
  const { manifestPath, registry } = tempCapsule();
  assert.throws(() => recordQuirk(registry, "pumpkin-pricing", "   "), LedgerWriteError);
  assert.deepEqual(JSON.parse(readFileSync(manifestPath, "utf8")).quirks, []);
});

test("a malformed manifest is an error, not a truncated capsule", () => {
  const { manifestPath, registry } = tempCapsule();
  const raw = readFileSync(manifestPath, "utf8");
  writeFileSync(manifestPath, `${raw.slice(0, raw.length - 3)}`);

  assert.throws(() => recordQuirk(registry, "pumpkin-pricing", "Something strange"), /not readable JSON/);
  assert.equal(readFileSync(manifestPath, "utf8"), raw.slice(0, raw.length - 3), "the file must be left exactly as found");
});

test("two quirks with the same summary get distinct stable ids", () => {
  const { registry } = tempCapsule();
  const first = recordQuirk(registry, "pumpkin-pricing", "Blank tier counts as zero discount");
  const second = recordQuirk(registry, "pumpkin-pricing", "Blank tier counts as zero discount");
  assert.equal(first.quirk.id, "blank-tier-counts-as-zero-discount");
  assert.equal(second.quirk.id, "blank-tier-counts-as-zero-discount-2");
  assert.equal(second.quirks, 2);
});

test("quirk ids are kebab-case and never empty", () => {
  assert.equal(freshQuirkId("ROUND(-10.5, 0) = -11", []), "round-10-5-0-11");
  assert.equal(freshQuirkId("!!!", []), "quirk");
  assert.ok(freshQuirkId("a".repeat(200), []).length <= 48);
});
