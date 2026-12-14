import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { serveElementPage } from './element-fixture';
import { S } from './element-selectors';

/**
 * The header slot host, the pinned areas and the find bar of the <cobalt-grid> element in a real browser. Build the bundle first:
 *   npm run build:packages
 */
const PAGE = path.join(process.cwd(), 'e2e/fixtures/element-header-parts.html');

async function open(page: Page): Promise<void> {
  await serveElementPage(page, '**/wc/**', readFileSync(PAGE));
  await page.goto('/wc/index.html');
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
  await page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri]`).first().waitFor();
}

const header = (page: Page, key: string) => page.locator(`cobalt-grid ${S.headerCell}[data-col-key="${key}"]`);

test.describe('element header slots, pinned areas and find', () => {
  test('the header draws the icon, the button, the title function and the filter function', async ({ page }) => {
    await open(page);
    const name = header(page, 'name');
    await expect(name.locator('.cg-header-icon')).toHaveText('*');
    await name.locator('.cg-header-tool').click();
    expect(await page.evaluate(() => (window as unknown as { clicks: string[] }).clicks)).toEqual(['name']);
    // The button is not a sort
    expect(await page.evaluate(() => window.grid.gridEngine.getState().sortModel)).toEqual([]);
    await expect(header(page, 'ref').locator('.cg-header-label b')).toHaveText('REF');
    await page.locator('cobalt-grid button.mine').click();
    await expect.poll(() => page.evaluate(() => window.grid.gridEngine.getState().filters.length)).toBe(1);
  });

  test('a pinned area held to a width scrolls inside it and its handle resizes and collapses it', async ({ page }) => {
    await open(page);
    // 320 of pinned columns, held to 200
    await expect.poll(async () => (await header(page, 'note').boundingBox())!.x - (await header(page, 'name').boundingBox())!.x).toBeLessThan(215);
    const splitter = page.locator('cobalt-grid .cg-pin-splitter').first();
    await expect(splitter).toHaveAttribute('aria-valuenow', '200');
    // The wheel sideways over the area moves its columns
    const before = (await header(page, 'city').boundingBox())!.x;
    const area = (await header(page, 'name').boundingBox())!;
    await page.mouse.move(area.x + 20, area.y + 10);
    await page.mouse.wheel(60, 0);
    await expect.poll(async () => (await header(page, 'city').boundingBox())!.x).toBeLessThan(before - 20);
    // A drag sets the width
    const box = (await splitter.boundingBox())!;
    await page.mouse.move(box.x + 3, box.y + 10);
    await page.mouse.down();
    await page.mouse.move(box.x + 3 - 80, box.y + 10, { steps: 6 });
    await page.mouse.up();
    await expect.poll(() => page.evaluate(() => window.grid.gridEngine.getPinnedAreas().left?.width)).toBeLessThan(150);
    expect(await page.evaluate(() => (window as unknown as { pins: unknown[] }).pins.length)).toBeGreaterThan(0);
    // A double click collapses it
    await page.locator('cobalt-grid .cg-pin-splitter').first().dblclick();
    await expect.poll(() => page.evaluate(() => window.grid.gridEngine.getPinnedAreas().left?.collapsed)).toBe(true);
  });

  test('Ctrl+F opens the find bar, marks matches and steps through them', async ({ page }) => {
    await open(page);
    await page.locator(`cobalt-grid ${S.body} ${S.cell}`).first().click();
    await page.keyboard.press('Control+f');
    const input = page.locator('cobalt-grid .cg-find-input');
    await expect(input).toBeFocused();
    await input.fill('Dublin');
    await expect(page.locator('cobalt-grid .cg-find-count')).toContainText('1 of 40');
    await expect(page.locator('cobalt-grid mark.cg-find-hit').first()).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('cobalt-grid .cg-find-count')).toContainText('2 of 40');
    await page.keyboard.press('Shift+Enter');
    await expect(page.locator('cobalt-grid .cg-find-count')).toContainText('1 of 40');
    await page.keyboard.press('Escape');
    await expect(page.locator('cobalt-grid .cg-find-bar')).toHaveCount(0);
    await expect(page.locator('cobalt-grid mark.cg-find-hit')).toHaveCount(0);
  });
});
