import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { AUTHORITY_PHRASES } from "../plugins/skill-heaven/scripts/render-ladder.mjs";
import { EXPECTED_MCP_TOOLS } from "../scripts/release-acceptance.mjs";
import { DOSES, LADDER_WIP, SITE, STAMP_ROUTING_NOTE, SURFACES } from "../packages/site/src/product.js";
import { CHECKED, NOT_CLAIMED, RECEIPT, RELEASE, SHIPPED } from "../packages/site/src/release.js";

// #174 — the public site says the TOOL is live without overclaiming the RESEARCH.
// These tests pin the semantic split: LIVE where the product is verified, PROVISIONAL
// where the evidence says so, and no copy that promises behaviour the product lacks.

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(join(REPO, rel), "utf8");
const site = (rel: string) => read(join("packages", "site", rel));
/** Without comments: a comment may name what a page may not. */
const code = (rel: string) => site(rel).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const pluginVersion = JSON.parse(read("plugins/skill-heaven/plugin.json")).version as string;

/** Every page behind the front page, and what they share. */
const PAGES = ["src/pages", "src/site", "src/surfaces"].flatMap((dir) =>
  readdirSync(join(REPO, "packages/site", dir)).filter((f) => /\.tsx?$/.test(f)).map((f) => `${dir}/${f}`),
);
const parts = (v: string) => v.split(".").map(Number);
const notAfter = (a: string, b: string) => {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0);
  }
  return true;
};

