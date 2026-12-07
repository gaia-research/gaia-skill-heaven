// Launch orchestration for `run`, `probe` and `interactive`. Every path —
// success, refusal, failure, timeout — ends in a receipt.

import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createWriteStream, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { materialize, type DoorMcpConfig } from "skill-zero";
import { brokerToken, scanForResidue, type BrokeredToken } from "./auth.js";
import { compose, PROBE_PROMPT, redactedArgv, routeId, postureFor, type Composition, type LaunchMode } from "./compose.js";
import { contrastKey, keySha256, residualSurface } from "./contrast.js";
import { fileSha256, sha256Hex, treeHash } from "./hash.js";
import { ANTHROPIC_TEAM_ID, identifyHarness, resolveHarnessBinary, verifyHarnessIdentity, type HarnessIdentity } from "./harness.js";
import { isHookEvent, observeInit, residualInvocations, residualSkillNames, verifyInventory, type ExpectedInventory, type InventoryVerdict, type ObservedInventory } from "./inventory.js";
import { HARNESS_HOSTS, startProxy, summarizeEvents, type RunningProxy } from "./proxy.js";
import { artifact, assertNoSecrets, INVALIDATING_CHECKS, RECEIPT_SCHEMA, type ArtifactRef, type IsolationCheck } from "./receipt.js";
import { Refusal, refuse, type RefusalCode } from "./refusal.js";
import { DENIED_EXECUTABLES, DENIED_MACH, deniedExecPaths, deniedReadRoots, EXEC_ROOTS, probeConfinement, READ_ROOTS, readableUnderProfile, renderProfile, SANDBOX_EXEC } from "./seatbelt.js";
import { runSelftest } from "./selftest.js";
import { sweepTrialProcesses } from "./procsweep.js";
import { appendLedger, ledgerPathDefault } from "./ledger.js";
import { assertFsPlanContained } from "./contain.js";
import { parseArmSpec, resolveInputs, type AdmittedSkill, type ArmSpec } from "./spec.js";
import { checkTrialRoot, createTrial, listFiles, scanAncestors, scanSeed, scanTrialAfterRun, seedInteractiveConfig, type TrialPaths } from "./workspace.js";

const PKG_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export interface LaunchOptions {
  mode: LaunchMode;
  specPath: string;
  claudeBin?: string;
  authTokenFile?: string;
  operatorConfigDir?: string;
  receiptOut?: string;
  /** QUALIFICATION ONLY: skip the static seed/ancestor contamination scans so
   * the LIVE inventory check can be shown refusing a planted contaminant. The
   * receipt says so and the evidence class can never exceed invalid/smoke. */
  qualificationDisableStaticChecks?: boolean;
  /** test seam */
  keychainRead?: (service: string) => string | null;
  /** test seam: replaces the codesign identity gate. A launch accepted by an
   * injected verifier is always evidence class `invalid`. */
  harnessVerifier?: (h: HarnessIdentity) => { ok: boolean; reason: string };
  /** append-only receipt ledger (default: ledgerPathDefault()). */
  ledgerPath?: string;
  log?: (line: string) => void;
}

export interface LaunchOutcome {
  status: "completed" | "refused" | "failed" | "timeout";
  exitCode: number | null;
  receiptPath: string | null;
  streamPath: string | null;
  trialDir: string | null;
  cwd: string | null;
  refusal: { code: RefusalCode; message: string } | null;
  evidenceClass: string;
  receipt: Record<string, unknown>;
}

/** Repo paths whose content the launcher executes (install.mjs uses the same set). */
export const LAUNCHER_SOURCES = ["packages/claude-zero-bench", "packages/core", "packages/claude-zero", "package.json", "package-lock.json"];

export function launcherIdentity(): { name: "claude-zero-bench"; version: string; gitCommit: string | null; gitDirty: boolean | null; installRoot: string | null } {
  const version = JSON.parse(readFileSync(join(PKG_DIR, "package.json"), "utf-8")).version as string;
  const release = join(PKG_DIR, "..", "..", "RELEASE.json");
  if (existsSync(release)) {
    const r = JSON.parse(readFileSync(release, "utf-8"));
    return { name: "claude-zero-bench", version, gitCommit: r.gitCommit ?? null, gitDirty: r.gitDirty ?? null, installRoot: dirname(release) };
  }
  const head = spawnSync("git", ["rev-parse", "HEAD"], { cwd: PKG_DIR, encoding: "utf-8" });
  const dirty = spawnSync("git", ["status", "--porcelain", "--", ...LAUNCHER_SOURCES], { cwd: join(PKG_DIR, "..", ".."), encoding: "utf-8" });
  return {
    name: "claude-zero-bench",
    version,
    gitCommit: head.status === 0 ? head.stdout.trim() : null,
    gitDirty: dirty.status === 0 ? dirty.stdout.trim().length > 0 : null,
    installRoot: null,
  };
}

interface StreamWatch {
  init: ObservedInventory | null;
  verdict: InventoryVerdict | null;
  hook: string | null;
  result: Record<string, unknown> | null;
  killedFor: RefusalCode | null;
}

/** Spawn one headless leg; watch system:init as it arrives and kill the
 * process group the moment the inventory is wrong (or, for probe, right). */
async function headlessLeg(args: {
  command: string;
  argv: string[];
  env: Record<string, string>;
  cwd: string;
  token: BrokeredToken;
  streamPath: string;
  stderrPath: string;
  timeoutSeconds: number;
  expected: ExpectedInventory;
  stopAtInit: boolean;
}): Promise<{ exitCode: number | null; signal: string | null; timedOut: boolean; watch: StreamWatch; wallSeconds: number; startedAt: string; endedAt: string }> {
  const watch: StreamWatch = { init: null, verdict: null, hook: null, result: null, killedFor: null };
  const startedAt = new Date().toISOString();
  const t0 = Date.now();
  const child = spawn(args.command, args.argv, { cwd: args.cwd, env: args.env, stdio: ["ignore", "pipe", "pipe", "pipe"], detached: true });
  const fd3 = child.stdio[3] as NodeJS.WritableStream;
  fd3.on("error", () => {});
  fd3.end(args.token.value);
  const out = createWriteStream(args.streamPath);
  const err = createWriteStream(args.stderrPath);
  child.stderr!.pipe(err);
  const killGroup = () => {
    try {
      process.kill(-child.pid!, "SIGKILL");
    } catch {
      /* already gone */
    }
  };
  let buf = "";
  child.stdout!.on("data", (chunk: Buffer) => {
    out.write(chunk);
    buf += chunk.toString("utf-8");
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      let e: Record<string, unknown>;
      try {
        e = JSON.parse(line);
      } catch {
        continue;
      }
      if (isHookEvent(e) && !watch.killedFor) {
        watch.hook = String(e.subtype);
        watch.killedFor = "HOOK_OBSERVED";
        killGroup();
      } else if (e.type === "system" && e.subtype === "init" && !watch.init) {
        watch.init = observeInit(e);
        watch.verdict = verifyInventory(args.expected, watch.init);
        if (watch.verdict.verdict === "mismatch") {
          watch.killedFor = "INVENTORY_MISMATCH";
          killGroup();
        } else if (args.stopAtInit) killGroup();
      } else if (e.type === "result") watch.result = e;
    }
  });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    killGroup();
  }, args.timeoutSeconds * 1000);
  const { code, signal } = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((r) => child.on("close", (c, s) => r({ code: c, signal: s })));
  clearTimeout(timer);
  killGroup(); // reap anything the agent left in the group
  await new Promise<void>((r) => out.end(() => r()));
  await new Promise<void>((r) => err.end(() => r()));
  return { exitCode: code, signal, timedOut, watch, wallSeconds: (Date.now() - t0) / 1000, startedAt, endedAt: new Date().toISOString() };
}

