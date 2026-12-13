import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { preview } from 'vite';
const here = path.dirname(fileURLToPath(import.meta.url));
const spikeRoot = path.join(here, 'spike');
const outDir = path.join(os.tmpdir(), 'cobalt-grid-spike-dist');
const impl = process.argv[2] ?? 'dom';
const variant = process.argv[3] ?? 'plain';
const server = await preview({ root: spikeRoot, configFile: path.join(spikeRoot, 'vite.config.ts'), build: { outDir }, preview: { port: 5297, strictPort: true, host: 'localhost' }, logLevel: 'error' });
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 2560, height: 1440 } });
const page = await ctx.newPage();
await page.goto(`http://localhost:5297/?impl=${impl}&variant=${variant}&height=1440`);
await page.locator('.cg-viewport .cg-body .cg-row[data-ri]').first().waitFor({ timeout: 60000 });
await page.waitForTimeout(800);
const cdp = await ctx.newCDPSession(page);
await cdp.send('Profiler.enable');
await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
await cdp.send('Profiler.start');
await page.evaluate(async () => {
  const vp = document.querySelector('.cg-viewport');
  for (let i = 1; i <= 80; i++) {
    vp.scrollTop = i * 28 * 20;
    await new Promise((r) => requestAnimationFrame(r));
  }
});
const { profile } = await cdp.send('Profiler.stop');
const self = new Map();
const byId = new Map(profile.nodes.map((n) => [n.id, n]));
const dt = profile.timeDeltas;
profile.samples.forEach((id, i) => {
  const n = byId.get(id);
  const k = `${n.callFrame.functionName || '(anon)'} ${path.basename(n.callFrame.url)}:${n.callFrame.lineNumber}`;
  self.set(k, (self.get(k) ?? 0) + (dt[i] ?? 0));
});
const total = [...self.values()].reduce((a, b) => a + b, 0);
console.log('total ms', (total / 1000).toFixed(0));
for (const [k, v] of [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 35)) console.log((v / 1000).toFixed(1).padStart(8), k);
await browser.close();
await new Promise((r) => server.httpServer.close(r));
