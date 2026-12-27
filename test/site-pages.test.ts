import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import runs from "../packages/site/src/data/runs.json" with { type: "json" };
import { HEAVEN, HELL, LOOKED, OPENED, SENTENCE, SESSIONS } from "../packages/site/src/pages/live.js";
import { MODES, QUESTION } from "../packages/site/src/pages/modes.js";
import { NOT_CLAIMED } from "../packages/site/src/release.js";
import { forward, OLD } from "../packages/site/src/site/forward.js";
import { BAR, PAGES } from "../packages/site/src/site/nav.js";
import { FACES, SHOTS } from "../packages/site/src/site/shots.js";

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

  // Zero is the one exception: the front page washes it to black and white (#455, site-front.test.ts), and the
  // pages behind keep the colour they have, as their pictures of her do, until the owner asks for them too
  it("Heaven, Hell and Ultra are the front page's worlds", () => {
    const front = read("front/front.css");
    const behind = read("site/site.css");
    for (const name of ["heaven", "hell", "ultra"]) {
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

  // The front page's stylesheet stays loaded too, and most of it is not scoped. The line is its own component,
  // drawn here with every measure set again (pages/sword.css); nothing else may answer to one of its names.
  it("shares no class name with the front page, except the line", () => {
    const names = (css: string) => new Set([...css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/url\([^)]*\)/g, "").matchAll(/\.([a-z][\w-]*)/gi)].map((m) => m[1]!));
    const front = names(read("front/front.css"));
    for (const sheet of sheets) {
      expect([...names(read(sheet))].filter((n) => front.has(n) && !/^(?:line(?:__\w+)?|is-on)$/.test(n)), sheet).toEqual([]);
    }
  });

  it("moves nothing for a visitor who asked for less motion", () => {
    expect(read("site/site.css")).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.sx \*[^}]*transition: none !important; animation: none !important;/);
  });
});

