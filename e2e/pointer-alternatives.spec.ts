import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { serveElementPage } from './element-fixture';
import { S } from './element-selectors';

/**
 * WCAG 2.2 SC 2.5.7: every drag has a route of clicks. These tests use no drag, and the header buttons test uses no pointer at all.
 * The element tests need the bundle: `npm run build:packages`.
 */

const rowOf = (grid: string, ri: number) => `#${grid} .cg-viewport[data-cg-live] .cg-body .cg-row[data-ri="${ri}"]`;
const names = (page: Page, grid: string) =>
  page.locator(`#${grid} .cg-viewport[data-cg-live] .cg-body .cg-row[data-ri] [data-ci="1"]`).allTextContents();
const headerKeys = (page: Page, grid: string) =>
  page.locator(`#${grid} .cg-header-cell[data-col-key]`).evaluateAll((els) => els.map((e) => e.getAttribute('data-col-key')));
const menuItem = (page: Page, label: string) => page.locator('.cg-popover [role="menuitem"]', { hasText: label }).first();

async function open(page: Page, query = ''): Promise<void> {
  await page.goto(`/?v=drag${query}#/rows`);
  await page.locator(rowOf('grid-a', 0)).waitFor({ timeout: 90_000 });
}

async function openColumnMenu(page: Page, grid: string, key: string): Promise<void> {
  const cell = page.locator(`#${grid} .cg-header-cell[data-col-key="${key}"]`);
  await cell.hover();
  await cell.locator('.cg-header-menu-btn').click();
}

test.describe('clicks in place of drags, in the React grid', () => {
  test('Move left and Move right in the column menu move a column', async ({ page }) => {
    await open(page);
    const before = (await headerKeys(page, 'grid-a')).filter((k): k is string => Boolean(k));
    const key = before[2];
    await openColumnMenu(page, 'grid-a', key);
    await menuItem(page, 'Move left').click();
    await expect.poll(async () => (await headerKeys(page, 'grid-a')).indexOf(key)).toBe(1);
    await openColumnMenu(page, 'grid-a', key);
    await menuItem(page, 'Move right').click();
    await expect.poll(async () => (await headerKeys(page, 'grid-a')).indexOf(key)).toBe(2);
  });

  test('Set width in the column menu opens a number box and sets the width', async ({ page }) => {
    await open(page);
    const key = ((await headerKeys(page, 'grid-a')).filter((k): k is string => Boolean(k)))[2];
    await openColumnMenu(page, 'grid-a', key);
    await menuItem(page, 'Set width').click();
    const box = page.locator('.cg-popover input[type="number"]');
    await expect(box).toBeFocused();
    await box.fill('260');
    await page.keyboard.press('Enter');
    await expect.poll(async () => Math.round((await page.locator(`#grid-a .cg-header-cell[data-col-key="${key}"]`).boundingBox())!.width)).toBe(260);
  });

  test('Move row down in the cell menu moves a row', async ({ page }) => {
    await open(page);
    const before = (await names(page, 'grid-a')).map((t) => t.trim());
    await page.locator(`${rowOf('grid-a', 0)} [data-ci="1"]`).click({ button: 'right' });
    await menuItem(page, 'Move row down').click();
    const after = (await names(page, 'grid-a')).map((t) => t.trim());
    expect(after[0]).toBe(before[1]);
    expect(after[1]).toBe(before[0]);
  });

  test('Make row taller and Reset row height in the cell menu set and clear a row height', async ({ page }) => {
    await open(page);
    const height = async () => (await page.locator(rowOf('grid-a', 1)).boundingBox())!.height;
    const before = await height();
    await page.locator(`${rowOf('grid-a', 1)} [data-ci="1"]`).click({ button: 'right' });
    await menuItem(page, 'Make row taller').click();
    await expect.poll(height).toBeGreaterThan(before + 8);
    await page.locator(`${rowOf('grid-a', 1)} [data-ci="1"]`).click({ button: 'right' });
    await menuItem(page, 'Reset row height').click();
    await expect.poll(height).toBeLessThan(before + 2);
  });

  test('Fill down in the cell menu fills the selection from its first row', async ({ page }) => {
    await page.goto('/?v=fill#/rows');
    const cellAt = (ri: number) => page.locator(`.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri="${ri}"] [data-ci="1"]`);
    await cellAt(0).waitFor({ timeout: 90_000 });
    const first = ((await cellAt(0).textContent()) ?? '').trim();
    await cellAt(0).click();
    await cellAt(2).click({ modifiers: ['Shift'] });
    await cellAt(2).click({ button: 'right' });
    await menuItem(page, 'Fill down').click();
    await expect(cellAt(2)).toHaveText(first);
    await expect(cellAt(1)).toHaveText(first);
  });
});

const PAGE = path.join(process.cwd(), 'e2e/fixtures/element-header-parts.html');

