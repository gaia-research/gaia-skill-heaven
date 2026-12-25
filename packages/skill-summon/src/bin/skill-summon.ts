#!/usr/bin/env node

import {
  arborCompositionLines,
  arborPublicationLines,
  arborSubjectLines,
  type DecisionMode,
} from "skill-zero";

import { createConfiguredService } from "../configured-service.js";
import type { TrustFields } from "../domain/types.js";
import {
  findSession,
  listSessions,
  namedSession,
  reapSessions,
  resolveSession,
  type SummonSession,
} from "../summon/session.js";
import { summon } from "../summon/summon.js";
import { displayTrustFields } from "../trust.js";

const LABEL_WIDTH = 8;

const USAGE = `Usage:
  skill-summon summon "<intent>" [--count N] [--source <url|owner/repo>] [--preview] [--decision <classic|jev|compare>] [--card | --json]
  skill-summon list [--json]
  skill-summon sessions [--json]
  skill-summon attach <session-id|name|root> [--json]
  skill-summon path [--json]
  skill-summon close [--json]
  skill-summon gc [--dry-run] [--json]

Optional evidence (off by default):
  SKILL_SUMMON_INSTALLABILITY=<local-json-path|file-url|http(s)-url>
  Explicit HTTP(S) opts into one projection fetch per summon. Failures stay unknown.
`;

class UsageError extends Error {
  override readonly name = "UsageError";
}

type ParsedArgs = {
  command: string;
  query: string | undefined;
  limit: number | undefined;
  json: boolean;
  card: boolean;
  dryRun: boolean;
  source: string | undefined;
  preview: boolean;
  decision: DecisionMode | undefined;
};

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  switch (args.command) {
    case "summon":
      await runSummon(args);
      return;
    case "list":
      await runList(args);
      return;
    case "sessions":
      await runSessions(args);
      return;
    case "attach":
      await runAttach(args);
      return;
    case "path":
      await runPath(args);
      return;
    case "close":
      await runClose(args);
      return;
    case "gc":
      await runGc(args);
      return;
    default:
      throw new UsageError(`Unknown command: ${args.command}\n\n${USAGE}`);
  }
}

async function runSummon(args: ParsedArgs): Promise<void> {
  if (!args.query) {
    throw new UsageError(`summon requires a query.\n\n${USAGE}`);
  }
  const service = createConfiguredService();
  const session = await sessionToUse();

  const outcome = await summon(service, session, {
    query: args.query,
    limit: args.limit,
    ...(args.source === undefined ? {} : { source: args.source }),
    ...(args.preview ? { preview: true } : {}),
    ...(args.decision === undefined ? {} : { decision: args.decision }),
  });

  if (outcome.sourceNote !== undefined) process.stderr.write(`skill-summon: ${outcome.sourceNote}\n`);
  if (!args.json) {
    process.stdout.write(`${outcome.ranking.disclosure}\n`);
    process.stdout.write(`${arborCompositionLines(outcome.composition).join("\n")}\n`);
  }
  if (args.json) {
    writeJson(outcome);
  } else if (args.card) {
    // SPEC INV-13: the publication-level half of the disclosure — which
    // behavioral projection was available at all, and pinned to what.
    process.stdout.write(`${arborPublicationLines(outcome.arbor, outcome.arbor.identity).join("\n")}\n\n`);
    process.stdout.write(`${outcome.cards.join("\n\n")}\n`);
  } else {
    process.stdout.write(`${arborPublicationLines(outcome.arbor, outcome.arbor.identity).join("\n")}\n`);
    for (const preview of outcome.previewed) {
      process.stdout.write(
        `  preview   ${preview.id}  score ${preview.retrieval.score.toFixed(2)} · margin ${preview.retrieval.margin.toFixed(2)} · ${preview.retrieval.matchKind}\n`,
      );
      // A preview installs nothing, so its card is never printed — the lens
      // disclosure has to ride the preview line itself or it is lost.
      for (const line of arborSubjectLines(preview.arbor)) {
        process.stdout.write(`  ${line.trimStart()}\n`);
      }
    }
    for (const result of outcome.summoned) {
      printSkillLine("summoned", result.id, mergedTrust(result), result.path, {
        totalSeconds: result.totalSeconds,
        cacheState: result.cacheState,
      });
    }
    for (const suite of outcome.suites) {
      const label = suite.ok ? "suite" : "suite!";
      process.stdout.write(
        `  ${label.padEnd(LABEL_WIDTH)}  ${suite.suiteId}  ${suite.succeededComponents}/${suite.totalComponents} components` +
          (suite.rootHasOwnSource
            ? `, root ${suite.rootInstalled ? "installed" : "failed"}`
            : "") +
          "\n",
      );
      if (!suite.ok) {
        process.stdout.write(
          `            failed: ${suite.failedComponents.join(", ")}\n`,
        );
      }
    }
    process.stdout.write(`  total     ${outcome.totalSeconds.toFixed(3)}s\n`);
  }

  if (outcome.noMatch) {
    // Declining is a result, not a failure to explain away. Print what was
    // close, and what was withheld and why (SPEC §4.2).
    process.stderr.write(
      `skill-summon: no match for "${outcome.query}" in ${outcome.source} (${outcome.noMatch.reason}).\n`,
    );
    for (const candidate of outcome.noMatch.topCandidates) {
      process.stderr.write(
        `  closest ${candidate.id}  score ${candidate.score.toFixed(2)}` +
          (candidate.floor === null ? "" : ` (floor ${candidate.floor.toFixed(2)})`) +
          "\n",
      );
    }
    for (const withheld of outcome.noMatch.filtered.slice(0, 5)) {
      process.stderr.write(`  withheld ${withheld.id}: ${withheld.why}\n`);
    }
    process.stderr.write(`  ${outcome.noMatch.suggestion}\n`);
    // A refusal discloses its lenses too: declining on relevance says nothing
    // about behavior, and the surface must not let that read as a judgement.
    for (const line of arborPublicationLines(outcome.arbor, outcome.arbor.identity)) {
      process.stderr.write(`${line}\n`);
    }
    process.exitCode = 1;
    return;
  }

  if (outcome.summoned.length === 0 && outcome.previewed.length === 0) {
    process.stderr.write(
      `skill-summon: no skill could be summoned for "${outcome.query}".\n`,
    );
    for (const skip of outcome.skipped) {
      process.stderr.write(`  skipped ${skip.id}: ${skip.reason}\n`);
    }
    process.exitCode = 1;
  }
}

