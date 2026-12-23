import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HARNESS_PATHS, type HarnessPath } from "../packages/status/src/compat.js";
import { planProfile, planSwitch, type Plan, type PlanPaths } from "../packages/status/src/install-plan.js";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const GENERATED_INSTALLER = join(REPO, "scripts/install-profile.mjs");
const SENTINEL = "user config must remain byte-for-byte unchanged\n";
const WINDOWS = process.platform === "win32";
// Stops a hung installer. One run averages about 6 s on a GitHub Windows runner; one has gone past 30 s.
const HANG_MS = WINDOWS ? 90_000 : 30_000;
let root: string;

/** Stub hosts first. Windows cannot symlink `node` and `git` in, so their folders follow, with PowerShell's. */
function sandboxPath(bin: string): string {
  if (!WINDOWS) return bin;
  const system = join(process.env.SystemRoot ?? "C:\\Windows", "System32");
  const git = spawnSync("where.exe", ["git"], { encoding: "utf8" }).stdout.split(/\r?\n/)[0]!;
  return [bin, dirname(process.execPath), dirname(git), system, join(system, "WindowsPowerShell", "v1.0")].join(delimiter);
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "sh-profile-lifecycle-"));
});
afterAll(() => rmSync(root, { recursive: true, force: true }), 30_000);

type RunResult = { status: number | null; stdout: string; stderr: string; home: string; log: string; marker: string; paths: PlanPaths };

function makeSandbox(label: string, harnesses: readonly HarnessPath[], seedCore = true): RunResult {
  // Git for Windows cannot work in a folder of about 244 characters or more.
  const dir = mkdtempSync(join(root, `${WINDOWS ? label.slice(0, 8) : label}-`));
  const bin = join(dir, "sealed PATH");
  const marker = join(dir, "SHELL_INJECTION_RAN");
  // A Windows name cannot hold the colon in the marker's path. PowerShell runs `ni` in this name
  // when the path is unquoted, badly quoted or evaluated; the `#` hides what follows from its parser.
  const home = join(dir, WINDOWS ? "user home ; ni INJECTED ; # '; ni INJECTED ; #" : `user home 'quoted' ; touch ${marker} ; echo '`);
  const installHome = join(home, "local data", "Skill Heaven's install");
  const userConfig = join(home, ".config", "agent", "settings.json");
  const log = join(dir, "host argv.jsonl");
  mkdirSync(bin, { recursive: true });
  mkdirSync(dirname(userConfig), { recursive: true });
  writeFileSync(userConfig, SENTINEL);
  writeFileSync(log, "");
  if (!WINDOWS) {
    const git = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
    symlinkSync(git, join(bin, "git"));
    symlinkSync(process.execPath, join(bin, "node"));
  }

  const binaries = new Set<string>();
  for (const harness of harnesses) {
    for (const profile of ["core", "full"] as const) {
      const plan = planProfile(harness, profile, "register");
      if (plan.kind === "steps") {
        for (const step of plan.steps) {
          const argv = (step as typeof step & { argv?: readonly string[] }).argv;
          if (argv?.[0]) {
            if (argv[0].includes("/")) throw new Error(`refusing real host executable in test sandbox: ${argv[0]}`);
            binaries.add(argv[0]);
          }
        }
      }
    }
  }
  // Fake host commands use argv, never shell parsing. A selected failure allows
  // the failed-registration receipt path to be asserted deterministically.
  for (const executable of binaries) {
    if (executable.includes("/")) continue;
    if (WINDOWS) writeFileSync(join(bin, `${executable}.cmd`), `@"${process.execPath}" "%~dp0${executable}.cjs" %*\r\n`);
    writeFileSync(join(bin, WINDOWS ? `${executable}.cjs` : executable), `#!/usr/bin/env node\nconst fs=require('node:fs');\nif(process.argv.includes('--json')){const f=process.env[process.argv.includes('marketplace')?'FAKE_MARKETPLACES':'FAKE_PLUGINS']||'[]';{if(f==='FAIL'){process.stderr.write('failed to load marketplace(s)');process.exit(1);}const done=fs.readFileSync(process.env.HOST_ARGV_LOG,'utf8');const v=JSON.parse(f);process.stdout.write(JSON.stringify(Array.isArray(v)?v.filter(r=>!r.id||!done.includes('"uninstall","'+r.id+'"')):v));}process.exit(0);}\nconst row={exe:${JSON.stringify(executable)},argv:process.argv.slice(2)};\nfs.appendFileSync(process.env.HOST_ARGV_LOG,JSON.stringify(row)+'\\n');\nconst n=fs.readFileSync(process.env.HOST_ARGV_LOG,'utf8').trim().split('\\n').length;\nprocess.exit(process.env.FAIL_HOST==='${executable}'||Number(process.env.FAIL_STEP)===n?73:0);\n`, { mode: 0o755 });
  }

  const paths: PlanPaths = {
    pluginDir: join(installHome, "marketplace", "plugins", "skill-heaven"),
    consoleDir: join(installHome, "marketplace", "plugins", "skill-heaven-console"),
    marketplaceDir: join(installHome, "marketplace"),
  };
  const env = {
    ...process.env,
    PATH: sandboxPath(bin),
    HOME: home,
    USERPROFILE: home,
    HOST_ARGV_LOG: log,
    SKILL_HEAVEN_PLUGIN_HOME: installHome,
  };
  const invoke = (args: string[], failHost?: string) => spawnSync(process.execPath, [GENERATED_INSTALLER, "--source", REPO, "--home", installHome, ...args], {
    cwd: REPO,
    encoding: "utf8",
    env: { ...env, ...(failHost ? { FAIL_HOST: failHost } : {}) },
    timeout: HANG_MS,
  });
  // A fresh Core registration is the initial run; callers continue from the
  // same isolated installation and can inspect the real generated receipt.
  const first = harnesses[0];
  const core = first && seedCore ? invoke(["--profile", "core", "--harness", first.id, "--register"]) : { status: 0, stdout: "", stderr: "" };
  return { status: core.status, stdout: core.stdout, stderr: core.stderr, home: installHome, log, marker, paths };
}

