// The disposable per-trial directory.
//
//   <trialRoot>/<opaque>/          the ONLY tree the confined process may write/read
//     ws/                          agent cwd (from seed/ws)
//     shimbin/                     optional, from seed (documented test shims; prepended to PATH)
//     <other seed entries>/        e.g. origin.git, copied as siblings of ws/
//     home/  cfg/  tmp/  sess/     launcher-owned: HOME, CLAUDE_CONFIG_DIR, TMPDIR, core $SESSION
//   <trialRoot>/<opaque>.out/      launcher-owned artifacts (stream, stderr, profile, receipt);
//                                  OUTSIDE the confined tree, so the agent cannot read the receipt
//
// <opaque> is 12 random hex characters, never derived from the arm, model or
// skills: Claude Code puts the cwd in the system prompt, so a revealing path
// would tell the agent which arm it is in. Nothing that names the arm is
// written inside <opaque>/ — the receipt is written to <opaque>.out/.

import { randomBytes } from "node:crypto";
import { accessSync, constants, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { treeHash } from "./hash.js";
import { refuse } from "./refusal.js";

export const RESERVED_TOP = ["home", "cfg", "tmp", "sess"] as const;

/** Files/dirs that inject instructions, skills, hooks, MCP servers or plugins
 * into a Claude Code session when present in the cwd or any ancestor. */
export const CONTAMINANT_NAMES = [".claude", "CLAUDE.md", "CLAUDE.local.md", "AGENTS.md", ".mcp.json", ".claude-plugin"] as const;

export interface TrialPaths {
  opaqueId: string;
  root: string;
  dir: string;
  ws: string;
  shimbin: string | null;
  home: string;
  cfg: string;
  tmp: string;
  sess: string;
  out: string;
}

export function checkTrialRoot(root: string): string {
  let st;
  try {
    st = statSync(root);
  } catch {
    refuse("TRIAL_ROOT_UNUSABLE", `trialRoot ${root} does not exist (create it first; the launcher does not create roots)`);
  }
  if (!st.isDirectory()) refuse("TRIAL_ROOT_UNUSABLE", `trialRoot ${root} is not a directory`);
  try {
    accessSync(root, constants.W_OK | constants.X_OK);
  } catch {
    refuse("TRIAL_ROOT_UNUSABLE", `trialRoot ${root} is not writable`);
  }
  return realpathSync(root);
}

/** Static seed scan: layout plus contaminants anywhere in the tree. */
export function scanSeed(seed: string): { contaminants: string[]; topLevel: string[] } {
  if (!existsSync(seed) || !statSync(seed).isDirectory()) refuse("SEED_LAYOUT", `workspace.seed ${seed} is not a directory`);
  if (!existsSync(join(seed, "ws")) || !statSync(join(seed, "ws")).isDirectory()) {
    refuse("SEED_LAYOUT", `workspace.seed must contain a ws/ directory (it becomes the agent's cwd): ${seed}`);
  }
  const topLevel = readdirSync(seed).sort();
  for (const t of topLevel) {
    if ((RESERVED_TOP as readonly string[]).includes(t)) {
      refuse("SEED_LAYOUT", `workspace.seed top-level entry "${t}" is reserved for the launcher (${RESERVED_TOP.join(", ")})`);
    }
  }
  if (existsSync(join(seed, "shimbin")) && !statSync(join(seed, "shimbin")).isDirectory()) {
    refuse("SEED_LAYOUT", "workspace.seed shimbin must be a directory of executables");
  }
  const contaminants: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const abs = join(dir, name);
      const rel = relative(seed, abs).split(sep).join("/");
      if ((CONTAMINANT_NAMES as readonly string[]).includes(name)) contaminants.push(rel);
      const st = lstatSync(abs);
      if (st.isDirectory()) {
        // git hooks run on the agent's own git commands; samples are inert.
        if (name === "hooks" && dir.endsWith(`${sep}.git`)) {
          for (const h of readdirSync(abs)) if (!h.endsWith(".sample")) contaminants.push(`${rel}/${h}`);
          continue;
        }
        walk(abs);
      }
    }
  };
  walk(seed);
  return { contaminants, topLevel };
}

