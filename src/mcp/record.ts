/**
 * record_quirk: write a surprise down in the capsule's ledger, undecided
 * (Requirement 1.6).
 *
 * This is the only tool in the séance server that writes anything, and it can
 * only ever do one thing: add a quirk to the end of the ledger with the ruling
 * `undecided`. There is deliberately no parameter for a ruling. An agent that
 * finds the dead system doing something strange can neither bless it nor
 * declare it a bug; it can only put it on the record for a person to rule on.
 * Existing quirks, and the rulings already made on them, are never touched.
 *
 * Writing is done carefully, because capsule.json *is* the specification of a
 * system that no longer exists:
 *   - a lock file means two appends cannot interleave,
 *   - the file is re-checked for outside edits between read and write,
 *   - the new text is parsed and compared against what we meant to write
 *     before it replaces anything,
 *   - and it lands by rename, so a crash leaves the old file intact.
 * Anything unexpected is an error instead of a half-written capsule.
 *
 * The quirk is spliced into the existing text rather than re-serialised from
 * scratch, so the rest of the manifest keeps the formatting and field order a
 * human gave it.
 *
 * Node-only (it touches the filesystem), which is why it lives here and not in
 * src/core. Nothing here calls an LLM or the network.
 */
import { existsSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import type { CapsuleManifest, CellInput, Quirk } from "../core/capsule.js";
import { UnknownInputError } from "./ask.js";
import type { CapsuleRegistry } from "./registry.js";

/** Thrown when the capsule changed underneath us, or a lock says someone else is writing. */
export class CapsuleBusyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CapsuleBusyError";
  }
}

/** Thrown when capsule.json cannot safely take an appended quirk. */
export class LedgerWriteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LedgerWriteError";
  }
}

export interface RecordedQuirk {
  /** The capsule the quirk was added to. */
  id: string;
  /** The quirk as written, ruling included (always `undecided`). */
  quirk: Quirk;
  /** How many quirks the ledger now holds. */
  quirks: number;
  /** Every quirk still awaiting a human ruling, this one among them. */
  undecidedQuirks: string[];
  /** The file that was written. */
  manifest: string;
  note: string;
}

/** A lock older than this was left behind by a crashed write, not held by a live one. */
const STALE_LOCK_MS = 30_000;

/**
 * Append a quirk to a capsule's ledger with the ruling `undecided`.
 *
 * Throws `UnknownCapsuleError` for an unknown capsule id and
 * `UnknownInputError` for an unknown name in `example`; both messages list the
 * valid names (Requirement 2.1).
 */
export function recordQuirk(
  registry: CapsuleRegistry,
  id: string,
  summary: string,
  example?: Record<string, CellInput>,
): RecordedQuirk {
  const trimmed = summary.trim();
  if (!trimmed) {
    throw new LedgerWriteError("A quirk needs a summary: one sentence on what the dead system does that surprises you.");
  }

  const location = registry.locate(id);
  const inputNames = location.manifest.inputs.map((i) => i.name);
  for (const name of Object.keys(example ?? {})) {
    if (!inputNames.includes(name)) throw new UnknownInputError(location.id, name, inputNames);
  }

  const lock = `${location.manifestPath}.seance-lock`;
  acquire(lock);
  try {
    const before = stampOf(location.manifestPath);
    const raw = readFileSync(location.manifestPath, "utf8");
    const manifest = parse(raw, location.manifestPath);
    const existing = existingQuirks(manifest, location.manifestPath);

    const quirk: Quirk = {
      id: freshQuirkId(trimmed, existing.map((q) => q.id)),
      summary: trimmed,
      ...(example && Object.keys(example).length ? { example } : {}),
      // The one ruling this tool is allowed to write. A person changes it, by hand.
      ruling: "undecided",
    };

    const next = splice(raw, quirk, { ...manifest, quirks: [...existing, quirk] }, location.manifestPath);

    if (stampOf(location.manifestPath) !== before) {
      throw new CapsuleBusyError(
        `${location.manifestPath} changed while the quirk was being appended; nothing was written. Read the ledger again and retry.`,
      );
    }
    write(location.manifestPath, next);
    // The mtime stamp would catch this anyway; saying so is immediate and certain.
    registry.invalidate(location.id);

    const quirks = [...existing, quirk];
    return {
      id: location.id,
      quirk,
      quirks: quirks.length,
      undecidedQuirks: quirks.filter((q) => q.ruling === "undecided").map((q) => q.id),
      manifest: location.manifestPath,
      note: `Recorded as undecided. No tool can rule on a quirk. A person decides whether the replacement reproduces "${quirk.id}" or fixes it, and until they do it stays on the ledger as an open question.`,
    };
  } finally {
    release(lock);
  }
}

/** A kebab-case id from the summary, as the capsules spell quirk ids, unique in this ledger. */
export function freshQuirkId(summary: string, taken: string[]): string {
  const words = summary.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").split("-").filter(Boolean);
  const kept: string[] = [];
  for (const word of words) {
    // Whole words only, up to a length that still reads as an id.
    if (kept.length && [...kept, word].join("-").length > 48) break;
    kept.push(word);
  }
  const slug = kept.join("-").slice(0, 48).replace(/-+$/, "") || "quirk";
  if (!taken.includes(slug)) return slug;
  for (let n = 2; ; n++) {
    const candidate = `${slug}-${n}`;
    if (!taken.includes(candidate)) return candidate;
  }
}

