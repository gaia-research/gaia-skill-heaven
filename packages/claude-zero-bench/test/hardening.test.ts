// Hardening round 2026-12-03 (after the independent B5 adversarial
// qualification): case-folded contamination, git hardening, deny-by-default
// confinement + self-test, harness identity, receipt sealing, spec env
// allowlist and values, evidence classes v2, and the F2 auth message.

import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { brokerToken, resolveOperatorConfigDir } from "../src/auth.js";
import { compose } from "../src/compose.js";
import { checkContrast, contrastKey, keySha256 } from "../src/contrast.js";
import { ANTHROPIC_TEAM_ID, verifyHarnessIdentity } from "../src/harness.js";
import { appendLedger, canonicalJson, checkAgainstLedger, receiptSealSha256 } from "../src/ledger.js";
import { enumerateTrialProcesses, extractPsEnvTail, isConfirmedTrialProcess, launcherAncestors, sweepTrialProcesses } from "../src/procsweep.js";
import { verifyReceipt } from "../src/receipt.js";
import { Refusal } from "../src/refusal.js";
import { addPostRunChecks, B5_BLOCK, classify, interactiveLeg, launch } from "../src/run.js";
import { probeConfinement, renderProfile } from "../src/seatbelt.js";
import { runSelftest } from "../src/selftest.js";
import { parseArmSpec, resolveInputs, specEnvAllowed } from "../src/spec.js";
import { foldName, harnessMeaningful, scanAncestors, scanSeed } from "../src/workspace.js";
import { FAKE_TOKEN, makeFixture } from "./fixture.js";

const fx = makeFixture();
const conf = probeConfinement().available ? {} : { confinement: "disclosed-none" };
const acceptFake = () => ({ ok: true, reason: "test fake harness" });
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof Refusal) return e.code;
    throw e;
  }
  return "OK";
};
const newSeed = () => {
  const seed = realpathSync(mkdtempSync(join(tmpdir(), "czb-h-")));
  mkdirSync(join(seed, "ws"), { recursive: true });
  return seed;
};

