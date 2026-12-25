import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CHECKED_ON } from "../plugins/skill-heaven/scripts/render-ladder.mjs";
import { RECEIPT } from "../packages/site/src/release.js";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p: string) => readFileSync(resolve(REPO, p), "utf8");

// #35: the compat workflow's pinned Claude Code version must be the version the
// product's live receipt was probed on, so the matrix cannot quietly drift from
// the evidence. RECEIPT.claude (release.ts) is the single source of truth.
describe("harness compat matrix (#35)", () => {
  it("pins the workflow's blocking cell to the live-probed Claude Code version", () => {
    const wf = read(".github/workflows/harness-compat.yml");
    expect(wf).toContain(`version: '${RECEIPT.claude}'`);
    // `/skill-heaven` prints it (#35).
    expect(CHECKED_ON).toBe(RECEIPT.claude);
    expect(wf).toMatch(/version: 'latest'\n\s+pinned: false/);
    expect(wf).toMatch(/continue-on-error: \$\{\{ !matrix\.pinned \}\}/);
  });

  it("states the pinned version and the session-level limit in docs/COMPAT-MATRIX.md", () => {
    const doc = read("docs/COMPAT-MATRIX.md");
    expect(doc).toContain(RECEIPT.claude);
    expect(doc).toContain("docs/evidence/hooks-123/PROBE.md");
    // The pinned row itself must link a probe record for that version.
    const row = doc.split("\n").find((l) => l.startsWith(`| \`${RECEIPT.claude}\` | pinned`));
    expect(row, "no pinned row for RECEIPT.claude").toBeDefined();
    const record = /\]\((evidence\/[^)]+\.md)\)/.exec(row!)?.[1];
    expect(record && read(`docs/${record}`)).toContain(RECEIPT.claude);
    expect(doc).toMatch(/session-level behaviou?r for `latest` is unverified/i);
  });
});

