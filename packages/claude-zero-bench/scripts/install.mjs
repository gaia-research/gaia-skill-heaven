#!/usr/bin/env node
// Install claude-zero-bench as a real executable on this machine, from a
// COMMITTED tree (never a dirty worktree), into its own directory. It never
// touches the customer claude-zero install (~/.local/share/gaia-skill-heaven).
//
//   node packages/claude-zero-bench/scripts/install.mjs            install HEAD
//   node packages/claude-zero-bench/scripts/install.mjs --uninstall
//
// Layout:
//   ~/.local/share/claude-zero-bench/releases/<commit>/   git archive + runtime node_modules closure + RELEASE.json
//   ~/.local/share/claude-zero-bench/current -> releases/<commit>
//   ~/.local/share/claude-zero-bench/previous -> releases/<commit before this install>
//   ~/.local/share/claude-zero-bench/ledger/receipts.jsonl   append-only receipt ledger (written by launches;
//                                                             never pruned or removed by install/uninstall)
//   ~/.local/share/claude-zero-bench/uninstall.sh
//
// Each install prunes releases other than `current` and `previous`.
//   ~/.local/bin/claude-zero-bench -> ~/.local/share/claude-zero-bench/current/packages/claude-zero-bench/bin/claude-zero-bench.mjs
//
// Override locations with CLAUDE_ZERO_BENCH_HOME and CLAUDE_ZERO_BENCH_BIN_DIR.

import { execFileSync } from "node:child_process";
import { appendFileSync, chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = process.env.CLAUDE_ZERO_BENCH_HOME ?? join(homedir(), ".local", "share", "claude-zero-bench");
const BIN_DIR = process.env.CLAUDE_ZERO_BENCH_BIN_DIR ?? join(homedir(), ".local", "bin");
const LINK = join(BIN_DIR, "claude-zero-bench");
const REL_BIN = join("packages", "claude-zero-bench", "bin", "claude-zero-bench.mjs");
/** @param {string} m */
const log = (m) => {
  console.log(`claude-zero-bench install: ${m}`);
  mkdirSync(ROOT, { recursive: true });
  appendFileSync(join(ROOT, "INSTALL-LOG"), `${new Date().toISOString()} ${m}\n`);
};

const UNINSTALL = `#!/bin/sh
# Remove claude-zero-bench completely (written by scripts/install.mjs).
set -eu
LINK='${LINK}'
ROOT='${ROOT}'
if [ -L "$LINK" ] && case "$(readlink "$LINK")" in "$ROOT"/*) true;; *) false;; esac; then rm -f "$LINK"; echo "removed $LINK"; fi
rm -rf "$ROOT/releases" "$ROOT/current" "$ROOT/previous" "$ROOT/INSTALL-LOG" "$ROOT/uninstall.sh"
echo "removed the releases under $ROOT"
if [ -d "$ROOT/ledger" ]; then echo "kept the receipt ledger $ROOT/ledger (append-only; receipts verify against it). Remove it by hand only if no receipt needs verifying."; else rmdir "$ROOT" 2>/dev/null || true; fi
`;

if (process.argv.includes("--uninstall")) {
  execFileSync("/bin/sh", ["-c", UNINSTALL], { stdio: "inherit" });
  process.exit(0);
}

const here = dirname(fileURLToPath(import.meta.url));
const repo = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: here, encoding: "utf-8" }).trim();
const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf-8" }).trim();
const dirty = execFileSync("git", ["status", "--porcelain", "--", "packages/claude-zero-bench", "packages/core", "packages/claude-zero", "package.json", "package-lock.json"], { cwd: repo, encoding: "utf-8" }).trim();
if (dirty && !process.argv.includes("--allow-dirty")) {
  console.error(`refusing to install: uncommitted changes in the launcher's sources:\n${dirty}\nCommit first (receipts must name a real commit).`);
  process.exit(1);
}

