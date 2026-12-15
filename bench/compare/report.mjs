// Turns results/latest.json into the Markdown tables of docs/BENCHMARKS.md, between the compare:tables markers.
//   node report.mjs                 rewrite the tables in ../../docs/BENCHMARKS.md
//   node report.mjs --print         print them
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const res = JSON.parse(readFileSync(path.join(here, args.find((a) => a.endsWith('.json')) ?? 'results/latest.json'), 'utf8'));
if (res.meta.trial && !args.includes('--print')) {
  console.error('This file is a trial run. It is not written to docs/BENCHMARKS.md. Use --print to read it.');
  process.exit(2);
}
const NAMES = { cobalt: 'Cobalt Grid', ag: 'AG Grid Community', mui: 'MUI X Data Grid', tanstack: 'TanStack Table + Virtual' };
const GRIDS = Object.keys(NAMES).filter((g) => res.sessions.some((s) => s.grid === g));
const SIZES = res.meta.settings.sizes;
// MUI X (MIT) draws one page of 100 rows. Its first render at a large size is not a render of that many rows.
const PAGED = new Set(['mui']);
const LARGE = 10_000;
const sizeName = (n) => (n >= 1e6 ? `${n / 1e6}M` : `${n / 1e3}k`) + ' rows';

const nums = (xs) => xs.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
const median = (xs) => {
  const s = nums(xs);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const ms = (x) => (x < 10 ? x.toFixed(1) : x < 1000 ? x.toFixed(0) : (x / 1000).toFixed(2) + ' s');
const msOnly = (x) => (x < 100 ? x.toFixed(1) : x.toFixed(0));
const cell = (vals, fmt = ms, total = vals.length) => {
  const s = nums(vals);
  if (!s.length) return total ? 'failed' : 'n/a';
  const base = `${fmt(median(s))}`;
  const spread = s.length > 1 ? ` (${fmt(s[0])} to ${fmt(s[s.length - 1])})` : '';
  return base + spread + (s.length < total ? ` [${s.length} of ${total} runs]` : '');
};
const pick = (grid, n) => res.sessions.filter((s) => s.grid === grid && s.rows === n);
const get = (grid, n, f) => pick(grid, n).map(f);
const table = (head, rows, left = false) => ['| ' + head.join(' | ') + ' |', '| ' + head.map((h, i) => (i && !left ? '---:' : '---')).join(' | ') + ' |', ...rows.map((r) => '| ' + r.join(' | ') + ' |')].join('\n');
const kb = (b) => (b / 1024).toFixed(1) + ' kB';
const mb = (x) => x.toFixed(0) + ' MB';

const out = [];
const m = res.meta;
if (m.trial) out.push('TRIAL, machine under load, not comparable. ' + m.trial.note, '');
out.push(`Run on ${m.date.slice(0, 10)} at commit ${m.commit || 'unknown'}, in ${m.minutes} minutes. Load average at the start ${m.loadAverageStart.join(' ')}, at the end ${m.loadAverageEnd.join(' ')} (1, 5 and 15 minutes).`);
out.push('');
out.push(table(['Item', 'Value'], [
  ['Machine', `${m.machine.cpu}, ${m.machine.cores} cores, ${m.machine.memoryGB} GB, ${m.machine.os}`],
  ['Browser', `${m.browser.name} ${m.browser.version}, Playwright ${m.browser.playwright}, headless`],
  ['Node', m.machine.node],
  ['Page', `Viewport 1280 by 800. Each grid is 1280 by 720 px, 20 columns of 120 px, rows of 28 px, a header of 32 px where the grid lets it be set.`],
  ['Runs', SIZES.map((n) => `${sizeName(n)}: ${m.settings.runs[n]}`).join(', ') + '. Each run is a fresh browser and a fresh page.'],
  ...Object.entries(m.versions).map(([k, v]) => [k, v]),
], true));
out.push('');

out.push('#### First render');
out.push('');
out.push('Time from the call that starts rendering until the first data row is in the DOM. The rows are already generated in memory. Median, with the fastest and slowest run in brackets.');
out.push('');
out.push(table(['Grid', ...SIZES.map(sizeName)], GRIDS.map((g) => [NAMES[g], ...SIZES.map((n) => {
  const runs = pick(g, n);
  const fails = runs.filter((s) => s.firstRenderMs == null);
  const c = cell(runs.map((s) => s.firstRenderMs), ms, runs.length);
  if (PAGED.has(g) && n > LARGE) return 'not compared, one page of 100 rows';
  if (PAGED.has(g)) return c + ' (one page of 100 rows)';
  return fails.length && fails.length === runs.length ? `did not finish in 120 s` : c;
})])));
out.push('');

if (GRIDS.some((g) => PAGED.has(g))) out.push('', 'MUI X Data Grid (MIT) allows at most 100 rows a page, so it draws 100 rows at every size. Its 10,000 row time is for one page and is not like for like with the virtualised grids. At 100,000 and 1,000,000 rows it is left out of every table, because it does not render that many rows.');
out.push('');
out.push('#### Memory after load');
out.push('');
out.push('JS heap in use after the first render, one second of idle and two forced garbage collections. The last column of each pair takes off the heap of a page that holds the same rows and React and no grid. DOM nodes, images and the browser process are not counted.');
out.push('');
out.push(table(['Grid', ...SIZES.flatMap((n) => [`${sizeName(n)}: heap`, 'over rows alone'])], [
  ['Rows and React only', ...SIZES.flatMap((n) => [cell(get('baseline', n, (s) => s.heapMB), mb, pick('baseline', n).length), '0'])],
  ...GRIDS.map((g) => [NAMES[g], ...SIZES.flatMap((n) => {
    if (PAGED.has(g) && n > LARGE) return ['not compared, one page of 100 rows', '']
    const h = median(get(g, n, (s) => s.heapMB));
    const b = median(get('baseline', n, (s) => s.heapMB));
    return [cell(get(g, n, (s) => s.heapMB), mb, pick(g, n).length), h == null || b == null ? 'n/a' : mb(h - b)];
  })]),
]));
out.push('');

out.push('#### Scrolling');
out.push('');
out.push(`A script moves the scroll position ${m.settings.scrollPxPerFrame} px (20 rows) every animation frame for ${m.settings.scrollMs / 1000} seconds, turning round at each end. Frame times are the gaps between animation frames. Headless Chromium here runs at 60 Hz, so 16.7 ms is a clean frame. Median across runs of each run's p50, p95 and worst frame, then the number of frames over 25 ms in a run.`);
out.push('');
for (const n of SIZES) {
  out.push(`${sizeName(n)}:`);
  out.push('');
  out.push(table(['Grid', 'p50 (ms)', 'p95 (ms)', 'Worst (ms)', 'Frames over 25 ms'], GRIDS.map((g) => {
    const sc = pick(g, n).map((s) => s.scroll).filter(Boolean);
    if (PAGED.has(g)) return [NAMES[g], 'not run', '', '', n > LARGE ? 'not compared, one page of 100 rows' : 'one page of 100 rows, so a scroll is per page'];
    if (sc.length && sc.every((x) => x.skipped)) return [NAMES[g], 'not run', '', '', sc[0].skipped];
    const ok = sc.filter((x) => x.p50 != null);
    const f = (k) => cell(ok.map((x) => x[k]), msOnly, pick(g, n).length);
    return [NAMES[g], f('p50'), f('p95'), f('max'), cell(ok.map((x) => x.over25ms), (v) => String(Math.round(v)), pick(g, n).length)];
  })));
  out.push('');
}

const action = (title, key, note) => {
  out.push(`#### ${title}`);
  out.push('');
  out.push(note);
  out.push('');
  if (GRIDS.some((g) => PAGED.has(g))) out.push('MUI X Data Grid numbers are per page of 100 rows. The other grids draw the rows in view of the whole data set.', '');
  out.push(table(['Grid', ...SIZES.flatMap((n) => [`${sizeName(n)}: first`, 'repeat'])], GRIDS.map((g) => [NAMES[g], ...SIZES.flatMap((n) => {
    const runs = pick(g, n);
    if (PAGED.has(g) && n > LARGE) return ['not compared, one page of 100 rows', '']
    const v = (f) => cell(runs.map((s) => s[key]?.[f]), ms, runs.length);
    const bad = runs.filter((s) => s[key] && s[key].verified === false).length;
    const first = v('first');
    return [first + (bad ? ` (result not as expected in ${bad} runs)` : ''), v('repeat')];
  })])));
  out.push('');
};
action('Sort a column', 'sort', 'A real mouse click on the Score header. Time from the click event, the same event for every grid, to the DOM change that shows the lowest score in the first row. Repeat is the second click, which sorts descending and ends when the highest score is first. A result is marked when the first sort was not ascending.');
action('Filter a column', 'filter', 'Country contains "Ger", set through each grid\'s own API, then cleared, then "Fra" for the repeat. Time from the call to the DOM change that shows Germany, or France for the repeat, in the first row. Every grid filters in the browser and none waits on a server.');
action('Edit a cell', 'edit', 'Double click a Name cell, select all, type ZZZ, press Enter. Time from the Enter key event to the DOM change that shows ZZZ in the cell. The edit goes through the model or state of each grid. Row 3 for the first edit and row 4 for the repeat.');

out.push('#### Measurement floor');
out.push('');
const fl = median(res.sessions.map((s) => s.floorMs));
out.push(`Times above stop at the DOM change and have nothing taken off. For comparison, the earlier method of polling every frame and waiting for a paint reports ${fl == null ? 'n/a' : ms(fl) + ' ms'} for a change that costs nothing, measured on a scratch element in each session (median of ${res.sessions.filter((s) => s.floorMs != null).length} sessions). A time to the next paint, kept in the JSON as firstPaint and repeatPaint, includes up to one frame at 60 Hz on top of the DOM time.`);
out.push('');
out.push('#### JavaScript and CSS size');
out.push('');
out.push('A production build of a page that renders one minimal grid, minified by Vite and gzipped at level 9. "First load" is what the page names in its HTML. "Whole build" adds every chunk the build produced, loaded or not. "Fetched in a run" is what the browser actually downloaded by the end of a 10,000 row session that rendered, edited, scrolled, filtered and sorted. "Grid share" takes off the React-only page, which holds React, ReactDOM and the page driver.');
out.push('');
const B = res.bundles;
const base = B.baseline.firstLoadJsGzip + B.baseline.firstLoadCssGzip;
const rows = [['React only (reference)', kb(base), '0', kb(B.baseline.allChunksGzip), '']];
const fetched = (g) => {
  const f = pick(g, SIZES[0]).map((s) => s.fetchedGzip && s.fetchedGzip.js + s.fetchedGzip.css).filter(Boolean);
  return f.length ? kb(median(f)) : 'n/a';
};
for (const [id, label] of [['cobalt', 'Cobalt Grid'], ['ag', 'AG Grid Community, modules used'], ['agall', 'AG Grid Community, AllCommunityModule'], ['mui', 'MUI X Data Grid'], ['tanstack', 'TanStack Table + Virtual']]) {
  const b = B[id];
  if (!b) continue;
  const first = b.firstLoadJsGzip + b.firstLoadCssGzip;
  rows.push([label, kb(first), kb(first - base), kb(b.allChunksGzip), id === 'agall' ? 'not run' : fetched(id)]);
}
out.push(table(['Page', 'First load', 'Grid share', 'Whole build', 'Fetched in a run'], rows));
out.push('');
const text = out.join('\n');

if (args.includes('--print')) console.log(text);
else {
  const file = path.resolve(here, '../../docs/BENCHMARKS.md');
  const doc = readFileSync(file, 'utf8');
  const a = '<!-- compare:tables:start -->';
  const b = '<!-- compare:tables:end -->';
  if (!doc.includes(a) || !doc.includes(b)) throw new Error('markers missing in docs/BENCHMARKS.md');
  writeFileSync(file, doc.slice(0, doc.indexOf(a) + a.length) + '\n\n' + text + '\n' + doc.slice(doc.indexOf(b)));
  console.log('updated docs/BENCHMARKS.md');
}