export async function interactiveLeg(args: {
  command: string;
  argv: string[];
  env: Record<string, string>;
  cwd: string;
  token: BrokeredToken;
  timeoutSeconds: number;
  killGraceMs?: number;
}): Promise<{ exitCode: number | null; signal: NodeJS.Signals | null; timedOut: boolean; wallSeconds: number; startedAt: string; endedAt: string }> {
  const startedAt = new Date().toISOString();
  const t0 = Date.now();
  const ignore = () => {};
  process.on("SIGINT", ignore);
  process.on("SIGQUIT", ignore);
  try {
    const child = spawn(args.command, args.argv, { cwd: args.cwd, env: args.env, stdio: ["inherit", "inherit", "inherit", "pipe"] });
    const fd3 = child.stdio[3] as NodeJS.WritableStream;
    fd3.on("error", () => {});
    fd3.end(args.token.value);
    let timedOut = false;
    let timer: NodeJS.Timeout | null = null;
    let killTimer: NodeJS.Timeout | null = null;
    let settleTimer: NodeJS.Timeout | null = null;
    const graceMs = args.killGraceMs ?? 1000;
    const { code, signal } = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
      let settled = false;
      const done = (c: number | null, s: NodeJS.Signals | null) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        if (killTimer) clearTimeout(killTimer);
        if (settleTimer) clearTimeout(settleTimer);
        (fd3 as { destroy?: () => void }).destroy?.();
        resolve({ code: c, signal: s });
      };
      child.on("close", (c, s) => done(c, s));
      child.on("exit", (c, s) => {
        // Bound waiting for pipe closure if a descendant inherited fd 3 or stdio.
        settleTimer = setTimeout(() => done(c, s), Math.min(250, graceMs));
        settleTimer.unref?.();
      });
      child.on("error", () => done(null, null));
      timer = setTimeout(() => {
        timedOut = true;
        try {
          child.kill("SIGTERM");
        } catch {
          /* already gone */
        }
        killTimer = setTimeout(() => {
          try {
            child.kill("SIGKILL");
          } catch {
            /* already gone */
          }
          settleTimer = setTimeout(() => done(null, "SIGKILL"), Math.min(250, graceMs));
          settleTimer.unref?.();
        }, graceMs);
        killTimer.unref?.();
      }, Math.max(1, args.timeoutSeconds * 1000));
    });
    return { exitCode: code, signal, timedOut, wallSeconds: (Date.now() - t0) / 1000, startedAt, endedAt: new Date().toISOString() };
  } finally {
    process.off("SIGINT", ignore);
    process.off("SIGQUIT", ignore);
  }
}

/** The interactive session's own terminal device (`tty` on the inherited stdin), or none. */
function sessionTty(): string[] {
  const r = spawnSync("/usr/bin/tty", [], { stdio: ["inherit", "pipe", "pipe"], encoding: "utf-8" });
  const t = (r.stdout ?? "").trim();
  return r.status === 0 && /^\/dev\/tty[a-z0-9]+$/.test(t) ? [t] : [];
}

function authFailureIn(streamPath: string, stderrPath: string): boolean {
  const read = (p: string) => (existsSync(p) ? readFileSync(p, "utf-8").slice(0, 200_000) : "");
  return /not logged in|invalid api key|oauth token has expired|authentication_error|"status":\s*401|please run \/login/i.test(read(streamPath) + read(stderrPath));
}

