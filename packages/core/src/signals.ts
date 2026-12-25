// Signals while a door owns a session dir (#33).
//
// Without a listener, Ctrl-C, closing the terminal or a service stop ends the door
// before it can remove the dir and any credential file in it. With one, node only
// notices the signal when the event loop turns, and a door blocks while it prepares
// the launch. So a door is written as steps: it yields just before it starts the
// harness, `runSteps` turns the loop there, and `caught()` then says whether to stop
// instead of launching. It yields the launch itself too, so the loop keeps turning
// while the harness runs and a signal sent only to the launcher can reach it (#352).

import { constants } from "node:os";
import type { ChildProcess, SpawnSyncReturns } from "node:child_process";

/** A SIGTERM can reach the CLI and miss the harness, as with `pkill -f <door>`. A harness still running after this is told. */
const RETELL_MS = 10_000;

const HELD = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
type Held = (typeof HELD)[number];

export type HarnessResult = SpawnSyncReturns<string | Buffer>;

/** Starts the harness: called directly it blocks, `run` does not. */
export interface HarnessLaunch {
  (): HarnessResult;
  run(): Promise<HarnessResult>;
}

/** What a door yields: nothing (turn the loop) or its launch (run it and hand back the result). */
export type Steps<T> = Generator<void | HarnessLaunch, T, HarnessResult | undefined>;

let running: ChildProcess | null = null;
/** The harness a passed-on signal goes to. */
export function setRunningHarness(child: ChildProcess | null): void {
  running = child;
}

/** The status a door returns: the harness's own, or 128 + the signal that ended it. */
export function harnessStatus(result: HarnessResult): number {
  return result.status ?? (result.signal ? 128 + constants.signals[result.signal] : 1);
}

/** Tells bin/run-cli.mjs, when it started this process. */
function report(message: { holding: boolean } | { caught: string }): void {
  if (process.connected) process.send?.(message, () => {});
}

export interface HeldSignals {
  /** 128 + the first signal's number, the usual exit status for it, or null. */
  caught(): number | null;
  release(): void;
}

export function holdSignals(): HeldSignals {
  let first: number | null = null;
  // Usually the whole group was signalled, the harness included: only tell bin/run-cli.mjs.
  const listener = (name: NodeJS.Signals, number: number): void => {
    first ??= 128 + number;
    report({ caught: name });
    if (name === "SIGTERM") setTimeout(() => running?.kill(name), RETELL_MS).unref();
  };
  // Only the launcher was signalled: bin/run-cli.mjs asks for it to be passed on.
  const onMessage = (message: unknown): void => {
    const signal = (message as { forward?: Held } | null)?.forward;
    if (!signal || !HELD.includes(signal)) return;
    first ??= 128 + constants.signals[signal];
    running?.kill(signal);
  };
  // The launcher is gone without a word, as after `kill -9`: nothing waits for the harness now.
  const onDisconnect = (): void => {
    first ??= 128 + constants.signals.SIGTERM;
    running?.kill("SIGTERM");
  };
  for (const signal of HELD) process.on(signal, listener);
  process.on("message", onMessage);
  process.on("disconnect", onDisconnect);
  report({ holding: true });
  return {
    caught: () => first,
    release: () => {
      for (const signal of HELD) process.removeListener(signal, listener);
      process.removeListener("message", onMessage);
      process.removeListener("disconnect", onDisconnect);
      report({ holding: false });
    },
  };
}

/** Runs a door's steps, letting node deliver pending signals at each yield and during the launch. */
export async function runSteps(steps: Steps<number>): Promise<number> {
  let result: HarnessResult | undefined;
  for (;;) {
    const step = steps.next(result);
    if (step.done) return step.value;
    result = step.value ? await step.value.run() : undefined;
    await new Promise((resume) => setImmediate(resume));
  }
}

/** The same steps without a pause, for callers that need the answer synchronously. */
export function runStepsSync(steps: Steps<number>): number {
  let result: HarnessResult | undefined;
  for (;;) {
    const step = steps.next(result);
    if (step.done) return step.value;
    result = step.value ? step.value() : undefined;
  }
}
