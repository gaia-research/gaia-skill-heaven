// claude-zero-bench — the canonical Claude Code research launcher.
//
//   claude-zero-bench plan        --spec arm.json     compile only: no trial, no spawn, no tokens
//   claude-zero-bench probe       --spec arm.json     isolation + inventory check only (killed at system:init)
//   claude-zero-bench run         --spec arm.json     one headless trial
//   claude-zero-bench interactive --spec arm.json     a live session (Herdr pane), same validation
//   claude-zero-bench verify-receipt <receipt.json> [--ledger <path>] [--allow-missing-artifacts]
//   claude-zero-bench contrast <receipt.json>... [--allow-mixed-route] [--ledger <path>]
//   claude-zero-bench hash <dir>                      tree-v1 hash for skills[].sha256 / workspace.sha256
//   claude-zero-bench --version
//
// Exit codes: 0 completed, 2 usage, 3 refused, 4 failed (harness non-zero / launcher error), 5 timeout.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { compose, redactedArgv, type LaunchMode } from "./compose.js";
import { checkContrast } from "./contrast.js";
import { assertFsPlanContained } from "./contain.js";
import { sha256Hex, treeHash } from "./hash.js";
import { resolveHarnessBinary } from "./harness.js";
import { Refusal } from "./refusal.js";
import { verifyReceipt } from "./receipt.js";
import { launch, launcherIdentity } from "./run.js";
import { probeConfinement } from "./seatbelt.js";
import { parseArmSpec, resolveInputs } from "./spec.js";
import type { TrialPaths } from "./workspace.js";

const USAGE = `claude-zero-bench — canonical Claude Code research launcher (not the claude-zero customer door)

usage:
  claude-zero-bench plan        --spec <arm.json>
  claude-zero-bench probe       --spec <arm.json> [launch options]
  claude-zero-bench run         --spec <arm.json> [launch options]
  claude-zero-bench interactive --spec <arm.json> [launch options]
  claude-zero-bench verify-receipt <receipt.json> [--ledger <path>] [--allow-missing-artifacts]
                               re-hash every artifact and check the receipt's seal against the append-only
                               ledger (default $CLAUDE_ZERO_BENCH_LEDGER, else
                               ~/.local/share/claude-zero-bench/ledger/receipts.jsonl)
  claude-zero-bench contrast <receipt.json> <receipt.json>... [--allow-mixed-route] [--ledger <path>]
                               refuse (exit 3) unless the arms share route, harness, launcher commit,
                               model/effort/permission/tools, inputs and residual surface
  claude-zero-bench hash <dir>
  claude-zero-bench --version

launch options:
  --claude-bin <path>          harness binary (default: $CLAUDE_ZERO_BENCH_CLAUDE_BIN, ~/.local/bin/claude, PATH)
  --auth-token-file <path>     0600 file holding a \`claude setup-token\` token (default: the operator's existing
                               login, read from the macOS keychain for $CLAUDE_CONFIG_DIR)
  --operator-config-dir <dir>  which existing login to use (default: $CLAUDE_ZERO_BENCH_OPERATOR_CONFIG_DIR,
                               else $CLAUDE_CONFIG_DIR, else ~/.claude; the choice is recorded in the receipt).
                               A Herdr pane does not inherit CLAUDE_CONFIG_DIR: pass this flag there.
  --receipt-out <path>         also/instead write the receipt here
  --qualification-disable-static-checks
                               QUALIFICATION ONLY: skip static contamination scans to exercise the live
                               inventory refusal; such a launch is never valid evidence

stdout: one JSON line {status, exitCode, evidenceClass, receiptPath, streamPath, trialDir, cwd, refusal}
exit: 0 completed · 2 usage · 3 refused · 4 failed · 5 timeout
schemas: packages/claude-zero-bench/schema/arm-spec.v1.schema.json, launch-receipt.v2.schema.json`;

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const v = args[i + 1];
  if (v === undefined || v.startsWith("--")) throw new Error(`${name} needs a value`);
  return v;
}

