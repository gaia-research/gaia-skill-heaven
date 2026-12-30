import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { parseArgs, run } from "../src/cli.js";
import { SUMMON_ROUTE } from "../src/hell-presentation.js";

/** A real skill dir with real bytes — core's own compile fixture. */
const FIXTURE = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "core",
  "test",
  "fixtures",
  "impeccable-skill",
);

function captureStdout(fn: () => number): { code: number; out: string } {
  const chunks: string[] = [];
  const orig = process.stdout.write.bind(process.stdout);
  (process.stdout.write as unknown as (s: string) => boolean) = (s: string) => {
    chunks.push(s);
    return true;
  };
  try {
    return { code: fn(), out: chunks.join("") };
  } finally {
    process.stdout.write = orig;
  }
}

function silenceStderr(fn: () => number): number {
  const orig = process.stderr.write.bind(process.stderr);
  (process.stderr.write as unknown as (s: string) => boolean) = () => true;
  try {
    return fn();
  } finally {
    process.stderr.write = orig;
  }
}

function captureStderr(fn: () => number): { code: number; err: string } {
  const chunks: string[] = [];
  const orig = process.stderr.write.bind(process.stderr);
  (process.stderr.write as unknown as (s: string) => boolean) = (s: string) => {
    chunks.push(s);
    return true;
  };
  try {
    return { code: fn(), err: chunks.join("") };
  } finally {
    process.stderr.write = orig;
  }
}

describe("parseArgs", () => {
  it("defaults to product-floor, print off", () => {
    expect(parseArgs([])).toEqual({
      help: false,
      print: false,
      posture: "product-floor",
      postureProvided: false,
      level: undefined,
      skills: [],
      model: undefined,
      piArgs: [],
      errors: [],
    });
  });

  it("captures --print, --posture, --level, --model", () => {
    expect(parseArgs(["--print", "--posture", "native", "--level", "zero", "--model", "custom-model"])).toMatchObject({
      print: true,
      posture: "native",
      postureProvided: true,
      level: "zero",
      model: "custom-model",
      errors: [],
    });
  });

  it("collects --skill repeatably, and does not leak it to piArgs", () => {
    const a = parseArgs(["--posture", "curated", "--skill", "/a", "--skill", "/b"]);
    expect(a.skills).toEqual(["/a", "/b"]);
    expect(a.piArgs).toEqual([]);
    expect(a.errors).toEqual([]);
  });

  it("routes everything after -- to piArgs", () => {
    expect(parseArgs(["--", "-p", "hi"]).piArgs).toEqual(["-p", "hi"]);
  });

  it("records error when options requiring values are trailing without arguments", () => {
    expect(parseArgs(["--level"]).errors).toContain("option '--level' requires an argument");
    expect(parseArgs(["--model"]).errors).toContain("option '--model' requires an argument");
    expect(parseArgs(["--posture"]).errors).toContain("option '--posture' requires an argument");
    expect(parseArgs(["--skill"]).errors).toContain("option '--skill' requires an argument");
  });
});

describe("run", () => {
  it("--print emits a valid renderable plan and exits 0 without spawning or writing to disk", () => {
    const { code, out } = captureStdout(() => run(["--print"]));
    expect(code).toBe(0);
    const plan = JSON.parse(out);
    expect(plan.posture).toBe("product-floor");
    expect(plan.command).toBe("pi");
    expect(plan.argv).toContain("--extension");
    expect(plan.argv).toContain("--no-skills");
    expect(plan.argv).toContain("--no-context-files");
    expect(plan.argv).toContain("--no-prompt-templates");
    expect(plan.argv).not.toContain("--model");
  });

  it("passes --model through to argv when explicitly supplied", () => {
    const { code, out } = captureStdout(() => run(["--print", "--model", "custom/model"]));
    expect(code).toBe(0);
    const plan = JSON.parse(out);
    expect(plan.argv).toContain("--model");
    expect(plan.argv).toContain("custom/model");
  });

  it("rejects unknown posture or invalid input with exit 2", () => {
    expect(silenceStderr(() => run(["--posture", "nonsense"]))).toBe(2);
    expect(silenceStderr(() => run(["--level"]))).toBe(2);
  });

  it("translates curated error to level when invoked via --level low", () => {
    const { code, err } = captureStderr(() => run(["--level", "low", "--print"]));
    expect(code).toBe(2);
    expect(err).toContain("--level low requires at least one --skill <path>");
    expect(err).not.toContain("--posture curated");
  });

  it("supports curated level with --skill", () => {
    const { code, out } = captureStdout(() => run(["--level", "low", "--skill", FIXTURE, "--print"]));
    expect(code).toBe(0);
    const plan = JSON.parse(out);
    expect(plan.posture).toBe("curated");
    expect(plan.skillCount).toBe(1);
  });
});

