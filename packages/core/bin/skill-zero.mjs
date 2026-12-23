#!/usr/bin/env node
// Thin bin shim: runs ../src/cli.ts through tsx.
import { runCli } from "./run-cli.mjs";

runCli("skill-zero", import.meta.url);
