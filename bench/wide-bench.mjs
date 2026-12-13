// The "wide" scenario of the rendering benchmark, used by `node bench/render-bench.mjs --wide`.
//
// 200 columns of 50 px, 8,000 rows, a 2560 by 1440 screen at zoom 0.5, so about 100 columns by 100 rows (10,000 cells) are on screen.
// It runs today's React grid (`impl=react`) against the renderer spike (`impl=proto`, bench/spike) in four cell variants:
//   plain      no custom renderers
//   custom3    three columns with a trivial renderer
//   trivial    every column has a trivial renderer, `<b>{value}</b>`
//   heavy      every column has a renderer with five elements and two hooks
//
// What it measures, per run, while the driver scrolls once a frame for a few seconds:
//   frame      time between animation frames. Capped by the display at 16.7 ms.
//   busy       main thread time per frame, from a message loop that runs between tasks. Not capped, and it counts the tasks React
//              runs after a frame as well. This is the number the gate uses.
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
// `proto-row` is the spike with the row bridge, `proto-cell` the spike with the bridge as the design wrote it (one portal target per cell)
// `dom` is the real grid drawn by the shared body (step 4). `--impls=react,dom` runs only that comparison.
let IMPLS = ['react', 'proto-row', 'proto-cell'];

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

async function runOne(browserType, browser, base, impl, variant, { mode, quick, probe }) {
  const context = await browser.newContext({ viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const [kind, bridge] = impl.split('-');
  await page.goto(`${base}/?impl=${kind}&bridge=${bridge ?? 'row'}&variant=${variant}&height=1440${probe ? '&probe=1' : ''}`);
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
  let probeResult = null;
  if (probe) probeResult = await page.evaluate(() => window.__probe ?? null);
  const after = await page.evaluate(() => ({
    rows: document.querySelectorAll('.cg-body .cg-row[data-ri]').length,
    cells: document.querySelectorAll('.cg-body .cg-cell').length,
    firstRow: Number(document.querySelector('.cg-body .cg-row[data-ri]')?.getAttribute('data-ri')),
    empty: Array.from(document.querySelectorAll('.cg-body .cg-cell')).filter((c) => !(c.textContent ?? '').length).length,
  }));
  await context.close();
  return { impl, variant, mode, first, info, after, ...res, probe: probeResult, errors };
}


/**
 * Counts the `addEventListener` calls the page makes while it mounts and while it scrolls sideways. React adds its event
 * listeners to every portal target, so this is what a portal per cell costs. A separate run, since the wrapper slows the call.
 */
async function listenerCounts(browser, base, impl) {
  const context = await browser.newContext({ viewport: { width: 2560, height: 1440 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.__listeners = 0;
    const add = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (...a) {
      window.__listeners++;
      return add.apply(this, a);
    };
  });
  const [kind, bridge] = impl.split('-');
  await page.goto(`${base}/?impl=${kind}&bridge=${bridge ?? 'row'}&variant=trivial&height=1440`);
  await page.locator('.cg-viewport .cg-body .cg-row[data-ri]').first().waitFor({ timeout: 120_000 });
  await page.waitForTimeout(1500);
  const mount = await page.evaluate(() => window.__listeners);
  const sideways = await page.evaluate(async () => {
    const vp = document.querySelector('.cg-viewport');
    const before = window.__listeners;
    for (let i = 1; i <= 20; i++) {
      vp.scrollLeft = i * 150;
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 40)));
    }
    return window.__listeners - before;
  });
  await context.close();
  return { mount, sideways };
}

