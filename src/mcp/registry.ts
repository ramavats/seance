/**
 * The capsule registry: find the capsules on disk and keep their oracles awake.
 *
 * Node-only (it reads the filesystem). Waking an oracle means parsing an xlsx
 * and building a HyperFormula instance, so oracles are cached per capsule id.
 * The cache entry is dropped when capsule.json or the workbook changes on disk,
 * which is checked by mtime on every lookup: edit a capsule and the next
 * question is answered by the new one, with no restart.
 */
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { CapsuleManifest } from "../core/capsule.js";
import { Oracle } from "../core/oracle.js";

export const DEFAULT_CAPSULES_ROOT = "capsules";

export interface CapsuleSummary {
  id: string;
  title: string;
  /** When the original system was switched off. Absent if nobody recorded it. */
  diedOn: string | null;
  quirks: number;
}

export interface CapsuleDescription {
  id: string;
  title: string;
  description: string;
  diedOn: string | null;
  sheet: string;
  inputs: CapsuleManifest["inputs"];
  outputs: CapsuleManifest["outputs"];
  quirks: CapsuleManifest["quirks"];
  undecidedQuirks: string[];
}

/** Where a capsule lives on disk. Anything that writes to a capsule needs this. */
export interface CapsuleLocation {
  id: string;
  dir: string;
  manifestPath: string;
  manifest: CapsuleManifest;
}

/** Thrown when a caller names a capsule that is not on disk. Lists the ones that are. */
export class UnknownCapsuleError extends Error {
  constructor(id: string, known: string[]) {
    super(
      known.length
        ? `No capsule "${id}". Known capsules: ${known.join(", ")}.`
        : `No capsule "${id}", and no capsules found at all. Expected folders containing capsule.json.`,
    );
    this.name = "UnknownCapsuleError";
  }
}

/** Thrown when a capsule.json on disk is not readable JSON. Names the file. */
export class MalformedManifestError extends Error {
  constructor(path: string, cause: unknown) {
    super(`${path} is not readable JSON: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = "MalformedManifestError";
  }
}

interface CacheEntry {
  oracle: Oracle;
  dir: string;
  /** mtimes of capsule.json and the workbook when the oracle was built. */
  stamp: string;
}

export class CapsuleRegistry {
  private cache = new Map<string, CacheEntry>();

  constructor(private readonly root: string = DEFAULT_CAPSULES_ROOT) {}

  /** Capsule folders on disk, keyed by the id in their manifest. */
  private manifests(): { id: string; dir: string; manifest: CapsuleManifest }[] {
    if (!existsSync(this.root)) return [];
    const found: { id: string; dir: string; manifest: CapsuleManifest }[] = [];
    for (const entry of readdirSync(this.root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const dir = join(this.root, entry.name);
      if (!existsSync(join(dir, "capsule.json"))) continue;
      const manifest = readManifest(dir);
      found.push({ id: manifest.id || entry.name, dir, manifest });
    }
    return found.sort((a, b) => a.id.localeCompare(b.id));
  }

  ids(): string[] {
    return this.manifests().map((m) => m.id);
  }

  /** Requirement 1.1: every capsule, with just enough to choose one. */
  list(): CapsuleSummary[] {
    return this.manifests().map(({ id, manifest }) => ({
      id,
      title: manifest.title,
      diedOn: manifest.diedOn ?? null,
      quirks: manifest.quirks?.length ?? 0,
    }));
  }

  /** Requirement 1.2: the inputs, the outputs and the whole quirks ledger. */
  describe(id: string): CapsuleDescription {
    const found = this.manifests().find((m) => m.id === id);
    if (!found) throw new UnknownCapsuleError(id, this.ids());
    const m = found.manifest;
    const quirks = m.quirks ?? [];
    return {
      id: found.id,
      title: m.title,
      description: m.description,
      diedOn: m.diedOn ?? null,
      sheet: m.sheet,
      inputs: m.inputs,
      outputs: m.outputs,
      quirks,
      undecidedQuirks: quirks.filter((q) => q.ruling === "undecided").map((q) => q.id),
    };
  }

  /** Where a capsule's files are, for the one tool that writes to them. */
  locate(id: string): CapsuleLocation {
    const found = this.manifests().find((m) => m.id === id);
    if (!found) throw new UnknownCapsuleError(id, this.ids());
    return {
      id: found.id,
      dir: found.dir,
      manifestPath: join(found.dir, "capsule.json"),
      manifest: found.manifest,
    };
  }

  /**
   * Forget a capsule's cached oracle.
   *
   * The mtime stamp catches edits made by anyone, but something writing through
   * this process should not have to wait for a filesystem clock to agree: say so
   * directly and the next lookup rebuilds.
   */
  invalidate(id: string): void {
    this.cache.delete(id);
  }

  /** The dead system, running. Rebuilt only when the files behind it changed. */
  oracle(id: string): Oracle {
    const found = this.manifests().find((m) => m.id === id);
    if (!found) throw new UnknownCapsuleError(id, this.ids());
    const stamp = stampOf(found.dir, found.manifest);
    const cached = this.cache.get(id);
    if (cached && cached.dir === found.dir && cached.stamp === stamp) return cached.oracle;
    const bytes = readFileSync(join(found.dir, found.manifest.workbook));
    const oracle = Oracle.fromBytes(found.manifest, new Uint8Array(bytes));
    this.cache.set(id, { oracle, dir: found.dir, stamp });
    return oracle;
  }
}

function readManifest(dir: string): CapsuleManifest {
  const path = join(dir, "capsule.json");
  const raw = readFileSync(path, "utf8");
  try {
    return JSON.parse(raw) as CapsuleManifest;
  } catch (err) {
    throw new MalformedManifestError(path, err);
  }
}

function stampOf(dir: string, manifest: CapsuleManifest): string {
  return [join(dir, "capsule.json"), join(dir, manifest.workbook)]
    .map((f) => {
      try {
        const s = statSync(f);
        return `${s.mtimeMs}:${s.size}`;
      } catch {
        return "missing";
      }
    })
    .join("|");
}
