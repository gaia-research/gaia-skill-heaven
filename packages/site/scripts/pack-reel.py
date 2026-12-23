#!/usr/bin/env python3
"""Pack footage shot on black into a reel the stage can play in both directions.

    python3 scripts/pack-reel.py <colour.mp4> <matte.mp4 or -> <out.fpk> [--width 1080] [--crf 23]
            [--from 0] [--to -1] [--fallback out.mp4]

With - instead of a matte the footage fills the whole picture by itself, as a close-up does. Otherwise
colour and matte must have the same number of frames. Each picture of the reel is
the colour frame with its matte, at half size, in the lower left corner below it.
The stream is H.264 without B-frames and with a key frame every five frames, so any
frame is at most four decodes away and nothing arrives out of order.

Layout of the file: "FPK1", header length (u32, little endian), JSON header, then the
encoded frames back to back. See src/front/stage/reel.ts for the player.
"""
import argparse
import base64
import json
import struct
import subprocess
import tempfile
from pathlib import Path

GOP = 5


def probe(path, entries):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", entries, "-of", "json", str(path)],
        capture_output=True, text=True, check=True,
    ).stdout
    return json.loads(out)


def even(x):
    return int(round(x / 2)) * 2


def box(raw, name):
    i = raw.find(name)
    size = struct.unpack(">I", raw[i - 4 : i])[0]
    return raw[i + 4 : i - 4 + size]


def pack(mp4, out, split, matte):
    raw = Path(mp4).read_bytes()
    p = probe(mp4, "stream=width,height,r_frame_rate:packet=pos,size,flags,pts")
    st, packets = p["streams"][0], p["packets"]
    pts = [int(q["pts"]) for q in packets]
    keys = [i for i, q in enumerate(packets) if "K" in q["flags"]]
    if pts != sorted(pts):
        raise SystemExit("frames are out of order: encode without B-frames")
    if keys != list(range(0, len(packets), GOP)):
        raise SystemExit("key frames are not regular")
    config = box(raw, b"avcC")
    num, den = map(int, st["r_frame_rate"].split("/"))
    head = {
        "codec": "avc1." + config[1:4].hex().upper(),
        "w": st["width"], "h": st["height"], "fps": num / den, "n": len(packets), "gop": GOP,
        "desc": base64.b64encode(config).decode(),
        "split": round(split, 6), "matte": [round(m, 6) for m in matte],
        "sizes": [int(q["size"]) for q in packets],
    }
    text = json.dumps(head, separators=(",", ":")).encode()
    body = b"".join(raw[int(q["pos"]) : int(q["pos"]) + int(q["size"])] for q in packets)
    Path(out).write_bytes(b"FPK1" + struct.pack("<I", len(text)) + text + body)
    return head


def main():
    a = argparse.ArgumentParser()
    a.add_argument("colour")
    a.add_argument("matte")
    a.add_argument("out")
    a.add_argument("--width", type=int, default=1080)
    a.add_argument("--crf", type=int, default=23)
    a.add_argument("--from", dest="first", type=int, default=0)
    a.add_argument("--to", dest="last", type=int, default=-1, help="last frame, inclusive")
    a.add_argument("--fallback", help="also keep the plain MP4")
    a = a.parse_args()

    st = probe(a.colour, "stream=width,height,r_frame_rate")["streams"][0]
    w = even(a.width)
    h = even(w * st["height"] / st["width"])
    mw, mh = even(w / 2), even(h / 2)
    total = h + mh
    fps = st["r_frame_rate"]
    # both inputs onto one clock, frame by frame: containers disagree about time stamps
    cut = f"select='between(n,{a.first},{a.last if a.last >= 0 else 10**9})',settb=1/90000,setpts=N*90000/({fps}),fps={fps}"
    plain = a.matte == "-"
    out_as = "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709[v]"
    graph = f"[0:v]{cut},scale={w}:{h}:flags=lanczos,{out_as}" if plain else (
        f"[0:v]{cut},scale={w}:{h}:flags=lanczos,format=gbrp[c];"
        f"[1:v]{cut},scale={mw}:{mh}:flags=lanczos,format=gray,format=gbrp,pad={w}:{mh}:0:0:black[m];"
        f"[c][m]vstack=shortest=1,{out_as}"
    )
    with tempfile.TemporaryDirectory() as tmp:
        mp4 = Path(a.fallback) if a.fallback else Path(tmp) / "reel.mp4"
        subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-i", a.colour, *([] if plain else ["-i", a.matte]), "-filter_complex", graph, "-map", "[v]", "-an",
             "-c:v", "libx264", "-preset", "slow", "-profile:v", "high", "-bf", "0", "-sc_threshold", "0",
             "-g", str(GOP), "-keyint_min", str(GOP), "-crf", str(a.crf), "-movflags", "+faststart", str(mp4)],
            check=True,
        )
        head = pack(mp4, a.out, 1, (1, 1)) if plain else pack(mp4, a.out, h / total, (mw / w, mh / total))
    print(f"{Path(a.out).name}: {head['n']} frames, {head['w']}x{head['h']}, {head['codec']}, {Path(a.out).stat().st_size / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
