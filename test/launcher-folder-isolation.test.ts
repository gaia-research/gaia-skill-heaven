// A launcher is often started inside a project somebody just cloned. Nothing in that folder may
// decide which code the launcher loads.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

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

  it("no command loads tsx with its default settings", () => {
    for (const bin of bins) expect(readFileSync(join(root, bin), "utf8")).not.toMatch(/tsx\/|register\(\)/);
  });
});
