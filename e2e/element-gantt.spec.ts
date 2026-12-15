import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { serveElementPage } from './element-fixture';

/**
 * The Gantt view of the <cobalt-grid> element in a real browser: the chart, the links, the scale, the plan, a move by mouse and by
 * keyboard, and the right-to-left layout. Playwright cannot drive a native pointer drag reliably in WebKit, so the move is done by keyboard
 * there. Build the bundle first:
 *   npm run build:packages
 */
const PAGE = path.join(process.cwd(), 'e2e/fixtures/element-gantt.html');

async function open(page: Page, query = ''): Promise<void> {
  await serveElementPage(page, '**/wc/**', readFileSync(PAGE));
  await page.goto(`/wc/index.html${query}`);
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
  await page.locator('cobalt-grid .cg-gantt-scroll').waitFor();
}
const bar = (page: Page, id: string) => page.locator(`cobalt-grid [data-task-bar="${id}"]`);
const shifts = (page: Page) => page.evaluate(() => (window as unknown as { shifts: unknown[] }).shifts);

test.describe('element gantt', () => {
  test('draws the tasks, the links, the milestone, the baseline, the phases and the resource load', async ({ page }) => {
    await open(page);
    await expect(page.locator('cobalt-grid .grid')).toBeHidden();
    await expect(page.locator('cobalt-grid [data-task-bar]')).toHaveCount(3);
    await expect(page.locator('cobalt-grid .cg-gantt-milestone')).toBeVisible();
    await expect(page.locator('cobalt-grid [data-link]')).toHaveCount(2);
    await expect(page.locator('cobalt-grid [data-baseline="b"]')).toBeVisible();
    await expect(page.locator('cobalt-grid [data-phase]')).toHaveCount(2);
    await expect(page.locator('cobalt-grid [data-resource-name]')).toHaveText([/Ann/, /Bob/]);
    // The bar of a task that starts on a later day is to the right of an earlier one
    const a = (await bar(page, 'a').boundingBox())!;
    const b = (await bar(page, 'b').boundingBox())!;
    expect(b.x).toBeGreaterThan(a.x + a.width);
  });

  test('a phase collapses with the keyboard', async ({ page }) => {
    await open(page);
    await page.locator('cobalt-grid [data-phase="Build"]').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('cobalt-grid [data-task-row="a"]')).toHaveCount(0);
    await expect(page.locator('cobalt-grid [data-phase="Build"]')).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Space');
    await expect(page.locator('cobalt-grid [data-task-row="a"]')).toHaveCount(1);
  });

  test('the scale buttons change the width of a day', async ({ page }) => {
    await open(page);
    const day = () => page.locator('cobalt-grid .cg-gantt-day').first().evaluate((e) => e.getBoundingClientRect().width);
    expect(await day()).toBeCloseTo(34, 0);
    await page.locator('cobalt-grid [data-zoom="month"]').click();
    await expect.poll(day).toBeCloseTo(11, 0);
    await page.locator('cobalt-grid [data-zoom="week"]').click();
    await expect.poll(day).toBeCloseTo(20, 0);
  });

  test('plans from the links, marks the critical path and raises the plan to apply', async ({ page }) => {
    await open(page, '?plan=1&group=0');
    await expect(page.locator('cobalt-grid [data-critical="true"]').first()).toBeVisible();
    await page.locator('cobalt-grid [data-apply]').click();
    const plans = await page.evaluate(() => (window as unknown as { plans: Array<{ changes: unknown[] }> }).plans);
    expect(plans).toHaveLength(1);
    expect(plans[0].changes.length).toBeGreaterThan(0);
  });

  test('a bar moves with the arrow keys, keeps the focus and the chart follows the rows', async ({ page }) => {
    await open(page, '?group=0');
    await bar(page, 'a').focus();
    await page.keyboard.press('ArrowRight');
    expect(await shifts(page)).toEqual([{ rowId: 'a', start: '2026-12-08', end: '2026-12-12' }]);
    // The app updated the rows, the chart drew again and the bar kept the focus.
    await expect(bar(page, 'a')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(bar(page, 'b')).toBeFocused();
    await page.keyboard.press('Shift+ArrowLeft');
    expect((await shifts(page)).at(-1)).toEqual({ rowId: 'b', start: '2026-12-07', end: '2026-12-09' });
  });

  test('a bar moves when it is dragged by whole days', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'Playwright cannot drive a native pointer drag reliably in WebKit. The keyboard path covers it.');
    await open(page, '?group=0');
    const box = (await bar(page, 'a').boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + 30, y);
    await page.mouse.down();
    await page.mouse.move(box.x + 30 + 34 * 2 + 6, y, { steps: 6 });
    await page.mouse.up();
    await expect.poll(() => shifts(page)).toEqual([{ rowId: 'a', start: '2026-12-09', end: '2026-12-13' }]);
  });

  test('in a right-to-left grid the task list is on the end side and the timeline stays left to right', async ({ page }) => {
    await open(page, '?dir=rtl&group=0');
    const list = (await page.locator('cobalt-grid .cg-gantt-left').boundingBox())!;
    const line = (await page.locator('cobalt-grid .cg-gantt-right').boundingBox())!;
    expect(list.x).toBeGreaterThan(line.x);
    const a = (await bar(page, 'a').boundingBox())!;
    const b = (await bar(page, 'b').boundingBox())!;
    expect(b.x).toBeGreaterThan(a.x);
    // The keys follow time, not the layout direction
    await bar(page, 'a').focus();
    await page.keyboard.press('ArrowRight');
    expect(await shifts(page)).toEqual([{ rowId: 'a', start: '2026-12-08', end: '2026-12-12' }]);
  });
});
