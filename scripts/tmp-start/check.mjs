// Temporary (#41): full installer runs on Windows with the real Claude Code and Codex from npm, in throwaway homes.
// Prints results only. Folder 1 is empty; folder 2 has other programs under the names the installers use.
import { spawnSync, execFileSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isolatedEnv } from "../compat-real.mjs";
import { tsImport } from "tsx/esm/api";
const { harnessInvocation } = await tsImport("../../packages/core/src/spawn.ts", import.meta.url);
const BASE = process.env.CHECK_BASE, SYSTEM = join(process.env.SystemRoot, "System32");
mkdirSync(BASE, { recursive: true });
const REFS = { before: process.env.BEFORE, after: "HEAD" }, setup = {};
for (const [name, ref] of Object.entries(REFS)) {
  const dir = join(BASE, name); mkdirSync(dir);
  execFileSync("git", ["archive", "--format=zip", "--prefix=src/", "-o", join(dir, "source.zip"), ref]);
  for (const file of ["install-agent-plugin.ps1", "install.ps1"]) writeFileSync(join(dir, file), execFileSync("git", ["show", `${ref}:${file}`]));
  setup[name] = dir;
}
const run = (command, args, env, cwd, timeout = 240_000) => {
  const call = harnessInvocation(command, args);
  return spawnSync(call.command, call.args, { env, cwd, encoding: "utf8", timeout, maxBuffer: 1 << 26 });
};
function folder(kind, root) {
  const dir = mkdtempSync(join(root, "work-"));
  if (kind === 2) for (const name of ["node", "npm", "git", "claude", "codex", "powershell", "pwsh", "cmd"]) copyFileSync(join(SYSTEM, "whoami.exe"), join(dir, `${name}.exe`));
  return dir;
}
const say = (label, ...rest) => console.log("RESULT", label.padEnd(46), ...rest);
const tail = (r) => `${r.stdout}\n${r.stderr}`.trim().split(/\r?\n/).filter((l) => /could not|failed|error/i.test(l)).slice(0, 3).join(" | ").slice(0, 400);
const only = process.argv[2];
for (const kind of [1, 2]) for (const [name, dir] of Object.entries(setup)) for (const engine of ["powershell.exe", "pwsh.exe"]) {
  if (only !== "install") for (const harness of ["claude", "codex"]) {
    const root = mkdtempSync(join(BASE, "run-")), home = join(root, "home"); mkdirSync(home);
    const env = { ...isolatedEnv(home), CLAUDE_CONFIG_DIR: join(home, "claude"), SKILL_HEAVEN_PLUGIN_HOME: join(home, "plugin"), SKILL_HEAVEN_ARCHIVE_URL: join(dir, "source.zip") };
    mkdirSync(env.CODEX_HOME);
    const ps = (...args) => run(engine, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", join(dir, "install-agent-plugin.ps1"), ...args], env, folder(kind, root));
    const listed = () => run(harness, ["plugin", "list", "--json"], env, home).stdout.includes("skill-heaven@gaia-skill-heaven");
    const install = ps("-Profile", "full", "-Harness", harness, "-Register"), yes = listed();
    const again = install.status === 0 ? ps("-Register") : install;
    const remove = ps("-Uninstall", "-Register"), gone = !listed() && !existsSync(env.SKILL_HEAVEN_PLUGIN_HOME);
    const ok = install.status === 0 && yes && again.status === 0 && remove.status === 0 && gone;
    say(`${name} ${harness} ${engine} folder ${kind}`, ok ? "PASS" : "FAIL", `install=${install.status} listed=${yes} again=${again.status} uninstall=${remove.status} gone=${gone}`, ok || kind === 2 ? "" : tail(install));
  }
  if (only !== "agent") {
    const root = mkdtempSync(join(BASE, "run-")), home = join(root, "home"), local = join(home, ".local", "bin"); mkdirSync(local, { recursive: true });
    const env = { ...isolatedEnv(home), CLAUDE_CONFIG_DIR: join(home, "claude"), SKILL_HEAVEN_HOME: join(home, "doors"), SKILL_HEAVEN_ARCHIVE_URL: join(dir, "source.zip"), CI: "1" };
    for (const key of Object.keys(env)) if (key.toUpperCase() === "PATH") { env.PATH = `${local};${env[key]}`; if (key !== "PATH") delete env[key]; }
    const ps = (file) => run(engine, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", file], env, folder(kind, root));
    const install = ps(join(dir, "install.ps1")), found = /claude: yes/.test(install.stdout), codex = /codex: yes/.test(install.stdout);
    const remove = install.status === 0 ? ps(join(env.SKILL_HEAVEN_HOME, "uninstall.ps1")) : install;
    const ok = install.status === 0 && found && codex && remove.status === 0;
    say(`${name} doors ${engine} folder ${kind}`, ok ? "PASS" : "FAIL", `install=${install.status} claude=${found} codex=${codex} uninstall=${remove.status}`, ok || kind === 2 ? "" : tail(install));
  }
}
