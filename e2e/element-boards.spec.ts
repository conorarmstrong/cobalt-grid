import { readFileSync } from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { serveElementPage } from './element-fixture';

/**
 * The Kanban board and the calendar of the <cobalt-grid> element in a real browser: lanes and cards, the move of a card by drag and by
 * keyboard, the box that edits an item, the month, week and day, and the move and resize of an event by pointer and by keyboard.
 * Native drag is not reliable in WebKit, so a drag of a card or of a month event is made with the drag events there, and every action
 * also has a keyboard path that is tested in all three browsers. Build the bundle first:
 *   npm run build:packages
 */
const PAGE = path.join(process.cwd(), 'e2e/fixtures/element-boards.html');

async function open(page: Page, query = ''): Promise<void> {
  await serveElementPage(page, '**/wc/**', readFileSync(PAGE));
  await page.goto(`/wc/index.html${query}`);
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
}
const log = (page: Page) => page.evaluate(() => (window as unknown as { log: unknown[] }).log);
const lane = (page: Page, name: string): Locator => page.locator(`cobalt-grid .cg-kb-lane[data-lane="${name}"]`);
const card = (page: Page, id: string): Locator => page.locator(`cobalt-grid .cg-kb-card[data-item-id="${id}"]`);
const day = (page: Page, d: string): Locator => page.locator(`cobalt-grid [data-day="${d}"]`);
const tgEvent = (page: Page, id: string): Locator => page.locator(`cobalt-grid [data-time-grid] [data-item-id="${id}"]`).first();
const dialog = (page: Page): Locator => page.locator('cobalt-grid [role="dialog"]');

