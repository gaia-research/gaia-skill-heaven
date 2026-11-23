import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const PROBES = join(import.meta.dirname, "../docs/evidence/ultra-126/probes");
const run = (file: string, ...args: string[]) =>
  spawnSync(process.execPath, [join(PROBES, file), ...args], { encoding: "utf8", cwd: join(import.meta.dirname, "..") });

// The U7 checker used to exit 0 and print nothing when run directly: a false success signal.
test("the U7 checker run directly checks and prints every row, like the parent entry point", () => {
  const direct = run("u7/check-records.mjs");
  expect(direct.status).toBe(0);
  expect(direct.stdout).toMatch(/Checked \d+ rows: \d+ OK, 0 MISMATCH/);
  const committed = readFileSync(join(PROBES, "check-records.out.txt"), "utf8");
  expect(direct.stdout).toBe(committed);
  expect(run("check-records.mjs").stdout).toBe(committed);
});

test("--render still prints the table rows without checking", () => {
  const out = run("u7/check-records.mjs", "--render").stdout;
  expect(out).toContain("| `P4-resume-with-hook` |");
  expect(out).not.toMatch(/Checked \d+ rows/);
});

// Every factual claim in a U7 PROBE.md section is backed by an output line that prints the value.
test("check-records output prints the values the PROBE.md sections rely on", () => {
  const out = readFileSync(join(PROBES, "check-records.out.txt"), "utf8");
  const line = (id: string) => out.split("\n").find((l) => l.startsWith(`OK ${id} `)) ?? "";
  expect(out.split("\n").filter((l) => /^OK P4-.* campaign tool listed before prompt=true;/.test(l))).toHaveLength(20);
  expect(line("P3-compact r1")).toContain("started 7 (3 compact, 4 resume incl. 1 no-attempt), attempted 6, refused 6");
  expect(line("P3-resume r1")).toContain("p3-resume-na1: no post-transition tool call");
  expect(line("P5-autocompact r1")).toContain("3 automatic boundaries; 3 paired SessionStart:compact injections");
  for (const id of ["P6-pi-reattach r1", "P6-agy-reattach r1", "P6-codex-reattach r1"]) expect(line(id)).toMatch(/pids \d+->\d+; client \S+ \S+[ ;].*UNARMED/);
  for (const cell of ["P2-compact", "P2-resume", "P2-continue", "P2-fork", "P3-compact", "P3-resume"]) expect(line(`${cell} r1`)).toContain("pre-transition status UNARMED->EXECUTING");
  for (const cell of ["U7-isolation", "P2-compact", "P3-compact", "P4-compact-no-hook", "P5-autocompact", "U7-P1-C2-h"]) expect(line(`${cell} r1`)).toMatch(/section Date: 2026-11-2\d \(/);
});
