#!/usr/bin/env node
// Step 3 of a round: measure the 'code' checks, add the readers' answers, give the score and say what happens next.
//   node map-review/score.mjs <target> <round>
// Reads rounds/<target>/<round>/ (pictures, facts.json, read-*.json). Writes measured.json, score.json and report.md there.
// Run it before the readers too: it then writes measured.json only, so they don't spend time on what code can measure.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { load, patch, deltaE, spanWidth, jagged, label } from './lib/pixels.mjs';
import { compareControl } from './lib/control.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), [target, roundArg] = process.argv.slice(2), round = Number(roundArg);
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8')), has = fs.existsSync;
const card = read(path.join(here, 'scorecard.json')), views = read(path.join(here, 'views.json')), t = views.targets[target];
if (!t || !Number.isInteger(round)) { console.error('Use: node map-review/score.mjs <target> <round number>'); process.exit(2); }
const base = path.join(process.env.MAP_REVIEW_ROUNDS || path.join(here, 'rounds'), target), dir = path.join(base, String(round));

// The ruler stays the same from the first round to the last: a round scored with a changed card can't be compared.
const lockFile = path.join(base, 'lock.json');
const lock = crypto.createHash('sha256').update(JSON.stringify([card, t, t.truth ? read(path.join(here, t.truth)) : null])).digest('hex').slice(0, 16);
if (has(lockFile) && read(lockFile).lock !== lock) { console.error('STOP: the scorecard or the views changed since round 0. Put them back, or start again at round 0 in an empty rounds folder.'); process.exit(3); }
if (!has(lockFile)) fs.writeFileSync(lockFile, JSON.stringify({ lock, at: new Date().toISOString() }));

const facts = has(path.join(dir, 'facts.json')) ? read(path.join(dir, 'facts.json')) : {};
const truth = t.truth ? read(path.join(here, t.truth)) : null;   // what OpenStreetMap says about signals and stop signs here
const control = {}, some = (l) => [...new Set(l)].slice(0, 4).join('; ') + (new Set(l).size > 4 ? '; and more' : '');
for (const v of t.views) { const f = facts[v.id]; if (!truth || !f?.control) continue; const a = f.area.map((x, i) => (i < 2 ? Math.max(x, truth.area[i]) : Math.min(x, truth.area[i])));
  if (a[0] < a[2] && a[1] < a[3]) control[v.id] = compareControl(truth.places, f.control, a); }
const pics = {};
for (const v of t.views) if (has(path.join(dir, `${v.id}.png`))) pics[v.id] = await load(path.join(dir, `${v.id}.png`));
const inside = (x, y, b) => x >= b[0] && y >= b[1] && x <= b[2] && y <= b[3];
const step = (v, c) => (v >= c.full_at ? 2 : v >= c.half_at ? 1 : 0), stepLow = (v, c) => (v <= c.full_at ? 2 : v <= c.half_at ? 1 : 0);
const r1 = (n) => Math.round(n * 10) / 10, pct = (n) => `${r1(n * 100)}%`;

