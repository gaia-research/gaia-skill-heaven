#!/usr/bin/env node
// One summon through a launcher at `zero`, in the REAL Claude Code, Codex and Grok (#41).
//
//   node scripts/compat-launchers.mjs [claude] [codex] [grok]     (default: all three)
//
// Each cell starts `<name>-zero` from this checkout with the program on PATH, types the summon
// command, and lets a stand-in model in this process call the summon tool. The skill comes from
// this machine. "Real program, stand-in model": no login and no real model, so never a session.
// Everything is in a throwaway home whose path has a space and letters outside ASCII.

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tsImport } from "tsx/esm/api";
import { isolatedEnv, lastLine, missing, nextSummonCall, REFUSED, run, skillBody, standInModel, summonedFolders, toolResults, typedLine, userText } from "./compat-real.mjs";

const { skillSource } = await tsImport("../packages/core/test/door-contract.source.ts", import.meta.url);

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const QUERY = "review code changes";

/**
 * How each launcher's program is pointed at the stand-in. The launchers start from an empty profile
 * by design, so nothing can be set up in the home beforehand.
 * @type {Record<string, { env?: (url: string, sandbox: string) => Record<string, string>, args: (line: string, url: string) => string[], profile?: (url: string) => [folder: string, file: string, text: string] }>}
 */
const LAUNCHERS = {
  claude: {
    env: (url, sandbox) => ({
      ANTHROPIC_BASE_URL: url.replace(/\/v1$/, ""),
      ANTHROPIC_AUTH_TOKEN: "stand-in",
      CLAUDE_CONFIG_DIR: join(sandbox, "claude"),
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
      DISABLE_AUTOUPDATER: "1",
    }),
    args: (line) => ["-p", line, "--allowedTools", "mcp__skill-summon__summon"],
  },
  codex: {
    args: (line, url) => [
      ...Object.entries({ model: "standin", model_provider: "standin", "model_providers.standin.name": "standin", "model_providers.standin.base_url": url, "model_providers.standin.wire_api": "responses" }).flatMap(([key, value]) => ["-c", `${key}="${value}"`]),
      ...["-c", "analytics.enabled=false", "--dangerously-bypass-approvals-and-sandbox"],
      line,
    ],
  },
  grok: {
    args: (line) => ["-p", line, "-m", "standin", "--always-approve"],
    // Grok takes a model's address from its home only. This file ranks below the launcher's own config.toml.
    profile: (url) => ["grok", "managed_config.toml", `[models]\ndefault = "standin"\n[model.standin]\nmodel = "standin"\nbase_url = "${url}"\napi_key = "stand-in"\ncontext_window = 128000\n`],
  },
};

/** Adds a file to the session dir while the launcher is still preparing it. */
function addToSession(/** @type {string} */ temp, /** @type {string} */ launcher, /** @type {[string, string, string]} */ [folder, file, text]) {
  const timer = setInterval(() => {
    const session = readdirSync(temp).find((name) => name.startsWith(`${launcher}-`));
    if (!session || !existsSync(join(temp, session, folder))) return;
    writeFileSync(join(temp, session, folder, file), text);
    clearInterval(timer);
  }, 5);
  return () => clearInterval(timer);
}

let failed = 0;
const report = (/** @type {string} */ name, /** @type {string} */ problem) => {
  if (problem) failed++;
  console.log(`${problem ? "FAIL" : "PASS"} [structural] ${name}${problem ? ` -- ${problem}` : ""}`);
};

