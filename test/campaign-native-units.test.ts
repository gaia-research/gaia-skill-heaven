// U11: native work units. A unit that needs no skill cites the recon gap that found nothing (no-match or refused)
// instead of a candidate card. Every fixture here is produced by the product (executeCampaignTool through the
// ProductRun harness), never a hand-written charter shape.
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CampaignStore, renderCampaignManifest } from "../packages/skill-summon/src/index.js";
import {
  ProductRun,
  approve,
  approvedToEnd,
  openToNativeProposal,
  PACKET,
} from "./proof-check-product-run.js";

type Rec = Record<string, unknown>;
const runs: ProductRun[] = [];
afterEach(() => {
  for (const r of runs.splice(0)) rmSync(r.parent, { recursive: true, force: true });
});
async function start(): Promise<ProductRun> {
  const run = await ProductRun.start();
  runs.push(run);
  return run;
}
const OPEN = { op: "open", goal: "Close the retrieval-lag issue", workUniverse: ["packages/core"], repositories: ["gaia-research/gaia-skill-heaven"], acceptanceCommands: ["npm test"], humanOnlyOperations: ["merge"], stopConditions: ["authority boundary"] };
const BOUNDS = { recoverLimit: 2, reopenLimit: 1, sessionRetention: 3 };
const err = (r: Rec) => (r.error as { code: string; message: string; retryable: boolean });

/** Open and reconnoitre: gap 0 matches, gaps 1 and 2 are no-match, and a refused-style second recon is not needed. */
async function reconMixed(run: ProductRun) {
  await run.campaign(OPEN);
  const recon = await run.campaign({ op: "recon", gaps: ["security audit", "zxqv nothing alpha", "zxqv nothing beta"] });
  const r = recon.recon as { reconId: string; gaps: { status: string; candidates: { cardRef: string }[] }[] };
  expect(r.gaps.map((g) => g.status)).toEqual(["matched", "no-match", "no-match"]);
  return r;
}

