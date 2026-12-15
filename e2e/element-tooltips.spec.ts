import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { serveElementPage } from './element-fixture';
import { S } from './element-selectors';

/**
 * The `tooltips` option of the <cobalt-grid> element in a real browser: WCAG 1.4.13 for cell and header tooltips. Build the bundle first:
 *   npm run build:packages
 */
const PAGE = path.join(process.cwd(), 'e2e/fixtures/element-tooltips.html');

async function open(page: Page, tooltips?: 'fast' | 'attr'): Promise<void> {
  await serveElementPage(page, '**/wc/**', readFileSync(PAGE));
  await page.goto(`/wc/index.html${tooltips ? `?tooltips=${tooltips}` : ''}`);
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
  await page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri]`).first().waitFor();
  // The tooltips part loads after the first draw
  if (tooltips) await expect.poll(() => page.evaluate(() => /cg-el-tip/.test(Array.from(document.querySelector('cobalt-grid')!.shadowRoot!.adoptedStyleSheets).map((s) => Array.from(s.cssRules).map((r) => r.cssText).join('')).join('') + Array.from(document.querySelector('cobalt-grid')!.shadowRoot!.querySelectorAll('style')).map((s) => s.textContent).join('')))).toBe(true);
}

const header = (page: Page, key: string) => page.locator(`cobalt-grid ${S.headerCell}[data-col-key="${key}"]`);
const cell = (page: Page, row: number, col: number) => page.locator(`cobalt-grid ${S.row}[data-ri="${row}"] ${S.cell}`).nth(col);
const tip = (page: Page) => page.locator('cobalt-grid .cg-el-tip');
const focusInShadow = (page: Page) => page.evaluate(() => document.querySelector('cobalt-grid')!.shadowRoot!.activeElement?.className ?? '');

test.describe('element tooltips', () => {
  test('off, the browser title stays on cells and headers and nothing is drawn', async ({ page }) => {
    await open(page);
    await expect(cell(page, 0, 0)).toHaveAttribute('title', 'Item called Item 1');
    await expect(header(page, 'name')).toHaveAttribute('title', 'The name of the item');
    await cell(page, 0, 0).hover();
    await page.waitForTimeout(700);
    await expect(tip(page)).toHaveCount(0);
    await expect(cell(page, 0, 0)).toHaveAttribute('title', 'Item called Item 1');
  });

  test('on hover a cell shows its tooltip, holds the title back, names it with aria-describedby and puts the title back', async ({ page }) => {
    await open(page, 'fast');
    const target = cell(page, 0, 0);
    await target.hover();
    await expect(tip(page)).toHaveText('Item called Item 1');
    await expect(tip(page)).toHaveAttribute('role', 'tooltip');
    await expect(target).not.toHaveAttribute('title', /.+/);
    const id = await tip(page).getAttribute('id');
    await expect(target).toHaveAttribute('aria-describedby', id!);
    await page.mouse.move(5, 5);
    await expect(tip(page)).toHaveCount(0);
    await expect(target).toHaveAttribute('title', 'Item called Item 1');
    await expect(target).not.toHaveAttribute('aria-describedby', /.+/);
  });

  test('on hover a header shows its headerTooltip', async ({ page }) => {
    await open(page, 'fast');
    await header(page, 'city').hover();
    await expect(tip(page)).toHaveText('Where it is kept');
    await expect(header(page, 'city')).toHaveAttribute('aria-describedby', (await tip(page).getAttribute('id'))!);
  });

  test('the enable-tooltips attribute turns it on, after the default delay', async ({ page }) => {
    await open(page, 'attr');
    await cell(page, 0, 1).hover();
    await page.waitForTimeout(150);
    await expect(tip(page)).toHaveCount(0);
    await expect(tip(page)).toHaveText('Kept in Cork');
  });

  test('hoverable: the tooltip stays while the pointer is on it, and goes when the pointer leaves it', async ({ page }) => {
    await open(page, 'fast');
    await cell(page, 0, 0).hover();
    await expect(tip(page)).toBeVisible();
    await tip(page).hover();
    await page.waitForTimeout(500);
    await expect(tip(page)).toBeVisible();
    await page.mouse.move(5, 5);
    await expect(tip(page)).toHaveCount(0);
  });

  test('the tooltip shows for the active cell with the keyboard, moves with it, and Escape hides it with the focus kept', async ({ page }) => {
    await open(page, 'fast');
    // A click puts the grid in focus and hides a tooltip, so the keys that follow do the work. The mouse is out of the way.
    await cell(page, 0, 0).click();
    await page.mouse.move(690, 500);
    await page.keyboard.press('ArrowRight');
    await expect(tip(page)).toHaveText('Kept in Cork');
    await expect(cell(page, 0, 1)).toHaveAttribute('aria-describedby', (await tip(page).getAttribute('id'))!);
    const focus = await focusInShadow(page);
    await page.keyboard.press('Escape');
    await expect(tip(page)).toHaveCount(0);
    // Focus stays on the grid and the active cell has not moved
    expect(await focusInShadow(page)).toBe(focus);
    await expect(cell(page, 0, 1)).toHaveClass(/cg-cell-active/);
    await page.waitForTimeout(300);
    await expect(tip(page)).toHaveCount(0);
    // The next cell shows again
    await page.keyboard.press('ArrowDown');
    await expect(tip(page)).toHaveText('Kept in Dublin');
    await page.keyboard.press('ArrowLeft');
    await expect(tip(page)).toHaveText('Item called Item 2');
  });

  test('a cell with no tooltip text shows none when it becomes active, and the last tooltip goes', async ({ page }) => {
    await open(page, 'fast');
    await cell(page, 0, 0).click();
    await page.mouse.move(690, 500);
    await page.keyboard.press('ArrowRight');
    await expect(tip(page)).toHaveText('Kept in Cork');
    await page.keyboard.press('ArrowRight');
    await expect(tip(page)).toHaveCount(0);
    await expect(cell(page, 0, 1)).not.toHaveAttribute('aria-describedby', /.+/);
    await expect(cell(page, 0, 1)).toHaveAttribute('title', 'Kept in Cork');
  });

  test('a tooltip goes when the focus leaves the grid', async ({ page }) => {
    await open(page, 'fast');
    await cell(page, 0, 0).click();
    await page.mouse.move(690, 500);
    await page.keyboard.press('ArrowRight');
    await expect(tip(page)).toBeVisible();
    await page.evaluate(() => (document.querySelector('cobalt-grid')!.shadowRoot!.activeElement as HTMLElement).blur());
    await expect(tip(page)).toHaveCount(0);
  });

  test('the active header shows its tooltip with the keyboard and names it', async ({ page }) => {
    await open(page, 'fast');
    await cell(page, 0, 0).click();
    await page.mouse.move(690, 500);
    await page.keyboard.press('ArrowUp');
    await expect(tip(page)).toHaveText('The name of the item');
    await expect(header(page, 'name')).toHaveAttribute('aria-describedby', (await tip(page).getAttribute('id'))!);
    await page.keyboard.press('ArrowRight');
    await expect(tip(page)).toHaveText('Where it is kept');
    await expect(header(page, 'name')).not.toHaveAttribute('aria-describedby', /.+/);
  });
});
