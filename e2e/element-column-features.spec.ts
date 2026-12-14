import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { serveElementPage } from './element-fixture';
import { S } from './element-selectors';

/**
 * The header and column features of the <cobalt-grid> element in a real browser, where layout is real: automatic row height, the
 * cell under a point, renaming, the check-all box, the hovered column and responsive columns. Build the bundle first:
 *   npm run build:packages
 */
const PAGE = path.join(process.cwd(), 'e2e/fixtures/element-columns.html');

async function open(page: Page): Promise<void> {
  await serveElementPage(page, '**/wc/**', readFileSync(PAGE));
  await page.goto('/wc/index.html');
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
  await page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri]`).first().waitFor();
}

const header = (page: Page, key: string) => page.locator(`cobalt-grid ${S.headerCell}[data-col-key="${key}"]`);

test.describe('element header and column features', () => {
  test('rows that wrap are taller than rows that do not, and the heights stay when scrolling back', async ({ page }) => {
    await open(page);
    await expect.poll(() => page.evaluate(() => window.grid.gridEngine.getVirtualizer().getRowHeight(0))).toBeGreaterThan(40);
    const [tall, short] = await page.evaluate(() => [window.grid.gridEngine.getVirtualizer().getRowHeight(0), window.grid.gridEngine.getVirtualizer().getRowHeight(1)]);
    expect(tall).toBeGreaterThan(short);
    const box0 = (await page.locator(`cobalt-grid ${S.row}[data-ri="0"]`).boundingBox())!;
    expect(Math.round(box0.height)).toBeGreaterThanOrEqual(Math.round(tall) - 1);
    await page.locator(`cobalt-grid ${S.viewport}`).evaluate((el) => (el.scrollTop = 600));
    await page.locator(`cobalt-grid ${S.viewport}`).evaluate((el) => (el.scrollTop = 0));
    await expect.poll(() => page.evaluate(() => window.grid.gridEngine.getVirtualizer().getRowHeight(0))).toBe(tall);
  });

  test('finds the cell under a point and gives the box of a cell', async ({ page }) => {
    await open(page);
    const cell = (await page.locator(`cobalt-grid ${S.row}[data-ri="1"] ${S.cell}[data-ci="0"]`).boundingBox())!;
    // The first call can answer null while the code that works it out loads
    await expect
      .poll(() => page.evaluate(([x, y]) => window.grid.getCellAtPoint(x, y), [cell.x + 20, cell.y + 5]))
      .toEqual({ rowId: 2, colKey: 'name', rowIndex: 1, colIndex: 0 });
    const rect = await page.evaluate(() => {
      const r = window.grid.getCellRect({ colKey: 'name', rowId: 2 });
      return r && { x: r.x, y: r.y, width: r.width, height: r.height };
    });
    expect(Math.abs(rect!.x - cell.x)).toBeLessThan(1.5);
    expect(Math.abs(rect!.y - cell.y)).toBeLessThan(1.5);
    expect(Math.round(rect!.width)).toBe(Math.round(cell.width));
    expect(await page.evaluate(() => window.grid.getCellAtPoint(0, 0))).toBeNull();
  });

  test('renames a column from its header and reports it', async ({ page }) => {
    await open(page);
    await header(page, 'name').dblclick();
    const box = page.locator('cobalt-grid .cg-header-rename');
    await expect(box).toBeVisible();
    await box.fill('Title');
    await box.press('Enter');
    await expect(header(page, 'name')).toContainText('Title');
    expect(await page.evaluate(() => window.renames)).toEqual([{ colKey: 'name', title: 'Title', previousTitle: 'Name' }]);
  });

  test('check all ticks every row in one step that undo takes back', async ({ page }) => {
    await open(page);
    const box = header(page, 'done').locator('.cg-header-check');
    await expect(box).toBeVisible();
    await box.click();
    await expect.poll(() => page.evaluate(() => window.grid.rows.every((r: { data: { done: boolean } }) => r.data.done))).toBe(true);
    await page.evaluate(() => window.grid.undo());
    await expect.poll(() => page.evaluate(() => window.grid.rows.filter((r: { data: { done: boolean } }) => r.data.done).length)).toBe(14);
  });

  test('tints the column under the pointer and shows the copy button on hover', async ({ page }) => {
    await open(page);
    const cell = page.locator(`cobalt-grid ${S.row}[data-ri="1"] ${S.cell}[data-ci="0"]`);
    await cell.hover();
    await expect(header(page, 'name')).toHaveClass(/cg-col-hover/);
    await expect(cell.locator('.cg-copy-btn')).toBeVisible();
    await page.locator(`cobalt-grid ${S.row}[data-ri="1"] ${S.cell}[data-ci="2"]`).hover();
    await expect(header(page, 'name')).not.toHaveClass(/cg-col-hover/);
  });

  test('columns give way when the grid narrows and come back when it widens', async ({ page }) => {
    await open(page);
    await expect(header(page, 'extra')).toBeVisible();
    await page.locator('#box').evaluate((el) => (el.style.width = '480px'));
    await expect(header(page, 'extra')).toHaveCount(0);
    await expect(header(page, 'qty')).toHaveCount(0);
    await expect(header(page, 'name')).toBeVisible();
    await page.locator('#box').evaluate((el) => (el.style.width = '800px'));
    await expect(header(page, 'extra')).toBeVisible();
  });

  test('a guide line follows a resize drag with column-resize-mode onRelease', async ({ page }) => {
    await open(page);
    await page.evaluate(() => window.grid.setAttribute('column-resize-mode', 'onRelease'));
    await expect.poll(() => page.evaluate(() => window.grid.getAttribute('column-resize-mode'))).toBe('onRelease');
    const handle = header(page, 'name').locator('.cg-resize-handle');
    await page.waitForTimeout(300);
    const h = (await handle.boundingBox())!;
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(h.x + 60, h.y + h.height / 2, { steps: 4 });
    await expect(page.locator('cobalt-grid .cg-resize-guide')).toHaveCount(1);
    expect(await page.evaluate(() => window.grid.gridEngine.getColumnWidth('name'))).toBe(140);
    await page.mouse.up();
    await expect(page.locator('cobalt-grid .cg-resize-guide')).toHaveCount(0);
    expect(await page.evaluate(() => window.grid.gridEngine.getColumnWidth('name'))).toBeGreaterThan(160);
  });
});

declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    grid: any;
    renames: unknown[];
  }
}
