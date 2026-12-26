import { describe, expect, it } from "vitest";
import { eventFromSummonResult } from "../src/adapters.js";
import { HARNESS_PATHS } from "../src/compat.js";
import {
  CLAUDE_DESKTOP,
  CLAUDE_TERMINAL,
  HOST_CAPABILITY_NAMES,
  canDrawLivingTree,
  declareHost,
  hostFromConsole,
} from "../src/host-capabilities.js";
import { corpusRevisionOf, observeEnd, observeExpansion, observeRead, observeSummon } from "../src/observation.js";

const REVISION = "dc07528884a759dbd3668d4a0007469265ab396f";
const reply = {
  query: "stress-test a plan",
  surface: "heaven",
  noMatch: null,
  ranking: { mode: "relevance-only", stale: false, indexAgeDays: 1, sourceRevision: REVISION },
  summoned: [
    {
      id: "mattpocock/grill-me",
      name: "grill-me",
      sha256: "a".repeat(64),
      repoUrl: "https://github.com/mattpocock/skills",
      branch: "main",
      subpath: "skills/productivity/grill-me",
      sourceUrl: "https://raw.githubusercontent.com/mattpocock/skills/main/skills/productivity/grill-me/SKILL.md",
      path: "/tmp/session/grill-me",
    },
  ],
};
const at = "2026-12-26T10:00:00.000Z";
const main = { harness: "claude-code", sessionId: "s1", at, agentId: null };

describe("observations", () => {
  const event = eventFromSummonResult(reply, { at });
  const call = { entryId: 4, corpusRevision: corpusRevisionOf(reply) };

  it("a summon result is one arrival per skill, with what identifies it", () => {
    expect(observeSummon(event, main, call)).toEqual([
      {
        schemaVersion: "skill-heaven.observation/v0",
        eventId: "s1:4.0.summoned",
        timestamp: at,
        harness: "claude-code",
        sessionId: "s1",
        agentId: null,
        skillIdentity: {
          id: "mattpocock/grill-me",
          name: "grill-me",
          sha256: "a".repeat(64),
          sourceUrl: reply.summoned[0]!.sourceUrl,
          repoUrl: "https://github.com/mattpocock/skills",
          ref: "main",
          subpath: "skills/productivity/grill-me",
          corpusRevision: REVISION,
        },
        source: "skill-heaven-summon",
        phase: "materialized",
        observationKind: "observed",
        via: "summon-result",
        receiptRef: "entry:4",
      },
    ]);
  });

  it("never carries the path, the request or the card", () => {
    expect(JSON.stringify(observeSummon(event, main, call))).not.toMatch(/\/tmp|stress-test/);
  });

  it("a read is of the same skill, and two reads are two events", () => {
    if (event.kind !== "summoned") throw new Error("expected a summon");
    const [first, second] = [at, "2026-12-26T10:01:00.000Z"].map((when) => observeRead(event.skills[0]!, { ...main, at: when }, { ...call, index: 0 }));
    expect(first).toMatchObject({ phase: "body-read", via: "read-tool", observationKind: "observed" });
    expect(first!.skillIdentity).toEqual(observeSummon(event, main, call)[0]!.skillIdentity);
    expect(first!.eventId).not.toBe(second!.eventId);
  });

  it("a preview materializes nothing, and a failed or empty summon says nothing about a skill", () => {
    const preview = eventFromSummonResult({ ...reply, summoned: [], previewed: reply.summoned }, { at, preview: true });
    expect(observeSummon(preview, main, call)).toMatchObject([{ phase: "previewed", source: "skill-heaven-preview" }]);
    for (const none of [
      eventFromSummonResult({ ...reply, summoned: [], noMatch: { reason: "below_floor" } }, { at }),
      eventFromSummonResult(undefined, { at }, { isError: true, text: "offline" }),
    ]) {
      expect(observeSummon(none, main, call)).toEqual([]);
    }
  });

  it("an agent the host did not report stays absent, and the ledger is reported, not observed", () => {
    const [seen] = observeSummon(event, { harness: "codex", at }, { entryId: 1, how: "reported" });
    expect(seen).not.toHaveProperty("agentId");
    expect(seen).not.toHaveProperty("sessionId");
    expect(seen!.skillIdentity).not.toHaveProperty("corpusRevision");
    expect(seen!.observationKind).toBe("reported");
  });

  it("a receipt without an id gives no id", () => {
    const nameless = eventFromSummonResult({ ...reply, summoned: [{ name: "x" }] }, { at });
    expect(observeSummon(nameless, main, call)[0]!.skillIdentity).toEqual({ name: "x", corpusRevision: REVISION });
  });

  it("a native expansion knows a name only; an end names no skill", () => {
    expect(observeExpansion("simplify", main).skillIdentity).toEqual({ name: "simplify" });
    expect(observeEnd(main)).not.toHaveProperty("skillIdentity");
  });

  it("refuses design data", () => {
    const fixture = { ...event, evidence: "fixture" as const };
    expect(() => observeSummon(fixture, main, call)).toThrow(/fixture/);
  });
});

describe("host capabilities", () => {
  it("states all sixteen, and every claim but unknown names its evidence", () => {
    const hosts = [CLAUDE_DESKTOP, CLAUDE_TERMINAL, ...HARNESS_PATHS.map((h) => hostFromConsole(h.id, h.console))];
    for (const host of hosts) {
      expect(Object.keys(host.capabilities)).toEqual([...HOST_CAPABILITY_NAMES]);
      for (const { state, evidence } of Object.values(host.capabilities)) {
        if (state === "unknown") expect(evidence).toEqual({ kind: "unknown" });
        else expect(evidence.ref).toBeTruthy();
      }
    }
  });

  it("does not claim for the desktop what was only seen in a terminal", () => {
    for (const name of ["summonObservation", "bodyReadObservation", "agentAttribution"] as const) {
      expect(CLAUDE_DESKTOP.capabilities[name].state).toBe("unknown");
      expect(CLAUDE_TERMINAL.capabilities[name].state).toBe("native");
    }
  });

  it("only a host with a panel and vector drawing can show the tree", () => {
    expect(canDrawLivingTree(CLAUDE_DESKTOP)).toBe(true);
    expect(canDrawLivingTree(CLAUDE_TERMINAL)).toBe(false);
    for (const h of HARNESS_PATHS) expect(canDrawLivingTree(hostFromConsole(h.id, h.console)), h.id).toBe(false);
    expect(canDrawLivingTree(declareHost({ harness: "new", surface: "other" }, {}))).toBe(false);
  });

  it("agrees with the console table about what each host can see", () => {
    const state = { observed: "native", reported: "degraded", unavailable: "unsupported" } as const;
    for (const h of HARNESS_PATHS) {
      const { capabilities } = hostFromConsole(h.id, h.console);
      expect(capabilities.summonObservation.state).toBe(state[h.console.observes.summon]);
      expect(capabilities.bodyReadObservation.state).toBe(state[h.console.observes.read]);
      expect(capabilities.agentAttribution.state).toBe(state[h.console.observes.agents]);
    }
  });
});
