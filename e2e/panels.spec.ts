import { expect, test, type Page } from '@playwright/test';

async function open(page: Page, query = ''): Promise<void> {
  await page.goto(`/e2e-panels.html${query}`);
  await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri]').first().waitFor({ timeout: 90_000 });
}

// The tooltip listeners come with a lazy part, so a hover before it loads shows nothing. Hover again until it does.
async function hoverUntilTooltip(page: Page, cell: ReturnType<Page['locator']>): Promise<void> {
  await expect(async () => {
    await page.mouse.move(0, 0);
    await cell.hover();
    await expect(page.locator('.cg-tooltip')).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 15_000 });
}

// The side bar and its panel load lazily. Wait until they are drawn.
async function sideBarReady(page: Page): Promise<void> {
  await expect(page.locator('.cg-sidebar')).toBeVisible();
  await expect(page.locator('.cg-sidebar-tab').first()).toBeVisible();
}

test.describe('tooltips', () => {
  test('a cut-off cell shows one after the delay, and a fitting one does not', async ({ page }) => {
    await open(page);
    await hoverUntilTooltip(page, page.locator('.cg-cell[data-ci="0"]').first());
    await expect(page.locator('.cg-tooltip')).toContainText('A very long name');
    await page.locator('.cg-cell[data-ci="1"]').first().hover();
    await expect(page.locator('.cg-tooltip')).toHaveCount(0);
    // Holds for longer than the show delay, so a late tooltip would have appeared
    await expect(page.locator('.cg-tooltip')).toHaveCount(0, { timeout: 600 });
  });

  test('Escape hides it', async ({ page }) => {
    await open(page);
    await hoverUntilTooltip(page, page.locator('.cg-cell[data-ci="0"]').first());
    await page.keyboard.press('Escape');
    await expect(page.locator('.cg-tooltip')).toHaveCount(0);
  });
});

test.describe('full screen', () => {
  test('the grid fills the window and menus still open', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Full screen' }).click();
    const root = page.locator('.cg-root');
    await expect
      .poll(async () => (await root.boundingBox())!.width, { message: 'fills the window' })
      .toBeGreaterThan(1300);
    await page.getByRole('button', { name: 'Columns' }).first().click();
    await expect(page.locator('.cg-popover')).toBeVisible();
    await page.keyboard.press('Escape');
    // Some browsers take the same Escape to leave full screen, so the button may already be back
    await page.waitForTimeout(300);
    const exit = page.getByRole('button', { name: 'Exit full screen' });
    if ((await exit.count()) > 0) await exit.click();
    await expect.poll(async () => (await root.boundingBox())!.width).toBeLessThan(950);
  });
});

test.describe('side bar', () => {
  test('opens, narrows the rows, reorders by the buttons and closes with Escape', async ({ page }) => {
    await open(page);
    const view = page.locator('.cg-viewport');
    const wide = (await view.boundingBox())!.width;
    await sideBarReady(page);
    const tab = page.locator('.cg-sidebar-tab').first();
    await tab.click();
    await expect(page.locator('.cg-sidebar-panel')).toBeVisible();
    await expect.poll(async () => (await view.boundingBox())!.width).toBeLessThan(wide - 200);
    await page.getByRole('button', { name: 'Move down: Name' }).click();
    await expect(page.locator('.cg-header-cell').first()).toHaveAttribute('data-col-key', 'team');
    await page.locator('.cg-sidebar-panel input[type=search]').focus();
    await page.keyboard.press('Escape');
    await expect(page.locator('.cg-sidebar-panel')).toHaveCount(0);
    await expect(tab).toBeFocused();
    await expect.poll(async () => (await view.boundingBox())!.width).toBeGreaterThan(wide - 5);
  });

  test('a column is reordered by dragging in the panel', async ({ page }) => {
    await open(page, '?open=1');
    await sideBarReady(page);
    const rows = page.locator('.cg-tool-row');
    await expect(rows.nth(2)).toBeVisible();
    const box = (await rows.nth(2).boundingBox())!;
    const lastHeader = page.locator('.cg-header-cell').last();
    // A drag that WebKit drops early leaves the order as it was, so the same drag may be tried again
    await expect(async () => {
      await rows.nth(0).dragTo(rows.nth(2), { targetPosition: { x: 60, y: box.height * 0.75 } });
      await expect(lastHeader).toHaveAttribute('data-col-key', 'name', { timeout: 2000 });
    }).toPass({ timeout: 20_000 });
  });

  test('sits at the start edge on request, and in right to left', async ({ page }) => {
    await open(page, '?open=1&side=start');
    await sideBarReady(page);
    const bar = (await page.locator('.cg-sidebar').boundingBox())!;
    const view = (await page.locator('.cg-viewport').boundingBox())!;
    expect(bar.x).toBeLessThan(view.x);
    await open(page, '?open=1&dir=rtl');
    await sideBarReady(page);
    const bar2 = (await page.locator('.cg-sidebar').boundingBox())!;
    const view2 = (await page.locator('.cg-viewport').boundingBox())!;
    expect(bar2.x).toBeLessThan(view2.x);
  });
});

test.describe('saved layout', () => {
  test('a hidden column stays hidden after a reload', async ({ page }) => {
    await open(page, '?persist=e2e-panels-layout');
    await page.evaluate(() => localStorage.removeItem('e2e-panels-layout'));
    await page.locator('.cg-sidebar-tab').first().click();
    await page.locator('.cg-tool-row input[type=checkbox]').nth(1).uncheck();
    await expect(page.locator('.cg-header-cell[data-col-key="team"]')).toHaveCount(0);
    // The saved layout always names team in its column order, so wait for it among the hidden columns
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('e2e-panels-layout')))
      .toMatch(/"hiddenColumns":\[[^\]]*"team"/);
    await page.reload();
    await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri]').first().waitFor({ timeout: 90_000 });
    await expect(page.locator('.cg-header-cell[data-col-key="team"]')).toHaveCount(0);
  });
});