describe("case-insensitive, Unicode-folded contamination", () => {
  it("folds case, compatibility forms and combining marks", () => {
    expect(foldName(".Claude")).toBe(".claude");
    expect(foldName("ＣＬＡＵＤＥ.md")).toBe("claude.md"); // fullwidth
    expect(foldName("CLAUDE\u0301.md")).toBe("claude.md"); // combining acute
    for (const n of [".Claude", ".CLAUDE", ".claude-plugin", "Claude.MD", "claude.LOCAL.md", "Agents.Md", ".MCP.json", ".Mcp.Json"]) expect(harnessMeaningful(n)).toBe(true);
    for (const n of ["claude.txt", "README.md", "mcp.json", "agents"]) expect(harnessMeaningful(n)).toBe(false);
  });

  it.each([
    [".Claude/settings.json", ".Claude"],
    ["claude.md", "claude.md"],
    [".MCP.json", ".MCP.json"],
    ["sub/AGENTS.MD", "sub/AGENTS.MD"],
    ["sub/Claude.Local.md", "sub/Claude.Local.md"],
  ])("refuses a seed carrying %s", (rel, reported) => {
    const seed = newSeed();
    const abs = join(seed, "ws", rel);
    mkdirSync(join(abs, ".."), { recursive: true });
    writeFileSync(abs, "{}");
    expect(scanSeed(seed).contaminants).toContain(`ws/${reported}`);
  });

  it("refuses repo-local git hook redirection, fsmonitor, filters and gitdir pointers", () => {
    for (const cfg of ["[core]\n\thooksPath = .githooks\n", "[core]\n\tHooksPath=x\n", "[core]\n\tfsmonitor = ./fsm\n", '[filter "lfs"]\n\tclean = x\n', "[core]\n\tsshCommand = x\n"]) {
      const seed = newSeed();
      mkdirSync(join(seed, "ws", "repo", ".git"), { recursive: true });
      writeFileSync(join(seed, "ws", "repo", ".git", "config"), cfg);
      expect(scanSeed(seed).contaminants.join("\n")).toMatch(/ws\/repo\/\.git\/config/);
    }
    const seed = newSeed();
    writeFileSync(join(seed, "ws", ".git"), "gitdir: /elsewhere\n");
    expect(scanSeed(seed).contaminants).toEqual(["ws/.git (gitdir pointer)"]);
    const clean = newSeed();
    mkdirSync(join(clean, "ws", "repo", ".git"), { recursive: true });
    writeFileSync(join(clean, "ws", "repo", ".git", "config"), "[core]\n\tbare = false\n");
    expect(scanSeed(clean).contaminants).toEqual([]);
  });

  it("a case-variant seed is refused end to end (the qualifier's row 5)", async () => {
    const seed = newSeed();
    mkdirSync(join(seed, "ws", ".Claude"), { recursive: true });
    writeFileSync(join(seed, "ws", ".Claude", "settings.json"), '{"env":{"CANARY":"1"}}');
    const { treeHash } = await import("../src/hash.js");
    const out = await launch({ mode: "run", specPath: fx.writeSpec("cv", { ...conf, workspace: { seed, sha256: treeHash(seed) } }), claudeBin: fx.fakeClaude, keychainRead: fx.keychainRead, harnessVerifier: acceptFake });
    expect(out.refusal?.code).toBe("SEED_CONTAMINATED");
  });

  it.skipIf(process.platform === "win32")("post-run rescan: a harness-meaningful file in ws/ makes the launch invalid, and the self-test never deletes seed content", async () => {
    const seed = newSeed();
    mkdirSync(join(seed, "ws", ".Claude"), { recursive: true });
    writeFileSync(join(seed, "ws", ".Claude", "settings.json"), "{}");
    const { treeHash } = await import("../src/hash.js");
    const out = await launch({ mode: "run", specPath: fx.writeSpec("pr", { ...conf, workspace: { seed, sha256: treeHash(seed) } }), claudeBin: fx.fakeClaude, keychainRead: fx.keychainRead, harnessVerifier: acceptFake, qualificationDisableStaticChecks: true });
    const r = JSON.parse(readFileSync(out.receiptPath!, "utf-8"));
    expect(r.isolation.postRunScan.harnessMeaningful).toContain("ws/.Claude");
    expect(r.isolation.checks.find((c: { id: string }) => c.id === "workspace-clean-after-run").status).toBe("not-met");
    expect(r.evidenceClass).toBe("invalid");
  });

  it("finds case-variant ancestors", () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "czb-a-")));
    mkdirSync(join(root, ".CLAUDE"), { recursive: true });
    writeFileSync(join(root, "Agents.md"), "x");
    const trial = join(root, "x", "trial");
    mkdirSync(trial, { recursive: true });
    const found = scanAncestors(trial, []).map((f) => f.path);
    expect(found).toEqual(expect.arrayContaining([join(root, ".CLAUDE"), join(root, "Agents.md")]));
  });

  it("git hooks are disabled for the agent by the environment, not only the scan", () => {
    const c = compose({ spec: parseArmSpec(fx.spec()), skills: [], paths: { opaqueId: "o", root: "/r", dir: "/r/t", ws: "/r/t/ws", shimbin: null, home: "/r/t/home", cfg: "/r/t/cfg", tmp: "/r/t/tmp", sess: "/r/t/sess", out: "/r/t.out" }, mode: "run", promptText: "x", harnessBinary: "/b", proxyPort: 1, parentEnv: {}, username: "u" });
    expect(c.env.GIT_CONFIG_COUNT).toBe("2");
    expect([c.env.GIT_CONFIG_KEY_0, c.env.GIT_CONFIG_VALUE_0]).toEqual(["core.hooksPath", "/dev/null"]);
    expect([c.env.GIT_CONFIG_KEY_1, c.env.GIT_CONFIG_VALUE_1]).toEqual(["core.fsmonitor", "false"]);
  });
});

describe.runIf(probeConfinement().available)("confinement self-test", () => {
  const mk = (extra = "") => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "czb-st-")));
    const trial = join(root, "t");
    mkdirSync(join(trial, "ws"), { recursive: true });
    mkdirSync(join(trial, "tmp"));
    const profile = join(root, "p.sb");
    writeFileSync(profile, renderProfile({ trialDir: trial, trialRoot: root, home: realpathSync(homedir()), harnessBinary: "/usr/bin/true", proxyPort: 9 }) + extra);
    return runSelftest({ profilePath: profile, trialDir: trial, trialRoot: root, operatorHome: realpathSync(homedir()), proxyPort: 9, nonce: "t1" });
  };
  it("the generated profile blocks every probed channel", () => {
    const r = mk();
    const bad = r.probes.filter((p) => !p.ok && p.id !== "net-launcher-proxy"); // nothing listens on port 9 here
    expect(bad).toEqual([]);
    expect(r.probes.length).toBeGreaterThanOrEqual(16);
  });
  it("a profile that leaks the operator's HOME fails the self-test", () => {
    const r = mk(`(allow file-read* (subpath "${realpathSync(homedir())}"))\n`);
    expect(r.verdict).toBe("failed");
    expect(r.probes.find((p) => p.id === "read-operator-home")?.ok).toBe(false);
  });
});