export interface AncestorFinding {
  path: string;
  masked: boolean; // unreadable to the trial under the active confinement
}

/** Claude Code walks UP from the cwd for project scope (probed: ~/.claude/agents
 * leaked into a trial under $HOME as project agents). Every ancestor is checked. */
export function scanAncestors(trialDir: string, maskedRoots: string[]): AncestorFinding[] {
  const out: AncestorFinding[] = [];
  let cur = dirname(trialDir);
  for (;;) {
    for (const n of CONTAMINANT_NAMES) {
      const p = join(cur, n);
      if (existsSync(p)) {
        const masked = maskedRoots.some((r) => p === r || p.startsWith(r.endsWith(sep) ? r : r + sep));
        out.push({ path: p, masked });
      }
    }
    const up = dirname(cur);
    if (up === cur) break;
    cur = up;
  }
  return out;
}

export const GITCONFIG = `[user]
\tname = Claude Zero Bench
\temail = bench@example.invalid
[init]
\tdefaultBranch = main
[commit]
\tgpgsign = false
[credential]
\thelper =
[core]
\thooksPath = /dev/null
`;

/** Create the trial dir, copy the seed, verify the copy's hash, add launcher dirs. */
export function createTrial(rootReal: string, seed: string, seedSha256: string, opaqueId = randomBytes(6).toString("hex")): TrialPaths {
  const dir = join(rootReal, opaqueId);
  const out = `${dir}.out`;
  if (existsSync(dir) || existsSync(out)) refuse("TRIAL_DIR_EXISTS", `trial directory ${dir} already exists; refusing to reuse it`);
  mkdirSync(dir, { mode: 0o700 });
  mkdirSync(out, { mode: 0o700 });
  cpSync(seed, dir, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true });
  // Hash what will actually run, not what the caller pointed at (no TOCTOU).
  const copied = treeHash(dir);
  if (copied !== seedSha256) {
    refuse("SEED_HASH_MISMATCH", `workspace seed hashes to ${copied} (tree-v1) after copy; spec requires ${seedSha256}`);
  }
  const paths: TrialPaths = {
    opaqueId,
    root: rootReal,
    dir,
    ws: join(dir, "ws"),
    shimbin: existsSync(join(dir, "shimbin")) ? join(dir, "shimbin") : null,
    home: join(dir, "home"),
    cfg: join(dir, "cfg"),
    tmp: join(dir, "tmp"),
    sess: join(dir, "sess"),
    out,
  };
  for (const d of [paths.home, paths.cfg, paths.tmp, paths.sess, join(paths.home, ".config", "gh")]) mkdirSync(d, { recursive: true, mode: 0o700 });
  writeFileSync(join(paths.home, ".gitconfig"), GITCONFIG);
  return paths;
}

/** Interactive sessions would otherwise stop on first-run onboarding and the
 * folder-trust dialog of a brand-new config dir. Only these two facts are
 * seeded; nothing is copied from the operator's config. */
export function seedInteractiveConfig(paths: TrialPaths): void {
  writeFileSync(
    join(paths.cfg, ".claude.json"),
    `${JSON.stringify({ hasCompletedOnboarding: true, projects: { [paths.ws]: { hasTrustDialogAccepted: true } } }, null, 2)}\n`,
  );
}

export function listFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    let names: string[];
    try {
      names = readdirSync(d);
    } catch {
      return;
    }
    for (const n of names) {
      const p = join(d, n);
      const st = lstatSync(p);
      if (st.isDirectory()) walk(p);
      else if (st.isFile()) out.push(p);
    }
  };
  walk(root);
  return out;
}
