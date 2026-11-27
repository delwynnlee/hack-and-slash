/**
 * Minimal PNG reader for smoke-test pixel checks (Playwright screenshots: 8-bit RGB / RGBA,
 * non-interlaced). Only what the checks need: decode, then the mean luminance of a region.
 */
import { inflateSync } from 'node:zlib';

/** Decode a PNG buffer into { width, height, channels, data } (data: Uint8Array, row-major). */
export function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let off = 8;
  let width = 0, height = 0, depth = 0, colour = 0, interlace = 0;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const body = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4);
      depth = body[8]; colour = body[9]; interlace = body[12];
    } else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  const channels = colour === 6 ? 4 : colour === 2 ? 3 : 0;
  if (depth !== 8 || !channels || interlace) throw new Error(`unsupported PNG (depth ${depth}, colour ${colour}, interlace ${interlace})`);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const data = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? data[dst + x - channels] : 0;
      const b = y > 0 ? data[dst - stride + x] : 0;
      const c = y > 0 && x >= channels ? data[dst - stride + x - channels] : 0;
      let v = raw[src + x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      data[dst + x] = v & 0xff;
    }
  }
  return { width, height, channels, data };
}

/** Mean luminance (0-255) of a region given in fractions of the image ({ x0, y0, x1, y1 }). */
export function meanLuminance(png, region) {
  const { width, height, channels, data } = png;
  const x0 = Math.floor(region.x0 * width), x1 = Math.ceil(region.x1 * width);
  const y0 = Math.floor(region.y0 * height), y1 = Math.ceil(region.y1 * height);
  let sum = 0, n = 0;
  for (let y = y0; y < y1; y += 2) {
    for (let x = x0; x < x1; x += 2) {
      const i = (y * width + x) * channels;
      sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      n++;
    }
  }
  return n ? sum / n : 0;
}

/**
 * Fraction (0-1) of pixels whose Rec. 709 luma is below `threshold` (0-255), sampling every `step`-th
 * pixel in both directions. Used for the "dead black" (unpainted void) share of a frame.
 */
export function darkFraction(png, threshold = 6, step = 3) {
  const { width, height, channels, data } = png;
  let dark = 0, n = 0;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * channels;
      if (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2] < threshold) dark++;
      n++;
    }
  }
  return n ? dark / n : 0;
}
