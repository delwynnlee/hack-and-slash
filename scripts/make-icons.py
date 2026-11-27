#!/usr/bin/env python3
"""Generate the PWA / Home-Screen icons for Hollow Covenant (Python 3 + Pillow only).

Draws the Covenant sigil (a broken seal ring pierced by a vertical blade, gold on near-black with a
soft ember glow) with the same geometry as src/ui/widgets/sigil.ts, supersampled 4x and downscaled.

Every icon is full-bleed and keeps the artwork inside the central 76 % circle, so the same files serve
as regular ("any") and "maskable" icons, and iOS can round the corners of the apple-touch-icon freely.

Usage (from the project root):  python3 scripts/make-icons.py
Writes public/icons/icon-192.png, icon-512.png and apple-touch-icon.png (180 x 180).
"""
from __future__ import annotations

import math
import os
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter

SUPERSAMPLE = 4
INK = (11, 10, 9)
CENTRE_WARM = (40, 26, 16)
GLOW = (224, 150, 70)
GOLD_TOP = (243, 220, 154)
GOLD_MID = (201, 162, 76)
GOLD_BOTTOM = (122, 90, 30)
STEEL_EDGE = (143, 122, 74)
STEEL_SPINE = (246, 231, 189)
OUTLINE = (42, 29, 10)
FULLER = (92, 69, 25)

# Artwork extends to radius 48.5 (pommel tip) in sigil units; fit it in this fraction of the half-size.
ART_RADIUS_UNITS = 48.5
ART_FILL = 0.76


def lerp(a: tuple[int, ...], b: tuple[int, ...], t: float) -> tuple[int, ...]:
    return tuple(round(x + (y - x) * t) for x, y in zip(a, b))


def vertical_gradient(size: int, stops: list[tuple[float, tuple[int, int, int]]], top: float, bottom: float) -> Image.Image:
    """RGB image whose colour depends on y only; `top`/`bottom` are pixel rows of stop offsets 0 and 1."""
    column = Image.new('RGB', (1, size))
    px = column.load()
    for y in range(size):
        t = min(1.0, max(0.0, (y - top) / max(1.0, bottom - top)))
        for (o0, c0), (o1, c1) in zip(stops, stops[1:]):
            if o0 <= t <= o1:
                px[0, y] = lerp(c0, c1, (t - o0) / max(1e-6, o1 - o0))
                break
    return column.resize((size, size), Image.Resampling.NEAREST)


def horizontal_gradient(size: int, centre_x: float, half_width: float) -> Image.Image:
    """Steel: dark edges, bright spine at centre_x."""
    row = Image.new('RGB', (size, 1))
    px = row.load()
    for x in range(size):
        t = min(1.0, abs(x - centre_x) / max(1.0, half_width))
        px[x, 0] = lerp(STEEL_SPINE, STEEL_EDGE, t)
    return row.resize((size, size), Image.Resampling.NEAREST)


def radial_background(size: int) -> Image.Image:
    """Near-black square, slightly warmer in the centre."""
    mask = Image.radial_gradient('L').resize((size, size), Image.Resampling.BICUBIC)
    mask = mask.point(lambda v: min(255, int(v * 1.35)))
    return Image.composite(Image.new('RGB', (size, size), INK), Image.new('RGB', (size, size), CENTRE_WARM), mask)


class Canvas:
    """Maps sigil units (-50..50, y down) to supersampled pixels."""

    def __init__(self, size: int):
        self.size = size
        self.scale = (size / 2) * ART_FILL / ART_RADIUS_UNITS
        self.c = size / 2

    def p(self, x: float, y: float) -> tuple[float, float]:
        return (self.c + x * self.scale, self.c + y * self.scale)

    def r(self, v: float) -> float:
        return v * self.scale

    def poly(self, pts: list[tuple[float, float]]) -> list[tuple[float, float]]:
        return [self.p(x, y) for x, y in pts]


def quad_curve(a: tuple[float, float], ctrl: tuple[float, float], b: tuple[float, float], steps: int = 16) -> list[tuple[float, float]]:
    out = []
    for i in range(steps + 1):
        t = i / steps
        out.append(((1 - t) ** 2 * a[0] + 2 * (1 - t) * t * ctrl[0] + t * t * b[0],
                    (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * ctrl[1] + t * t * b[1]))
    return out


def ring_arcs(d: ImageDraw.ImageDraw, cv: Canvas, radius: float, gap_deg: float, width: float) -> None:
    """Two arcs (right and left) leaving gaps at top and bottom, with round caps."""
    box = [cv.p(-radius, -radius), cv.p(radius, radius)]
    w = max(1, round(cv.r(width)))
    for start, end in ((-90 + gap_deg, 90 - gap_deg), (90 + gap_deg, 270 - gap_deg)):
        d.arc(box, start, end, fill=255, width=w)
        for ang in (start, end):
            a = math.radians(ang)
            cx, cy = cv.p(math.cos(a) * (radius - width / 2), math.sin(a) * (radius - width / 2))
            rr = cv.r(width / 2)
            d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=255)


