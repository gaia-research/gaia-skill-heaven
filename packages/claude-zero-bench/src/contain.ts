// Write containment. Every filesystem write the launcher makes on behalf of a
// trial must land inside that trial. Names that become path components are
// checked by grammar (spec.ts SAFE_NAME); this is the second, independent
// guard: each write target is resolved and must lie under the root, both
// lexically and through the real path of its deepest existing ancestor (so a
// planted symlink cannot redirect it). A violation refuses PATH_UNSAFE before
// anything is written.

import { existsSync, lstatSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, resolve, sep } from "node:path";
import type { FsOp } from "skill-zero";
import { refuse } from "./refusal.js";

function under(p: string, root: string): boolean {
  return p === root || p.startsWith(root.endsWith(sep) ? root : root + sep);
}

/** Refuses unless `target` resolves inside `root` (lexically and by real path). */
export function assertContained(target: string, root: string, what: string): void {
  const r = resolve(root);
  const t = resolve(target);
  if (!isAbsolute(target) || target.split(/[\\/]/).includes("..") || !under(t, r)) {
    refuse("PATH_UNSAFE", `${what} ${JSON.stringify(target)} is outside ${r}`);
  }
  if (!existsSync(r)) return; // plan mode: nothing exists yet; the lexical check is the guard
  // Deepest ancestor that exists as a directory entry (lstat: a dangling
  // symlink counts, it would be written through).
  const present = (p: string) => {
    try {
      lstatSync(p);
      return true;
    } catch {
      return false;
    }
  };
  let probe = t;
  while (!present(probe) && probe !== r) probe = dirname(probe);
  const rr = realpathSync(r);
  let pr: string;
  try {
    pr = realpathSync(probe);
  } catch {
    refuse("PATH_UNSAFE", `${what} ${JSON.stringify(target)} passes through ${probe}, which does not resolve (dangling link)`);
  }
  if (!under(pr, rr)) refuse("PATH_UNSAFE", `${what} ${JSON.stringify(target)} resolves through ${pr}, outside ${rr}`);
}

/** Every write target of a compiled fsPlan, with $SESSION substituted. */
export function assertFsPlanContained(fsPlan: FsOp[], session: string): void {
  const sub = (p: string) => p.split("$SESSION").join(session);
  for (const op of fsPlan) {
    if (op.kind === "write") assertContained(sub(op.path), session, "fsPlan write target");
    else assertContained(sub((op as { to: string }).to), session, `fsPlan ${op.kind} target`);
  }
}
