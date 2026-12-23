#!/usr/bin/env node
// Credential-free harness compatibility checks (#35).
//
//   node scripts/compat-check.mjs <pi|codex|grok|agy|hermes> [--pin <version>]
//
// Runs against whatever `pi` / `codex` / `grok` / `agy` / `hermes` is on PATH. Every line it prints is tagged with
// the evidence level it actually reaches:
//
//   [structural] reads the installed harness binary (version / --help / a local
//                protocol call) and compares it with what the door composes.
//                No model call, no credentials. Where a harness must send a prompt, it
//                talks to a stand-in server in this process that always answers "OK".
//   [dry-run]    runs the door's `--print` (composes a plan; never execs the harness,
//                so it does NOT vary with the installed harness version).
//
// There is deliberately no [session] level here: CI has no harness credentials, and a
// session cell must never be faked. See docs/COMPAT-MATRIX.md.
//
// Harness invocations use a throwaway HOME / config dir; nothing of the caller's is read.

import { execFile, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [, , harness, ...rest] = process.argv;
const pinAt = rest.indexOf("--pin");
const pin = pinAt >= 0 ? rest[pinAt + 1] : undefined;

if (!["pi", "codex", "grok", "agy", "hermes"].includes(harness ?? "")) {
  console.error("usage: compat-check.mjs <pi|codex|grok|agy|hermes> [--pin <version>]");
  process.exit(2);
}

const sandbox = mkdtempSync(join(tmpdir(), "compat-check-"));
const env = { ...process.env, HOME: sandbox, USERPROFILE: sandbox, CODEX_HOME: join(sandbox, "codex"), PI_CODING_AGENT_DIR: join(sandbox, "pi"), GROK_HOME: join(sandbox, "grok"), HERMES_HOME: join(sandbox, "hermes"), XDG_CONFIG_HOME: join(sandbox, "xdg") };
mkdirSync(env.CODEX_HOME, { recursive: true });
mkdirSync(env.PI_CODING_AGENT_DIR, { recursive: true });
let failed = 0;
/** @param {string} level @param {string} name @param {boolean} ok @param {string} [detail] */
const report = (level, name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} [${level}] ${name}${detail ? ` -- ${detail}` : ""}`);
};

// 1. installed version (and equality with the pin, when pinned)
const ver = spawnSync(harness, ["--version"], { env, encoding: "utf8" });
// hermes prints other numbers too (release date, update notices): anchor on its own banner.
const installed = (harness === "hermes" ? /Hermes Agent v(\d+\.\d+\.\d+(?:[-.\w]*)?)/ : /(\d+\.\d+\.\d+(?:[-.\w]*)?)/).exec(`${ver.stdout}${ver.stderr}`)?.[1];
report("structural", `${harness} --version`, ver.status === 0 && !!installed, (ver.stdout || ver.stderr).trim());
if (pin) report("structural", `installed version equals pin ${pin}`, installed === pin, `installed ${installed}`);

// 2. the door composes (dry run; does not touch the harness)
const door = join(REPO, "packages", `${harness}-zero`, "bin", `${harness}-zero.mjs`);
const printed = spawnSync(process.execPath, [door, "--print"], { env, encoding: "utf8", cwd: REPO });
/** @type {any} */
let plan;
try {
  plan = JSON.parse(printed.stdout);
} catch {
  /* reported below */
}
report("dry-run", `${harness}-zero --print exits 0 and prints a plan`, printed.status === 0 && plan?.command === harness);

// 3. every long flag the door puts on the harness argv is known to that harness's --help
const flags = (plan?.argv ?? []).filter((/** @type {string} */ a) => /^--[a-z][\w-]*$/.test(a));
if (flags.length) {
  const help = spawnSync(harness, ["--help"], { env, encoding: "utf8" });
  const text = `${help.stdout}${help.stderr}`;
  let missing = flags.filter((/** @type {string} */ f) => !text.includes(f));
  // grok hides some accepted flags from `--help` (1.0.77: --no-memory is accepted but unlisted).
  // Its parser rejects unknown flags even alongside --version, so acceptance is checkable, with
  // a bogus-flag negative control so a parser that accepts everything cannot pass this.
  /** @type {string[]} */
  let viaParser = [];
  if (harness === "grok" && missing.length) {
    const accepts = (/** @type {string} */ f) => spawnSync(harness, [f, "--version"], { env, encoding: "utf8" }).status === 0;
    if (!accepts("--compat-check-bogus-flag")) {
      viaParser = missing.filter(accepts);
      missing = missing.filter((/** @type {string} */ f) => !viaParser.includes(f));
    }
  }
  report(
    "structural",
    `door argv flags are present in \`${harness} --help\``,
    help.status === 0 && missing.length === 0,
    `${flags.length} flag(s) checked${viaParser.length ? `; ${viaParser.join(", ")} unlisted in --help but accepted by the parser` : ""}${missing.length ? `; missing ${missing.join(", ")}` : ""}`,
  );
}