def draw_icon(px: int) -> Image.Image:
    size = px * SUPERSAMPLE
    cv = Canvas(size)
    img = radial_background(size)

    # Ember glow behind the seal.
    glow_mask = Image.new('L', (size, size), 0)
    gd = ImageDraw.Draw(glow_mask)
    gr = cv.r(34)
    gd.ellipse([cv.c - gr, cv.c - gr, cv.c + gr, cv.c + gr], fill=120)
    glow_mask = glow_mask.filter(ImageFilter.GaussianBlur(cv.r(14)))
    img = Image.composite(Image.new('RGB', (size, size), GLOW), img, glow_mask.point(lambda v: int(v * 0.55)))

    gold = vertical_gradient(size, [(0.0, GOLD_TOP), (0.45, GOLD_MID), (1.0, GOLD_BOTTOM)], cv.p(0, -50)[1], cv.p(0, 50)[1])

    # Gold: rings, ticks, covenant marks.
    gold_mask = Image.new('L', (size, size), 0)
    g = ImageDraw.Draw(gold_mask)
    ring_arcs(g, cv, 38 + 1.6, 13, 3.2)
    inner = Image.new('L', (size, size), 0)
    ring_arcs(ImageDraw.Draw(inner), cv, 32 + 0.55, 17, 1.1)
    gold_mask = ImageChops.lighter(gold_mask, inner.point(lambda v: int(v * 0.55)))
    g = ImageDraw.Draw(gold_mask)
    for sx, sy in ((1, -1), (1, 1), (-1, 1), (-1, -1)):
        x0, y0 = 7.87 * sx, 34.1 * sy
        x1, y1 = 9.22 * sx, 39.95 * sy
        g.line([cv.p(x0, y0), cv.p(x1, y1)], fill=255, width=max(1, round(cv.r(1.6))))
        mx, my = 26.87 * sx, 26.87 * sy
        g.polygon(cv.poly([(mx, my - 4.03), (mx + 3.03, my), (mx, my + 4.03), (mx - 3.03, my)]), fill=255)
    img = Image.composite(gold, img, gold_mask)

    # Blade (steel), outlined, with a fuller.
    blade = [(-3.8, -25.6), (3.8, -25.6), (3.3, 29), (0, 45), (-3.3, 29)]
    blade_mask = Image.new('L', (size, size), 0)
    ImageDraw.Draw(blade_mask).polygon(cv.poly(blade), fill=255)
    steel = horizontal_gradient(size, cv.c, cv.r(3.8))
    img = Image.composite(steel, img, blade_mask)
    d = ImageDraw.Draw(img)
    outline_w = max(1, round(cv.r(0.8)))
    d.line(cv.poly(blade + [blade[0]]), fill=OUTLINE, width=outline_w, joint='curve')
    d.line([cv.p(0, -23), cv.p(0, 26)], fill=FULLER, width=max(1, round(cv.r(0.9))))

    # Crossguard, grip, pommel.
    guard = quad_curve((-16, -31.6), (0, -27.2), (16, -31.6)) + [(14.6, -27.4)] + quad_curve((14.6, -27.4), (0, -23.6), (-14.6, -27.4))[1:]
    pommel = [(0, -48.5), (3.4, -44), (0, -39.5), (-3.4, -44)]
    grip = [(-1.7, -39.6), (1.7, -39.6), (1.7, -30.6), (-1.7, -30.6)]
    d.polygon(cv.poly(grip), fill=(74, 53, 25), outline=OUTLINE)
    top_mask = Image.new('L', (size, size), 0)
    tm = ImageDraw.Draw(top_mask)
    tm.polygon(cv.poly(guard), fill=255)
    tm.polygon(cv.poly(pommel), fill=255)
    img = Image.composite(gold, img, top_mask)
    d = ImageDraw.Draw(img)
    d.line(cv.poly(guard + [guard[0]]), fill=OUTLINE, width=outline_w, joint='curve')
    d.line(cv.poly(pommel + [pommel[0]]), fill=OUTLINE, width=outline_w, joint='curve')

    return img.resize((px, px), Image.Resampling.LANCZOS)


def main() -> int:
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out_dir = os.path.join(root, 'public', 'icons')
    os.makedirs(out_dir, exist_ok=True)
    for name, px in (('icon-192.png', 192), ('icon-512.png', 512), ('apple-touch-icon.png', 180)):
        path = os.path.join(out_dir, name)
        draw_icon(px).save(path, 'PNG', optimize=True)
        print(f'wrote {os.path.relpath(path, root)} ({px}x{px})')
    return 0


if __name__ == '__main__':
    sys.exit(main())
