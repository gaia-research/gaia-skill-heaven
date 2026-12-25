import { describe, expect, it } from "vitest";
import { compileSafeRegex, testSafeRegex } from "../src/safe-regex.js";

describe("safe-regex (linear-time Thompson NFA for --endpoint-regex)", () => {
  it("matches standard benchmarking patterns identically to RegExp.test", () => {
    const cases: Array<[string, string, boolean]> = [
      ["^NONE$", "NONE", true],
      ["^NONE$", "NONE\n", false],
      ["^NONE$", "xNONE", false],
      ["result", "the final result text", true],
      ["result", "no match here", false],
      ["", "", true],
      ["", "abc", true],
      ["^$", "", true],
      ["^$", "a", false],
      ["foo|bar|baz", "hello bar world", true],
      ["foo|bar|baz", "hello qux world", false],
      ["(?:pass|ok)\\s*:\\s*\\d{1,4}", "status ok: 42!", true],
      ["(?:pass|ok)\\s*:\\s*\\d{1,4}", "status ok: none", false],
      ["\\bCANARY_[A-Z0-9]+\\b", "output CANARY_AGY99 done", true],
      ["\\bCANARY_[A-Z0-9]+\\b", "output XCANARY_AGY99 done", false],
      ["[^0-9]+", "abc", true],
      ["^[^0-9]+$", "123", false],
      ["a.c", "axc", true],
      ["a.c", "a\nc", false],
      ["a{2,4}b", "ab", false],
      ["a{2,4}b", "aab", true],
      ["a{2,4}b", "aaaab", true],
      ["^a{2,4}b$", "aaaaab", false],
      ["a{2,}b", "aaaaab", true],
      ["a{0}b", "b", true],
      ["a+?b", "aaab", true],
      ["[a-z_-]+", "hello_world-1", true],
      ["^[a-z-]+$", "abc-def", true],
      ["\\x41\\u0042", "AB", true],
      ["^\\{literal\\}$", "{literal}", true],
      ["^a{notquant}$", "a{notquant}", true],
      ["(a*)*b", "aaab", true],
      ["(a*)*b", "aaaa", false],
      ["\\Bfoo\\B", "xfooy", true],
      ["\\Bfoo\\B", "foo", false],
    ];

    for (const [pattern, input, expected] of cases) {
      expect(testSafeRegex(pattern, input), `/${pattern}/.test(${JSON.stringify(input)})`).toBe(expected);
    }
  });

  it("handles adversarial ReDoS patterns in linear time without backtracking", () => {
    const evil = compileSafeRegex("^(a+)+$");
    const input = "a".repeat(2_000) + "!";
    const start = Date.now();
    expect(evil.test(input)).toBe(false);
    expect(Date.now() - start).toBeLessThan(250);

    const evil2 = compileSafeRegex("^(a|aa)+$");
    const start2 = Date.now();
    expect(evil2.test("a".repeat(2_000) + "b")).toBe(false);
    expect(Date.now() - start2).toBeLessThan(250);
  });

  it("rejects invalid syntax, backreferences, lookarounds, and excessive complexity", () => {
    expect(() => compileSafeRegex("(")).toThrow(/Invalid regular expression/);
    expect(() => compileSafeRegex(")")).toThrow(/Invalid regular expression/);
    expect(() => compileSafeRegex("[abc")).toThrow(/Invalid regular expression/);
    expect(() => compileSafeRegex("[z-a]")).toThrow(/Invalid regular expression/);
    expect(() => compileSafeRegex("a{3,2}")).toThrow(/Invalid regular expression/);
    expect(() => compileSafeRegex("*abc")).toThrow(/Invalid regular expression/);
    expect(() => compileSafeRegex("a++")).toThrow(/Invalid regular expression/);
    expect(() => compileSafeRegex("^*")).toThrow(/Invalid regular expression/);
    expect(() => compileSafeRegex("abc\\")).toThrow(/Invalid regular expression/);
    expect(() => compileSafeRegex("(a)\\1")).toThrow(/backreferences/);
    expect(() => compileSafeRegex("(?=foo)bar")).toThrow(/lookarounds/);
    expect(() => compileSafeRegex("(?!foo)bar")).toThrow(/lookarounds/);
    expect(() => compileSafeRegex("a{1,20000}")).toThrow(/exceeds maximum/);
    expect(() => compileSafeRegex("(){999999999}")).toThrow(/exceeds maximum/);
    expect(() => compileSafeRegex(`(){${"9".repeat(400)}}`)).toThrow(/exceeds maximum/);
    expect(() => compileSafeRegex("(((){200}){200})")).toThrow(/compilation budget/);
    expect(() => compileSafeRegex("a".repeat(5_000))).toThrow(/exceeds/);
    expect(() => compileSafeRegex("\\c1")).toThrow(/control escape/);
    expect(() => compileSafeRegex("[\\1]")).toThrow(/octal escapes/);
    expect(() => compileSafeRegex("\\xZZ")).toThrow(/hexadecimal escape/);
    expect(() => compileSafeRegex("\\u12")).toThrow(/Unicode escape/);
    expect(() => compileSafeRegex("\\p{L}")).toThrow(/Unicode property/);
  });

  it("matches full ECMAScript whitespace and control escapes identically to RegExp", () => {
    const spaces = [
      " ", "\t", "\n", "\r", "\f", "\v",
      "\u00a0", "\u1680", "\u2000", "\u2005", "\u200a",
      "\u2028", "\u2029", "\u202f", "\u205f", "\u3000", "\ufeff",
    ];
    const ws = compileSafeRegex("^\\s$");
    const nws = compileSafeRegex("^\\S$");
    for (const ch of spaces) {
      expect(ws.test(ch), `U+${ch.charCodeAt(0).toString(16)}`).toBe(true);
      expect(nws.test(ch), `U+${ch.charCodeAt(0).toString(16)}`).toBe(false);
    }
    expect(testSafeRegex("^\\cA$", "\x01")).toBe(true);
    expect(testSafeRegex("^\\cA$", "cA")).toBe(false);
    expect(testSafeRegex("^[\\cA]$", "\x01")).toBe(true);
    expect(testSafeRegex("^[\\cZ]$", "\x1a")).toBe(true);
  });
});
