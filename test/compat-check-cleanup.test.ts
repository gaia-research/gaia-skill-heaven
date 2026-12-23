import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// #327: `codex app-server` can leave a background writer in $CODEX_HOME/.tmp, so the
// script's final sandbox removal hit ENOTEMPTY and crashed a run whose checks had all
// passed. Cleanup is not a check: it must never change the verdict.
//
// Deterministic by construction: no background process. A preload makes the script's
// own `rmSync` of its sandbox remove the directory and then throw ENOTEMPTY, which is
// exactly what the CI run saw, on every run.
const FAKE_CODEX = `#!/bin/sh
case "$1" in
  --version) echo "codex-cli 9.9.9" ;;
  --help) echo "usage: codex" ;;
  app-server) cat >/dev/null; echo '{"id":2,"result":{"data":[{"skills":[]}]}}' ;;
esac
`;

const PRELOAD = `import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
const realRmSync = fs.rmSync;
fs.rmSync = (path, options) => {
  if (!String(path).includes("compat-check-")) return realRmSync(path, options);
  realRmSync(path, { recursive: true, force: true });
  throw Object.assign(new Error(\`ENOTEMPTY: directory not empty, rmdir '\${path}'\`), { code: "ENOTEMPTY", errno: -39, syscall: "rmdir", path: String(path) });
};
syncBuiltinESMExports();
`;

let root: string | undefined;
afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = undefined;
});

describe("compat-check cleanup (#327)", () => {
  it.skipIf(process.platform === "win32")("exits with the checks' verdict when removing its sandbox fails", () => {
    root = mkdtempSync(join(tmpdir(), "compat-cleanup-"));
    const bin = join(root, "bin");
    const tmp = join(root, "tmp");
    mkdirSync(bin);
    mkdirSync(tmp);
    writeFileSync(join(bin, "codex"), FAKE_CODEX);
    chmodSync(join(bin, "codex"), 0o755);
    writeFileSync(join(root, "preload.mjs"), PRELOAD);

    const r = spawnSync(
      process.execPath,
      ["--import", pathToFileURL(join(root, "preload.mjs")).href, join(REPO, "scripts", "compat-check.mjs"), "codex", "--pin", "9.9.9", "--no-typed"],
      {
        cwd: REPO,
        encoding: "utf8",
        env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH ?? ""}`, TMPDIR: tmp, TMP: tmp, TEMP: tmp },
        timeout: 60_000,
      },
    );

    expect(r.stdout).not.toMatch(/^FAIL /m);
    expect(r.stdout.match(/^PASS /gm)?.length).toBe(4);
    expect(r.stderr).toMatch(/^WARN could not remove .*compat-check-.* \(ENOTEMPTY\)/m);
    expect(r.status).toBe(0);
    // the preload removed the sandbox before throwing; no sandbox is left in the test-owned TMPDIR
    expect(readdirSync(tmp).filter((name) => name.startsWith("compat-check-"))).toEqual([]);
  }, 60_000);
});