// 4. codex: the door's dynamic discovery speaks codex's app-server protocol (local stdio,
//    no model call, no auth). This is the one cell where a codex release can break the door.
if (harness === "codex") {
  const req = [
    { method: "initialize", id: 1, params: { clientInfo: { name: "codex-zero", version: "0.0.0" }, capabilities: { experimentalApi: true } } },
    { method: "initialized" },
    { method: "skills/list", id: 2, params: { cwds: [sandbox], forceReload: true } },
  ]
    .map((m) => JSON.stringify(m))
    .join("\n");
  const r = spawnSync("sh", ["-c", "{ cat; sleep 4; } | codex app-server --stdio"], { env, input: `${req}\n`, encoding: "utf8", timeout: 60_000 });
  const rows = String(r.stdout ?? "")
    .split("\n")
    .filter((l) => l.trim().startsWith("{"))
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return {};
      }
    });
  const skills = rows.find((x) => x.id === 2)?.result?.data?.flatMap((/** @type {any} */ e) => e.skills ?? []);
  report("structural", "codex app-server skills/list returns skill data (door discovery protocol)", Array.isArray(skills), Array.isArray(skills) ? `${skills.length} skill(s) in a fresh CODEX_HOME` : "no id:2 result");
}

// 5. grok: a typed Skill Heaven command reaches the model with the skill's text. Grok refuses a
//    command whose skill says `user-invocable: false` (#366), which no manifest check can see.
if (harness === "grok") {
  /** @type {string[]} */
  const bodies = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      bodies.push(body);
      res.writeHead(200, { "content-type": "text/event-stream" });
      const chunk = (/** @type {object} */ choice) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, ...choice }] })}\n\n`;
      res.end(`${chunk({ delta: { role: "assistant", content: "OK" } })}${chunk({ delta: {}, finish_reason: "stop" })}data: [DONE]\n\n`);
    });
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", () => done(undefined)));
  const { port } = /** @type {import("node:net").AddressInfo} */ (server.address());
  mkdirSync(env.GROK_HOME, { recursive: true });
  writeFileSync(join(env.GROK_HOME, "config.toml"), `[models]\ndefault = "standin"\n[model.standin]\nmodel = "standin"\nbase_url = "http://127.0.0.1:${port}/v1"\napi_key = "stand-in"\ncontext_window = 128000\n`);
  const grok = (/** @type {string[]} */ args) =>
    new Promise((/** @type {(result: { ok: boolean, last: string }) => void} */ done) => {
      const options = { env, cwd: sandbox, timeout: 60_000, killSignal: /** @type {const} */ ("SIGKILL") };
      execFile("grok", args, options, (error, stdout, stderr) => done({ ok: !error, last: (`${stdout}${stderr}`.trim().split("\n").at(-1) ?? "").slice(0, 200) })).stdin?.end();
    });
  const plugin = join(REPO, "plugins", "skill-heaven");
  const install = await grok(["plugin", "install", plugin, "--trust"]);
  report("structural", "grok plugin install accepts the plugin", install.ok, install.last);
  for (const name of ["summon", "skill-zero", "skill-heaven", "skill-hell", "skill-ultra"]) {
    bodies.length = 0;
    const { last } = await grok(["-p", `/${name}`, "-m", "standin"]);
    // Both the file's name and its last line: Grok wraps commands/<name>.md the same way.
    const ending = JSON.stringify(readFileSync(join(plugin, "skills", name, "SKILL.md"), "utf8").trim().split("\n").at(-1)).slice(1, -1);
    const sent = bodies.some((b) => b.includes(`/skills/${name}/SKILL.md`) && b.includes(ending));
    report("structural", `typed /${name} sends the skill's text (stand-in model)`, sent, sent ? "" : last);
  }
  server.closeAllConnections();
  server.close();
}

// Cleanup is not a check (#327): `codex app-server` can leave a background writer in
// $CODEX_HOME/.tmp after it exits. The retries absorb a short-lived writer; a removal
// that still fails only warns, so the exit code is always the checks' verdict.
try {
  rmSync(sandbox, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
} catch (error) {
  const code = /** @type {NodeJS.ErrnoException} */ (error).code ?? String(error);
  console.warn(`WARN could not remove ${sandbox} (${code}); a harness child may still be writing. Verdict unaffected.`);
}
process.exit(failed ? 1 : 0);
