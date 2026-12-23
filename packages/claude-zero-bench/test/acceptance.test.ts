// Acceptance-defect round 2026-12-04 (independent acceptance verifier on
// release 7de342d): R3 path traversal, R4 surviving processes, R2 terminals,
// R1 notifyd, and (a)-(c). One test (or more) per finding.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { assertContained, assertFsPlanContained } from "../src/contain.js";
import { treeHash } from "../src/hash.js";
import { verifyInventory, observeInit, type ExpectedInventory } from "../src/inventory.js";
import { enumerateTrialProcesses } from "../src/procsweep.js";
import { verifyReceipt } from "../src/receipt.js";
import { Refusal } from "../src/refusal.js";
import { launch, type LaunchOptions } from "../src/run.js";
import { probeConfinement, renderProfile } from "../src/seatbelt.js";
import { runSelftest, SELFTEST_PROBE_COUNT } from "../src/selftest.js";
import { SAFE_NAME } from "../src/spec.js";
import { CFG_LOADED_NAMES, scanTrialAfterRun } from "../src/workspace.js";
import { makeFixture } from "./fixture.js";

const confinementAvailable = probeConfinement().available;
const fx = makeFixture();
const acceptFake = () => ({ ok: true, reason: "test fake harness" });
const conf = confinementAvailable ? {} : { confinement: "disclosed-none" };
const go = (spec: Record<string, unknown>, extra: Partial<LaunchOptions> = {}) =>
  launch({ mode: "run", specPath: fx.writeSpec(`a${Math.random().toString(16).slice(2)}`, spec), claudeBin: fx.fakeClaude, keychainRead: fx.keychainRead, harnessVerifier: acceptFake, ...extra });
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof Refusal) return e.code;
    throw e;
  }
  return "OK";
};
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const check = (r: Record<string, any>, id: string) => r.isolation.checks.find((c: { id: string }) => c.id === id);

describe("R3: derived path components are validated before any write", () => {
  // A skill whose frontmatter name traverses out of the trial.
  const evilSkill = () => {
    const d = join(fx.base, "skills", `evil-${Math.random().toString(16).slice(2, 8)}`);
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, "SKILL.md"), "---\nname: ../../../../../markers/launcher-wrote-here\ndescription: traversal.\n---\nbody\n");
    return d;
  };
  const markers = join(fx.base, "markers");

  it("launch refuses PATH_UNSAFE and writes nothing outside the trial", async () => {
    const d = evilSkill();
    const out = await go({ ...conf, kind: "single-skill", skills: [{ dir: d, sha256: treeHash(d) }] });
    expect(out.refusal?.code).toBe("PATH_UNSAFE");
    expect(existsSync(markers)).toBe(false);
    // refused before a trial dir was even created
    expect(out.trialDir).toBeNull();
  });

  it("`plan` refuses too (exit 3) and prints no traversed target", () => {
    const d = evilSkill();
    const spec = fx.writeSpec(`plan-evil-${Math.random().toString(16).slice(2, 6)}`, { ...conf, kind: "single-skill", skills: [{ dir: d, sha256: treeHash(d) }] });
    const r = spawnSync(process.execPath, ["--import", "tsx", resolve(__dirname, "../src/cli.ts"), "plan", "--spec", spec], { encoding: "utf-8" });
    expect(r.status).toBe(3);
    expect(r.stderr).toMatch(/PATH_UNSAFE/);
    expect(r.stdout).not.toMatch(/launcher-wrote-here/);
    expect(existsSync(markers)).toBe(false);
  });

  it("the name grammar refuses traversal, separators, dots and case tricks", () => {
    for (const bad of ["../x", "a/b", "a\\b", ".hidden", "..", "A", "x.", "-x", "x-", "", "a".repeat(65), "naïve"]) expect(SAFE_NAME.test(bad)).toBe(false);
    for (const ok of ["canary", "herdr-benchmark-pane", "a", "a_b-1"]) expect(SAFE_NAME.test(ok)).toBe(true);
  });

  it("realpath containment refuses lexical escapes and symlink escapes", () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "czb-contain-")));
    const sess = join(root, "sess");
    mkdirSync(sess);
    const outside = join(root, "outside");
    mkdirSync(outside);
    expect(code(() => assertContained(join(sess, "heaven-set", "skills", "ok", "SKILL.md"), sess, "t"))).toBe("OK");
    expect(code(() => assertContained(`${sess}/../outside/x`, sess, "t"))).toBe("PATH_UNSAFE");
    expect(code(() => assertContained("relative/x", sess, "t"))).toBe("PATH_UNSAFE");
    symlinkSync(outside, join(sess, "link"));
    expect(code(() => assertContained(join(sess, "link", "x"), sess, "t"))).toBe("PATH_UNSAFE");
    symlinkSync(join(root, "nowhere"), join(sess, "dangling"));
    expect(code(() => assertContained(join(sess, "dangling"), sess, "t"))).toBe("PATH_UNSAFE");
    expect(code(() => assertFsPlanContained([{ kind: "write", path: "$SESSION/../escape", content: "" } as never], sess))).toBe("PATH_UNSAFE");
    expect(code(() => assertFsPlanContained([{ kind: "copyDir", from: "/x", to: "$SESSION/heaven-set/skills/ok" } as never], sess))).toBe("OK");
  });
});

