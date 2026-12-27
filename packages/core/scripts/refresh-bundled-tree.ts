#!/usr/bin/env node
// Replace the plugin's bundled Tree data with one Tree commit's published files.
//
//   npx tsx packages/core/scripts/refresh-bundled-tree.ts --tree <gaia-skill-tree checkout> [--commit <ref>]
//
// The bundle (skill index, identity, Arbor publication) is the last resort when the
// live Tree and the saved copy are both out of reach. Every file is copied unchanged
// from the same commit, so they always describe each other; only the receipt
// (arbor/provenance.json) is written here. Nothing is replaced until all of it reads.
//
// `.github/workflows/bundled-tree-refresh.yml` runs this weekly and opens a pull request.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { parseArborIdentity } from "../src/arbor/identity.js";
import { assertArborRuntimeIndex } from "../src/arbor/validate.js";
import { assertSkillIndex } from "../src/retrieval/schema.js";

const UPSTREAM = "https://github.com/gaia-research/gaia-skill-tree";
const PUBLISHED = "docs/graph/arbor";
const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "plugins", "skill-heaven", "data");

export function refreshBundledTree(tree: string, ref: string, dataDir: string, today: string): { commit: string; skills: number } {
  const git = (...args: string[]): Buffer =>
    execFileSync("git", ["-C", tree, ...args], { maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });
  const commit = git("rev-parse", "--verify", `${ref}^{commit}`).toString().trim();
  const read = (path: string): Buffer => {
    try {
      return git("cat-file", "blob", `${commit}:${PUBLISHED}/${path}`);
    } catch {
      throw new Error(`the Tree does not publish ${PUBLISHED}/${path} at ${commit}`);
    }
  };
  const json = (bytes: Buffer): unknown => JSON.parse(bytes.toString("utf8"));

  const index = read("skill-index.json");
  const indexValue = json(index);
  assertSkillIndex(indexValue);
  const identity = read("identity.json");
  const { commit: identityRevision } = parseArborIdentity(json(identity), "Tree identity");
  if (identityRevision !== indexValue.sourceRevision) {
    throw new Error(`the Tree's identity (${identityRevision}) and index (${indexValue.sourceRevision}) are from different builds`);
  }

  const arbor = new Map([["edges.json", read("edges.json")], ["runtime/index.json", read("runtime/index.json")]]);
  const runtime = json(arbor.get("runtime/index.json")!);
  assertArborRuntimeIndex(runtime);
  for (const { id, contentSha256 } of runtime.subjects) {
    if (!/^[A-Za-z0-9][\w.-]*\/[A-Za-z0-9][\w.-]*$/u.test(id)) throw new Error(`unsafe skill id ${JSON.stringify(id)}`);
    const path = `runtime/${id}/${contentSha256}.json`;
    arbor.set(path, read(path));
  }
  const files = Object.fromEntries(
    [...arbor].sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, bytes]) => [path, createHash("sha256").update(bytes).digest("hex")]),
  );

  writeFileSync(join(dataDir, "skill-index.json"), index);
  writeFileSync(join(dataDir, "arbor-identity.json"), identity);
  const arborDir = join(dataDir, "arbor");
  rmSync(arborDir, { recursive: true, force: true });
  for (const [path, bytes] of arbor) {
    mkdirSync(dirname(join(arborDir, path)), { recursive: true });
    writeFileSync(join(arborDir, path), bytes);
  }
  const receipt = { capturedAt: today, commit, files, path: PUBLISHED, upstream: UPSTREAM };
  writeFileSync(join(arborDir, "provenance.json"), `${JSON.stringify(receipt, null, 2)}\n`);
  return { commit, skills: indexValue.docs.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const option = (name: string): string | undefined => {
    const at = process.argv.indexOf(name);
    return at === -1 ? undefined : process.argv[at + 1];
  };
  const tree = option("--tree");
  if (tree === undefined) throw new Error("--tree <path to a gaia-skill-tree checkout> is required.");
  const { commit, skills } = refreshBundledTree(tree, option("--commit") ?? "HEAD", DATA_DIR, new Date().toISOString().slice(0, 10));
  console.log(`bundled ${skills} skills from gaia-skill-tree ${commit}`);
}
