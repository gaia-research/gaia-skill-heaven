// Shared installer for POSIX and PowerShell. Commands and capabilities come
// from packages/status, not a second shell table. This is local installation
// code, never a runtime authority path. No eval, shell interpolation or prompts.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { harnessInvocation, spawnHarnessSync, type HarnessInvocation } from "../packages/core/src/spawn.js";
import { AGENT_PLUGIN_INSTALL, HARNESS_PATHS, MARKETPLACE_NAME, type HarnessId, type HarnessPath, type ProfileId } from "../packages/status/src/compat.js";
import { planProfile, planSwitch, renderRun, type PlanPaths, type RenderedStep } from "../packages/status/src/install-plan.js";
import { renderInstallEpilogue, type RanStep } from "../packages/status/src/install-epilogue.js";

const MARKER = ".skill-heaven-agent-plugin-install";
type Operation = "register" | "update" | "switch" | "remove";
interface Transaction {
  operation: Operation; previousProfile: ProfileId | null; target: ProfileId;
  steps: string[]; completed: string[]; staged: boolean; pending?: string;
}
interface Receipt {
  schema: "skill-heaven/install@1"; profile: ProfileId; harness: HarnessId | null; registered: boolean; incomplete?: boolean; transaction?: Transaction;
  /** A console switched off by Full → Core but left installed, to keep its options. */
  consoleParked?: boolean;
  /** Marketplace source our registration replaced; restored on uninstall. */
  priorMarketplace?: string;
}
interface Options { home: string; source?: string; profile?: ProfileId; harness?: HarnessId; register: boolean; uninstall: boolean; quiet: boolean; printPath: boolean; }

