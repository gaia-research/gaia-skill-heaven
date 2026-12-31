// Skill Ultra campaign controller (#126 reshape, plan §5): a pure fold over an
// append-only event list. No I/O, no clock, no randomness: the same events
// always give the same state. The server shell persists accepted events in the
// session directory and recomputes the state from them on every call.
//
// States: PLANNING → (approve) RUNNING{explore|converge|hold} → DONE | STOPPED.
// A change inside the approved plan never leaves RUNNING. The campaign lives and
// ends with the session; a resume re-attaches the session and its trace. After
// DONE or STOPPED a new plan starts a fresh campaign in the same session.
// Retrieval scores never reach this module (INV-U3): events carry skill ids and
// plain words only.

export const UltraStates = Object.freeze({
  none: "NONE",
  planning: "PLANNING",
  running: "RUNNING",
  done: "DONE",
  stopped: "STOPPED",
} as const);
export type UltraStateName = (typeof UltraStates)[keyof typeof UltraStates];
export const ULTRA_MODES = ["explore", "converge", "hold"] as const;
export type UltraMode = (typeof ULTRA_MODES)[number];
/** The direction in words, for a person: "mode" is reserved for the band read from the rung. */
export const ULTRA_DIRECTION_WORDS: Readonly<Record<UltraMode, string>> = Object.freeze({
  converge: "converging",
  explore: "exploring",
  hold: "on hold",
});
export const ultraDirectionWord = (mode: UltraMode): string => ULTRA_DIRECTION_WORDS[mode];
export const ULTRA_LIVE_STATES: readonly UltraStateName[] = [UltraStates.planning, UltraStates.running];

export type UltraSkill = Readonly<{ id: string; when: string; why: string; humanLed: boolean }>;
/** The rungs a phase can run at. `ultra` is the campaign itself, so a phase names one below it. */
export const ULTRA_PHASE_RUNGS = ["low", "med", "high", "xhigh", "max"] as const;
export type UltraRung = (typeof ULTRA_PHASE_RUNGS)[number];
/** The direction is read from the rung (lexicon `mode`, N13-2): `low · med` converge, `high · xhigh · max` explore. */
export const rungDirection = (rung: UltraRung): "converge" | "explore" => (rung === "low" || rung === "med" ? "converge" : "explore");
export type UltraPhase = Readonly<{
  name: string;
  why: string;
  /** The rung this phase runs at; approving the plan pre-authorizes exploring at it (FD-1, D-087). Absent in logs recorded before D-087. */
  rung?: UltraRung;
  queries: readonly string[];
  skills: readonly UltraSkill[];
  units: readonly string[];
}>;
export type UltraPlan = Readonly<{
  goal: string;
  /** Strategy, the loop it repeats, and the converge/explore swings it expects, in plain words. */
  strategy: string;
  /** Alternatives the agent offers, in plain words (D-084: no selector). */
  alternatives: string;
  phases: readonly UltraPhase[];
  automatic: readonly string[];
  humanOnly: readonly string[];
  /**
   * What the person ruled out (N14(2)), each as `owner/name`, an owner or a repository.
   * Never summoned on the agent's own initiative while the campaign runs (#444).
   * Absent in logs recorded before #444.
   */
  excluded?: readonly string[];
  acceptanceCommands: readonly string[];
  recoverLimit: number;
  reopenLimit: number;
  /** Hours the session directory is kept after the harness exits mid-campaign. */
  sessionRetention: number;
  /** Lens and freshness notes, each said once. */
  notes: readonly string[];
}>;

export type UltraUnitStatus = "pending" | "active" | "done" | "waiting" | "skipped";
export type UltraUnit = Readonly<{
  id: string;
  phase: number;
  title: string;
  status: UltraUnitStatus;
  recovers: number;
  reopens: number;
  /** The person's answer, relayed, when the unit came back from a question. */
  answer?: string;
  note?: string;
}>;
export type UltraQuestion = Readonly<{ id: string; unit: string | null; text: string }>;
export type UltraSummon = Readonly<{ skill: string; unit: string | null; phase: number | null; planned: boolean }>;

/** Who answered: the person through the server's form, or an answer an agent relayed. */
export type UltraAttribution = Readonly<{ multiplexed: boolean; testDriver: boolean }>;

