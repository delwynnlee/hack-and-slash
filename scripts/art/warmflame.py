"""Recolour green flame pixels to a warm candle ramp (ART_DIRECTION §4.2 reserves the Necro green #9FE0C8 for gameplay)."""
import sys, numpy as np
from PIL import Image
p = sys.argv[1]
im = np.asarray(Image.open(p).convert('RGBA')).astype(np.float32)
r, g, b, a = im[..., 0], im[..., 1], im[..., 2], im[..., 3]
green = (g > r + 12) & (g > b - 4) & (a > 0)
t = np.clip((0.3 * r + 0.59 * g + 0.11 * b) / 255.0, 0, 1)
ramp = lambda lo, mid, hi: np.where(t < 0.6, lo + (mid - lo) * t / 0.6, mid + (hi - mid) * (t - 0.6) / 0.4)
im[..., 0] = np.where(green, ramp(110, 240, 255), r)
im[..., 1] = np.where(green, ramp(58, 207, 242), g)
im[..., 2] = np.where(green, ramp(18, 120, 200), b)
Image.fromarray(np.clip(im, 0, 255).astype(np.uint8), 'RGBA').save(p, optimize=True)
print({'recoloured': int(green.sum())})