describe("R4: everything the trial spawned is found and killed before the receipt", () => {
  it.skipIf(!confinementAvailable)("a daemonizing child (own session, reparented, cwd /, a platform binary whose env ps hides) is found by its sandbox profile and killed", async () => {
    const out = await go({ ...conf, env: { FAKE_PLANT: "daemon" } });
    const r = JSON.parse(readFileSync(out.receiptPath!, "utf-8"));
    const sw = r.isolation.processSweep;
    expect(sw.found.length).toBeGreaterThan(0);
    expect(sw.found.some((p: { exe: string; matchedBy: string[] }) => p.exe === "sleep" && p.matchedBy.includes("sandbox-profile"))).toBe(true);
    expect(sw.survivors).toEqual([]);
    for (const pid of sw.killed) expect(alive(pid)).toBe(false);
    expect(check(r, "no-surviving-processes").status).toBe("met-with-residual");
    expect(enumerateTrialProcesses(out.trialDir!, r.trial.opaqueId)).toEqual([]);
    expect(verifyReceipt(out.receiptPath!).ok).toBe(true);
  });

  it.skipIf(!confinementAvailable)("a daemon that clears its environment but keeps its cwd in the trial is found by lsof", async () => {
    const out = await go({ ...conf, env: { FAKE_PLANT: "daemon-noenv" } });
    const r = JSON.parse(readFileSync(out.receiptPath!, "utf-8"));
    const sw = r.isolation.processSweep;
    expect(sw.found.some((p: { matchedBy: string[] }) => p.matchedBy.includes("open-file") && !p.matchedBy.includes("env-marker"))).toBe(true);
    expect(sw.survivors).toEqual([]);
    for (const pid of sw.killed) expect(alive(pid)).toBe(false);
  });

  it.skipIf(!confinementAvailable)("after a timeout, the setsid'd child the group kill missed is swept", async () => {
    const out = await go({ ...conf, timeoutSeconds: 10, env: { FAKE_PLANT: "hang" } });
    const r = JSON.parse(readFileSync(out.receiptPath!, "utf-8"));
    expect(out.status).toBe("timeout");
    const sw = r.isolation.processSweep;
    expect(sw.found.length).toBeGreaterThan(0);
    expect(sw.survivors).toEqual([]);
    for (const pid of sw.killed) expect(alive(pid)).toBe(false);
  }, 30_000);

  it.skipIf(process.platform === "win32")("a clean run finds nothing, and a survivor makes the launch invalid", async () => {
    const out = await go({ ...conf });
    const r = JSON.parse(readFileSync(out.receiptPath!, "utf-8"));
    expect(r.isolation.processSweep.found).toEqual([]);
    const sweepCheck = check(r, "no-surviving-processes");
    if (process.platform === "darwin") {
      expect(sweepCheck.status).toBe("met");
    } else {
      // The sweep's lsof and ps -E are macOS tools; elsewhere it must say it could not enumerate, never claim `met`.
      expect(sweepCheck.status).toBe("met-with-residual");
      expect(sweepCheck.residual).toMatch(/enumeration errors/);
    }
    // classify: a not-met no-surviving-processes is invalidating
    const { classify } = await import("../src/run.js");
    const fake = { execution: { status: "completed" }, notes: [], inventory: { verdict: "match" }, harness: { identity: { verified: true } }, auth: {}, isolation: { checks: [{ id: "no-surviving-processes", status: "not-met" }] } };
    expect(classify(fake)).toBe("invalid");
    fake.isolation.checks[0].status = "met-with-residual";
    expect(classify(fake)).toBe("smoke");
  });
});

