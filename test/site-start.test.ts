import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { fullName, pasted, spell, spellRung } from "../packages/site/src/site/spell.js";
import { commandOnHost, HARNESS_PATHS, planProfile, planSwitch, PROFILE_PITCH, profileInstallerCommand, type HarnessPath } from "../packages/status/src/index.js";

// /start is the install front door (docs/CONTROL-PLANE.md §1, §5.4). These are
// static source checks in the style of site-truth.test.ts: the page must render
// the compat table rather than hard-code harness facts, print the shortest path
// that table allows, and offer a single-select control with real semantics.

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const site = (rel: string) => readFileSync(join(REPO, "packages", "site", rel), "utf8");

/** Source without comments, so a comment may NAME a banned route in order to ban it. */
const code = (rel: string) =>
  site(rel)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

describe("profile plans stay canonical", () => {
  it("Core excludes the console and Full includes only contract-defined console steps", () => {
    for (const harness of HARNESS_PATHS) {
      const core = planProfile(harness, "core", "register");
      expect(core.kind).toBe("steps");
      if (core.kind === "steps") expect(core.steps.every((step) => step.piece === "core")).toBe(true);
      const full = planProfile(harness, "full", "register");
      if (harness.consolePiece === null) {
        expect(full).toMatchObject({ kind: "blocked" });
      } else if (full.kind === "steps") {
        expect(full.steps.some((step) => step.piece === "console")).toBe(true);
      }
      expect(PROFILE_PITCH.core.name).toBe("Core");
      expect(PROFILE_PITCH.full.name).toBe("Core + Console");
    }
  });

  it("keeps Agy installable while disclosing provisional Console runtime", () => {
    const agy = HARNESS_PATHS.find((h) => h.id === "agy")!;
    expect(planProfile(agy, "full", "register").kind).toBe("steps");
    expect(agy.fullBlocked).toBeNull();
    expect(agy.console.probe.summary).toContain("PROVISIONAL");
    expect(agy.console.probe.summary).toContain("registration succeeded");
    expect(agy.console.probe.summary).toContain("sessionRoot binding remain unverified (#206)");
    expect(agy.console.mechanism).toContain("Provisional Console runtime");
    expect(agy.statusNote).toContain("provisional");
    // said beside the choice on /start, and on the console's own page
    expect(site("src/surfaces/Start.tsx")).toMatch(/harness\.id === 'agy' \? `On \$\{harness\.name\} it installs, but nobody has confirmed that it runs\. `/);
    expect(site("src/surfaces/Console.tsx")).toMatch(/agy: \{[^}]*Provisional\. It installs, but nobody has confirmed that it runs\./);
    const acceptance = readFileSync(join(REPO, "docs/evidence/core-full-196/acceptance.md"), "utf8");
    expect(acceptance).toContain("5 accepted / 1 provisional");
    expect(acceptance).toContain("not a sixth acceptance pass");
    expect(acceptance).toContain("issues/206");
  });

  it("switching profiles only touches the console piece", () => {
    for (const harness of HARNESS_PATHS.filter((item) => item.consolePiece !== null)) {
      const plan = planSwitch(harness, "core", "full");
      if (plan.kind === "steps") expect(plan.steps.every((step) => step.piece === "console")).toBe(true);
    }
  });
});

