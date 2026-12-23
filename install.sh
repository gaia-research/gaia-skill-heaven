#!/bin/sh
# Skill Heaven installer for the Skill Zero launcher doors.
# POSIX sh; tested on macOS. Installs source-built doors under one user-owned
# directory, then registers the Claude plugin (which bundles its own summon
# engine) when Claude Code is already available. It never installs a harness.

set -eu

PROGRAM=gaia-skill-heaven-install
DEFAULT_HOME=${XDG_DATA_HOME:-"$HOME/.local/share"}/gaia-skill-heaven
INSTALL_HOME=${SKILL_HEAVEN_HOME:-$DEFAULT_HOME}
BIN_DIR=$INSTALL_HOME/bin
USER_BIN=${XDG_BIN_HOME:-"$HOME/.local/bin"}
USER_BIN_LINKS=$INSTALL_HOME/.user-bin-links
SOURCE_REF=${SKILL_HEAVEN_REF:-main}
SOURCE_ARCHIVE=${SKILL_HEAVEN_ARCHIVE_URL:-"https://codeload.github.com/gaia-research/gaia-skill-heaven/tar.gz/$SOURCE_REF"}
PLUGIN_ID=skill-heaven@gaia-skill-heaven
MARKETPLACE=gaia-skill-heaven
PLUGIN_MANAGED=$INSTALL_HOME/.claude-plugin-managed
MARKETPLACE_MANAGED=$INSTALL_HOME/.claude-marketplace-managed

say() {
  printf '%s\n' "$*"
}

fail() {
  printf '%s: %s\n' "$PROGRAM" "$*" >&2
  exit 1
}

usage() {
  cat <<EOF
Usage: curl -fsSL https://gaia-research.github.io/gaia-skill-heaven/install.sh | sh
       $0 --uninstall
       $0 --onboarding            print the first-run guide only (no install)
       $0 --non-interactive       force the no-TTY wording (also: SKILL_HEAVEN_NONINTERACTIVE=1, CI)

Installs the five Skill Zero launcher doors (claude-zero is the verified door; the others are launcher prototypes) and the Claude
plugin (/summon, /skill-zero, /skill-heaven, /skill-hell, /skill-ultra) when the
user's own claude binary is on PATH. The plugin bundles its own summon engine —
no external package is installed. No harness is installed. Set SKILL_HEAVEN_HOME
to override:
  $INSTALL_HOME
EOF
}

claude_is_working() {
  command -v claude >/dev/null 2>&1 && claude --version >/dev/null 2>&1
}

plugin_is_installed() {
  claude_is_working || return 1
  plugin_json=$INSTALL_HOME/.plugin-list.$$
  if ! claude plugin list --json >"$plugin_json" 2>/dev/null; then
    rm -f "$plugin_json"
    return 1
  fi
  if node -e '
    const fs = require("node:fs");
    const plugins = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    process.exit(plugins.some((plugin) => plugin.id === "skill-heaven@gaia-skill-heaven") ? 0 : 1);
  ' "$plugin_json"; then
    rm -f "$plugin_json"
    return 0
  fi
  rm -f "$plugin_json"
  return 1
}

marketplace_is_configured() {
  claude_is_working || return 1
  claude plugin marketplace list 2>/dev/null | grep -q "$MARKETPLACE"
}

