// The Tree publishes the identity; this side only reads it.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

import { refreshBundledTree } from "../scripts/refresh-bundled-tree.js";
import { parseArborIdentity, resolveArborIdentity } from "../src/arbor/identity.js";

const DATA = join(dirname(fileURLToPath(import.meta.url)), "../../../plugins/skill-heaven/data");
const sourceUrl = "https://github.com/example/skills/blob/main/one/SKILL.md";

function treeIdentity(sourceRevision: string): Record<string, unknown> {
  return {
    schema: "gaia.arbor-identity/v1",
    corpus: "https://gaiaskilltree.com",
    sourceRevision,
    generatedAt: "2026-12-22T00:00:00.000Z",
    derivation: "contentSha256 = sha256 of the record's bytes",
    aFieldAddedLater: true,
    skills: {
      "example/one": {
        contentSha256: "a".repeat(64),
        behavioralSha256: "b".repeat(64),
        skillFileSha256: "c".repeat(64),
        sourceUrl,
        canonicalPath: "registry/named/example/one.md",
        anotherAddedLater: 1,
      },
      "example/unread": {
        contentSha256: "d".repeat(64),
        skillFileSha256: null,
        sourceUrl: null,
        canonicalPath: "registry/named/example/unread.md",
      },
    },
  };
}

describe("reading the Tree's published identity", () => {
  const revision = `sha256:${"1".repeat(64)}`;

  it("pins a record and keeps its SKILL.md hash apart, ignoring fields it does not know", () => {
    const context = parseArborIdentity(treeIdentity(revision));
    expect(resolveArborIdentity(context, { skillId: "example/one", sourceUrl, corpusRevision: revision }))
      .toMatchObject({ pinned: true, contentSha256: "a".repeat(64) });
    expect(context.skills["example/one"]!.skillFileSha256).toBe("c".repeat(64));
    expect(context.skills["example/unread"]!.skillFileSha256).toBeNull();
  });

  it("gives no pin at another corpus revision", () => {
    const context = parseArborIdentity(treeIdentity(revision));
    expect(resolveArborIdentity(context, { skillId: "example/one", sourceUrl, corpusRevision: `sha256:${"2".repeat(64)}` }).pinned)
      .toBe(false);
  });

  it("still reads this runtime's own shape, as saved copies carry it", () => {
    const context = parseArborIdentity(treeIdentity(revision));
    expect(parseArborIdentity(JSON.parse(JSON.stringify(context)))).toEqual(context);
  });

  it.each([
    ["a malformed SKILL.md hash", { skillFileSha256: "nope" }],
    ["a malformed record hash", { contentSha256: "nope" }],
  ])("refuses %s", (_label, change) => {
    const value = treeIdentity(revision) as { skills: Record<string, object> };
    Object.assign(value.skills["example/one"]!, change);
    expect(() => parseArborIdentity(value)).toThrow();
  });
});

describe("refreshing the bundle from a Tree commit", () => {
  const roots: string[] = [];
  afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

  function setup(identityRevision?: string): { tree: string; data: string } {
    const root = mkdtempSync(join(tmpdir(), "refresh-bundle-"));
    roots.push(root);
    const tree = join(root, "tree");
    const published = join(tree, "docs/graph/arbor");
    const data = join(root, "data");
    mkdirSync(published, { recursive: true });
    cpSync(join(DATA, "arbor"), published, { recursive: true });
    cpSync(join(DATA, "skill-index.json"), join(published, "skill-index.json"));
    const index = JSON.parse(readFileSync(join(DATA, "skill-index.json"), "utf8")) as { sourceRevision: string };
    writeFileSync(join(published, "identity.json"), JSON.stringify(treeIdentity(identityRevision ?? index.sourceRevision)));
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", tree, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.autocrlf=false", "-c", "commit.gpgsign=false", ...args]);
    git("init", "-q");
    git("add", ".");
    git("commit", "-qm", "publish");
    mkdirSync(join(data, "arbor", "runtime", "retired"), { recursive: true });
    writeFileSync(join(data, "arbor", "runtime", "retired", "old.json"), "{}");
    return { tree, data };
  }

  it("copies the published bytes unchanged, drops retired files and records the commit", () => {
    const { tree, data } = setup();
    const { commit } = refreshBundledTree(tree, "HEAD", data, "2026-12-28");
    for (const [from, to] of [["identity.json", "arbor-identity.json"], ["skill-index.json", "skill-index.json"], ["edges.json", "arbor/edges.json"]]) {
      expect(readFileSync(join(data, to!)).equals(readFileSync(join(tree, "docs/graph/arbor", from!)))).toBe(true);
    }
    const receipt = JSON.parse(readFileSync(join(data, "arbor/provenance.json"), "utf8")) as { commit: string; capturedAt: string; files: Record<string, string> };
    expect(receipt).toMatchObject({ commit, capturedAt: "2026-12-28" });
    for (const [path, digest] of Object.entries(receipt.files)) {
      expect(createHash("sha256").update(readFileSync(join(data, "arbor", path))).digest("hex")).toBe(digest);
    }
    expect(() => readFileSync(join(data, "arbor/runtime/retired/old.json"))).toThrow();
  });

  it("replaces nothing when the identity and index are from different builds", () => {
    const { tree, data } = setup(`sha256:${"9".repeat(64)}`);
    expect(() => refreshBundledTree(tree, "HEAD", data, "2026-12-28")).toThrow(/different builds/u);
    expect(readFileSync(join(data, "arbor/runtime/retired/old.json"), "utf8")).toBe("{}");
  });

  it("says so when the Tree does not publish an identity yet", () => {
    const { tree, data } = setup();
    execFileSync("git", ["-C", tree, "rm", "-q", "docs/graph/arbor/identity.json"]);
    execFileSync("git", ["-C", tree, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "commit", "-qm", "drop"]);
    expect(() => refreshBundledTree(tree, "HEAD", data, "2026-12-28")).toThrow(/does not publish .*identity\.json/u);
  });
});
