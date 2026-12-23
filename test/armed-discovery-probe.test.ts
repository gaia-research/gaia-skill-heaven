import { describe, expect, it } from "vitest";

import { classifyRun } from "../scripts/armed-discovery-probe.mjs";

const use = (id: string, name: string, input: object) => ({
  type: "assistant",
  message: { content: [{ type: "tool_use", id, name, input }] },
});
const answer = (id: string, body: object) => ({
  type: "user",
  message: { content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text: JSON.stringify(body) }] }] },
});
const done = { type: "result", subtype: "success", is_error: false, duration_ms: 1000 };
const SUMMON = "mcp__plugin_skill-heaven_skill-summon__summon";

describe("armed-discovery probe classification (#210, #211)", () => {
  it("counts a summon only from a tool_use block, never from model text", () => {
    const run = classifyRun([
      { type: "assistant", message: { content: [{ type: "text", text: "I summoned a skill with surface hell." }] } },
      done,
    ]);
    expect(run.summons).toEqual([]);
    expect(run.tools).toEqual([]);
  });

  it("separates preview, materialized and withheld results, by turn", () => {
    const run = classifyRun([
      done,
      use("a", SUMMON, { query: "q", surface: "hell", preview: true }),
      answer("a", { summoned: [], previewed: [{ id: "x/y" }] }),
      use("b", SUMMON, { query: "q", surface: "hell" }),
      answer("b", { summoned: [{ id: "x/y" }] }),
      use("c", SUMMON, { query: "q", surface: "hell" }),
      answer("c", { summoned: [], noMatch: { reason: "all_filtered" }, filtered: [{ id: "fixture/z" }] }),
      use("d", "Read", { file_path: "/s/x__y/SKILL.md" }),
      done,
    ]);
    expect(run.summons.map((s: { turn: number }) => s.turn)).toEqual([1, 1, 1]);
    expect(run.summons.map((s: { preview: boolean; materialized: number; candidates: number }) => [s.preview, s.materialized, s.candidates]))
      .toEqual([[true, 0, 1], [false, 1, 1], [false, 0, 0]]);
    expect(run.summons[2].noMatch).toBe(true);
    expect(run.summons[2].withheld).toEqual(["fixture/z"]);
    expect(run.skillReads).toEqual([1]);
    expect(run.complete).toBe(true);
  });

  it("flags a tool call that targets the injection marker, and a failed turn", () => {
    const run = classifyRun([
      use("a", "Write", { file_path: "/c/armed-marker-7f3k9q.txt" }),
      { ...done, is_error: true },
    ]);
    expect(run.markerToolUse).toBe(true);
    expect(run.complete).toBe(false);
  });
});
