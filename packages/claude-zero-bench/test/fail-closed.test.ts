// End-to-end launches against the fake harness (test/fake-harness.ts): every
// fail-closed path ends in a refusal code AND a receipt, and no receipt ever
// carries a secret value.

import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { treeHash } from "../src/hash.js";
import { verifyReceipt } from "../src/receipt.js";
import { launch, type LaunchOptions } from "../src/run.js";
import { probeConfinement } from "../src/seatbelt.js";
import { FAKE_TOKEN, makeFixture } from "./fixture.js";

const confinementAvailable = probeConfinement().available;
const fx = makeFixture();
const go = (spec: Record<string, unknown>, extra: Partial<LaunchOptions> = {}) =>
  launch({ mode: "run", specPath: fx.writeSpec(`s${Math.random().toString(16).slice(2)}`, spec), claudeBin: fx.fakeClaude, keychainRead: fx.keychainRead, ...extra });
const skill = () => [{ dir: fx.skillDir, sha256: treeHash(fx.skillDir) }];
const conf = confinementAvailable ? {} : { confinement: "disclosed-none" };

describe("fail-closed launches", () => {
  it("a clean placebo completes, and its receipt carries no secret", async () => {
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
      expect(r.evidenceClass).toBe(confinementAvailable ? "sandboxed-candidate" : "smoke");
      expect(verifyReceipt(out.receiptPath!).ok).toBe(true);
      // the receipt lives outside the confined trial dir
      expect(out.receiptPath!.startsWith(`${out.trialDir}/`)).toBe(false);
    } finally {
      delete process.env.ANTHROPIC_API_KEY;
    }
  });

  it("a single-skill arm admits exactly that skill", async () => {
    const out = await go({ ...conf, kind: "single-skill", skills: skill() });
    expect(out.status).toBe("completed");
    const r = JSON.parse(readFileSync(out.receiptPath!, "utf-8"));
    expect(r.inventory.observed.skills).toContain("heaven-set:canary");
    expect(r.inputs.skills[0].treeSha256).toBe(treeHash(fx.skillDir));
  });

  it.each([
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

  it("refuses a missing harness binary", async () => {
    const out = await go({ ...conf }, { claudeBin: join(fx.base, "no-such-claude") });
    expect(out.refusal?.code).toBe("HARNESS_MISSING");
    expect(existsSync(out.receiptPath!)).toBe(true);
  });

  it("refuses when subscription auth is unavailable", async () => {
    const out = await go({ ...conf }, { keychainRead: () => null });
    expect(out.refusal?.code).toBe("AUTH_UNAVAILABLE");
    expect(out.trialDir).toBeNull(); // nothing created before auth is established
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

  it("refuses an unusable trial root", async () => {
    const out = await go({ ...conf, trialRoot: join(fx.base, "missing-root") });
    expect(out.refusal?.code).toBe("TRIAL_ROOT_UNUSABLE");
    const ro = join(fx.base, "ro-root");
    mkdirSync(ro);
    chmodSync(ro, 0o500);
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

  it("refuses an ancestor that leaks project scope when confinement does not hide it", async () => {
    mkdirSync(join(fx.base, "leaky", ".claude", "agents"), { recursive: true });
    mkdirSync(join(fx.base, "leaky", "root"), { recursive: true });
    const out = await go({ confinement: "disclosed-none", trialRoot: join(fx.base, "leaky", "root") });
    expect(out.refusal?.code).toBe("ANCESTOR_CONTAMINATED");
  });

  it.runIf(!confinementAvailable)("refuses when confinement is required but unavailable", async () => {
    expect((await go({})).refusal?.code).toBe("CONFINEMENT_UNAVAILABLE");
  });

  it("without confinement the evidence class is smoke and the gaps are stated", async () => {
    const out = await go({ confinement: "disclosed-none" });
    expect(out.status).toBe("completed");
    const r = JSON.parse(readFileSync(out.receiptPath!, "utf-8"));
    expect(r.evidenceClass).toBe("smoke");
    const notMet = r.isolation.checks.filter((c: { status: string }) => c.status === "not-met").map((c: { id: string }) => c.id);
    expect(notMet).toEqual(expect.arrayContaining(["no-host-mutation", "filesystem-restriction", "subscription-auth-without-exposure"]));
  });

  it("probe stops at system:init and records the inventory", async () => {
    const out = await launch({ mode: "probe", specPath: fx.writeSpec("probe", { ...conf }), claudeBin: fx.fakeClaude, keychainRead: fx.keychainRead });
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
