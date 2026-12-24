#!/usr/bin/env node
// Statusline segment shim: runs ../src/statusline-cli.ts. Claude Code invokes this as the
// statusLine.command, in the project's folder, with the statusline JSON on stdin.
//
// Hot path (runs every render). If the TypeScript loader cannot be resolved, because this door was
// installed without its dependencies, print an EMPTY segment rather than breaking the prompt.
try {
  await import("skill-zero/load-typescript");
} catch {
  process.exit(0);
}
await import("../src/statusline-cli.ts");
