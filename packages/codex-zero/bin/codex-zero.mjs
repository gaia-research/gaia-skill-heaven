#!/usr/bin/env node
// codex-zero launcher shim: runs ../src/cli.ts through tsx. Resolves tsx by
// package location so it works under workspace hoisting (mirrors core's
// skill-zero.mjs / claude-zero's and pi-zero's shims).
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, "..", "src", "cli.ts");
const require = createRequire(import.meta.url);

// The loader is used in-process, not the `tsx` CLI: that CLI SIGKILLs a child
// that is blocked in spawnSync about 60ms after a SIGTERM/SIGINT, which would
// skip the session-dir cleanup while the harness is still shutting down (#33).
let tsxLoader;
try {
  tsxLoader = pathToFileURL(join(dirname(require.resolve("tsx/package.json")), "dist/loader.mjs")).href;
} catch {
  process.stderr.write("codex-zero: could not resolve tsx (is the package installed with its dependencies?)\n");
  process.exit(1);
}

const r = spawnSync(process.execPath, ["--import", tsxLoader, cli, ...process.argv.slice(2)], { stdio: "inherit" });
process.exit(r.status ?? 1);