async function check(/** @type {string} */ harness) {
  const spec = LAUNCHERS[harness];
  const launcher = `${harness}-zero`;
  const sandbox = realpathSync.native(mkdtempSync(join(tmpdir(), "José 日本 ")));
  const [temp, cwd] = [join(sandbox, "Temp"), join(sandbox, "work")];
  mkdirSync(temp);
  mkdirSync(cwd);
  const model = await standInModel();
  const env = { ...isolatedEnv(sandbox), TMPDIR: temp, TMP: temp, TEMP: temp, ...spec.env?.(model.url, sandbox) };
  const source = await skillSource({ root: sandbox, env }, true);
  // Codex passes a plugin's server only the variables it lists, so git reads this from the home.
  writeFileSync(join(sandbox, ".gitconfig"), `[url "${source.env.GIT_CONFIG_KEY_0.slice("url.".length, -".insteadOf".length)}"]\n\tinsteadOf = ${source.env.GIT_CONFIG_VALUE_0}\n`);
  try {
    // Claude Code has its own command file: a line that runs our script, whose answer it puts in the
    // text, and then the text itself.
    const [folder, end] = harness === "claude" ? [["commands", "summon.md"], "SKILL_HEAVEN_ARGS_EOF`"] : [["skills", "summon", "SKILL.md"], ""];
    const file = skillBody(readFileSync(join(REPO, "plugins", "skill-heaven", ...folder), "utf8"));
    const body = file.slice(end ? file.indexOf(end) + end.length : 0).trim();
    for (const cut of [undefined, "all"]) {
      /** @type {string[]} */
      const read = [];
      model.next();
      model.use((request) => {
        // The skill's file is there only while the session runs.
        for (const folder of toolResults(request).flatMap(summonedFolders)) {
          const path = join(folder, "SKILL.md");
          if (existsSync(path)) read.push(readFileSync(path, "utf8"));
        }
        return nextSummonCall(harness, request, { query: QUERY, surface: "any" });
      });
      const line = typedLine(harness, "summon", QUERY);
      const stop = spec.profile && addToSession(temp, launcher, spec.profile(model.url));
      const r = await run(process.execPath, [join(REPO, "packages", launcher, "bin", `${launcher}.mjs`), "--", ...spec.args(line, model.url)], {
        env: { ...env, SKILL_SOURCE: source.env.SKILL_SOURCE_SETTING, ...(cut ? { SKILL_HEAVEN_ZERO_CUTS: cut } : {}) },
        cwd,
        timeout: 180_000,
      });
      stop?.();
      const rendered = harness !== "claude" ? "" : cut ? `is cut by the configured zero_cuts = ${cut}` : "manual discovery request";
      const typed = model.requests.map((request) => missing(harness, "summon", QUERY, body, userText(request)) || (userText(request).includes(rendered) ? "" : "the command's own script did not answer"));
      const results = model.requests.flatMap(toolResults);
      const refused = results.some((text) => text.includes(REFUSED));
      const summoned = read.some((text) => text.includes("name: review"));
      const answer = `the server answered: ${(results.at(-1) ?? "nothing").replace(/\s+/g, " ").slice(0, 300)}; exit ${r.status}; ${lastLine(r)}`;
      const name = `real ${harness} through ${launcher}, stand-in model${cut ? `, SKILL_HEAVEN_ZERO_CUTS = ${cut}` : ""}`;
      report(`${name}: typed ${line} sends the skill's text`, typed.includes("") ? "" : (typed.at(-1) ?? `no model request; ${lastLine(r)}`));
      if (cut) report(`${name}: the server refuses the summon`, refused && !summoned ? "" : answer);
      else report(`${name}: the summoned skill can be read in the session`, summoned && !refused ? "" : answer);
      const left = readdirSync(temp).filter((entry) => entry.startsWith(`${launcher}-`));
      report(`${name}: exits 0 and leaves no session dir`, r.status === 0 && !left.length ? "" : `exit ${r.status}; left ${left.join(", ") || "nothing"}; ${lastLine(r)}`);
    }
  } finally {
    source.close();
    model.close();
    try {
      rmSync(sandbox, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch (error) {
      console.warn(`WARN could not remove the sandbox (${/** @type {NodeJS.ErrnoException} */ (error).code}). Verdict unaffected.`);
    }
  }
}

const wanted = process.argv.slice(2);
if (wanted.some((name) => !LAUNCHERS[name])) {
  console.error("usage: compat-launchers.mjs [claude] [codex] [grok]");
  process.exit(2);
}
for (const harness of wanted.length ? wanted : Object.keys(LAUNCHERS)) {
  const started = Date.now();
  await check(harness);
  console.log(`${harness}: ${Math.round((Date.now() - started) / 1000)} s`);
}
process.exit(failed ? 1 : 0);
