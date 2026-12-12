import { expect, test } from '@playwright/test';

async function open(page: import('@playwright/test').Page) {
  await page.goto('/#/pivot-panel');
  await expect(page.locator('.cg-pivot-panel .cg-pivot-field').first()).toBeVisible({ timeout: 30_000 });
  await page.locator('.cg-toolbar button', { hasText: 'Pivot' }).waitFor();
}

test('the toolbar switch turns the pivot on and off', async ({ page }) => {
  await open(page);
  const toggle = page.locator('.cg-toolbar button', { hasText: 'Pivot' });
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.cg-row-group').first()).toBeVisible();
  await toggle.click();
  await expect(page.locator('.cg-row-group')).toHaveCount(0);
});

test('a subtotal row closes and opens its group', async ({ page }) => {
  await open(page);
  await page.locator('.cg-toolbar button', { hasText: 'Pivot' }).click();
  const rows = page.locator('.cg-body .cg-row[data-ri]');
  // Count once the pivot has drawn its rows, which can follow the click by a moment
  await expect(page.locator('.cg-row-group').first()).toBeVisible();
  const before = await rows.count();
  await page.locator('.cg-row-group .cg-group-overlay-inner').first().click();
  await expect.poll(() => rows.count()).toBeLessThan(before);
  await page.locator('.cg-row-group .cg-group-overlay-inner').first().click();
  await expect.poll(() => rows.count()).toBe(before);
});

test('a column group closes to its subtotal column', async ({ page }) => {
  await open(page);
  await page.locator('.cg-toolbar button', { hasText: 'Pivot' }).click();
  const band = page.locator('.cg-header-band[aria-expanded="true"]').first();
  await band.click();
  await expect(page.locator('.cg-header-band[aria-expanded="false"]').first()).toBeVisible();
  await expect(page.locator('.cg-header-cell', { hasText: 'Total 2023' })).toBeVisible();
});

test('dragging a field to an area moves it, and the keyboard does the same', async ({ page }) => {
  await open(page);
  const rowsArea = page.getByRole('group', { name: 'Rows' });
  await expect(rowsArea.locator('.cg-pivot-field')).toHaveCount(2);
  const field = page.locator('.cg-pivot-field', { has: page.getByLabel('Area for Quarter') }).first();
  await field.dragTo(rowsArea);
  await expect(rowsArea.locator('.cg-pivot-field')).toHaveCount(3);
  await page.getByLabel('Area for Quarter').selectOption('');
  await expect(rowsArea.locator('.cg-pivot-field')).toHaveCount(2);
  await page.getByLabel('Move Country up').focus();
  await page.keyboard.press('Enter');
  await expect(rowsArea.locator('.cg-pivot-name').first()).toHaveText('Country');
});

test('Show records in the cell menu gives the records of a pivot cell', async ({ page }) => {
  await open(page);
  await page.locator('.cg-toolbar button', { hasText: 'Pivot' }).click();
  await page.locator('.cg-body .cg-row[data-ri="1"] .cg-cell').nth(2).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Show records' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'records behind the cell' })).toBeVisible();
});
