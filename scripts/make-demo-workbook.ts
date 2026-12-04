/**
 * Builds the demo "dead system": the order-pricing spreadsheet of a fictional
 * pumpkin wholesaler, used from 2019 until it was deleted in 2024.
 *
 * The formulas are ordinary on purpose. Each one hides behaviour a careful
 * developer would still get wrong when rewriting it in code:
 *   - ROUND rounds halves away from zero (-2.5 -> -3); JavaScript's Math.round gives -2.
 *   - A blank tier cell compares equal to "" and gets no discount.
 *   - The volume discount starts at exactly 1000 units (>=, not >).
 *   - EOMONTH works on date serial numbers, not JavaScript Dates.
 *   - Comparisons use 15 significant digits, so float noise doesn't flip a threshold.
 *
 * Run: npm run make:demo
 * Then, if you have Excel: open capsules/pumpkin-pricing/workbook.xlsx and save
 * it once, so the file carries Excel's own answers for the fidelity check.
 */
import * as XLSX from "xlsx";
import { writeFileSync, mkdirSync } from "node:fs";
import { isoToSerial } from "../src/core/oracle.js";

const rows: (string | number | null)[][] = [
  ["Pumpkin Patch Wholesale: order pricing (do not edit formulas!)", null],
  ["Quantity", 120],
  ["Unit price", 4.25],
  ["Customer tier (gold / silver / blank)", "silver"],
  ["Order date", isoToSerial("2019-10-31")],
  ["Units returned damaged", 3],
  [null, null],
  ["Outputs", null],
  ["Subtotal", null],
  ["Tier discount rate", null],
  ["Volume discount rate", null],
  ["Discount amount", null],
  ["Damage credit", null],
  ["Order total", null],
  ["Payment due", null],
  ["Free shipping?", null],
];

const formulas: Record<string, string> = {
  B9: "ROUND(B2*B3,2)",
  B10: 'IF(B4="gold",0.1,IF(B4="silver",0.05,0))',
  B11: "IF(B2>=1000,0.03,0)",
  B12: "ROUND(B9*(B10+B11),2)",
  B13: "ROUND(-B6*B3*0.5,0)",
  B14: "ROUND(B9-B12+B13,2)",
  B15: "EOMONTH(B5,1)",
  B16: "B14>=500",
};

const ws = XLSX.utils.aoa_to_sheet(rows);
for (const [addr, f] of Object.entries(formulas)) {
  // No cached value (v): a script can't know Excel's answers. Saving in Excel adds them.
  ws[addr] = { t: "n", f } as XLSX.CellObject;
}
ws["B5"].z = "yyyy-mm-dd";
ws["B15"] = { ...ws["B15"], z: "yyyy-mm-dd" };
ws["!cols"] = [{ wch: 40 }, { wch: 14 }];

const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, ws, "Pricing");

mkdirSync("capsules/pumpkin-pricing", { recursive: true });
writeFileSync("capsules/pumpkin-pricing/workbook.xlsx", XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
console.log("Wrote capsules/pumpkin-pricing/workbook.xlsx");
