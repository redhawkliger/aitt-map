import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { THEMES, themeStyle, useTheme, checkTheme, themeTokens, MIN_DATA_CONTRAST, MAX_BASE_CHROMA, MIN_WATER_CONTRAST } from '../../src/style/theme.js';
import { skinStyle, lintStyle, contrast, MAX_FONT_FAMILIES } from '../../src/style/skin.js';
import { patternImage, patternName } from '../../src/style/patterns.js';
import { RAMP } from '../../src/layers/overlays.js';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';

const OPTS = { basemapUrl: 'pmtiles://http://localhost/data/us/pieces.json', glyphs: 'http://localhost/fonts/{fontstack}/{range}.pbf', sprite: 'http://localhost/sprites/v4/light' };
const WITH_GROUND = { ...OPTS, terrain: { url: 'pmtiles://http://localhost/data/us/terrain/pieces.json' }, contours: 'aitt-dem-contour://{z}/{x}/{y}?x=1' };
const others = THEMES.filter((t) => t.id !== 'day');
const fileOf = (id) => JSON.parse(readFileSync(new URL(`../../src/themes/${id}.json`, import.meta.url), 'utf8'));

describe('map themes (docs/themes-prd.md)', () => {
  it('Day comes first, the four other themes follow, then Streets; Pop is gone', () => {
    expect(THEMES.map((t) => t.name)).toEqual(['Day', 'Grayscale', 'Planning', 'Newspaper', 'Topo', 'Streets']);
    expect(readdirSync(new URL('../../src/themes/', import.meta.url)).filter((f) => f.endsWith('.json')).sort()).toEqual(['grayscale.json', 'newspaper.json', 'planning.json', 'streets.json', 'topo.json']);
    expect(useTheme('pop', () => {}).id).toBe('day');
  });
  it('test 1: Day from the theme builder is today\'s Day style, exactly', () => {
    expect(themeStyle('day', OPTS)).toEqual(skinStyle('day', OPTS));
    expect(JSON.stringify(themeStyle('day', WITH_GROUND))).toBe(JSON.stringify(skinStyle('day', { ...OPTS, terrain: WITH_GROUND.terrain })));
    expect(useTheme('no-such-theme', () => {}).id).toBe('day');
    expect(useTheme({ id: 'broken' }, () => {}).id).toBe('day');
  });
  for (const t of THEMES) {
    it(`test 2: ${t.name} passes the skin checks and the label rules`, () => {
      expect(checkTheme(t)).toEqual([]);
      for (const opts of [OPTS, WITH_GROUND]) {
        const { problems, families } = lintStyle(themeStyle(t, opts));
        // water names are quiet on purpose (PRD, revision 1): contrast 3 or better against the water
        const quietWater = (p) => { const m = /^water_\w+: text .* has contrast ([\d.]+)/.exec(p); return m && Number(m[1]) >= MIN_WATER_CONTRAST; };
        expect(problems.filter((p) => !quietWater(p))).toEqual([]);
        expect(families.length).toBeLessThanOrEqual(MAX_FONT_FAMILIES);
      }
    });
    it(`tests 3 and 4: ${t.name} has a tag and data colours that stand out`, () => {
      expect(t.bestFor.length).toBeGreaterThan(5);
      for (const slot of ['measure', ...RAMP]) expect(t.colors[slot]).toMatch(/^#[0-9a-f]{6}$/i);
      for (const slot of ['earth', 'water', 'road-major', 'road-highway']) expect(contrast(t.colors.measure, t.colors[slot]), slot).toBeGreaterThanOrEqual(MIN_DATA_CONTRAST);
      expect(themeTokens(t)[`--map-${t.id}-measure`]).toBe(t.colors.measure.toLowerCase());
    });
  }
  it('each new theme file is complete on its own and its label fonts are in public/fonts', () => {
    for (const t of others) {
      expect(fileOf(t.id)).toEqual(t);
      for (const f of Object.values(t.fonts ?? {})) expect(existsSync(new URL(`../../public/fonts/${f}/0-255.pbf`, import.meta.url)), f).toBe(true);
    }
  });
  const chroma = (h) => { const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); return Math.max(...v) - Math.min(...v); };
  // route shields are signs and keep their real colours on every theme (PRD, revision 2): they are not base-map colours
  const hexes = (s) => JSON.stringify([s.layers.filter((l) => l.id !== 'roads_shields').map((l) => [l.paint, l.layout]), s.sky ?? null]).match(/#[0-9a-f]{6}/gi);
  it('test 9: the base stays quiet under data: no saturated hue in any base map but Day\'s', () => {
    for (const t of others) {
      const all = hexes(themeStyle(t, WITH_GROUND));
      expect(all.length).toBeGreaterThan(50);
      for (const h of all) expect(chroma(h), `${t.id} ${h}`).toBeLessThanOrEqual(MAX_BASE_CHROMA);
    }
  });
  it('Grayscale (soft relief gray): the approved colours, edges only on arterials and freeways', () => {
    const s = themeStyle('grayscale', OPTS);
    const L = (id) => s.layers.find((l) => l.id === id);
    for (const h of hexes(s)) expect(chroma(h), h).toBeLessThanOrEqual(32); // greys, and the grey-blue water and its names
    expect(L('earth').paint['fill-color']).toBe('#F2F2F1');
    expect(L('water').paint['fill-color']).toBe('#D6DFE5');
    expect(L('landuse_built').paint).toEqual({ 'fill-color': '#E9E9E8', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 7, 0, 8, 1, 13, 1, 14, 0] });
    expect(L('buildings').paint).toEqual({ 'fill-color': '#E3E3E1', 'fill-opacity': ['step', ['zoom'], 0, 15, 0.5] });
    expect(L('buildings_outline').paint).toEqual({ 'line-color': '#D6D6D3', 'line-width': 0.5 });
    for (const id of ['roads_highway', 'roads_major', 'roads_minor']) expect(JSON.stringify(L(id).paint['line-color'])).not.toMatch(/#(?!FFFFFF)[0-9A-F]{6}/i);
    expect(L('roads_highway_casing_late').paint['line-color']).toBe('#A9A9A5');
    expect(L('roads_major_casing_late').paint['line-color']).toBe('#C9C9C6');
    expect(L('roads_minor_casing').paint['line-width'].at(-1)).toBe(0); // local streets: no edge
    const names = L('places_locality');
    expect(JSON.stringify(names.layout['text-font'])).toContain('Overpass SemiBold');
    expect(JSON.stringify(names.layout['text-font'])).not.toMatch(/Overpass (Regular|Bold)/);
    expect(names.paint['text-halo-color']).toBe('#FFFFFF');
    expect(names.paint['text-halo-width']).toBe(1.5);
    expect(JSON.stringify(names.paint['text-color'])).toContain('#5A5B59');
    expect(JSON.stringify(L('water_label_lakes'))).toContain('#667985');
    expect(L('water_label_lakes').layout['text-font']).toEqual(['Overpass Italic']);
  });
  it('Planning: roads are all white and ranked by width; no shop icons; buildings only from zoom 15', () => {
    const s = themeStyle('planning', OPTS);
    const at18 = (id) => s.layers.find((l) => l.id === id).paint['line-width'].at(-1);
    for (const id of ['roads_highway', 'roads_major', 'roads_minor', 'roads_other', 'roads_link']) expect(JSON.stringify(s.layers.find((l) => l.id === id).paint['line-color'])).not.toMatch(/#(?!FFFFFF)[0-9A-F]{6}/i);
    expect(at18('roads_highway')).toBeGreaterThan(at18('roads_major'));
    expect(at18('roads_major')).toBeGreaterThan(at18('roads_minor'));
    expect(s.layers.some((l) => l.id === 'pois')).toBe(false);
    expect(s.layers.find((l) => l.id === 'buildings').paint['fill-opacity']).toEqual(['step', ['zoom'], 0, 15, 0.5]);
    // no layer of a theme may differ from Day in minzoom or maxzoom alone: a style swap would not undo it
    const dayZooms = Object.fromEntries(skinStyle('day', OPTS).layers.map((l) => [l.id, [l.minzoom, l.maxzoom]]));
    for (const t of THEMES) for (const l of themeStyle(t, OPTS).layers) if (dayZooms[l.id]) expect([l.minzoom, l.maxzoom], `${t.id} ${l.id}`).toEqual(dayZooms[l.id]);
    expect(s.layers.find((l) => l.id === 'landuse_built').paint['fill-color']).toBe('#F4F2ED');
    expect(THEMES[2].colors.water).toBe('#D6E7EF');
    expect(THEMES[2].colors.park).toBe('#DCEBD2');
  });
  it('tests 5 and 6: Newspaper is one ink on newsprint, serif, capitals, and hatches only when zoomed in', () => {
    const s = themeStyle('newspaper', OPTS);
    const sat = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); return Math.max(r, g, b) - Math.min(r, g, b); };
    for (const h of hexes(s)) expect(sat(h), h).toBeLessThanOrEqual(30); // ink, greys and paper tones only
    const patterns = s.layers.filter((l) => l.paint?.['fill-pattern']);
    expect(patterns.map((l) => [l.id, l.paint['fill-pattern']]).sort()).toEqual([['buildings_pattern', 'aitt-pat/rule45/BDB5A6'], ['landuse_built_pattern', 'aitt-pat/rule45/BDB5A6'], ['landuse_park_pattern', 'aitt-pat/dots/1A1A1A'], ['water_pattern', 'aitt-pat/hatch/B9B09E']]);
    expect(s.layers.find((l) => l.id === 'water_shore').paint).toEqual({ 'line-color': '#1A1A1A', 'line-width': 1 });
    expect(s.layers.filter((l) => /^water_line_/.test(l.id)).map((l) => [l.paint['line-color'], l.paint['line-width'], l.paint['line-offset'], l.minzoom])).toEqual([['#5F584D', 0.55, 4, 11], ['#5F584D', 0.55, 8, 11]]);
    expect(JSON.stringify(s.layers.find((l) => l.id === 'places_locality').layout['text-font'])).toContain('Newsreader Regular');
    expect(s.layers.find((l) => l.id === 'earth').paint['fill-color']).toBe('#F4EFE3');
    for (const l of patterns) expect(l.minzoom).toBeGreaterThanOrEqual(11);
    expect(s.layers.find((l) => l.id === 'places_locality').layout['text-transform']).toBe('uppercase');
    expect(JSON.stringify(s.layers.filter((l) => l.type === 'symbol' && l.id !== 'roads_shields').map((l) => l.layout['text-font']))).not.toContain('Overpass');
    expect(s.layers.find((l) => l.id === 'roads_shields').layout).toEqual(themeStyle('day', OPTS).layers.find((l) => l.id === 'roads_shields').layout); // the shared shields
    expect(JSON.stringify(s)).not.toMatch(/esri|arcgis/i);
  });
  it('Topo (earth relief): tan contours and light shading from our terrain, no red or pink, and nothing extra without terrain', () => {
    const s = themeStyle('topo', WITH_GROUND);
    const L = (id) => s.layers.find((l) => l.id === id);
    expect(s.sources.contours.tiles).toEqual([WITH_GROUND.contours]);
    expect(s.layers.filter((l) => l.source === 'contours').map((l) => [l.id, l.minzoom])).toEqual([['contours', 11], ['contours_index', 11], ['contours_label', 12]]);
    expect(L('contours').paint).toEqual({ 'line-color': '#C4A888', 'line-width': 0.5, 'line-opacity': 1 });
    expect(L('contours_index').paint).toEqual({ 'line-color': '#B08F6C', 'line-width': 1, 'line-opacity': 1 });
    expect(s.layers.find((l) => l.type === 'hillshade').paint).toMatchObject({ 'hillshade-exaggeration': 0.15, 'hillshade-shadow-color': '#6B5B4A', 'hillshade-highlight-color': '#FFFFFF', 'hillshade-illumination-direction': 315 });
    // no red, no pink: red never leads green by much (tans are allowed), and never with blue above green
    for (const h of hexes(s)) { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); expect(r - g, `${h} is red`).toBeLessThanOrEqual(40); expect(r - g > 20 && b > g, `${h} is pink`).toBe(false); }
    expect(L('earth').paint['fill-color']).toBe('#F4F1E8');
    expect(L('water').paint['fill-color']).toBe('#C9DBE3');
    expect(L('water_shore').paint).toEqual({ 'line-color': '#7F9FB0', 'line-width': 0.7 });
    expect(L('water_river').paint['line-color']).toBe('#9DBCCB');
    expect(L('landuse_built').paint['fill-color']).toBe('#EBE6DA');
    expect(JSON.stringify(L('roads_highway').paint['line-color'])).toContain('#ECDCBC');
    expect(L('roads_highway_casing_late').paint['line-color']).toBe('#7D6B55');
    expect(JSON.stringify(L('roads_major').paint['line-color'])).toContain('#FBF8F1');
    expect(L('roads_major_casing_late').paint['line-color']).toBe('#A89A85');
    expect(L('roads_minor_casing').paint).toMatchObject({ 'line-color': '#D8CFBF', 'line-opacity': ['step', ['zoom'], 0, 13, 1] });
    expect(JSON.stringify(L('places_locality').layout['text-font'])).not.toMatch(/Overpass (Regular|Bold)/);
    expect(L('places_locality').paint['text-halo-color']).toBe('#F4F1E8');
    expect(JSON.stringify(L('water_label_lakes'))).toContain('#4F7A90');
    const bare = themeStyle('topo', OPTS);
    expect(bare.sources.contours).toBeUndefined();
    expect(bare.layers.some((l) => l.source === 'contours' || l.type === 'hillshade')).toBe(false);
  });
  it('Streets: a quiet base: pale water, buildings that read as shapes, no city limits or building edges where they are only noise', () => {
    const t = THEMES.find((x) => x.id === 'streets');
    const s = themeStyle('streets', OPTS);
    const d = themeStyle('day', OPTS);
    const L = (id, style = s) => style.layers.find((l) => l.id === id);
    const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const lum = (h) => { const [r, g, b] = rgb(h); return 0.299 * r + 0.587 * g + 0.114 * b; };
    // water: a pale blue (blue is still its largest part), far less colourful than Day's, and nearer the land than
    // the main road is, so the road reads first
    const water = L('water').paint['fill-color'];
    expect(water).toBe(t.colors.water);
    expect(chroma(water)).toBeLessThanOrEqual(32);
    expect(chroma(water)).toBeLessThan(chroma(L('water', d).paint['fill-color']) / 2);
    expect(rgb(water)[2]).toBeGreaterThan(rgb(water)[0] + 15);
    expect(Math.abs(lum(water) - lum(t.colors.earth))).toBeLessThan(30);
    expect(L('water_river').paint['line-color']).toBe(water);
    // buildings: the colour they had half see-through on the land, now solid: a clear step darker than the land, still
    // pale, and the same on a park or a school ground (see-through, a building on green was a grey-green smudge)
    const drawn = (lum(t.colors.building) + lum(t.colors.earth)) / 2;
    expect(t.look.buildingsSolid).toBe(true);
    expect(L('buildings').paint).toEqual({ 'fill-color': '#E3E7EB', 'fill-opacity': 1 }); // #D2D8DF, half, on #F4F5F7
    expect(s.layers.findIndex((l) => l.id === 'buildings')).toBeGreaterThan(s.layers.findIndex((l) => l.id === 'landuse_urban_green'));
    // an industrial block is lighter than Day's, so a solid building stands out from it as much as it did see-through
    expect(lum(t.colors.industrial) - drawn).toBeGreaterThanOrEqual(8);
    expect(lum(t.colors.earth) - drawn).toBeGreaterThanOrEqual(12); // CIEDE2000 3.4 on the picture (map-review, check C3)
    expect(lum(t.colors.earth) - drawn).toBeLessThanOrEqual(20);
    // by opacity, not minzoom or a missing layer: the layer list stays Day's, and a style swap undoes it
    expect(L('buildings_outline').paint['line-opacity']).toEqual(['step', ['zoom'], 0, 16, 1]);
    expect(L('boundaries').paint['line-opacity']).toEqual(['step', ['zoom'], 1, 15, 0]);
    expect(L('boundaries_country').paint['line-opacity']).toBeUndefined();
    expect(L('boundaries', d).paint['line-opacity']).toBeUndefined();
    expect(L('buildings_outline', d).paint['line-opacity']).toBeUndefined();
    const withLook = (look) => ({ ...t, look: { ...t.look, ...look } });
    expect(checkTheme(withLook({ boundariesUntil: 'never' })).join()).toContain('boundariesUntil');
    expect(checkTheme(withLook({ buildingEdgeFrom: 0 })).join()).toContain('buildingEdgeFrom');
  });
  it('Streets: a copy of Day with tinted main roads and side streets at their real width close up; Day is not touched', () => {
    const t = THEMES.find((x) => x.id === 'streets');
    const dayFile = JSON.parse(readFileSync(new URL('../../src/skins/day.json', import.meta.url), 'utf8'));
    expect(THEMES[0]).toEqual({ ...dayFile, bestFor: 'Everyday professional work' });
    // Day's colours, but for the main-road tint, the three colours rule 10 does not allow outside Day, and the two
    // that keep the base quiet under a study road: paler water, and buildings that still read as shapes
    const changed = Object.keys(dayFile.colors).filter((k) => t.colors[k] !== dayFile.colors[k]).sort();
    expect(changed).toEqual(['building', 'industrial', 'label-water', 'poi-blue', 'road-highway', 'road-major', 'water', 'water-label']);
    const s = themeStyle('streets', OPTS);
    const d = themeStyle('day', OPTS);
    const L = (id, style = s) => style.layers.find((l) => l.id === id);
    const at = (expr, zoom) => expr[expr.indexOf(zoom) + 1];
    // the same layers, and one that draws nothing: it keeps channel names off the streets
    expect(s.layers.map((l) => l.id).filter((id) => id !== 'roads_name_guard')).toEqual(d.layers.map((l) => l.id));
    // main roads: a soft tint, plainly not the land colour, and not a loud one
    expect(L('roads_major').paint['line-color']).toBe('#EAE3D6');
    expect(L('roads_bridges_major').paint['line-color']).toBe('#EAE3D6');
    expect(chroma('#EAE3D6')).toBeLessThanOrEqual(32);
    expect(JSON.stringify(L('roads_minor').paint['line-color'])).not.toMatch(/#(?!FFFFFF)[0-9A-F]{6}/i);
    // widths: as Day up to zoom 15, real widths from 16 (a side street about 10 m, a main road carriageway about 13 m)
    for (const id of ['roads_minor', 'roads_major']) for (const z of [12, 15]) expect(at(L(id).paint['line-width'], z), `${id} at ${z}`).toBe(at(L(id, d).paint['line-width'], z));
    expect(at(L('roads_minor').paint['line-width'], 17)).toBe(20);
    expect(at(L('roads_major').paint['line-width'], 17)).toBe(26);
    expect(at(L('roads_major').paint['line-width'], 17)).toBeGreaterThan(at(L('roads_minor').paint['line-width'], 17));
    // the edge follows the road: same width curve on the edge layers, bridges too
    for (const [fill, edges] of [['roads_minor', ['roads_minor_casing', 'roads_bridges_minor_casing']], ['roads_major', ['roads_major_casing_late', 'roads_bridges_major_casing']]]) {
      for (const e of edges) for (const z of [15, 16, 17, 18, 20]) expect(at(L(e).paint['line-gap-width'], z), `${e} at ${z}`).toBe(at(L(fill).paint['line-width'], z));
    }
    // alleys, ramps and freeways keep Day's widths
    for (const id of ['roads_minor_service', 'roads_link', 'roads_highway']) expect(L(id).paint['line-width']).toEqual(L(id, d).paint['line-width']);
    expect(checkTheme({ ...t, look: { roads: { widthAt: { minor: [[17, 20], [16, 10]] } } } }).join(' ')).toContain('rising zooms');
    expect(checkTheme({ ...t, look: { roads: { widthAt: { street: [[16, 10]] } } } }).join(' ')).toContain('not a road class');
  });
  it('Streets: footpaths cannot be taken for a street, sidewalks and crossings are not drawn, and streets have round corners', () => {
    const t = THEMES.find((x) => x.id === 'streets');
    const s = themeStyle('streets', OPTS);
    const d = themeStyle('day', OPTS);
    const L = (id, style = s) => style.layers.find((l) => l.id === id);
    // Day draws them as white strips that widen with zoom; here one thin grey dashed line, from zoom 17: further out,
    // and in the far half of a tilted view, they are rows of dashes beside every street
    expect(L('roads_other', d).paint['line-color']).toBe('#FFFFFF');
    for (const id of ['roads_other', 'roads_bridges_other', 'roads_tunnels_other']) {
      expect(L(id).paint, id).toMatchObject({ 'line-color': '#B4BBC3', 'line-width': 1, 'line-dasharray': [3, 3],
        'line-opacity': ['step', ['zoom'], 0, 17, 1] });
      expect(L(id).filter.at(-1), id).toEqual(['!in', 'kind_detail', 'sidewalk', 'crossing']);
      expect(L(id).filter.slice(0, -1), id).toEqual(L(id, d).filter);
      expect(L(id).layout['line-cap'], id).toBe('butt'); // round ends would close the gaps of a 1 px dashed line
    }
    expect(chroma('#B4BBC3')).toBeLessThanOrEqual(32);
    // no edge beside a footpath or a footbridge: the edge is what made them look like streets
    for (const id of ['roads_bridges_other_casing', 'roads_tunnels_other_casing']) expect(L(id).paint['line-opacity'], id).toBe(0);
    // streets: round ends and corners; a bridge's edge keeps its square end
    for (const id of ['roads_minor', 'roads_major', 'roads_minor_service', 'roads_link', 'roads_highway', 'roads_minor_casing', 'roads_major_casing_late', 'roads_bridges_major']) {
      expect(L(id).layout, id).toMatchObject({ 'line-cap': 'round', 'line-join': 'round' });
    }
    for (const id of ['roads_bridges_major_casing', 'roads_bridges_minor_casing']) expect(L(id).layout, id).toMatchObject({ 'line-cap': 'butt', 'line-join': 'round' });
    for (const id of ['roads_minor', 'roads_major']) expect(L(id, d).layout?.['line-join'], id).toBeUndefined(); // Day as it was
    // alleys and parking aisles are streets, not paths
    expect(L('roads_minor_service').paint['line-color']).toBe('#FFFFFF');
    const bad = checkTheme({ ...t, look: { roads: { paths: { color: 'grey', width: 0, dash: [3], hide: 'sidewalk' } } } }).join(' | ');
    for (const part of ['look.roads.paths.color', 'look.roads.paths.width', 'look.roads.paths.dash', 'look.roads.paths.hide']) expect(bad).toContain(part);
  });
  it('Streets: soft street edges, alleys only from zoom 17, names that keep their size in a tilted view; Day has none of it', () => {
    const t = THEMES.find((x) => x.id === 'streets');
    const s = themeStyle('streets', OPTS);
    const d = themeStyle('day', OPTS);
    const L = (id, style = s) => style.layers.find((l) => l.id === id);
    for (const id of ['roads_minor_casing', 'roads_major_casing_late', 'roads_minor_service_casing']) {
      expect(L(id).paint['line-blur'], id).toBe(0.4);
      expect(L(id, d).paint['line-blur'], id).toBeUndefined();
    }
    for (const id of ['roads_minor_service', 'roads_minor_service_casing']) {
      expect(L(id).paint['line-opacity'], id).toEqual(['step', ['zoom'], 0, 17, 1]);
      expect(L(id, d).paint['line-opacity'], id).toBeUndefined();
    }
    expect(L('roads_minor').paint['line-opacity']).toBeUndefined(); // streets themselves are always drawn
    // a channel's name is not written across a street: the streets take that room first, with marks that are not drawn,
    // placed after the street names (the layers above) and before the channel names (the layer below)
    const guard = s.layers.findIndex((l) => l.id === 'roads_name_guard');
    expect(s.layers[guard - 1].id).toBe('water_waterway_label');
    expect(guard).toBeLessThan(s.layers.findIndex((l) => l.id === 'roads_labels_minor'));
    expect(s.layers[guard].paint).toEqual({ 'text-opacity': 0 });
    expect(s.layers[guard].layout).toMatchObject({ 'symbol-placement': 'line', 'symbol-spacing': 24 });
    expect(L('roads_name_guard', d)).toBeUndefined();
    for (const id of ['roads_labels_major', 'roads_labels_minor', 'water_waterway_label']) {
      expect(L(id).layout['text-pitch-alignment'], id).toBe('viewport');
      expect(L(id, d).layout['text-pitch-alignment'], id).toBeUndefined();
    }
    expect(validateStyleMin(s)).toEqual([]);
    const bad = checkTheme({ ...t, look: { roads: { edgeBlur: 3, alleysFrom: 40, paths: { ...t.look.roads.paths, late: { kinds: 'footway', from: 12 } } },
      details: { bike: { color: '#00FF00', width: 0 }, lanes: { inside: true } } } }).join(' | ');
    for (const part of ['look.roads.edgeBlur', 'look.roads.alleysFrom', 'look.roads.paths.late', 'look.details.bike.width', 'look.details.lanes']) expect(bad).toContain(part);
    expect(checkTheme({ ...t, look: { details: { bike: { color: '#00FF00', width: 1 } } } }).join(' ')).toContain('too colourful');
  });
  it('a broken theme file is caught in plain words', () => {
    const bad = { ...THEMES[3], look: { rivers: 'blue', patterns: [{ on: 'sky', kind: 'zigzag', ink: 'black', minzoom: 3 }], roads: { edge: { motorway: '#000000' } } } };
    const p = checkTheme(bad).join(' | ');
    for (const part of ['only water, park, buildings or built', 'look.rivers', 'zigzag', 'pattern ink', 'minzoom', 'not a road class']) expect(p).toContain(part);
    expect(checkTheme({ ...THEMES[1], bestFor: '' })).toContain('"bestFor" is missing');
    expect(checkTheme({ ...THEMES[1], colors: { ...THEMES[1].colors, measure: '#F0F0F0' } }).join(' ')).toContain('data colour');
  });
  it('patterns are small see-through images in the ink colour', () => {
    const img = patternImage(patternName('hatch', '#1a1a1a'));
    expect(img.data.length).toBe(img.width * img.height * 4);
    const alphas = [...img.data].filter((_, i) => i % 4 === 3);
    expect(Math.max(...alphas)).toBeGreaterThan(90); // a thin pale line: never fully solid
    const rule = patternImage(patternName('rule45', '#bdb5a6'));
    expect([rule.width, rule.height, rule.pixelRatio]).toEqual([17, 17, 2]); // 8.5 px: lines 6 px apart at 45 degrees
    expect(rule.data[3]).toBeGreaterThan(90); // ink in the corner, where the diagonal passes
    expect(rule.data[(8 * 17 + 0) * 4 + 3]).toBe(0); // paper half-way between two lines
    expect(patternImage('aitt-pat/halftone/1A1A1A')).toBeNull();
    expect(Math.min(...alphas)).toBe(0);
    expect([...img.data.slice(0, 3)]).toEqual([0x1a, 0x1a, 0x1a]);
    expect(patternImage('townspot')).toBeNull();
    expect(patternImage('aitt-pat/nope/000000')).toBeNull();
  });
});