// Refuse to clobber a bin that is not ours.
if (existsSync(LINK) || (() => { try { lstatSync(LINK); return true; } catch { return false; } })()) {
  const st = lstatSync(LINK);
  if (!st.isSymbolicLink() || !readlinkSync(LINK).startsWith(ROOT)) {
    console.error(`refusing to install: ${LINK} exists and is not a claude-zero-bench link`);
    process.exit(1);
  }
}

const release = join(ROOT, "releases", commit);
const stage = `${release}.stage-${process.pid}`;
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
execFileSync("/bin/sh", ["-c", `git -C '${repo}' archive --format=tar HEAD | tar -x -C '${stage}'`]);

// Runtime dependency closure, resolved through the repo's installed node_modules.
/** @type {Set<string>} */
const seen = new Set();
/** @param {string} name @param {string} fromDir @returns {string | null} */
const resolveDir = (name, fromDir) => {
  for (let d = fromDir; ; d = dirname(d)) {
    const cand = join(d, "node_modules", name);
    if (existsSync(join(cand, "package.json"))) return cand;
    if (d === repo || d === dirname(d)) return null;
  }
};
/** @param {string} pkgDir */
const visit = (pkgDir) => {
  const pj = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf-8"));
  for (const dep of Object.keys({ ...(pj.dependencies ?? {}), ...(pj.optionalDependencies ?? {}) })) {
    const d = resolveDir(dep, pkgDir);
    if (!d || seen.has(d)) continue;
    seen.add(d);
    visit(d);
  }
};
for (const p of ["packages/claude-zero-bench", "packages/core", "packages/claude-zero"]) visit(join(repo, p));
for (const d of seen) {
  const rel = d.slice(repo.length + 1);
  const isLink = lstatSync(d).isSymbolicLink();
  mkdirSync(dirname(join(stage, rel)), { recursive: true });
  if (isLink) symlinkSync(readlinkSync(d), join(stage, rel)); // workspace link, e.g. ../packages/core
  else cpSync(d, join(stage, rel), { recursive: true, verbatimSymlinks: true });
}
writeFileSync(join(stage, "RELEASE.json"), `${JSON.stringify({ name: "claude-zero-bench", gitCommit: commit, gitDirty: Boolean(dirty), installedAt: new Date().toISOString(), sourceRepo: repo, runtimeModules: [...seen].map((d) => d.slice(repo.length + 1)).sort() }, null, 2)}\n`);
rmSync(release, { recursive: true, force: true });
renameSync(stage, release);

const current = join(ROOT, "current");
const previousLink = join(ROOT, "previous");
/** @param {string} p @returns {string | null} */
const target = (p) => {
  try {
    return readlinkSync(p);
  } catch {
    return null;
  }
};
const before = target(current);
/** @param {string} link @param {string} to */
const swap = (link, to) => {
  const tmp = `${link}.new-${process.pid}`;
  rmSync(tmp, { force: true });
  symlinkSync(to, tmp);
  renameSync(tmp, link);
};
swap(current, release);
const previous = before && before !== release ? before : target(previousLink);
if (previous && previous !== release && existsSync(previous)) swap(previousLink, previous);
// Prune: keep current and previous only.
const keep = new Set([release, previous].filter(Boolean));
const pruned = [];
for (const name of readdirSync(join(ROOT, "releases"))) {
  const dir = join(ROOT, "releases", name);
  if (keep.has(dir) || name.includes(".stage-")) continue;
  rmSync(dir, { recursive: true, force: true });
  pruned.push(name.slice(0, 12));
}
writeFileSync(join(ROOT, "uninstall.sh"), UNINSTALL);
chmodSync(join(ROOT, "uninstall.sh"), 0o755);
mkdirSync(BIN_DIR, { recursive: true });
try {
  unlinkSync(LINK);
} catch {}
symlinkSync(join(current, REL_BIN), LINK);
log(`installed ${commit.slice(0, 12)} -> ${release}; ${LINK} -> ${join(current, REL_BIN)}; modules: ${seen.size}; previous: ${previous ? previous.split("/").pop()?.slice(0, 12) : "none"}; pruned: ${pruned.join(", ") || "none"}`);
console.log(`uninstall: ${join(ROOT, "uninstall.sh")}`);
