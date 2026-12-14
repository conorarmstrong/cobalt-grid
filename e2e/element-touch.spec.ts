import { expect, test, type Page } from '@playwright/test';
import { serveElementPage } from './element-fixture';
import { S } from './element-selectors';

/**
 * Touch and pen in the <cobalt-grid> element, left to right and right to left. The element runs the same gestures as the React
 * grid. Chromium gets real touch input through the DevTools protocol. Firefox and WebKit have no way to send a drag, so they get the
 * pointer events a touch screen would send, dispatched by the page. Build the bundle first:
 *   node packages/web-components/scripts/build-bundle.mjs
 */
test.use({ hasTouch: true });

type Pt = { x: number; y: number };

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<style>body{margin:0;padding:16px;font-family:system-ui,sans-serif}cobalt-grid{display:block}</style></head>
<body><cobalt-grid id="grid" height="360px" context-menu></cobalt-grid>
<script type="module">
import './cobalt-grid.bundle.js';
const grid = document.getElementById('grid');
if (new URLSearchParams(location.search).get('dir')) grid.setAttribute('dir', 'rtl');
grid.columns = [
  { key: 'name', title: 'Name', width: 160 },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 100 },
  { key: 'team', title: 'Team', width: 120 },
  { key: 'wide', title: 'Wide', width: 1400 },
];
grid.rows = Array.from({ length: 60 }, (_, i) => ({ id: i + 1, name: 'Item ' + (i + 1), qty: i + 1, team: 't' + (i % 3), wide: 'w' }));
window.seen = [];
grid.addEventListener('cobalt-swipe-action', (e) => window.seen.push(['swipe', e.detail.key, e.detail.rowId]));
grid.addEventListener('cobalt-refresh', (e) => { window.seen.push(['refresh']); e.detail.waitUntil(new Promise((r) => setTimeout(r, 400))); });
if (new URLSearchParams(location.search).get('swipe') !== '0') {
  grid.swipeActions = { left: [{ key: 'del', label: 'Delete', tone: 'danger' }], right: [{ key: 'star', label: 'Star' }] };
  grid.onRefresh = () => undefined;
}
window.grid = grid;
window.__ready = true;
</script></body></html>`;

async function open(page: Page, query = ''): Promise<void> {
  await serveElementPage(page, '**/et/**', PAGE);
  await page.goto(`/et/index.html${query}`);
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
  await page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri]`).first().waitFor();
}

/** The touch code is in once the root has taken its class */
async function touchLoaded(page: Page): Promise<void> {
  await page.locator('cobalt-grid .wrap.cg-root').waitFor({ state: 'attached' });
  await page.waitForTimeout(150);
}

interface Finger {
  down(p: Pt): Promise<void>;
  move(p: Pt): Promise<void>;
  up(): Promise<void>;
}

async function makeFinger(page: Page, browserName: string): Promise<Finger> {
  await touchLoaded(page);
  if (browserName === 'chromium') {
    const cdp = await page.context().newCDPSession(page);
    const send = (type: string, p?: Pt) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y, id: 1 }] : [] });
    return {
      down: (p) => send('touchStart', p).then(() => undefined),
      move: (p) => send('touchMove', p).then(() => undefined),
      up: () => send('touchEnd').then(() => undefined),
    };
  }
  const fire = (type: string, p: Pt | null) =>
    page.evaluate(
      ([t, pt]) => {
        const at = pt as Pt | null;
        const w = window as unknown as { __last?: Pt; grid: { shadowRoot: ShadowRoot } };
        if (at) w.__last = at;
        const pos = at ?? w.__last ?? { x: 0, y: 0 };
        // The page cannot see into the shadow root, so the element is asked for what is under the finger
        const el = w.grid.shadowRoot.elementFromPoint(pos.x, pos.y) ?? document.body;
        el.dispatchEvent(
          new PointerEvent(t as string, { pointerId: 7, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true, composed: true, clientX: pos.x, clientY: pos.y, button: 0, buttons: t === 'pointerup' ? 0 : 1 })
        );
      },
      [type, p] as const
    );
  return { down: (p) => fire('pointerdown', p), move: (p) => fire('pointermove', p), up: () => fire('pointerup', null) };
}