export function parseOptions(args: string[], env = process.env): Options {
  const o: Options = { home: env.SKILL_HEAVEN_PLUGIN_HOME ?? join(env.XDG_DATA_HOME ?? join(env.HOME ?? env.USERPROFILE ?? ".", ".local", "share"), "gaia-skill-heaven-agent-plugin"), register: false, uninstall: false, quiet: false, printPath: false };
  if (env.SKILL_HEAVEN_PROFILE) o.profile = env.SKILL_HEAVEN_PROFILE as ProfileId;
  if (env.SKILL_HEAVEN_HARNESS) o.harness = env.SKILL_HEAVEN_HARNESS as HarnessId;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (["--home", "--source", "--profile", "--harness"].includes(arg!)) {
      const value = args[++i]; if (!value || value.startsWith("--")) throw new Error(`${arg} requires a value`);
      if (arg === "--home") o.home = value;
      if (arg === "--source") o.source = value;
      if (arg === "--profile") o.profile = value as ProfileId;
      if (arg === "--harness") o.harness = value as HarnessId;
    } else if (arg === "--register") o.register = true;
    else if (arg === "--uninstall") o.uninstall = true;
    else if (arg === "--quiet" || arg === "-q") o.quiet = true;
    else if (arg === "--print-path") o.printPath = true;
    else throw new Error(`unknown argument: ${arg}`);
  }
  if (o.profile && o.profile !== "core" && o.profile !== "full") throw new Error("profile must be core or full");
  if (o.harness && !HARNESS_PATHS.some(h => h.id === o.harness)) throw new Error("unknown harness");
  o.home = resolve(o.home);
  if (o.home === dirname(o.home)) throw new Error("installation root cannot be a filesystem root");
  return o;
}
function pathsFor(home: string): PlanPaths { return { pluginDir: join(home, "marketplace", "plugins", "skill-heaven"), consoleDir: join(home, "marketplace", "plugins", "skill-heaven-console"), marketplaceDir: join(home, "marketplace") }; }
type Contract = "current" | "previous" | "unknown";
interface Previous { receipt: Receipt; contract: Contract; }
function previousAt(home: string): Previous | null {
  if (!existsSync(home)) return null;
  if (lstatSync(home).isSymbolicLink() || !existsSync(join(home, MARKER))) throw new Error(`refusing to change unverified directory: ${home}`);
  if (!existsSync(join(home, "profile.json"))) return null; // legacy runtime-only artifact
  const r = JSON.parse(readFileSync(join(home, "profile.json"), "utf8")) as Receipt;
  if (r.schema !== "skill-heaven/install@1" || !["core", "full"].includes(r.profile) || (r.harness !== null && !HARNESS_PATHS.some(h => h.id === r.harness)) || typeof r.registered !== "boolean") throw new Error("invalid installation receipt; refusing mutation");
  if (r.incomplete !== undefined && typeof r.incomplete !== "boolean") throw new Error("invalid installation receipt; refusing mutation");
  if (r.priorMarketplace !== undefined && !validSource(r.priorMarketplace)) throw new Error("invalid installation receipt; refusing mutation");
  if (r.consoleParked !== undefined && typeof r.consoleParked !== "boolean") throw new Error("invalid installation receipt; refusing mutation");
  if (r.incomplete && !r.transaction) throw new Error("legacy incomplete receipt: host ownership is unknown; recover the original registration manually before changing this artifact");
  if (r.transaction) {
    const t = r.transaction;
    if (!r.incomplete || !r.harness || !["register", "update", "switch", "remove"].includes(t.operation) || !["core", "full"].includes(t.target) || (t.previousProfile !== null && !["core", "full"].includes(t.previousProfile)) || typeof t.staged !== "boolean" || !Array.isArray(t.steps) || !Array.isArray(t.completed) || t.steps.some(s => typeof s !== "string") || t.completed.some(s => typeof s !== "string") || t.completed.length > t.steps.length || t.completed.some((s, i) => s !== t.steps[i]) ||
      (t.operation === "register" && (r.registered || t.previousProfile !== null)) ||
      (t.operation !== "register" && (!r.registered || t.previousProfile === null)) ||
      (t.operation === "switch" && t.previousProfile === t.target) ||
      (t.operation !== "switch" && t.previousProfile !== null && t.previousProfile !== t.target) ||
      (r.profile !== (t.staged ? t.target : t.previousProfile)) ||
      (!t.staged && !(t.operation === "switch" && t.target === "core"))) throw new Error("invalid transaction checkpoint; refusing mutation");
    return { receipt: r, contract: contractOf(r.harness, t, pathsFor(home)) };
  }
  return { receipt: r, contract: "current" };
}
/** Did this installer record these steps, the one before it, or neither? Stored argv is never run. */
function contractOf(harness: HarnessId, t: Transaction, paths: PlanPaths): Contract {
  const stored = JSON.stringify(t.steps);
  const same = (steps: readonly RenderedStep[] | null) => steps !== null && JSON.stringify(steps.map(stepIdentity)) === stored;
  try { if (same(transactionSteps(harness, t, paths))) return "current"; } catch { /* no current plan */ }
  return same(previousSteps(harness, t)) ? "previous" : "unknown";
}
/** The Claude Code lists the previous installer wrote, verbatim. Only update and Full → Core changed. */
function previousSteps(harness: HarnessId, t: Transaction): RenderedStep[] | null {
  if (harness !== "claude") return null;
  const step = (piece: RenderedStep["piece"], ...args: string[]): RenderedStep => {
    const argv = ["claude", "plugin", ...args];
    return { where: "shell", run: argv.join(" "), argv, effect: "", piece };
  };
  const refresh = (piece: RenderedStep["piece"], id: string) => [step(piece, "marketplace", "update", MARKETPLACE_NAME), step(piece, "uninstall", id), step(piece, "install", id)];
  const core = `skill-heaven@${MARKETPLACE_NAME}`, extra = `skill-heaven-console@${MARKETPLACE_NAME}`;
  if (t.operation === "update") return [...refresh("core", core), ...(t.target === "full" ? refresh("console", extra) : [])];
  if (t.operation === "switch" && t.target === "core") return [step("console", "uninstall", extra)];
  return null;
}
function saveReceipt(home: string, receipt: Receipt): void {
  const file = join(home, "profile.json");
  writeFileSync(file + ".next", JSON.stringify(receipt, null, 2) + "\n");
  renameSync(file + ".next", file);
}
function stepIdentity(s: RenderedStep): string {
  return JSON.stringify({ piece: s.piece, run: s.run, argv: s.argv, stdin: s.stdin ?? "" });
}
function transactionSteps(harness: HarnessId, t: Transaction, paths: PlanPaths): RenderedStep[] {
  const h = HARNESS_PATHS.find(h => h.id === harness)!;
  const plan = t.operation === "switch" ? planSwitch(h, t.previousProfile!, t.target, paths) : planProfile(h, t.target, t.operation, paths);
  if (plan.kind === "blocked") throw new Error(plan.reason);
  return plan.steps;
}
function checkpoint(home: string, receipt: Receipt): void {
  const t = receipt.transaction!;
  const steps = transactionSteps(receipt.harness!, t, pathsFor(home));
  for (let i = t.completed.length; i < steps.length; i++) {
    // A process interruption or failed post-success write cannot be mistaken
    // for a known failure. Such an ambiguous step requires manual recovery.
    t.pending = stepIdentity(steps[i]!); saveReceipt(home, receipt);
    const h = HARNESS_PATHS.find(h => h.id === receipt.harness)!;
    try { (t.operation === "remove" ? removeStep : runStep)(h, steps[i]!, pathsFor(home)); }
    catch (e) { delete t.pending; saveReceipt(home, receipt); throw e; }
    t.completed.push(t.pending); delete t.pending;
    saveReceipt(home, receipt);
  }
}
function completedSteps(home: string, receipt: Receipt): RanStep[] {
  const transaction = receipt.transaction;
  if (!transaction || !receipt.harness) return [];
  const steps = transactionSteps(receipt.harness, transaction, pathsFor(home));
  return transaction.completed.map((_, index) => ({ run: steps[index]!.run }));
}
function finish(home: string, receipt: Receipt): void {
  receipt.registered = true; receipt.incomplete = false; delete receipt.transaction;
  saveReceipt(home, receipt);
}
function cleanGitEnv(emptyConfig: string): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith("GIT_")) delete env[key];
  return { ...env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_SYSTEM: emptyConfig, GIT_CONFIG_GLOBAL: emptyConfig };
}
function gitRepository(path: string, emptyConfig: string, emptyHooks: string): void {
  const env = cleanGitEnv(emptyConfig);
  for (const args of [["init", "-q"], ["add", "--all"], ["-c", "commit.gpgsign=false", "-c", "user.name=Skill Heaven installer", "-c", "user.email=installer@skill-heaven.invalid", "commit", "--no-gpg-sign", "-qm", "Install Skill Heaven Agent Plugin"]]) {
    const r = spawnHarnessSync("git", ["-c", "core.longpaths=true", "-c", `core.hooksPath=${emptyHooks}`, ...args], { cwd: path, env, encoding: "utf8" });
    if (r.status !== 0) {
      const why = (r.error?.message ?? String(r.stderr ?? "")).trim();
      // Git for Windows needs its working folder below about 244 characters, and can fail there without a message.
      const deep = process.platform === "win32" && path.length > 240
        ? `\nThe install folder's path is probably too long for Git on Windows (${path.length} characters while installing); set SKILL_HEAVEN_PLUGIN_HOME to a shorter folder.`
        : "";
      throw new Error(`could not prepare the complete local plugin repository: git ${args.find(a => !a.startsWith("-") && !a.includes("="))} failed${why ? `: ${why}` : ""}${deep}`);
    }
  }
}
// Each host owns registration. These argv templates are repository-controlled;
// paths are substituted AFTER tokenization, never interpreted as shell syntax.
// The program is looked up in the PATH folders, never in the folder the installer
// is run from. Windows also reads through npm's `.cmd` files (see core/src/spawn.ts).
function spawnHostStep(bin: string, args: readonly string[], input: string, capture = false) {
  const stdio: ("pipe" | "inherit")[] = ["pipe", capture ? "pipe" : "inherit", capture ? "pipe" : "inherit"];
  let call: HarnessInvocation;
  let env: NodeJS.ProcessEnv = process.env;
  try { call = harnessInvocation(bin, [...args]); }
  catch (error) {
    const { batchFile } = error as { batchFile?: string };
    if (!batchFile) return { status: null, stdout: "", stderr: "", error: error as Error };
    // A batch file of another kind: PowerShell runs it, with the arguments as data.
    env = { ...process.env, NoDefaultCurrentDirectoryInExePath: "1", __SH_CMD: batchFile, __SH_ARGC: String(args.length) };
    args.forEach((arg, idx) => { env[`__SH_ARG_${idx}`] = arg; });
    call = {
      command: join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
      args: [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "$a = @(for ($i = 0; $i -lt [int]$env:__SH_ARGC; $i++) { [Environment]::GetEnvironmentVariable('__SH_ARG_' + $i) }); & $env:__SH_CMD @a; exit $LASTEXITCODE",
      ],
    };
  }
  return spawnSync(call.command, call.args, { env, stdio, input, shell: false, encoding: "utf8" });
}
export function executeSteps(steps: readonly RenderedStep[], paths: PlanPaths): void {
  for (const s of steps) {
    const data = s as RenderedStep & { argv?: readonly string[]; stdin?: string };
    if (!data.argv?.length) throw new Error(`no safe argv registration for ${s.run}`);
    const argv = data.argv.map(v => renderRun(v, paths));
    const result = spawnHostStep(argv[0]!, argv.slice(1), data.stdin ?? "");
    if (result.status !== 0 || result.error) throw new Error(`host registration failed: ${argv[0]} (exit ${result.status ?? "unknown"}); keep the artifact and retry, do not assume the host cache refreshed`);
  }
}
type HostRow = Record<string, any>;
let queryError = "";
/** A read-only host query. `null` = the host could not answer, which is not "none". */
function hostRows(argv: readonly string[]): HostRow[] | null {
  const result = spawnHostStep(argv[0]!, argv.slice(1), "", true);
  queryError = String(result.stderr ?? result.error?.message ?? "").trim().slice(0, 600);
  if (result.status !== 0 || result.error) return null;
  try {
    const value = JSON.parse(String(result.stdout));
    const rows = Array.isArray(value) ? value : value.marketplaces ?? value.installed;
    return Array.isArray(rows) ? rows : null;
  } catch { return null; }
}
/** A removal or disable that failed because there was nothing left to do, as the host itself reports it. */
function alreadyDone(h: HarnessPath, step: RenderedStep): boolean {
  const argv = step.argv ?? [];
  const off = argv.includes("disable");
  if (!h.marketplace || argv.includes("marketplace") || !(off || argv.includes("uninstall") || argv.includes("remove"))) return false;
  const rows = hostRows(h.marketplace.plugins);
  const row = rows?.find(p => (p.id ?? p.pluginId) === argv.at(-1));
  return rows !== null && (!row || (off && row.enabled === false));
}
function runStep(h: HarnessPath, step: RenderedStep, paths: PlanPaths): void {
  try { executeSteps([step], paths); }
  catch (e) { if (!alreadyDone(h, step)) throw e; }
}
/** Manual commands for removals that could not be confirmed. Non-empty means the run must not succeed. */
let unconfirmed: string[] = [];
/**
 * A removal step. A host with no plugin query cannot tell "failed" from "already gone",
 * so a failure there is reported with its manual command and the uninstall goes on.
 */
