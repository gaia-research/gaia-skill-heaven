// U11: native work units. A unit that needs no skill cites the recon gap that found nothing (no-match or refused)
// instead of a candidate card. Every fixture here is produced by the product (executeCampaignTool through the
// ProductRun harness), never a hand-written charter shape.
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CAMPAIGN_SCHEMA_IDS,
  tryBuildCampaignManifest,
  type CampaignCharter,
  type CampaignManifest,
  type CampaignReconRecordInput,
} from "../packages/core/src/index.js";
import {
  CampaignStore,
  checkNativeUnitsAgainstRecon,
  computeCharterCoreSha256,
  formatCharterSha256Clause,
  renderCampaignManifest,
  type CampaignCharterTemplate,
  type PersistedCampaignCharterStrategy,
} from "../packages/skill-summon/src/index.js";
import { loadOrInitializeWorkUnitQueue } from "../packages/skill-summon/src/campaign/ops/checkpoint.js";
import {
  ProductRun,
  approve,
  approvedToEnd,
  openToNativeProposal,
  amendForm,
  answerWith,
  PACKET,
} from "./proof-check-product-run.js";

type Rec = Record<string, unknown>;
const SCRIPT = join(import.meta.dirname, "../scripts/proof-check.mjs");
function checkScript(args: string[]) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args, "--json"], { encoding: "utf8", env: { PATH: process.env.PATH ?? "", HOME: process.env.TMPDIR ?? "/tmp", VITEST: "true" } });
  return { status: r.status, json: JSON.parse(r.stdout) as { verdict: string; steps: { id: string; status: string; evidence?: string[]; reason?: string }[] } };
}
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
    await openToNativeProposal(a);
    await b.campaign(OPEN);
    const recon = await b.campaign({ op: "recon", gaps: ["zxqv nothing alpha", "zxqv nothing beta"] });
    const rid = (recon.recon as { reconId: string }).reconId;
    // Same ids and order, the two gap references swapped: only the gap references differ.
    await b.campaign({ op: "propose", reconId: rid, arsenal: [{ id: "u1", gapRef: `recon:${rid}:gap:1` }, { id: "u2", gapRef: `recon:${rid}:gap:0` }], ...BOUNDS });
    const da = (a.results.find((r) => r.op === "propose")!.result as Rec).charterSha256;
    const db = (b.results.find((r) => r.op === "propose")!.result as Rec).charterSha256;
    expect(da).not.toBe(db);
  });

  it("refuses two native units for one gap (one gap, one native unit)", async () => {
    const run = await start();
    const r = await reconMixed(run);
    const out = await run.campaign({ op: "propose", reconId: r.reconId, arsenal: [{ id: "a", gapRef: `recon:${r.reconId}:gap:1` }, { id: "b", gapRef: `recon:${r.reconId}:gap:1` }], ...BOUNDS });
    expect(err(out).code).toBe("duplicate-native-unit");
    expect(err(out).retryable).toBe(false);
  });

  it("an explicit unit id shared with another unit gets a fresh suffix, never a duplicate", async () => {
    const run = await start();
    const r = await reconMixed(run);
    const out = await run.campaign({ op: "propose", reconId: r.reconId, arsenal: [{ id: "x", gapRef: `recon:${r.reconId}:gap:1` }, { id: "x", gapRef: `recon:${r.reconId}:gap:2` }, { id: "x-2", cardRef: r.gaps[0]!.candidates[0]!.cardRef }], ...BOUNDS });
    expect(out.ok, JSON.stringify(out.error)).toBe(true);
    const ids = ((out.charter as { queue: { id: string }[] }).queue).map((q) => q.id);
    expect(new Set(ids).size).toBe(3);
  });

  it("a gap-shaped cardRef or reconCitation never becomes a native unit", async () => {
    const run = await start();
    const r = await reconMixed(run);
    for (const field of ["cardRef", "reconCitation"]) {
      const out = await run.campaign({ op: "propose", reconId: r.reconId, arsenal: [{ [field]: `recon:${r.reconId}:gap:1` }], ...BOUNDS });
      expect(err(out).code).toBe("gap-citation-in-card-field");
    }
  });
});

