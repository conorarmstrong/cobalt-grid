import { expect, test } from '@playwright/test';
import { openDemo } from './helpers';

const tab = (page: import('@playwright/test').Page, name: string) => page.getByRole('tab', { name, exact: true });
const panelCell = (page: import('@playwright/test').Page, ri: number, ci: number) =>
  page.locator(`[role="tabpanel"]:not([aria-hidden="true"]) .cg-body .cg-row[data-ri="${ri}"] [data-ci="${ci}"]`);

test.describe('workbook', () => {
  test('a summary sheet follows an edit on another sheet', async ({ page }) => {
    await openDemo(page, 'workbook');
    await tab(page, 'Summary').click();
    await expect(panelCell(page, 0, 1)).toContainText('7,765');
    await expect(panelCell(page, 1, 1)).toContainText('25,900');
    await tab(page, 'Orders').click();
    await panelCell(page, 0, 1).dblclick();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('1120');
    await page.keyboard.press('Enter');
    await tab(page, 'Summary').click();
    await expect(panelCell(page, 0, 1)).toContainText('17,265');
  });

  test('renaming a sheet keeps formulas that point at it', async ({ page }) => {
    await openDemo(page, 'workbook');
    await tab(page, 'Orders').dblclick();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('Sales 2026');
    await page.keyboard.press('Enter');
    await expect(tab(page, 'Sales 2026')).toBeVisible();
    await tab(page, 'Summary').click();
    await expect(panelCell(page, 0, 1)).toContainText('7,765');
  });

  test('Ctrl+PageDown moves to the next sheet', async ({ page }) => {
    await openDemo(page, 'workbook');
    await panelCell(page, 0, 0).click();
    await page.keyboard.press('Control+PageDown');
    await expect(tab(page, 'Costs')).toHaveAttribute('aria-selected', 'true');
  });
});
