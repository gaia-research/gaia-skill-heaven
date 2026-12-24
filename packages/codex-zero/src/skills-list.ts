// Asks Codex which skills it would load: one `skills/list` request to `codex app-server`.
// It ends as soon as the answer is there, and no process is left when it returns.

import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";
import { harnessInvocation, type HarnessInvocation } from "skill-zero";

export interface CodexSkillMetadata {
  path: string;
  enabled: boolean;
}

/** How long Codex may take to answer. It takes 0.2 s here, and over 3 s with cold files on a busy
 * machine (#399). The slowest first start of a harness we have seen, another one on a new Windows
 * host, took 33 s (#41). So this is about twice the worst case, and short enough to wait for. */
export const ANSWER_LIMIT_MS = 60_000;
/** When to tell the person what the wait is for. */
const SLOW_MS = 5_000;
/** How long Codex may take to end by itself after its answer. It takes about 10 ms. */
const END_MS = 2_000;
const MAX_LINE = 64 * 1024 * 1024;

export interface SkillsListOptions {
  /** The session's CODEX_HOME. */
  home: string;
  /** The folder whose project skills count too. */
  cwd: string;
  /** The environment Codex starts with. */
  env?: NodeJS.ProcessEnv;
  limitMs?: number;
  /** Asked while waiting: true ends the wait, as after Ctrl-C. */
  stopped?: () => boolean;
  /** Called once when the answer takes long. */
  onSlow?: (limitMs: number) => void;
}

const requests = (cwd: string): string =>
  [
    { method: "initialize", id: 1, params: { clientInfo: { name: "codex-zero", version: "0.0.0" }, capabilities: { experimentalApi: true } } },
    { method: "initialized" },
    { method: "skills/list", id: 2, params: { cwds: [cwd], forceReload: true } },
  ]
    .map((message) => `${JSON.stringify(message)}\n`)
    .join("");

interface Message {
  id?: unknown;
  method?: unknown;
  error?: { message?: unknown };
  result?: { data?: Array<{ skills?: CodexSkillMetadata[] }> };
}

export function listCodexSkills(options: SkillsListOptions): Promise<CodexSkillMetadata[]> {
  const { home, cwd, limitMs = ANSWER_LIMIT_MS, stopped = () => false, onSlow } = options;
  return new Promise((resolve, reject) => {
    const windows = process.platform === "win32";
    const env = { ...(options.env ?? process.env), CODEX_HOME: home };
    const notStarted = (error: NodeJS.ErrnoException): Error =>
      error.code === "ENOENT" ? new Error(`could not run codex skills/list: ${error.message}`) : error;
    let call: HarnessInvocation;
    try {
      call = harnessInvocation("codex", ["app-server", "--stdio"], { env });
    } catch (error) {
      throw notStarted(error as Error);
    }
    // Its own process group, so that everything it starts can be ended with it.
    const child = spawn(call.command, call.args, { cwd, env, stdio: "pipe", detached: !windows });

    let result: (() => void) | undefined;
    let returned = false;
    let errors = "";
    let line = "";
    const timers = new Set<NodeJS.Timeout>();
    const after = (ms: number, action: () => void): void => {
      timers.add(setTimeout(action, ms));
    };

    const killAll = (): void => {
      if (child.pid === undefined) return;
      if (!windows) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          /* nothing left in the group */
        }
      } else if (child.exitCode === null && child.signalCode === null) {
        // By its full path: Windows looks for a bare name in the current folder first.
        spawnSync(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe"), ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
      }
    };
    const finish = (): void => {
      if (returned) return;
      returned = true;
      clearInterval(poll);
      for (const timer of timers) clearTimeout(timer);
      for (const stream of [child.stdin, child.stdout, child.stderr]) stream.destroy();
      result?.();
    };
    /** The first result counts. `end` lets Codex end by itself at the end of its input; `kill` does not wait. */
    const settle = (how: "end" | "kill", outcome: () => void): void => {
      if (result) return;
      result = outcome;
      child.stdin.end();
      const kill = (): void => {
        killAll();
        after(END_MS, finish); // it ends at once; this is for a process the system cannot end
      };
      if (how === "kill") kill();
      else after(END_MS, kill);
    };
    const fail = (how: "end" | "kill", message: string): void => settle(how, () => reject(new Error(message)));

    const read = (text: string, cutOff = false): void => {
      if (!text.trim()) return;
      let message: Message | null;
      try {
        message = JSON.parse(text) as Message | null;
      } catch (error) {
        if (cutOff) return; // it ended in the middle of a line; the early end is what is reported
        return fail("end", `Codex answered with invalid JSON when asked for its skills: ${(error as Error).message}`);
      }
      // Codex's own requests and notices have a `method`.
      if (!message || message.method !== undefined || (message.id !== 1 && message.id !== 2)) return;
      if (message.error) return fail("end", `Codex answered with an error when asked for its skills: ${String(message.error.message ?? JSON.stringify(message.error))}`);
      if (message.id === 1) return;
      const data = message.result?.data;
      if (!Array.isArray(data)) return fail("end", "Codex answered without a list of skills. This version of Codex may not work with codex-zero.");
      settle("end", () => resolve(data.flatMap((entry) => entry?.skills ?? [])));
    };

    child.stdin.on("error", () => {}); // it ended already; that is reported below
    child.stderr.setEncoding("utf8").on("data", (text: string) => (errors = (errors + text).slice(-4_000)));
    child.stdout.setEncoding("utf8").on("data", (text: string) => {
      if (result) return;
      const lines = (line + text).split("\n");
      line = lines.pop()!; // not complete yet
      for (const complete of lines) read(complete);
      if (line.length > MAX_LINE) fail("kill", "Codex sent too much when asked for its skills.");
    });
    child.on("error", (error) => {
      if (child.pid !== undefined) return; // it started; this is about a signal
      result ??= () => reject(notStarted(error));
      finish();
    });
    child.on("exit", () => {
      killAll(); // what it started and left behind
      after(1_000, finish); // `close` waits for the pipes, which a process outside the group can hold
    });
    child.on("close", (code, signal) => {
      read(line, true);
      const last = errors.trim().split("\n").slice(-5).join("\n");
      fail("end", `Codex ended before it listed its skills (${signal ?? `exit code ${code}`})${last ? `:\n${last}` : "."}`);
      finish();
    });

    after(limitMs, () => fail("kill", `Codex did not list its skills within ${limitMs / 1000} seconds, so it was not started. A first start can be slow: try again.`));
    after(SLOW_MS, () => {
      if (!result) onSlow?.(limitMs);
    });
    const poll = setInterval(() => {
      if (stopped()) fail("kill", "stopped while Codex was listing its skills");
    }, 100);
    child.stdin.write(requests(cwd));
  });
}