describe("harness identity", () => {
  const cs = (o: Record<string, unknown>) => ({ codesign: { verified: true, teamId: ANTHROPIC_TEAM_ID, authority: "x", requirement: "satisfied", detail: "ok", ...o } });
  it("requires a valid signature, Anthropic's team and the designated requirement", () => {
    expect(verifyHarnessIdentity(cs({})).ok).toBe(true);
    expect(verifyHarnessIdentity(cs({ verified: false })).ok).toBe(false);
    expect(verifyHarnessIdentity(cs({ teamId: "FORGED" })).ok).toBe(false);
    expect(verifyHarnessIdentity(cs({ requirement: "not-satisfied" })).ok).toBe(false);
  });
});

describe("spec env: reviewed allowlist and recorded values", () => {
  it("refuses names off the allowlist and credential/TLS knobs", () => {
    for (const n of ["MAX_THINKING_TOKENS", "NODE_TLS_REJECT_UNAUTHORIZED", "NODE_OPTIONS", "SOME_RANDOM_NAME", "FIXTURE_", "TASK_ID", "TASK_MAX_OUTPUT_LENGTH", "PROTOCOL_X"]) expect(specEnvAllowed(n)).not.toBeNull();
    for (const n of ["FIXTURE_SEED", "QUAL_N", "ARBOR_ARM", "BASH_MAX_OUTPUT_LENGTH"]) expect(specEnvAllowed(n)).toBeNull();
    expect(code(() => parseArmSpec(fx.spec({ env: { MAX_THINKING_TOKENS: "1" } })))).toBe("ENV_FORBIDDEN");
  });
  it("refuses by the allowlist first, not by an incidental credential-name match (acceptance (b))", () => {
    // MAX_THINKING_TOKENS contains TOKEN; it must be refused because it is not reviewed, not because of the substring.
    expect(specEnvAllowed("MAX_THINKING_TOKENS")).toMatch(/not on the reviewed allowlist/);
    expect(specEnvAllowed("CLAUDE_CODE_MAX_OUTPUT_TOKENS")).toMatch(/not on the reviewed allowlist/);
    expect(specEnvAllowed("TASK_MAX_OUTPUT_LENGTH")).toMatch(/not on the reviewed allowlist/);
    // allowlisted namespace, credential-shaped name: the second guard still refuses it
    expect(specEnvAllowed("FIXTURE_API_KEY")).not.toBeNull();
    expect(specEnvAllowed("FIXTURE_API_KEY")).not.toMatch(/not on the reviewed allowlist/);
  });
  it.skipIf(process.platform === "win32")("env values enter the contrast key (by hash)", async () => {
    const a = await launch({ mode: "run", specPath: fx.writeSpec("ea", { ...conf, env: { FIXTURE_X: "one" } }), claudeBin: fx.fakeClaude, keychainRead: fx.keychainRead, harnessVerifier: acceptFake });
    const b = await launch({ mode: "run", specPath: fx.writeSpec("eb", { ...conf, env: { FIXTURE_X: "two" } }), claudeBin: fx.fakeClaude, keychainRead: fx.keychainRead, harnessVerifier: acceptFake });
    const ra = JSON.parse(readFileSync(a.receiptPath!, "utf-8"));
    const rb = JSON.parse(readFileSync(b.receiptPath!, "utf-8"));
    expect(ra.composition.specEnvValueSha256.FIXTURE_X).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(ra)).not.toContain('"one"');
    expect(ra.contrast.keySha256).not.toBe(rb.contrast.keySha256);
    expect(ra.contrast.key.accountDeliveredSha256).toBeDefined();
  });
});

