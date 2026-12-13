// Rendering benchmark. Drives the built demo site in Chromium and reports what a user would feel.
//   npm run bench:render                 builds the demo site, then runs every scenario
//   node bench/render-bench.mjs --quick  fewer samples and shorter runs, for a smoke test
//   node bench/render-bench.mjs --json   JSON on stdout instead of a Markdown table
//   node bench/render-bench.mjs --headed run with a visible window
//   node bench/render-bench.mjs --wide   the renderer spike gate instead of the scenarios below: bench/wide-bench.mjs.
//                                        Add --browsers=chromium,firefox,webkit and --runs=N.
// Not part of the normal e2e run. See bench/README.md for what each number means and its limits.
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { preview } from 'vite';

const args = process.argv.slice(2);
const QUICK = args.includes('--quick');
const JSON_OUT = args.includes('--json');
const PORT = 5299;
const SCROLL_SECONDS = QUICK ? 2 : 5;
const SAMPLES = QUICK ? 3 : 10;
const STREAM_SECONDS = QUICK ? 3 : 6;
const FIRST_RENDER_RUNS = QUICK ? 2 : 5;
const demoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../apps/demos');

const log = (...a) => (JSON_OUT ? console.error(...a) : console.log(...a));
const results = []; // { group, name, ... }

// ---------- statistics ----------
const sorted = (xs) => [...xs].sort((a, b) => a - b);
const quantile = (xs, q) => {
  const s = sorted(xs);
  return s.length ? s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] : NaN;
};
const median = (xs) => quantile(xs, 0.5);
const fixed = (n) => (Number.isFinite(n) ? n.toFixed(n < 10 ? 2 : 1) : 'n/a');

// ---------- code that runs inside the page ----------
// Records requestAnimationFrame timestamps while a driver moves the grid, then summarises the gaps between
// frames. A frame is dropped when the gap is over 1.5 refresh intervals (25 ms at 60 Hz).
const PAGE_HELPERS = () => {
  const w = window;
  w.__bench = {
    /** Run `drive(frameIndex, elapsedMs)` once per frame for `ms`, recording frame gaps and long tasks. */
    async recordFrames(drive, ms) {
      const longTasks = [];
      let po;
      try {
        po = new PerformanceObserver((list) => list.getEntries().forEach((e) => longTasks.push(e.duration)));
        po.observe({ type: 'longtask', buffered: false });
      } catch (_e) {
        po = undefined;
      }
      const stamps = [];
      await new Promise((resolve) => {
        const start = performance.now();
        const tick = (t) => {
          stamps.push(t);
          const elapsed = t - start;
          if (drive) drive(stamps.length - 1, elapsed);
          if (elapsed < ms) requestAnimationFrame(tick);
          else resolve();
        };
        requestAnimationFrame(tick);
      });
      po?.disconnect();
      const gaps = [];
      for (let i = 1; i < stamps.length; i++) gaps.push(stamps[i] - stamps[i - 1]);
      return { gaps, longTasks };
    },
    /** Resolves after the next paint: a rAF callback runs before paint, a message task queued from it runs after. */
    afterPaint() {
      return new Promise((resolve) => {
        requestAnimationFrame(() => {
          const ch = new MessageChannel();
          ch.port1.onmessage = () => resolve(performance.now());
          ch.port2.postMessage(0);
        });
      });
    },
  };
};

// ---------- helpers on the Playwright side ----------
const VIEWPORT = '.cg-viewport';
const ROW = '.cg-viewport .cg-body .cg-row[data-ri]';

async function open(browser, id) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  const page = await context.newPage();
  await page.addInitScript(PAGE_HELPERS);
  await page.goto(`http://localhost:${PORT}/#/${id}`);
  await page.locator(ROW).first().waitFor({ timeout: 180_000 });
  await page.evaluate(PAGE_HELPERS);
  return { page, close: () => context.close() };
}

