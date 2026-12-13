// The "wide" scenario of the rendering benchmark, used by `node bench/render-bench.mjs --wide`.
//
// 200 columns of 50 px, 8,000 rows, a 2560 by 1440 screen at zoom 0.5, so about 100 columns by 100 rows (10,000 cells) are on screen.
// It runs the grid, built from source by bench/spike, in four cell variants:
//   plain      no custom renderers
//   custom3    three columns with a trivial renderer
//   trivial    every column has a trivial renderer, `<b>{value}</b>`
//   heavy      every column has a renderer with five elements and two hooks
//
// What it measures, per run, while the driver scrolls once a frame for a few seconds:
//   frame      time between animation frames. Capped by the display at 16.7 ms.
//   busy       main thread time per frame, from a message loop that runs between tasks. Not capped, and it counts the tasks React
//              runs after a frame as well.
// Modes: `v` moves 20 rows a frame. `d` moves 20 rows and about three columns a frame, back and forth, so cells are created too.
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from '@playwright/test';
import { build, preview } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));
const spikeRoot = path.join(here, 'spike');
const PORT = 5298;
const BROWSERS = { chromium, firefox, webkit };
const VARIANTS = ['plain', 'custom3', 'trivial', 'heavy'];

const sorted = (xs) => [...xs].sort((a, b) => a - b);
const quantile = (xs, q) => {
  const s = sorted(xs);
  return s.length ? s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] : NaN;
};
const fixed = (n) => (Number.isFinite(n) ? n.toFixed(n < 10 ? 2 : 1) : 'n/a');