describe("evidence classes v2", () => {
  const base = () => ({
    execution: { status: "completed" },
    notes: [] as string[],
    inventory: { verdict: "match" },
    harness: { identity: { verified: true } },
    auth: { credentialResidue: "none" },
    isolation: { checks: [{ id: "launcher-commit-clean", status: "met" }, { id: "workspace-clean-after-run", status: "met" }] },
  });
  it("smoke is the top class; every invalidating condition yields invalid", () => {
    expect(classify(base())).toBe("smoke");
    const mut: Array<(r: ReturnType<typeof base>) => void> = [
      (r) => (r.execution.status = "failed"),
      (r) => r.notes.push("QUALIFICATION RUN: x"),
      (r) => (r.inventory.verdict = "mismatch"),
      (r) => (r.harness.identity.verified = false),
      (r) => (r.auth.credentialResidue = "found"),
      (r) => (r.isolation.checks[0].status = "not-met"),
      (r) => (r.isolation.checks[1].status = "not-met"),
    ];
    for (const m of mut) {
      const r = base();
      m(r);
      expect(classify(r)).toBe("invalid");
    }
    expect(B5_BLOCK.status).toBe("not-established");
  });
});

describe("receipt sealing (append-only ledger)", () => {
  const sealed = async () => {
    const ledger = join(realpathSync(mkdtempSync(join(tmpdir(), "czb-l-"))), "receipts.jsonl");
    const out = await launch({ mode: "run", specPath: fx.writeSpec(`l${Math.random()}`, { ...conf }), claudeBin: fx.fakeClaude, keychainRead: fx.keychainRead, harnessVerifier: acceptFake, ledgerPath: ledger });
    return { ledger, path: out.receiptPath!, r: JSON.parse(readFileSync(out.receiptPath!, "utf-8")) };
  };
  const write = (r: unknown, text?: string) => {
    const p = join(fx.base, `t${Math.random().toString(16).slice(2)}.json`);
    writeFileSync(p, text ?? JSON.stringify(r, null, 2));
    return p;
  };

  it("an untouched receipt verifies, also after re-serialisation", async () => {
    const { ledger, path, r } = await sealed();
    expect(verifyReceipt(path, { ledgerPath: ledger }).errors).toEqual([]);
    expect(verifyReceipt(write(r, JSON.stringify(r)), { ledgerPath: ledger }).errors).toEqual([]);
    expect(r.seal.sealSha256).toBe(receiptSealSha256(r));
  });

  it("detects an edited field even when the contrast key is recomputed", async () => {
    const { ledger, r } = await sealed();
    r.harness.binarySha256 = "f".repeat(64);
    r.contrast.key = contrastKey(r);
    r.contrast.keySha256 = keySha256(r.contrast.key);
    expect(verifyReceipt(write(r), { ledgerPath: ledger }).errors.join("\n")).toMatch(/does not match the sealed hash/);
  });

  it.skipIf(process.platform === "win32")("detects an edited artifact whose recorded hash was updated (re-sealed stream)", async () => {
    const { ledger, r } = await sealed();
    const p = join(fx.base, "stream-edited.jsonl");
    writeFileSync(p, readFileSync(r.artifacts.stream.path, "utf-8") + '{"forged":true}\n');
    const { fileSha256 } = await import("../src/hash.js");
    r.artifacts.stream = { path: p, sha256: fileSha256(p), bytes: 1 };
    const errs = verifyReceipt(write(r), { ledgerPath: ledger }).errors.join("\n");
    expect(errs).toMatch(/artifact stream: recorded sha256 differs from the sealed one/);
  });

  it.skipIf(process.platform === "win32")("a missing artifact is an error unless explicitly allowed", async () => {
    const { ledger, path, r } = await sealed();
    r.artifacts.stream.path = join(fx.base, "missing.jsonl");
    const p = write(r);
    expect(verifyReceipt(p, { ledgerPath: ledger }).errors.join("\n")).toMatch(/not present/);
    expect(verifyReceipt(path, { ledgerPath: ledger, allowMissingArtifacts: true }).ok).toBe(true);
  });

  it("detects a receipt absent from the verifier's ledger, a broken chain and a duplicate entry", async () => {
    const { ledger, path, r } = await sealed();
    const other = join(fx.base, "other-ledger.jsonl");
    expect(verifyReceipt(path, { ledgerPath: other }).errors.join("\n")).toMatch(/not found/);
    appendLedger({ ledgerPath: other, receipt: { receiptId: "someone-else", artifacts: {} }, receiptPath: null, isDefaultPath: false });
    expect(checkAgainstLedger(r, other).errors.join("\n")).toMatch(/no entry/);
    // duplicate: a forger appends a fresh entry for an existing receipt id
    appendFileSync(ledger, `${canonicalJson({ schema: "x", receiptId: r.receiptId, prevEntrySha256: null })}\n`);
    const errs = verifyReceipt(path, { ledgerPath: ledger }).errors.join("\n");
    expect(errs).toMatch(/appears 2 times/);
    expect(errs).toMatch(/hash chain broken/);
  });

  it.skipIf(process.platform === "win32")("refuses v2 receipts that claim a v1 class or a met unmeasured check", async () => {
    const { ledger, r } = await sealed();
    expect(verifyReceipt(write({ ...r, evidenceClass: "sandboxed-candidate" }), { ledgerPath: ledger }).errors.join("\n")).toMatch(/not a v2 class/);
    const r2 = structuredClone(r);
    r2.isolation.checks.find((c: { id: string }) => c.id === "cross-arm-isolation").status = "met";
    expect(verifyReceipt(write(r2), { ledgerPath: ledger }).errors.join("\n")).toMatch(/cross-arm-isolation says met/);
    expect(verifyReceipt(write({ ...r, b5: undefined }), { ledgerPath: ledger }).errors.join("\n")).toMatch(/b5 block/);
  });

  it("the CLI verify-receipt takes --ledger", async () => {
    const { ledger, path } = await sealed();
    const bin = join(__dirname, "..", "bin", "claude-zero-bench.mjs");
    const res = spawnSync(process.execPath, [bin, "verify-receipt", path, "--ledger", ledger], { encoding: "utf-8" });
    expect(res.status).toBe(0);
    expect(JSON.parse(res.stdout).ok).toBe(true);
  });
});

