#!/usr/bin/env python3
"""Fits what moves Zero, Heaven and Ultra v7 to their new paintings.

    python scripts/assets/lucy-v7-fit-parts.py <lucy-3d checkout> <out folder> [flow] [lids] [eyes] [wings] [relief=<folder of the .onnx models>]

The generators are the ones that made v6 and stay in the private source repository (gaia-research/lucy-3d at ba54ef6):
film/flow.py, film/relief.py, film/blink.py, film/glass.py. Nothing of them is copied here. This file holds what was read
off the new paintings (scripts/assets/lucy-v7-fit.json, "moves", in px of the selected master) and how the painted lids
and the close-up were carried over. No picture is generated.

lids    Heaven: v6's painted shut lids, registered onto the new face and matched to its skin.
        Ultra: her own closed left eye, mirrored onto the open one, the tear taken out.
eyes    the approved close-up, with the change of colour that the repaint made to her face, measured pixel on pixel.
wings   the site's own wing drawings, held square behind her new, upright back. Heaven's and Hell's are not touched.
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
WB = ROOT / "packages/site/assets/workbench/lucy"
FILES = {"zero": WB / "GEN-V7-ZERO-B/selected/matte-audited.png", "heaven": WB / "GEN-V7-HEAVEN-B/selected/matte-audited.png", "ultra": WB / "GEN-V7-ULTRA-C/selected/figure-audited.png"}
FIT = json.loads((ROOT / "scripts/assets/lucy-v7-fit.json").read_text())
private, out = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
want = sys.argv[3:]
sys.path.insert(0, str(private / "film"))


def read(p):
    return cv2.imread(str(p), cv2.IMREAD_UNCHANGED).astype(np.float32) / 255


def enlarged(state, k):
    im = read(FILES[state])
    return cv2.resize(im[..., :3] * im[..., 3:], None, fx=k, fy=k, interpolation=cv2.INTER_CUBIC).clip(0, 1)


def flows():
    import flow

    for state, f in FIT.items():
        im = cv2.imread(str(FILES[state]), cv2.IMREAD_UNCHANGED)
        img, told = flow.flow(im[..., :3], im[..., 3].astype(np.float32) / 255, f["moves"])
        cv2.imwrite(str(out / f"lucy-{state}-flow.webp"), img[..., ::-1], [cv2.IMWRITE_WEBP_QUALITY, 101])
        assert all(told[k] == f["parts"]["flow"][k] for k in ("amp", "waves")), (state, told)


def oval(h, w, edge=0.80):
    y, x = np.mgrid[0:h, 0:w]
    return np.clip((1 - np.hypot((x - w / 2 + 0.5) / (w / 2), (y - h / 2 + 0.5) / (h / 2))) / (1 - edge), 0, 1).astype(np.float32)


def lids():
    import flow

    brightest = lambda q: q[..., :3].max(-1)  # noqa: E731
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        (root / "keys/patches").mkdir(parents=True)

        def save(name, box, img):
            p = root / "keys/patches" / name
            cv2.imwrite(f"{p}.png", (img.clip(0, 1) * 255).round().astype(np.uint8))
            Path(f"{p}.json").write_text(json.dumps(dict(box=[int(v) for v in box])))

        # Heaven, at the size of the v6 key
        new, old = enlarged("heaven", 2480 / 1085), read(private / "v6/platinum/keys/heaven.png")[..., :3]
        cv2.imwrite(str(root / "keys/heaven.png"), (new * 255).astype(np.uint8))
        grey = lambda m: cv2.GaussianBlur(cv2.cvtColor(m.astype(np.float32), cv2.COLOR_BGR2GRAY), (0, 0), 2)  # noqa: E731
        for eye in ("left", "right"):
            patch = private / f"v6/platinum/keys/patches/heaven-{eye}-shut"
            x0, y0, x1, y1 = json.loads(Path(f"{patch}.json").read_text())["box"]
            t, m = grey(old[y0 - 10 : y1 + 10, x0 - 10 : x1 + 10]), 60
            at = cv2.minMaxLoc(cv2.matchTemplate(grey(new[y0 - 10 - m : y1 + 10 + m, x0 - 10 - m : x1 + 10 + m]), t, cv2.TM_CCOEFF_NORMED))[3]
            big, M = 40, np.float32([[1, 0, at[0] - m], [0, 1, at[1] - m]])
            cc, M = cv2.findTransformECC(grey(old[y0 - big : y1 + big, x0 - big : x1 + big]), grey(new[y0 - big : y1 + big, x0 - big : x1 + big]), M, cv2.MOTION_AFFINE, (3, 200, 1e-6), None, 5)
            if cc < 0.85:
                raise SystemExit(f"heaven {eye}: the faces do not register ({cc:.2f})")
            shut = read(f"{patch}.png")
            h, w = shut.shape[:2]
            c = np.array([w / 2, h / 2])
            mid = M[:, :2] @ (c + big) + M[:, 2] - big
            nx, ny = int(round(x0 + mid[0] - w / 2)), int(round(y0 + mid[1] - h / 2))
            B = np.hstack([M[:, :2], (c - M[:, :2] @ c)[:, None]]).astype(np.float32)
            shut = cv2.warpAffine(shut, B, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
            crop, a = new[ny : ny + h, nx : nx + w], oval(h, w) * np.minimum(1, shut[..., 3])
            skin = (a > 0.3) & (brightest(shut) > 0.72) & (brightest(crop) > 0.72) & (np.ptp(crop[..., :3], axis=-1) < 0.3)
            tone = np.median(crop[skin], 0)
            hue = shut[..., :3] + (tone - np.median(shut[skin][:, :3], 0)) * np.clip(brightest(shut) / 0.8, 0, 1)[..., None]
            # the light on the lid keeps the rose of the new skin
            hue[..., 0] += np.maximum(0, hue[..., 2] + (tone[0] - tone[2]) - 0.015 - hue[..., 0]) * np.clip((brightest(hue) - 0.62) / 0.2, 0, 1)
            box = (nx, ny, nx + w, ny + h)
            save(f"heaven-{eye}-open", box, np.dstack([crop, a]))
            save(f"heaven-{eye}-shut", box, np.dstack([hue.clip(0, 1), a]))

        # Ultra, three times the size of the master
        k = 3
        u = enlarged("ultra", k)
        cv2.imwrite(str(root / "keys/ultra.png"), (u * 255).astype(np.uint8))
        w, h = 58 * k, 50 * k
        cut = lambda x, y: u[int(y * k - h / 2) : int(y * k - h / 2) + h, int(x * k - w / 2) : int(x * k - w / 2) + w].copy()  # noqa: E731
        shut, opened = cut(562.0, 316.0), cut(492.0, 316.5)
        red = (shut[..., 2] - shut[..., 1] > 0.36) & (shut[..., 2] > 0.55)
        tear = cv2.dilate((red & (np.mgrid[0:h, 0:w][0] > h / 2 + 3.5 * k)).astype(np.uint8), np.ones((9, 9)))
        shut = cv2.inpaint((shut * 255).astype(np.uint8), tear, 9, cv2.INPAINT_TELEA).astype(np.float32)[:, ::-1] / 255
        a = oval(h, w, 0.78)
        skin = (a > 0.2) & (brightest(shut) > 0.7) & (brightest(opened) > 0.7) & (np.ptp(opened, axis=-1) < 0.28)
        shut = np.clip(shut + np.median(opened[skin], 0) - np.median(shut[skin], 0), 0, 1)
        x, y = int(492.0 * k - w / 2), int(316.5 * k - h / 2)
        save("ultra-right-open", (x, y, x + w, y + h), np.dstack([opened, a]))
        save("ultra-right-shut", (x, y, x + w, y + h), np.dstack([shut, a]))

        for state in ("heaven", "ultra"):
            img, told = flow.lids(root, state, dict(file=f"keys/{state}.png", lids={}), 2160)
            Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGRA2RGBA)).save(out / f"lucy-{state}-lids.webp", quality=88, alpha_quality=92, method=6)
            assert told == FIT[state]["parts"]["lids"], (state, told)


def eyes():
    new = cv2.cvtColor((enlarged("heaven", 2480 / 1085) * 255).astype(np.uint8), cv2.COLOR_BGR2RGB).astype(np.float32) / 255
    old = cv2.cvtColor(read(private / "v6/platinum/keys/heaven.png")[..., :3], cv2.COLOR_BGR2RGB)
    x0, x1, y0, y1 = 1330, 1700, 660, 990
    grey = lambda m: cv2.GaussianBlur(cv2.cvtColor(m, cv2.COLOR_RGB2GRAY), (0, 0), 4)  # noqa: E731
    was = old[y0:y1, x0:x1]
    cc, M = cv2.findTransformECC(grey(was), grey(new[y0:y1, x0:x1]), np.float32([[1, 0, 0], [0, 1, 7]]), cv2.MOTION_AFFINE, (3, 200, 1e-6), None, 5)
    if cc < 0.9:
        raise SystemExit(f"the faces do not register ({cc:.2f})")
    now = cv2.warpAffine(new[y0:y1, x0:x1], M, (x1 - x0, y1 - y0), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)
    soft = lambda m: cv2.GaussianBlur(m, (0, 0), 3)[::3, ::3].reshape(-1, 3)  # noqa: E731
    X, Y = soft(was), soft(now)
    same = np.abs(X - Y).max(1) < 0.35  # what was recoloured, not what was moved
    X, Y = X[same], Y[same]
    f = lambda c: np.concatenate([np.ones((len(c), 1)), c, c**2, c[:, :1] * c[:, 1:2], c[:, 1:2] * c[:, 2:], c[:, :1] * c[:, 2:]], 1)  # noqa: E731
    w = np.ones(len(X))
    for _ in range(4):
        A = f(X) * w[:, None]
        C = np.linalg.solve(A.T @ A + np.eye(10) * len(X) * 2e-3, A.T @ ((Y - X) * w[:, None]))
        w = 0.03 / np.maximum(np.abs(f(X) @ C - (Y - X)).max(1), 0.03)
    plate = np.asarray(Image.open(private / "v6/platinum/keys/heaven-eyes.webp").convert("RGB")).astype(np.float32) / 255
    P = plate.reshape(-1, 3)
    Image.fromarray(((P + f(P) @ C).clip(0, 1).reshape(plate.shape) * 255 + 0.5).astype(np.uint8)).save(out / "lucy-heaven-eyes.webp", quality=90, method=6)


def wings():
    import glass
    import take_pack

    hold = FIT["ultra"]["wings"]
    glass.RESTS["ultra"] = (tuple(hold["back"]), (0, 0, 0, 1.0))
    glass.LEVEL["ultra"] = 0.0
    glass.CROWN = dict(torn=0.0, whole=1.0, **hold["held"])
    glass.Air.AT["ultra"] = [tuple(p) for p in hold["air"]]
    raw = subprocess.run(["git", "show", "origin/main:packages/site/src/front/pack-v6/glass-ultra.fpk"], cwd=ROOT, check=True, capture_output=True).stdout
    head = json.loads(raw[8 : 8 + int.from_bytes(raw[4:8], "little")])
    W, air, hz = glass.Wings(), glass.Air(), head["hz"]
    r = np.arange(int(glass.LOOP * hz)) / hz
    P, Q, L, w = glass.rest_wings(W, "ultra", r)
    a, b = air.rest("ultra", r)
    spread = lambda v, n: np.broadcast_to(v, (len(r), n))  # noqa: E731
    P, Q = np.concatenate([P, a], 1), np.concatenate([np.broadcast_to(Q, (len(r), W.n, 4)), b], 1)
    L, w = np.concatenate([spread(L, W.n), spread(air.L, 8)], 1), np.concatenate([spread(w, W.n), spread(air.W, 8)], 1)
    assert len(head["pieces"]) == P.shape[1]
    with tempfile.TemporaryDirectory() as tmp:
        glass.write(Path(tmp) / "u.bin", head["pieces"], P, Q, L, w, hz=hz, panes=W.panes, note=head.get("note", ""))
        take_pack.glass(Path(tmp) / "u.bin", out / "glass-ultra.fpk")


out.mkdir(parents=True, exist_ok=True)
for name, run in (("flow", flows), ("lids", lids), ("eyes", eyes), ("wings", wings)):
    if name in want:
        run()
for m in (Path(v[7:]) for v in want if v.startswith("relief=")):
    for state, file in FILES.items():
        subprocess.run([sys.executable, "relief.py", m / "metric3d_vit_large.onnx", m / "depth_anything_v2_small.onnx", file, out / f"lucy-{state}-relief.webp"], check=True, cwd=private / "film")