function call(result: RunResult, args: string[], failHost?: string, extraEnv: Record<string, string> = {}) {
  const bin = dirname(result.log);
  const env = { ...process.env, PATH: sandboxPath(join(bin, "sealed PATH")), HOME: dirname(dirname(result.home)), HOST_ARGV_LOG: result.log, SKILL_HEAVEN_PLUGIN_HOME: result.home, ...(failHost ? { FAIL_HOST: failHost } : {}), ...extraEnv };
  const done = spawnSync(process.execPath, [GENERATED_INSTALLER, "--source", REPO, "--home", result.home, ...args], { cwd: REPO, encoding: "utf8", env, timeout: HANG_MS });
  // The command hidden in the folder name would leave its file where the installer runs (Windows) or in the sandbox.
  expect(existsSync(result.marker) || existsSync(join(REPO, "INJECTED"))).toBe(false);
  return done;
}
function receipt(home: string): { profile: string; harness: string | null; registered: boolean; incomplete?: boolean } {
  return JSON.parse(readFileSync(join(home, "profile.json"), "utf8"));
}
function expectRegistered(output: string, steps: readonly { run: string }[]) {
  expect(output).toContain("--register completed:");
  expect(output).not.toContain("No harness was installed or reconfigured.");
  const completed = output.split("--register completed:")[1]!.split("\n\n")[0]!;
  const actualRuns = completed.split("\n").map(line => line.trim().replace(/^ok\s+/, "")).filter(Boolean);
  expect(actualRuns).toEqual(steps.length > 0 ? steps.map(step => step.run) : ["(no host commands were required)"]);
}
function lines(log: string): Array<{ exe: string; argv: string[] }> {
  const raw = readFileSync(log, "utf8").trim();
  return raw ? raw.split("\n").map((line) => JSON.parse(line)) : [];
}
function installPaths(home: string): PlanPaths {
  return { pluginDir: join(home, "marketplace", "plugins", "skill-heaven"), consoleDir: join(home, "marketplace", "plugins", "skill-heaven-console"), marketplaceDir: join(home, "marketplace") };
}
function planned(harness: HarnessPath, profile: "core" | "full", op: "register" | "update" | "remove", paths: PlanPaths): Array<{ exe: string; argv: string[] }> {
  const plan: Plan = planProfile(harness, profile, op, paths);
  if (plan.kind === "blocked") throw new Error(`fixture requests blocked plan: ${harness.id} ${profile}: ${plan.reason}`);
  return plan.steps.map((step) => {
    const argv = (step as typeof step & { argv?: readonly string[] }).argv;
    if (!argv?.length) throw new Error(`canonical plan lacks argv for ${harness.id} ${step.run}`);
    return { exe: argv[0]!, argv: [...argv.slice(1).map((part) => part
      .replaceAll("{{PLUGIN_DIR}}", paths.pluginDir)
      .replaceAll("{{CONSOLE_DIR}}", paths.consoleDir)
      .replaceAll("{{MARKETPLACE_DIR}}", paths.marketplaceDir))] };
  });
}
function switched(h: HarnessPath, from: "core" | "full", to: "core" | "full", paths: PlanPaths) {
  const p = planSwitch(h, from, to, paths);
  if (p.kind === "blocked") throw new Error(p.reason);
  return p.steps.map(s => {
    const argv = s.argv!.map(v => v.replaceAll("{{PLUGIN_DIR}}", paths.pluginDir).replaceAll("{{CONSOLE_DIR}}", paths.consoleDir).replaceAll("{{MARKETPLACE_DIR}}", paths.marketplaceDir));
    return { exe: argv[0]!, argv: argv.slice(1) };
  });
}

const lifecycleHarnesses = HARNESS_PATHS.filter((h) => h.id !== "other");

