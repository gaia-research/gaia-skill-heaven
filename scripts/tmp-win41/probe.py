"""Temporary probe for #41: which program do Grok, Codex and Pi start on Windows? No login, stand-in model."""
import concurrent.futures, http.server, json, os, pathlib, re, shutil, subprocess, sys, threading, time
import psutil

HERE = pathlib.Path(__file__).resolve().parent
REPO = HERE.parent.parent
WIN = os.name == "nt"
BASE = pathlib.Path(os.environ["PROBE_BASE"])
NODE = shutil.which("node")
DROP = re.compile(r"^(GITHUB_|ACTIONS_|RUNNER_|INPUT_|MSYS|MINGW|SHELL$|SHLVL|.*TOKEN|.*SECRET|.*_KEY$)", re.I)

class Model(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        self.send_response(200); self.send_header("content-type", "application/json"); self.end_headers(); self.wfile.write(b'{"data":[],"models":[]}')
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("content-length", 0))) or b"{}")
        self.server.seen.append(body)
        tool = self.server.tool and not any(m.get("role") == "tool" for m in body.get("messages", []))
        time.sleep(self.server.delay)
        if self.path.endswith("/responses"):
            ev = [{"type": "response.created", "response": {"id": "r"}},
                  {"type": "response.output_item.done", "item": {"type": "message", "role": "assistant", "id": "m", "content": [{"type": "output_text", "text": "STAND-IN-OK"}]}},
                  {"type": "response.completed", "response": {"id": "r", "usage": {"input_tokens": 1, "output_tokens": 1, "total_tokens": 2, "input_tokens_details": None, "output_tokens_details": None}}}]
            out = "".join(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n" for e in ev)
        else:
            c = lambda x: "data: " + json.dumps({"id": "x", "object": "chat.completion.chunk", "choices": [{"index": 0, **x}]}) + "\n\n"
            d = {"tool_calls": [{"index": 0, "id": "c1", "type": "function", "function": {"name": "summon", "arguments": '{"query":"x","preview":true}'}}]} if tool else {"content": "STAND-IN-OK"}
            out = c({"delta": {"role": "assistant", **d}}) + c({"delta": {}, "finish_reason": "tool_calls" if tool else "stop"}) + "data: [DONE]\n\n"
        try:
            self.send_response(200); self.send_header("content-type", "text/event-stream"); self.end_headers(); self.wfile.write(out.encode())
        except OSError: pass

def model(tool=False, delay=0.0):
    s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Model); s.seen = []; s.tool = tool; s.delay = delay
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s, f"http://127.0.0.1:{s.server_address[1]}/v1"

def tree(pid):
    out = []
    try: p = psutil.Process(pid)
    except psutil.Error: return ["(gone)"]
    while p and len(out) < 6:
        try: out.append(" ".join(p.cmdline())[:400] or p.name())
        except psutil.Error: out.append(p.name() + " (no command line)")
        if "grok" in p.name().lower() or "codex" in p.name().lower() or p.pid == os.getpid(): break
        try: p = p.parent()
        except psutil.Error: break
    return out

class Watch(threading.Thread):
    """Answers each report with an ack once the process tree is read."""
    def __init__(self, folder): super().__init__(daemon=True); self.folder = folder; self.got = []; self.go = True; self.start()
    def run(self):
        while self.go:
            for f in list(self.folder.glob("*.req")):
                ack = pathlib.Path(str(f) + ".ack")
                if ack.exists(): continue
                try: r = json.loads(f.read_text("utf8"))
                except (OSError, ValueError): continue
                r["tree"] = tree(r["pid"]); self.got.append(r); ack.write_text("")
            time.sleep(0.01)

def sandbox(name, spaces=False):
    root = BASE / name; home = root / "home"; work = root / "work"; probe = root / "probe"
    for d in (home, work, probe): d.mkdir(parents=True, exist_ok=True)
    env = {k: v for k, v in os.environ.items() if not DROP.match(k)}
    env.update(HOME=str(home), USERPROFILE=str(home), APPDATA=str(home / "appdata"), LOCALAPPDATA=str(home / "local"), CODEX_HOME=str(home / "codex"),
               GROK_HOME=str(home / "grok"), PI_CODING_AGENT_DIR=str(home / "pi"), PI_OFFLINE="1", NO_PROXY="127.0.0.1,localhost", PROBE_DIR=str(probe), TERM="xterm-256color")
    for d in ("codex", "grok", "pi"): (home / d).mkdir(exist_ok=True)
    return root, home, work, probe, env

