import { closeSync, constants, lstatSync, openSync } from "node:fs";

/**
 * Tells whether this folder of ours was removed since, also when work that still runs made its path again: that is
 * another folder (#414). The open descriptor keeps the file system from giving its inode number to the new one.
 * Windows cannot open a folder like this, and does not use a number again.
 */
export function watchFolder(folder: string): () => boolean {
  let descriptor: number | undefined;
  let first: { dev: bigint; ino: bigint } | undefined;
  try {
    if (process.platform !== "win32") {
      descriptor = openSync(folder, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    }
    first = lstatSync(folder, { bigint: true });
  } catch {
    // Then only a folder that is not there counts as gone.
  }
  const uid = process.getuid?.();
  let gone = false;
  return () => {
    if (gone) return true;
    try {
      const now = lstatSync(folder, { bigint: true });
      gone = (first !== undefined && (now.ino !== first.ino || now.dev !== first.dev)) || (uid !== undefined && now.uid !== BigInt(uid));
    } catch (error) {
      // Any other problem with the folder is reported by the work that needs it.
      gone = (error as NodeJS.ErrnoException).code === "ENOENT";
    }
    if (gone && descriptor !== undefined) closeSync(descriptor);
    return gone;
  };
}
