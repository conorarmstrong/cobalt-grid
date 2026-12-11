import { expect, test } from '@playwright/test';
import { cell, openDemo, scrollGrid, viewport } from './helpers';

test.describe('server-side editing and an unknown total', () => {
  test.beforeEach(async ({ page }) => {
    await openDemo(page, 'server-edit');
  });

  test('shows n+ and grows the scroll range by a block when the end is reached', async ({ page }) => {
    await expect(page.locator('.cg-status-bar strong').first()).toHaveText('20+');
    await expect(viewport(page)).toHaveAttribute('aria-rowcount', '-1');
    await scrollGrid(page, { top: 1e9 });
    await expect(page.locator('.cg-status-bar strong').first()).toHaveText('40+');
    // Not everything: the other blocks are still unread
    expect(await page.locator('.cg-status-bar strong').first().textContent()).not.toBe('95');
  });

  test('shows an edit as pending and then keeps it', async ({ page }) => {
    const c = cell(page, 1, 1);
    await c.dblclick();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('Renamed');
    await page.keyboard.press('Enter');
    await expect(cell(page, 1, 1)).toHaveClass(/cg-cell-pending/);
    await expect(cell(page, 1, 1)).not.toHaveClass(/cg-cell-pending/);
    await expect(cell(page, 1, 1)).toHaveText('Renamed');
  });

  test('rolls a refused edit back and shows the reason', async ({ page }) => {
    const c = cell(page, 2, 2);
    const before = await c.textContent();
    await c.dblclick();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('-5');
    await page.keyboard.press('Enter');
    await expect(cell(page, 2, 2)).toHaveClass(/cg-cell-rejected/);
    await expect(cell(page, 2, 2)).toHaveText(before ?? '');
    await expect(cell(page, 2, 2)).toHaveAttribute('title', 'Quantity cannot be negative');
  });

  test('keeps an edit when the row scrolls away and back', async ({ page }) => {
    await cell(page, 0, 1).dblclick();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('Kept');
    await page.keyboard.press('Enter');
    await scrollGrid(page, { top: 36 * 60 });
    await scrollGrid(page, { top: 0 });
    await expect(cell(page, 0, 1)).toHaveText('Kept');
  });

  test('deletes a row from the context menu', async ({ page }) => {
    await cell(page, 3, 1).click({ button: 'right' });
    await page.getByRole('menuitem', { name: /delete/i }).click();
    await expect(page.locator('.cg-viewport .cg-body .cg-row[data-ri="3"]')).not.toContainText('Item 4');
  });
});

test.describe('group and grand totals', () => {
  test.beforeEach(async ({ page }) => {
    await openDemo(page, 'totals');
  });

  test('draws a totals row per group and keeps the grand total in view while scrolling', async ({ page }) => {
    await expect(page.locator('.cg-row-total-group')).not.toHaveCount(0);
    const grand = page.locator('.cg-pinned-rows-bottom .cg-row-total-grand');
    await expect(grand).toContainText('465');
    await scrollGrid(page, { top: 300 });
    await expect(grand).toBeInViewport();
  });

  test('has no checkbox, toggle or edit on a totals row', async ({ page }) => {
    const total = page.locator('.cg-row-total-group').first();
    await expect(total.locator('.cg-expand-btn')).toHaveCount(0);
    await total.dblclick();
    await expect(total.locator('input')).toHaveCount(0);
  });
});
