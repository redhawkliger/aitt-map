/**
 * Fill patterns for themes (hatched water, dotted parks, halftone buildings): small images drawn here from one ink
 * colour, so a theme needs no image files. A style asks for one by name, "aitt-pat/<kind>/<RRGGBB>", and the map
 * makes it the first time it is missing (installPatterns). The background is see-through: the fill colour under
 * the pattern is the paper.
 */
export const PATTERN_KINDS = ['hatch', 'dots', 'halftone'];
const RATIO = 2; // drawn at twice the size, so lines stay crisp on sharp screens

/** How much ink (0..1) the pattern puts at a point, in a tile of `size` px that repeats. */
const INK = {
  // thin level lines, as in engraved water
  hatch: { size: 6, at: (x, y) => 0.5 + 0.38 - Math.abs(y - 3) },
  // two staggered dots: stippled parkland
  dots: { size: 8, at: (x, y) => Math.max(0.5 + 0.85 - Math.hypot(x - 2, y - 2), 0.5 + 0.85 - Math.hypot(x - 6, y - 6)) },
  // a fine even screen of small dots: reads as grey
  halftone: { size: 4, at: (x, y) => 0.5 + 0.55 - Math.hypot(x - 2, y - 2) },
};

/** The name a style uses for a pattern. */
export const patternName = (kind, ink) => `aitt-pat/${kind}/${ink.replace('#', '').toUpperCase()}`;

/** The image for a pattern name, or null when the name is not one of ours. */
export function patternImage(name) {
  const m = /^aitt-pat\/(\w+)\/([0-9A-F]{6})$/i.exec(name ?? '');
  const p = m && INK[m[1]];
  if (!p) return null;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[2].slice(i, i + 2), 16));
  const n = p.size * RATIO;
  const data = new Uint8Array(n * n * 4);
  for (let py = 0; py < n; py++) for (let px = 0; px < n; px++) {
    const a = Math.min(1, Math.max(0, p.at((px + 0.5) / RATIO, (py + 0.5) / RATIO)));
    data.set([r, g, b, Math.round(a * 255)], (py * n + px) * 4);
  }
  return { width: n, height: n, data, pixelRatio: RATIO };
}

/** Make our patterns whenever the style asks for one the map does not have yet. Other missing images are left alone. */
export function installPatterns(map) {
  const make = (id) => {
    const img = patternImage(id);
    if (img && !map.hasImage(id)) map.addImage(id, { width: img.width, height: img.height, data: img.data }, { pixelRatio: img.pixelRatio });
  };
  // MapLibre 6 asks a resolver first; older versions only fire the event.
  if (typeof map.setMissingStyleImageResolver === 'function') map.setMissingStyleImageResolver(make);
  else map.on('styleimagemissing', (e) => make(e.id));
}
