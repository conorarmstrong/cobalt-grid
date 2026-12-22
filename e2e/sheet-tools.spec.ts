import { expect, test, type Page } from '@playwright/test';
import { cell } from './helpers';

async function open(page: Page, query = ''): Promise<void> {
  await page.goto(`/e2e-sheet.html${query}`);
  await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri]').first().waitFor({ timeout: 90_000 });
}

for (const variant of [
  { name: 'left to right', query: '' },
  { name: 'right to left', query: '?dir=rtl' },
  { name: 'zoomed to 150%', query: '?zoom=1.5' },
  { name: 'zoomed to 50%', query: '?zoom=0.5' },
]) {
  test.describe(`formula help, ${variant.name}`, () => {
    test('outlines the cells a formula names, over those cells', async ({ page }) => {
      await open(page, variant.query);
      await cell(page, 0, 2).dblclick();
      await page.keyboard.type('=A1+B2');
      const boxes = page.locator('.cg-ref-box');
      await expect(boxes).toHaveCount(2);
      const first = (await boxes.nth(0).boundingBox())!;
      const a1 = (await cell(page, 0, 0).boundingBox())!;
      expect(Math.abs(first.x - a1.x)).toBeLessThan(3);
      expect(Math.abs(first.y - a1.y)).toBeLessThan(3);
      expect(Math.abs(first.width - a1.width)).toBeLessThan(3);
    });

    test('a click on a cell goes into the formula, and a drag makes a range', async ({ page }) => {
      await open(page, variant.query);
      await cell(page, 0, 2).dblclick();
      await page.keyboard.type('=SUM(');
      const from = (await cell(page, 1, 1).boundingBox())!;
      const to = (await cell(page, 3, 1).boundingBox())!;
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 4 });
      await page.mouse.up();
      const editor = page.locator('.cg-cell-editor');
      await expect(editor).toHaveValue('=SUM(B2:B4');
      await page.keyboard.type(')');
      await page.keyboard.press('Enter');
      await expect(cell(page, 0, 2)).toContainText('90');
    });

    test('suggests functions under the editor and completes with the keyboard', async ({ page }) => {
      await open(page, variant.query);
      await cell(page, 0, 2).dblclick();
      await page.keyboard.type('=AVER');
      const list = page.getByRole('listbox');
      await expect(list).toBeVisible();
      await expect(page.getByRole('option').first()).toHaveText('AVERAGE');
      const box = (await list.boundingBox())!;
      const edit = (await page.locator('.cg-cell-editor').boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(edit.y + edit.height - 1);
      await page.keyboard.press('Enter');
      await expect(page.locator('.cg-cell-editor')).toHaveValue('=AVERAGE(');
      await expect(page.locator('.cg-formula-hint')).toContainText('AVERAGE(number1');
    });

    test('a named range works in a formula', async ({ page }) => {
      await open(page, variant.query);
      await cell(page, 0, 2).dblclick();
      await page.keyboard.type('=SUM(Totals)');
      await page.keyboard.press('Enter');
      await expect(cell(page, 0, 2)).toContainText('150');
    });
  });
}

test.describe('notes, merges and rules', () => {
  test('adds a note with the keyboard and marks the cell', async ({ page }) => {
    await open(page);
    await cell(page, 1, 1).click();
    await page.keyboard.press('Shift+F2');
    const box = page.getByRole('dialog').locator('textarea').or(page.locator('textarea.cg-note-text'));
    await expect(box).toBeFocused();
    await page.keyboard.type('Check the total');
    await page.keyboard.press('Control+Enter');
    await expect(cell(page, 1, 1)).toHaveClass(/cg-cell-note/);
    await expect(cell(page, 1, 1)).toHaveAttribute('aria-description', 'Check the total');
  });

  test('merges the selected cells from the menu', async ({ page }) => {
    await open(page);
    const a = cell(page, 0, 0);
    const b = cell(page, 1, 1);
    await a.click();
    await b.click({ modifiers: ['Shift'] });
    await b.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Merge cells' }).click();
    await expect(cell(page, 0, 1)).toHaveCount(0);
    const merged = (await cell(page, 0, 0).boundingBox())!;
    expect(merged.width).toBeGreaterThan(270);
    expect(merged.height).toBeGreaterThan(55);
  });

  test('styles cells with a rule from the panel', async ({ page }) => {
    await open(page);
    await cell(page, 0, 1).click();
    await cell(page, 0, 1).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Conditional formatting' }).click();
    await page.locator('.cg-sheet-form input').first().fill('100');
    await page.getByRole('button', { name: 'Add rule' }).click();
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(cell(page, 10, 1)).toHaveCSS('background-color', 'rgb(255, 199, 206)');
    await expect(cell(page, 2, 1)).not.toHaveCSS('background-color', 'rgb(255, 199, 206)');
  });
});

test('formats cells from the toolbar and undoes it', async ({ page }) => {
  await open(page, '?format');
  const cell = page.locator('.cg-body [data-ri="0"] [data-ci="0"]');
  await cell.click();
  await page.getByRole('button', { name: 'Fill colour' }).click();
  await page.getByRole('button', { name: 'Yellow' }).click();
  await expect(cell).toHaveCSS('background-color', 'rgb(255, 255, 0)');
  await expect(cell).toHaveCSS('color', 'rgb(0, 0, 0)');
  await cell.click();
  await page.keyboard.press('ControlOrMeta+b');
  await expect(cell).toHaveCSS('font-weight', '700');
  await expect(page.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(cell).not.toHaveCSS('background-color', 'rgb(255, 255, 0)');
  await page.getByLabel('Number format').selectOption('percent');
  await expect(cell).toHaveText('100.00%');
});
