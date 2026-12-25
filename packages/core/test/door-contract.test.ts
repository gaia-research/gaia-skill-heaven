// Door behavioural contract (#33): ONE parametrized suite every door runs.
//
// Each cell is a behaviour a door must show when driven as a subprocess through
// its real bin shim (the same way a user runs it). Where a door genuinely lacks
// a capability the cell is marked n/a WITH A REASON, and the suite still asserts
// the absence (so an n/a cannot silently become a faked pass or a stale claim).
//
// Evidence level: structural + dry-run + a *stubbed* launch. The harness binary
// is replaced by a recording stub on PATH, so no model is called and no
// credentials are needed. A green cell here is NOT evidence about a real harness
// session; see docs/COMPAT-MATRIX.md for the evidence levels.
//
// Everything runs against mkdtemp HOME / config / TMPDIR roots. The suite never
// reads or writes the developer's real ~/.claude, ~/.pi, ~/.codex, etc.
//
// The pass/n/a matrix is rendered to docs/DOOR-CONTRACT-MATRIX.md and drift-
// checked; regenerate with `UPDATE_DOOR_MATRIX=1 npx vitest run packages/core/test/door-contract.test.ts`.

import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { SESSION_ABSENCE_GUARDS, SESSION_CELLS, SESSION_CELL_DOCS, WINDOWS_NOT_APPLICABLE, noSignalsOnWindows, sessionChecks, sessionNotApplicable, summonInSession } from "./door-contract.cells.js";
import { DOORS, type DoorSpec } from "./door-contract.doors.js";
import {
  REPO,
  SKILL_FIXTURE,
  WINDOWS,
  makeSandbox,
  runDoor,
  sessionDirs,
  snapshot,
  type Run,
  type Sandbox,
} from "./door-contract.sandbox.js";

const MATRIX_DOC = join(REPO, "docs/DOOR-CONTRACT-MATRIX.md");

const CELLS = [
  "default-rung-composes",
  "each-rung-composes",
  "upper-rungs-route-live",
  "print-is-dry-run",
  "p3-no-shared-writes",
  "manifest-in-session-dir",
  "session-dir-contained",
  "zero-cut-env",
  ...SESSION_CELLS,
] as const;
type Cell = (typeof CELLS)[number];

type Result = { status: "pass" } | { status: "n/a on Windows" } | { status: "fail"; error: string } | { status: "n/a"; reason: string };
const results = new Map<string, Result>();

// ---------------------------------------------------------------------------
// Cell implementations. Each throws on failure; n/a is decided by `applicable`.
// ---------------------------------------------------------------------------

/** Whether a `--print` plan mounts the door's own commands (the curated rung mounts another plugin dir). */
const mountsCommands = (kind: "claude-plugin" | "pi-extension" | "session-copy", stdout: string): boolean => {
  const { argv, fsPlan } = JSON.parse(stdout) as { argv: string[]; fsPlan: Array<{ kind: string; from?: string }> };
  if (kind === "session-copy") return fsPlan.some((op) => op.kind === "copyDir" && /[\\/]plugins[\\/]skill-heaven$/.test(op.from ?? ""));
  const at = argv.indexOf(kind === "claude-plugin" ? "--plugin-dir" : "--extension");
  return at >= 0 && (kind === "claude-plugin" ? /[\\/]plugins[\\/]skill-heaven$/ : /[\\/]pi-zero\.ts$/).test(argv[at + 1] ?? "");
};

type Check = (sb: Sandbox, door: DoorSpec) => Promise<void>;

const parse = (r: Run): { posture: string } & Record<string, unknown> => {
  expect(r.code, r.stderr).toBe(0);
  return JSON.parse(r.stdout);
};

