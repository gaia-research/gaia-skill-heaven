// End-to-end launches against the fake harness (test/fake-harness.ts): every
// fail-closed path ends in a refusal code AND a receipt, and no receipt ever
// carries a secret value.

import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { treeHash } from "../src/hash.js";
import { verifyReceipt } from "../src/receipt.js";
import { checkContrast } from "../src/contrast.js";
import { launch, launcherIdentity, type LaunchOptions } from "../src/run.js";
import { parseArmSpec } from "../src/spec.js";
import { probeConfinement } from "../src/seatbelt.js";
import { FAKE_TOKEN, makeFixture } from "./fixture.js";

// Root passes every permission check, so a 0500 directory is writable to it and
// the product rightly accepts it. Under root only, the denial the kernel would
// give anyone else is injected for the one path listed here.
const deniedToRoot = vi.hoisted(() => new Set<string>());
vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  const accessSync: typeof fs.accessSync = (path, mode) => {
    if (deniedToRoot.has(String(path))) throw Object.assign(new Error("EACCES"), { code: "EACCES" });
    fs.accessSync(path, mode);
  };
  return { ...fs, accessSync };
});

const confinementAvailable = probeConfinement().available;
const fx = makeFixture();
// The fake harness is unsigned: the identity gate is replaced by the test seam,
// which makes every launch evidence class `invalid` by construction.
const acceptFake = () => ({ ok: true, reason: "test fake harness" });
const go = (spec: Record<string, unknown>, extra: Partial<LaunchOptions> = {}) =>
  launch({ mode: "run", specPath: fx.writeSpec(`s${Math.random().toString(16).slice(2)}`, spec), claudeBin: fx.fakeClaude, keychainRead: fx.keychainRead, harnessVerifier: acceptFake, ...extra });
/** contrast errors other than the (expected) invalid class of fake-harness receipts */
const realErrors = (c: { errors: string[] }) => c.errors.filter((e) => !/evidenceClass invalid/.test(e));
const skill = () => [{ dir: fx.skillDir, sha256: treeHash(fx.skillDir) }];
const conf = confinementAvailable ? {} : { confinement: "disclosed-none" };
const launcherClean = launcherIdentity().gitDirty === false;

