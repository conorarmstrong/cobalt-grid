import { expect, test, type Page } from '@playwright/test';
import { cell, header, openDemo, textOf, viewport } from './helpers';

const ARR = 4;

async function openColumnMenu(page: Page, key: string): Promise<void> {
  await header(page, key).hover();
  await header(page, key).locator('.cg-header-menu-btn').click();
  await expect(page.locator('.cg-popover')).toBeVisible();
}

const rowCount = async (page: Page) => Number(await viewport(page).getAttribute('aria-rowcount')) - 1;

test.describe('column menu', () => {
  test.beforeEach(async ({ page }) => {
    await openDemo(page, '');
  });

  test('opens from the header button and closes on Escape', async ({ page }) => {
    await openColumnMenu(page, 'arr');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.cg-popover')).toHaveCount(0);
  });

  test('moves focus to the first item when it opens', async ({ page }) => {
    await openColumnMenu(page, 'arr');
    await expect(page.getByRole('menuitem').first()).toBeFocused();
  });

  test('opens on right click of a header', async ({ page }) => {
    await header(page, 'owner').click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Sort ascending' })).toBeVisible();
  });

  test('arrow keys move through the items and wrap', async ({ page }) => {
    await openColumnMenu(page, 'arr');
    const items = page.getByRole('menuitem');
    const count = await items.count();
    await page.keyboard.press('ArrowUp');
    await expect(items.nth(count - 1)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(items.first()).toBeFocused();
    await page.keyboard.press('End');
    await expect(items.nth(count - 1)).toBeFocused();
    await page.keyboard.press('Home');
    await expect(items.first()).toBeFocused();
  });

  test('sort ascending and descending reorder the rows', async ({ page }) => {
    await openColumnMenu(page, 'arr');
    await page.getByRole('menuitem', { name: 'Sort ascending' }).click();
    await expect(header(page, 'arr')).toHaveAttribute('aria-sort', 'ascending');
    const parse = (t: string) => Number(t.replace(/[^0-9.-]/g, ''));
    const first = parse(await textOf(page, 0, ARR));
    const second = parse(await textOf(page, 1, ARR));
    expect(first).toBeLessThanOrEqual(second);

    await openColumnMenu(page, 'arr');
    await page.getByRole('menuitem', { name: 'Sort descending' }).click();
    await expect(header(page, 'arr')).toHaveAttribute('aria-sort', 'descending');
    expect(parse(await textOf(page, 0, ARR))).toBeGreaterThanOrEqual(parse(await textOf(page, 1, ARR)));
  });

  test('clicking a header cycles ascending, descending and off, and announces it', async ({ page }) => {
    const h = header(page, 'owner');
    await h.click();
    await expect(h).toHaveAttribute('aria-sort', 'ascending');
    await expect(page.locator('[aria-live="polite"]:not([data-remote-cursor-announcer])')).toContainText('Sorted by Owner');
    await h.click();
    await expect(h).toHaveAttribute('aria-sort', 'descending');
    await h.click();
    await expect(h).toHaveAttribute('aria-sort', 'none');
    await expect(page.locator('[aria-live="polite"]:not([data-remote-cursor-announcer])')).toContainText('Sort cleared');
  });

  test('hide column removes it from the grid', async ({ page }) => {
    await openColumnMenu(page, 'owner');
    await page.getByRole('menuitem', { name: 'Hide column' }).click();
    await expect(header(page, 'owner')).toHaveCount(0);
  });

  test('group by column adds a group row', async ({ page }) => {
    await openColumnMenu(page, 'region');
    await page.getByRole('menuitem', { name: /^Group by/ }).click();
    await expect(page.locator('.cg-row-group').first()).toBeVisible();
    await expect(page.locator('.cg-group-panel .cg-chip')).toHaveCount(1);
  });

  test('the cell context menu opens on right click and lists Copy', async ({ page }) => {
    await cell(page, 2, 3).click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: /^Copy(?! with)/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.cg-popover')).toHaveCount(0);
  });

  test('the cell context menu focuses its first item and returns focus to the grid', async ({ page }) => {
    await cell(page, 2, 3).click({ button: 'right' });
    await expect(page.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('.cg-popover')).toHaveCount(0);
    await expect(viewport(page)).toBeFocused();
  });

  test('Tab closes the column menu and focus returns to the grid', async ({ page }) => {
    await openColumnMenu(page, 'arr');
    await expect(page.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('.cg-popover')).toHaveCount(0);
    await expect(viewport(page)).toBeFocused();
  });

  test('type-ahead moves to the matching item', async ({ page }) => {
    await openColumnMenu(page, 'arr');
    await page.keyboard.press('h');
    await expect(page.getByRole('menuitem', { name: /^Hide/ })).toBeFocused();
  });
});

test.describe('toolbar popovers', () => {
  test.beforeEach(async ({ page }) => {
    await openDemo(page, '');
  });

  test('the export menu focuses its first item and returns focus to the button', async ({ page }) => {
    const btn = page.getByRole('button', { name: 'Export' });
    await btn.click();
    await expect(page.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(page.getByRole('menuitem').last()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('.cg-popover')).toHaveCount(0);
    await expect(btn).toBeFocused();
  });

  test('the columns panel focuses its search box and Escape returns focus to the button', async ({ page }) => {
    const btn = page.getByRole('button', { name: /^Columns/ });
    await btn.click();
    await expect(page.getByLabel('Search columns')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('.cg-popover')).toHaveCount(0);
    await expect(btn).toBeFocused();
  });
});

test.describe('filters', () => {
  test.beforeEach(async ({ page }) => {
    await openDemo(page, '');
  });

  test('a floating filter with quick syntax narrows the rows and announces the count', async ({ page }) => {
    const total = await rowCount(page);
    await page.getByLabel('Filter ARR').fill('>200000');
    await expect.poll(() => rowCount(page)).toBeLessThan(total);
    const n = await rowCount(page);
    expect(n).toBeGreaterThan(0);
    await expect(page.locator('[aria-live="polite"]:not([data-remote-cursor-announcer])')).toContainText(`${n} rows shown`);
    for (let ri = 0; ri < Math.min(n, 5); ri++) {
      expect(Number((await textOf(page, ri, ARR)).replace(/[^0-9.-]/g, ''))).toBeGreaterThan(200000);
    }
  });

  test('a floating text filter matches as you type and clears', async ({ page }) => {
    const total = await rowCount(page);
    await page.getByLabel('Filter Owner').fill('priya');
    await expect.poll(() => rowCount(page)).toBeLessThan(total);
    for (let ri = 0; ri < Math.min(await rowCount(page), 5); ri++) {
      expect(await textOf(page, ri, 3)).toBe('Priya Nair');
    }
    await page.getByLabel('Filter Owner').fill('');
    await expect.poll(() => rowCount(page)).toBe(total);
  });

  test('the column filter panel applies a condition and Clear removes it', async ({ page }) => {
    const total = await rowCount(page);
    await openColumnMenu(page, 'arr');
    await page.locator('.cg-popover').getByRole('tab', { name: 'Filter', exact: true }).click();
    await page.getByRole('tab', { name: 'Condition' }).click();
    await page.locator('.cg-filter-condition select').selectOption({ label: 'Greater than' });
    await page.locator('.cg-popover input[type="number"]').fill('300000');
    await expect.poll(() => rowCount(page)).toBeLessThan(total);
    await expect(header(page, 'arr').locator('.cg-header-btn-active')).toBeVisible();

    // The open menu can cover the funnel icon, so it is closed first
    await page.keyboard.press('Escape');
    await expect(page.locator('.cg-popover')).toHaveCount(0);
    // The funnel icon opens the menu on its filter tab, where Clear lives
    await header(page, 'arr').locator('.cg-header-btn-active').click();
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await expect.poll(() => rowCount(page)).toBe(total);
  });

  test('set filter by value keeps only the ticked values', async ({ page }) => {
    const total = await rowCount(page);
    await openColumnMenu(page, 'region');
    await page.locator('.cg-popover').getByRole('tab', { name: 'Filter', exact: true }).click();
    await page.getByRole('tab', { name: 'Values' }).click();
    const boxes = page.locator('.cg-filter-values input[type="checkbox"]');
    await expect(boxes.first()).toBeVisible();
    // Untick the first value
    const label = await boxes.first().locator('xpath=ancestor::label[1]').innerText();
    await boxes.first().uncheck();
    await expect.poll(() => rowCount(page)).toBeLessThan(total);
    for (let ri = 0; ri < Math.min(await rowCount(page), 8); ri++) {
      expect(await textOf(page, ri, 2)).not.toBe(label.trim());
    }
  });

  test('quick search in the toolbar filters rows', async ({ page }) => {
    const total = await rowCount(page);
    await page.getByRole('searchbox').fill('Harbor');
    await expect.poll(() => rowCount(page)).toBeLessThan(total);
    expect(await textOf(page, 0, 0)).toContain('Harbor');
  });
});
