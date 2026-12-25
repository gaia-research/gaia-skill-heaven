// scripts/install.mjs: prune to current + previous; uninstall keeps the ledger.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readlinkSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const script = join(__dirname, "..", "scripts", "install.mjs");

describe("install.mjs", () => {
  it.skipIf(process.platform === "win32")("switches current, keeps the previous release, prunes the rest, and uninstall keeps the ledger", () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "czb-inst-")));
    const home = join(root, "share");
    const bin = join(root, "bin");
    for (const r of ["aaa", "bbb"]) mkdirSync(join(home, "releases", r), { recursive: true });
    symlinkSync(join(home, "releases", "bbb"), join(home, "current"));
    mkdirSync(join(home, "ledger"));
    writeFileSync(join(home, "ledger", "receipts.jsonl"), "");
    const env = { ...process.env, CLAUDE_ZERO_BENCH_HOME: home, CLAUDE_ZERO_BENCH_BIN_DIR: bin };
    const res = spawnSync(process.execPath, [script, "--allow-dirty"], { env, encoding: "utf-8" });
    expect(res.status, res.stderr).toBe(0);
    const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: __dirname, encoding: "utf-8" }).trim();
    expect(readlinkSync(join(home, "current"))).toBe(join(home, "releases", head));
    expect(readlinkSync(join(home, "previous"))).toBe(join(home, "releases", "bbb"));
    expect(existsSync(join(home, "releases", "aaa"))).toBe(false);
    expect(existsSync(join(home, "releases", "bbb"))).toBe(true);
    const un = spawnSync("/bin/sh", [join(home, "uninstall.sh")], { encoding: "utf-8" });
    expect(un.status).toBe(0);
    expect(existsSync(join(home, "releases"))).toBe(false);
    expect(existsSync(join(bin, "claude-zero-bench"))).toBe(false);
    expect(existsSync(join(home, "ledger", "receipts.jsonl"))).toBe(true);
  }, 120_000);
});
