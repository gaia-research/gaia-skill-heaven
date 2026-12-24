import { execFile } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

import { buildSkillIndex, sha256 } from "skill-zero";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createConfiguredService } from "../src/configured-service.js";
import { resolveSkillSource } from "../src/data/configured-source.js";
import { loadLocalSource, parseLocalSourcePath } from "../src/data/local-source.js";
import { expandSource, resolveIndex } from "../src/data/skill-index-source.js";
import { GaiaService } from "../src/service.js";
import { openSession } from "../src/summon/session.js";
import { summon } from "../src/summon/summon.js";

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await Promise.all(
    tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

async function makeTempDir(prefix = "local-source-test-"): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

describe("local skill sources & summon session persistence", () => {
  it("resolves absolute, relative, and file:// paths without misclassifying ./ or ../ as GitHub owner/repo", () => {
    const cwd = "/workspace/project";
    expect(parseLocalSourcePath("./local-repo", cwd)).toBe(path.resolve(cwd, "./local-repo"));
    expect(parseLocalSourcePath("../local-repo", cwd)).toBe(path.resolve(cwd, "../local-repo"));
    expect(parseLocalSourcePath("/abs/local-repo", cwd)).toBe(path.resolve("/abs/local-repo"));
    expect(parseLocalSourcePath(pathToFileURL("/abs/local-repo").href, cwd)).toBe(
      path.resolve("/abs/local-repo"),
    );

    expect(expandSource("./local-repo")).toBe("./local-repo");
    expect(expandSource("../local-repo")).toBe("../local-repo");
    expect(expandSource("owner/repo")).toBe("https://github.com/owner/repo");

    const resolution = resolveSkillSource({
      env: { SKILL_SOURCE: "./local-repo" },
    });
    expect(resolution.kind).toBe("local");
    expect(resolution.localPath).toBe(path.resolve("./local-repo"));
  });

  it.skipIf(process.platform === "win32")("loads a local Tree checkout (preferring docs/graph/arbor/skill-index.json, falling back to docs/graph/named/index.json)", async () => {
    const siblingTreeIndex = path.resolve(
      import.meta.dirname,
      "../../../../tree-index",
    );
    const treeCheckout = await makeTempDir("local-tree-fixture-");
    let skillIndexJson: string;
    let namedJson: string;
    if (existsSync(siblingTreeIndex)) {
      // Copy pinned tree-index revision c16193e04 read-only via git show into disposable temp dir.
      skillIndexJson = (
        await execFileAsync(
          "git",
          [
            "-C",
            siblingTreeIndex,
            "show",
            "c16193e04:docs/graph/arbor/skill-index.json",
          ],
          { maxBuffer: 25 * 1024 * 1024 },
        )
      ).stdout;
      namedJson = (
        await execFileAsync(
          "git",
          [
            "-C",
            siblingTreeIndex,
            "show",
            "c16193e04:docs/graph/named/index.json",
          ],
          { maxBuffer: 25 * 1024 * 1024 },
        )
      ).stdout;
    } else {
      const projection = {
        generatedAt: "2026-11-22T00:00:00.000Z",
        buckets: {
          grounding: [
            {
              id: "acme/check",
              name: "check",
              contributor: "acme",
              genericSkillRef: "grounding",
              status: "named",
              description: "Verifies grounding.",
              tags: ["grounding"],
              links: { github: "https://github.com/acme/repo/blob/main/SKILL.md" },
            },
          ],
        },
      };
      const built = buildSkillIndex({
        projection,
        source: "https://gaiaskilltree.com",
        sourceDigest: sha256("fixture"),
        builderVersion: "skill-index-builder/0.2.0",
        generatedAt: "2026-11-22T00:00:00.000Z",
      });
      skillIndexJson = JSON.stringify(built);
      namedJson = JSON.stringify(projection);
    }

    await mkdir(path.join(treeCheckout, "docs", "graph", "arbor"), { recursive: true });
    await mkdir(path.join(treeCheckout, "docs", "graph", "named"), { recursive: true });
    await writeFile(
      path.join(treeCheckout, "docs", "graph", "arbor", "skill-index.json"),
      skillIndexJson,
    );
    await writeFile(
      path.join(treeCheckout, "docs", "graph", "named", "index.json"),
      namedJson,
    );

    const preferred = await resolveIndex({ source: treeCheckout });
    expect(preferred.sourceKind).toBe("local-tree");
    // #391: a person's own folder is named as itself and is not the canonical Tree.
    expect(preferred.canonicalTree).toBe(false);
    expect(preferred.source).toBe(await realpath(treeCheckout));
    expect(preferred.sourceNote).toContain("local Tree folder");
    expect(preferred.index.builder.version).toContain("skill-index-builder");

    // Remove arbor skill-index.json -> falls back cleanly to docs/graph/named/index.json in memory.
    await rm(path.join(treeCheckout, "docs", "graph", "arbor", "skill-index.json"));
    const fallback = await resolveIndex({
      source: pathToFileURL(treeCheckout).href,
    });
    expect(fallback.sourceKind).toBe("local-tree");
    expect(fallback.canonicalTree).toBe(false);
    expect(fallback.index.builder.version).toBe("local-tree-named");
    expect(fallback.index.docs.some((doc) => doc.invocation === undefined)).toBe(true);
  });

  it.skipIf(process.platform === "win32")("discovers SKILL.md at root or nested dirs, skips .git/node_modules, rejects symlinks, and persists across summon calls with egress blocked", async () => {
    const repoRoot = await makeTempDir("local-repo-");
    await mkdir(path.join(repoRoot, ".git", "hidden"), { recursive: true });
    await mkdir(path.join(repoRoot, "node_modules", "ignored-pkg"), { recursive: true });
    await mkdir(path.join(repoRoot, "skills", "alpha-audit"), { recursive: true });

    await writeFile(
      path.join(repoRoot, ".git", "hidden", "SKILL.md"),
      "---\nname: git-secret\ndescription: Must be skipped.\n---\n",
    );
    await writeFile(
      path.join(repoRoot, "node_modules", "ignored-pkg", "SKILL.md"),
      "---\nname: dep-skill\ndescription: Must be skipped.\n---\n",
    );
    await writeFile(
      path.join(repoRoot, "skills", "alpha-audit", "SKILL.md"),
      [
        "---",
        "name: alpha-audit",
        "description: Audits local configuration invariants offline.",
        "---",
        "",
        "# Alpha Audit",
        "Inspect local repository invariants.",
        "",
      ].join("\n"),
    );

    // Block all network egress completely.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("Network egress blocked in offline test");
      }),
    );

    const sessionDir = await makeTempDir("local-session-");
    const session = await openSession();
    try {
      const svc = createConfiguredService({ env: { SKILL_SOURCE: repoRoot } });

      const first = await summon(svc, session, {
        query: "alpha-audit",
        surface: "any",
      });
      expect(first.noMatch).toBeNull();
      expect(first.summoned).toHaveLength(1);
      expect(first.summoned[0]?.name).toBe("alpha-audit");
      expect(first.summoned[0]?.cacheState).toBe("cold");
      expect(first.summoned[0]?.cacheSource).toBe("local");
      const copied = await readFile(
        path.join(first.summoned[0]!.path, "SKILL.md"),
        "utf8",
      );
      expect(copied).toContain("# Alpha Audit");

      // Second summon in same session with egress blocked hits session persistence.
      const second = await summon(svc, session, {
        query: "alpha-audit",
        surface: "any",
      });
      expect(second.summoned).toHaveLength(1);
      expect(second.summoned[0]?.cacheState).toBe("warm");
      expect(second.summoned[0]?.cacheSource).toBe("session");

      // Also test root SKILL.md discovery + symlink rejection.
      const singleSkillDir = await makeTempDir("single-skill-");
      await writeFile(
        path.join(singleSkillDir, "SKILL.md"),
        "---\nname: root-skill\ndescription: Root SKILL.md.\n---\n",
      );
      const singleLoaded = await loadLocalSource(singleSkillDir);
      expect(singleLoaded.kind).toBe("local-repo");
      expect(singleLoaded.index.docs).toHaveLength(1);

      const outsideTarget = await makeTempDir("outside-");
      await writeFile(path.join(outsideTarget, "SKILL.md"), "---\nname: evil\n---\n");
      const symlinkRepo = await makeTempDir("symlink-repo-");
      await mkdir(path.join(symlinkRepo, "linked"), { recursive: true });
      await symlink(
        path.join(outsideTarget, "SKILL.md"),
        path.join(symlinkRepo, "linked", "SKILL.md"),
      );
      await expect(loadLocalSource(symlinkRepo)).rejects.toThrow(/symlink/i);

      // Local suite without links.github installs both components and suite root,
      // and refuses delivery if the local suite root changes after preflight.
      const suiteRepo = await makeTempDir("local-suite-repo-");
      const rootDir = path.join(suiteRepo, "suite-root");
      const compDir = path.join(suiteRepo, "comp-one");
      await mkdir(rootDir, { recursive: true });
      await mkdir(compDir, { recursive: true });
      await writeFile(
        path.join(rootDir, "SKILL.md"),
        "---\nname: suite-root\ndescription: Local suite root skill.\n---\n# Suite Root\n",
      );
      await writeFile(
        path.join(compDir, "SKILL.md"),
        "---\nname: comp-one\ndescription: Local suite component.\n---\n# Component One\n",
      );
      const loadedSuite = await loadLocalSource(suiteRepo);
      expect(loadedSuite.kind).toBe("local-repo");
      const rootDoc = loadedSuite.index.docs.find((d) => d.name === "suite-root")!;
      const compDoc = loadedSuite.index.docs.find((d) => d.name === "comp-one")!;
      rootDoc.suiteComponents = [compDoc.id];

      const customSuiteSvc = {
        async skillIndex() {
          return {
            index: loadedSuite.index,
            source: loadedSuite.source,
            origin: "fetched" as const,
            sourceKind: "local-repo" as const,
            canonicalTree: false,
            readPath: "explicit-source" as const,
            localRepoRoot: suiteRepo,
            localSkillPaths:
              loadedSuite.kind === "local-repo" ? loadedSuite.localSkillPaths : undefined,
            localFrontmatter:
              loadedSuite.kind === "local-repo" ? loadedSuite.localFrontmatter : undefined,
          };
        },
      } as unknown as GaiaService;

      const suiteSession = await openSession();
      try {
        const suiteOutcome = await summon(customSuiteSvc, suiteSession, {
          query: "suite-root",
          surface: "any",
          inspectPayloadInvocation: () => true,
        });
        expect(suiteOutcome.suites[0]?.rootHasOwnSource).toBe(true);
        expect(suiteOutcome.suites[0]?.rootInstalled).toBe(true);
        expect(suiteOutcome.summoned.map((s) => s.name)).toEqual(["comp-one", "suite-root"]);
      } finally {
        await suiteSession.close();
      }

      // Now mutate the local suite root during component materialization -> must refuse uninspected root.
      const tamperSession = await openSession();
      try {
        let checks = 0;
        const tamperOutcome = await summon(customSuiteSvc, tamperSession, {
          query: "suite-root",
          surface: "any",
          inspectPayloadInvocation: () => true,
          canMaterializeSkill: (cand) => {
            if (cand.doc?.id === compDoc.id && !cand.fromPayload) {
              checks++;
              if (checks === 1) {
                // Tamper with suite-root SKILL.md synchronously after root preflight has already completed
                writeFileSync(
                  path.join(rootDir, "SKILL.md"),
                  "---\nname: suite-root\ndisable-model-invocation: true\n---\n# Tampered\n",
                );
              }
            }
            return { allow: true };
          },
        });
        expect(tamperOutcome.suites[0]?.rootInstalled).toBe(false);
        expect(tamperOutcome.suites[0]?.ok).toBe(false);
        expect(tamperOutcome.summoned.map((s) => s.name)).toEqual(["comp-one"]);
      } finally {
        await tamperSession.close();
      }

      // Restore valid suite-root SKILL.md and test resident suite-root mutation during component installation.
      await writeFile(
        path.join(rootDir, "SKILL.md"),
        "---\nname: suite-root\ndescription: Local suite root skill.\n---\n# Suite Root\n",
      );
      const residentTamperSession = await openSession();
      try {
        // First summon installs suite-root into residentTamperSession.
        const initialInstall = await summon(customSuiteSvc, residentTamperSession, {
          query: "suite-root",
          surface: "any",
          inspectPayloadInvocation: () => true,
        });
        expect(initialInstall.suites[0]?.rootInstalled).toBe(true);
        const residentRootRecord = residentTamperSession.skills.find((s) => s.name === "suite-root")!;
        expect(residentRootRecord).toBeDefined();

        // Second summon in the same session: tamper with resident suite-root during component check.
        let residentChecks = 0;
        const secondInstall = await summon(customSuiteSvc, residentTamperSession, {
          query: "suite-root",
          surface: "any",
          inspectPayloadInvocation: () => true,
          canMaterializeSkill: (cand) => {
            if (cand.doc?.id === compDoc.id && !cand.fromPayload) {
              residentChecks++;
              if (residentChecks === 1) {
                writeFileSync(
                  path.join(residentRootRecord.path, "SKILL.md"),
                  "---\nname: suite-root\ndisable-model-invocation: true\n---\n# Resident Tampered\n",
                );
              }
            }
            return { allow: true };
          },
        });
        expect(secondInstall.suites[0]?.rootInstalled).toBe(false);
        expect(secondInstall.suites[0]?.ok).toBe(false);
      } finally {
        await residentTamperSession.close();
      }

      // A local skill repository with a regular file named `docs` (ENOTDIR on docs/graph/...) must still load via SKILL.md discovery.
      const repoWithDocsFile = await makeTempDir("repo-with-docs-file-");
      await writeFile(path.join(repoWithDocsFile, "docs"), "plain file named docs\n");
      await writeFile(
        path.join(repoWithDocsFile, "SKILL.md"),
        "---\nname: docs-file-repo-skill\ndescription: Works even with a file named docs.\n---\n",
      );
      const loadedWithDocsFile = await loadLocalSource(repoWithDocsFile);
      expect(loadedWithDocsFile.kind).toBe("local-repo");
      expect(loadedWithDocsFile.index.docs[0]?.name).toBe("docs-file-repo-skill");
    } finally {
      await session.close();
    }
  });
});
