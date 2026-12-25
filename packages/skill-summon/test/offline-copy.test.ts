// #396, SPEC 3.3: "once a skill is summoned, that summon persists locally", also when its link
// points to a branch and the network is gone. git itself is in clone.test.ts; here it is stood in.
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildSkillIndex, sha256 } from "skill-zero";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const clone = vi.hoisted(() => ({ resolveRemoteCommit: vi.fn(), ensureCachedRepo: vi.fn() }));
vi.mock("../src/summon/clone.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/summon/clone.js")>()),
  ...clone,
}));

import { createConfiguredService } from "../src/configured-service.js";
import { DEFAULT_SKILL_SOURCE } from "../src/data/configured-source.js";
import { createSkillSummonMcpServer, type ElicitationClient } from "../src/index.js";
import { RepositoryUnreachableError, SHORT_WAIT_MS } from "../src/summon/clone.js";
import { PayloadCache, payloadCacheRoot } from "../src/summon/payload-cache.js";
import { openSession, type SummonSession } from "../src/summon/session.js";
import { summon, type SummonOptions } from "../src/summon/summon.js";
import { errorFields } from "./error-fields.js";

const ID = "acme/release-notes";
const PART = "acme/changelog";
const SUITE = "acme/launch-pack";
const OUTER = "acme/whole-year";
const COMMIT = "a".repeat(40);
const NEWER = "b".repeat(40);

function catalog({ branch = "main", humanLed = false, links = {} as Record<string, string> } = {}): typeof fetch {
  const skill = (name: string, extra: object = {}) => ({
    id: `acme/${name}`, name, contributor: "acme", description: `The ${name} skill.`, level: "3★", trustMagnitude: 321, overallTrustGrade: "A",
    links: { github: `https://github.com/acme/skills/blob/${branch}/${name}/SKILL.md` }, ...(links[name] ? { links: { github: links[name] } } : {}), ...extra,
  });
  const index = buildSkillIndex({
    projection: { buckets: { writing: [skill("release-notes", humanLed ? { invocation: "human" } : {}), skill("changelog"), skill("launch-pack", { suiteComponents: [ID, PART] }), skill("whole-year", { suiteComponents: [SUITE] })] as never } },
    source: DEFAULT_SKILL_SOURCE,
    sourceDigest: sha256("offline"),
    builderVersion: "skill-index-builder/0.2.0",
    generatedAt: "2026-12-01T00:00:00.000Z",
    sourceWorkflow: "gaia-skill-tree/scripts/generateNamedIndex.py -> registry/named-skills.json",
  });
  delete index.stats.floor;
  delete index.stats.floorCalibration;
  return async (url) => String(url).endsWith("/skill-index.json") ? new Response(JSON.stringify(index)) : new Response("", { status: 404 });
}
const noNetwork: typeof fetch = async () => {
  throw new Error("ECONNREFUSED");
};

const cleanups: Array<() => Promise<unknown>> = [];
async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "offline-copy-"));
  cleanups.push(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
async function session(): Promise<SummonSession> {
  const opened = await openSession();
  cleanups.push(() => opened.close());
  return opened;
}

beforeEach(async () => {
  // The default cache folder, in a temporary folder of this test's own.
  const temporary = await tempDir();
  for (const name of ["TMPDIR", "TMP", "TEMP"]) vi.stubEnv(name, temporary);
  for (const name of ["SKILL_SUMMON_SESSION", "SKILL_SUMMON_CACHE_DIR", "SKILL_SOURCE_SETTING"]) vi.stubEnv(name, undefined);
});
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.unstubAllEnvs();
});

async function online(commit = COMMIT): Promise<void> {
  const repoPath = await tempDir();
  for (const name of ["release-notes", "changelog", "launch-pack", "whole-year"]) {
    await mkdir(path.join(repoPath, name));
    await writeFile(path.join(repoPath, name, "SKILL.md"), `---\nname: ${name}\ndescription: Fixture.\n---\n# ${commit}\n`);
    await writeFile(path.join(repoPath, name, `${commit.slice(0, 4)}.md`), "");
  }
  clone.resolveRemoteCommit.mockReset().mockResolvedValue(commit);
  clone.ensureCachedRepo.mockReset().mockResolvedValue({ path: repoPath, cloneSeconds: 0, warm: false, commit });
}
function offline(error: Error = new RepositoryUnreachableError("Could not resolve host: github.com")): void {
  clone.resolveRemoteCommit.mockReset().mockRejectedValue(error);
  clone.ensureCachedRepo.mockReset().mockRejectedValue(new Error("no network"));
}
function service(fetchFn = catalog()) {
  const { SKILL_SOURCE_SETTING, SKILL_SUMMON_CACHE_DIR } = process.env;
  return createConfiguredService({ env: { SKILL_SOURCE_SETTING, SKILL_SUMMON_CACHE_DIR }, fetchFn });
}
type Ask = Partial<SummonOptions> & { fetchFn?: typeof fetch; active?: SummonSession };
const ask = async ({ fetchFn, active, ...options }: Ask = {}) =>
  summon(service(fetchFn), active ?? (await session()), { query: ID, surface: "any", ...options });

