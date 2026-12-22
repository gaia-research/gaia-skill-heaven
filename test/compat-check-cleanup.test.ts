import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// #327: `codex app-server` can leave a background writer in $CODEX_HOME/.tmp after it
// exits. The script's final sandbox removal then hit ENOTEMPTY and crashed a run whose
// checks had all passed. Cleanup is not a check: it must never change the verdict.
const FAKE_CODEX = `#!/bin/sh
case "$1" in
  --version) echo "codex-cli 9.9.9" ;;
  --help) echo "usage: codex" ;;
  app-server)
    cat >/dev/null
    echo '{"id":2,"result":{"data":[{"skills":[]}]}}'
    # straggler: keeps writing after app-server exits, detached from our stdio
    (
      i=0
      while [ $i -lt 150 ]; do
        mkdir -p "$CODEX_HOME/.tmp/plugins-clone/plugins/p$i"
        echo x > "$CODEX_HOME/.tmp/plugins-clone/plugins/p$i/f"
        i=$((i + 1))
        sleep 0.02
      done
    ) </dev/null >/dev/null 2>&1 &
    ;;
esac
`;

let bin: string | undefined;
afterEach(() => {
  if (bin) rmSync(bin, { recursive: true, force: true });
  bin = undefined;
});

describe("compat-check cleanup (#327)", () => {
  it("exits with the checks' verdict when a harness child is still writing into the sandbox", () => {
    bin = mkdtempSync(join(tmpdir(), "compat-fake-codex-"));
    writeFileSync(join(bin, "codex"), FAKE_CODEX);
    chmodSync(join(bin, "codex"), 0o755);
    const r = spawnSync(process.execPath, [join(REPO, "scripts", "compat-check.mjs"), "codex", "--pin", "9.9.9"], {
      cwd: REPO,
      encoding: "utf8",
      env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH ?? ""}` },
      timeout: 60_000,
    });
    expect(r.stdout).not.toMatch(/^FAIL /m);
    expect(r.stdout.match(/^PASS /gm)?.length).toBe(4);
    expect(r.stderr).not.toMatch(/binding\.rmdir|at Object\.rmdirSync/);
    expect(r.status).toBe(0);
  }, 60_000);
});
