/**
 * Summoning a capsule in the browser.
 *
 * There is no backend. The capsule ships as static assets (copied into
 * `public/` by `scripts/copy-capsules.ts`) and the browser fetches them like
 * any other file: the manifest as JSON, the workbook as bytes. From there it is
 * the same `Oracle` the CLI and the MCP server use, running the same engine on
 * the same formulas, which is what lets the playground be deterministic and
 * free of any LLM.
 */
import type { CapsuleManifest } from "../../src/core/capsule.js";
import { Oracle } from "../../src/core/oracle.js";

/**
 * Where a capsule's files live, relative to the page.
 *
 * Resolved against the document rather than written as "/capsules/..." so the
 * site also works when it is served from a repository subpath. A Web Worker has
 * no document, and its own location is the bundled worker script rather than the
 * page, so the worker passes the page's base in explicitly.
 */
export function capsuleUrl(id: string, file: string, base: string = document.baseURI): string {
  return new URL(`capsules/${id}/${file}`, base).toString();
}

/** Fetch a capsule's manifest and workbook, and wake its oracle. */
export async function summon(id: string, base?: string): Promise<Oracle> {
  const manifest = (await fetchOrThrow(capsuleUrl(id, "capsule.json", base)).then((r) => r.json())) as CapsuleManifest;
  const bytes = await fetchOrThrow(capsuleUrl(id, manifest.workbook, base)).then((r) => r.arrayBuffer());
  return Oracle.fromBytes(manifest, bytes);
}

async function fetchOrThrow(url: string): Promise<Response> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not fetch ${url}: ${res.status} ${res.statusText}`);
  return res;
}
