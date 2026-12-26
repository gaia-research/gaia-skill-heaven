import { describe, expect, it } from "vitest";
import { deadPaths, finished, isLiving, lastReceipt, saidOpen, typedVersions, unknownScripts } from "../scripts/check-docs.mjs";

const says = (found: { says: string }[]) => found.map((f) => f.says);

describe("what a living document may not say", () => {
  it("is asked of guides and instructions, not of records", () => {
    for (const file of ["README.md", "CLAUDE.md", "docs/LADDER-FLOW.md", "packages/pi-zero/README.md", ".claude/skills/gaia-triage/SKILL.md"]) expect(isLiving(file), file).toBe(true);
    for (const file of ["docs/evidence/x/README.md", "docs/RELEASE-ACCEPTANCE.md", "packages/pi-zero/PROBE.md", "plugins/skill-heaven/CHANGELOG.md", "docs/plans/2026-01-01-x.md", ".claude/skills/impeccable/SKILL.md", "scripts/x.mjs"]) expect(isLiving(file), file).toBe(false);
  });

  it("has no tested version", () => {
    expect(says(typedVersions("Verified on Claude Code 2.1.288."))).toEqual(["Claude Code 2.1.288"]);
    expect(says(typedVersions("| Codex 0.146.0 | `codex plugin add` |"))).toEqual(["Codex 0.146.0"]);
    expect(says(typedVersions("a live probe on 2.1.294 (below)"))).toEqual(["on 2.1.294"]);
  });

  it("may say what a reader needs, and what happened on a day", () => {
    for (const line of ["Needs Pi 1.1+ and Claude Code 2.1.293 or newer.", "It is built on Claude Code 2.1.293's Mods API.", "Requires Node 22.4.0.", "Re-probed on 2.1.318 (2026-11-06).", "npm run version:set -- core X.Y.Z"]) expect(typedVersions(line), line).toEqual([]);
    expect(typedVersions("## Probe (2026-11-06)\n\n| Codex 0.161.0 | passed |\n\n## Now\n\nCodex 0.161.0 passed.")).toEqual([{ line: 7, says: "Codex 0.161.0" }]);
    expect(typedVersions("```\nclaude 2.1.288\n```")).toEqual([]);
  });

  it("points at files that exist", () => {
    const exists = (path: string) => ["docs/A.md", "packages/core/src/x.ts", "docs/evidence/one"].includes(path);
    expect(deadPaths("docs/B.md", "[a](A.md) [b](../docs/A.md#part) [c](https://x.test/y) `packages/core/src/x.ts` `docs/evidence/one/`", exists)).toEqual([]);
    expect(says(deadPaths("docs/B.md", "[gone](GONE.md) and `packages/core/src/y.ts`", exists))).toEqual(["GONE.md", "packages/core/src/y.ts"]);
    // meant from the package the document is in
    expect(deadPaths("packages/core/skills/s/SKILL.md", "`src/x.ts` `docs/A.md`", exists)).toEqual([]);
    // another repository's files are not ours to check
    expect(deadPaths("docs/B.md", "See `docs/graph/edges.json`\nin gaia-skill-tree.", exists)).toEqual([]);
  });

  it("names commands that exist", () => {
    const scripts = new Set(["check:docs", "build"]);
    expect(unknownScripts("`npm run check:docs`, `npm -w @x/site run build`, `npm run gone`", scripts)).toEqual([{ line: 1, says: "npm run gone" }]);
  });

  it("is asked once a week about the issues it calls open", () => {
    expect(saidOpen("A separate install is [tracked in #76](https://x.test/76).\nFixed in #77.\nThe run is still to come (#126).").map((s) => s.issue)).toEqual([76, 126]);
    expect(saidOpen("Still open on 2026-10-08: #94.")).toEqual([]);
  });

  it("names a document that waited and is done, so that its line can go", () => {
    const waiting = { "a.md": "#1", "b.md": "the next release" };
    expect(finished(waiting, new Set(["a.md", "b.md"]))).toEqual([]);
    expect(finished(waiting, new Set(["b.md"]))).toEqual([expect.stringMatching(/`a\.md` waited for #1 .*nothing left to fix/)]);
  });

  it("reads the newest full check from the receipts", () => {
    expect(lastReceipt("# Title\n\n## Receipt — 2026-12-25, GitHub `main` @ `389a1e69` (7.1.6, after #428 merged)\n\n## Receipt — 2026-12-25, `main` (previous release, 7.1.4, after #421)")).toBe("7.1.6");
    expect(lastReceipt("## Receipt — 2026-10-04, GitHub `main` @ `fdfd94e` (previous release, 7.0.2)")).toBe("7.0.2");
    expect(lastReceipt("nothing")).toBeNull();
  });
});
