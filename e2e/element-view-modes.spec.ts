import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { serveElementPage } from './element-fixture';
import { S } from './element-selectors';

/**
 * The view modes, the chat and the property grid of the <cobalt-grid> element in a real browser. Build the bundle first:
 *   npm run build:packages
 */
const PAGE = path.join(process.cwd(), 'e2e/fixtures/element-view-modes.html');

async function open(page: Page, mode: string): Promise<void> {
  await serveElementPage(page, '**/wc/**', readFileSync(PAGE));
  await page.goto(`/wc/index.html?mode=${mode}`);
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
}
const raf = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
const drawn = (page: Page) => page.evaluate(() => [...document.querySelector('cobalt-grid')!.shadowRoot!.querySelectorAll('.cg-body [data-ri]')].map((r) => Number((r as HTMLElement).dataset.ri)));

test.describe('element page scroll', () => {
  test('the page scrolls the grid, the header stays under the top of the window, and only the rows in view are drawn', async ({ page }) => {
    await open(page, 'page');
    await page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri]`).first().waitFor();
    // As tall as all its rows: 300 rows of 30 pixels, and a header
    const box = (await page.locator('cobalt-grid').boundingBox())!;
    expect(box.height).toBeGreaterThan(9000);
    expect((await drawn(page)).length).toBeLessThan(60);
    await page.evaluate(() => window.scrollTo(0, 3000));
    await raf(page);
    await expect.poll(async () => (await drawn(page)).includes(100)).toBe(true);
    expect(await drawn(page)).not.toContain(0);
    // The header is in the window, at its top
    const head = (await page.locator(`cobalt-grid ${S.header}`).boundingBox())!;
    expect(head.y).toBeGreaterThanOrEqual(-1);
    expect(head.y).toBeLessThan(10);
    // The keyboard follows: End moves to the last row and the window goes to it
    await page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri="100"] ${S.cell}`).first().click();
    await page.keyboard.press('Control+End');
    await expect.poll(async () => (await drawn(page)).includes(299)).toBe(true);
  });
});

test.describe('element card view', () => {
  test('a narrow grid shows cards that sort, select by keyboard and draw only the ones in view', async ({ page }) => {
    await open(page, 'cards');
    const cards = page.locator('cobalt-grid .cg-card');
    await expect(cards.first()).toBeVisible();
    // WebKit sizes the list a frame after the first cards are drawn
    await expect.poll(() => cards.count()).toBeLessThan(40);
    await expect(page.locator('cobalt-grid .cg-card-title').first()).toHaveText('name 0');
    await page.locator('cobalt-grid .cg-cards-sort').selectOption('qty');
    await page.locator('cobalt-grid .cg-cards-dir').click();
    await expect(page.locator('cobalt-grid .cg-card-title').first()).toHaveText('name 299');
    // Keys
    await cards.first().focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(cards.nth(1)).toHaveAttribute('aria-selected', 'true');
    expect(await page.evaluate(() => (window as unknown as { grid: { gridEngine: { getState(): { selectedRowIds: Set<unknown> } } } }).grid.gridEngine.getState().selectedRowIds.size)).toBe(1);
    // Scroll: later cards are drawn and the first are not
    await page.locator('cobalt-grid .cg-cards-list').evaluate((el) => void (el.scrollTop = 20000));
    await expect.poll(() => cards.evaluateAll((all) => Math.min(...all.map((c) => Number((c as HTMLElement).dataset.card))))).toBeGreaterThan(100);
    await expect(page.locator('cobalt-grid .cg-card[data-card="0"]')).toHaveCount(0);
    expect(await cards.count()).toBeLessThan(40);
    // Wide again: the table is back
    await page.evaluate(() => void (document.getElementById('narrow')!.style.width = '900px'));
    await expect(page.locator('cobalt-grid .cg-cards')).toHaveCount(0);
    await expect(page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri]`).first()).toBeVisible();
  });
});

test.describe('element aligned grids', () => {
  test('two grids scroll sideways together and share a column width', async ({ page }) => {
    await open(page, 'aligned');
    const a = page.locator(`#a ${S.viewport}`);
    const b = page.locator(`#b ${S.viewport}`);
    await a.evaluate((el) => void (el.scrollLeft = 260));
    await expect.poll(() => b.evaluate((el) => el.scrollLeft)).toBeGreaterThan(200);
    await b.evaluate((el) => void (el.scrollLeft = 40));
    await expect.poll(() => a.evaluate((el) => el.scrollLeft)).toBeLessThan(80);
    await page.evaluate(() => (window as unknown as { grid: { gridEngine: { setColumnWidth(k: string, w: number): void } } }).grid.gridEngine.setColumnWidth('team', 250));
    await expect.poll(() => page.evaluate(() => (window as unknown as { other: { gridEngine: { getState(): { columnWidths: Record<string, number> } } } }).other.gridEngine.getState().columnWidths.team)).toBe(250);
  });
});

