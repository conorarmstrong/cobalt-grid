import { expect, test, type Page } from '@playwright/test';
import { cell } from './helpers';

async function open(page: Page): Promise<void> {
  await page.goto('/#/records');
  await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri]').first().waitFor({ timeout: 90_000 });
}

test('a check that waits, then held edits that save together', async ({ page }) => {
  await open(page);
  await cell(page, 0, 1).dblclick();
  await page.locator('.cg-cell-editor').fill('taken');
  await page.keyboard.press('Enter');
  // Waiting: the editor is still there
  await expect(page.locator('.cg-cell-editor')).toBeVisible();
  await expect(page.locator('.cg-notice-text')).toHaveText('That name is taken');
  await page.locator('.cg-cell-editor').fill('Nina');
  await page.keyboard.press('Enter');
  await expect(page.locator('.cg-cell-editor')).toHaveCount(0);
  await expect(cell(page, 0, 1)).toContainText('Nina');
  await expect(cell(page, 0, 1)).toHaveClass(/cg-cell-held/);
  const bar = page.locator('.cg-held-bar');
  await expect(bar).toBeVisible();
  await bar.getByRole('button', { name: 'Save changes' }).click();
  await expect(bar).toHaveCount(0);
  await expect(page.getByTestId('saved')).toHaveText('1');
});

test('the record form keeps focus inside and gives it back', async ({ page }) => {
  await open(page);
  // Safari does not focus a button on click, so focus it first
  await page.getByRole('button', { name: 'Edit first' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Name')).toBeFocused();
  for (let i = 0; i < 8; i++) await page.keyboard.press('Tab');
  expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await dialog.getByLabel('Budget').fill('-5');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByRole('alert')).toContainText('No negatives');
  await dialog.getByLabel('Budget').fill('555');
  await dialog.getByLabel('Name').fill('Zoe');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit first' })).toBeFocused();
  await expect(cell(page, 0, 1)).toContainText('Zoe');
});

test('a new record is added through the form', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Add one' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Newcomer');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.cg-viewport')).toHaveAttribute('aria-rowcount', '22');
});
