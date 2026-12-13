import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { S } from './element-selectors';

/**
 * The element's split build: one script tag, and files it fetches for itself from the folder beside
 * it. Build it first with `npm run build:packages`.
 */
const DIST = path.join(process.cwd(), 'packages/web-components/dist/standalone');

const PAGE = `<!doctype html><html lang="en"><body>
<script type="module" src="./cobalt-grid.js"></script>
<cobalt-grid id="grid" height="200px"></cobalt-grid>
<script type="module">
  await customElements.whenDefined('cobalt-grid');
  const g = document.getElementById('grid');
  g.columns = [{ key: 'a', title: 'A', dataType: 'number' }, { key: 'b', title: 'B', dataType: 'number' }];
  g.rows = [{ id: 1, a: 2, b: location.search.includes('formula') ? '=A1*21' : 7 }];
</script></body></html>`;

async function serve(page: Page, opts: { blockChunks?: () => boolean } = {}): Promise<{ chunks: string[] }> {
  const chunks: string[] = [];
  await page.route('**/standalone/**', async (route) => {
    const rel = new URL(route.request().url()).pathname.split('/standalone/')[1] ?? '';
    if (rel === '' || rel.endsWith('.html')) return route.fulfill({ body: PAGE, contentType: 'text/html' });
    const file = path.join(DIST, rel);
    const lazy = /formula-engine-|export-part-/.test(rel);
    if (lazy) {
      chunks.push(rel);
      if (opts.blockChunks?.()) return route.abort();
    }
    if (!existsSync(file)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ body: readFileSync(file), contentType: 'text/javascript' });
  });
  return { chunks };
}

const cell = (page: Page) => page.locator(`cobalt-grid ${S.row}[data-ri="0"] ${S.cell}[data-ci="1"]`);

test.describe('standalone element', () => {
  test('loads nothing more for a plain grid', async ({ page }) => {
    const { chunks } = await serve(page);
    await page.goto('/standalone/index.html');
    await expect(cell(page)).toHaveText('7');
    await page.waitForTimeout(300);
    expect(chunks).toEqual([]);
  });

  test('loads formulas when it meets one', async ({ page }) => {
    const { chunks } = await serve(page);
    await page.goto('/standalone/index.html?formula');
    await expect(cell(page)).toHaveText('42');
    expect(chunks.some((c) => c.includes('formula-engine-'))).toBe(true);
    expect(chunks.some((c) => c.includes('export-part-'))).toBe(false);
  });

  test('preload fetches both parts before they are needed', async ({ page }) => {
    const { chunks } = await serve(page);
    await page.goto('/standalone/index.html');
    await page.evaluate(async () => {
      const url = new URL('./cobalt-grid.js', location.href).href;
      const { preload } = (await import(url)) as { preload: () => Promise<void> };
      await preload();
    });
    expect(chunks.length).toBe(2);
  });

  test('exports to Excel on demand', async ({ page }) => {
    const { chunks } = await serve(page);
    await page.goto('/standalone/index.html');
    await expect(cell(page)).toHaveText('7');
    const download = page.waitForEvent('download');
    await page.locator('cobalt-grid button', { hasText: 'XLSX' }).click();
    expect((await download).suggestedFilename()).toBe('cobalt-grid.xlsx');
    expect(chunks.length).toBe(1);
  });

  test('says when a file will not load', async ({ page }) => {
    let blocked = true;
    await serve(page, { blockChunks: () => blocked });
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto('/standalone/index.html?formula');
    const status = page.locator('cobalt-grid .status');
    await expect(status).toContainText('could not be loaded');
    await expect(cell(page)).toHaveText('…');
    expect(errors.join('\n')).toContain('upload its chunks folder');
    blocked = false;
    await status.getByRole('button', { name: 'Retry' }).click();
    await expect(cell(page)).toHaveText('42');
    await expect(status).not.toContainText('could not be loaded');
  });
});
