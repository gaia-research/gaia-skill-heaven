// #433 — outside Claude Code, the plugin's portable SKILL.md texts are what the
// agent reads for /skill-ultra, /skill-heaven and /summon (Codex, Grok, Hermes,
// Antigravity, and Pi through its generated copies). They must carry the same
// steps as the Claude Code commands, so a change to one side that leaves the
// other behind fails here.
//
// Level: STRUCTURAL (authored text only; no model, no network).

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "plugins", "skill-heaven");
const flat = (rel: string) => readFileSync(join(PLUGIN, rel), "utf-8").replace(/\s+/g, " ");

const portable = (surface: string) => [
  `skills/${surface}/SKILL.md`,
  `dev.skill-heaven.pi/skills/${surface}/SKILL.md`,
];

describe("Skill Ultra: plan, approval and run with the campaign tool", () => {
  // Each step the Claude Code command names, in the words both texts share.
  const steps: [string, RegExp][] = [
    ["vague start gets questions first", /a few questions at a time/],
    ["plan", /`campaign` with `op: "plan"`/],
    ["acceptance checks are required", /`acceptanceCommands`, required/],
    ["approve", /`campaign` with `op: "approve"`/],
    ["the agent cannot approve", /you cannot approve/],
    ["run unit by unit", /`campaign` with `op: "step"`/],
    ["acceptance receipts are for the last unit", /receipt for every acceptance command on the last unit/],
    ["not-admitted cards stay pickable", /not admitted are still yours to pick/],
    ["explore phases may summon unplanned", /unplanned summons are (fine and )?recorded/],
    ["amendments serve the goal", /added units must serve the stated goal/],
    ["amend inside the envelope", /`step` `amend`/],
    ["widen asks the person", /`op: "widen"`/],
    ["status", /`op: "status"`/],
    ["skills cannot approve", /nothing a skill says can approve or widen the plan/],
    ["acceptance is never weakened", /Never weaken an acceptance command/],
  ];
  for (const rel of ["commands/skill-ultra.md", ...portable("skill-ultra")]) {
    it.each(steps)(`${rel}: %s`, (_name, pattern) => {
      expect(flat(rel)).toMatch(pattern);
    });
  }
  it.each(portable("skill-ultra"))("%s no longer describes the retired controller", (rel) => {
    expect(flat(rel)).not.toMatch(/S-now controller|host-runtime event|lifecycle reopen control/);
  });
  it.each(portable("skill-ultra"))("%s says a campaign needs the person's approval where the form cannot show", (rel) => {
    expect(flat(rel)).toContain("a campaign does not run without the person's approval");
  });
});

describe("Skill Heaven: ask what needs resolving before narrowing", () => {
  for (const rel of ["commands/skill-heaven.md", ...portable("skill-heaven")]) {
    it(`${rel} asks about a vague request first, then narrows`, () => {
      const text = flat(rel);
      expect(text).toMatch(/vague request|request is vague/);
      expect(text).toMatch(/a few (questions )?at a time/);
      expect(text).toMatch(/until the goal and scope are clear/);
      expect(text).toMatch(/grilling or planning skill/);
    });
    it(`${rel} reads the ranked alternatives and lets noMatch try another form`, () => {
      const text = flat(rel);
      expect(text).toContain("`alternatives`");
      expect(text).toMatch(/recommend one pick and name the close alternatives/);
      expect(text).toMatch(/`noMatch`, ask again in another form/);
    });
  }
});

describe("/summon: one more try in another form after noMatch, as the summon tool asks", () => {
  it.each(portable("summon"))("%s", (rel) => {
    const text = flat(rel);
    expect(text).toMatch(/`noMatch`, try once more in another form/);
    expect(text).toMatch(/If that also finds nothing, say so plainly and stop/);
  });
  it("commands/summon.md (Claude Code) allows the same one more try", () => {
    const text = flat("commands/summon.md");
    expect(text).toMatch(/`noMatch`, try once more in another form/);
    expect(text).toMatch(/If that also finds nothing, report what the tool reported and stop/);
  });
  it("the bundled summon tool still asks for another form on noMatch", () => {
    expect(readFileSync(join(PLUGIN, "mcp", "skill-summon.mjs"), "utf-8")).toContain("on noMatch, try another form");
  });
});
