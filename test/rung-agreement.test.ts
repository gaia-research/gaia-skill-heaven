// The plugin's renderer and the Console read the same typed command. They live in
// separate shipped files (the renderer has no dependencies), so this holds them to one rule (#448).

import { describe, expect, it } from "vitest";
import { selectionFromCommand } from "../packages/status/src/index.js";
import { renderLadder } from "../plugins/skill-heaven/scripts/render-ladder.mjs";

const TEXTS = [
  "", "low", "med", "high", "xhigh", "max", "MAX", "ultra", "zero", "5", "fix", "fix!", '"quoted"',
  "review my auth module", "max audit the login flow", "med plan the migration", "low\nfix the build",
  "ultra careful review", "5 things to fix",
];

function rendered(mode: "heaven" | "hell", target: string): string | null {
  const { text } = renderLadder({ mode, target, env: {} });
  return /^\S+ Skill (?:Heaven|Hell) · (\w+)/u.exec(text)?.[1] ?? null;
}

describe.each(["heaven", "hell"] as const)("/skill-%s", (mode) => {
  it.each(TEXTS)("the Console records the rung the plugin reports for %j", (target) => {
    const reading = selectionFromCommand(`/skill-heaven:skill-${mode} ${target}`);
    expect(reading?.kind === "selected" ? reading.rung : null).toBe(rendered(mode, target));
  });
});

it("a refused word is printed as quoted data, never as a line of its own", () => {
  const { text } = renderLadder({ mode: "hell", target: 'x"\u0007y', env: {} });
  expect(text).toContain('Unknown rung "x\\"\\u0007y".');
});

it.each(["", "review this PR", "fix", "5", "max out coverage"])("/skill-ultra %j: both say Ultra", (target) => {
  expect(selectionFromCommand(`/skill-ultra ${target}`)).toMatchObject({ rung: "ultra" });
  expect(renderLadder({ mode: "ultra", target, env: {} }).text).toMatch(/^✦ Skill Ultra/u);
});

it("/skill-ultra high is a redirect in both", () => {
  expect(selectionFromCommand("/skill-ultra high")).toBeNull();
  expect(renderLadder({ mode: "ultra", target: "high", env: {} }).text).toMatch(/^↗/u);
});
