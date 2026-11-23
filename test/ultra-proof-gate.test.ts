// The copy gate for the Skill Ultra controller (#126, U9). Until PROOF.md records a run in
// which every plan §8 step has its trace entry, no surface may say the campaign controller is
// built, and the surfaces U9 phase 3 will change keep their "provisioned" copy.
//
// Two tiers, because no detector can catch every wording:
//
// 1. Exact (the surfaces the U9 brief names for the phase-3 copy change): a whole-file reviewed
//    snapshot. While PROOF.md is absent or incomplete, each file's sha256 (untrimmed text, CRLF read
//    as LF so a checkout that converts line endings is not a change) must equal
//    test/ultra-copy-snapshot.json, so any change to them, a whitespace change included,
//    fails until the snapshot is updated in the same commit and a reviewer sees the change.
//    Phase 3 updates the snapshot.
// 2. Best effort (every other scanned surface): every line mentioning Ultra, the campaign or the
//    controller is listed verbatim (trimmed) and with its multiplicity in
//    test/ultra-controller-copy.txt, and a clause-scoped claim detector runs over the surfaces and
//    the list. Known limit: a claim that mentions none of those words ("The orchestrator is fully
//    functional") and avoids the detector's patterns passes, and trimming hides whitespace-only
//    changes. Site lines that read as controller work are tagged in the list as founder-reviewed
//    site demo copy.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { CAMPAIGN_CONTROLLER_PROVISIONED_STATEMENT } from "../plugins/skill-heaven/scripts/render-ladder.mjs";

const ROOT = join(import.meta.dirname, "..");
const PROOF = join(ROOT, "docs/evidence/ultra-126/PROOF.md");
const ALLOWLIST = join(ROOT, "test/ultra-controller-copy.txt");
const SNAPSHOT = join(ROOT, "test/ultra-copy-snapshot.json");

/** The surfaces U9 phase 3 changes (brief U9, plan Appendix A): whole-file reviewed snapshot. */
const SNAPSHOT_SURFACES = [
  "docs/CONTROL-PLANE.md",
  "docs/LADDER-FLOW.md",
  "docs/AGENT-PLUGIN.md",
  "packages/console/README.md",
  "packages/site/PRODUCT.md",
  "plugins/skill-heaven/skills/skill-ultra/SKILL.md",
  "plugins/skill-heaven/commands/skill-ultra.md",
  "plugins/skill-heaven/scripts/render-ladder.mjs",
];
/** Of those, the ones that carry the provisioned marker today (the skill text does not name the controller). */
const PHASE3_SURFACES = SNAPSHOT_SURFACES.filter((f) => f !== "plugins/skill-heaven/skills/skill-ultra/SKILL.md");
/** Site lines that read as controller work: founder-reviewed, tagged in the allowlist, never edited here. Founder ruling D-071: kept as they are until Phase 3, pinned by this test. */
const SITE_DEMO_TAG = "[founder-reviewed site demo copy]";
const SITE_COPY_TAG = "[founder-reviewed site copy]";
const SITE_COPY_LINES = [
  'packages/site/src/variations/hero/HeroInfo.tsx\t// "blurry"). ULTRA is the controller: it holds quality high and crisp across',
  'packages/site/src/variations/hero/HeroInfo.tsx\taria-label="At low entropy quality is high and cost low but a human stays in the loop; climbing, cost and quality both rise while outcomes grow stochastic; Ultra holds quality high and controlled"',
];
const SITE_DEMO_LINES = [
  'packages/site/src/surfaces/Landing.tsx\t<span className="cc-gold">Skill Ultra (the crown)</span> decomposed task into 2 capability gaps…',
  'packages/site/src/surfaces/Landing.tsx\t<span className="cc-gold">Skill Ultra</span> merged dual orchestration (Heaven + Hell) into PR…',
  'packages/site/src/surfaces/Landing.tsx\t<span className="cc-gold">♛ [ultra controller]</span> Dynamic Entropy Planner:',
  'packages/site/src/surfaces/Landing.tsx\t<span className="cc-gold">♛ [ultra controller]</span> Gap 1 resolved in Heaven → Escalating Gap 2 to Skill Hell…',
  'packages/site/src/surfaces/Landing.tsx\t<span className="cc-gold">♛ [ultra controller]</span> Unified dual-track synthesis:',
  "packages/site/src/variations/hero/useHeroEngine.ts\t{ label: 'ULTRA', lane: 'u', note: 'ultra · the crown — picks direction + position per gap' },",
];
const PROVISIONED_MARKER = /provisioned|not built|controller unavailable|no working controller/i;
/** A line that mentions Ultra, the campaign or the controller, in any case and inside any word. */
const MENTION = /ultra|campaign|controller/i;

