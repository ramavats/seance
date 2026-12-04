import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CapsuleManifest } from "./capsule.js";
import { Oracle } from "./oracle.js";

/** Node-only: open a capsule folder and wake its oracle. (The browser uses Oracle.fromBytes.) */
export function openCapsule(dir: string): Oracle {
  const manifest = JSON.parse(readFileSync(join(dir, "capsule.json"), "utf8")) as CapsuleManifest;
  const bytes = readFileSync(join(dir, manifest.workbook));
  return Oracle.fromBytes(manifest, new Uint8Array(bytes));
}
