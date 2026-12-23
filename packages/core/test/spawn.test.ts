// #41: npm installs harnesses as `.cmd` shims on Windows, which a bare
// spawn() cannot find. The host is injected, so this runs on every OS; the
// real round trip is test/platform-door-launch.test.ts on a Windows runner.
import { describe, expect, it } from "vitest";
import { harnessInvocation } from "../src/spawn.js";

const host = (files: string[], env: NodeJS.ProcessEnv = {}) => ({
  platform: "win32" as const,
  env: { Path: "C:\\none;C:\\npm global", PATHEXT: ".EXE;.CMD", ...env },
  exists: (p: string) => files.includes(p),
});

describe("harnessInvocation", () => {
  it("is a pass-through off Windows", () => {
    expect(harnessInvocation("claude", ["a&b"], { platform: "linux" })).toEqual({ command: "claude", args: ["a&b"] });
  });

  it("runs an .exe directly, ahead of a .cmd in the same directory", () => {
    const files = ["C:\\npm global\\claude.exe", "C:\\npm global\\claude.cmd"];
    expect(harnessInvocation("claude", ["a&b"], host(files))).toEqual({ command: files[0], args: ["a&b"] });
  });

  it("runs a .cmd shim through cmd.exe with every metacharacter escaped twice", () => {
    const call = harnessInvocation("claude", ["a&b"], host(["C:\\npm global\\claude.cmd"]));
    expect(call.command).toBe("cmd.exe");
    expect(call.windowsVerbatimArguments).toBe(true);
    expect(call.args).toEqual(["/d", "/s", "/c", '"C:\\npm^ global\\claude.cmd ^^^"a^^^&b^^^""']);
  });

  it("leaves a command that is not on PATH alone, so ENOENT still reaches the caller", () => {
    expect(harnessInvocation("claude", [], host([]))).toEqual({ command: "claude", args: [] });
  });

  it("refuses a line break that cmd.exe would truncate", () => {
    expect(() => harnessInvocation("claude", ["a\nb"], host(["C:\\npm global\\claude.cmd"]))).toThrow(/line break/);
  });
});
