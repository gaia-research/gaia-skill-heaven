// The copy gate for the Skill Ultra controller (#126, U9). Until PROOF.md records a run in
// which every plan §8 step has its trace entry, no surface may say the campaign controller is
// built, and the surfaces U9 phase 3 will change keep their "provisioned" copy.
//
// Policy, chosen for being auditable rather than clever: an allowlist. Every line on a scanned
// surface that mentions Ultra, the campaign or the controller (case-insensitive) is listed,
// verbatim and with its multiplicity, in test/ultra-controller-copy.txt. A new, reworded or
// duplicated such line fails this test until a reviewer reads it and updates the list; a regex
// alone can never cover every way of saying "it works". A second net, a clause-scoped claim
// detector, runs over every listed line too, so a built claim cannot be allowlisted by accident.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { CAMPAIGN_CONTROLLER_PROVISIONED_STATEMENT } from "../plugins/skill-heaven/scripts/render-ladder.mjs";

const ROOT = join(import.meta.dirname, "..");
const PROOF = join(ROOT, "docs/evidence/ultra-126/PROOF.md");
const ALLOWLIST = join(ROOT, "test/ultra-controller-copy.txt");

/** The surfaces U9 phase 3 changes (brief U9, plan Appendix A); each keeps a provisioned marker until then. */
const PHASE3_SURFACES = [
  "docs/CONTROL-PLANE.md",
  "docs/LADDER-FLOW.md",
  "docs/AGENT-PLUGIN.md",
  "packages/console/README.md",
  "packages/site/PRODUCT.md",
  "plugins/skill-heaven/commands/skill-ultra.md",
  "plugins/skill-heaven/scripts/render-ladder.mjs",
];
const PROVISIONED_MARKER = /provisioned|not built|controller unavailable|no working controller/i;
/** A line that mentions Ultra, the campaign or the controller, in any case and inside any word. */
const MENTION = /ultra|campaign|controller/i;

/** A complete record: PROOF.md exists, carries proof-check's complete verdict, and nothing is MISSING. */
function proofComplete(): boolean {
  if (!existsSync(PROOF)) return false;
  const text = readFileSync(PROOF, "utf8");
  return /every §8 step has its entry \(13 of 13\)/.test(text) && !/\bMISSING\b/.test(text) && !/NOT THE PROOF/.test(text);
}

// ---- the second net: a clause-scoped claim detector ----

const POSITIVE =
  "built|available|generally available|live|released|proven|shipped|shipping|working|ready|running|operational|enabled|" +
  "done|complete|completed|launched|in production|production[- ]ready|up and running|supported|on";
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
    `|^\\s+(?:now\\s+)?(?:available|live|running|built|released|shipped|proven|operational|ready|enabled)\\b`,
  "i",
);
const ULTRA_PREDICATE = new RegExp(
  `^\\s+(?:is|are|was|has\\s+been)\\s+(?:now\\s+|fully\\s+|already\\s+)?(?:built|proven|released|shipped|operational|working|generally available|in production)\\b` +
    `|^\\s+(?:now\\s+)?(?:works|ships|has shipped)\\b`,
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

/** "path<TAB>trimmed line" for every controller line on every surface, sorted. */
function controllerLines(): string[] {
  return surfaces()
    .flatMap((f) => readFileSync(f, "utf8").split("\n").filter((l) => MENTION.test(l)).map((l) => `${relative(ROOT, f)}\t${l.trim()}`))
    .sort();
}
function allowlist(): string[] {
  return readFileSync(ALLOWLIST, "utf8").split("\n").filter((l) => l !== "" && !l.startsWith("#")).sort();
}

describe("Ultra controller copy gate (U9)", () => {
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

  it("negation reaches only its own clause", () => {
    expect(builtClaims("No adapter reports it. The campaign controller works.")).toEqual(["The campaign controller works"]);
    expect(builtClaims("Nothing is enforced, while the controller is live")).toEqual(["the controller is live"]);
  });

  it("names surfaces that exist", () => {
    for (const f of PHASE3_SURFACES) expect(existsSync(join(ROOT, f)), f).toBe(true);
    expect(surfaces().length).toBeGreaterThan(20);
  });

  it("no allowlisted controller line is a built claim", () => {
    const claims = allowlist().flatMap((l) => builtClaims(l.split("\t")[1] ?? "").map((c) => `${l.split("\t")[0]}: ${c}`));
    expect(claims).toEqual([]);
  });

  describe.runIf(!proofComplete())("while PROOF.md is absent or incomplete", () => {
    it("every Ultra, campaign or controller line on a surface is on the reviewed allowlist, with its multiplicity", () => {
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

    it("no surface says the controller is built, available, released or proven", () => {
      const offenders = surfaces().flatMap((f) => builtClaims(readFileSync(f, "utf8")).map((c) => `${relative(ROOT, f)}: ${c}`));
      expect(offenders).toEqual([]);
    });

    it("the surfaces phase 3 would change keep their provisioned copy", () => {
      for (const f of PHASE3_SURFACES) expect(readFileSync(join(ROOT, f), "utf8"), f).toMatch(PROVISIONED_MARKER);
      expect(CAMPAIGN_CONTROLLER_PROVISIONED_STATEMENT).toMatch(/provisioned/);
    });
  });
});
