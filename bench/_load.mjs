import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { preview } from 'vite';
const here = path.dirname(fileURLToPath(import.meta.url));
const spikeRoot = path.join(here, 'spike');
const outDir = path.join(os.tmpdir(), 'cobalt-grid-spike-dist');
const server = await preview({ root: spikeRoot, configFile: path.join(spikeRoot, 'vite.config.ts'), build: { outDir }, preview: { port: 5295, strictPort: true, host: 'localhost' }, logLevel: 'error' });
const browser = await chromium.launch({ headless: true });
for (const impl of ['react', 'dom', 'react', 'dom', 'react', 'dom']) {
  const ctx = await browser.newContext({ viewport: { width: 2560, height: 1440 } });
  const page = await ctx.newPage();
  const t0 = Date.now();
  await page.goto(`http://localhost:5295/?impl=${impl}&variant=plain&height=1440`);
  await page.addInitScript(() => {});
  const r = await page.evaluate(() => new Promise((resolve) => {
    const check = () => { if (document.querySelectorAll('.cg-body .cg-cell').length > 1000) requestAnimationFrame(() => { const ch = new MessageChannel(); ch.port1.onmessage = () => resolve({ first: performance.now(), ready: window.__ready, scripts: performance.getEntriesByType('resource').filter((e) => e.name.endsWith('.js')).map((e) => [e.name.split('/').pop(), Math.round(e.responseEnd)]) }); ch.port2.postMessage(0); }); else setTimeout(check, 2); };
    check();
  }));
  console.log(impl, 'first', Math.round(r.first), 'ready', Math.round(r.ready), JSON.stringify(r.scripts));
  await ctx.close();
}
await browser.close();
await new Promise((r) => server.httpServer.close(r));