function plan(specPath: string): Record<string, unknown> {
  const specBytes = readFileSync(specPath);
  const spec = parseArmSpec(JSON.parse(specBytes.toString("utf-8")));
  const inputs = resolveInputs(spec);
  const t = join(spec.trialRoot, "<opaque>");
  const paths: TrialPaths = { opaqueId: "<opaque>", root: spec.trialRoot, dir: t, ws: join(t, "ws"), shimbin: null, home: join(t, "home"), cfg: join(t, "cfg"), tmp: join(t, "tmp"), sess: join(t, "sess"), out: `${t}.out` };
  let harness: string | null = null;
  try {
    harness = resolveHarnessBinary(undefined);
  } catch {
    harness = null;
  }
  const c = compose({ spec, skills: inputs.skills, paths, mode: "run", promptText: inputs.promptText, harnessBinary: harness ?? "<claude>", proxyPort: 1, parentEnv: process.env, username: "<user>" });
  assertFsPlanContained(c.compiled.fsPlan, paths.sess);
  return {
    plan: "compile only — nothing created, spawned or authenticated",
    arm: { kind: spec.kind, label: spec.label, analysisRole: spec.analysisRole, specSha256: sha256Hex(specBytes) },
    route: c.routeKey,
    routeDescription: c.route,
    benchSettings: c.benchSettings,
    harnessBinary: harness,
    harnessArgv: redactedArgv(c, spec.prompt.sha256, "run"),
    envNames: Object.keys(c.env).sort(),
    expectedSkills: inputs.skills.map((s) => `heaven-set:${s.id}`),
    expectedPermissionMode: c.expectedPermissionMode,
    fsPlan: c.compiled.fsPlan.map((op) => (op.kind === "write" ? { kind: op.kind, path: op.path } : { kind: op.kind, from: op.from, to: op.to })),
    confinement: { requested: spec.confinement, backend: probeConfinement() },
    notes: c.notes,
  };
}

export async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === "--help" || cmd === "-h" || cmd === "help") {
    process.stdout.write(`${USAGE}\n`);
    return cmd ? 0 : 2;
  }
  if (cmd === "--version" || cmd === "version") {
    const id = launcherIdentity();
    process.stdout.write(`claude-zero-bench ${id.version} (${id.gitCommit ? id.gitCommit.slice(0, 12) : "unknown commit"}${id.gitDirty ? ", dirty" : ""})\n`);
    return 0;
  }
  try {
    if (cmd === "hash") {
      if (!rest[0]) throw new Error("hash needs a directory");
      process.stdout.write(`${treeHash(rest[0])}\n`);
      return 0;
    }
    if (cmd === "verify-receipt") {
      if (!rest[0] || rest[0].startsWith("--")) throw new Error("verify-receipt needs a receipt path first");
      const r = verifyReceipt(rest[0], { ...(flag(rest, "--ledger") ? { ledgerPath: flag(rest, "--ledger") } : {}), allowMissingArtifacts: rest.includes("--allow-missing-artifacts") });
      process.stdout.write(`${JSON.stringify(r, null, 2)}\n`);
      return r.ok ? 0 : 3;
    }
    if (cmd === "contrast") {
      const ledger = flag(rest, "--ledger");
      const files = rest.filter((a, i) => !a.startsWith("--") && rest[i - 1] !== "--ledger");
      const r = checkContrast(files, { allowMixedRoute: rest.includes("--allow-mixed-route"), ...(ledger ? { ledgerPath: ledger } : {}), allowMissingArtifacts: rest.includes("--allow-missing-artifacts") });
      process.stdout.write(`${JSON.stringify(r, null, 2)}\n`);
      return r.ok ? 0 : 3;
    }
    const specPath = flag(rest, "--spec");
    if (!specPath) throw new Error(`${cmd} needs --spec <arm.json>`);
    if (cmd === "plan") {
      process.stdout.write(`${JSON.stringify(plan(specPath), null, 2)}\n`);
      return 0;
    }
    if (cmd !== "run" && cmd !== "probe" && cmd !== "interactive") throw new Error(`unknown command ${cmd}`);
    const out = await launch({
      mode: cmd as LaunchMode,
      specPath,
      ...(flag(rest, "--claude-bin") ? { claudeBin: flag(rest, "--claude-bin") } : {}),
      ...(flag(rest, "--auth-token-file") ? { authTokenFile: flag(rest, "--auth-token-file") } : {}),
      ...(flag(rest, "--operator-config-dir") ? { operatorConfigDir: flag(rest, "--operator-config-dir") } : {}),
      ...(flag(rest, "--receipt-out") ? { receiptOut: flag(rest, "--receipt-out") } : {}),
      qualificationDisableStaticChecks: rest.includes("--qualification-disable-static-checks"),
      log: (l) => process.stderr.write(`claude-zero-bench: ${l}\n`),
    });
    process.stdout.write(
      `${JSON.stringify({ status: out.status, exitCode: out.exitCode, evidenceClass: out.evidenceClass, receiptPath: out.receiptPath, streamPath: out.streamPath, trialDir: out.trialDir, cwd: out.cwd, refusal: out.refusal })}\n`,
    );
    return { completed: 0, refused: 3, failed: 4, timeout: 5 }[out.status];
  } catch (e) {
    if (e instanceof Refusal) {
      process.stderr.write(`claude-zero-bench: refused: ${e.message}\n`);
      return 3;
    }
    process.stderr.write(`claude-zero-bench: ${(e as Error).message}\n\n${USAGE}\n`);
    return 2;
  }
}

main(process.argv.slice(2)).then((code) => process.exit(code));
