import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BUILT, COPIES, problems, readCopies, setVersion } from "../scripts/plugin-version.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FILES = [...new Set(Object.values(COPIES).flatMap((copies) => copies.map(([file]) => file)))];

let repo: string;
const read = (file: string) => readFileSync(join(repo, file), "utf8");
const up = (version: string) => version.replace(/\d+$/, (n) => String(Number(n) + 1));

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "plugin-version-"));
  for (const file of FILES) cpSync(join(ROOT, file), join(repo, file), { recursive: true });
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe("one place for a plugin's version", () => {
  it("finds a version at every place it knows, and they agree in this repository", () => {
    expect(readCopies(ROOT).filter((c) => c.version === null)).toEqual([]);
    expect(problems(ROOT)).toEqual([]);
  });

  it.each(Object.keys(COPIES))("changes every copy of %s and nothing else", (group) => {
    const before = readCopies(repo);
    const now = before.find((c) => c.group === group)!.version!;
    const text = Object.fromEntries(FILES.map((f) => [f, read(f)]));
    const next = up(now);
    expect(new Set(setVersion(repo, group, next))).toEqual(new Set(COPIES[group]!.map(([file]) => file)));
    for (const c of readCopies(repo)) expect(c.version, `${c.group} in ${c.file}`).toBe(c.group === group ? next : before.find((b) => b.group === c.group && b.file === c.file)!.version);
    // the only difference in a file is the number, once for each copy it holds
    for (const file of FILES) {
      const changed = read(file).split("\n").filter((line, i) => line !== text[file]!.split("\n")[i]);
      expect(changed.length, file).toBe(COPIES[group]!.filter(([f]) => f === file).length);
      for (const line of changed) expect(line).toContain(next);
    }
  });

  it("refuses a number that was used before, one that isn't a version, and a group it doesn't know", () => {
    const now = readCopies(repo).find((c) => c.group === "core")!.version!;
    expect(() => setVersion(repo, "core", now)).toThrow(/must be higher/);
    expect(() => setVersion(repo, "core", "0.0.1")).toThrow(/must be higher/);
    expect(() => setVersion(repo, "core", "next")).toThrow(/not a version/);
    expect(() => setVersion(repo, "site", "9.9.9")).toThrow(/unknown group/);
    expect(problems(repo, FILES)).toEqual([]);
  });

  it("names a copy that was forgotten, and a version that somebody typed", () => {
    const manifest = "plugins/skill-heaven/.claude-plugin/plugin.json";
    const now = readCopies(repo).find((c) => c.file === manifest)!.version!;
    writeFileSync(join(repo, manifest), read(manifest).replace(now, up(now)));
    expect(problems(repo, FILES)).toHaveLength(COPIES.core!.length - 1);

    writeFileSync(join(repo, manifest), read(manifest).replace(up(now), now));
    writeFileSync(join(repo, "page.ts"), `const about = 1;\nexport const version = '${now}';\n`);
    writeFileSync(join(repo, "PROBE.md"), `Probed on ${now}.\n`);
    expect(problems(repo, [...FILES, "page.ts", "PROBE.md"])).toEqual([expect.stringMatching(/^page\.ts:2 types a plugin version/)]);
  });

  it("knows which files a build writes", () => {
    for (const file of ["scripts/install-profile.mjs", "plugins/skill-heaven-console/hooks/status-model.mjs", "plugins/skill-heaven-console-pi/extensions/console.mjs", "plugins/skill-heaven-console-codex/scripts/heaven.mjs"]) expect(file).toMatch(BUILT);
    for (const file of FILES) expect(file).not.toMatch(BUILT);
  });
});
