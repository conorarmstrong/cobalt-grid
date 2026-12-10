import { expect, test } from '@playwright/test';
import { activate, activePos, cell, centre, mouseDrag, openDemo, pasteText, scrollGrid, textOf, viewport } from './helpers';

// Overview demo columns: company 0, segment 1, region 2, owner 3, arr 4, growth 5, trend 6,
// health 7, seats 8, renewal 9, stage 10, priority 11, active 12. 40 rows.
const COMPANY = 0;
const OWNER = 3;
const SEATS = 8;
const ROWS = 40;
const COLS = 13;
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

// BUG: in Firefox the grid never receives copy or cut events from Ctrl+C or Ctrl+X, so copying a range does nothing.
// Firefox only fires them when the focused element is editable or text is selected, and the grid body is neither.
const FIREFOX_COPY_BUG = 'Firefox does not fire copy or cut events on the grid body, so Ctrl+C and Ctrl+X do nothing';

test.describe('range selection by mouse', () => {
  test.beforeEach(async ({ page }) => {
    await openDemo(page, '');
  });

  test('clicking a cell makes it the only active cell', async ({ page }) => {
    await activate(page, 2, OWNER);
    await expect(page.locator('.cg-cell-active')).toHaveCount(1);
    expect(await activePos(page)).toEqual({ ri: 2, ci: OWNER });
    await expect(viewport(page)).toHaveAttribute('aria-activedescendant', /.+/);
  });

  test('dragging across cells selects the rectangle', async ({ page }) => {
    await activate(page, 1, 1);
    const from = await centre(cell(page, 1, 1));
    const to = await centre(cell(page, 3, 3));
    await mouseDrag(page, from, to);
    await expect(page.locator('.cg-cell-in-range')).toHaveCount(9);
    await expect(page.locator('.cg-cell-active')).toHaveCount(1);
    expect(await activePos(page)).toEqual({ ri: 1, ci: 1 });
  });

  test('shift click extends the range from the active cell', async ({ page }) => {
    await activate(page, 0, 1);
    await cell(page, 2, 3).click({ modifiers: ['Shift'] });
    await expect(page.locator('.cg-cell-in-range')).toHaveCount(9);
  });

  test('ctrl click adds a second range', async ({ page }) => {
    await activate(page, 0, 1);
    await cell(page, 5, 3).click({ modifiers: [MOD] });
    await expect(page.locator('.cg-cell-in-range')).toHaveCount(2);
  });

  test('the status bar summarises a numeric selection', async ({ page }) => {
    await activate(page, 0, SEATS);
    await cell(page, 3, SEATS).click({ modifiers: ['Shift'] });
    await expect(page.locator('.cg-status-stats')).toContainText(/Sum/);
  });

  test('keyboard shift+arrows grows the range and Escape collapses it', async ({ page }) => {
    await activate(page, 1, 1);
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowRight');
    await expect(page.locator('.cg-cell-in-range')).toHaveCount(4);
    await page.keyboard.press('Escape');
    await expect(page.locator('.cg-cell-in-range')).toHaveCount(1);
  });

  test('ctrl+A selects every cell', async ({ page }) => {
    await activate(page, 0, 1);
    await page.keyboard.press(`${MOD}+a`);
    // Rows and columns are virtualised, so at least what is rendered is in range and nothing rendered is outside it
    const rendered = await page.locator('.cg-body [data-ci]').count();
    await expect(page.locator('.cg-body .cg-cell-in-range')).toHaveCount(rendered);
  });
});