test.describe('element Kanban board', () => {
  test('draws lanes and cards, and replaces the table', async ({ page }) => {
    await open(page);
    await expect(page.locator('cobalt-grid .cg-kb-lane')).toHaveCount(3);
    await expect(lane(page, 'Todo').locator('.cg-kb-card')).toHaveCount(2);
    await expect(lane(page, 'In Progress').locator('.cg-kb-avatar')).toHaveText('GH');
    await expect(page.locator('cobalt-grid .cg-viewport')).toBeHidden();
  });

  test('moves a card with Alt and an arrow key, and the page writes the move', async ({ page }) => {
    await open(page);
    await card(page, '2').focus();
    await page.keyboard.press('Alt+ArrowRight');
    expect(await log(page)).toEqual([['move', 2, 'Done']]);
    await expect(lane(page, 'Done').locator('.cg-kb-card')).toHaveCount(2);
    // Focus is still on the card after the board is drawn again
    await expect(card(page, '2')).toBeFocused();
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(lane(page, 'In Progress').locator('.cg-kb-card')).toHaveCount(1);
    await expect(card(page, '2')).toBeFocused();
  });

  test('moves a card by dragging it to another lane', async ({ page, browserName }) => {
    await open(page);
    if (browserName === 'webkit') {
      // Playwright cannot drive native drag reliably in WebKit: the drag events are sent by hand
      await page.evaluate(() => {
        const root = document.querySelector('cobalt-grid')!.shadowRoot!;
        const c = root.querySelector('.cg-kb-card[data-item-id="1"]')!;
        const target = root.querySelector('.cg-kb-lane[data-lane="Done"]')!;
        c.dispatchEvent(new Event('dragstart', { bubbles: true }));
        target.dispatchEvent(new Event('dragover', { bubbles: true, cancelable: true }));
        target.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
      });
    } else {
      await card(page, '1').dragTo(lane(page, 'Done'));
    }
    expect(await log(page)).toEqual([['move', 1, 'Done']]);
    await expect(lane(page, 'Done').locator('.cg-kb-card')).toHaveCount(2);
  });

  test('shows count and limit, marks a lane over its limit, and refuses a move into a full lane with a message', async ({ page }) => {
    await open(page, `?kb=${encodeURIComponent(JSON.stringify({ wipLimits: { Todo: 1, Done: 1 }, wipBlock: true }))}`);
    await expect(lane(page, 'Todo').locator('.cg-kb-count')).toHaveText('2/1');
    await expect(lane(page, 'Todo')).toHaveAttribute('data-over-limit', 'true');
    await expect(lane(page, 'Todo')).toHaveAttribute('aria-label', 'Todo, 2 of 1 cards, over the limit');
    await expect(lane(page, 'In Progress').locator('.cg-kb-count')).toHaveText('1');
    await card(page, '2').focus();
    await page.keyboard.press('Alt+ArrowRight');
    expect(await log(page)).toEqual([]);
    await expect(page.locator('cobalt-grid .cg-kb-refused')).toHaveText('Done is full. The limit is 1.');
    await expect(page.locator('cobalt-grid .cg-kb-refused')).toHaveAttribute('role', 'alert');
    await expect(lane(page, 'Done').locator('.cg-kb-card')).toHaveCount(1);
  });

  test('changes the place of a card in its lane with Alt and Up or Down, and reports the place', async ({ page }) => {
    await open(page);
    await card(page, '1').focus();
    await page.keyboard.press('Alt+ArrowDown');
    expect(await page.evaluate(() => (window as unknown as { details: unknown[] }).details)).toEqual([{ rowId: 1, lane: 'Todo', index: 1, beforeId: null }]);
    await expect(lane(page, 'Todo').locator('.cg-kb-title')).toHaveText(['Plan', 'Write docs']);
    await expect(card(page, '1')).toBeFocused();
    await page.keyboard.press('Alt+ArrowUp');
    await expect(lane(page, 'Todo').locator('.cg-kb-title')).toHaveText(['Write docs', 'Plan']);
  });

  test('changes the place of a card by dragging it lower in its lane', async ({ page, browserName }) => {
    await open(page);
    if (browserName === 'webkit') {
      await page.evaluate(() => {
        const root = document.querySelector('cobalt-grid')!.shadowRoot!;
        const c = root.querySelector('.cg-kb-card[data-item-id="1"]')!;
        const target = root.querySelector('.cg-kb-lane[data-lane="Todo"]')!;
        const bottom = target.getBoundingClientRect().bottom - 2;
        c.dispatchEvent(new Event('dragstart', { bubbles: true }));
        target.dispatchEvent(new Event('dragover', { bubbles: true, cancelable: true }));
        const drop = new Event('drop', { bubbles: true, cancelable: true });
        Object.assign(drop, { clientY: bottom });
        target.dispatchEvent(drop);
      });
    } else {
      const box = (await lane(page, 'Todo').boundingBox())!;
      await card(page, '1').dragTo(lane(page, 'Todo'), { targetPosition: { x: box.width / 2, y: box.height - 4 } });
    }
    await expect(lane(page, 'Todo').locator('.cg-kb-title')).toHaveText(['Plan', 'Write docs']);
  });

  test('sorts by an order field and reports the number of the new place', async ({ page }) => {
    await open(page, `?kb=${encodeURIComponent(JSON.stringify({ orderField: 'done' }))}`);
    await expect(lane(page, 'Todo').locator('.cg-kb-title')).toHaveText(['Plan', 'Write docs']);
    await card(page, '4').focus();
    await page.keyboard.press('Alt+ArrowDown');
    expect(await page.evaluate(() => (window as unknown as { details: unknown[] }).details)).toEqual([{ rowId: 4, lane: 'Todo', index: 1, beforeId: null, order: 11 }]);
  });

  test('draws swimlanes and moves a card between them by keyboard, and by drag', async ({ page, browserName }) => {
    await open(page, `?kb=${encodeURIComponent(JSON.stringify({ swimlaneField: 'owner', swimlanes: ['Ada Lovelace', 'Grace Hopper'] }))}`);
    const cell = (l: string, s: string) => page.locator(`cobalt-grid .cg-kb-lane[data-lane="${l}"][data-swimlane="${s}"]`);
    await expect(page.locator('cobalt-grid .cg-kb-swimlane')).toHaveCount(4);
    await expect(page.locator('cobalt-grid .cg-kb-lanehead')).toHaveCount(3);
    await expect(cell('Todo', 'Ada Lovelace').locator('.cg-kb-card')).toHaveCount(1);
    await card(page, '1').focus();
    await page.keyboard.press('Alt+Shift+ArrowDown');
    expect(await page.evaluate(() => (window as unknown as { details: unknown[] }).details)).toEqual([{ rowId: 1, lane: 'Todo', index: 0, beforeId: null, swimlane: 'Grace Hopper' }]);
    await expect(cell('Todo', 'Grace Hopper').locator('.cg-kb-card')).toHaveCount(1);
    await expect(card(page, '1')).toBeFocused();
    if (browserName === 'webkit') {
      await page.evaluate(() => {
        const root = document.querySelector('cobalt-grid')!.shadowRoot!;
        const c = root.querySelector('.cg-kb-card[data-item-id="4"]')!;
        const target = root.querySelector('.cg-kb-lane[data-lane="Done"][data-swimlane="Unassigned"]')!;
        c.dispatchEvent(new Event('dragstart', { bubbles: true }));
        target.dispatchEvent(new Event('dragover', { bubbles: true, cancelable: true }));
        target.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
      });
    } else {
      await card(page, '4').dragTo(cell('Done', 'Unassigned'));
    }
    await expect(cell('Done', 'Unassigned').locator('.cg-kb-card')).toHaveCount(2);
  });

  test('folds a lane and a swimlane away with the keyboard, and tells the page', async ({ page }) => {
    await open(page, `?kb=${encodeURIComponent(JSON.stringify({ swimlaneField: 'owner', collapsible: true }))}`);
    const fold = page.locator('cobalt-grid [data-fold="lane:Todo"]');
    await expect(fold).toHaveAttribute('aria-expanded', 'true');
    await expect(fold).toHaveAttribute('aria-label', 'Collapse Todo');
    await fold.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('cobalt-grid [data-fold="lane:Todo"]')).toHaveAttribute('aria-expanded', 'false');
    await expect(card(page, '1')).toHaveCount(0);
    await expect(card(page, '2')).toHaveCount(1);
    await page.locator('cobalt-grid [data-fold="swimlane:Linus"]').focus();
    await page.keyboard.press('Space');
    await expect(page.locator('cobalt-grid [data-swimlane="Linus"] .cg-kb-card')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { collapses: unknown[] }).collapses)).toEqual([{ lane: 'Todo', collapsed: true }, { swimlane: 'Linus', collapsed: true }]);
  });

  test('moves focus with the arrow keys and turns Alt and the arrows round in right-to-left text', async ({ page }) => {
    await open(page, '?dir=rtl');
    await card(page, '2').focus();
    await page.keyboard.press('Alt+ArrowRight');
    expect(await log(page)).toEqual([['move', 2, 'Todo']]);
    await open(page);
    await card(page, '1').focus();
    await page.keyboard.press('ArrowDown');
    await expect(card(page, '4')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(card(page, '2')).toBeFocused();
  });

  test('edits a card in a modal box that keeps focus and gives it back', async ({ page }) => {
    await open(page);
    await card(page, '1').focus();
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page)).toHaveAttribute('aria-modal', 'true');
    await expect(dialog(page).locator('[name="title"]')).toBeFocused();
    await dialog(page).locator('[name="title"]').fill('');
    await page.keyboard.press('Enter');
    await expect(dialog(page).getByRole('alert')).toHaveText('Title is needed');
    await dialog(page).locator('[name="title"]').fill('Write the docs');
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toHaveCount(0);
    expect(await log(page)).toEqual([['edit', 1, { title: 'Write the docs' }]]);
    await expect(lane(page, 'Todo').locator('.cg-kb-title').first()).toHaveText('Write the docs');
    await card(page, '1').focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await expect(card(page, '1')).toBeFocused();
  });

  test('adds a card to a lane and deletes one', async ({ page }) => {
    await open(page);
    await lane(page, 'Done').getByRole('button', { name: /Add item/ }).click();
    await dialog(page).locator('[name="title"]').fill('Fresh');
    await dialog(page).getByRole('button', { name: 'Save' }).click();
    expect(await log(page)).toEqual([['create', { title: 'Fresh', stage: 'Done' }]]);
    await expect(lane(page, 'Done').locator('.cg-kb-card')).toHaveCount(2);
    await card(page, '3').focus();
    await page.keyboard.press('Enter');
    await dialog(page).getByRole('button', { name: 'Delete' }).click();
    await dialog(page).getByRole('button', { name: 'Confirm delete' }).click();
    await expect(card(page, '3')).toHaveCount(0);
  });
});

