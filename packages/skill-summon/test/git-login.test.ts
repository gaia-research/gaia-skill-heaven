// A summon never asks for a login, and one that git can use without asking still works (#398).

import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ensureCachedRepo, resolveRemoteCommit } from "../src/summon/clone.js";
import { gitFailure, withinTime, withoutLogin } from "../src/summon/git-login.js";

const exec = promisify(execFile);
const LOGIN = "someone:s3cret";
const NEEDS_LOGIN = /not found, or it needs a login/u;

let root: string;
let commit: string;
let server: Server;
let address: string;

/** A path as git's own shell reads it, also on Windows. */
const sh = (file: string): string => file.replaceAll("\\", "/");
const file = (name: string): string => path.join(root, name);
const script = async (name: string, body: string): Promise<string> => {
  await writeFile(file(name), `#!/bin/sh\n${body}\n`);
  await chmod(file(name), 0o755);
  return sh(file(name));
};
/** The person's git settings. */
const settings = (text: string): Promise<void> => writeFile(file("gitconfig"), text);

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "skill-summon-login-"));
  // Nothing from the machine that runs the tests.
  for (const name of Object.keys(process.env)) if (/^(GIT|GCM|SSH)_/iu.test(name)) vi.stubEnv(name, undefined);
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  vi.stubEnv("GIT_CONFIG_GLOBAL", file("gitconfig"));
  vi.stubEnv("NO_PROXY", "127.0.0.1");
  vi.stubEnv("no_proxy", "127.0.0.1");
  await settings("");

  const repo = file("repo");
  await mkdir(repo);
  const git = async (...args: string[]): Promise<string> =>
    (await exec("git", ["-c", "user.name=x", "-c", "user.email=x@example.invalid", ...args], { cwd: repo })).stdout.trim();
  await git("init", "-q", "-b", "main");
  await git("commit", "-q", "--allow-empty", "-m", "one");
  await git("update-server-info");
  commit = await git("rev-parse", "HEAD");

  // GitHub asks for a login for a private repository and for one that does not exist.
  server = createServer((request, response) => {
    const given = Buffer.from((request.headers.authorization ?? "").replace("Basic ", ""), "base64").toString();
    const name = new URL(request.url ?? "/", "http://x").pathname.replace("/team/private.git/", "");
    if (given !== LOGIN) {
      response.writeHead(401, { "www-authenticate": 'Basic realm="x"' }).end();
      return;
    }
    readFile(path.join(repo, ".git", name)).then(
      (bytes) => response.writeHead(200).end(bytes),
      () => response.writeHead(404).end(),
    );
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/team/private.git`;
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await new Promise((done) => server.close(done));
  await rm(root, { recursive: true, force: true });
});

describe("a repository that asks for a login", () => {
  it("is refused in one line, and no window or terminal question is opened", async () => {
    const window = await script("window", `echo asked >> '${sh(file("asked"))}'\necho x`);
    vi.stubEnv("SSH_ASKPASS", window);
    await settings(`[core]\n\taskPass = ${window}\n`);
    const error = await resolveRemoteCommit(address, "main").catch((e: Error) => e);
    expect((error as Error).message).toMatch(NEEDS_LOGIN);
    expect((error as Error).message).toContain("terminal prompts disabled");
    expect((error as Error).message).not.toContain("\n");
    expect(existsSync(file("asked"))).toBe(false);
  });

  it("tells a credential helper to open no window", async () => {
    // As Git Credential Manager does: it asks, unless GCM_INTERACTIVE is `never`.
    const helper = await script("manager", `[ "$1" = get ] || exit 0\n[ "$GCM_INTERACTIVE" = never ] && exit 1\necho asked >> '${sh(file("asked"))}'`);
    await settings(`[credential]\n\thelper = "!'${helper}'"\n`);
    await expect(resolveRemoteCommit(address, "main")).rejects.toThrow(NEEDS_LOGIN);
    expect(existsSync(file("asked"))).toBe(false);
  });

  it("is not asked about by a checkout filter either, as git-lfs is one", async () => {
    const window = await script("window", `echo asked >> '${sh(file("asked"))}'\necho x`);
    const filter = await script("filter", `git ls-remote '${address}' >&2 2>> '${sh(file("filter-said"))}'\ncat`);
    const repo = file("repo");
    await writeFile(path.join(repo, ".gitattributes"), "*.bin filter=large\n");
    await writeFile(path.join(repo, "a.bin"), "a");
    await exec("git", ["add", "-A"], { cwd: repo });
    await exec("git", ["-c", "user.name=x", "-c", "user.email=x@example.invalid", "commit", "-q", "-m", "two"], { cwd: repo });
    const two = (await exec("git", ["rev-parse", "HEAD"], { cwd: repo })).stdout.trim();
    await settings(`[core]\n\taskPass = ${window}\n[filter "large"]\n\tsmudge = "'${filter}'"\n`);
    // A link to a fixed commit: the files are written by `git checkout`, and by `git clone` for a branch.
    for (const [name, ref] of [["by-commit", two], ["by-branch", "main"]] as const) {
      await rm(file("filter-said"), { force: true });
      expect((await ensureCachedRepo(file(name), repo, ref)).commit).toBe(two);
      expect(await readFile(file("filter-said"), "utf8")).toContain("terminal prompts disabled");
    }
    expect(existsSync(file("asked"))).toBe(false);
  });

  it("works with a saved login", async () => {
    await writeFile(file("saved"), `${address.replace("//", `//${LOGIN}@`).replace("/team/private.git", "")}\n`);
    await settings(`[credential]\n\thelper = "store --file='${sh(file("saved"))}'"\n`);
    expect(await resolveRemoteCommit(address, "main")).toBe(commit);
  });

  it("works with the person's own GIT_ASKPASS", async () => {
    vi.stubEnv("GIT_ASKPASS", await script("answer", 'case "$1" in User*) echo someone ;; *) echo s3cret ;; esac'));
    expect(await resolveRemoteCommit(address, "main")).toBe(commit);
  });

  it("works with a login in the address, and a refusal does not show it", async () => {
    expect(await resolveRemoteCommit(address.replace("//", `//${LOGIN}@`), "main")).toBe(commit);
    for (const [branch, problem] of [["main", NEEDS_LOGIN], ["none", /failed/u]] as const) {
      const login = branch === "main" ? "someone:wr0ng" : LOGIN;
      const error = await resolveRemoteCommit(address.replace("//", `//${login}@`), branch).catch((e: Error) => e);
      expect((error as Error).message).toMatch(problem);
      expect((error as Error).message).not.toMatch(/wr0ng|s3cret/u);
    }
  });
});