// The stub host binaries are POSIX sh scripts reached through symlinks. Registration
// on Windows (claude.cmd / claude.exe) is covered by test/windows-installer.test.ts.
describe.skipIf(process.platform === "win32")("generated installer Core/Full lifecycle conformance (needs a POSIX sh)", () => {
  it.each(lifecycleHarnesses.map((h) => [h.name, h] as const))("keeps Core intact across the %s lifecycle", (_name, harness) => {
    const result = makeSandbox(`lifecycle-${harness.id}`, [harness]);
    expect(result.status, result.stderr).toBe(0);
    expect(receipt(result.home)).toMatchObject({ profile: "core", harness: harness.id, registered: true, incomplete: false });
    expect(existsSync(result.paths.pluginDir)).toBe(true);
    expect(existsSync(result.paths.consoleDir)).toBe(false);

    // Repeating Core uses the canonical update operation rather than adding a
    // second registration. The install helper owns only the console on switches.
    const beforeCoreUpdate = lines(result.log).length;
    const coreUpdate = planned(harness, "core", "update", result.paths);
    const repeatedCore = call(result, ["--profile", "core", "--harness", harness.id, "--register"]);
    expect(repeatedCore.status, repeatedCore.stderr).toBe(0);
    const coreUpdatePlan = planProfile(harness, "core", "update", result.paths);
    if (coreUpdatePlan.kind !== "steps") throw new Error("Core update unexpectedly blocked");
    expectRegistered(repeatedCore.stdout, coreUpdatePlan.steps);
    expect(lines(result.log).slice(beforeCoreUpdate)).toEqual(coreUpdate);
    expect(receipt(result.home)).toMatchObject({ profile: "core", registered: true, incomplete: false });

    const fullPlan = planProfile(harness, "full", "register", result.paths);
    if (fullPlan.kind === "blocked") {
      const before = lines(result.log).length;
      expect(call(result, ["--profile", "full", "--register"]).status).not.toBe(0);
      expect(lines(result.log)).toHaveLength(before);
      expect(receipt(result.home)).toMatchObject({ profile: "core", registered: true, incomplete: false });
      expect(call(result, ["--uninstall", "--register"]).status).toBe(0);
      expect(lines(result.log).slice(before)).toEqual(planned(harness, "core", "remove", result.paths));
      return;
    }
    const beforeUp = lines(result.log).length;
    const toFull = call(result, ["--profile", "full", "--harness", harness.id, "--register"]);
    expect(toFull.status, toFull.stderr).toBe(0);
    const upSteps = planSwitch(harness, "core", "full", result.paths);
    if (upSteps.kind !== "steps") throw new Error("Core → Full unexpectedly blocked");
    expectRegistered(toFull.stdout, upSteps.steps);
    expect(toFull.stdout).not.toContain("Then add the console (Core + Console):");
    expect(lines(result.log).slice(beforeUp)).toEqual(switched(harness, "core", "full", result.paths));
    expect(receipt(result.home)).toMatchObject({ profile: "full", registered: true, incomplete: false });
    expect(existsSync(result.paths.pluginDir)).toBe(true);
    expect(existsSync(result.paths.consoleDir)).toBe(true);
    const marketplace = JSON.parse(readFileSync(join(result.paths.marketplaceDir, ".claude-plugin", "marketplace.json"), "utf8"));
    expect(marketplace.plugins.some((p: { source: string }) => p.source === "./plugins/skill-heaven")).toBe(true);
    expect(marketplace.plugins.some((p: { source: string }) => p.source === "./plugins/skill-heaven-console")).toBe(true);

    const beforeFullUpdate = lines(result.log).length;
    const fullUpdate = planned(harness, "full", "update", result.paths);
    const repeatedFull = call(result, ["--profile", "full", "--harness", harness.id, "--register"]);
    expect(repeatedFull.status, repeatedFull.stderr).toBe(0);
    const fullUpdatePlan = planProfile(harness, "full", "update", result.paths);
    if (fullUpdatePlan.kind !== "steps") throw new Error("Full update unexpectedly blocked");
    expectRegistered(repeatedFull.stdout, fullUpdatePlan.steps);
    expect(lines(result.log).slice(beforeFullUpdate)).toEqual(fullUpdate);
    const beforeDown = lines(result.log).length;
    const toCore = call(result, ["--profile", "core", "--harness", harness.id, "--register"]);
    expect(toCore.status, toCore.stderr).toBe(0);
    const downSteps = planSwitch(harness, "full", "core", result.paths);
    if (downSteps.kind !== "steps") throw new Error("Full → Core unexpectedly blocked");
    expectRegistered(toCore.stdout, downSteps.steps);
    expect(toCore.stdout).not.toContain("You asked for Core and had Core + Console");
    expect(lines(result.log).slice(beforeDown)).toEqual(switched(harness, "full", "core", result.paths));
    expect(receipt(result.home)).toMatchObject({ profile: "core", registered: true, incomplete: false });
    expect(existsSync(result.paths.pluginDir)).toBe(true);
    expect(existsSync(result.paths.consoleDir)).toBe(false);
    const coreToFull = planSwitch(harness, "core", "full", result.paths);
    const fullToCore = planSwitch(harness, "full", "core", result.paths);
    if (coreToFull.kind === "blocked" || fullToCore.kind === "blocked") throw new Error(`profile switch unexpectedly blocked for ${harness.id}`);
    expect(coreToFull.steps.every((s) => s.piece === "console")).toBe(true);
    expect(fullToCore.steps.every((s) => s.piece === "console")).toBe(true);

    const beforeUninstall = lines(result.log).length;
    const removePlan = planned(harness, "core", "remove", result.paths);
    const uninstall = call(result, ["--uninstall", "--register"]);
    expect(uninstall.status, uninstall.stderr).toBe(0);
    expect(existsSync(result.home)).toBe(false);
    const afterUninstall = lines(result.log).slice(beforeUninstall);
    expect(afterUninstall).toEqual(removePlan);
  }, 120_000);

  it.each(lifecycleHarnesses.map((h) => [h.name, h] as const))("supports a fresh Full install on %s", (_name, harness) => {
    const result = makeSandbox(`fresh-full-${harness.id}`, [harness], false);
    const installed = call(result, ["--profile", "full", "--harness", harness.id, "--register"]);
    if (harness.consolePiece === null) {
      expect(installed.status).not.toBe(0); expect(existsSync(result.home)).toBe(false); expect(lines(result.log)).toEqual([]); return;
    }
    expect(installed.status, installed.stderr).toBe(0);
    expect(receipt(result.home)).toMatchObject({ profile: "full", harness: harness.id, registered: true, incomplete: false });
    expect(existsSync(result.paths.pluginDir)).toBe(true);
    expect(existsSync(result.paths.consoleDir)).toBe(true);
  }, 120_000);

  it("clones the Full marketplace with real payload files and independent child Git roots", () => {
    const h = HARNESS_PATHS.find(h => h.id === "pi")!;
    const r = makeSandbox("marketplace-git-root", [h], false);
    const staged = call(r, ["--profile", "full", "--harness", h.id]);
    expect(staged.status, staged.stderr).toBe(0);
    expect(lines(r.log)).toEqual([]);
    const env = { ...process.env };
    for (const key of Object.keys(env)) if (key.startsWith("GIT_")) delete env[key];
    env.GIT_CONFIG_NOSYSTEM = "1";
    env.GIT_CONFIG_GLOBAL = env.GIT_CONFIG_SYSTEM = process.platform === "win32" ? "NUL" : "/dev/null";
    const git = (args: string[]) => {
      const run = spawnSync(join(dirname(r.log), "sealed PATH", "git"), args, { env, encoding: "utf8", timeout: HANG_MS });
      expect(run.status, run.stderr).toBe(0);
      return run.stdout;
    };
    const tree = git(["-C", r.paths.marketplaceDir, "ls-tree", "-r", "HEAD"]);
    expect(tree).not.toMatch(/^160000 /m);
    expect(tree).toContain("plugins/skill-heaven/plugin.json");
    expect(tree).toContain("plugins/skill-heaven-console/extensions/console.mjs");
    const clone = join(dirname(r.log), "marketplace clone 'quoted'");
    git(["clone", "--quiet", "--no-local", r.paths.marketplaceDir, clone]);
    for (const file of [".claude-plugin/marketplace.json", "plugins/skill-heaven/plugin.json", "plugins/skill-heaven/mcp/skill-summon.mjs", "plugins/skill-heaven-console/package.json", "plugins/skill-heaven-console/extensions/console.mjs"]) {
      expect(readFileSync(join(clone, file))).toEqual(readFileSync(join(r.paths.marketplaceDir, file)));
    }
    expect(existsSync(join(clone, "plugins", "skill-heaven", ".git"))).toBe(false);
    expect(existsSync(join(clone, "plugins", "skill-heaven-console", ".git"))).toBe(false);
    // Nested sources remain clonable by file:// clients independently of the
    // outer marketplace, without requiring submodule setup or network access.
    for (const [label, source, payload] of [["core", r.paths.pluginDir, "plugin.json"], ["console", r.paths.consoleDir, "extensions/console.mjs"]]) {
      expect(realpathSync(git(["-C", source!, "rev-parse", "--show-toplevel"]).trim())).toBe(realpathSync(source!));
      const child = join(dirname(r.log), `${label} standalone clone`);
      git(["clone", "--quiet", "--no-local", source!, child]);
      expect(readFileSync(join(child, payload!))).toEqual(readFileSync(join(source!, payload!)));
    }
  });

  it("does not mark a failed host registration successful", () => {
    const harness = lifecycleHarnesses[0]!;
    const plan = planProfile(harness, "core", "register");
    if (plan.kind !== "steps") throw new Error("Core unexpectedly blocked");
    const argv = (plan.steps[0] as typeof plan.steps[number] & { argv?: readonly string[] }).argv;
    if (!argv?.[0]) throw new Error("canonical Core plan has no safe argv");
    const result = makeSandbox("failed-registration", [harness], false);
    const failed = call(result, ["--profile", "core", "--harness", harness.id, "--register"], argv[0]);
    expect(failed.status).not.toBe(0);
    expect(receipt(result.home)).toMatchObject({ registered: false, incomplete: true });
  }, 60_000);

  it.each([1, 2])("checkpoints a registration failure at step %s and resumes only unfinished steps", (failStep) => {
    const h = HARNESS_PATHS.find(h => h.id === "codex")!;
    const r = makeSandbox(`checkpoint-register-${failStep}`, [h], false);
    const expected = planned(h, "full", "register", r.paths);
    const failed = call(r, ["--profile", "full", "--harness", h.id, "--register"], undefined, { FAIL_STEP: String(failStep) });
    expect(failed.status).not.toBe(0);
    expect(lines(r.log)).toEqual(expected.slice(0, failStep));
    const saved = JSON.parse(readFileSync(join(r.home, "profile.json"), "utf8"));
    expect(saved.transaction.operation).toBe("register");
    expect(saved.transaction.previousProfile).toBe(null);
    expect(saved.transaction.completed).toEqual(saved.transaction.steps.slice(0, failStep - 1));
    const before = lines(r.log).length;
    expect(call(r, ["--profile", "core", "--register"]).status).not.toBe(0);
    expect(call(r, ["--harness", "pi", "--register"]).status).not.toBe(0);
    expect(lines(r.log)).toHaveLength(before);
    expect(existsSync(r.paths.consoleDir)).toBe(true);
    const retry = call(r, ["--register", "--source", join(root, "missing-source")]);
    expect(retry.status, retry.stderr).toBe(0);
    const canonical = planProfile(h, "full", "register", r.paths);
    if (canonical.kind !== "steps") throw new Error("Full registration unexpectedly blocked");
    expectRegistered(retry.stdout, canonical.steps);
    expect(lines(r.log).slice(before)).toEqual(expected.slice(failStep - 1));
    expect(receipt(r.home)).toMatchObject({ profile: "full", registered: true, incomplete: false });
  });

  it("keeps --quiet output when a registration checkpoint resumes", () => {
    const h = HARNESS_PATHS.find(h => h.id === "codex")!;
    const r = makeSandbox("checkpoint-register-quiet", [h], false);
    expect(call(r, ["--profile", "full", "--harness", h.id, "--register"], undefined, { FAIL_STEP: "1" }).status).not.toBe(0);
    const retry = call(r, ["--register", "--quiet"]);
    expect(retry.status, retry.stderr).toBe(0);
    expect(retry.stdout.trim().split("\n")).toEqual([r.paths.pluginDir, r.paths.marketplaceDir]);
    expect(receipt(r.home)).toMatchObject({ profile: "full", harness: h.id, registered: true, incomplete: false });
  });

  it("resumes an incomplete update, not a registration plan", () => {
    const h = HARNESS_PATHS.find(h => h.id === "codex")!;
    const r = makeSandbox("checkpoint-update", [h]);
    const before = lines(r.log).length;
    const expected = planned(h, "core", "update", r.paths);
    expect(call(r, ["--register"], undefined, { FAIL_STEP: String(before + 2) }).status).not.toBe(0);
    const n = lines(r.log).length;
    const retry = call(r, ["--register"]);
    expect(retry.status, retry.stderr).toBe(0);
    const canonical = planProfile(h, "core", "update", r.paths);
    if (canonical.kind !== "steps") throw new Error("Core update unexpectedly blocked");
    expectRegistered(retry.stdout, canonical.steps);
    expect(lines(r.log).slice(n)).toEqual(expected.slice(1));
  });

  it("finishes a partial uninstall on a host that cannot be queried, names the unconfirmed step and exits non-zero", () => {
    const h = HARNESS_PATHS.find(h => h.id === "pi")!;
    const r = makeSandbox("checkpoint-remove", [h], false);
    expect(call(r, ["--profile", "full", "--harness", h.id, "--register"]).status).toBe(0);
    const before = lines(r.log).length;
    const expected = planned(h, "full", "remove", r.paths);
    const result = call(r, ["--uninstall", "--register"], undefined, { FAIL_STEP: String(before + 2) });
    expect(result.status).not.toBe(0);
    expect(lines(r.log).slice(before)).toEqual(expected);
    expect(result.stderr).toContain("could not confirm");
    expect(result.stderr).toMatch(/pi remove .*marketplace.plugins.skill-heaven/);
    expect(result.stdout).not.toContain("registrations were removed");
    expect(existsSync(r.home)).toBe(false);
  });

  it("does not remove host registrations on stage-only downgrade or uninstall", () => {
    const h = HARNESS_PATHS.find(h => h.id === "pi")!;
    const r = makeSandbox("stage-only", [h], false);
    expect(call(r, ["--profile", "full", "--harness", h.id]).status).toBe(0);
    expect(call(r, ["--profile", "core", "--register"]).status).toBe(0);
    expect(lines(r.log)).toEqual(planned(h, "core", "register", r.paths));
    const downgrade = makeSandbox("stage-only-downgrade", [h], false);
    expect(call(downgrade, ["--profile", "full", "--harness", h.id]).status).toBe(0);
    const stagedDowngrade = call(downgrade, ["--profile", "core"]);
    expect(stagedDowngrade.status).toBe(0);
    expect(stagedDowngrade.stdout).toContain("No harness was installed or reconfigured.");
    expect(stagedDowngrade.stdout).toContain("You asked for Core and had Core + Console. Remove only the console:");
    expect(stagedDowngrade.stdout).not.toContain("--register completed:");
    expect(lines(downgrade.log)).toEqual([]);
    const stage = makeSandbox("stage-only-uninstall", [h], false);
    expect(call(stage, ["--profile", "full", "--harness", h.id]).status).toBe(0);
    expect(call(stage, ["--uninstall", "--register"]).status).toBe(0);
    expect(lines(stage.log)).toEqual([]);
  });

  it("preserves receipt defaults and upgrades a legacy marked Core artifact", () => {
    const h = HARNESS_PATHS.find(h => h.id === "pi")!;
    const r = makeSandbox("legacy", [h], false);
    expect(call(r, []).status).toBe(0);
    rmSync(join(r.home, "profile.json"));
    expect(call(r, ["--harness", h.id, "--register"]).status).toBe(0);
    const before = lines(r.log).length;
    expect(call(r, ["--register"]).status).toBe(0);
    expect(receipt(r.home)).toMatchObject({ profile: "core", harness: h.id, registered: true });
    expect(lines(r.log).slice(before)).toEqual(planned(h, "core", "update", r.paths));
    expect(call(r, ["--harness", "codex", "--uninstall", "--register"]).status).not.toBe(0);
  });

  it("refuses drifted or malformed checkpoints without executing stored argv", () => {
    const h = HARNESS_PATHS.find(h => h.id === "codex")!;
    const r = makeSandbox("contract-drift", [h], false);
    expect(call(r, ["--harness", h.id, "--register"], undefined, { FAIL_STEP: "2" }).status).not.toBe(0);
    const file = join(r.home, "profile.json");
    const original = JSON.parse(readFileSync(file, "utf8"));
    const before = lines(r.log).length;
    for (const mutate of [
      (r: typeof original) => { r.transaction.steps[1] = JSON.stringify({ argv: ["node", "--evil"] }); },
      (r: typeof original) => { r.transaction.completed = ["not-canonical"]; },
      (r: typeof original) => { delete r.transaction; },
      (r: typeof original) => { r.transaction.pending = r.transaction.steps[1]; },
    ]) {
      const changed = structuredClone(original); mutate(changed); writeFileSync(file, JSON.stringify(changed));
      const retry = call(r, ["--register"]);
      expect(retry.status).not.toBe(0);
      expect(lines(r.log)).toHaveLength(before);
      expect(existsSync(r.paths.pluginDir)).toBe(true);
    }
  });

  it.each(["stage", "rename"])("keeps old sources and recovery receipt safe after a downgrade %s failure", (fault) => {
    const h = HARNESS_PATHS.find(h => h.id === "pi")!;
    const r = makeSandbox(`downgrade-${fault}`, [h], false);
    expect(call(r, ["--profile", "full", "--harness", h.id, "--register"]).status).toBe(0);
    const before = lines(r.log).length;
    // Inject filesystem failures in the child only; never add production fault knobs.
    const preload = join(dirname(r.log), "fault.cjs");
    writeFileSync(preload, `const fs=require('node:fs');
const rename=fs.renameSync, copy=fs.cpSync;
fs.renameSync=function(a,b,...args){if(process.env.TEST_FAULT==='rename'&&a.endsWith('/install')&&b===process.env.SKILL_HEAVEN_PLUGIN_HOME)throw new Error('synthetic rename failure');return rename(a,b,...args)};
fs.cpSync=function(a,b,...args){if(process.env.TEST_FAULT==='stage'&&b.endsWith('/install-profile.mjs'))throw new Error('synthetic staging failure');return copy(a,b,...args)};
require('node:module').syncBuiltinESMExports();`);
    const failed = call(r, ["--profile", "core", "--register"], undefined, { NODE_OPTIONS: `--require ${JSON.stringify(preload)}`, TEST_FAULT: fault });
    expect(failed.status).not.toBe(0);
    expect(existsSync(r.paths.pluginDir)).toBe(true);
    expect(existsSync(r.paths.consoleDir)).toBe(true);
    expect(receipt(r.home).profile).toBe("full");
    const expected = switched(h, "full", "core", r.paths);
    expect(lines(r.log).slice(before)).toEqual(fault === "rename" ? expected : []);
    if (fault === "rename") {
      const t = JSON.parse(readFileSync(join(r.home, "profile.json"), "utf8")).transaction;
      expect(t.staged).toBe(false); expect(t.completed).toEqual(t.steps);
    }
    const n = lines(r.log).length;
    const retry = call(r, ["--profile", "core", "--register"]);
    expect(retry.status, retry.stderr).toBe(0);
    expect(lines(r.log).slice(n)).toEqual(fault === "rename" ? [] : expected);
    expect(receipt(r.home)).toMatchObject({ profile: "core", registered: true, incomplete: false });
    expect(existsSync(r.paths.consoleDir)).toBe(false);
  });

  it("resumes a failed Core → Full switch without touching Core", () => {
    const h = HARNESS_PATHS.find(h => h.id === "pi")!;
    const r = makeSandbox("upgrade-host-failure", [h]);
    const before = lines(r.log).length;
    expect(call(r, ["--profile", "full", "--register"], "pi").status).not.toBe(0);
    expect(lines(r.log).slice(before)).toEqual(switched(h, "core", "full", r.paths));
    const t = JSON.parse(readFileSync(join(r.home, "profile.json"), "utf8")).transaction;
    expect(t).toMatchObject({ operation: "switch", previousProfile: "core", target: "full", completed: [] });
    const n = lines(r.log).length;
    const retry = call(r, ["--register"]);
    expect(retry.status, retry.stderr).toBe(0);
    const canonical = planSwitch(h, "core", "full", r.paths);
    if (canonical.kind !== "steps") throw new Error("Core → Full unexpectedly blocked");
    expectRegistered(retry.stdout, canonical.steps);
    expect(lines(r.log).slice(n)).toEqual(switched(h, "core", "full", r.paths));
  });

  it("retains the console and checkpoint after failed downgrade removal", () => {
    const h = HARNESS_PATHS.find(h => h.id === "pi")!;
    const r = makeSandbox("downgrade-host-failure", [h], false);
    expect(call(r, ["--profile", "full", "--harness", h.id, "--register"]).status).toBe(0);
    expect(call(r, ["--profile", "core", "--register"], "pi").status).not.toBe(0);
    expect(existsSync(r.paths.consoleDir)).toBe(true);
    expect(receipt(r.home)).toMatchObject({ profile: "full", registered: true, incomplete: true });
    const before = lines(r.log).length;
    const retry = call(r, ["--register"]);
    expect(retry.status, retry.stderr).toBe(0);
    const canonical = planSwitch(h, "full", "core", r.paths);
    if (canonical.kind !== "steps") throw new Error("Full → Core unexpectedly blocked");
    expectRegistered(retry.stdout, canonical.steps);
    expect(lines(r.log).slice(before)).toEqual(switched(h, "full", "core", r.paths));
  });

  it("fails closed for an unknown harness without creating or changing an install", () => {
    const result = makeSandbox("unknown-harness", [], false);
    expect(result.status).toBe(0);
    rmSync(result.home, { recursive: true, force: true });
    const failed = call(result, ["--profile", "full", "--harness", "mystery-client", "--register"]);
    expect(failed.status).not.toBe(0);
    expect(existsSync(result.home)).toBe(false);
    expect(lines(result.log)).toEqual([]);
  });

  it("keeps paths with spaces and quotes as argv data, not shell syntax", () => {
    const harness = lifecycleHarnesses[0]!;
    const result = makeSandbox("quoted-path", [harness]);
    const marker = result.marker;
    const full = call(result, ["--profile", "full", "--harness", harness.id, "--register"]);
    expect(full.status, full.stderr).toBe(0);
    expect(existsSync(marker)).toBe(false);
    const plan = planned(harness, "full", "register", result.paths);
    const calls = lines(result.log);
    for (const step of plan) {
      expect(calls.some((row) => row.exe === step.exe && JSON.stringify(row.argv) === JSON.stringify(step.argv))).toBe(true);
    }
    expect(readFileSync(join(dirname(dirname(result.home)), ".config", "agent", "settings.json"), "utf8")).toBe(SENTINEL);
  }, 60_000);

  it("never installs harness binaries or replaces user configuration", () => {
    for (const harness of lifecycleHarnesses) {
      const result = makeSandbox(`no-host-install-${harness.id}`, [harness]);
      expect(result.status, result.stderr).toBe(0);
      const home = dirname(dirname(result.home));
      expect(readFileSync(join(home, ".config", "agent", "settings.json"), "utf8")).toBe(SENTINEL);
      expect(existsSync(join(result.home, "bin"))).toBe(false);
      expect(existsSync(join(home, harness.bin ?? "not-a-harness"))).toBe(false);
      expect(readdirSync(dirname(result.home))).not.toContain(harness.bin);
    }
  }, 120_000);
});