const checks: Record<Cell, Check> = {
  ...sessionChecks,
  "default-rung-composes": async (sb, door) => {
    const plan = parse(await runDoor(sb, door, ["--print"]));
    expect(plan.posture).toBe("product-floor"); // the zero rung is the default
  },

  "each-rung-composes": async (sb, door) => {
    // zero / med / native boot without a skill; low (curated) needs one.
    const expected: Array<[string[], string]> = [
      [["--level", "zero"], "product-floor"],
      [["--level", "med"], "native"],
      [["--level", "native"], "native"],
      [["--level", "low", "--skill", SKILL_FIXTURE, ...(door.lowArgs ?? [])], "curated"],
    ];
    // --print runs are read-only and independent, so they run concurrently (the cell is
    // latency-bound on the tsx shim start, ~0.8s each); assertions stay per-run.
    const runs = await Promise.all(expected.map(([args]) => runDoor(sb, door, [...args, "--print"])));
    expected.forEach(([args, posture], i) => {
      expect(parse(runs[i]!).posture, `${door.id} ${args.join(" ")}`).toBe(posture);
    });
  },

  "upper-rungs-route-live": async (sb, door) => {
    // N13: nothing refuses. high..max and ultra are live summon rungs: exit 2 with
    // the in-session command, never gate/policy language. The command must be one the
    // door mounts at every rung it names; otherwise it points at the plugin (#343).
    const rungs = [
      ["high", "skill-hell", " high"],
      ["xhigh", "skill-hell", " xhigh"],
      ["max", "skill-hell", " max"],
      ["ultra", "skill-ultra", ""],
    ] as const;
    const { commands } = door;
    const runs = await Promise.all(rungs.map(([level]) => runDoor(sb, door, ["--level", level, "--print"])));
    for (const [i, [level, command, arg]] of rungs.entries()) {
      const r = runs[i]!;
      expect(r.code, `${door.id} --level ${level}`).toBe(2);
      expect(r.stderr).toContain("live summon rung, not a boot posture");
      expect(r.stderr).toContain(`select it in-session with ${door.commandPrefix}${command}${arg}.`);
      const start = new RegExp(`Start ${door.id} at ([a-z|]+)((?: --[a-z-]+)*), then`).exec(r.stderr);
      if (commands.kind === "none" || commands.absent[command]) {
        expect(start, "names a rung of a door without the command").toBeNull();
        expect(r.stderr).toContain(`${door.id} does not add the command for it`);
        expect(r.stderr).toContain(`start plain \`${door.harness}\``);
      } else {
        expect(start, "no rung named").not.toBeNull();
        const named = start![1]!.split("|");
        const flags = start![2]!.split(" ").filter(Boolean);
        expect(flags).toEqual(commands.kind === "session-copy" ? commands.args : []);
        for (const rung of ["zero", "low", "med"]) {
          const plan = await runDoor(sb, door, ["--level", rung, ...(rung === "low" ? ["--skill", SKILL_FIXTURE] : []), ...flags, "--print"]);
          expect(plan.code, plan.stderr).toBe(0);
          expect(mountsCommands(commands.kind, plan.stdout), `${door.id} --level ${rung}`).toBe(named.includes(rung));
        }
      }
      expect(r.stderr).not.toMatch(/UNRATIFIED|P2|gated|policy/i);
    }
  },

  "print-is-dry-run": async (sb, door) => {
    const before = snapshot(sb.home);
    const runs = await Promise.all([["--print"], ["--level", "native", "--print"]].map((args) => runDoor(sb, door, args)));
    for (const r of runs) {
      expect(r.code, r.stderr).toBe(0);
      expect(() => JSON.parse(r.stdout)).not.toThrow();
    }
    expect(existsSync(join(sb.records, `${door.harness}.args`)), "harness binary must not be executed").toBe(false);
    expect(sessionDirs(sb, door), "dry run must not create a session dir").toEqual([]);
    expect(snapshot(sb.home)).toEqual(before);
  },

  "p3-no-shared-writes": async (sb, door) => {
    const before = snapshot(sb.home);
    for (const args of [[], ["--level", "native"]]) {
      rmSync(join(sb.records, `${door.harness}.args`), { force: true });
      const r = await runDoor(sb, door, args);
      expect(r.code, `${door.id} ${args.join(" ")}: ${r.stderr}`).toBe(0);
      // the stub ran: this really was a launch, not a silent no-op
      expect(existsSync(join(sb.records, `${door.harness}.args`)), "stub harness was not exec'd").toBe(true);
    }
    expect(snapshot(sb.home), "HOME / config dirs changed during launch (P3)").toEqual(before);
  },

  "manifest-in-session-dir": async (sb, door) => {
    const r = await runDoor(sb, door, []);
    expect(r.code, r.stderr).toBe(0);
    const copy = join(sb.records, `${door.harness}.manifest`);
    expect(existsSync(copy), "manifest was not readable at the path the door handed the harness").toBe(true);
    const env = readFileSync(join(sb.records, `${door.harness}.env`), "utf8");
    const line = env.split("\n").find((l) => l.startsWith(`${door.manifestEnv}=`));
    expect(line).toBeDefined();
    const path = line!.slice(door.manifestEnv!.length + 1);
    expect(path.startsWith(sb.tmp), "manifest path is outside the session temp root").toBe(true);
    expect(path.endsWith(door.manifestFile!)).toBe(true);
    const manifest = JSON.parse(readFileSync(copy, "utf8"));
    expect(manifest).toBeTypeOf("object");
  },

  "session-dir-contained": async (sb, door) => {
    const r = await runDoor(sb, door, []);
    expect(r.code, r.stderr).toBe(0);
    // while the harness ran, the session dir existed under TMPDIR ...
    const during = readFileSync(join(sb.records, `${door.harness}.tmplist`), "utf8").split("\n");
    expect(during.some((n) => n.startsWith(`${door.id}-`)), "no session dir under TMPDIR during the run").toBe(true);
    // ... and it is gone afterwards.
    expect(sessionDirs(sb, door), "session dir leaked after exit").toEqual([]);
  },

  "zero-cut-env": async (sb, door) => {
    if (door.commands.kind === "session-copy") {
      // Ask the server itself, started from the session's copy as the harness starts it. The
      // inherited setting is one that no program may let override the person's variable (#374).
      const inherited = { SKILL_HEAVEN_ZERO_CUTS_SETTING: "temporary" };
      for (const text of await summonInSession(sb, door, { ...inherited, SKILL_HEAVEN_ZERO_CUTS: "all" })) {
        expect(text).toContain("nothing was summoned. zero_cuts = all");
      }
      for (const text of await summonInSession(sb, door, {})) expect(text).toContain('"previewed"');
      return;
    }
    const cutOf = (out: string): string | undefined => {
      const plan = JSON.parse(out) as { fsPlan: Array<{ kind: string; path?: string; contents?: string }> };
      const mcp = plan.fsPlan.find((op) => op.kind === "write" && op.path?.endsWith("door-mcp.json"));
      const env = mcp?.contents ? JSON.parse(mcp.contents).mcpServers["skill-summon"].env : {};
      // The name the server reads first, so nothing the session holds overrides it (#374).
      return env.SKILL_HEAVEN_ZERO_CUTS_SETTING;
    };
    const [all, unset] = await Promise.all([
      runDoor(sb, door, ["--print"], { SKILL_HEAVEN_ZERO_CUTS: "all" }),
      runDoor(sb, door, ["--print"]),
    ]);
    expect(all.code, all.stderr).toBe(0);
    expect(cutOf(all.stdout)).toBe("all");
    expect(unset.code, unset.stderr).toBe(0);
    expect(cutOf(unset.stdout)).not.toBe("all");
  },
};

