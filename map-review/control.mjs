#!/usr/bin/env node
// Builds the truth file for checks Q7 and Q8 from OpenStreetMap, and the list of crossings where it doesn't say which leg stops.
//   node map-review/control.mjs <overpass.json> <west,south,east,north> <name>
// Get overpass.json from https://overpass-api.de/api/interpreter with this query (south,west,north,east there), free:
//   [out:json];way[highway~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street)(_link)?$"]
//   (33.886,-118.345,33.920,-118.308)->.w;.w out body;node(w.w)->.n;.n out skel;node.n[highway];out body;
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readControl } from './lib/control.mjs';

const [file, box, name] = process.argv.slice(2), area = box?.split(',').map(Number);
if (!name || area.length !== 4 || area.some(Number.isNaN)) { console.error('Use: node map-review/control.mjs <overpass.json> <west,south,east,north> <name>'); process.exit(2); }
const osm = JSON.parse(fs.readFileSync(file, 'utf8')), r6 = (n) => Math.round(n * 1e6) / 1e6, spot = (s) => ({ name: s.name, lon: r6(s.lon), lat: r6(s.lat) });
const places = readControl(osm).places.filter((p) => p.lon >= area[0] && p.lat >= area[1] && p.lon <= area[2] && p.lat <= area[3])
  .map((p) => ({ name: p.name, control: p.control, ...(p.all ? { all: true } : {}), lon: r6(p.lon), lat: r6(p.lat), spread: Math.round(p.spread), stops: p.stops.map(spot), unsaid: p.control === 'stop' ? p.unsaid.map(spot) : [] })).sort((a, b) => a.name.localeCompare(b.name) || a.lat - b.lat);
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'truth'), day = osm.osm3s?.timestamp_osm_base?.slice(0, 10) ?? 'unknown day', of = (c) => places.filter((p) => p.control === c), row = (p) => JSON.stringify(p);
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, `${name}.json`), `{"source": "OpenStreetMap contributors, Open Database License (ODbL)", "day": "${day}", "area": ${JSON.stringify(area)}, "places": [\n${places.map(row).join(',\n')}\n]}\n`);
const partly = of('stop').filter((p) => p.unsaid.length), list = (l) => l.map((p) => `- ${p.name} (${p.lat.toFixed(5)}, ${p.lon.toFixed(5)})`).join('\n');
fs.writeFileSync(path.join(dir, `${name}-not-said.md`), `# Where OpenStreetMap doesn't say which leg stops: ${name}

OpenStreetMap contributors, Open Database License, ${day}. No stop sign is drawn at these ${of('not said').length} crossings. ${of('stop').length} other crossings
without a signal do have it (${of('stop').filter((p) => p.all).length} are all-way stops), and ${of('signal').length} are signalized.

${list(of('not said'))}

## One leg has a stop sign, the other leg of the same street isn't said

${list(partly) || 'None.'}
`);
console.log(`${places.length} places: ${of('signal').length} signalized, ${of('stop').length} with known stop signs, ${of('not said').length} not said, ${partly.length} partly.`);