const widths = (img, p) => { const c = patch(img, p.main), s = patch(img, p.side, 0); return { main: spanWidth(img, p.mainScan, c, 1.5), side: spanWidth(img, p.sideScan, s, 1.5) }; };
async function compareWidths(viewId) {
  const ct = views.targets[t.reference ? target : t.compare], v = ct?.views.find((x) => x.id === viewId);
  const f = path.join(here, 'rounds', t.reference ? target : t.compare, '0', `${viewId}.png`);
  return v && has(f) ? widths(await load(f), v.probes) : null;
}
const measures = {
  road: (v, img, c) => { const p = v.probes; if (!p.main) return null; const d = deltaE(patch(img, p.main), patch(img, p.land)), w = widths(img, p), ratio = w.side ? w.main / w.side : 0;
    const s = step(d, c); return { s: s === 2 && ratio < c.ratio ? 1 : s, say: `color difference ${r1(d)}, ${r1(ratio)} times a side street's width` }; },
  width: async (v, img, c) => { if (!v.probes.mainScan) return null; const mine = widths(img, v.probes), ref = await compareWidths(v.id); if (!ref) return null;
    const a = mine.main / ref.main, b = mine.side / ref.side; return { s: step(Math.min(a, b), c), say: `main road ${mine.main} px against ${ref.main}, side street ${mine.side} px against ${ref.side}` }; },
  building: (v, img, c) => { if (v.probes.noBuildings) return { s: 0, say: 'no buildings drawn' }; if (!v.probes.building) return null; const d = deltaE(patch(img, v.probes.building), patch(img, v.probes.land)); return { s: step(d, c), say: `color difference ${r1(d)}` }; },
  panels: (v, img, c) => { if (!v.panels) return null; const a = v.panels.reduce((n, b) => n + (b[2] - b[0]) * (b[3] - b[1]), 0) / (img.w * img.h); return { s: stepLow(a, c), say: `${pct(a)} of the map` }; },
  framing: (v, img, c) => { const m = facts[v.id]?.marks, s = m?.shown ? m.span : v.picked ? Math.max((v.picked[2] - v.picked[0]) / img.w, (v.picked[3] - v.picked[1]) / img.h) : null; return s === null ? null : { s: step(s, c), say: `the picked crashes span ${pct(s)}` }; },
  lock: (v) => { const f = facts[v.id]; if (!f?.found || !f.marks) return null; const free = f.can.pan || f.can.turn || f.can.keys;
    return { s: f.marks.inView < f.marks.shown ? 0 : free ? 1 : 2, say: `${f.marks.inView} of ${f.marks.shown} picked crashes in view; ${free ? 'the view can be moved or turned' : 'zoom only'}` }; },
  jagged: (v, img, c) => { const masked = { ...img, at: (x, y) => ((v.ignore ?? []).some((b) => inside(x, y, b)) ? [128, 128, 128] : img.at(x, y)) }, j = jagged(masked);
    if (j.squares < 10) return null; const f = facts[v.id], solid = (v.probes.threeD ?? []).some((b) => jagged(img, b).jagged > 0);
    return { s: solid ? 0 : stepLow(j.jagged / j.squares, c), say: `${j.jagged} of ${j.squares} squares jagged${solid ? ', and a 3D shape is jagged' : ''}${f?.smoothing === false ? '; edge smoothing is switched off in the map' : ''}`, where: j.where }; },
  text: (v, img, c) => { const sizes = (v.probes.smallText ?? []).map((b) => label(img, b)); if (!sizes.length) return null; const m = sizes.reduce((a, b) => (b.px < a.px ? b : a));
    return { s: m.contrast < c.contrast ? 0 : step(m.px, c), say: `letters ${m.px} px tall, contrast ${r1(m.contrast)} to 1` }; },
  signals: (v, _i, c) => { const r = control[v.id]; if (!r) return null; const close = c.complete.includes(v.id);
    return { s: r.many.length || r.strays ? 0 : close && r.none.length ? 1 : 2, say: `${r.signals} signalized intersections in view: ${r.one} with one icon, ${r.many.length} with more${r.many.length ? ` (${some(r.many)})` : ''}, ${r.none.length} with none${r.strays ? `; ${r.strays} icons where there is no signal` : ''}` }; },
  stops: (v, _i, c) => { const r = control[v.id]; if (!r) return null; const close = c.complete.includes(v.id);
    return { s: r.wrong ? 0 : close && r.missing.length ? 1 : 2, say: `${r.wrong} signs where the data shows no stopping leg; ${r.matched} of ${r.stops} known stopping legs have their sign${close && r.missing.length ? ` (missing: ${some(r.missing)})` : ''}; ${r.notSaid.length} crossings where the data doesn't say` }; },
  clean: (v, _i, c) => { const f = facts[v.id]; if (!f) return null; return { s: !f.found || f.errors.length || !f.tilesLoaded ? 0 : f.frameMs95 <= c.full_at ? 2 : 1, say: `${f.errors.length} errors, ${f.frameMs95 ?? '?'} ms a frame` }; },
};

const applies = (c, v) => !c.views || c.views.includes(v.id);
const usable = card.checks.filter((c) => !c.later && (!t.only || t.only.includes(c.id)) && (c.needs !== 'data' || t.data || target === 'selftest') && (c.needs !== 'truth' || t.truth) && !(t.reference && (c.live || c.ownerRule)) && t.views.some((v) => applies(c, v)));
const measured = {};
for (const c of usable.filter((x) => x.how === 'code')) for (const v of t.views) {
  if (!applies(c, v) || (!pics[v.id] && !c.live)) continue;
  const m = await measures[c.measure](v, pics[v.id], c); if (!m) continue;
  if (!measured[c.id] || m.s < measured[c.id].s) measured[c.id] = { ...m, view: v.id };
}
fs.writeFileSync(path.join(dir, 'measured.json'), JSON.stringify(measured, null, 1));

const reads = fs.readdirSync(dir).filter((f) => /^read-.+\.json$/.test(f)).map((f) => read(path.join(dir, f)));
if (!reads.length) { console.log('Measured. No readers yet, so no score:'); for (const [k, m] of Object.entries(measured)) console.log(`  ${k} ${['zero', 'half', 'full'][m.s]}: ${m.say} (${m.view})`); process.exit(0); }

