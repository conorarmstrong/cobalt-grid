import { expect, test, type Page } from '@playwright/test';
import { cell } from './helpers';

async function open(page: Page, query = ''): Promise<void> {
  await page.goto(`/${query}#/editing`);
  await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri]').first().waitFor({ timeout: 90_000 });
}

const combo = (page: Page) => page.getByRole('combobox');

for (const variant of [
  { name: 'left to right', query: '' },
  { name: 'right to left', query: '?dir=rtl' },
  { name: 'zoomed to 150%', query: '?zoom=1.5' },
  { name: 'zoomed to 50%', query: '?zoom=0.5' },
]) {
  test.describe(`searchable drop-down, ${variant.name}`, () => {
    test('the list opens beside the cell, outside the grid', async ({ page }) => {
      await open(page, variant.query);
      await cell(page, 2, 2).dblclick();
      await expect(combo(page)).toBeFocused();
      const list = page.getByRole('listbox');
      await expect(list).toBeVisible();
      const c = (await cell(page, 2, 2).boundingBox())!;
      const l = (await list.locator('xpath=..').boundingBox())!;
      // Below the cell, lined up with its start edge
      expect(l.y).toBeGreaterThanOrEqual(c.y + c.height - 1);
      expect(l.y).toBeLessThan(c.y + c.height + 12);
      const rtl = variant.query.includes('rtl');
      expect(Math.abs(rtl ? l.x + l.width - (c.x + c.width) : l.x - c.x)).toBeLessThan(6);
      expect(await list.evaluate((el) => !!el.closest('.cg-viewport'))).toBe(false);
      await page.keyboard.type('fin');
      await expect(page.getByRole('option')).toHaveCount(1);
      await page.keyboard.press('Enter');
      await expect(cell(page, 2, 2)).toContainText('Finance');
      await expect(list).toHaveCount(0);
    });

    test('follows the cell when the grid scrolls', async ({ page }) => {
      await open(page, variant.query);
      await cell(page, 2, 2).dblclick();
      const list = page.getByRole('listbox').locator('xpath=..');
      const before = (await list.boundingBox())!;
      await page.locator('.cg-viewport').first().evaluate((el) => (el.scrollTop += 20));
      await expect.poll(async () => Math.round((await list.boundingBox())!.y)).toBeLessThan(Math.round(before.y));
    });
  });
}

test('remote options load as you type and Escape cancels', async ({ page }) => {
  await open(page);
  await cell(page, 1, 3).dblclick();
  await expect(page.getByRole('option')).toHaveCount(5);
  await page.keyboard.type('des');
  await expect(page.getByRole('option')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(combo(page)).toHaveCount(0);
  await expect(cell(page, 1, 3)).not.toContainText('Design2');
});

test('invalid edits in block mode keep the editor open', async ({ page }) => {
  await open(page, '?invalid=block');
  await cell(page, 0, 4).dblclick();
  const input = page.locator('.cg-cell-editor');
  await input.fill('-5');
  await page.keyboard.press('Enter');
  await expect(input).toBeVisible();
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('.cg-notice-text')).toHaveText('The budget cannot be negative');
  await input.fill('2k');
  await page.keyboard.press('Enter');
  await expect(input).toHaveCount(0);
  await expect(cell(page, 0, 4)).toContainText('2,000');
});

test('row editing saves everything on Enter', async ({ page }) => {
  await open(page, '?mode=row');
  await cell(page, 0, 1).dblclick();
  await expect(page.locator('.cg-cell-editor, .cg-cell-editor-check')).toHaveCount(5);
  await page.locator('.cg-cell-editor').first().fill('Zed');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.type('9');
  await page.keyboard.press('Enter');
  await expect(page.locator('.cg-cell-editor')).toHaveCount(0);
  await expect(cell(page, 0, 1)).toHaveText('Zed');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await expect(cell(page, 0, 1)).toHaveText('Layla');
});