uninstall_all() {
  if [ ! -d "$INSTALL_HOME" ]; then
    say "Skill Heaven is not installed at $INSTALL_HOME"
    exit 0
  fi

  say "Skill Heaven — uninstalling everything from $INSTALL_HOME"

  if [ -f "$USER_BIN_LINKS" ]; then
    while IFS= read -r link_path || [ -n "$link_path" ]; do
      [ -n "$link_path" ] || continue
      if [ -L "$link_path" ]; then
        rm -f "$link_path"
      fi
    done < "$USER_BIN_LINKS"
  fi

  if [ -f "$PLUGIN_MANAGED" ]; then
    if claude_is_working; then
      say "Removing Claude plugin $PLUGIN_ID ..."
      claude plugin uninstall "$PLUGIN_ID" || true
    elif command -v claude >/dev/null 2>&1; then
      say "Claude Code binary is present but execution failed (--version error)."
      say "Skipping automated plugin uninstall. Remove it manually once Claude is fixed:"
      say "  claude plugin uninstall \"$PLUGIN_ID\""
    else
      say "Claude Code is not on PATH; remove the installer-managed plugin later with:"
      say "  claude plugin uninstall \"$PLUGIN_ID\""
    fi
  fi

  if [ -f "$MARKETPLACE_MANAGED" ]; then
    if claude_is_working; then
      say "Removing Claude marketplace $MARKETPLACE ..."
      claude plugin marketplace remove "$MARKETPLACE" || true
    elif command -v claude >/dev/null 2>&1; then
      say "Claude Code binary is present but execution failed (--version error)."
      say "Skipping automated marketplace removal. Remove it manually once Claude is fixed:"
      say "  claude plugin marketplace remove \"$MARKETPLACE\""
    else
      say "Claude Code is not on PATH; remove the installer-managed marketplace later with:"
      say "  claude plugin marketplace remove \"$MARKETPLACE\""
    fi
  fi

  rm -rf "$INSTALL_HOME"
  say "Removed the five doors and installer-managed Claude plugin state."
}

# Onboarding mode (#147). The installer never prompts, so it is always safe
# under `curl | sh`, CI and a closed stdin. Interactive vs non-interactive only
# changes the closing "try it" lines: non-interactive when --non-interactive is
# given, SKILL_HEAVEN_NONINTERACTIVE is set, CI is set, or stdout is not a TTY.
# --interactive forces the interactive wording (used by tests).
ONBOARD_MODE=auto
ONBOARD_ONLY=
UNINSTALL=
while [ $# -gt 0 ]; do
  case $1 in
    --help|-h)
      usage
      exit 0
      ;;
    --uninstall)
      UNINSTALL=1
      ;;
    --onboarding)
      ONBOARD_ONLY=1
      ;;
    --non-interactive|--yes|-y)
      ONBOARD_MODE=non-interactive
      ;;
    --interactive)
      ONBOARD_MODE=interactive
      ;;
    *)
      usage >&2
      fail "unknown argument: $1"
      ;;
  esac
  shift
done

is_interactive() {
  case $ONBOARD_MODE in
    interactive) return 0 ;;
    non-interactive) return 1 ;;
  esac
  [ -z "${SKILL_HEAVEN_NONINTERACTIVE:-}" ] && [ -z "${CI:-}" ] && [ -t 1 ]
}

print_onboarding() {
  say ""
  say "== Skill Heaven: first run =="
  say "Installed:"
  say "  claude-zero (the Claude Code door) and its sibling doors, as launchers under $INSTALL_HOME,"
  say "  linked into $USER_BIN; the bundled summon engine; $INSTALL_HOME/uninstall.sh."
  say "  The Claude plugin (/summon, /skill-zero, /skill-heaven, /skill-hell, /skill-ultra) is"
  say "  registered only when a working claude is on PATH (see the plugin line above)."
  say "Not installed:"
  say "  Claude Code or any other harness; no edits to ~/.claude, your settings or your skills;"
  say "  no daemons, no shell rc changes. Every launch composes flags in a throwaway session dir."
  say "Default: the zero rung (Skill Zero: zero skills, zero skill entropy, /summon available)."
  say "  Ladder, one line: zero . low . med . high . xhigh . max . ultra"
  say "  zero = Skill Zero; low|med = /skill-heaven (converge); high|xhigh|max = /skill-hell (explore);"
  say "  ultra = /skill-ultra. A session sits at exactly one rung. Nothing refuses."
  say "First command:"
  say "  claude-zero                   # launch Claude Code at the zero rung"
  say "  claude-zero --print           # dry run: the exact claude command, flags and manifest; no model call"
  say "Reduced tools (optional, this session only, nothing saved):"
  say "  claude-zero --tools minimal --print   # preview: built-in tools cut to Read,Grep,Glob,Skill"
  say "  claude-zero --tools minimal           # launch that way; MCP tools (the summon tool) are unchanged"
  say "  claude-zero --remove-tools Bash,WebFetch      # drop named built-in tools"
  say "  claude-zero --remove-tools mcp__skill-summon__summon   # drops summon: /summon stops working, with a warning"
  say "  Built-in tools and MCP tools are separate surfaces: --tools only reduces built-ins."
  say "Change or reverse it: launch again without --tools/--remove-tools. The choice is never stored."
  say "Uninstall:"
  say "  $INSTALL_HOME/uninstall.sh"
  if is_interactive; then
    say "Try it now: run  claude-zero --print  first, then  claude-zero"
  else
    say "Non-interactive install: no prompts were used. Copy the commands above as needed."
  fi
}

