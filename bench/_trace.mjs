import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { preview } from 'vite';
const here = path.dirname(fileURLToPath(import.meta.url));
const spikeRoot = path.join(here, 'spike');
const outDir = path.join(os.tmpdir(), 'cobalt-grid-spike-dist3');
const impl = process.argv[2] ?? 'dom';
const variant = process.argv[3] ?? 'plain';
const extra = process.argv[4] ?? '';
const server = await preview({ root: spikeRoot, configFile: path.join(spikeRoot, 'vite.config.ts'), build: { outDir }, preview: { port: 5296, strictPort: true, host: 'localhost' }, logLevel: 'error' });
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 2560, height: 1440 } });
const page = await ctx.newPage();
await page.goto(`http://localhost:5296/?impl=${impl}&variant=${variant}&height=1440${extra}`);
await page.locator('.cg-viewport .cg-body .cg-row[data-ri]').first().waitFor({ timeout: 60000 });
await page.waitForTimeout(800);
await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline'] });
await page.evaluate(async (ROWS) => {
  const vp = document.querySelector('.cg-viewport');
  for (let i = 1; i <= 60; i++) {
    vp.scrollTop = i * 28 * ROWS;
    await new Promise((r) => requestAnimationFrame(r));
  }
}, Number(process.env.ROWS ?? 20));
const buf = await browser.stopTracing();
const events = JSON.parse(buf.toString()).traceEvents ?? JSON.parse(buf.toString());
const sum = new Map();
for (const e of events) if (e.ph === 'X' && e.dur) sum.set(e.name, (sum.get(e.name) ?? 0) + e.dur);
const rows = [...sum.entries()].filter(([n]) => !['RunTask', 'ThreadControllerImpl::RunTask', 'ProxyMain::BeginMainFrame'].includes(n)).sort((a, b) => b[1] - a[1]).slice(0, 18);
for (const [n, d] of rows) console.log((d / 1000).toFixed(0).padStart(7), n);
await browser.close();
await new Promise((r) => server.httpServer.close(r));