const centre = async (page: Page, selector: string): Promise<Pt> => {
  const box = (await page.locator(selector).first().boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
const cellSel = (ri: number, ci: number) => `cobalt-grid ${S.row}[data-ri="${ri}"] ${S.cell}[data-ci="${ci}"]`;
const headerSel = (key: string) => `cobalt-grid .cg-header-cell[data-col-key="${key}"]`;

async function drag(f: Finger, page: Page, from: Pt, to: Pt, steps = 12): Promise<void> {
  await f.down(from);
  for (let i = 1; i <= steps; i++) {
    await f.move({ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps });
    await page.waitForTimeout(16);
  }
  await f.up();
}

const range = (page: Page) =>
  page.evaluate(() => {
    const r = (window as unknown as { grid: { gridEngine: { getState(): { selectionRanges: Array<{ start: { rowIndex: number; colIndex: number }; end: { rowIndex: number; colIndex: number } }> } } } }).grid.gridEngine.getState().selectionRanges.at(-1);
    return r ? [r.start.rowIndex, r.start.colIndex, r.end.rowIndex, r.end.colIndex] : null;
  });
const widthOf = async (page: Page, key: string) => (await page.locator(headerSel(key)).first().boundingBox())!.width;

for (const [label, query] of [
  ['left to right', ''],
  ['right to left', '?dir=rtl'],
] as const) {
  const rtl = query !== '';
  test.describe(`element touch, ${label}`, () => {
    test.beforeEach(async ({ page }) => open(page, query));

    test('a long press on a cell opens the context menu', async ({ page, browserName }) => {
      const f = await makeFinger(page, browserName);
      const c = await centre(page, cellSel(3, 1));
      await f.down(c);
      await page.waitForTimeout(700);
      await f.up();
      await expect(page.locator('cobalt-grid .popover')).toBeVisible();
    });

    test('a tap shows the corner handles, and dragging one extends the selection', async ({ page, browserName }) => {
      const f = await makeFinger(page, browserName);
      // A press by a finger turns the handles on, and a selection gives them somewhere to be
      await page.locator(cellSel(2, 0)).click();
      const target = await centre(page, cellSel(2, 0));
      await drag(f, page, target, target, 2);
      await expect(page.locator('cobalt-grid .cg-touch-handle')).toHaveCount(2);
      await expect(page.locator('cobalt-grid .wrap')).toHaveClass(/cg-touch/);
      const end = await centre(page, 'cobalt-grid [data-touch-handle="end"]');
      const here = await centre(page, cellSel(2, 0));
      const there = await centre(page, cellSel(4, 2));
      await drag(f, page, end, { x: end.x + there.x - here.x, y: end.y + there.y - here.y }, 10);
      await expect.poll(() => range(page)).toEqual([2, 0, 4, 2]);
    });

    test('a finger resizes a column from the edge of its header', async ({ page, browserName }) => {
      const f = await makeFinger(page, browserName);
      const before = await widthOf(page, 'qty');
      const box = (await page.locator(headerSel('qty')).first().boundingBox())!;
      const edge = { x: rtl ? box.x + 6 : box.x + box.width - 6, y: box.y + box.height / 2 };
      await drag(f, page, edge, { x: edge.x + (rtl ? -50 : 50), y: edge.y });
      await expect.poll(async () => Math.abs((await widthOf(page, 'qty')) - before - 50)).toBeLessThan(4);
    });

    test('a long press then a drag moves a column', async ({ page, browserName }) => {
      const f = await makeFinger(page, browserName);
      const from = await centre(page, headerSel('name'));
      const to = await centre(page, headerSel('team'));
      const order = () => page.locator('cobalt-grid .cg-header-cell[data-col-key]').evaluateAll((els, flip) => els.map((e) => ({ k: e.getAttribute('data-col-key'), x: e.getBoundingClientRect().left })).sort((a, b) => (flip ? b.x - a.x : a.x - b.x)).map((e) => e.k), rtl);
      await f.down(from);
      await page.waitForTimeout(650);
      await expect(page.locator(headerSel('name'))).toHaveClass(/cg-touch-lift/);
      for (let i = 1; i <= 10; i++) {
        await f.move({ x: from.x + ((to.x + (rtl ? -20 : 20) - from.x) * i) / 10, y: from.y });
        await page.waitForTimeout(16);
      }
      await f.up();
      await expect.poll(async () => (await order()).indexOf('name')).toBeGreaterThan(1);
    });

    test('a swipe to the left shows the buttons of that side, and a button fires cobalt-swipe-action', async ({ page, browserName }) => {
      const f = await makeFinger(page, browserName);
      const c = await centre(page, cellSel(2, 1));
      // `left` is the direction of the swipe, in a mirrored grid too
      await drag(f, page, c, { x: c.x - 180, y: c.y + 1 }, 10);
      await expect(page.locator('cobalt-grid .cg-swipe-actions.cg-swipe-left')).toBeVisible();
      const button = page.locator('cobalt-grid .cg-swipe-actions .cg-swipe-btn[data-swipe-action="del"]');
      await expect(button).toBeVisible();
      await button.click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { seen: unknown[] }).seen)).toEqual([['swipe', 'del', 3]]);
      await expect(page.locator('cobalt-grid .cg-swipe-actions')).toHaveCount(0);
    });

    test('a swipe to the right shows the other list', async ({ page, browserName }) => {
      const f = await makeFinger(page, browserName);
      const c = await centre(page, cellSel(1, 1));
      await drag(f, page, c, { x: c.x + 180, y: c.y + 1 }, 10);
      await expect(page.locator('cobalt-grid .cg-swipe-actions.cg-swipe-right')).toBeVisible();
    });

    test('the cell menu lists the swipe actions, and choosing one fires cobalt-swipe-action', async ({ page }) => {
      await page.locator(cellSel(2, 1)).click();
      await page.keyboard.press('Shift+F10');
      const group = page.locator('cobalt-grid .popover .mgrp', { hasText: 'Row actions' });
      await expect(group).toBeVisible();
      await expect(page.locator('cobalt-grid .popover .mi', { hasText: 'Star' })).toBeVisible();
      await page.locator('cobalt-grid .popover .mi.danger', { hasText: 'Delete' }).click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { seen: unknown[] }).seen)).toEqual([['swipe', 'del', 3]]);
    });

    test('dragging a handle to the end edge scrolls the sheet', async ({ page, browserName }) => {
      const f = await makeFinger(page, browserName);
      await page.locator(cellSel(1, 0)).click();
      const target = await centre(page, cellSel(1, 0));
      await drag(f, page, target, target, 2);
      const end = await centre(page, 'cobalt-grid [data-touch-handle="end"]');
      const vp = (await page.locator(`cobalt-grid ${S.viewport}`).boundingBox())!;
      await f.down(end);
      for (let i = 1; i <= 6; i++) {
        await f.move({ x: end.x + ((rtl ? vp.x + 4 : vp.x + vp.width - 4) - end.x) * (i / 6), y: end.y });
        await page.waitForTimeout(16);
      }
      await page.waitForTimeout(500);
      await f.up();
      await expect.poll(() => page.locator(`cobalt-grid ${S.viewport}`).evaluate((el) => Math.abs(el.scrollLeft))).toBeGreaterThan(40);
    });
  });
}

