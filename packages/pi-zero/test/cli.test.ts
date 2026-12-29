import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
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
      expect(err).toContain("then start plain `pi`");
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
    expect(out).toContain("start plain `pi` with the plugin installed in Pi");
  });

  it("/skill-hell <need> sends people to the same route", () => {
    const ext = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "extension", "pi-zero.ts"), "utf8");
    const notice = ext.slice(ext.indexOf("const SUMMON_BY_INTENT_UNAVAILABLE"), ext.indexOf("function renderPosture"));
    expect(notice).toContain("For /summon, ${SUMMON_ROUTE}.");
    expect(notice).not.toContain("a harness that already has the Skill Heaven plugin");
    expect(SUMMON_ROUTE).toContain(ROUTE);
  });
});