test.describe('element calendar', () => {
  test('draws the month with events on the days they cover, and replaces the table', async ({ page }) => {
    await open(page, '?board=calendar');
    await expect(page.locator('cobalt-grid .cg-cal-title')).toHaveText('December 2026');
    await expect(day(page, '2026-12-08').locator('.cg-cal-ev')).toHaveCount(3);
    await expect(day(page, '2026-12-09').locator('.cg-cal-ev').first()).toHaveText('Offsite');
    await expect(page.locator('cobalt-grid .cg-viewport')).toBeHidden();
  });

  test('moves an event in the month by drag, and by Alt and an arrow key', async ({ page, browserName }) => {
    await open(page, '?board=calendar');
    const offsite = day(page, '2026-12-09').locator('.cg-cal-ev').first();
    await offsite.focus();
    await page.keyboard.press('Alt+ArrowDown');
    expect(await log(page)).toEqual([['edit', 'c', { start: '2026-12-16', end: '2026-12-17' }]]);
    await expect(day(page, '2026-12-16').locator('.cg-cal-ev').first()).toHaveText('Offsite');
    await expect(day(page, '2026-12-16').locator('.cg-cal-ev').first()).toBeFocused();
    if (browserName === 'webkit') {
      await page.evaluate(() => {
        const root = document.querySelector('cobalt-grid')!.shadowRoot!;
        root.querySelector('[data-day="2026-12-16"] .cg-cal-ev')!.dispatchEvent(new Event('dragstart', { bubbles: true }));
        root.querySelector('[data-day="2026-12-22"]')!.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
      });
    } else {
      await day(page, '2026-12-16').locator('.cg-cal-ev').first().dragTo(day(page, '2026-12-22'));
    }
    await expect.poll(async () => (await log(page)).length).toBe(2);
    expect((await log(page))[1]).toEqual(['edit', 'c', { start: '2026-12-22', end: '2026-12-23' }]);
  });

  test('adds an event on a day, and edits one in the box', async ({ page }) => {
    await open(page, '?board=calendar');
    await day(page, '2026-12-03').getByRole('button', { name: /Add item on/ }).click();
    await dialog(page).locator('[name="title"]').fill('Dentist');
    await page.keyboard.press('Enter');
    expect(await log(page)).toEqual([['create', { title: 'Dentist', start: '2026-12-03', end: '2026-12-03' }]]);
    await expect(day(page, '2026-12-03').locator('.cg-cal-ev')).toHaveText('Dentist');
  });

  test('switches between the month, week and day, and steps through them', async ({ page }) => {
    await open(page, '?board=calendar');
    const title = page.locator('cobalt-grid .cg-cal-title');
    await page.locator('cobalt-grid [data-view-mode="week"]').click();
    await expect(page.locator('cobalt-grid [data-time-grid="week"]')).toBeVisible();
    // The week opens on today when today is in the month shown, so only its shape is known
    await expect(title).toHaveText(/^\w+ \d+, 2026 - \w+ \d+, 20\d\d$/);
    await page.locator('cobalt-grid [data-view-mode="day"]').click();
    await expect(page.locator('cobalt-grid [data-time-grid="day"]')).toBeVisible();
    const today = (await title.textContent())!;
    await expect(title).toHaveText(/^\w+ \d+, 2026$/);
    await page.getByRole('button', { name: /Next/ }).click();
    await expect(title).not.toHaveText(today);
    await page.getByRole('button', { name: /Prev/ }).click();
    await expect(title).toHaveText(today);
    await page.locator('cobalt-grid [data-view-mode="month"]').click();
    await expect(page.locator('cobalt-grid .cg-cal-title')).toHaveText('December 2026');
  });

  test('moves an event by pointer in the week, snapped to a slot, and resizes it', async ({ page }) => {
    await open(page, '?board=calendar&view=week');
    const ev = tgEvent(page, 'd');
    await ev.scrollIntoViewIfNeeded();
    const box = (await ev.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + 8);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + 8 + 44, { steps: 6 });
    await page.mouse.up();
    expect(await log(page)).toEqual([['edit', 'd', { start: '2026-12-08T15:00', end: '2026-12-08T16:00' }]]);
    await expect(tgEvent(page, 'd')).toHaveAttribute('data-event-start', '2026-12-08T15:00');
    await tgEvent(page, 'd').scrollIntoViewIfNeeded();
    const grip = (await tgEvent(page, 'd').locator('[data-resize-handle]').boundingBox())!;
    await page.mouse.move(grip.x + grip.width / 2, grip.y + 3);
    await page.mouse.down();
    await page.mouse.move(grip.x + grip.width / 2, grip.y + 3 + 22, { steps: 4 });
    await page.mouse.up();
    expect((await log(page))[1]).toEqual(['edit', 'd', { end: '2026-12-08T16:30' }]);
  });

  test('moves and resizes an event from the keyboard in the week', async ({ page }) => {
    await open(page, '?board=calendar&view=week');
    await tgEvent(page, 'd').focus();
    await page.keyboard.press('Alt+ArrowDown');
    expect(await log(page)).toEqual([['edit', 'd', { start: '2026-12-08T14:30', end: '2026-12-08T15:30' }]]);
    await expect(tgEvent(page, 'd')).toBeFocused();
    await page.keyboard.press('Alt+Shift+ArrowDown');
    expect((await log(page))[1]).toEqual(['edit', 'd', { end: '2026-12-08T16:00' }]);
    await page.keyboard.press('Alt+ArrowRight');
    expect((await log(page))[2]).toEqual(['edit', 'd', { start: '2026-12-09T14:30', end: '2026-12-09T16:00' }]);
  });

  test('asks which occurrences of a repeating event a keyboard move reaches', async ({ page }) => {
    await open(page, '?board=calendar&view=week');
    await tgEvent(page, 'r').focus();
    await page.keyboard.press('Alt+ArrowDown');
    const ask = page.locator('cobalt-grid [data-scope-dialog]');
    await expect(ask).toBeVisible();
    await expect(ask.locator('[data-scope]')).toHaveCount(3);
    await ask.locator('[data-scope="all"]').click();
    expect(await log(page)).toEqual([['edit', 'r', { start: '2026-12-07T07:30', end: '2026-12-07T08:30' }]]);
    await tgEvent(page, 'r').focus();
    await page.keyboard.press('Alt+ArrowDown');
    await page.locator('cobalt-grid [data-scope="one"]').click();
    const written = await log(page);
    expect(written.slice(1).map((l) => (l as unknown[])[0])).toEqual(['edit', 'create']);
  });

  test('turns the keys round in right-to-left text', async ({ page }) => {
    await open(page, '?board=calendar&view=week&dir=rtl');
    await tgEvent(page, 'd').focus();
    await page.keyboard.press('Alt+ArrowRight');
    expect(await log(page)).toEqual([['edit', 'd', { start: '2026-12-07T14:00', end: '2026-12-07T15:00' }]]);
  });

  test('puts a column for each resource in the day', async ({ page }) => {
    await open(page, '?board=calendar&view=day&resources=1');
    await expect(page.locator('cobalt-grid [data-col-head]')).toHaveText(['Ann', 'Bob']);
    await tgEvent(page, 'a').focus();
    await page.keyboard.press('Alt+ArrowRight');
    expect(await log(page)).toEqual([['edit', 'a', { who: 'Bob' }]]);
  });
});

