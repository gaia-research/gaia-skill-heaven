import { describe, expect, it } from "vitest";

import { classifyCardLane } from "../src/campaign/gate.js";

// The regex reading `isYamlTrue` replaced (CodeQL js/polynomial-redos on PR #256).
// Kept here only as the oracle the linear reading must agree with.
function regexOracle(value: string): boolean {
  const bare = value
    .replace(/\s+#.*$/u, "")
    .trim()
    .replace(/^(["'])(.*)\1$/u, "$2")
    .trim()
    .toLowerCase();
  return bare === "true" || bare === "yes" || bare === "on" || bare === "y";
}

function laneFor(flag: unknown) {
  return classifyCardLane({
    skill: { frontmatter: { "disable-model-invocation": flag } },
  });
}

describe("classifyCardLane: disable-model-invocation read as a YAML boolean", () => {
  const cases = [
    "true",
    "TRUE",
    " yes ",
    "on",
    "Y",
    "'yes'",
    '"true"',
    '"true" # set by author',
    "true # comment",
    "true\t#comment",
    "true#not-a-comment",
    "#true",
    " #true",
    "true\n# trailing comment line",
    "true # c\nmore",
    "x\ntrue # c",
    "'true",
    "\"yes'",
    "'\"on\"'",
    '"tr\nue"',
    "false",
    "no",
    "off",
    "n",
    "",
    "   ",
    "yes please",
    "true # a # b",
    "on  ",
  ];

  it.each(cases)("agrees with the previous regex reading for %j", (flag) => {
    const expected = regexOracle(flag) ? "human-led" : "unclassified";
    expect(laneFor(flag)).toBe(expected);
  });

  it("treats a boolean true as set and other types as unset", () => {
    expect(laneFor(true)).toBe("human-led");
    expect(laneFor(false)).toBe("unclassified");
    expect(laneFor(1)).toBe("unclassified");
    expect(laneFor(undefined)).toBe("unclassified");
  });

  it("reads adversarial whitespace and ' #' runs in linear time", () => {
    const spaces = `${" ".repeat(200_000)}\n`;
    const hashes = `${" #".repeat(100_000)}\n`;
    const started = performance.now();
    expect(laneFor(spaces)).toBe("unclassified");
    expect(laneFor(hashes)).toBe("unclassified");
    expect(laneFor(`true${" ".repeat(200_000)}#x`)).toBe("human-led");
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});
