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
