#!/usr/bin/env python3
"""Credential-free installed-product lifecycle probe for #34, #35 and #206.

Run as an unprivileged user with a disposable work directory:

    python3 -I lifecycle.py --repo <checkout> --work <empty dir> --tools <dir:dir> \
        --old f0b2084 --new <sha> [--hosts claude,pi,codex,grok,hermes,agy]

`--tools` is a PATH prefix holding the harness binaries. Every harness gets its own
HOME under --work; nothing of the caller's HOME is read or written. No login, no
model call. The public bootstrap is fetched from the Pages URL the docs print; the
source archive is built from the two commits and passed via SKILL_HEAVEN_ARCHIVE_URL.
"""
import argparse, hashlib, json, os, shutil, subprocess, sys
from pathlib import Path

PAGES = "https://gaia-research.github.io/gaia-skill-heaven"
MJS = "mcp/skill-summon.mjs"

ap = argparse.ArgumentParser()
ap.add_argument("--repo", required=True)
ap.add_argument("--work", required=True)
ap.add_argument("--tools", required=True)
ap.add_argument("--old", default="f0b2084")
ap.add_argument("--new", default="HEAD")
ap.add_argument("--hosts", default="claude,pi,codex,grok,hermes,agy,launcher")
a = ap.parse_args()
W = Path(a.work).resolve()
W.mkdir(parents=True, exist_ok=True)
LOG = open(W / "commands.log", "a")
RESULTS = []


def run(argv, env, cwd=None, inp=None, timeout=300):
    try:
        p = subprocess.run(argv, env=env, cwd=cwd or env["HOME"], input=inp or "", capture_output=True, text=True, timeout=timeout)
        code, out = p.returncode, p.stdout + p.stderr
    except subprocess.TimeoutExpired:
        code, out = 124, "TIMEOUT"
    LOG.write(f"$ HOME={env['HOME']} {' '.join(map(str, argv))}\n[exit {code}]\n{out[-3000:]}\n")
    LOG.flush()
    return code, out


def record(host, step, ok, detail="", klass="structural"):
    RESULTS.append({"host": host, "step": step, "ok": ok, "class": klass, "detail": detail})
    print(f"{host:7} {'PASS' if ok else 'FAIL'} [{klass}] {step}: {detail}", flush=True)


def note(host, step, detail, klass="structural"):
    RESULTS.append({"host": host, "step": step, "ok": None, "class": klass, "detail": detail})
    print(f"{host:7} NOTE [{klass}] {step}: {detail}", flush=True)


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()[:16] if Path(p).is_file() else "absent"


def tree(p):
    p = Path(p)
    if p.is_file():
        return {".": sha(p)}
    return {str(f.relative_to(p)): sha(f) for f in sorted(p.rglob("*")) if f.is_file() and ".git" not in f.parts and "__pycache__" not in f.parts}


def write(p, text):
    p = Path(p)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text)


