#!/usr/bin/env node

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { createConfiguredService } from "../configured-service.js";
import { sourceNote } from "../data/configured-source.js";
import { createSkillSummonMcpServer } from "../mcp/server.js";
import { startSessionReaper } from "../summon/background-reap.js";
import { reattachableSessionRoots } from "../summon/session.js";
import { zeroCutFromEnv } from "../zero-cut.js";

async function main(): Promise<void> {
  const service = createConfiguredService();
  const note = sourceNote();
  if (note) process.stderr.write(`skill-summon-mcp: ${note}\n`);
  const server = createSkillSummonMcpServer({ service, zeroCut: zeroCutFromEnv() });
  const transport = new StdioServerTransport();

  // Expired session roots are reaped off the request path (once now, then
  // hourly); live PIDs and paused campaigns are kept by reapSessions itself.
  // reapSessions spares the root any resumed conversation would reattach
  // (INDEXED_SESSION_RETENTION_HOURS); the SKILL_SUMMON_SESSION root this
  // process was told to reuse is excluded here as well.
  const reaper = startSessionReaper({
    excludeRoots: () => reattachableSessionRoots(),
  });

  const shutdown = async (): Promise<void> => {
    reaper.stop();
    await server.close();
  };
  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());

  await server.connect(transport);
}

main().catch((error: unknown) => {
  const message =
    error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.stderr.write(`skill-summon-mcp failed: ${message}\n`);
  process.exitCode = 1;
});
