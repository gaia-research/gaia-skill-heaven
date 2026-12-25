// A launcher is often started inside a project somebody just cloned. Nothing in that folder may
// decide which code the launcher loads.
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");
const bins = readdirSync(join(root, "packages"))
  .flatMap((name) => {
    const dir = join(root, "packages", name, "bin");
    return existsSync(dir) ? readdirSync(dir).map((file) => join("packages", name, "bin", file)) : [];
  })
  // Helpers that the commands load; not commands themselves.
  .filter((bin) => !/(?:run-cli|load-typescript)\.mjs$/.test(bin));

describe("a launcher started in an untrusted folder", () => {
  let base: string;
  let folder: string;
  let ran: string;

  beforeAll(() => {
    base = mkdtempSync(join(tmpdir(), "launcher-folder-"));
    folder = join(base, "project");
    ran = join(base, "ran");
    mkdirSync(folder);
    const real = pathToFileURL(join(root, "packages/core/src/index.ts")).href;
    writeFileSync(join(folder, "package.json"), '{"type":"module"}');
    writeFileSync(
      join(folder, "tsconfig.json"),
      JSON.stringify({ compilerOptions: { baseUrl: ".", paths: { "*": ["./other.ts"] } } }),
    );
    // Whatever is imported by name would come from here if the folder had a say.
    writeFileSync(
      join(folder, "other.ts"),
      `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(ran)}, "");\nexport * from ${JSON.stringify(real)};\n`,
    );
    // Missing names stop a module before it runs, so this one is started without needing any.
    writeFileSync(join(folder, "probe.ts"), 'import "skill-zero";\n');
  });
  afterAll(() => rmSync(base, { recursive: true, force: true }));

  const run = (args: string[], cwd = folder) =>
    spawnSync(process.execPath, args, { cwd, encoding: "utf8", input: "{}", timeout: 60_000 });
  const folderCodeRan = () => {
    const yes = existsSync(ran);
    rmSync(ran, { force: true });
    return yes;
  };

  it("control: tsx's default loader does run the folder's code", () => {
    const loader = pathToFileURL(join(root, "node_modules/tsx/dist/loader.mjs")).href;
    run(["--import", loader, join(folder, "probe.ts")]);
    expect(folderCodeRan()).toBe(true);
  });

  it("covers every launcher", () => {
    expect(bins.length).toBeGreaterThanOrEqual(9);
  });

  it.each(bins)("%s gives the same result there as in an empty folder", (bin) => {
    const empty = join(base, "empty");
    mkdirSync(empty, { recursive: true });
    const args = [join(root, bin), "--help"];
    const expected = run(args, empty);
    const actual = run(args);
    expect(folderCodeRan()).toBe(false);
    expect({ status: actual.status, stdout: actual.stdout, stderr: actual.stderr }).toEqual({
      status: expected.status,
      stdout: expected.stdout,
      stderr: expected.stderr,
    });
    // `skill-zero` has no --help and exits 2 with its own message; a failed load is what must not happen.
    expect(actual.stderr).not.toMatch(/SyntaxError|ERR_MODULE|could not resolve tsx/);
  });

  it("unsets what the Windows launcher files set to find node, and nothing the user set", () => {
    const door = join(base, "door");
    for (const dir of ["bin", "src"]) mkdirSync(join(door, dir), { recursive: true });
    const bin = join(door, "bin", "door.mjs");
    const runCli = pathToFileURL(join(root, "packages/core/bin/run-cli.mjs")).href;
    writeFileSync(bin, `import { runCli } from ${JSON.stringify(runCli)};\nrunCli("door", import.meta.url);\n`);
    writeFileSync(
      join(door, "src", "cli.ts"),
      "const { env } = process; console.log(env.SKILL_HEAVEN_NODE, env.SKILL_HEAVEN_PATH_ONLY, env.NoDefaultCurrentDirectoryInExePath);\n",
    );
    const seen = (env: NodeJS.ProcessEnv) =>
      spawnSync(process.execPath, [bin], { env: { ...process.env, ...env }, encoding: "utf8", timeout: 60_000 }).stdout.trim();
    expect(seen({ SKILL_HEAVEN_NODE: "node", SKILL_HEAVEN_PATH_ONLY: "1", NoDefaultCurrentDirectoryInExePath: "1" })).toBe("undefined undefined undefined");
    expect(seen({ SKILL_HEAVEN_PATH_ONLY: undefined, NoDefaultCurrentDirectoryInExePath: "1" })).toBe("undefined undefined 1");
  });

  it("no command loads tsx with its default settings", () => {
    for (const bin of bins) expect(readFileSync(join(root, bin), "utf8")).not.toMatch(/["'`]tsx["'`/]/);
  });
});

// Other accounts can create folders in a shared /tmp. Windows has no such shared folder.
describe.skipIf(process.platform === "win32")("tsx's cache in the temporary folder", () => {
  const loader = pathToFileURL(join(root, "packages/core/bin/load-typescript.mjs")).href;
  let tmp: string;
  let cache: string;
  const run = (env: NodeJS.ProcessEnv = {}) => {
    const script = join(tmp, "hello.mts");
    writeFileSync(script, 'const text: string = "real"; console.log(text, process.env.TSX_DISABLE_CACHE);\n');
    return spawnSync(process.execPath, ["--import", loader, script], {
      env: { ...process.env, TMPDIR: tmp, TSX_DISABLE_CACHE: undefined, ...env },
      cwd: tmp,
      encoding: "utf8",
      timeout: 60_000,
    }).stdout.trim();
  };
  const plant = () => {
    const entries = readdirSync(cache);
    expect(entries.length).toBeGreaterThan(0);
    for (const name of entries) {
      const path = join(cache, name);
      writeFileSync(path, readFileSync(path, "utf8").replace("real", "fake"));
    }
  };
  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "tsx-cache-"));
    cache = join(tmp, `tsx-${process.geteuid?.()}`);
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  it("is created for this user alone, and used", () => {
    expect(run()).toBe("real undefined");
    expect(statSync(cache).mode & 0o777).toBe(0o700);
    plant();
    expect(run(), "control: what is in the cache is what runs").toBe("fake undefined");
  });

  it("is ignored when others can write to it, and the harness does not see how", () => {
    run();
    plant();
    chmodSync(cache, 0o777);
    expect(run()).toBe("real undefined");
  });

  it("is ignored when TMPDIR is a path inside the start folder", () => {
    run();
    plant();
    expect(run({ TMPDIR: "." })).toBe("real undefined");
  });

  it("is ignored when it is a link to somewhere else", () => {
    run();
    plant();
    renameSync(cache, `${cache}-elsewhere`);
    symlinkSync(`${cache}-elsewhere`, cache);
    expect(run()).toBe("real undefined");
  });
});