/** The prototype inside React.StrictMode: effects run twice, so the view is created, destroyed and created again. */
async function strictSmoke(browser, base) {
  const context = await browser.newContext({ viewport: { width: 2560, height: 1440 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}/?impl=proto&bridge=row&variant=trivial&height=1440&strict=1`);
  await page.locator('.cg-viewport .cg-body .cg-row[data-ri]').first().waitFor({ timeout: 120_000 });
  await page.waitForTimeout(800);
  const r = await page.evaluate(() => ({
    rows: document.querySelectorAll('.cg-body .cg-row[data-ri]').length,
    cells: document.querySelectorAll('.cg-body .cg-cell').length,
    bold: document.querySelectorAll('.cg-body .cg-cell > b').length,
    viewports: document.querySelectorAll('.cg-viewport').length,
  }));
  await context.close();
  return { ...r, errors };
}

function summarise(runs) {
  const frames = runs.flatMap((r) => r.frames);
  const busy = runs.flatMap((r) => r.busy);
  const r0 = runs[0];
  return {
    impl: r0.impl,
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

export async function runWide({ browsers = ['chromium'], quick = false, runs = quick ? 1 : 2, json = false, modes = ['v', 'd'], impls = null }) {
  if (impls) IMPLS = impls;
  const log = (...a) => (json ? console.error(...a) : console.log(...a));
  const outDir = path.join(os.tmpdir(), 'cobalt-grid-spike-dist');
  log('Building the spike');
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
          const byImpl = {};
          // The two grids alternate, so drift in the machine's load hits both
          for (let i = 0; i < runs; i++) {
            for (const impl of IMPLS) {
              // The bridge does not exist when no cell is custom
              if (variant === 'plain' && impl === 'proto-cell') continue;
              try {
                (byImpl[impl] ??= []).push(await runOne(type, browser, base, impl, variant, { mode, quick, probe: false }));
              } catch (e) {
                log(`  ${impl} ${variant} ${mode} failed: ${String(e).split('\n')[0]}`);
              }
            }
          }
          for (const impl of IMPLS) {
            if (!byImpl[impl]) continue;
            const s = { browser: name, ...summarise(byImpl[impl]) };
            out.push(s);
            log(`  ${mode} ${variant.padEnd(8)} ${impl.padEnd(5)} busy p50 ${fixed(s.busyP50)} p95 ${fixed(s.busyP95)} | frame p50 ${fixed(s.frameP50)} p95 ${fixed(s.frameP95)} dropped ${s.dropped}/${s.frames} | cells ${s.cells} first ${fixed(s.first)} ms`);
          }
        }
      }
      // Commit timing: does a portal commit before the browser paints? Only the prototype has a store to check.
      for (const [impl, variant] of [['proto-row', 'trivial'], ['proto-row', 'heavy'], ['proto-cell', 'trivial']]) {
        try {
          const r = await runOne(type, browser, base, impl, variant, { mode: 'd', quick: true, probe: true });
          out.push({ browser: name, probe: true, impl, variant, ...r.probe, errors: r.errors });
          log(`  commit probe ${impl} ${variant}: ${JSON.stringify(r.probe)}`);
        } catch (e) {
          log(`  commit probe ${impl} ${variant} failed: ${String(e).split('\n')[0]}`);
        }
      }
      for (const impl of ['react', 'proto-row', 'proto-cell']) {
        try {
          const c = await listenerCounts(browser, base, impl);
          out.push({ browser: name, listeners: true, impl, ...c });
          log(`  addEventListener calls, ${impl}: ${c.mount} at mount, ${c.sideways} over 20 sideways steps`);
        } catch (e) {
          log(`  listener count ${impl} failed: ${String(e).split('\n')[0]}`);
        }
      }
      try {
        const st = await strictSmoke(browser, base);
        out.push({ browser: name, strict: true, ...st });
        log(`  StrictMode smoke: ${JSON.stringify(st)}`);
      } catch (e) {
        log(`  StrictMode smoke failed: ${String(e).split('\n')[0]}`);
      }
      await browser.close();
    }
  } finally {
    await new Promise((r) => server.httpServer.close(r));
  }
  return out;
}

export function gate(results) {
  const rows = [];
  const by = (b, m, v, i) => results.find((r) => r.browser === b && r.mode === m && r.variant === v && r.impl === i);
  for (const b of new Set(results.map((r) => r.browser))) {
    for (const m of new Set(results.filter((r) => r.mode).map((r) => r.mode))) {
      for (const v of VARIANTS) {
        const o = by(b, m, v, 'react');
        const n = by(b, m, v, 'proto-row');
        if (!o || !n) continue;
        rows.push({ browser: b, mode: m, variant: v, oldP95: o.busyP95, newP95: n.busyP95, ratioP95: n.busyP95 / o.busyP95, oldP50: o.busyP50, newP50: n.busyP50, ratioP50: n.busyP50 / o.busyP50 });
      }
    }
  }
  return rows;
}

const pct = (n, o) => `${n <= o ? '-' : '+'}${Math.abs((n / o - 1) * 100).toFixed(0)}%`;

/** The gate (design step 0b): all-custom p95 within 10 percent of today, plain at least 20 percent better. Steady scroll, `v`. */
export function evaluateGate(results) {
  const out = [];
  for (const browser of new Set(results.map((r) => r.browser))) {
    const find = (mode, variant, impl) => results.find((r) => r.browser === browser && r.mode === mode && r.variant === variant && r.impl === impl);
    for (const bridge of ['proto-row', 'proto-cell']) {
      const checks = [];
      const plainOld = find('v', 'plain', 'react');
      const plainNew = find('v', 'plain', 'proto-row');
      if (plainOld && plainNew) checks.push({ name: 'plain p95 at least 20% lower', ratio: plainNew.frameP95 / plainOld.frameP95, pass: plainNew.frameP95 <= 0.8 * plainOld.frameP95 });
      for (const variant of ['trivial', 'heavy']) {
        const o = find('v', variant, 'react');
        const n = find('v', variant, bridge);
        if (o && n) checks.push({ name: `${variant} p95 within 10%`, ratio: n.frameP95 / o.frameP95, pass: n.frameP95 <= 1.1 * o.frameP95 });
        if (o && n) checks.push({ name: `${variant} first render within 10%`, ratio: n.first / o.first, pass: n.first <= 1.1 * o.first });
      }
      out.push({ browser, bridge, checks, pass: checks.length > 0 && checks.every((c) => c.pass) });
    }
  }
  return out;
}

export function reportWide(results, log = console.log) {
  for (const browser of new Set(results.map((r) => r.browser))) {
    log(`\n#### ${browser}\n`);
    log('| Mode | Variant | Grid | Frame p50 | Frame p95 | Busy p95 | p95 vs today | Dropped | First render | Cells |');
    log('| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const mode of ['v', 'd']) {
      for (const variant of VARIANTS) {
        const o = results.find((r) => r.browser === browser && r.mode === mode && r.variant === variant && r.impl === 'react');
        for (const impl of IMPLS) {
          const r = results.find((x) => x.browser === browser && x.mode === mode && x.variant === variant && x.impl === impl);
          if (!r) continue;
          const vs = impl === 'react' || !o ? '' : pct(r.frameP95, o.frameP95);
          log(`| ${mode === 'v' ? 'vertical' : 'diagonal'} | ${variant} | ${impl} | ${fixed(r.frameP50)} ms | ${fixed(r.frameP95)} ms | ${fixed(r.busyP95)} ms | ${vs} | ${r.dropped}/${r.frames} | ${fixed(r.first)} ms | ${r.cells} |`);
        }
      }
    }
    const probes = results.filter((r) => r.browser === browser && r.probe);
    for (const p of probes) log(`\nCommit probe, ${p.impl} ${p.variant}: ${p.checkedSlots} slots bound in scroll frames, ${p.staleAtMicrotask} not yet rendered at the microtask after the frame, ${p.staleAfterPaint} not yet rendered after paint.`);
    for (const l of results.filter((r) => r.browser === browser && r.listeners)) log(`addEventListener calls, ${l.impl}: ${l.mount} at mount, ${l.sideways} over 20 sideways steps.`);
    const st = results.find((r) => r.browser === browser && r.strict);
    if (st) log(`StrictMode smoke: ${st.rows} rows, ${st.cells} cells, ${st.bold} custom cells, ${st.viewports} viewport, ${st.errors.length} errors.`);
    const errs = results.filter((r) => r.browser === browser && r.errors?.length);
    if (errs.length) log(`Page errors: ${[...new Set(errs.flatMap((r) => r.errors))].slice(0, 3).join(' | ')}`);
  }
  log('\n#### Gate (steady vertical scroll, frame p95 and first render, against today)\n');
  for (const g of evaluateGate(results)) {
    log(`${g.browser}, ${g.bridge}: ${g.pass ? 'PASS' : 'FAIL'}`);
    for (const c of g.checks) log(`  ${c.pass ? 'ok  ' : 'FAIL'} ${c.name}: ${c.ratio.toFixed(2)}x`);
  }
}

/**
 * The gate of renderer step 4: the real grid drawn by the shared body (`dom`) against the React body (`react`), frame p95 while scrolling and
 * the time to the first render. Plain rows and every cell custom must not be slower. Run with `--impls=react,dom`.
 */
export function reportBody(results, log = console.log) {
  for (const browser of new Set(results.map((r) => r.browser))) {
    log(`\n#### ${browser}: the shared body against the React body\n`);
    log('| Mode | Variant | Frame p95 react | Frame p95 dom | Ratio | Busy p95 react | Busy p95 dom | First render react | First render dom | Ratio | Gate |');
    log('| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |');
    for (const mode of ['v', 'd']) {
      for (const variant of VARIANTS) {
        const o = results.find((r) => r.browser === browser && r.mode === mode && r.variant === variant && r.impl === 'react');
        const n = results.find((r) => r.browser === browser && r.mode === mode && r.variant === variant && r.impl === 'dom');
        if (!o || !n) continue;
        const rp = n.frameP95 / o.frameP95;
        const rf = n.first / o.first;
        const pass = rp <= 1 && rf <= 1;
        log(`| ${mode === 'v' ? 'vertical' : 'diagonal'} | ${variant} | ${fixed(o.frameP95)} | ${fixed(n.frameP95)} | ${rp.toFixed(2)}x | ${fixed(o.busyP95)} | ${fixed(n.busyP95)} | ${fixed(o.first)} | ${fixed(n.first)} | ${rf.toFixed(2)}x | ${pass ? 'pass' : 'FAIL'} |`);
      }
    }
    const errs = results.filter((r) => r.browser === browser && r.errors?.length);
    if (errs.length) log(`Page errors: ${[...new Set(errs.flatMap((r) => r.errors))].slice(0, 3).join(' | ')}`);
  }
}