function frameRow(group, name, gaps, longTasks, extra = {}) {
  const dropped = gaps.filter((g) => g > 25).length;
  const r = {
    group,
    name,
    frames: gaps.length + 1,
    medianMs: median(gaps),
    p95Ms: quantile(gaps, 0.95),
    worstMs: Math.max(...gaps),
    dropped,
    droppedPct: (dropped / Math.max(1, gaps.length)) * 100,
    longTasks: longTasks.length,
    ...extra,
  };
  results.push(r);
  log(`  ${name}: median ${fixed(r.medianMs)} ms, p95 ${fixed(r.p95Ms)} ms, dropped ${dropped}/${gaps.length}`);
}

function latencyRow(group, name, samples) {
  const r = { group, name, samples: samples.length, medianMs: median(samples), p95Ms: quantile(samples, 0.95), worstMs: Math.max(...samples) };
  results.push(r);
  log(`  ${name}: median ${fixed(r.medianMs)} ms, p95 ${fixed(r.p95Ms)} ms over ${samples.length} samples`);
}

/**
 * Time from an input event to the paint after the DOM reaches the expected state.
 * `act` performs the real input through Playwright. `ready` runs in the page and returns true once the
 * result is visible. The start is the event's own timeStamp, taken when the browser received the input.
 */
async function inputToPaint(page, eventType, act, ready, readyArg) {
  await page.evaluate((type) => {
    window.__benchStart = undefined;
    document.addEventListener(type, (e) => (window.__benchStart ??= e.timeStamp), { capture: true, once: true });
  }, eventType);
  await act();
  return page.evaluate(
    ({ readySrc, arg }) =>
      new Promise((resolve, reject) => {
        const check = new Function('arg', `return (${readySrc})(arg)`);
        const deadline = performance.now() + 20_000;
        const poll = () => {
          if (check(arg)) {
            window.__bench.afterPaint().then((t) => resolve(t - window.__benchStart));
          } else if (performance.now() > deadline) reject(new Error('timed out waiting for the result'));
          else setTimeout(poll, 0);
        };
        poll();
      }),
    { readySrc: ready.toString(), arg: readyArg }
  );
}

// ---------- scenarios ----------
async function firstRender(browser) {
  log('Time to first render');
  for (const [id, name] of [
    ['', 'Overview demo (small data set)'],
    ['million', '1,000,000 row demo (includes generating the rows)'],
  ]) {
    const times = [];
    for (let i = 0; i < FIRST_RENDER_RUNS; i++) {
      const context = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
      const page = await context.newPage();
      await page.goto(`http://localhost:${PORT}/#/${id}`);
      await page.locator(ROW).first().waitFor({ timeout: 180_000 });
      // The first data row is in the DOM. Wait one more paint, then read the time since navigation start.
      const t = await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => {
              const ch = new MessageChannel();
              ch.port1.onmessage = () => {
                resolve(performance.now());
              };
              ch.port2.postMessage(0);
            })
          )
      );
      times.push(t);
      await context.close();
    }
    latencyRow('Time to first render', `${name}, first data row painted`, times);
  }
}

async function scrolling(browser) {
  log('Scrolling 1,000,000 rows');
  const { page, close } = await open(browser, 'million');
  const info = await page.evaluate(() => {
    const vp = document.querySelector('.cg-viewport');
    const row = document.querySelector('.cg-viewport .cg-body .cg-row[data-ri]');
    return { rowH: row.getBoundingClientRect().height, max: vp.scrollHeight - vp.clientHeight, rows: Number(vp.getAttribute('aria-rowcount')) };
  });
  const ROWS_PER_FRAME = 20; // about 1,200 rows a second at 60 Hz
  const steady = await page.evaluate(
    async ({ ms, step, max }) => {
      const vp = document.querySelector('.cg-viewport');
      vp.scrollTop = 0;
      await window.__bench.afterPaint();
      return window.__bench.recordFrames((i) => (vp.scrollTop = Math.min(max, i * step)), ms);
    },
    { ms: SCROLL_SECONDS * 1000, step: info.rowH * ROWS_PER_FRAME, max: info.max }
  );
  const moved = await page.evaluate(() => Number(document.querySelector('.cg-viewport .cg-body .cg-row[data-ri]')?.getAttribute('data-ri')));
  if (!(moved > 100)) throw new Error(`the steady scroll did not move the grid (first rendered row ${moved})`);
  frameRow('Scrolling', `Steady scroll, ${ROWS_PER_FRAME} rows per frame (${info.rows - 1} row grid)`, steady.gaps, steady.longTasks);

  // A fling starts fast and decays by 4 percent a frame, so it covers about 125,000 rows in under three seconds.
  const FLING_ROWS = 5000;
  const fling = await page.evaluate(
    async ({ rowH, max, startRows }) => {
      const vp = document.querySelector('.cg-viewport');
      vp.scrollTop = 0;
      await window.__bench.afterPaint();
      let v = rowH * startRows;
      let pos = 0;
      return window.__bench.recordFrames(() => {
        pos = Math.min(max, pos + v);
        v *= 0.96;
        vp.scrollTop = pos;
      }, 3000);
    },
    { rowH: info.rowH, max: info.max, startRows: FLING_ROWS }
  );
  frameRow('Scrolling', `Fling, from ${FLING_ROWS} rows per frame decaying 4% a frame`, fling.gaps, fling.longTasks);
  await close();
}

