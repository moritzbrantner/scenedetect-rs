#!/usr/bin/env python3
"""Draws the sample clip offered in the browser workbench.

Every picture is drawn here, so the clip has no third-party footage and carries
the repository's MIT licence. The output is committed; run this only when the
clip should change. Needs Pillow and an ffmpeg with libvpx-vp9.

Shots (24 pictures per second, 640x360, 25 s):
   0.0  hills by day
   5.0  city at night          hard cut
   9.0  sea with a boat        hard cut
  13.0  the same sea, closer   mild cut: just under the default Content threshold
  16.5  the hills again        hard cut
  20.0  fade to black, then the desert fades in at 21.0
"""
from __future__ import annotations

import math
import random
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw

ROOT_DIR = Path(__file__).resolve().parents[1]
OUT = ROOT_DIR / "site" / "assets" / "sample-clip.webm"
WIDTH, HEIGHT, FPS, SECONDS = 640, 360, 24, 25

rng = random.Random(7)
BUILDINGS = [(x, rng.randint(110, 250), rng.randint(38, 62)) for x in range(-10, 660, 52)]
WINDOWS = {(b, r, c): rng.random() < 0.55 for b in range(20) for r in range(14) for c in range(4)}
STARS = [(rng.randint(0, 640), rng.randint(0, 150)) for _ in range(60)]


def sky(draw: ImageDraw.ImageDraw, top: tuple, bottom: tuple, until: int = HEIGHT) -> None:
    for y in range(until):
        k = y / until
        draw.line([(0, y), (WIDTH, y)], fill=tuple(round(a + (b - a) * k) for a, b in zip(top, bottom)))


def ridge(draw, base: float, height: float, wave: float, shift: float, color: tuple) -> None:
    points = [(x, base - height * math.sin((x + shift) / wave)) for x in range(0, WIDTH + 8, 8)]
    draw.polygon([(0, HEIGHT), *points, (WIDTH, HEIGHT)], fill=color)


def cloud(draw, x: float, y: float, size: float, color: tuple) -> None:
    for dx, dy, r in ((0, 0, 1), (0.9, -0.35, 1.2), (1.9, 0, 1), (0.95, 0.2, 1)):
        cx, cy, rr = x + dx * size, y + dy * size, r * size
        draw.ellipse([cx - rr, cy - rr * 0.7, cx + rr, cy + rr * 0.7], fill=color)


def hills(draw, t: float) -> None:
    sky(draw, (92, 170, 226), (214, 236, 240))
    draw.ellipse([470, 40, 540, 110], fill=(255, 221, 120))
    cloud(draw, 90 + t * 12, 80, 24, (250, 252, 252))
    cloud(draw, 330 + t * 8, 120, 18, (240, 247, 250))
    ridge(draw, 235, 34, 95, 40, (120, 168, 122))
    ridge(draw, 285, 26, 70, 190, (78, 138, 84))
    for x in (90, 128, 420, 520):
        draw.rectangle([x - 4, 262, x + 4, 300], fill=(104, 74, 52))
        draw.polygon([(x - 26, 275), (x, 205), (x + 26, 275)], fill=(44, 98, 66))