export type UltraEvent =
  | Readonly<{ type: "plan"; plan: UltraPlan; planSha256: string }>
  | Readonly<{
      type: "approve";
      answer: "approve" | "change" | "stop";
      words?: string;
      planSha256: string;
      by: UltraAttribution;
    }>
  | Readonly<{
      type: "widen";
      kind: UltraWidenKind;
      what: string;
      why: string;
      skill?: string;
      answer: "allow" | "deny" | "change" | "stop";
      words?: string;
      by: UltraAttribution;
    }>
  | Readonly<{ type: "step"; step: UltraStepInput; relayed: UltraAttribution }>
  | Readonly<{ type: "summoned"; skills: readonly string[] }>
  | Readonly<{ type: "pick"; skill: string; by: UltraAttribution }>;

export const ULTRA_WIDEN_KINDS = ["human-only", "human-led-skill", "scope"] as const;
export type UltraWidenKind = (typeof ULTRA_WIDEN_KINDS)[number];
export const ULTRA_OUTCOMES = ["pass", "fail", "needs-person", "skip"] as const;

export type UltraStepInput = Readonly<{
  unit?: string;
  outcome?: (typeof ULTRA_OUTCOMES)[number];
  /** pass: one receipt per acceptance command, run as written. */
  receipts?: readonly Readonly<{ command: string; exitCode: number }>[];
  reason?: string;
  then?: "recover" | "reopen";
  reopen?: string;
  question?: string;
  answers?: readonly Readonly<{ question: string; answer: string; skill?: string }>[];
  mode?: UltraMode;
  amend?: UltraAmend;
  stop?: string;
}>;
export type UltraAmend = Readonly<{
  note: string;
  reorder?: readonly string[];
  swap?: Readonly<{ from: string; to: string }>;
  addUnits?: Readonly<{ phase: number; units: readonly string[] }>;
  addAcceptance?: readonly string[];
}>;

export type UltraState = Readonly<{
  state: UltraStateName;
  mode: UltraMode | null;
  /** True when the controller, not the agent, put the campaign in converge. */
  autoConverge: boolean;
  plan: UltraPlan | null;
  planSha256: string | null;
  /** The acceptance commands the person approved; never weakened, only added to. */
  approvedAcceptance: readonly string[];
  /** Next unit number, so ids never repeat inside a session. */
  unitSeq: number;
  /** The person's words when they asked for a change to the plan. */
  changeRequest: string | null;
  units: readonly UltraUnit[];
  /** Units closed under an earlier plan of this campaign. */
  earlier: readonly UltraUnit[];
  questions: readonly UltraQuestion[];
  questionSeq: number;
  /** Human-led skills the person cleared: named in the approved plan, widened, or picked. */
  humanLedAllowed: readonly string[];
  summoned: readonly UltraSummon[];
  amendments: readonly string[];
  widenings: readonly string[];
  /** Phase entered by the last event (1-based), so its skills come in just in time. */
  entered: number | null;
  /** Phase of the unit most recently in progress. */
  phaseNow: number | null;
  last: string;
  approval: (UltraAttribution & Readonly<{ seq: number; retention?: number }>) | null;
  seq: number;
}>;

export type UltraApply = Readonly<{ ok: true; state: UltraState }> | Readonly<{ ok: false; error: string }>;

export function initialUltraState(): UltraState {
  return {
    state: UltraStates.none, mode: null, autoConverge: false, plan: null, planSha256: null, approvedAcceptance: [], unitSeq: 0, changeRequest: null,
    units: [], earlier: [], questions: [], questionSeq: 0, humanLedAllowed: [], summoned: [], amendments: [],
    widenings: [], entered: null, phaseNow: null, last: "no campaign", approval: null, seq: 0,
  };
}

const isTerminal = (s: UltraStateName) => s === UltraStates.done || s === UltraStates.stopped;
const fail = (error: string): UltraApply => ({ ok: false, error });
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

/** Validate a plan's shape. Returns a plain-language problem, or null. */
export function ultraPlanProblem(plan: UltraPlan): string | null {
  if (!nonEmpty(plan.goal)) return "The plan needs a goal.";
  if (!nonEmpty(plan.strategy)) return "The plan needs a strategy: how the campaign runs and the loop it repeats.";
  if (plan.phases.length === 0) return "The plan needs at least one phase.";
  if (plan.acceptanceCommands.length === 0 || plan.acceptanceCommands.some((c) => !nonEmpty(c))) {
    return "The plan needs acceptanceCommands: the checks that close work (INV-U15).";
  }
  for (const [i, phase] of plan.phases.entries()) {
    if (!nonEmpty(phase.name)) return `Phase ${i + 1} needs a name.`;
    if (phase.units.length === 0) return `Phase ${i + 1} needs at least one unit of work.`;
    if (phase.units.some((u) => !nonEmpty(u))) return `Phase ${i + 1} has an empty unit.`;
    if (phase.rung !== undefined && !ULTRA_PHASE_RUNGS.includes(phase.rung)) return `Phase ${i + 1} has an unknown rung.`;
  }
  for (const [name, n] of [["recoverLimit", plan.recoverLimit], ["reopenLimit", plan.reopenLimit], ["sessionRetention", plan.sessionRetention]] as const) {
    if (!Number.isSafeInteger(n) || n < 0) return `${name} must be a whole number, 0 or more.`;
  }
  return null;
}

