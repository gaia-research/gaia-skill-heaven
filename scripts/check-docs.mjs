#!/usr/bin/env node
// Keeps the documents people and agents read from saying something that is no longer so.
//
//   npm run check:docs                     on every pull request: typed versions, dead links, commands that don't exist
//   node scripts/check-docs.mjs --weekly   once a week (.github/workflows/docs-freshness.yml): what goes stale without
//                                          anybody touching a file. Exits 3 when it found something.
//
// It reads the LIVING documents: the READMEs, the agent instructions and skills, and the guides in docs/.
// Dated records (evidence, plans, reports, probes, changelogs) keep what they said on the day.
//
// A tested version in prose is wrong after the next release, so it belongs in a record or in
// docs/COMPAT-MATRIX.md (founder, 2026-12-26). What a reader NEEDS is a requirement, and that stays:
// write it as "Node 22+", "Pi 1.1 or newer", "requires Claude Code 2.1.293".

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { pluginDrift } from "./check-plugin-versions.mjs";

/** A record says what was true on its date. */
const RECORDS = [
  /^docs\/(evidence|handoffs|reports|plans|design|lucy|experiments)\//,
  /(^|\/)(PROBE|PROBES|CHANGELOG|REUSE-AUDIT)\.md$/,
  /^docs\/(EVIDENCE|DELIVERY-PLAN|PLAN|PROGRAM-3-PROTOTYPES|INSTALL-TRANSCRIPT|R1-INSTALLABILITY-CONSUMER|RELEASE-ACCEPTANCE)\.md$/,
  /^packages\/pi-zero\/EXTENSION\.md$/,
  /(^|\/)(bench|qualification|fixtures)\//,
];
/** Written elsewhere and copied here. */
const NOT_OURS = [/(^|\/)skills\/impeccable\//, /^\.github\/agents\/impeccable-/];
/** These skills also work on the Skill Tree repository, and name its files. */
const TWO_REPOSITORIES = /^\.(claude|agents)\/skills\/(gaia-[\w-]+|wayfinder)\//;
/**
 * Documents that are put right somewhere else. When one has nothing left to fix, the check says so,
 * and its line comes out of here.
 * @type {Record<string, string>}
 */
const WAITING = {
  "packages/site/DESIGN.md": "#430",
  "packages/site/PRODUCT.md": "#430",
  "plugins/skill-heaven/NAMESPACE.md": "the next plugin release: it ships with the plugin",
};
/** Its subject is versions; test/compat-matrix.test.ts holds it to the pins. */
const VERSIONS_ARE_THE_SUBJECT = /^docs\/(COMPAT-MATRIX|SEP-2640-CONFORMANCE)\.md$/;

export const isLiving = (/** @type {string} */ file) => file.endsWith(".md") && ![...RECORDS, ...NOT_OURS].some((r) => r.test(file));

const HARNESS = "Claude Code|Codex(?: CLI)?|codex-cli|Pi|Hermes(?: Agent)?|Grok(?: Build)?|Antigravity|[Aa]gy|Skill Heaven|skill-heaven|claude|codex|grok|hermes|pi";
const TYPED = [
  new RegExp(`\\b(?:${HARNESS})[\\s\`*]+v?(\\d+\\.\\d+\\.\\d+)\\b(?!\\+)`, "g"),
  /\b(?:on|to|at|against|under|until|since|from) `?v?(\d+\.\d+\.\d+)\b(?!\+)/g,
];
/** A sentence that tells the reader what they need, or names a release on purpose. */
const NEEDED = /\b(?:requires?|required|needs?|minimum|at least|or newer|or later|and up|built on|built with|e\.g\.|for example)\b|>=|≥|version:set/i;
/** A dated line inside a living document is a record of that day. */
const DATED = /\b20\d\d-\d\d-\d\d\b/;

/** @typedef {{ line: number, says: string }} Found */

/**
 * @param {string} text
 * @returns {Found[]}
 */
export function typedVersions(text) {
  /** @type {Found[]} */
  const found = [];
  let fenced = false;
  let section = "";
  text.split("\n").forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (/^#{1,6} /.test(line)) section = line;
    if (fenced || DATED.test(section) || DATED.test(line) || NEEDED.test(line)) return;
    for (const pattern of TYPED) for (const m of line.matchAll(pattern)) found.push({ line: i + 1, says: m[0] });
  });
  return found.filter((f, i) => found.findIndex((g) => g.line === f.line) === i);
}

/**
 * Relative links, and paths in backticks that look like files of this repository. Repository paths have
 * forward slashes on every system, so Windows must not rewrite them (`posix`).
 * @param {string} file repository path of the document
 * @param {string} text
 * @param {(path: string) => boolean} exists
 */
export function deadPaths(file, text, exists) {
  /** @type {Found[]} */
  const found = [];
  let fenced = false;
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (fenced) return;
    for (const m of line.matchAll(/\]\(<?([^)>\s]+)>?(?:\s+"[^"]*")?\)/g)) {
      const target = m[1].split(/[#?]/)[0];
      if (!target || /^[a-z][\w+.-]*:|^\/|[{}$*…]/i.test(target)) continue;
      if (!exists(posix.normalize(posix.join(posix.dirname(file), decodeURI(target))))) found.push({ line: i + 1, says: m[1] });
    }
    // a paragraph that names another repository is about that one's files
    if (TWO_REPOSITORIES.test(file) || /gaia-skill-tree|gaia-research\/|\bupstream\b/i.test(paragraph(lines, i))) return;
    for (const m of line.matchAll(/`((?:packages|plugins|scripts|docs|test|\.github|\.claude\/skills|\.agents\/skills)\/[\w./@-]+)`/g)) {
      const target = m[1].replace(/[.:]$/, "").replace(/\/$/, "");
      if (/\.\.\.|\bnode_modules\b|\/dist\b/.test(target)) continue;
      // a path is meant from the root, or from the package or skill the document is in
      const from = ["", posix.dirname(file), ...parents(file)];
      if (!from.some((base) => exists(posix.normalize(posix.join(base, target))))) found.push({ line: i + 1, says: m[1] });
    }
  });
  return found;
}
/** The lines around `at`, up to the nearest blank ones. In a table, only the row. */
function paragraph(/** @type {string[]} */ lines, /** @type {number} */ at) {
  if (lines[at].startsWith("|")) return lines[at];
  let from = at;
  let to = at;
  while (from > 0 && lines[from - 1].trim()) from--;
  while (to < lines.length - 1 && lines[to + 1].trim()) to++;
  return lines.slice(from, to + 1).join("\n");
}
const parents = (/** @type {string} */ file) => {
  const parts = posix.dirname(file).split("/");
  return parts.map((_, i) => parts.slice(0, i + 1).join("/"));
};

/**
 * `npm run name` that no package.json has.
 * @param {string} text
 * @param {ReadonlySet<string>} scripts
 */
export function unknownScripts(text, scripts) {
  /** @type {Found[]} */
  const found = [];
  text.split("\n").forEach((line, i) => {
    for (const m of line.matchAll(/\bnpm (?:-w [\w@/-]+ )?run (?:--silent )?([a-z][\w:.-]*)/g)) {
      if (!scripts.has(m[1])) found.push({ line: i + 1, says: `npm run ${m[1]}` });
    }
  });
  return found;
}

/** Issue numbers a living document describes as still open or still to come. */
export function saidOpen(/** @type {string} */ text) {
  /** @type {(Found & { issue: number })[]} */
  const found = [];
  const OPEN = /\b(?:remains? open|still open|is open|are open|stays? open|tracked (?:in|by|under)|to come|not (?:yet )?built|unbuilt|pending|waits? (?:on|for)|blocked (?:on|by))\b/i;
  text.split("\n").forEach((line, i) => {
    if (DATED.test(line) || !OPEN.test(line)) return;
    for (const m of line.matchAll(/(?<![\w/-])#(\d{1,4})\b/g)) found.push({ line: i + 1, issue: Number(m[1]), says: line.trim().slice(0, 160) });
  });
  return found;
}

function main(/** @type {string[]} */ argv) {
  const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
  const tracked = execFileSync("git", ["-C", repo, "ls-files", "-co", "--exclude-standard"], { encoding: "utf8" }).split("\n").filter(Boolean);
  const living = tracked.filter((f) => isLiving(f) && existsSync(join(repo, f)));
  const read = (/** @type {string} */ f) => readFileSync(join(repo, f), "utf8");

  const scripts = new Set(tracked.filter((f) => /(^|\/)package\.json$/.test(f)).flatMap((f) => Object.keys(JSON.parse(read(f)).scripts ?? {})));
  const exists = (/** @type {string} */ path) => !path.startsWith("..") && existsSync(join(repo, path));
  const all = living.flatMap((file) => {
    const text = read(file);
    return [
      ...(VERSIONS_ARE_THE_SUBJECT.test(file) ? [] : typedVersions(text).map((w) => ({ ...w, why: "types a tested version: leave it out, or write a requirement (22+, or newer)" }))),
      ...deadPaths(file, text, exists).map((w) => ({ ...w, why: "points at nothing in this repository" })),
      ...unknownScripts(text, scripts).map((w) => ({ ...w, why: "is not a script in any package.json" })),
    ].map((w) => ({ file, ...w }));
  });
  const done = finished(WAITING, new Set(all.map((w) => w.file)));

  if (argv.includes("--weekly")) {
    const stale = [...done, ...unchecked(read), ...unreleased(repo), ...closedIssues(repo, living.filter((file) => !TWO_REPOSITORIES.test(file)).flatMap((file) => saidOpen(read(file)).map((s) => ({ file, ...s }))))];
    console.log(stale.length ? stale.map((line) => `- ${line}`).join("\n") : "Nothing went stale.");
    return stale.length ? 3 : 0;
  }

  const wrong = all.filter((w) => !(w.file in WAITING));
  for (const w of wrong) console.error(`${w.file}:${w.line}  "${w.says}" ${w.why}`);
  for (const line of done) console.log(`Not a failure: ${line}`);
  console.log(wrong.length ? `\n${wrong.length} to fix in ${living.length} living documents` : `✔ ${living.length} living documents: no typed test version, no dead path, no unknown command`);
  return wrong.length ? 1 : 0;
}

/**
 * Documents that wait for something and have nothing left to fix. Never a failure: the pull request that finishes
 * one should not turn main red. The weekly check lists them.
 * @param {Record<string, string>} waiting
 * @param {Set<string>} withProblems
 */
export const finished = (waiting, withProblems) =>
  Object.entries(waiting).filter(([file]) => !withProblems.has(file)).map(([file, reason]) => `\`${file}\` waited for ${reason} and has nothing left to fix. Take it out of WAITING in \`scripts/check-docs.mjs\`.`);

/** The version of the newest full check on record: receipts stand newest first. */
export const lastReceipt = (/** @type {string} */ text) => /^## Receipt [^\n]*?\((?:[^)\n]*?\s)?(\d+\.\d+\.\d+)\b/m.exec(text)?.[1] ?? null;

function unchecked(/** @type {(file: string) => string} */ read) {
  const now = JSON.parse(read("plugins/skill-heaven/plugin.json")).version;
  const checked = lastReceipt(read("docs/RELEASE-ACCEPTANCE.md"));
  return checked === now ? [] : [`Version ${now} of the plugin has no full check on record; the last one is for ${checked ?? "none"}. Run \`node scripts/release-acceptance.mjs --release\` and add the receipt.`];
}

/** Needs the full history, like scripts/check-plugin-versions.mjs. */
function unreleased(/** @type {string} */ repo) {
  return pluginDrift(repo)
    .filter((p) => p.changed.length)
    .map((p) => `\`plugins/${p.plugin}\` changed after ${p.version} was set (${p.changed.length} files), so people who have it don't get the change. Release it with \`npm run version:set\`.`);
}

/**
 * @param {string} repo
 * @param {(Found & { file: string, issue: number })[]} said
 */
function closedIssues(repo, said) {
  const slug = process.env.GITHUB_REPOSITORY ?? "gaia-research/gaia-skill-heaven";
  const closed = new Set();
  for (const issue of new Set(said.map((s) => s.issue))) {
    let answer;
    try {
      answer = JSON.parse(execFileSync("gh", ["api", `repos/${slug}/issues/${issue}`, "--jq", "{state, pr: (.pull_request != null)}"], { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
    } catch (error) {
      if (/HTTP 404/.test(String(error))) continue; // a number of another repository
      throw error;
    }
    if (answer.state === "closed" && !answer.pr) closed.add(issue); // a merged pull request is not a promise
  }
  return said.filter((s) => closed.has(s.issue)).map((s) => `\`${s.file}:${s.line}\` speaks of #${s.issue} as open, and it is closed: ${s.says}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
