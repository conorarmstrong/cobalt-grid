// Comparative benchmark: Cobalt Grid against AG Grid Community, MUI X Data Grid (MIT) and TanStack Table.
//   npm run bench                         (in this folder, or: npm run bench:vs from the repo root)
//   node run.mjs --quick                  one short run of 10,000 rows, to check the harness
//   node run.mjs --grids=cobalt,ag --sizes=10000,100000 --runs=3 --no-build
// It builds each grid page with Vite, serves the pages locally, drives them in Chromium with Playwright and writes
// results/latest.json. `node report.mjs` turns that file into the Markdown tables in docs/BENCHMARKS.md.
import { spawnSync, execSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { serve } from './serve.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).map((a) => (a.startsWith('--') ? a.slice(2).split('=') : [a, true])).map(([k, v]) => [k, v ?? true]));
const QUICK = !!args.quick;
const ALL = ['cobalt', 'ag', 'mui', 'tanstack'];
const GRIDS = args.grids ? String(args.grids).split(',') : ALL;
const SIZES = args.sizes ? String(args.sizes).split(',').map(Number) : QUICK ? [10_000] : [10_000, 100_000, 1_000_000];
const RUNS = (n) => (args.runs ? Number(args.runs) : QUICK ? 1 : n >= 1_000_000 ? 3 : 5);
const SCROLL_MS = QUICK ? 1500 : 4000;
const PX_PER_FRAME = 560; // 20 rows of 28 px, every frame
const STEP_TIMEOUT = 120_000;
const PORT = 5433;
// Final results need a quiet machine. A busy one slows and spreads every grid, so the run refuses to start, and refuses
// to write its file if the load climbed, unless --trial says this is only a check of the harness. A trial writes
// results/trial.json and marks it, and report.mjs will not put a trial in docs/BENCHMARKS.md.
const TRIAL = !!args.trial;
const MAX_LOAD = Number(args['max-load'] ?? 4);
const out = path.resolve(here, String(args.out ?? (TRIAL ? 'results/trial.json' : 'results/latest.json')));
if (os.loadavg()[0] > MAX_LOAD && !TRIAL) {
  console.error(`The 1 minute load average is ${os.loadavg()[0].toFixed(1)}, above ${MAX_LOAD}. Close other heavy programs and try again, or pass --trial to check the harness. A trial is marked and is not for publishing.`);
  process.exit(2);
}
const BUNDLE_ENTRIES = ['baseline', 'cobalt', 'ag', 'agall', 'mui', 'tanstack'];
const dist = path.join(here, 'dist');

const log = (...a) => console.log(...a);
const median = (xs) => {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const quantile = (xs, q) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] : null;
};
const race = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${what} timed out after ${ms} ms`)), ms))]);

// ---------- build ----------
if (!args['no-build']) {
  const wanted = new Set([...GRIDS, 'baseline', ...(GRIDS.includes('ag') ? ['agall'] : [])]);
  for (const e of BUNDLE_ENTRIES.filter((x) => wanted.has(x))) {
    log(`build ${e}`);
    const r = spawnSync('npx', ['vite', 'build'], { cwd: here, env: { ...process.env, BENCH_ENTRY: e }, encoding: 'utf8' });
    if (r.status !== 0) {
      console.error(r.stdout, r.stderr);
      process.exit(1);
    }
  }
}

// ---------- bundle sizes ----------
const gz = (file) => gzipSync(readFileSync(file), { level: 9 }).length;
function bundle(entry) {
  const dir = path.join(dist, entry);
  const html = readFileSync(path.join(dir, `${entry}.html`), 'utf8');
  const refs = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map((m) => m[1].replace(/^\//, ''));
  const first = { js: 0, css: 0, files: 0 };
  for (const r of new Set(refs)) {
    const f = path.join(dir, r);
    first[r.endsWith('.css') ? 'css' : 'js'] += gz(f);
    first.files++;
  }
  let all = 0;
  let allFiles = 0;
  const walk = (d) =>
    readdirSync(d).forEach((n) => {
      const f = path.join(d, n);
      if (statSync(f).isDirectory()) walk(f);
      else if (/\.(js|css)$/.test(n)) {
        all += gz(f);
        allFiles++;
      }
    });
  walk(dir);
  return { firstLoadJsGzip: first.js, firstLoadCssGzip: first.css, firstLoadFiles: first.files, allChunksGzip: all, allChunksFiles: allFiles };
}
const bundles = {};
for (const e of BUNDLE_ENTRIES) if (existsSync(path.join(dist, e, `${e}.html`))) bundles[e] = bundle(e);

// ---------- sessions ----------
const server = await serve(dist, PORT);
const browserType = chromium;
const sample = await browserType.launch();
const chromiumVersion = sample.version();
await sample.close();

async function session(grid, n) {
  const browser = await browserType.launch();
  const rec = { grid, rows: n };
  const fetched = new Set();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.on('response', (r) => {
      const u = new URL(r.url());
      if (/\.(js|css)$/.test(u.pathname)) fetched.add(u.pathname);
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message.slice(0, 200)));
    await page.goto(`http://127.0.0.1:${PORT}/${grid}/${grid}.html`);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('HeapProfiler.enable');
    rec.genMs = await page.evaluate((k) => window.__bench.load(k), n);

    // first render
    const m = await race(page.evaluate((t) => window.__bench.mount(t), STEP_TIMEOUT), STEP_TIMEOUT + 30_000, 'mount');
    rec.firstRenderMs = m.ok ? m.ms : null;
    if (!m.ok) {
      rec.error = 'first render did not finish';
      return rec;
    }
    await page.waitForTimeout(1500);

    // memory after load
    await cdp.send('HeapProfiler.collectGarbage');
    await cdp.send('HeapProfiler.collectGarbage');
    const heap = await cdp.send('Runtime.getHeapUsage');
    rec.heapMB = heap.usedSize / 1048576;
    rec.domNodes = await page.evaluate(() => window.__bench.domNodes());
    rec.floorMs = await page.evaluate(() => window.__bench.floor());
    if (grid === 'baseline') return rec;

    const step = async (name, fn) => {
      try {
        rec[name] = await race(fn(), STEP_TIMEOUT + 30_000, name);
      } catch (e) {
        rec[name] = { error: String(e.message).slice(0, 200) };
      }
    };
    const click = async (kind, key, row = 0, count = 1) => {
      const r = await page.evaluate(([k, ky, ri]) => window.__bench.rect(k, ky, ri), [kind, key, row]);
      if (!r) throw new Error(`no ${kind} ${key}`);
      await page.mouse.click(r.x, r.y, { clickCount: count });
    };

    // edit: double click a text cell, select all, type, Enter. Timed from the Enter key to the DOM change that shows the text.
    const edit = async (row) => {
      await click('cell', 'name', row, 2);
      await page.waitForTimeout(150);
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.type('ZZZ');
      await page.evaluate(([ri, t]) => window.__bench.armInput('keydown', 'Enter', { cell: [ri, 'name', 'ZZZ'] }, t), [row, STEP_TIMEOUT]);
      await page.keyboard.press('Enter');
      const r = await page.evaluate(() => window.__pending);
      return r.ok ? { ms: r.ms, paint: r.paintMs } : null;
    };
    await step('edit', async () => {
      const a = await edit(3);
      const b = await edit(4);
      return { first: a?.ms ?? null, repeat: b?.ms ?? null, firstPaint: a?.paint ?? null, repeatPaint: b?.paint ?? null };
    });
    await page.keyboard.press('Escape');

    // scroll
    if (grid === 'mui') rec.scroll = { skipped: 'paginated, 100 rows a page, so a scroll is per page' };
    else
      await step('scroll', async () => {
        const r = await page.evaluate(([px, ms]) => window.__bench.scroll(px, ms), [PX_PER_FRAME, SCROLL_MS]);
        if (!r) return { skipped: 'no scroller' };
        const f = r.frames.slice(2);
        return { frames: f.length, p50: quantile(f, 0.5), p95: quantile(f, 0.95), max: Math.max(...f), over25ms: f.filter((x) => x > 25).length, scrolledPx: r.scrolled };
      });
    await page.evaluate(() => window.__bench.resetScroll());

    // filter, by the grid's API: a text column, "contains". Done when the first row shows the expected country.
    await step('filter', async () => {
      const a = await page.evaluate((t) => window.__bench.filter('country', 'Ger', 'Germany', t), STEP_TIMEOUT);
      await page.evaluate((t) => window.__bench.clearFilter('country', 'Albania', t), STEP_TIMEOUT);
      await page.waitForTimeout(300);
      const b = await page.evaluate((t) => window.__bench.filter('country', 'Fra', 'France', t), STEP_TIMEOUT);
      await page.evaluate((t) => window.__bench.clearFilter('country', 'Albania', t), STEP_TIMEOUT);
      await page.waitForTimeout(300);
      return { first: a.ok ? a.ms : null, repeat: b.ok ? b.ms : null, firstPaint: a.ok ? a.paintMs : null, repeatPaint: b.ok ? b.paintMs : null, rowsAfter: a.count, verified: a.ok && b.ok };
    });
    await page.evaluate(() => window.__bench.resetScroll());

    // sort: click the Score header. Timed from the click event, the same event for every grid, to the DOM change that
    // shows the lowest score first (ascending first, as every grid is set to do), then the highest.
    await step('sort', async () => {
      const one = async () => {
        await page.evaluate((t) => window.__bench.armInput('click', null, 'sortEdge', t), STEP_TIMEOUT);
        await click('header', 'score');
        const r = await page.evaluate(() => window.__pending);
        const edge = await page.evaluate(() => window.__bench.scoreEdge());
        return { ms: r.ok ? r.ms : null, paint: r.ok ? r.paintMs : null, edge };
      };
      const a = await one();
      await page.waitForTimeout(300);
      const b = await one();
      return { first: a.ms, repeat: b.ms, firstPaint: a.paint, repeatPaint: b.paint, verified: a.edge === 'min' && b.edge === 'max' };
    });

    if (errors.length) rec.pageErrors = errors.slice(0, 3);
  } catch (e) {
    rec.error = String(e.message).slice(0, 300);
  } finally {
    const bytes = { js: 0, css: 0 };
    for (const p of fetched) {
      const f = path.join(dist, p);
      if (existsSync(f)) bytes[p.endsWith('.css') ? 'css' : 'js'] += gz(f);
    }
    rec.fetchedGzip = bytes;
    await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 15_000))]);
  }
  return rec;
}

