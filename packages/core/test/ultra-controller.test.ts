import { describe, expect, it } from "vitest";

import {
  applyUltraEvent,
  foldUltra,
  initialUltraState,
  renderUltraPlan,
  rungDirection,
  skillsToSummon,
  ULTRA_PHASE_RUNGS,
  ultraPlanJson,
  ultraPlanProblem,
  ultraControllerStatus,
  ultraDigest,
  ultraDirectionWord,
  ultraSummary,
  UltraStates,
  type UltraEvent,
  type UltraPlan,
  type UltraState,
  type UltraStepInput,
} from "../src/index.js";

const person = { multiplexed: false, testDriver: false };

function plan(over: Partial<UltraPlan> = {}): UltraPlan {
  return {
    goal: "Resolve the open docs issues",
    strategy: "Resolve, review, loop until every issue closes.",
    alternatives: "",
    phases: [
      {
        name: "Plan",
        why: "Break the goal down",
        queries: ["plan the work"],
        skills: [{ id: "obra/writing-plans", when: "the phase starts", why: "Writes the plan", humanLed: false }],
        units: ["Write the plan"],
      },
      {
        name: "Resolve",
        why: "",
        queries: ["review loop"],
        skills: [
          { id: "t3dotgg/sol-loop", when: "each review", why: "Reviews until it converges", humanLed: false },
          { id: "garrytan/ship", when: "a release is ready", why: "Ships", humanLed: true },
        ],
        units: ["Fix issue 1", "Fix issue 2"],
      },
    ],
    automatic: ["local commits"],
    humanOnly: ["merge"],
    acceptanceCommands: ["npm test"],
    recoverLimit: 1,
    reopenLimit: 1,
    sessionRetention: 4,
    notes: [],
    ...over,
  };
}

