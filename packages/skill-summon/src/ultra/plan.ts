// `plan` (#126 reshape, B3): reconnaissance per phase, then one plain-language
// plan. Every query runs a summon preview, which materializes nothing (INV-U1,
// INV-U2). Skills come from what reconnaissance returned, never from a list kept
// here (the Tree owns skill facts). Scores and margins are read by nobody here:
// the plan and its event carry ids, lanes and plain words only (INV-U3).
import { createHash } from "node:crypto";
import { isAbsolute } from "node:path";

import { ULTRA_PHASE_RUNGS, type UltraPhase, type UltraPlan, type UltraRung, type UltraSkill } from "skill-zero";

import type { ResolvedIndex } from "../data/skill-index-source.js";
import type { GaiaService } from "../service.js";
import type { SummonSession } from "../summon/session.js";
import { summon, type SummonOutcome } from "../summon/summon.js";
import { classifyCardLane } from "./gate.js";

/** `notAdmitted` marks a ranked alternative summon would not deliver unasked; the agent may still pick it. */
export type ReconCard = Readonly<{ id: string; name: string; lane: "human-led" | "model-led" | "unclassified"; about: string; notAdmitted?: boolean }>;

/** Cards shown per query: the admitted ones first, then BM25F's next ranked alternatives (D-088 item 4). */
export const RECON_CARDS = 6;
export type ReconResult = Readonly<{ phase: number; query: string; cards: readonly ReconCard[]; problem?: string }>;

type Raw = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const short = (text: string, n = 140) => {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length <= n ? t : `${t.slice(0, n - 1)}…`;
};

export type PlanDraft = Readonly<{
  plan: UltraPlan;
  recon: readonly ReconResult[];
}>;

