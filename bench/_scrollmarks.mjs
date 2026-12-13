import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { build, preview } from 'vite';
const here = path.dirname(fileURLToPath(import.meta.url));
const spikeRoot = path.join(here, 'spike');
const outDir = path.join(os.tmpdir(), 'cobalt-grid-spike-dist3');
await build({ root: spikeRoot, configFile: path.join(spikeRoot, 'vite.config.ts'), logLevel: 'error', build: { outDir, emptyOutDir: true } });
const server = await preview({ root: spikeRoot, configFile: path.join(spikeRoot, 'vite.config.ts'), build: { outDir }, preview: { port: 5290, strictPort: true, host: 'localhost' }, logLevel: 'error' });
const browser = await chromium.launch({ headless: true });
for (const impl of ['react', 'dom']) {
  const ctx = await browser.newContext({ viewport: { width: 2560, height: 1440 } });
  const page = await ctx.newPage();
  await page.goto(`http://localhost:5290/?impl=${impl}&variant=plain&height=1440`);
  await page.waitForFunction(() => document.querySelectorAll('.cg-body .cg-cell').length > 1000);
  await page.waitForTimeout(800);
  const n = await page.evaluate(async () => {
    const before = performance.getEntriesByName('cg-render').length;
    const vp = document.querySelector('.cg-viewport');
    for (let i = 1; i <= 40; i++) { vp.scrollTop = i * 28 * 20; await new Promise((r) => requestAnimationFrame(r)); }
    return performance.getEntriesByName('cg-render').length - before;
  });
  console.log(impl, 'CobaltGrid renders during 40 scroll frames:', n);
  await ctx.close();
}
await browser.close();
await new Promise((r) => server.httpServer.close(r));
