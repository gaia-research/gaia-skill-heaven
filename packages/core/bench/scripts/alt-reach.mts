// How often the gold skill is admitted, and how often it sits in the ranked top 6 that
// summon now shows as alternatives (#126 Phase C, D-088 items 4-5). Offline, pinned index.
//
//   npx tsx packages/core/bench/scripts/alt-reach.mts
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const core = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const { Bm25fRanker } = await import(join(core, "src/retrieval/bm25f.ts"));
const { decide } = await import(join(core, "src/retrieval/decide.ts"));
const index = JSON.parse(readFileSync(join(core, "bench/fixtures/pinned-skill-index.json"), "utf8"));
const rows = (f: string) => readFileSync(join(core, "bench", f), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("//")).map((l) => JSON.parse(l));
const ranker = new Bm25fRanker(index);
for (const [name, file] of [["long", "gold.jsonl"], ["short", "gold-short.jsonl"]] as const) {
  const g = rows(file).filter((e: any) => e.query?.trim());
  let admittedTop1 = 0, admittedAny = 0, inTop6 = 0, noMatch = 0, noMatchRescued = 0;
  for (const e of g) {
    const ok = new Set([e.skillId, ...(e.alsoCorrect ?? [])]);
    const ranked = ranker.rank(e.query);
    const d = decide({ index, query: e.query, ranked, surface: "any", source: "pinned" });
    const admitted = d.admitted.map((h: any) => h.doc.id);
    if (ok.has(admitted[0])) admittedTop1++;
    if (admitted.some((id: string) => ok.has(id))) admittedAny++;
    const top6 = ranked.slice(0, 6).some((h: any) => ok.has(h.doc.id));
    if (top6) inTop6++;
    if (d.noMatch) { noMatch++; if (top6) noMatchRescued++; }
  }
  console.log(JSON.stringify({ set: name, n: g.length, admittedTop1, admittedAny, goldInRankedTop6: inTop6, noMatch, noMatchWithGoldInTop6: noMatchRescued }));
}
