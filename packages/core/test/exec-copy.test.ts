// The folder copy behind `--skill` and the plugin copy (#375): it always ends, and it is never huge.

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { materialize } from "../src/exec.js";

let root: string;
let skill: string;
let session: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "exec-copy-"));
  skill = join(root, "skills", "one");
  session = join(root, "tmp", "session");
  mkdirSync(skill, { recursive: true });
  mkdirSync(session, { recursive: true });
  writeFileSync(join(skill, "SKILL.md"), "skill");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

// Windows lets anyone make a junction; a real folder link there needs a privilege.
const link = (to: string, at: string) => symlinkSync(to, at, "junction");
const copy = (from = skill) => {
  materialize([{ kind: "copyDir", from, to: "$SESSION/skills/one" }], session);
  return join(session, "skills", "one");
};

describe("copying a folder into the session", () => {
  it("leaves out a linked folder that contains the session or the source", () => {
    link(root, join(skill, "root"));
    link(join(root, "tmp"), join(skill, "tmp"));
    link(session, join(skill, "session"));
    link(join(root, "skills"), join(skill, "skills"));
    link(skill, join(skill, "self"));
    expect(readdirSync(copy())).toEqual(["SKILL.md"]);
  });

  it("leaves out a folder that contains one it is inside of, however it got there", () => {
    const outside = join(root, "outside", "a");
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(outside, "file"), "x");
    link(join(root, "outside"), join(outside, "up"));
    link(outside, join(skill, "a"));
    const to = copy();
    expect(readdirSync(to).sort()).toEqual(["SKILL.md", "a"]);
    expect(readdirSync(join(to, "a"))).toEqual(["file"]);
  });

  it("copies the rest of a skill whose own folder holds the session", () => {
    mkdirSync(join(skill, "docs"));
    writeFileSync(join(skill, "docs", "file"), "x");
    session = join(skill, "tmp", "session");
    mkdirSync(session, { recursive: true });
    expect(readdirSync(copy()).sort()).toEqual(["SKILL.md", "docs"]);
  });

  it("keeps a linked folder whose name only starts like the session's or the source's", () => {
    for (const near of [`${skill}-more`, join(root, "tmp", "sess")]) {
      mkdirSync(near);
      writeFileSync(join(near, "file"), "x");
    }
    link(`${skill}-more`, join(skill, "more"));
    link(join(root, "tmp", "sess"), join(skill, "near"));
    const to = copy();
    expect(readFileSync(join(to, "more", "file"), "utf8")).toBe("x");
    expect(readFileSync(join(to, "near", "file"), "utf8")).toBe("x");
  });

  it("leaves out a link to itself, links in a circle and links to nothing", () => {
    link(join(skill, "self"), join(skill, "self"));
    link(join(skill, "b"), join(skill, "a"));
    link(join(skill, "a"), join(skill, "b"));
    link(join(skill, "missing"), join(skill, "c"));
    expect(readdirSync(copy())).toEqual(["SKILL.md"]);
  });

  /** `levels` folders, each with two links to the next one: 2^levels copies of the last. */
  const doubled = (levels: number) => {
    for (let i = 0; i <= levels; i++) mkdirSync(join(root, "level", `${i}`), { recursive: true });
    for (let i = 0; i < levels; i++) for (const name of ["a", "b"]) link(join(root, "level", `${i + 1}`), join(root, "level", `${i}`, name));
    link(join(root, "level", "0"), join(skill, "level"));
    return join(root, "level", `${levels}`);
  };

  it("copies a few repeated links in full", () => {
    writeFileSync(join(doubled(3), "file"), "x");
    expect(existsSync(join(copy(), "level", "b", "a", "b", "file"))).toBe(true);
  });

  it("stops at the limit when repeated links grow, and names the folder and the limit", () => {
    const last = join(doubled(12), "file");
    writeFileSync(last, "");
    truncateSync(last, 1024 * 1024); // no disk space, but the copies would be 4 GB
    expect(() => copy()).toThrow(new RegExp(`^${skill.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")} is too large .*200 MB`));
  }, 60_000);

  it("stops at the limit when only empty folders repeat", () => {
    // One file takes most of the limit: 50,000 folders take two minutes on Windows.
    writeFileSync(join(skill, "file"), "");
    truncateSync(join(skill, "file"), 195 * 1024 * 1024);
    doubled(12); // 8,000 folders: enough for the last 5 MB, and it still ends if the count breaks
    expect(() => copy()).toThrow(/200 MB/);
    expect(existsSync(join(session, "skills", "one", "file"))).toBe(true);
  }, 60_000);

  it("does not start copying a file that is over the limit", () => {
    writeFileSync(join(skill, "z"), "");
    truncateSync(join(skill, "z"), 201 * 1024 * 1024);
    expect(() => copy()).toThrow(/200 MB/);
    expect(existsSync(join(session, "skills", "one", "z"))).toBe(false);
    expect(statSync(join(skill, "z")).size).toBe(201 * 1024 * 1024);
  });
});