function run(events: UltraEvent[]): UltraState {
  const r = foldUltra(events);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

const planned = (p = plan()): UltraEvent[] => [{ type: "plan", plan: p, planSha256: "sha-1" }];
const approved = (p = plan()): UltraEvent[] => [
  ...planned(p),
  { type: "approve", answer: "approve", planSha256: "sha-1", by: person },
];
const step = (s: UltraStepInput): UltraEvent => ({ type: "step", step: s, relayed: person });
const pass: UltraStepInput = { outcome: "pass", receipts: [{ command: "npm test", exitCode: 0 }] };

function refuse(state: UltraState, event: UltraEvent): string {
  const r = applyUltraEvent(state, event);
  if (r.ok) throw new Error("expected a refusal");
  return r.error;
}

describe("Skill Ultra controller: states", () => {
  it("goes PLANNING → RUNNING (explore) on approval and starts the first unit", () => {
    const p = run(planned());
    expect(p.state).toBe(UltraStates.planning);
    expect(ultraDigest(p)).toBe("Ultra · planning · plan ready, waiting for your approval");
    const s = run(approved());
    expect(s.state).toBe(UltraStates.running);
    expect(s.mode).toBe("explore");
    expect(s.units.find((u) => u.status === "active")?.id).toBe("u1");
    expect(ultraDigest(s)).toBe("Ultra · exploring · phase 1/2 · unit 1/3 · approved");
  });

  it("a step before approval is refused, and approval binds the plan it was shown", () => {
    expect(refuse(run(planned()), step(pass))).toMatch(/not approved/);
    expect(refuse(run(planned()), { type: "approve", answer: "approve", planSha256: "other", by: person })).toMatch(/plan changed/);
  });

  it("Change keeps PLANNING with the person's words; Stop ends it", () => {
    const changed = run([...planned(), { type: "approve", answer: "change", words: "no gstack", planSha256: "sha-1", by: person }]);
    expect(changed.state).toBe(UltraStates.planning);
    expect(changed.changeRequest).toBe("no gstack");
    expect(ultraDigest(changed)).toContain("change requested: no gstack");
    const redrafted = run([...planned(), { type: "approve", answer: "change", words: "x", planSha256: "sha-1", by: person }, ...planned()]);
    expect(redrafted.changeRequest).toBeNull();
    const stopped = run([...planned(), { type: "approve", answer: "stop", planSha256: "sha-1", by: person }]);
    expect(stopped.state).toBe(UltraStates.stopped);
  });

  it("a new plan while running is refused: changes go through amend or widen", () => {
    expect(refuse(run(approved()), planned()[0]!)).toMatch(/amend/);
  });

  it("ends DONE when every unit closes, with a summary of work, waits and skills", () => {
    const s = run([...approved(), { type: "summoned", skills: ["obra/writing-plans"] }, step(pass), step(pass), step(pass)]);
    expect(s.state).toBe(UltraStates.done);
    expect(ultraDigest(s)).toBe("Ultra · done · 3/3 units");
    const summary = ultraSummary(s);
    expect(summary).toContain("u1 Write the plan");
    expect(summary).toContain("obra/writing-plans in u1 (phase 1)");
    expect(summary).toMatch(/Waits on you:\n- nothing/);
  });

  it("a stop the person asked for ends STOPPED; only a new plan applies after the end", () => {
    const s = run([...approved(), step({ stop: "the person said enough" })]);
    expect(s.state).toBe(UltraStates.stopped);
    expect(refuse(s, step(pass))).toMatch(/already ended/);
  });

  it("after DONE or STOPPED a new plan starts a fresh campaign in the same session, with fresh approval", () => {
    const done = [...approved(), step(pass), step(pass), step(pass)];
    const s = run([...done, ...planned(plan({ goal: "Second goal" }))]);
    expect(s.state).toBe(UltraStates.planning);
    expect(s.plan?.goal).toBe("Second goal");
    expect(s.humanLedAllowed).toEqual([]);
    expect(s.summoned).toEqual([]);
    expect(s.units.map((u) => u.id)).toEqual(["u4", "u5", "u6"]);
    expect(refuse(s, step(pass))).toMatch(/not approved/);
    const again = run([...done, ...approved(plan({ goal: "Second goal" }))]);
    expect(again.state).toBe(UltraStates.running);
  });

  it("unit ids never repeat inside a session, across a redraft or added units", () => {
    const changed: UltraEvent[] = [...planned(), { type: "approve", answer: "change", words: "x", planSha256: "sha-1", by: person }];
    const s = run([...changed, { type: "plan", plan: plan(), planSha256: "sha-1" }, { type: "approve", answer: "approve", planSha256: "sha-1", by: person }, step({ amend: { note: "more", addUnits: { phase: 1, units: ["Extra"] } } })]);
    const ids = s.units.map((u) => u.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(["u4", "u7", "u5", "u6"]);
  });

  it("is a pure fold: the same events give the same state", () => {
    const events = [...approved(), step(pass), step({ mode: "converge" })];
    expect(run(events)).toEqual(run(events));
  });
});

describe("Skill Ultra controller: verification closes work (INV-U15)", () => {
  const one = () => plan({ phases: [plan().phases[0]!] });

  it("the pass that closes the work needs a receipt for every check, exactly as written, exiting 0", () => {
    const s = run(approved(one()));
    expect(refuse(s, step({ outcome: "pass" }))).toMatch(/missing: `npm test`/);
    expect(refuse(s, step({ outcome: "pass", receipts: [{ command: "npm test -- -t x", exitCode: 0 }] }))).toMatch(/as written/);
    expect(refuse(s, step({ outcome: "pass", receipts: [{ command: "npm test", exitCode: 1 }] }))).toMatch(/fail, not a pass/);
  });

  it("an added check is an extra check, never a substitute for an approved one", () => {
    const s = run([...approved(one()), step({ amend: { note: "cheap check", addAcceptance: ["true"] } })]);
    expect(s.plan?.acceptanceCommands).toEqual(["npm test", "true"]);
    expect(refuse(s, step({ outcome: "pass", receipts: [{ command: "true", exitCode: 0 }] }))).toMatch(/missing: `npm test`/);
    expect(refuse(s, step({ outcome: "pass", receipts: [{ command: "npm test", exitCode: 0 }] }))).toMatch(/missing: `true`/);
    const passed = run([...approved(one()), step({ amend: { note: "cheap check", addAcceptance: ["true"] } }), step({ outcome: "pass", receipts: [{ command: "npm test", exitCode: 0 }, { command: "true", exitCode: 0 }] })]);
    expect(passed.units[0]?.status).toBe("done");
    expect(passed.approvedAcceptance).toEqual(["npm test"]);
  });

  it("earlier units pass on their own work; a red receipt still fails; only the last open unit needs every receipt", () => {
    const s = run(approved());
    expect(applyUltraEvent(s, step({ outcome: "pass" })).ok).toBe(true);
    expect(refuse(s, step({ outcome: "pass", receipts: [{ command: "npm test", exitCode: 2 }] }))).toMatch(/fail, not a pass/);
    const last = run([...approved(), step({ outcome: "pass" }), step({ outcome: "pass" })]);
    expect(last.units.filter((u) => u.status !== "done").length).toBe(1);
    expect(refuse(last, step({ outcome: "pass" }))).toMatch(/last unit's pass closes the work[^]*missing: `npm test`/);
    expect(run([...approved(), step({ outcome: "pass" }), step({ outcome: "pass" }), step(pass)]).state).toBe(UltraStates.done);
  });

  it("a recorded step with a field that needs an outcome still replays (the log is never invalidated)", () => {
    const s = run([...approved(), step({ outcome: "pass" }), step({ reopen: "u1", reason: "re-check it" })]);
    expect(s.units[0]?.status).toBe("done");
  });

  it("a plan without acceptance commands is refused", () => {
    expect(refuse(initialUltraState(), { type: "plan", plan: plan({ acceptanceCommands: [] }), planSha256: "x" })).toMatch(/acceptanceCommands/);
  });
});

describe("Skill Ultra controller: amendments stay running (R3)", () => {
  it("reorder, swap, add units and tighten apply and are noted without leaving RUNNING", () => {
    const s = run([
      ...approved(),
      step({ amend: { note: "issue 2 first", reorder: ["u3"] } }),
      step({ amend: { note: "use a lighter review loop", swap: { from: "t3dotgg/sol-loop", to: "obra/requesting-code-review" } } }),
      step({ amend: { note: "two more issues found", addUnits: { phase: 2, units: ["Fix issue 3", "Fix issue 4"] } } }),
    ]);
    expect(s.state).toBe(UltraStates.running);
    expect(s.mode).toBe("explore");
    expect(s.units.map((u) => u.id)).toEqual(["u1", "u3", "u2", "u4", "u5"]);
    expect(s.plan?.phases[1]?.skills[0]?.id).toBe("obra/requesting-code-review");
    expect(s.amendments).toEqual(["issue 2 first", "use a lighter review loop", "two more issues found"]);
    expect(ultraDigest(s)).toContain("amended: two more issues found");
  });

  it("Continue after an amendment carries on: the next step returns work, never a wait", () => {
    const s = run([...approved(), step({ amend: { note: "tighten" } }), step(pass)]);
    expect(s.state).toBe(UltraStates.running);
    expect(s.units.find((u) => u.status === "active")?.id).toBe("u2");
  });

  it("a swapped-in skill gains no human-led clearance", () => {
    const s = run([...approved(), step({ amend: { note: "swap", swap: { from: "t3dotgg/sol-loop", to: "x/human" } } })]);
    expect(s.humanLedAllowed).toEqual(["garrytan/ship"]);
  });
});

describe("Skill Ultra controller: the person is asked, never parked (R5)", () => {
  it("needs-person opens a question; work continues; the batch is asked when the queue runs dry", () => {
    let s = run([...approved(), step({ outcome: "needs-person", question: "Which branch?" })]);
    expect(s.questions).toEqual([{ id: "q1", unit: "u1", text: "Write the plan: Which branch?" }]);
    expect(s.mode).toBe("explore");
    expect(s.units.find((u) => u.status === "active")?.id).toBe("u2");
    expect(ultraDigest(s)).toContain("1 question for you");
    s = run([...approved(), step({ outcome: "needs-person", question: "Which branch?" }), step({ outcome: "needs-person", question: "Ok to rename?" }), step(pass)]);
    expect(s.questions.map((q) => q.id)).toEqual(["q1", "q2"]);
    expect(s.mode).toBe("converge");
    expect(s.state).toBe(UltraStates.running);
  });

  it("relayed answers put units back first, carrying the answer, and the direction returns to exploring", () => {
    const s = run([
      ...approved(),
      step({ outcome: "needs-person", question: "Which branch?" }),
      step({ outcome: "needs-person", question: "Ok to rename?" }),
      step(pass),
      step({ answers: [{ question: "q1", answer: "main" }, { question: "q2", answer: "skip it" }] }),
    ]);
    expect(s.questions).toEqual([]);
    expect(s.mode).toBe("explore");
    const active = s.units.find((u) => u.status === "active");
    expect(active?.id).toBe("u1");
    expect(active?.answer).toBe("main");
  });

  it("only a unit the person answered about can be skipped", () => {
    const s = run(approved());
    expect(refuse(s, step({ outcome: "skip", reason: "not needed" }))).toMatch(/Only the person/);
    const answered = run([
      ...approved(),
      step({ outcome: "needs-person", question: "Still needed?" }),
      step(pass),
      step(pass),
      step({ answers: [{ question: "q1", answer: "no, drop it" }] }),
      step({ outcome: "skip", reason: "the person dropped it" }),
    ]);
    expect(answered.state).toBe(UltraStates.done);
    expect(ultraSummary(answered)).toContain("Dropped by you");
  });

  it("an answer that picks a human-led skill clears it (INV-U6)", () => {
    const s = run([...approved(), step({ outcome: "needs-person", question: "Use the release skill?" }), step({ answers: [{ question: "q1", answer: "yes", skill: "x/release" }] })]);
    expect(s.humanLedAllowed).toContain("x/release");
  });

  it("needs-person and skip apply only to a unit in progress or waiting to start", () => {
    const s = run([...approved(), step(pass)]);
    expect(refuse(s, step({ unit: "u1", outcome: "needs-person", question: "Redo?" }))).toMatch(/u1 is done/);
    expect(refuse(s, step({ unit: "u1", outcome: "skip", reason: "no" }))).toMatch(/u1 is done/);
  });

  it("an answer to no open question is refused", () => {
    expect(refuse(run(approved()), step({ answers: [{ question: "q9", answer: "x" }] }))).toMatch(/No open question/);
  });
});

describe("Skill Ultra controller: recover and reopen are explicit and bounded (INV-U9/U10)", () => {
  it("a fail needs a reason and says what happens next", () => {
    const s = run(approved());
    expect(refuse(s, step({ outcome: "fail", then: "recover" }))).toMatch(/one-line reason/);
    expect(refuse(s, step({ outcome: "fail", reason: "tests red" }))).toMatch(/recover/);
  });

  it("recover retries within the bound; past it, the person is asked and work goes on", () => {
    let s = run([...approved(), step({ outcome: "fail", reason: "tests red", then: "recover" })]);
    expect(s.units[0]).toMatchObject({ status: "active", recovers: 1 });
    s = run([...approved(), step({ outcome: "fail", reason: "tests red", then: "recover" }), step({ outcome: "fail", reason: "still red", then: "recover" })]);
    expect(s.units[0]?.status).toBe("waiting");
    expect(s.questions[0]?.text).toMatch(/still fails after 1 recoveries \(still red\)/);
    expect(s.units.find((u) => u.status === "active")?.id).toBe("u2");
  });

  it("reopen puts the done unit back before the failing one, within the bound", () => {
    let s = run([...approved(), step(pass), step({ outcome: "fail", reason: "plan was wrong", then: "reopen", reopen: "u1" })]);
    expect(s.units.find((u) => u.status === "active")?.id).toBe("u1");
    expect(s.units.map((u) => u.id)).toEqual(["u1", "u2", "u3"]);
    expect(s.units[0]?.reopens).toBe(1);
    s = run([
      ...approved(),
      step(pass),
      step({ outcome: "fail", reason: "plan was wrong", then: "reopen", reopen: "u1" }),
      step(pass),
      step({ outcome: "fail", reason: "wrong again", then: "reopen", reopen: "u1" }),
    ]);
    expect(s.questions[0]?.text).toMatch(/already reopened 1 times/);
    expect(refuse(run(approved()), step({ outcome: "fail", reason: "r", then: "reopen", reopen: "u3" }))).toMatch(/done/);
  });
});

describe("Skill Ultra controller: direction, widening and skills", () => {
  it("says direction in words to a person, never mode, and keeps the internal field", () => {
    const s = run([...approved(), step({ mode: "converge" })]);
    expect(s.mode).toBe("converge");
    expect(s.last).toMatch(/direction converging/);
    expect(ultraDigest(s)).toMatch(/^Ultra · converging · phase/);
    expect(ultraDigest(s)).not.toMatch(/\bmode\b/);
    expect(ultraDirectionWord("explore")).toBe("exploring");
    expect(ultraDirectionWord("hold")).toBe("on hold");
  });

  it("hold waits: no unit starts until the direction changes", () => {
    const s = run([...approved(), step({ mode: "hold" }), step(pass)]);
    expect(s.units.some((u) => u.status === "active")).toBe(false);
    expect(ultraDigest(s)).toContain("Ultra · on hold");
    expect(run([...approved(), step({ mode: "hold" }), step(pass), step({ mode: "explore" })]).units.find((u) => u.status === "active")?.id).toBe("u2");
  });

  it("the approved plan's human-led skills are cleared; widen adds more only when allowed", () => {
    const s = run(approved());
    expect(s.humanLedAllowed).toEqual(["garrytan/ship"]);
    const denied = run([...approved(), { type: "widen", kind: "human-led-skill", what: "release notes", why: "ship", skill: "x/notes", answer: "deny", by: person }]);
    expect(denied.humanLedAllowed).toEqual(["garrytan/ship"]);
    expect(denied.state).toBe(UltraStates.running);
    const allowed = run([...approved(), { type: "widen", kind: "human-led-skill", what: "release notes", why: "ship", skill: "x/notes", answer: "allow", by: person }]);
    expect(allowed.humanLedAllowed).toContain("x/notes");
    expect(allowed.plan?.phases[0]?.skills.at(-1)).toMatchObject({ id: "x/notes", humanLed: true });
    const changed = run([...approved(), { type: "widen", kind: "scope", what: "also the site", why: "asked", answer: "change", words: "redo it", by: person }]);
    expect(changed.state).toBe(UltraStates.planning);
    expect(changed.changeRequest).toBe("redo it");
  });

  it("each phase's skills come in when it starts (cards first, bodies just in time)", () => {
    const start = run(approved());
    expect(skillsToSummon(start).map((k) => k.id)).toEqual(["obra/writing-plans"]);
    const mid = run([...approved(), step(pass)]);
    expect(mid.entered).toBe(2);
    expect(skillsToSummon(mid).map((k) => k.id)).toEqual(["t3dotgg/sol-loop", "garrytan/ship"]);
    // Still in phase 2 with nothing summoned: the rest stay listed (status after the first summon too).
    expect(skillsToSummon(run([...approved(), step(pass), step(pass)])).map((k) => k.id)).toEqual(["t3dotgg/sol-loop", "garrytan/ship"]);
    const one = run([...approved(), step(pass), { type: "summoned", skills: ["t3dotgg/sol-loop"] }, step(pass)]);
    expect(one.entered).toBeNull();
    expect(skillsToSummon(one).map((k) => k.id)).toEqual(["garrytan/ship"]);
    expect(skillsToSummon(run([...approved(), step(pass), { type: "summoned", skills: ["t3dotgg/sol-loop", "garrytan/ship"] }]))).toEqual([]);
  });

  it("summons are recorded as planned or unplanned against the unit in progress", () => {
    const s = run([...approved(), { type: "summoned", skills: ["obra/writing-plans", "x/extra"] }]);
    expect(s.summoned).toEqual([
      { skill: "obra/writing-plans", unit: "u1", phase: 1, planned: true },
      { skill: "x/extra", unit: "u1", phase: 1, planned: false },
    ]);
    expect(ultraDigest(s)).toBe("Ultra · exploring · phase 1/2 · unit 1/3 · obra/writing-plans, x/extra summoned");
  });

  it("controller status carries the direction for the Console and statusline", () => {
    expect(ultraControllerStatus(run([...approved(), step({ mode: "converge" })]))).toEqual({
      schema: "skill-heaven/controller-status/v1",
      state: "RUNNING",
      mode: "converge",
      progress: { completed: 0, total: 3 },
    });
    expect(ultraControllerStatus(initialUltraState())).toEqual({ schema: "skill-heaven/controller-status/v1", state: "NONE" });
  });

  it("controller status names the approved rung only while the campaign goes that way", () => {
    const status = (...steps: Parameters<typeof step>[0][]) => {
      const events = approved().map((e): UltraEvent =>
        e.type === "plan" ? { ...e, plan: { ...e.plan, phases: e.plan.phases.map((p) => ({ ...p, rung: "high" as const })) } } : e);
      return ultraControllerStatus(run([...events, ...steps.map((s) => step(s))]));
    };
    expect(status()).toMatchObject({ mode: "explore", effective: "high" });
    expect(status({ mode: "converge" })).not.toHaveProperty("effective");
    expect(status({ mode: "hold" })).not.toHaveProperty("effective");
  });
});

describe("Skill Ultra plan text (R1)", () => {
  it("is plain language: strategy, phases with skills and why, what needs the person, limits; no hashes or scores", () => {
    const text = renderUltraPlan(plan({ alternatives: "If you prefer no gstack, obra/finishing works too; I recommend garrytan/ship.", notes: ["Arbor's lenses were not available."] }));
    for (const part of [
      "# Skill Ultra plan: Resolve the open docs issues",
      "## How it runs",
      "### 2. Resolve",
      "- `t3dotgg/sol-loop`: when each review. Reviews until it converges",
      "Human-led: used only in this situation, or when you pick it.",
      "## Alternatives",
      "## Needs you\n- merge",
      "## Checks that close work\n- `npm test`",
      "retried up to 1 time",
      "## Notes\n- Arbor's lenses were not available.",
    ]) {
      expect(text).toContain(part);
    }
    expect(text).not.toMatch(/[0-9a-f]{40}|sha256|score|ratif/i);
  });

  it("a phase with no skill says so in prose only; no query or no-match outcome is in the plan event (INV-U3)", () => {
    const p = plan({ phases: [{ ...plan().phases[0]!, queries: ["secret-ish query text"], skills: [] }] });
    expect(renderUltraPlan(p)).toContain("No skill was found for this phase; it runs without a summoned skill.");
    expect(Object.keys(p.phases[0]!).sort()).toEqual(["name", "queries", "skills", "units", "why"]);
  });

  it("refuses a plan without units or with bad bounds", () => {
    const bad = plan({ phases: [{ ...plan().phases[0]!, units: [] }] });
    expect(refuse(initialUltraState(), { type: "plan", plan: bad, planSha256: "x" })).toMatch(/at least one unit/);
    expect(refuse(initialUltraState(), { type: "plan", plan: plan({ recoverLimit: -1 }), planSha256: "x" })).toMatch(/recoverLimit/);
  });
});

describe("phase rungs (FD-1, D-087)", () => {
  const ruled = () =>
    plan({
      phases: [
        { ...plan().phases[0]!, rung: "high" },
        { ...plan().phases[1]!, rung: "med" },
      ],
    });

  it("entering a phase takes its rung's direction, and the digest shows the rung", () => {
    const first = run(approved(ruled()));
    expect(first.mode).toBe("explore");
    expect(ultraDigest(first)).toMatch(/^Ultra · exploring · phase 1\/2 at high · unit 1\/3/);
    const second = run([...approved(ruled()), step(pass)]);
    expect(second.mode).toBe("converge");
    expect(ultraDigest(second)).toMatch(/^Ultra · converging · phase 2\/2 at med · unit 2\/3/);
  });

  it("after an automatic converge ends, the direction goes back to the phase's rung", () => {
    const one = plan({ phases: [{ ...plan().phases[0]!, rung: "med", units: ["Only unit"] }] });
    const asked = run([...approved(one), step({ outcome: "needs-person", question: "which file?" })]);
    expect(asked.mode).toBe("converge");
    const answered = run([...approved(one), step({ outcome: "needs-person", question: "which file?" }), step({ answers: [{ question: asked.questions[0]!.id, answer: "a.md" }] })]);
    expect(answered.mode).toBe("converge");
  });

  it("a log recorded before rungs still replays, with no rung shown", () => {
    const old = run([...approved(), step(pass)]);
    expect(old.mode).toBe("explore");
    expect(ultraDigest(old)).toMatch(/^Ultra · exploring · phase 2\/2 · unit 2\/3/);
  });

  it("plan.md and plan.json show each phase's rung and the direction read from it", () => {
    const md = renderUltraPlan(ruled());
    expect(md).toContain("Rung: high · explore.");
    expect(md).toContain("Rung: med · converge.");
    expect(ultraPlanJson(ruled()).phases.map((p) => [p.rung, p.direction])).toEqual([["high", "explore"], ["med", "converge"]]);
  });

  it("rungDirection reads low and med as converge, high, xhigh and max as explore", () => {
    expect(ULTRA_PHASE_RUNGS.map(rungDirection)).toEqual(["converge", "converge", "explore", "explore", "explore"]);
  });

  it("an unknown rung is a plan problem", () => {
    expect(ultraPlanProblem(plan({ phases: [{ ...plan().phases[0]!, rung: "ultra" as never }] }))).toMatch(/unknown rung/);
  });
});

