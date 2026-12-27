import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  DEFAULT_BUNDLED_INDEX_PATHS,
  checkBundledSkillIndex,
  type BundledIndexCheckPaths,
} from "../scripts/check-bundled-index.js";

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function copyOfBundle(): Promise<BundledIndexCheckPaths> {
  const dir = await mkdtemp(path.join(tmpdir(), "bundled-index-check-"));
  tempDirs.push(dir);
  const paths = {
    indexPath: path.join(dir, "skill-index.json"),
    identityPath: path.join(dir, "arbor-identity.json"),
    arborDir: path.join(dir, "arbor"),
  };
  await cp(DEFAULT_BUNDLED_INDEX_PATHS.indexPath, paths.indexPath);
  await cp(DEFAULT_BUNDLED_INDEX_PATHS.identityPath, paths.identityPath);
  await cp(DEFAULT_BUNDLED_INDEX_PATHS.arborDir, paths.arborDir, { recursive: true });
  return paths;
}

async function editJson(file: string, edit: (value: Record<string, unknown>) => void): Promise<void> {
  const value = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
  edit(value);
  await writeFile(file, JSON.stringify(value));
}

describe("the bundled skill-index CI gate (/code-review round 1 on #256, nit 7)", () => {
  it.skipIf(process.platform === "win32")("accepts the committed bundle as it is (legacy git-SHA revision and stats.floor included)", async () => {
    const result = await checkBundledSkillIndex();
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it.skipIf(process.platform === "win32")("fails when the identity context is pinned at another revision", async () => {
    const paths = await copyOfBundle();
    await editJson(paths.identityPath, (value) => {
      value["commit" in value ? "commit" : "sourceRevision"] = "0".repeat(40);
    });
    const result = await checkBundledSkillIndex(paths);
    expect(result.ok).toBe(false);
    expect(result.errors.join("\n")).toContain("no bundled candidate could be content-pinned");
  });

  it("fails on a revision the reader would not accept as a pin", async () => {
    const paths = await copyOfBundle();
    await editJson(paths.indexPath, (value) => {
      value.sourceRevision = "main";
    });
    const result = await checkBundledSkillIndex(paths);
    expect(result.ok).toBe(false);
    expect(result.errors.join("\n")).toContain("is not a pin the reader accepts");
  });

  it("fails when a bundled Arbor file no longer matches its provenance digest", async () => {
    const paths = await copyOfBundle();
    const edges = path.join(paths.arborDir, "edges.json");
    await writeFile(edges, `${await readFile(edges, "utf8")} `);
    const result = await checkBundledSkillIndex(paths);
    expect(result.ok).toBe(false);
  });

  it("fails on an index the reader's contract rejects", async () => {
    const paths = await copyOfBundle();
    await editJson(paths.indexPath, (value) => {
      delete value.docs;
    });
    const result = await checkBundledSkillIndex(paths);
    expect(result.ok).toBe(false);
    expect(result.errors[0]).toContain("does not pass the reader's contract");
  });
});