describe("/start renders the compat table (#47 · #161 · #147)", () => {
  const start = site("src/surfaces/Start.tsx");
  const pick = site("src/site/HarnessPick.tsx");
  const body = code("src/surfaces/Start.tsx");

  it("takes every step from the package the installer uses", () => {
    expect(start).toMatch(/from '@gaia-skill-heaven\/status'/);
    for (const name of ["planProfile(", "profileInstallerCommand(", "AGENT_PLUGIN_INSTALL", "LAUNCHER_INSTALL"]) expect(start).toContain(name);
    expect(pick).toContain("HARNESS_PATHS.map");
  });

  it("hard-codes no harness command or probed version of its own", () => {
    for (const h of HARNESS_PATHS) {
      for (const c of h.commands) expect(body, `${h.id}: ${c}`).not.toContain(c);
      if (h.probedVersion) expect(body, `${h.id} version`).not.toContain(h.probedVersion);
    }
    expect(body).not.toMatch(/codex plugin|grok plugin|hermes plugins|pi install|\/plugin |curl |irm /);
  });

  // Claude Code installs from inside itself (needsInstaller is false in the table), so its
  // path is the two published lines. The others need the files on disk, and one command both
  // puts them there and adds the plugin, so the uninstaller can take back what it added.
  it("shows the shortest path the table allows for each harness", () => {
    const claude = HARNESS_PATHS.find((h) => h.id === "claude")!;
    expect(claude.needsInstaller).toBe(false);
    expect(claude.commands).toHaveLength(2);
    expect(start).toContain("const inside = (h: HarnessPath) => !h.needsInstaller");
    expect(start).toContain("return [...h.commands, ...extra]");
    expect(start).toContain("profileInstallerCommand(harness.id, profile, platform, true)");
    for (const h of HARNESS_PATHS.filter((x) => x.bin && x.needsInstaller)) {
      for (const profile of ["core", "full"] as const) {
        const command = profileInstallerCommand(h.id, profile, "posix", true);
        expect(command, h.id).toContain(`--harness ${h.id} --profile ${profile} --register`);
      }
    }
    // the same steps one at a time. A second agent needs them: the installer refuses to switch
    // while the first is registered (scripts/install-profile.ts, "before changing --harness").
    expect(start).toMatch(/Can I add it by hand\?" answer="Yes\. For a second agent you have to: the installer handles only one\."/);
    expect(start).toContain("byHand.steps");
  });

  it("offers every table row and a way on without any, and preselects none", () => {
    expect(HARNESS_PATHS[0]!.id).toBe("claude");
    expect(pick).toContain("None yet");
    expect(start).toMatch(/\{!choice && \(/);
    expect(code("src/site/harness.ts")).toMatch(/let held: string \| null = null/);
  });

  it("prints no banned route", () => {
    expect(body).not.toMatch(/skill-heaven\.dev/);
    expect(body).not.toMatch(/\bnpx\b/);
    expect(body).not.toMatch(/npm (i|install)\b/);
  });

  it("says that it brings no harness", () => {
    expect(start).toMatch(/Skill Heaven works inside a coding agent\. It doesn’t bring one\./);
  });

  it("uses radio semantics for the harness choice", () => {
    expect(pick).toMatch(/<fieldset/);
    expect(pick).toMatch(/<legend/);
    expect(pick.match(/type="radio" name="harness"/g)).toHaveLength(2);
  });

  it("keeps the choice in the address and in memory, never on the machine", () => {
    for (const file of ["src/surfaces/Start.tsx", "src/site/harness.ts", "src/site/HarnessPick.tsx", "src/pages/Commands.tsx"]) {
      expect(code(file), file).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie/);
    }
    expect(code("src/site/harness.ts")).toMatch(/useSearchParams/);
  });

  // Founder, 2026-12-26: which version of a harness was tested does not have to show. It is one
  // hover, tab or tap away (site/parts.tsx, Exact).
  it("puts the evidence beside the steps, and the exact versions behind it", () => {
    expect(start).toMatch(/Checked from install to session<\/b> in <span className="sx-keep"><Exact is=\{`\$\{harness\.name\} \$\{RECEIPT\.claude\}, with Skill Heaven \$\{RECEIPT\.pluginVersion\}`\}>live sessions<\/Exact>/);
    expect(start).toMatch(/Worked<\/b> in <span className="sx-keep"><Exact is=\{`\$\{harness\.name\} \$\{harness\.probedVersion\}`\}>a live test<\/Exact>,<\/span> with an earlier version of Skill Heaven\./);
    expect(start).toMatch(/<b>Not tested\.<\/b>/);
    expect(start).toMatch(/No signed-in session has been confirmed on Windows yet/);
    expect(start).toContain("${SITE.issuesUrl}/new/choose");
  });

  it("covers what changes, what stays by hand, and how to take it out", () => {
    expect(start).toMatch(/What does it put on my computer\?/);
    expect(start).toMatch(/What you add by hand, you also remove by hand/);
    expect(start).toContain("place('commands', 'remove')");
    const commands = site("src/pages/Commands.tsx");
    expect(commands).toContain("planProfile(h, profile, op, paths)");
    expect(commands).toContain('id="update"');
    expect(commands).toContain('id="remove"');
    // running the installer with Core on a Core + Console install takes the console out
    expect(commands).toMatch(/running it with Core takes the console out/);
    // the uninstallers leave the engine's temporary files, so the page does not call removal complete
    for (const script of ["install-agent-plugin.sh", "install-agent-plugin.ps1", "install.sh", "install.ps1", "scripts/install-profile.ts"]) {
      expect(readFileSync(join(REPO, script), "utf8"), script).not.toMatch(/skill-summon-/);
    }
    expect(commands).toMatch(/Temporary files stay until you or your system clear them/);
  });

  // A command for the wrong shell does nothing, or something else.
  it("spells folders and variables for the visitor's own system, on both pages", () => {
    const system = site("src/site/system.tsx");
    expect(system).toMatch(/\/Windows\/\.test\(navigator\.userAgent\)/);
    expect(system).toContain("paths: windows ? WINDOWS_PLAN_PATHS : DEFAULT_PLAN_PATHS");
    expect(system).toContain("(windows ? `$env:${name} = '${value}'` : `export ${name}=${value}`)");
    for (const file of ["src/surfaces/Start.tsx", "src/pages/Commands.tsx"]) {
      expect(site(file), file).toContain("useSystem()");
      expect(code(file), `${file} types a variable out`).not.toMatch(/\bexport [A-Z_]+=/);
    }
    const commands = site("src/pages/Commands.tsx");
    expect(readFileSync(join(REPO, "install.ps1"), "utf8")).toMatch(/Join-Path \$env:LOCALAPPDATA "gaia-skill-heaven"/);
    expect(commands).toContain("windows: '$env:LOCALAPPDATA\\\\gaia-skill-heaven'");
  });

  // packages/skill-summon/src/summon/session.ts: four hours from when the folder was made; seven days
  // hang on Claude Code's session id. The Pi adapter deletes the folder with the session.
  it("says how long a summoned skill's files stay, for each agent", () => {
    const commands = site("src/pages/Commands.tsx");
    expect(commands).toMatch(/h\.id === 'pi'\s+\? 'It’s deleted when you close the session\.'/);
    expect(commands).toMatch(/Once your agent is closed and the folder is four hours old, it’s cleared the next time Skill Heaven runs\./);
    expect(commands).toMatch(/isClaude \? ' A session you can resume keeps its files for up to seven days\.' : ''/);
  });

  it("keeps the launcher optional, separate, and honest about which one is finished", () => {
    // N11(1): the clean start is Skill Zero's
    expect(start).toMatch(/Yes, with Skill Zero’s launcher\. It’s a separate, optional install\./);
    expect(start).toMatch(/is the finished one\. The others are prototypes/);
    expect(start).toContain("DOORS.find((d) => d.status === 'flagship')");
  });

  it("offers nothing that cannot be installed yet", () => {
    expect(start).not.toMatch(/Desktop Mod/i);
  });
});

// Codex refuses a leading slash and Pi takes the bare name, so a command is never typed
// out on a page: it is spelled from the table for the harness in hand.
describe("commands are spelled for the harness", () => {
  const each = (f: (h: HarnessPath) => string) => Object.fromEntries(HARNESS_PATHS.map((h) => [h.id, f(h)]));

  // Founder, 2026-12-26: the product is /summon, /skill-heaven, /skill-hell and /skill-ultra, or the same with a
  // dollar sign. The prefix is the plugin's name, and agents fill it in while somebody types.
  it("prints the short name for every harness", () => {
    expect(each((h) => spell("/summon", h))).toEqual({ claude: "/summon", codex: "$summon", pi: "/summon", grok: "/summon", hermes: "/summon", agy: "/summon", other: "/summon" });
    for (const command of ["/skill-heaven", "/skill-hell", "/skill-ultra", "/skill-zero"]) {
      for (const h of HARNESS_PATHS) expect(spell(command, h).slice(1), h.id).toBe(command.slice(1));
    }
    expect(spellRung("low", null)).toBe("/skill-heaven low");
    expect(spellRung("high", HARNESS_PATHS.find((h) => h.id === "codex")!)).toBe("$skill-hell high");
  });

  // A pasted line gets no help from the agent's list (N8: hand over nothing the tool refuses).
  it("hands over the full name where a pasted short one isn't known", () => {
    expect(each((h) => pasted(spell("/summon", h), h))).toMatchObject({
      claude: "/summon",
      codex: "$skill-heaven:summon",
      pi: "/summon",
      grok: "/summon",
      hermes: "/skill-heaven:summon",
      agy: "/skill-heaven:summon",
    });
    // the full name is the one the shipped package prints, never one made up here
    for (const h of HARNESS_PATHS.filter((x) => ["codex", "hermes", "agy"].includes(x.id))) {
      expect(pasted(spell("/skill-hell", h), h)).toBe(commandOnHost("/skill-hell", h.console));
      expect(fullName("/skill-hell", h)).toBe(commandOnHost("/skill-hell", h.console));
    }
  });

  it("says the full name once, where a command isn't found", () => {
    const pages = ["src/pages/How.tsx", "src/pages/Modes.tsx", "src/pages/Commands.tsx", "src/pages/Tested.tsx", "src/pages/Gaia.tsx", "src/surfaces/Start.tsx", "src/surfaces/Console.tsx"];
    expect(pages.filter((file) => code(file).includes("fullName("))).toEqual(["src/pages/Commands.tsx"]);
    expect(code("src/pages/Commands.tsx").match(/\{full\}/g)).toHaveLength(1);
    for (const file of pages) expect(code(file), file).not.toMatch(/skill-heaven:/);
  });

  it("no page behind the front page types one out", () => {
    for (const file of ["src/pages/How.tsx", "src/pages/Modes.tsx", "src/pages/Commands.tsx", "src/pages/Tested.tsx", "src/surfaces/Start.tsx", "src/surfaces/Console.tsx"]) {
      const prose = code(file).replace(/spell\('[^']+'/g, "").replace(/say\('[^']+'/g, "");
      expect(prose, file).not.toMatch(/[>\s`"'/$](?:skill-heaven:)?(?:summon|skill-(?:zero|hell|ultra))\s+(?:low|med|high|xhigh|max|<)/);
      expect(prose, file).not.toMatch(/\/skill-(?:zero|hell|ultra)\b/);
    }
  });
});

describe("the front page's own doors", () => {
  it("links the hero's install panel to /start", () => {
    const hero = site("src/variations/VariationHeroA.tsx");
    expect(hero).toContain('to="/start"');
    expect(hero).toContain("Choose your harness");
    // the install command stays
    expect(hero).toContain("PLATFORM_COMMANDS[platform].agentPlugin");
  });

  it("keeps controls at or above the 24px target size", () => {
    const toggle = site("src/components/platform-toggle.css");
    expect(toggle).toMatch(/\.sh-platform-toggle__btn \{[^}]*min-height: 24px/);
    expect(site("src/variations/variation-hero.css")).toMatch(/\.vha-cta-termcopy \{[^}]*min-height: 26px/);
  });
});
