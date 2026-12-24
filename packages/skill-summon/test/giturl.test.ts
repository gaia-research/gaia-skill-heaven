import { describe, expect, it } from "vitest";

import { hostOf, parseGithubUrl } from "../src/summon/giturl.js";

describe("parseGithubUrl", () => {
  it("decodes valid GitHub subpaths without changing explicit source behavior", () => {
    expect(
      parseGithubUrl(
        "https://github.com/example/skills/blob/main/skills%2Freview/SKILL.md",
      ),
    ).toEqual({
      repoUrl: "https://github.com/example/skills.git",
      branch: "main",
      subpath: "skills/review",
    });
    expect(parseGithubUrl("https://example.test/repo.git")).toEqual({
      repoUrl: "https://example.test/repo.git",
      branch: null,
      subpath: "",
    });
  });

  it("refuses an address that starts with a dash", () => {
    expect(() => parseGithubUrl("--quiet")).toThrow("an address cannot start with a dash");
  });

  it.each([
    "https://github.com/example/skills/tree/main/../outside",
    "https://github.com/example/skills/tree/main/%2e%2e/outside",
    "https://github.com/example/skills/blob/main/skills/%2e%2e/%2e%2e/outside/SKILL.md",
    "https://github.com/example/skills/tree/main/skills%2F..%2F..%2Foutside",
  ])("rejects URL-decoded repository traversal: %s", (url) => {
    expect(() => parseGithubUrl(url)).toThrow(/escapes the repository/u);
  });
});

describe("hostOf", () => {
  it.each([
    ["https://GitHub.com/acme/skills.git", "github.com"],
    ["https://git.example:8443/a/b.git", "git.example:8443"],
    ["ssh://git@git.example/a/b.git", "git.example"],
    ["git@One.example:acme/skills", "one.example"],
    ["git.example:acme/skills", "git.example"],
    ["https://example.invalid:99999/a/b.git", "https://example.invalid:99999/a/b.git"],
    ["https://example.invalid:zz/a/b.git", "https://example.invalid:zz/a/b.git"],
    ["../skills", "../skills"],
    ["", ""],
  ])("%s", (address, host) => {
    expect(hostOf(address)).toBe(host);
  });
});
