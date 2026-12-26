import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PLATFORM_COMMANDS } from "../../site/src/product.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const installerPath = resolve(root, "install.sh");
const agentPluginInstallerPath = resolve(root, "install-agent-plugin.sh");
const installer = readFileSync(installerPath, "utf8");
const agentPluginInstaller = readFileSync(agentPluginInstallerPath, "utf8");
const pagesWorkflow = readFileSync(resolve(root, ".github/workflows/pages.yml"), "utf8");
const ps1InstallerPath = resolve(root, "install.ps1");
const ps1AgentPluginPath = resolve(root, "install-agent-plugin.ps1");
const ps1Installer = readFileSync(ps1InstallerPath, "utf8");
const ps1AgentPlugin = readFileSync(ps1AgentPluginPath, "utf8");

describe("one-command installer", () => {
  it("is valid POSIX-sh syntax and identifies itself as live, with claude-zero as the verified door", () => {
    execFileSync("sh", ["-n", installerPath]);
    execFileSync("sh", ["-n", agentPluginInstallerPath]);
    const help = execFileSync("sh", [installerPath, "--help"], { encoding: "utf8" });
    expect(help).toContain("claude-zero is the verified door");
    expect(help).not.toMatch(/WORKING PROTOTYPE/);
    expect(help).toContain("https://gaia-research.github.io/gaia-skill-heaven/install.sh");
  });

  it("installs every door and the bundled plugin's five commands without installing harnesses", () => {
    for (const door of ["claude", "pi", "codex", "hermes", "grok", "agy"]) {
      expect(installer).toContain(`$door-zero`);
    }
    for (const command of ["/summon", "/skill-zero", "/skill-heaven", "/skill-hell", "/skill-ultra"]) {
      expect(installer).toContain(command);
    }
    expect(installer).toContain("Harnesses are never installed");
  });

  it("never wires the deprecated external @gaia-research/mcp package", () => {
    expect(installer).not.toMatch(/@gaia-research\/mcp/);
    expect(installer).not.toMatch(/\bnpx\b/);
    expect(installer).not.toContain("node_modules/.bin/skill-hell");
    expect(installer).not.toMatch(/MCP_SPEC/);
    expect(installer).not.toMatch(/SKILL_HELL_PACKAGE/);
  });

  it("registers the Claude plugin idempotently and tracks only installer-owned state", () => {
    expect(installer).toContain(
      "claude plugin marketplace add https://github.com/gaia-research/gaia-skill-heaven.git",
    );
    expect(installer).toContain('claude plugin update "$PLUGIN_ID"');
    expect(installer).toContain(".claude-plugin-managed");
    expect(installer).toContain(".claude-marketplace-managed");
    expect(installer).toContain("uninstall.sh");
  });

  it("publishes the exact reviewed script at the GitHub Pages install path", () => {
    expect(pagesWorkflow).toContain("- 'install.sh'");
    expect(pagesWorkflow).toContain("cp install.sh packages/site/dist/install.sh");
  });

  it("preflights Claude Code execution and handles broken binaries gracefully (#88)", () => {
    expect(installer).toContain("claude_is_working()");
    expect(installer).toContain("claude --version");
    expect(installer).toContain("missing platform-native binaries");
    expect(installer).toContain("failed execution (--version failed)");
  });

  it("includes numbered progress steps and graceful interrupt handling (#87)", () => {
    expect(installer).toContain("[1/5] Checking prerequisites...");
    expect(installer).toContain("[2/5] Fetching Skill Heaven source");
    expect(installer).toContain("[3/5] Extracting source archive...");
    expect(installer).toContain("[4/5] Installing launcher runtime dependencies");
    expect(installer).toContain("[5/5] Configuring Skill Zero doors");
    expect(installer).toContain("on_interrupt()");
    expect(installer).toContain("Installation cancelled by user");

    expect(agentPluginInstaller).toContain("[1/4] Checking prerequisites...");
    expect(agentPluginInstaller).toContain("[2/4] Fetching Skill Heaven Agent Plugin");
    expect(agentPluginInstaller).toContain("[3/4] Extracting plugin archive...");
    expect(agentPluginInstaller).toContain("[4/4] Staging portable Agent Plugin artifact...");
    expect(agentPluginInstaller).toContain("on_interrupt()");
  });

  it("scopes npm ci to launcher workspaces to optimize disk and install performance (#86)", () => {
    expect(installer).toContain("--workspace=skill-zero");
    expect(installer).toContain("--workspace=claude-zero");
    expect(installer).toContain("--workspace=pi-zero");
    expect(installer).toContain("--include-workspace-root");
  });

  it("automatically links door binaries into user bin and cleans them up on uninstall (#139)", () => {
    expect(installer).toContain('USER_BIN=${XDG_BIN_HOME:-"$HOME/.local/bin"}');
    expect(installer).toContain(".user-bin-links");
    expect(installer).toContain('ln -sf "$BIN_DIR/$door-zero"');
    expect(installer).toContain('while IFS= read -r link_path');
    expect(installer).toContain('rm -f "$link_path"');
  });
});