// #35 (pi / codex): the pinned cells must equal the versions the latest credential-free
// probe record (docs/evidence/harness-reprobe-*) names, so a bump of either side without the other fails here instead of
// drifting silently.
describe("harness compat matrix: pi and codex pins (#35)", () => {
  const probe = read("docs/evidence/harness-reprobe-2026-12-21/PROBE.md");
  const probed = {
    pi: /\| pi \| `\d+\.\d+\.\d+` \| `(\d+\.\d+\.\d+)`/.exec(probe)?.[1],
    codex: /\| codex \| `\d+\.\d+\.\d+` \| `(\d+\.\d+\.\d+)`/.exec(probe)?.[1],
  };
  const wf = read(".github/workflows/harness-compat.yml");
  const jobBlock = (name: string): string => {
    const start = wf.indexOf(`\n  ${name}:\n`);
    expect(start, `job ${name} missing`).toBeGreaterThan(-1);
    const next = wf.slice(start + 1).search(/\n  [a-z-]+:\n/);
    return next < 0 ? wf.slice(start) : wf.slice(start, start + 1 + next);
  };

  for (const [harness, pkg] of [
    ["pi", "@earendil-works/pi-coding-agent"],
    ["codex", "@openai/codex"],
  ] as const) {
    it(`${harness}: workflow pin equals the probed version, latest is informational`, () => {
      expect(probed[harness], `${harness} version not found in the harness-reprobe PROBE.md`).toBeDefined();
      const job = jobBlock(harness);
      expect(job).toContain(`version: '${probed[harness]}'`);
      expect(job).toMatch(/version: 'latest'\n\s+pinned: false/);
      expect(job).toMatch(/continue-on-error: \$\{\{ !matrix\.pinned \}\}/);
      expect(job).toContain(`npm install -g ${pkg}@\${{ matrix.version }}`);
      // the pinned cell asserts the installed version equals the pin
      expect(job).toContain(`node scripts/compat-check.mjs ${harness} --pin \${{ matrix.version }}`);
    });

    it(`${harness}: COMPAT-MATRIX.md states the pin and the package`, () => {
      const doc = read("docs/COMPAT-MATRIX.md");
      expect(doc).toContain(`\`${probed[harness]}\``);
      expect(doc).toContain(`\`${pkg}\``);
      expect(doc).toContain(`node scripts/compat-check.mjs ${harness} --pin ${probed[harness]}`);
    });
  }

  it("each npm prerelease channel has an informational cell, and the doc lists it", () => {
    const doc = read("docs/COMPAT-MATRIX.md");
    for (const [harness, tag] of [["claude-code", "next"], ["codex", "alpha"], ["grok", "alpha"]] as const) {
      const cell = new RegExp(`version: '${tag}'[^\\n]*\\n\\s+pinned: (true|false)`).exec(jobBlock(harness));
      expect(cell?.[1], `${harness} ${tag}`).toBe("false");
      expect(jobBlock(harness)).toMatch(/continue-on-error: \$\{\{ !matrix\.pinned \}\}/);
      expect(jobBlock(harness), `${harness} installs the cell's own version`).toMatch(/npm install -g \S+@\$\{\{ matrix\.version \}\}/);
      // Claude Code has its own table; the others name the harness in the row.
      const row = harness === "claude-code" ? "" : `${harness} \\| [^|\\n]*\\| `;
      expect(doc, `${harness} ${tag} row`).toMatch(new RegExp(`^\\| ${row}\`${tag}\`[^|\\n]*\\| prerelease channel, informational`, "m"));
    }
  });

  it("grok and agy: pinned blocking cell, informational latest, agy install is checksum-verified", () => {
    const doc = read("docs/COMPAT-MATRIX.md");
    for (const [harness, version] of [["grok", "1.0.116"], ["agy", "1.5.2"]] as const) {
      const job = jobBlock(harness);
      expect(job).toContain(`version: '${version}'`);
      expect(job).toMatch(/version: 'latest'\n\s+pinned: false/);
      expect(job).toMatch(/continue-on-error: \$\{\{ !matrix\.pinned \}\}/);
      expect(job).toContain(`node scripts/compat-check.mjs ${harness} --pin \${{ matrix.version }}`);
      expect(doc).toContain(`node scripts/compat-check.mjs ${harness} --pin ${version}`);
    }
    expect(jobBlock("grok")).toContain("npm install -g @xai-official/grok@${{ matrix.version }}");
    expect(jobBlock("agy")).toMatch(/sha512sum -c/);
    expect(jobBlock("agy")).toMatch(/sha512: '[0-9a-f]{128}'/);
  });

  it("hermes: the blocking cell is pinned by release tag and commit, and the matrix doc records both", () => {
    const doc = read("docs/COMPAT-MATRIX.md");
    const job = jobBlock("hermes");
    const pin = /version: '(\d+\.\d+\.\d+)'[^\n]*\n\s+commit: '([0-9a-f]{40})'\n\s+pinned: true/.exec(job);
    expect(pin, "pinned hermes cell must name a version and a full commit").not.toBeNull();
    const [, version, commit] = pin!;
    expect(job).toMatch(/version: 'latest'\n\s+pinned: false/);
    expect(job).toMatch(/continue-on-error: \$\{\{ !matrix\.pinned \}\}/);
    // the checkout is verified against the pinned commit before anything is built
    expect(job.indexOf('rev-parse HEAD)" = "$COMMIT"')).toBeGreaterThan(-1);
    expect(job.indexOf('rev-parse HEAD)" = "$COMMIT"')).toBeLessThan(job.indexOf("sync --frozen"));
    expect(job).toContain("persist-credentials: false");
    expect(job).toContain("node scripts/compat-check.mjs hermes --pin ${{ matrix.version }}");
    expect(doc).toContain(`node scripts/compat-check.mjs hermes --pin ${version}`);
    expect(doc).toContain(commit!);
    expect(doc).toContain("evidence/install-acceptance-2026-12-23/PROBE.md");
  });

  // #41: `--no-typed` is for tests only, and a trailing flag must not slip past a `toContain`.
  it("no workflow skips the typed commands", () => {
    const dir = resolve(REPO, ".github/workflows");
    for (const file of readdirSync(dir)) expect(read(`.github/workflows/${file}`), file).not.toContain("--no-typed");
    const calls = wf.split("\n").filter((line) => line.includes("compat-check.mjs") && !line.trim().startsWith("#"));
    for (const line of calls) expect(line).toMatch(/^\s*run: node scripts\/compat-check\.mjs (pi|codex|grok|agy|hermes)( --pin (\$\{\{ matrix\.version \}\}|\d+\.\d+\.\d+))?$/);
    for (const harness of ["pi", "codex", "grok"]) {
      expect(calls).toContain(`        run: node scripts/compat-check.mjs ${harness} --pin \${{ matrix.version }}`);
      expect(calls).toContain(`        run: node scripts/compat-check.mjs ${harness}`);
    }
  });

  it("tags the evidence levels and states that no CI cell is a session cell", () => {
    const doc = read("docs/COMPAT-MATRIX.md");
    for (const level of ["structural", "dry-run", "session"]) expect(doc).toContain(`**${level}**`);
    expect(doc).toMatch(/No CI cell is at this level/);
  });

  it("badge points at a workflow file that exists", () => {
    const m = /actions\/workflows\/([\w.-]+\.yml)\/badge\.svg/.exec(read("docs/COMPAT-MATRIX.md"));
    expect(m?.[1]).toBeDefined();
    expect(() => read(`.github/workflows/${m![1]}`)).not.toThrow();
  });
});
