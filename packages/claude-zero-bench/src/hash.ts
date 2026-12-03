// tree-v1: one content hash for a whole directory (skill dirs, workspace
// seeds). Deterministic and path-independent: the same bytes at a different
// absolute location hash the same.
//
//   for each entry in bytewise-sorted POSIX relative path order:
//     regular file  "F\0<rel>\0<x|->\0<sha256(bytes)>\n"   (x = any exec bit)
//     symlink       "L\0<rel>\0<link target>\n"
//   tree-v1 = sha256(concatenation)
//
// Directories contribute only through their contents (an empty directory is
// not hashed). Sockets, FIFOs and devices are refused: they cannot be copied
// into a trial reproducibly.

import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { join, relative, sep } from "node:path";

export const TREE_HASH_KIND = "tree-v1";

export function sha256Hex(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

export function fileSha256(path: string): string {
  return sha256Hex(readFileSync(path));
}

export interface TreeEntry {
  rel: string;
  kind: "file" | "symlink";
  exec?: boolean;
  sha256?: string;
  target?: string;
  bytes?: number;
}

export function listTree(root: string): TreeEntry[] {
  const out: TreeEntry[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const abs = join(dir, name);
      const st = lstatSync(abs);
      const rel = relative(root, abs).split(sep).join("/");
      if (st.isSymbolicLink()) out.push({ rel, kind: "symlink", target: readlinkSync(abs) });
      else if (st.isDirectory()) walk(abs);
      else if (st.isFile()) {
        const buf = readFileSync(abs);
        out.push({ rel, kind: "file", exec: (st.mode & 0o111) !== 0, sha256: sha256Hex(buf), bytes: buf.length });
      } else throw new Error(`tree-v1: unsupported file type at ${abs} (sockets, FIFOs and devices cannot be hashed or copied)`);
    }
  };
  walk(root);
  return out.sort((a, b) => (Buffer.compare(Buffer.from(a.rel), Buffer.from(b.rel))));
}

export function treeHash(root: string, opts: { exclude?: (rel: string) => boolean } = {}): string {
  const h = createHash("sha256");
  for (const e of listTree(root)) {
    if (opts.exclude?.(e.rel)) continue;
    if (e.kind === "symlink") h.update(`L\0${e.rel}\0${e.target}\n`);
    else h.update(`F\0${e.rel}\0${e.exec ? "x" : "-"}\0${e.sha256}\n`);
  }
  return h.digest("hex");
}
