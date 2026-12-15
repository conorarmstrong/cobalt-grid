import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { serveElementPage } from './element-fixture';

/**
 * The plain-language filter box of the <cobalt-grid> element in a real browser: the built-in reader, a model that answers, one that is
 * refused, the chips, Undo, and the keyboard path. Build the bundle first:
 *   npm run build:packages
 */
const PAGE = path.join(process.cwd(), 'e2e/fixtures/element-plain-language.html');

async function open(page: Page, query = ''): Promise<void> {
  await serveElementPage(page, '**/wc/**', readFileSync(PAGE));
  await page.goto(`/wc/index.html${query}`);
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
  await expect(page.locator('cobalt-grid form.cg-ask input')).toBeVisible();
}
const input = (page: Page): Locator => page.locator('cobalt-grid form.cg-ask input');
const note = (page: Page): Locator => page.locator('cobalt-grid .cg-ask-note');
const chips = (page: Page) => page.locator('cobalt-grid .cg-ask-chip').allTextContents();
const names = (page: Page) =>
  page.evaluate(() =>
    (document.querySelector('cobalt-grid') as unknown as { gridEngine: { getState(): { visibleRows: Array<{ data: { name: string } }> } } }).gridEngine
      .getState()
      .visibleRows.map((r) => r.data.name)
      .sort()
  );
const clear = (page: Page) => page.evaluate(() => (document.querySelector('cobalt-grid') as unknown as { gridEngine: { clearFilters(): void } }).gridEngine.clearFilters());
async function ask(page: Page, text: string): Promise<void> {
  await input(page).fill(text);
  await input(page).press('Enter');
  await expect(note(page)).not.toHaveText('');
  await expect(note(page)).not.toHaveText(/working/i);
}

test.describe('element plain-language filter', () => {
  test('the built-in reader reads values, numbers and dates, shows chips, and Undo puts the grid back', async ({ page }) => {
    await open(page);
    await ask(page, 'EMEA deals with revenue over 100k');
    await expect(note(page)).toContainText('Applied');
    expect(await names(page)).toEqual(['Alpha', 'Gamma']);
    expect(await chips(page)).toEqual(['Region is EMEA', 'Revenue over 100k']);
    // Undo by keyboard: the button is the next stop after the Ask button
    const undo = page.locator('cobalt-grid form.cg-ask button', { hasText: 'Undo' });
    await undo.focus();
    await page.keyboard.press('Enter');
    expect(await names(page)).toHaveLength(6);
    expect(await chips(page)).toEqual([]);
  });

  test('reads dates, ranges, negation and or across columns', async ({ page }) => {
    await open(page);
    await ask(page, 'due date in March 2024');
    expect(await names(page)).toEqual(['Alpha', 'Beta']);
    await clear(page);
    await ask(page, 'revenue between 40k and 80k and region is not EMEA');
    expect(await names(page)).toEqual(['Beta', 'Epsilon']);
    await clear(page);
    await ask(page, 'region is APAC or revenue over 200k');
    expect(await names(page)).toEqual(['Delta', 'Gamma']);
    expect(await chips(page)).toEqual(['Region is APAC', 'or Revenue over 200k']);
  });

  test('a model that answers is used, and it is sent the columns and no rows', async ({ page }) => {
    await open(page, '?hook=good');
    await ask(page, 'the Asian ones');
    expect(await names(page)).toEqual(['Delta']);
    expect(await chips(page)).toEqual(['Region = APAC']);
    const asked = await page.evaluate(() => (window as unknown as { asked: Array<{ text: string; schema: string }> }).asked);
    expect(asked).toHaveLength(1);
    expect(asked[0].text).toBe('the Asian ones');
    expect(asked[0].schema).toContain('"key":"revenue"');
    for (const secret of ['Alpha', 'EMEA', '120000']) expect(asked[0].schema).not.toContain(secret);
  });

  test('an answer that names a column the grid lacks is refused and the reader answers', async ({ page }) => {
    await open(page, '?hook=bad');
    await ask(page, 'revenue over 100k');
    expect(await names(page)).toEqual(['Alpha', 'Gamma']);
    const filters = await page.evaluate(() => (document.querySelector('cobalt-grid') as unknown as { gridEngine: { getState(): { filters: Array<{ colKey: string }> } } }).gridEngine.getState().filters.map((f) => f.colKey));
    expect(filters).toEqual(['revenue']);
  });

  test('works from the keyboard alone and the status is announced', async ({ page }) => {
    await open(page);
    await input(page).focus();
    await page.keyboard.type('not APAC');
    await page.keyboard.press('Enter');
    await expect(note(page)).toContainText('Applied');
    await expect(note(page)).toHaveAttribute('role', 'status');
    await expect(page.locator('cobalt-grid .cg-ask-chips')).toHaveAttribute('aria-hidden', 'true');
    expect(await names(page)).toEqual(['Alpha', 'Beta', 'Epsilon', 'Gamma', 'Zeta']);
  });

  test('draws right to left', async ({ page }) => {
    await open(page, '?dir=rtl');
    await ask(page, 'revenue over 100k');
    expect(await chips(page)).toEqual(['Revenue over 100k']);
    const box = await page.locator('cobalt-grid .cg-ask-chip').first().boundingBox();
    expect(box && box.width > 0).toBe(true);
  });
});
