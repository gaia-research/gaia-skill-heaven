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
import { identifyHarness, resolveHarnessBinary, type HarnessIdentity } from "./harness.js";
import { isHookEvent, observeInit, residualInvocations, residualSkillNames, verifyInventory, type ExpectedInventory, type InventoryVerdict, type ObservedInventory } from "./inventory.js";
import { HARNESS_HOSTS, startProxy, summarizeEvents, type RunningProxy } from "./proxy.js";
import { artifact, assertNoSecrets, RECEIPT_SCHEMA, type ArtifactRef, type IsolationCheck } from "./receipt.js";
import { Refusal, refuse, type RefusalCode } from "./refusal.js";
import { DENIED_EXECUTABLES, deniedReadRoots, probeConfinement, renderProfile, SANDBOX_EXEC } from "./seatbelt.js";
import { parseArmSpec, resolveInputs, type AdmittedSkill, type ArmSpec } from "./spec.js";
import { checkTrialRoot, createTrial, listFiles, scanAncestors, scanSeed, seedInteractiveConfig, type TrialPaths } from "./workspace.js";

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

async function interactiveLeg(args: { command: string; argv: string[]; env: Record<string, string>; cwd: string; token: BrokeredToken }) {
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
    const { code, signal } = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((r) => child.on("close", (c, s) => r({ code: c, signal: s })));
    return { exitCode: code, signal, wallSeconds: (Date.now() - t0) / 1000, startedAt, endedAt: new Date().toISOString() };
  } finally {
    process.off("SIGINT", ignore);
    process.off("SIGQUIT", ignore);
  }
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
    }
    receipt.inventory.residualSurface = residualSurface(receipt);
    const key = contrastKey(receipt);
    receipt.contrast = {
      key,
      keySha256: keySha256(key),
      rule: "arms may be contrasted only when keySha256 is equal (`claude-zero-bench contrast`); the arm (kind, skills, door) is the manipulated variable and is not in the key",
    };
    receipt.evidenceClass = classify(receipt);
    const text = `${JSON.stringify(receipt, null, 2)}\n`;
    assertNoSecrets(text, token ? [token.value] : []);
    let receiptPath: string | null = opts.receiptOut ?? null;
    if (!receiptPath && paths) receiptPath = join(paths.out, "receipt.json");
    if (!receiptPath && trialRootReal) receiptPath = join(trialRootReal, `refused-${receipt.receiptId}.receipt.json`);
    if (receiptPath) writeFileSync(receiptPath, text);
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

    // 5. harness identity (scratch dir under the trial root, removed after)
    const scratch = mkdtempSync(join(trialRootReal, ".czb-scratch-"));
    let harness: HarnessIdentity;
    try {
      harness = identifyHarness(resolveHarnessBinary(opts.claudeBin), scratch);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
    receipt.harness = { name: "claude", requestedPath: harness.requestedPath, binaryPath: harness.binaryPath, binarySha256: harness.binarySha256, version: harness.version, initVersion: null, codesign: harness.codesign, versionPolicy: "not pinned (founder ruling 2026-12-03): version and binary hash recorded; inventory and isolation re-verified every launch" };
    log(`harness: claude ${harness.version} (${harness.binarySha256.slice(0, 12)}), codesign ${harness.codesign.verified ? "ok" : "NOT verified"}`);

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
      credentialResidue: "not-scanned",
      exposure: [] as string[],
    };

    // 7. trial dir + ancestor scan
    paths = createTrial(trialRootReal, spec.workspace.seed, spec.workspace.sha256);
    const homeReal = realpathSync(homedir());
    const masked = confined ? deniedReadRoots(homeReal).filter((p) => existsSync(p)).map((p) => realpathSync(p)) : [];
    const ancestors = scanAncestors(paths.dir, masked);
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
    if (spec.door) {
      const actual = treeHash(spec.door.pluginDir);
      if (actual !== spec.door.sha256) refuse("SKILL_HASH_MISMATCH", `door.pluginDir hashes to ${actual}, spec requires ${spec.door.sha256}`);
      // Reused from the customer door by import (its resolver, unchanged); a
      // variable specifier keeps tsc from demanding allowImportingTsExtensions.
      const doorModule = "claude-zero/src/mcp.ts";
      const mod = (await import(doorModule)) as { resolveDoorMcpConfig: (o: { pluginDir: string; skillSource?: string }) => DoorMcpConfig };
      doorMcpConfig = mod.resolveDoorMcpConfig({ pluginDir: spec.door.pluginDir, ...(spec.door.skillSource ? { skillSource: spec.door.skillSource } : {}) });
      extraReadPaths.push(realpathSync(spec.door.pluginDir), dirname(dirname(realpathSync(process.execPath))));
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
    materialize(composition.compiled.fsPlan, paths.sess);
    for (const s of inputs.skills) {
      const copied = join(paths.sess, "heaven-set", "skills", s.id);
      if (!existsSync(copied) || treeHash(copied) !== s.treeSha256) refuse("SKILL_HASH_MISMATCH", `the materialized copy of ${s.id} does not hash to its admitted tree hash`);
    }
    if (opts.mode === "interactive") seedInteractiveConfig(paths);

    // 10. confinement profile
    let command = composition.command;
    let argv = composition.argv;
    if (confined) {
      const profile = renderProfile({ trialDir: paths.dir, trialRoot: trialRootReal, home: homeReal, harnessBinary: harness.binaryPath, proxyPort: proxy.port, extraReadPaths });
      const profilePath = join(paths.out, "seatbelt.sb");
      writeFileSync(profilePath, profile);
      receipt.artifacts.seatbeltProfile = artifact(profilePath);
      command = SANDBOX_EXEC;
      argv = ["-f", profilePath, composition.command, ...composition.argv];
      receipt.isolation.osConfinement = {
        ...receipt.isolation.osConfinement,
        status: "active",
        profileSha256: fileSha256(profilePath),
        writableRoots: [paths.dir],
        deniedReadRoots: [...deniedReadRoots(homeReal), trialRootReal],
        readableExceptions: [paths.dir, harness.binaryPath, ...extraReadPaths],
        deniedExecutables: DENIED_EXECUTABLES,
        network: `outbound only to 127.0.0.1:${proxy.port} (the launcher proxy) and unix sockets inside the trial`,
        processIsolation: "process-info and signals to other processes denied",
        keychain: "com.apple.SecurityServer mach lookup denied; /usr/bin/security exec denied",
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
      const preArgv = confined ? ["-f", join(paths.out, "seatbelt.sb"), pre.command, ...pre.argv] : pre.argv;
      const leg = await headlessLeg({ command, argv: preArgv, env: pre.env, cwd: paths.ws, token, streamPath: join(paths.out, "preflight-stream.jsonl"), stderrPath: join(paths.out, "preflight-stderr.txt"), timeoutSeconds: 120, expected, stopAtInit: true });
      receipt.artifacts.preflightStream = artifact(join(paths.out, "preflight-stream.jsonl"));
      recordInventory(receipt, leg.watch, "preflight probe (same trial, same composition, print mode, killed at system:init)");
      if (!leg.watch.init) refuse(authFailureIn(join(paths.out, "preflight-stream.jsonl"), join(paths.out, "preflight-stderr.txt")) ? "AUTH_FAILED" : "INIT_NOT_OBSERVED", "the preflight probe produced no system:init");
      if (leg.watch.killedFor) refuse(leg.watch.killedFor, leg.watch.verdict?.mismatches.join("; ") || `hook event ${leg.watch.hook}`);
      log("preflight inventory verified; starting the interactive session");
      const res = await interactiveLeg({ command, argv, env: composition.env, cwd: paths.ws, token });
      Object.assign(receipt.execution, { exitCode: res.exitCode, signal: res.signal, startedAt: res.startedAt, endedAt: res.endedAt, wallSeconds: res.wallSeconds });
      const transcripts = listFiles(join(paths.cfg, "projects")).filter((f) => f.endsWith(".jsonl"));
      transcripts.forEach((t, n) => (receipt.artifacts[`transcript${n}`] = artifact(t)));
      receipt.notes.push("interactive: the session's own inventory cannot be read from a terminal session; it is the preflight probe's inventory, same trial and composition. A human in the pane is part of the condition.");
      buildChecks(receipt, spec, paths, confined, opts.mode);
      return await finish(res.exitCode === 0 ? "completed" : "failed", null);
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
  }
  c.push({ id: "no-inherited-history", layer: "harness-composition", status: "met", evidence: `fresh config dir${mode === "interactive" ? "" : " and --no-session-persistence"}` });
  c.push({ id: "admitted-dependencies-explicit", layer: "provenance", status: "met", evidence: `skills admitted by dir + tree hash, re-hashed after copy (${spec.skills.length}); shims and siblings are part of the hashed seed; network extra hosts: ${spec.network.extraHosts.join(", ") || "none"}` });
  c.push({ id: "private-tmp", layer: confined ? "os-confinement" : "harness-composition", status: confined ? "met" : "met-with-residual", evidence: "TMPDIR and CLAUDE_CODE_TMPDIR point inside the trial", ...(confined ? {} : { residual: "without confinement the shared /tmp and /private/var/folders stay readable and writable" }) });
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
  c.push({ id: "no-host-mutation", layer: "os-confinement", status: confined ? "met" : "not-met", evidence: confined ? "Seatbelt denies writes outside the trial dir for the whole process tree" : "not enforced: the agent's tools can write anywhere the operator can" });
  c.push({ id: "filesystem-restriction", layer: "os-confinement", status: confined ? "met-with-residual" : "not-met", evidence: confined ? "operator HOME, /private/tmp, /private/var/folders, /Volumes, /Users/Shared unreadable; trial dir the only writable tree" : "none", residual: "file metadata (stat, existence) stays visible everywhere; system dirs (/usr, /opt/homebrew, /etc, /Library) stay readable" });
  c.push({ id: "network-restriction", layer: "os-confinement", status: confined ? "met-with-residual" : "not-met", evidence: confined ? "only the launcher proxy is reachable; CONNECT to allowlisted hosts on 443; DNS and direct sockets refused; every attempt logged" : "proxy env set, but nothing forces a process to use it", residual: "allowlisted hosts (api.anthropic.com) are reachable by any process in the tree, not just the harness" });
  c.push({ id: "execution-restriction", layer: "os-confinement", status: confined ? "met-with-residual" : "not-met", evidence: confined ? `exec denied for ${DENIED_EXECUTABLES.length} binaries (security, ssh, open, osascript, launchctl, gh, ...); other processes not inspectable or signalable` : "none", residual: "a denylist, not an allowlist: other system binaries can run inside the confinement" });
  c.push({ id: "cross-arm-isolation", layer: "os-confinement", status: confined ? "met" : "not-met", evidence: confined ? "each trial may read and write only its own opaque dir; sibling trials and their .out/ receipts are unreadable" : "sibling trial dirs are readable" });
}

function classify(receipt: Record<string, any>): "invalid" | "smoke" | "sandboxed-candidate" {
  const st = receipt.execution.status;
  if (st !== "completed") return "invalid";
  if (receipt.notes.some((n: string) => n.startsWith("QUALIFICATION RUN"))) return "invalid";
  if (receipt.inventory.verdict !== "match") return "invalid";
  if (receipt.isolation.osConfinement?.status !== "active") return "smoke";
  const bad = (receipt.isolation.checks as IsolationCheck[]).filter((c) => c.status === "not-met" || c.status === "not-checked");
  return bad.length ? "smoke" : "sandboxed-candidate";
}