function unitsFromPlan(plan: UltraPlan, startAt: number): UltraUnit[] {
  const units: UltraUnit[] = [];
  plan.phases.forEach((phase, p) => {
    for (const title of phase.units) {
      units.push({ id: `u${startAt + units.length + 1}`, phase: p + 1, title: oneLine(title), status: "pending", recovers: 0, reopens: 0 });
    }
  });
  return units;
}

/** Apply one event. Pure: returns the next state or a plain-language refusal. */
export function applyUltraEvent(state: UltraState, event: UltraEvent): UltraApply {
  const next = applyInner(state, event);
  if (!next.ok) return next;
  return { ok: true, state: { ...next.state, seq: state.seq + 1 } };
}

function applyInner(s: UltraState, e: UltraEvent): UltraApply {
  const base = { ...s, entered: null };
  if (isTerminal(s.state)) {
    if (e.type !== "plan") return fail(`The campaign has already ended (${s.state}). A new plan starts a new campaign.`);
    // A fresh campaign in the same session: nothing carries over but the sequence numbers.
    return applyInner({ ...initialUltraState(), seq: s.seq, unitSeq: s.unitSeq, questionSeq: s.questionSeq }, e);
  }
  switch (e.type) {
    case "plan": {
      if (s.state === UltraStates.running) return fail("The campaign is running. A change inside the plan goes through step (amend); anything wider goes through widen.");
      const problem = ultraPlanProblem(e.plan);
      if (problem) return fail(problem);
      const closed = s.units.filter((u) => u.status === "done" || u.status === "skipped");
      const earlier = [...s.earlier, ...closed];
      return {
        ok: true,
        state: {
          ...base, state: UltraStates.planning, mode: null, autoConverge: false, plan: e.plan, planSha256: e.planSha256,
          changeRequest: null, units: unitsFromPlan(e.plan, s.unitSeq), unitSeq: s.unitSeq + e.plan.phases.reduce((n, p) => n + p.units.length, 0),
          earlier, questions: [], phaseNow: null,
          last: "plan ready, waiting for your approval",
        },
      };
    }
    case "approve": {
      if (s.state !== UltraStates.planning || !s.plan) return fail("There is no plan waiting for approval.");
      if (e.planSha256 !== s.planSha256) return fail("The plan changed before it was approved; ask again.");
      if (e.answer === "stop") return { ok: true, state: { ...base, state: UltraStates.stopped, mode: null, last: "stopped before it started" } };
      if (e.answer === "change") {
        return { ok: true, state: { ...base, changeRequest: nonEmpty(e.words) ? oneLine(e.words) : "a change (no words given)", last: "change requested" } };
      }
      const humanLed = s.plan.phases.flatMap((p) => p.skills.filter((k) => k.humanLed).map((k) => k.id));
      const started: UltraState = {
        ...base, state: UltraStates.running, mode: "explore", autoConverge: false, changeRequest: null,
        approvedAcceptance: s.plan.acceptanceCommands,
        humanLedAllowed: [...new Set([...s.humanLedAllowed, ...humanLed])],
        approval: { seq: s.seq, multiplexed: e.by.multiplexed, testDriver: e.by.testDriver, retention: s.plan.sessionRetention }, last: "approved",
      };
      return { ok: true, state: advance(started, null) };
    }
    case "widen": {
      if (s.state !== UltraStates.running || !s.plan) return fail("Widening applies to a running campaign.");
      if (e.answer === "stop") return { ok: true, state: { ...base, state: UltraStates.stopped, mode: null, last: "stopped" } };
      if (e.answer === "change") {
        return { ok: true, state: { ...base, state: UltraStates.planning, mode: null, changeRequest: nonEmpty(e.words) ? oneLine(e.words) : oneLine(e.what), last: "change requested" } };
      }
      if (e.answer === "deny") return { ok: true, state: { ...base, last: `not widened: ${oneLine(e.what)}` } };
      let plan = s.plan;
      let humanLedAllowed = s.humanLedAllowed;
      if (e.kind === "human-only") plan = { ...plan, humanOnly: [...plan.humanOnly, oneLine(e.what)] };
      if (e.kind === "scope") plan = { ...plan, goal: `${plan.goal} (widened: ${oneLine(e.what)})` };
      if (e.kind === "human-led-skill") {
        if (!nonEmpty(e.skill)) return fail("A human-led skill widening names the skill.");
        humanLedAllowed = [...new Set([...humanLedAllowed, e.skill])];
        const p = currentPhase(s) - 1;
        plan = {
          ...plan,
          phases: plan.phases.map((ph, i) => (i === p ? { ...ph, skills: [...ph.skills, { id: e.skill!, when: oneLine(e.what), why: oneLine(e.why), humanLed: true }] } : ph)),
        };
      }
      return { ok: true, state: { ...base, plan, humanLedAllowed, widenings: [...s.widenings, oneLine(e.what)], last: `widened: ${oneLine(e.what)}` } };
    }
    case "pick": {
      if (s.state !== UltraStates.running && s.state !== UltraStates.planning) return fail("There is no live campaign.");
      return { ok: true, state: { ...base, humanLedAllowed: [...new Set([...s.humanLedAllowed, e.skill])], last: `you picked ${e.skill}` } };
    }
    case "summoned": {
      if (s.state === UltraStates.none) return fail("There is no campaign.");
      const active = s.units.find((u) => u.status === "active") ?? null;
      const planned = new Set((s.plan?.phases ?? []).flatMap((p) => p.skills.map((k) => k.id)));
      const added = e.skills.map((skill) => ({ skill, unit: active?.id ?? null, phase: active?.phase ?? null, planned: planned.has(skill) }));
      return { ok: true, state: { ...base, summoned: [...s.summoned, ...added], last: `${e.skills.join(", ")} summoned` } };
    }
    case "step":
      if (s.state !== UltraStates.running || !s.plan) return fail(s.state === UltraStates.planning ? "The plan is not approved yet. Call campaign with op approve." : "There is no running campaign.");
      return applyStep(base, e.step);
  }
}

