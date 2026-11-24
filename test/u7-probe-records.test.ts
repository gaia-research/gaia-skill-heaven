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

// The rule for PROBE.md: a fact may sit under "Backed by rows" only if it literally appears in that probe's
// printed rows. Every backticked token in a "Backed by rows" bullet must occur in one of the probe's output lines.
test("every backticked token under 'Backed by rows' appears in that probe's printed rows", () => {
  const doc = readFileSync(join(PROBES, "../PROBE.md"), "utf8").split("\n");
  const out = readFileSync(join(PROBES, "check-records.out.txt"), "utf8").split("\n").filter((l) => l.startsWith("OK "));
  const sections: [string, string][] = [
    ["## Isolation used for the U7 probes", "OK U7-isolation"], ["## P1 re-run on Claude Code", "OK U7-P1-"],
    ["## P2 —", "OK P2-"], ["## P3 —", "OK P3-"], ["## P4 —", "OK P4-"], ["## P5 —", "OK P5-"], ["## P6 —", "OK P6-"],
    ["## U7H — ", "OK U7H-"],
  ];
  const misses: string[] = [];
  let checkedSections = 0;
  for (const [heading, prefix] of sections) {
    const start = doc.findIndex((l) => l.startsWith(heading));
    expect(start, heading).toBeGreaterThan(-1);
    const end = doc.findIndex((l, i) => i > start && l.startsWith("## "));
    const bullet = doc.slice(start, end === -1 ? undefined : end).find((l) => /Backed by rows/.test(l));
    expect(bullet, `${heading} has no Backed by rows`).toBeTruthy();
    checkedSections += 1;
    const text = out.filter((l) => l.startsWith(prefix)).join("\n");
    for (const token of [...bullet!.matchAll(/`([^`]+)`/g)].map((m) => m[1]!)) {
      if (!text.includes(token)) misses.push(`${heading}: \`${token}\``);
    }
  }
  expect(checkedSections).toBe(sections.length);
  expect(misses).toEqual([]);
});

// U7H (D-064): the deciding metric, the bar and the per-run hook provenance are printed by the checker.
test("check-records output prints the U7H metrics, the deciding bar and each run's design", () => {
  const out = readFileSync(join(PROBES, "check-records.out.txt"), "utf8").split("\n").filter((l) => l.startsWith("OK U7H-"));
  expect(out).toHaveLength(27);
  const p4 = out.filter((l) => /^OK U7H-(D[12]-)?P4-/.test(l));
  expect(p4).toHaveLength(20);
  for (const line of p4) expect(line).toMatch(/strict nextFirst=(true|false); firstCampaignCallIsNext=(true|false);/);
  for (const line of out.filter((l) => l.startsWith("OK U7H-D1-"))) expect(line).toContain("design d1; hook bundle sha256 ");
  for (const line of out.filter((l) => l.startsWith("OK U7H-D2-"))) expect(line).toContain("design d2; hook bundle sha256 ");
  // Terra H3R: the full bundle hash is printed on every row; Terra H2R: the D2 note is checked against evidence.
  for (const line of out) expect(line).toMatch(/hook bundle sha256 [0-9a-f]{64}[ ;]/);
  for (const line of out.filter((l) => l.startsWith("OK U7H-D2-"))) {
    expect(line).toContain("D2 note checked against evidence: entry 3 (seed record approvalSeq), charter r1, DECISIONS->EXECUTING (decide), multiplexed=false, progress 0/1 (server's last pre-compaction status answer)");
  }
  for (const line of out.filter((l) => l.startsWith("OK U7H-P4-compact-no-hook"))) expect(line).toContain("design control;");
  expect(out[0]).toMatch(/Deciding bar, design D1 .*: (met|not met) \(\d\/5 with the hook, \d\/5 without\)/);
  expect(out[0]).toMatch(/Deciding bar, design D2 .*: (met|not met) \(\d\/5 with the hook, \d\/5 without\)/);
  for (const design of ["D1", "D2"]) {
    const p3 = out.filter((l) => l.startsWith(`OK U7H-${design}-P3-`));
    expect(p3).toHaveLength(3);
    expect(p3.every((l) => l.includes("refused charter-excluded"))).toBe(true);
  }
});

// Terra H2 (round 1): the U7H checker run directly checks and prints every row, like the U7 and parent entry points.
test("the U7H checker run directly checks and prints every row; --render prints rows without checking", () => {
  const direct = run("u7h/check-records.mjs");
  expect(direct.status).toBe(0);
  expect(direct.stdout).toBe(readFileSync(join(PROBES, "check-records.out.txt"), "utf8"));
  expect(direct.stdout).toMatch(/^OK U7H-D2-P4-compact-with-hook r1 /m);
  const rendered = run("u7h/check-records.mjs", "--render").stdout;
  expect(rendered).toContain("| `U7H-D2-P4-compact-with-hook` |");
  expect(rendered).not.toMatch(/Checked \d+ rows/);
});