test.describe('element touch, loading', () => {
  // With no touch screen, the device does not report a coarse pointer
  test.use({ hasTouch: false });

  test('a grid with no option does not load the touch code until a finger touches it', async ({ page }) => {
    await open(page, '?swipe=0');
    await page.waitForTimeout(300);
    await expect(page.locator('cobalt-grid .wrap.cg-root')).toHaveCount(0);
    await page.evaluate(() => {
      const w = window as unknown as { grid: { shadowRoot: ShadowRoot } };
      w.grid.shadowRoot.querySelector('.cg-viewport')!.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', isPrimary: true, bubbles: true, composed: true }));
    });
    await expect(page.locator('cobalt-grid .wrap.cg-root')).toHaveCount(1);
  });

  test('a mouse press never loads it, and setting swipeActions does', async ({ page }) => {
    await open(page, '?swipe=0');
    await page.locator(cellSel(2, 1)).click();
    await page.waitForTimeout(300);
    await expect(page.locator('cobalt-grid .wrap.cg-root')).toHaveCount(0);
    await page.evaluate(() => {
      (window as unknown as { grid: { swipeActions: unknown } }).grid.swipeActions = { left: [{ key: 'x', label: 'X' }] };
    });
    await expect(page.locator('cobalt-grid .wrap.cg-root.cg-swipe-on')).toHaveCount(1);
  });
});

test.describe('element touch, pull to refresh', () => {
  test('pulling down at the top calls onRefresh and fires cobalt-refresh, and the busy mark waits for waitUntil', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'A pull is made of touch events, which only Chromium can send');
    await open(page);
    const f = await makeFinger(page, browserName);
    const vp = (await page.locator(`cobalt-grid ${S.viewport}`).boundingBox())!;
    const from = { x: vp.x + vp.width / 2, y: vp.y + 60 };
    await f.down(from);
    for (let i = 1; i <= 12; i++) {
      await f.move({ x: from.x, y: from.y + i * 16 });
      await page.waitForTimeout(16);
    }
    await expect(page.locator('cobalt-grid .cg-pull-refresh')).toHaveClass(/cg-pull-ready/);
    await f.up();
    await expect(page.locator('cobalt-grid .cg-pull-refresh')).toHaveAttribute('aria-busy', 'true');
    await expect.poll(() => page.evaluate(() => (window as unknown as { seen: unknown[] }).seen)).toEqual([['refresh']]);
    await expect(page.locator('cobalt-grid .cg-pull-refresh')).toHaveCount(0);
  });
});
