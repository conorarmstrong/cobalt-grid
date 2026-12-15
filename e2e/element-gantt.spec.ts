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
const seen = (page: Page, name: 'resizes' | 'links' | 'items' | 'progresses') => page.evaluate((n) => (window as unknown as Record<string, unknown[]>)[n], name);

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

  test('an edge of a bar changes the end or the start with Alt and Shift and the arrows, and the bar keeps the focus', async ({ page }) => {
    await open(page, '?group=0');
    await bar(page, 'a').focus();
    await page.keyboard.press('Alt+Shift+ArrowRight');
    expect(await seen(page, 'resizes')).toEqual([{ rowId: 'a', edge: 'end', start: '2026-12-07', end: '2026-12-12' }]);
    await expect(bar(page, 'a')).toBeFocused();
    await page.keyboard.press('Control+Alt+Shift+ArrowLeft');
    expect((await seen(page, 'resizes')).at(-1)).toEqual({ rowId: 'a', edge: 'start', start: '2026-12-06', end: '2026-12-12' });
    // Nothing moved
    expect(await shifts(page)).toEqual([]);
  });

  test('an edge of a bar is dragged to the day under the pointer', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'Playwright cannot drive a native pointer drag reliably in WebKit. The keyboard path covers it.');
    await open(page, '?group=0');
    const grip = (await page.locator('cobalt-grid [data-task-bar="a"] [data-edge="end"]').boundingBox())!;
    const y = grip.y + grip.height / 2;
    await page.mouse.move(grip.x + 3, y);
    await page.mouse.down();
    await page.mouse.move(grip.x + 3 + 34 * 2 + 6, y, { steps: 6 });
    await page.mouse.up();
    await expect.poll(() => seen(page, 'resizes')).toEqual([{ rowId: 'a', edge: 'end', start: '2026-12-07', end: '2026-12-13' }]);
    expect(await shifts(page)).toEqual([]);
  });

  test('progress is set by 10 with Alt and Up or Down Arrow, announced, and the bar keeps the focus', async ({ page }) => {
    await open(page, '?group=0');
    const fill = page.locator('cobalt-grid [data-task-bar="a"] .cg-gantt-fill');
    await expect(fill).toHaveCSS('width', /./);
    await bar(page, 'a').focus();
    await page.keyboard.press('Alt+ArrowUp');
    expect(await seen(page, 'progresses')).toEqual([{ rowId: 'a', progress: 50 }]);
    await expect(bar(page, 'a')).toBeFocused();
    await expect(page.locator('cobalt-grid [data-gantt-live]')).toHaveText('A: 50% complete');
    await expect(fill).toHaveAttribute('style', /width:\s*50%/);
    await page.keyboard.press('Alt+ArrowDown');
    await page.keyboard.press('Alt+ArrowDown');
    expect((await seen(page, 'progresses')).map((p) => (p as { progress: number }).progress)).toEqual([50, 40, 30]);
    // Without Alt the arrow still walks to the next bar, and nothing is raised
    await page.keyboard.press('ArrowDown');
    await expect(bar(page, 'b')).toBeFocused();
    expect(await seen(page, 'progresses')).toHaveLength(3);
  });

  test('allow.progress false leaves no handle and no key', async ({ page }) => {
    await open(page, '?group=0&noprogress=1');
    await expect(page.locator('cobalt-grid [data-progress-handle]')).toHaveCount(0);
    await bar(page, 'a').focus();
    await page.keyboard.press('Alt+ArrowUp');
    expect(await seen(page, 'progresses')).toEqual([]);
  });

  test('the handle on a bar is dragged to a percentage that snaps to 5', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'Playwright cannot drive a native pointer drag reliably in WebKit. The keyboard path covers it.');
    await open(page, '?group=0');
    const width = (await bar(page, 'a').boundingBox())!.width;
    await bar(page, 'a').hover();
    const grip = (await page.locator('cobalt-grid [data-progress-handle="a"]').boundingBox())!;
    const y = grip.y + grip.height / 2;
    await page.mouse.move(grip.x + grip.width / 2, y);
    await page.mouse.down();
    // 35 percent of the bar along takes 40 to 75
    await page.mouse.move(grip.x + grip.width / 2 + width * 0.35, y, { steps: 6 });
    await page.mouse.up();
    await expect.poll(() => seen(page, 'progresses')).toEqual([{ rowId: 'a', progress: 75 }]);
    expect(await shifts(page)).toEqual([]);
  });

  test('a link is made with the Link to box from the keyboard, and a loop is refused with a message', async ({ page }) => {
    await open(page, '?group=0');
    await bar(page, 'a').focus();
    await page.keyboard.press('l');
    const dialog = page.locator('cobalt-grid [role="dialog"]');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Task')).toBeFocused();
    await dialog.getByLabel('Task').selectOption('c');
    await dialog.getByLabel('Link type').selectOption('SS');
    await dialog.getByRole('button', { name: 'Save' }).focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    expect(await seen(page, 'links')).toEqual([
      { rowId: 'c', action: 'add', predecessorId: 'a', type: 'SS', links: [{ id: 'b', type: 'FS', lag: 0 }, { id: 'a', type: 'SS', lag: 0 }], value: 'b, aSS' },
    ]);
    await expect(page.locator('cobalt-grid [data-link="a>c"]')).toHaveAttribute('data-link-type', 'SS');
    // c waits on a now, so a cannot wait on c
    await bar(page, 'c').focus();
    await page.keyboard.press('l');
    await dialog.getByLabel('Task').selectOption('a');
    await dialog.getByRole('button', { name: 'Save' }).focus();
    await page.keyboard.press('Enter');
    await expect(dialog.getByRole('alert')).toHaveText('That link would make a loop: C → A → C');
    expect(await seen(page, 'links')).toHaveLength(1);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });

  test('a link is dragged from the end of one bar to the start of another', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'Playwright cannot drive a native pointer drag reliably in WebKit. The keyboard path covers it.');
    await open(page, '?group=0');
    await bar(page, 'a').hover();
    const handle = (await page.locator('cobalt-grid [data-from="a"][data-link-handle="end"]').boundingBox())!;
    const target = (await bar(page, 'c').boundingBox())!;
    await page.mouse.move(handle.x + 5, handle.y + 5);
    await page.mouse.down();
    await page.mouse.move(target.x + 3, target.y + target.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect.poll(() => seen(page, 'links')).toEqual([
      { rowId: 'c', action: 'add', predecessorId: 'a', type: 'FS', links: [{ id: 'b', type: 'FS', lag: 0 }, { id: 'a', type: 'FS', lag: 0 }], value: 'b, a' },
    ]);
  });

  test('a link is selected and removed with Delete from the keyboard', async ({ page }) => {
    await open(page, '?group=0');
    const link = page.locator('cobalt-grid [data-link-item="a>b"]');
    await link.focus();
    await expect(link).toHaveAttribute('aria-label', 'A to B, Finish to start. Press Delete to remove it.');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('cobalt-grid [data-link-item="b>c"]')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Delete');
    await expect(page.locator('cobalt-grid [data-link="a>b"]')).toHaveCount(0);
    expect(await seen(page, 'links')).toEqual([{ rowId: 'b', action: 'remove', predecessorId: 'a', type: 'FS', links: [], value: '' }]);
    await expect(bar(page, 'b')).toBeFocused();
  });

  test('the task box changes, adds and deletes a task from the keyboard', async ({ page }) => {
    await open(page, '?group=0');
    const dialog = page.locator('cobalt-grid [role="dialog"]');
    await page.locator('cobalt-grid [data-item-id="a"]').focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Title').fill('Alpha');
    await dialog.getByLabel('End').fill('2026-12-12');
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    expect(await seen(page, 'items')).toEqual([['edit', { rowId: 'a', changes: { title: 'Alpha', end: '2026-12-12' } }]]);
    await expect(page.locator('cobalt-grid [data-item-id="a"]')).toHaveText('Alpha');
    // Enter on a bar opens it too
    await bar(page, 'b').focus();
    await page.keyboard.press('Enter');
    await expect(dialog.getByLabel('Title')).toHaveValue('B');
    await page.keyboard.press('Escape');
    await page.locator('cobalt-grid [data-add]').click();
    await dialog.getByLabel('Title').fill('New');
    await page.keyboard.press('Enter');
    await expect(page.locator('cobalt-grid [data-item-id="n4"]')).toHaveText('New');
    await page.locator('cobalt-grid [data-item-id="n4"]').click();
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await dialog.getByRole('button', { name: 'Confirm delete' }).click();
    await expect(page.locator('cobalt-grid [data-item-id="n4"]')).toHaveCount(0);
  });

  test('the task box refuses links that make a loop, and in a right-to-left grid the resize keys still follow time', async ({ page }) => {
    await open(page, '?dir=rtl&group=0');
    await page.locator('cobalt-grid [data-item-id="a"]').click();
    const dialog = page.locator('cobalt-grid [role="dialog"]');
    await dialog.getByLabel('Deps').fill('c');
    await page.keyboard.press('Enter');
    await expect(dialog.getByRole('alert')).toHaveText('That link would make a loop: C → A → B → C');
    await page.keyboard.press('Escape');
    await bar(page, 'a').focus();
    await page.keyboard.press('Alt+Shift+ArrowRight');
    expect(await seen(page, 'resizes')).toEqual([{ rowId: 'a', edge: 'end', start: '2026-12-07', end: '2026-12-12' }]);
  });
});
