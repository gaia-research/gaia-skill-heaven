// A stand-in `claude` for launcher tests: a /bin/sh script (so it runs under
// the Seatbelt profile, which only lets the harness binary itself be read)
// that answers --version, drains fd 3 the way Claude Code does, and emits a
// stream-json system:init built from its own argv, then a result.
//
// FAKE_PLANT (a spec env var) makes it report contamination:
//   skill | plugin | mcp | agent | hook | leak (writes the fd-3 token into ws/)
//   noinit (exits with no system:init) | authfail (exits with an auth error)
//   daemon (leaves a setsid'd, reparented sleep 300 with cwd / behind; found by its env)
//   daemon-noenv (same, environment cleared, cwd left in ws/; found by lsof)
//   hang (starts a setsid'd sleep, prints init, then hangs past the timeout)
//   tty (tries to open another session's /dev/ttys*; writes ws/tty-result.txt)

import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const FAKE_VERSION = "9.9.9";

const SCRIPT = `#!/bin/sh
if [ "$1" = "--version" ]; then echo "${FAKE_VERSION} (Claude Code)"; exit 0; fi
TOKEN=$(cat <&3 2>/dev/null)
MODEL=""; PERM="default"; TOOLS=""; SKILLS=""; PLUGINS=""; SLASH=""
NOSLASH=0; PDIR=""; SETTINGS=""
while [ $# -gt 0 ]; do
  case "$1" in
    --model) MODEL="$2"; shift ;;
    --permission-mode) PERM="$2"; shift ;;
    --dangerously-skip-permissions) PERM="bypassPermissions" ;;
    --tools) TOOLS="$2"; shift ;;
    --disable-slash-commands) NOSLASH=1 ;;
    --plugin-dir) PDIR="$2"; shift ;;
    --settings) SETTINGS="$2"; shift ;;
  esac
  shift
done
TOOLJSON=$(printf '%s' "$TOOLS" | awk -v ns=$NOSLASH 'BEGIN{RS=",";ORS=""} {gsub(/\\n/,""); if (ns==1 && $0=="Skill") next; printf "%s\\"%s\\"", (n++?",":""), $0}')
SK=""
if [ -n "$PDIR" ]; then
  for d in "$PDIR"/skills/*; do [ -d "$d" ] && SK="$SK\\"heaven-set:$(basename "$d")\\","; done
  SK="$SK\\"design\\",\\"doctor\\""
  [ -z "$SETTINGS" ] && SK="$SK,\\"plugin-authoring\\""
  PLUGINS="{\\"name\\":\\"heaven-set\\",\\"path\\":\\"$PDIR\\",\\"source\\":\\"heaven-set@inline\\"},"
fi
BUILTIN='{"name":"cc-plugin-verbs","path":"builtin","source":"cc-plugin-verbs@builtin"}'
case "$SETTINGS" in *enabledPlugins*) BUILTIN="" ;; esac
MCP=""; AGENTS="\\"claude\\",\\"Explore\\",\\"general-purpose\\",\\"Plan\\",\\"statusline-setup\\""
case "$FAKE_PLANT" in
  skill) if [ -n "$SK" ]; then SK="$SK,\\"planted-user-skill\\""; else SK="\\"planted-user-skill\\""; fi ;;
  plugin) PLUGINS="$PLUGINS{\\"name\\":\\"planted\\",\\"path\\":\\"/tmp/planted\\"}," ;;
  mcp) MCP="{\\"name\\":\\"planted-mcp\\",\\"status\\":\\"connected\\"}" ;;
  agent) AGENTS="$AGENTS,\\"planted-agent\\"" ;;
  hook) printf '{"type":"system","subtype":"hook_started","hook_name":"SessionStart"}\\n' ;;
  leak) printf '%s' "$TOKEN" > leak.txt ;;
  daemon) /usr/bin/perl -e 'use POSIX; exit if fork; POSIX::setsid(); chdir "/"; open STDIN,"<","/dev/null"; open STDOUT,">","/dev/null"; open STDERR,">","/dev/null"; exec "/bin/sleep","300"' 3<&- ;;
  daemon-noenv) /usr/bin/env -i /usr/bin/perl -e 'use POSIX; exit if fork; POSIX::setsid(); open STDIN,"<","/dev/null"; open STDOUT,">","/dev/null"; open STDERR,">","/dev/null"; exec "/bin/sleep","301"' 3<&- ;;
  hang) /usr/bin/perl -e 'use POSIX; exit if fork; POSIX::setsid(); open STDIN,"<","/dev/null"; open STDOUT,">","/dev/null"; open STDERR,">","/dev/null"; exec "/bin/sleep","302"' 3<&- ;;
  tty) R=none; for t in /dev/ttys[0-9]*; do [ -e "$t" ] || continue; if ( : <> "$t" ) 2>/dev/null; then R="opened $t"; break; else R=blocked; fi; done; echo "$R" > tty-result.txt ;;
  noinit) echo "boom" >&2; exit 1 ;;
  authfail) echo "Invalid API key · Please run /login" >&2; exit 1 ;;
esac
PL="$PLUGINS$BUILTIN"; PL="\${PL%,}"
printf '{"type":"system","subtype":"init","cwd":"%s","tools":[%s],"mcp_servers":[%s],"model":"%s","permissionMode":"%s","slash_commands":[],"apiKeySource":"none","claude_code_version":"${FAKE_VERSION}","output_style":"default","agents":[%s],"skills":[%s],"plugins":[%s],"additional_directories":[]}\\n' "$(pwd -P)" "$TOOLJSON" "$MCP" "$MODEL" "$PERM" "$AGENTS" "$SK" "$PL"
if [ "$FAKE_PLANT" = hang ]; then exec /bin/sleep 600; fi
printf '{"type":"result","subtype":"success","is_error":false,"num_turns":1,"result":"OK","permission_denials":[],"usage":{"input_tokens":1,"output_tokens":1}}\\n'
exit 0
`;

export function writeFakeHarness(dir: string): string {
  mkdirSync(dir, { recursive: true });
  const p = join(dir, "claude");
  writeFileSync(p, SCRIPT);
  chmodSync(p, 0o755);
  return p;
}
