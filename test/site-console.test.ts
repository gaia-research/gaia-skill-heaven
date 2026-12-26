import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildConsoleView, HARNESS_PATHS, renderConsoleText, ROLE_COLORS } from "../packages/status/src/index.js";
import { consoleFixtures } from "../packages/status/src/fixtures.js";
import { contrastRatio, gradeContrast } from "../packages/site/src/console/contrast.js";
import { buildFlowTree, degradeFlow, syntheticFanOut, FLOW_VISIBLE_LIMIT } from "../packages/site/src/console/derive.js";

// /console answers what the console is; /console/states is its design sheet (docs/CONTROL-PLANE.md
// §5.5). They are the only surfaces allowed to show fixture data. These static checks pin that
// boundary, the disclosure beside the data, and the copy a reader relies on.

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE_SRC = join(REPO, "packages", "site", "src");
const read = (rel: string) => readFileSync(join(SITE_SRC, rel), "utf8");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const sources = walk(SITE_SRC).filter((p) => /\.(tsx?|css)$/.test(p));
const FIXTURES_IMPORT = /@gaia-skill-heaven\/status\/fixtures|status\/src\/fixtures/;

describe("/console says what the console is before it shows anything", () => {
  const page = read("surfaces/Console.tsx");

  it("starts with the answer: it is optional", () => {
    expect(page).toContain("<h1>You don’t need the console</h1>");
    expect(page).toContain("Summoning and the modes work the same without it.");
  });

  it("labels its one example, and draws it from the shared model for the harness in hand", () => {
    expect(page).toMatch(/<figcaption><b>Example\.<\/b> An invented session, drawn by the code the console uses\. Not yours\.<\/figcaption>/);
    expect(page).toContain("consoleFixtures(h.console.observes).working!.state");
    expect(page).toContain("renderConsoleText(buildConsoleView(session, h))");
    expect(page).toContain('role="region" tabIndex={0}');
    for (const harness of HARNESS_PATHS.filter((item) => item.id !== "other")) {
      const fixture = consoleFixtures(harness.console.observes).working!;
      const view = buildConsoleView(fixture.state, harness);
      expect(view.harness.id).toBe(harness.id);
      expect(renderConsoleText(view)).toContain(harness.name);
      expect(page, `${harness.id} has no plain description`).toMatch(new RegExp(`\\b${harness.id}: \\{`));
    }
  });

  it("claims a status line only where the table has one", () => {
    const lines = HARNESS_PATHS.filter((h) => h.console.surfaces.status.level === "native").map((h) => h.id);
    expect(lines.sort()).toEqual(["claude", "pi"]);
    for (const id of ["codex", "grok", "hermes"]) expect(page).toMatch(new RegExp(`${id}: \\{[^}]*There is no status line here\\.`));
  });

  it("promises only what the table lets this agent's console see", () => {
    const sees = Object.fromEntries(HARNESS_PATHS.filter((h) => h.bin).map((h) => [h.id, h.console.observes.read !== "unavailable"]));
    expect(sees).toEqual({ claude: true, codex: false, pi: true, grok: false, hermes: false, agy: false });
    expect(page).toContain("const reads = read !== 'unavailable'");
    expect(page).toContain("Only what was summoned. It can’t see your mode, or whether a skill was opened.");
    expect(page).toMatch(/reads \? ', and whether their agent really opened it' : ''/);
    // an agent we don't know has no console, and the page does not dress it as Claude Code's
    expect(page).toContain('<Spelled label="Show it for" named />');
    expect(page).toMatch(/There is no console for other agents\. This is how it looks in \{EXAMPLE\.name\}\./);
  });

  it("does not hide what is unfinished", () => {
    expect(page).toMatch(/A preview, built on an early part of Claude Code that can still change/);
    expect(page).toMatch(/How it looks in the desktop app hasn’t been checked/);
    expect(page).toMatch(/Does it show an Ultra plan while it runs\?" answer="Not yet\."/);
    expect(page).toContain("issues/308");
  });
});

describe("/console/states is a labelled fixture prototype", () => {
  const consoleSrc = read("surfaces/ConsoleStates.tsx");
  const consoleParts = walk(join(SITE_SRC, "console"))
    .filter((p) => p.endsWith(".tsx") || p.endsWith(".ts"))
    .map((p) => readFileSync(p, "utf8"));

  it("imports fixtures only from the status package's fixtures entry", () => {
    const imports = [...consoleSrc.matchAll(/from\s+['"]([^'"]*fixtures[^'"]*)['"]/g)].map((m) => m[1]);
    expect(imports.length).toBeGreaterThan(0);
    for (const spec of imports) expect(spec).toBe("@gaia-skill-heaven/status/fixtures");
    expect(consoleSrc).toContain("STATUS_FIXTURES");
    expect(consoleSrc).toContain("EVENT_FIXTURES");
    expect(consoleSrc).toContain("FLOW_FIXTURE");
  });

  it("carries the permanent FIXTURE banner and no way to dismiss it", () => {
    expect(consoleSrc).toContain(
      "FIXTURE — design states, not your session. The sessions on this page are invented and drawn by the real status model; harness names, versions and support are recorded.",
    );
    expect(consoleSrc).toMatch(/className="cx-banner"/);
    const banner = consoleSrc.slice(consoleSrc.indexOf('className="cx-banner"'), consoleSrc.indexOf("</header>"));
    expect(banner).not.toMatch(/<button|onClick|localStorage|sessionStorage/);
  });

  it("states today's Ultra truth: the campaign is real, the console does not read it yet", () => {
    expect(consoleSrc).toContain("Skill Ultra · no campaign reported.");
    expect(consoleSrc).toContain("approved once by you");
    expect(consoleSrc).toContain("The console does not read a campaign's status yet (#308).");
    // #126 closed on 2026-12-03 with a partial founder pass: nothing may still call it unbuilt or to come
    for (const text of [consoleSrc, ...consoleParts]) expect(text).not.toMatch(/still to come|controller not built|not built yet/);
  });

  it("uses real tablist semantics", () => {
    expect(consoleSrc).toContain('role="tablist"');
    expect(consoleSrc).toContain('role="tab"');
    expect(consoleSrc).toContain('role="tabpanel"');
    expect(consoleSrc).toContain("aria-selected");
    expect(consoleSrc).toContain("aria-controls");
    expect(consoleSrc).toContain("useRovingTabs");
    const tabs = readFileSync(join(SITE_SRC, "console", "tabs.ts"), "utf8");
    for (const key of ["ArrowRight", "ArrowLeft", "Home", "End"]) expect(tabs).toContain(key);
  });

  it("never prints the deferred host, an npx route or banned vocabulary", () => {
    const all = [consoleSrc, ...consoleParts, read("surfaces/console-states.css"), read("surfaces/Console.tsx")].join("\n");
    expect(all).not.toContain("skill-heaven.dev");
    expect(all).not.toMatch(/\bnpx\b/);
    expect(all).not.toMatch(/\b(slots?|budget|auto-summon|autonomous|armed|trust score)\b/i);
    expect(all).not.toMatch(/standing authorization/i);
  });

  it("keeps Arbor green out of the page and Hell out of red", () => {
    const css = read("surfaces/console-states.css") + read("surfaces/console.css");
    expect(css.toLowerCase()).not.toContain(ROLE_COLORS.arbor.hex);
    expect(ROLE_COLORS.hell.hex.toLowerCase()).not.toBe(ROLE_COLORS.stop.hex.toLowerCase());
  });

  it("derives instead of hand-writing: the sections render through the real renderer", () => {
    const instrument = readFileSync(join(SITE_SRC, "console", "Instrument.tsx"), "utf8");
    for (const fn of ["renderStatusSegments", "paintAnsi", "describeStatus", "statusLevels"]) expect(instrument).toContain(fn);
    const lens = readFileSync(join(SITE_SRC, "console", "Lens.tsx"), "utf8");
    expect(lens).toContain("EventPulse");
    expect(readFileSync(join(SITE_SRC, "console", "Panels.tsx"), "utf8")).toContain("eventLines");
  });
});

describe("fixture data stays off every other surface", () => {
  it("only the two console pages import the status fixtures", () => {
    const allowed = new Set(["surfaces/Console.tsx", "surfaces/ConsoleStates.tsx"]);
    const offenders = sources
      .map((p) => relative(SITE_SRC, p).split("\\").join("/"))
      .filter((rel) => !allowed.has(rel))
      .filter((rel) => FIXTURES_IMPORT.test(read(rel)));
    expect(offenders).toEqual([]);
  });

  it("the console's own parts receive fixtures as props and never import them", () => {
    for (const p of sources.filter((s) => s.includes(`${join(SITE_SRC, "console")}`))) {
      expect(readFileSync(p, "utf8"), p).not.toMatch(FIXTURES_IMPORT);
    }
  });
});

describe("the console's computed values", () => {
  it("computes WCAG contrast rather than quoting it", () => {
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 5);
    expect(contrastRatio("#eeebe6", "#1b1a1c")).toBeGreaterThan(7);
    for (const role of ["umbrella", "ultra", "zero", "heaven", "hell", "ink", "dim", "amber"] as const) {
      expect(gradeContrast(contrastRatio(ROLE_COLORS[role].hex, "#1b1a1c")), role).toBe("text");
    }
    // stop is glyph-only: below 4.5:1 on the ground.
    expect(gradeContrast(contrastRatio(ROLE_COLORS.stop.hex, "#1b1a1c"))).not.toBe("text");
  });

  it("builds the Flow tree from parent links, degrades honestly, and collapses fan-out beyond 12", () => {
    const agents = syntheticFanOut(14);
    const [root] = buildFlowTree(agents);
    expect(root?.children).toHaveLength(14);
    expect(FLOW_VISIBLE_LIMIT).toBe(12);
    const degraded = degradeFlow(agents);
    expect(degraded).toHaveLength(1);
    expect(degraded[0]!.summons).toBe(agents.reduce((n, a) => n + a.summons, 0));
  });
});