describe("/summon is not added by this door, and it says so (#443)", () => {
  const SAID = "/summon is not added by this launcher: its own Pi extension adds only /skill-zero and /skill-hell";
  const ROUTE = "install the Skill Heaven plugin in Pi with `pi install <plugin folder> --approve`";

  it("says it on stderr at zero, by default and by --level zero, and still composes the plan", () => {
    for (const argv of [["--print"], ["--level", "zero", "--print"]]) {
      let code = -1;
      const { err } = captureStderr(() => {
        code = captureStdout(() => run(argv)).code;
        return code;
      });
      expect(code).toBe(0);
      expect(err).toContain(SAID);
      expect(err).toContain(ROUTE);
      expect(err).toContain("it then loads in pi-zero too");
      expect(err).not.toContain("start plain `pi`");
      expect(err.split("\n").filter((line) => line.includes("/summon"))).toHaveLength(1);
    }
  });

  it("says nothing about /summon at floor, native, low or med", () => {
    for (const argv of [
      ["--posture", "floor", "--print"],
      ["--level", "native", "--print"],
      ["--level", "med", "--print"],
      ["--level", "low", "--skill", FIXTURE, "--print"],
    ]) {
      const { err } = captureStderr(() => captureStdout(() => run(argv)).code);
      expect(err, argv.join(" ")).not.toContain("/summon");
    }
  });

  it("--help names /summon and says pi-zero cannot add it", () => {
    const { code, out } = captureStdout(() => run(["--help"]));
    expect(code).toBe(0);
    expect(out).toContain("/summon <what you need>. pi-zero cannot add it:");
    expect(out).toContain("install the plugin in Pi (`pi install <plugin folder> --approve`); it then loads in pi-zero too");
    expect(out).not.toContain("start plain `pi`");
  });

  it("/skill-hell <need> answers with the same route", async () => {
    // A fake pi host: it records what the extension registers, then a summon-by-intent
    // request runs the real /skill-hell handler. A computed path keeps tsc out of the
    // extension, which pi type-checks against its own SDK (see hell-presentation.ts).
    const extension = join(dirname(fileURLToPath(import.meta.url)), "..", "extension", "pi-zero.ts");
    const { default: piZeroExtension } = (await import(pathToFileURL(extension).href)) as {
      default: (pi: unknown) => void;
    };
    const listeners: Record<string, Array<() => void>> = {};
    const commands = new Map<string, (args: string, ctx: unknown) => Promise<void>>();
    piZeroExtension({
      registerEntryRenderer: () => undefined,
      on: (event: string, fn: () => void) => (listeners[event] ??= []).push(fn),
      getCommands: () => [...commands.keys()].map((name) => ({ name })),
      registerCommand: (name: string, spec: { handler: (args: string, ctx: unknown) => Promise<void> }) =>
        commands.set(name, spec.handler),
      appendEntry: () => undefined,
    });
    // The second session_start listener is the one that registers the commands.
    for (const fn of listeners.session_start ?? []) {
      try {
        fn();
      } catch {
        // the first listener restores a widget from a session this fake does not have
      }
    }
    expect([...commands.keys()].sort()).toEqual(["skill-hell", "skill-zero"]);
    const notices: Array<[string, string]> = [];
    await commands.get("skill-hell")!("find me a linter", {
      ui: { notify: (message: string, level: string) => notices.push([message, level]), setWidget: () => undefined },
    });
    expect(notices).toHaveLength(1);
    const [message, level] = notices[0]!;
    expect(level).toBe("error");
    expect(message).toContain(`For /summon, ${SUMMON_ROUTE}.`);
    expect(SUMMON_ROUTE).toContain(ROUTE);
    expect(message).not.toContain("start plain `pi`");
  });
});