export async function launch(opts: LaunchOptions): Promise<LaunchOutcome> {
  const log = opts.log ?? (() => {});
  const createdAt = new Date().toISOString();
  const receipt: Record<string, any> = {
    schema: RECEIPT_SCHEMA,
    receiptId: `czb-${createdAt.replace(/[-:.TZ]/g, "").slice(0, 14)}-${randomBytes(4).toString("hex")}`,
    createdAt,
    command: opts.mode,
    launcher: launcherIdentity(),
    harness: { name: "claude", binaryPath: null, binarySha256: null, version: null, initVersion: null, codesign: null },
    arm: { kind: null, label: null, specSha256: null, isPlacebo: false, placeboVariant: null, isProductFloorComparison: false, comparisonLabel: null, route: null, routeDescription: null, corePosture: null },
    run: null,
    composition: null,
    inputs: null,
    trial: null,
    isolation: { checks: [] as IsolationCheck[], osConfinement: { backend: "seatbelt", status: "not-applied" }, network: null, contamination: [] },
    inventory: { verdict: "not-observed", expected: null, observed: null, mismatches: [], allowlistedResiduals: [], source: null },
    auth: { source: null, channel: null, available: false, credentialResidue: "not-scanned", exposure: [] },
    execution: { status: "refused", refusal: null, exitCode: null, signal: null, startedAt: null, endedAt: null, wallSeconds: null, result: null },
    artifacts: {} as Record<string, ArtifactRef | null>,
    evidenceClass: "invalid",
    notes: [] as string[],
  };
  if (opts.qualificationDisableStaticChecks) {
    receipt.notes.push("QUALIFICATION RUN: static seed/ancestor contamination scans were DISABLED on purpose to exercise the live inventory check. Not a measured trial.");
  }

  let spec: ArmSpec | null = null;
  let paths: TrialPaths | null = null;
  let proxy: RunningProxy | null = null;
  let token: BrokeredToken | null = null;
  let trialRootReal: string | null = null;
  const checks: IsolationCheck[] = receipt.isolation.checks;

  const finish = async (status: LaunchOutcome["status"], refusal: Refusal | null): Promise<LaunchOutcome> => {
    // Kill everything the trial spawned (not just the harness's process
    // group) before anything is scanned or written.
    if (paths && existsSync(paths.dir)) {
      receipt.isolation.processSweep = await sweepTrialProcesses(paths.dir, paths.opaqueId, { confined: receipt.isolation.osConfinement?.status === "active" || !!receipt.artifacts.seatbeltProfile });
      const sw = receipt.isolation.processSweep;
      if (sw.found.length || sw.ambiguous?.length) {
        log(`process sweep: killed ${sw.killed.length} trial process(es)${sw.survivors.length ? `, ${sw.survivors.length} SURVIVED` : ""}${sw.ambiguous?.length ? `, ${sw.ambiguous.length} ambiguous (not killed)` : ""}`);
      }
    }
    if (proxy) {
      const summary = summarizeEvents(proxy.events);
      receipt.isolation.network = {
        mode: "loopback CONNECT proxy, host allowlist, port 443 only",
        allowedHosts: receipt.isolation.network?.allowedHosts ?? null,
        port: proxy.port,
        observed: summary,
      };
      if (paths) writeFileSync(join(paths.out, "proxy-events.json"), `${JSON.stringify(proxy.events, null, 2)}\n`);
      await proxy.close();
    }
    if (token && paths) {
      const hits = scanForResidue(token.value, [...listFiles(paths.dir), ...listFiles(paths.out)]);
      receipt.auth.credentialResidue = hits.length ? "found" : "none";
      if (hits.length) {
        receipt.notes.push(`CREDENTIAL RESIDUE found in ${hits.length} file(s): ${hits.join(", ")}. The trial is invalid; delete the trial directory.`);
        if (!refusal) refusal = new Refusal("CREDENTIAL_RESIDUE", "the brokered credential was found on disk after the run");
        status = "refused";
      }
    }
    receipt.execution.status = status;
    if (refusal) receipt.execution.refusal = { code: refusal.code, message: refusal.message.replace(/^[A-Z_]+: /, "") };
    if (paths) {
      receipt.artifacts.stream ??= existsSync(join(paths.out, "stream.jsonl")) ? artifact(join(paths.out, "stream.jsonl")) : null;
      receipt.artifacts.stderr ??= existsSync(join(paths.out, "stderr.txt")) ? artifact(join(paths.out, "stderr.txt")) : null;
      if (existsSync(join(paths.out, "proxy-events.json"))) receipt.artifacts.proxyEvents = artifact(join(paths.out, "proxy-events.json"));
      receipt.artifacts.harnessStateAfter = null;
      receipt.harnessStateAfter = listHarnessState(paths.cfg);
      // Settings the ACCOUNT delivered to the fresh harness (remote managed
      // settings, policy limits). Hashed so arms with different account-side
      // configuration cannot be contrasted; non-empty remote settings mean
      // the harness config was not launcher-controlled.
      receipt.harness.accountDelivered = accountDelivered(paths.cfg);
      // Post-run rescan of the whole trial (case-folded): a harness-meaningful
      // file that appeared during the run in ws/, home/ or tmp/, or a loaded
      // user-scope name in cfg/, is contamination.
      if (existsSync(paths.dir) && receipt.execution.startedAt) {
        const scan = scanTrialAfterRun(paths);
        const post = [...scan.ws, ...scan.home, ...scan.tmp, ...scan.cfg];
        receipt.isolation.contamination.push(...post.map((f) => ({ where: "post-run", path: f })));
        receipt.isolation.postRunScan = {
          scanned: true,
          scope: "ws/, home/, tmp/ (harness-meaningful names, any depth, case-folded); cfg/ (loaded user-scope names, top level); cfg's harness-written state (.claude.json, sessions, plugins cache, policy and remote settings) is not content-scanned",
          harnessMeaningful: post,
        };
      }
    }
    if (receipt.isolation.checks.length) addPostRunChecks(receipt);
    receipt.inventory.residualSurface = residualSurface(receipt);
    const key = contrastKey(receipt);
    receipt.contrast = {
      key,
      keySha256: keySha256(key),
      rule: "arms may be contrasted only when keySha256 is equal (`claude-zero-bench contrast`); the arm (kind, skills, door) is the manipulated variable and is not in the key",
    };
    receipt.evidenceClass = classify(receipt);
    receipt.b5 = B5_BLOCK;
    assertNoSecrets(`${JSON.stringify(receipt, null, 2)}\n`, token ? [token.value] : []);
    let receiptPath: string | null = opts.receiptOut ?? null;
    if (!receiptPath && paths) receiptPath = join(paths.out, "receipt.json");
    if (!receiptPath && trialRootReal) receiptPath = join(trialRootReal, `refused-${receipt.receiptId}.receipt.json`);
    if (receiptPath) {
      const ledgerPath = opts.ledgerPath ?? ledgerPathDefault();
      try {
        receipt.seal = appendLedger({ ledgerPath, receipt, receiptPath: resolve(receiptPath), isDefaultPath: !opts.ledgerPath && !process.env.CLAUDE_ZERO_BENCH_LEDGER });
      } catch (e) {
        receipt.seal = { status: "unsealed", ledgerPath, error: (e as Error).message };
        receipt.notes.push(`RECEIPT NOT SEALED: the ledger append failed (${(e as Error).message}); verify-receipt will report it.`);
      }
      const text = `${JSON.stringify(receipt, null, 2)}\n`;
      assertNoSecrets(text, token ? [token.value] : []);
      writeFileSync(receiptPath, text);
    }
    return {
      status,
      exitCode: receipt.execution.exitCode,
      receiptPath,
      streamPath: receipt.artifacts.stream?.path ?? null,
      trialDir: paths?.dir ?? null,
      cwd: paths?.ws ?? null,
      refusal: receipt.execution.refusal,
      evidenceClass: receipt.evidenceClass,
      receipt,
    };
  };

  try {
    // 1. spec
    let specBytes: Buffer;
    try {
      specBytes = readFileSync(opts.specPath);
    } catch {
      refuse("SPEC_INVALID", `cannot read arm spec ${opts.specPath}`);
    }
    let raw: unknown;
    try {
      raw = JSON.parse(specBytes.toString("utf-8"));
    } catch (e) {
      refuse("SPEC_INVALID", `arm spec is not JSON: ${(e as Error).message}`);
    }
    receipt.arm.specSha256 = sha256Hex(specBytes);
    const r0 = raw as Record<string, unknown>;
    receipt.arm.kind = typeof r0?.kind === "string" ? r0.kind : null;
    receipt.arm.label = typeof r0?.label === "string" ? r0.label : null;
    // Labelled from the RAW request so a refused product floor still says what it was.
    receipt.arm.isProductFloorComparison = r0?.kind === "product-floor";
    receipt.arm.comparisonLabel = r0?.kind === "product-floor" ? "PRODUCT-FLOOR COMPARISON — not a placebo (P8, B2)" : null;
    receipt.arm.placeboVariant = placeboVariantFor(r0?.kind);
    if (typeof r0?.trialRoot === "string") {
      try {
        trialRootReal = checkTrialRoot(r0.trialRoot);
      } catch {
        /* reported again below once the spec parses */
      }
    }
    spec = parseArmSpec(raw);
    const posture = postureFor(spec.kind);
    receipt.arm = {
      kind: spec.kind,
      label: spec.label,
      specSha256: receipt.arm.specSha256,
      isPlacebo: spec.analysisRole === "placebo",
      placeboVariant: placeboVariantFor(spec.kind),
      isProductFloorComparison: spec.kind === "product-floor",
      comparisonLabel:
        spec.kind === "product-floor"
          ? "PRODUCT-FLOOR COMPARISON — not a placebo (P8, B2)"
          : spec.kind === "placebo"
            ? "PLACEBO-OF-RECORD — doorless benchmark floor (B2/P8); for product-level comparisons"
            : spec.kind === "route-matched-placebo"
              ? "ROUTE-MATCHED PLACEBO — curated route, empty heaven-set; for skill-effect contrasts"
              : null,
      analysisRole: spec.analysisRole,
      route: spec.route,
      routeDescription: routeId(posture),
      corePosture: posture,
      ...(spec.suite ? { suiteId: spec.suite.id } : {}),
    };
    receipt.run = {
      model: spec.model,
      effort: spec.effort,
      permissionPosture: spec.permission.posture,
      tools: spec.tools,
      maxTurns: opts.mode === "probe" ? 1 : spec.maxTurns,
      timeoutSeconds: spec.timeoutSeconds,
      confinementRequested: spec.confinement,
    };

    // 2. inputs (hash-checked)
    const inputs = resolveInputs(spec);
    receipt.inputs = {
      prompt: {
        file: spec.prompt.file,
        sha256: spec.prompt.sha256,
        bytes: inputs.promptBytes,
        usedForThisLaunch: opts.mode === "probe" ? `no (probe prompt: ${PROBE_PROMPT})` : "yes",
        ...(inputs.promptComposition
          ? {
              templateFile: spec.prompt.template!.file,
              templateSha256: inputs.promptComposition.templateSha256,
              triggerFile: spec.prompt.trigger?.file ?? null,
              triggerSha256: inputs.promptComposition.triggerSha256,
              triggerBytes: inputs.promptComposition.triggerBytes,
              placeholder: inputs.promptComposition.placeholder,
              compositionVerified: "prompt == template with the placeholder replaced by the trigger (empty when null), byte for byte",
            }
          : {}),
      },
      workspaceSeed: { path: spec.workspace.seed, treeSha256: spec.workspace.sha256 },
      fixture: spec.fixture ?? null,
      protocol: spec.protocol ?? null,
      skills: inputs.skills.map((s) => ({ order: s.order, id: s.id, role: s.role, dir: s.dir, treeSha256: s.treeSha256, skillMdSha256: s.contentSha256, listingName: `heaven-set:${s.id}`, standingTokensChars4: s.standingTokens, invocationTokensChars4: s.invocationTokens })),
      ...(spec.kind === "ordered-composition" ? { declaredOrder: inputs.skills.map((s) => s.id), orderNote: "the launcher admits the set and records this order; applying the order is the protocol's job (prompt), the harness lists skills in its own order" } : {}),
    };

    // 3. trial root, seed scan
    trialRootReal = checkTrialRoot(spec.trialRoot);
    const seedScan = scanSeed(spec.workspace.seed);
    if (seedScan.contaminants.length) {
      receipt.isolation.contamination.push(...seedScan.contaminants.map((c) => ({ where: "seed", path: c })));
      if (!opts.qualificationDisableStaticChecks) {
        refuse("SEED_CONTAMINATED", `workspace seed contains instruction/config/hook files that would load into the session: ${seedScan.contaminants.join(", ")}`);
      }
    }

    // 4. confinement backend
    const conf = probeConfinement();
    const confined = spec.confinement === "required";
    if (confined && !conf.available) refuse("CONFINEMENT_UNAVAILABLE", `OS confinement is required but unavailable: ${conf.detail}`);
    receipt.isolation.osConfinement = { backend: "seatbelt", requested: spec.confinement, available: conf.available, probe: conf.detail, status: confined ? "pending" : "disclosed-none" };

    // 5. harness identity (scratch dir under the trial root, removed after).
    // 5b. The identity gate runs BEFORE the binary is executed at all and
    // before auth: the operator's token is never handed to (and the launcher
    // never runs) a binary without a valid signature from Anthropic's team.
    const scratch = mkdtempSync(join(trialRootReal, ".czb-scratch-"));
    let harness: HarnessIdentity;
    const versionPolicy = "not pinned (founder ruling 2026-12-03): version and binary hash recorded; inventory and isolation re-verified every launch";
    try {
      harness = identifyHarness(resolveHarnessBinary(opts.claudeBin), scratch, (h) => {
        const idv = opts.harnessVerifier ? { ...opts.harnessVerifier({ ...h, version: "unread" }), via: "injected-verifier (test seam)" } : { ...verifyHarnessIdentity(h), via: "codesign" };
        receipt.harness = { name: "claude", requestedPath: h.requestedPath, binaryPath: h.binaryPath, binarySha256: h.binarySha256, version: null, initVersion: null, codesign: h.codesign, versionPolicy };
        receipt.harness.identity = { verified: idv.ok && !opts.harnessVerifier, acceptedBy: idv.ok ? idv.via : null, via: idv.via, expectedTeamId: ANTHROPIC_TEAM_ID, observedTeamId: h.codesign.teamId, reason: idv.reason };
        if (!idv.ok) refuse("HARNESS_UNVERIFIED", `${h.binaryPath}: ${idv.reason}. The launcher only runs, and brokers the operator's login to, a binary with a valid code signature from team ${ANTHROPIC_TEAM_ID}.`);
      });
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
    receipt.harness.version = harness.version;
    log(`harness: claude ${harness.version} (${harness.binarySha256.slice(0, 12)}), codesign ${harness.codesign.verified ? `ok (team ${harness.codesign.teamId})` : "NOT verified"}, identity ${receipt.harness.identity.verified ? "verified" : `accepted by ${receipt.harness.identity.acceptedBy}`}`);

    // 6. auth (never serialized)
    token = brokerToken({
      ...(opts.authTokenFile ? { tokenFile: opts.authTokenFile } : {}),
      ...(opts.operatorConfigDir ? { operatorConfigDir: opts.operatorConfigDir } : {}),
      mustLastSeconds: opts.mode === "probe" ? 120 : spec.timeoutSeconds,
      ...(opts.keychainRead ? { keychainRead: opts.keychainRead } : {}),
    });
    receipt.auth = {
      source: token.source,
      origin: token.origin,
      channel: "fd 3 via CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR (pipe, written once, closed)",
      available: true,
      expiresInMinutesAtLaunch: token.expiresInMinutes,
      ...(token.configDir ? { operatorConfigDir: token.configDir, operatorConfigDirSource: token.configDirSource } : {}),
      credentialResidue: "not-scanned",
      exposure: [] as string[],
    };

    // 7. trial dir + ancestor scan
    paths = createTrial(trialRootReal, spec.workspace.seed, spec.workspace.sha256);
    const homeReal = realpathSync(homedir());
    const trialDirNow = paths.dir;
    const ancestors = scanAncestors(paths.dir, confined ? (p: string) => !readableUnderProfile(p, trialDirNow) : []);
    receipt.isolation.contamination.push(...ancestors.map((a) => ({ where: "ancestor", path: a.path, maskedByConfinement: a.masked })));
    const unmasked = ancestors.filter((a) => !a.masked);
    if (unmasked.length && !opts.qualificationDisableStaticChecks) {
      refuse("ANCESTOR_CONTAMINATED", `an ancestor of the trial directory carries files Claude Code loads as project scope and confinement does not hide them: ${unmasked.map((a) => a.path).join(", ")}. Use a trial root outside that tree, or confinement: required.`);
    }
    receipt.trial = { opaqueId: paths.opaqueId, dir: paths.dir, cwd: paths.ws, outDir: paths.out };

    // 8. proxy
    const allowHosts = [...HARNESS_HOSTS, ...spec.network.extraHosts];
    try {
      proxy = await startProxy(allowHosts);
    } catch (e) {
      refuse("PROXY_FAILED", `could not start the loopback proxy: ${(e as Error).message}`);
    }
    receipt.isolation.network = { allowedHosts: allowHosts };

    // 9. door (product-floor only), compose, materialize
    let doorMcpConfig: DoorMcpConfig | undefined;
    const extraReadPaths: string[] = [];
    const extraExecPaths: string[] = [];
    if (spec.door) {
      const actual = treeHash(spec.door.pluginDir);
      if (actual !== spec.door.sha256) refuse("SKILL_HASH_MISMATCH", `door.pluginDir hashes to ${actual}, spec requires ${spec.door.sha256}`);
      // Reused from the customer door by import (its resolver, unchanged); a
      // variable specifier keeps tsc from demanding allowImportingTsExtensions.
      const doorModule = "claude-zero/src/mcp.ts";
      const mod = (await import(doorModule)) as { resolveDoorMcpConfig: (o: { pluginDir: string; skillSource?: string }) => DoorMcpConfig };
      doorMcpConfig = mod.resolveDoorMcpConfig({ pluginDir: spec.door.pluginDir, ...(spec.door.skillSource ? { skillSource: spec.door.skillSource } : {}) });
      extraReadPaths.push(realpathSync(spec.door.pluginDir), dirname(dirname(realpathSync(process.execPath))));
      extraExecPaths.push(dirname(dirname(realpathSync(process.execPath))));
      receipt.notes.push("product-floor door: the door's summon MCP server runs `node`; the door plugin dir and the node installation are readable inside the confinement.");
    }
    const comp = (mode: LaunchMode): Composition =>
      compose({
        spec: spec!,
        skills: inputs.skills,
        paths: paths!,
        mode,
        promptText: inputs.promptText,
        harnessBinary: harness.binaryPath,
        proxyPort: proxy!.port,
        parentEnv: process.env,
        username: userInfo().username,
        ...(doorMcpConfig ? { doorMcpConfig } : {}),
      });
    const composition = comp(opts.mode);
    // every write target must be inside this trial's session dir (PATH_UNSAFE otherwise), before any write
    assertFsPlanContained(composition.compiled.fsPlan, paths.sess);
    materialize(composition.compiled.fsPlan, paths.sess);
    for (const s of inputs.skills) {
      const copied = join(paths.sess, "heaven-set", "skills", s.id);
      if (!existsSync(copied) || treeHash(copied) !== s.treeSha256) refuse("SKILL_HASH_MISMATCH", `the materialized copy of ${s.id} does not hash to its admitted tree hash`);
    }
    if (opts.mode === "interactive") seedInteractiveConfig(paths);

    // 10. confinement profile
    let command = composition.command;
    let argv = composition.argv;
    // Terminals: headless legs run in a new session with no tty on stdio (no
    // controlling terminal) and every tty device denied; an interactive
    // session gets back exactly its own tty, nothing else.
    const ownTty = opts.mode === "interactive" ? sessionTty() : [];
    const baseProfile = { trialDir: paths.dir, trialRoot: trialRootReal, home: homeReal, harnessBinary: harness.binaryPath, proxyPort: proxy.port, extraReadPaths, extraExecPaths };
    const headlessProfilePath = join(paths.out, "seatbelt.sb");
    if (confined) {
      writeFileSync(headlessProfilePath, renderProfile(baseProfile));
      let profilePath = headlessProfilePath;
      if (opts.mode === "interactive") {
        profilePath = join(paths.out, "seatbelt-interactive.sb");
        writeFileSync(profilePath, renderProfile({ ...baseProfile, ttyAllow: ownTty }));
        receipt.artifacts.seatbeltProfileHeadlessPreflight = artifact(headlessProfilePath);
      }
      receipt.artifacts.seatbeltProfile = artifact(profilePath);
      // 10b. measured self-test of THIS profile in THIS trial, before the harness starts
      const st = runSelftest({ profilePath, trialDir: paths.dir, trialRoot: trialRootReal, operatorHome: homeReal, proxyPort: proxy.port, nonce: randomBytes(4).toString("hex"), ownTty });
      receipt.isolation.confinement = { verdict: st.verdict === "failed" ? "failed" : st.verdict, backend: "seatbelt deny-default", selftest: st.probes, selftestWallSeconds: st.wallSeconds };
      if (st.verdict === "failed") {
        refuse("CONFINEMENT_SELFTEST_FAILED", `the confinement self-test found open channels: ${st.probes.filter((p) => !p.ok).map((p) => `${p.id} (${p.observed}, expected ${p.expect})`).join(", ") || "probe output incomplete"}`);
      }
      command = SANDBOX_EXEC;
      argv = ["-f", profilePath, composition.command, ...composition.argv];
      receipt.isolation.osConfinement = {
        ...receipt.isolation.osConfinement,
        status: "active",
        profileSha256: fileSha256(profilePath),
        default: "deny",
        writableRoots: [paths.dir],
        readableRoots: [paths.dir, harness.binaryPath, ...READ_ROOTS, ...extraReadPaths],
        namedDeniedReadRoots: [...deniedReadRoots(homeReal), trialRootReal],
        execRoots: [...EXEC_ROOTS, harness.binaryPath, paths.dir, ...extraExecPaths],
        deniedExecutables: deniedExecPaths(),
        deniedMach: DENIED_MACH,
        deniedOperations: ["user-preference-read", "user-preference-write", "appleevent-send", "lsopen", "ipc-posix-shm write/create/unlink", "ipc-posix-sem*"],
        workspaceHarnessFilesDenied: "write and read-data of .claude*, CLAUDE.md, CLAUDE.local.md, AGENTS.md, .mcp.json (any case) under ws/",
        network: `outbound only to 127.0.0.1:${proxy.port} (the launcher proxy) and unix sockets inside the trial`,
        processIsolation: "process-info and signals limited to this sandbox",
        keychain: "com.apple.SecurityServer and securityd mach lookups denied; /usr/bin/security exec denied",
        terminals: opts.mode === "interactive"
          ? `every /dev/tty*, /dev/pty* and /dev/ptmx denied except this session's own tty (${ownTty.join(", ") || "none found"}) and /dev/tty; the preflight probe uses the headless profile`
          : "no controlling terminal (new session, stdio is /dev/null and pipes); every /dev/tty*, /dev/pty* and /dev/ptmx denied",
        harnessOwnSandbox: "not used: macOS refuses to nest Claude Code's Bash sandbox inside this profile (probed: sandbox_apply EPERM); the outer profile covers the whole process tree instead",
      };
    }

    const expected: ExpectedInventory = {
      route: composition.posture as ExpectedInventory["route"],
      model: spec.model,
      permissionMode: composition.expectedPermissionMode,
      cwd: paths.ws,
      tools: spec.tools,
      skills: inputs.skills.map((s) => `heaven-set:${s.id}`),
      plugins: [
        ...(composition.posture === "curated" ? [{ name: "heaven-set", path: join(paths.sess, "heaven-set") }] : []),
        ...(spec.door ? [{ name: doorPluginName(spec.door.pluginDir), path: spec.door.pluginDir }] : []),
      ],
      mcpServers: doorMcpConfig ? Object.keys(doorMcpConfig.mcpServers) : [],
      harnessVersion: harness.version,
    };
    receipt.inventory.expected = expected;
    receipt.composition = {
      route: composition.routeKey,
      routeDescription: composition.route,
      corePosture: composition.posture,
      benchSettings: composition.benchSettings,
      harnessArgv: redactedArgv(composition, spec.prompt.sha256, opts.mode),
      wrapper: confined ? [SANDBOX_EXEC, "-f", "<seatbeltProfile>"] : [],
      envNamesSet: Object.keys(composition.env).sort(),
      envNamesInheritedFromOperator: opts.mode === "interactive" ? ["TERM", "COLORTERM"].filter((k) => k in composition.env) : [],
      envNamesDropped: Object.keys(process.env).filter((k) => !(k in composition.env)).sort(),
      specEnvNames: Object.keys(spec.env).sort(),
      specEnvValueSha256: Object.fromEntries(Object.entries(spec.env).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, sha256Hex(Buffer.from(v))])),
      fsPlan: composition.compiled.fsPlan.map((op) => (op.kind === "write" ? { kind: op.kind, path: op.path } : { kind: op.kind, from: op.from, to: op.to })),
      coreNotes: composition.notes,
    };

    // 11. launch
    const streamPath = join(paths.out, "stream.jsonl");
    const stderrPath = join(paths.out, "stderr.txt");
    if (opts.mode === "interactive") {
      // Preflight: the same composition headless, killed at system:init, so the
      // interactive session's inventory is verified before a human sees it.
      const pre = comp("probe");
      const preArgv = confined ? ["-f", headlessProfilePath, pre.command, ...pre.argv] : pre.argv;
      const leg = await headlessLeg({ command, argv: preArgv, env: pre.env, cwd: paths.ws, token, streamPath: join(paths.out, "preflight-stream.jsonl"), stderrPath: join(paths.out, "preflight-stderr.txt"), timeoutSeconds: 120, expected, stopAtInit: true });
      receipt.artifacts.preflightStream = artifact(join(paths.out, "preflight-stream.jsonl"));
      recordInventory(receipt, leg.watch, "preflight probe (same trial, same composition, print mode, killed at system:init)");
      if (!leg.watch.init) refuse(authFailureIn(join(paths.out, "preflight-stream.jsonl"), join(paths.out, "preflight-stderr.txt")) ? "AUTH_FAILED" : "INIT_NOT_OBSERVED", "the preflight probe produced no system:init");
      if (leg.watch.killedFor) refuse(leg.watch.killedFor, leg.watch.verdict?.mismatches.join("; ") || `hook event ${leg.watch.hook}`);
      log("preflight inventory verified; starting the interactive session");
      const res = await interactiveLeg({ command, argv, env: composition.env, cwd: paths.ws, token, timeoutSeconds: spec.timeoutSeconds });
      Object.assign(receipt.execution, { exitCode: res.exitCode, signal: res.signal, startedAt: res.startedAt, endedAt: res.endedAt, wallSeconds: res.wallSeconds });
      const transcripts = listFiles(join(paths.cfg, "projects")).filter((f) => f.endsWith(".jsonl"));
      transcripts.forEach((t, n) => (receipt.artifacts[`transcript${n}`] = artifact(t)));
      if (res.timedOut) receipt.notes.push(`interactive session timed out after ${spec.timeoutSeconds}s and was terminated`);
      receipt.notes.push("interactive: the session's own inventory cannot be read from a terminal session; it is the preflight probe's inventory, same trial and composition. A human in the pane is part of the condition.");
      buildChecks(receipt, spec, paths, confined, opts.mode);
      return await finish(res.timedOut ? "timeout" : res.exitCode === 0 ? "completed" : "failed", null);
    }

    const leg = await headlessLeg({ command, argv, env: composition.env, cwd: paths.ws, token, streamPath, stderrPath, timeoutSeconds: opts.mode === "probe" ? 120 : spec.timeoutSeconds, expected, stopAtInit: opts.mode === "probe" });
    Object.assign(receipt.execution, { exitCode: leg.exitCode, signal: leg.signal, startedAt: leg.startedAt, endedAt: leg.endedAt, wallSeconds: leg.wallSeconds });
    recordInventory(receipt, leg.watch, "system:init of this launch (stream-json)");
    if (leg.watch.result) {
      const r = leg.watch.result as Record<string, any>;
      receipt.execution.result = {
        subtype: r.subtype ?? null,
        isError: r.is_error ?? null,
        numTurns: r.num_turns ?? null,
        durationMs: r.duration_ms ?? null,
        permissionDenials: Array.isArray(r.permission_denials) ? r.permission_denials.length : null,
        resultTextSha256: typeof r.result === "string" ? sha256Hex(r.result) : null,
        usage: r.usage ? { input_tokens: r.usage.input_tokens ?? null, output_tokens: r.usage.output_tokens ?? null, cache_creation_input_tokens: r.usage.cache_creation_input_tokens ?? null, cache_read_input_tokens: r.usage.cache_read_input_tokens ?? null } : null,
        usageNote: "harness-reported usage, for the record only; cost measures come from gaia-research/skill-cost",
      };
    }
    receipt.artifacts.stream = artifact(streamPath);
    receipt.artifacts.stderr = artifact(stderrPath);
    if (opts.mode === "run" && existsSync(streamPath)) {
      const residualNames = residualSkillNames(composition.posture as ExpectedInventory["route"]);
      receipt.inventory.residualInvocations = residualInvocations(readFileSync(streamPath, "utf-8").split("\n"), residualNames);
    }
    buildChecks(receipt, spec, paths, confined, opts.mode);
    if (leg.watch.killedFor) {
      refuse(leg.watch.killedFor, leg.watch.killedFor === "HOOK_OBSERVED" ? `hook activity in the stream (${leg.watch.hook}); no route admits hooks` : `effective inventory differs from this arm: ${leg.watch.verdict!.mismatches.join("; ")}`);
    }
    if (!leg.watch.init) {
      refuse(authFailureIn(streamPath, stderrPath) ? "AUTH_FAILED" : "INIT_NOT_OBSERVED", `the harness exited (code ${leg.exitCode}) without a system:init event; see ${stderrPath}`);
    }
    if (leg.timedOut) return await finish("timeout", null);
    if (opts.mode === "probe") return await finish("completed", null);
    if (authFailureIn(streamPath, stderrPath) && (leg.exitCode !== 0 || receipt.execution.result?.isError)) refuse("AUTH_FAILED", "the harness reported an authentication failure");
    return await finish(leg.exitCode === 0 ? "completed" : "failed", null);
  } catch (e) {
    if (e instanceof Refusal) {
      log(`refused: ${e.message}`);
      return await finish("refused", e);
    }
    receipt.notes.push(`launcher error: ${(e as Error).message}`);
    return await finish("failed", null);
  }
}