describe("native work units: propose", () => {
  it("accepts a native-only charter whose every gap was a no-match", async () => {
    const run = await start();
    const { recon } = await openToNativeProposal(run);
    expect(recon.gaps.every((g) => g.status === "no-match")).toBe(true);
    const proposed = run.results.find((r) => r.op === "propose")!.result;
    expect(proposed.ok).toBe(true);
    const charter = proposed.charter as { allowedSkills: string[]; queue: Rec[] };
    expect(charter.allowedSkills).toEqual([]);
    expect(charter.queue).toEqual([
      { id: "u1", reconCitation: `recon:${recon.reconId}:gap:0` },
      { id: "u2", reconCitation: `recon:${recon.reconId}:gap:1` },
    ]);
    const template = proposed.charterTemplate as { arsenal: unknown[]; nativeUnits: Rec[] };
    expect(template.arsenal).toEqual([]);
    expect(template.nativeUnits.map((u) => [u.id, u.gapIndex, u.gapStatus, u.gapRef])).toEqual([
      ["u1", 0, "no-match", `recon:${recon.reconId}:gap:0`],
      ["u2", 1, "no-match", `recon:${recon.reconId}:gap:1`],
    ]);
  });

  it("accepts a mixed charter: a card unit and a native unit", async () => {
    const run = await start();
    const { recon } = await openToNativeProposal(run, { mixed: true });
    const proposed = run.results.find((r) => r.op === "propose")!.result;
    expect(proposed.ok).toBe(true);
    const charter = proposed.charter as { allowedSkills: string[]; queue: Rec[] };
    expect(charter.allowedSkills).toEqual(["audit/security-review"]);
    expect(charter.queue[0]).toMatchObject({ id: "u1", skill: "audit/security-review", reconCitation: recon.gaps[0]!.candidates[0]!.cardRef });
    expect(charter.queue[1]).toEqual({ id: "u2", reconCitation: `recon:${recon.reconId}:gap:1` });
    const manifest = proposed.manifest as { entries: unknown[]; nativeEntries: Rec[] };
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.nativeEntries).toHaveLength(1);
  });

  it("a string entry in gap form is a native unit", async () => {
    const run = await start();
    const r = await reconMixed(run);
    const out = await run.campaign({ op: "propose", reconId: r.reconId, arsenal: [`recon:${r.reconId}:gap:2`], ...BOUNDS });
    expect(out.ok).toBe(true);
  });

  it("refuses a native citation of a matched gap", async () => {
    const run = await start();
    const r = await reconMixed(run);
    const out = await run.campaign({ op: "propose", reconId: r.reconId, arsenal: [{ gapRef: `recon:${r.reconId}:gap:0` }], ...BOUNDS });
    expect(out.refused).toBe(true);
    expect(err(out).code).toBe("native-gap-matched");
    expect(err(out).retryable).toBe(false);
  });

  it("refuses a gap index that does not exist", async () => {
    const run = await start();
    const r = await reconMixed(run);
    const out = await run.campaign({ op: "propose", reconId: r.reconId, arsenal: [{ gapRef: `recon:${r.reconId}:gap:9` }], ...BOUNDS });
    expect(err(out).code).toBe("native-gap-unknown");
  });

  it("refuses a gap of another recon record than the one the proposal cites", async () => {
    const run = await start();
    const r = await reconMixed(run);
    const out = await run.campaign({ op: "propose", reconId: r.reconId, arsenal: [{ gapRef: "recon:recon-other:gap:1" }], ...BOUNDS });
    expect(err(out).code).toBe("native-gap-wrong-recon");
  });

  it("refuses an entry that mixes a card and a gap citation", async () => {
    const run = await start();
    const r = await reconMixed(run);
    const out = await run.campaign({ op: "propose", reconId: r.reconId, arsenal: [{ cardRef: r.gaps[0]!.candidates[0]!.cardRef, gapRef: `recon:${r.reconId}:gap:1` }], ...BOUNDS });
    expect(err(out).code).toBe("mixed-arsenal-citation");
  });

  it("refuses a native unit that names a skill", async () => {
    const run = await start();
    const r = await reconMixed(run);
    const out = await run.campaign({ op: "propose", reconId: r.reconId, arsenal: [{ gapRef: `recon:${r.reconId}:gap:1`, skill: "audit/security-review" }], ...BOUNDS });
    expect(err(out).code).toBe("native-unit-skill-conflict");
  });

  it("still refuses a proposal with zero entries, and says an entry may cite a card or a gap", async () => {
    const run = await start();
    const r = await reconMixed(run);
    const out = await run.campaign({ op: "propose", reconId: r.reconId, arsenal: [], ...BOUNDS });
    expect(err(out).code).toBe("empty-arsenal");
    expect(err(out).message).toMatch(/recon card.*no-match\/refused recon gap/);
  });

  it("the server never creates a native unit from recon: an all no-match recon leaves RECON with an empty queue and no new event", async () => {
    const run = await start();
    await run.campaign(OPEN);
    const recon = await run.campaign({ op: "recon", gaps: ["zxqv nothing alpha"] });
    const store = await CampaignStore.load(run.root);
    expect(store.state.state).toBe("RECON");
    expect(store.state.queue).toEqual([]);
    expect(store.trace.map((e) => e.trigger)).toEqual(["open", "recon"]);
    const traced = readFileSync(store.tracePath, "utf8");
    expect(traced).not.toMatch(/no-match|noMatch|margin|score/);
    expect(JSON.stringify(recon.traceRecon)).not.toMatch(/no-match|gap:0/);
    const out = await run.campaign({ op: "propose", reconId: (recon.recon as { reconId: string }).reconId, arsenal: [], ...BOUNDS });
    expect(err(out).code).toBe("empty-arsenal");
  });

  it("the charter digest covers the gap references", async () => {
    const a = await start();
    const b = await start();
    const first = await openToNativeProposal(a);
    await b.campaign(OPEN);
    const recon = await b.campaign({ op: "recon", gaps: ["zxqv nothing alpha", "zxqv nothing beta"] });
    const rid = (recon.recon as { reconId: string }).reconId;
    // Same two units, but both cite gap 1: only the gap references differ.
    await b.campaign({ op: "propose", reconId: rid, arsenal: [{ id: "u1", gapRef: `recon:${rid}:gap:1` }, { id: "u2", gapRef: `recon:${rid}:gap:1` }], ...BOUNDS });
    const da = (a.results.find((r) => r.op === "propose")!.result as Rec).charterSha256;
    const db = (b.results.find((r) => r.op === "propose")!.result as Rec).charterSha256;
    expect(first.proposal.arsenal).toHaveLength(2);
    expect(da).not.toBe(db);
  });
});