def city(draw, t: float) -> None:
    sky(draw, (14, 18, 44), (52, 46, 92))
    for x, y in STARS:
        draw.point((x, y), fill=(230, 230, 250))
    draw.ellipse([90, 36, 136, 82], fill=(238, 236, 214))
    for b, (x, h, w) in enumerate(BUILDINGS):
        top = 310 - h
        draw.rectangle([x, top, x + w, 320], fill=(24, 26, 48))
        for r in range((h - 14) // 18):
            for c in range((w - 8) // 13):
                if WINDOWS.get((b, r, c)):
                    wx, wy = x + 7 + c * 13, top + 9 + r * 18
                    draw.rectangle([wx, wy, wx + 6, wy + 9], fill=(250, 206, 110))
    draw.rectangle([0, 318, WIDTH, HEIGHT], fill=(34, 34, 44))
    car = -60 + t * 120
    draw.rounded_rectangle([car, 324, car + 70, 344], 7, fill=(196, 62, 58))
    draw.rounded_rectangle([car + 14, 312, car + 52, 328], 6, fill=(150, 44, 44))


def sea(draw, t: float, close: bool) -> None:
    if close:
        sky(draw, (226, 120, 100), (248, 190, 140), 190)
    else:
        sky(draw, (244, 170, 118), (252, 222, 170), 190)
    line = 150 if close else 190
    draw.rectangle([0, line, WIDTH, HEIGHT], fill=(38, 84, 112) if close else (44, 104, 128))
    for row in range(8):
        y = line + 14 + row * 24
        for x in range(-40, WIDTH, 80):
            px = x + (row % 2) * 40 + (t * 14) % 80
            draw.line([(px, y), (px + 26, y)], fill=(108, 160, 176), width=2)
    s = 1.75 if close else 0.8
    cx, cy = (330 if close else 250) + t * 9, (255 if close else 215) + 3 * math.sin(t * 2.2)
    draw.polygon([(cx - 70 * s, cy), (cx + 70 * s, cy), (cx + 48 * s, cy + 26 * s), (cx - 48 * s, cy + 26 * s)], fill=(120, 58, 44))
    draw.line([(cx, cy), (cx, cy - 105 * s)], fill=(70, 46, 38), width=max(2, round(4 * s)))
    draw.polygon([(cx + 5, cy - 102 * s), (cx + 5, cy - 10 * s), (cx + 58 * s, cy - 10 * s)], fill=(248, 244, 232))
    draw.polygon([(cx - 5, cy - 88 * s), (cx - 5, cy - 10 * s), (cx - 42 * s, cy - 10 * s)], fill=(222, 214, 198))


def desert(draw, t: float) -> None:
    sky(draw, (250, 196, 120), (252, 232, 190))
    draw.ellipse([110, 60, 170, 120], fill=(255, 246, 214))
    ridge(draw, 240, 30, 120, 300 + t * 6, (226, 164, 96))
    ridge(draw, 300, 24, 90, 60 + t * 10, (202, 132, 72))
    for x, h in ((430, 110), (520, 70)):
        draw.rounded_rectangle([x - 9, 306 - h, x + 9, 310], 9, fill=(70, 122, 78))
        draw.rounded_rectangle([x - 34, 306 - h * 0.7, x - 22, 306 - h * 0.35], 6, fill=(70, 122, 78))
        draw.rectangle([x - 30, 300 - h * 0.35, x, 306 - h * 0.35 + 4], fill=(70, 122, 78))


def picture(t: float) -> Image.Image:
    image = Image.new("RGB", (WIDTH, HEIGHT))
    draw = ImageDraw.Draw(image)
    light = 1.0
    if t < 5:
        hills(draw, t)
    elif t < 9:
        city(draw, t - 5)
    elif t < 13:
        sea(draw, t - 9, close=False)
    elif t < 16.5:
        sea(draw, t - 9, close=True)
    elif t < 21:
        hills(draw, t - 16.5)
        light = min(1.0, max(0.0, (20.9 - t) / 0.9))
    else:
        desert(draw, t - 21)
        light = min(1.0, max(0.0, (t - 21.1) / 0.9))
    return image if light >= 1 else image.point([round(v * light) for v in range(256)] * 3)


def main() -> None:
    encoder = subprocess.Popen(
        ["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{WIDTH}x{HEIGHT}",
         "-r", str(FPS), "-i", "-", "-pix_fmt", "yuv420p", "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "36",
         "-g", "24", "-threads", "1", "-fflags", "+bitexact", "-flags:v", "+bitexact", "-map_metadata", "-1", str(OUT)],
        stdin=subprocess.PIPE,
    )
    assert encoder.stdin is not None
    for index in range(FPS * SECONDS):
        encoder.stdin.write(picture(index / FPS).tobytes())
    encoder.stdin.close()
    if encoder.wait() != 0:
        raise SystemExit("ffmpeg failed")
    print(f"{OUT.relative_to(ROOT_DIR)} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