/** One preview per query, in the order given. A failed query is reported, not hidden. */
export async function reconnoitre(
  service: GaiaService,
  session: SummonSession,
  queries: readonly { phase: number; query: string }[],
): Promise<{ results: ReconResult[]; notes: string[] }> {
  const notes = new Set<string>();
  const results: ReconResult[] = [];
  for (const { phase, query } of queries) {
    let captured: ResolvedIndex | null = null;
    const capturing = new Proxy(service, {
      get(target, prop) {
        if (prop === "skillIndex") {
          return async (override?: string) => (captured = await target.skillIndex(override));
        }
        const value = Reflect.get(target, prop, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    let outcome: SummonOutcome;
    try {
      outcome = await summon(capturing, session, { query, preview: true, surface: "any", decision: "classic", live: false });
    } catch (error) {
      results.push({ phase, query, cards: [], problem: short(error instanceof Error ? error.message : String(error)) });
      continue;
    }
    const docs = new Map(((captured as ResolvedIndex | null)?.index?.docs ?? []).map((d) => [d.id, d]));
    if (outcome.arbor.publicationState !== "loaded") {
      notes.add("Arbor's lenses were not available, so each skill's lane comes from the Tree index alone.");
    }
    if (outcome.ranking.stale) {
      notes.add(`The skill index is ${outcome.ranking.indexAgeDays ?? "several"} days old.`);
    }
    if (outcome.ranking.readPath === "bundled-last-resort") {
      notes.add("Reconnaissance read the bundled offline snapshot, not the live Tree.");
    }
    if (isAbsolute(outcome.ranking.source)) {
      notes.add(`${outcome.sourceNote ?? `The skills were read from ${outcome.ranking.source}.`} The campaign summons none of them automatically: the person picks each one.`);
    }
    const install = outcome.ranking.installability?.status;
    if (install === "not-configured" || install === "unavailable") {
      notes.add("Whether each skill installs cleanly is not published; summon checks it when the skill comes in.");
    }
    const admitted: ReconCard[] = outcome.previewed.slice(0, 3).map((c) => ({
      id: c.id,
      name: c.name,
      lane: classifyCardLane({ doc: docs.get(c.id) ?? null, arbor: c.arbor }),
      about: short(c.description),
    }));
    // The floor no longer decides what the agent sees: the ranked alternatives follow,
    // marked, so a no-match still leaves something to judge (pi-reviewer on #298).
    const alternatives: ReconCard[] = (outcome.alternatives ?? [])
      .filter((a) => !a.withheld && !admitted.some((c) => c.id === a.id))
      .map((a) => ({
        id: a.id,
        name: a.name,
        lane: classifyCardLane({ doc: docs.get(a.id) ?? null, arbor: a.arbor }),
        about: short(a.about),
        ...(a.admitted ? {} : { notAdmitted: true }),
      }));
    const cards = [...admitted, ...alternatives].slice(0, RECON_CARDS);
    results.push({ phase, query, cards });
  }
  return { results, notes: [...notes] };
}

/** How long a plan waits for the files of the skills it names. A skill not read in time is planned unmarked. */
const PEEK_BUDGET_MS = 20_000;

/**
 * Which of these skills carry, in their own SKILL.md, the flag that says only a person may start
 * them (#432). The index does not always say so, and a preview reads no files, so the plan could
 * name such a skill without marking it person-only, and the approval would not cover it.
 *
 * Each skill goes through the same fetch and the same payload check as a real summon, with a gate
 * that refuses every file it is shown: nothing is installed, and nothing is recorded as delivered.
 * A skill whose files cannot be read in time is left out. The summon gate checks it again before delivery.
 */
export async function peekHumanLed(
  service: GaiaService,
  session: SummonSession,
  skillIds: readonly string[],
  budgetMs = PEEK_BUDGET_MS,
): Promise<Set<string>> {
  const found = new Set<string>();
  const peek = async (id: string): Promise<void> => {
    try {
      await summon(service, session, {
        query: id,
        surface: "any",
        decision: "classic",
        live: false,
        onlySkillId: id,
        noLog: true,
        inspectPayloadInvocation: () => true,
        canMaterializeSkill: (candidate) => {
          // The check before the files are fetched has nothing to read yet: let it through to the fetch.
          if (candidate.fromPayload !== true) return { allow: true };
          if (
            (candidate.doc?.id ?? candidate.skill?.id) === id &&
            classifyCardLane({ doc: candidate.doc ?? null, skill: candidate.skill ?? null }) === "human-led"
          ) found.add(id);
          return { allow: false, reason: "inspection only" };
        },
      });
    } catch {
      // Not readable now: the gate at summon time decides, and fails closed.
    }
  };
  // Together, and for a limited time: each fetch can wait on a slow host, and the plan must not.
  let timer: NodeJS.Timeout | undefined;
  const expired = new Promise<void>((done) => { timer = setTimeout(done, budgetMs); });
  try {
    await Promise.race([Promise.all([...new Set(skillIds)].map(peek)), expired]);
  } finally {
    clearTimeout(timer);
  }
  return new Set(found);
}

/** The plan with every skill in `ids` marked person-only, and a note saying why. */
export function markHumanLed(plan: UltraPlan, ids: ReadonlySet<string>): UltraPlan {
  const marked = new Set<string>();
  const phases = plan.phases.map((p) => ({
    ...p,
    skills: p.skills.map((k) => {
      if (k.humanLed || !ids.has(k.id)) return k;
      marked.add(k.id);
      return { ...k, humanLed: true };
    }),
  }));
  if (marked.size === 0) return plan;
  const note = `${[...marked].join(", ")}: the skill's own SKILL.md says only a person may start it, so the plan marks it person-only. Approving the plan covers it for the situation named.`;
  return { ...plan, phases, notes: [...plan.notes, note] };
}

/** How many phase numbers one line of a plan refusal names. */
const LISTED_PHASES = 10;

/** Parse the agent's plan input. Returns a plain-language problem or the parts. */
export function parsePlanInput(args: Raw):
  | { ok: false; error: string }
  | {
      ok: true;
      goal: string;
      strategy: string;
      alternatives: string;
      phases: { name: string; why: string; rung: UltraRung; queries: string[]; skills: (string | Raw)[] | null; units: string[] }[];
      automatic: string[];
      humanOnly: string[];
      acceptanceCommands: string[];
      recoverLimit: number;
      reopenLimit: number;
      sessionRetention: number;
    } {
  // Every problem is collected, so one refusal names all of them (#350).
  const problems: string[] = [];
  const goal = str(args.goal);
  if (!goal) problems.push("plan needs goal: the person's goal in their words.");
  const strategy = str(args.strategy);
  if (!strategy) problems.push("plan needs strategy: how the campaign runs, the loop it repeats, and the converge/explore swings you expect.");
  const rawPhases: unknown[] = Array.isArray(args.phases) ? args.phases : [];
  if (rawPhases.length === 0) problems.push("plan needs phases, each with a name and its reconnaissance queries.");
  const phases = [];
  // Grouped per problem and capped, so the refusal stays short however many phases are sent.
  const [notObject, noName, noQuery, noRung]: [number[], number[], number[], number[]] = [[], [], [], []];
  for (const [i, raw] of rawPhases.entries()) {
    if (!raw || typeof raw !== "object") {
      notObject.push(i + 1);
      continue;
    }
    const p = raw as Raw;
    const name = str(p.name);
    if (!name) noName.push(i + 1);
    const queries = strs(p.queries);
    if (queries.length === 0) noQuery.push(i + 1);
    const rung = str(p.rung) as UltraRung;
    if (!ULTRA_PHASE_RUNGS.includes(rung)) noRung.push(i + 1);
    const units = strs(p.units);
    phases.push({ name, why: str(p.why), rung, queries, skills: Array.isArray(p.skills) ? (p.skills as (string | Raw)[]) : null, units: units.length ? units : [name] });
  }
  const perPhase = (at: number[], one: string, many: string, rest: string) => {
    if (at.length === 0) return;
    const more = at.length > LISTED_PHASES ? ` and ${at.length - LISTED_PHASES} more` : "";
    problems.push(`${at.length === 1 ? `Phase ${at[0]} ${one}` : `Phases ${at.slice(0, LISTED_PHASES).join(", ")}${more} each ${many}`} ${rest}`);
  };
  perPhase(notObject, "must", "must", "be an object.");
  perPhase(noName, "needs", "need", "a name.");
  perPhase(noQuery, "needs", "need", "at least one reconnaissance query (any form: short or a full request).");
  perPhase(noRung, "needs", "need", "a rung: low or med to converge (keep to the named skills and ask the person), high, xhigh or max to explore (summon on your own, up to that rung). The person's approval covers exploring up to the rung you state.");
  const bound = (key: string, unit = ""): number => {
    const v = args[key];
    if (typeof v === "number" && Number.isSafeInteger(v) && v >= 0) return v;
    problems.push(`plan needs ${key}, a whole number${unit} (0 or more).`);
    return 0;
  };
  const recoverLimit = bound("recoverLimit");
  const reopenLimit = bound("reopenLimit");
  const sessionRetention = bound("sessionRetention", " of hours");
  if (strs(args.acceptanceCommands).length === 0) {
    problems.push("plan needs acceptanceCommands: the checks that close each unit, run as written (they are never weakened).");
  }
  if (problems.length) return { ok: false, error: problems.length === 1 ? problems[0]! : `fix all of these, then call plan again:\n${problems.map((p) => `- ${p}`).join("\n")}` };
  return {
    ok: true, goal, strategy, alternatives: str(args.alternatives), phases,
    automatic: strs(args.automatic), humanOnly: strs(args.humanOnly), acceptanceCommands: strs(args.acceptanceCommands),
    recoverLimit, reopenLimit, sessionRetention,
  };
}

/**
 * Build the plan from the input and reconnaissance. A phase's skills are the
 * ones the agent chose from what reconnaissance returned (an empty list means
 * it chose none), or, when it gave no list, the first card of each query.
 */
export function buildPlan(
  input: Extract<ReturnType<typeof parsePlanInput>, { ok: true }>,
  recon: readonly ReconResult[],
  notes: readonly string[],
  known: ReadonlyMap<string, ReconCard>,
): { ok: true; plan: UltraPlan } | { ok: false; error: string } {
  const seen = new Map(known);
  for (const r of recon) for (const c of r.cards) seen.set(c.id, c);
  const phases: UltraPhase[] = [];
  for (const [i, p] of input.phases.entries()) {
    const skills: UltraSkill[] = [];
    const add = (id: string, when: string, why: string) => {
      const card = seen.get(id);
      if (!card || skills.some((k) => k.id === id)) return;
      skills.push({ id, when: when || p.name, why: why || card.about, humanLed: card.lane === "human-led" });
    };
    if (p.skills) {
      for (const s of p.skills) {
        const id = typeof s === "string" ? s.trim() : str(s.id);
        if (!seen.has(id)) {
          return { ok: false, error: `${id || "A skill"} in phase ${i + 1} did not come back from reconnaissance. Add a query that finds it, or pick from what came back.` };
        }
        add(id, typeof s === "string" ? "" : str(s.when), typeof s === "string" ? "" : str(s.why));
      }
    }
    // No-match outcomes stay out of the plan event (INV-U3/K4); plan.md says in prose when a phase has no skill.
    phases.push({ name: p.name, why: p.why, rung: p.rung, queries: p.queries, skills, units: p.units });
  }
  return {
    ok: true,
    plan: {
      goal: input.goal, strategy: input.strategy, alternatives: input.alternatives, phases,
      automatic: input.automatic, humanOnly: input.humanOnly, acceptanceCommands: input.acceptanceCommands,
      recoverLimit: input.recoverLimit, reopenLimit: input.reopenLimit, sessionRetention: input.sessionRetention,
      notes: [...notes],
    },
  };
}

export function planSha256(plan: UltraPlan): string {
  return createHash("sha256").update(JSON.stringify(plan)).digest("hex");
}

/** What reconnaissance found, one line per query, for the agent to judge alternatives. */
export function reconLines(recon: readonly ReconResult[]): string {
  return recon
    .map((r) => `- phase ${r.phase}, "${short(r.query, 80)}": ${r.cards.length ? r.cards.map((c) => `${c.id} (${c.lane}${c.notAdmitted ? ", not admitted" : ""})`).join(", ") : r.problem ? `failed: ${r.problem}` : "nothing matched"}`)
    .join("\n");
}
