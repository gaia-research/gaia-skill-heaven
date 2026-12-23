// Loads the launchers' own TypeScript, for `node --import` or a plain import.
//
// Only our own files may decide what is loaded:
// - By default tsx reads tsconfig.json from the folder the command was started in, and that file can
//   point our imports at other code. People start launchers inside projects they have just cloned.
// - tsx runs what it finds in its cache, a folder with a predictable name in the shared temporary
//   folder. It is used only when nobody else can write to it.
import { lstatSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";

/** Windows and macOS give each user their own temporary folder; `geteuid` is missing on Windows. */
function cacheIsOurs() {
  if (!process.geteuid) return true;
  if (!isAbsolute(tmpdir())) return false; // inside the start folder
  const uid = process.geteuid();
  const dir = join(tmpdir(), `tsx-${uid}`); // the name tsx uses
  try {
    mkdirSync(dir, { mode: 0o700 });
  } catch {
    // Usually there already; checked next either way.
  }
  try {
    const found = lstatSync(dir);
    return found.isDirectory() && found.uid === uid && (found.mode & 0o022) === 0;
  } catch {
    return false;
  }
}

const before = process.env.TSX_DISABLE_CACHE;
if (!cacheIsOurs()) process.env.TSX_DISABLE_CACHE = "1";
const { register } = await import("tsx/esm/api");
register({ tsconfig: false });
// The harness we start inherits our environment; leave it as it was.
if (before === undefined) delete process.env.TSX_DISABLE_CACHE;
else process.env.TSX_DISABLE_CACHE = before;