test.describe('element boards accessibility', () => {
  for (const [name, query] of [['Kanban board', ''], ['month', '?board=calendar'], ['week', '?board=calendar&view=week']] as const) {
    test(`axe finds no violations in the ${name}`, async ({ page }) => {
      await open(page, query);
      await page.locator('cobalt-grid [role="group"], cobalt-grid .cg-cal').first().waitFor();
      const result = await new AxeBuilder({ page }).include('cobalt-grid').analyze();
      expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 2).join(' | ')}`)).toEqual([]);
    });
  }

  test('axe finds no violations in a board with swimlanes, limits and folded lanes', async ({ page }) => {
    const kb = { swimlaneField: 'owner', wipLimits: { Todo: 1 }, wipBlock: true, collapsible: true, collapsedLanes: ['Done'] };
    await open(page, `?kb=${encodeURIComponent(JSON.stringify(kb))}`);
    await expect(page.locator('cobalt-grid .cg-kb-swimlane').first()).toBeVisible();
    const result = await new AxeBuilder({ page }).include('cobalt-grid').analyze();
    expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 2).join(' | ')}`)).toEqual([]);
  });

  test('axe finds no violations in the open item box', async ({ page }) => {
    await open(page);
    await card(page, '1').focus();
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toBeVisible();
    const result = await new AxeBuilder({ page }).include('cobalt-grid').analyze();
    expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 2).join(' | ')}`)).toEqual([]);
  });
});
