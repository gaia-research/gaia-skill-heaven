#!/usr/bin/env node
// claude-zero-bench launcher shim. Registers tsx IN-PROCESS (no wrapper child
// process), so signals reach the launcher itself: an interactive session's
// Ctrl-C must interrupt Claude Code, not kill a parent shim and orphan it.
import { register } from "tsx/esm/api";

register();
await import("../src/cli.ts");
