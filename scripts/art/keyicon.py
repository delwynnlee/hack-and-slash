"""Chroma-key a generated icon on a flat magenta-ish background, crop, fit to 128x128 RGBA (ART_DIRECTION §9)."""
import sys, numpy as np
from PIL import Image, ImageDraw, ImageFilter

def key(src, dst, fill=0.84, size=128, rotate=0.0):
    im = Image.open(src).convert('RGB')
    if rotate:
        a0 = np.asarray(im).astype(np.float32)
        edge = np.concatenate([a0[:12].reshape(-1,3), a0[-12:].reshape(-1,3)])
        bgc = tuple(int(v) for v in np.median(edge, axis=0))
        im = im.rotate(rotate, resample=Image.BICUBIC, expand=True, fillcolor=bgc)
    a = np.asarray(im).astype(np.float32)
    h, w, _ = a.shape
    # Background colour: median of a 12 px border.
    b = np.concatenate([a[:12].reshape(-1,3), a[-12:].reshape(-1,3), a[:, :12].reshape(-1,3), a[:, -12:].reshape(-1,3)])
    bg = np.median(b, axis=0)
    d = np.sqrt(((a - bg) ** 2).sum(-1))
    # Soft key: fully transparent near bg, opaque beyond.
    t0, t1 = 38.0, 95.0
    soft = np.clip((d - t0) / (t1 - t0), 0, 1)
    # Background-coloured pixels CONNECTED to the image border are keyed. Pink or crimson
    # details inside the object (stitching, wax, engraving shadows) stay opaque: a global colour
    # key made them see-through (icon batch 2026-11-28: riding boots, bracers, grave maul).
    near = Image.fromarray(((d < t1) * 255).astype(np.uint8), 'L')
    padded = Image.new('L', (w + 2, h + 2), 255)
    padded.paste(near, (1, 1))
    ImageDraw.floodfill(padded, (0, 0), 128)
    connected = np.asarray(padded)[1:-1, 1:-1] == 128
    # Enclosed holes (inside a lantern ring, between a crossbow's limbs and string) are flat
    # background colour (distance < 15 in the 2026-11-28 batch), while object details that merely
    # look pinkish sit at 70-95: key enclosed pixels whose core is < 35 away, plus a 4 px soft edge.
    enclosed = (d < t1) & ~connected
    core = Image.fromarray(((enclosed & (d < 35.0)) * 255).astype(np.uint8), 'L')
    zone = np.asarray(core.filter(ImageFilter.MaxFilter(9))) > 0
    alpha = np.where(connected | (enclosed & zone), soft, 1.0)
    # Despill: pull magenta out of semi-transparent edge pixels (reduce R and B toward G where alpha < 1).
    edge = alpha < 1
    r, g, bl = a[..., 0], a[..., 1], a[..., 2]
    spill = np.clip(np.minimum(r, bl) - g, 0, None)
    k = (1 - alpha) * 0.9
    a[..., 0] = np.where(edge, r - spill * k, r)
    a[..., 2] = np.where(edge, bl - spill * k, bl)
    rgba = np.dstack([np.clip(a, 0, 255), alpha * 255]).astype(np.uint8)
    img = Image.fromarray(rgba, 'RGBA')
    ys, xs = np.where(alpha > 0.5)
    box = (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)
    img = img.crop(box)
    cw, ch = img.size
    # Scale so the crop's diagonal is `fill` of the canvas diagonal.
    s = (fill * size * np.sqrt(2)) / np.hypot(cw, ch)
    s = min(s, size * 0.96 / max(cw, ch))
    nw, nh = max(1, round(cw * s)), max(1, round(ch * s))
    img = img.resize((nw, nh), Image.LANCZOS)
    canvas = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    canvas.paste(img, ((size - nw) // 2, (size - nh) // 2 + 2), img)
    canvas.save(dst, optimize=True)
    return bg.tolist(), (cw, ch)

if __name__ == '__main__':
    # usage: python3 -I scripts/art/keyicon.py in.png out.png [fill]
    #   fill = share of the 128 px canvas diagonal the object spans (0.84 default; jewellery 0.70)
    #   python3 -I scripts/art/keyicon.py in.png out.png fill rotateDegrees
    fill = float(sys.argv[3]) if len(sys.argv) > 3 else 0.84
    rot = float(sys.argv[4]) if len(sys.argv) > 4 else 0.0  # degrees counter-clockwise, applied before keying
    bg, crop = key(sys.argv[1], sys.argv[2], fill=fill, rotate=rot)
    print({'background': [round(c) for c in bg], 'crop': crop, 'fill': fill})