async function runList(args: ParsedArgs): Promise<void> {
  const session = (await namedSession()) ?? (await sessionToUse());

  if (args.json) {
    writeJson({ sessionRoot: session.root, skills: session.skills });
    return;
  }

  if (session.skills.length === 0) {
    process.stdout.write("  (no skills summoned in this session)\n");
    return;
  }
  for (const skill of session.skills) {
    printSkillLine("resident", skill.id, mergedTrust(skill), skill.path, {
      totalSeconds: skill.totalSeconds,
      cacheState: skill.cacheState,
    });
  }
}

async function runSessions(args: ParsedArgs): Promise<void> {
  await reapSessions();
  const sessions = await listSessions();
  if (args.json) {
    writeJson({ sessions });
    return;
  }
  if (sessions.length === 0) {
    process.stdout.write("  (no warm sessions)\n");
    return;
  }
  for (const session of sessions) {
    process.stdout.write(
      `  ${session.name}  ${session.skillCount} skill(s)  ${session.skills.join(", ") || "empty"}\n`,
    );
    process.stdout.write(`    -> ${session.root}\n`);
  }
}

async function runAttach(args: ParsedArgs): Promise<void> {
  if (!args.query) {
    throw new UsageError(
      `attach requires a session id, name, or root.\n\n${USAGE}`,
    );
  }
  const session = await findSession(args.query);
  const exportCommand = `export SKILL_SUMMON_SESSION=${shellQuote(session.root)}`;
  if (args.json) {
    writeJson({ session, exportCommand });
  } else {
    process.stdout.write(`${exportCommand}\n`);
  }
}

async function runPath(args: ParsedArgs): Promise<void> {
  const session = await sessionToUse();

  if (args.json) {
    writeJson({ sessionRoot: session.root });
  } else {
    process.stdout.write(`${session.root}\n`);
  }
}

async function runClose(args: ParsedArgs): Promise<void> {
  const existingRoot = process.env.SKILL_SUMMON_SESSION;
  if (!existingRoot) {
    if (args.json) {
      writeJson({ closed: false, reason: "SKILL_SUMMON_SESSION is not set" });
    } else {
      process.stdout.write("  (no active session; nothing to close)\n");
    }
    return;
  }

  // Only ever the named one. When it cannot be closed, nothing is.
  try {
    await (await namedSession())?.close({ unlessInUse: true });
  } catch (error) {
    if (args.json) writeJson({ closed: false, sessionRoot: existingRoot, reason: error instanceof Error ? error.message : String(error) });
    throw error;
  }

  if (args.json) {
    writeJson({ closed: true, sessionRoot: existingRoot });
  } else {
    process.stdout.write(`  closed    ${existingRoot}\n`);
  }
}

async function runGc(args: ParsedArgs): Promise<void> {
  const outcome = await reapSessions({ dryRun: args.dryRun });
  if (args.json) {
    writeJson(outcome);
    return;
  }

  const action = outcome.dryRun ? "would reap" : "reaped";
  for (const candidate of outcome.candidates) {
    process.stdout.write(
      `  ${action.padEnd(LABEL_WIDTH)}  ${candidate.root}  (${formatBytes(candidate.bytes)}, ${candidate.ageHours.toFixed(1)}h old)\n`,
    );
  }
  if (outcome.candidates.length === 0) {
    process.stdout.write(`  (no expired abandoned sessions)\n`);
  }
  process.stdout.write(
    `  protected ${outcome.liveProtected.length} live session(s); ${action} ${outcome.candidates.length}, ${formatBytes(outcome.reclaimedBytes)}\n`,
  );
}

