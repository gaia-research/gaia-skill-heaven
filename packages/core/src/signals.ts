// Signals while a door owns a session dir (#33).
//
// Without a listener, Ctrl-C, closing the terminal or a service stop ends the door
// before it can remove the dir and any credential file in it. With one, node only
// notices the signal when the event loop turns, and a door blocks from creating the
// dir until the harness exits. So a door is written as steps: it yields just before
// it starts the harness, `runSteps` turns the loop there, and `caught()` then says
// whether to stop instead of launching.

const HELD = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

export interface HeldSignals {
  /** 128 + the first signal's number, the usual exit status for it, or null. */
  caught(): number | null;
  release(): void;
}

export function holdSignals(): HeldSignals {
  let first: number | null = null;
  const listener = (_name: NodeJS.Signals, number: number): void => void (first ??= 128 + number);
  for (const signal of HELD) process.on(signal, listener);
  return {
    caught: () => first,
    release: () => {
      for (const signal of HELD) process.removeListener(signal, listener);
    },
  };
}

/** Runs a door's steps, letting node deliver pending signals at each yield. */
export async function runSteps(steps: Generator<void, number>): Promise<number> {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
    await new Promise((resume) => setImmediate(resume));
  }
}

/** The same steps without a pause, for callers that need the answer synchronously. */
export function runStepsSync(steps: Generator<void, number>): number {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}