describe("a program that waits for the person all the same", () => {
  const realTimeout = setTimeout;
  const wait = (ms: number): Promise<void> => new Promise((done) => realTimeout(done, ms));

  it("is stopped with git after the time limit, and the refusal says so", async () => {
    vi.stubEnv("GIT_ASKPASS", await script("waits", `while [ ! -e '${sh(file("stop"))}' ]; do echo x >> '${sh(file("alive"))}'; sleep 0.1; done`));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const refused = resolveRemoteCommit(address, "main").catch((e: Error) => e);
    while (!existsSync(file("alive"))) await wait(50);
    vi.advanceTimersByTime(60_000);
    expect(((await refused) as Error).message).toMatch(/^git ls-remote \S.* was stopped: it got no answer in time$/u);
    expect(((await refused) as Error).cause).toMatchObject({ killed: true });
    await wait(500);
    const { size } = await stat(file("alive"));
    await wait(700);
    // On Windows only git itself is stopped.
    if (process.platform !== "win32") expect((await stat(file("alive"))).size).toBe(size);
    await writeFile(file("stop"), "");
    await wait(500);
  });

  it("is let go when git has ended, and nothing is stopped by git's old id", async () => {
    const waits = "setTimeout(() => {}, 60000)";
    // It starts a program that keeps its output open, says that one's id, and does what `then` says.
    // Detached, because on Windows Node ends its other children with itself.
    const starts = (then: string): string[] => [
      "-e", `const c = require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(waits)}], { stdio: "inherit", detached: true }); console.log(c.pid); ${then}`,
    ];
    const alive = (pid: number): boolean => {
      try {
        return process.kill(pid, 0);
      } catch {
        return false;
      }
    };
    const stranger = spawn(process.execPath, starts(waits), { stdio: ["ignore", "pipe", "ignore"] });
    const strangers = Number(await new Promise((done) => stranger.stdout.once("data", done)));
    let left = 0;
    try {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const running = exec(process.execPath, starts("process.exit(0)"));
      const ended = new Promise((done) => running.child.once("exit", done));
      const result = withinTime(running, 60_000);
      await ended;
      Object.defineProperty(running.child, "pid", { value: stranger.pid }); // The system gave the id away again.
      vi.advanceTimersByTime(60_000);
      left = Number((await result).stdout);
      await wait(500);
      expect([stranger.pid!, strangers, left].map(alive)).toEqual([true, true, true]);
    } finally {
      for (const pid of [stranger.pid!, strangers, left]) if (pid > 0 && alive(pid)) process.kill(pid);
    }
  });
});

