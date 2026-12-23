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
// 3. The bundled identity (arbor-identity.json) is a VERBATIM vendored copy of
//    the Tree-published gaia.arbor-identity/v1 file (founder ruling H1): it
//    conforms, its bytes match the receipt beside it
//    (arbor-identity.provenance.json), and it describes the same corpus. Its
//    revision is REPORTED against the bundled index, not required to match: a
//    vendored identity that lags the bundled corpus is disclosed `stale` on
//    every bundled summon and its pins are refused, which is the correct
//    refusal, not a defect.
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

import { ARBOR_IDENTITY_TREE_PATH, assertSkillIndex, subjectKey, type SkillIndex } from "skill-zero";

import { readArborIdentityFile } from "../src/data/arbor-identity-source.js";
import { readArborPublicationDir } from "../src/data/arbor-source.js";
import { isCanonicalTreeIndex, sameSource } from "../src/data/skill-index-source.js";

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
    errors.push(`arbor-identity.json is ${identity.state}: ${identity.problem ?? "absent"}`);
  } else {
    if (identity.provenance === null) {
      errors.push(
        "arbor-identity.json carries no vendoring receipt (arbor-identity.provenance.json); vendor it with packages/core/scripts/vendor-arbor-identity.ts.",
      );
    } else if (identity.provenance.path !== ARBOR_IDENTITY_TREE_PATH) {
      errors.push(
        `arbor-identity.json was vendored from ${identity.provenance.path}, not the Tree-published ${ARBOR_IDENTITY_TREE_PATH}.`,
      );
    }
    if (!sameSource(identity.context.corpus, index.source)) {
      errors.push(
        `arbor-identity.json describes corpus ${identity.context.corpus}, the bundled index ${index.source}.`,
      );
    }
    notes.push(
      identity.context.sourceRevision === revision
        ? `identity: ${identity.context.counts.skills} pins at the bundled corpus revision ${revision}.`
        : `identity: ${identity.context.counts.skills} pins at ${identity.context.sourceRevision}, bundled corpus at ${revision ?? "none"}: the vendored identity is STALE for the bundled corpus (disclosed on every bundled summon; its pins are refused there, not a failure).`,
    );
  }

  const publication = await readArborPublicationDir(paths.arborDir);
  if (publication.state !== "loaded") {
    errors.push(`the bundled Arbor publication does not load (state ${publication.state}).`);
  }
  for (const problem of publication.problems) {
    errors.push(`bundled Arbor publication: ${problem.where}: ${problem.detail}`);
  }
  if (identity.context !== null && publication.state === "loaded") {
    let equivalent = 0;
    let stale = 0;
    let missing = 0;
    for (const subject of publication.subjects) {
      const entry = Object.hasOwn(identity.context.skills, subject.id) ? identity.context.skills[subject.id] : undefined;
      if (entry === undefined) missing++;
      else if (entry.contentSha256 === subject.contentSha256) continue;
      else if (
        typeof entry.behavioralSha256 === "string" &&
        publication.runtimes.get(subjectKey(subject))?.applicability.behavioralSha256 === entry.behavioralSha256
      ) equivalent++;
      else stale++;
    }
    notes.push(
      `identity vs bundled Arbor publication (${publication.subjects.length} subjects): ${equivalent} behavior-equivalent, ${stale} stale pin(s), ${missing} missing from identity (reported, not required).`,
    );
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
