// The stub harness on Windows, where a sh script cannot run: the same behaviour, step for
// step, as the sh stub in door-contract.sandbox.ts. It is installed the way npm installs a
// CLI, as a `.cmd` file that starts this with node.
//   node door-contract.stub.mjs <harness> <records dir> <manifest env or -> <argv...>
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const [harness, records, manifestEnv, ...argv] = process.argv.slice(2);
const env = /** @type {Record<string, string>} */ (process.env);
const record = (/** @type {string} */ name, /** @type {string} */ text) => writeFileSync(join(records, `${harness}.${name}`), text);
const list = (/** @type {string} */ dir) => readdirSync(dir).map((name) => `${name}\n`).join("");
const pause = () => new Promise((done) => setTimeout(done, 50));

appendFileSync(join(records, `${harness}.invocations`), `${argv[0] ?? "-"}\n`);
// Door-internal discovery probes answer with an empty skill list and are not the launch.
if ((harness === "codex" && argv[0] === "app-server") || (harness === "grok" && argv[0] === "inspect")) {
  if (env.STUB_PROBE_FAIL) {
    process.stderr.write("stub discovery failure\n");
    process.exit(3);
  }
  if (harness === "codex") for await (const _ of process.stdin); // until the door closes it
  process.stdout.write(harness === "codex" ? '{"id":2,"result":{"data":[{"skills":[]}]}}\n' : '{"skills":[]}\n');
} else {
  record("args", `${argv.join(" ")}\n`);
  record("env", Object.entries(env).map(([key, value]) => `${key}=${value}\n`).sort().join(""));
  record("tmplist", list(env.TEMP));
  const manifest = env[manifestEnv];
  // Not copyFileSync: two sessions at once write this file, and Windows lets only one copy to it.
  if (manifest && existsSync(manifest)) record("manifest", readFileSync(manifest, "utf8"));
  if (env.STUB_STATUSLINE) record("statusline", statusline());
  if (env.STUB_HOLD) await hold(env.STUB_HOLD);
  // Windows has no signals: this is TerminateProcess, and the parent sees exit code 1.
  if (env.STUB_KILL_SELF) process.kill(process.pid, "SIGKILL");
  process.exitCode = Number(env.STUB_EXIT ?? 0);
}

/** Stay alive inside the session dir until released, leaving a sentinel. @param {string} id */
async function hold(id) {
  const target = env[env.STUB_SESSION_ENV];
  const home = statSync(target).isFile() ? dirname(target) : target;
  writeFileSync(join(home, `sentinel-${id}`), "");
  record(`${id}.home`, home);
  record(`${id}.ready`, "");
  for (let n = 0; n < 1200 && !existsSync(join(records, `${harness}.release`)); n++) await pause();
  record(`${id}.peek`, list(home));
}

/**
 * Runs the status line as the session settings declare it. Like Grok, it fills in `$NAME` in the
 * config's command, and starts a command that is only the path of a batch file itself. Any other
 * command goes to each shell a Windows host may use, and all must print the same text.
 */
function statusline() {
  const at = argv.indexOf("--settings");
  const block = /^\[ui\.status_line\][^[]*?^command = '(.*)'$/ms;
  /** @type {string} */
  const command =
    at >= 0
      ? JSON.parse(readFileSync(argv[at + 1], "utf8")).statusLine.command
      : (block.exec(readFileSync(join(env.GROK_HOME, "config.toml"), "utf8"))?.[1] ?? "").replace(/\$(\w+)/g, (_, name) => env[name] ?? "");
  const cmd = (/** @type {string} */ line) => ["/d", "/s", "/c", `"${line}"`];
  if (existsSync(command)) return run("the batch file", env.ComSpec, cmd(`"${command}"`));
  const PowerShell =["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command];
  /** @type {[string, string, string[]][]} */
  const shells = [
    ["Git Bash", env.STUB_BASH, ["-c", command]],
    ["PowerShell 7", "pwsh.exe", PowerShell],
    ["Windows PowerShell", "powershell.exe", PowerShell],
    ["cmd.exe", env.ComSpec, cmd(command)],
  ];
  const lines = shells.map(([name, file, args]) => run(name, file, args));
  // Git Bash sets TERM, so there may be more colours in it: compare the text and every other escape.
  // eslint-disable-next-line no-control-regex
  const text = (/** @type {string} */ line) => line.replace(/\u001b\[[0-9;]*m/g, "");
  for (const [i, line] of lines.entries()) {
    if (text(line) !== text(lines[0])) throw new Error(`${shells[i][0]} printed ${JSON.stringify(line)}, ${shells[0][0]} ${JSON.stringify(lines[0])}`);
  }
  return lines[0];
}

/** @param {string} name @param {string} file @param {string[]} args */
function run(name, file, args) {
  const r = spawnSync(file, args, { input: env.STUB_STATUSLINE, encoding: "utf8", windowsVerbatimArguments: file === env.ComSpec });
  if (r.error || r.status !== 0) throw new Error(`${name}: ${r.error ?? r.stderr}`);
  return r.stdout.replace(/\r?\n$/, ""); // PowerShell ends its output with a line break
}