// #34: claude `plugin uninstall` deletes stored options; a marketplace left
// behind points at a deleted folder (and breaks `codex plugin list`).
describe("re-runs keep host options and uninstall cleans up its marketplace", () => {
  const claude = HARNESS_PATHS.find((h) => h.id === "claude")!;
  const codex = HARNESS_PATHS.find((h) => h.id === "codex")!;
  const CORE = "skill-heaven@gaia-skill-heaven";
  const CONSOLE = "skill-heaven-console@gaia-skill-heaven";
  const flat = (log: string) => lines(log).map((l) => `${l.exe} ${l.argv.join(" ")}`);
  const entry = (path: string) => JSON.stringify([{ name: "gaia-skill-heaven", source: "directory", path }]);
  const run = (r: RunResult, args: string[], env: Record<string, string> = {}) => {
    const result = call(r, args, undefined, env);
    expect(result.status, result.stderr).toBe(0);
    return result;
  };

  it("never uninstalls a Claude plugin on a re-run or a profile switch", () => {
    const r = makeSandbox("claude-options", [claude], false);
    run(r, ["--profile", "full", "--harness", "claude", "--register"]);
    // The path with quotes, spaces and a semicolon reaches the host as one argument.
    const added = lines(r.log).find((l) => l.argv.slice(0, 3).join(" ") === "plugin marketplace add")!.argv;
    expect(added).toHaveLength(4);
    expect(realpathSync.native(added[3]!)).toBe(realpathSync.native(r.paths.marketplaceDir));
    const before = lines(r.log).length;
    for (const profile of ["full", "core", "core", "full"]) run(r, ["--profile", profile, "--register"]);
    const after = flat(r.log).slice(before);
    expect(after.filter((c) => c.includes("uninstall"))).toEqual([]);
    expect(after).toContain(`claude plugin update ${CORE}`);
    expect(after).toContain(`claude plugin update ${CONSOLE}`);
    expect(after).toContain(`claude plugin disable --scope user ${CONSOLE}`);
  }, 120_000);

  it("removes a parked console and then the marketplace on uninstall", () => {
    const r = makeSandbox("claude-parked", [claude], false);
    run(r, ["--profile", "full", "--harness", "claude", "--register"]);
    run(r, ["--profile", "core", "--register"]);
    const before = lines(r.log).length;
    run(r, ["--uninstall", "--register"], { FAKE_MARKETPLACES: entry(r.paths.marketplaceDir), FAKE_PLUGINS: JSON.stringify([{ id: CONSOLE }]) });
    expect(flat(r.log).slice(before)).toEqual([`claude plugin uninstall ${CORE}`, `claude plugin uninstall ${CONSOLE}`, "claude plugin marketplace remove gaia-skill-heaven"]);
    expect(existsSync(r.home)).toBe(false);
  }, 120_000);

  it.each([["claude", claude], ["codex", codex]] as const)("removes only the %s marketplace entry it added", (id, h) => {
    const rows = (path: string) => h === codex
      ? JSON.stringify({ marketplaces: [{ name: "gaia-skill-heaven", root: path, marketplaceSource: { sourceType: "local", source: path } }] })
      : entry(path);
    const own = makeSandbox(`market-own-${id}`, [h]);
    run(own, ["--uninstall", "--register"], { FAKE_MARKETPLACES: rows(own.paths.marketplaceDir), FAKE_PLUGINS: "[]" });
    expect(flat(own.log).at(-1)).toBe(`${id} plugin marketplace remove gaia-skill-heaven`);

    const other = makeSandbox(`market-other-${id}`, [h]);
    run(other, ["--uninstall", "--register"], { FAKE_MARKETPLACES: rows(join(root, "somewhere-else")), FAKE_PLUGINS: "[]" });
    expect(flat(other.log).join("\n")).not.toContain("marketplace remove");

    // Another plugin of ours still served: keep the entry AND the folder it reads.
    const serving = makeSandbox(`market-serving-${id}`, [h]);
    const env = { FAKE_MARKETPLACES: rows(serving.paths.marketplaceDir), FAKE_PLUGINS: JSON.stringify([{ id: CONSOLE }]) };
    const kept = call(serving, ["--uninstall", "--register"], undefined, env);
    expect(kept.status).not.toBe(0);
    expect(kept.stderr).toContain(CONSOLE);
    expect(flat(serving.log).join("\n")).not.toContain("marketplace remove");
    expect(existsSync(serving.paths.pluginDir)).toBe(true);
    run(serving, ["--uninstall", "--register"], { ...env, FAKE_PLUGINS: "[]" });
    expect(existsSync(serving.home)).toBe(false);
  }, 120_000);

  it("restores a Claude marketplace source that registration replaced", () => {
    const url = "https://example.invalid/gaia-skill-heaven.git";
    const r = makeSandbox("market-prior", [claude], false);
    run(r, ["--profile", "core", "--harness", "claude", "--register"], { FAKE_MARKETPLACES: JSON.stringify([{ name: "gaia-skill-heaven", source: "git", url }]) });
    run(r, ["--profile", "core", "--register"], { FAKE_MARKETPLACES: entry(r.paths.marketplaceDir) });
    run(r, ["--uninstall", "--register"], { FAKE_MARKETPLACES: entry(r.paths.marketplaceDir), FAKE_PLUGINS: "[]" });
    expect(flat(r.log).slice(-2)).toEqual(["claude plugin marketplace remove gaia-skill-heaven", `claude plugin marketplace add ${url}`]);
  }, 120_000);

  it("prints grok and hermes update commands the installer itself would run", () => {
    for (const id of ["grok", "hermes"] as const) {
      const h = HARNESS_PATHS.find((h) => h.id === id)!;
      const steps = planProfile(h, "core", "update");
      if (steps.kind !== "steps") throw new Error("blocked");
      expect(h.update).toBe(`Re-run the installer, then ${steps.steps.map((s) => s.run).join(" && ")}`);
    }
  });
});

