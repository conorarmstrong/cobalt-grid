import { expect, test, type Page } from '@playwright/test';
import { mouseDrag } from './helpers';

const rowOf = (grid: string, ri: number) => `#${grid} .cg-viewport[data-cg-live] .cg-body .cg-row[data-ri="${ri}"]`;
const names = (page: Page, grid: string) =>
  page.locator(`#${grid} .cg-viewport[data-cg-live] .cg-body .cg-row[data-ri] [data-ci="0"]`).allTextContents();

async function open(page: Page, query = ''): Promise<void> {
  await page.goto(`/?v=drag${query}#/rows`);
  await page.locator(rowOf('grid-a', 0)).waitFor({ timeout: 90_000 });
}

test.describe('row drag in a real browser', () => {
  test('drags selected rows by the handle and drops them after a row', async ({ page }) => {
    await open(page);
    await page.locator(`${rowOf('grid-a', 0)} .cg-checkbox`).click();
    await page.locator(`${rowOf('grid-a', 1)} .cg-checkbox`).click();
    const handle = page.locator(`${rowOf('grid-a', 0)} .cg-drag-handle`);
    const target = page.locator(rowOf('grid-a', 5));
    const tb = (await target.boundingBox())!;
    await handle.dragTo(target, { targetPosition: { x: 40, y: tb.height - 3 } });
    const list = await names(page, 'grid-a');
    expect(list.slice(0, 6).map((t) => t.trim())).toEqual(['Item 3', 'Item 4', 'Item 5', 'Item 6', 'Item 1', 'Item 2']);
  });

  test('drops a row on a row of another grid in the same group', async ({ page }) => {
    await open(page);
    const handle = page.locator(`${rowOf('grid-a', 2)} .cg-drag-handle`);
    await handle.dragTo(page.locator(rowOf('grid-b', 0)), { targetPosition: { x: 40, y: 3 } });
    await expect(page.locator(rowOf('grid-b', 0))).toContainText('Item 3');
    await expect(page.locator('#grid-b .cg-viewport .cg-body .cg-row[data-ri]')).toHaveCount(4);
    await expect(page.locator('#grid-a .cg-viewport .cg-body .cg-row[data-ri]')).toHaveCount(11);
  });

  test('drags by any part of the row with rowDragEntireRow', async ({ page }) => {
    await open(page, '&whole=1');
    const target = page.locator(rowOf('grid-a', 4));
    const tb = (await target.boundingBox())!;
    await page.locator(`${rowOf('grid-a', 0)} [data-ci="1"]`).dragTo(target, { targetPosition: { x: 40, y: tb.height - 3 } });
    expect((await names(page, 'grid-a')).slice(0, 5).map((t) => t.trim())).toEqual(['Item 2', 'Item 3', 'Item 4', 'Item 5', 'Item 1']);
  });

  test('a locked row has no handle, and Alt + Shift + Down moves a row', async ({ page }) => {
    await open(page);
    // Row 3 is locked in the demo data
    await expect(page.locator(`${rowOf('grid-a', 3)} .cg-drag-handle`)).toHaveCount(0);
    await page.locator(`${rowOf('grid-a', 0)} [data-ci="1"]`).click();
    await page.keyboard.press('Alt+Shift+ArrowDown');
    expect((await names(page, 'grid-a'))[1].trim()).toBe('Item 1');
  });

  test('resizes a row by its edge and clears it on a double click', async ({ page }) => {
    await open(page);
    const grip = page.locator(`${rowOf('grid-a', 1)} .cg-row-resize`);
    const box = (await grip.boundingBox())!;
    const before = (await page.locator(rowOf('grid-a', 1)).boundingBox())!.height;
    await mouseDrag(page, { x: box.x + 5, y: box.y + 3 }, { x: box.x + 5, y: box.y + 43 });
    await expect.poll(async () => (await page.locator(rowOf('grid-a', 1)).boundingBox())!.height).toBeGreaterThan(before + 30);
    await page.locator(`${rowOf('grid-a', 1)} .cg-row-resize`).dblclick();
    await expect.poll(async () => (await page.locator(rowOf('grid-a', 1)).boundingBox())!.height).toBeLessThan(before + 2);
  });

  test('pins a row from the menu and takes the density button around', async ({ page }) => {
    await open(page);
    await page.locator(`${rowOf('grid-a', 2)} [data-ci="1"]`).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Pin to top' }).click();
    await expect(page.locator('#grid-a .cg-pinned-rows-top')).toContainText('Item 3');
    const h = (await page.locator(rowOf('grid-a', 0)).boundingBox())!.height;
    await page.getByRole('button', { name: /^Density/ }).click();
    await expect.poll(async () => (await page.locator(rowOf('grid-a', 0)).boundingBox())!.height).toBeLessThan(h);
  });
});