describe("a skill with a branch link, summoned before, with no network (#396)", () => {
  it("comes in when the person asks by hand, and the note and the card say which commit and from when", async () => {
    const before = new Date().toISOString();
    await online();
    expect((await ask()).summoned[0]!.offlineCopy).toBeUndefined();
    offline();
    // A saved catalog is not read back on Windows.
    for (const fetchFn of process.platform === "win32" ? [catalog()] : [catalog(), noNetwork]) {
      const outcome = await ask({ fetchFn });
      const skill = outcome.summoned[0]!;
      const { commit, at } = skill.offlineCopy!;
      expect(commit).toBe(COMMIT);
      expect(at >= before && at <= new Date().toISOString()).toBe(true);
      // The default folder counts as it does for a link to a commit.
      expect(skill).toMatchObject({ source: DEFAULT_SKILL_SOURCE, cacheSource: "payload", trustMagnitude: 321 });
      expect(skill.savedCopy).toBeUndefined();
      expect(outcome.ranking.canonicalTree).toBe(true);
      expect(outcome.sourceNote).toContain(
        `Saved files were used, because the repository could not be reached: ${ID} from commit ${COMMIT}, where "main" was on ${at}. That can have changed since.`,
      );
      expect(skill.card).toContain(`  Commit: "${COMMIT}", where "main" was on "${at}". Its repository could not be reached`);
    }
  });

  it.each([undefined, "hell", "heaven"] as const)("does not on its own (surface %s), and the result says that it is there", async (surface) => {
    await online();
    await ask();
    offline();
    const outcome = await ask({ surface });
    expect(outcome.summoned).toEqual([]);
    expect(outcome.skipped[0]!.reason).toMatch(new RegExp(`^The repository of ${ID} could not be reached \\(Could not resolve host: github.com\\)\\. A copy saved from commit ${COMMIT} exists, last seen on .*Z\\. It can be out of date, so it was not used\\. Tell the person; do not summon it again unless they then ask for this skill by name\\.$`, "u"));
    expect(outcome.sourceNote).toContain(`The repository of ${ID} could not be reached. A last saved copy exists. It can be out of date, so it was not used. Tell the person;`);
    expect(JSON.stringify([outcome.sourceNote, outcome.skipped])).not.toMatch(/surface|\bany\b/u);
  });

  it("is the last commit seen, not the last one saved", async () => {
    for (const commit of [COMMIT, NEWER, COMMIT]) {
      await online(commit);
      await ask();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    offline();
    expect((await ask()).summoned[0]!.offlineCopy!.commit).toBe(COMMIT);
  });

  it("does not when the repository answered, for another branch, or after the saved files were changed", async () => {
    await online();
    await ask();
    offline(new Error("fatal: repository 'https://github.com/acme/skills.git/' not found"));
    const refused = await ask();
    expect(refused.summoned).toEqual([]);
    expect(refused.skipped[0]!.reason).toContain("not found");

    offline();
    expect((await ask({ fetchFn: catalog({ branch: "next" }) })).summoned).toEqual([]);
    const entries = path.join(payloadCacheRoot(), "entries");
    for (const entry of await readdir(entries)) await writeFile(path.join(entries, entry, "payload", "extra.md"), "");
    expect((await ask()).summoned).toEqual([]);
  });

  it("is that folder's and not canonical when the files are in a SKILL_SUMMON_CACHE_DIR folder nothing vouches for", async () => {
    vi.stubEnv("SKILL_SOURCE_SETTING", "");
    const folder = await tempDir();
    vi.stubEnv("SKILL_SUMMON_CACHE_DIR", folder);
    await online();
    await ask();
    offline();
    const outcome = await ask();
    const skill = outcome.summoned[0]!;
    expect(skill).toMatchObject({ source: folder, savedCopy: true, canonicalTree: false, offlineCopy: { commit: COMMIT }, arbor: { canonicalSource: false } });
    expect(skill.card).not.toMatch(/Trust:|321/u);
    expect(outcome).toMatchObject({ source: folder, ranking: { canonicalTree: false } });
    expect(outcome.sourceNote).toContain("That copy is not canonical. Saved files were used, because the repository could not be reached: ");
    const automatic = await ask({ surface: "hell" });
    expect(automatic.summoned).toEqual([]);
    expect(automatic.skipped[0]!.reason).toContain(`A copy saved in the folder ${folder} exists. It is not canonical`);
  });

  it("gives way to the live one in the same session when the network is back", async () => {
    await online();
    await ask();
    offline();
    const active = await session();
    expect((await ask({ active })).summoned[0]!.offlineCopy).toBeDefined();
    await online(NEWER);
    const live = (await ask({ active })).summoned[0]!;
    expect(live.offlineCopy).toBeUndefined();
    expect((await readdir(live.path)).sort()).toEqual(["SKILL.md", "bbbb.md"]);
  });

  it("a suite waits once for a host that does not answer", async () => {
    await online();
    await ask({ query: SUITE });
    offline(new RepositoryUnreachableError("no answer within 10 seconds", 10));
    const outcome = await ask({ query: SUITE });
    expect(outcome.summoned.map((skill) => skill.id).sort()).toEqual([PART, SUITE, ID].sort());
    expect(clone.resolveRemoteCommit).toHaveBeenCalledTimes(1);
    expect(outcome.sourceNote).toContain("Saved files were used, because the repository did not answer within 10 seconds: ");
    expect(outcome.sourceNote).not.toContain("could not be reached");
    expect(outcome.cards.join()).toContain("Its repository did not answer within 10 seconds, so this is the copy saved then");
  });

  it("names the parts of a suite by commit, and a refused part with its reason, each reason once", async () => {
    await online();
    await ask({ query: OUTER });
    await online(NEWER);
    await ask({ query: PART });
    offline();
    const outcome = await ask({ query: SUITE });
    const at = Object.fromEntries(outcome.summoned.map((skill) => [skill.id, skill.offlineCopy!.at]));
    expect(outcome.sourceNote).toContain(
      `could not be reached: ${ID}, ${SUITE} from commit ${COMMIT}, where "main" was on ${at[SUITE]}; ${PART} from commit ${NEWER}, where "main" was on ${at[PART]}. That can have changed since.`,
    );

    const refused = "the repository could not be reached, and the saved copy was not used, because it can be out of date";
    const suite = `Suite ${SUITE}: 0/3 installed. Failed: ${ID}, ${PART}, ${SUITE} (${refused})`;
    const reasonFor = async (query: string) =>
      (await ask({ query, surface: "hell" })).skipped.find((skip) => skip.id === query)!.reason;
    expect(await reasonFor(SUITE)).toBe(suite);
    expect(await reasonFor(OUTER)).toBe(`Suite ${OUTER}: 0/2 installed. Failed: ${SUITE} (${suite}); ${OUTER} (${refused})`);
  });

  const waits = () => clone.resolveRemoteCommit.mock.calls.map((call) => call[2] as number | undefined);

  it("gives a slow server the whole wait, unless the person asked and there is a copy to use instead", async () => {
    await online();
    await ask();
    expect(waits()).toEqual([undefined]);
    await online();
    await ask();
    await ask({ surface: "hell" });
    await ask({ surface: "any", canUseOfflineCopy: () => false });
    await ask({ fetchFn: catalog({ branch: "next" }) });
    expect(waits()).toEqual([SHORT_WAIT_MS, undefined, undefined, undefined]);

    const entries = path.join(payloadCacheRoot(), "entries");
    for (const entry of await readdir(entries)) await writeFile(path.join(entries, entry, "payload", "extra.md"), "");
    await online();
    await ask();
    expect(waits()).toEqual([undefined]);
  });

  it.each([
    ["https://example.invalid:99999/a/b.git", "not a valid port"],
    ["https://example.invalid:zz/a/b.git", "not a valid port"],
    ["https://github.com/acme/skills/blob/main/%zz/SKILL.md", "has a source link that cannot be used"],
    [`https://example.test/${"a".repeat(3000)}`, "an address cannot be longer than 2,000 characters"],
  ])("one part with a bad address (%.60s) does not keep the others of its suite out", async (address, why) => {
    await online();
    clone.resolveRemoteCommit.mockImplementation(async (url: string) => {
      if (url.includes("example.invalid")) throw new Error("not a valid port");
      return COMMIT;
    });
    const outcome = await ask({ query: SUITE, fetchFn: catalog({ links: { changelog: address } }) });
    expect(outcome.summoned.map((skill) => skill.id).sort()).toEqual([SUITE, ID].sort());
    const { reason } = outcome.skipped.find((skip) => skip.id === SUITE)!;
    expect(reason).toContain(`Suite ${SUITE}: 2/3 installed. Failed: ${PART} (`);
    expect(reason).toContain(why);
    expect(reason).not.toContain("a".repeat(100));
  });

  it("a preview does not offer a skill whose link is too long, says why, and prints no long address", async () => {
    await online();
    const fetchFn = catalog({ links: { "release-notes": `https://example.test/${"a".repeat(3000)}` } });
    const why = `Skill '${ID}' has a source link that cannot be used: an address cannot be longer than 2,000 characters`;
    const preview = await ask({ fetchFn, preview: true });
    expect(preview.previewed.map((skill) => skill.id)).not.toContain(ID);
    expect(preview.skipped).toEqual([{ id: ID, name: "release-notes", reason: why }]);
    // The same reason as from the summon itself, and no offer from another search either.
    expect((await ask({ fetchFn })).skipped).toEqual(preview.skipped);
    const search = { query: "acme skill", preview: true } as const;
    const offers = ({ previewed, alternatives }: Awaited<ReturnType<typeof ask>>) => [...previewed, ...alternatives].map((skill) => skill.id);
    expect(offers(await ask(search))).toContain(ID);
    const other = await ask({ ...search, fetchFn });
    expect(offers(other)).toContain(PART);
    expect(offers(other)).not.toContain(ID);
    expect(JSON.stringify([preview, other])).not.toContain("a".repeat(100));

    for (const source of ["https://example.test/", "git@example.test:", "/folder/"]) {
      const error = await ask({ source: source + "a".repeat(3000) }).catch((reason: Error) => reason);
      expect((error as Error).message).toBe("Could not resolve source: an address cannot be longer than 2,000 characters.");
    }
  });

  it("asks every ssh host for itself, also after another one did not answer", async () => {
    const root = await tempDir();
    await writeFile(path.join(root, "SKILL.md"), "---\nname: any\ndescription: Fixture.\n---\n");
    const fetchFn = catalog({ links: { "release-notes": "git@one.invalid:acme/a", changelog: "git@two.invalid:acme/b", "launch-pack": "git@one.invalid:acme/c" } });
    await online();
    clone.ensureCachedRepo.mockResolvedValue({ path: root, cloneSeconds: 0, warm: false, commit: COMMIT });
    await ask({ query: SUITE, fetchFn });
    offline(new RepositoryUnreachableError("no answer within 10 seconds", 10));
    expect((await ask({ query: SUITE, fetchFn })).summoned).toHaveLength(3);
    expect(clone.resolveRemoteCommit.mock.calls.map((call) => call[0])).toEqual(["git@one.invalid:acme/a", "git@two.invalid:acme/b"]);
  });

  /** Another server removes something of the saved files at the moment they are given out. */
  async function whenGivenOut(remove: (saved: string) => Promise<void>, act: () => Promise<void>): Promise<void> {
    const { lookup } = PayloadCache.prototype;
    const spy = vi.spyOn(PayloadCache.prototype, "lookup").mockImplementation(async function (this: PayloadCache, identity) {
      const saved = await lookup.call(this, identity);
      if (saved !== undefined) await remove(saved);
      return saved;
    });
    try {
      await act();
    } finally {
      spy.mockRestore();
    }
  }

  async function savedEntries(): Promise<string[]> {
    const entries = path.join(payloadCacheRoot(), "entries");
    return (await readdir(entries)).map((name) => path.join(entries, name));
  }
  async function savedEntry(commit = COMMIT): Promise<string> {
    for (const entry of await savedEntries()) {
      if (JSON.parse(await readFile(path.join(entry, "metadata.json"), "utf8")).commit === commit) return entry;
    }
    throw new Error("no such entry");
  }
  const savedFiles = async (commit?: string) => (await readdir(path.join(await savedEntry(commit), "payload"))).sort();

  /** The summon has asked the server: what it looks up from now on is what it uses. */
  const askedAlready = () => clone.resolveRemoteCommit.mock.calls.length > 0;

  it("fetches the files when one that is not SKILL.md is gone, and does not deliver what is left", async () => {
    const one = (saved: string) => rm(path.join(saved, "aaaa.md"));
    await online();
    await ask();
    await online();
    await whenGivenOut(one, async () => {
      const [skill] = (await ask({ surface: "hell" })).summoned;
      expect(skill).toMatchObject({ id: ID, cacheSource: "remote", fileCount: 2 });
      expect((await readdir(skill!.path)).sort()).toEqual(["SKILL.md", "aaaa.md"]);
    });
    await ask();
    offline();
    await whenGivenOut(async (saved) => (askedAlready() ? one(saved) : undefined), async () => {
      const outcome = await ask();
      expect(outcome.summoned).toEqual([]);
      expect(outcome.skipped[0]!.reason).toBe(`The saved files of '${ID}' were changed or removed while they were copied.`);
    });
  });

  it("neither delivers nor saves a file that was only added to the saved ones", async () => {
    await online();
    await ask();
    await online();
    const active = await session();
    await whenGivenOut((saved) => writeFile(path.join(saved, "added.md"), "added"), async () => {
      const [skill] = (await ask({ surface: "hell", active })).summoned;
      expect(skill).toMatchObject({ id: ID, cacheSource: "remote", fileCount: 2 });
      expect((await readdir(skill!.path)).sort()).toEqual(["SKILL.md", "aaaa.md"]);
    });
    expect(await savedFiles()).toEqual(["SKILL.md", "aaaa.md"]);
    expect(await readdir(active.cacheRoot)).toEqual([]);
  });

  it("does not mix a skill with the files that another link of it put in the session", async () => {
    const active = await session();
    await online();
    await ask({ active });
    await online(NEWER);
    const [skill] = (await ask({ active, fetchFn: catalog({ branch: "next" }) })).summoned;
    expect((await readdir(skill!.path)).sort()).toEqual(["SKILL.md", "bbbb.md"]);
    expect(await savedFiles(NEWER)).toEqual(["SKILL.md", "bbbb.md"]);
  });

  it("fetches into a folder of its own when several summons need the same repository at once", async () => {
    await online();
    const active = await session();
    // Each fetch ends only when all three have begun: one that starts later finds the skill in the session.
    const fetched = await clone.ensureCachedRepo();
    let allBegan!: () => void;
    const began = new Promise<void>((resolve) => (allBegan = resolve));
    clone.ensureCachedRepo.mockReset().mockImplementation(async () => {
      if (clone.ensureCachedRepo.mock.calls.length === 3) allBegan();
      await began;
      return fetched;
    });
    await Promise.all([ID, PART, ID].map((query) => ask({ query, active, surface: "hell" })));
    const folders = clone.ensureCachedRepo.mock.calls.map(([folder]) => folder as string);
    expect(new Set(folders).size).toBe(3);
    expect(folders.every((folder) => path.dirname(folder) === active.cacheRoot)).toBe(true);
  });

  it("delivers the whole skill to each of several summons at once", async () => {
    await online();
    await ask({ fetchFn: catalog({ branch: COMMIT }) });
    const active = await session();
    const outcomes = await Promise.all(Array.from({ length: 6 }, () => ask({ active, surface: "hell", fetchFn: catalog({ branch: COMMIT }) })));
    expect(outcomes.map(({ summoned, skipped }) => [summoned[0]?.fileCount, skipped])).toEqual(outcomes.map(() => [2, []]));
    expect((await readdir(outcomes[0]!.summoned[0]!.path)).sort()).toEqual(["SKILL.md", "aaaa.md"]);
    expect(await readdir(active.skillsRoot)).toEqual(["acme__release-notes"]);
  });

  it("delivers a link's own files again after another link of the same skill was used", async () => {
    const active = await session();
    for (const [commit, branch] of [[COMMIT, "main"], [NEWER, "next"], [COMMIT, "main"]] as const) {
      await online(commit);
      const [skill] = (await ask({ active, fetchFn: catalog({ branch }) })).summoned;
      expect((await readdir(skill!.path)).sort()).toEqual(["SKILL.md", `${commit.slice(0, 4)}.md`]);
    }
    // And the same link once more is still answered from the session.
    expect((await ask({ active })).summoned).toMatchObject([{ cacheSource: "session" }]);
  });

  it.each([true, false])("gives the skill or the true reason when the saved files go while they are copied (online: %s)", async (connected) => {
    const fetchFn = catalog({ branch: COMMIT });
    const seen: string[] = [];
    for (let round = 0; round < 40 && seen.filter((result) => result !== "payload").length < 8; round += 1) {
      await online();
      const { path: repoPath } = await clone.ensureCachedRepo();
      await Promise.all(Array.from({ length: 100 }, (_, n) => writeFile(path.join(repoPath, "release-notes", `part-${n}.md`), "")));
      await ask({ fetchFn });
      if (!connected) {
        offline();
        clone.resolveRemoteCommit.mockResolvedValue(COMMIT);
      }
      let removed: Promise<void> | undefined;
      await whenGivenOut(async (saved) => {
        removed ??= new Promise((resolve) => setTimeout(resolve, round % 10)).then(async () => {
          // SKILL.md stays longest: then nothing else shows that files are gone.
          for (const name of (await readdir(saved).catch(() => [])).reverse()) await rm(path.join(saved, name), { force: true });
        });
      }, async () => {
        const { summoned, skipped } = await ask({ fetchFn });
        await removed;
        for (const skill of summoned) expect(skill.fileCount).toBe(102);
        seen.push(skipped[0]?.reason ?? summoned[0]!.cacheSource);
      });
    }
    const gone = `The saved files of '${ID}' were changed or removed while they were copied. Could not clone https://github.com/acme/skills.git: Pinned commit ${COMMIT} could not be fetched: no network`;
    expect(seen.filter((result) => !["payload", connected ? "remote" : gone].includes(result))).toEqual([]);
    expect(seen).toContain(connected ? "remote" : gone);
  }, 120_000);

  it("fetches files saved before 0.1.10 again, and uses them as they are when that fails", async () => {
    const older = async () => {
      const entry = await savedEntry();
      const { digest: _digest, ...metadata } = JSON.parse(await readFile(path.join(entry, "metadata.json"), "utf8"));
      await writeFile(path.join(entry, "metadata.json"), JSON.stringify(metadata));
      await rm(path.join(entry, "payload", "aaaa.md"));
    };
    const fetchFn = catalog({ branch: COMMIT });
    await online();
    await ask({ fetchFn });
    await older();
    offline();
    clone.resolveRemoteCommit.mockResolvedValue(COMMIT);
    expect((await ask({ fetchFn })).summoned).toMatchObject([{ cacheSource: "payload", cache: "warm", fileCount: 1 }]);
    expect(await savedFiles()).toEqual(["SKILL.md"]);
    await online();
    expect((await ask({ fetchFn })).summoned).toMatchObject([{ cacheSource: "remote", fileCount: 2 }]);
    expect((await ask({ fetchFn })).summoned).toMatchObject([{ cacheSource: "payload", fileCount: 2 }]);
    expect(await savedFiles()).toEqual(["SKILL.md", "aaaa.md"]);
  });

  it("waits once for a server that gives no answer about files saved before 0.1.10", async () => {
    const fetchFn = catalog({ branch: COMMIT });
    await online();
    await ask({ query: SUITE, fetchFn });
    for (const entry of await savedEntries()) {
      const { digest: _digest, ...metadata } = JSON.parse(await readFile(path.join(entry, "metadata.json"), "utf8"));
      await writeFile(path.join(entry, "metadata.json"), JSON.stringify(metadata));
    }
    offline();
    clone.resolveRemoteCommit.mockResolvedValue(COMMIT);
    clone.ensureCachedRepo.mockReset().mockRejectedValue(new Error("no answer", { cause: { killed: true } }));
    expect((await ask({ query: SUITE, fetchFn })).summoned).toHaveLength(3);
    expect(clone.ensureCachedRepo).toHaveBeenCalledTimes(1);
  });

  it.each([undefined, "hell", "any"] as const)("says that a saved copy is gone when it vanishes, and offers none (surface %s)", async (surface) => {
    await online();
    await ask({ query: SUITE });
    offline();
    await whenGivenOut(async (saved) => (askedAlready() ? rm(path.dirname(saved), { recursive: true }) : undefined), async () => {
      const outcome = await ask({ surface });
      expect(outcome.summoned).toEqual([]);
      expect(outcome.skipped[0]!.reason).toBe(`The repository of ${ID} could not be reached (Could not resolve host: github.com), and the saved copy was removed at that moment.`);
      expect(JSON.stringify(outcome)).not.toMatch(/resolves outside|saved copy exists/u);
    });
  });

  it.each([true, false])("fetches the files when another server removes the saved ones before they are copied (their folder: %s)", async (all) => {
    await online();
    await ask();
    await online();
    await whenGivenOut((saved) => rm(all ? path.dirname(saved) : path.join(saved, "SKILL.md"), { recursive: true }), async () => {
      // With the ordinary wait: the short one looks for the files first.
      const outcome = await ask({ surface: "hell" });
      expect(outcome.summoned).toMatchObject([{ id: ID, cacheSource: "remote" }]);
      expect(outcome.skipped).toEqual([]);
      expect(clone.ensureCachedRepo.mock.calls.map((call) => call[2])).toEqual([COMMIT]);
    });
  });

  it("asks again for a suite's part that has no saved copy, also when the host gave no answer for another part", async () => {
    await online();
    await ask({ query: PART });
    await online();
    clone.resolveRemoteCommit.mockImplementation(async (_url, _branch, wait) => {
      if (wait !== undefined) throw new RepositoryUnreachableError("no answer within 10 seconds", wait / 1000);
      return COMMIT;
    });
    const outcome = await ask({ query: SUITE });
    expect(outcome.summoned.map((skill) => [skill.id, skill.offlineCopy !== undefined])).toEqual([[ID, false], [PART, true], [SUITE, false]]);
  });
});

describe("the same in an Ultra campaign (#396)", () => {
  type Result = { isError?: boolean; structuredContent?: Record<string, unknown>; _meta?: Record<string, unknown> };

  async function campaign(fetchFn: typeof fetch, elicit?: ElicitationClient) {
    const active = await session();
    vi.stubEnv("SKILL_SUMMON_SESSION", active.root);
    const server = createSkillSummonMcpServer({ service: service(fetchFn), ...(elicit ? { elicit } : {}) });
    const client = new Client({ name: "offline-copy-test", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    cleanups.push(() => client.close(), () => server.close());
    const call = async (name: string, args: Record<string, unknown>) => (await client.callTool({ name, arguments: args })) as Result;
    expect((await call("campaign", {
      op: "plan",
      goal: "Ship",
      strategy: "Write, check.",
      phases: [{ name: "Write", rung: "high", queries: ["release notes"], skills: [], units: ["Notes"] }],
      acceptanceCommands: ["npm test"],
      recoverLimit: 1,
      reopenLimit: 1,
      sessionRetention: 1,
    })).isError).not.toBe(true);
    return call;
  }
  const errorOf = (result: Result) => errorFields(result).error as { code: string; message: string };
  const saved = (id: string) => `The repository of ${id} could not be reached. The copy saved from commit ${COMMIT.slice(0, 12)}, last seen on ${new Date().toISOString().slice(0, 10)} would be used, and it can be out of date.`;

  it.each([false, true])("is not summoned automatically, and is when the person says yes to it, each time anew (human-led: %s)", async (humanLed) => {
    const fetchFn = catalog({ humanLed });
    await online();
    await ask({ fetchFn });
    offline();
    const asked: string[] = [];
    let answers = ["Yes", "Yes"];
    const call = await campaign(fetchFn, async (request) => {
      asked.push(request.message);
      return { action: "accept", content: { answer: answers[asked.length - 1] ?? "No" } };
    });
    const automatic = await call("summon", { query: ID, surface: "hell" });
    expect(automatic.isError === true || (automatic.structuredContent!.summoned as unknown[]).length === 0).toBe(true);
    if (!humanLed) {
      expect(errorOf(automatic)).toMatchObject({ code: "offline-copy" });
      expect(errorOf(automatic).message).toMatch(new RegExp(`^The repository of ${ID} could not be reached, and the saved copy \\(commit ${COMMIT}, last seen on .*Z\\) can be out of date, so it is not summoned automatically; the person can ask for it by name\\.$`, "u"));
    }
    expect(asked).toEqual([]);

    const byHand = await call("summon", { query: ID, surface: "any" });
    expect((byHand.structuredContent!.summoned as { offlineCopy?: object }[])[0]!.offlineCopy).toMatchObject({ commit: COMMIT });
    // A yes to the human-led question is not one to an old copy.
    expect(asked).toEqual(humanLed
      ? [`Use ${ID} now? It is a human-led skill the plan does not name.`, `Use ${ID} now? It is a human-led skill. ${saved(ID)}`]
      : [`Use ${ID} now? ${saved(ID)}`]);

    // It is in the session now, and the answer held for that one summon.
    asked.length = 0;
    answers = ["No"];
    expect(errorOf(await call("summon", { query: ID, surface: "any" })).code).toBe("offline-copy");
    expect(asked).toHaveLength(1);
  });

  it("the one question about a suite covers its parts", async () => {
    await online();
    await ask({ query: SUITE });
    offline();
    const asked: string[] = [];
    const call = await campaign(catalog(), async (request) => {
      asked.push(request.message);
      return { action: "accept", content: { answer: "Yes" } };
    });
    const result = await call("summon", { query: SUITE, surface: "any" });
    expect((result.structuredContent!.summoned as { id: string }[]).map((skill) => skill.id).sort()).toEqual([PART, SUITE, ID].sort());
    expect(asked).toEqual([`Use ${SUITE} now? ${saved(SUITE)} So would the saved copies of the suite's other parts that cannot be reached.`]);
  });

  it.each([false, true])("a suite in a suite is marked too, and its date stays what it was (a folder nothing vouches for: %s)", async (unchecked) => {
    if (unchecked) {
      vi.stubEnv("SKILL_SOURCE_SETTING", "");
      vi.stubEnv("SKILL_SUMMON_CACHE_DIR", await tempDir());
    }
    await online();
    const all = [OUTER, SUITE, ID, PART].sort();
    expect((await ask({ query: OUTER })).summoned.map((skill) => skill.id).sort()).toEqual(all);
    offline();
    const dates = async () =>
      Object.fromEntries((await ask({ query: OUTER })).summoned.map((skill) => [skill.id, skill.offlineCopy?.at]));
    const before = await dates();
    await new Promise((resolve) => setTimeout(resolve, 5));

    const call = await campaign(catalog(), async () => ({ action: "accept", content: { answer: "Yes" } }));
    const result = await call("summon", { query: OUTER, surface: "any" });
    const summoned = result.structuredContent!.summoned as { id: string; card: string; offlineCopy?: { at: string }; savedCopy?: true }[];
    expect(summoned.map((skill) => skill.id).sort()).toEqual(all);
    for (const skill of summoned) {
      expect(skill.offlineCopy).toEqual({ commit: COMMIT, at: before[skill.id] });
      expect(skill.savedCopy).toBe(unchecked ? true : undefined);
      expect(skill.card).toContain("Its repository could not be reached");
    }
    // One commit of one repository: said once, with the last time that one of the parts was asked for.
    const note = result.structuredContent!.sourceNote as string;
    const latest = Object.values(before).sort().at(-1);
    expect(note).toContain(`could not be reached: ${summoned.map((skill) => skill.id).join(", ")} from commit ${COMMIT}, where "main" was on ${latest}. That`);
    expect(note.split("Saved files were used")).toHaveLength(2);
    expect(await dates()).toEqual(before);
  });

  it("a refused part gives the gate's reason once, without each part's own date", async () => {
    await online();
    await ask({ query: SUITE });
    // The suite's own files are reached, and then the network goes.
    clone.resolveRemoteCommit.mockReset().mockResolvedValueOnce(COMMIT)
      .mockRejectedValue(new RepositoryUnreachableError("Could not resolve host: github.com"));
    const call = await campaign(catalog());
    const result = await call("summon", { query: SUITE, surface: "hell" });
    const text = JSON.stringify(result.structuredContent);
    expect(text).toContain(`Failed: ${ID}, ${PART} (the repository could not be reached, and the saved copy was not used, because it can be out of date)`);
  });

  it("waits the short time only when the person can be asked about the copy", async () => {
    await online();
    await ask();
    for (const able of [true, false]) {
      await online();
      const call = await campaign(catalog(), able ? async () => ({ action: "decline" }) : undefined);
      expect((await call("summon", { query: ID, surface: "any" })).isError).not.toBe(true);
      expect(clone.resolveRemoteCommit.mock.calls.map((args) => args[2])).toEqual([able ? SHORT_WAIT_MS : undefined]);
    }
  });

  it("a suite that is partly live says how the person is asked about the other part", async () => {
    await online();
    await ask({ query: SUITE });
    // The suite's own files and the first part are reached, and then the network goes.
    clone.resolveRemoteCommit.mockReset()
      .mockResolvedValueOnce(COMMIT).mockResolvedValueOnce(COMMIT)
      .mockRejectedValue(new RepositoryUnreachableError("Could not resolve host: github.com"));
    const asked: string[] = [];
    const call = await campaign(catalog(), async (request) => {
      asked.push(request.message);
      return { action: "accept", content: { answer: "Yes" } };
    });
    const partly = await call("summon", { query: SUITE, surface: "any" });
    expect((partly.structuredContent!.summoned as { id: string }[]).map((skill) => skill.id).sort()).toEqual([SUITE, ID].sort());
    expect(partly.structuredContent!.sourceNote).toContain(
      `The repository of ${PART} could not be reached. A last saved copy exists. It can be out of date, so it was not used. Ask for \`${PART}\` by its own name; the server then asks the person.`,
    );
    expect(asked).toEqual([]);
    expect((await call("summon", { query: PART, surface: "any" })).isError).not.toBe(true);
    expect(asked).toEqual([`Use ${PART} now? ${saved(PART)}`]);
  });

  it("a folder nothing vouches for and an old commit are one question", async () => {
    vi.stubEnv("SKILL_SOURCE_SETTING", "");
    const folder = await tempDir();
    vi.stubEnv("SKILL_SUMMON_CACHE_DIR", folder);
    await online();
    await ask();
    offline();
    const asked: string[] = [];
    const call = await campaign(catalog(), async (request) => {
      asked.push(request.message);
      return { action: "accept", content: { answer: "Yes" } };
    });
    expect(errorOf(await call("summon", { query: ID, surface: "hell" })).code).toBe("local-folder");
    expect((await call("summon", { query: ID, surface: "any" })).isError).not.toBe(true);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain(`The copy saved in the folder ${JSON.stringify(folder)} would be used, and it is not canonical. It is from commit ${COMMIT.slice(0, 12)}, last seen on `);
  });
});