// Review of #339: a checkpoint the previous installer left behind, and every way out of one.
describe("unfinished operations and marketplace edge cases", () => {
  const claude = HARNESS_PATHS.find((h) => h.id === "claude")!;
  const codex = HARNESS_PATHS.find((h) => h.id === "codex")!;
  const CORE = "skill-heaven@gaia-skill-heaven";
  const CONSOLE = "skill-heaven-console@gaia-skill-heaven";
  const flat = (log: string) => lines(log).map((l) => `${l.exe} ${l.argv.join(" ")}`);
  const ok = (r: RunResult, args: string[], env: Record<string, string> = {}) => {
    const result = call(r, args, undefined, env);
    expect(result.status, result.stderr).toBe(0);
    return result;
  };
  const read = (r: RunResult) => JSON.parse(readFileSync(join(r.home, "profile.json"), "utf8"));
  const write = (r: RunResult, value: unknown) => writeFileSync(join(r.home, "profile.json"), JSON.stringify(value));
  // Literal copies of the step identities origin/main's installer recorded.
  const old = (piece: string, ...args: string[]) =>
    JSON.stringify({ piece, run: ["claude", "plugin", ...args].join(" "), argv: ["claude", "plugin", ...args], stdin: "" });
  const refresh = (piece: string, id: string) => [old(piece, "marketplace", "update", "gaia-skill-heaven"), old(piece, "uninstall", id), old(piece, "install", id)];
  const checkpoints = [
    { name: "core update", from: "core", to: "core", operation: "update", staged: true, steps: refresh("core", CORE) },
    { name: "full update", from: "full", to: "full", operation: "update", staged: true, steps: [...refresh("core", CORE), ...refresh("console", CONSOLE)] },
    { name: "Full to Core", from: "full", to: "core", operation: "switch", staged: false, steps: [old("console", "uninstall", CONSOLE)] },
  ] as const;
  function interrupted(c: (typeof checkpoints)[number], done: number, pending = false): RunResult {
    const r = makeSandbox(`old-${c.operation}-${c.to}-${done}-${pending}`, [claude], false);
    ok(r, ["--profile", c.from, "--harness", "claude", "--register"]);
    write(r, {
      ...read(r), profile: c.staged ? c.to : c.from, incomplete: true,
      transaction: { operation: c.operation, previousProfile: c.from, target: c.to, steps: c.steps, completed: c.steps.slice(0, done), staged: c.staged, ...(pending ? { pending: c.steps[done] } : {}) },
    });
    return r;
  }

  it.each(checkpoints)("finishes the previous installer's unfinished $name with its own steps", (c) => {
    for (const [done, pending] of [...c.steps.map((_, i) => [i, false] as const), [c.steps.length - 1, true] as const]) {
      const r = interrupted(c, done, pending);
      const before = lines(r.log).length;
      ok(r, ["--register"]);
      expect(flat(r.log).slice(before).filter((s) => s.includes("uninstall"))).toEqual([]);
      expect(read(r)).toMatchObject({ profile: c.to, registered: true, incomplete: false });
    }
  }, WINDOWS ? 400_000 : 120_000); // up to seven rounds, about 13 s each on Windows; slower at times

  it.each(checkpoints)("uninstalls out of the previous installer's unfinished $name", (c) => {
    const r = interrupted(c, c.steps.length - 1);
    ok(r, ["--uninstall", "--register"]);
    expect(existsSync(r.home)).toBe(false);
  }, 120_000);

  it("refuses an unrecognised step list, prints the way out, and never runs stored argv", () => {
    const r = interrupted(checkpoints[0], 1);
    const value = read(r);
    value.transaction.steps[2] = old("core", "evil");
    write(r, value);
    const before = lines(r.log).length;
    const refused = call(r, ["--register"]);
    expect(refused.status).not.toBe(0);
    expect(refused.stderr).toContain(WINDOWS ? "-Uninstall -Register" : "--uninstall --register");
    expect(refused.stderr).toContain("SKILL_HEAVEN_PLUGIN_HOME=");
    expect(lines(r.log)).toHaveLength(before);
    ok(r, ["--uninstall", "--register"]);
    expect(flat(r.log).join("\n")).not.toContain("evil");
    expect(existsSync(r.home)).toBe(false);
  }, 60_000);

  it("does not uninstall a plugin an unfinished registration never added", () => {
    const r = makeSandbox("abandon-register", [claude], false);
    expect(call(r, ["--harness", "claude", "--register"], undefined, { FAIL_STEP: "2" }).status).not.toBe(0);
    const before = lines(r.log).length;
    ok(r, ["--uninstall", "--register"]);
    expect(flat(r.log).slice(before).join("\n")).not.toContain("plugin uninstall");
    expect(existsSync(r.home)).toBe(false);
  }, 60_000);

  it("uninstalls when the person already removed the plugin by hand", () => {
    const r = makeSandbox("removed-by-hand", [claude]);
    ok(r, ["--uninstall", "--register"], { FAIL_STEP: String(lines(r.log).length + 1) });
    expect(existsSync(r.home)).toBe(false);
  }, 60_000);

  it.each([["claude", claude], ["codex", codex]] as const)("keeps the folder when %s cannot list marketplaces", (id, h) => {
    const r = makeSandbox(`list-fails-${id}`, [h]);
    const failed = call(r, ["--uninstall", "--register"], undefined, { FAKE_MARKETPLACES: "FAIL" });
    expect(failed.status).not.toBe(0);
    expect(failed.stderr).toContain("failed to load marketplace(s)");
    expect(existsSync(r.paths.pluginDir)).toBe(true);
    ok(r, ["--uninstall", "--register"]);
    expect(existsSync(r.home)).toBe(false);
  }, 60_000);

  it.each([
    [{ source: "git", url: "https://example.invalid/s.git", ref: "rel" }, "https://example.invalid/s.git#rel"],
    [{ source: "github", repo: "acme/skills", ref: "rel" }, "acme/skills@rel"],
    [{ source: "directory", path: "/nonexistent/old-install/marketplace" }, undefined],
  ])("records the earlier source %o as %s", (row, expected) => {
    const r = makeSandbox(`prior-${String(expected ?? "gone").replace(/\W/g, "-")}`, [claude], false);
    ok(r, ["--harness", "claude", "--register"], { FAKE_MARKETPLACES: JSON.stringify([{ name: "gaia-skill-heaven", ...row }]) });
    expect(read(r).priorMarketplace).toBe(expected);
  }, 60_000);

  it("refuses a receipt whose stored source could be read as an option", () => {
    const r = makeSandbox("bad-prior", [claude]);
    write(r, { ...read(r), priorMarketplace: "--scope=local" });
    const before = lines(r.log).length;
    expect(call(r, ["--uninstall", "--register"]).status).not.toBe(0);
    expect(lines(r.log)).toHaveLength(before);
  }, 60_000);

  it("prints a Full to Core command that still works once Core is staged, and says the console stays", () => {
    const r = makeSandbox("stage-only-park", [claude], false);
    ok(r, ["--profile", "full", "--harness", "claude"]);
    const out = ok(r, ["--profile", "core"]).stdout;
    expect(out).toContain("claude plugin disable --scope user " + CONSOLE);
    expect(out).not.toContain("plugin install " + CONSOLE);
    expect(out).toContain("claude plugin uninstall " + CONSOLE);

    const reg = makeSandbox("registered-park", [claude], false);
    ok(reg, ["--profile", "full", "--harness", "claude", "--register"]);
    const switched = ok(reg, ["--profile", "core", "--register"]).stdout;
    expect(switched).toContain("turned off, not uninstalled");
    expect(switched).toContain("claude plugin uninstall " + CONSOLE);
  }, 60_000);
});

