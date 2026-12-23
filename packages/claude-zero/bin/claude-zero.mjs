#!/usr/bin/env node
// Thin bin shim: runs ../src/cli.ts through tsx.
import { runCli } from "skill-zero/run-cli";

runCli("claude-zero", import.meta.url);