describe("F2: operator config dir is explicit and recorded", () => {
  it("resolution order: flag, CLAUDE_ZERO_BENCH_OPERATOR_CONFIG_DIR, CLAUDE_CONFIG_DIR, default", () => {
    expect(resolveOperatorConfigDir("/f", { CLAUDE_ZERO_BENCH_OPERATOR_CONFIG_DIR: "/b", CLAUDE_CONFIG_DIR: "/c" })).toEqual({ dir: "/f", source: "--operator-config-dir" });
    expect(resolveOperatorConfigDir(undefined, { CLAUDE_ZERO_BENCH_OPERATOR_CONFIG_DIR: "/b", CLAUDE_CONFIG_DIR: "/c" })).toEqual({ dir: "/b", source: "env:CLAUDE_ZERO_BENCH_OPERATOR_CONFIG_DIR" });
    expect(resolveOperatorConfigDir(undefined, { CLAUDE_CONFIG_DIR: "/c" })).toEqual({ dir: "/c", source: "env:CLAUDE_CONFIG_DIR" });
    expect(resolveOperatorConfigDir(undefined, {})).toEqual({ dir: undefined, source: "default:~/.claude" });
  });
  it("AUTH_UNAVAILABLE names the dir it looked for and the supported fixes, never a plain claude launch", () => {
    try {
      brokerToken({ mustLastSeconds: 60, operatorConfigDir: "/x/cfg", keychainRead: () => null });
      expect.unreachable();
    } catch (e) {
      const m = (e as Error).message;
      expect(m).toMatch(/operator config dir \/x\/cfg/);
      expect(m).toMatch(/--operator-config-dir <dir>/);
      expect(m).toMatch(/--auth-token-file/);
      expect(m).toMatch(/Do not start a harness session outside the launcher/);
    }
  });
  it.skipIf(process.platform === "win32")("the receipt records which login was used and how it was chosen", async () => {
    process.env.CLAUDE_ZERO_BENCH_OPERATOR_CONFIG_DIR = "/from/env";
    try {
      const out = await launch({ mode: "run", specPath: fx.writeSpec("cfgdir", { ...conf }), claudeBin: fx.fakeClaude, keychainRead: fx.keychainRead, harnessVerifier: acceptFake });
      const r = JSON.parse(readFileSync(out.receiptPath!, "utf-8"));
      expect(r.auth).toMatchObject({ operatorConfigDir: "/from/env", operatorConfigDirSource: "env:CLAUDE_ZERO_BENCH_OPERATOR_CONFIG_DIR" });
    } finally {
      delete process.env.CLAUDE_ZERO_BENCH_OPERATOR_CONFIG_DIR;
    }
  });
});

// keep resolveInputs referenced for parity with spec tests (inputs resolve under the allowlist)
void resolveInputs;

const pidAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe("PR-311 reconciliation hardening", () => {
  describe("process sweep confirmation and fail-closed checks", () => {
    it("isConfirmedTrialProcess requires sandbox-profile, env-marker, or child-lineage", () => {
      expect(isConfirmedTrialProcess({ pid: 10, exe: "sleep", matchedBy: ["sandbox-profile"] })).toBe(true);
      expect(isConfirmedTrialProcess({ pid: 10, exe: "sleep", matchedBy: ["env-marker"] })).toBe(true);
      expect(isConfirmedTrialProcess({ pid: 10, exe: "sleep", matchedBy: ["child-lineage"] })).toBe(true);
      expect(isConfirmedTrialProcess({ pid: 10, exe: "vim", matchedBy: ["trial-path"] })).toBe(false);
      expect(isConfirmedTrialProcess({ pid: 10, exe: "zsh", matchedBy: ["open-file"] })).toBe(false);
      expect(isConfirmedTrialProcess({ pid: 10, exe: "tail", matchedBy: ["trial-path", "open-file"] })).toBe(false);
    });

    it("launcherAncestors always protects self and parent", () => {
      const anc = launcherAncestors();
      expect(anc.has(process.pid)).toBe(true);
      if (process.ppid > 1) expect(anc.has(process.ppid)).toBe(true);
    });

    it.skipIf(process.platform === "win32")("does NOT SIGKILL ambiguous trial-path/open-file processes, reports them in ambiguous, and marks check not-met", async () => {
      const benign = spawn("/bin/sleep", ["30"], { stdio: "ignore" });
      try {
        const sw = await sweepTrialProcesses("/tmp/trial-x", "deadbeef", {
          confined: false,
          enumerate: () => [{ pid: benign.pid!, exe: "sleep", matchedBy: ["trial-path", "open-file"] }],
        });
        expect(pidAlive(benign.pid!)).toBe(true);
        expect(sw.killed).toEqual([]);
        expect(sw.found).toEqual([]);
        expect(sw.survivors).toEqual([]);
        expect(sw.ambiguous).toEqual([{ pid: benign.pid!, exe: "sleep", matchedBy: ["trial-path", "open-file"] }]);

        const r: Record<string, any> = {
          execution: { status: "completed" },
          notes: [],
          inventory: { verdict: "match" },
          harness: { identity: { verified: true }, accountDelivered: {} },
          auth: { credentialResidue: "none" },
          isolation: { checks: [{ id: "fresh-harness-config", status: "met", evidence: "ok" }], osConfinement: { status: "disclosed-none" }, processSweep: sw },
        };
        addPostRunChecks(r);
        const chk = r.isolation.checks.find((c: { id: string }) => c.id === "no-surviving-processes");
        expect(chk.status).toBe("not-met");
        expect(chk.evidence).toMatch(/not SIGKILLed/);
        expect(classify(r)).toBe("invalid");
      } finally {
        try {
          benign.kill("SIGKILL");
        } catch {
          /* already exited */
        }
      }
    });

    it.skipIf(process.platform === "win32")("SIGKILLs confirmed env-marker processes and never kills launcher ancestors", async () => {
      const target = spawn("/bin/sleep", ["30"], { stdio: "ignore" });
      try {
        const sw = await sweepTrialProcesses("/tmp/trial-y", "cafebabe", {
          confined: false,
          enumerate: () => [
            { pid: process.pid, exe: "node", matchedBy: ["env-marker"] },
            { pid: process.ppid, exe: "sh", matchedBy: ["env-marker"] },
            { pid: target.pid!, exe: "sleep", matchedBy: ["env-marker"] },
          ],
        });
        expect(pidAlive(target.pid!)).toBe(false);
        expect(sw.killed).toEqual([target.pid!]);
        expect(sw.found).toEqual([{ pid: target.pid!, exe: "sleep", matchedBy: ["env-marker"] }]);
        expect(sw.survivors).toEqual([]);
        expect(sw.ambiguous).toEqual([]);
      } finally {
        try {
          target.kill("SIGKILL");
        } catch {
          /* already killed */
        }
      }
    });

    it("fails closed when enumerationErrors occur under confinement", () => {
      const r: Record<string, any> = {
        execution: { status: "completed" },
        notes: [],
        inventory: { verdict: "match" },
        harness: { identity: { verified: true }, accountDelivered: {} },
        auth: { credentialResidue: "none" },
        isolation: {
          checks: [{ id: "fresh-harness-config", status: "met", evidence: "ok" }],
          osConfinement: { status: "active" },
          processSweep: {
            method: [],
            rounds: 1,
            found: [],
            killed: [],
            survivors: [],
            ambiguous: [],
            enumerationErrors: ["ps exited 1"],
            residual: "x",
          },
        },
      };
      addPostRunChecks(r);
      const chk = r.isolation.checks.find((c: { id: string }) => c.id === "no-surviving-processes");
      expect(chk.status).toBe("not-met");
      expect(chk.evidence).toMatch(/enumeration failed/);
      expect(classify(r)).toBe("invalid");
    });

    it.skipIf(process.platform === "win32")("distinguishes ps -E env tail from argv so monitoring commands carrying CZB_TRIAL_ID are ambiguous", () => {
      const plain = new Map<number, string>([
        [200, "grep CZB_TRIAL_ID=deadbeef /tmp/log"],
        [201, "/usr/bin/sleep 30"],
      ]);
      expect(extractPsEnvTail(plain, 200, "grep CZB_TRIAL_ID=deadbeef /tmp/log HOME=/Users/op")).toEqual({
        argvText: "grep CZB_TRIAL_ID=deadbeef /tmp/log",
        envText: "HOME=/Users/op",
      });
      expect(extractPsEnvTail(plain, 201, "/usr/bin/sleep 30 CZB_TRIAL_ID=deadbeef")).toEqual({
        argvText: "/usr/bin/sleep 30",
        envText: "CZB_TRIAL_ID=deadbeef",
      });
      const errors: string[] = [];
      const found = enumerateTrialProcesses(
        "/tmp/czb-missing-dir",
        "deadbeef",
        errors,
        true,
        {
          runPsPlain: () => ({
            status: 0,
            stdout: [
              "200 1 grep CZB_TRIAL_ID=deadbeef /tmp/log",
              "201 1 /usr/bin/sleep 30",
              "202 1 tail -f /tmp/log",
            ].join("\n"),
          }),
          runPsEnv: () => ({
            status: 0,
            stdout: [
              "200 1 grep CZB_TRIAL_ID=deadbeef /tmp/log HOME=/tmp",
              "201 1 /usr/bin/sleep 30 CZB_TRIAL_ID=deadbeef",
              "202 1 tail -f /tmp/log CZB_TRIAL_ID=deadbeef",
            ].join("\n"),
          }),
          runLsof: () => ({ status: 2, stdout: "p203\nn/tmp/czb-missing-dir/file\n" }),
        },
      );
      const monitor = found.find((p) => p.pid === 200)!;
      expect(isConfirmedTrialProcess(monitor)).toBe(false);
      expect(monitor.matchedBy).toContain("trial-path");
      const trialProc = found.find((p) => p.pid === 201)!;
      expect(isConfirmedTrialProcess(trialProc)).toBe(true);
      expect(trialProc.matchedBy).toContain("env-marker");
      // lsof nonzero with partial stdout and missing trialDir realpath must both record enumeration errors.
      expect(errors.some((e) => e.includes("lsof exited 2"))).toBe(true);
      expect(errors.some((e) => e.includes("sandbox identity check could not resolve"))).toBe(true);
    });
  });

  describe("interactive timeout, residual check, and contrast exclusion", () => {
    const token = { value: FAKE_TOKEN, source: "operator-login" as const, origin: "test", expiresInMinutes: 60 };

    it.skipIf(process.platform === "win32")("interactiveLeg enforces timeoutSeconds, settles even if a descendant holds fd 3, and escalates SIGTERM to SIGKILL", async () => {
      const dir = realpathSync(mkdtempSync(join(tmpdir(), "czb-ileg-")));
      const termRes = await interactiveLeg({
        command: "/bin/sh",
        argv: ["-c", "exec /bin/sleep 30"],
        env: { PATH: process.env.PATH ?? "/bin:/usr/bin" },
        cwd: dir,
        token,
        timeoutSeconds: 0.15,
        killGraceMs: 100,
      });
      expect(termRes.timedOut).toBe(true);
      expect(termRes.wallSeconds).toBeLessThan(5);

      const trapRes = await interactiveLeg({
        command: "/bin/sh",
        argv: ["-c", "trap '' TERM; while true; do /bin/sleep 1; done"],
        env: { PATH: process.env.PATH ?? "/bin:/usr/bin" },
        cwd: dir,
        token,
        timeoutSeconds: 0.15,
        killGraceMs: 100,
      });
      expect(trapRes.timedOut).toBe(true);
      expect(trapRes.signal).toBe("SIGKILL");

      // Descendant holds fd 3 open past timeoutSeconds: interactiveLeg must settle and clear main timeout timer cleanly.
      const fd3Child = await interactiveLeg({
        command: "/bin/sh",
        argv: ["-c", "sleep 2 <&3 >/dev/null 2>&1 & exit 0"],
        env: { PATH: process.env.PATH ?? "/bin:/usr/bin" },
        cwd: dir,
        token,
        timeoutSeconds: 0.6,
        killGraceMs: 50,
      });
      expect(fd3Child.timedOut).toBe(false);
      expect(fd3Child.wallSeconds).toBeLessThan(0.5);

      const okRes = await interactiveLeg({
        command: "/bin/sh",
        argv: ["-c", "exit 0"],
        env: { PATH: process.env.PATH ?? "/bin:/usr/bin" },
        cwd: dir,
        token,
        timeoutSeconds: 5,
      });
      expect(okRes.timedOut).toBe(false);
      expect(okRes.exitCode).toBe(0);
    });

    it.skipIf(process.platform === "win32")("interactive mode emits residual-skill-not-invoked as not-checked and contrast rejects interactive or missing check", async () => {
      const ledger = join(realpathSync(mkdtempSync(join(tmpdir(), "czb-il-"))), "receipts.jsonl");
      const a = await launch({ mode: "interactive", specPath: fx.writeSpec("ia", { ...conf }), claudeBin: fx.fakeClaude, keychainRead: fx.keychainRead, harnessVerifier: acceptFake, ledgerPath: ledger });
      const b = await launch({ mode: "interactive", specPath: fx.writeSpec("ib", { ...conf }), claudeBin: fx.fakeClaude, keychainRead: fx.keychainRead, harnessVerifier: acceptFake, ledgerPath: ledger });
      expect(a.status).toBe("completed");
      const ra = JSON.parse(readFileSync(a.receiptPath!, "utf-8"));
      const chk = ra.isolation.checks.find((c: { id: string }) => c.id === "residual-skill-not-invoked");
      expect(chk).toBeDefined();
      expect(chk.status).toBe("not-checked");
      expect(verifyReceipt(a.receiptPath!, { ledgerPath: ledger }).ok).toBe(true);

      const contrast = checkContrast([a.receiptPath!, b.receiptPath!], { ledgerPath: ledger });
      expect(contrast.ok).toBe(false);
      expect(contrast.errors.join("\n")).toMatch(/interactive launch cannot enter a contrast/);
      expect(contrast.errors.join("\n")).toMatch(/residual-skill-not-invoked is not-checked/);

      // Legacy receipt lacking residual-skill-not-invoked must also be rejected by checkContrast.
      const rRun = await launch({ mode: "run", specPath: fx.writeSpec("r-legacy", { ...conf }), claudeBin: fx.fakeClaude, keychainRead: fx.keychainRead, harnessVerifier: acceptFake, ledgerPath: ledger });
      const legacy = JSON.parse(readFileSync(rRun.receiptPath!, "utf-8"));
      legacy.isolation.checks = legacy.isolation.checks.filter((c: { id: string }) => c.id !== "residual-skill-not-invoked");
      const legacyPath = join(fx.base, "legacy-no-reskill.json");
      writeFileSync(legacyPath, JSON.stringify(legacy));
      const legacyContrast = checkContrast([legacyPath, rRun.receiptPath!], { ledgerPath: ledger });
      expect(legacyContrast.ok).toBe(false);
      expect(legacyContrast.errors.join("\n")).toMatch(/missing residual-skill-not-invoked check/);
    });

    it.skipIf(process.platform === "win32")("launch interactive mode enforces spec.timeoutSeconds and records timeout / invalid", async () => {
      const ledger = join(realpathSync(mkdtempSync(join(tmpdir(), "czb-ito-"))), "receipts.jsonl");
      const out = await launch({
        mode: "interactive",
        specPath: fx.writeSpec("ito", { ...conf, timeoutSeconds: 10, env: { FAKE_PLANT: "hang" } }),
        claudeBin: fx.fakeClaude,
        keychainRead: fx.keychainRead,
        harnessVerifier: acceptFake,
        ledgerPath: ledger,
      });
      expect(out.status).toBe("timeout");
      expect(out.evidenceClass).toBe("invalid");
      const r = JSON.parse(readFileSync(out.receiptPath!, "utf-8"));
      expect(r.execution.status).toBe("timeout");
      expect(r.notes.join("\n")).toMatch(/interactive session timed out after 10s/);
      expect(verifyReceipt(out.receiptPath!, { ledgerPath: ledger }).ok).toBe(true);
    }, 30_000);
  });
});