describe("over ssh", () => {
  const url = "git@example.invalid:team/private.git";
  const said = async (): Promise<string> => (existsSync(file("said")) ? readFile(file("said"), "utf8") : "");
  /** A stand-in for ssh: it notes how it was started, and refuses. */
  const ssh = (name: string): Promise<string> =>
    script(name, `echo "${path.basename(name)} $*" >> '${sh(file("said"))}'\necho 'git@example.invalid: Permission denied (publickey).' >&2\nexit 255`);

  beforeEach(async () => {
    await mkdir(file("bin"));
    await ssh("bin/ssh");
    vi.stubEnv("PATH", `${file("bin")}${path.delimiter}${process.env.PATH}`);
  });

  it("ssh is told to ask nothing, and the refusal says why", async () => {
    await expect(resolveRemoteCommit(url, "main")).rejects.toThrow(NEEDS_LOGIN);
    expect(await said()).toMatch(/^ssh -o BatchMode=yes .*git@example\.invalid/u);
  });

  it.each(["GIT_SSH_COMMAND", "GIT_SSH", "core.sshCommand"])("the person's own %s is used as it is", async (name) => {
    const own = await ssh("own-ssh");
    if (name === "core.sshCommand") await settings(`[core]\n\tsshCommand = "'${own}'"\n`);
    else vi.stubEnv(name, name === "GIT_SSH" ? own : `'${own}'`);
    await expect(resolveRemoteCommit(url, "main")).rejects.toThrow(NEEDS_LOGIN);
    expect(await said()).toMatch(/^own-ssh /u);
    expect(await said()).not.toContain("BatchMode");
  });
});