test.describe('keyboard navigation', () => {
  test.beforeEach(async ({ page }) => {
    await openDemo(page, '');
    await activate(page, 2, 2);
  });

  test('arrow keys move one cell at a time and stop at the edges', async ({ page }) => {
    await page.keyboard.press('ArrowDown');
    expect(await activePos(page)).toEqual({ ri: 3, ci: 2 });
    await page.keyboard.press('ArrowRight');
    expect(await activePos(page)).toEqual({ ri: 3, ci: 3 });
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowLeft');
    expect(await activePos(page)).toEqual({ ri: 2, ci: 2 });

    await page.keyboard.press(`${MOD}+ArrowUp`);
    await page.keyboard.press('ArrowUp');
    expect(await activePos(page)).toEqual({ ri: 0, ci: 2 });
  });

  test('home, end and the ctrl jumps reach the grid edges', async ({ page }) => {
    await page.keyboard.press('End');
    expect(await activePos(page)).toEqual({ ri: 2, ci: COLS - 1 });
    await page.keyboard.press('Home');
    expect(await activePos(page)).toEqual({ ri: 2, ci: 0 });
    await page.keyboard.press(`${MOD}+End`);
    await expect.poll(() => activePos(page)).toEqual({ ri: ROWS - 1, ci: COLS - 1 });
    await page.keyboard.press(`${MOD}+Home`);
    await expect.poll(() => activePos(page)).toEqual({ ri: 0, ci: 0 });
  });

  test('page down moves by a screen and scrolls the active row into view', async ({ page }) => {
    const before = await viewport(page).evaluate((el) => el.scrollTop);
    await page.keyboard.press('PageDown');
    const pos = await activePos(page);
    expect(pos.ri).toBeGreaterThan(5);
    await page.keyboard.press(`${MOD}+ArrowDown`);
    await expect.poll(() => viewport(page).evaluate((el) => el.scrollTop)).toBeGreaterThanOrEqual(before);
    await expect(page.locator('.cg-cell-active')).toBeInViewport();
  });

  test('tab wraps to the next row at the last column', async ({ page }) => {
    await page.keyboard.press('End');
    await page.keyboard.press('Tab');
    expect(await activePos(page)).toEqual({ ri: 3, ci: 0 });
    await page.keyboard.press('Shift+Tab');
    expect(await activePos(page)).toEqual({ ri: 2, ci: COLS - 1 });
  });

  test('scrolling horizontally to a far column follows the active cell', async ({ page }) => {
    await page.keyboard.press('End');
    await expect(page.locator('.cg-cell-active')).toBeInViewport();
    expect((await viewport(page).evaluate((el) => el.scrollLeft))).toBeGreaterThan(100);
  });
});

test.describe('editing', () => {
  test.beforeEach(async ({ page }) => {
    await openDemo(page, '');
  });

  test('typing replaces the content and Enter commits and moves down', async ({ page }) => {
    await activate(page, 4, COMPANY);
    await page.keyboard.type('Acme Robotics');
    await expect(page.locator('.cg-cell-editor')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('.cg-cell-editor')).toHaveCount(0);
    expect(await textOf(page, 4, COMPANY)).toBe('Acme Robotics');
    expect(await activePos(page)).toEqual({ ri: 5, ci: COMPANY });
  });

  test('F2 edits in place and Escape cancels', async ({ page }) => {
    await activate(page, 4, OWNER);
    const original = await textOf(page, 4, OWNER);
    await page.keyboard.press('F2');
    await expect(page.locator('.cg-cell-editor')).toBeVisible();
    await page.keyboard.press(`${MOD}+a`);
    await page.keyboard.type('Nobody');
    await page.keyboard.press('Escape');
    await expect(page.locator('.cg-cell-editor')).toHaveCount(0);
    expect(await textOf(page, 4, OWNER)).toBe(original);
  });

  test('double click starts editing and Tab saves and moves right', async ({ page }) => {
    await cell(page, 6, COMPANY).dblclick();
    await expect(page.locator('.cg-cell-editor')).toBeVisible();
    await page.keyboard.press(`${MOD}+a`);
    await page.keyboard.type('Tab Test');
    await page.keyboard.press('Tab');
    expect(await textOf(page, 6, COMPANY)).toBe('Tab Test');
    expect(await activePos(page)).toEqual({ ri: 6, ci: 1 });
  });

  test('numeric columns parse what is typed', async ({ page }) => {
    await activate(page, 4, SEATS);
    await page.keyboard.type('1234');
    await page.keyboard.press('Enter');
    expect(await textOf(page, 4, SEATS)).toMatch(/1,?234/);
  });

  test('Delete clears the selected cells and Ctrl+Z restores them', async ({ page }) => {
    await activate(page, 7, OWNER);
    const original = await textOf(page, 7, OWNER);
    expect(original).not.toBe('');
    await page.keyboard.press('Delete');
    await expect.poll(() => textOf(page, 7, OWNER)).toBe('');
    await page.keyboard.press(`${MOD}+z`);
    await expect.poll(() => textOf(page, 7, OWNER)).toBe(original);
    await page.keyboard.press(`${MOD}+Shift+z`);
    await expect.poll(() => textOf(page, 7, OWNER)).toBe('');
  });

  test('Space toggles an editable boolean cell', async ({ page }) => {
    const box = cell(page, 3, 12).locator('input[type="checkbox"]');
    await scrollGrid(page, { left: 1e6 });
    // Clicking the checkbox itself toggles it, so click the cell's corner to make it active
    await cell(page, 3, 12).click({ position: { x: 3, y: 3 } });
    await expect(cell(page, 3, 12)).toHaveClass(/cg-cell-active/);
    const was = await box.isChecked();
    await page.keyboard.press('Space');
    await expect.poll(() => box.isChecked()).toBe(!was);
  });
});