function currentPhase(s: UltraState): number {
  const unit = s.units.find((u) => u.status === "active") ?? s.units.find((u) => u.status === "pending");
  return unit?.phase ?? s.plan?.phases.length ?? 1;
}

function setUnit(units: readonly UltraUnit[], id: string, patch: Partial<UltraUnit>): UltraUnit[] {
  return units.map((u) => (u.id === id ? { ...u, ...patch } : u));
}

function moveBefore(units: readonly UltraUnit[], ids: readonly string[], beforeId?: string): UltraUnit[] {
  const moving = ids.map((id) => units.find((u) => u.id === id)!);
  const rest = units.filter((u) => !ids.includes(u.id));
  const at = beforeId ? rest.findIndex((u) => u.id === beforeId) : rest.findIndex((u) => u.status === "pending");
  const index = at === -1 ? rest.length : at;
  return [...rest.slice(0, index), ...moving, ...rest.slice(index)];
}

function ask(s: UltraState, unit: string | null, text: string): UltraState {
  const id = `q${s.questionSeq + 1}`;
  return { ...s, questionSeq: s.questionSeq + 1, questions: [...s.questions, { id, unit, text: oneLine(text) }] };
}

function applyStep(s0: UltraState, step: UltraStepInput): UltraApply {
  let s: UltraState = s0;
  const plan = s.plan!;
  const notes: string[] = [];

  // 1. The person's answers, relayed by the agent (converge questions are inputs, not grants).
  const answered: string[] = [];
  for (const a of step.answers ?? []) {
    const q = s.questions.find((x) => x.id === a.question || x.text === oneLine(a.question));
    if (!q) return fail(`No open question matches "${oneLine(a.question)}". Open questions: ${s.questions.map((x) => x.id).join(", ") || "none"}.`);
    if (!nonEmpty(a.answer)) return fail(`The answer to ${q.id} is empty.`);
    s = { ...s, questions: s.questions.filter((x) => x.id !== q.id) };
    if (q.unit) {
      s = { ...s, units: setUnit(s.units, q.unit, { status: "pending", answer: oneLine(a.answer), recovers: 0 }) };
      answered.push(q.unit);
    }
    if (nonEmpty(a.skill)) s = { ...s, humanLedAllowed: [...new Set([...s.humanLedAllowed, a.skill])] };
    notes.push(`answer to ${q.id} noted`);
  }
  if (answered.length) s = { ...s, units: moveBefore(s.units, answered) };

  // 2. The last unit's outcome.
  if (step.outcome) {
    const unit = step.unit ? s.units.find((u) => u.id === step.unit) : s.units.find((u) => u.status === "active");
    if (!unit) return fail(step.unit ? `There is no unit ${step.unit}.` : "No unit is in progress to report on.");
    const reason = nonEmpty(step.reason) ? oneLine(step.reason) : "";
    if (step.outcome === "pass") {
      if (unit.status !== "active") return fail(`Unit ${unit.id} is not in progress (${unit.status}).`);
      // Verification closes work (INV-U15): the pass that closes the last open unit
      // needs a receipt for every approved check, and every check added since, run
      // as written. Earlier units pass on their own work; any red receipt still fails.
      const required = [...new Set([...s.approvedAcceptance, ...plan.acceptanceCommands])];
      const receipts = step.receipts ?? [];
      const closesWork = !s.units.some((u) => u.id !== unit.id && (u.status === "pending" || u.status === "active" || u.status === "waiting"));
      const missing = closesWork ? required.filter((c) => !receipts.some((r) => r.command === c)) : [];
      if (missing.length) {
        return fail(`The last unit's pass closes the work, so it needs a receipt for every check, run as written; missing: ${missing.map((c) => `\`${c}\``).join(", ")}.`);
      }
      const red = receipts.find((r) => required.includes(r.command) && r.exitCode !== 0);
      if (red) return fail(`\`${red.command}\` exited ${red.exitCode}; that is a fail, not a pass.`);
      s = { ...s, units: setUnit(s.units, unit.id, { status: "done" }) };
      notes.push(`${unit.id} passed`);
    } else if (step.outcome === "needs-person") {
      if (unit.status !== "active" && unit.status !== "pending") return fail(`Unit ${unit.id} is ${unit.status}; only a unit in progress or waiting to start can need the person.`);
      const text = nonEmpty(step.question) ? step.question : reason;
      if (!text) return fail("needs-person needs the question for the person.");
      s = ask({ ...s, units: setUnit(s.units, unit.id, { status: "waiting" }) }, unit.id, `${unit.title}: ${text}`);
      notes.push(`${unit.id} has a question for you`);
    } else if (step.outcome === "skip") {
      if (unit.status !== "active" && unit.status !== "pending") return fail(`Unit ${unit.id} is ${unit.status}; it cannot be dropped.`);
      if (!unit.answer) return fail("Only the person can drop a unit: skip a unit only after they answered a question about it.");
      s = { ...s, units: setUnit(s.units, unit.id, { status: "skipped", note: reason || unit.answer }) };
      notes.push(`${unit.id} skipped`);
    } else {
      if (unit.status !== "active") return fail(`Unit ${unit.id} is not in progress (${unit.status}).`);
      if (!reason) return fail("A fail needs a one-line reason.");
      if (step.then === "recover") {
        if (unit.recovers < plan.recoverLimit) {
          s = { ...s, units: setUnit(s.units, unit.id, { recovers: unit.recovers + 1, note: `recover: ${reason}` }) };
          notes.push(`${unit.id} failed, recovering: ${reason}`);
        } else {
          s = ask({ ...s, units: setUnit(s.units, unit.id, { status: "waiting" }) }, unit.id, `${unit.title} still fails after ${unit.recovers} recoveries (${reason}). How should I proceed?`);
          notes.push(`${unit.id} is past its recover bound, question for you`);
        }
      } else if (step.then === "reopen") {
        const target = s.units.find((u) => u.id === step.reopen);
        if (!target || target.status !== "done") return fail("reopen names a unit that is done (field reopen).");
        if (target.reopens < plan.reopenLimit) {
          s = { ...s, units: setUnit(setUnit(s.units, target.id, { status: "pending", reopens: target.reopens + 1, note: `reopened: ${reason}` }), unit.id, { status: "pending" }) };
          s = { ...s, units: moveBefore(s.units, [target.id, unit.id]) };
          notes.push(`${target.id} reopened: ${reason}`);
        } else {
          s = ask({ ...s, units: setUnit(s.units, unit.id, { status: "waiting" }) }, unit.id, `${unit.title} fails (${reason}) and ${target.id} was already reopened ${target.reopens} times. How should I proceed?`);
          notes.push(`${target.id} is past its reopen bound, question for you`);
        }
      } else {
        return fail('A fail says what happens next: then "recover" (try again) or then "reopen" (with the unit to reopen).');
      }
    }
  }

  // 3. Amendments inside the approved plan: applied and noted, no stop.
  if (step.amend) {
    const a = step.amend;
    if (!nonEmpty(a.note)) return fail("An amendment needs a one-line note saying what changed and why.");
    let p = s.plan!;
    let units = s.units;
    if (a.reorder) {
      const bad = a.reorder.find((id) => units.find((u) => u.id === id)?.status !== "pending");
      if (bad) return fail(`reorder lists units waiting to start; ${bad} is not one.`);
      units = moveBefore(units, a.reorder);
    }
    if (a.swap) {
      if (!p.phases.some((ph) => ph.skills.some((k) => k.id === a.swap!.from))) return fail(`${a.swap.from} is not in the plan, so there is nothing to swap.`);
      p = { ...p, phases: p.phases.map((ph) => ({ ...ph, skills: ph.skills.map((k) => (k.id === a.swap!.from ? { ...k, id: a.swap!.to, humanLed: false } : k)) })) };
    }
    if (a.addUnits) {
      const ph = a.addUnits.phase;
      if (!Number.isSafeInteger(ph) || ph < 1 || ph > p.phases.length) return fail(`addUnits.phase must be 1 to ${p.phases.length}.`);
      if (a.addUnits.units.length === 0 || a.addUnits.units.some((t) => !nonEmpty(t))) return fail("addUnits needs unit titles.");
      const start = s.unitSeq;
      const added = a.addUnits.units.map((t, i) => ({ id: `u${start + i + 1}`, phase: ph, title: oneLine(t), status: "pending" as const, recovers: 0, reopens: 0 }));
      const lastOfPhase = units.map((u) => u.phase <= ph).lastIndexOf(true);
      units = [...units.slice(0, lastOfPhase + 1), ...added, ...units.slice(lastOfPhase + 1)];
      p = { ...p, phases: p.phases.map((x, i) => (i === ph - 1 ? { ...x, units: [...x.units, ...a.addUnits!.units.map(oneLine)] } : x)) };
    }
    if (a.addAcceptance) {
      if (a.addAcceptance.some((c) => !nonEmpty(c))) return fail("addAcceptance needs commands.");
      p = { ...p, acceptanceCommands: [...new Set([...p.acceptanceCommands, ...a.addAcceptance])] };
    }
    s = { ...s, plan: p, units, unitSeq: s.unitSeq + (a.addUnits?.units.length ?? 0), amendments: [...s.amendments, oneLine(a.note)] };
    notes.push(`amended: ${oneLine(a.note)}`);
  }

  // 4. Direction (the internal field is still `mode`), then stop.
  if (step.mode) {
    s = { ...s, mode: step.mode, autoConverge: false };
    notes.push(`direction ${ultraDirectionWord(step.mode)}`);
  }
  if (nonEmpty(step.stop)) {
    return { ok: true, state: { ...s, state: UltraStates.stopped, mode: null, last: `stopped: ${oneLine(step.stop)}` } };
  }
  return { ok: true, state: advance(s, notes.length ? notes.join("; ") : null) };
}