// Runs in the page. Drives the scroll and records frames and busy time.
const DRIVER = async ({ mode, ms, rowPx, maxTop, colPx, maxLeft }) => {
  const vp = document.querySelector('.cg-viewport');
  const afterPaint = () =>
    new Promise((resolve) =>
      requestAnimationFrame(() => {
        const ch = new MessageChannel();
        ch.port1.onmessage = () => resolve();
        ch.port2.postMessage(0);
      })
    );
  vp.scrollTop = 0;
  vp.scrollLeft = 0;
  await afterPaint();
  await new Promise((r) => setTimeout(r, 300));
  await afterPaint();

  // The busy probe: a message loop. A gap between two messages is a task that held the main thread.
  let probeOn = true;
  const gaps = []; // [time, gap] pairs for gaps over 0.4 ms
  let last = performance.now();
  const ping = new MessageChannel();
  ping.port1.onmessage = () => {
    const now = performance.now();
    if (now - last > 0.4) gaps.push(now, now - last);
    last = now;
    if (probeOn) ping.port2.postMessage(0);
  };
  ping.port2.postMessage(0);

  const stamps = [];
  const period = Math.max(2, Math.floor(maxLeft / colPx)); // frames for one sweep across
  await new Promise((resolve) => {
    let i = 0;
    let startTs = 0;
    const tick = (ts) => {
      if (!startTs) startTs = ts;
      stamps.push(performance.now());
      if (ts - startTs >= ms) return resolve();
      i++;
      vp.scrollTop = Math.min(maxTop, i * rowPx);
      if (mode === 'd') {
        const phase = i % (2 * period);
        vp.scrollLeft = (phase < period ? phase : 2 * period - phase) * colPx;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  probeOn = false;
  await new Promise((r) => setTimeout(r, 50));

  const frames = [];
  const busy = [];
  for (let k = 1; k < stamps.length; k++) {
    frames.push(stamps[k] - stamps[k - 1]);
    let b = 0;
    for (let g = 0; g < gaps.length; g += 2) if (gaps[g] > stamps[k - 1] && gaps[g] <= stamps[k]) b += gaps[g + 1];
    busy.push(b);
  }
  const first = Number(document.querySelector('.cg-body .cg-row[data-ri]')?.getAttribute('data-ri'));
  return { frames, busy, firstRow: first, top: vp.scrollTop, left: vp.scrollLeft };
};


async function runOne(browser, base, variant, { mode, quick }) {
  const context = await browser.newContext({ viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`${base}/?variant=${variant}&height=1440`);
  const rowSel = '.cg-viewport .cg-body .cg-row[data-ri]';
  await page.locator(rowSel).first().waitFor({ timeout: 120_000 });
  // Custom content paints a frame after the rows for the React grid, so wait for the last cell to have text
  await page.waitForFunction(() => {
    const cells = document.querySelectorAll('.cg-body .cg-cell');
    return cells.length > 1000 && Array.from(cells).slice(-5).every((c) => (c.textContent ?? '').length > 0);
  }, undefined, { timeout: 120_000 });
  const first = await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => {
          const ch = new MessageChannel();
          ch.port1.onmessage = () => resolve(performance.now());
          ch.port2.postMessage(0);
        })
      )
  );
  const info = await page.evaluate(() => {
    const vp = document.querySelector('.cg-viewport');
    return {
      rows: document.querySelectorAll('.cg-body .cg-row[data-ri]').length,
      cells: document.querySelectorAll('.cg-body .cg-cell').length,
      clientW: vp.clientWidth,
      clientH: vp.clientHeight,
      scrollH: vp.scrollHeight,
      scrollW: vp.scrollWidth,
      rowH: document.querySelector('.cg-body .cg-row[data-ri]').getBoundingClientRect().height,
    };
  });
  const rowPx = 28 * 20 * (info.rowH / 28 === 1 ? 1 : 1);
  const res = await page.evaluate(DRIVER, {
    mode,
    ms: quick ? 2500 : 5000,
    rowPx,
    maxTop: info.scrollH - info.clientH,
    colPx: 150,
    maxLeft: info.scrollW - info.clientW,
  });
  const after = await page.evaluate(() => ({
    rows: document.querySelectorAll('.cg-body .cg-row[data-ri]').length,
    cells: document.querySelectorAll('.cg-body .cg-cell').length,
    firstRow: Number(document.querySelector('.cg-body .cg-row[data-ri]')?.getAttribute('data-ri')),
    empty: Array.from(document.querySelectorAll('.cg-body .cg-cell')).filter((c) => !(c.textContent ?? '').length).length,
  }));
  await context.close();
  return { variant, mode, first, info, after, ...res, errors };
}


function summarise(runs) {
  const frames = runs.flatMap((r) => r.frames);
  const busy = runs.flatMap((r) => r.busy);
  const r0 = runs[0];
  return {
    variant: r0.variant,
    mode: r0.mode,
    runs: runs.length,
    frames: frames.length,
    frameP50: quantile(frames, 0.5),
    frameP95: quantile(frames, 0.95),
    dropped: frames.filter((f) => f > 25).length,
    busyP50: quantile(busy, 0.5),
    busyP95: quantile(busy, 0.95),
    first: sorted(runs.map((r) => r.first))[Math.floor(runs.length / 2)],
    cells: r0.info.cells,
    rows: r0.info.rows,
    movedTo: r0.firstRow,
    empty: Math.max(...runs.map((r) => r.after.empty)),
    errors: [...new Set(runs.flatMap((r) => r.errors))],
  };
}


export async function runWide({ browsers = ['chromium'], quick = false, runs = quick ? 1 : 2, json = false, modes = ['v', 'd'] }) {
  const log = (...a) => (json ? console.error(...a) : console.log(...a));
  const outDir = path.join(os.tmpdir(), 'cobalt-grid-spike-dist');
  log('Building the grid');
  await build({ root: spikeRoot, configFile: path.join(spikeRoot, 'vite.config.ts'), logLevel: 'error', build: { outDir, emptyOutDir: true } });
  const server = await preview({ root: spikeRoot, configFile: path.join(spikeRoot, 'vite.config.ts'), build: { outDir }, preview: { port: PORT, strictPort: true, host: 'localhost' }, logLevel: 'error' });
  const base = `http://localhost:${PORT}`;
  const out = [];
  try {
    for (const name of browsers) {
      const type = BROWSERS[name];
      const browser = await type.launch({ headless: true });
      log(`\n${name} ${browser.version()}`);
      for (const mode of modes) {
        for (const variant of VARIANTS) {
          const samples = [];
          for (let i = 0; i < runs; i++) {
            try {
              samples.push(await runOne(browser, base, variant, { mode, quick }));
            } catch (e) {
              log(`  ${variant} ${mode} failed: ${String(e).split('\n')[0]}`);
            }
          }
          if (!samples.length) continue;
          const s = { browser: name, ...summarise(samples) };
          out.push(s);
          log(`  ${mode} ${variant.padEnd(8)} busy p50 ${fixed(s.busyP50)} p95 ${fixed(s.busyP95)} | frame p50 ${fixed(s.frameP50)} p95 ${fixed(s.frameP95)} dropped ${s.dropped}/${s.frames} | cells ${s.cells} first ${fixed(s.first)} ms`);
        }
      }
      await browser.close();
    }
  } finally {
    await new Promise((r) => server.httpServer.close(r));
  }
  return out;
}

export function reportWide(results, log = console.log) {
  for (const browser of new Set(results.map((r) => r.browser))) {
    log(`\n#### ${browser}\n`);
    log('| Mode | Variant | Frame p50 | Frame p95 | Busy p95 | Dropped | First render | Cells |');
    log('| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const mode of ['v', 'd']) {
      for (const variant of VARIANTS) {
        const r = results.find((x) => x.browser === browser && x.mode === mode && x.variant === variant);
        if (!r) continue;
        log(`| ${mode === 'v' ? 'vertical' : 'diagonal'} | ${variant} | ${fixed(r.frameP50)} ms | ${fixed(r.frameP95)} ms | ${fixed(r.busyP95)} ms | ${r.dropped}/${r.frames} | ${fixed(r.first)} ms | ${r.cells} |`);
      }
    }
    const errs = results.filter((r) => r.browser === browser && r.errors?.length);
    if (errs.length) log(`Page errors: ${[...new Set(errs.flatMap((r) => r.errors))].slice(0, 3).join(' | ')}`);
  }
}