async function editing(browser) {
  log('Cell edit');
  // The one million row demo has no editable columns, so edits are timed on the overview demo.
  const { page, close } = await open(browser, '');
  const COMPANY = '[data-ci="0"]';
  const edit = [];
  for (let i = 0; i < SAMPLES; i++) {
    const ri = 3 + i;
    await page.locator(`${ROW}[data-ri="${ri}"] ${COMPANY}`).first().click();
    const text = `Bench ${i}`;
    await page.keyboard.type(text);
    edit.push(
      await inputToPaint(
        page,
        'keydown',
        () => page.keyboard.press('Enter'),
        ({ ri: r, text: t }) => document.querySelector(`.cg-viewport .cg-body .cg-row[data-ri="${r}"] [data-ci="0"]`)?.textContent?.trim() === t,
        { ri, text }
      )
    );
    await page.waitForTimeout(80);
  }
  latencyRow('Interaction latency', 'Edit one cell on the overview demo (Enter to paint)', edit);
  await close();
}

async function interactions(browser) {
  log('Sort and filter on 1,000,000 rows');
  const { page, close } = await open(browser, 'million');
  const wait = (ms) => page.waitForTimeout(ms);

  // Sort: click a header. The grid is back to unsorted between samples.
  const header = page.locator('.cg-header-cell[data-col-key="customer"]').first();
  const firstId = () => page.locator(`${ROW}[data-ri="0"] [data-ci="0"]`).first().textContent();
  const sort = [];
  for (let i = 0; i < SAMPLES; i++) {
    const before = (await firstId()).trim();
    sort.push(
      await inputToPaint(
        page,
        'click',
        () => header.click(),
        (b) => document.querySelector('.cg-viewport .cg-body .cg-row[data-ri="0"] [data-ci="0"]')?.textContent?.trim() !== b,
        before
      )
    );
    await wait(150);
    // Cycle ascending, descending, none, so the next sample starts unsorted again.
    for (let k = 0; k < 2; k++) {
      await header.click();
      await wait(400);
    }
  }
  latencyRow('Interaction latency', 'Sort 1,000,000 rows by text, clicking a header (click to paint)', sort);

  // Filter: type into the floating filter. This includes any debounce the grid applies, as the user sees it.
  const filterInput = page.getByLabel(/^Filter Country$/).first();
  const filter = [];
  for (let i = 0; i < SAMPLES; i++) {
    const total = Number(await page.locator(VIEWPORT).first().getAttribute('aria-rowcount'));
    filter.push(
      await inputToPaint(
        page,
        'input',
        () => filterInput.fill('Ger'),
        (t) => Number(document.querySelector('.cg-viewport').getAttribute('aria-rowcount')) < t,
        total
      )
    );
    await wait(150);
    await filterInput.fill('');
    await wait(600);
  }
  latencyRow('Interaction latency', 'Filter 1,000,000 rows by typing in the Country filter (input to paint)', filter);
  await close();
}