/** The named session. When there is none, or it cannot be used, another one, and stderr says which. */
async function sessionToUse(): Promise<SummonSession> {
  let problem: string | undefined;
  try {
    const named = await namedSession();
    if (named) return named;
  } catch (error) {
    problem = error instanceof Error ? error.message : String(error);
  }
  const { session, created } = await resolveSession({ ignoreNamed: true });
  if (problem !== undefined || created) {
    process.stderr.write(
      `skill-summon: ${problem === undefined ? "no active session; created one." : `${problem}\nskill-summon: using ${session.root} instead.`}\n` +
        `skill-summon: reuse it across commands with: export SKILL_SUMMON_SESSION=${session.root}\n`,
    );
  }
  return session;
}

function printSkillLine(
  label: string,
  id: string,
  trust: TrustFields,
  filePath: string,
  timing: { totalSeconds: number; cacheState: "cold" | "warm" },
): void {
  const prefix = `  ${label.padEnd(LABEL_WIDTH)}  `;
  const renderedTrust = displayTrustFields(trust)
    .map((field) => `${field.label} ${field.value}`)
    .join(" · ");
  const trustSuffix = renderedTrust ? `  ${renderedTrust}` : "";
  process.stdout.write(
    `${prefix}${id}${trustSuffix}  (${timing.totalSeconds.toFixed(3)}s, ${timing.cacheState})\n`,
  );
  process.stdout.write(`${" ".repeat(prefix.length)}-> ${filePath}\n`);
}

function mergedTrust(skill: {
  trust?: TrustFields | undefined;
  level?: string | undefined;
  trustMagnitude?: number | undefined;
}): TrustFields {
  const trust = { ...(skill.trust ?? {}) };
  if (skill.level !== undefined && trust.level === undefined) {
    trust.level = skill.level;
  }
  if (
    skill.trustMagnitude !== undefined &&
    trust.trustMagnitude === undefined
  ) {
    trust.trustMagnitude = skill.trustMagnitude;
  }
  return trust;
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
}

function writeJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function parseArgs(argv: string[]): ParsedArgs {
  const command = argv[0];
  if (!command) {
    throw new UsageError(USAGE);
  }
  const rest = argv.slice(1);
  let limit: number | undefined;
  let json = false;
  let card = false;
  let dryRun = false;
  let source: string | undefined;
  let preview = false;
  let decision: DecisionMode | undefined;
  const positionals: string[] = [];

  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === undefined) continue;
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg === "--card") {
      card = true;
      continue;
    }
    if (arg === "--dry-run") {
      dryRun = true;
      continue;
    }
    if (arg === "--count" || arg === "--limit") {
      const value = rest[i + 1];
      if (value === undefined) {
        throw new UsageError(`${arg} requires a value.`);
      }
      limit = parseCount(value);
      i++;
      continue;
    }
    if (arg.startsWith("--count=")) {
      limit = parseCount(arg.slice("--count=".length));
      continue;
    }
    if (arg.startsWith("--limit=")) {
      limit = parseCount(arg.slice("--limit=".length));
      continue;
    }
    if (arg === "--source") {
      const value = rest[i + 1];
      if (value === undefined) throw new UsageError("--source requires a value.");
      source = value;
      i++;
      continue;
    }
    if (arg.startsWith("--source=")) {
      source = arg.slice("--source=".length);
      continue;
    }
    if (arg === "--preview") {
      preview = true;
      continue;
    }
    if (arg === "--decision") {
      const value = rest[i + 1];
      if (value === undefined) throw new UsageError("--decision requires a value.");
      if (value !== "classic" && value !== "jev" && value !== "compare") {
        throw new UsageError(`--decision must be one of: classic, jev, compare, got: ${value}`);
      }
      decision = value;
      i++;
      continue;
    }
    if (arg.startsWith("--decision=")) {
      const value = arg.slice("--decision=".length);
      if (value !== "classic" && value !== "jev" && value !== "compare") {
        throw new UsageError(`--decision must be one of: classic, jev, compare, got: ${value}`);
      }
      decision = value;
      continue;
    }
    if (arg.startsWith("-")) {
      throw new UsageError(`Unknown flag: ${arg}\n\n${USAGE}`);
    }
    positionals.push(arg);
  }

  if (dryRun && command !== "gc") {
    throw new UsageError("--dry-run is only valid with gc.");
  }
  if (card && command !== "summon") {
    throw new UsageError("--card is only valid with summon.");
  }
  if (limit !== undefined && command !== "summon") {
    throw new UsageError("--count is only valid with summon.");
  }
  if (source !== undefined && command !== "summon") {
    throw new UsageError("--source is only valid with summon.");
  }
  if (preview && command !== "summon") {
    throw new UsageError("--preview is only valid with summon.");
  }
  if (decision !== undefined && command !== "summon") {
    throw new UsageError("--decision is only valid with summon.");
  }
  if (card && json) {
    throw new UsageError("--card and --json cannot be used together.");
  }

  return { command, query: positionals[0], limit, json, card, dryRun, source, preview, decision };
}

function parseCount(value: string): number {
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1) {
    throw new UsageError(`--count must be a positive integer, got: ${value}`);
  }
  return limit;
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`skill-summon: ${message}\n`);
  process.exitCode = 1;
});