function removeStep(h: HarnessPath, step: RenderedStep, paths: PlanPaths): void {
  try { runStep(h, step, paths); }
  catch (e) {
    if (h.marketplace) throw e;
    unconfirmed.push(step.argv!.map(a => quote(renderRun(a, paths))).join(" "));
  }
}
function quote(value: string): string {
  if (/^[A-Za-z0-9_@%+=:,./#-]+$/.test(value)) return value;
  return `'${value.replaceAll("'", process.platform === "win32" ? "''" : "'\\''")}'`;
}
/** A marketplace source we are willing to hand back to the host as one argument. */
function validSource(source: unknown): source is string {
  return typeof source === "string" && source.length < 2048 && !/[\x00-\x1f]/.test(source) && !source.startsWith("-") &&
    (/^(https?|ssh|file|git):\/\/\S+$/.test(source) || /^[\w.-]+@[\w.-]+:\S+$/.test(source) || /^[\w.-]+\/[\w.-]+(@[\w./-]+)?$/.test(source) || isAbsolute(source));
}
/** Uninstall that works from anywhere, including a checkpoint the old `uninstall.sh` still refuses. */
function uninstallCommand(home: string): string {
  return process.platform === "win32"
    ? `$env:SKILL_HEAVEN_PLUGIN_HOME=${quote(home)}; & ([scriptblock]::Create((Invoke-RestMethod '${AGENT_PLUGIN_INSTALL.windows.replace(/^irm\s+|\s*\|\s*iex$/g, "")}'))) -Uninstall -Register`
    : `${AGENT_PLUGIN_INSTALL.posix.replace(/\s*\|\s*sh$/, "")} | SKILL_HEAVEN_PLUGIN_HOME=${quote(home)} sh -s -- --uninstall --register`;
}
// `.native` expands Windows 8.3 names: register and uninstall can spell one folder two ways.
// A folder that does not exist yet (or any more) is resolved from its nearest existing parent.
function canonicalPath(path: string): string {
  try { return realpathSync.native(path); }
  catch { const full = resolve(path); return dirname(full) === full ? full : join(canonicalPath(dirname(full)), basename(full)); }
}
/** The local directory a marketplace entry is read from, if it is one. */
function marketplacePath(row: HostRow): string | undefined {
  return row.path ?? (row.marketplaceSource?.sourceType === "local" ? row.marketplaceSource.source : undefined);
}
function ownsMarketplace(row: HostRow, paths: PlanPaths): boolean {
  const path = marketplacePath(row);
  return typeof path === "string" && canonicalPath(path) === canonicalPath(paths.marketplaceDir);
}
/** The source registered before ours, on a host where adding ours replaces it. */
function replacedSource(h: HarnessPath, paths: PlanPaths): string | undefined {
  if (!h.marketplace?.add) return undefined;
  const row = hostRows(h.marketplace.list)?.find(r => r.name === MARKETPLACE_NAME);
  if (!row || ownsMarketplace(row, paths)) return undefined;
  // A directory that is gone (an old uninstall left the entry) is nothing to restore.
  if (row.path !== undefined && !existsSync(row.path)) return undefined;
  const base = row.url ?? row.repo;
  const source = base === undefined ? row.path : row.ref ? `${base}${row.url ? "#" : "@"}${row.ref}` : base;
  return validSource(source) ? source : undefined;
}
/** Runs after the plugin removals. Idempotent, so a re-run finishes a partial one. */
function removeMarketplace(h: HarnessPath, receipt: Receipt, paths: PlanPaths): void {
  const m = h.marketplace;
  if (!m) return;
  const ours = () => hostRows(m.plugins)?.map(p => String(p.id ?? p.pluginId)).filter(id => id.endsWith(`@${MARKETPLACE_NAME}`)) ?? null;
  if (receipt.consoleParked && h.consolePiece && ours()?.includes(`skill-heaven-console@${MARKETPLACE_NAME}`)) executeSteps(h.consolePiece.remove.map(s => ({ ...s, piece: "console" as const })), paths);
  const manual = m.remove.join(" ");
  const restore = receipt.priorMarketplace && m.add ? [...m.add, receipt.priorMarketplace] : null;
  const rows = hostRows(m.list);
  if (rows === null) throw new Error(`could not read ${h.name}'s marketplace list, so ${quote(paths.marketplaceDir)} was kept. ${queryError}\nA registered marketplace whose folder is missing causes this. Remove that one (${manual.replace(MARKETPLACE_NAME, "<name>")}), then re-run the uninstall.`);
  const row = rows.find(r => r.name === MARKETPLACE_NAME);
  if (!row || !ownsMarketplace(row, paths)) return; // not the entry this installer added
  const installed = ours();
  if (installed === null || installed.length > 0) {
    // Plugins of ours that this install did not add: pointing the entry back keeps them.
    if (!restore) throw new Error(`keeping the marketplace and ${quote(paths.marketplaceDir)}: ${installed === null ? `${h.name} could not list its plugins. ${queryError}` : `${installed.join(", ")} still installed from it`}. Remove the plugin, then re-run the uninstall.`);
  } else executeSteps([{ where: "shell", run: manual, argv: m.remove, effect: "", piece: "core" }], paths);
  if (restore) {
    const result = spawnHostStep(restore[0]!, restore.slice(1), "");
    if (result.status !== 0 || result.error) {
      const command = [...restore.slice(0, -1), quote(restore.at(-1)!)].join(" ");
      if (installed?.length !== 0) throw new Error(`keeping ${quote(paths.marketplaceDir)}: could not restore your earlier marketplace source. Run: ${command}`);
      console.error(`Could not restore your earlier marketplace source. Run: ${command}`);
    }
  }
}
/**
 * Uninstall out of an unfinished or unrecognised operation. Removes only what the
 * receipt shows we may have added, using this installer's own removal steps.
 */
function abandon(h: HarnessPath, receipt: Receipt, paths: PlanPaths): void {
  const t = receipt.transaction!;
  const pieces = new Set<RenderedStep["piece"]>();
  if (t.previousProfile) pieces.add("core");
  if (t.previousProfile === "full" || receipt.consoleParked) pieces.add("console");
  for (const identity of [...t.completed, ...(t.pending === undefined ? [] : [t.pending])]) {
    try {
      const { piece, argv } = JSON.parse(identity) as { piece: RenderedStep["piece"]; argv: string[] };
      if (!argv.includes("marketplace") && (argv.includes("install") || argv.includes("add"))) pieces.add(piece === "console" ? "console" : "core");
    } catch { /* an unreadable entry adds nothing */ }
  }
  for (const piece of ["console", "core"] as const) {
    if (!pieces.has(piece)) continue;
    for (const s of (piece === "core" ? h.core : h.consolePiece!).remove) {
      removeStep(h, { ...s, piece }, paths);
    }
  }
}
function consoleSource(h: HarnessPath): string { return h.id === "claude" ? "skill-heaven-console" : `skill-heaven-console-${h.id}`; }
function required(path: string): void { if (!existsSync(path) || lstatSync(path).isSymbolicLink()) throw new Error(`source archive is missing or redirects required artifact: ${path}`); }
function uninstallScripts(next: string): void {
  writeFileSync(join(next, "uninstall.sh"), `#!/bin/sh\n# skill-heaven-uninstaller/1\nset -eu\nROOT=$(CDPATH= cd -P "$(dirname "$0")" && pwd)\n[ -f "$ROOT/${MARKER}" ] && [ -f "$ROOT/marketplace/plugins/skill-heaven/plugin.json" ] || { printf '%s\\n' 'refusing to remove unverified directory' >&2; exit 1; }\nexec node "$ROOT/install-profile.mjs" --home "$ROOT" --uninstall --register "$@"\n`, { mode: 0o755 });
  writeFileSync(join(next, "uninstall.ps1"), `$ErrorActionPreference = 'Stop'\nif (-not (Test-Path (Join-Path $PSScriptRoot '${MARKER}')) -or -not (Test-Path (Join-Path $PSScriptRoot 'marketplace/plugins/skill-heaven/plugin.json'))) { throw 'refusing to remove unverified directory' }\n& node (Join-Path $PSScriptRoot 'install-profile.mjs') --home $PSScriptRoot --uninstall --register @args\nif ($LASTEXITCODE -ne 0) { throw 'Uninstall failed' }\n`);
}
export function install(o: Options): void {
  const paths = pathsFor(o.home);
  unconfirmed = [];
  if (o.printPath) { console.log(paths.pluginDir); return; }
  const read = previousAt(o.home);
  const previous = read?.receipt ?? null;
  const contract = read?.contract ?? "current";
  if (previous?.harness && o.harness && previous.harness !== o.harness && (previous.registered || previous.incomplete)) throw new Error("uninstall the registered harness before changing --harness");
  // Only an unfinished removal this installer recorded can be resumed step by step.
  const abandoning = o.uninstall && previous?.transaction !== undefined && !(previous.transaction.operation === "remove" && contract === "current" && previous.transaction.pending === undefined);
  if (abandoning) {
    if (!o.register) throw new Error("registered installation: use --uninstall --register to remove installer-owned host registrations first");
  } else if (previous?.transaction) {
    const t = previous.transaction;
    const way = `To remove the install instead:\n  ${uninstallCommand(o.home)}`;
    if (contract === "unknown") throw new Error(`operation contract changed: this installer does not recognise the unfinished ${t.operation}. ${way}`);
    if (contract === "previous") {
      // Same operation, this installer's steps. Claude's are safe to run again from the start.
      t.steps = transactionSteps(previous.harness!, t, paths).map(stepIdentity);
      t.completed = []; delete t.pending;
    } else if (t.pending !== undefined) throw new Error(`interrupted host step has an unknown outcome; keep sources and checkpoint, reconcile that canonical step with the host before retrying. ${way}`);
    if (!o.register || o.uninstall !== (t.operation === "remove") || (o.profile && o.profile !== t.target)) throw new Error(`unfinished ${t.operation}: keep the artifact; retry --register${t.operation === "remove" ? " --uninstall" : ` --profile ${t.target}`} to resume the exact operation before requesting another operation; ${way}`);
    // A previous-installer checkpoint is restaged, so the folder gets this installer too.
    if (t.staged && t.operation !== "remove" && !(contract === "previous" && o.source)) {
      checkpoint(o.home, previous);
      const ran = completedSteps(o.home, previous);
      finish(o.home, previous);
      const h = HARNESS_PATHS.find(candidate => candidate.id === previous.harness)!;
      const paths = pathsFor(o.home);
      if (o.quiet) {
        console.log(`${paths.pluginDir}\n${paths.marketplaceDir}`);
        return;
      }
      console.log(renderInstallEpilogue({
        profile: t.target,
        previous: t.previousProfile,
        found: [h.id],
        ran: { [h.id]: ran },
        paths: { ...paths, installHome: o.home, uninstall: join(o.home, process.platform === "win32" ? "uninstall.ps1" : "uninstall.sh") },
      }));
      return;
    }
  }
  if (o.uninstall) {
    if (!existsSync(o.home)) { console.log(`Skill Heaven Agent Plugin is not installed at ${o.home}`); return; }
    if ((previous?.registered || previous?.incomplete) && !o.register) throw new Error("registered installation: use --uninstall --register to remove installer-owned host registrations first");
    if (o.register && previous?.harness && (previous.registered || previous.incomplete)) {
      const h = HARNESS_PATHS.find(h => h.id === previous.harness)!;
      if (abandoning) abandon(h, previous, paths);
      else {
      if (!previous.transaction) {
        const t: Transaction = { operation: "remove", previousProfile: previous.profile, target: previous.profile, steps: [], completed: [], staged: true };
        t.steps = transactionSteps(h.id, t, paths).map(stepIdentity);
        previous.transaction = t; previous.incomplete = true; saveReceipt(o.home, previous);
      }
      checkpoint(o.home, previous);
      }
      removeMarketplace(h, previous, paths);
    }
    rmSync(o.home, { recursive: true, force: true });
    console.log(`Removed the local Skill Heaven Agent Plugin artifact from ${o.home}`);
    if (unconfirmed.length) {
      const name = HARNESS_PATHS.find(h => h.id === previous!.harness)!.name;
      throw new Error(`could not confirm that ${name} removed what these commands remove. If ${name} still lists it, run:\n  ${unconfirmed.join("\n  ")}`);
    }
    console.log(previous?.registered || abandoning ? "Installer-managed host registrations were removed. Other client-managed copies are untouched." : "Client-managed plugin copies and registrations were not removed.");
    return;
  }
  const profile = o.profile ?? previous?.transaction?.target ?? previous?.profile ?? "core";
  const harness = o.harness ?? previous?.harness ?? null;
  const h = harness === null ? null : HARNESS_PATHS.find(h => h.id === harness)!;
  if (profile === "full" && (!h || h.consolePiece === null)) throw new Error(h?.fullBlocked ?? "Core + Console requires --harness claude|pi|codex|hermes|grok|agy");
  if (o.register && (!h || h.id === "other")) throw new Error("--register requires one known harness; an unknown client owns its own registration");
  if (previous?.harness && previous.harness !== harness && (previous.registered || previous.incomplete)) throw new Error("uninstall the registered harness before changing --harness");
  if (previous?.registered && previous.profile !== profile && !o.register) throw new Error("registered profile switch requires --register to change only the installer-owned console registration");
  if (!o.source) throw new Error("install requires an extracted --source archive");
  const source = resolve(o.source);
  for (const file of ["plugin.json", "mcp.json", "skills/summon/SKILL.md", "mcp/skill-summon.mjs"]) required(join(source, "plugins", "skill-heaven", file));
  required(join(source, "scripts", "install-profile.mjs"));
  required(join(source, ".claude-plugin", "marketplace.json"));
  if (profile === "full") required(join(source, "plugins", consoleSource(h!)));
  mkdirSync(dirname(o.home), { recursive: true });
  const work = mkdtempSync(join(dirname(o.home), ".gaia-skill-heaven-agent-plugin."));
  const next = join(work, "install"), old = join(work, "old");
  let ran: RanStep[] | undefined;
  try {
    const staged = pathsFor(next); mkdirSync(join(next, "marketplace", "plugins"), { recursive: true });
    cpSync(join(source, "plugins", "skill-heaven"), staged.pluginDir, { recursive: true });
    if (profile === "full") cpSync(join(source, "plugins", consoleSource(h!)), staged.consoleDir, { recursive: true });
    const market = JSON.parse(readFileSync(join(source, ".claude-plugin", "marketplace.json"), "utf8"));
    market.plugins = market.plugins.filter((p: { source: string }) => p.source === "./plugins/skill-heaven" || (profile === "full" && p.source === "./plugins/skill-heaven-console"));
    if (market.plugins.length !== (profile === "full" ? 2 : 1)) throw new Error("could not write the local marketplace manifest");
    mkdirSync(join(next, "marketplace", ".claude-plugin"));
    writeFileSync(join(next, "marketplace", ".claude-plugin", "marketplace.json"), JSON.stringify(market, null, 2) + "\n");
    // Commit the marketplace payload before nested repositories exist: local
    // marketplace clones need real files, not gitlinks to standalone pieces.
    const emptyConfig = join(work, "empty.gitconfig"); writeFileSync(emptyConfig, "");
    const emptyHooks = join(work, "empty-hooks"); mkdirSync(emptyHooks, { recursive: true });
    gitRepository(staged.marketplaceDir, emptyConfig, emptyHooks);
    gitRepository(staged.pluginDir, emptyConfig, emptyHooks); if (profile === "full") gitRepository(staged.consoleDir, emptyConfig, emptyHooks);
    cpSync(join(source, "scripts", "install-profile.mjs"), join(next, "install-profile.mjs"));
    writeFileSync(join(next, MARKER), "skill-heaven/install@1\n"); uninstallScripts(next);
    const consoleParked = profile === "core" && (previous?.consoleParked || (o.register && previous?.profile === "full" && h?.consolePiece?.park !== undefined));
    const priorMarketplace = previous?.priorMarketplace ?? (o.register && h && !previous?.registered && !previous?.transaction ? replacedSource(h, paths) : undefined);
    const receipt: Receipt = { schema: "skill-heaven/install@1", profile, harness, registered: previous?.registered ?? false, incomplete: false, ...(consoleParked ? { consoleParked } : {}), ...(priorMarketplace ? { priorMarketplace } : {}) };
    if (o.register && h) {
      const t: Transaction = previous?.transaction ?? {
        operation: !previous?.registered ? "register" : previous.profile === profile ? "update" : "switch",
        previousProfile: previous?.registered ? previous.profile : null, target: profile,
        steps: [], completed: [], staged: true,
      };
      if (!previous?.transaction) t.steps = transactionSteps(h.id, t, paths).map(stepIdentity);
      receipt.transaction = t; receipt.incomplete = true;
      if (t.operation === "switch" && profile === "core") {
        // Checkpoint removal while the console source/helper is still present.
        // A failed stage/rename leaves this recoverable receipt at the old home.
        t.staged = false; previous!.transaction = t; previous!.incomplete = true;
        saveReceipt(o.home, previous!); checkpoint(o.home, previous!);
      }
      receipt.transaction = { ...t, staged: true };
    }
    saveReceipt(next, receipt);
    if (existsSync(o.home)) renameSync(o.home, old);
    try { renameSync(next, o.home); } catch (e) {
      if (existsSync(old)) {
        try { renameSync(old, o.home); }
        catch { throw new Error(`could not restore the previous artifact; it is preserved at ${old}; restore it to ${o.home} before retrying`); }
      }
      throw e;
    }
    if (o.register && h) {
      checkpoint(o.home, receipt);
      ran = completedSteps(o.home, receipt);
      finish(o.home, receipt);
    }
    if (o.quiet) console.log(`${paths.pluginDir}\n${paths.marketplaceDir}`);
    else {
      const found = h?.bin ? [h.id] : HARNESS_PATHS.filter(x => x.bin && onPath(x.bin)).map(x => x.id);
      console.log(renderInstallEpilogue({ profile, previous: previous?.profile ?? null, found, ...(ran === undefined ? {} : { ran: { [h!.id]: ran } }), paths: { ...paths, installHome: o.home, uninstall: join(o.home, process.platform === "win32" ? "uninstall.ps1" : "uninstall.sh") } }));
      if (o.register) console.log(`Registered ${profile} for ${h!.name} using its own plugin manager. Restart the harness (Pi: /reload).`);
      else console.log("Artifact staged only. Run the printed registration/removal commands; cached client copies do not refresh automatically.");
    }
  } finally {
    // Never delete the only remaining source/helper when restoration failed.
    if (!(existsSync(old) && !existsSync(o.home))) rmSync(work, { recursive: true, force: true });
  }
}
function onPath(bin: string): boolean {
  const separator = process.platform === "win32" ? ";" : ":";
  return (process.env.PATH ?? "").split(separator).some(dir => [bin, ...(process.platform === "win32" ? [bin + ".exe", bin + ".cmd"] : [])].some(name => existsSync(join(dir, name))));
}
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try { install(parseOptions(process.argv.slice(2))); } catch (e) { console.error(`skill-heaven-agent-plugin-install: ${e instanceof Error ? e.message : "installation failed"}`); process.exitCode = 1; }
}
