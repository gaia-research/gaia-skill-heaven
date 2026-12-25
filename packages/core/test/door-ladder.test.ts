import { describe, expect, it } from "vitest";
import { run as runClaude } from "../../claude-zero/src/cli.js";
import { run as runPi } from "../../pi-zero/src/cli.js";
import { run as runCodex } from "../../codex-zero/src/cli.js";
import { run as runHermes } from "../../hermes-zero/src/cli.js";
import { run as runGrok } from "../../grok-zero/src/cli.js";
import { run as runAgy } from "../../agy-zero/src/cli.js";
import { DOORS } from "./door-contract.doors.js";

const doors = [
  ["claude-zero", runClaude],
  ["pi-zero", runPi],
  ["codex-zero", runCodex],
  ["hermes-zero", runHermes],
  ["grok-zero", runGrok],
  ["agy-zero", runAgy],
] as const;

function captureStdout(fn: () => number): { code: number; out: string } {
  const chunks: string[] = [];
  const original = process.stdout.write.bind(process.stdout);
  (process.stdout.write as unknown as (text: string) => boolean) = (text: string) => {
    chunks.push(text);
    return true;
  };
  try {
    return { code: fn(), out: chunks.join("") };
  } finally {
    process.stdout.write = original;
  }
}

// The behavioural half of the ladder contract (default rung composes, every boot rung
// composes, high..ultra route live without gate language) now runs as subprocess cells in
// door-contract.test.ts. What stays here is the in-process help text, which no cell reads.
describe("ladder-first door help", () => {
  for (const [name, run] of doors) {
    it(`${name} leads help with the ladder and keeps native explicit`, () => {
      const result = captureStdout(() => run(["--help"]));
      expect(result.code).toBe(0);
      expect(result.out).toContain("--level <level>");
      expect(result.out).toContain("zero|low|med (default: zero)");
      // Each in-session command as this harness spells it, marked when the door does not add it (#343).
      const { commands, commandPrefix } = DOORS.find((d) => d.id === name)!;
      for (const command of ["skill-hell", "skill-ultra"] as const) {
        const line = result.out.split("\n").find((l) => l.includes(`selected in-session with ${commandPrefix}${command}`));
        expect(line, command).toBeDefined();
        const added = commands.kind !== "none" && !commands.absent[command];
        expect(line!.includes("needs the plugin"), line).toBe(!added);
        // …and where it does, at which rungs: `low` and `med` do not have them in claude-zero.
        const rungs: Record<string, string> = {
          "claude-zero": "zero",
          "pi-zero": "zero|low|med",
          "codex-zero": "zero",
          "grok-zero": "zero",
          "agy-zero": "zero --isolate-home",
        };
        expect(/\(at --level ([^)]*)\)/.exec(line!)?.[1], line).toBe(added ? rungs[name] : undefined);
      }
      expect(result.out).toContain("Hell (high|xhigh|max)");
      expect(result.out).toContain("--level native");
    });
  }
});
