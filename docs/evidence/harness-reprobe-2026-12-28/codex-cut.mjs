// Codex skills/list before and after the door's cut: one [[skills.config]] enabled=false per listed path. No model call.
// Usage: PATH=<codex bin dir>:$PATH node codex-cut.mjs   (run from this folder or the repo root; needs `npm ci` for tsx; throwaway HOME and CODEX_HOME)
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tsImport } from "tsx/esm/api";
const { listCodexSkills } = await tsImport("../../../packages/codex-zero/src/skills-list.ts", import.meta.url);
const root = mkdtempSync(join(tmpdir(), "codex-cut-"));
const home = join(root, "codex"); mkdirSync(home); const cwd = join(root, "proj"); mkdirSync(cwd);
const env = { ...process.env, HOME: root, CODEX_HOME: home };
const before = await listCodexSkills({ home, cwd, env });
const names = (l) => l.map((s) => s.path.split("/").slice(-2, -1)[0]).sort();
console.log("listed", before.length, JSON.stringify(names(before)), "enabled", before.filter((s) => s.enabled).length);
writeFileSync(join(home, "config.toml"), before.map((s) => `[[skills.config]]\npath = ${JSON.stringify(s.path)}\nenabled = false\n`).join("\n"));
const after = await listCodexSkills({ home, cwd, env });
console.log("after cut listed", after.length, "enabled", after.filter((s) => s.enabled).length);
