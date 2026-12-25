/**
 * What `isZombie` makes of `/proc`, with `/proc` faked so it runs without the
 * root a real PID namespace needs. zombie-owner.test.ts has the real processes.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const proc = vi.hoisted(() => ({ self: "", status: "" }));
vi.mock("node:fs", () => ({ readlinkSync: () => proc.self, readFileSync: () => proc.status }));

import { isZombie } from "../src/summon/zombie.js";

const status = (name: string, state: string, threads: number) =>
  `Name:\t${name}\nState:\t${state}\nTgid:\t7\nThreads:\t${threads}\nSigQ:\t0/1\n`;

describe.skipIf(process.platform !== "linux")("isZombie", () => {
  afterEach(() => Object.assign(proc, { self: "", status: "" }));
  const read = (text: string, self = String(process.pid)) => {
    Object.assign(proc, { self, status: text });
    return isZombie(7);
  };

  it("needs an exited state and no other thread", () => {
    expect(read(status("node", "Z (zombie)", 1))).toBe(true);
    expect(read(status("node", "S (sleeping)", 1))).toBe(false);
    expect(read(status("node", "Z (zombie)", 2))).toBe(false);
    expect(read(status("node", "Z (zombie)", 11))).toBe(false);
  });

  it("trusts /proc only when it knows this process by its own pid", () => {
    expect(read(status("node", "Z (zombie)", 1), String(process.pid + 1))).toBe(false);
  });

  it("is not fooled by a carriage return in the process name", () => {
    expect(read(status("x\rState:\tZ", "S (sleeping)", 1))).toBe(false);
  });
});