if [ -n "$ONBOARD_ONLY" ]; then
  print_onboarding
  exit 0
fi

if [ -n "$UNINSTALL" ]; then
  uninstall_all
  exit 0
fi

say "SKILL HEAVEN — LIVE. claude-zero is the verified door; the other launchers are prototypes."
say "Installing all five Skill Zero doors and the Claude plugin under the Skill Heaven umbrella; the plugin bundles its own summon engine."
say "Harnesses are never installed; every door uses the user's own harness binary."

say "[1/5] Checking prerequisites..."
missing=
for tool in node npm curl tar mktemp; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    missing="$missing $tool"
  fi
done
if [ -n "$missing" ]; then
  fail "missing prerequisite(s):$missing. Install them with your OS package manager; Node must be 22+ (https://nodejs.org/), then run this command again. Nothing was installed."
fi

NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || printf '0')
case $NODE_MAJOR in
  *[!0-9]*|"") NODE_MAJOR=0 ;;
esac
if [ "$NODE_MAJOR" -lt 22 ]; then
  fail "Node 22+ is required; found $(node --version 2>/dev/null || printf 'an unreadable Node install'). Install Node 22+ from https://nodejs.org/ and run this command again. Nothing was installed."
fi

INSTALL_PARENT=$(dirname "$INSTALL_HOME")
mkdir -p "$INSTALL_PARENT"
STAGE=$(mktemp -d "$INSTALL_PARENT/.gaia-skill-heaven-install.XXXXXX")
OLD=$INSTALL_PARENT/.gaia-skill-heaven-old.$$
cleanup() {
  if [ -n "${STAGE:-}" ] && [ -d "$STAGE" ]; then
    rm -rf "$STAGE"
  fi
  if [ -n "${OLD:-}" ] && [ -d "$OLD" ]; then
    rm -rf "$OLD"
  fi
}

on_interrupt() {
  trap - EXIT HUP INT TERM
  say ""
  say "Installation cancelled by user. Cleaned up temporary files."
  cleanup
  exit 130
}
trap on_interrupt INT TERM HUP
trap cleanup EXIT

mkdir -p "$STAGE/source" "$STAGE/bin"
ARCHIVE=$STAGE/source.tar.gz
say "[2/5] Fetching Skill Heaven source ($SOURCE_REF) ..."
curl -fsSL "$SOURCE_ARCHIVE" -o "$ARCHIVE" || fail "could not download $SOURCE_ARCHIVE. Check the URL/network; nothing was installed."
say "[3/5] Extracting source archive..."
tar -xzf "$ARCHIVE" -C "$STAGE/source" --strip-components=1 || fail "downloaded source could not be extracted; nothing was installed."
rm -f "$ARCHIVE"

for door in claude pi codex hermes grok agy; do
  [ -f "$STAGE/source/packages/$door-zero/bin/$door-zero.mjs" ] || fail "source archive is missing $door-zero; nothing was installed."
done

