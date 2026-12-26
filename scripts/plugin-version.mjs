#!/usr/bin/env node
// Every copy of a plugin's own version, and one command that changes them all.
//
//   npm run version:check                    lists the copies; exit 1 if one disagrees or a new one appears
//   npm run version:set -- core X.Y.Z        changes every copy, then rebuilds the committed bundles
//   npm run version:set -- core X.Y.Z console X.Y.Z adapters X.Y.Z
//
//   core      plugins/skill-heaven
//   console   plugins/skill-heaven-console, the Claude Code console
//   adapters  the consoles for the other harnesses, which share one version
//
// The first copy of each group is its manifest. The others exist because a console cannot read a
// manifest at run time. Nobody edits them by hand: a release used to touch thirteen files, and
// forgetting one shipped a wrong number. The consoles carry Core's version too, so a new Core
// means new consoles; scripts/check-plugin-versions.mjs knows which plugins need a new version,
// and `set` ends by asking it.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const X = "([0-9]+\\.[0-9]+\\.[0-9]+)";
const json = new RegExp(`^(\\s*"version": ")${X}(")`, "m");
const entry = (/** @type {string} */ id) => new RegExp(`(id: "${id}",[\\s\\S]{0,240}?version: ")${X}(")`);
const constant = (/** @type {string} */ name) => new RegExp(`(${name} = ')${X}(')`);

/** @type {Record<string, [file: string, where: RegExp][]>} */
export const COPIES = {
  core: [
    ["plugins/skill-heaven/.claude-plugin/plugin.json", json],
    ["plugins/skill-heaven/.codex-plugin/plugin.json", json],
    ["plugins/skill-heaven/plugin.json", json],
    ["plugins/skill-heaven/package.json", json],
    ["packages/status/src/compat.ts", entry("skill-heaven")],
    ["packages/status/src/compat-console.ts", entry("skill-heaven")],
    ["plugins/skill-heaven-console/hooks/meta.ts", constant("SKILL_HEAVEN_VERSION")],
  ],
  console: [
    ["plugins/skill-heaven-console/.claude-plugin/plugin.json", json],
    ["packages/status/src/compat.ts", entry("skill-heaven-console")],
    ["plugins/skill-heaven-console/hooks/meta.ts", constant("CONSOLE_VERSION")],
  ],
  adapters: [
    ["plugins/skill-heaven-console-codex/.codex-plugin/plugin.json", json],
    ["plugins/skill-heaven-console-agy/plugin.json", json],
    ["plugins/skill-heaven-console-grok/plugin.json", json],
    ["plugins/skill-heaven-console-pi/package.json", json],
    ["plugins/skill-heaven-console-hermes/plugin.yaml", new RegExp(`^(version: ")${X}(")`, "m")],
    ["packages/status/src/compat-console.ts", entry("skill-heaven-console")],
  ],
};

/** Written by a build from the copies above; CI already fails when one is out of date. */
export const BUILT = /^(scripts\/install-profile\.mjs|plugins\/skill-heaven-console[\w-]*\/(scripts\/heaven\.mjs|extensions\/console\.mjs|hooks\/status-model\.mjs))$/;
const BUILDS = ["build:status", "build:console", "build:profiles"];

/** Records keep the number they were written with. The site has a test of its own: test/site-truth.test.ts. */
const RECORD = /^docs\/|^packages\/site\/|^package-lock\.json$|\.(md|png|jpg|webp|avif|svg|riv|woff2)$/;

const number = (/** @type {string} */ v) => v.split(".").reduce((n, part) => n * 1000 + Number(part), 0);

/**
 * @param {string} repo
 * @returns {{ group: string, file: string, version: string | null }[]}
 */
export function readCopies(repo) {
  return Object.entries(COPIES).flatMap(([group, copies]) =>
    copies.map(([file, where]) => ({ group, file, version: where.exec(readFileSync(join(repo, file), "utf8"))?.[2] ?? null })),
  );
}

