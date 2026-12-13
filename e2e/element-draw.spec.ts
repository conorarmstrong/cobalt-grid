import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { serveElementPage } from './element-fixture';
import { S } from './element-selectors';

/**
 * The drawing half of the <cobalt-grid> element in a real browser: pinned rows, spans, the sticky
 * group label, column bands, header drag and the header keys. Build the bundle first:
 *   npm run build:packages
 */
const root = process.cwd();
const PAGE = path.join(root, 'e2e/fixtures/element-draw.html');

async function open(page: Page): Promise<void> {
  await serveElementPage(page, '**/wc/**', readFileSync(PAGE));
  await page.goto('/wc/index.html');
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
  await page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri]`).first().waitFor();
  // The renderers and the header extras load on demand
  await page.locator('cobalt-grid .cg-badge').first().waitFor();
  await page.locator(`cobalt-grid ${S.headerCell}${S.band}`).first().waitFor();
}

const viewport = (page: Page): Locator => page.locator(`cobalt-grid ${S.viewport}`);
const raf = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

async function scrollTo(page: Page, pos: { top?: number; left?: number }): Promise<void> {
  await viewport(page).evaluate((el, p) => {
    if (p.top !== undefined) el.scrollTop = p.top;
    if (p.left !== undefined) el.scrollLeft = p.left;
  }, pos);
  await raf(page);
}

test.describe('element drawing features', () => {
  test('pinned rows stay in view while the rows scroll', async ({ page }) => {
    await open(page);
    await scrollTo(page, { top: 2000 });
    const vp = (await viewport(page).boundingBox())!;
    const top = (await page.locator(`cobalt-grid ${S.pinnedBody}${S.top} ${S.row}`).boundingBox())!;
    const bottom = (await page.locator(`cobalt-grid ${S.pinnedBody}${S.bottom} ${S.row}`).boundingBox())!;
    const head = (await page.locator(`cobalt-grid ${S.header}`).boundingBox())!;
    // The pinned top rows are the end of the header, which stays under the top of the grid
    expect(top.y).toBeGreaterThanOrEqual(head.y);
    expect(top.y + top.height).toBeLessThanOrEqual(head.y + head.height + 1);
    expect(bottom.y + bottom.height).toBeLessThanOrEqual(vp.y + vp.height + 1);
    expect(bottom.y).toBeGreaterThan(vp.y + vp.height / 2);
    await expect(page.locator(`cobalt-grid ${S.pinnedBody}${S.top} ${S.row}`)).toContainText('Top row');
    await expect(page.locator(`cobalt-grid ${S.pinnedBody}${S.bottom} ${S.row}`)).toContainText('Bottom row');
  });

  test('a merged cell is as tall as the rows it covers', async ({ page }) => {
    await open(page);
    const merged = page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri="0"] ${S.cell}[data-ci="0"]`);
    const box = (await merged.boundingBox())!;
    const next = (await page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri="1"]`).boundingBox())!;
    expect(box.height).toBeGreaterThan(next.height * 10);
    await expect(page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri="1"] ${S.cell}[data-ci="0"]`)).toHaveCount(0);
  });

  test('the group label stays at the start edge when the rows scroll sideways', async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      (window as unknown as { grid: { autoMergeColumns: string[]; gridEngine: { setGrouping(g: object): void } } }).grid.autoMergeColumns = [];
      (window as unknown as { grid: { gridEngine: { setGrouping(g: object): void } } }).grid.gridEngine.setGrouping({ columns: ['region'] });
    });
    const label = page.locator(`cobalt-grid ${S.body} ${S.row}${S.groupRow} ${S.groupInner}`).first();
    await label.waitFor();
    const vp = (await viewport(page).boundingBox())!;
    const before = (await label.boundingBox())!;
    await scrollTo(page, { left: 600 });
    const after = (await label.boundingBox())!;
    expect(Math.abs(after.x - before.x)).toBeLessThan(2);
    expect(after.x).toBeLessThan(vp.x + 80);
  });

  test('a column header dragged onto another moves the column', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'Playwright does not drive native drag and drop in WebKit');
    await open(page);
    await page.locator(`cobalt-grid ${S.headerCell}[data-col-key="status"]`).dragTo(page.locator(`cobalt-grid ${S.headerCell}[data-col-key="qty"]`), { targetPosition: { x: 80, y: 10 } });
    const order = await page.evaluate(() => (window as unknown as { grid: { gridEngine: { getState(): { visibleColumns: Array<{ key: string }> } } } }).grid.gridEngine.getState().visibleColumns.slice(0, 6).map((c) => c.key));
    expect(order).toEqual(['region', 'city', 'score', 'stars', 'qty', 'status']);
  });

  test('a column header dragged to the group panel groups by it', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'Playwright does not drive native drag and drop in WebKit');
    await open(page);
    await page.locator(`cobalt-grid ${S.headerCell}[data-col-key="city"]`).dragTo(page.locator('cobalt-grid .gpanel'));
    await expect(page.locator('cobalt-grid .gpanel .chip')).toContainText('City');
    await expect(page.locator(`cobalt-grid ${S.body} ${S.row}${S.groupRow}`).first()).toBeVisible();
  });

  test('Arrow Up from the first row walks the header with the keyboard', async ({ page }) => {
    await open(page);
    await page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri="0"] ${S.cell}[data-ci="2"]`).click();
    await page.keyboard.press('ArrowUp');
    const grid = page.locator('cobalt-grid [role="grid"]');
    await expect(page.locator(`cobalt-grid ${S.headerCell}${S.focused}`)).toHaveAttribute('data-col-key', 'status');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator(`cobalt-grid ${S.headerCell}${S.focused}`)).toHaveAttribute('data-col-key', 'score');
    await page.keyboard.press('Enter');
    await expect(grid).toHaveAttribute('aria-activedescendant', /-hdr-header-3$/);
    await page.keyboard.press('ArrowUp');
    await expect(page.locator(`cobalt-grid ${S.headerCell}${S.band}${S.focused}`)).toHaveCount(1);
  });
});