test.describe('copy and paste', () => {
  test.beforeEach(async ({ page }) => {
    await openDemo(page, '');
  });

  test('copy then paste moves a value between cells', async ({ page, browserName }) => {
    test.fixme(browserName === 'firefox', FIREFOX_COPY_BUG);
    const source = await textOf(page, 0, OWNER);
    await activate(page, 0, OWNER);
    await page.keyboard.press(`${MOD}+c`);
    await activate(page, 9, OWNER);
    await page.keyboard.press(`${MOD}+v`);
    await expect.poll(() => textOf(page, 9, OWNER)).toBe(source);
  });

  test('a copied block pastes at the top-left of the selection', async ({ page, browserName }) => {
    test.fixme(browserName === 'firefox', FIREFOX_COPY_BUG);
    const a = [await textOf(page, 0, OWNER), await textOf(page, 1, OWNER)];
    await activate(page, 0, OWNER);
    await cell(page, 1, OWNER).click({ modifiers: ['Shift'] });
    await page.keyboard.press(`${MOD}+c`);
    await activate(page, 12, OWNER);
    await page.keyboard.press(`${MOD}+v`);
    await expect.poll(() => textOf(page, 12, OWNER)).toBe(a[0]);
    expect(await textOf(page, 13, OWNER)).toBe(a[1]);
  });

  test('pasting tab separated text fills a block and converts by column type', async ({ page }) => {
    await activate(page, 14, OWNER);
    await pasteText(page, 'Ada Lovelace\t100\nGrace Hopper\t200');
    await expect.poll(() => textOf(page, 14, OWNER)).toBe('Ada Lovelace');
    expect(await textOf(page, 15, OWNER)).toBe('Grace Hopper');
    // Column 4 is currency
    expect(await textOf(page, 14, 4)).toBe('$100');
    expect(await textOf(page, 15, 4)).toBe('$200');
  });

  test('a single pasted value fills the whole selected range', async ({ page }) => {
    await activate(page, 3, OWNER);
    await cell(page, 5, OWNER).click({ modifiers: ['Shift'] });
    await pasteText(page, 'Everyone');
    await expect.poll(() => textOf(page, 5, OWNER)).toBe('Everyone');
    expect(await textOf(page, 3, OWNER)).toBe('Everyone');
    expect(await textOf(page, 4, OWNER)).toBe('Everyone');
  });

  test('Ctrl+X cuts the cell', async ({ page, browserName }) => {
    test.fixme(browserName === 'firefox', FIREFOX_COPY_BUG);
    await activate(page, 15, OWNER);
    const original = await textOf(page, 15, OWNER);
    await page.keyboard.press(`${MOD}+x`);
    await expect.poll(() => textOf(page, 15, OWNER)).toBe('');
    await activate(page, 16, OWNER);
    await page.keyboard.press(`${MOD}+v`);
    await expect.poll(() => textOf(page, 16, OWNER)).toBe(original);
  });
});

test.describe('fill handle', () => {
  test.beforeEach(async ({ page }) => {
    await openDemo(page, '');
  });

  test('dragging the handle continues a numeric series', async ({ page }) => {
    await activate(page, 0, SEATS);
    await page.keyboard.type('10');
    await page.keyboard.press('Enter');
    await page.keyboard.type('20');
    await page.keyboard.press('Enter');
    await activate(page, 0, SEATS);
    await cell(page, 1, SEATS).click({ modifiers: ['Shift'] });

    const handle = page.locator('.cg-fill-handle');
    await expect(handle).toHaveCount(1);
    const from = await centre(handle);
    const to = await centre(cell(page, 4, SEATS));
    await mouseDrag(page, from, to, 20);
    await expect.poll(() => textOf(page, 4, SEATS)).toBe('50');
    expect(await textOf(page, 2, SEATS)).toBe('30');
    expect(await textOf(page, 3, SEATS)).toBe('40');
  });

  test('Ctrl+D fills the selection down from its first row', async ({ page }) => {
    await activate(page, 10, OWNER);
    const first = await textOf(page, 10, OWNER);
    await cell(page, 13, OWNER).click({ modifiers: ['Shift'] });
    await page.keyboard.press(`${MOD}+d`);
    await expect.poll(() => textOf(page, 13, OWNER)).toBe(first);
    expect(await textOf(page, 11, OWNER)).toBe(first);
  });
});
