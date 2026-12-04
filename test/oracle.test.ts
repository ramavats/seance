import { test } from "node:test";
import assert from "node:assert/strict";
import { openCapsule } from "../src/core/load.js";
import { isoToSerial, serialToIso } from "../src/core/oracle.js";

const dead = openCapsule("capsules/pumpkin-pricing");
const base = { quantity: 120, unitPrice: 4.25, tier: "silver", orderDate: "2019-10-31", returnedUnits: 0 };

test("ROUND rounds halves away from zero, as Excel does", () => {
  // 3 returned at 7.00 x 0.5 = -10.5 -> Excel -11 (JavaScript Math.round gives -10)
  assert.equal(dead.ask({ ...base, quantity: 1, unitPrice: 7, returnedUnits: 3 }).damageCredit, -11);
});

test("a blank tier gets no discount", () => {
  assert.equal(dead.ask({ ...base, tier: null }).tierDiscountRate, 0);
});

test("the volume discount starts at exactly 1000", () => {
  assert.equal(dead.ask({ ...base, quantity: 999 }).volumeDiscountRate, 0);
  assert.equal(dead.ask({ ...base, quantity: 1000 }).volumeDiscountRate, 0.03);
});

test("EOMONTH matches Excel's date serials, including leap years", () => {
  assert.equal(serialToIso(dead.ask({ ...base, orderDate: "2024-01-31" }).paymentDue as number), "2024-02-29");
  assert.equal(serialToIso(dead.ask({ ...base, orderDate: "2019-10-31" }).paymentDue as number), "2019-11-30");
});

test("date serials match Excel's 1900 system", () => {
  assert.equal(isoToSerial("2019-11-30"), 43799);
  assert.equal(serialToIso(43799), "2019-11-30");
});