/** Move the queue forward mechanically after an accepted event. */
function advance(s: UltraState, note: string | null): UltraState {
  let units = s.units;
  let entered: number | null = null;
  let phaseNow = s.phaseNow;
  if (!units.some((u) => u.status === "active") && s.mode !== "hold") {
    const nextUnit = units.find((u) => u.status === "pending");
    if (nextUnit) {
      units = setUnit(units, nextUnit.id, { status: "active" });
      if (nextUnit.phase !== phaseNow) entered = nextUnit.phase;
      phaseNow = nextUnit.phase;
    }
  }
  const open = units.some((u) => u.status === "pending" || u.status === "active");
  let mode = s.mode;
  let autoConverge = s.autoConverge;
  // Entering a phase takes its rung's direction; the agent can still change it with step mode.
  const rung = entered !== null ? s.plan?.phases[entered - 1]?.rung : undefined;
  if (rung && mode !== "hold") mode = rungDirection(rung);
  if (s.questions.length > 0 && !open) {
    mode = "converge";
    autoConverge = true;
  } else if (s.questions.length === 0 && autoConverge) {
    // Back to the current phase's direction, read from its rung (explore when it has none).
    const at = phaseNow !== null ? s.plan?.phases[phaseNow - 1]?.rung : undefined;
    mode = at ? rungDirection(at) : "explore";
    autoConverge = false;
  }
  if (!open && s.questions.length === 0 && !units.some((u) => u.status === "waiting")) {
    return { ...s, units, mode: null, autoConverge: false, entered, phaseNow, state: UltraStates.done, last: "all units closed" };
  }
  return { ...s, units, mode, autoConverge, entered, phaseNow, last: note ?? s.last };
}