// ---------- run, interleaved: for each run, each size, each grid ----------
const loadAvg = () => os.loadavg().map((x) => Math.round(x * 100) / 100);
const loadStart = loadAvg();
const sessions = [];
const maxRuns = Math.max(...SIZES.map(RUNS));
const started = Date.now();
for (let run = 1; run <= maxRuns; run++) {
  for (const n of SIZES) {
    if (run > RUNS(n)) continue;
    for (const grid of ['baseline', ...GRIDS]) {
      if (grid === 'mui' && n > 10_000) continue; // one page of 100 rows, not compared at large sizes
      const rec = await session(grid, n);
      rec.run = run;
      sessions.push(rec);
      log(`run ${run} ${String(n).padStart(7)} ${grid.padEnd(8)} first ${rec.firstRenderMs?.toFixed(0) ?? 'fail'} ms${rec.error ? ' ERROR ' + rec.error : ''}`);
    }
  }
}
server.close();

const ver = (p) => JSON.parse(readFileSync(path.join(here, 'node_modules', p, 'package.json'), 'utf8')).version;
const rootVer = (p) => JSON.parse(readFileSync(path.join(here, '../../packages', p, 'package.json'), 'utf8')).version;
let commit = '';
try {
  commit = execSync('git rev-parse --short HEAD', { cwd: here, encoding: 'utf8' }).trim();
} catch {
  /* not a git checkout */
}
const loadEnd = loadAvg();
const loadPeak = Math.max(loadStart[0], loadEnd[0]);
if (loadPeak > MAX_LOAD && !TRIAL) {
  console.error(`The 1 minute load average was ${loadPeak.toFixed(1)} during the run, above ${MAX_LOAD}. Nothing was written. Run again on a quiet machine, or pass --trial.`);
  process.exit(2);
}
const result = {
  meta: {
    trial: TRIAL ? { note: 'Trial. Run with --trial, possibly under load. Not comparable and not for publishing.', maxLoad: MAX_LOAD, loadAtStart: loadStart[0], loadAtEnd: loadEnd[0] } : false,
    date: new Date().toISOString(),
    commit,
    machine: { cpu: os.cpus()[0].model, cores: os.cpus().length, memoryGB: Math.round(os.totalmem() / 2 ** 30), os: `${os.type()} ${os.release()} ${os.arch()}`, node: process.version },
    browser: { name: 'Chromium (Playwright headless shell)', version: chromiumVersion, playwright: ver('playwright') },
    viewport: { width: 1280, height: 800, grid: { width: 1280, height: 720 } },
    loadAverageStart: loadStart,
    loadAverageEnd: loadEnd,
    minutes: Math.round((Date.now() - started) / 600) / 100,
    versions: {
      'Cobalt Grid': rootVer('react'),
      'AG Grid Community': ver('ag-grid-community'),
      'MUI X Data Grid': ver('@mui/x-data-grid'),
      'TanStack Table': ver('@tanstack/react-table'),
      'TanStack Virtual': ver('@tanstack/react-virtual'),
      React: ver('react'),
    },
    settings: { floorMs: median(sessions.map((s) => s.floorMs)), sizes: SIZES, runs: Object.fromEntries(SIZES.map((n) => [n, RUNS(n)])), scrollMs: SCROLL_MS, scrollPxPerFrame: PX_PER_FRAME, columns: 20, rowHeight: 28, headerHeight: 32, columnWidth: 120, seed: 42 },
  },
  bundles,
  sessions,
};
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
log(`wrote ${out}`);
