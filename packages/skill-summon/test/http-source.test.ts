import { describe, expect, it, vi } from "vitest";

import {
  HttpGaiaRegistrySource,
  resolveConfiguredRegistryUrl,
} from "../src/index.js";

describe("HttpGaiaRegistrySource", () => {
  it("falls back when another client leaves a user-config placeholder literal", () => {
    expect(resolveConfiguredRegistryUrl(undefined, "https://default.test")).toBe(
      "https://default.test",
    );
    expect(
      resolveConfiguredRegistryUrl("${user_config.tree_url}", "https://default.test"),
    ).toBe("https://default.test");
    expect(
      resolveConfiguredRegistryUrl("https://custom.test/tree.json", "https://default.test"),
    ).toBe("https://custom.test/tree.json");
  });

  it("loads and caches the two public Gaia projections", async () => {
    const fetchFn = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      const body = url.endsWith("named.json")
        ? {
            generatedAt: "2026-07-16",
            buckets: {
              testing: [
                {
                  id: "example/health",
                  name: "Health",
                  contributor: "example",
                  genericSkillRef: "testing",
                  status: "named",
                  level: "2★",
                  description: "Runs tests.",
                  catalogRef: "example-health",
                  tags: [],
                  links: {},
                  evidence: [],
                },
              ],
            },
          }
        : {
            generatedAt: "2026-07-16T00:00:00Z",
            skills: [
              {
                id: "testing",
                name: "Testing",
                type: "basic",
                description: "Runs tests.",
                prerequisites: [],
                derivatives: [],
                evidence: [],
                status: "active",
              },
            ],
          };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    const source = new HttpGaiaRegistrySource({
      genericUrl: "https://example.test/generic.json",
      namedUrl: "https://example.test/named.json",
      fetchFn,
      now: () => new Date("2026-07-16T12:00:00Z"),
    });

    const first = await source.load();
    const second = await source.load();

    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(first.generic.skills[0]?.id).toBe("testing");
    expect(first.named.buckets.testing?.[0]?.id).toBe("example/health");
    expect(first.source).toEqual({
      kind: "tree",
      genericUrl: "https://example.test/generic.json",
      namedUrl: "https://example.test/named.json",
      fetchedAt: "2026-07-16T12:00:00.000Z",
    });
    expect(second).toEqual(first);
  });

  it("rejects an explicitly unsupported contract with remediation", async () => {
    const source = new HttpGaiaRegistrySource({
      fetchFn: async () =>
        new Response(JSON.stringify({ contractVersion: "gaia-public-v2" }), {
          status: 200,
        }),
    });

    await expect(source.load()).rejects.toThrow(
      /supports gaia-public-v1; install a compatible skill-summon version/i,
    );
  });

  it("rejects an incomplete generic projection with recovery guidance", async () => {
    const source = new HttpGaiaRegistrySource({
      genericUrl: "https://example.test/generic.json",
      namedUrl: "https://example.test/named.json",
      fetchFn: async (input) =>
        new Response(
          JSON.stringify(
            String(input).endsWith("named.json")
              ? { generatedAt: "2026-07-16", buckets: {} }
              : { generatedAt: "2026-07-16T00:00:00Z", skills: [] },
          ),
          { status: 200 },
        ),
    });

    await expect(source.load()).rejects.toThrow(
      /contains no skills.*restore\/regenerate/i,
    );
  });

  it("names the first problems of a damaged projection, not all of them", async () => {
    const name = `line\nbreak${"x".repeat(5000)}`;
    const load = (named: object): Promise<unknown> =>
      new HttpGaiaRegistrySource({
        genericUrl: "https://example.test/generic.json",
        namedUrl: "https://example.test/named.json",
        fetchFn: async (input) =>
          new Response(JSON.stringify(String(input).endsWith("named.json") ? named : { generatedAt: "2026-07-16", skills: [] })),
      }).load();
    const reason = (named: object): Promise<string> => load(named).then(() => "loaded", (error: Error) => error.message);

    const many = await reason({ generatedAt: "2026-07-16", buckets: { a: Array(2000).fill(0) } });
    expect(many).toMatch(/"buckets\.a\.0": .*"buckets\.a\.1": .*"buckets\.a\.2": .*; and 1997 more$/);
    expect(many.length).toBeLessThan(1000);

    const hostile = await reason({ generatedAt: "2026-07-16", buckets: { [name]: [0] } });
    expect(hostile).toContain("line\\nbreak");
    expect(hostile).not.toMatch(/\n|more$/);
    expect(hostile.length).toBeLessThan(1000);

    // The field at the end stays visible after a long name.
    const field = await reason({ generatedAt: "2026-07-16", buckets: { [name]: [{ id: 1 }] } });
    expect(field).toMatch(/xxx…\.0\.id": "Expected string/);
  });

  // DEL, CSI, bidi override, soft hyphen, line and paragraph separator, a tag character, ESC.
  const unseen = "\u007f\u009b\u202e\u00ad\u2028\u2029\u{e0041}\u001b";

  it("escapes characters a terminal would act on or not show", async () => {
    const load = (body: string): Promise<string> =>
      new HttpGaiaRegistrySource({
        genericUrl: "https://example.test/generic.json",
        namedUrl: "https://example.test/named.json",
        fetchFn: async (input) =>
          new Response(String(input).endsWith("named.json") ? body : JSON.stringify({ generatedAt: "2026-07-16", skills: [] })),
      }).load().then(() => "loaded", (error: Error) => error.message);

    const invalid = await load(JSON.stringify({ generatedAt: "2026-07-16", buckets: { [`a${unseen}b`]: [0] } }));
    expect(invalid).toContain(String.raw`a\u007f\u009b\u202e\u00ad\u2028\u2029\udb40\udc41\u001bb.0`);
    const broken = await load(`${unseen.at(-1)}[31m${unseen}`);
    expect(broken).toContain(String.raw`is not valid JSON: `);
    expect(broken).toContain(String.raw`\u001b[31m`);
    for (const text of [invalid, broken]) expect(text).not.toMatch(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u);
  });

  it("rejects cross-projection references from different builds", async () => {
    const source = new HttpGaiaRegistrySource({
      genericUrl: "https://example.test/generic.json",
      namedUrl: "https://example.test/named.json",
      fetchFn: async (input) =>
        new Response(
          JSON.stringify(
            String(input).endsWith("named.json")
              ? {
                  generatedAt: "2026-07-16",
                  buckets: {
                    missing: [
                      {
                        id: "example/orphan",
                        name: "Orphan",
                        contributor: "example",
                        genericSkillRef: "missing",
                        status: "named",
                        level: "2★",
                        description: "References a missing generic skill.",
                        tags: [],
                        links: {},
                        evidence: [],
                      },
                    ],
                  },
                }
              : {
                  generatedAt: "2026-07-16T00:00:00Z",
                  skills: [
                    {
                      id: "testing",
                      name: "Testing",
                      type: "basic",
                      description: "Runs tests.",
                      prerequisites: [],
                      derivatives: [],
                      evidence: [],
                      status: "active",
                    },
                  ],
                },
          ),
          { status: 200 },
        ),
    });

    await expect(source.load()).rejects.toThrow(
      /references a missing generic skill.*same Gaia build/i,
    );
  });
});
