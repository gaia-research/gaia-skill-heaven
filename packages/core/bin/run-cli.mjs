// Starts a launcher's TypeScript CLI through tsx and waits for it. The `skill-zero` and door bins use this.
//
// The CLI is a second process, and the harness a third. Ctrl-C and a closed terminal signal
// all of them. `kill <launcher>` signals only this one, so it is passed on (#352), but not when
// the CLI has said that it got the signal too, so that a harness does not see one Ctrl-C twice.
import { spawn } from "node:child_process";
import { constants } from "node:os";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** How long the CLI has to say it got the signal itself. It answers at once while a harness runs. */
const OWN_SIGNAL_MS = 500;

/** `binUrl` is the bin's import.meta.url; its CLI is ../src/cli.ts. */
export function runCli(name, binUrl) {
  // Set by the Windows launcher files for their own lookup of node; the harness should not get them.
  delete process.env.SKILL_HEAVEN_NODE;
  if (process.env.SKILL_HEAVEN_PATH_ONLY) {
    delete process.env.SKILL_HEAVEN_PATH_ONLY;
    delete process.env.NoDefaultCurrentDirectoryInExePath;
  }
  const cli = join(dirname(fileURLToPath(binUrl)), "..", "src", "cli.ts");
  // The loader is used in-process, not the `tsx` CLI: that CLI SIGKILLs its child soon after a
  // signal, which would skip the session-dir cleanup while the harness shuts down (#33, #344).
  // load-typescript.mjs also keeps the current folder's tsconfig.json out of it.
  const loader = new URL("./load-typescript.mjs", import.meta.url).href;
  try {
    createRequire(import.meta.url).resolve("tsx/package.json");
  } catch {
    process.stderr.write(`${name}: could not resolve tsx (is the package installed with its dependencies?)\n`);
    process.exit(1);
  }

  let child;
  let holding = false; // a session exists: the CLI handles signals and cleans up
  const caught = {}; // when the CLI last got each signal itself
  // Before the start: a signal while spawn() runs would otherwise end this process alone.
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.on(signal, () => {
      const at = Date.now();
      setTimeout(() => {
        if (caught[signal] >= at - OWN_SIGNAL_MS) return;
        if (holding && child.connected) child.send({ forward: signal }, () => {});
        else child.kill(signal);
      }, OWN_SIGNAL_MS);
    });
  }

  child = spawn(process.execPath, ["--import", loader, cli, ...process.argv.slice(2)], {
    stdio: ["inherit", "inherit", "inherit", "ipc"],
  });
  child.on("message", (message) => {
    if (typeof message?.holding === "boolean") holding = message.holding;
    if (message?.caught) caught[message.caught] = Date.now();
  });
  child.on("error", (error) => {
    process.stderr.write(`${name}: could not start: ${error.message}\n`);
    process.exit(1);
  });
  child.on("exit", (status, signal) => {
    process.exit(status ?? 128 + constants.signals[signal]);
  });
}