export function foldUltra(events: readonly UltraEvent[]): UltraApply {
  let state = initialUltraState();
  for (const [i, event] of events.entries()) {
    const r = applyUltraEvent(state, event);
    if (!r.ok) return fail(`event ${i} does not apply: ${r.error}`);
    state = r.state;
  }
  return { ok: true, state };
}

// ---------------------------------------------------------------- readings

export function activeUnit(s: UltraState): UltraUnit | null {
  return s.units.find((u) => u.status === "active") ?? null;
}

/**
 * The current phase's skills that are not in the session yet (bodies just in time, INV-U2).
 * Read from the phase and the summon log, not only the phase-entry event, so status keeps
 * listing the rest after the first summon of a multi-skill phase (pi-reviewer on #298).
 */
export function skillsToSummon(s: UltraState): UltraSkill[] {
  const phase = s.entered ?? (s.state === UltraStates.running ? s.phaseNow : null);
  if (phase === null || !s.plan) return [];
  const have = new Set(s.summoned.map((x) => x.skill));
  return (s.plan.phases[phase - 1]?.skills ?? []).filter((k) => !have.has(k.id));
}

/** The one-line digest every campaign result carries. */
export function ultraDigest(s: UltraState): string {
  const total = s.units.length;
  const closed = s.units.filter((u) => u.status === "done" || u.status === "skipped").length;
  switch (s.state) {
    case UltraStates.none:
      return "Ultra · no campaign";
    case UltraStates.planning:
      return s.changeRequest ? `Ultra · planning · change requested: ${s.changeRequest}` : `Ultra · planning · ${s.last}`;
    case UltraStates.done:
      return `Ultra · done · ${closed}/${total} units`;
    case UltraStates.stopped:
      return `Ultra · stopped · ${closed}/${total} units closed · ${s.last}`;
  }
  const active = activeUnit(s);
  const phases = s.plan?.phases.length ?? 0;
  const phase = active?.phase ?? currentPhase(s);
  const unitNo = closed + (active ? 1 : 0);
  const rung = s.plan?.phases[phase - 1]?.rung;
  const at = rung ? ` at ${rung}` : "";
  const asks = s.questions.length ? ` · ${s.questions.length} question${s.questions.length === 1 ? "" : "s"} for you` : "";
  return `Ultra · ${s.mode ? ultraDirectionWord(s.mode) : "running"} · phase ${phase}/${phases}${at} · unit ${Math.max(unitNo, 1)}/${total}${asks} · ${s.last}`;
}