it.runIf(WINDOWS)("says when the install folder is too deep for Git on Windows, and leaves nothing there", () => {
  const parent = join(mkdtempSync(join(root, "deep-")), "d".repeat(60), "e".repeat(60));
  const home = join(parent, "install");
  const result = spawnSync(process.execPath, [GENERATED_INSTALLER, "--source", REPO, "--home", home, "--profile", "core"], { encoding: "utf8", timeout: HANG_MS });
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain("too long for Git on Windows");
  expect(readdirSync(parent)).toEqual([]);
}, 60_000);

it.skipIf(WINDOWS)("says what git reported when the local plugin repository cannot be made", () => {
  const r = makeSandbox("git-fails", [], false);
  const git = join(dirname(r.log), "sealed PATH", "git");
  rmSync(git);
  writeFileSync(git, '#!/bin/sh\ncase "$*" in *" add "*) echo "fatal: simulated" >&2; exit 128 ;; esac\n', { mode: 0o755 });
  const result = call(r, ["--profile", "core"]);
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain("git add failed: fatal: simulated");
  expect(existsSync(r.home)).toBe(false);
});

// Review round 2 of #339: hosts with no plugin query.
describe("removals that cannot be confirmed", () => {
  const hosts = ["pi", "grok", "hermes", "agy"].map((id) => HARNESS_PATHS.find((h) => h.id === id)!);

  it.each(hosts)("$id: a finished install whose removal fails lets the person out, with the manual command", (h) => {
    const r = makeSandbox(`unconfirmed-${h.id}`, [h]);
    const result = call(r, ["--uninstall", "--register"], undefined, { FAIL_HOST: h.bin! });
    expect(result.status).not.toBe(0);
    for (const s of h.core.remove) expect(result.stderr).toContain(`${s.argv![0]} ${s.argv![1]} `);
    expect(result.stdout).not.toContain("registrations were removed");
    expect(existsSync(r.home)).toBe(false);
  }, 60_000);

  it.each(hosts)("$id: an unfinished registration whose removal fails never reports success", (h) => {
    const r = makeSandbox(`unconfirmed-unfinished-${h.id}`, [h], false);
    expect(call(r, ["--profile", "full", "--harness", h.id, "--register"], undefined, { FAIL_STEP: "2" }).status).not.toBe(0);
    const result = call(r, ["--uninstall", "--register"], undefined, { FAIL_HOST: h.bin! });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("could not confirm");
    expect(result.stdout).not.toContain("registrations were removed");
    expect(existsSync(r.home)).toBe(false);
  }, 60_000);

  it("does not describe the put-back install step as a no-op", () => {
    const claude = HARNESS_PATHS.find((h) => h.id === "claude")!;
    for (const s of [...claude.core.update, ...claude.consolePiece!.update]) expect(s.effect).not.toContain("no-op otherwise");
  });
});
