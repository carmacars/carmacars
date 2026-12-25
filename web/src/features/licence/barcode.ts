// The back of a licence: the PDF417 barcode read from the photo itself, on the server (release 31, D2). Pure JavaScript
// (the Worker cannot compile WebAssembly from bytes): the photo decoded (jpeg-js, fast-png), made smaller, turned to
// grey, then read by the ZXing PDF417 reader at a few sizes and both ways up. Also a small JPEG of the photo for the
// vision model when there is no barcode. Nothing here is logged.
import jpeg from 'jpeg-js';
import { decode as decodePng } from 'fast-png';
// ESM in the bundle, CommonJS in Node's tests (whose namespace has only the default): both ways
import * as ZX from '@zxing/library';

const ZXing = ((ZX as unknown as { default?: typeof ZX }).default ?? ZX) as typeof ZX;
const { BinaryBitmap, DecodeHintType, GlobalHistogramBinarizer, HybridBinarizer, PDF417Reader, RGBLuminanceSource } = ZXing;

export interface Rgba { width: number; height: number; data: Uint8Array }

/** A JPEG or PNG as RGBA pixels; null for anything else or a photo too large to decode safely. */
export function decodeImage(bytes: Uint8Array): Rgba | null {
  try {
    if (bytes[0] === 0xff && bytes[1] === 0xd8) {
      const j = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 40, maxMemoryUsageInMB: 400 });
      return { width: j.width, height: j.height, data: j.data as Uint8Array };
    }
    if (bytes[0] === 0x89 && bytes[1] === 0x50) {
      const p = decodePng(bytes);
      const n = p.width * p.height;
      const out = new Uint8Array(n * 4);
      const ch = p.channels; const src = p.data;
      const scale = p.depth === 16 ? 257 : 1;
      for (let i = 0; i < n; i++) {
        const g = src[i * ch]! / scale;
        out[i * 4] = g;
        out[i * 4 + 1] = ch >= 3 ? src[i * ch + 1]! / scale : g;
        out[i * 4 + 2] = ch >= 3 ? src[i * ch + 2]! / scale : g;
        out[i * 4 + 3] = 255;
      }
      return { width: p.width, height: p.height, data: out };
    }
  } catch { /* not an image we can read */ }
  return null;
}

/** Made smaller (box average) so the longer side is at most `max` pixels. */
export function shrink(img: Rgba, max: number): Rgba {
  const f = Math.max(img.width, img.height) / max;
  if (f <= 1) return img;
  const w = Math.max(1, Math.round(img.width / f)); const h = Math.max(1, Math.round(img.height / f));
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * f); const y1 = Math.min(img.height, Math.max(y0 + 1, Math.floor((y + 1) * f)));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * f); const x1 = Math.min(img.width, Math.max(x0 + 1, Math.floor((x + 1) * f)));
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y0; yy < y1; yy += 1) for (let xx = x0; xx < x1; xx += 1) {
        const i = (yy * img.width + xx) * 4; r += img.data[i]!; g += img.data[i + 1]!; b += img.data[i + 2]!; n++;
      }
      const o = (y * w + x) * 4; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
    }
  }
  return { width: w, height: h, data: out };
}

function luminance(img: Rgba): Uint8ClampedArray {
  const n = img.width * img.height; const out = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) out[i] = (img.data[i * 4]! * 299 + img.data[i * 4 + 1]! * 587 + img.data[i * 4 + 2]! * 114) / 1000;
  return out;
}

function rotate90(lum: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[x * h + (h - 1 - y)] = lum[y * w + x]!;
  return out;
}

interface Grey { lum: Uint8ClampedArray; w: number; h: number }
/** s: how strongly the area looks like a barcode */
interface Area { x: number; y: number; w: number; h: number; s: number }

/** Where the barcode is likely to be, best first (at most two areas). A PDF417 has strong changes from left to right and few
 *  from top to bottom; print, a table top or a road changes the same in both directions. */
