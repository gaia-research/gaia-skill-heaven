// Session-root reaping off the request path.
//
// df95323 took `reapSessions()` out of `summon()` because a full scan of the
// temp directory on every call was request-path latency. Nothing on the MCP
// path reaped after that, so expired `skill-summon-session-*` roots piled up.
// The reap runs here instead: once shortly after the MCP server starts, then
// on a slow unref'd timer, never overlapping itself and never awaited by a
// request.
//
// P3: this adds no new write or delete location. `reapSessions()` scans only
// `<tmpdir>/skill-summon-session-*` roots this package creates, keeps every
// root whose recorded PID is live, and honours paused-campaign retention; this
// module only decides WHEN it runs.

import { reapSessions, type ReapSessionOptions, type ReapSessionOutcome } from "./session.js";

/** How often a long-lived MCP server re-runs the reap after its startup pass. */
export const DEFAULT_SESSION_REAP_INTERVAL_MS = 60 * 60 * 1_000;

export type SessionReaperOptions = {
  /** The reap itself; defaults to `reapSessions`. Tests inject a recorder. */
  reap?: ((opts: ReapSessionOptions) => Promise<ReapSessionOutcome>) | undefined;
  /** Interval between passes after the first; 0 runs the startup pass only. */
  intervalMs?: number | undefined;
  /**
   * Roots this process is using or could reattach, excluded from every pass.
   * Computed per pass; if it throws, that pass is skipped rather than run
   * without its exclusions.
   */
  excludeRoots?: (() => readonly string[] | Promise<readonly string[]>) | undefined;
  /** Options passed through to every pass (temp root, TTL, clock). */
  reapOptions?: Omit<ReapSessionOptions, "excludeRoots" | "dryRun"> | undefined;
  /** A failed pass is never fatal; this only observes it. */
  onError?: ((error: unknown) => void) | undefined;
};

export type SessionReaper = {
  /** Settles when the startup pass has finished (successfully or not). */
  readonly firstPass: Promise<void>;
  /** Stops further passes; a pass already running is left to finish. */
  stop(): void;
};

export function startSessionReaper(opts: SessionReaperOptions = {}): SessionReaper {
  const reap = opts.reap ?? reapSessions;
  const intervalMs = opts.intervalMs ?? DEFAULT_SESSION_REAP_INTERVAL_MS;
  let running: Promise<void> | undefined;
  let stopped = false;

  const pass = (): Promise<void> => {
    if (stopped) return Promise.resolve();
    if (running) return running;
    running = (async () => {
      try {
        const excludeRoots = (await opts.excludeRoots?.()) ?? [];
        await reap({
          ...opts.reapOptions,
          excludeRoots,
        });
      } catch (error) {
        opts.onError?.(error);
      } finally {
        running = undefined;
      }
    })();
    return running;
  };

  // Defer the startup pass past the current turn so server start-up and the
  // first request never wait on a temp-directory scan.
  const firstPass = new Promise<void>((resolve) => {
    setImmediate(() => {
      void pass().then(resolve);
    });
  });

  let timer: ReturnType<typeof setInterval> | undefined;
  if (intervalMs > 0) {
    timer = setInterval(() => {
      void pass();
    }, intervalMs);
    timer.unref();
  }

  return {
    firstPass,
    stop() {
      stopped = true;
      if (timer !== undefined) clearInterval(timer);
    },
  };
}