describe("windows PowerShell installers", () => {
  it("install.ps1 exists and contains expected structure", () => {
    expect(ps1Installer).toContain("[CmdletBinding()]");
    expect(ps1Installer).toContain("gaia-skill-heaven");
    expect(ps1Installer).toContain("npm ci");
    expect(ps1Installer).toContain("uninstall.ps1");
    for (const door of ["claude", "pi", "codex", "hermes", "grok", "agy"]) {
      expect(ps1Installer).toContain(door);
    }
    expect(ps1Installer).toContain("$door-zero");
  });

  it("install-agent-plugin.ps1 exists and contains expected structure", () => {
    expect(ps1AgentPlugin).toContain("[CmdletBinding()]");
    expect(ps1AgentPlugin).toContain("gaia-skill-heaven-agent-plugin");
    expect(ps1AgentPlugin).toContain("install-profile.mjs");
    expect(ps1AgentPlugin).toContain("git");
    expect(ps1AgentPlugin).toContain("--uninstall");
  });

  it("never references the deprecated external MCP package", () => {
    expect(ps1Installer).not.toMatch(/@gaia-research\/mcp/);
    expect(ps1Installer).not.toMatch(/\bnpx\b/);
    expect(ps1AgentPlugin).not.toMatch(/@gaia-research\/mcp/);
  });

  it("pages workflow copies PS1 files to dist", () => {
    expect(pagesWorkflow).toContain("- 'install.ps1'");
    expect(pagesWorkflow).toContain("- 'install-agent-plugin.ps1'");
    expect(pagesWorkflow).toContain("cp install.ps1 packages/site/dist/install.ps1");
    expect(pagesWorkflow).toContain(
      "cp install-agent-plugin.ps1 packages/site/dist/install-agent-plugin.ps1"
    );
  });

  it("includes Claude execution preflight and progress indicators in PowerShell installers (#88, #87)", () => {
    expect(ps1Installer).toContain("Test-ClaudeWorking");
    expect(ps1Installer).toContain("claude --version");
    expect(ps1Installer).toContain("[1/5] Checking prerequisites...");
    expect(ps1Installer).toContain("[5/5] Installing launcher runtime dependencies");
    expect(ps1Installer).toContain("--workspace=skill-zero");
    expect(ps1AgentPlugin).toContain("[1/4] Checking prerequisites...");
    expect(ps1AgentPlugin).toContain("[4/4] Staging portable Agent Plugin artifact...");
  });

  it("the site prints the Windows PS1 commands", () => {
    const { agentPlugin, launchers } = PLATFORM_COMMANDS.windows;
    expect(agentPlugin).toContain("irm");
    expect(agentPlugin).toContain("install-agent-plugin.ps1");
    expect(launchers).toContain("irm");
    expect(launchers).toContain("install.ps1");
  });

  it("configures user bin and user PATH in PowerShell installer and cleans up on uninstall (#139)", () => {
    expect(ps1Installer).toContain(".user-bin-links");
    expect(ps1Installer).toContain(".path-managed");
    expect(ps1Installer).toContain("Linked door launchers to $USER_BIN");
    expect(ps1Installer).toContain("Get-Content $userBinLinksFile");
  });

  it("keeps both PowerShell installers pure 7-bit ASCII without BOM and uses node --version (#94, #148)", () => {
    for (const [name, content] of [
      ["install.ps1", ps1Installer],
      ["install-agent-plugin.ps1", ps1AgentPlugin],
    ] as const) {
      expect(content.charCodeAt(0), `${name} must not start with UTF-8 BOM (breaks irm | iex)`).not.toBe(0xfeff);
      expect(content, `${name} must stay 7-bit ASCII for Windows PowerShell 5.1 local parsing`).toMatch(/^[\x00-\x7f]*$/);
      expect(content, `${name} must not use quote-sensitive node -p version probe`).not.toContain('process.versions.node.split(".")');
      expect(content, `${name} must parse node --version`).toContain("node --version");
    }
  });
});

