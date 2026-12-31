// Picture measuring, shared by every check that code does. Same picture in, same numbers out.
import sharp from 'sharp';

export async function load(file) {
  const { data, info } = await sharp(file).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  const at = (x, y) => { const i = (Math.round(y) * info.width + Math.round(x)) * 3; return [data[i], data[i + 1], data[i + 2]]; };
  return { w: info.width, h: info.height, at };
}

const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
export const luminance = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
export const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

export function lab([r, g, b]) {
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047), y = f(0.2126 * R + 0.7152 * G + 0.0722 * B), z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** How different two colours look to a person (CIEDE2000). Under 2: hard to tell apart. Over 10: plainly different. */
export function deltaE(c1, c2) {
  const [L1, a1, b1] = lab(c1), [L2, a2, b2] = lab(c2), rad = Math.PI / 180;
  const C = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2, G = 0.5 * (1 - Math.sqrt(C ** 7 / (C ** 7 + 25 ** 7)));
  const A1 = a1 * (1 + G), A2 = a2 * (1 + G), C1 = Math.hypot(A1, b1), C2 = Math.hypot(A2, b2);
  const hue = (a, b) => (a || b ? (Math.atan2(b, a) / rad + 360) % 360 : 0);
  const h1 = hue(A1, b1), h2 = hue(A2, b2), dL = L2 - L1, dC = C2 - C1;
  let dh = C1 * C2 ? h2 - h1 : 0; if (dh > 180) dh -= 360; else if (dh < -180) dh += 360;
  const dH = 2 * Math.sqrt(C1 * C2) * Math.sin((dh / 2) * rad), Lm = (L1 + L2) / 2, Cm = (C1 + C2) / 2;
  const hm = !(C1 * C2) ? h1 + h2 : Math.abs(h1 - h2) <= 180 ? (h1 + h2) / 2 : (h1 + h2 + (h1 + h2 < 360 ? 360 : -360)) / 2;
  const T = 1 - 0.17 * Math.cos((hm - 30) * rad) + 0.24 * Math.cos(2 * hm * rad) + 0.32 * Math.cos((3 * hm + 6) * rad) - 0.2 * Math.cos((4 * hm - 63) * rad);
  const SL = 1 + (0.015 * (Lm - 50) ** 2) / Math.sqrt(20 + (Lm - 50) ** 2), SC = 1 + 0.045 * Cm, SH = 1 + 0.015 * Cm * T;
  const RT = -Math.sin(60 * Math.exp(-(((hm - 275) / 25) ** 2)) * rad) * 2 * Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7));
  return Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH));
}

const median = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
/** The usual colour in a 5 x 5 patch: one stray pixel does not change it. */
export function patch(img, [x, y], reach = 2) {
  const p = []; for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) p.push(img.at(x + dx, y + dy));
  return [0, 1, 2].map((k) => median(p.map((c) => c[k])));
}

/** Width in pixels of a road along a line drawn across it: from the first to the last pixel of the road's colour. */
export function spanWidth(img, [x0, y0, x1, y1], colour, near = 2.5) {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0)), hits = [];
  for (let i = 0; i <= n; i++) if (deltaE(img.at(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n), colour) <= near) hits.push(i);
  return hits.length ? hits.at(-1) - hits[0] + 1 : 0;
}

/**
 * Jagged edges. On a slanted edge drawn smoothly, about two thirds of the pixels where the colour changes are in-between
 * shades; drawn jagged, the colour jumps in one step. The picture is cut into 40-pixel squares, because a map mixes the
 * two (names and lines are always smooth, 3D shapes are not); a square whose slanted edges are nearly all single jumps
 * is jagged. Returns how many squares hold slanted edges and how many of those are jagged.
 */
export function jagged(img, [x0, y0, x1, y1] = [0, 0, img.w, img.h], size = 40) {
  const L = (x, y) => { const [r, g, b] = img.at(x, y); return 0.299 * r + 0.587 * g + 0.114 * b; };
  const squares = new Map();
  for (let y = Math.max(3, y0); y < Math.min(img.h - 3, y1); y++) for (let x = Math.max(3, x0); x < Math.min(img.w - 3, x1); x++) {
    const gx = L(x + 1, y - 1) + 2 * L(x + 1, y) + L(x + 1, y + 1) - L(x - 1, y - 1) - 2 * L(x - 1, y) - L(x - 1, y + 1);
    const gy = L(x - 1, y + 1) + 2 * L(x, y + 1) + L(x + 1, y + 1) - L(x - 1, y - 1) - 2 * L(x, y - 1) - L(x + 1, y - 1);
    const ax = Math.abs(gx), ay = Math.abs(gy);
    if (Math.hypot(gx, gy) < 100 || Math.min(ax, ay) < 0.12 * Math.max(ax, ay)) continue;   // flat, or straight up or across
    const v = [-2, -1, 0, 1, 2].map((d) => (ax >= ay ? L(x + d, y) : L(x, y + d))), lo = Math.min(v[0], v[4]), hi = Math.max(v[0], v[4]);
    if (hi - lo < 25) continue;
    const k = `${Math.floor(x / size)},${Math.floor(y / size)}`, q = squares.get(k) ?? { n: 0, between: 0 };
    q.n++; if (v.slice(1, 4).some((p) => p > lo + 0.15 * (hi - lo) && p < hi - 0.15 * (hi - lo))) q.between++;
    squares.set(k, q);
  }
  const held = [...squares].filter(([, q]) => q.n >= 30), bad = held.filter(([, q]) => q.between / q.n < 0.3);
  return { squares: held.length, jagged: bad.length, where: bad.slice(0, 5).map(([k]) => k.split(',').map((n) => n * size)) };
}

/** Letter height and contrast inside a tight box around one level label, read left to right. */
export function label(img, [x0, y0, x1, y1]) {
  const all = []; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) all.push(img.at(x, y));
  const byLight = [...all].sort((a, b) => luminance(a) - luminance(b));
  const ink = byLight[Math.floor(all.length * 0.008)], paper = byLight[Math.floor(all.length * 0.75)];
  const mid = (luminance(ink) + luminance(paper)) / 2, rows = [];
  for (let y = y0; y <= y1; y++) { let n = 0; for (let x = x0; x <= x1; x++) if (luminance(img.at(x, y)) < mid) n++; if (n >= 2) rows.push(y); }
  return { px: rows.length ? rows.at(-1) - rows[0] + 1 : 0, contrast: contrast(ink, paper) };
}
