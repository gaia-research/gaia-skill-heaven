// CI gate for the bundled last-resort retrieval index
// (plugins/skill-heaven/data/skill-index.json).
//
// The index used to be rebuilt and diffed in CI (`build-skill-index --check`).
// That builder went away with the move to the Tree-published
// gaia.skill-index/v2 file (c96a26d), and nothing replaced the step. The
// bundle is now a pinned copy, so this checks what the runtime relies on
// rather than rebuilding it:
//
// 1. The bundle passes the same contract the reader enforces (assertSkillIndex)
//    and is recognized as the canonical Tree corpus (isCanonicalTreeIndex).
// 2. Its revision is one the reader accepts as a pin (a git SHA or
//    sha256:<64 hex>). The current bundle carries a legacy git-SHA
//    sourceRevision and a stats.floor; both are accepted here because the
//    reader accepts them.
// 3. The bundled identity context (arbor-identity.json), which is the only
//    content-pin source on the bundled read path, is pinned at that same
//    revision and the same corpus source. Otherwise no bundled candidate
//    could ever be content-pinned.
// 4. The bundled Arbor publication loads with every file matching the digest
//    its provenance.json records. Its upstream commit is REPORTED against the
//    corpus revision, not required to match: the summon disclosure already
//    says when the two differ, and the reader treats that as disclosed, not
//    broken.
//
// Exit 0 when every check holds; 1 with each failure on stderr otherwise.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { assertSkillIndex, type SkillIndex } from "skill-zero";

import { readArborIdentityFile } from "../src/data/arbor-identity-source.js";
import { readArborPublicationDir } from "../src/data/arbor-source.js";
import { isCanonicalTreeIndex } from "../src/data/skill-index-source.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const DATA_DIR = path.join(REPO_ROOT, "plugins", "skill-heaven", "data");

export type BundledIndexCheckPaths = {
  indexPath: string;
  identityPath: string;
  arborDir: string;
};

export type BundledIndexCheck = {
  ok: boolean;
  errors: string[];
  notes: string[];
};

export const DEFAULT_BUNDLED_INDEX_PATHS: BundledIndexCheckPaths = {
  indexPath: path.join(DATA_DIR, "skill-index.json"),
  identityPath: path.join(DATA_DIR, "arbor-identity.json"),
  arborDir: path.join(DATA_DIR, "arbor"),
};

const PIN_REVISION = /^(?:[a-f0-9]{40}|sha256:[a-f0-9]{64})$/u;

export async function checkBundledSkillIndex(
  paths: BundledIndexCheckPaths = DEFAULT_BUNDLED_INDEX_PATHS,
): Promise<BundledIndexCheck> {
  const errors: string[] = [];
  const notes: string[] = [];

  let index: SkillIndex;
  try {
    const parsed = JSON.parse(await readFile(paths.indexPath, "utf8")) as unknown;
    assertSkillIndex(parsed);
    index = parsed;
  } catch (error) {
    errors.push(`skill-index.json does not pass the reader's contract: ${describe(error)}`);
    return { ok: false, errors, notes };
  }

  if (!isCanonicalTreeIndex(index)) {
    errors.push(
      `skill-index.json is not recognized as the canonical Tree corpus (source ${index.source}, sourceWorkflow ${index.sourceWorkflow ?? "none"}).`,
    );
  }
  if (index.docs.length === 0) errors.push("skill-index.json carries no skills.");

  const revision = index.sourceRevision;
  if (revision === undefined || !PIN_REVISION.test(revision)) {
    errors.push(
      `skill-index.json sourceRevision ${revision ?? "(absent)"} is not a pin the reader accepts (40-hex git SHA or sha256:<64 hex>).`,
    );
  }
  notes.push(
    `index: ${index.docs.length} skills, revision ${revision ?? "none"}, digest ${index.sourceDigest}, ` +
      `floor ${index.stats.floor === undefined ? "omitted (consumer default applies)" : String(index.stats.floor)}`,
  );

  const identity = await readArborIdentityFile(paths.identityPath);
  if (identity.context === null) {
    errors.push(`arbor-identity.json is unusable: ${identity.problem ?? "absent"}`);
  } else {
    if (identity.context.commit !== revision) {
      errors.push(
        `arbor-identity.json is pinned at ${identity.context.commit} but the bundled index is at ${revision ?? "none"}; no bundled candidate could be content-pinned.`,
      );
    }
    if (identity.context.corpusSource !== index.source) {
      errors.push(
        `arbor-identity.json names corpus ${identity.context.corpusSource}, the bundled index ${index.source}.`,
      );
    }
  }

  const publication = await readArborPublicationDir(paths.arborDir);
  if (publication.state !== "loaded") {
    errors.push(`the bundled Arbor publication does not load (state ${publication.state}).`);
  }
  for (const problem of publication.problems) {
    errors.push(`bundled Arbor publication: ${problem.where}: ${problem.detail}`);
  }
  const arborCommit = publication.provenance?.commit ?? null;
  if (arborCommit === null) {
    errors.push("the bundled Arbor publication has no provenance commit.");
  } else {
    notes.push(
      arborCommit === revision
        ? `Arbor publication pinned at the corpus revision ${arborCommit}.`
        : `Arbor publication pinned at ${arborCommit}, corpus at ${revision ?? "none"}: different upstream revisions (disclosed on every summon, not a failure).`,
    );
  }

  return { ok: errors.length === 0, errors, notes };
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function main(): Promise<void> {
  const result = await checkBundledSkillIndex();
  for (const note of result.notes) process.stdout.write(`${note}\n`);
  for (const error of result.errors) process.stderr.write(`FAIL ${error}\n`);
  process.stdout.write(result.ok ? "bundled skill index: OK\n" : "bundled skill index: FAILED\n");
  process.exitCode = result.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