/** Controller status for the Console and statusline (skill-heaven/controller-status/v1). */
export function ultraControllerStatus(s: UltraState): {
  schema: "skill-heaven/controller-status/v1";
  state: string;
  mode?: UltraMode;
  effective?: UltraRung;
  progress?: { completed: number; total: number };
} {
  const total = s.units.length;
  const completed = s.units.filter((u) => u.status === "done" || u.status === "skipped").length;
  const running = s.state === UltraStates.running;
  // The approved rung of the phase being worked. Left out when the campaign was
  // steered the other way, or is on hold: then it is not the depth in effect.
  const rung = running ? s.plan?.phases[(activeUnit(s)?.phase ?? currentPhase(s)) - 1]?.rung : undefined;
  return {
    schema: "skill-heaven/controller-status/v1",
    state: s.state,
    ...(running && s.mode ? { mode: s.mode } : {}),
    ...(rung && rungDirection(rung) === s.mode ? { effective: rung } : {}),
    ...(total > 0 ? { progress: { completed, total } } : {}),
  };
}

const bullets = (items: readonly string[], none: string) => (items.length ? items.map((i) => `- ${i}`).join("\n") : `- ${none}`);

/** The whole plan in plain language (plan.md). No hashes, no scores. */
export function renderUltraPlan(plan: UltraPlan): string {
  const lines = [`# Skill Ultra plan: ${oneLine(plan.goal)}`, "", "## How it runs", plan.strategy.trim(), ""];
  lines.push("## Phases");
  plan.phases.forEach((ph, i) => {
    lines.push("", `### ${i + 1}. ${oneLine(ph.name)}`);
    if (ph.rung) {
      lines.push(rungDirection(ph.rung) === "explore"
        ? `Rung: ${ph.rung} · explore. I summon what this phase needs on my own, up to ${ph.rung}; approving this plan allows that for this phase.`
        : `Rung: ${ph.rung} · converge. I keep to the skills named here and ask you a few questions at a time.`);
    }
    if (nonEmpty(ph.why)) lines.push(oneLine(ph.why));
    if (ph.skills.length) {
      lines.push("", "Skills:");
      for (const k of ph.skills) {
        const led = k.humanLed ? " Human-led: used only in this situation, or when you pick it." : "";
        lines.push(`- \`${k.id}\`: when ${oneLine(k.when)}. ${oneLine(k.why)}${led}`);
      }
    }
    if (!ph.skills.length) lines.push("", "No skill was found for this phase; it runs without a summoned skill.");
    lines.push("", "Work:", ...ph.units.map((u, n) => `${n + 1}. ${oneLine(u)}`));
  });
  if (nonEmpty(plan.alternatives)) lines.push("", "## Alternatives", plan.alternatives.trim());
  lines.push("", "## Runs on its own", bullets(plan.automatic, "the work above, within the goal"));
  lines.push("", "## Needs you", bullets(plan.humanOnly, "nothing beyond this approval"));
  if (plan.excluded?.length) {
    lines.push("", "## Left out", "You ruled these out. I do not summon them on my own; you can still ask for one by name.", bullets(plan.excluded.map((x) => `\`${x}\``), ""));
  }
  lines.push("", "## Checks that close work", bullets(plan.acceptanceCommands.map((c) => `\`${c}\``), "none named; each unit closes on the agent's report"));
  lines.push(
    "",
    "## Limits",
    `- A failing unit is retried up to ${plan.recoverLimit} time${plan.recoverLimit === 1 ? "" : "s"} and earlier work reopened up to ${plan.reopenLimit} time${plan.reopenLimit === 1 ? "" : "s"}; past that, I ask you.`,
    `- If the session stops mid-campaign, its directory is kept ${plan.sessionRetention} hour${plan.sessionRetention === 1 ? "" : "s"} so a resume can carry on.`,
  );
  if (plan.notes.length) lines.push("", "## Notes", bullets(plan.notes, ""));
  return `${lines.join("\n")}\n`;
}

