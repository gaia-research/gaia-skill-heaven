import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseArgs, run } from "../src/cli.js";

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
      prompt: undefined,
      isolateHome: false,
      agyArgs: [],
    });
  });

  it("captures --print, --isolate-home, --posture, --level, --model, -p", () => {
    const a = parseArgs([
      "--print",
      "--isolate-home",
      "--posture",
      "floor",
      "--level",
      "zero",
      "--model",
      "gemini-3.8-flash-low",
      "-p",
      "hello",
      "--",
      "--verbose",
    ]);
    expect(a.print).toBe(true);
    expect(a.isolateHome).toBe(true);
    expect(a.posture).toBe("floor");
    expect(a.postureProvided).toBe(true);
    expect(a.level).toBe("zero");
    expect(a.model).toBe("gemini-3.8-flash-low");
    expect(a.prompt).toBe("hello");
    expect(a.agyArgs).toEqual(["--verbose"]);
  });

  it("collects repeated --skill flags", () => {
    const a = parseArgs(["--skill", "/path/one", "--skill", "/path/two"]);
    expect(a.skills).toEqual(["/path/one", "/path/two"]);
  });
});

describe("run --print", () => {
  it("prints product-floor plan by default with exit 0 (real HOME, permissions preserved)", () => {
    const res = captureStdout(() => run(["--print"]));
    expect(res.code).toBe(0);
    const parsed = JSON.parse(res.out);
    expect(parsed.posture).toBe("product-floor");
    expect(parsed.command).toBe("agy");
    expect(parsed.argv).toEqual([]);
    expect(parsed.argv).not.toContain("--dangerously-skip-permissions");
    expect(parsed.env.HOME).toBeUndefined();
    expect(parsed.execSupport).toBe("exec");
  });

  it("prints product-floor plan with --isolate-home ($SESSION HOME, permissions preserved)", () => {
    const res = captureStdout(() => run(["--print", "--isolate-home"]));
    expect(res.code).toBe(0);
    const parsed = JSON.parse(res.out);
    expect(parsed.posture).toBe("product-floor");
    expect(parsed.argv).not.toContain("--dangerously-skip-permissions");
    expect(parsed.env.HOME).toBe("$SESSION");
  });

  it("prints floor plan with --disable-slash-commands in print mode without skipping permissions", () => {
    const res = captureStdout(() => run(["--print", "--posture", "floor", "-p", "test"]));
    expect(res.code).toBe(0);
    const parsed = JSON.parse(res.out);
    expect(parsed.posture).toBe("floor");
    expect(parsed.argv).toEqual(["--disable-slash-commands", "-p", "test"]);
    expect(parsed.argv).not.toContain("--dangerously-skip-permissions");
    expect(parsed.env.HOME).toBeUndefined();
  });

  it("forwards --dangerously-skip-permissions only when explicitly requested by the user (#342)", () => {
    const interactive = JSON.parse(captureStdout(() => run(["--print", "--", "--dangerously-skip-permissions"])).out);
    expect(interactive.argv).toEqual(["--dangerously-skip-permissions"]);

    const directFlag = JSON.parse(captureStdout(() => run(["--print", "--dangerously-skip-permissions"])).out);
    expect(directFlag.argv).toEqual(["--dangerously-skip-permissions"]);

    const headless = JSON.parse(
      captureStdout(() => run(["--print", "--posture", "floor", "-p", "test", "--", "--dangerously-skip-permissions"])).out,
    );
    expect(headless.argv).toEqual(["--disable-slash-commands", "-p", "test", "--dangerously-skip-permissions"]);
  });

  it("rejects curated plan without --isolate-home with exit 2", () => {
    const errRes = captureStderr(() => run(["--print", "--level", "low", "--skill", FIXTURE]));
    expect(errRes.code).toBe(2);
    expect(errRes.err).toContain("agy curated posture requires --isolate-home");
  });

  it("prints curated plan with --isolate-home and copied skill", () => {
    const res = captureStdout(() => run(["--print", "--level", "low", "--skill", FIXTURE, "--isolate-home"]));
    expect(res.code).toBe(0);
    const parsed = JSON.parse(res.out);
    expect(parsed.posture).toBe("curated");
    expect(parsed.skillCount).toBe(1);
    expect(parsed.env.HOME).toBe("$SESSION");
    expect(parsed.fsPlan.some((op: any) => op.kind === "copyDir" && op.to.includes("impeccable"))).toBe(true);
  });

  it("prints native plan untouched", () => {
    const res = captureStdout(() => run(["--print", "--level", "native"]));
    expect(res.code).toBe(0);
    const parsed = JSON.parse(res.out);
    expect(parsed.posture).toBe("native");
    expect(parsed.env).toEqual({});
    expect(parsed.argv).toEqual([]);
  });

  it("rejects unknown level with exit 2", () => {
    const errRes = captureStderr(() => run(["--level", "bogus"]));
    expect(errRes.code).toBe(2);
    expect(errRes.err).toContain('unknown --level "bogus"');
  });

  it("warns on darwin when --isolate-home is passed", () => {
    if (process.platform === "darwin") {
      const res = captureStderr(() => run(["--print", "--isolate-home"]));
      expect(res.err).toContain("warning: --isolate-home makes macOS login keychain unreachable");
    }
  });

  it("says out loud that ambient skills are NOT suppressed without --isolate-home", () => {
    // The door kept the vanilla login by giving up the clean room. A silent door
    // that only looks clean is the failure mode this line exists to prevent.
    const res = captureStderr(() => run(["--print"]));
    expect(res.err).toContain("no --isolate-home");
    expect(res.err).toContain("NOT suppressed");
  });

  it("stays quiet about skills at the native rung", () => {
    const res = captureStderr(() => run(["--print", "--level", "native"]));
    expect(res.err).not.toContain("NOT suppressed");
  });

  it("does not warn about skills when --isolate-home builds the clean room", () => {
    const res = captureStderr(() => run(["--print", "--isolate-home"]));
    expect(res.err).not.toContain("NOT suppressed");
  });
});


