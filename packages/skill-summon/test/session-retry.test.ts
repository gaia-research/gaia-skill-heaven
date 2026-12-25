import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fs = vi.hoisted(() => ({
  mkdtemp: vi.fn<(prefix: string) => Promise<string>>(),
  open: vi.fn<typeof import("node:fs/promises").open>(),
}));
vi.mock("node:fs/promises", async (importOriginal) => ({ ...(await importOriginal<object>()), ...fs }));

const watch = vi.hoisted(() => ({ gone: false }));
vi.mock("../src/summon/watch-folder.js", async (importOriginal) => {
  const { watchFolder } = await importOriginal<typeof import("../src/summon/watch-folder.js")>();
  return { watchFolder: (folder: string) => (watch.gone ? () => true : watchFolder(folder)) };
});

import { createSkillSummonMcpServer, GaiaService, InMemoryGaiaRegistrySource } from "../src/index.js";

const actual = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
const service = new GaiaService(new InMemoryGaiaRegistrySource({
  generic: { generatedAt: "2026-07-16T00:00:00Z", skills: [] },
  named: { generatedAt: "2026-07-16", buckets: {} },
}));
const folders: string[] = [];
let temporary: string;
let client: Client;

beforeEach(async () => {
  fs.mkdtemp.mockReset().mockImplementation((prefix) => actual.mkdtemp(prefix));
  fs.open.mockReset().mockImplementation(actual.open);
  const parent = await mkdtemp(path.join(tmpdir(), "session-retry-"));
  folders.push(parent);
  temporary = path.join(parent, "temporary");
  for (const name of ["TMPDIR", "TEMP", "TMP"]) vi.stubEnv(name, temporary);
  for (const name of ["SKILL_SUMMON_SESSION", "CLAUDE_CODE_SESSION_ID"]) vi.stubEnv(name, undefined);
  fs.mkdtemp.mockClear();
  const [mine, its] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "session-retry-test", version: "1.0.0" });
  await Promise.all([createSkillSummonMcpServer({ service }).connect(its), client.connect(mine)]);
});

afterEach(async () => {
  await client.close();
  vi.unstubAllEnvs();
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true, maxRetries: 5 })));
});

const sessions = async () => (await readdir(temporary)).filter((name) => name.startsWith("skill-summon-session-"));

// #409: one failed start of the session stayed failed until the harness started the server again.
describe.each([
  ["summon", { query: "anything" }],
  ["campaign", { op: "status" }],
])("a session that cannot be opened (%s)", (name, args) => {
  const call = async () => (await client.callTool({ name, arguments: args })) as CallToolResult;
  const together = () => Promise.all([call(), call(), call(), call()]);

  it("is tried again by the next call, once for calls at the same time, with the reason each time", async () => {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      for (const result of await together()) {
        expect(result.isError).toBe(true);
        expect(JSON.stringify(result.content)).toMatch(/The temp folder .* is not there, so no session can be started/u);
      }
      expect(fs.mkdtemp).toHaveBeenCalledTimes(attempt);
    }
    await mkdir(temporary);
    for (const result of await together()) expect(result.isError).toBeFalsy();
    expect((await call()).isError).toBeFalsy();
    expect(fs.mkdtemp).toHaveBeenCalledTimes(4);
    expect(await sessions()).toHaveLength(1);
  });

  it("is given up after 3 times when its folder goes each time, and works when that stops", async () => {
    await mkdir(temporary);
    watch.gone = true;
    try {
      expect(JSON.stringify((await call()).content)).toContain("its folder was removed or replaced 3 times in a row");
      expect(fs.mkdtemp).toHaveBeenCalledTimes(3);
    } finally {
      watch.gone = false;
    }
    expect((await call()).isError).toBeFalsy();
  });

  it("leaves no folder behind when it fails after making one", async () => {
    await mkdir(temporary);
    await writeFile(path.join(temporary, "other"), "");
    fs.open.mockRejectedValue(Object.assign(new Error("ENOSPC: no space left on device, open"), { code: "ENOSPC" }));
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      expect(JSON.stringify((await call()).content)).toContain("ENOSPC: no space left on device");
      expect(fs.mkdtemp).toHaveBeenCalledTimes(attempt);
      expect(await sessions()).toEqual([]);
    }
    fs.open.mockImplementation(actual.open);
    expect((await call()).isError).toBeFalsy();
    expect(await sessions()).toHaveLength(1);
  });
});
