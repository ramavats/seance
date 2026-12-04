/**
 * Ask a capsule a question from the command line.
 *
 *   npm run ask -- capsules/pumpkin-pricing quantity=1 unitPrice=5 tier= orderDate=2024-01-31 returnedUnits=1
 *
 * Inputs you leave out keep the value saved in the workbook. "tier=" means blank.
 */
import { openCapsule } from "../src/core/load.js";
import { serialToIso } from "../src/core/oracle.js";
import type { CellInput } from "../src/core/capsule.js";

const [dir, ...pairs] = process.argv.slice(2);
if (!dir) {
  console.error("Usage: npm run ask -- <capsule-dir> name=value ...");
  process.exit(1);
}
const oracle = openCapsule(dir);
const inputs: Record<string, CellInput> = { ...oracle.savedInputs() };
for (const pair of pairs) {
  const [name, ...rest] = pair.split("=");
  const raw = rest.join("=");
  const spec = oracle.manifest.inputs.find((i) => i.name === name);
  if (!spec) throw new Error(`Unknown input "${name}". Known: ${oracle.manifest.inputs.map((i) => i.name).join(", ")}`);
  inputs[name] = raw === "" ? null : spec.type === "number" || spec.type === "integer" ? Number(raw) : raw;
}
const answer = oracle.ask(inputs);
for (const o of oracle.manifest.outputs) {
  const v = answer[o.name];
  console.log(`${o.name.padEnd(20)} ${o.type === "date" && typeof v === "number" ? serialToIso(v) : JSON.stringify(v)}`);
}