def put(work, what):
    if not WIN: return
    if "exe" in what: shutil.copy(BASE / "here.exe", work / "node.exe")
    if "cmd" in what: (work / "node.cmd").write_text('@echo off\r\necho %~f0 %*>"%PROBE_DIR%\\here-cmd.log"\r\necho LINE-HERE\r\n')

def real(name):
    """The program behind the npm shim."""
    r = subprocess.run([NODE, str(HERE / "resolve.mjs"), name], capture_output=True, text=True)
    call = json.loads(r.stdout)
    return call if WIN else {**call, "command": shutil.which(name)}

def kill(pid):
    try: p = psutil.Process(pid); kids = p.children(recursive=True)
    except psutil.Error: return
    for q in [p, *kids]:
        try: q.kill()
        except psutil.Error: pass

def summary(w, probe):
    seen = []
    for r in w.got:
        t = {k: r.get(k) for k in ("kind", "execPath", "execArgv", "argv", "commandLine", "cwd", "env", "tree")}
        if t not in seen: seen.append(t)
    log = probe / "here-cmd.log"
    return {"kinds": {k: sum(r["kind"] == k for r in w.got) for k in {r["kind"] for r in w.got}}, "here_cmd": log.read_text() if log.exists() else None, "reports": seen[:2] + [r for r in seen[2:] if r["kind"] == "here"][:1]}

def clean(raw): return re.sub(r"\s+", " ", re.sub(r"\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b[\[?>=][0-9;?]*[ -/]*[@-~]|\x1b.", " ", raw))

def tui(cell):
    """The real interactive Grok in a pseudo console, one typed message, one status line command."""
    root, home, work, probe, env = sandbox(cell["name"])
    m, url = model(delay=1.5)
    spaced = BASE / "with space"
    env.update(GROK_ZERO_STATUSLINE=(HERE / "line.mjs").as_uri(), P_NODE=str(spaced / "node.exe"), P_SCRIPT=str(HERE / "line.mjs"),
               P_LINE=f'"{spaced / "node.exe"}" "{HERE / "line.mjs"}"', **cell.get("env", {}))
    if cell["shell"]: env["GROK_SHELL"] = cell["shell"]
    (home / "grok" / "config.toml").write_text(f"[models]\ndefault = \"standin\"\n[model.standin]\nmodel = \"standin\"\nbase_url = \"{url}\"\napi_key = \"stand-in\"\ncontext_window = 128000\n[ui.status_line]\ntype = \"command\"\ncommand = '{cell['command']}'\n")
    put(work, cell["folder"])
    w = Watch(probe); call = real("grok"); argv = [call["command"], *call["args"], "hello there"]
    raw = []
    if WIN:
        from winpty import PtyProcess
        p = PtyProcess.spawn(argv, cwd=str(work), env=env, dimensions=(40, 140))
        read, write = lambda: p.read(65536), p.write
    else:
        import ptyprocess
        p = ptyprocess.PtyProcess.spawn(argv, cwd=str(work), env=env, dimensions=(40, 140))
        read, write = lambda: p.read(65536).decode("utf8", "replace"), lambda s: p.write(s.encode())
    def pump():
        try:
            while True:
                s = read(); raw.append(s)
                if "\x1b[6n" in s: write("\x1b[1;1R")
        except Exception: pass
    threading.Thread(target=pump, daemon=True).start()
    end = time.time() + cell.get("wait", 60); hit = None; keys = [1, 2, 3]
    while time.time() < end:
        text = "".join(raw)
        found = re.search(r"LINE-(PATH|HERE)|status line: [^\]]*\]", clean(text))
        if found and hit is None: hit = time.time() + 3
        if hit and time.time() > hit: break
        time.sleep(0.2)
    kill(p.pid); w.go = False; m.shutdown()
    text = clean("".join(raw))
    painted = sorted(set(re.findall(r"LINE-(?:PATH|HERE)|\[status line:[^\]]*\]", text)))
    return {**{k: cell[k] for k in ("name", "shell", "command", "folder")}, "painted": painted, "model_requests": len(m.seen), **summary(w, probe), **({} if painted else {"screen": text[-1500:]})}