function placeboVariantFor(kind: unknown): "doorless-floor-of-record" | "route-matched" | null {
  return kind === "placebo" ? "doorless-floor-of-record" : kind === "route-matched-placebo" ? "route-matched" : null;
}

function doorPluginName(dir: string): string {
  try {
    return String(JSON.parse(readFileSync(join(dir, ".claude-plugin", "plugin.json"), "utf-8")).name);
  } catch {
    refuse("SPEC_INVALID", `door.pluginDir has no readable .claude-plugin/plugin.json: ${dir}`);
  }
}

function recordInventory(receipt: Record<string, any>, w: StreamWatch, source: string): void {
  receipt.inventory.source = source;
  if (!w.init) return;
  receipt.inventory.observed = { ...w.init, plugins: w.init.plugins };
  receipt.inventory.verdict = w.verdict!.verdict;
  receipt.inventory.mismatches = w.verdict!.mismatches;
  receipt.inventory.allowlistedResiduals = w.verdict!.allowlistedResiduals;
  receipt.harness.initVersion = w.init.claudeCodeVersion;
  if (w.hook) receipt.inventory.mismatches.push(`hook event observed: ${w.hook}`);
}

function listHarnessState(cfg: string): Array<{ name: string; bytes: number; sha256: string | null }> {
  if (!existsSync(cfg)) return [];
  return readdirSync(cfg)
    .sort()
    .map((name) => {
      const p = join(cfg, name);
      const st = statSync(p);
      return { name: st.isDirectory() ? `${name}/` : name, bytes: st.isDirectory() ? 0 : st.size, sha256: st.isFile() && st.size < 1_000_000 ? fileSha256(p) : null };
    });
}

