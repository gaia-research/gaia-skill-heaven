import { execFile } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { afterEach, describe, expect, it } from "vitest";

import {
  PayloadCache,
  type PayloadIdentity,
  payloadCacheRoot,
} from "../src/summon/payload-cache.js";

const cleanupRoots: string[] = [];

afterEach(async () => {
  await Promise.all(
    cleanupRoots
      .splice(0)
      .map((root) => rm(root, { recursive: true, force: true })),
  );
});

describe("payload retention cache", () => {
  it("uses a default root that the session reaper cannot mistake for a session", () => {
    const configured = process.env.SKILL_SUMMON_CACHE_DIR;
    delete process.env.SKILL_SUMMON_CACHE_DIR;
    try {
      // The session reaper (session.ts) only reaps entries whose name starts
      // with "skill-summon-session-". The payload cache root must not match
      // that prefix, or the reaper would eventually delete the whole cache.
      expect(path.basename(payloadCacheRoot())).not.toMatch(
        /^skill-summon-session-/u,
      );
    } finally {
      if (configured !== undefined)
        process.env.SKILL_SUMMON_CACHE_DIR = configured;
    }
  });

  it("keys payloads by resolved commit and subpath", async () => {
    const root = await temporaryRoot();
    const source = await payload(root, "source", "one");
    const cache = new PayloadCache({
      root: path.join(root, "cache"),
      maxBytes: 4096,
    });
    const identity = item("a".repeat(40), "skills/review");

    expect(await cache.store(identity, source)).toBe(true);
    const hit = await cache.lookup(identity);

    expect(hit).toBeDefined();
    await expect(access(path.join(hit!, "SKILL.md"))).resolves.toBeUndefined();
    expect(
      await cache.lookup(item("b".repeat(40), "skills/review")),
    ).toBeUndefined();
    expect(
      await cache.lookup(item("a".repeat(40), "skills/other")),
    ).toBeUndefined();
  });

  it("evicts least-recently-used payloads to remain under its size cap", async () => {
    const root = await temporaryRoot();
    const cache = new PayloadCache({
      root: path.join(root, "cache"),
      maxBytes: 900,
    });
    const first = item("a".repeat(40), "first");
    const second = item("b".repeat(40), "second");

    expect(
      await cache.store(first, await payload(root, "first", "x".repeat(350))),
    ).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(
      await cache.store(second, await payload(root, "second", "y".repeat(350))),
    ).toBe(true);

    expect(await cache.lookup(first)).toBeUndefined();
    expect(await cache.lookup(second)).toBeDefined();
  });

  it("does not retain a payload larger than the total cap", async () => {
    const root = await temporaryRoot();
    const cache = new PayloadCache({
      root: path.join(root, "cache"),
      maxBytes: 10,
    });
    const identity = item("a".repeat(40), "large");

    expect(
      await cache.store(identity, await payload(root, "large", "too large")),
    ).toBe(false);
    expect(await cache.lookup(identity)).toBeUndefined();
  });

  it("finds the last commit seen for exactly one link, and remembers a bounded number of branches", async () => {
    const root = await temporaryRoot();
    const cache = new PayloadCache({ root: path.join(root, "cache"), maxBytes: 1 << 20 });
    const [one, two] = [item("a".repeat(40), "skills/review"), item("b".repeat(40), "skills/review")];
    await cache.store(one, await payload(root, "one", "one"));
    await cache.store(two, await payload(root, "two", "two"));
    const link = { repoUrl: one.repoUrl, branch: "main", subpath: one.subpath };
    expect(await cache.lastSaved(link)).toBeUndefined();

    await cache.sawLink(two, "main");
    await new Promise((resolve) => setTimeout(resolve, 5));
    await cache.sawLink(one, "main");
    await cache.sawLink(two, null);
    expect((await cache.lastSaved(link))?.identity).toEqual(one);
    expect((await cache.lastSaved({ ...link, branch: null }))?.identity).toEqual(two);
    for (const other of [{ branch: "next" }, { subpath: "skills" }, { repoUrl: "https://example.test/other.git" }]) {
      expect(await cache.lastSaved({ ...link, ...other })).toBeUndefined();
    }
    for (let count = 0; count < 20; count += 1) await cache.sawLink(one, `branch-${count}`);
    expect((await metadata(root, one)).links).toHaveLength(8);
    // Nothing is remembered for files that are not saved.
    await cache.sawLink(item("c".repeat(40), "skills/review"), "main");
    expect(await readdir(path.join(root, "cache", "entries"))).toHaveLength(2);
  });

  it("serves several servers at once, while each notes what it saw", async () => {
    const root = await temporaryRoot();
    const folder = path.join(root, "cache");
    const source = await payload(root, "source", "one");
    const saved = ["a", "b", "c"].map((letter) => item(letter.repeat(40), "skills/review"));
    for (const identity of saved) await new PayloadCache({ root: folder }).store(identity, source);
    const server = `
      const { PayloadCache } = await import("./src/summon/payload-cache.ts");
      const cache = new PayloadCache({ root: process.argv[1] });
      let missed = 0;
      for (let round = 0; round < 100; round += 1) {
        for (const identity of JSON.parse(process.argv[2])) {
          if (await cache.lookup(identity) === undefined) missed += 1;
          await cache.prune();
          await cache.sawLink(identity, "main");
        }
      }
      console.log(missed);`;
    const runs = await Promise.all(Array.from({ length: 4 }, () => promisify(execFile)(
      process.execPath,
      ["--import", "tsx", "--input-type=module", "-e", server, folder, JSON.stringify(saved)],
      { cwd: path.resolve(import.meta.dirname, "..") },
    )));
    expect(runs.map(({ stdout }) => stdout.trim())).toEqual(["0", "0", "0", "0"]);
    expect(await readdir(path.join(folder, "entries"))).toHaveLength(3);
    const link = { repoUrl: saved[0]!.repoUrl, branch: "main", subpath: saved[0]!.subpath };
    expect(await new PayloadCache({ root: folder }).lastSaved(link)).toBeDefined();
  }, 60_000);

  it("does not give out saved files that were changed, and replaces them when they are fetched again", async () => {
    const root = await temporaryRoot();
    const cache = new PayloadCache({ root: path.join(root, "cache"), maxBytes: 4096 });
    const identity = item("a".repeat(40), "skills/review");
    const source = await payload(root, "source", "one");
    await cache.store(identity, source);
    await writeFile(path.join((await cache.lookup(identity))!, "SKILL.md"), "changed");
    expect(await cache.lookup(identity)).toBeUndefined();

    await cache.store(identity, source);
    await writeFile(path.join((await cache.lookup(identity))!, "more.md"), "");
    expect(await cache.store(identity, source)).toBe(true);
    expect(await readdir((await cache.lookup(identity))!)).toEqual(["SKILL.md"]);
  });

  it("reads the entries of an earlier version, and gives them a hash only when the files are fetched again", async () => {
    const root = await temporaryRoot();
    const cache = new PayloadCache({ root: path.join(root, "cache"), maxBytes: 4096 });
    const identity = item("a".repeat(40), "skills/review");
    const source = await payload(root, "source", "one");
    await cache.store(identity, source);
    expect(cache.wasChecked((await cache.lookup(identity))!)).toBe(true);
    const { digest, ...old } = await metadata(root, identity);
    expect(digest).toBeDefined();
    await writeFile(await metadataFile(root, identity), JSON.stringify(old));

    const link = { repoUrl: identity.repoUrl, branch: "main", subpath: identity.subpath };
    expect(await cache.lastSaved(link)).toBeUndefined();
    expect(await cache.lookup(identity)).toBeDefined();
    await cache.sawLink(identity, "main");
    expect((await cache.lastSaved(link))?.identity).toEqual(identity);
    expect((await metadata(root, identity)).digest).toBeUndefined();
    expect(cache.wasChecked((await cache.lookup(identity))!)).toBe(false);
    await cache.store(identity, source);
    expect((await metadata(root, identity)).digest).toBe(digest);
  });

  it("knows a copy that misses a file, has another one or a changed one", async () => {
    const root = await temporaryRoot();
    const cache = new PayloadCache({ root: path.join(root, "cache"), maxBytes: 4096 });
    const identity = item("a".repeat(40), "skills/review");
    await cache.store(identity, await payload(root, "source", "one"));
    const saved = (await cache.lookup(identity))!;
    const copy = await payload(root, "copy", "one");
    expect(await cache.copiedWhole(saved, copy)).toBe(true);
    await writeFile(path.join(copy, "more.md"), "");
    expect(await cache.copiedWhole(saved, copy)).toBe(false);
    await rm(path.join(copy, "more.md"));
    await writeFile(path.join(copy, "SKILL.md"), "two");
    expect(await cache.copiedWhole(saved, copy)).toBe(false);
  });
});

async function metadataFile(root: string, { commit }: PayloadIdentity): Promise<string> {
  const entries = path.join(root, "cache", "entries");
  for (const entry of await readdir(entries)) {
    const file = path.join(entries, entry, "metadata.json");
    if (JSON.parse(await readFile(file, "utf8")).commit === commit) return file;
  }
  throw new Error("no such entry");
}

async function metadata(root: string, identity: PayloadIdentity): Promise<{ digest?: string; links?: unknown[] }> {
  return JSON.parse(await readFile(await metadataFile(root, identity), "utf8"));
}

function item(commit: string, subpath: string): PayloadIdentity {
  return { repoUrl: "https://example.test/repo.git", commit, subpath };
}

async function temporaryRoot(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "skill-summon-payload-cache-test-"));
  cleanupRoots.push(root);
  return root;
}

async function payload(
  root: string,
  name: string,
  content: string,
): Promise<string> {
  const directory = path.join(root, name);
  await mkdir(directory);
  await writeFile(path.join(directory, "SKILL.md"), content);
  return directory;
}