say "[4/5] Installing launcher runtime dependencies ..."
(
  cd "$STAGE/source"
  npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
    --workspace=skill-zero \
    --workspace=claude-zero \
    --workspace=pi-zero \
    --workspace=codex-zero \
    --workspace=hermes-zero \
    --workspace=grok-zero \
    --workspace=agy-zero \
    --include-workspace-root
) || fail "launcher dependency installation failed; nothing was installed."

say "[5/5] Configuring Skill Zero doors and harness plugins..."
for door in claude pi codex hermes grok agy; do
  ln -s "../source/packages/$door-zero/bin/$door-zero.mjs" "$STAGE/bin/$door-zero"
done
cat >"$STAGE/uninstall.sh" <<'EOF'
#!/bin/sh
set -eu
ROOT=$(CDPATH= cd -P "$(dirname "$0")" && pwd)
PLUGIN_ID=skill-heaven@gaia-skill-heaven
MARKETPLACE=gaia-skill-heaven

claude_is_working() {
  command -v claude >/dev/null 2>&1 && claude --version >/dev/null 2>&1
}

printf '%s\n' "Skill Heaven — uninstalling everything from $ROOT"
if [ -f "$ROOT/.user-bin-links" ]; then
  while IFS= read -r link_path || [ -n "$link_path" ]; do
    [ -n "$link_path" ] || continue
    if [ -L "$link_path" ]; then
      rm -f "$link_path"
    fi
  done < "$ROOT/.user-bin-links"
fi
if [ -f "$ROOT/.claude-plugin-managed" ]; then
  if claude_is_working; then
    printf '%s\n' "Removing Claude plugin $PLUGIN_ID ..."
    claude plugin uninstall "$PLUGIN_ID" || true
  elif command -v claude >/dev/null 2>&1; then
    printf '%s\n' "Claude Code binary is present but execution failed (--version error)." >&2
    printf '%s\n' "Skipping automated plugin uninstall. Remove it manually when Claude is fixed:" >&2
    printf '%s\n' "  claude plugin uninstall \"$PLUGIN_ID\"" >&2
  else
    printf '%s\n' "Claude Code is not on PATH; run this later before uninstalling:" >&2
    printf '%s\n' "  claude plugin uninstall \"$PLUGIN_ID\"" >&2
  fi
fi
if [ -f "$ROOT/.claude-marketplace-managed" ]; then
  if claude_is_working; then
    printf '%s\n' "Removing Claude marketplace $MARKETPLACE ..."
    claude plugin marketplace remove "$MARKETPLACE" || true
  elif command -v claude >/dev/null 2>&1; then
    printf '%s\n' "Claude Code binary is present but execution failed (--version error)." >&2
    printf '%s\n' "Skipping automated marketplace removal. Remove it manually when Claude is fixed:" >&2
    printf '%s\n' "  claude plugin marketplace remove \"$MARKETPLACE\"" >&2
  else
    printf '%s\n' "Claude Code is not on PATH; run this later before uninstalling:" >&2
    printf '%s\n' "  claude plugin marketplace remove \"$MARKETPLACE\"" >&2
  fi
fi
rm -rf "$ROOT"
printf '%s\n' "Removed the doors and installer-managed Claude plugin state."
EOF
chmod +x "$STAGE/uninstall.sh"

# Preserve ownership records across an idempotent update. These markers ensure
# uninstall never removes Claude state that predated this installer.
[ -f "$PLUGIN_MANAGED" ] && touch "$STAGE/.claude-plugin-managed"
[ -f "$MARKETPLACE_MANAGED" ] && touch "$STAGE/.claude-marketplace-managed"

if [ -d "$INSTALL_HOME" ]; then
  mv "$INSTALL_HOME" "$OLD"
fi
mv "$STAGE" "$INSTALL_HOME"
STAGE=""
rm -rf "$OLD"
OLD=""