test.describe('element chat', () => {
  test('a question runs a tool through the grid, the step undoes, and the conversation survives closing the panel', async ({ page }) => {
    await open(page, 'chat');
    await page.locator('cobalt-grid .cg-chat-btn').click();
    await expect(page.locator('cobalt-grid .cg-chat-panel')).toBeVisible();
    await page.locator('cobalt-grid .cg-chat-input').fill('only the north');
    await page.locator('cobalt-grid .cg-chat-input').press('Enter');
    await expect(page.locator('cobalt-grid .cg-chat-log')).toContainText('Showing the North team.');
    expect(await page.evaluate(() => (window as unknown as { grid: { gridEngine: { getState(): { filters: unknown[] } } } }).grid.gridEngine.getState().filters.length)).toBe(1);
    // The model was asked twice, and the history started with the user
    expect(await page.evaluate(() => (window as unknown as { asked: string[][] }).asked.map((m) => m[1]))).toEqual(['user', 'user']);
    // Close with Escape, open again: the log is still there
    await page.keyboard.press('Escape');
    await expect(page.locator('cobalt-grid .cg-chat-panel')).toHaveCount(0);
    await page.locator('cobalt-grid .cg-chat-btn').click();
    await expect(page.locator('cobalt-grid .cg-chat-log')).toContainText('Showing the North team.');
    // Undo the filter
    await page.locator('cobalt-grid .cg-chat-msg button', { hasText: 'Undo' }).click();
    expect(await page.evaluate(() => (window as unknown as { grid: { gridEngine: { getState(): { filters: unknown[] } } } }).grid.gridEngine.getState().filters.length)).toBe(0);
  });
});

test.describe('element property grid', () => {
  test('shows the object, edits with the keyboard and the mouse, and says what changed', async ({ page }) => {
    await open(page, 'props');
    const rows = page.locator('cobalt-grid .cg-props-row');
    await expect(rows.first()).toBeVisible();
    await expect(page.locator('cobalt-grid .cg-props-category')).toHaveCount(3);
    // Text and number
    await page.locator('cobalt-grid .cg-props-row', { hasText: 'Pages' }).locator('.cg-props-value').click();
    const input = page.locator('cobalt-grid .cg-props-edit');
    await input.fill('99');
    await input.press('Enter');
    await expect(page.locator('cobalt-grid .cg-props-row', { hasText: 'Pages' }).locator('.cg-props-value')).toHaveText('99');
    // A flag toggles with one click, a list with its select
    await page.locator('cobalt-grid .cg-props-row', { hasText: 'Public' }).locator('.cg-props-value').click();
    await page.locator('cobalt-grid .cg-props-row', { hasText: 'Kind' }).locator('.cg-props-value').click();
    await page.locator('cobalt-grid select.cg-props-edit').selectOption('final');
    await page.locator('cobalt-grid select.cg-props-edit').press('Enter');
    const changes = await page.evaluate(() => (window as unknown as { changes: Array<{ key: string; value: unknown }> }).changes.map((c) => [c.key, c.value]));
    expect(changes).toEqual([['pages', 99], ['public', true], ['kind', 'final']]);
    // A heading closes
    await page.locator('cobalt-grid .cg-props-category', { hasText: 'Look' }).click();
    await expect(page.locator('cobalt-grid .cg-props-row', { hasText: 'Width' })).toHaveCount(0);
  });
});
