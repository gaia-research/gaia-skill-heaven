#!/usr/bin/env python3
"""Puts Zero, Heaven and Ultra v7 into the pack the front page loads, and writes the true size of every file.

    python scripts/assets/lucy-v7-pack.py <folder of the small parts> [--draft] [--only=zero,ultra]

The paintings come from the overkill export and are refused without its passing report. `--draft` takes a plain resize
instead, to work on the stage while an export runs; never commit that. Hell is not read, written or renamed: its files
and its lines in the index stay as they are, byte for byte.
"""
import json
import re
import shutil
import sys
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
PACK = ROOT / "packages/site/src/front/pack-v6"
WB = ROOT / "packages/site/assets/workbench/lucy"
FIT = json.loads((ROOT / "scripts/assets/lucy-v7-fit.json").read_text())
SOURCE = {"zero": "GEN-V7-ZERO-B/selected/matte-audited.png", "heaven": "GEN-V7-HEAVEN-B/selected/matte-audited.png", "ultra": "GEN-V7-ULTRA-C/selected/figure-audited.png"}
SIZE = {"zero": ((1617, 2160), (1078, 1440)), "heaven": ((1617, 2160), (1078, 1440)), "ultra": ((1531, 2160), (1020, 1440))}

parts, draft = Path(sys.argv[1]), "--draft" in sys.argv
only = next((a[7:].split(",") for a in sys.argv if a.startswith("--only=")), list(SOURCE))
index = (PACK / "index.ts").read_text()


def size(name):
    return (PACK / name).stat().st_size


for state, source in SOURCE.items():
    if state not in only:
        continue
    done = WB / source.split("/")[0] / "overkill"
    for tag, kind, wanted in (("", "large", SIZE[state][0]), ("-s", "small", SIZE[state][1])):
        name = f"lucy-{state}{tag}.webp"
        if draft:
            Image.open(WB / source).resize(wanted, Image.Resampling.LANCZOS).save(PACK / name, quality=88, method=2)
        else:
            report = json.loads((done / f"{kind}-report.json").read_text())
            if not all(report["checks"].values()) or tuple(report["dimensions"]) != wanted:
                raise SystemExit(f"{name}: export has not passed")
            shutil.copy(done / name, PACK / name)
    f = FIT[state]
    line = {k: v for k, v in f["place"].items()}
    body = ", ".join(f"{k}: {json.dumps(v)}" for k, v in line.items())
    ident = lambda n: n.replace("-", "_").replace(".", "_")  # noqa: E731
    told = [f"src: {ident(f'lucy-{state}.webp')}, bytes: {size(f'lucy-{state}.webp')}"]
    names = [f"lucy-{state}.webp"]
    for part, more in f["parts"].items():
        name = f"lucy-{state}-{part}.webp"
        if (parts / name).exists():
            shutil.copy(parts / name, PACK / name)
        names.append(name)
        extra = "".join(f", {k}: {json.dumps(v)}" for k, v in more.items())
        told.append(f"{part}: {{ src: {ident(name)}, bytes: {size(name)}{extra} }}")
    row = f"    {state}: {{ {', '.join([told[0], *told[1:], body, 'sway: []'])} }},"
    index, n = re.subn(rf"^    {state}: \{{ src: \w+, bytes: \d+, .*$", lambda _: row, index, count=1, flags=re.M)
    assert n == 1, state
    index, n = re.subn(rf"^    {state}: \{{ src: \w+_s_webp, bytes: \d+ \}},$", lambda _: f"    {state}: {{ src: {ident(f'lucy-{state}-s.webp')}, bytes: {size(f'lucy-{state}-s.webp')} }},", index, count=1, flags=re.M)
    assert n == 1, state
    names.append(f"lucy-{state}-s.webp")
    index = re.sub(rf"^import lucy_{state}_\w+ from .*\n", "", index, flags=re.M)
    index = index.replace("import glass_heaven_fpk", "".join(f"import {ident(n)} from './{n}'\n" for n in names) + "import glass_heaven_fpk", 1)

if (parts / "glass-ultra.fpk").exists():
    shutil.copy(parts / "glass-ultra.fpk", PACK / "glass-ultra.fpk")
index = re.sub(r"ultra: \{ src: glass_ultra_fpk, bytes: \d+ \}", f"ultra: {{ src: glass_ultra_fpk, bytes: {size('glass-ultra.fpk')} }}", index)
(PACK / "index.ts").write_text(index)
print(sum(f.stat().st_size for f in PACK.glob("*") if f.is_file()), "bytes in the pack")
