// Write-time sealing. When a launch writes its receipt, the launcher appends
// one line to an append-only ledger OUTSIDE every trial (the confined agent
// cannot write there): the receipt's canonical sha256 (`sealSha256`, computed
// over the receipt without its `seal` block), every artifact's sha256, and the
// sha256 of the previous ledger line (a hash chain). `verify-receipt` re-derives
// the seal from the receipt it is given and checks it against the ledger, so an
// edit made after the fact (to the receipt, or to an artifact together with its
// recorded hash) no longer verifies.
//
// HONEST LIMIT: the ledger is a file owned by the operator's account. On the
// default path the launcher sets the BSD user append-only flag (`chflags
// uappnd`), which stops accidental or tool-driven truncation and rewriting,
// but the same account can clear the flag and rewrite the whole chain. It is
// tamper-EVIDENT against edits that do not also rewrite the ledger, and
// against the confined agent (which cannot reach it); it is not proof against
// the operator. Anchoring the chain head somewhere the operator cannot rewrite
// (a signed commit, a remote log) is the founder-level next step.

import { spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { sha256Hex } from "./hash.js";

export const LEDGER_ENTRY_SCHEMA = "gaia.claude-zero-bench.ledger-entry/v1";

export function ledgerPathDefault(env: NodeJS.ProcessEnv = process.env): string {
  return env.CLAUDE_ZERO_BENCH_LEDGER || join(homedir(), ".local", "share", "claude-zero-bench", "ledger", "receipts.jsonl");
}

/** JSON with object keys sorted at every level (stable across re-serialisation). */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => canonicalJson(x === undefined ? null : x)).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

export function canonicalSha256(v: unknown): string {
  return sha256Hex(Buffer.from(canonicalJson(v)));
}

/** The seal covers the whole receipt except its own `seal` block. */
export function receiptSealSha256(receipt: Record<string, unknown>): string {
  const { seal: _seal, ...rest } = receipt;
  return canonicalSha256(rest);
}

export interface LedgerEntry {
  schema: string;
  receiptId: string;
  writtenAt: string;
  sealSha256: string;
  receiptPath: string | null;
  artifacts: Record<string, string | null>;
  launcherCommit: string | null;
  prevEntrySha256: string | null;
}

export interface Seal {
  sealSha256: string;
  ledgerPath: string;
  entrySha256: string;
  prevEntrySha256: string | null;
  limit: string;
}

function readLines(path: string): string[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf-8").split("\n").filter((l) => l.length);
}

function withLock<T>(path: string, fn: () => T): T {
  const lock = `${path}.lock`;
  const deadline = Date.now() + 15_000;
  for (;;) {
    try {
      closeSync(openSync(lock, "wx", 0o600));
      break;
    } catch {
      // a lock older than 60 s is a crashed writer
      try {
        if (Date.now() - statSync(lock).mtimeMs > 60_000) rmSync(lock, { force: true });
      } catch {
        /* gone */
      }
      if (Date.now() > deadline) throw new Error(`ledger lock ${lock} held for more than 15 s`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  try {
    return fn();
  } finally {
    rmSync(lock, { force: true });
  }
}

/** Append the receipt's entry and return the seal to embed in the receipt. */
export function appendLedger(a: { ledgerPath: string; receipt: Record<string, any>; receiptPath: string | null; isDefaultPath: boolean }): Seal {
  mkdirSync(dirname(a.ledgerPath), { recursive: true, mode: 0o700 });
  const sealSha256 = receiptSealSha256(a.receipt);
  const artifacts: Record<string, string | null> = {};
  for (const [name, ref] of Object.entries((a.receipt.artifacts ?? {}) as Record<string, { sha256: string | null } | null>)) artifacts[name] = ref?.sha256 ?? null;
  return withLock(a.ledgerPath, () => {
    const lines = readLines(a.ledgerPath);
    const prev = lines.length ? sha256Hex(Buffer.from(lines[lines.length - 1])) : null;
    const entry: LedgerEntry = {
      schema: LEDGER_ENTRY_SCHEMA,
      receiptId: String(a.receipt.receiptId),
      writtenAt: new Date().toISOString(),
      sealSha256,
      receiptPath: a.receiptPath,
      artifacts,
      launcherCommit: a.receipt.launcher?.gitCommit ?? null,
      prevEntrySha256: prev,
    };
    const line = canonicalJson(entry);
    const created = !existsSync(a.ledgerPath);
    const fd = openSync(a.ledgerPath, "a", 0o600);
    try {
      writeSync(fd, `${line}\n`);
    } finally {
      closeSync(fd);
    }
    if (created && a.isDefaultPath && process.platform === "darwin") spawnSync("/usr/bin/chflags", ["uappnd", a.ledgerPath]);
    return {
      sealSha256,
      ledgerPath: a.ledgerPath,
      entrySha256: sha256Hex(Buffer.from(line)),
      prevEntrySha256: prev,
      limit: "tamper-evident against after-the-fact edits and against the confined agent; the operator's own account can rewrite the ledger (README: Receipt sealing)",
    };
  });
}

export interface LedgerCheck {
  errors: string[];
  warnings: string[];
  entry: LedgerEntry | null;
}

/** Check a receipt against a ledger (the VERIFIER's ledger, not a path the
 * receipt names). */
export function checkAgainstLedger(receipt: Record<string, any>, ledgerPath: string): LedgerCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!existsSync(ledgerPath)) return { errors: [`ledger ${ledgerPath} not found; the seal cannot be checked (pass --ledger <path>)`], warnings, entry: null };
  const lines = readLines(ledgerPath);
  let prev: string | null = null;
  const matches: Array<{ entry: LedgerEntry; lineSha: string }> = [];
  lines.forEach((line, n) => {
    let e: LedgerEntry;
    try {
      e = JSON.parse(line);
    } catch {
      errors.push(`ledger line ${n + 1} is not JSON`);
      prev = sha256Hex(Buffer.from(line));
      return;
    }
    if (canonicalJson(e) !== line) errors.push(`ledger line ${n + 1} is not in canonical form (edited?)`);
    if (e.prevEntrySha256 !== prev) errors.push(`ledger hash chain broken at line ${n + 1}`);
    const lineSha = sha256Hex(Buffer.from(line));
    if (e.receiptId === receipt.receiptId) matches.push({ entry: e, lineSha });
    prev = lineSha;
  });
  if (!matches.length) {
    errors.push(`receipt ${receipt.receiptId} has no entry in ledger ${ledgerPath}`);
    return { errors, warnings, entry: null };
  }
  if (matches.length > 1) errors.push(`receipt ${receipt.receiptId} appears ${matches.length} times in the ledger (a later entry was appended for an existing receipt)`);
  const { entry, lineSha } = matches[0];
  const seal = receipt.seal ?? {};
  if (seal.entrySha256 !== lineSha) errors.push("receipt seal.entrySha256 does not match its ledger line");
  if (receiptSealSha256(receipt) !== entry.sealSha256) errors.push("receipt content does not match the sealed hash in the ledger (edited after writing)");
  if (seal.sealSha256 !== entry.sealSha256) errors.push("receipt seal.sealSha256 differs from the ledger");
  for (const [name, sha] of Object.entries(entry.artifacts)) {
    const ref = receipt.artifacts?.[name];
    if ((ref?.sha256 ?? null) !== sha) errors.push(`artifact ${name}: recorded sha256 differs from the sealed one`);
  }
  for (const name of Object.keys(receipt.artifacts ?? {})) if (!(name in entry.artifacts)) errors.push(`artifact ${name} is not in the sealed entry (added after writing)`);
  return { errors, warnings, entry };
}
