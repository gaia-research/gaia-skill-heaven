// A summon never asks for a login, and one that git can use without asking still works (#398).

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resolveRemoteCommit } from "../src/summon/clone.js";
import { gitFailure, withoutLogin } from "../src/summon/git-login.js";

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
    expect(gitFailure(["clone", "x"], { stderr, message: `Command failed\n${stderr}` })).toBe(`git clone x failed: Command failed\n${stderr}`);
  });

  it("no login from an address", () => {
    expect(withoutLogin("a https://u:p@h/x, ssh://git@h/y and https://t@h, git@h:z")).toBe("a https://h/x, ssh://h/y and https://h, git@h:z");
  });
});
