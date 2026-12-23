import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const INSTALLER = join(REPO, "install-agent-plugin.sh");
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("portable Agent Plugin installer", () => {
  it.skipIf(process.platform === "win32")("installs, updates, rolls back, and safely uninstalls one local artifact", () => {
    const root = mkdtempSync(join(tmpdir(), "skill-heaven-agent-plugin-installer-"));
    roots.push(root);
    const archiveRoot = join(root, "archive", "gaia-skill-heaven-probe");
    mkdirSync(archiveRoot, { recursive: true });
    cpSync(join(REPO, "plugins"), join(archiveRoot, "plugins"), { recursive: true });
    cpSync(join(REPO, ".claude-plugin"), join(archiveRoot, ".claude-plugin"), { recursive: true });
    cpSync(join(REPO, "scripts"), join(archiveRoot, "scripts"), { recursive: true });
    const archive = join(root, "source.tar.gz");
    execFileSync("tar", ["-czf", archive, "-C", join(root, "archive"), "gaia-skill-heaven-probe"]);

    const hooks = join(root, "hostile-hooks");
    mkdirSync(hooks);
    const preCommit = join(hooks, "pre-commit");
    writeFileSync(preCommit, "#!/bin/sh\nexit 99\n");
    chmodSync(preCommit, 0o755);
    const gitConfig = join(root, "hostile-gitconfig");
    writeFileSync(
      gitConfig,
      `[commit]\n\tgpgsign = true\n[core]\n\thooksPath = ${hooks}\n`,
    );

    const installHome = join(root, "installed");
    const installEnv = {
      ...process.env,
      HOME: join(root, "home"),
      GIT_CONFIG_GLOBAL: gitConfig,
      GIT_DIR: join(root, "wrong-git-dir"),
      SKILL_HEAVEN_PLUGIN_HOME: installHome,
      SKILL_HEAVEN_ARCHIVE_URL: `file://${archive}`,
      SKILL_HEAVEN_REF: "probe",
    };
    const output = execFileSync("sh", [INSTALLER], {
      encoding: "utf8",
      env: installEnv,
    });
    const plugin = join(installHome, "marketplace", "plugins", "skill-heaven");

    // The epilogue (see test/installer-epilogue.test.ts) names both real directories.
    expect(output).toContain(`+ ${plugin}`);
    expect(output).toContain(`+ ${join(installHome, "marketplace")}`);
    expect(output).toContain("No harness was installed or reconfigured.");
    expect(existsSync(join(plugin, "plugin.json"))).toBe(true);
    expect(existsSync(join(plugin, "mcp.json"))).toBe(true);
    expect(existsSync(join(plugin, "skills", "summon", "SKILL.md"))).toBe(true);
    expect(existsSync(join(plugin, "mcp", "skill-summon.mjs"))).toBe(true);
    expect(existsSync(join(installHome, ".skill-heaven-agent-plugin-install"))).toBe(true);

    const unrelated = join(root, "unrelated");
    mkdirSync(unrelated);
    const linkedUninstaller = join(unrelated, "uninstall.sh");
    symlinkSync(join(installHome, "uninstall.sh"), linkedUninstaller);
    expect(() => execFileSync("sh", [linkedUninstaller], { stdio: "pipe" })).toThrow();
    expect(existsSync(unrelated)).toBe(true);
    expect(existsSync(plugin)).toBe(true);

    const marketplace = JSON.parse(
      readFileSync(join(installHome, "marketplace", ".claude-plugin", "marketplace.json"), "utf8"),
    ) as { plugins: Array<{ source: string }> };
    expect(marketplace.plugins[0]?.source).toBe("./plugins/skill-heaven");
    // Every entry the local marketplace lists must exist in the artifact: the
    // repository marketplace also lists the Claude-only console, which the
    // portable artifact does not carry.
    expect(marketplace.plugins).toHaveLength(1);
    for (const entry of marketplace.plugins) {
      expect(existsSync(join(installHome, "marketplace", entry.source)), entry.source).toBe(true);
    }

    const printed = execFileSync("sh", [INSTALLER, "--print-path"], {
      encoding: "utf8",
      env: { ...process.env, SKILL_HEAVEN_PLUGIN_HOME: installHome },
    }).trim();
    expect(printed).toBe(plugin);

    const stale = join(installHome, "stale-from-previous-install");
    writeFileSync(stale, "stale");
    execFileSync("sh", [INSTALLER], { env: installEnv, stdio: "pipe" });
    expect(existsSync(stale)).toBe(false);

    const preserve = join(installHome, "preserve-on-rollback");
    writeFileSync(preserve, "previous install");
    const fakeBin = join(root, "fake-bin");
    mkdirSync(fakeBin);
    // Node now activates with renameSync. A staging Git failure must leave the
    // prior installation intact, rather than relying on an obsolete mv shim.
    const fakeGit = join(fakeBin, "git");
    writeFileSync(fakeGit, "#!/bin/sh\nexit 73\n");
    chmodSync(fakeGit, 0o755);
    expect(() =>
      execFileSync("sh", [INSTALLER], {
        env: { ...installEnv, PATH: `${fakeBin}:${process.env.PATH ?? ""}` },
        stdio: "pipe",
      }),
    ).toThrow();
    expect(readFileSync(preserve, "utf8")).toBe("previous install");
    expect(existsSync(join(plugin, "plugin.json"))).toBe(true);

    const uninstallOutput = execFileSync("sh", [INSTALLER, "--uninstall"], {
      encoding: "utf8",
      env: installEnv,
    });
    expect(uninstallOutput).toContain("Client-managed plugin copies and registrations were not removed");
    expect(existsSync(installHome)).toBe(false);
    expect(existsSync(unrelated)).toBe(true);
  }, 30_000);

  it.skipIf(process.platform === "win32")("uninstalls with the current helper when the installed one is older or an operation is unfinished", () => {
    const root = mkdtempSync(join(tmpdir(), "skill-heaven-uninstall-helper-"));
    roots.push(root);
    const archiveRoot = join(root, "archive", "gaia-skill-heaven-probe");
    mkdirSync(archiveRoot, { recursive: true });
    for (const dir of ["plugins", ".claude-plugin", "scripts"]) cpSync(join(REPO, dir), join(archiveRoot, dir), { recursive: true });
    const archive = join(root, "source.tar.gz");
    execFileSync("tar", ["-czf", archive, "-C", join(root, "archive"), "gaia-skill-heaven-probe"]);
    const installHome = join(root, "installed");
    const env = { ...process.env, HOME: join(root, "home"), SKILL_HEAVEN_PLUGIN_HOME: installHome, SKILL_HEAVEN_ARCHIVE_URL: `file://${archive}` };
    execFileSync("sh", [INSTALLER, "--quiet"], { env, stdio: "pipe" });
    // Stands in for main's helper, which refuses the checkpoint it wrote itself.
    writeFileSync(join(installHome, "install-profile.mjs"), "process.exit(9);\n");
    execFileSync("sh", [INSTALLER, "--uninstall"], { env, stdio: "pipe" });
    expect(existsSync(installHome)).toBe(false);
  }, 30_000);

  // Review round 2 of #339: the uninstall path of the bootstrap script.
  describe.skipIf(process.platform === "win32")("uninstall fallbacks", () => {
    function setup() {
      const root = mkdtempSync(join(tmpdir(), "skill-heaven-fallback-"));
      roots.push(root);
      const pack = (name: string, helper?: string) => {
        const top = join(root, name, "gaia-skill-heaven-probe");
        mkdirSync(top, { recursive: true });
        for (const dir of ["plugins", ".claude-plugin", "scripts"]) cpSync(join(REPO, dir), join(top, dir), { recursive: true });
        if (helper !== undefined) writeFileSync(join(top, "scripts", "install-profile.mjs"), helper);
        const archive = join(root, `${name}.tar.gz`);
        execFileSync("tar", ["-czf", archive, "-C", join(root, name), "gaia-skill-heaven-probe"]);
        return `file://${archive}`;
      };
      const home = join(root, "installed");
      const env: NodeJS.ProcessEnv = { ...process.env, HOME: join(root, "home"), SKILL_HEAVEN_PLUGIN_HOME: home, SKILL_HEAVEN_ARCHIVE_URL: pack("current") };
      execFileSync("sh", [INSTALLER, "--quiet"], { env, stdio: "pipe" });
      const sh = (e: NodeJS.ProcessEnv) => spawnSync("/bin/sh", [INSTALLER, "--uninstall"], { env: e, encoding: "utf8" });
      return { root, home, env, pack, sh };
    }
    const fake = (label: string) => `import { rmSync } from "node:fs";\nrmSync(process.argv[3], { recursive: true });\nconsole.log("${label} helper ran");\n`;
    const older = (s: ReturnType<typeof setup>) => writeFileSync(join(s.home, "install-profile.mjs"), fake("installed"));

    it.each(["curl", "tar", "mktemp", "git"])("uninstalls an older install without %s", (missing) => {
      const s = setup();
      older(s);
      const bin = join(s.root, "bin");
      mkdirSync(bin);
      for (const tool of ["node", "curl", "tar", "mktemp", "git", "grep", "sed", "head", "mkdir", "rm", "gzip"].filter((t) => t !== missing)) {
        symlinkSync(execFileSync("sh", ["-c", `command -v ${tool}`], { encoding: "utf8" }).trim(), join(bin, tool));
      }
      const result = s.sh({ ...s.env, PATH: bin });
      expect(result.status, result.stderr).toBe(0);
      expect(existsSync(s.home)).toBe(false);
      if (missing !== "git") expect(result.stdout).toContain("installed helper ran");
    }, 30_000);

    it("warns that an older uninstaller may leave the marketplace entry, and how to remove it", () => {
      const s = setup();
      older(s);
      const result = s.sh({ ...s.env, SKILL_HEAVEN_ARCHIVE_URL: "file:///nonexistent" });
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("installed helper ran");
      expect(result.stderr).toContain("claude plugin marketplace remove gaia-skill-heaven");
      expect(result.stderr).toContain("codex plugin marketplace remove gaia-skill-heaven");
    }, 30_000);

    it("says it is fetching a newer uninstaller, prints no install wording, and documents the download", () => {
      const s = setup();
      older(s);
      const result = s.sh(s.env);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("Fetching a newer Skill Heaven uninstaller");
      expect(result.stdout).not.toMatch(/Staging|\[\d\/4\]/);
      expect(execFileSync("sh", [INSTALLER, "--help"], { encoding: "utf8" })).toContain("--uninstall downloads a newer uninstaller");
    }, 30_000);

    it("keeps the installed uninstaller when the downloaded one is older", () => {
      const s = setup();
      // Unfinished operation, so the script looks for a newer helper; the download predates this one.
      writeFileSync(join(s.home, "profile.json"), JSON.stringify({ schema: "skill-heaven/install@1", profile: "core", harness: null, registered: false, incomplete: false, transaction: null }));
      const installed = readFileSync(join(s.home, "install-profile.mjs"), "utf8");
      expect(installed).toContain("skill-heaven-uninstaller/1");
      const result = s.sh({ ...s.env, SKILL_HEAVEN_ARCHIVE_URL: s.pack("old", fake("downloaded")) });
      expect(result.stdout).not.toContain("downloaded helper ran");
      expect(result.stderr).toContain("the downloaded one is not newer");
    }, 30_000);
  });
});