describe("native work units: every path that accepts a charter checks the recon record", () => {
  it("amend cannot introduce a native unit (the queue is fixed), citing a matched gap or a missing index", async () => {
    const run = await start();
    const { recon } = await openToNativeProposal(run, { mixed: true });
    const queue = (run.results.find((r) => r.op === "propose")!.result.charter as { queue: Rec[] }).queue;
    for (const cite of [`recon:${recon.reconId}:gap:0`, `recon:${recon.reconId}:gap:9`]) {
      const out = await run.campaign({ op: "amend", queue: [...queue, { id: "extra", reconCitation: cite }] }, amendForm);
      expect(out.ok).not.toBe(true);
      expect(JSON.stringify(out)).toMatch(/cannot-alter-queue-on-amend/);
    }
    const ok = await run.campaign({ op: "amend", recoverLimit: 3 }, amendForm);
    expect(ok.ok, JSON.stringify(ok.error)).toBe(true);
    const store = await CampaignStore.load(run.root);
    expect(store.corrupted).toBe(false);
    expect(store.state.charter!.queue.filter((q) => q.skill === undefined)).toHaveLength(1);
  });

  /**
   * A charter a buggy or hostile writer commits through the store: hash-consistent (clauses and digests recomputed),
   * a native unit citing `gapIndex` of the real recon. Returns the run, whether the write itself was refused, and the store after.
   */
  async function commitForged(gapIndex: number) {
    const run = await start();
    await run.campaign(OPEN);
    const recon = await run.campaign({ op: "recon", gaps: ["security audit", "zxqv nothing alpha"] });
    const record = recon.recon as unknown as CampaignReconRecordInput;
    const rid = record.reconId;
    const ref = `recon:${rid}:gap:${gapIndex}`;
    const gapQuery = record.gaps[gapIndex]?.query ?? "nothing";
    const manifest = tryBuildCampaignManifest(record, [], []);
    if (!manifest.ok) throw new Error(manifest.error);
    const queue = [{ id: "f1", reconCitation: ref }];
    const charter = { schema: CAMPAIGN_SCHEMA_IDS.charter, revision: 1, goal: "g", allowedSkills: [], queue, recoverLimit: 2, reopenLimit: 1, sessionRetention: 3, clauses: ["recon-cited"], acceptanceCommands: ["npm test"] } as CampaignCharter;
    const template = { schema: CAMPAIGN_SCHEMA_IDS.charter, revision: 1, reconId: rid, goal: "g", phases: ["recon", "decisions", "execution", "convergence"], arsenal: [], nativeUnits: [{ id: "f1", gapIndex, gap: gapQuery, gapRef: ref, gapStatus: "no-match", phase: "execution" }], allowedSkills: [], queue, authority: { automatic: [], humanOnly: ["merge"] }, recoverLimit: 2, reopenLimit: 1, sessionRetention: 3, checkpoints: [], stops: [], clauses: ["recon-cited"], acceptanceCommands: ["npm test"], charterSha256: "a".repeat(64), shortDigest: "a".repeat(12) } as unknown as CampaignCharterTemplate;
    const core = computeCharterCoreSha256({ schema: CAMPAIGN_SCHEMA_IDS.charter, reconId: rid, charter, charterTemplate: template, manifest: manifest.manifest });
    const clause = formatCharterSha256Clause(1, core);
    const sealed = { ...charter, clauses: [...charter.clauses, clause] } as CampaignCharter;
    const strategy = { schema: CAMPAIGN_SCHEMA_IDS.charter, charter: sealed, charterTemplate: { ...template, clauses: [...template.clauses, clause] }, manifest: manifest.manifest, reconId: rid, charterSha256: "a".repeat(64), shortDigest: "a".repeat(12) } as unknown as PersistedCampaignCharterStrategy;
    const store = await CampaignStore.load(run.root);
    let writeError: string | null = null;
    try {
      await store.proposeCharter(sealed, strategy);
    } catch (e) {
      writeError = e instanceof Error ? e.message : String(e);
    }
    return { run, writeError, reloaded: await CampaignStore.load(run.root), rid };
  }

  for (const [label, gapIndex] of [["a matched gap", 0], ["a gap index that does not exist", 9]] as const) {
    it(`a hash-consistent charter whose native unit cites ${label} is refused by the store, and proof-check cannot grade it`, async () => {
      const f = await commitForged(gapIndex);
      // The pure core check sees only the recon id; the store check against the hash-verified recon.json is the guard.
      const refused = f.writeError !== null ? /native|recon/i.test(f.writeError) : f.reloaded.corrupted && /native|recon/i.test(f.reloaded.error ?? "");
      expect(refused, `${f.writeError} / ${f.reloaded.error}`).toBe(true);
      const graded = checkScript([f.run.root]);
      const lens = graded.json.steps.find((x) => x.id === "lenses")!;
      expect(lens.status).toBe("MISSING");
      expect(graded.json.verdict).not.toMatch(/13 of 13/);
    });
  }

  it("native units, skill-less queue items and manifest entries must match in both directions", async () => {
    const run = await start();
    await openToNativeProposal(run, { mixed: true });
    const p = run.results.find((r) => r.op === "propose")!.result as unknown as { charter: CampaignCharter; charterTemplate: CampaignCharterTemplate; manifest: CampaignManifest };
    const store = await CampaignStore.load(run.root);
    const rid = p.charterTemplate.reconId;
    const rec = () => store.loadReconArtifact(rid) as unknown;
    const record = await store.loadReconArtifact(rid);
    const base = { reconId: rid, charter: p.charter, charterTemplate: p.charterTemplate, manifest: p.manifest };
    expect(checkNativeUnitsAgainstRecon(base, () => record)).toBeNull();
    expect(checkNativeUnitsAgainstRecon({ ...base, charterTemplate: { ...p.charterTemplate, nativeUnits: undefined } as never }, () => record)).toMatch(/do not match the skill-less queue/);
    expect(checkNativeUnitsAgainstRecon({ ...base, charterTemplate: { ...p.charterTemplate, nativeUnits: [...p.charterTemplate.nativeUnits!, { ...p.charterTemplate.nativeUnits![0]!, id: "ghost" }] } }, () => record)).toMatch(/do not match the skill-less queue/);
    expect(checkNativeUnitsAgainstRecon({ ...base, manifest: { ...p.manifest, nativeEntries: undefined } as never }, () => record)).toMatch(/native entries do not match/);
    expect(checkNativeUnitsAgainstRecon({ ...base, charter: { ...p.charter, queue: p.charter.queue.filter((q) => q.skill !== undefined) } }, () => record)).toMatch(/do not match the skill-less queue/);
    void rec;
  });

  it("tampering with charter.json or recon.json is detected by the hash chain", async () => {
    for (const target of ["charter", "recon"] as const) {
      const run = await start();
      await openToNativeProposal(run);
      const store = await CampaignStore.load(run.root);
      const file = join(store.campaignDir, target === "charter" ? "charter.json" : "recon.json");
      const doc = JSON.parse(readFileSync(file, "utf8")) as Rec;
      if (target === "charter") (doc.manifest as { nativeEntries: Rec[] }).nativeEntries[0]!.gapIndex = 1;
      else (doc.records as Record<string, { gaps: Rec[] }>)[Object.keys(doc.records as object)[0]!]!.gaps[0]!.status = "matched";
      writeFileSync(file, JSON.stringify(doc, null, 2));
      const reloaded = await CampaignStore.load(run.root);
      expect(reloaded.corrupted, target).toBe(true);
    }
  });

  it("checkpoint reload fails closed when the native units and the queue disagree", async () => {
    const run = await start();
    await openToNativeProposal(run);
    await run.campaign({ op: "decide" }, approve);
    const store = await CampaignStore.load(run.root);
    const strategy = (await store.loadCharterStrategy())!;
    const broken = { ...strategy, charterTemplate: { ...strategy.charterTemplate, nativeUnits: [] } } as typeof strategy;
    vi.spyOn(store, "loadCharterStrategy").mockResolvedValue(broken);
    vi.spyOn(store, "loadUnitsState").mockResolvedValue(null);
    await expect(loadOrInitializeWorkUnitQueue(store)).rejects.toThrow(/native units do not match/);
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
  const ZERO = join(import.meta.dirname, "../packages/core/bin/skill-zero.mjs");
  const check = checkScript;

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
      expect((byId.manifest!.evidence ?? []).join(" ")).toContain(mixed ? "work units proposed: 2 (1 native, no skill)" : "work units proposed: 2 (2 native, no skill)");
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

describe("native work units: a unit that exhausts its bounds", () => {
  it("opens an incident with no skills, the person answers, and the campaign resumes", async () => {
    const run = await start();
    await run.campaign(OPEN);
    const recon = await run.campaign({ op: "recon", gaps: ["zxqv nothing alpha", "zxqv nothing beta"] });
    const rid = (recon.recon as { reconId: string }).reconId;
    await run.campaign({ op: "propose", reconId: rid, arsenal: [{ id: "u1", gapRef: `recon:${rid}:gap:0` }, { id: "u2", gapRef: `recon:${rid}:gap:1` }], recoverLimit: 0, reopenLimit: 0, sessionRetention: 3 });
    await run.campaign({ op: "decide" }, approve);
    const first = await run.campaign({ op: "next" });
    expect(first.unit).toMatchObject({ id: "u1", skill: null });
    const fail = await run.campaign({ op: "report", unitId: "u1", outcome: "fail", command: "npm test", exitCode: 1, output: "1 failed" });
    expect(fail.ok, JSON.stringify(fail.error)).toBe(true);
    const failed = fail.state as { state: string; incident: { skills: string[]; requiresPerson: boolean } | null };
    expect(failed.state).toBe("CONVERGENCE");
    expect(failed.incident).toMatchObject({ skills: [], requiresPerson: true });
    const answered = await run.campaign({ op: "answer" }, answerWith("Keep going natively"));
    expect(answered.ok, JSON.stringify(answered.error)).toBe(true);
    const store = await CampaignStore.load(run.root);
    expect(store.corrupted).toBe(false);
    expect(store.state.state).toBe("EXECUTING");
    const next = await run.campaign({ op: "next" });
    expect(next.ok).toBe(true);
    expect(next.unit).toMatchObject({ skill: null });
    const status = await run.campaign({ op: "status" });
    expect(status.ok).toBe(true);
  });
});