describe("what a refusal says", () => {
  it.each([
    "fatal: could not read Username for 'https://github.com': terminal prompts disabled",
    "fatal: could not read Password for 'https://x@github.com': No such device or address",
    "fatal: Authentication failed for 'https://github.com/a/b.git/'",
    "remote: Repository not found.\nfatal: repository 'https://github.com/a/b.git/' not found",
    "ERROR: Repository not found.\nfatal: Could not read from remote repository.",
    "git@github.com: Permission denied (publickey).\r\nfatal: Could not read from remote repository.",
    "No ED25519 host key is known for github.com and you have requested strict checking.\r\nHost key verification failed.\r\nfatal: Could not read from remote repository.",
  ])("a missing login: %j", (stderr) => {
    const text = gitFailure(["clone", "x"], { stderr, message: "Command failed" });
    expect(text).toMatch(NEEDS_LOGIN);
    expect(text).not.toMatch(/[\r\n]/u);
  });

  it.each([
    "fatal: unable to access 'https://github.com/a/b.git/': Could not resolve host: github.com",
    "ssh: connect to host github.com port 22: Connection timed out\nfatal: Could not read from remote repository.",
    "remote: fatal: Authentication failed for you\nfatal: Remote branch x not found in upstream origin",
  ])("not a missing login: %j", (stderr) => {
    expect(gitFailure(["clone", "x"], { stderr, message: `Command failed\n${stderr}` })).toBe(`git clone x failed: Command failed ${stderr.replaceAll("\n", " ")}`);
  });

  it("a changed host key, without advice to remove the known one", () => {
    const stderr = [
      "@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@",
      "@    WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!     @",
      "@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@",
      "IT IS POSSIBLE THAT SOMEONE IS DOING SOMETHING NASTY!",
      "Offending ED25519 key in /home/x/.ssh/known_hosts:1",
      "Host key for github.com has changed and you have requested strict checking.",
      "Host key verification failed.",
      "fatal: Could not read from remote repository.",
    ].join("\r\n");
    expect(gitFailure(["clone", "x"], { stderr, message: "Command failed" })).toBe(
      "the server's host key is not the one this computer knows, so ssh did not trust it",
    );
  });

  it("no control characters and no lines of a server's own", () => {
    const stderr = "remote: \u001b[31mred\u0007\r\nremote: next\u2028last\nfatal: no";
    expect(gitFailure(["clone", "x"], { stderr, message: stderr })).toBe(
      "git clone x failed: remote: \\u001b[31mred\\u0007 remote: next last fatal: no",
    );
  });

  it("a long text quickly, cut short and without half a login", () => {
    const started = Date.now();
    expect(gitFailure(["clone", "x"], { stderr: "", message: `no${" ".repeat(500_000)}end` })).toMatch(/^git clone x failed: no {2900,3000}… {900,1000}end$/u);
    expect(gitFailure(["clone", "x"], { stderr: "", message: `no ${"x://:::".repeat(70_000)}` })).toBe("git clone x failed: no …");
    expect(gitFailure(["clone", "x"], { stderr: "", message: `no https://me:${"p".repeat(5000)}@h.invalid/x` })).toBe("git clone x failed: no …");
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("a long text with its end, where git says why, and no login cut off from its @ on either side", () => {
    const said = (message: string) => gitFailure(["clone", "x"], { stderr: "", message });
    expect(said(`remote: ${"word ".repeat(100_000)}\nfatal: the reason`)).toMatch(/^git clone x failed: remote: (?:word )+…(?: word)+ fatal: the reason$/u);
    const login = `https://me:${"p".repeat(300)}@h.invalid/x`;
    // The login at every place around both cuts: whole, and then taken out, or not there at all.
    for (const [before, after] of [[2500, 5000], [5000, 700]] as const) {
      for (let shift = 0; shift < 600; shift += 1) {
        const text = said(`${"a ".repeat(before / 2)}${"b".repeat(shift)} ${login} ${"c ".repeat(after / 2)}`);
        expect(text).not.toContain("pp");
        expect(text.length).toBeLessThan(4100);
      }
    }
    expect(said(`${"a ".repeat(5000)}${login} no`)).toMatch(/ https:\/\/h\.invalid\/x no$/u);
  });

  it("no login from an address", () => {
    for (const password of ["it's", 'a"b', "a/b?c#d", "p@ss", "%27x"]) {
      const said = gitFailure(["clone", `https://me:${password}@h.invalid/x`], { stderr: "", message: `Command failed: git clone https://me:${password}@h.invalid/x\nfatal: unable to access 'https://me:${password}@h.invalid/x/': no` });
      expect(said).toBe("git clone https://h.invalid/x failed: Command failed: git clone https://h.invalid/x fatal: unable to access 'https://h.invalid/x/': no");
    }
    expect(withoutLogin("https://h:8080/a@b, https://h/a:b@c")).toBe("https://h:8080/a@b, https://h/a:b@c");
    expect(withoutLogin("a https://u:p@h/x, ssh://git@h/y and https://t@h, git@h:z")).toBe("a https://h/x, ssh://h/y and https://h, git@h:z");
  });
});
