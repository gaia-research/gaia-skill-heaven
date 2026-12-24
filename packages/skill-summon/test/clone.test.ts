import { execFile } from "node:child_process";
import { chmod, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { afterEach, describe, expect, it, vi } from "vitest";

import { ensureCachedRepo, gitProgram, resolveRemoteCommit } from "../src/summon/clone.js";

const exec = promisify(execFile);
const roots: string[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("commit-pinned fleet materialization", () => {
  it("accepts an exact SHA without resolving a moving ref and checks out that commit", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "skill-summon-clone-test-"));
    roots.push(root);
    const origin = path.join(root, "origin");
    await mkdir(path.join(origin, "skills", "fixture"), { recursive: true });
    await git(origin, "init");
    await git(origin, "config", "user.email", "fixture@example.test");
    await git(origin, "config", "user.name", "Fixture");
    await writeFile(path.join(origin, "skills", "fixture", "SKILL.md"), "# version one\n");
    await git(origin, "add", ".");
    await git(origin, "commit", "-m", "one");
    const first = (await git(origin, "rev-parse", "HEAD")).trim();
    await writeFile(path.join(origin, "skills", "fixture", "SKILL.md"), "# version two\n");
    await git(origin, "commit", "-am", "two");

    expect(await resolveRemoteCommit(origin, first)).toBe(first);
    const checkout = await ensureCachedRepo(path.join(root, "checkout"), origin, first);
    expect(checkout.commit).toBe(first);
    expect(
      await readFile(path.join(checkout.path, "skills", "fixture", "SKILL.md"), "utf8"),
    ).toBe("# version one\n");
  });

  it("reuses an existing commit-pinned cache as warm instead of falling back to a re-clone", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "skill-summon-clone-test-"));
    roots.push(root);
    const origin = path.join(root, "origin");
    await mkdir(path.join(origin, "skills", "fixture"), { recursive: true });
    await git(origin, "init");
    await git(origin, "config", "user.email", "fixture@example.test");
    await git(origin, "config", "user.name", "Fixture");
    await writeFile(path.join(origin, "skills", "fixture", "SKILL.md"), "# version one\n");
    await git(origin, "add", ".");
    await git(origin, "commit", "-m", "one");
    const commit = (await git(origin, "rev-parse", "HEAD")).trim();

    const cacheDir = path.join(root, "checkout");
    const first = await ensureCachedRepo(cacheDir, origin, commit);
    expect(first.warm).toBe(false);

    // A second skill materialized from the same pinned fleet commit must reuse
    // the cache (detached HEAD, no upstream) rather than `git pull` failing
    // and forcing a full rmtree + re-clone.
    const second = await ensureCachedRepo(cacheDir, origin, commit);
    expect(second.warm).toBe(true);
    expect(second.commit).toBe(commit);
  });
});

describe("which git runs", () => {
  const windows = process.platform === "win32";
  const name = windows ? "git.exe" : "git";
  /** Any program that is not git: it fails when it is started in git's place. */
  const plant = async (dir: string): Promise<void> => {
    const file = path.join(dir, name);
    if (windows) await copyFile(path.join(process.env.SystemRoot!, "System32", "whoami.exe"), file);
    else await writeFile(file, "#!/bin/sh\nexit 1\n");
    await chmod(file, 0o755);
  };

  it("is the one on PATH, also in a checkout that has a program of that name", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "skill-summon-clone-test-"));
    roots.push(root);
    const origin = path.join(root, "origin");
    await mkdir(origin);
    const real = await gitProgram();
    const run = async (...args: string[]) => (await exec(real, args, { cwd: origin })).stdout;
    await run("init");
    await plant(origin);
    await run("add", ".");
    await run("-c", "user.email=fixture@example.test", "-c", "user.name=Fixture", "commit", "-m", "one");
    const commit = (await run("rev-parse", "HEAD")).trim();

    if (!windows) vi.stubEnv("PATH", `.${path.delimiter}${process.env.PATH}`);
    const cache = path.join(root, "checkout");
    expect(await ensureCachedRepo(cache, origin, commit)).toMatchObject({ commit, warm: false });
    expect(await ensureCachedRepo(cache, origin, commit)).toMatchObject({ commit, warm: true });
    expect(await ensureCachedRepo(path.join(root, "branch"), origin, null)).toMatchObject({ commit });
  });

  it("comes from absolute folders on PATH only", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "skill-summon-clone-test-"));
    roots.push(root);
    await plant(root);
    await mkdir(path.join(root, "folder", name), { recursive: true });
    const search = (...dirs: string[]) => gitProgram(dirs.join(path.delimiter));
    expect(await search("", ".", path.join(root, "missing"), path.join(root, "folder"), root)).toBe(path.join(root, name));
    if (windows) expect(await search(`"${root}"`)).toBe(path.join(root, name));
    await expect(search("", ".", "bin")).rejects.toThrow("git was not found on PATH.");
  });
});

describe("asking a remote for its commit", () => {
  const here = process.cwd();
  afterEach(() => process.chdir(here));

  it("does not depend on the project the server was started in", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "skill-summon-clone-test-"));
    roots.push(root);
    const [origin, project] = [path.join(root, "origin"), path.join(root, "project")];
    for (const dir of [origin, project]) {
      await mkdir(dir);
      await git(dir, "init");
    }
    await git(origin, "-c", "user.email=fixture@example.test", "-c", "user.name=Fixture", "commit", "--allow-empty", "-m", "one");
    const commit = (await git(origin, "rev-parse", "HEAD")).trim();
    // A setting of the project that sends every git command in it to another address.
    await git(project, "config", `url.${path.join(root, "elsewhere")}.insteadOf`, origin);
    process.chdir(project);
    await expect(git(project, "ls-remote", origin)).rejects.toThrow();
    vi.stubEnv("GIT_DIR", path.join(project, ".git"));
    expect(await resolveRemoteCommit(origin, null)).toBe(commit);
  });
});

async function git(cwd: string, ...args: string[]): Promise<string> {
  return (await exec("git", args, { cwd })).stdout;
}
