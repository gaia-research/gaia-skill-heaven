import { execFile } from "node:child_process";
import { chmod, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ensureCachedRepo, gitProgram, RepositoryUnreachableError, resolveRemoteCommit } from "../src/summon/clone.js";

const exec = promisify(execFile);
const roots: string[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("an address that starts with a dash", () => {
  it.each([
    ["the question for the commit", () => resolveRemoteCommit("--bogus", "main")],
    ["a clone", (dest: string) => ensureCachedRepo(dest, "--bogus", "main")],
    ["a fixed commit", (dest: string) => ensureCachedRepo(dest, "--bogus", "a".repeat(40))],
  ])("is an address for git, not an option: %s", async (_name, run) => {
    const root = await mkdtemp(path.join(tmpdir(), "skill-summon-clone-test-"));
    roots.push(root);
    const error = await run(path.join(root, "checkout")).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toMatch(/unknown option|usage:/u);
  });
});

describe.skipIf(process.platform === "win32")("an address that needs a helper program", () => {
  it.each(["probe::x", "probe://x"])("does not start one that the person has not allowed for it: %s", async (address) => {
    const root = await mkdtemp(path.join(tmpdir(), "skill-summon-clone-test-"));
    roots.push(root);
    const marker = path.join(root, "started");
    await writeFile(path.join(root, "git-remote-probe"), `#!/bin/sh\necho x >> '${marker}'\n`);
    await chmod(path.join(root, "git-remote-probe"), 0o755);
    vi.stubEnv("PATH", `${root}${path.delimiter}${process.env.PATH ?? ""}`);
    const ways = [
      () => resolveRemoteCommit(address, "main"),
      () => ensureCachedRepo(path.join(root, "a"), address, "main"),
      () => ensureCachedRepo(path.join(root, "b"), address, "a".repeat(40)),
    ];
    for (const way of ways) await expect(way()).rejects.toThrow("transport 'probe' not allowed");
    await expect(readFile(marker, "utf8")).rejects.toThrow("ENOENT");

    vi.stubEnv("GIT_CONFIG_COUNT", "1");
    vi.stubEnv("GIT_CONFIG_KEY_0", "protocol.probe.allow");
    vi.stubEnv("GIT_CONFIG_VALUE_0", "always");
    await expect(ways[0]!()).rejects.toThrow();
    expect(await readFile(marker, "utf8")).toContain("x");
  });
});

describe("a person's own insteadOf rule whose prefix looks like a scheme", () => {
  it("reaches a folder only with protocol.file.allow = always, as the docs say", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "skill-summon-clone-test-"));
    roots.push(root);
    const origin = path.join(root, "origin");
    await mkdir(origin);
    await git(origin, "init");
    await git(origin, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "commit", "--allow-empty", "-m", "one");
    const config = path.join(root, "gitconfig");
    vi.stubEnv("GIT_CONFIG_GLOBAL", config);
    const rule = `[url "${pathToFileURL(root).href}/"]\n\tinsteadOf = work://\n`;
    await writeFile(config, rule);
    await expect(resolveRemoteCommit("work://origin", null)).rejects.toThrow("transport 'file' not allowed");
    await writeFile(config, `${rule}[protocol "file"]\n\tallow = always\n`);
    expect(await resolveRemoteCommit("work://origin", null)).toMatch(/^[0-9a-f]{40}$/u);
  });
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

// #396: only a network that does not get there is offline. A repository that says no is not.
describe("a repository that gives no commit", () => {
  const servers: Server[] = [];
  const sockets: Socket[] = [];
  const listen = async (server: Server): Promise<number> => {
    servers.push(server);
    server.on("connection", (socket: Socket) => void sockets.push(socket.on("error", () => {})));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return (server.address() as AddressInfo).port;
  };
  let settings: string;
  beforeEach(async () => {
    settings = await mkdtemp(path.join(tmpdir(), "skill-summon-no-settings-"));
    await writeFile(path.join(settings, "gitconfig"), "");
    for (const name of ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"]) vi.stubEnv(name, undefined);
    // No sign-in helper of this machine, and no question on its terminal.
    vi.stubEnv("GIT_CONFIG_GLOBAL", path.join(settings, "gitconfig"));
    vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
    vi.stubEnv("GIT_TERMINAL_PROMPT", "0");
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(settings, { recursive: true, force: true });
    for (const socket of sockets.splice(0)) socket.destroy();
    for (const server of servers.splice(0)) server.close();
  });
  const failure = (url: string, wait?: number) => resolveRemoteCommit(url, "main", wait).then(() => undefined, (error: unknown) => error);

  it("is unreachable when nothing listens there", async () => {
    const free = createServer();
    const port = await listen(free);
    await new Promise((resolve) => free.close(resolve));
    const error = await failure(`https://someone:s3cret@127.0.0.1:${port}/a/b.git`);
    expect(error).toBeInstanceOf(RepositoryUnreachableError);
    expect(String(error)).not.toContain("s3cret");
    expect(error).toMatchObject({ waitedSeconds: undefined });
  });

  it("is unreachable when it does not answer, after a wait that ends", async () => {
    const port = await listen(createServer());
    const started = Date.now();
    const error = await failure(`https://127.0.0.1:${port}/a/b.git`, 500);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(error).toBeInstanceOf(RepositoryUnreachableError);
    expect(error).toMatchObject({ waitedSeconds: 0.5, message: "no answer within 0.5 seconds" });
  });

  it.each([401, 403, 404, 503])("is not unreachable when it answers %i, whatever it writes", async (status) => {
    const port = await listen(createHttpServer((_request, response) => {
      response.writeHead(status, { "content-type": "text/plain", ...(status === 401 ? { "www-authenticate": "Basic realm=x" } : {}) });
      const text = "fatal: unable to access 'x': Could not resolve host: github.com";
      response.end(`${text}\n${text}\r${text}\n`);
    }));
    const error = await failure(`http://127.0.0.1:${port}/a/b.git`);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(RepositoryUnreachableError);
  });
});

async function git(cwd: string, ...args: string[]): Promise<string> {
  return (await exec("git", args, { cwd })).stdout;
}