base = {k: os.environ[k] for k in ("HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "CURL_CA_BUNDLE", "GIT_SSL_CAINFO") if k in os.environ}
base.update(PATH=f"{a.tools}:{os.environ['PATH']}", DISABLE_AUTOUPDATER="1", CI="1")

# ---------------------------------------------------------------- sources
src = W / "src"
src.mkdir(exist_ok=True)
git_env = dict(base, HOME=str(src))
ARCH = {}
for name, ref in (("old", a.old), ("new", a.new)):
    out = src / f"{name}.tar.gz"
    subprocess.run(["git", "-c", f"safe.directory={a.repo}", "-C", a.repo, "archive", "--format=tar.gz", f"--prefix=gsh-{name}/", "-o", str(out), ref], check=True)
    d = src / name
    shutil.rmtree(d, ignore_errors=True)
    d.mkdir()
    subprocess.run(["tar", "-xzf", str(out), "-C", str(d), "--strip-components=1"], check=True)
    ARCH[name] = out
EXPECT = {n: sha(src / n / "plugins/skill-heaven" / MJS) for n in ("old", "new")}
BOOT = src / "install-agent-plugin.sh"
subprocess.run(["curl", "-fsSL", f"{PAGES}/install-agent-plugin.sh", "-o", str(BOOT)], check=True, env=git_env)
note("all", "public bootstrap", f"sha256 {sha(BOOT)}; equals checkout: {sha(BOOT) == sha(Path(a.repo) / 'install-agent-plugin.sh')}")
note("all", "payload", f"skill-summon.mjs old({a.old})={EXPECT['old']} new({a.new})={EXPECT['new']}; manifest version old="
     + json.loads((src / "old/plugins/skill-heaven/plugin.json").read_text())["version"]
     + " new=" + json.loads((src / "new/plugins/skill-heaven/plugin.json").read_text())["version"])


# ---------------------------------------------------------------- per host
class Host:
    def __init__(self, name, scenario):
        self.name = name
        self.home = W / name / scenario
        shutil.rmtree(self.home, ignore_errors=True)
        self.home.mkdir(parents=True)
        self.env = dict(base, HOME=str(self.home))
        self.root = self.home / ".local/share/gaia-skill-heaven-agent-plugin"
        self.plugin = self.root / "marketplace/plugins/skill-heaven"

    def cache(self, piece="skill-heaven"):
        """Directory the host actually loads from."""
        h, n = self.home, self.name
        if n == "pi":  # local package: loads the staged directory itself
            return self.root / "marketplace/plugins" / piece
        if n == "claude":
            # A directory marketplace is read in place on recent Claude Code; ask the host.
            row = self.claude_row(piece)
            return Path(row.get("readFromFolder") or row.get("installPath") or h / "none")
        if n == "codex":
            base_ = h / ".codex/plugins/cache/gaia-skill-heaven" / piece
            hits = sorted(base_.iterdir()) if base_.is_dir() else []
            return hits[-1] if hits else base_ / "none"
        if n == "grok":
            d = h / ".grok/installed-plugins"
            hits = [p for p in d.glob(piece + "-*") if p.name.rsplit("-", 1)[0] == piece] if d.is_dir() else []
            return hits[0] if hits else d / "none"
        if n == "hermes":
            return h / ".hermes/plugins" / piece
        return h / ".gemini/config/plugins" / piece

    def claude_row(self, piece):
        code, out = run(["claude", "plugin", "list", "--json"], self.env, timeout=90)
        try:
            rows = json.loads(out[out.index("["):])
        except ValueError:
            return {}
        return next((r for r in rows if r.get("id") == f"{piece}@gaia-skill-heaven"), {})

    def mjs(self):
        v = sha(self.cache() / MJS)
        return "OLD" if v == EXPECT["old"] else "NEW" if v == EXPECT["new"] else v

    def console_present(self):
        if self.name == "claude":
            return bool(self.claude_row("skill-heaven-console"))
        if self.name == "pi":
            s = self.home / ".pi/agent/settings.json"
            return s.is_file() and "skill-heaven-console" in s.read_text()
        d = self.cache("skill-heaven-console")
        return d.is_dir() and any(d.iterdir())

    def install(self, which, profile, register=True, extra=(), archive=None):
        env = dict(self.env, SKILL_HEAVEN_ARCHIVE_URL=archive or f"file://{ARCH[which]}")
        argv = ["sh", str(BOOT), "--harness", self.name, "--profile", profile, "--quiet"] + (["--register"] if register else []) + list(extra)
        return run(argv, env)

    def uninstall(self):
        return run(["sh", str(self.root / "uninstall.sh")], self.env)

    def h(self, *args, **kw):
        return run(list(args), self.env, **kw)


def unrelated_plugin(dirname):
    """A minimal plugin that is not ours, installed through the host's own manager."""
    d = W / "unrelated" / dirname
    shutil.rmtree(d, ignore_errors=True)
    skill = "---\nname: unrelated-skill\ndescription: sentinel skill that must survive\n---\n\nsentinel body\n"
    p = d / "plugins/unrelated-plugin"
    write(p / "skills/unrelated-skill/SKILL.md", skill)
    write(p / "plugin.json", json.dumps({"$schema": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json", "name": "unrelated-plugin", "version": "1.0.0", "description": "sentinel"}))
    write(p / ".claude-plugin/plugin.json", json.dumps({"name": "unrelated-plugin", "version": "1.0.0", "description": "sentinel"}))
    write(p / "package.json", json.dumps({"name": "unrelated-plugin", "version": "1.0.0", "pi": {"skills": ["./skills"]}}))
    write(p / "plugin.yaml", "name: unrelated-plugin\nversion: 1.0.0\ndescription: sentinel\n")
    write(p / "__init__.py", "def register(ctx):\n    pass\n")
    write(d / ".claude-plugin/marketplace.json", json.dumps({"name": "unrelated-market", "owner": {"name": "x"}, "plugins": [{"name": "unrelated-plugin", "source": "./plugins/unrelated-plugin"}]}))
    for repo in (d, p):
        for cmd in (["init", "-q"], ["add", "-A"], ["-c", "user.name=x", "-c", "user.email=x@x.invalid", "commit", "-qm", "x"]):
            subprocess.run(["git", "-C", str(repo), *cmd], check=True, env=dict(base, HOME=str(d), GIT_CONFIG_NOSYSTEM="1"))
    return d, p


SKILL_DIR = {"claude": ".claude/skills", "pi": ".pi/agent/skills", "codex": ".codex/skills", "grok": ".grok/skills", "hermes": ".hermes/skills", "agy": ".gemini/config/skills"}
SETTINGS = {
    "claude": (".claude/settings.json", '{\n  "env": { "SENTINEL_SETTING": "keep-me" }\n}\n'),
    "pi": (".pi/agent/settings.json", '{\n  "sentinelSetting": "keep-me"\n}\n'),
    "codex": (".codex/config.toml", '# SENTINEL_SETTING keep-me\n[profiles.sentinel]\nmodel_reasoning_effort = "low"\n'),
    "grok": (".grok/config.toml", '# SENTINEL_SETTING keep-me\n[sentinel]\nvalue = "keep-me"\n'),
    "hermes": (".hermes/config.yaml", "sentinel_setting: keep-me\n"),
    "agy": (".gemini/settings.json", '{\n  "sentinelSetting": "keep-me"\n}\n'),
}


def seed(x):
    """User-owned content that must be byte-identical after the whole lifecycle."""
    paths = []
    write(x.home / SKILL_DIR[x.name] / "my-own-skill/SKILL.md", "---\nname: my-own-skill\ndescription: user skill\n---\nuser body\n")
    write(x.home / "sentinel.txt", "sentinel content\n")
    write(x.home / Path(SKILL_DIR[x.name]).parent / "sentinel-user-file.md", "user notes\n")
    paths += [x.home / SKILL_DIR[x.name] / "my-own-skill", x.home / "sentinel.txt", x.home / Path(SKILL_DIR[x.name]).parent / "sentinel-user-file.md"]
    sp, text = SETTINGS[x.name]
    write(x.home / sp, text)
    market, plug = unrelated_plugin(x.name)
    cmds = {
        "claude": [["claude", "plugin", "marketplace", "add", str(market)], ["claude", "plugin", "install", "unrelated-plugin@unrelated-market"]],
        "codex": [["codex", "plugin", "marketplace", "add", str(market)], ["codex", "plugin", "add", "unrelated-plugin@unrelated-market"]],
        "pi": [["pi", "install", str(plug), "--approve"]],
        "grok": [["grok", "plugin", "install", str(plug), "--trust"]],
        "hermes": [["hermes", "plugins", "install", f"file://{plug}", "--enable"]],
        "agy": [["agy", "plugin", "install", str(plug)]],
    }[x.name]
    codes = [x.h(*c)[0] for c in cmds]
    note(x.name, "seed unrelated plugin via host manager", f"argv={[' '.join(c[:3]) for c in cmds]} exits={codes}")
    cached = {
        "claude": x.home / ".claude/plugins/cache/unrelated-market",
        "codex": x.home / ".codex/plugins/cache/unrelated-market",
        "pi": plug,
        "grok": next(iter((x.home / ".grok/installed-plugins").glob("unrelated-plugin-*")), x.home / "none"),
        "hermes": x.home / ".hermes/plugins/unrelated-plugin",
        "agy": x.home / ".gemini/config/plugins/unrelated-plugin",
    }[x.name]
    if cached.exists():
        paths.append(cached)
    return {str(p): tree(p) for p in paths}, (x.home / sp).read_bytes(), x.home / sp


def mcp_handshake(x):
    """Start the INSTALLED server (host cache, not the checkout) and ask for its tools."""
    srv = x.cache() / MJS
    msgs = [{"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "probe", "version": "0"}}},
            {"jsonrpc": "2.0", "method": "notifications/initialized"},
            {"jsonrpc": "2.0", "id": 2, "method": "tools/list"}]
    code, out = run(["sh", "-c", '{ cat; sleep 3; } | timeout 30 node "$0"', str(srv)], x.env, inp="".join(json.dumps(m) + "\n" for m in msgs))
    rows = {}
    for line in out.splitlines():
        if line.startswith("{"):
            try:
                r = json.loads(line)
                rows[r.get("id")] = r.get("result") or {}
            except ValueError:
                pass
    info = rows.get(1, {}).get("serverInfo", {})
    tools = [t["name"] for t in rows.get(2, {}).get("tools", [])]
    record(x.name, "installed MCP server answers tools/list", "summon" in tools, f"serverInfo={info.get('name')} {info.get('version')} tools={tools}")


HOST_VIEW = {
    "claude": [["claude", "plugin", "list"], ["claude", "mcp", "list"]],
    "codex": [["codex", "plugin", "list"], ["codex", "mcp", "list"]],
    "pi": [["pi", "list"]],
    "grok": [["grok", "plugin", "list"], ["grok", "plugin", "details", "skill-heaven"]],
    "hermes": [["hermes", "plugins", "list"]],
    "agy": [["agy", "plugin", "list"]],
}


def host_view(x):
    for c in HOST_VIEW[x.name]:
        code, out = x.h(*c, timeout=90)
        lines = [l.strip() for l in out.splitlines() if "heaven" in l.lower() or "skill-summon" in l.lower()]
        record(x.name, "host lists the registration: " + " ".join(c), code == 0 and bool(lines), f"exit={code} " + " | ".join(lines[:4])[:300])
    if x.name == "pi":
        code, out = run(["sh", "-c", '{ cat; sleep 8; } | timeout 40 pi --mode rpc --no-session'], x.env, inp='{"type":"get_commands","id":"c"}\n')
        names = []
        for line in out.splitlines():
            if '"get_commands"' in line:
                try:
                    names = [c["name"] for c in json.loads(line)["data"]["commands"]]
                except (ValueError, KeyError):
                    pass
        ours = [n for n in names if any(k in n for k in ("heaven", "summon", "skill-", "ultra", "hell"))]
        record("pi", "pi itself loads the installed package (rpc get_commands)", bool(ours), f"{ours}")


def lifecycle(name):
    x = Host(name, "lifecycle")
    snap, settings0, settings_path = seed(x)
    steps = [("Core fresh (old)", "old", "core"), ("Core to Core + Console", "old", "full"), ("Console to Core", "old", "core"),
             ("reinstall Core", "old", "core"), ("Console again", "old", "full"), ("update old to new (re-run installer --register)", "new", "full")]
    for label, which, profile in steps:
        code, out = x.install(which, profile)
        want = which.upper()
        got, con = x.mjs(), x.console_present()
        record(name, label, code == 0 and got == want and con == (profile == "full"), f"exit={code} host-cache mjs={got} console={'present' if con else 'absent'}" + ("" if code == 0 else " " + out[-300:]))
        if label.startswith("Core fresh"):
            mcp_handshake(x)
            host_view(x)
    mcp_handshake(x)
    host_view(x)
    # rollback to the old release by re-running the installer against the old archive
    code, _ = x.install("old", "full")
    record(name, "rollback to old (re-run installer with old archive)", code == 0 and x.mjs() == "OLD", f"exit={code} mjs={x.mjs()}")
    x.install("new", "full")
    # failed update: source download fails
    before = tree(x.root), x.mjs()
    code, _ = x.install("new", "full", archive=f"file://{W}/does-not-exist.tar.gz")
    record(name, "failed download leaves install untouched", code != 0 and (tree(x.root), x.mjs()) == before, f"exit={code} mjs={x.mjs()}")
    broken = W / "src/broken.tar.gz"
    broken.write_bytes(ARCH["new"].read_bytes()[:4096])
    code, _ = x.install("new", "full", archive=f"file://{broken}")
    record(name, "truncated archive leaves install untouched", code != 0 and (tree(x.root), x.mjs()) == before, f"exit={code} mjs={x.mjs()}")
    code, out = x.uninstall()
    left = [str(p.relative_to(x.home)) for p in (x.cache(), x.cache("skill-heaven-console")) if x.name not in ("pi", "claude") and p.exists() and any(p.iterdir())]
    if name == "claude":
        left = [x_ for x_ in ("skill-heaven", "skill-heaven-console") if x.claude_row(x_)]
        orphan = x.home / ".claude/plugins/cache/gaia-skill-heaven"
        note(name, "claude's own cache directory after uninstall", "present" if orphan.exists() else "gone")
    record(name, "uninstall", code == 0 and not x.root.exists() and not left, f"exit={code} staged-root={'gone' if not x.root.exists() else 'present'} host-cache-left={left}")
    refs = []
    for f in x.home.rglob("*"):
        if f.is_file() and f.suffix in (".json", ".toml", ".yaml") and "logs" not in f.parts and "backups" not in f.parts and ".local" not in f.parts and "cache" not in f.parts:
            if "skill-heaven" in f.read_text(errors="ignore"):
                refs.append(str(f.relative_to(x.home)))
    note(name, "config files still naming skill-heaven after uninstall", str(refs))
    changed = [p for p, h in snap.items() if tree(p) != h]
    record(name, "unrelated user skill, plugin and sentinels byte-identical", not changed, f"{len(snap)} trees compared; changed={changed}")
    now = settings_path.read_bytes() if settings_path.exists() else b""
    keep = b"keep-me" in now or b'model_reasoning_effort = "low"' in now
    record(name, "settings sentinel preserved", keep, f"{settings_path.relative_to(x.home)} bytes-identical-to-pre-install={now == settings0} sentinel-present={keep}")


def update_delivery(name):
    """Same manifest version, new bytes: which host command delivers them?"""
    plug_cmds = {
        "claude": [("claude plugin marketplace update + plugin update", [["claude", "plugin", "marketplace", "update", "gaia-skill-heaven"], ["claude", "plugin", "update", "skill-heaven@gaia-skill-heaven"]]),
                   ("claude plugin install again", [["claude", "plugin", "install", "skill-heaven@gaia-skill-heaven"]]),
                   ("claude plugin uninstall + install", [["claude", "plugin", "uninstall", "skill-heaven@gaia-skill-heaven"], ["claude", "plugin", "install", "skill-heaven@gaia-skill-heaven"]])],
        "pi": [("pi update (documented)", [["pi", "update", "--extensions"]])],
        "codex": [("codex plugin marketplace upgrade", [["codex", "plugin", "marketplace", "upgrade"]]),
                  ("codex plugin add again (documented reinstall)", [["codex", "plugin", "add", "skill-heaven@gaia-skill-heaven"]]),
                  ("codex plugin remove + add", [["codex", "plugin", "remove", "skill-heaven@gaia-skill-heaven"], ["codex", "plugin", "add", "skill-heaven@gaia-skill-heaven"]])],
        "grok": [("grok plugin update (documented)", [["grok", "plugin", "update"]]),
                 ("grok plugin install again", [["grok", "plugin", "install", "{P}", "--trust"]]),
                 ("grok plugin uninstall + install", [["grok", "plugin", "uninstall", "skill-heaven"], ["grok", "plugin", "install", "{P}", "--trust"]])],
        "hermes": [("hermes plugins update skill-heaven", [["hermes", "plugins", "update", "skill-heaven"]]),
                   ("hermes plugins install again (documented reinstall)", [["hermes", "plugins", "install", "file://{P}", "--enable"]]),
                   ("hermes plugins install --force", [["hermes", "plugins", "install", "file://{P}", "--enable", "--force"]]),
                   ("hermes plugins remove + install", [["hermes", "plugins", "remove", "skill-heaven"], ["hermes", "plugins", "install", "file://{P}", "--enable"]])],
        "agy": [("agy plugin install again", [["agy", "plugin", "install", "{P}"]]),
                ("agy plugin uninstall + install (documented)", [["agy", "plugin", "uninstall", "skill-heaven"], ["agy", "plugin", "install", "{P}"]])],
    }[name]
    for i, (label, cmds) in enumerate(plug_cmds):
        x = Host(name, f"delivery{i}")
        c0, out = x.install("old", "core")
        before = x.mjs()
        c1, out1 = x.install("new", "core", register=False)  # stage only: the installer's default
        staged = x.mjs()
        codes, said = [], ""
        for c in cmds:
            code, o = x.h(*[s.replace("{P}", str(x.plugin)) for s in c], inp="y\n", timeout=120)
            codes.append(code)
            said += o
        lines = [l.strip() for l in said.splitlines() if l.strip()]
        note(name, f"delivery: {label}", f"install-old={c0} stage-new={c1} before={before} after-staging={staged} exits={codes} after={x.mjs()} said={' / '.join(lines[-2:])[:200]!r}")


def resume(name):
    """A host registration step fails mid-update: is the state recoverable?"""
    x = Host(name, "resume")
    # pi has no host step on a same-profile update (it loads the staged directory), so
    # the only pi host step that can fail is the console registration of a profile switch.
    profile = "full" if name == "pi" else "core"
    x.install("old", "core")
    real = shutil.which(name, path=x.env["PATH"])
    shim = x.home / "shim"
    write(shim / name, f'#!/bin/sh\nif [ -n "$FAIL_HOST" ]; then case " $* " in *" install "*|*" add "*) echo simulated host failure >&2; exit 9;; esac; fi\nexec "{real}" "$@"\n')
    (shim / name).chmod(0o755)
    x.env = dict(x.env, PATH=f"{shim}:{x.env['PATH']}", FAIL_HOST="1")
    code, out = x.install("new", profile)
    receipt = json.loads((x.root / "profile.json").read_text())
    mid = x.mjs()
    x.env.pop("FAIL_HOST")
    code2, out2 = x.install("new", profile)
    after = json.loads((x.root / "profile.json").read_text())
    ok = code != 0 and receipt.get("incomplete") is True and code2 == 0 and x.mjs() == "NEW" and after.get("incomplete") is False
    record(name, "failed host step during update is resumable", ok, f"profile={profile} fail-exit={code} incomplete={receipt.get('incomplete')} host-cache-while-failed={mid} retry-exit={code2} mjs={x.mjs()}" + ("" if ok else " " + out2[-250:]))


def launcher():
    """install.sh: the launcher doors plus the Claude plugin it registers from git."""
    home = W / "launcher"
    shutil.rmtree(home, ignore_errors=True)
    home.mkdir(parents=True)
    bare = home / "remote.git"
    g = dict(base, HOME=str(home), GIT_CONFIG_NOSYSTEM="1")
    subprocess.run(["git", "init", "-q", "--bare", "-b", "main", str(bare)], check=True, env=g)

    def point_main(ref):
        subprocess.run(["git", "-c", f"safe.directory={a.repo}", "-C", a.repo, "push", "-qf", str(bare), f"{ref}^{{commit}}:refs/heads/main"], check=True, env=g)

    write(home / ".gitconfig", f'[url "file://{bare}"]\n\tinsteadOf = https://github.com/gaia-research/gaia-skill-heaven.git\n')
    write(home / "sentinel.txt", "sentinel content\n")
    write(home / ".claude/skills/my-own-skill/SKILL.md", "---\nname: my-own-skill\ndescription: user skill\n---\nbody\n")
    write(home / ".claude/settings.json", SETTINGS["claude"][1])
    write(home / ".local/bin/my-own-tool", "#!/bin/sh\necho mine\n")
    keep = [home / "sentinel.txt", home / ".claude/skills/my-own-skill", home / ".local/bin/my-own-tool"]
    snap = {str(p): tree(p) for p in keep}
    env = dict(base, HOME=str(home))
    boot = W / "src/install.sh"
    subprocess.run(["curl", "-fsSL", f"{PAGES}/install.sh", "-o", str(boot)], check=True, env=g)
    note("launcher", "public install.sh", f"sha256 {sha(boot)}; equals checkout: {sha(boot) == sha(Path(a.repo) / 'install.sh')}")
    root = home / ".local/share/gaia-skill-heaven"

    def cache_mjs():
        d = home / ".claude/plugins/cache/gaia-skill-heaven/skill-heaven"
        hits = sorted(d.rglob("mcp/skill-summon.mjs")) if d.is_dir() else []
        v = sha(hits[-1]) if hits else "absent"
        return "OLD" if v == EXPECT["old"] else "NEW" if v == EXPECT["new"] else v

    def launcher_mjs():
        v = sha(root / "source/plugins/skill-heaven" / MJS)
        return "OLD" if v == EXPECT["old"] else "NEW" if v == EXPECT["new"] else v

    def inst(which, archive=None):
        return run(["sh", str(boot)], dict(env, SKILL_HEAVEN_ARCHIVE_URL=archive or f"file://{ARCH[which]}"), timeout=600)

    def doors(label):
        res = {}
        for d in ("claude", "pi", "codex", "hermes", "grok", "agy"):
            code, out = run([str(home / f".local/bin/{d}-zero"), "--print"], env, timeout=90)
            res[d] = code
        record("launcher", f"{label}: installed *-zero --print", all(v == 0 for v in res.values()), f"exits={res}", "dry-run")

    point_main(a.old)
    code, out = inst("old")
    record("launcher", "fresh install (old)", code == 0 and launcher_mjs() == "OLD", f"exit={code} launcher={launcher_mjs()} claude-plugin-cache={cache_mjs()}")
    doors("old")
    code, out = run([str(home / ".local/bin/claude-zero"), "--version"], env, timeout=60)
    note("launcher", "claude-zero --version", f"exit={code} {out.strip()[:200]!r}", "dry-run")
    point_main(a.new)
    code, out = inst("new")
    said = " / ".join(l.strip() for l in out.splitlines() if "already" in l.lower() or "updat" in l.lower())[:300]
    record("launcher", "update (re-run install.sh) updates the launchers", code == 0 and launcher_mjs() == "NEW", f"exit={code} launcher={launcher_mjs()}")
    record("launcher", "update (re-run install.sh) delivers the new Claude plugin bytes", cache_mjs() == "NEW", f"claude-plugin-cache={cache_mjs()} said={said!r}")
    doors("new")
    before = tree(root)
    code, _ = inst("new", archive=f"file://{W}/does-not-exist.tar.gz")
    record("launcher", "failed download leaves install untouched", code != 0 and tree(root) == before, f"exit={code}")
    code, _ = inst("old")
    record("launcher", "rollback to old (re-run with old archive)", code == 0 and launcher_mjs() == "OLD", f"exit={code} launcher={launcher_mjs()} claude-plugin-cache={cache_mjs()}")
    code, out = run(["sh", str(root / "uninstall.sh")], env)
    links = [p.name for p in (home / ".local/bin").glob("*-zero")]
    record("launcher", "uninstall", code == 0 and not root.exists() and not links, f"exit={code} root={'gone' if not root.exists() else 'present'} links-left={links}")
    changed = [p for p, h in snap.items() if tree(p) != h]
    now = (home / ".claude/settings.json").read_text()
    record("launcher", "unrelated user files byte-identical; settings sentinel kept", not changed and "keep-me" in now, f"changed={changed} sentinel={'keep-me' in now}")


for name in a.hosts.split(","):
    if name == "launcher":
        try:
            launcher()
        except Exception as e:
            record(name, "launcher crashed", False, f"{type(e).__name__}: {e}")
        continue
    if not shutil.which(name, path=base["PATH"]):
        note(name, "skip", "binary not on PATH")
        continue
    code, out = run([name, "--version"], dict(base, HOME=str(src)), timeout=90)
    note(name, "version", next((l for l in out.splitlines() if any(c.isdigit() for c in l) and "Could not" not in l), out[:80]).strip())
    for fn in (lifecycle, update_delivery, resume):
        try:
            fn(name)
        except Exception as e:  # a crashed scenario is a result, not a silent gap
            record(name, fn.__name__ + " crashed", False, f"{type(e).__name__}: {e}")

(W / f"results-{a.hosts.replace(',', '-')}.json").write_text(json.dumps(RESULTS, indent=1))