async function streaming(browser) {
  log('Streaming updates on the trading demo');
  for (const rate of [100, 1000, 5000]) {
    const { page, close } = await open(browser, 'trading');
    await page.getByRole('button', { name: `${rate.toLocaleString('en-US')}/s`, exact: true }).click();
    await page.getByRole('button', { name: 'Stream prices' }).click();
    await page.waitForTimeout(1500); // let the stream settle
    const res = await page.evaluate((ms) => window.__bench.recordFrames(null, ms), STREAM_SECONDS * 1000);
    const pill = await page.locator('.pill', { hasText: 'updates/s achieved' }).first().textContent();
    const achieved = Number((pill ?? '').replace(/[^0-9]/g, ''));
    frameRow('Streaming', `${rate.toLocaleString('en-US')} updates a second, idle viewport`, res.gaps, res.longTasks, { achievedPerSecond: achieved });
    await close();
  }
}

// ---------- report ----------
function report(env) {
  if (JSON_OUT) {
    console.log(JSON.stringify({ env, results }, null, 2));
    return;
  }
  console.log('\n### Rendering benchmark\n');
  const frames = results.filter((r) => r.frames);
  console.log('| Scenario | Frames | Median frame | p95 frame | Worst frame | Dropped frames | Long tasks |');
  console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const r of frames) {
    const extra = r.achievedPerSecond ? ` (${r.achievedPerSecond.toLocaleString('en-US')} achieved)` : '';
    console.log(
      `| ${r.name}${extra} | ${r.frames} | ${fixed(r.medianMs)} ms | ${fixed(r.p95Ms)} ms | ${fixed(r.worstMs)} ms | ${r.dropped} (${r.droppedPct.toFixed(1)}%) | ${r.longTasks} |`
    );
  }
  console.log('\n| Measure | Samples | Median | p95 | Worst |');
  console.log('| --- | ---: | ---: | ---: | ---: |');
  for (const r of results.filter((x) => x.samples)) {
    console.log(`| ${r.name} | ${r.samples} | ${fixed(r.medianMs)} ms | ${fixed(r.p95Ms)} ms | ${fixed(r.worstMs)} ms |`);
  }
  console.log(`\n${env.cpu}, ${env.memoryGb} GB, ${env.platform}. ${env.browser}, Node ${env.node}.`);
  console.log(`Load average at the start: ${env.loadAverage.map((n) => n.toFixed(2)).join(', ')}.`);
  console.log('A dropped frame is a gap of more than 25 ms between animation frames (60 Hz display assumed).');
}

if (args.includes('--wide')) {
  const { runWide, reportWide, reportBody } = await import('./wide-bench.mjs');
  const browsersArg = args.find((a) => a.startsWith('--browsers='));
  const runsArg = args.find((a) => a.startsWith('--runs='));
  const implsArg = args.find((a) => a.startsWith('--impls='));
  const results = await runWide({
    ...(implsArg ? { impls: implsArg.slice('--impls='.length).split(',') } : {}),
    browsers: browsersArg ? browsersArg.slice('--browsers='.length).split(',') : ['chromium'],
    quick: QUICK,
    ...(runsArg ? { runs: Number(runsArg.slice('--runs='.length)) } : {}),
    json: JSON_OUT,
  });
  if (JSON_OUT) console.log(JSON.stringify({ env: { cpu: os.cpus()[0].model, platform: `${os.platform()} ${os.arch()}`, node: process.version }, results }, null, 2));
  else if (implsArg) reportBody(results);
  else reportWide(results);
  process.exit(0);
}

const server = await preview({ root: demoRoot, preview: { port: PORT, strictPort: true, host: 'localhost' }, logLevel: 'error' });
const browser = await chromium.launch({ headless: !args.includes('--headed') });
try {
  const env = {
    cpu: os.cpus()[0].model,
    memoryGb: Math.round(os.totalmem() / 1024 ** 3),
    platform: `${os.platform()} ${os.arch()}`,
    node: process.version,
    browser: `Chromium ${browser.version()}`,
    loadAverage: os.loadavg(),
    quick: QUICK,
  };
  await firstRender(browser);
  await scrolling(browser);
  await editing(browser);
  await interactions(browser);
  await streaming(browser);
  report(env);
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