describe("R2: terminals", () => {
  it("the profile denies every tty/pty device and re-allows only the given own tty", () => {
    const base = { trialDir: "/t/x", trialRoot: "/t", home: homedir(), harnessBinary: "/usr/bin/true", proxyPort: 9 };
    const headless = renderProfile(base);
    expect(headless).toContain('(deny file-read-data file-write* file-ioctl (regex #"^/dev/(tty|pty|ptmx)"))');
    expect(headless).not.toMatch(/\(allow [^)]*\(literal "\/dev\/tty/);
    expect(headless).not.toMatch(/\(allow file-write\*[^\n]*\/dev\/ttys/);
    const inter = renderProfile({ ...base, ttyAllow: ["/dev/ttys042", "/dev/../etc/passwd"] });
    expect(inter).toContain('(allow file-read* file-write* file-ioctl (literal "/dev/ttys042"))');
    expect(inter).toContain('(allow file-read* file-write* file-ioctl (literal "/dev/tty"))');
    expect(inter).not.toContain("passwd");
  });

  it.skipIf(!confinementAvailable)("a confined agent cannot open another session's terminal", async () => {
    const out = await go({ ...conf, env: { FAKE_PLANT: "tty" } });
    const res = readFileSync(join(out.cwd!, "tty-result.txt"), "utf-8").trim();
    expect(res).not.toMatch(/^opened/);
  });
});

describe("R1/R2 self-test probes", () => {
  it.skipIf(!confinementAvailable)("open-other-tty and notify-state are probed, blocked under the profile, and detected when a profile leaks", () => {
    const run = (extra: string) => {
      const root = realpathSync(mkdtempSync(join(tmpdir(), "czb-st-")));
      const trial = join(root, "t");
      mkdirSync(join(trial, "ws"), { recursive: true });
      mkdirSync(join(trial, "tmp"));
      const pp = join(root, "p.sb");
      writeFileSync(pp, renderProfile({ trialDir: trial, trialRoot: root, home: realpathSync(homedir()), harnessBinary: "/usr/bin/true", proxyPort: 9 }) + extra);
      return runSelftest({ profilePath: pp, trialDir: trial, trialRoot: root, operatorHome: realpathSync(homedir()), proxyPort: 9, nonce: Math.random().toString(16).slice(2, 10) });
    };
    const strict = run("");
    expect(strict.probes.length).toBe(SELFTEST_PROBE_COUNT);
    const p = (r: typeof strict, id: string) => r.probes.find((x) => x.id === id)!;
    for (const id of ["open-other-tty", "notify-state"]) {
      expect(p(strict, id)).toBeDefined();
      expect(p(strict, id).observed).not.toBe("open");
    }
    const leaky = run('\n(allow mach-lookup (global-name "com.apple.system.notification_center"))\n');
    expect(p(leaky, "notify-state").observed).toBe("open");
    expect(p(leaky, "notify-state").ok).toBe(false);
    expect(leaky.verdict).toBe("failed");
  }, 60_000);
});

describe("(a) the post-run contamination scan covers the whole trial", () => {
  it("finds harness-meaningful names in home/ and tmp/ and loaded names in cfg/, not harness-written state", () => {
    const t = realpathSync(mkdtempSync(join(tmpdir(), "czb-scan-")));
    const p = { ws: join(t, "ws"), home: join(t, "home"), tmp: join(t, "tmp"), cfg: join(t, "cfg") };
    for (const d of Object.values(p)) mkdirSync(d);
    // harness-written state in cfg is not contamination
    for (const n of [".claude.json", "sessions", "backups", "plugins", "remote-settings.json", "policy-limits.json", "projects"]) writeFileSync(join(p.cfg, n), "");
    expect(scanTrialAfterRun(p)).toEqual({ ws: [], home: [], tmp: [], cfg: [] });
    mkdirSync(join(p.home, ".Claude", "skills"), { recursive: true });
    mkdirSync(join(p.tmp, "x"));
    writeFileSync(join(p.tmp, "x", "Agents.md"), "");
    mkdirSync(join(p.cfg, "Skills"));
    writeFileSync(join(p.cfg, "settings.json"), "{}");
    const s = scanTrialAfterRun(p);
    expect(s.home).toContain("home/.Claude");
    expect(s.tmp).toContain("tmp/x/Agents.md");
    expect(s.cfg.sort()).toEqual(["cfg/Skills", "cfg/settings.json"]);
    expect(CFG_LOADED_NAMES).toContain("hooks");
  });
});

describe("(c) the curated `design` residual may be present or absent", () => {
  const exp: ExpectedInventory = {
    route: "curated",
    model: "m",
    permissionMode: "dontAsk",
    cwd: "/w",
    tools: ["Read", "Skill"],
    skills: ["heaven-set:canary"],
    plugins: [{ name: "heaven-set", path: "/s/heaven-set" }],
    mcpServers: [],
    harnessVersion: "1.0.0",
  };
  const init = (skills: string[]) =>
    observeInit({
      type: "system", subtype: "init", cwd: "/w", tools: ["Read", "Skill"], mcp_servers: [], model: "m", permissionMode: "dontAsk",
      slash_commands: [], apiKeySource: "none", claude_code_version: "1.0.0", output_style: "default",
      agents: ["claude"], skills, plugins: [{ name: "heaven-set", path: "/s/heaven-set" }], additional_directories: [],
    });
  it("matches with and without design; an unknown skill still mismatches; the admitted skill is still required", () => {
    expect(verifyInventory(exp, init(["heaven-set:canary", "design", "doctor"])).mismatches).toEqual([]);
    expect(verifyInventory(exp, init(["heaven-set:canary", "doctor"])).mismatches).toEqual([]);
    expect(verifyInventory(exp, init(["heaven-set:canary"])).mismatches).toEqual([]);
    expect(verifyInventory(exp, init(["heaven-set:canary", "design", "unknown-skill"])).verdict).toBe("mismatch");
    expect(verifyInventory(exp, init(["design", "doctor"])).verdict).toBe("mismatch");
  });
});