describe("native work units: render", () => {
  it("shows no skill, no capability found with the gap status, and absent lenses; no score or margin", async () => {
    const run = await start();
    await openToNativeProposal(run, { mixed: true });
    const proposed = run.results.find((r) => r.op === "propose")!.result;
    const text = String(proposed.rendered);
    expect(text).toMatch(/Native units \(1 item\(s\)\): no skill/);
    expect(text).toMatch(/"u2" · no skill · phase "execution" · gap \[1\] "zxqv nothing beta" · no-match · No capability found/);
    expect(text).toMatch(/skill none \(native unit\)/);
    expect(text).toMatch(/native unit, no skill .*retrieval \(absent-not-measured.*freshness \(absent-unavailable/);
    const manifestText = renderCampaignManifest(proposed.manifest as never);
    expect(manifestText).toMatch(/Native entry \[0\] no skill/);
    expect(manifestText).toMatch(/Gap \[1\].*no-match · No capability found/);
    for (const lens of ["retrieval", "lane", "installability", "arbor", "graph", "freshness"]) {
      expect(manifestText.split("\n").filter((l) => l.startsWith(`  Lens [${lens}]`)).some((l) => /absent/.test(l))).toBe(true);
    }
    const nativePart = manifestText.slice(manifestText.indexOf("Native entries"), manifestText.indexOf("  Note:"));
    expect(nativePart).not.toMatch(/score|margin/i);
  });
});

describe("native work units: execution", () => {
  it("next hands out a native unit with no skill; report pass completes it", async () => {
    const run = await start();
    await openToNativeProposal(run);
    await run.campaign({ op: "decide" }, approve);
    const next = await run.campaign({ op: "next" });
    expect(next.unit).toMatchObject({ id: "u1", skill: null, state: "active" });
    const pass = await run.campaign({ op: "report", unitId: "u1", outcome: "pass", command: "npm test", exitCode: 0, output: "ok" });
    expect(pass.ok).toBe(true);
    const store = await CampaignStore.load(run.root);
    expect(store.state.completed).toBe(1);
  });

  it("report fail takes the recover path for a native unit, and an incident over it names no skill", async () => {
    const run = await start();
    await openToNativeProposal(run);
    await run.campaign({ op: "decide" }, approve);
    await run.campaign({ op: "next" });
    const fail = await run.campaign({ op: "report", unitId: "u1", outcome: "fail", command: "npm test", exitCode: 1, output: "1 failed" });
    expect(fail.ok).toBe(true);
    expect(fail.unit).toMatchObject({ id: "u1", skill: null, state: "recovering", recoverCount: 1 });
    await run.campaign({ op: "recon", gaps: ["index diff"], workUnit: "u1" });
    await run.summonUnplanned("index diff", "ops/index-diff", "u1");
    const inc = await run.campaign({ op: "incident", packet: PACKET });
    expect(inc.ok, JSON.stringify(inc.error)).toBe(true);
    const store = await CampaignStore.load(run.root);
    expect(store.state.incident?.skills).toEqual([]);
  });

  it("a summon while working a native unit is an unplanned summon, recorded as today", async () => {
    const run = await start();
    await openToNativeProposal(run);
    await run.campaign({ op: "decide" }, approve);
    await run.campaign({ op: "next" });
    await run.summonUnplanned("index diff", "ops/index-diff", "u1");
    const store = await CampaignStore.load(run.root);
    const entry = store.trace.at(-1)!;
    expect(entry).toMatchObject({ trigger: "summon", signal: "unplanned", workUnit: "u1", skills: ["ops/index-diff"] });
  });
});

describe("native work units: verifier and checker", () => {
  const SCRIPT = join(import.meta.dirname, "../scripts/proof-check.mjs");
  const ZERO = join(import.meta.dirname, "../packages/core/bin/skill-zero.mjs");
  const check = (args: string[]) => {
    const r = spawnSync(process.execPath, [SCRIPT, ...args, "--json"], { encoding: "utf8", env: { PATH: process.env.PATH ?? "", HOME: process.env.TMPDIR ?? "/tmp", VITEST: "true" } });
    return { status: r.status, json: JSON.parse(r.stdout) as { verdict: string; steps: { id: string; status: string; evidence?: string[]; reason?: string }[] } };
  };

  for (const mixed of [false, true]) {
    it(`${mixed ? "a mixed" : "a native-only"} run verifies with skill-zero --campaign-verify and is graded 13 of 13`, async () => {
      const run = await start();
      await openToNativeProposal(run, { mixed });
      await run.campaign({ op: "decide" }, approve);
      await approvedToEnd(run);
      const store = await CampaignStore.load(run.root);
      const verify = spawnSync(process.execPath, [ZERO, "--campaign-verify", store.tracePath], { encoding: "utf8" });
      expect(verify.status, verify.stderr).toBe(0);
      const graded = check([run.root, "--harness-log", run.writeLog()]);
      const byId = Object.fromEntries(graded.json.steps.map((s) => [s.id, s]));
      expect(byId.manifest!.status, JSON.stringify(byId.manifest)).toBe("ok");
      expect(byId.lenses!.status, JSON.stringify(byId.lenses)).toBe("ok");
      expect(JSON.stringify(byId.lenses)).toContain("native");
      expect(graded.json.verdict).toMatch(/every §8 step has its entry \(13 of 13\)/);
    });
  }

  it("a native entry whose gap matched in recon.json fails the lens step", async () => {
    const run = await start();
    await openToNativeProposal(run);
    await run.campaign({ op: "decide" }, approve);
    await approvedToEnd(run);
    const store = await CampaignStore.load(run.root);
    const charterPath = join(store.campaignDir, "charter.json");
    const strategy = JSON.parse(readFileSync(charterPath, "utf8")) as { manifest: { nativeEntries: Rec[] } };
    strategy.manifest.nativeEntries[0]!.gapStatus = "matched";
    const { writeFileSync } = await import("node:fs");
    writeFileSync(charterPath, JSON.stringify(strategy, null, 2));
    const graded = check([run.root, "--harness-log", run.writeLog()]);
    expect(graded.json.verdict).not.toMatch(/13 of 13/);
  });
});
