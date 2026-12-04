/**
 * Copy the capsules into the playground's static assets.
 *
 * The playground is a static site with no backend, so the dead system has to
 * ship with it: the browser fetches capsule.json and workbook.xlsx over HTTP
 * like any other asset. `capsules/` stays the single source of truth; this is
 * a copy, and `playground/public/` is gitignored.
 *
 * Runs automatically before `npm run dev` and `npm run build`.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const SOURCE = "capsules";
const TARGET = join("playground", "public", "capsules");

if (!existsSync(SOURCE)) {
  console.error(`No ${SOURCE}/ directory. Run this from the repository root.`);
  process.exit(1);
}

rmSync(TARGET, { recursive: true, force: true });
mkdirSync(TARGET, { recursive: true });
cpSync(SOURCE, TARGET, { recursive: true });

const copied = readdirSync(TARGET, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => e.name);
console.log(`copied ${copied.length} capsule(s) into ${TARGET}: ${copied.join(", ")}`);