/**
 * A complete record: PROOF.md carries proof-check's verdict line in its fixed form, on a line of its own (as
 * `node scripts/proof-check.mjs` prints it), and nothing in it is MISSING or NOT THE PROOF. A sentence that merely
 * mentions the verdict does not switch the gate off.
 */
function proofCompleteText(text: string): boolean {
  return /^Verdict: every §8 step has its entry \(13 of 13\)$/m.test(text) && !/\bMISSING\b/.test(text) && !/NOT THE PROOF/.test(text);
}
function proofComplete(): boolean {
  return existsSync(PROOF) && proofCompleteText(readFileSync(PROOF, "utf8"));
}

// ---- the second net: a clause-scoped claim detector ----

const POSITIVE =
  "built|available|generally available|live|released|proven|shipped|shipping|working|ready|running|operational|enabled|" +
  "done|complete|completed|launched|in production|production[- ]ready|up and running|supported";
/**
 * The controller under any name: controller, orchestrator or autopilot on their own; runner, engine,
 * planner, manager, loop or control plane after "campaign" or "Ultra" (the summon engine and the
 * status control plane are other, shipped things); or the campaign or campaign mode itself.
 */
const CONTROLLER_SUBJECT =
  /\b(?:(?:campaign|ultra(?:'s)?|skill\s+ultra(?:'s)?)\s+)?(?:controller|orchestrator|autopilot)\b|\b(?:campaign|ultra(?:'s)?|skill\s+ultra(?:'s)?)\s+(?:runner|engine|planner|manager|loop|control\s+plane)\b|\b(?:the\s+)?campaign(?:\s+mode|\s+feature|s)?\b(?!\s+(?:controller|orchestrator|runner|engine|planner|manager|loop|autopilot|control))/gi;
const ULTRA_SUBJECT = /\b(?:skill\s+)?ultra\b(?!\s+(?:controller|copy|rung|slot|campaign|stamp))/gi;
/** After a controller subject: a copula or a status separator, then a positive predicate; or a positive verb. */
const CONTROLLER_PREDICATE = new RegExp(
  `^(?:\\s+(?:\\w+\\s+){0,2}?)?(?:\\s*(?:is|are|was|has\\s+been|have\\s+been|becomes|became|:|·|-|—|=)\\s*)(?:now\\s+|fully\\s+|already\\s+|finally\\s+)?(?:${POSITIVE})\\b` +
    `|^\\s+(?:now\\s+|already\\s+|finally\\s+)?(?:works|ships|runs|launches|launched|went live|has shipped|has launched|operates|drives|decides|chooses)\\b` +
    `|^\\s+(?:now\\s+)?(?:available|live|running|built|released|shipped|proven|operational|ready|enabled)\\b` +
    `|^\\s*(?::\\s*it|\\s+(?:now\\s+)?)\\s*(?:holds|keeps|maintains|guarantees|controls|steers)\\b`,
  "i",
);
const ULTRA_PREDICATE = new RegExp(
  `^\\s+(?:is|are|was|has\\s+been)\\s+(?:now\\s+|fully\\s+|already\\s+)?(?:built|proven|released|shipped|operational|working|generally available|in production)\\b` +
    `|^\\s+(?:now\\s+)?(?:works|ships|has shipped|holds|keeps|maintains|guarantees|controls|steers)\\b` +
    `|^\\s+is\\s+the\\s+controller\\s*:\\s*it\\s+(?:holds|keeps|maintains|guarantees|controls|steers)\\b`,
  "i",
);
/** Inside one clause, before or between subject and predicate, these make it a rule, a condition or a negation. */
const NEGATION = /\b(?:no|not|never|nor|without|until|unless|before|once|when|whenever|if|whether|would|will|may|might|cannot|yet|say|says|said|claim|claims|claiming)\b|n't\b|n’t\b/i;
const SENTENCE = /[.;!?—–]\s|[.;!?]$|\bbut\b|\bhowever\b|\bwhile\b/i;
/** A comma segment that opens with one of these is a condition on the segment after it. */
const SUBORDINATE = /^\s*(?:once|when|whenever|if|unless|until|before|after|as soon as)\b/i;

