import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

const fs = vi.hoisted(() => ({
  rename: vi.fn<typeof import("node:fs/promises").rename>(),
  rm: vi.fn<typeof import("node:fs/promises").rm>(),
  realpath: vi.fn<(target: string) => Promise<string>>(),
}));
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  fs.rename.mockImplementation(actual.rename);
  fs.rm.mockImplementation(actual.rm);
  fs.realpath.mockImplementation((target) => actual.realpath(target));
  return { ...actual, ...fs };
});

import { materializeSkillDir, putInPlace } from "../src/summon/materialize.js";

const cleanupRoots: string[] = [];

afterEach(async () => {
  const { rename, rm: remove, realpath } = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
  fs.rename.mockReset().mockImplementation(rename);
  fs.rm.mockReset().mockImplementation(remove);
  fs.realpath.mockReset().mockImplementation((target) => realpath(target));
  await Promise.all(
    cleanupRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

async function temporaryParent(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "skill-summon-materialize-test-"));
  cleanupRoots.push(root);
  return root;
}

/** Symlink creation needs privilege on some platforms (Windows). Skip the
 * symlink cases rather than fail the suite where the OS refuses the link. */
async function canSymlink(parent: string): Promise<boolean> {
  const target = path.join(parent, "symlink-probe-target");
  const link = path.join(parent, "symlink-probe-link");
  await writeFile(target, "x");
  try {
    await symlink(target, link);
    return true;
  } catch {
    return false;
  }
}

describe("putInPlace", () => {
  async function copy(parent: string, name: string, content: string): Promise<string> {
    const dir = path.join(parent, name);
    await mkdir(dir);
    await writeFile(path.join(dir, "SKILL.md"), content);
    await writeFile(path.join(dir, `${content}.md`), "");
    return dir;
  }
  const files = async (dir: string) => (await readdir(dir)).sort();
  const busy = Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY" });

  it("leaves the same files as they are, and lets no others stay", async () => {
    const parent = await temporaryParent();
    const place = path.join(parent, "place");
    await putInPlace(await copy(parent, "first", "one"), place, parent);
    const { ino } = await stat(place, { bigint: true });
    await putInPlace(await copy(parent, "second", "one"), place, parent);
    expect((await stat(place, { bigint: true })).ino).toBe(ino);
    await putInPlace(await copy(parent, "third", "two"), place, parent);
    expect(await files(place)).toEqual(["SKILL.md", "two.md"]);
    expect(await files(parent)).toEqual(["place", "second"]);
  });

  it("leaves one whole copy when several come at once", async () => {
    const parent = await temporaryParent();
    const place = path.join(parent, "place");
    for (let round = 0; round < 20; round += 1) {
      const copies = await Promise.all(["one", "two", "three", "four"].map((name) => copy(parent, `${round}-${name}`, name)));
      await Promise.all(copies.map((from) => putInPlace(from, place, parent)));
      expect(await files(place)).toEqual(["SKILL.md", `${await readFile(path.join(place, "SKILL.md"), "utf8")}.md`]);
    }
  }, 60_000);

  // Seen on Windows when two summons put the same skill in place at once.
  it.each([1, 2, 3, 4, 5, 6])("tries again when the folder moves during a check (check %i)", async (check) => {
    const parent = await temporaryParent();
    const place = path.join(parent, "place");
    await putInPlace(await copy(parent, "first", "one"), place, parent);
    const next = await copy(parent, "second", "two");
    const { realpath } = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    let checks = 0;
    fs.realpath.mockImplementation(async (target) => {
      if ((checks += 1) === check) throw Object.assign(new Error("EBADF: bad file descriptor, realpath"), { code: "EBADF" });
      return realpath(target);
    });
    await putInPlace(next, place, parent);
    expect(await files(place)).toEqual(["SKILL.md", "two.md"]);
    expect(await files(parent)).toEqual(["place"]);
  });

  it("puts the old files back when the new ones cannot be moved in", async () => {
    const parent = await temporaryParent();
    const place = path.join(parent, "place");
    await putInPlace(await copy(parent, "first", "one"), place, parent);
    const next = await copy(parent, "second", "two");
    const { rename } = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    fs.rename.mockImplementation(async (from, to) => {
      if (from === next) throw busy;
      return rename(from, to);
    });
    await expect(putInPlace(next, place, parent)).rejects.toThrow(/EBUSY/u);
    expect(await files(place)).toEqual(["SKILL.md", "one.md"]);
    expect(await files(parent)).toEqual(["place", "second"]);
  });

  it("does not touch the old files when they cannot be set aside", async () => {
    const parent = await temporaryParent();
    const place = path.join(parent, "place");
    await putInPlace(await copy(parent, "first", "one"), place, parent);
    fs.rename.mockRejectedValue(busy);
    await expect(putInPlace(await copy(parent, "second", "two"), place, parent)).rejects.toThrow(/EBUSY/u);
    expect(await files(place)).toEqual(["SKILL.md", "one.md"]);
  });

  it("delivers the new files when the old ones cannot be deleted", async () => {
    const parent = await temporaryParent();
    const place = path.join(parent, "place");
    await putInPlace(await copy(parent, "first", "one"), place, parent);
    const next = await copy(parent, "second", "two");
    fs.rm.mockRejectedValueOnce(busy);
    await putInPlace(next, place, parent);
    expect(await files(place)).toEqual(["SKILL.md", "two.md"]);
  });

  it.skipIf(process.platform === "win32")("takes a copy in which only a file became executable", async () => {
    const parent = await temporaryParent();
    const place = path.join(parent, "place");
    await putInPlace(await copy(parent, "first", "one"), place, parent);
    const next = await copy(parent, "second", "one");
    await chmod(path.join(next, "one.md"), 0o755);
    await putInPlace(next, place, parent);
    expect((await stat(path.join(place, "one.md"))).mode & 0o111).not.toBe(0);
  });

  it("does not follow a place that became a link", async () => {
    const parent = await temporaryParent();
    if (!(await canSymlink(parent))) return;
    const outside = await copy(await temporaryParent(), "outside", "one");
    const place = path.join(parent, "place");
    await symlink(outside, place, "dir");
    await expect(putInPlace(await copy(parent, "first", "two"), place, parent)).rejects.toThrow(/symlink/u);
    expect(await files(outside)).toEqual(["SKILL.md", "one.md"]);
  });
});

describe("materializeSkillDir", () => {
  it("copies a plain skill directory and hashes its SKILL.md", async () => {
    const parent = await temporaryParent();
    const source = path.join(parent, "src");
    await mkdir(source, { recursive: true });
    await writeFile(path.join(source, "SKILL.md"), "# hello\n");
    await mkdir(path.join(source, "reference"));
    await writeFile(path.join(source, "reference", "notes.md"), "notes\n");

    const outcome = await materializeSkillDir(source, path.join(parent, "dest"));

    expect(outcome.fileCount).toBe(2);
    expect(await readFile(path.join(outcome.path, "SKILL.md"), "utf8")).toBe("# hello\n");
  });

  it("refuses to materialize a tree containing a symlink (payload confinement)", async () => {
    const parent = await temporaryParent();
    if (!(await canSymlink(parent))) return; // OS won't let us create the link — nothing to prove.

    // A secret that lives OUTSIDE the summoned payload.
    const secret = path.join(parent, "SECRET_OUTSIDE_SESSION");
    await writeFile(secret, "top secret\n");

    // A malicious skill whose SKILL.md is a symlink to that secret.
    const source = path.join(parent, "malicious-skill");
    await mkdir(source, { recursive: true });
    await symlink(secret, path.join(source, "SKILL.md"));

    await expect(
      materializeSkillDir(source, path.join(parent, "dest")),
    ).rejects.toThrow(/symlink/u);
  });

  it("refuses a symlink buried in a subdirectory of the payload", async () => {
    const parent = await temporaryParent();
    if (!(await canSymlink(parent))) return;

    const secret = path.join(parent, "escape-target");
    await writeFile(secret, "outside\n");

    const source = path.join(parent, "skill");
    await mkdir(path.join(source, "reference"), { recursive: true });
    await writeFile(path.join(source, "SKILL.md"), "# ok\n");
    await symlink(secret, path.join(source, "reference", "leak"));

    await expect(
      materializeSkillDir(source, path.join(parent, "dest")),
    ).rejects.toThrow(/symlink/u);
  });
});