export function barcodeAreas({ lum, w, h }: Grey): Area[] {
  const T = Math.max(8, Math.round(w / 64)); const cols = Math.floor(w / T); const rows = Math.floor(h / T);
  const score = new Float64Array(cols * rows); let top = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    let dx = 0, dy = 0;
    for (let y = r * T; y < (r + 1) * T && y < h - 1; y++) for (let x = c * T; x < (c + 1) * T && x < w - 1; x++) {
      const v = lum[y * w + x]!; dx += Math.abs(v - lum[y * w + x + 1]!); dy += Math.abs(v - lum[(y + 1) * w + x]!);
    }
    const s = Math.max(0, dx - 1.3 * dy); score[r * cols + c] = s; if (s > top) top = s;
  }
  if (!top) return [];
  const seen = new Uint8Array(cols * rows); const found: Area[] = [];
  for (let i = 0; i < score.length; i++) {
    if (seen[i] || score[i]! < top * 0.2) continue;
    let x0 = cols, x1 = 0, y0 = rows, y1 = 0, s = 0; const todo = [i]; seen[i] = 1;
    while (todo.length) {
      const k = todo.pop()!; const c = k % cols; const r = (k - c) / cols;
      s += score[k]!; x0 = Math.min(x0, c); x1 = Math.max(x1, c); y0 = Math.min(y0, r); y1 = Math.max(y1, r);
      for (let rr = Math.max(0, r - 1); rr <= Math.min(rows - 1, r + 1); rr++) for (let cc = Math.max(0, c - 2); cc <= Math.min(cols - 1, c + 2); cc++) {
        const n = rr * cols + cc; if (!seen[n] && score[n]! >= top * 0.2) { seen[n] = 1; todo.push(n); }
      }
    }
    if (x1 - x0 < 5) continue;
    const m = 2 * T; const x = Math.max(0, x0 * T - m); const y = Math.max(0, y0 * T - m);
    found.push({ x, y, w: Math.min(w, (x1 + 1) * T + m) - x, h: Math.min(h, (y1 + 1) * T + m) - y, s });
  }
  found.sort((p, q) => q.s - p.s);
  // glare or blur can split one barcode: pieces side by side with the strongest one are read as one area
  const main = found[0];
  if (main) for (const f of found.splice(1)) {
    if (Math.min(main.y + main.h, f.y + f.h) - Math.max(main.y, f.y) > f.h / 2) {
      const x = Math.min(main.x, f.x); const y = Math.min(main.y, f.y);
      main.w = Math.max(main.x + main.w, f.x + f.w) - x; main.h = Math.max(main.y + main.h, f.y + f.h) - y; main.x = x; main.y = y;
    } else found.push(f);
  }
  return found.slice(0, 2);
}

/** One area cut out, enlarged `f` times and turned by a few degrees (smooth in between pixels). */
function cutOut(g: Grey, a: Area, f: number, degrees: number): Grey {
  const w = Math.round(a.w * f); const h = Math.round(a.h * f); const out = new Uint8ClampedArray(w * h);
  const sin = Math.sin((degrees * Math.PI) / 180) / f; const cos = Math.cos((degrees * Math.PI) / 180) / f;
  const cx = a.x + a.w / 2; const cy = a.y + a.h / 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const px = x + 0.5 - w / 2; const py = y + 0.5 - h / 2;
    const sx = Math.min(g.w - 1.001, Math.max(0, cx + px * cos - py * sin - 0.5)); const sy = Math.min(g.h - 1.001, Math.max(0, cy + px * sin + py * cos - 0.5));
    const ix = Math.floor(sx); const iy = Math.floor(sy); const fx = sx - ix; const fy = sy - iy; const i = iy * g.w + ix;
    out[y * w + x] = (g.lum[i]! * (1 - fx) + g.lum[i + 1]! * fx) * (1 - fy) + (g.lum[i + g.w]! * (1 - fx) + g.lum[i + g.w + 1]! * fx) * fy;
  }
  return { lum: out, w, h };
}

