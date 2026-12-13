import { expect, test } from '@playwright/test';
import { activate, cell, header, openDemo, scrollGrid, viewport } from './helpers';

test.describe('nested column groups, types and row actions', () => {
  test.beforeEach(async ({ page }) => {
    await openDemo(page, 'columns');
  });

  test('draws two rows of group headers above the column names', async ({ page }) => {
    const rows = page.locator('.cg-header-row-bands');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0).locator('.cg-header-band:not(.cg-header-band-empty)')).toHaveText(['Sales']);
    await expect(rows.nth(1).locator('.cg-header-band:not(.cg-header-band-empty)')).toHaveText(['Q1', 'Q2']);
    const sales = (await rows.nth(0).locator('.cg-header-band', { hasText: 'Sales' }).boundingBox())!;
    const q1 = (await rows.nth(1).locator('.cg-header-band', { hasText: 'Q1' }).boundingBox())!;
    const q2 = (await rows.nth(1).locator('.cg-header-band', { hasText: 'Q2' }).boundingBox())!;
    // Sales spans both quarters, and the quarters sit one under the other
    expect(Math.abs(sales.x - q1.x)).toBeLessThan(2);
    expect(Math.abs(sales.x + sales.width - (q2.x + q2.width))).toBeLessThan(2);
    expect(q1.y).toBeGreaterThan(sales.y);
  });

  test('keeps every header row in place while the body scrolls', async ({ page }) => {
    const sales = page.locator('.cg-header-row-bands').first().locator('.cg-header-band', { hasText: 'Sales' });
    const before = (await sales.boundingBox())!;
    await scrollGrid(page, { top: 600 });
    const after = (await sales.boundingBox())!;
    expect(Math.abs(after.y - before.y)).toBeLessThan(2);
  });

  test('collapses the inner and the outer group from the header', async ({ page }) => {
    await page.locator('.cg-header-row-bands').nth(1).locator('.cg-header-band', { hasText: 'Q1' }).click();
    await expect(header(page, 'q1Tax')).toHaveCount(0);
    await expect(header(page, 'q1Net')).toBeVisible();
    await page.locator('.cg-header-row-bands').first().locator('.cg-header-band', { hasText: 'Sales' }).click();
    await expect(header(page, 'q2Net')).toHaveCount(0);
    await page.locator('.cg-header-row-bands').first().locator('.cg-header-band', { hasText: 'Sales' }).click();
    await expect(header(page, 'q2Net')).toBeVisible();
    // The inner group stayed collapsed
    await expect(header(page, 'q1Tax')).toHaveCount(0);
  });

  test('moves between header rows with the keyboard', async ({ page }) => {
    await activate(page, 0, 3);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    const id = await viewport(page).getAttribute('aria-activedescendant');
    await expect(page.locator(`[id="${id}"]`)).toHaveText('Q1');
    await page.keyboard.press('Enter');
    await expect(header(page, 'q1Tax')).toHaveCount(0);
  });

  test('sorts by the sort cycle, descending first', async ({ page }) => {
    await header(page, 'q1Net').click();
    await expect(header(page, 'q1Net')).toHaveAttribute('aria-sort', 'descending');
    await header(page, 'q1Net').click();
    await expect(header(page, 'q1Net')).toHaveAttribute('aria-sort', 'ascending');
    await header(page, 'q1Net').click();
    await expect(header(page, 'q1Net')).toHaveAttribute('aria-sort', 'none');
  });

  test('shows the date and time, time, big integer and object types', async ({ page }) => {
    await expect(cell(page, 0, 5)).toHaveText(/2026-03-01 \d\d:\d\d|01\/03\/2026|3\/1\/2026/);
    await expect(cell(page, 0, 7)).toHaveText('9,007,199,254,740,990');
    await expect(cell(page, 1, 7)).toHaveText('9,007,199,254,740,991');
    await expect(cell(page, 0, 8)).toHaveText(/^\{"tier":0,"tags":\["a"\]\}$/);
  });

  test('moves focus into the row actions with Enter and back with Escape', async ({ page }) => {
    const ops = 9;
    // Click the empty edge of the cell: a click on a button runs the action and leaves the cell as it is
    await cell(page, 2, ops).click({ position: { x: 3, y: 3 } });
    await expect(cell(page, 2, ops)).toHaveClass(/cg-cell-active/);
    await page.keyboard.press('Enter');
    await expect(cell(page, 2, ops).locator('[data-cg-action="edit"]')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(cell(page, 2, ops).locator('[data-cg-action="open"]')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(cell(page, 2, ops).locator('[data-cg-action="more"]')).toBeFocused();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(page.getByTestId('last-action')).toHaveText('delete 3');
    await page.keyboard.press('Escape');
    await expect(viewport(page)).toBeFocused();
  });

  test('runs a button action with the mouse', async ({ page }) => {
    await cell(page, 4, 9).locator('[data-cg-action="edit"]').click();
    await expect(page.getByTestId('last-action')).toHaveText('edit 5');
  });
});

test.describe('in a mirrored grid and a grid fitted to its width', () => {
  test('group rows line up with their columns right to left', async ({ page }) => {
    await page.goto('/?dir=rtl#/columns');
    await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri]').first().waitFor();
    const sales = (await page.locator('.cg-header-row-bands').first().locator('.cg-header-band', { hasText: 'Sales' }).boundingBox())!;
    const q1 = (await page.locator('.cg-header-row-bands').nth(1).locator('.cg-header-band', { hasText: 'Q1' }).boundingBox())!;
    const q2 = (await page.locator('.cg-header-row-bands').nth(1).locator('.cg-header-band', { hasText: 'Q2' }).boundingBox())!;
    // Q1 comes first, so it is to the right of Q2, and Sales covers both
    expect(q1.x).toBeGreaterThan(q2.x);
    expect(Math.abs(sales.x - q2.x)).toBeLessThan(2);
    expect(Math.abs(sales.x + sales.width - (q1.x + q1.width))).toBeLessThan(2);
    // The pinned actions column sits at the end, which is the left edge
    const box = (await viewport(page).boundingBox())!;
    const ops = (await header(page, 'ops').boundingBox())!;
    expect(Math.abs(ops.x - box.x)).toBeLessThan(20);
  });

  test('fills the grid width with no sideways scroll, and a resize keeps its size', async ({ page }) => {
    await page.goto('/?fit=width#/columns');
    await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri]').first().waitFor();
    const fits = () => viewport(page).evaluate((el) => el.scrollWidth - el.clientWidth);
    await expect.poll(fits).toBeLessThanOrEqual(1);
    const before = (await header(page, 'name').boundingBox())!;
    const handle = header(page, 'name').locator('.cg-resize-handle');
    const hb = (await handle.boundingBox())!;
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(hb.x + hb.width / 2 + 60, hb.y + hb.height / 2, { steps: 4 });
    await page.mouse.up();
    const after = (await header(page, 'name').boundingBox())!;
    expect(after.width - before.width).toBeGreaterThan(40);
    // The others gave way, so the grid still fits
    await expect.poll(fits).toBeLessThanOrEqual(1);
    const settled = (await header(page, 'name').boundingBox())!;
    expect(Math.abs(settled.width - after.width)).toBeLessThan(2);
  });
});