/** The machine part of the plan (plan.json). */
export function ultraPlanJson(plan: UltraPlan) {
  return {
    goal: plan.goal,
    phases: plan.phases.map((p) => ({ name: p.name, ...(p.rung ? { rung: p.rung, direction: rungDirection(p.rung) } : {}), skills: p.skills.map((k) => ({ id: k.id, when: k.when, humanLed: k.humanLed })), units: p.units })),
    automatic: plan.automatic,
    humanOnly: plan.humanOnly,
    excluded: plan.excluded ?? [],
    acceptanceCommands: plan.acceptanceCommands,
    recoverLimit: plan.recoverLimit,
    reopenLimit: plan.reopenLimit,
    sessionRetention: plan.sessionRetention,
  };
}

/** What got done, what waits on the person, which skills were used and where. */
export function ultraSummary(s: UltraState): string {
  const all = [...s.earlier, ...s.units];
  const done = all.filter((u) => u.status === "done").map((u) => `${u.id} ${u.title}`);
  const skipped = all.filter((u) => u.status === "skipped").map((u) => `${u.id} ${u.title} (${u.note ?? "skipped"})`);
  const waiting = [
    ...s.questions.map((q) => `${q.id}: ${q.text}`),
    ...s.units.filter((u) => u.status === "pending" || u.status === "active").map((u) => `${u.id} ${u.title} (not started)`),
  ];
  const used = s.summoned.map((x) => `${x.skill}${x.unit ? ` in ${x.unit}` : ""}${x.phase ? ` (phase ${x.phase})` : ""}${x.planned ? "" : ", unplanned"}`);
  return [
    `Done:\n${bullets(done, "nothing yet")}`,
    ...(skipped.length ? [`Dropped by you:\n${bullets(skipped, "")}`] : []),
    `Waits on you:\n${bullets(waiting, "nothing")}`,
    `Skills used:\n${bullets(used, "none summoned")}`,
    ...(s.amendments.length ? [`Changes made along the way:\n${bullets(s.amendments, "")}`] : []),
  ].join("\n\n");
}
