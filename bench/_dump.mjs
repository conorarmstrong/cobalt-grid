import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { preview } from 'vite';
const here = path.dirname(fileURLToPath(import.meta.url));
const spikeRoot = path.join(here, 'spike');
const outDir = path.join(os.tmpdir(), 'cobalt-grid-spike-dist2');
const server = await preview({ root: spikeRoot, configFile: path.join(spikeRoot, 'vite.config.ts'), build: { outDir }, preview: { port: 5291, strictPort: true, host: 'localhost' }, logLevel: 'error' });
const browser = await chromium.launch({ headless: true });
for (const impl of ['react', 'dom']) {
  const ctx = await browser.newContext({ viewport: { width: 2560, height: 1440 } });
  const page = await ctx.newPage();
  await page.goto(`http://localhost:5291/?impl=${impl}&variant=plain&height=1440`);
  await page.waitForFunction(() => document.querySelectorAll('.cg-body .cg-cell').length > 1000);
  await page.waitForTimeout(500);
  const r = await page.evaluate(() => {
    const vp = document.querySelector('.cg-viewport');
    const row = document.querySelector('.cg-body .cg-row');
    return { all: document.querySelectorAll('*').length, rowHtml: row.outerHTML.slice(0, 700), vp: vp.outerHTML.slice(0, 250), body: document.querySelector('.cg-body').outerHTML.slice(0, 200), rowStyle: getComputedStyle(row).cssText?.length };
  });
  console.log(impl, r.all, '\n', r.vp, '\n', r.body, '\n', r.rowHtml, '\n');
  await ctx.close();
}
await browser.close();
await new Promise((r) => server.httpServer.close(r));