USER_BIN_LINKS_FILE="$INSTALL_HOME/.user-bin-links"
: > "$USER_BIN_LINKS_FILE"
if mkdir -p "$USER_BIN" 2>/dev/null; then
  for door in claude pi codex hermes grok agy; do
    target="$USER_BIN/$door-zero"
    ln -sf "$BIN_DIR/$door-zero" "$target"
    printf '%s\n' "$target" >> "$USER_BIN_LINKS_FILE"
  done
  say "Linked door launchers to $USER_BIN"
fi

if claude_is_working; then
  say "Claude Code detected and functional; installing its /summon, /skill-zero, /skill-heaven, /skill-hell, and /skill-ultra plugin ..."
  # A failed step must not end in "plugin ready": the copy Claude already has
  # stays in place, stale. Ownership markers are written only on success.
  plugin_failed=
  if marketplace_is_configured; then
    claude plugin marketplace update "$MARKETPLACE" || plugin_failed=1
  elif claude plugin marketplace add https://github.com/gaia-research/gaia-skill-heaven.git; then
    touch "$MARKETPLACE_MANAGED"
  else
    plugin_failed=1
  fi

  if plugin_is_installed; then
    claude plugin update "$PLUGIN_ID" || plugin_failed=1
  elif claude plugin install --scope user "$PLUGIN_ID"; then
    touch "$PLUGIN_MANAGED"
  else
    plugin_failed=1
  fi

  if [ -z "$plugin_failed" ]; then
    say "Claude plugin ready: type /skill-heaven:summon <what you need> (also /skill-heaven:skill-zero, :skill-heaven, :skill-hell, :skill-ultra)."
  else
    say "WARNING: the Claude plugin was NOT installed or updated; a claude plugin command failed above."
    say "The Skill Zero doors were installed. Claude Code keeps whatever plugin copy it already had."
    say "Re-run this installer, or run these yourself:"
    say "  claude plugin marketplace add https://github.com/gaia-research/gaia-skill-heaven.git"
    say "  claude plugin marketplace update $MARKETPLACE"
    say "  claude plugin install --scope user $PLUGIN_ID"
    say "  claude plugin update $PLUGIN_ID"
  fi
elif command -v claude >/dev/null 2>&1; then
  say "Claude Code binary detected at $(command -v claude), but 'claude --version' failed."
  say "This typically indicates missing platform-native binaries (e.g. on Android/Termux or unsupported Linux architectures)."
  say "Skipping Claude plugin auto-registration. The Skill Zero doors were installed successfully."
  say "Once Claude Code is functional on this platform, register the plugin manually with:"
  say "  claude plugin marketplace add https://github.com/gaia-research/gaia-skill-heaven.git"
  say "  claude plugin install --scope user $PLUGIN_ID"
else
  say "Claude Code was not detected, so no harness was installed and plugin registration is deferred."
  say "After installing Claude Code yourself, register the already-delivered plugin with:"
  say "  claude plugin marketplace add https://github.com/gaia-research/gaia-skill-heaven.git"
  say "  claude plugin install --scope user $PLUGIN_ID"
fi

say "Installed Skill Zero doors:"
for door in claude pi codex hermes grok agy; do
  say "  $door-zero"
done

say "Harnesses detected (not installed by this script):"
for harness in claude pi codex hermes grok agy; do
  if command -v "$harness" >/dev/null 2>&1; then
    if "$harness" --version >/dev/null 2>&1; then
      say "  $harness: yes (functional)"
    else
      say "  $harness: binary present, but failed execution (--version failed)"
    fi
  else
    say "  $harness: no"
  fi
done

case :$PATH: in
  *:"$USER_BIN":*)
    say "PATH already includes $USER_BIN; door launchers are immediately callable."
    ;;
  *:"$BIN_DIR":*)
    say "PATH already includes $BIN_DIR; door launchers are immediately callable."
    ;;
  *)
    say "Add $USER_BIN to PATH (this installer does not edit shell rc files):"
    say "  export PATH=\"$USER_BIN:\$PATH\""
    ;;
esac
say "Uninstall everything this command added with:"
say "  $INSTALL_HOME/uninstall.sh"
print_onboarding
say "Install complete. Re-run the same one-liner to update idempotently."
