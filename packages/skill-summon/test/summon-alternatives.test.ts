import { describe, expect, it } from "vitest";

import { rankedAlternatives, SUMMON_ALTERNATIVES } from "../src/summon/summon.js";
import { reconLines } from "../src/ultra/plan.js";

const hit = (id: string, description = `${id} does a thing`) => ({ doc: { id, name: id.split("/")[1] ?? id, description } });

describe("ranked alternatives (#126 Phase C, D-088 item 4)", () => {
  it("keeps BM25F's order, skips what was shown, and marks the floor and surface", () => {
    const ranked = ["a/one", "b/two", "c/three", "d/four"].map((id) => hit(id));
    const out = rankedAlternatives(ranked, new Set(["a/one"]), new Set(["a/one", "b/two"]), [{ id: "d/four", why: "surface:heaven excludes model-led skills" }]);
    expect(out.map((a) => a.id)).toEqual(["b/two", "c/three", "d/four"]);
    expect(out.map((a) => a.admitted)).toEqual([true, false, false]);
    expect(out[2]?.withheld).toBe("surface:heaven excludes model-led skills");
    expect(out[0]).not.toHaveProperty("withheld");
  });

  it("shows a bounded number and carries no score", () => {
    const ranked = Array.from({ length: 12 }, (_, i) => hit(`o/s${i}`, `  word  ${"x".repeat(200)}`));
    const out = rankedAlternatives(ranked, new Set(), new Set(), []);
    expect(out).toHaveLength(SUMMON_ALTERNATIVES);
    expect(out[0]?.about.startsWith("word x")).toBe(true);
    expect(out[0]?.about.length).toBeLessThanOrEqual(140);
    expect(Object.keys(out[0] ?? {})).not.toContain("score");
  });

  it("reconnaissance lines say when a card sits below the relevance floor", () => {
    const text = reconLines([
      { phase: 1, query: "plan", cards: [
        { id: "a/one", name: "one", lane: "model-led", about: "" },
        { id: "b/two", name: "two", lane: "human-led", about: "", belowFloor: true },
      ] },
    ]);
    expect(text).toBe('- phase 1, "plan": a/one (model-led), b/two (human-led, below the relevance floor)');
  });
});
