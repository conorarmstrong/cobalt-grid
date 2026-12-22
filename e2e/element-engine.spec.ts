import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { serveElementPage } from './element-fixture';
import { S } from './element-selectors';

/**
 * An engine the app made, shown in <cobalt-grid>: the source of a transposed view in one element and the view in another, and undo and
 * redo from the keyboard in the sideways grid acting on the source. The page makes the engines with the modules of core.
 * Build the packages first:
 *   npm run build:packages
 */
const PAGE = path.join(process.cwd(), 'e2e/fixtures/element-engine.html');
const CORE = path.join(process.cwd(), 'packages/core/dist');

async function open(page: Page): Promise<void> {
  await serveElementPage(page, '**/en/**', readFileSync(PAGE));
  // Registered last, so it is asked first: core's modules for the page
  await page.route('**/en/core/**', (route) => route.fulfill({ path: path.join(CORE, new URL(route.request().url()).pathname.split('/en/core/')[1]), contentType: 'text/javascript' }));
  await page.goto('/en/index.html');
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
  // The editing code loads after the grid is drawn
  await expect(page.locator(`#main ${S.row}[data-ri="0"]`)).toBeVisible();
  await page.waitForFunction(() => Boolean((window as never as { main: { edit: unknown }; side: { edit: unknown } }).main.edit && (window as never as { side: { edit: unknown } }).side.edit));
}

const cell = (page: Page, id: string, ri: number, ci: number): Locator => page.locator(`#${id} ${S.row}[data-ri="${ri}"] ${S.cell}[data-ci="${ci}"]`);
const stored = (page: Page, id: number, key: string): Promise<unknown> =>
  page.evaluate(([i, k]) => (window as never as { source: { getRowById(id: number): { data: Record<string, unknown> } } }).source.getRowById(i as number).data[k as string], [id, key]);

/** Select a cell, type over it and commit, all by keyboard, so it runs the same in every browser */
async function type(page: Page, id: string, ri: number, ci: number, text: string): Promise<void> {
  await cell(page, id, ri, ci).click();
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

test.describe('an engine of the app in the element', () => {
  test('the element shows the engine, and the sideways grid follows it', async ({ page }) => {
    await open(page);
    expect(await page.evaluate(() => (window as never as { main: { engine: unknown } }).main.engine === (window as never as { source: unknown }).source)).toBe(true);
    await expect(cell(page, 'main', 0, 0)).toHaveText('Ann');
    // Row 0 of the sideways grid is the Name field, and column 1 is the first record
    await expect(cell(page, 'side', 0, 1)).toHaveText('Ann');
    await page.evaluate(() => (window as never as { source: { updateCell(r: number, c: string, v: unknown): void } }).source.updateCell(1, 'name', 'Anna'));
    await expect(cell(page, 'side', 0, 1)).toHaveText('Anna');
  });

  test('Ctrl+Z and Ctrl+Y in the sideways grid undo and redo the source edit in both grids', async ({ page }) => {
    await open(page);
    await type(page, 'side', 0, 1, 'Zoe');
    await expect(cell(page, 'main', 0, 0)).toHaveText('Zoe');
    expect(await stored(page, 1, 'name')).toBe('Zoe');
    await cell(page, 'side', 0, 2).click();
    await page.keyboard.press('Control+z');
    await expect(cell(page, 'main', 0, 0)).toHaveText('Ann');
    await expect(cell(page, 'side', 0, 1)).toHaveText('Ann');
    expect(await stored(page, 1, 'name')).toBe('Ann');
    await page.keyboard.press('Control+y');
    await expect(cell(page, 'main', 0, 0)).toHaveText('Zoe');
    await expect(cell(page, 'side', 0, 1)).toHaveText('Zoe');
  });

  test('an edit in the source grid is undone from the sideways grid', async ({ page }) => {
    await open(page);
    await type(page, 'main', 1, 0, 'Bea');
    await expect(cell(page, 'side', 0, 2)).toHaveText('Bea');
    await cell(page, 'side', 0, 1).click();
    await page.keyboard.press('Control+z');
    await expect(cell(page, 'main', 1, 0)).toHaveText('Bob');
    await expect(cell(page, 'side', 0, 2)).toHaveText('Bob');
  });

  test('a letter typed straight after a press keeps its editor', async ({ page }) => {
    await open(page);
    // The gestures load when a pointer first comes over the grid
    await cell(page, 'main', 0, 0).click();
    const box = (await cell(page, 'main', 1, 0).boundingBox())!;
    await page.mouse.move(box.x + 10, box.y + 10);
    // The key comes before any timer the press started has run, as it can on a busy machine
    await page.evaluate(([x, y]) => {
      const root = (window as never as { main: HTMLElement }).main.shadowRoot!;
      root.elementFromPoint(x, y)!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, composed: true, clientX: x, clientY: y, button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
      root.querySelector('.grid')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'B', bubbles: true, composed: true, cancelable: true }));
    }, [box.x + 10, box.y + 10]);
    await page.waitForTimeout(100);
    await page.keyboard.type('ea');
    await page.keyboard.press('Enter');
    await expect(cell(page, 'main', 1, 0)).toHaveText('Bea');
  });

  test('swapping the engine and clearing it, and the engine of the app is left alone', async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      const w = window as never as { side: { engine: unknown }; view: { engine: unknown }; GridEngine: new (o: unknown) => unknown; other: unknown };
      w.other = new w.GridEngine({ columns: [{ key: 'v', title: 'V', width: 100 }], rows: [{ id: 1, v: 'Other' }] });
      w.side.engine = w.other;
    });
    await expect(cell(page, 'side', 0, 0)).toHaveText('Other');
    await page.evaluate(() => ((window as never as { side: { engine: unknown } }).side.engine = null));
    await expect(page.locator(`#side ${S.row}[data-ri="0"]`)).toHaveCount(0);
    await page.evaluate(() => {
      const w = window as never as { side: { engine: unknown }; view: { engine: unknown } };
      w.side.engine = w.view.engine;
    });
    await expect(cell(page, 'side', 0, 1)).toHaveText('Ann');
    // The source was never destroyed: it still tells the grids
    await page.evaluate(() => (window as never as { source: { updateCell(r: number, c: string, v: unknown): void } }).source.updateCell(2, 'name', 'Still'));
    await expect(cell(page, 'main', 1, 0)).toHaveText('Still');
    await expect(cell(page, 'side', 0, 2)).toHaveText('Still');
  });
});
