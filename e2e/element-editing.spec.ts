import { expect, test, type Locator, type Page } from '@playwright/test';
import { serveElementPage } from './element-fixture';
import { S } from './element-selectors';

/**
 * Editing in the <cobalt-grid> element: checkboxes, fill by dragging, the context menu and undo.
 * The page and the bundle are served by route interception. Build the bundle first:
 *   node packages/web-components/scripts/build-bundle.mjs
 */
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<style>body{margin:0;padding:16px;font-family:system-ui,sans-serif}cobalt-grid{display:block}</style></head>
<body><cobalt-grid id="grid" height="360px" row-selection context-menu undo-buttons formula-bar></cobalt-grid>
<script type="module">
import './cobalt-grid.bundle.js';
const grid = document.getElementById('grid');
if (new URLSearchParams(location.search).get('dir')) grid.setAttribute('dir', 'rtl');
grid.columns = [
  { key: 'name', title: 'Name', width: 160, editable: true },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 100, editable: true },
  { key: 'wide', title: 'Wide', width: 1400 },
];
grid.rows = Array.from({ length: 30 }, (_, i) => ({ id: i + 1, name: 'Item ' + (i + 1), qty: i + 1, wide: 'w' }));
window.grid = grid;
window.__ready = true;
</script></body></html>`;

async function open(page: Page, query = ''): Promise<void> {
  await serveElementPage(page, '**/ee/**', PAGE);
  await page.goto(`/ee/index.html${query}`);
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
  await page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri]`).first().waitFor();
  // The editing code loads after the grid is drawn
  await page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri="0"] ${S.rowSelect} input`).waitFor();
}

const cell = (page: Page, ri: number, ci: number): Locator => page.locator(`cobalt-grid ${S.row}[data-ri="${ri}"] ${S.cell}[data-ci="${ci}"]`);
const rowBox = (page: Page, ri: number): Locator => page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri="${ri}"] ${S.rowSelect} input`);
const stored = (page: Page, id: number, key: string): Promise<unknown> =>
  page.evaluate(([i, k]) => (window as never as { grid: { gridEngine: { getRowById(id: number): { data: Record<string, unknown> } } } }).grid.gridEngine.getRowById(i as number).data[k as string], [id, key]);

test.describe('editing in the element', () => {
  test('checkbox column lines up with the header and stays put while scrolling across', async ({ page }) => {
    await open(page);
    const head = await page.locator(`cobalt-grid ${S.headerRow} ${S.headerRowSelect}`).first().boundingBox();
    const first = await page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri="0"] ${S.rowSelect}`).boundingBox();
    const data = await cell(page, 0, 0).boundingBox();
    expect(Math.abs(head!.x - first!.x)).toBeLessThan(1);
    expect(Math.abs(head!.width - first!.width)).toBeLessThan(1);
    // The first cell starts where the checkbox column ends
    expect(Math.abs(data!.x - (first!.x + first!.width))).toBeLessThan(1.5);
    await page.locator(`cobalt-grid ${S.viewport}`).evaluate((el) => (el.scrollLeft = 300));
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    const after = await page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri="0"] ${S.rowSelect}`).boundingBox();
    expect(Math.abs(after!.x - first!.x)).toBeLessThan(1);
  });

  test('ticks rows with the mouse, a range with Shift, and all with the header', async ({ page }) => {
    await open(page);
    await rowBox(page, 1).click();
    await expect(rowBox(page, 1)).toBeChecked();
    await rowBox(page, 4).click({ modifiers: ['Shift'] });
    await expect(rowBox(page, 3)).toBeChecked();
    expect(await page.evaluate(() => (window as never as { grid: { selectedRowIds: Set<number> } }).grid.selectedRowIds.size)).toBe(4);
    await page.locator(`cobalt-grid ${S.headerRow} ${S.headerRowSelect} input`).click();
    await page.locator(`cobalt-grid ${S.headerRow} ${S.headerRowSelect} input`).click();
    expect(await page.evaluate(() => (window as never as { grid: { selectedRowIds: Set<number> } }).grid.selectedRowIds.size)).toBe(0);
    // Space ticks the active row
    await cell(page, 2, 0).click();
    await page.keyboard.press('Space');
    await expect(rowBox(page, 2)).toBeChecked();
  });

  test('a plain click on a cell fires the cell and row click events once', async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      const w = window as never as { clicks: string[] };
      w.clicks = [];
      const g = document.getElementById('grid')!;
      g.addEventListener('cobalt-cell-click', () => w.clicks.push('cell'));
      g.addEventListener('cobalt-row-click', () => w.clicks.push('row'));
    });
    await cell(page, 2, 0).click();
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => (window as never as { clicks: string[] }).clicks)).toEqual(['row', 'cell']);
  });

  test('fills down by dragging the handle, and undoes it from the keyboard', async ({ page }) => {
    await open(page);
    await cell(page, 0, 1).click();
    await page.keyboard.down('Shift');
    await cell(page, 1, 1).click();
    await page.keyboard.up('Shift');
    const handle = page.locator(`cobalt-grid ${S.fillHandle}`);
    await expect(handle).toBeVisible();
    const h = (await handle.boundingBox())!;
    const target = (await cell(page, 5, 1).boundingBox())!;
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x + 20, target.y + target.height / 2, { steps: 8 });
    await page.mouse.up();
    expect(await stored(page, 6, 'qty')).toBe(6);
    expect(await stored(page, 5, 'qty')).toBe(5);
    await page.keyboard.press('Control+z');
    expect(await stored(page, 4, 'qty')).toBe(4);
    await expect(page.getByRole('button', { name: 'Redo' })).toBeEnabled();
  });

  test('opens the context menu at the pointer, runs an entry and puts focus back', async ({ page }) => {
    await open(page);
    const box = (await cell(page, 2, 0).boundingBox())!;
    await page.mouse.click(box.x + 30, box.y + 10, { button: 'right' });
    const menu = page.locator('cobalt-grid .popover');
    await expect(menu).toBeVisible();
    const m = (await menu.boundingBox())!;
    expect(Math.abs(m.x - (box.x + 30))).toBeLessThan(2);
    expect(Math.abs(m.y - (box.y + 10))).toBeLessThan(2);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(page.locator(`cobalt-grid ${S.viewport}`)).toBeFocused();
    await page.keyboard.press('Shift+F10');
    await expect(menu).toBeVisible();
    await menu.getByText('Clear cells').click();
    expect(await stored(page, 3, 'name')).toBeNull();
    await expect(page.locator(`cobalt-grid ${S.viewport}`)).toBeFocused();
  });

  test('the formula bar follows the cell and commits', async ({ page }) => {
    await open(page);
    await page.locator('cobalt-grid .fbar').waitFor();
    await cell(page, 3, 1).click();
    await expect(page.locator('cobalt-grid .fbar .fa')).toHaveText('B4');
    const input = page.locator('cobalt-grid .fbar input');
    await expect(input).toHaveValue('4');
    await input.fill('44');
    await input.press('Enter');
    expect(await stored(page, 4, 'qty')).toBe(44);
    await expect(page.locator(`cobalt-grid ${S.viewport}`)).toBeFocused();
  });

  test('draws the checkbox column on the right in right to left', async ({ page }) => {
    await open(page, '?dir=rtl');
    const grid = (await page.locator(`cobalt-grid ${S.viewport}`).boundingBox())!;
    const box = (await page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri="0"] ${S.rowSelect}`).boundingBox())!;
    expect(box.x + box.width).toBeGreaterThan(grid.x + grid.width - 20);
  });
});
