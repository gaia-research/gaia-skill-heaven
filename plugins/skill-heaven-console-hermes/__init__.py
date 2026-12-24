"""Native, explicit command-backed Hermes console. Stateless: no cross-session
buffer, database scan, injected context, permission decisions or shared writes.
The Node painter is bundled from packages/status, not a second semantic model.
"""
import os
import shlex
import subprocess
from pathlib import Path

_SCRIPT = Path(__file__).parent / "scripts" / "heaven.mjs"
_SECTIONS = {"all", "status", "lens", "session", "scope", "flow", "trust"}


def _find_node():
    """Full path of node from the absolute folders on PATH, or None. A bare name could also be
    taken from the current folder: always on Windows, elsewhere with "." on PATH.
    """
    name = "node.exe" if os.name == "nt" else "node"
    for entry in os.environ.get("PATH", os.defpath).split(os.pathsep):
        folder = entry.strip('"') if os.name == "nt" else entry
        candidate = os.path.join(folder, name)
        if os.path.isabs(folder) and os.path.isfile(candidate) and os.access(candidate, os.X_OK):
            return candidate
    return None


def _run(argv):
    node = _find_node()
    if node is None:
        return "Skill Heaven console: node was not found on PATH. Install Node.js 22 or newer, then restart Hermes."
    try:
        out = subprocess.run(
            [node, str(_SCRIPT), "--host", "hermes", *argv],
            input="",
            encoding="utf-8", errors="replace", capture_output=True, timeout=15, check=False,
        )
        return out.stdout if out.returncode == 0 else "Skill Heaven console: session source unavailable; no session guessed."
    except (OSError, subprocess.TimeoutExpired):
        return "Skill Heaven console: Node painter unavailable."


def _report(raw_args=""):
    try:
        args = shlex.split(raw_args or "")
    except ValueError:
        return "Usage: /heaven [section] [--session-root <exact Core sessionRoot>]"
    details = bool(args and args[0] == "inspect")
    if details:
        args.pop(0)
    section = args.pop(0) if args and args[0] in _SECTIONS else "all"
    if args and (len(args) != 2 or args[0] != "--session-root"):
        return "Usage: /heaven [section] [--session-root <exact Core sessionRoot>]"
    # One caller-supplied root, in one argument. Never newest-session discovery.
    return _run(["--surface", section, *(["--details"] if details else []), *args])


def register(ctx):
    ctx.register_command("heaven", handler=_report, description="Read-only Skill Heaven console; exact Core sessionRoot required for counts", args_hint="[inspect] [section] [--session-root <root>]")

    def lens(raw_args):
        query = (raw_args or "").strip()
        details = query.startswith("inspect ")
        if details:
            query = query[len("inspect "):].strip()
        if not query or len(query) > 4096:
            return "Usage: /lens <need> (preview only)"
        # Public dispatch_tool reaches the registry, not the normal agent's
        # pre-tool policy/approval path. A human submits this printed draft;
        # ordinary host tool policy governs the call. No network or Core call.
        return _run(["--preview-draft", query, "--surface", "lens", *(["--details"] if details else [])])

    ctx.register_command("lens", handler=lens, description="Preview draft only; submit the handoff yourself", args_hint="[inspect] <need>")