test.describe('header buttons by keyboard, in the element', () => {
  test('F2 moves into the button, Enter presses it, Escape returns to the header cell', async ({ page }) => {
    await serveElementPage(page, '**/wc/**', readFileSync(PAGE));
    await page.goto('/wc/index.html');
    await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
    await page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri]`).first().waitFor();
    await page.locator(`cobalt-grid ${S.row}[data-ri="0"] ${S.cell}[data-ci="0"]`).click();
    const onNameHeader = () =>
      page.evaluate(() => {
        const g = document.querySelector('cobalt-grid')!.shadowRoot!;
        const id = g.querySelector('.cg-viewport')?.getAttribute('aria-activedescendant');
        return id ? g.getElementById(id)?.getAttribute('data-col-key') === 'name' && g.getElementById(id)?.classList.contains('cg-header-cell') : false;
      });
    // Up goes through the filter row, if there is one, to the header row
    for (let i = 0; i < 3 && !(await onNameHeader()); i++) await page.keyboard.press('ArrowUp');
    expect(await onNameHeader()).toBe(true);
    await page.keyboard.press('F2');
    const tool = page.locator('cobalt-grid .cg-header-cell[data-col-key="name"] .cg-header-tool');
    await expect(tool).toBeFocused();
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => (window as unknown as { clicks: string[] }).clicks)).toEqual(['name']);
    expect(await page.evaluate(() => window.grid.gridEngine.getState().sortModel)).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(tool).not.toBeFocused();
    expect(await onNameHeader()).toBe(true);
  });
});

const BOARDS = path.join(process.cwd(), 'e2e/fixtures/element-boards.html');
const ROW_OPTIONS = path.join(process.cwd(), 'e2e/fixtures/element-row-options.html');

test.describe('a finger extends a range and sets the place of a card, in the React grid', () => {
  test('Select to here extends the range from the first cell to the cell the menu opened on', async ({ page }) => {
    await page.goto('/?v=fill#/rows');
    const cellAt = (ri: number) => page.locator(`.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri="${ri}"] [data-ci="1"]`);
    await cellAt(0).waitFor({ timeout: 90_000 });
    await cellAt(0).click();
    await cellAt(3).click({ button: 'right' });
    await menuItem(page, 'Select to here').click();
    await expect(page.locator('.cg-viewport[data-cg-live] .cg-cell-in-range')).toHaveCount(4);
    await expect(cellAt(0)).toHaveClass(/cg-cell-active/);
  });

  test('Move down in the card box puts a card one place later in its lane', async ({ page }) => {
    await page.goto('/#/multiview');
    await page.getByRole('button', { name: 'Kanban', exact: true }).click();
    const lanes = page.locator('[data-lane]');
    await expect(lanes.first()).toBeVisible();
    const crowded = lanes.filter({ has: page.locator('[data-item-id] + [data-item-id]') }).first();
    const titles = () => crowded.locator('[data-item-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-item-id')));
    const before = await titles();
    await crowded.locator('[data-item-id]').first().click();
    const box = page.getByRole('dialog');
    const place = box.getByRole('group', { name: 'Position in lane' });
    await expect(place.getByRole('button', { name: 'Move up' })).toHaveAttribute('aria-disabled', 'true');
    await place.getByRole('button', { name: 'Move down' }).click();
    await expect.poll(titles).toEqual([before[1], before[0], ...before.slice(2)]);
    await expect(place.getByRole('button', { name: 'Move up' })).not.toHaveAttribute('aria-disabled', 'true');
    await place.getByRole('button', { name: 'Move up' }).click();
    await expect.poll(titles).toEqual(before);
  });
});

test.describe('a finger extends a range and sets the place of a card, in the element', () => {
  test('Select to here extends the range from the first cell to the cell the menu opened on', async ({ page }) => {
    await serveElementPage(page, '**/wc/**', readFileSync(ROW_OPTIONS));
    await page.goto('/wc/index.html');
    await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
    await page.evaluate(() => document.querySelector('cobalt-grid')!.setAttribute('context-menu', ''));
    const cellAt = (ri: number) => page.locator(`cobalt-grid ${S.row}[data-ri="${ri}"] ${S.cell}[data-ci="1"]`);
    await cellAt(0).click();
    await cellAt(3).click({ button: 'right' });
    await page.locator('cobalt-grid .popover .mi', { hasText: 'Select to here' }).click();
    await expect(page.locator('cobalt-grid .cg-cell-in-range')).toHaveCount(4);
    await expect(cellAt(0)).toHaveClass(/cg-cell-active/);
  });

  test('Move down in the card box puts a card one place later in its lane', async ({ page }) => {
    await serveElementPage(page, '**/wc/**', readFileSync(BOARDS));
    await page.goto('/wc/index.html');
    await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
    const todo = page.locator('cobalt-grid .cg-kb-lane[data-lane="Todo"]');
    const titles = () => todo.locator('.cg-kb-title').allTextContents();
    expect(await titles()).toEqual(['Write docs', 'Plan']);
    await todo.locator('.cg-kb-card').first().click();
    const place = page.locator('cobalt-grid [role="dialog"] [role="group"]');
    await expect(place).toHaveAttribute('aria-label', 'Position in lane');
    await expect(place.locator('[data-place="up"]')).toHaveAttribute('aria-disabled', 'true');
    await place.locator('[data-place="down"]').click();
    await expect.poll(titles).toEqual(['Plan', 'Write docs']);
    await expect(place.locator('[data-place="down"]')).toHaveAttribute('aria-disabled', 'true');
    await place.locator('[data-place="up"]').click();
    await expect.poll(titles).toEqual(['Write docs', 'Plan']);
  });
});
