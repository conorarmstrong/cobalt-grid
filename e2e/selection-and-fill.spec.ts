import { expect, test, type Page } from '@playwright/test';

const ROW = '.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri]';

async function open(page: Page, query: string): Promise<void> {
  await page.goto(`/?${query}#/rows`);
  await page.locator(ROW).first().waitFor({ timeout: 90_000 });
}

const cellAt = (page: Page, ri: number, ci: number) => page.locator(`${ROW}[data-ri="${ri}"] [data-ci="${ci}"]`);
const text = async (page: Page, ri: number, ci: number) => (await cellAt(page, ri, ci).innerText()).trim();

test.describe('groups that select their rows', () => {
  test('a group checkbox selects every row under it, collapsed or not', async ({ page }) => {
    await open(page, 'v=groupselect&open=0');
    const groups = page.locator(`${ROW}.cg-row-group`);
    await expect(groups).toHaveCount(3);
    // The code behind the option loads on first use, so the boxes appear a moment after the grid
    const box = groups.nth(0).locator('input.cg-checkbox');
    await expect(box).toBeVisible();
    await box.click();
    await expect(box).toBeChecked();
    await expect(groups.nth(1).locator('input.cg-checkbox')).not.toBeChecked();
    // 14 of the 40 rows are in the first team, and they show as selected once it is opened
    await groups.nth(0).locator('.cg-group-overlay-inner').click();
    await expect(page.locator('.cg-row-selected:not(.cg-row-group)')).toHaveCount(14);
    await page.locator(`${ROW}:not(.cg-row-group)`).nth(2).locator('input.cg-checkbox').click();
    await expect(groups.nth(0).locator('input.cg-checkbox')).toHaveJSProperty('indeterminate', true);
  });
});

test.describe('fill', () => {
  test('double-clicking the fill handle fills down as far as the data beside it goes', async ({ page }) => {
    await open(page, 'v=fill');
    await cellAt(page, 0, 2).click();
    const first = await text(page, 0, 2);
    await page.locator(`${ROW}[data-ri="0"] [data-fill]`).dblclick();
    await expect.poll(() => text(page, 8, 2)).toBe(first);
    await page.keyboard.press('Control+z');
    await expect.poll(() => text(page, 8, 2)).not.toBe(first);
  });

  test('Ctrl+Shift+D fills up from the last row of the selection', async ({ page }) => {
    await open(page, 'v=fill');
    await cellAt(page, 4, 2).click();
    await cellAt(page, 1, 2).click({ modifiers: ['Shift'] });
    const bottom = await text(page, 4, 2);
    await page.keyboard.press('Control+Shift+D');
    await expect.poll(() => text(page, 1, 2)).toBe(bottom);
    await expect.poll(() => text(page, 3, 2)).toBe(bottom);
  });
});