// Every page opens on her stage. The pictures are shot from the front page's own scene (scripts/shoot.mjs),
// so the list of shots and the folder have to agree, and nothing may be drawn or fetched for them.
describe("the pictures the pages open with", () => {
  const scene = read("site/Scene.tsx");
  const wanted = [...Object.keys(SHOTS).flatMap((id) => [`${id}-tall.webp`, `${id}-wide.webp`]), ...Object.keys(FACES).map((id) => `${id}-face.webp`), ...[...new Set([...`${scene}${read("site/Foot.tsx")}`.matchAll(/shots\/(glass-\w+-\d\.webp)/g)].map((m) => m[1]!))]];

  it("has each of them, in both shapes, and no other", () => {
    expect(readdirSync(join(SRC, "assets", "shots")).sort()).toEqual(wanted.sort());
  });

  it("opens every page with one, and says what it shows", () => {
    const opened = BEHIND.flatMap((f) => [...read(f).matchAll(/<Scene shot=(?:"([a-z]+)"|\{mode\})/g)].map((m) => m[1] ?? "mode"));
    expect(opened.sort()).toEqual(["commands", "console", "gaia", "how", "mode", "start", "tested", "zero"]);
    const alt = scene.slice(scene.indexOf("const ALT"), scene.indexOf("/**", scene.indexOf("const ALT")));
    for (const id of Object.keys(SHOTS)) expect(alt, id).toMatch(new RegExp(`\\n  ${id}: '[^']{30,}'`));
  });

  // docs/design/landing-refractions/DESIGN-BRIEF.md: Zero has no glass, and Hell borrows Heaven's
  it("hangs no loose glass on Zero", () => {
    expect(scene).toMatch(/zero: \[\], start: \[\], console: \[\], gaia: \[\],/);
    expect(read("site/Foot.tsx")).toMatch(/const GLASS: [^=]+= \{\s+zero: \[\],/);
  });

  it("aims at a face, a hand or a blade, and never turns her round", () => {
    for (const [id, shot] of [...Object.entries(SHOTS), ...Object.entries(FACES)]) {
      for (const aspect of [16 / 9, 3 / 4]) {
        const view = shot.view(aspect);
        expect(view.h, id).toBeGreaterThan(0.9);
        expect(Math.abs(view.x - 0.5), id).toBeLessThan(1.2);
      }
    }
    for (const sheet of ["site/scene.css", "pages/gaia.css", "pages/mode-doors.css"]) expect(read(sheet), sheet).not.toMatch(/scaleX\(-1\)|scale: -1|hue-rotate/);
  });
});

describe("the foot of every page", () => {
  const foot = read("site/Foot.tsx");

  it("leads to every page, and to each of the four modes by its command", () => {
    for (const id of Object.keys(PAGES).filter((p) => p !== "modes")) expect(foot, id).toContain(`PAGES.${id}.to`);
    for (const mode of ["zero", "heaven", "hell", "ultra"]) expect(foot).toContain(`['/modes?m=${mode}', '/skill-${mode}']`);
  });

  it("sets the name of the house over the name of the other one", () => {
    expect(foot).toContain("heaven: ['SKILL HEAVEN', 'SKILL HELL']");
    expect(foot).toContain("hell: ['SKILL HELL', 'SKILL HEAVEN']");
    expect(foot).toContain('<i className="foot__band" aria-hidden="true" />');
    // the word is a picture of a name that is already there as text
    expect(foot).toContain('<div className="foot__word" aria-hidden="true">');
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

  it("holds one of each: a summon, a refusal, a plan", () => {
    expect(runs.hand.card.id).toMatch(/^[\w.-]+\/[\w.-]+$/);
    expect(runs.hand.delivered.files.map((f) => f.path)).toContain("SKILL.md");
    expect(runs.hand.repo.sentence).toMatch(/working tree clean/);
    expect(runs.refuse.summoned).toBe(0);
    expect(runs.refuse.closest[0]!.score).toBeLessThan(runs.refuse.closest[0]!.floor);
    expect(runs.plan.text).toMatch(/waiting for your approval/);
  });

  it("carries nothing of the machine it was recorded on", () => {
    expect(JSON.stringify(runs)).not.toMatch(/\/(?:home|root|Users|tmp)\//);
  });

  // What a mode does is up to the agent, so Heaven and Hell are shown with live sessions: the same
  // sentence typed in both, and every quote is in the recording.
  it("quotes the two sessions word for word", () => {
    const { heaven, hell } = SESSIONS;
    const plain = (text: string) => text.replaceAll("**", "").replaceAll("`", "").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+(?:- )?/g, " ");
    // a quote that starts mid-sentence gets a capital, and nothing else changes
    const holds = (said: string, quote: string) => [plain(quote), plain(quote).replace(/^./, (c) => c.toLowerCase())].some((q) => plain(said).includes(q));
    expect(SENTENCE).toBe(heaven.turns[1]!.person);
    expect(hell.turns[1]!.person).toBe(SENTENCE);
    // the first recording of each, not the best one
    expect([heaven.run, hell.run]).toEqual([0, 0]);
    expect([heaven.turns[0]!.person, hell.turns[0]!.person]).toEqual(["/skill-heaven:skill-heaven low", "/skill-heaven:skill-hell high"]);

    for (const beat of HEAVEN) {
      const turn = heaven.turns[beat.turn]!;
      for (const quote of beat.quotes) expect(holds(turn.agent, quote), quote).toBe(true);
      if (beat.sure) expect(plain(turn.agent)).toContain(`Confidence: about ${beat.sure}`);
      // what the person says under a quote opens the next turn
      if (beat.answer) expect(plain(heaven.turns[beat.turn + 1]!.person)).toBe(plain(beat.answer));
    }
    // the skill the person brings in is the one the agent had pointed to, and nothing came in before that
    expect(heaven.turns[1]!.agent).toContain("/skill-heaven:summon addy-osmani/interview-me");
    expect(heaven.turns[1]!.searched!.flatMap((q) => q.broughtIn)).toEqual([]);
    expect(heaven.turns[2]!.person).toBe("/skill-heaven:summon addy-osmani/interview-me");

    for (const idea of HELL) {
      expect(holds(hell.turns[1]!.agent, idea.name), idea.name).toBe(true);
      expect(holds(hell.turns[1]!.agent, idea.is), idea.is).toBe(true);
    }
    // in Hell the agent wrote the search and chose what came in; the page says it opened the first
    expect(LOOKED.surface).toBe("hell");
    expect(LOOKED.broughtIn.length).toBeGreaterThan(1);
    expect(OPENED).toEqual([LOOKED.broughtIn[0]]);

    expect(JSON.stringify(SESSIONS)).not.toMatch(/\/(?:home|root|Users|tmp)\//);
    const modes = read("pages/Modes.tsx");
    expect(modes).toMatch(/shortened\. We typed the\s+person’s side\. The rest is the agent’s\./);
    expect(modes).toContain("The percentages are its own guesses");
    for (const which of ["heaven", "hell"]) expect(modes).toContain(`{transcript('${which}')}</Raw>`);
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
    expect(modes).toMatch(/The line is skill entropy: how much skill comes in, and how varied it is\./);
  });

  it("never lets Heaven take anything away, and credits the name of Hell", () => {
    const modes = code("pages/Modes.tsx");
    expect(modes).not.toMatch(/\b(?:strips?|evicts?|subtracts?)\b/i);
    // Founder, 2026-12-26: Framework Hell is where the name comes from (also gaia-research/docs/skill-heaven/VISION.md §1)
    expect(modes).toMatch(/Why call it Hell\?" answer="It follows Framework Hell\. Matt Pocock, a developer and teacher, took the idea on to skills\."/);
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
    expect(modes).toMatch(/The decisions stay yours\./);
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
