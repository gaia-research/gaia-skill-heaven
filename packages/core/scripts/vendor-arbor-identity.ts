#!/usr/bin/env node
// Vendor the Tree-published Arbor identity into the plugin, VERBATIM, and verify
// what is vendored.
//
// Founder ruling H1 (2026-12-03): the Gaia Skill Tree publishes the canonical
// identity (`gaia.arbor-identity/v1`, `docs/graph/arbor/identity.json`, served at
// `/graph/arbor/identity.json`). Skill Heaven consumes it and keeps no competing
// identity. This script therefore never derives a pin: it copies the Tree's bytes
// unchanged into `plugins/skill-heaven/data/arbor-identity.json` and writes the
// receipt beside them (`arbor-identity.provenance.json`): where the bytes came
// from, the Tree commit when known, the identity's own `sourceRevision`, and the
// sha256 of the exact bytes. The runtime refuses vendored bytes that disagree
// with their receipt. (This file replaced `build-arbor-identity.ts`, which
// reconstructed a Heaven-schema identity from Tree git bytes.)
//
// It refuses to vendor anything the runtime would not load: a missing,
// malformed or incompatible file is an error here, not a committed artifact.
//
// The vendored identity may lag the bundled retrieval index. That is not a
// defect: the runtime discloses it `stale` and refuses its pins for that corpus.
// To make bundled joins provable again, refresh the bundled index, Arbor
// publication and identity from ONE Tree build.
//
// Usage:
//   # From a Tree checkout, at a pinned commit (preferred: the receipt names it):
//   npx tsx packages/core/scripts/vendor-arbor-identity.ts --tree <checkout> --commit <sha>
//   # From the live Tree site (the receipt records no commit):
//   npx tsx packages/core/scripts/vendor-arbor-identity.ts --url https://gaiaskilltree.com/graph/arbor/identity.json
//   # Verify the committed copy against its receipt:
//   npx tsx packages/core/scripts/vendor-arbor-identity.ts --check

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  ARBOR_IDENTITY_TREE_PATH,
  parseArborIdentityBytes,
} from "../src/arbor/identity.js";

const TREE_REPOSITORY = "https://github.com/gaia-research/gaia-skill-tree";
const RECEIPT_SCHEMA = "skill-heaven.vendored-arbor-identity/v1";

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = join(here, "..", "..", "..", "plugins", "skill-heaven", "data");
const identityPath = join(dataDir, "arbor-identity.json");
const receiptPath = join(dataDir, "arbor-identity.provenance.json");
const indexPath = join(dataDir, "skill-index.json");

const args = process.argv.slice(2);
const option = (name: string): string | undefined => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};

function fail(message: string): never {
  process.stderr.write(`FAIL ${message}\n`);
  process.exit(1);
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function bundledRevision(): string | null {
  try {
    const index = JSON.parse(readFileSync(indexPath, "utf8")) as { sourceRevision?: string };
    return index.sourceRevision ?? null;
  } catch {
    return null;
  }
}

function relation(sourceRevision: string): string {
  const revision = bundledRevision();
  return sourceRevision === revision
    ? `at the bundled corpus revision ${revision}: bundled joins can be content-pinned`
    : `at ${sourceRevision}, bundled corpus at ${revision ?? "none"}: STALE for the bundled corpus (disclosed; its pins are refused there)`;
}

if (args.includes("--check")) {
  let bytes: Buffer;
  let receipt: Record<string, unknown>;
  try {
    bytes = readFileSync(identityPath);
  } catch {
    fail(`${identityPath} is missing.`);
  }
  try {
    receipt = JSON.parse(readFileSync(receiptPath, "utf8")) as Record<string, unknown>;
  } catch {
    fail(`${receiptPath} is missing or not JSON.`);
  }
  const parsed = parseArborIdentityBytes(bytes, "Vendored Arbor identity");
  if (!parsed.ok) fail(`the vendored identity is ${parsed.state}: ${parsed.problem}`);
  if (receipt.schema !== RECEIPT_SCHEMA) fail(`the receipt is not ${RECEIPT_SCHEMA}.`);
  if (receipt.sha256 !== sha256(bytes)) {
    fail(`the vendored bytes hash to ${sha256(bytes)}, the receipt records ${String(receipt.sha256)}.`);
  }
  if (receipt.sourceRevision !== parsed.context.sourceRevision) {
    fail(`the receipt names sourceRevision ${String(receipt.sourceRevision)}, the identity ${parsed.context.sourceRevision}.`);
  }
  if (receipt.path !== ARBOR_IDENTITY_TREE_PATH) fail(`the receipt names path ${String(receipt.path)}, not ${ARBOR_IDENTITY_TREE_PATH}.`);
  process.stdout.write(
    `vendored identity OK: ${parsed.context.counts.skills} pins from ${String(receipt.sourceUrl)}, ${relation(parsed.context.sourceRevision)}.\n`,
  );
  process.exit(0);
}

const tree = option("--tree");
const commit = option("--commit");
const url = option("--url");

let bytes: Buffer;
let sourceUrl: string;
let receiptCommit: string | null;
if (tree !== undefined) {
  if (commit === undefined || !/^[a-f0-9]{40}$/u.test(commit)) {
    fail("--tree needs --commit <40-hex sha>: the receipt must name the exact Tree commit the bytes were read at.");
  }
  try {
    bytes = execFileSync("git", ["-C", tree, "cat-file", "blob", `${commit}:${ARBOR_IDENTITY_TREE_PATH}`], {
      maxBuffer: 256 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch {
    fail(`${ARBOR_IDENTITY_TREE_PATH} does not exist at ${commit} in that checkout.`);
  }
  sourceUrl = `${TREE_REPOSITORY}/blob/${commit}/${ARBOR_IDENTITY_TREE_PATH}`;
  receiptCommit = commit;
} else if (url !== undefined) {
  const response = await fetch(url, { headers: { accept: "application/json" } });
  if (!response.ok) fail(`${url} returned HTTP ${response.status}.`);
  bytes = Buffer.from(await response.arrayBuffer());
  sourceUrl = url;
  receiptCommit = null;
} else {
  fail("give --tree <checkout> --commit <sha>, --url <identity URL>, or --check.");
}

const parsed = parseArborIdentityBytes(bytes, "Tree-published Arbor identity");
if (!parsed.ok) fail(`refusing to vendor: the identity is ${parsed.state}: ${parsed.problem}`);

const receipt = {
  schema: RECEIPT_SCHEMA,
  note:
    "Receipt for a VERBATIM copy of the Tree-published Arbor identity (founder ruling H1). " +
    "Skill Heaven does not author or derive this identity; the bytes beside this file are the Tree's, unchanged.",
  sourceUrl,
  upstream: TREE_REPOSITORY,
  commit: receiptCommit,
  path: ARBOR_IDENTITY_TREE_PATH,
  sourceRevision: parsed.context.sourceRevision,
  sha256: sha256(bytes),
  capturedAt: new Date().toISOString().slice(0, 10),
};

writeFileSync(identityPath, bytes);
writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`);
process.stdout.write(
  `vendored ${parsed.context.counts.skills} pins from ${sourceUrl} (sha256 ${receipt.sha256}), ${relation(parsed.context.sourceRevision)}.\n`,
);
