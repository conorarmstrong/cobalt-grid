import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { serveElementPage } from './element-fixture';
import { S } from './element-selectors';

/**
 * The row options of the <cobalt-grid> element in a real browser: frozen rows, sticky group rows, the index bar, row drag with the
 * browser's own drag and drop, load more, and the filter bar. Build the bundle first:
 *   npm run build:packages
 */
const PAGE = path.join(process.cwd(), 'e2e/fixtures/element-row-options.html');

async function open(page: Page, mode: string): Promise<void> {
  await serveElementPage(page, '**/wc/**', readFileSync(PAGE));
  await page.goto(`/wc/index.html?mode=${mode}`);
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
  await page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri]`).first().waitFor();
}

const viewport = (page: Page): Locator => page.locator(`cobalt-grid ${S.viewport}`);
const raf = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
const scrollTo = async (page: Page, top: number) => {
  await viewport(page).evaluate((el, t) => void (el.scrollTop = t), top);
  await raf(page);
};
const names = (page: Page) => page.evaluate(() => (window as unknown as { grid: { rows: Array<{ data: { name: string } }> } }).grid.rows.map((r) => r.data.name));

test.describe('element row options', () => {
  test('frozen rows stay under the header while the rest scroll', async ({ page }) => {
    await open(page, 'frozen');
    await scrollTo(page, 1500);
    const frozen = page.locator('cobalt-grid .cg-frozen-rows .cg-row');
    await expect(frozen).toHaveCount(2);
    const vp = (await viewport(page).boundingBox())!;
    const head = (await page.locator(`cobalt-grid ${S.header}`).boundingBox())!;
    const first = (await frozen.first().boundingBox())!;
    expect(first.y).toBeGreaterThanOrEqual(head.y + head.height - 2);
    expect(first.y).toBeLessThan(vp.y + 120);
    await expect(frozen.first()).toContainText('Aname 0');
  });

  test('a group row stays at the top while its rows scroll', async ({ page }) => {
    await open(page, 'sticky');
    await scrollTo(page, 36 * 40);
    const held = page.locator('cobalt-grid .cg-sticky-groups .cg-row');
    await expect(held).toHaveCount(1);
    await expect(held).toContainText('North');
    const vp = (await viewport(page).boundingBox())!;
    const box = (await held.boundingBox())!;
    expect(box.y).toBeLessThan(vp.y + 120);
  });

  test('a letter of the index bar scrolls to its first row', async ({ page }) => {
    await open(page, 'index');
    await page.locator('cobalt-grid .cg-index-letter[data-letter="M"]').dispatchEvent('keydown', { key: 'Enter' });
    await raf(page);
    // Names start with the letter of their block of eight rows, so M is row 96
    await expect(page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri="96"]`)).toBeVisible();
    await expect(page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri="0"]`)).toHaveCount(0);
  });

  test('a row is moved by dragging its handle with the browser drag and drop', async ({ page }) => {
    await open(page, 'drag');
    expect((await names(page)).slice(0, 3)).toEqual(['Aname 0', 'Aname 1', 'Aname 2']);
    const handle = page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri="0"] .cg-drag-handle`);
    const target = page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri="3"] ${S.cell}[data-ci="0"]`);
    await handle.dragTo(target, { targetPosition: { x: 20, y: 30 } });
    await expect.poll(async () => (await names(page)).slice(0, 4)).toEqual(['Aname 1', 'Aname 2', 'Aname 3', 'Aname 0']);
  });

  test('load more adds rows when the end comes into view', async ({ page }) => {
    await open(page, 'more');
    await scrollTo(page, 100_000);
    await expect.poll(() => page.evaluate(() => (window as unknown as { moreCalls: number }).moreCalls)).toBeGreaterThan(0);
    await expect.poll(async () => (await names(page)).length).toBeGreaterThan(208);
  });

  test('the filter bar shows a pill for a filter, and its x removes it', async ({ page }) => {
    await open(page, 'pills');
    await page.evaluate(() => (window as unknown as { grid: { gridEngine: { setColumnFilter(f: unknown, k: string): void } } }).grid.gridEngine.setColumnFilter({ colKey: 'qty', operator: 'gt', value: 100 }, 'qty'));
    const pill = page.locator('cobalt-grid .fbar [aria-label="Filters"] .pill .plabel').first();
    await expect(pill).toHaveText('Qty: >100');
    await page.locator('cobalt-grid .fbar [aria-label="Filters"] .px').first().click();
    await expect(page.locator('cobalt-grid .fbar [aria-label="Filters"] .pill')).toHaveCount(0);
    // The expression box applies a line that reads
    await page.locator('cobalt-grid .fbar .xin').fill('[Qty] > 200');
    await page.locator('cobalt-grid .fbar .xin').press('Enter');
    await expect(page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri="0"]`)).toContainText('201');
  });
});
