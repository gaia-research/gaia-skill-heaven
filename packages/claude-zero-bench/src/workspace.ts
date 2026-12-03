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
import { accessSync, constants, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { treeHash } from "./hash.js";
import { refuse } from "./refusal.js";

export const RESERVED_TOP = ["home", "cfg", "tmp", "sess"] as const;

/** Files/dirs that inject instructions, skills, settings (env, permissions,
 * hooks, apiKeyHelper), MCP servers or plugins into a Claude Code session when
 * present in the cwd or any ancestor. Matching is CASE-INSENSITIVE and
 * Unicode-normalized: APFS is case- and normalization-insensitive, so
 * `.Claude/settings.json` IS `.claude/settings.json` to the harness (the B5
 * adversarial qualification loaded one into the doorless floor). Any name
 * starting with `.claude` counts (`.claude`, `.claude-plugin`, `.claude.json`,
 * ...). */
export const CONTAMINANT_NAMES = [".claude", "CLAUDE.md", "CLAUDE.local.md", "AGENTS.md", ".mcp.json", ".claude-plugin"] as const;

/** Case- and normalization-folded name, as the filesystem compares it. */
export function foldName(name: string): string {
  return name.normalize("NFD").replace(/\p{M}/gu, "").normalize("NFKC").toLowerCase();
}

/** Is this basename one the harness would load as project scope? */
export function harnessMeaningful(name: string): boolean {
  const f = foldName(name);
  return f.startsWith(".claude") || ["claude.md", "claude.local.md", "agents.md", ".mcp.json"].includes(f);
}

/** Repo-local git configuration that runs code on the agent's own git
 * commands (hooks path, fsmonitor, filter drivers, ssh command). */
export const RISKY_GIT_CONFIG = /^\s*(hookspath|fsmonitor|sshcommand|askpass|pager|editor|sequenceeditor)\s*=|^\s*\[\s*filter\b|^\s*(clean|smudge|process)\s*=/im;

/** Contamination findings in a tree (seed or a finished workspace). */
export function scanTree(root: string): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of names) {
      const abs = join(dir, name);
      const rel = relative(root, abs).split(sep).join("/");
      if (harnessMeaningful(name)) found.push(rel);
      const st = lstatSync(abs);
      if (foldName(name) === ".git") {
        if (st.isFile()) {
          found.push(`${rel} (gitdir pointer)`);
          continue;
        }
        if (st.isDirectory()) {
          for (const g of readdirSync(abs)) {
            const ga = join(abs, g);
            if (foldName(g) === "hooks" && lstatSync(ga).isDirectory()) {
              // git hooks run on the agent's own git commands; samples are inert.
              for (const h of readdirSync(ga)) if (!foldName(h).endsWith(".sample")) found.push(`${rel}/${g}/${h}`);
            } else if (foldName(g) === "config" && lstatSync(ga).isFile() && RISKY_GIT_CONFIG.test(readFileSync(ga, "utf-8"))) {
              found.push(`${rel}/${g} (hooksPath/fsmonitor/filter/sshCommand/pager/editor)`);
            }
          }
          continue;
        }
      }
      if (st.isDirectory()) walk(abs);
    }
  };
  walk(root);
  return found;
}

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
  return { contaminants: scanTree(seed), topLevel };
}

export interface AncestorFinding {
  path: string;
  masked: boolean; // unreadable to the trial under the active confinement
}

/** Claude Code walks UP from the cwd for project scope (probed: ~/.claude/agents
 * leaked into a trial under $HOME as project agents). Every ancestor is checked. */
export function scanAncestors(trialDir: string, masked: string[] | ((path: string) => boolean)): AncestorFinding[] {
  const isMasked =
    typeof masked === "function" ? masked : (p: string) => masked.some((r) => p === r || p.startsWith(r.endsWith(sep) ? r : r + sep));
  const out: AncestorFinding[] = [];
  let cur = dirname(trialDir);
  for (;;) {
    let names: string[] = [];
    try {
      names = readdirSync(cur);
    } catch {
      names = [];
    }
    for (const n of names) {
      if (!harnessMeaningful(n)) continue;
      const p = join(cur, n);
      out.push({ path: p, masked: isMasked(p) });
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
\tfsmonitor = false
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

/** User-scope names in CLAUDE_CONFIG_DIR that the harness LOADS (as opposed
 * to the state it writes: .claude.json, sessions, backups, plugins cache,
 * policy/remote settings). One appearing during a run is contamination. */
export const CFG_LOADED_NAMES = ["skills", "agents", "commands", "output-styles", "hooks", "rules", "claude.md", "settings.json", "settings.local.json", ".mcp.json", "mcp.json"] as const;

/** Post-run contamination scan of the whole trial: ws/, home/ and tmp/ for
 * harness-meaningful names (case-folded, any depth), cfg/ for the loaded
 * user-scope names (top level). Paths are trial-relative. */
export function scanTrialAfterRun(paths: Pick<TrialPaths, "ws" | "home" | "tmp" | "cfg">): { ws: string[]; home: string[]; tmp: string[]; cfg: string[] } {
  const meaningful = (root: string, label: string) =>
    existsSync(root) ? scanTree(root).filter((f) => harnessMeaningful(f.split(" ")[0].split("/").pop() ?? "")).map((f) => `${label}/${f}`) : [];
  let cfg: string[] = [];
  try {
    cfg = readdirSync(paths.cfg).filter((n) => (CFG_LOADED_NAMES as readonly string[]).includes(foldName(n))).map((n) => `cfg/${n}`);
  } catch {
    cfg = [];
  }
  return { ws: meaningful(paths.ws, "ws"), home: meaningful(paths.home, "home"), tmp: meaningful(paths.tmp, "tmp"), cfg };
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
