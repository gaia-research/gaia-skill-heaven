#!/bin/sh
# Portable Agent Plugin profiles. This bootstrap downloads/extracts the source;
# one generated Node helper owns staging, registration and both OS lifecycles.
set -eu
PROGRAM=skill-heaven-agent-plugin-install
INSTALL_HOME=${SKILL_HEAVEN_PLUGIN_HOME:-${XDG_DATA_HOME:-"$HOME/.local/share"}/gaia-skill-heaven-agent-plugin}
SOURCE_REF=${SKILL_HEAVEN_REF:-main}
SOURCE_ARCHIVE=${SKILL_HEAVEN_ARCHIVE_URL:-"https://codeload.github.com/gaia-research/gaia-skill-heaven/tar.gz/$SOURCE_REF"}
QUIET=0
UNINSTALL=0
PRINT_PATH=0
EXPECT_VALUE=0
for arg in "$@"; do
  if [ "$EXPECT_VALUE" -eq 1 ]; then EXPECT_VALUE=0; continue; fi
  case "$arg" in
    --quiet|-q) QUIET=1 ;;
    --uninstall) UNINSTALL=1 ;;
    --print-path) PRINT_PATH=1 ;;
    --profile|--harness) EXPECT_VALUE=1 ;;
    --register) ;;
    --help|-h)
      printf '%s\n' 'Skill Heaven Agent Plugin — Core / Full' \
        'Usage: install-agent-plugin.sh [--profile core|full] [--harness claude|pi|codex|hermes|grok|agy] [--register]' \
        '       install-agent-plugin.sh --uninstall [--register]' \
        '       install-agent-plugin.sh --print-path' \
        'Core: summon + Zero/Heaven/Hell/Ultra surfaces, no console. Full: Core + native console.' \
        'Default: Core on a fresh install; repeat installs preserve the recorded profile.' \
        'Full requires an explicit harness. --register runs that host’s own registration commands.' \
        'Without --register only the artifact is staged and exact next commands are printed.' \
        'Registered Full → Core requires --register. It removes the console, except on Claude Code,' \
        'where it is turned off and stays installed so its saved options survive.' \
        'No harness binaries are installed. Launchers are a separate optional install.' \
        '--uninstall downloads a newer uninstaller when the installed one is older or an operation' \
        'is unfinished (needs curl and tar); otherwise, or if it cannot, it uses the installed one.' \
        'Environment: SKILL_HEAVEN_PLUGIN_HOME, SKILL_HEAVEN_PROFILE, SKILL_HEAVEN_HARNESS, SKILL_HEAVEN_REF.'
      exit 0 ;;
    *) printf '%s: unknown argument: %s\n' "$PROGRAM" "$arg" >&2; exit 1 ;;
  esac
done
[ "$EXPECT_VALUE" -eq 0 ] || { printf '%s: missing option value\n' "$PROGRAM" >&2; exit 1; }
if [ "$PRINT_PATH" -eq 1 ]; then printf '%s\n' "$INSTALL_HOME/marketplace/plugins/skill-heaven"; exit 0; fi
uninstaller_revision() { sed -n 's/.*skill-heaven-uninstaller\/\([0-9][0-9]*\).*/\1/p' "$1" | head -n 1; }
# $1 says why the newer uninstaller is not being used; the rest are this script's arguments.
use_installed() {
  printf '%s: %s; using the installed uninstaller.\n' "$PROGRAM" "$1" >&2
  shift
  if ! grep -q removeMarketplace "$INSTALL_HOME/install-profile.mjs"; then
    printf '%s\n' 'The older uninstaller may leave the gaia-skill-heaven marketplace entry behind. To remove it:' \
      '  claude plugin marketplace remove gaia-skill-heaven   (Claude Code)' \
      '  codex plugin marketplace remove gaia-skill-heaven    (Codex)' >&2
  fi
  node "$INSTALL_HOME/install-profile.mjs" --home "$INSTALL_HOME" "$@"
}
if [ "$UNINSTALL" -eq 1 ]; then
  if [ ! -e "$INSTALL_HOME" ]; then printf '%s\n' "Skill Heaven Agent Plugin is not installed at $INSTALL_HOME"; exit 0; fi
  [ ! -L "$INSTALL_HOME" ] && [ -f "$INSTALL_HOME/.skill-heaven-agent-plugin-install" ] && [ -f "$INSTALL_HOME/install-profile.mjs" ] || { printf '%s: refusing to remove unverified directory: %s\n' "$PROGRAM" "$INSTALL_HOME" >&2; exit 1; }
  # An older helper, or an unfinished operation it may refuse, needs the current one.
  if grep -q removeMarketplace "$INSTALL_HOME/install-profile.mjs" && ! grep -q '"transaction"' "$INSTALL_HOME/profile.json" 2>/dev/null; then
    exec node "$INSTALL_HOME/install-profile.mjs" --home "$INSTALL_HOME" "$@"
  fi
  command -v node >/dev/null 2>&1 || { printf '%s: missing prerequisite: node. Nothing was removed.\n' "$PROGRAM" >&2; exit 1; }
  for tool in curl tar mktemp; do
    command -v "$tool" >/dev/null 2>&1 || { use_installed "missing $tool, so no newer one can be fetched" "$@"; exit; }
  done
  [ "$(node -p 'Number(process.versions.node.split(".")[0]) >= 22')" = true ] || { use_installed 'Node is older than 22' "$@"; exit; }