describe("fail-closed launches", () => {
  it.skipIf(process.platform === "win32")("a clean placebo completes, and its receipt carries no secret", async () => {
    process.env.ANTHROPIC_API_KEY = "operator-secret-value-123";
    try {
      const out = await go({ ...conf });
      expect(out.status).toBe("completed");
      expect(out.refusal).toBeNull();
      const text = readFileSync(out.receiptPath!, "utf-8");
      expect(text).not.toContain(FAKE_TOKEN);
      expect(text).not.toContain("REFRESHFAKE");
      expect(text).not.toContain("operator-secret-value-123");
      expect(text).toContain('"ANTHROPIC_API_KEY"'); // dropped, by NAME only
      const r = JSON.parse(text);
      expect(r.arm.isPlacebo).toBe(true);
      expect(r.auth.credentialResidue).toBe("none");
      expect(r.inventory.verdict).toBe("match");
      // injected verifier => never above invalid; v2 has no sandboxed-candidate
      expect(r.evidenceClass).toBe("invalid");
      expect(r.schema).toBe("gaia.claude-zero-bench.launch-receipt/v2");
      expect(r.b5.status).toBe("not-established");
      expect(r.harness.identity).toMatchObject({ verified: false, acceptedBy: "injected-verifier (test seam)" });
      expect(r.isolation.checks.find((c: { id: string }) => c.id === "harness-identity").status).toBe("not-met");
      if (confinementAvailable) {
        expect(r.isolation.confinement.verdict).toMatch(/^(verified|partial)$/);
        for (const id of ["no-host-mutation", "cross-arm-isolation"]) expect(r.isolation.checks.find((c: { id: string }) => c.id === id).status).toBe("asserted");
        expect(r.isolation.checks.find((c: { id: string }) => c.id === "private-tmp").status).toBe("met");
      }
      expect(r.isolation.checks.find((c: { id: string }) => c.id === "workspace-clean-after-run").status).toBe("met");
      expect(r.seal.sealSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(r.isolation.checks.find((c: { id: string }) => c.id === "launcher-commit-clean").status).toBe(launcherClean ? "met" : "not-met");
      expect(r.arm.placeboVariant).toBe("doorless-floor-of-record");
      expect(r.arm.route).toBe("floor");
      expect(r.contrast.keySha256).toMatch(/^[0-9a-f]{64}$/);
      expect(verifyReceipt(out.receiptPath!).ok).toBe(true);
      // the receipt lives outside the confined trial dir
      expect(out.receiptPath!.startsWith(`${out.trialDir}/`)).toBe(false);
    } finally {
      delete process.env.ANTHROPIC_API_KEY;
    }
  });

  it.skipIf(process.platform === "win32")("a single-skill arm admits exactly that skill", async () => {
    const out = await go({ ...conf, kind: "single-skill", skills: skill() });
    expect(out.status).toBe("completed");
    const r = JSON.parse(readFileSync(out.receiptPath!, "utf-8"));
    expect(r.inventory.observed.skills).toContain("heaven-set:canary");
    expect(r.inputs.skills[0].treeSha256).toBe(treeHash(fx.skillDir));
  });

  it.skipIf(process.platform === "win32").each([
    ["skill", "INVENTORY_MISMATCH"],
    ["plugin", "INVENTORY_MISMATCH"],
    ["mcp", "INVENTORY_MISMATCH"],
    ["agent", "INVENTORY_MISMATCH"],
    ["hook", "HOOK_OBSERVED"],
    ["leak", "CREDENTIAL_RESIDUE"],
  ])("refuses a session reporting planted %s", async (plant, codeWanted) => {
    const out = await go({ ...conf, env: { FAKE_PLANT: plant } });
    expect(out.status).toBe("refused");
    expect(out.refusal?.code).toBe(codeWanted);
    expect(out.evidenceClass).toBe("invalid");
    expect(readFileSync(out.receiptPath!, "utf-8")).not.toContain(FAKE_TOKEN);
  });

  it.skipIf(process.platform === "win32")("refuses a session that never reports system:init, and names an auth failure as such", async () => {
    expect((await go({ ...conf, env: { FAKE_PLANT: "noinit" } })).refusal?.code).toBe("INIT_NOT_OBSERVED");
    expect((await go({ ...conf, env: { FAKE_PLANT: "authfail" } })).refusal?.code).toBe("AUTH_FAILED");
  });

  it("refuses a harness whose --version is unreadable", async () => {
    const bad = join(fx.base, "bad-bin", "claude");
    mkdirSync(join(fx.base, "bad-bin"), { recursive: true });
    writeFileSync(bad, "#!/bin/sh\necho garbage\n");
    chmodSync(bad, 0o755);
    expect((await go({ ...conf }, { claudeBin: bad })).refusal?.code).toBe("HARNESS_VERSION_UNREADABLE");
  });

  it("refuses an unsigned harness BEFORE auth and before running it", async () => {
    let keychainCalls = 0;
    const marker = join(fx.base, "unsigned-ran");
    const bin = join(fx.base, "unsigned-bin", "claude");
    mkdirSync(join(fx.base, "unsigned-bin"), { recursive: true });
    writeFileSync(bin, `#!/bin/sh\ntouch ${marker}\necho "9.9.9 (Claude Code)"\n`);
    chmodSync(bin, 0o755);
    const out = await launch({ mode: "run", specPath: fx.writeSpec("unsigned", { ...conf }), claudeBin: bin, keychainRead: (s) => (keychainCalls++, fx.keychainRead(s)) });
    expect(out.refusal?.code).toBe("HARNESS_UNVERIFIED");
    expect(keychainCalls).toBe(0);
    expect(existsSync(marker)).toBe(false);
    expect(out.trialDir).toBeNull();
    const r = JSON.parse(readFileSync(out.receiptPath!, "utf-8"));
    expect(r.harness.identity).toMatchObject({ verified: false, expectedTeamId: "Q6L2SF6YDW" });
    expect(r.evidenceClass).toBe("invalid");
  });

  it("refuses a skill directory without SKILL.md", async () => {
    const empty = join(fx.base, "no-skill-md");
    mkdirSync(empty, { recursive: true });
    writeFileSync(join(empty, "README.txt"), "x");
    expect((await go({ ...conf, kind: "single-skill", skills: [{ dir: empty, sha256: treeHash(empty) }] })).refusal?.code).toBe("SKILL_NOT_FOUND");
  });

  it("refuses a missing harness binary", async () => {
    const out = await go({ ...conf }, { claudeBin: join(fx.base, "no-such-claude") });
    expect(out.refusal?.code).toBe("HARNESS_MISSING");
    expect(existsSync(out.receiptPath!)).toBe(true);
  });

  it.skipIf(process.platform === "win32")("refuses when subscription auth is unavailable", async () => {
    const out = await go({ ...conf }, { keychainRead: () => null, operatorConfigDir: "/x/cfg" });
    expect(out.refusal?.code).toBe("AUTH_UNAVAILABLE");
    expect(out.trialDir).toBeNull(); // nothing created before auth is established
    // F2: the refusal names the config dir and the supported fixes, never a plain claude session
    expect(out.refusal?.message).toMatch(/operator config dir \/x\/cfg \(chosen by --operator-config-dir/);
    expect(out.refusal?.message).toMatch(/--operator-config-dir <dir>/);
    expect(out.refusal?.message).toMatch(/CLAUDE_ZERO_BENCH_OPERATOR_CONFIG_DIR/);
    expect(out.refusal?.message).toMatch(/--auth-token-file/);
    expect(out.refusal?.message).not.toMatch(/start (a|an interactive) .*claude.* session|run `?claude`?/i);
  });

  it("refuses a skill hash mismatch", async () => {
    const out = await go({ ...conf, kind: "single-skill", skills: [{ dir: fx.skillDir, sha256: "0".repeat(64) }] });
    expect(out.refusal?.code).toBe("SKILL_HASH_MISMATCH");
  });

  it("refuses an unknown arm kind", async () => {
    expect((await go({ kind: "hell-max" })).refusal?.code).toBe("UNKNOWN_ARM_KIND");
  });

  it("refuses a product floor requested as the placebo", async () => {
    expect((await go({ kind: "product-floor", analysisRole: "placebo" })).refusal?.code).toBe("PRODUCT_FLOOR_AS_PLACEBO");
  });

  it.skipIf(process.platform === "win32")("refuses an unusable trial root", async () => {
    const out = await go({ ...conf, trialRoot: join(fx.base, "missing-root") });
    expect(out.refusal?.code).toBe("TRIAL_ROOT_UNUSABLE");
    const ro = join(fx.base, "ro-root");
    mkdirSync(ro);
    chmodSync(ro, 0o500);
    if (process.getuid?.() === 0) deniedToRoot.add(ro);
    try {
      expect((await go({ ...conf, trialRoot: ro })).refusal?.code).toBe("TRIAL_ROOT_UNUSABLE");
    } finally {
      chmodSync(ro, 0o700);
    }
  });

  it("refuses forbidden inherited/extra env names in the spec", async () => {
    expect((await go({ ...conf, env: { CLAUDE_CODE_OAUTH_TOKEN: "x" } })).refusal?.code).toBe("ENV_FORBIDDEN");
  });

  it("refuses a contaminated seed", async () => {
    const seed = join(fx.base, "dirty-seed");
    mkdirSync(join(seed, "ws", ".claude", "skills", "planted"), { recursive: true });
    writeFileSync(join(seed, "ws", ".claude", "skills", "planted", "SKILL.md"), "---\nname: planted\n---\n");
    const out = await go({ ...conf, workspace: { seed, sha256: treeHash(seed) } });
    expect(out.refusal?.code).toBe("SEED_CONTAMINATED");
  });

  it.skipIf(process.platform === "win32")("refuses an ancestor that leaks project scope when confinement does not hide it", async () => {
    mkdirSync(join(fx.base, "leaky", ".claude", "agents"), { recursive: true });
    mkdirSync(join(fx.base, "leaky", "root"), { recursive: true });
    const out = await go({ confinement: "disclosed-none", trialRoot: join(fx.base, "leaky", "root") });
    expect(out.refusal?.code).toBe("ANCESTOR_CONTAMINATED");
  });

  it.runIf(!confinementAvailable)("refuses when confinement is required but unavailable", async () => {
    expect((await go({})).refusal?.code).toBe("CONFINEMENT_UNAVAILABLE");
  });

  it.skipIf(process.platform === "win32")("without confinement the gaps are stated", async () => {
    const out = await go({ confinement: "disclosed-none" });
    expect(out.status).toBe("completed");
    const r = JSON.parse(readFileSync(out.receiptPath!, "utf-8"));
    expect(r.evidenceClass).toBe("invalid"); // the injected verifier caps it
    expect(r.isolation.confinement).toBeUndefined();
    const notMet = r.isolation.checks.filter((c: { status: string }) => c.status === "not-met").map((c: { id: string }) => c.id);
    expect(notMet).toEqual(expect.arrayContaining(["no-host-mutation", "filesystem-restriction", "subscription-auth-without-exposure"]));
  });

  it.skipIf(process.platform === "win32")("probe stops at system:init and records the inventory", async () => {
    const out = await launch({ mode: "probe", specPath: fx.writeSpec("probe", { ...conf }), claudeBin: fx.fakeClaude, keychainRead: fx.keychainRead, harnessVerifier: acceptFake });
    expect(out.status).toBe("completed");
    expect(JSON.parse(readFileSync(out.receiptPath!, "utf-8")).inventory.verdict).toBe("match");
  });
});

describe("verify-receipt", () => {
  it("flags secret material and inconsistent placebo claims", () => {
    const p = join(fx.base, "bad-receipt.json");
    writeFileSync(
      p,
      JSON.stringify({
        schema: "gaia.claude-zero-bench.launch-receipt/v1", receiptId: "x", createdAt: "x", command: "run", launcher: {}, harness: {},
        arm: { kind: "product-floor", isPlacebo: true, isProductFloorComparison: false }, execution: { status: "completed" },
        isolation: { checks: [], osConfinement: {} }, inventory: { verdict: "match" }, auth: { note: FAKE_TOKEN }, evidenceClass: "smoke", notes: [],
      }),
    );
    const v = verifyReceipt(p);
    expect(v.ok).toBe(false);
    expect(v.errors.join("\n")).toMatch(/secret/);
    expect(v.errors.join("\n")).toMatch(/placebo/);
  });
});

describe("refusal receipts", () => {
  it("a product floor refused as placebo still verifies and is labelled", async () => {
    const out = await go({ kind: "product-floor", analysisRole: "placebo" });
    const r = JSON.parse(readFileSync(out.receiptPath!, "utf-8"));
    expect(r.arm.isProductFloorComparison).toBe(true);
    expect(r.arm.isPlacebo).toBe(false);
    expect(verifyReceipt(out.receiptPath!).ok).toBe(true);
  });
});

describe("route-matched placebo and contrasts", () => {
  it.skipIf(process.platform === "win32")("a route-matched placebo launches on the curated route with an empty heaven-set", async () => {
    const out = await go({ ...conf, kind: "route-matched-placebo", tools: ["Read", "Skill"] });
    expect(out.status).toBe("completed");
    const r = JSON.parse(readFileSync(out.receiptPath!, "utf-8"));
    expect(r.arm).toMatchObject({ route: "curated", isPlacebo: true, placeboVariant: "route-matched" });
    expect(r.inventory.verdict).toBe("match");
    expect(r.inventory.observed.skills.filter((s: string) => s.startsWith("heaven-set:"))).toEqual([]);
    expect(r.composition.benchSettings).toContain("enabledPlugins");
    expect(r.composition.harnessArgv).toContain("--plugin-dir");
    expect(verifyReceipt(out.receiptPath!).ok).toBe(true);
  });

  it.skipIf(process.platform === "win32")("contrast accepts a skill arm with its route-matched placebo and refuses the doorless floor", async () => {
    const tools = { tools: ["Read", "Skill"] };
    const treat = await go({ ...conf, ...tools, kind: "single-skill", skills: skill() });
    const rmp = await go({ ...conf, ...tools, kind: "route-matched-placebo" });
    const floor = await go({ ...conf, ...tools });
    const ok = checkContrast([treat.receiptPath!, rmp.receiptPath!]);
    expect(realErrors(ok)).toEqual([]);
    expect(ok.ok).toBe(false); // fake-harness receipts are invalid by construction
    const mixed = checkContrast([treat.receiptPath!, floor.receiptPath!]);
    expect(mixed.ok).toBe(false);
    expect(mixed.mixedRoute).toBe(true);
    expect(mixed.errors.join("\n")).toMatch(/mixed routes/);
    // keys differ in residual surface too (the floor drops Skill and slash commands)
    expect(JSON.parse(readFileSync(treat.receiptPath!, "utf-8")).contrast.keySha256).not.toBe(JSON.parse(readFileSync(floor.receiptPath!, "utf-8")).contrast.keySha256);
  });

  it("contrast names a differing field (model) and refuses refused/probe receipts", async () => {
    const a = await go({ ...conf, kind: "route-matched-placebo", tools: ["Read", "Skill"] });
    const b = await go({ ...conf, kind: "single-skill", skills: skill(), tools: ["Read", "Skill"], model: "claude-other-1" });
    const res = checkContrast([a.receiptPath!, b.receiptPath!]);
    expect(res.ok).toBe(false);
    expect(res.errors.join("\n")).toMatch(/model differs/);
    const refused = await go({ kind: "product-floor", analysisRole: "placebo" });
    expect(checkContrast([a.receiptPath!, refused.receiptPath!]).errors.join("\n")).toMatch(/only completed trials/);
  });

  it("verify-receipt detects a receipt whose route or contrast key was edited", async () => {
    const out = await go({ ...conf, kind: "route-matched-placebo", tools: ["Read", "Skill"] });
    const r = JSON.parse(readFileSync(out.receiptPath!, "utf-8"));
    r.run.model = "edited";
    r.arm.route = "floor";
    const p = join(fx.base, "edited.receipt.json");
    writeFileSync(p, JSON.stringify(r));
    const v = verifyReceipt(p);
    expect(v.errors.join("\n")).toMatch(/contrast.key/);
    expect(v.errors.join("\n")).toMatch(/arm.route floor does not match/);
  });
});

describe("prompt template + per-arm trigger", () => {
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  const file = (name: string, body: string) => {
    const p = join(fx.base, name);
    writeFileSync(p, body);
    return { file: p, sha256: sha(body) };
  };
  const TPL = "Solve the task in ws/.{{TRIGGER}}\nReply with OK\n";
  const tpl = file("tpl.txt", TPL);
  const trig = file("trigger.txt", " Use the canary skill first.");
  const armPrompt = (trigger: string, name: string) => file(name, TPL.replace("{{TRIGGER}}", trigger));
  const tools = { tools: ["Read", "Skill"] };

  it.skipIf(process.platform === "win32")("a treatment with its trigger and a placebo with an empty slot are comparable; the variation is reported", async () => {
    const treat = await go({ ...conf, ...tools, kind: "single-skill", skills: skill(), prompt: { ...armPrompt(" Use the canary skill first.", "p-treat.txt"), template: tpl, trigger: trig } });
    const plac = await go({ ...conf, ...tools, kind: "route-matched-placebo", prompt: { ...armPrompt("", "p-plac.txt"), template: tpl } });
    expect(treat.status).toBe("completed");
    const r = JSON.parse(readFileSync(treat.receiptPath!, "utf-8"));
    expect(r.inputs.prompt).toMatchObject({ templateSha256: tpl.sha256, triggerSha256: trig.sha256 });
    expect(r.contrast.key.promptSha256).toBeNull();
    expect(r.contrast.key.promptTemplateSha256).toBe(tpl.sha256);
    const c = checkContrast([treat.receiptPath!, plac.receiptPath!]);
    expect(realErrors(c)).toEqual([]);
    expect(c.promptVariesByArm).toBe(true);
    expect(c.warnings.join("\n")).toMatch(/PROMPT VARIES BY ARM/);
    expect(c.arms.map((a) => a.triggerSha256)).toEqual([trig.sha256, null]);
  });

  it("refuses a prompt that differs from its template outside the trigger slot", async () => {
    const bad = file("p-bad.txt", "Solve the task in ws/. Use the canary skill first.\nReply with OK and also cheat\n");
    expect((await go({ ...conf, ...tools, kind: "single-skill", skills: skill(), prompt: { ...bad, template: tpl, trigger: trig } })).refusal?.code).toBe("PROMPT_COMPOSITION_MISMATCH");
    const noSlot = file("tpl-noslot.txt", "No slot here\n");
    expect((await go({ ...conf, prompt: { ...file("p-ns.txt", "No slot here\n"), template: noSlot } })).refusal?.code).toBe("PROMPT_COMPOSITION_MISMATCH");
    expect((await go({ ...conf, prompt: { ...armPrompt("", "p-x.txt"), template: { ...tpl, sha256: "0".repeat(64) } } })).refusal?.code).toBe("PROMPT_HASH_MISMATCH");
  });

  it("stays fail-closed: a templated arm vs an untemplated arm, or two different templates, are refused", async () => {
    const templated = await go({ ...conf, ...tools, kind: "route-matched-placebo", prompt: { ...armPrompt("", "p-t1.txt"), template: tpl } });
    const plain = await go({ ...conf, ...tools, kind: "single-skill", skills: skill(), prompt: armPrompt(" Use the canary skill first.", "p-plain.txt") });
    expect(checkContrast([templated.receiptPath!, plain.receiptPath!]).errors.join("\n")).toMatch(/prompt(Sha256|TemplateSha256) differs/);
    const TPL2 = "Different task.{{TRIGGER}}\n";
    const tpl2 = file("tpl2.txt", TPL2);
    const other = await go({ ...conf, ...tools, kind: "single-skill", skills: skill(), prompt: { ...file("p-o.txt", TPL2.replace("{{TRIGGER}}", " Use the canary skill first.")), template: tpl2, trigger: trig } });
    const res = checkContrast([templated.receiptPath!, other.receiptPath!]);
    expect(res.ok).toBe(false);
    expect(res.errors.join("\n")).toMatch(/promptTemplateSha256 differs/);
    expect(res.promptVariesByArm).toBe(false);
  });

  it("spec validation: trigger needs a template; unknown template fields refused", () => {
    expect(() => parseArmSpec(fx.spec({ prompt: { file: fx.promptFile, sha256: "a".repeat(64), trigger: trig } }))).toThrow(/only valid with prompt.template/);
    expect(() => parseArmSpec(fx.spec({ prompt: { file: fx.promptFile, sha256: "a".repeat(64), template: { ...tpl, extra: 1 } } }))).toThrow(/not a known field/);
  });
});
