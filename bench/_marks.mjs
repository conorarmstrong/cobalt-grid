import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { build, preview } from 'vite';
const here = path.dirname(fileURLToPath(import.meta.url));
const spikeRoot = path.join(here, 'spike');
const outDir = path.join(os.tmpdir(), 'cobalt-grid-spike-dist2');
await build({ root: spikeRoot, configFile: path.join(spikeRoot, 'vite.config.ts'), logLevel: 'error', build: { outDir, emptyOutDir: true } });
const server = await preview({ root: spikeRoot, configFile: path.join(spikeRoot, 'vite.config.ts'), build: { outDir }, preview: { port: 5293, strictPort: true, host: 'localhost' }, logLevel: 'error' });
const browser = await chromium.launch({ headless: true });
for (let i = 0; i < 3; i++) {
  const ctx = await browser.newContext({ viewport: { width: 2560, height: 1440 } });
  const page = await ctx.newPage();
  await page.goto(`http://localhost:5293/?impl=${process.argv[2] ?? 'dom'}&variant=plain&height=1440`);
  await page.waitForFunction(() => document.querySelectorAll('.cg-body .cg-cell').length > 1000);
  await page.waitForTimeout(500);
  console.log(JSON.stringify(await page.evaluate(() => ({ chg: window.__chg, ready: Math.round(window.__ready), marks: performance.getEntriesByType('mark').map((m) => [m.name, Math.round(m.startTime)]), chg: window.__chg }))));
  await ctx.close();
}
await browser.close();
await new Promise((r) => server.httpServer.close(r));
