import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { manifestVersion, pluginDrift } from "../scripts/check-plugin-versions.mjs";

let repo: string;
const git = (...args: string[]) =>
  execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" });
const write = (path: string, text: string) => {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), text);
};
const commit = (message: string) => {
  git("add", "-A");
  git("commit", "-q", "-m", message);
};
const manifest = (version: string, extra = "") => `{\n  "name": "a",\n  "version": "${version}"${extra}\n}\n`;

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "plugin-versions-"));
  git("init", "-q");
  write("plugins/a/.claude-plugin/plugin.json", manifest("0.1.0"));
  write("plugins/a/run.mjs", "1");
  commit("first");
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe("plugin version drift", () => {
  it("is clean right after the version was set", () => {
    expect(pluginDrift(repo)[0]).toMatchObject({ plugin: "a", version: "0.1.0", changed: [] });
  });

  it("names shipped files changed under the same version, committed or not", () => {
    write("plugins/a/run.mjs", "2");
    commit("change");
    write("plugins/a/new.mjs", "x");
    git("add", "-A");
    expect(pluginDrift(repo)[0].changed.sort()).toEqual(["plugins/a/new.mjs", "plugins/a/run.mjs"]);
  });

  it("counts from the commit that set the version, not from a later manifest edit", () => {
    write("plugins/a/run.mjs", "2");
    commit("change");
    write("plugins/a/.claude-plugin/plugin.json", manifest("0.1.0", ',\n  "keywords": []'));
    commit("manifest edit without a bump");
    expect(pluginDrift(repo)[0].changed).toContain("plugins/a/run.mjs");
  });

  it("is clean again once the version is raised, before and after the commit", () => {
    write("plugins/a/run.mjs", "2");
    write("plugins/a/.claude-plugin/plugin.json", manifest("0.1.1"));
    expect(pluginDrift(repo)[0].changed).toEqual([]);
    commit("release");
    expect(pluginDrift(repo)[0]).toMatchObject({ version: "0.1.1", changed: [] });
  });

  it("reports a version that is lowered, reused or brought back by a revert", () => {
    write("plugins/a/run.mjs", "2");
    write("plugins/a/.claude-plugin/plugin.json", manifest("0.1.10"));
    commit("release");
    expect(pluginDrift(repo)[0].problems).toEqual([]);
    git("revert", "--no-edit", "HEAD");
    expect(pluginDrift(repo)[0].problems).toEqual(["0.1.10 was used before, so this version must be higher"]);
    write("plugins/a/.claude-plugin/plugin.json", manifest("0.1.9"));
    expect(pluginDrift(repo)[0].problems).toHaveLength(1);
    write("plugins/a/.claude-plugin/plugin.json", manifest("0.1.10"));
    expect(pluginDrift(repo)[0].problems).toHaveLength(1);
    write("plugins/a/.claude-plugin/plugin.json", manifest("0.1.11"));
    expect(pluginDrift(repo)[0].problems).toEqual([]);
  });

  it("reports manifests of one plugin that disagree", () => {
    write("plugins/a/.codex-plugin/plugin.json", manifest("0.1.0"));
    write("plugins/a/package.json", '{ "name": "a" }');
    expect(pluginDrift(repo)[0].problems).toEqual([]);
    write("plugins/a/.codex-plugin/plugin.json", manifest("0.0.9"));
    expect(pluginDrift(repo)[0].problems).toEqual(["plugins/a/.codex-plugin/plugin.json says 0.0.9"]);
  });

  it("ignores readmes, changelogs and tests, but not skill files", () => {
    for (const file of ["README.md", "CHANGELOG.md", "hooks/x.test.ts"]) write(`plugins/a/${file}`, "x");
    commit("docs");
    expect(pluginDrift(repo)[0].changed).toEqual([]);
    write("plugins/a/skills/s/SKILL.md", "x");
    commit("skill");
    expect(pluginDrift(repo)[0].changed).toEqual(["plugins/a/skills/s/SKILL.md"]);
  });

  it("reads JSON and YAML manifests", () => {
    expect(manifestVersion("name: a\nversion: 0.2.0\n")).toBe("0.2.0");
    expect(manifestVersion('{"name":"a"}')).toBeNull();
  });
});
