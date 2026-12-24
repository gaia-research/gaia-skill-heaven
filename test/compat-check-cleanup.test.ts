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

// Like the real one, `app-server` stops at the end of its input, answered or not.
const FAKE_CODEX = `#!/usr/bin/env node
const [command] = process.argv.slice(2);
if (command === "--version") console.log("codex-cli 9.9.9");
if (command === "--help") console.log("usage: codex");
if (command === "app-server") {
  let asked = "";
  process.stdin.on("end", () => process.exit(0));
  process.stdin.on("data", (chunk) => {
    asked += chunk;
    if (!asked.includes("skills/list")) return;
    asked = "";
    setTimeout(() => console.log('{"id":2,"result":{"data":[{"skills":[]}]}}'), ANSWER_AFTER);
  });
}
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

/** Runs the check on the stand-in; `args` go to Node, before the script. */
function check(answerAfter: number, args: (dir: string) => string[] = () => []) {
  root = mkdtempSync(join(tmpdir(), "compat-cleanup-"));
  const bin = join(root, "bin");
  const tmp = join(root, "tmp");
  mkdirSync(bin);
  mkdirSync(tmp);
  writeFileSync(join(bin, "codex"), FAKE_CODEX.replace("ANSWER_AFTER", String(answerAfter)));
  chmodSync(join(bin, "codex"), 0o755);
  const r = spawnSync(process.execPath, [...args(root), join(REPO, "scripts", "compat-check.mjs"), "codex", "--pin", "9.9.9", "--no-typed"], {
    cwd: REPO,
    encoding: "utf8",
    env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH ?? ""}`, TMPDIR: tmp, TMP: tmp, TEMP: tmp },
    timeout: 60_000,
  });
  return { ...r, left: readdirSync(tmp).filter((name) => name.startsWith("compat-check-")) };
}

describe("compat-check cleanup (#327)", () => {
  it.skipIf(process.platform === "win32")("exits with the checks' verdict when removing its sandbox fails", () => {
    const r = check(0, (dir) => {
      writeFileSync(join(dir, "preload.mjs"), PRELOAD);
      return ["--import", pathToFileURL(join(dir, "preload.mjs")).href];
    });

    expect(r.stdout).not.toMatch(/^FAIL /m);
    expect(r.stdout.match(/^PASS /gm)?.length).toBe(4);
    expect(r.stderr).toMatch(/^WARN could not remove .*compat-check-.* \(ENOTEMPTY\)/m);
    expect(r.status).toBe(0);
    // the preload removed the sandbox before throwing; no sandbox is left in the test-owned TMPDIR
    expect(r.left).toEqual([]);
  }, 60_000);

  // #399: a cold start on a busy machine takes longer than the 4 seconds this used to wait.
  it.skipIf(process.platform === "win32")("waits for a Codex that answers late", () => {
    const r = check(4_500);
    expect(r.stdout).toMatch(/^PASS \[structural\] codex app-server skills\/list .* -- 0 skill\(s\)/m);
    expect(r.status).toBe(0);
  }, 60_000);
});
