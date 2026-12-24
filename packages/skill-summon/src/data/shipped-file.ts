import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { assertConfinedPath } from "../summon/session.js";

/** Far above the largest shipped record (about 120 KB). */
const MAX_BYTES = 16 * 1024 * 1024;

/**
 * Read one of the plugin's own Arbor records where no guarded open exists (Windows, #400).
 *
 * This is a plain open, which a link could redirect. It is acceptable for these files only: they
 * ship beside this server, so whoever can change them can change the server itself. The folder
 * therefore comes from the code's own location and is no parameter: no variable, setting or
 * argument may lead here. Every other file goes through `readConfinedFile`, which refuses.
 */
export async function readShippedFile(relativePath: string): Promise<Buffer> {
  const folder = shippedDataFolder();
  const target = join(folder, relativePath);
  await assertConfinedPath(folder, target, "Shipped file");
  const file = await open(target, constants.O_RDONLY);
  try {
    const stat = await file.stat();
    if (!stat.isFile()) throw new Error("Shipped file is not a regular file");
    if (stat.size > MAX_BYTES) throw new Error(`Shipped file is too large (${stat.size} > ${MAX_BYTES} bytes)`);
    return await file.readFile();
  } finally {
    await file.close();
  }
}

/** Beside `mcp/skill-summon.mjs` in the plugin, or in the same checkout as this source file. Never searched for. */
function shippedDataFolder(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const checkout = resolve(here, "..", "..", "..", "..");
  return here === join(checkout, "packages", "skill-summon", "src", "data")
    ? join(checkout, "plugins", "skill-heaven", "data")
    : resolve(here, "..", "data");
}
