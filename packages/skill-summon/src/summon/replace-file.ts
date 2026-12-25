import { rename } from "node:fs/promises";

export const BUSY = new Set(["EPERM", "EACCES", "EBUSY"]);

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
      const code = (error as NodeJS.ErrnoException).code ?? "";
      if (process.platform !== "win32" || attempt >= 10 || !BUSY.has(code)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 10 * attempt));
    }
  }
}