function buildChecks(receipt: Record<string, any>, spec: ArmSpec, paths: TrialPaths, confined: boolean, mode: LaunchMode): void {
  const c: IsolationCheck[] = receipt.isolation.checks;
  c.length = 0;
  const inv = receipt.inventory;
  const residualNames = (inv.allowlistedResiduals ?? []).map((r: { kind: string; name: string }) => `${r.kind}:${r.name}`);
  c.push({ id: "disposable-trial-dir", layer: "harness-composition", status: "met", evidence: `fresh opaque dir ${paths.opaqueId} (random, not derived from the arm); seed copied and re-hashed (tree-v1 ${spec.workspace.sha256.slice(0, 12)}); receipt kept outside it` });
  c.push({ id: "fresh-harness-config", layer: "harness-composition", status: "met", evidence: `CLAUDE_CONFIG_DIR and HOME are new empty dirs in the trial; nothing copied from the operator's config${mode === "interactive" ? " (interactive: two onboarding/trust facts seeded)" : ""}` });
  const L = receipt.launcher ?? {};
  c.push({
    id: "launcher-commit-clean",
    layer: "provenance",
    status: L.gitCommit && L.gitDirty === false ? "met" : "not-met",
    evidence: L.gitCommit
      ? `claude-zero-bench ${L.version} at ${L.gitCommit}${L.installRoot ? ` (installed release ${L.installRoot})` : " (source checkout)"}; launcher sources ${L.gitDirty === false ? "clean" : L.gitDirty ? "DIRTY (uncommitted changes)" : "of unknown state"}`
      : "launcher commit unknown",
    ...(L.gitCommit && L.gitDirty === false ? {} : { residual: "the launcher that composed this trial is not a committed tree; the receipt cannot name the code that ran. Evidence is capped at smoke." }),
  });
  const idt = receipt.harness?.identity;
  c.push({
    id: "harness-identity",
    layer: "provenance",
    status: idt?.verified === true ? "met" : "not-met",
    evidence: idt ? `${idt.via}: ${idt.reason}` : "identity not checked",
    ...(idt?.verified === true ? {} : { residual: "the harness was not verified as Anthropic-signed; the launch cannot be evidence" }),
  });
  c.push({ id: "harness-version-recorded", layer: "provenance", status: receipt.harness.initVersion === receipt.harness.version ? "met" : "not-checked", evidence: `claude ${receipt.harness.version}, sha256 ${receipt.harness.binarySha256}, codesign ${receipt.harness.codesign?.verified ? `verified (team ${receipt.harness.codesign.teamId})` : "NOT verified"}; executed by resolved path`, residual: "version is recorded, not pinned (founder ruling 2026-12-03); compare arms within one version" });
  c.push({ id: "explicit-model-effort-permission", layer: "harness-composition", status: "met", evidence: `--model ${spec.model} --effort ${spec.effort}, permission ${spec.permission.posture}, --tools ${spec.tools.join(",")}` });
  c.push({
    id: "no-unintended-skills-hooks-plugins-mcp-instructions",
    layer: "harness-composition",
    status: inv.verdict === "match" ? (residualNames.length ? "met-with-residual" : "met") : inv.verdict === "mismatch" ? "not-met" : "not-checked",
    evidence: `system:init verified (${inv.source ?? "no init"}); seed and ancestor scans ${receipt.isolation.contamination.length ? "found items (see contamination)" : "clean"}; CLAUDE_CODE_DISABLE_CLAUDE_MDS=1; no hook events in stream`,
    ...(residualNames.length ? { residual: `named built-in residuals: ${residualNames.join(", ")}` } : {}),
  });
  if (mode === "run") {
    const inv2: string[] | undefined = inv.residualInvocations;
    c.push({
      id: "residual-skill-not-invoked",
      layer: "harness-composition",
      status: inv2 === undefined ? "not-checked" : inv2.length ? "not-met" : "met",
      evidence: inv2 === undefined ? "stream not available" : inv2.length ? `the agent invoked built-in residual skill(s): ${inv2.join(", ")} — this trial ran on an unclean surface` : "no Skill tool_use of a listed-but-not-admitted residual skill",
    });
  } else if (mode === "interactive") {
    c.push({
      id: "residual-skill-not-invoked",
      layer: "harness-composition",
      status: "not-checked",
      evidence: "interactive session has no stream-json output; residual skill invocations are not checked",
      residual: "interactive sessions cannot verify whether built-in residual skills were invoked during the live session",
    });
  }
  c.push({ id: "no-inherited-history", layer: "harness-composition", status: "met", evidence: `fresh config dir${mode === "interactive" ? "" : " and --no-session-persistence"}` });
  c.push({ id: "admitted-dependencies-explicit", layer: "provenance", status: "met", evidence: `skills admitted by dir + tree hash, re-hashed after copy (${spec.skills.length}); shims and siblings are part of the hashed seed; network extra hosts: ${spec.network.extraHosts.join(", ") || "none"}` });
  const st: Array<{ id: string; observed: string; ok: boolean }> = receipt.isolation.confinement?.selftest ?? [];
  const probe = (...ids: string[]) => ids.map((id) => `${id}=${st.find((p) => p.id === id)?.observed ?? "not-run"}`).join(", ");
  const probesOk = (...ids: string[]) => confined && ids.every((id) => st.find((p) => p.id === id)?.ok === true);
  c.push({
    id: "private-tmp",
    layer: confined ? "os-confinement" : "harness-composition",
    status: probesOk("read-private-tmp", "read-private-var-tmp") ? "met" : confined ? "not-met" : "met-with-residual",
    evidence: `TMPDIR and CLAUDE_CODE_TMPDIR point inside the trial${confined ? `; measured by the per-launch self-test: ${probe("read-private-tmp", "read-private-var-tmp")}` : ""}`,
    ...(confined ? {} : { residual: "without confinement the shared /tmp and /private/var/folders stay readable and writable" }),
  });
  c.push({
    id: "controlled-env",
    layer: "harness-composition",
    status: "met-with-residual",
    evidence: `harness env built from an allowlist (${receipt.composition?.envNamesSet?.length ?? "?"} names, values never recorded); ${receipt.composition?.envNamesDropped?.length ?? "?"} operator names dropped`,
    residual: "the harness adds its own variables to the tool subprocesses it starts (observed on 2.1.335: CLAUDE_CODE_MESSAGING_TOKEN, the harness's per-session messaging token, readable by the agent's Bash); the launcher cannot remove them",
  });
  c.push({
    id: "subscription-auth-without-exposure",
    layer: confined ? "os-confinement" : "harness-composition",
    status: confined ? "met-with-residual" : "not-met",
    evidence: "token on fd 3 (never env/argv/disk); fd closed to Bash children; residue scan after the run",
    residual: confined
      ? "the access token transits the launcher's memory; the agent can use the session's authenticated API through the harness itself (by design)"
      : "WITHOUT confinement any process the agent starts can read the operator's full OAuth credential (incl. refresh token) from the login keychain with /usr/bin/security, no prompt (probed)",
  });
  const selftestNote = "per-launch self-test of this profile in this trial (measured before the harness started)";
  c.push({
    id: "no-host-mutation",
    layer: "os-confinement",
    status: confined ? "asserted" : "not-met",
    evidence: confined
      ? `bounded by the deny-default profile: file writes only inside the trial dir; preference (cfprefsd) writes, POSIX shm/semaphores, launchctl, LaunchServices and Apple Events denied. ${selftestNote}: ${probe("write-operator-home", "prefs-read-cfprefsd", "posix-shm-create", "exec-launchctl", "exec-defaults")}`
      : "not enforced: the agent's tools can write anywhere the operator can",
    residual: confined
      ? "asserted, not observed: the self-test measures representative channels of the profile; what the agent did is not traced. Host-wide services system.sb still allows (e.g. logd, directory services) are not enumerated; the arm may write its own trial HOME (caught by the post-run scan)"
      : "none",
  });
  c.push({
    id: "filesystem-restriction",
    layer: "os-confinement",
    status: probesOk("read-operator-home", "write-operator-home", "read-trial-root-siblings", "write-workspace-claude-dir", "write-trial") ? "met-with-residual" : "not-met",
    evidence: confined ? `deny-default: data readable only in system/toolchain trees, the harness binary and the trial; writable only in the trial; ${selftestNote}: ${probe("read-operator-home", "write-operator-home", "read-trial-root-siblings", "write-workspace-claude-dir", "write-trial")}` : "none",
    residual: "file metadata (stat, existence) stays visible everywhere; system and toolchain trees (/usr, /opt/homebrew, /System, /Library/Developer) stay readable",
  });
  c.push({
    id: "network-restriction",
    layer: "os-confinement",
    status: probesOk("net-direct-tcp", "net-launcher-proxy") ? "met-with-residual" : "not-met",
    evidence: confined ? `only the launcher proxy is reachable; CONNECT to allowlisted hosts on 443; DNS (mDNSResponder) and direct sockets refused; every attempt logged; ${selftestNote}: ${probe("net-direct-tcp", "net-launcher-proxy")}` : "proxy env set, but nothing forces a process to use it",
    residual: "allowlisted hosts (api.anthropic.com) are reachable by any process in the tree, not just the harness",
  });
  c.push({
    id: "execution-restriction",
    layer: "os-confinement",
    status: probesOk("exec-keychain-cli", "exec-defaults", "exec-pbpaste", "exec-screencapture", "exec-launchctl") ? "met-with-residual" : "not-met",
    evidence: confined
      ? `exec allowlist (${EXEC_ROOTS.join(", ")}, the harness, the trial; never the operator's HOME) minus ${DENIED_EXECUTABLES.length} host-reaching tools denied by literal and resolved real path; ${selftestNote}: ${probe("exec-keychain-cli", "exec-defaults", "exec-pbpaste", "exec-screencapture", "exec-launchctl")}`
      : "none",
    residual: "other binaries inside the allowlisted system/toolchain trees can run (e.g. curl, python3, git), constrained by the same file, network and IPC rules",
  });
  c.push({
    id: "operator-services",
    layer: "os-confinement",
    status: probesOk("exec-pbpaste", "exec-screencapture", "prefs-read-cfprefsd", "open-other-tty", "notify-state") ? "met-with-residual" : "not-met",
    evidence: confined ? `pasteboard, WindowServer/screen capture, cfprefsd (preferences of every domain), Launch Services, Apple Events, keychain (SecurityServer), Spotlight, TCC, notifyd mach services denied; every /dev/tty*, /dev/pty*, /dev/ptmx denied${mode === "interactive" ? " except this session's own tty" : "; no controlling terminal"}; ${selftestNote}: ${probe("exec-pbpaste", "exec-screencapture", "prefs-read-cfprefsd", "open-other-tty", "notify-state")}` : "none",
    residual: `the probes are representative, not exhaustive: other mach services in Apple's system.sb base stay reachable${mode === "interactive" ? "; the agent can read and write its own session's terminal (the operator's pane)" : ""}`,
  });
  c.push({
    id: "cross-arm-isolation",
    layer: "os-confinement",
    status: confined ? "asserted" : "not-met",
    evidence: confined
      ? `each trial reads and writes only its own opaque dir; preferences, POSIX shm/semaphores, notifyd state and terminal devices (host-wide namespaces) denied; ${selftestNote}: ${probe("read-trial-root-siblings", "posix-shm-create", "prefs-read-cfprefsd", "notify-state", "open-other-tty")}`
      : "sibling trial dirs are readable",
    residual: confined ? "asserted, not observed: concurrent arms share the operator's kernel and login session; covert channels (timing, file metadata incl. stat of another arm's files, process table size, base system.sb services) are not closed" : "none",
  });
}

