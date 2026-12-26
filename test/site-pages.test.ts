import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import runs from "../packages/site/src/data/runs.json" with { type: "json" };
import { BEATS, SESSION } from "../packages/site/src/pages/converge.js";
import { MODES, QUESTION } from "../packages/site/src/pages/modes.js";
import { NOT_CLAIMED } from "../packages/site/src/release.js";
import { forward, OLD } from "../packages/site/src/site/forward.js";
import { BAR, PAGES } from "../packages/site/src/site/nav.js";

// The pages behind the front page: their addresses, their colours, the recorded
// runs they show, and the doors that must stay shut until somebody opens them.

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(REPO, "packages", "site", "src");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");
const code = (rel: string) => read(rel).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const files = (dir: string) => readdirSync(join(SRC, dir)).filter((f) => /\.tsx?$/.test(f)).map((f) => `${dir}/${f}`);
const BEHIND = [...files("pages"), ...files("site"), "surfaces/Start.tsx", "surfaces/Console.tsx"];

const main = read("main.tsx");
const routes = [...main.matchAll(/<Route path="([^"]+)"/g)].map((m) => m[1]!);

describe("every address leads somewhere", () => {
  it("each page in the list has a route, a bare path and a name of its own", () => {
    for (const [id, entry] of Object.entries(PAGES)) {
      expect(routes, id).toContain(entry.to);
      expect(main.match(/\((landing\|[a-z|]+)\)/)![1]!.split("|"), id).toContain(entry.to.slice(1));
      expect(entry.about.length, id).toBeGreaterThan(10);
    }
    expect(new Set(Object.values(PAGES).map((e) => e.label)).size).toBe(Object.keys(PAGES).length);
    // Install stands apart in the bar, as its one filled action
    expect(BAR).not.toContain("start");
  });

  it("the old addresses arrive at the page that answers the same question", () => {
    const at = (path: string, query = "") => forward(path, new URLSearchParams(query));
    expect(OLD).toEqual(["landing", "live", "instrument"]);
    expect(at("/landing")).toBe("/how");
    expect(at("/landing", "section=run")).toBe("/how?at=run");
    for (const mode of ["zero", "heaven", "hell", "ultra"]) expect(at("/landing", `section=run&tab=${mode}`)).toBe(`/modes?m=${mode}`);
    expect(at("/landing", "section=run&tab=anything")).toBe("/how?at=run");
    expect(at("/landing", "section=doors")).toBe("/start");
    expect(at("/landing", "section=session")).toBe("/how?at=questions");
    expect(at("/landing", "section=directions")).toBe("/modes");
    expect(at("/landing", "section=house")).toBe("/gaia");
    expect(at("/landing", "section=constructor")).toBe("/how");
    expect(at("/live")).toBe("/tested");
    expect(at("/instrument")).toBe("/modes");
    for (const old of OLD) expect(routes).toContain(`/${old}`);
  });

  it("every link the front page has ends on a page, and every place it names exists", () => {
    const front = read("front/Front.tsx");
    const links = [...front.matchAll(/(?:href="#|to=")(\/[a-z]*)/g)].map((m) => m[1]!);
    expect(links.length).toBeGreaterThan(8);
    for (const link of links) expect(routes, link).toContain(link);
    // the page behind the door is fetched when a visitor reaches for the link
    expect(front).toContain("import('../surfaces/Landing')");
    expect(read("surfaces/Landing.tsx")).toContain("import '../pages/How'");
    expect(read("pages/How.tsx")).toContain('id="run"');
    expect(read("pages/How.tsx")).toContain('id="questions"');
    expect(read("pages/Modes.tsx")).toContain('id="run"');
  });

  it("every place a page points into is there", () => {
    const owner: Record<string, string> = { how: "pages/How.tsx", modes: "pages/Modes.tsx", commands: "pages/Commands.tsx", tested: "pages/Tested.tsx", start: "surfaces/Start.tsx" };
    const asked = BEHIND.flatMap((f) => [...read(f).matchAll(/place\('([a-z]+)', '([a-z]+)'/g)].map((m) => [f, m[1]!, m[2]!] as const));
    expect(asked.length).toBeGreaterThan(10);
    for (const [from, page, at] of asked) expect(read(owner[page]!), `${from} → ${page}?at=${at}`).toContain(`id="${at}"`);
  });
});

describe("one set of colours", () => {
  const tokens = ["--ground", "--ink", "--ink-2", "--hair", "--veil", "--accent"];
  const pick = (block: string) => Object.fromEntries(tokens.map((t) => [t, new RegExp(`${t}:\\s*([^;]+);`).exec(block)?.[1]?.trim()]));
  const block = (css: string, selector: string) => {
    const start = css.indexOf(`${selector} {`);
    expect(start, selector).toBeGreaterThan(-1);
    return css.slice(start, css.indexOf("}", start));
  };

  it("the four worlds are the front page's worlds", () => {
    const front = read("front/front.css");
    const behind = read("site/site.css");
    for (const name of ["zero", "heaven", "hell", "ultra"]) {
      const here = pick(block(behind, `.sx [data-world='${name}']`));
      expect(Object.values(here).every(Boolean), name).toBe(true);
      // the front page opens in Heaven, so Heaven is its root and the others override it
      expect(here, name).toEqual(pick(block(front, name === "heaven" ? ".fall" : `.fall[data-world='${name}']`)));
    }
  });

  it("the second palette is gone, and nothing asks for it", () => {
    const css = [read("styles/system.css"), read("site/site.css")].join("\n");
    expect(css).not.toMatch(/--sh-(lumen|prism|abyss|font)/);
    expect(readdirSync(join(SRC, "styles"))).toEqual(["system.css"]);
  });
});

// One page load serves the whole visit: a stylesheet that a page brought along is still
// there when the visitor goes back to the front page, so it may never reach outside `.sx`.
describe("the pages keep their styles to themselves", () => {
  const sheets = [...["pages", "site"].flatMap((d) => readdirSync(join(SRC, d)).filter((f) => f.endsWith(".css")).map((f) => `${d}/${f}`)), "surfaces/start.css", "surfaces/console.css"];

  it("scopes every selector under the pages' own root", () => {
    expect(sheets.length).toBeGreaterThan(8);
    for (const sheet of sheets) {
      const css = read(sheet).replace(/\/\*[\s\S]*?\*\//g, "").replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
      const selectors = [...css.matchAll(/(?:^|[{}])\s*([^{}@;]+)\{/g)].map((m) => m[1]!.trim());
      expect(selectors.length, sheet).toBeGreaterThan(3);
      for (const selector of selectors) {
        // commas inside :is(), :has() and :not() do not start a new selector
        for (const part of selector.replace(/\([^()]*(?:\([^()]*\)[^()]*)*\)/g, "()").split(",")) {
          expect(part.trim(), `${sheet}: ${selector}`).toMatch(/^(?:\.sx(?:[\s\-.:[]|$)|html:has\(\))/);
        }
      }
    }
  });

  it("moves nothing for a visitor who asked for less motion", () => {
    expect(read("site/site.css")).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.sx \*[^}]*transition: none !important; animation: none !important;/);
  });
});

describe("what the pages show was recorded, not written", () => {
  const plugin = JSON.parse(readFileSync(join(REPO, "plugins/skill-heaven/plugin.json"), "utf8")).version as string;

  // The recording names the version it was made with, and the pages keep that behind the tooltip.
  // It may trail a release until `node packages/site/scripts/capture-runs.mjs` is run again.
  it("names the engine it came from", () => {
    const num = (v: string) => v.split(".").reduce((n, x) => n * 1000 + Number(x), 0);
    expect(num(runs.plugin)).toBeLessThanOrEqual(num(plugin));
    if (runs.plugin === plugin) {
      const bundle = readFileSync(join(REPO, "plugins/skill-heaven/mcp/skill-summon.mjs"));
      expect(runs.engineSha256).toBe(createHash("sha256").update(bundle).digest("hex"));
    }
    for (const page of ["pages/How.tsx", "pages/Modes.tsx"]) {
      expect(read(page)).toContain("from '../data/runs.json'");
      expect(read(page)).toMatch(/Recorded from the <Exact is=\{`Skill Heaven \$\{runs\.plugin\}`\}>real engine<\/Exact>/);
    }
  });

  it("holds one of each: a summon, a refusal, an exploration, a plan", () => {
    expect(runs.hand.card.id).toMatch(/^[\w.-]+\/[\w.-]+$/);
    expect(runs.hand.delivered.files.map((f) => f.path)).toContain("SKILL.md");
    expect(runs.hand.repo.sentence).toMatch(/working tree clean/);
    expect(runs.refuse.summoned).toBe(0);
    expect(runs.refuse.closest[0]!.score).toBeLessThan(runs.refuse.closest[0]!.floor);
    expect(runs.explore.delivered.files.length).toBeGreaterThan(0);
    expect(runs.plan.text).toMatch(/waiting for your approval/);
  });

  it("carries nothing of the machine it was recorded on", () => {
    expect(JSON.stringify(runs)).not.toMatch(/\/(?:home|root|Users|tmp)\//);
  });

  // Heaven's example is a conversation, so it comes from a live session, and every quote is in it.
  it("quotes the session word for word", () => {
    const plain = (text: string) => text.replaceAll("**", "").replaceAll("`", "").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+(?:- )?/g, " ");
    for (const beat of BEATS) {
      const turn = SESSION.turns[beat.turn]!;
      for (const quote of beat.quotes) expect(plain(turn.agent), quote).toContain(plain(quote));
      if (beat.sure) expect(plain(turn.agent)).toMatch(new RegExp(`Confidence: about ${beat.sure}`));
      // what the person says under a question opens the next turn
      if (beat.answer) expect(SESSION.turns[beat.turn + 1]!.person.startsWith(beat.answer), beat.answer).toBe(true);
    }
    // the skill the person brings in is the one the agent had pointed to, and nothing came in before that
    expect(SESSION.turns[1]!.agent).toContain("/skill-heaven:summon addy-osmani/interview-me");
    expect(SESSION.turns[2]!.person).toBe("/skill-heaven:summon addy-osmani/interview-me");
    expect(JSON.stringify(SESSION)).not.toMatch(/\/(?:home|root|Users|tmp)\//);
    const modes = read("pages/Modes.tsx");
    expect(modes).toMatch(/We made up the project and\s+wrote your lines\. The percentages are the agent’s own guesses/);
    expect(modes).toContain("{TRANSCRIPT}</Raw>");
  });

  it("says which part of the plan a person wrote", () => {
    expect(read("pages/Modes.tsx")).toMatch(/We wrote the goal and the phases\. The engine found the skills and wrote the plan\./);
  });
});

describe("the doors to the stories stay shut until they are opened", () => {
  const gaia = read("pages/Gaia.tsx");

  it("names both rooms, says coming soon, and links to neither", () => {
    expect(gaia).toContain("name: 'Gaia Manga'");
    expect(gaia).toContain("name: 'Gaia Wiki'");
    expect(gaia).toContain("Coming soon");
    expect(gaia).toMatch(/r\.href \? <Out [^>]*>\{r\.name\}<\/Out> : <span className="rooms__name">\{r\.name\}<\/span>/);
  });

  // The addresses are private previews. A build is told them; the source is not.
  it("keeps their addresses out of the source", () => {
    expect(gaia).toContain("import.meta.env.VITE_GAIA_MANGA_URL");
    expect(gaia).toContain("import.meta.env.VITE_GAIA_WIKI_URL");
    const all = [...BEHIND, "main.tsx", "product.ts", "release.ts"].map(read).join("\n");
    expect(all).not.toMatch(/\b(?:manga|wiki)\.[a-z0-9-]+\.[a-z]{2,}/i);
    expect(all).not.toMatch(/[a-z0-9-]+\.[a-z]{2,}\/(?:manga|wiki)\b/i);
  });

  it("draws the line between the character and the tools", () => {
    expect(gaia).toMatch(/She’s a character, not a feature\./);
  });
});

describe("the words", () => {
  it("uses no retired or private word on any page", () => {
    // the lexicon (gaia-research/founder/LEXICON.md) and the site's own rules (packages/site/PRODUCT.md)
    const banned = [/\bslots?\b/i, /\bbudget\b/i, /\bslider\b/i, /\bnotch\b/i, /\blean\b/i, /\badd-?ons?\b/i, /\bfirebreak\b/i, /\bgauge\b/i, /\bseamless/i, /\brevolutionary\b/i, /\bempower/i, /benchmark floor|product floor/i, /auto-?summon/i, /autonom/i, /\barmed\b/i, /skill-heaven\.dev/, /\bnpx\b/, /gaia_(?:search|inspect|status)/];
    for (const file of BEHIND) for (const word of banned) expect(code(file), `${file}: ${word}`).not.toMatch(word);
  });

  it("puts no number on a step and no limit on a summon", () => {
    const modes = read("pages/Modes.tsx");
    expect(modes).toMatch(/There is no set number, and no limit on asking\./);
    expect(modes).not.toMatch(/\b(?:\d+|two|three|five|ten) skills? (?:per|at|on) (?:step|rung)/i);
    // N13: skill entropy is a product idea, not a measurement
    expect(modes).toMatch(/names what the line stands for\. It isn’t a score, and\s+no step has a number\./);
    expect(modes).toMatch(/The line is skill entropy: how much variety and volume of skill comes in\./);
  });

  it("never lets Heaven take anything away, and credits the name of Hell", () => {
    const modes = code("pages/Modes.tsx");
    expect(modes).not.toMatch(/\b(?:strips?|evicts?|subtracts?)\b/i);
    // gaia-research/docs/skill-heaven/VISION.md §1: he named the bloat of too many skills
    expect(modes).toMatch(/Why call it Hell\?" answer="Matt Pocock’s name for too many skills\./);
  });

  it("names the stamps only where it says that they are not built", () => {
    for (const file of BEHIND) expect(code(file), file).not.toMatch(/\bstamp/i);
    expect(read("release.ts")).toMatch(/kind: 'unbuilt',\s+title: 'Stamps for Heaven and Hell',\s+body: '[^']*No skill has a mark yet, and the search ranks on relevance alone\./);
  });

  // N8: never print a command as if it worked where the tool then refuses. The plan needs a form that
  // only the person can answer (docs/evidence/ultra-126/PROBE-P6.md). What else is unproven about
  // Ultra is said once, on the page for what is tested.
  it("says beside the Ultra command where it can't run, and the rest on the page for evidence", () => {
    const ultra = read("site/ultra.ts");
    expect(ultra).toMatch(/pi: 'It doesn’t run in Pi yet/);
    expect(ultra).toMatch(/agy: 'It doesn’t run in Antigravity yet/);
    for (const page of ["pages/Modes.tsx", "pages/Commands.tsx"]) expect(read(page), page).toContain("ultraNote(harness)");
    const item = NOT_CLAIMED.find((i) => i.id === "ultra")!;
    expect(item.body).toMatch(/it was a partial one/);
    expect(item.body).toMatch(/There is no record of a plan approved and worked to its end\./);
    expect(item.body).toMatch(/Pi can’t show one, in Antigravity it never appeared, and in Codex, Grok and Hermes nobody has run a plan\./);
  });

  // Founder, 2026-12-26, and gaia-research/founder/RATIFICATION.md N11(4), N13, P4: the modes are
  // directions. Heaven converges on what needs solving; it does not ask which skills to install.
  it("frames the modes as converge and explore, never as who picks a skill", () => {
    expect([MODES.heaven.word, MODES.hell.word]).toEqual(["converge", "explore"]);
    expect(QUESTION).toBe("Narrow it down, or go wide?");
    for (const file of BEHIND) {
      expect(code(file), file).not.toMatch(/who (?:picks|chooses|decides)|does the choosing|\bYou pick\b|It picks\b|which skills? to (?:install|bring|use)/i);
    }
    const modes = read("pages/Modes.tsx");
    expect(modes).toMatch(/It asks, a few questions at a time, until you both know what needs solving\./);
    expect(modes).toMatch(/You stay the author\./);
  });

  // the server delivers for either surface unless the call says preview (packages/skill-summon/src/mcp/server.ts)
  it("calls Heaven's restraint what it is: an instruction", () => {
    const modes = read("pages/Modes.tsx");
    expect(modes).toMatch(/it’s told to bring nothing in by itself\./);
    expect(modes).not.toMatch(/It can’t bring anything in|It brings nothing in\b/);
  });

  it("says what a skill is on the pages most visits begin with", () => {
    expect(read("pages/How.tsx")).toMatch(/A skill is a page of instructions/);
    expect(read("pages/Modes.tsx")).toMatch(/A skill is a page of instructions/);
  });

  it("opens one answer at a time, and every closed one already has its short answer", () => {
    for (const file of BEHIND.filter((f) => f !== "site/parts.tsx")) {
      for (const [tag] of read(file).matchAll(/<More\b[^\n]*/g)) {
        expect(tag, file).toMatch(/\bgroup=/);
        expect(tag, file).toMatch(/\banswer=/);
      }
    }
  });
});
