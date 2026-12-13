import { expect, test, type Page } from '@playwright/test';
import { cell } from './helpers';

async function open(page: Page, query = ''): Promise<void> {
  await page.goto(`/?${query}#/editing`);
  await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri]').first().waitFor({ timeout: 90_000 });
}

const editor = (page: Page) => page.locator('.cg-cell-editing .cg-cell-editor').first();

test('one click starts an edit with trigger=click', async ({ page }) => {
  await open(page, 'trigger=click');
  await cell(page, 1, 1).click();
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type('Zed');
  await page.keyboard.press('Enter');
  await expect(cell(page, 1, 1)).toHaveText('Zed');
});

test('trigger=secondClick waits for the second click, and keyboard ignores the mouse', async ({ page }) => {
  await open(page, 'trigger=secondClick');
  await cell(page, 1, 1).click();
  await expect(editor(page)).toHaveCount(0);
  await cell(page, 1, 1).click();
  await expect(editor(page)).toBeFocused();
  await open(page, 'trigger=keyboard');
  await cell(page, 1, 1).dblclick();
  await expect(editor(page)).toHaveCount(0);
  await page.keyboard.press('F2');
  await expect(editor(page)).toBeFocused();
});

test('clicking away cancels with blur=cancel and saves otherwise', async ({ page }) => {
  await open(page, 'blur=cancel');
  const before = await cell(page, 1, 1).innerText();
  await cell(page, 1, 1).dblclick();
  await page.keyboard.type('Gone');
  await cell(page, 4, 1).click();
  await expect(cell(page, 1, 1)).toHaveText(before);
  await open(page);
  await cell(page, 1, 1).dblclick();
  await page.keyboard.type('Kept');
  await cell(page, 4, 1).click();
  await expect(cell(page, 1, 1)).toHaveText('Kept');
});

test('Ctrl + Enter fills the selected cells', async ({ page }) => {
  await open(page, 'range=1');
  await cell(page, 1, 1).click();
  await cell(page, 3, 1).click({ modifiers: ['Shift'] });
  await page.keyboard.press('F2');
  await page.keyboard.type('Many');
  await page.keyboard.press('Control+Enter');
  for (const ri of [1, 2, 3]) await expect(cell(page, ri, 1)).toHaveText('Many');
  await page.keyboard.press('Control+z');
  await expect(cell(page, 2, 1)).not.toHaveText('Many');
});

for (const variant of [
  { name: 'left to right', query: '' },
  { name: 'right to left', query: '&dir=rtl' },
  { name: 'zoomed to 150%', query: '&zoom=1.5' },
]) {
  test(`large text and several values, ${variant.name}`, async ({ page }) => {
    await open(page, `extra=1${variant.query}`);
    // Columns 6, 7 and 8 are notes, level and tags
    await cell(page, 2, 6).scrollIntoViewIfNeeded();
    await cell(page, 2, 6).dblclick();
    const area = page.locator('.cg-editor-textarea');
    await expect(area).toBeFocused();
    const c = (await cell(page, 2, 6).boundingBox())!;
    const a = (await area.boundingBox())!;
    expect(a.y).toBeGreaterThanOrEqual(c.y + c.height - 1);
    await page.keyboard.press('Control+a');
    await page.keyboard.type('One');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('Two');
    await page.keyboard.press('Enter');
    await expect(area).toHaveCount(0);

    await cell(page, 2, 8).dblclick();
    const box = page.getByRole('combobox');
    await expect(box).toBeFocused();
    await expect(page.getByRole('option')).toHaveCount(5);
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    await page.keyboard.press('Enter');
    await expect(cell(page, 2, 8)).toHaveText('Platform, Design');
  });
}