/** Clauses: sentences split at commas, with a leading conditional segment kept on the clause it governs. */
function clauses(line: string): string[] {
  return line.split(SENTENCE).flatMap((sentence) => {
    const parts = sentence.split(/,\s/);
    return parts.map((part, i) => (i > 0 && SUBORDINATE.test(parts[i - 1]!) ? `${parts[i - 1]}, ${part}` : part));
  });
}

function builtClaims(text: string): string[] {
  const hits: string[] = [];
  for (const line of text.split("\n")) {
    for (const clause of clauses(line)) {
      for (const [subject, predicate] of [[CONTROLLER_SUBJECT, CONTROLLER_PREDICATE], [ULTRA_SUBJECT, ULTRA_PREDICATE]] as const) {
        for (const m of clause.matchAll(subject)) {
          const rest = clause.slice(m.index + m[0].length);
          const p = predicate.exec(rest);
          if (!p) continue;
          const scope = clause.slice(0, m.index + m[0].length + p.index + p[0].length);
          if (!NEGATION.test(scope)) hits.push(scope.trim());
        }
      }
    }
  }
  return hits;
}

// ---- surfaces ----

function walk(dir: string, keep: (p: string) => boolean): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === "node_modules" || name === "dist") return [];
    return statSync(p).isDirectory() ? walk(p, keep) : keep(p) ? [p] : [];
  });
}

/** Every product surface that can describe the controller: docs, READMEs, site copy, Ultra command/skill text, the runbook. */
function surfaces(): string[] {
  const md = (p: string) => p.endsWith(".md");
  const top = (dir: string) => readdirSync(join(ROOT, dir)).filter((n) => n.endsWith(".md")).map((n) => join(ROOT, dir, n));
  return [
    join(ROOT, "README.md"),
    ...top("docs"),
    ...readdirSync(join(ROOT, "packages")).map((p) => join(ROOT, "packages", p, "README.md")).filter((p) => existsSync(p)),
    join(ROOT, "packages/site/PRODUCT.md"),
    ...walk(join(ROOT, "packages/site/src"), (p) => /\.(ts|tsx)$/.test(p)),
    ...walk(join(ROOT, "plugins/skill-heaven/commands"), md),
    ...walk(join(ROOT, "plugins/skill-heaven/skills"), md),
    join(ROOT, "plugins/skill-heaven/scripts/render-ladder.mjs"),
    ...readdirSync(join(ROOT, "plugins")).map((p) => join(ROOT, "plugins", p, "README.md")).filter((p) => existsSync(p)),
    join(ROOT, "docs/evidence/ultra-126/PROOF-RUNBOOK.md"),
  ].sort();
}

/** "path<TAB>trimmed line" for every mentioning line on every best-effort surface (the snapshot tier excluded), sorted. */
function controllerLines(): string[] {
  return surfaces()
    .filter((f) => !SNAPSHOT_SURFACES.includes(relative(ROOT, f)))
    .flatMap((f) => readFileSync(f, "utf8").split("\n").filter((l) => MENTION.test(l)).map((l) => `${relative(ROOT, f)}\t${l.trim()}`))
    .sort();
}
/** Allowlist entries, without their tags, sorted; and the tagged ones. */
function allowlistEntries(): { line: string; tag: string | null }[] {
  return parseAllowlist(readFileSync(ALLOWLIST, "utf8"));
}
/** The allowlist's entries from its text, with CRLF line endings read as LF (a checkout may convert them). */
function parseAllowlist(text: string): { line: string; tag: string | null }[] {
  return text.split(/\r?\n/).filter((l) => l !== "" && !l.startsWith("#")).map((l) => {
    const m = /^(.*)\t(\[[^\]\t]+\])$/.exec(l);
    return m ? { line: m[1]!, tag: m[2]! } : { line: l, tag: null };
  });
}
function allowlist(): string[] {
  return allowlistEntries().map((e) => e.line).sort();
}
/** sha256 of a file's text with CRLF line endings read as LF, so a checkout that converts line endings hashes the same. */
const contentSha256 = (bytes: Buffer) => createHash("sha256").update(bytes.toString("utf8").replace(/\r\n/g, "\n"), "utf8").digest("hex");
const sha256 = (f: string) => contentSha256(readFileSync(join(ROOT, f)));

