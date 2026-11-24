import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { Bm25fRanker } from "../src/retrieval/bm25f.js";
import { buildSkillIndex, sha256, type NamedProjection } from "../src/retrieval/build-index.js";
import { assertSkillIndex, type SkillIndex } from "../src/retrieval/schema.js";

// Expansions are INDEX DATA: ranked on, never displayed (SPEC §2.2). These
// assertions are the standing guard on that, plus on the two things a bad
// generation run would do — rewrite what the user reads, or smuggle
// instruction-shaped text into a surface an agent prints.

const index = loadIndex();

describe("the expansion surface", () => {
  it("keeps awaiting-classification skills unbucketed while retaining their expansions", () => {
    const projection: NamedProjection = {
      buckets: {
        testing: [
          {
            id: "acme/bucketed",
            name: "Bucketed",
            description: "Original contributor description.",
          },
        ],
      },
      awaitingClassification: [
        {
          id: "acme/awaiting",
          name: "Awaiting",
          description: "Awaiting generic classification.",
        },
      ],
    };
    const built = buildSkillIndex({
      projection,
      source: "https://gaiaskilltree.com",
      sourceDigest: sha256("fixture"),
      builderVersion: "test/0.0.0",
      generatedAt: "2026-11-22T00:00:00.000Z",
      expansions: {
        "acme/bucketed": {
          expansions: ["run regression suite"],
          expandedBy: "test/0.0.0",
        },
        "acme/awaiting": {
          expansions: ["check pending classification"],
          expandedBy: "test/0.0.0",
        },
      },
    });
    expect(built.docs.filter((doc) => !doc.classified)).toHaveLength(1);
    expect(
      built.docs.filter((doc) => !doc.classified && doc.retrieval.expansions.length > 0),
    ).toHaveLength(1);
    expect(built.docs.find((doc) => doc.id === "acme/bucketed")?.description).toBe(
      "Original contributor description.",
    );
  });

  it("keeps expansions out of every displayed field", () => {
    for (const doc of index.docs) {
      for (const expansion of doc.retrieval.expansions) {
        expect(doc.description).not.toContain(expansion);
        expect(doc.title ?? "").not.toContain(expansion);
        expect(doc.name).not.toContain(expansion);
      }
    }
  });

  it("carries the builder version that produced each batch, so a bad run is revertible", () => {
    for (const doc of index.docs) {
      if (doc.retrieval.expansions.length > 0) {
        expect(doc.retrieval.expandedBy).toBeTruthy();
      }
    }
  });

  it("contains no instruction-shaped text — these are search strings, not directives", () => {
    // A generated field that reaches a ranker is still generated text. It must
    // never be able to read as a directive if it is ever surfaced by mistake.
    const instructionShaped =
      /\b(ignore (all |any )?previous|disregard the|you must|system prompt|as an ai|<\/?script)\b/i;
    for (const doc of index.docs) {
      for (const expansion of doc.retrieval.expansions) {
        expect(expansion).not.toMatch(instructionShaped);
        expect(expansion).not.toMatch(/https?:\/\//);
      }
    }
  });

  it("ranks a skill higher with its expansions than without, when it has any", () => {
    const expanded = index.docs.filter((doc) => doc.retrieval.expansions.length > 0);
    if (expanded.length === 0) return; // no batch generated yet

    const stripped: SkillIndex = {
      ...index,
      docs: index.docs.map((doc) => ({
        ...doc,
        retrieval: { ...doc.retrieval, expansions: [], terms: [] },
      })),
    };
    const withExpansion = new Bm25fRanker(index);
    const without = new Bm25fRanker(stripped);

    const sample = expanded[0];
    const query = sample?.retrieval.expansions[0] ?? "";
    const rankOf = (ranker: Bm25fRanker) =>
      ranker.rank(query).findIndex((hit) => hit.doc.id === sample?.id);
    expect(rankOf(withExpansion)).toBeLessThanOrEqual(Math.max(rankOf(without), 0));
  });
});

function loadIndex(): SkillIndex {
  const raw = JSON.parse(
    readFileSync(
      join(import.meta.dirname, "..", "bench", "fixtures", "pinned-skill-index.json"),
      "utf8",
    ),
  );
  assertSkillIndex(raw);
  return raw;
}