def run(call, args, env, cwd, timeout=150):
    p = subprocess.Popen([call["command"], *call["args"], *args], env=env, cwd=cwd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace")
    try: out, _ = p.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        kill(p.pid); out = "TIMEOUT"
    return p.returncode, out[-700:]

def mcp(cell):
    """One headless run; the plugin (or the program's own config) names a server with the bare command `node`."""
    root, home, work, probe, env = sandbox(cell["name"])
    h = cell["harness"]; m, url = model(tool=h == "pi", delay=3 if h != "pi" else 0); call = real(h); notes = []
    toml = f"[mcp_servers.probe]\ncommand = \"node\"\nargs = ['{HERE / 'server.mjs'}']\n" if cell["route"] == "config" else ""
    if h == "grok": (home / "grok" / "config.toml").write_text(f"[models]\ndefault = \"standin\"\n[model.standin]\nmodel = \"standin\"\nbase_url = \"{url}\"\napi_key = \"stand-in\"\ncontext_window = 128000\n" + toml)
    if h == "codex":
        extra = "env_vars = [\"PROBE_DIR\"]\n" if toml else ""
        (home / "codex" / "config.toml").write_text(f"model = \"standin\"\nmodel_provider = \"standin\"\n[analytics]\nenabled = false\n[model_providers.standin]\nname = \"standin\"\nbase_url = \"{url}\"\nwire_api = \"responses\"\nrequest_max_retries = 0\nstream_max_retries = 0\n" + toml + extra)
    if h == "pi":
        md = {"id": "standin", "name": "standin", "reasoning": False, "input": ["text"], "cost": {"input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0}, "contextWindow": 100000, "maxTokens": 1000}
        (home / "pi" / "models.json").write_text(json.dumps({"providers": {"standin": {"baseUrl": url, "api": "openai-completions", "apiKey": "stand-in", "models": [md]}}}))
    if cell["route"] == "plugin":
        src = root / "src"; shutil.copytree(REPO / "plugins", src / "plugins"); shutil.copytree(REPO / ".claude-plugin", src / ".claude-plugin")
        for d in (".agents",):
            if (REPO / d).exists(): shutil.copytree(REPO / d, src / d)
        pl = src / "plugins" / "skill-heaven"
        shutil.copy(HERE / "server.mjs", pl / "mcp" / "skill-summon.mjs"); shutil.copy(HERE / "report.mjs", pl / "mcp" / "report.mjs")
        cx = json.loads((pl / ".codex.mcp.json").read_text()); cx["mcpServers"]["skill-summon"]["env_vars"].append("PROBE_DIR"); (pl / ".codex.mcp.json").write_text(json.dumps(cx))
        steps = {"grok": [["plugin", "install", str(pl), "--trust"]], "codex": [["plugin", "marketplace", "add", str(src)], ["plugin", "add", "skill-heaven@gaia-skill-heaven"]], "pi": [["install", str(pl), "--approve"]]}[h]
        for s in steps:
            code, out = run(call, s, env, str(work)); notes.append(f"{' '.join(s[:2])}: {code}" + ("" if code == 0 else f" {out}"))
    put(work, cell["folder"])
    w = Watch(probe)
    args = {"grok": ["-p", "hello", "-m", "standin", "--always-approve"], "codex": ["exec", "--skip-git-repo-check", "--dangerously-bypass-approvals-and-sandbox", "hello"],
            "pi": ["--no-session", "--approve", "--provider", "standin", "--model", "standin", "-p", "summon a skill"]}[h]
    code, out = run(call, args, env, str(work))
    time.sleep(0.5); w.go = False; m.shutdown()
    return {**{k: cell[k] for k in ("name", "harness", "route", "folder")}, "exit": code, "notes": notes, "model_requests": len(m.seen), **summary(w, probe), "out": out[-300:]}

GROK_SHIM = """import { spawnSync } from "node:child_process"; import { appendFileSync } from "node:fs"; import { join } from "node:path";
const args = process.argv.slice(2), real = JSON.parse(process.env.P_REAL);
if (args[0] !== "inspect") appendFileSync(join(process.env.GROK_HOME, "config.toml"), process.env.P_MODEL);
process.exit(spawnSync(real.command, [...real.args, ...args], { stdio: "inherit" }).status ?? 1);
"""
def shim(folder, name, text):
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{name}.mjs").write_text(text)
    if WIN: (folder / f"{name}.cmd").write_bytes(f'@ECHO off\r\nnode "%~dp0\\{name}.mjs" %*\r\n'.encode())
    else: (folder / name).write_text(f'#!/bin/sh\nexec node "{folder / name}.mjs" "$@"\n'); (folder / name).chmod(0o755)

def door(cell):
    """grok-zero from this checkout with the real Grok in a pseudo console; the shim only adds the stand-in model."""
    root, home, work, probe, env = sandbox(cell["name"])
    m, url = model(delay=1.5)
    user = root / cell.get("user", "user"); temp = user / "Temp" / cell.get("deep", ""); temp.mkdir(parents=True)
    env.pop("GROK_HOME"); shim(root / "bin", "grok", GROK_SHIM)
    env.update(HOME=str(user), USERPROFILE=str(user), TEMP=str(temp), TMP=str(temp), TMPDIR=str(temp), P_REAL=json.dumps(real("grok")), SKILL_HEAVEN_STATUS="full",
               P_MODEL=f'\n[models]\ndefault = "standin"\n[model.standin]\nmodel = "standin"\nbase_url = "{url}"\napi_key = "stand-in"\ncontext_window = 128000\n')
    env = {k: v for k, v in env.items() if k.upper() != "PATH"}; env["PATH"] = str(root / "bin") + os.pathsep + os.environ["PATH"]
    if cell["shell"]: env["GROK_SHELL"] = cell["shell"]
    put(work, cell["folder"])
    w = Watch(probe); argv = [NODE, str(REPO / "packages" / "grok-zero" / "bin" / "grok-zero.mjs"), "hello there"]
    raw = []; seen = set()
    if WIN:
        from winpty import PtyProcess
        p = PtyProcess.spawn(argv, cwd=str(work), env=env, dimensions=(40, 140)); read, write = lambda: p.read(65536), p.write
    else:
        import ptyprocess
        p = ptyprocess.PtyProcess.spawn(argv, cwd=str(work), env=env, dimensions=(40, 140)); read, write = lambda: p.read(65536).decode("utf8", "replace"), lambda s: p.write(s.encode())
    def pump():
        try:
            while True:
                s = read(); raw.append(s)
                if "\x1b[6n" in s: write("\x1b[1;1R")
        except Exception: pass
    threading.Thread(target=pump, daemon=True).start()
    end = time.time() + 75; hit = None
    while time.time() < end:
        try:
            for q in psutil.Process(p.pid).children(recursive=True):
                try: line = " ".join(q.cmdline())
                except psutil.Error: continue
                if "STATUSLINE" in line or "statusline" in line: seen.add(f"{q.exe()} :: {line}"[:400])
        except psutil.Error: pass
        if re.search(r"entropy|status line:", clean("".join(raw))) and hit is None: hit = time.time() + 4
        if hit and time.time() > hit: break
        time.sleep(0.02)
    during = [str(x.relative_to(temp)) for x in temp.glob("grok-zero-*/*")]
    time.sleep(3); write("/exit"); time.sleep(1); write("\r"); t1 = time.time()
    while time.time() < t1 + 25 and p.isalive(): time.sleep(0.2)
    left = {"ended": not p.isalive(), "exit": p.exitstatus, "after": round(time.time() - t1, 1), "session_left": [x.name for x in temp.glob("grok-zero-*")]}
    longest = max([len(str(x)) for x in temp.glob("grok-zero-*/*")] or [0])
    kill(p.pid); w.go = False; m.shutdown()
    text = clean("".join(raw)); row = sorted(set(re.findall(r"\S* entropy .{0,60}|\[status line:[^\]]*\]", text)))[:3]
    return {**{k: cell[k] for k in ("name", "shell", "folder")}, "painted": row, "session_files": during, "exit": left, "longest_path": longest, "model_requests": len(m.seen), "started": sorted(seen)[:4], **summary(w, probe), **({} if row else {"screen": text[-1500:]})}

HARNESS = """import { appendFileSync } from "node:fs";
if (process.argv[2] === "inspect") { console.log('{"skills":[]}'); process.exit(0); }
const log = (t) => appendFileSync(process.env.P_LOG, t + "\\n");
let end; const stop = (n) => process.on(n, () => { log("heard " + n); end ??= setTimeout(() => { log("shut down"); process.exit(0); }, 700); });
for (const n of ["SIGINT", "SIGHUP", "SIGBREAK", "SIGTERM"]) stop(n);
log("ready"); setInterval(() => {}, 1000);
"""
def console(cell):
    """What a launcher does when Ctrl-C is typed, or the window is closed, with a stub program that needs 0.7 s to stop."""
    root, home, work, probe, env = sandbox(cell["name"]); temp = root / "temp"; temp.mkdir(); log = root / "log.txt"
    shim(root / "bin", cell["program"], HARNESS)
    env = {k: v for k, v in env.items() if k.upper() != "PATH"}
    env.update(TEMP=str(temp), TMP=str(temp), P_LOG=str(log), PATH=str(root / "bin") + os.pathsep + os.environ["PATH"])
    from winpty import PTY
    pty = PTY(140, 40)
    line = subprocess.list2cmdline([str(REPO / "packages" / cell["door"] / "bin" / f"{cell['door']}.mjs")])
    pty.spawn(NODE, cmdline=" " + line, cwd=str(work), env="\0".join(f"{k}={v}" for k, v in env.items()) + "\0")
    pid = pty.pid; proc = psutil.Process(pid); out = ""
    end = time.time() + 40
    while time.time() < end and not (log.exists() and "ready" in log.read_text()):
        out += pty.read(4096, blocking=False) or ""; time.sleep(0.05)
    before = [x.name for x in temp.iterdir()]; kids = proc.children(recursive=True); t0 = time.time()
    if cell["how"] == "ctrl-c": pty.write("\x03")
    else: del pty
    gone = None
    while time.time() < t0 + 16:
        if cell["how"] == "ctrl-c" and pty.isalive(): out += pty.read(4096, blocking=False) or ""
        if gone is None and not proc.is_running(): gone = round(time.time() - t0, 1)
        if gone is not None and time.time() > t0 + gone + 2: break
        time.sleep(0.05)
    code = pty.get_exitstatus() if cell["how"] == "ctrl-c" else None
    left = [x.name for x in temp.iterdir()]; alive = [q.name() for q in kids if q.is_running()]
    kill(pid); [kill(q.pid) for q in kids if q.is_running()]
    return {"name": cell["name"], "session_before": before, "harness": log.read_text().split("\n") if log.exists() else None, "launcher_ended_after": gone, "exit": code, "left_in_temp": left, "still_running": alive, "out": clean(out)[-400:]}

def lookup(cell):
    """Which program node's own child_process starts for a bare name."""
    root, home, work, probe, env = sandbox(cell["name"]); w = Watch(probe)
    sub = work / "sub"; sub.mkdir(); shutil.copy(BASE / "here.exe", (sub if cell.get("sub") else work) / "git.exe"); env.update(cell["env"])
    code, out = run({"command": NODE, "args": []}, ["-e", "require('node:child_process').execFile('git',['--version'],"+("{cwd:'sub'}," if cell.get("sub") else "")+"(e,o)=>console.log(e?String(e):o))"], env, str(work))
    w.go = False
    return {"name": cell["name"], "out": out, **summary(w, probe)}

def calls(cell):
    """Which of node's own file calls end the process for a folder name outside the code page."""
    root, home, work, probe, env = sandbox(cell["name"]); res = {"name": cell["name"]}
    for word in ("plain", "Jos\u00e9", "\u65e5\u672c"):
        for call in ("fs.cpSync(d+'/from',d+'/to1',{recursive:true})", "fs.cpSync(d+'/from/f',d+'/f2')", "fs.copyFileSync(d+'/from/f',d+'/f3')", "fs.rmSync(d+'/from',{recursive:true,force:true})", "fs.mkdtempSync(d+'/x-')"):
            d = root / f"{word}-{len(res)}"; (d / "from").mkdir(parents=True); (d / "from" / "f").write_text("x")
            res[f"{word}: {call.split('(')[0]}{' dir' if 'recursive' in call else ''}"] = run({"command": NODE, "args": []}, ["-e", "const fs=require('fs'),d=process.argv[1];" + call, str(d)], env, str(work))[0]
    res["code_page"] = run({"command": "cmd.exe", "args": []}, ["/c", "chcp"], env, str(work))[1]
    return res

def agy(cell):
    """Which variable the real Antigravity CLI takes its home folder from."""
    import hashlib, urllib.request, zipfile, tarfile
    root, home, work, probe, env = sandbox(cell["name"]); a, b = root / "from-HOME", root / "from-USERPROFILE"; a.mkdir(); b.mkdir()
    man = json.loads(urllib.request.urlopen("https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/windows_amd64.json").read())
    blob = urllib.request.urlopen(man["url"]).read(); assert hashlib.sha512(blob).hexdigest() == man["sha512"]
    pkg = root / "pkg"; pkg.mkdir(); f = pkg / man["url"].split("/")[-1]; f.write_bytes(blob)
    if zipfile.is_zipfile(f): zipfile.ZipFile(f).extractall(pkg)
    elif f.name.endswith(("gz", "tgz")): tarfile.open(f).extractall(pkg, filter="data")
    exe = next(iter([x for x in pkg.rglob("*.exe")]), f)
    env.update(HOME=str(a), USERPROFILE=str(b), APPDATA=str(root / "appdata"), LOCALAPPDATA=str(root / "local"))
    res = {"name": cell["name"], "exe": exe.name, "manifest_version": man.get("version")}
    for args in (["--version"], ["plugin", "list"]): res[" ".join(args)] = run({"command": str(exe), "args": []}, args, env, str(work), 60)
    for d in (root / "appdata", root / "local"): d.mkdir(exist_ok=True)
    for d in (a, b, root / "appdata", root / "local"): res[d.name] = [str(x.relative_to(d)) for x in d.rglob("*")][:12]
    return res

def main():
    BASE.mkdir(parents=True, exist_ok=True)
    (BASE / "with space").mkdir(exist_ok=True)
    if WIN:
        csc = r"C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
        subprocess.run([csc, "/nologo", f"/out:{BASE / 'here.exe'}", str(HERE / "here.cs")], check=True)
        shutil.copy(NODE, BASE / "with space" / "node.exe")
        for f in (BASE / "with space" / "line.cmd", BASE / "line.cmd"): f.write_text('@"%P_NODE%" "%P_SCRIPT%"\r\n')
    cells = json.loads((HERE / "cells.json").read_text())
    sp, nsp = str(BASE / "with space"), str(BASE)
    esc = lambda s: s.replace("\\", "\\\\")
    sysr = os.environ.get("SystemRoot", r"C:\Windows")
    js = '-e "import(process.env.GROK_ZERO_STATUSLINE)"'
    commands = {"bare": f"node {js}", "quoted-node": f'"{sp}\\node.exe" {js}', "escaped-node": f"{esc(NODE)} {js}", "cmd-double": f'{esc(sysr)}\\\\System32\\\\cmd.exe //d //c "%P_LINE%"',
                "cmd-single": f'{esc(sysr)}\\\\System32\\\\cmd.exe /d /c "%P_LINE%"', "batch-quoted": f'"{sp}\\line.cmd"', "batch-raw": f"{sp}\\line.cmd", "batch-plain": f"{nsp}\\line.cmd"}
    todo = []
    for c in cells["tui"]:
        for cmd in c["commands"]:
            for sh in c["shells"]:
                for pl in c["folder"]:
                    for rep in range(c["repeat"]):
                        e = {"MSYSTEM": "MINGW64", "SHELL": "/usr/bin/bash"} if sh == "gitbash-terminal" else {}
                        s = "" if sh in ("auto", "gitbash-terminal") else sh
                        todo.append((tui, {"name": f"tui-{cmd}-{sh}-{pl or 'none'}-{rep}", "shell": s, "command": commands[cmd], "folder": pl, "env": e}))
    for c in cells["mcp"]:
        for pl in c["folder"]:
            for rep in range(c["repeat"]): todo.append((mcp, {"name": f"mcp-{c['harness']}-{c['route']}-{pl or 'none'}-{rep}", "harness": c["harness"], "route": c["route"], "folder": pl}))
    for kind, fn in (("door", door), ("console", console), ("lookup", lookup), ("agy", agy), ("calls", calls)): todo += [(fn, c) for c in cells.get(kind, [])]
    only = os.environ.get("ONLY")
    if only: todo = [t for t in todo if re.search(only, t[1]["name"])]
    lock = threading.Lock(); done = []
    def one(t):
        try: r = t[0](t[1])
        except Exception as e:
            import traceback; r = {"name": t[1]["name"], "error": traceback.format_exc()[-900:]}
        kill_left = BASE / t[1]["name"]
        for _ in range(5):
            shutil.rmtree(kill_left, ignore_errors=True)
            if not kill_left.exists(): break
            time.sleep(0.5)
        with lock:
            done.append(r); print("RESULT " + json.dumps(r, ensure_ascii=True), flush=True)
        return r
    if todo: one(todo.pop(0))
    with concurrent.futures.ThreadPoolExecutor(int(os.environ.get("JOBS", "3"))) as ex: list(ex.map(one, todo))
    print("\nSUMMARY")
    for r in sorted(done, key=lambda r: r["name"]): print(r["name"].ljust(48), r.get("painted", ""), r.get("kinds"), "node.cmd ran" if r.get("here_cmd") else "", r.get("exit", ""), "ERROR" if r.get("error") else "")
main()