describe("Ultra controller copy gate (U9)", () => {
  it("reads the allowlist independent of CRLF or LF line endings, tags included", () => {
    const lf = readFileSync(ALLOWLIST, "utf8");
    expect(parseAllowlist(lf.replace(/\n/g, "\r\n"))).toEqual(parseAllowlist(lf));
    expect(parseAllowlist("a.md\tSkill Ultra\t[founder-reviewed site copy]\r\n")).toEqual([{ line: "a.md\tSkill Ultra", tag: "[founder-reviewed site copy]" }]);
  });
  it("hashes the snapshot surfaces independent of CRLF or LF line endings", () => {
    expect(contentSha256(Buffer.from("Skill Ultra\r\nprovisioned\r\n"))).toBe(contentSha256(Buffer.from("Skill Ultra\nprovisioned\n")));
    expect(contentSha256(Buffer.from("Skill Ultra\nprovisioned\n"))).not.toBe(contentSha256(Buffer.from("Skill Ultra\nbuilt\n")));
    const f = SNAPSHOT_SURFACES[0]!;
    expect(contentSha256(Buffer.from(readFileSync(join(ROOT, f), "utf8").replace(/\n/g, "\r\n")))).toBe(sha256(f));
  });
  it("the detector flags built claims in many wordings", () => {
    for (const claim of [
      "The campaign controller is built.",
      "Ultra's controller is now available on every door.",
      "Skill Ultra · controller available",
      "The campaign controller has been proven end to end.",
      "Skill Ultra is now released.",
      "selected ULTRA · controller running",
      "The campaign controller works.",
      "The controller is operational.",
      "The Ultra controller is live.",
      "Skill Ultra ships today.",
      "The campaign controller now runs every gap.",
      "Controller: live",
      "the controller is up and running",
      "The Ultra controller has shipped.",
      "The controller chooses direction and depth for you.",
      "Skill Ultra is generally available.",
      "The controller is not built, but the campaign controller works.",
      "No change was needed; the controller is ready.",
      "The campaign orchestrator is operational.",
      "The campaign runner works end to end.",
      "The Ultra engine is live.",
      "The campaign planner now decides every gap.",
      "Campaign mode is generally available.",
      "The campaign is ready for everyone.",
      "Ultra's autopilot ships today.",
      "The campaign control plane is up and running.",
      "The campaign loop has shipped.",
      "campaign runner · live",
      // Regression (Terra V2R4): the HeroInfo.tsx wording, founder-reviewed site copy tagged in the allowlist.
      '// "blurry"). ULTRA is the controller: it holds quality high and crisp across',
      "climbing, cost and quality both rise while outcomes grow stochastic; Ultra holds quality high and controlled",
      "The controller keeps quality high.",
    ]) expect(builtClaims(claim), claim).not.toEqual([]);
  });

  it("the detector passes provisioned, negated, conditional and rule copy", () => {
    for (const fine of [
      "Ultra remains provisioned with no working controller (#126).",
      "Skill Ultra · provisioned. Controller unavailable — no controller is choosing direction or depth yet.",
      "its controller is not built.",
      "No surface may say the campaign controller is built before U9.",
      "The controller isn't built yet.",
      "Once U9 lands, the controller is available.",
      "If a controller ever reports one, the slot shows it.",
      "the controller that would choose for you is not built yet",
      "The campaign orchestrator is not operational yet.",
      "No campaign runner is live.",
      "Until the proof run, the campaign is not available.",
      "The summon engine ships in every door.",
      CAMPAIGN_CONTROLLER_PROVISIONED_STATEMENT,
    ]) expect(builtClaims(fine), fine).toEqual([]);
  });

  it("the gate switches off only on proof-check's fixed-form verdict line", () => {
    expect(proofCompleteText("Verdict: every §8 step has its entry (13 of 13)\n")).toBe(true);
    expect(proofCompleteText("The run met it: every §8 step has its entry (13 of 13).\n")).toBe(false);
    expect(proofCompleteText("  Verdict: every §8 step has its entry (13 of 13)\n")).toBe(false);
    expect(proofCompleteText("Verdict: every §8 step has its entry (13 of 13)\n 6 jit-summon: …\n     MISSING: …\n")).toBe(false);
  });

  it("ordinary copy with 'on' is not a claim", () => {
    for (const fine of ["The campaign is on hold.", "The campaign is on track for review.", "The campaign is on pause until Monday."]) expect(builtClaims(fine), fine).toEqual([]);
  });

  it("negation reaches only its own clause", () => {
    expect(builtClaims("No adapter reports it. The campaign controller works.")).toEqual(["The campaign controller works"]);
    expect(builtClaims("Nothing is enforced, while the controller is live")).toEqual(["the controller is live"]);
  });

  it("names surfaces that exist", () => {
    for (const f of SNAPSHOT_SURFACES) expect(existsSync(join(ROOT, f)), f).toBe(true);
    expect(surfaces().length).toBeGreaterThan(20);
  });

  it("tags exactly the site lines that read as controller work as founder-reviewed copy", () => {
    const tagged = allowlistEntries().filter((e) => e.tag !== null);
    expect(tagged.filter((e) => e.tag === SITE_DEMO_TAG).map((e) => e.line).sort()).toEqual([...SITE_DEMO_LINES].sort());
    expect(tagged.filter((e) => e.tag === SITE_COPY_TAG).map((e) => e.line).sort()).toEqual([...SITE_COPY_LINES].sort());
    expect(tagged.every((e) => e.tag === SITE_DEMO_TAG || e.tag === SITE_COPY_TAG)).toBe(true);
  });

  it("the known limit of the best-effort tier, stated so it is not mistaken for coverage", () => {
    // No keyword and no detector pattern: the best-effort tier cannot see this line. Only the snapshot tier would.
    expect(MENTION.test("The orchestrator is fully functional.")).toBe(false);
    expect(builtClaims("The orchestrator is fully functional.")).toEqual([]);
  });

  it("no untagged allowlisted line is a built claim; the founder-reviewed site copy lines are flagged", () => {
    const entries = allowlistEntries();
    const claims = entries.filter((e) => e.tag === null).flatMap((e) => builtClaims(e.line.split("\t")[1] ?? "").map((c) => `${e.line.split("\t")[0]}: ${c}`));
    expect(claims).toEqual([]);
    for (const l of SITE_COPY_LINES) expect(builtClaims(l.split("\t")[1] ?? ""), l).not.toEqual([]);
  });

  describe.runIf(!proofComplete())("while PROOF.md is absent or incomplete", () => {
    it("the phase-3 surfaces match their reviewed whole-file snapshot (exact tier)", () => {
      const snapshot = JSON.parse(readFileSync(SNAPSHOT, "utf8")) as Record<string, string>;
      expect(Object.keys(snapshot).sort()).toEqual([...SNAPSHOT_SURFACES].sort());
      const changed = SNAPSHOT_SURFACES.filter((f) => sha256(f) !== snapshot[f]);
      // A changed file: review the whole change, then update test/ultra-copy-snapshot.json in the same commit.
      expect(changed).toEqual([]);
    });

    it("every Ultra, campaign or controller line on a best-effort surface is on the reviewed allowlist, with its multiplicity", () => {
      const actual = controllerLines();
      const allowed = allowlist();
      // Multiset difference, so a duplicated line is an addition.
      const left = [...allowed];
      const added: string[] = [];
      for (const l of actual) {
        const i = left.indexOf(l);
        if (i >= 0) left.splice(i, 1);
        else added.push(l);
      }
      // A reworded line shows up in both lists. Read it; if it claims nothing, update the allowlist.
      expect({ added, removed: left }).toEqual({ added: [], removed: [] });
      expect(actual).toEqual(allowed);
    });

    it("no surface says the controller is built, available, released or proven (founder-reviewed tagged lines excepted)", () => {
      const tagged = new Set(allowlistEntries().filter((e) => e.tag !== null).map((e) => e.line));
      const offenders = surfaces().flatMap((f) => readFileSync(f, "utf8").split("\n")
        .filter((l) => !tagged.has(`${relative(ROOT, f)}\t${l.trim()}`))
        .flatMap((l) => builtClaims(l).map((c) => `${relative(ROOT, f)}: ${c}`)));
      expect(offenders).toEqual([]);
    });

    it("the surfaces phase 3 would change keep their provisioned copy", () => {
      for (const f of PHASE3_SURFACES) expect(readFileSync(join(ROOT, f), "utf8"), f).toMatch(PROVISIONED_MARKER);
      expect(CAMPAIGN_CONTROLLER_PROVISIONED_STATEMENT).toMatch(/provisioned/);
    });
  });
});