/** The edges made stronger: each pixel moved away from the average of its neighbours within `r`. */
function sharpen({ lum, w, h }: Grey, r: number): Grey {
  const line = (src: ArrayLike<number>, out: Float32Array, start: number, step: number, n: number) => {
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += src[start + Math.min(n - 1, Math.max(0, i)) * step]!;
    for (let i = 0; i < n; i++) { out[start + i * step] = sum / (2 * r + 1); sum += src[start + Math.min(n - 1, i + r + 1) * step]! - src[start + Math.max(0, i - r) * step]!; }
  };
  const a = new Float32Array(w * h); const b = new Float32Array(w * h);
  for (let y = 0; y < h; y++) line(lum, a, y * w, 1, w);
  for (let x = 0; x < w; x++) line(a, b, x, w, h);
  const out = new Uint8ClampedArray(w * h);
  for (let i = 0; i < out.length; i++) out[i] = lum[i]! + 2 * (lum[i]! - b[i]!);
  return { lum: out, w, h };
}

function decodeGrey({ lum, w, h }: Grey, Binarizer: typeof HybridBinarizer | typeof GlobalHistogramBinarizer = HybridBinarizer): string | null {
  try {
    // RGBLuminanceSource takes grey pixels when given one byte a pixel
    const r = new PDF417Reader().decode(new BinaryBitmap(new Binarizer(new RGBLuminanceSource(lum, w, h))), new Map<ZX.DecodeHintType, unknown>([[DecodeHintType.TRY_HARDER, true]]));
    return r?.getText() || null;
  } catch { return null; /* not found at this size or this way up */ }
}

const turned = (g: Grey): Grey => ({ lum: rotate90(g.lum, g.w, g.h), w: g.h, h: g.w });

/** The PDF417 text on the photo, or null. First the whole photo at 2400, 1600 and 1000 pixels, each turned 0, 90, 180 and 270
 *  degrees (a photo taken upright or upside down, REQ-835: the barcode read is the licence check, so it gets every plain-code
 *  attempt before a model). Then the barcode's own area, enlarged, sharpened and turned a few degrees (REQ-1377: a screenshot or a photo
 *  from further away has only two pixels a bar, and a hand never holds a phone level). The code's own error correction decides
 *  whether a read is right: a wrong one is refused, never guessed. */
export function readPdf417(img: Rgba): string | null {
  for (const max of [2400, 1600, 1000]) {
    const s = shrink(img, max);
    let g: Grey = { lum: luminance(s), w: s.width, h: s.height };
    for (let turn = 0; turn < 4; turn++) {
      const t = decodeGrey(g);
      if (t) return t;
      g = turned(g);
    }
  }
  const s = shrink(img, 2400);
  const level: Grey = { lum: luminance(s), w: s.width, h: s.height };
  const areas = [level, turned(level)].flatMap((g) => barcodeAreas(g).map((a) => ({ g, a }))).sort((p, q) => q.a.s - p.a.s).slice(0, 2);
  for (const { g, a } of areas) for (const across of [1900, 2600]) for (const degrees of [0, 1.5, -1.5, 3, -3]) {
    // about 1,900 and 2,600 pixels across: a licence's barcode is some 350 bars wide
    // never more than 3 million pixels, whatever the area looks like
    const f = Math.min(4, Math.max(0.5, across / a.w), Math.sqrt(3e6 / (a.w * a.h)));
    const plain = cutOut(g, a, f, degrees); const sharp = sharpen(plain, Math.max(1, Math.round(f * 1.5)));
    const t = decodeGrey(sharp, GlobalHistogramBinarizer) ?? decodeGrey(sharp) ?? decodeGrey(plain);
    if (t) return t;
  }
  return null;
}

/** A small JPEG (longer side 1280) as a data URL, for the vision model. */
export function smallJpegDataUrl(img: Rgba, max = 1280): string {
  const s = shrink(img, max);
  const enc = jpeg.encode({ width: s.width, height: s.height, data: s.data }, 82);
  let bin = '';
  const b = enc.data;
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return `data:image/jpeg;base64,${btoa(bin)}`;
}
