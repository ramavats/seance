/**
 * Check the capsule's engine against Excel's own last answers (cached values in the file).
 *   npm run fidelity -- capsules/pumpkin-pricing
 */
import { openCapsule } from "../src/core/load.js";

const dir = process.argv[2] ?? "capsules/pumpkin-pricing";
const report = openCapsule(dir).fidelity();
console.log(JSON.stringify(report, null, 2));
process.exit(report.mismatches.length ? 1 : 0);
