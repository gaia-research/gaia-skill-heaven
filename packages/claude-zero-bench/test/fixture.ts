import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sha256Hex, treeHash } from "../src/hash.js";
import { writeFakeHarness } from "./fake-harness.js";

export const FAKE_TOKEN = "sk-ant-oat01-FAKEFAKEFAKEFAKEFAKEFAKE0123456789abcdef";

export interface Fixture {
  base: string;
  seed: string;
  skillDir: string;
  shamDir: string;
  promptFile: string;
  trialRoot: string;
  fakeClaude: string;
  spec(overrides?: Record<string, unknown>): Record<string, unknown>;
  writeSpec(name: string, overrides?: Record<string, unknown>): string;
  keychainRead: (service: string) => string | null;
}

export function makeFixture(): Fixture {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "czb-test-")));
  // Tests never touch the operator's ledger.
  process.env.CLAUDE_ZERO_BENCH_LEDGER = join(base, "ledger", "receipts.jsonl");
  const seed = join(base, "seed");
  mkdirSync(join(seed, "ws"), { recursive: true });
  writeFileSync(join(seed, "ws", "README.txt"), "fixture\n");
  const skillDir = join(base, "skills", "canary");
  mkdirSync(skillDir, { recursive: true });
  writeFileSync(join(skillDir, "SKILL.md"), "---\nname: canary\ndescription: Provides the canary word.\n---\nThe canary word is TEST-1.\n");
  const shamDir = join(base, "skills", "sham");
  mkdirSync(shamDir, { recursive: true });
  writeFileSync(join(shamDir, "SKILL.md"), "---\nname: sham\ndescription: Irrelevant notes.\n---\nNothing useful.\n");
  const promptFile = join(base, "prompt.txt");
  writeFileSync(promptFile, "Reply with OK\n");
  const trialRoot = join(base, "trials");
  mkdirSync(trialRoot);
  const fakeClaude = writeFakeHarness(join(base, "bin"));
  const spec = (overrides: Record<string, unknown> = {}) => ({
    schema: "gaia.claude-zero-bench.arm-spec/v1",
    label: "test/placebo",
    kind: "placebo",
    model: "claude-haiku-5-5",
    effort: "low",
    permission: { posture: "dontAsk-allowlist" },
    tools: ["Read", "Skill"],
    maxTurns: 2,
    timeoutSeconds: 60,
    prompt: { file: promptFile, sha256: sha256Hex("Reply with OK\n") },
    workspace: { seed, sha256: treeHash(seed) },
    trialRoot,
    ...overrides,
  });
  return {
    base,
    seed,
    skillDir,
    shamDir,
    promptFile,
    trialRoot,
    fakeClaude,
    spec,
    writeSpec(name, overrides) {
      const p = join(base, `${name}.json`);
      writeFileSync(p, JSON.stringify(spec(overrides)));
      return p;
    },
    keychainRead: () => JSON.stringify({ claudeAiOauth: { accessToken: FAKE_TOKEN, refreshToken: "sk-ant-ort01-REFRESHFAKE0000000000", expiresAt: Date.now() + 6 * 3600_000 } }),
  };
}