/** Returns the n/a reason, or null when the cell applies to this door. */
function notApplicable(door: DoorSpec, cell: Cell): string | null {
  if (cell === "manifest-in-session-dir" && !door.manifestEnv) {
    return "door writes no manifest: its plan carries only env + fsPlan (verified: no *_PROFILE env reaches the harness)";
  }
  if (cell === "zero-cut-env" && !door.zeroCutEnv) {
    return "door does not mount the summon MCP itself, so SKILL_HEAVEN_ZERO_CUTS has nothing to configure (verified: --print never mentions it)";
  }
  return sessionNotApplicable(door, cell);
}

/** Assertions that keep an n/a honest: the claimed absence must still be true. */
const absenceGuards: Partial<Record<Cell, Check>> = {
  ...SESSION_ABSENCE_GUARDS,
  "manifest-in-session-dir": async (sb, door) => {
    const r = await runDoor(sb, door, []);
    expect(r.code, r.stderr).toBe(0);
    const env = readFileSync(join(sb.records, `${door.harness}.env`), "utf8");
    expect(env, `${door.id} now exports a profile env var: promote this cell from n/a`).not.toMatch(/^(?!USERPROFILE)[A-Z_]*PROFILE=/m);
  },
  "zero-cut-env": async (sb, door) => {
    const r = await runDoor(sb, door, ["--print"], { SKILL_HEAVEN_ZERO_CUTS: "all" });
    expect(r.code, r.stderr).toBe(0);
    expect(r.stdout, `${door.id} now honours the zero cut: promote this cell from n/a`).not.toContain("ZERO_CUTS");
  },
};

// ---------------------------------------------------------------------------
// The suite
// ---------------------------------------------------------------------------