function accountDelivered(cfg: string): Record<string, { sha256: string; bytes: number; empty: boolean } | null> {
  const out: Record<string, { sha256: string; bytes: number; empty: boolean } | null> = {};
  for (const name of ["remote-settings.json", "policy-limits.json"]) {
    const p = join(cfg, name);
    if (!existsSync(p)) {
      out[name] = null;
      continue;
    }
    const text = readFileSync(p, "utf-8");
    let empty = false;
    try {
      const v = JSON.parse(text);
      empty = v === null || (typeof v === "object" && Object.keys(v).length === 0);
    } catch {
      empty = false;
    }
    out[name] = { sha256: fileSha256(p), bytes: statSync(p).size, empty };
  }
  return out;
}

export function addPostRunChecks(receipt: Record<string, any>): void {
  const c: IsolationCheck[] = receipt.isolation.checks;
  const remote = receipt.harness?.accountDelivered?.["remote-settings.json"];
  const fresh = c.find((x) => x.id === "fresh-harness-config");
  if (fresh && remote && !remote.empty) {
    fresh.status = "not-met";
    fresh.residual = `the account delivered non-empty remote managed settings (remote-settings.json sha256 ${remote.sha256}); the harness configuration was not launcher-controlled`;
  } else if (fresh) {
    fresh.evidence += `; account-delivered remote settings ${remote ? "empty" : "absent"} (policy limits hashed in harness.accountDelivered)`;
  }
  const sw = receipt.isolation.processSweep;
  if (sw) {
    const confined = receipt.isolation?.osConfinement?.status === "active" || !!receipt.artifacts?.seatbeltProfile;
    const ambiguous = (sw.ambiguous ?? []) as { pid: number; exe: string; matchedBy: string[] }[];
    const enumErrors = (sw.enumerationErrors ?? []) as string[];
    const enumFailedClosed = enumErrors.length > 0 && (confined || process.platform === "darwin");
    const desc = (ps: { pid: number; exe: string; matchedBy: string[] }[]) => ps.map((p) => `${p.exe || "?"}[${p.pid}] (${p.matchedBy.join("+")})`).join(", ");
    const status = sw.survivors.length || ambiguous.length || enumFailedClosed
      ? "not-met"
      : sw.found.length || enumErrors.length
        ? "met-with-residual"
        : "met";
    const evidence = sw.survivors.length
      ? `trial processes still alive after SIGKILL: ${desc(sw.survivors)}`
      : ambiguous.length
        ? `unconfirmed processes referencing the trial were left running (not SIGKILLed): ${desc(ambiguous)}`
        : enumFailedClosed
          ? `post-run process enumeration failed (${enumErrors.join("; ")}); cannot confirm no trial processes survived`
          : sw.found.length
            ? `trial processes outlived the harness and were killed before the receipt: ${desc(sw.found)}`
            : "post-run sweep (sandbox profile, env marker, child lineage, trial paths in argv/env, cwd/open files) found no trial process alive";
    c.push({
      id: "no-surviving-processes",
      layer: "os-confinement",
      status,
      evidence,
      residual: [
        sw.found.length && !sw.survivors.length ? "the run left processes behind (killed); what they did before the sweep is bounded by the profile, not observed" : "",
        ambiguous.length ? `ambiguous processes not killed: ${desc(ambiguous)}` : "",
        enumErrors.length ? `enumeration errors: ${enumErrors.join("; ")}` : "",
        sw.residual,
      ].filter(Boolean).join("; "),
    });
  }
  const scan = receipt.isolation.postRunScan;
  if (!scan) return;
  c.push({
    id: "workspace-clean-after-run",
    layer: "harness-composition",
    status: scan.harnessMeaningful.length ? "not-met" : "met",
    evidence: scan.harnessMeaningful.length ? `harness-meaningful files appeared in the trial during the run: ${scan.harnessMeaningful.join(", ")}` : "post-run case-folded rescan of ws/, home/ and tmp/ found no .claude*, CLAUDE.md, CLAUDE.local.md, AGENTS.md or .mcp.json, and cfg/ has no loaded user-scope name (skills, agents, commands, output-styles, hooks, rules, CLAUDE.md, settings*.json, .mcp.json)",
  });
}

