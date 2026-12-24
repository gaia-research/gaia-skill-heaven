import { rename } from "node:fs/promises";

const BUSY = new Set(["EPERM", "EACCES", "EBUSY"]);

/** Windows says so of a file while another process replaces or reads it. */
export function isBusy(error: unknown): boolean {
  return process.platform === "win32" && BUSY.has((error as NodeJS.ErrnoException).code ?? "");
}

/**
 * Atomic replace of `target` by `source`. Windows refuses the rename while
 * another process has the target open, for as long as that read takes, so it is
 * retried there (#41). Elsewhere it is one `rename`.
 */
export async function replaceFile(source: string, target: string): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await rename(source, target);
    } catch (error) {
      if (attempt >= 10 || !isBusy(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 10 * attempt));
    }
  }
}