describe("door behavioural contract (#33)", () => {
  for (const door of DOORS) {
    describe(door.id, () => {
      for (const cell of CELLS) {
        const na = notApplicable(door, cell);
        const windowsNa = WINDOWS && !na && WINDOWS_NOT_APPLICABLE[cell];
        const key = `${door.id}/${cell}`;
        // One sandbox per cell, so cells are independent. Run sequentially: 48 concurrent
        // subprocess cells starved other spawn-heavy suites (steering.test.ts) on CI.
        it(na ? `${cell} [n/a]` : windowsNa ? `${cell} [n/a on Windows: ${windowsNa}]` : cell, async () => {
          const sb = makeSandbox();
          try {
            if (na) {
              expect(na.length).toBeGreaterThan(20);
              await absenceGuards[cell]?.(sb, door);
              results.set(key, { status: "n/a", reason: na });
            } else if (windowsNa) {
              await noSignalsOnWindows(sb);
              results.set(key, { status: "n/a on Windows" });
            } else {
              await checks[cell](sb, door);
              results.set(key, { status: "pass" });
            }
          } catch (e) {
            results.set(key, { status: "fail", error: (e as Error).message.split("\n")[0] });
            throw e;
          } finally {
            // Windows keeps a folder for a moment after the last program in it has ended, and only
            // the asynchronous rm tries again there (Node 22.24.0).
            await rm(sb.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
          }
        }, 120_000);
      }
    });
  }

  afterAll(() => {
    const md = renderMatrix();
    if (process.env.UPDATE_DOOR_MATRIX === "1") {
      writeFileSync(MATRIX_DOC, md);
      return;
    }
    if (results.size === DOORS.length * CELLS.length) {
      const onDisk = existsSync(MATRIX_DOC) ? readFileSync(MATRIX_DOC, "utf8") : "";
      expect(onDisk, "docs/DOOR-CONTRACT-MATRIX.md is stale: rerun with UPDATE_DOOR_MATRIX=1").toBe(md);
    }
  });
});

function renderMatrix(): string {
  // The same file on every OS: a cell that is not checked on Windows says so wherever it is rendered.
  const sym = (r: Result | undefined, cell: string): string =>
    !r ? "?" : r.status === "pass" || r.status === "n/a on Windows" ? (WINDOWS_NOT_APPLICABLE[cell] ? "pass (not Windows)" : "pass") : r.status === "fail" ? "FAIL" : "n/a";
  const lines: string[] = [
    "# Door behavioural contract matrix",
    "",
    "Generated by `packages/core/test/door-contract.test.ts` (#33); do not edit by hand.",
    "Regenerate: `UPDATE_DOOR_MATRIX=1 npx vitest run packages/core/test/door-contract.test.ts`.",
    "The suite fails if this file is stale.",
    "",
    "Evidence level: each door is driven as a subprocess through its real bin shim against a",
    "recording stub harness on PATH, with a throwaway HOME, config dirs and TMPDIR. This is",
    "structural + dry-run + stubbed-launch evidence. It is **not** an authenticated session and",
    "says nothing about how a real harness behaves; see [COMPAT-MATRIX.md](COMPAT-MATRIX.md).",
    "",
    "`pass` = the behaviour holds.",
    "`pass (not Windows)` = it holds on Linux and macOS, and this contract does not check it on Windows; the reason is below.",
    "`n/a` = the door does not have the capability; the reason is listed and its absence asserted.",
    "",
    `| Cell | ${DOORS.map((d) => d.id).join(" | ")} |`,
    `|---|${DOORS.map(() => "---").join("|")}|`,
  ];
  for (const cell of CELLS) {
    lines.push(`| \`${cell}\` | ${DOORS.map((d) => sym(results.get(`${d.id}/${cell}`), cell)).join(" | ")} |`);
  }
  lines.push("", "## Not applicable, and why", "");
  for (const d of DOORS) {
    for (const cell of CELLS) {
      const r = results.get(`${d.id}/${cell}`);
      if (r?.status === "n/a") lines.push(`- \`${d.id}\` / \`${cell}\`: ${r.reason}`);
    }
  }
  lines.push("", "## Not checked on Windows, and why", "");
  for (const [cell, reason] of Object.entries(WINDOWS_NOT_APPLICABLE)) lines.push(`- \`${cell}\`: ${reason}`);
  lines.push(
    "",
    "## Cells",
    "",
    "- `default-rung-composes`: `--print` with no flags exits 0 and composes `product-floor` (the zero rung).",
    "- `each-rung-composes`: `zero`, `med`, `native` and `low` (with a `--skill`) each compose; `med` is `native` today.",
    "- `upper-rungs-route-live`: `high`, `xhigh`, `max`, `ultra` exit 2 naming the in-session command; no gate language (N13).",
    "- `print-is-dry-run`: `--print` creates no session dir, never execs the harness, leaves HOME untouched.",
    "- `p3-no-shared-writes`: a real (stubbed-harness) launch at the default and `native` rungs leaves a seeded HOME and config tree byte-identical.",
    "- `manifest-in-session-dir`: the manifest is written under the session temp dir and readable at the path handed to the harness.",
    "- `session-dir-contained`: a session dir exists under TMPDIR while the harness runs and is removed after exit.",
    "- `zero-cut-env`: `SKILL_HEAVEN_ZERO_CUTS=all` reaches the summon server the door mounts: in its MCP config, or, for a plugin copy, the server started from the session dir refuses.",
    ...SESSION_CELLS.map((cell) => `- \`${cell}\`: ${SESSION_CELL_DOCS[cell]}`),
    "",
  );
  return lines.join("\n");
}