/**
 * What is wrong with the copies, in plain sentences. Also looks for a version that somebody typed
 * where nothing keeps it.
 * @param {string} repo
 * @param {string[]} [files] tracked files; asked of git when left out
 */
export function problems(repo, files) {
  const copies = readCopies(repo);
  const found = [];
  for (const group of Object.keys(COPIES)) {
    const [first, ...rest] = copies.filter((c) => c.group === group);
    if (!first?.version) {
      found.push(`${first?.file}: no version found`);
      continue;
    }
    for (const c of rest) {
      if (c.version !== first.version) found.push(`${c.file} says ${c.version ?? "nothing"}, and ${first.file} says ${first.version}`);
    }
  }
  const current = [...new Set(copies.map((c) => c.version).filter((v) => v !== null))];
  const kept = new Set(copies.map((c) => c.file));
  const typed = new RegExp(`(?<![\\d.])(${current.map((v) => v.replaceAll(".", "\\.")).join("|")})(?![\\d.])`);
  const all = files ?? execFileSync("git", ["-C", repo, "ls-files"], { encoding: "utf8" }).split("\n").filter(Boolean);
  for (const file of all) {
    if (kept.has(file) || BUILT.test(file) || RECORD.test(file) || !existsSync(join(repo, file))) continue;
    readFileSync(join(repo, file), "utf8").split("\n").forEach((line, i) => {
      if (typed.test(line)) found.push(`${file}:${i + 1} types a plugin version. Read it from the manifest, or add the place to scripts/plugin-version.mjs`);
    });
  }
  return found;
}

/**
 * Changes every copy in a group. Returns the files it wrote.
 * @param {string} repo
 * @param {string} group
 * @param {string} version
 */
export function setVersion(repo, group, version) {
  const copies = COPIES[group];
  if (!copies) throw new Error(`unknown group "${group}"; use ${Object.keys(COPIES).join(", ")}`);
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`"${version}" is not a version like 1.2.3`);
  const now = readCopies(repo).find((c) => c.group === group)?.version;
  // hosts keep old versions cached, so a number is never used twice (docs/RELEASE-ACCEPTANCE.md)
  if (now && number(version) <= number(now)) throw new Error(`${group} is at ${now}; a new version must be higher`);
  return copies.map(([file, where]) => {
    const path = join(repo, file);
    const text = readFileSync(path, "utf8");
    if (!where.test(text)) throw new Error(`${file}: no version found`);
    writeFileSync(path, text.replace(where, `$1${version}$3`));
    return file;
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
  const [command, ...pairs] = process.argv.slice(2);
  try {
    if (command === "set") {
      if (!pairs.length || pairs.length % 2) throw new Error(`usage: npm run version:set -- <${Object.keys(COPIES).join("|")}> X.Y.Z [...]`);
      for (let i = 0; i < pairs.length; i += 2) for (const file of setVersion(repo, pairs[i] ?? "", pairs[i + 1] ?? "")) console.log(`${pairs[i + 1]}  ${file}`);
      for (const build of BUILDS) execFileSync("npm", ["run", "--silent", build], { cwd: repo, stdio: ["ignore", "ignore", "inherit"], shell: process.platform === "win32" });
      console.log("\nBundles rebuilt. Which plugins still need a new version:");
      execFileSync(process.execPath, ["scripts/check-plugin-versions.mjs"], { cwd: repo, stdio: "inherit" });
      console.log("\nNext: the CHANGELOG entries, then npm test.");
    } else {
      for (const c of readCopies(repo)) console.log(`${c.group.padEnd(9)} ${c.version ?? "?"}  ${c.file}`);
    }
    const wrong = problems(repo);
    for (const p of wrong) console.error(`✘ ${p}`);
    if (wrong.length) process.exit(1);
    console.log("✔ every copy agrees with its manifest, and nothing else types one");
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