describe("the tool is LIVE (#174)", () => {
  it("retires the product-level WIP · v0 chrome and says LIVE", () => {
    expect(SITE.status).toBe("LIVE");
    expect(SITE.version).toBe("LIVE");
    for (const file of ["src/product.ts", "src/release.ts", ...PAGES]) {
      expect(site(file), `${file} still carries WIP · v0`).not.toMatch(/WIP · v0|WIP · V0/);
    }
    expect(site("PRODUCT.md")).not.toMatch(/WORK IN PROGRESS · v0/);
    expect(site("DESIGN.md")).not.toMatch(/standing `WIP · v0` disclosure/);
  });

  it("has a page for the evidence, and the old production page leads to it", () => {
    const main = site("src/main.tsx");
    expect(main).toContain('path="/tested"');
    expect(main).toContain('path="/live"');
    expect(main).toMatch(/\(landing\|instrument\|live(?:\|[a-z]+)*\)/);
    expect(site("src/variations/VariationHeroA.tsx")).toContain('to="/live"');
  });

  // Nobody types a version on this site. The plugin's comes from its manifest. What the last full
  // check ran on comes from the record the check wrote (scripts/release-acceptance.mjs --record);
  // it may trail the plugin until the check has run again, and the pages then say so. It may never lead.
  it("reads every version from a file that a tool keeps", () => {
    expect(RELEASE.pluginVersion).toBe(pluginVersion);
    expect(notAfter(RECEIPT.pluginVersion, pluginVersion), `receipt ${RECEIPT.pluginVersion} is ahead of plugin ${pluginVersion}`).toBe(true);
    expect(CHECKED).toBe(RECEIPT.pluginVersion === pluginVersion);
    expect(RECEIPT).toMatchObject(JSON.parse(site("src/data/receipt.json")));
    expect(RECEIPT.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(RECEIPT.date).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(RECEIPT.passed).toBe(RECEIPT.total);
    expect(RECEIPT.total).toBeGreaterThan(0);
    expect(RECEIPT.groups.length).toBeGreaterThanOrEqual(4);
    expect(read("docs/RELEASE-ACCEPTANCE.md")).toContain(RECEIPT.commit);
    for (const file of [...PAGES, "src/release.ts", "src/product.ts"]) {
      const typed = code(file).split("\n").filter((line) => /\b\d+\.\d+\.\d+\b/.test(line));
      // the one figure that means nothing without its version; the page keeps it behind a tooltip
      expect(typed.filter((line) => !line.includes("measuredOn: {")), `${file} types a version`).toEqual([]);
    }
  });

  it("says so when the newest version has no full check yet", () => {
    const tested = site("src/pages/Tested.tsx");
    expect(tested).toMatch(/\{!CHECKED && <p><b data-is="open">Not yet:<\/b> version \{RELEASE\.pluginVersion\}, the one you’d get now\./);
    expect(tested).toMatch(/CHECKED \? 'What you install today' : 'The last version we checked in full'/);
    expect(site("src/surfaces/Start.tsx")).toMatch(/!CHECKED && 'You’ll get a newer version than the one we checked\. '/);
    // nowhere does the result of the check stand without that
    for (const file of [...PAGES, "src/console/Panels.tsx"]) {
      if (site(file).includes("RECEIPT.passed")) expect(site(file), `${file} prints the result and not its version`).toContain("CHECKED");
    }
    // a gap in the full run is named, not hinted at
    expect(tested).toMatch(/Not among them:<\/b> \{RECEIPT\.notCovered\}/);
    for (const gap of ["Heaven, Hell or Ultra at work", "the console", "the other agents"]) expect(RECEIPT.notCovered).toContain(gap);
  });

  it("counts the sessions behind Heaven and Hell from the recorded runs", () => {
    type Cells = Record<string, { runs: { questions?: number[]; edits?: number[]; summons: { preview: boolean; materialized: number; turn: number }[]; skillReads: unknown[] }[] }>;
    const load = (dir: string) => JSON.parse(read(`docs/evidence/${dir}/results.json`)).cells as Cells;

    const vague = load("two-directions-2026-12-26");
    const of = (...names: string[]) => names.flatMap((name) => vague[name]!.runs);
    const heaven = of("vague-fix-heaven", "vague-idea-heaven", "vague-answer", "vague-grill-me", "vague-interview-me", "vague-idea-interview", "vague-grilling");
    // turn 0 switches the mode on; turn 1 is the vague request
    const quiet = heaven.filter((r) => r.questions![1]! > 0 && r.edits![1] === 0 && !r.summons.some((s) => s.turn === 1 && s.materialized > 0));
    const answered = of("vague-answer");
    const interviewed = of("vague-grill-me", "vague-interview-me", "vague-idea-interview", "vague-grilling");
    const plain = of("vague-fix-plain", "vague-idea-plain");
    const first = SHIPPED.find((item) => item.id === "heaven")!;
    expect(first.claim).toContain(`questions first in ${quiet.length} of ${heaven.length} sessions`);
    expect(first.claim).toContain(`started editing in ${answered.filter((r) => r.edits![2]! > 0).length} of ${answered.length}`);
    expect(first.claim).toContain(`kept asking and changed nothing, in ${interviewed.filter((r) => r.edits!.every((n) => n === 0) && r.questions!.slice(1).every((n) => n > 0)).length} of ${interviewed.length}`);
    // the comparison that keeps the claim small
    expect(first.proof).toContain(`Without a mode the agent also asked first, in ${plain.filter((r) => r.questions![0]! > 0 && r.edits![0] === 0).length} of ${plain.length}`);
    expect(first.proof).toContain("Nobody judged whether the work came out better.");

    const cells = load("armed-discovery-2026-12-24");
    // the first message turns Hell on and the second is a rename; of the last two, one is large and one is small
    const large = { "held-schema-question": 2, "held-sort-onboard": 3, "held-workflow-command": 2 } as const;
    const held = Object.entries(large).flatMap(([name, turn]) => cells[name]!.runs.map((r) => ({ r, turn })));
    const looked = held.filter(({ r, turn }) => r.summons.some((s) => s.turn === turn));
    const needless = held.filter(({ r, turn }) => r.summons.some((s) => s.turn !== turn));
    const opened = held.filter(({ r }) => r.skillReads.length > 0);
    const hell = SHIPPED.find((item) => item.id === "hell")!;
    expect(hell.claim).toContain(`before ${looked.length} of ${held.length} larger tasks`);
    expect(needless).toHaveLength(0);
    expect(hell.claim).toContain(`before none of ${held.length} small ones`);
    expect([held.length - opened.length, hell.proof]).toEqual([2, expect.stringContaining("In two of the nine it brought a skill in and never opened it.")]);

    // the same vague requests in Hell: the open idea, and the one with two meanings
    const brought = of("vague-idea-hell").filter((r) => r.summons.some((s) => s.turn === 1 && s.materialized > 0));
    expect(hell.claim).toContain(`brought skills in by itself in ${brought.length} of ${of("vague-idea-hell").length} sessions`);
    const unclear = of("vague-fix-hell", "vague-answer-hell");
    const asked = unclear.filter((r) => r.questions![1]! > 0 && r.edits![1] === 0 && !r.summons.some((s) => s.turn === 1));
    expect(hell.claim).toContain(`it asked which first, in ${asked.length} of ${unclear.length}`);
    const after = of("vague-answer-hell");
    const searched = after.filter((r) => r.summons.some((s) => s.turn === 2));
    const empty = searched.filter((r) => !r.summons.some((s) => s.turn === 2 && s.materialized > 0));
    expect(hell.proof).toContain(`it looked in ${searched.length} of ${after.length} and found nothing close enough in ${empty.length}`);
  });

  it("covers every shipped capability the issue lists, each with evidence", () => {
    const ids = SHIPPED.map((item) => item.id);
    for (const id of ["summon", "heaven", "hell", "retrieval", "benchmark", "arbor", "fail-closed", "clean-room", "mcp", "reference", "permissions", "plugin"]) {
      expect(ids).toContain(id);
    }
    for (const item of SHIPPED) {
      expect(item.claim.length, item.id).toBeGreaterThan(40);
      expect(item.proof.length, `${item.id} has no evidence line`).toBeGreaterThan(30);
    }
  });

  // The release gate pins the exact tool list the bundled MCP must expose
  // (scripts/release-acceptance.mjs). The present-tense site claim and the plugin
  // contract doc must name every tool on that list, so adding a tool there without
  // updating the copy turns this red. Dated receipt groups stay historical and are
  // deliberately not checked.
  it("names every bundled MCP tool the release gate expects (#312)", () => {
    const mcp = SHIPPED.find((item) => item.id === "mcp")!;
    const doc = read("docs/AGENT-PLUGIN.md");
    for (const tool of EXPECTED_MCP_TOOLS) {
      expect(mcp.claim, `SHIPPED mcp claim does not name the \`${tool}\` tool`).toContain(tool);
      expect(doc, `docs/AGENT-PLUGIN.md does not name the \`${tool}\` tool`).toContain(`**\`${tool}\`**`);
    }
    if (EXPECTED_MCP_TOOLS.length > 1) {
      expect(mcp.claim).not.toMatch(/\b(one|single|1) tool\b/i);
      expect(doc).not.toMatch(/\bone tool\b/i);
    }
  });
});

describe("the research stays PROVISIONAL where the evidence says so (#174)", () => {
  it("states every boundary the issue names, in plain words", () => {
    const text = NOT_CLAIMED.map((item) => `${item.title} ${item.body}`).join("\n");
    expect(text).toMatch(/reported, not applied/i);
    expect(text).toMatch(/inconclusive/i);
    expect(text).toMatch(/not positive evidence/i);
    expect(text).toMatch(/one case, five paired runs, three ties, one win each way/); // docs/HEAVEN-HELL-ENTROPY.md
    expect(text).toMatch(/No step on the line has been shown to beat another, and nobody has plotted/);
    expect(text).toMatch(/provisional/i);
    // INV-10 stands, unmet: composition is relevance-only. Said in a visitor's words, with the spec's name for it on the link.
    const composition = NOT_CLAIMED.find((item) => item.id === "composition")!;
    expect(composition.body).toMatch(/matching words only\. What a skill has done before doesn’t count yet, although our own spec asks for it/);
    expect(composition.source!.label).toContain("INV-10");
    // stamps: under "Not built yet", and no mark exists
    const stamps = NOT_CLAIMED.find((item) => item.id === "stamps")!;
    expect(stamps.kind).toBe("unbuilt");
    expect(stamps.body).toMatch(/No skill has a mark yet, and the search ranks on relevance alone/);
    // and none of our own shorthand reaches a visitor
    expect(text).not.toMatch(/\brungs?\b|\bbands?\b|INV-\d|entropy curve|stamp-gated|relevance-only/i);
  });

  it("does not delete the PROVISIONAL markers", () => {
    expect(LADDER_WIP).toMatch(/provisional/i);
    // beside the line itself, not on another page
    expect(site("src/pages/Modes.tsx")).toMatch(/Provisional<\/Link>: nobody has measured yet what each step changes/);
    expect(site("src/pages/Modes.tsx")).toMatch(/No step has been shown to beat another/);
    expect(site("src/pages/Tested.tsx")).toContain("NOT_CLAIMED.filter");
    expect(site("src/product.ts")).toMatch(/PROVISIONAL \(the research, not the tool\)/);
    expect(STAMP_ROUTING_NOTE).toMatch(/not built/i);
    expect(STAMP_ROUTING_NOTE).toMatch(/relevance/i);
  });

  it("never claims what the product does not do", () => {
    const everything = [site("src/release.ts"), ...PAGES.map(site), NOT_CLAIMED.map((i) => i.body).join(" ")].join("\n");
    for (const claim of [
      /INV-10 (is|has been) (met|satisfied)/i,
      /behaviou?r-aware composition (is|has been) (delivered|shipped|live)/i,
      /arbor (now )?(changes|moves|reorders|reranks) (the )?(composition|ranking|selection)/i,
      /inconclusive (record )?(is|was) (positive|a success|an endorsement)/i,
      /stamp-gated routing is (running|live|operational)/i,
      /entropy curve (has been|was) plotted/i,
    ]) {
      expect(everything).not.toMatch(claim);
    }
  });

  it("qualifies the standing dose as a historical measurement", () => {
    expect(DOSES.scope).toMatch(/before the bundled summon MCP/);
    const tested = site("src/pages/Tested.tsx");
    // the same facts as DOSES.scope, in a visitor's words, and the version for whoever asks
    expect(DOSES.scope).toContain(`Claude Code (${DOSES.measuredOn.date})`);
    expect(tested).toMatch(/<Exact is=\{`\$\{EXAMPLE\.name\} \$\{DOSES\.measuredOn\.claude\}`\}>once<\/Exact>, on \{day\(DOSES\.measuredOn\.date\)\}, before the summon server\s+was part of a clean start/);
    expect(tested).toMatch(/hasn’t been measured again/);
    // the ordinary start it is compared with has no committed record (gaia-research claim index, C3)
    expect(tested).toMatch(/The ordinary start it’s compared with doesn’t/);
    for (const file of PAGES) {
      expect(site(file), `${file} prints the unrecorded figure`).not.toMatch(/DOSES\.native|28[,_]?379/);
      if (file !== "src/pages/Tested.tsx") expect(site(file), file).not.toMatch(/\bDOSES\b/);
    }
  });
});

describe("no stale pre-#169 authority language (#174)", () => {
  const bannedHere = [/auto-?summon/i, /autonomous/i, /\barmed\b/i, /standing instruction/i, /preauthoriz/i];

  it("surface blurbs describe per-use calls, not standing automation", () => {
    for (const surface of SURFACES) {
      for (const pattern of bannedHere) expect(surface.blurb, `${surface.id}: ${pattern}`).not.toMatch(pattern);
    }
    // Owner ruling (#210/#211): Heaven suggests and the user chooses; Hell's standing
    // permission is the user's own typed command, with content staying untrusted.
    const blurb = (id: string) => SURFACES.find((s) => s.id === id)!.blurb;
    expect(blurb("heaven")).toMatch(/you choose whether to summon/);
    expect(blurb("hell")).toMatch(/Type \/skill-hell/);
    expect(blurb("hell")).toMatch(/safety-check/);
    expect(blurb("hell")).toMatch(/untrusted/);
    expect(blurb("heaven")).not.toMatch(/summon skills itself/);
  });

  it("the pages and the product constants carry none of it", () => {
    for (const file of [...PAGES, "src/product.ts", "src/release.ts"]) {
      const text = code(file);
      for (const pattern of bannedHere) expect(text, `${file}: ${pattern}`).not.toMatch(pattern);
      for (const phrase of AUTHORITY_PHRASES) {
        if (phrase === "armed" || phrase === "verbatim") continue; // `armed` handled above; `verbatim` is provenance wording
        expect(text.toLowerCase(), `${file} contains "${phrase}"`).not.toContain(phrase.toLowerCase());
      }
    }
  });

  it("the plugin's public descriptions make no unmeasured promise", () => {
    for (const rel of [".claude-plugin/marketplace.json", "plugins/skill-heaven/plugin.json", "plugins/skill-heaven/.claude-plugin/plugin.json", "plugins/skill-heaven/.codex-plugin/plugin.json"]) {
      expect(read(rel), rel).not.toMatch(/prompt[- ]cache|eliminat|autonomous|token waste|token overhead|working prototype/i);
    }
  });

  it("the licence on the page matches the only machine-readable declaration", () => {
    expect(SITE.licence).toBe(JSON.parse(read("plugins/skill-heaven/plugin.json")).license);
    // …and a LICENSE file now backs it (the repo had none).
    expect(read("LICENSE")).toMatch(/^MIT License/);
    expect(JSON.parse(read("package.json")).license).toBe(SITE.licence);
  });
});