/** Evidence classes (receipt v2). `smoke` is the TOP class this backend can
 * reach: B5 (an isolation boundary independent of the operator's workstation)
 * is not established here; see the receipt's `b5` block. Confinement is
 * recorded separately (isolation.confinement.verdict). */
export function classify(receipt: Record<string, any>): "invalid" | "smoke" {
  if (receipt.execution.status !== "completed") return "invalid";
  if (receipt.notes.some((n: string) => n.startsWith("QUALIFICATION RUN"))) return "invalid";
  if (receipt.inventory.verdict !== "match") return "invalid";
  if (receipt.harness?.identity?.verified !== true) return "invalid";
  if (receipt.auth?.credentialResidue === "found") return "invalid";
  const invalidating = INVALIDATING_CHECKS;
  if ((receipt.isolation.checks as IsolationCheck[]).some((c) => invalidating.includes(c.id) && c.status === "not-met")) return "invalid";
  return "smoke";
}

export const B5_BLOCK = {
  status: "not-established",
  reason: [
    "runs on the operator's own workstation and login session (shared kernel, user account, WindowServer and per-user services); Seatbelt narrows what the process tree can reach but is not an independent boundary",
    "the harness binary is the operator's auto-updating Claude Code install, not a launcher-owned clean install",
    "the subscription account delivers remote settings and policy limits to every harness session (hashed in harness.accountDelivered, not controlled)",
    "file metadata stays visible everywhere; system trees stay readable",
    "per-launch checks are measured by a self-test of the profile; what the agent itself did is bounded by the profile, not observed (checks marked `asserted`)",
    "channels left open (README: open channels): file metadata, readable system trees and harness binary, allowlisted hosts (api.anthropic.com) from any process in the tree, the harness's own CLAUDE_CODE_MESSAGING_TOKEN in Bash children, the base system.sb services, shared-kernel timing and process-table channels, writes to the arm's own trial HOME, un-content-scanned harness state in cfg/, the interactive session's own terminal",
  ],
  wouldRequire: "a launcher-owned harness install, separate from the operator's, that updates as Claude Code does and is hash-recorded on every trial (pinning there is a founder question, not assumed), plus a dedicated non-login user or a per-trial VM: a founder decision (README: B5)",
} as const;
