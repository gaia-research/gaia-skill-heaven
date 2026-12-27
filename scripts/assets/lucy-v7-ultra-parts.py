#!/usr/bin/env python3
"""Ultra v7: what the stage needs beside her painting, from approved pictures only.

    python scripts/assets/lucy-v7-ultra-parts.py <folder with a/ b/ c/ aura.png> <out folder>

lucy-ultra-aura.webp   the three approved auras (A Ember Veil, B Solar Bloom, C Golden Tempest), one above the other,
                       laid on black: light is added to the picture, so it needs no alpha of its own.
lucy-ultra-limbs.webp  one channel: 1 where a pixel belongs to an arm or the sword in its hand. The stage turns those
                       about her shoulder, elbow and wrist. With no turn, painting x mask + painting x (1 - mask) is the
                       painting. The arms hang free of her body, so nothing has to be invented behind them.
"""
import sys
from pathlib import Path
import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
FIGURE = ROOT / "packages/site/assets/workbench/lucy/GEN-V7-ULTRA-C/selected/figure-audited.png"
W, H = 1056, 1489
# the painted smoke begins 535 px down: the crown above it belongs to the glass
TOP = 520
WIDE = 760
# px of the painting. Her right arm is the one on the left of the picture.
RIGHT = [(430, 420), (446, 436), (455, 470), (456, 500), (451, 527), (440, 546), (425, 562), (404, 588), (392, 612), (360, 634), (346, 652), (318, 662), (304, 700), (303, 760), (300, 830), (262, 960), (180, 1489), (0, 1489), (0, 540), (236, 540), (330, 500), (384, 462), (402, 455)]
LEFT = [(633, 420), (618, 436), (611, 470), (611, 500), (616, 524), (628, 552), (638, 572), (646, 604), (650, 626), (690, 646), (704, 668), (738, 676), (741, 700), (747, 722), (760, 746), (776, 780), (792, 830), (812, 960), (890, 1489), (1056, 1489), (1056, 540), (800, 540), (720, 520), (668, 470), (650, 455)]


def aura(folder):
    k = WIDE / W
    rows = []
    for name in "abc":
        found = sorted(Path(folder, name).rglob("aura.png"))
        im = np.asarray(Image.open(found[0]).convert("RGBA")).astype(np.float32) / 255
        if im.shape[:2] != (H, W):
            raise SystemExit(f"{found[0]}: {im.shape}, expected {(H, W)}")
        if (im[:TOP, :, 3] > 0.02).any():
            raise SystemExit(f"{name}: smoke in the glass reserve")
        light = im[..., :3] * im[..., 3:]
        # the source ran off its canvas on both sides: it thins out there instead of ending in a line
        x = np.arange(W, dtype=np.float32)
        side = np.clip(np.minimum(x, W - 1 - x) / 46, 0, 1)
        y = np.arange(H, dtype=np.float32)
        foot = np.clip((H - 1 - y) / 46, 0, 1)
        light *= (side * side * (3 - 2 * side))[None, :, None] * (foot * foot * (3 - 2 * foot))[:, None, None]
        rows.append(cv2.resize(light[TOP:], (WIDE, round((H - TOP) * k)), interpolation=cv2.INTER_AREA))
    return np.vstack(rows)


def limbs():
    m = np.zeros((H, W), np.uint8)
    for p in (RIGHT, LEFT):
        cv2.fillPoly(m, [np.array(p, np.int32)], 255, cv2.LINE_AA)
    return cv2.resize(m, (W // 2, round(H / 2)), interpolation=cv2.INTER_AREA)


if __name__ == "__main__":
    out = Path(sys.argv[2])
    a = (aura(sys.argv[1]).clip(0, 1) * 255 + 0.5).astype(np.uint8)
    Image.fromarray(a, "RGB").save(out / "lucy-ultra-aura.webp", quality=80, method=6)
    m = limbs()
    Image.fromarray(np.dstack([m] * 3), "RGB").save(out / "lucy-ultra-limbs.webp", lossless=True, quality=100, method=6)
    for f in ("lucy-ultra-aura.webp", "lucy-ultra-limbs.webp"):
        im = Image.open(out / f)
        print(f, im.size, (out / f).stat().st_size)