let agree = 0, twice = 0;
const rows = usable.map((c) => {
  if (c.how === 'code') { const m = measured[c.id]; return { ...pick(c), s: m ? m.s : null, say: m?.say ?? (c.live ? 'needs the live page' : 'nothing to measure in these views'), view: m?.view, where: m?.where }; }
  if (reads.some((r) => r.checks?.[c.id]?.score === 'na')) return null;   // nothing of this kind on this map
  const got = reads.map((r) => ({ read: r.read, ...r.checks?.[c.id] })).filter((x) => [0, 1, 2].includes(x.score));
  if (!got.length) return { ...pick(c), s: null, say: 'not read' };
  if (got.length > 1) { twice++; if (new Set(got.map((x) => x.score)).size === 1) agree++; }
  const low = got.reduce((a, b) => (b.score < a.score ? b : a));
  return { ...pick(c), s: low.score, say: low.why, view: low.view, faults: low.faults ?? [], reads: got.map((x) => x.score), split: new Set(got.map((x) => x.score)).size > 1 };
}).filter(Boolean);
function pick(c) { return { id: c.id, who: c.who, how: c.how, name: c.name }; }

const tested = rows.filter((r) => r.s !== null), points = tested.reduce((n, r) => n + (r.s * card.points) / 2, 0), most = tested.length * card.points;
const score = most ? Math.round((1000 * points) / most) / 10 : 0;
const must = card.pass.mustBeFull.filter((id) => rows.some((r) => r.id === id && r.s !== 2)), zeros = rows.filter((r) => r.s === 0).map((r) => r.id), untested = rows.filter((r) => r.s === null).map((r) => r.id);
const passed = score >= card.pass.score && !zeros.length && !must.length && !untested.length;

const past = []; for (let i = 0; i < round; i++) { const f = path.join(base, String(i), 'score.json'); if (has(f)) past.push(read(f)); }
const kept = past.filter((p) => p.verdict !== 'UNDO'), best = kept.at(-1) ?? null;
const fell = best ? rows.filter((r) => { const b = best.rows.find((x) => x.id === r.id); return b && b.s !== null && r.s !== null && r.s < b.s; }).map((r) => r.id) : [];
const verdict = !best ? 'START' : score > best.score && !fell.length ? 'KEEP' : 'UNDO';
const gains = [...past, { score, verdict }].slice(1).map((p, i) => (p.verdict === 'UNDO' ? 0 : p.score - (past.slice(0, i + 1).filter((q) => q.verdict !== 'UNDO').at(-1)?.score ?? 0)));
const stalled = gains.length >= card.stop.stalledRounds && gains.slice(-card.stop.stalledRounds).every((g) => g <= 0);
// what is left: when every fault still open needs data that isn't free, more rounds can't help
const open = tested.filter((r) => r.s !== 2), onlyData = open.length > 0 && open.every((r) => r.faults?.length && r.faults.every((x) => x.free === 'no'));
const next = t.reference ? 'REFERENCE' : passed ? 'STOP: passed' : onlyData ? "STOP: what is left needs data that isn't free" : stalled ? `STOP: ${card.stop.stalledRounds} rounds in a row with no gain` : 'GO ON';

const result = { target, round, score, points, most, passed, zeros, must, untested, verdict, fell, next, agreement: twice ? { same: agree, of: twice } : null, rows };
fs.writeFileSync(path.join(dir, 'score.json'), JSON.stringify(result, null, 1));
const word = (s) => (s === null ? 'not tested' : ['zero', 'half', 'full'][s]);
fs.writeFileSync(path.join(dir, 'report.md'), `# ${t.name}: round ${round}

**${score} of 100** (${points} of ${most} points tested; pass is ${card.pass.score}). ${verdict === 'UNDO' ? `Undo this round: ${fell.length ? `${fell.join(', ')} got worse` : 'the score did not rise'}. ` : ''}Next: ${next}.
${twice ? `Readers gave the same answer on ${agree} of ${twice} checks; where they differed the lower one counts.\n` : ''}${untested.length ? `Not tested: ${untested.join(', ')}. A map can't pass until every check is tested.\n` : ''}
${Object.keys(control).length ? `\nNo stop sign is drawn where OpenStreetMap doesn't say which leg stops. In these views:\n${Object.entries(control).map(([v, r]) => `- ${v}: ${r.notSaid.length} crossings${r.notSaid.length && r.notSaid.length < 25 ? ` (${r.notSaid.join('; ')})` : ''}${r.partly.length ? `; one more leg not said at ${r.partly.join('; ')}` : ''}`).join('\n')}\n` : ''}
| Check | | Result | Why |
|---|---|---|---|
${rows.map((r) => `| ${r.id} ${r.name} | ${r.how === 'code' ? 'measured' : 'read'} | ${word(r.s)}${r.split ? ' (readers differed)' : ''} | ${String(r.say).replaceAll('|', '/')}${r.view ? ` (${r.view})` : ''} |`).join('\n')}
`);
console.log(`${t.name}, round ${round}: ${score} of 100. ${verdict}. Next: ${next}.${untested.length ? ` Not tested: ${untested.join(', ')}.` : ''}${twice ? ` Readers agreed on ${agree} of ${twice}.` : ''}`);