fi
[ "$UNINSTALL" -eq 1 ] || for tool in node curl tar mktemp git; do
  command -v "$tool" >/dev/null 2>&1 || { printf '%s: missing prerequisite: %s. Nothing was installed.\n' "$PROGRAM" "$tool" >&2; exit 1; }
done
[ "$(node -p 'Number(process.versions.node.split(".")[0]) >= 22')" = true ] || { printf '%s: Node 22+ is required. Nothing was installed.\n' "$PROGRAM" >&2; exit 1; }
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
on_interrupt() {
  printf '%s\n' 'Installation cancelled by user' >&2
  exit 130
}
trap on_interrupt HUP INT TERM
if [ "$UNINSTALL" -eq 1 ]; then
  [ "$QUIET" -eq 1 ] || printf '%s\n' "Fetching a newer Skill Heaven uninstaller ($SOURCE_REF) ..."
  mkdir "$WORK/source"
  curl -fsSL "$SOURCE_ARCHIVE" -o "$WORK/source.tar.gz" &&
    tar -xzf "$WORK/source.tar.gz" -C "$WORK/source" --strip-components=1 &&
    [ -f "$WORK/source/scripts/install-profile.mjs" ] || { use_installed 'could not download a newer one' "$@"; exit; }
  NEW=$(uninstaller_revision "$WORK/source/scripts/install-profile.mjs")
  OLD=$(uninstaller_revision "$INSTALL_HOME/install-profile.mjs")
  [ "${NEW:-0}" -gt 0 ] && [ "${NEW:-0}" -ge "${OLD:-0}" ] || { use_installed 'the downloaded one is not newer' "$@"; exit; }
  node "$WORK/source/scripts/install-profile.mjs" --home "$INSTALL_HOME" "$@"; exit
fi
[ "$QUIET" -eq 1 ] || printf '%s\n' '[1/4] Checking prerequisites...' "[2/4] Fetching Skill Heaven Agent Plugin ($SOURCE_REF) ..."
curl -fsSL "$SOURCE_ARCHIVE" -o "$WORK/source.tar.gz" || { printf '%s: could not download source. Nothing was installed.\n' "$PROGRAM" >&2; exit 1; }
[ "$QUIET" -eq 1 ] || printf '%s\n' '[3/4] Extracting plugin archive...'
mkdir "$WORK/source"
tar -xzf "$WORK/source.tar.gz" -C "$WORK/source" --strip-components=1
[ -f "$WORK/source/scripts/install-profile.mjs" ] || { printf '%s: source archive is missing scripts/install-profile.mjs. Nothing was installed.\n' "$PROGRAM" >&2; exit 1; }
[ "$QUIET" -eq 1 ] || printf '%s\n' '[4/4] Staging portable Agent Plugin artifact...'
node "$WORK/source/scripts/install-profile.mjs" --source "$WORK/source" --home "$INSTALL_HOME" "$@"
