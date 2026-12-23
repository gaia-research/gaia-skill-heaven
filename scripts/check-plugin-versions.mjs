#!/usr/bin/env node
// Finds plugins whose shipped files changed after their version was last set.
//
// Hosts that update by version string (Claude Code does: "already at the latest
// version") never deliver those changes to someone who already has the plugin,
// and two installs of one version can hold different files. Between releases that
// is expected on `main`; a release must not leave any.
//
//   node scripts/check-plugin-versions.mjs [--repo DIR] [--strict]
//
// Prints one line per plugin. --strict exits 1 if any plugin has unreleased changes.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** First manifest found names the plugin's version. */
const MANIFESTS = [".claude-plugin/plugin.json", ".codex-plugin/plugin.json", "plugin.json", "package.json", "plugin.yaml"];

/** Files that a user never runs: a change to them does not need a release. */
const NOT_SHIPPED = /(^|\/)(README|CHANGELOG)\.md$|\.test\.[a-z]+$|\.d\.[a-z]*ts$/;

/** @param {string} text @returns {string | null} */
export function manifestVersion(text) {
  return /^\s*"?version"?\s*:\s*"?([0-9][^"\s,]*)/m.exec(text)?.[1] ?? null;
}

/**
 * @param {string} repo
 * @returns {{ plugin: string, version: string, since: string, changed: string[] }[]}
 */
export function pluginDrift(repo) {
  /** @param {string[]} args */
  const git = (...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 1 << 28 });
  if (git("rev-parse", "--is-shallow-repository").trim() === "true") {
    throw new Error("the checkout is shallow, so the commit that set a version may be missing; run git fetch --unshallow");
  }
  const root = join(repo, "plugins");
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const dir = `plugins/${entry.name}`;
      const manifest = MANIFESTS.map((name) => `${dir}/${name}`).find((path) => existsSync(join(repo, path)));
      if (!manifest) throw new Error(`${dir} has no manifest with a version`);
      const version = manifestVersion(readFileSync(join(repo, manifest), "utf8"));
      if (!version) throw new Error(`${manifest} has no version`);
      // Newest first; the last commit in the unbroken run that still has this version set it.
      let since = "";
      for (const commit of git("log", "--format=%H", "--", manifest).split("\n").filter(Boolean)) {
        let text = "";
        try {
          text = git("show", `${commit}:${manifest}`);
        } catch {
          break; // the commit deleted or moved the manifest
        }
        if (manifestVersion(text) !== version) break;
        since = commit;
      }
      // No commit has this version yet: the bump is still in the working tree.
      const changed = since
        ? git("diff", "--name-only", since, "--", dir).split("\n").filter((path) => path && !NOT_SHIPPED.test(path))
        : [];
      return { plugin: entry.name, version, since: since.slice(0, 9), changed };
    });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const at = args.indexOf("--repo");
  const repo = resolve(at >= 0 ? args[at + 1] : join(dirname(fileURLToPath(import.meta.url)), ".."));
  const drift = pluginDrift(repo);
  for (const { plugin, version, since, changed } of drift) {
    const state = !since ? "version not committed yet" : changed.length ? `${changed.length} shipped file(s) changed since ${since}` : `as set in ${since}`;
    console.log(`${changed.length ? "✘" : "✔"} ${plugin} ${version}: ${state}`);
  }
  if (args.includes("--strict") && drift.some((entry) => entry.changed.length)) {
    console.error("These changes will not reach people who already have the plugin. Raise the version (docs/RELEASE-ACCEPTANCE.md).");
    process.exit(1);
  }
}