function parse(raw: string, path: string): CapsuleManifest {
  try {
    return JSON.parse(raw) as CapsuleManifest;
  } catch (err) {
    throw new LedgerWriteError(
      `${path} is not readable JSON, so a quirk cannot be appended safely: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

function existingQuirks(manifest: CapsuleManifest, path: string): Quirk[] {
  const quirks = manifest.quirks;
  if (quirks === undefined || quirks === null) return [];
  if (!Array.isArray(quirks)) {
    throw new LedgerWriteError(`"quirks" in ${path} is not an array, so a quirk cannot be appended safely.`);
  }
  return quirks;
}

/**
 * Put the new quirk in the text, leaving everything else byte for byte as it was,
 * then prove the result parses to exactly the manifest we intended.
 */
function splice(raw: string, quirk: Quirk, expected: CapsuleManifest, path: string): string {
  const next = spliceText(raw, quirk) ?? `${JSON.stringify(expected, null, 2)}\n`;
  const reparsed = parse(next, path);
  if (JSON.stringify(reparsed) !== JSON.stringify(expected)) {
    throw new LedgerWriteError(
      `Appending the quirk to ${path} would have changed the rest of the manifest, so nothing was written.`,
    );
  }
  return next;
}

/** The textual splice. Returns null when the quirks array cannot be found in the text. */
function spliceText(raw: string, quirk: Quirk): string | null {
  const span = locateQuirksArray(raw);
  if (!span) return null;

  const lineStart = raw.lastIndexOf("\n", span.keyAt) + 1;
  const keyIndent = /^[ \t]*/.exec(raw.slice(lineStart, span.keyAt))?.[0] ?? "  ";
  const itemIndent = `${keyIndent}  `;
  const entry = JSON.stringify(quirk, null, 2).split("\n").join(`\n${itemIndent}`);

  const inner = raw.slice(span.open + 1, span.close);
  const body = inner.trim() === ""
    ? `\n${itemIndent}${entry}\n${keyIndent}`
    : `${inner.replace(/\s+$/, "")},\n${itemIndent}${entry}\n${keyIndent}`;

  return raw.slice(0, span.open + 1) + body + raw.slice(span.close);
}

/**
 * Find the top-level `"quirks": [ ... ]` in the raw text: the position of the
 * key and of its brackets. Scans with string and nesting awareness, so a
 * "quirks" inside a description or a nested object is not mistaken for the key.
 */
function locateQuirksArray(raw: string): { keyAt: number; open: number; close: number } | null {
  let depth = 0;
  let inString = false;
  let escaped = false;
  let stringStart = -1;

  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') {
        inString = false;
        if (depth === 1 && raw.slice(stringStart, i + 1) === '"quirks"') {
          const open = afterColonBracket(raw, i + 1);
          if (open !== null) {
            const close = matchingBracket(raw, open);
            if (close !== null) return { keyAt: stringStart, open, close };
          }
        }
      }
      continue;
    }
    if (c === '"') {
      inString = true;
      stringStart = i;
    } else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") depth--;
  }
  return null;
}

/** Index of the `[` in `: [`, starting just past a key's closing quote. Null if that is not what follows. */
function afterColonBracket(raw: string, from: number): number | null {
  let i = skipSpace(raw, from);
  if (raw[i] !== ":") return null;
  i = skipSpace(raw, i + 1);
  return raw[i] === "[" ? i : null;
}

function skipSpace(raw: string, from: number): number {
  let i = from;
  while (i < raw.length && /\s/.test(raw[i])) i++;
  return i;
}

/** Index of the `]` closing the `[` at `open`, ignoring brackets inside strings. */
function matchingBracket(raw: string, open: number): number | null {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = open; i < raw.length; i++) {
    const c = raw[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === "[" || c === "{") depth++;
    else if (c === "]" || c === "}") {
      depth--;
      if (depth === 0) return c === "]" ? i : null;
    }
  }
  return null;
}

/** Write beside the file and rename over it, so a failure never truncates the capsule. */
function write(path: string, text: string): void {
  const temp = `${path}.seance-tmp`;
  writeFileSync(temp, text, "utf8");
  try {
    renameSync(temp, path);
  } catch (err) {
    try {
      unlinkSync(temp);
    } catch {
      // The capsule is intact either way; the leftover temp file is noise.
    }
    throw err;
  }
}

function acquire(lock: string): void {
  try {
    writeFileSync(lock, `${process.pid} ${new Date().toISOString()}\n`, { flag: "wx" });
    return;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
  }
  // Someone holds it. Either a live write, or a crashed one that never cleaned up.
  const age = Date.now() - (statSync(lock).mtimeMs || 0);
  if (age < STALE_LOCK_MS) {
    throw new CapsuleBusyError(`Another quirk is being appended to this capsule right now (${lock}). Nothing was written; retry.`);
  }
  unlinkSync(lock);
  writeFileSync(lock, `${process.pid} ${new Date().toISOString()}\n`, { flag: "wx" });
}

function release(lock: string): void {
  try {
    if (existsSync(lock)) unlinkSync(lock);
  } catch {
    // Nothing useful to do: a leftover lock is cleared as stale by the next append.
  }
}

function stampOf(path: string): string {
  try {
    const s = statSync(path);
    return `${s.mtimeMs}:${s.size}`;
  } catch {
    return "missing";
  }
}
