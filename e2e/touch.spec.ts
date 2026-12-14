import { expect, test, type Page } from '@playwright/test';
import { cell, centre, header, mouseDrag, viewport } from './helpers';

/**
 * Touch and pen. Chromium gets real touch input through the DevTools protocol. Firefox and WebKit have no way to
 * send a drag, so they get the same pointer events a touch screen would send, dispatched by the page. A real
 * tap works in WebKit and is used there.
 */
test.use({ hasTouch: true });

type Pt = { x: number; y: number };

interface Finger {
  down(p: Pt): Promise<void>;
  move(p: Pt): Promise<void>;
  up(): Promise<void>;
}

async function makeFinger(page: Page, browserName: string, pointerType: 'touch' | 'pen' = 'touch'): Promise<Finger> {
  // Touch support downloads just after the grid is drawn
  await page.waitForFunction(() => performance.getEntriesByType('resource').some((r) => r.name.includes('gestures/touch')));
  await page.waitForTimeout(150);
  if (browserName === 'chromium' && pointerType === 'touch') {
    const cdp = await page.context().newCDPSession(page);
    const send = (type: string, p?: Pt) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y, id: 1 }] : [] });
    return {
      down: (p) => send('touchStart', p).then(() => undefined),
      move: (p) => send('touchMove', p).then(() => undefined),
      up: () => send('touchEnd').then(() => undefined),
    };
  }
  const fire = (type: string, p: Pt | null) =>
    page.evaluate(
      ([t, pt, kind]) => {
        const at = pt as Pt | null;
        const target = at ? (document.elementFromPoint(at.x, at.y) ?? document.body) : document.body;
        const last = (window as unknown as { __last?: Pt }).__last ?? { x: 0, y: 0 };
        if (at) (window as unknown as { __last?: Pt }).__last = at;
        const pos = at ?? last;
        const el = t === 'pointerdown' ? target : (document.elementFromPoint(pos.x, pos.y) ?? document.body);
        el.dispatchEvent(
          new PointerEvent(t as string, {
            pointerId: 7,
            pointerType: kind as string,
            isPrimary: true,
            bubbles: true,
            cancelable: true,
            composed: true,
            clientX: pos.x,
            clientY: pos.y,
            button: 0,
            buttons: t === 'pointerup' ? 0 : 1,
          })
        );
      },
      [type, p, pointerType] as const
    );
  return {
    down: (p) => fire('pointerdown', p),
    move: (p) => fire('pointermove', p),
    up: () => fire('pointerup', null),
  };
}

async function openTouch(page: Page, query = ''): Promise<void> {
  // The dev server loads more than the default 250 resource entries, and makeFinger looks for one of them
  await page.addInitScript(() => performance.setResourceTimingBufferSize(5000));
  await page.goto(`/${query}#/touch`);
  await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri]').first().waitFor({ timeout: 90_000 });
}

async function drag(f: Finger, page: Page, from: Pt, to: Pt, steps = 12, gap = 16): Promise<void> {
  await f.down(from);
  for (let i = 1; i <= steps; i++) {
    await f.move({ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps });
    await page.waitForTimeout(gap);
  }
  await f.up();
}

const scrollTop = (page: Page) => viewport(page).evaluate((el) => el.scrollTop);
const scrollLeft = (page: Page) => viewport(page).evaluate((el) => el.scrollLeft);
const widthOf = async (page: Page, key: string) => (await header(page, key).boundingBox())!.width;
/** Column keys in column order: left to right, or right to left in a mirrored grid */
const headerKeys = (page: Page, rtl: boolean) =>
  page.locator('.cg-header-cell[data-col-key]').evaluateAll(
    (els, flip) =>
      els
        .map((e) => ({ k: e.getAttribute('data-col-key'), x: e.getBoundingClientRect().left }))
        .sort((a, b) => (flip ? b.x - a.x : a.x - b.x))
        .map((e) => e.k),
    rtl
  );

for (const [label, query] of [
  ['left to right', ''],
  ['right to left', '?dir=rtl'],
  ['at 150%', '?zoom=1.5'],
] as const) {
  test.describe(`touch, ${label}`, () => {
    test.beforeEach(async ({ page }) => openTouch(page, query));

    test('a finger resizes a column from its edge', async ({ page, browserName }) => {
      const f = await makeFinger(page, browserName);
      const head = header(page, 'region');
      const before = await widthOf(page, 'region');
      const box = (await head.boundingBox())!;
      const rtl = query.includes('rtl');
      const edge = { x: rtl ? box.x + 6 : box.x + box.width - 6, y: box.y + box.height / 2 };
      await drag(f, page, edge, { x: edge.x + (rtl ? -60 : 60), y: edge.y });
      await expect.poll(async () => Math.abs((await widthOf(page, 'region')) - before - 60)).toBeLessThan(4);
    });

    test('a pen resizes a column too', async ({ page, browserName }) => {
      const f = await makeFinger(page, browserName, 'pen');
      const before = await widthOf(page, 'qty');
      const box = (await header(page, 'qty').boundingBox())!;
      const rtl = query.includes('rtl');
      const edge = { x: rtl ? box.x + 5 : box.x + box.width - 5, y: box.y + box.height / 2 };
      await drag(f, page, edge, { x: edge.x + (rtl ? 40 : -40), y: edge.y });
      await expect.poll(async () => Math.abs((await widthOf(page, 'qty')) - before + 40)).toBeLessThan(4);
    });

    test('a long press then a drag moves a column', async ({ page, browserName }) => {
      const f = await makeFinger(page, browserName);
      const from = await centre(header(page, 'region'));
      const to = await centre(header(page, 'qty'));
      const rtl = query.includes('rtl');
      const before = await headerKeys(page, rtl);
      await f.down(from);
      await page.waitForTimeout(650);
      await expect(header(page, 'region')).toHaveClass(/cg-touch-lift/);
      for (let i = 1; i <= 10; i++) {
        await f.move({ x: from.x + ((to.x + (rtl ? -20 : 20) - from.x) * i) / 10, y: from.y });
        await page.waitForTimeout(16);
      }
      await expect(page.locator('.cg-touch-drop-after, .cg-touch-drop-before')).toHaveCount(1);
      await f.up();
      const after = await headerKeys(page, rtl);
      expect(after).not.toEqual(before);
      expect(after.indexOf('region')).toBeGreaterThan(after.indexOf('qty') - 1);
      expect(after.indexOf('region')).not.toBe(before.indexOf('region'));
    });

    test('a long press then a drop on the group panel groups by the column', async ({ page, browserName }) => {
      const f = await makeFinger(page, browserName);
      const from = await centre(header(page, 'region'));
      const panel = await centre(page.locator('.cg-group-panel').first());
      await f.down(from);
      await page.waitForTimeout(650);
      await f.move({ x: from.x, y: from.y - 20 });
      await f.move(panel);
      await page.waitForTimeout(60);
      await expect(page.locator('.cg-group-panel-over')).toHaveCount(1);
      await f.up();
      await expect(page.locator('.cg-group-panel .cg-chip')).toContainText('Region');
    });

    test('a row moves by its handle', async ({ page, browserName }) => {
      const f = await makeFinger(page, browserName);
      const grip = page.locator('.cg-row[data-ri="0"] .cg-drag-handle');
      const before = (await cell(page, 0, 0).innerText()).trim();
      const from = await centre(grip);
      const to = await centre(page.locator('.cg-row[data-ri="3"] .cg-drag-handle'));
      await drag(f, page, from, to);
      await expect.poll(async () => (await cell(page, 0, 0).innerText()).trim()).not.toBe(before);
      const ids = await Promise.all([0, 1, 2, 3, 4].map(async (i) => (await cell(page, i, 0).innerText()).trim()));
      expect(ids).toContain(before);
    });
  });
}

test.describe('touch on headers', () => {
  test.beforeEach(async ({ page }) => openTouch(page));

  test('a quick drag on a header scrolls the sheet sideways', async ({ page, browserName }) => {
    const f = await makeFinger(page, browserName);
    const c = await centre(header(page, 'region'));
    await drag(f, page, c, { x: c.x - 200, y: c.y }, 10);
    await expect.poll(() => scrollLeft(page)).toBeGreaterThan(100);
  });

  test('a tap on a header sorts by it, and the tap after it still lands', async ({ page, browserName }) => {
    test.skip(browserName === 'firefox', 'No real taps in Firefox');
    await makeFinger(page, browserName);
    const head = header(page, 'region');
    const c = await centre(head);
    await page.touchscreen.tap(c.x, c.y);
    await expect(head).toHaveAttribute('aria-sort', 'ascending');
    // Straight after, inside the old half second hold
    const target = cell(page, 2, 2);
    const t = await centre(target);
    await page.touchscreen.tap(t.x, t.y);
    await expect(target).toHaveClass(/cg-cell-active/);
  });

  test('a double tap on the edge of a header fits the column to its content', async ({ page, browserName }) => {
    const f = await makeFinger(page, browserName);
    const before = await widthOf(page, 'note');
    const box = (await header(page, 'note').boundingBox())!;
    const edge = { x: box.x + box.width - 6, y: box.y + box.height / 2 };
    for (let i = 0; i < 2; i++) {
      await f.down(edge);
      await f.up();
      await page.waitForTimeout(60);
    }
    await expect.poll(async () => Math.abs((await widthOf(page, 'note')) - before)).toBeGreaterThan(8);
  });
});

test.describe('touch on the body', () => {
  test.beforeEach(async ({ page }) => openTouch(page));

  test('a tap selects a cell and a double tap edits it', async ({ page, browserName }) => {
    test.skip(browserName === 'firefox', 'No real taps in Firefox');
    const target = cell(page, 2, 2);
    const c = await centre(target);
    await page.touchscreen.tap(c.x, c.y);
    await expect(target).toHaveClass(/cg-cell-active/);
    await page.touchscreen.tap(c.x, c.y);
    await expect(page.locator('.cg-cell-editing')).toHaveCount(1);
  });

  test('a one finger drag on the body scrolls it and selects nothing', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Needs real touch scrolling');
    const f = await makeFinger(page, browserName);
    const c = await centre(cell(page, 4, 2));
    await drag(f, page, c, { x: c.x, y: c.y - 250 }, 14);
    await expect.poll(() => scrollTop(page)).toBeGreaterThan(100);
    expect(await page.locator('.cg-cell-in-range').count()).toBeLessThanOrEqual(1);
  });

  test('a long press on a cell opens the context menu', async ({ page, browserName }) => {
    const f = await makeFinger(page, browserName);
    const c = await centre(cell(page, 3, 2));
    await f.down(c);
    await page.waitForTimeout(700);
    await f.up();
    await expect(page.locator('.cg-popover')).toBeVisible();
    await page.waitForTimeout(600);
    // The release did not pick an entry
    await expect(page.locator('.cg-popover')).toBeVisible();
  });

  test('a long press and release on a header opens the column menu', async ({ page, browserName }) => {
    const f = await makeFinger(page, browserName);
    const c = await centre(header(page, 'note'));
    await f.down(c);
    await page.waitForTimeout(650);
    await f.up();
    await expect(page.locator('.cg-popover')).toBeVisible();
  });

  test('round handles extend the selection and show only for touch', async ({ page, browserName }) => {
    const target = cell(page, 2, 1);
    await target.click();
    await expect(page.locator('.cg-touch-handle')).toHaveCount(0);
    const f = await makeFinger(page, browserName);
    const c = await centre(target);
    await drag(f, page, c, c, 2);
    // A tap by a finger or a pen turns the handles on
    await expect(page.locator('.cg-touch-handle')).toHaveCount(2);
    const end = await centre(page.locator('[data-touch-handle="end"]'));
    // The handle follows the finger, so the move is the distance between the two cells
    const here = await centre(cell(page, 2, 1));
    const there = await centre(cell(page, 4, 3));
    await drag(f, page, end, { x: end.x + there.x - here.x, y: end.y + there.y - here.y }, 10);
    await expect(page.locator('.cg-cell-in-range')).toHaveCount(9);
    const start = await centre(page.locator('[data-touch-handle="start"]'));
    const back = await centre(cell(page, 3, 2));
    await drag(f, page, start, { x: start.x + back.x - here.x, y: start.y + back.y - here.y }, 10);
    await expect(page.locator('.cg-cell-in-range')).toHaveCount(4);
    // The mouse turns them off again
    await cell(page, 1, 1).click();
    await expect(page.locator('.cg-touch-handle')).toHaveCount(0);
  });

  test('the fill handle works by touch', async ({ page, browserName }) => {
    const target = cell(page, 2, 5);
    await target.click();
    const f = await makeFinger(page, browserName);
    const c = await centre(target);
    await drag(f, page, c, c, 2);
    const source = (await target.innerText()).trim();
    const fill = page.locator('.cg-fill-handle');
    const box = (await fill.boundingBox())!;
    // Take hold well inside the handle's room and not on its drawn square
    const grip = { x: box.x + box.width / 2 - 8, y: box.y + box.height / 2 - 8 };
    const to = await centre(cell(page, 4, 5));
    await drag(f, page, grip, { x: to.x, y: to.y }, 10);
    // The text ends in a number, so the fill counts on from it
    expect(source).toBe('Order 3 note');
    await expect.poll(async () => (await cell(page, 4, 5).innerText()).trim()).toBe('Order 5 note');
  });

  test('a header and its buttons have room to be hit', async ({ page, browserName }) => {
    const f = await makeFinger(page, browserName);
    const c = await centre(cell(page, 1, 1));
    await drag(f, page, c, c, 2);
    const hit = await page.evaluate(() => {
      const btn = document.querySelector('.cg-header-cell[data-col-key="note"] .cg-header-menu-btn') as HTMLElement;
      const r = btn.getBoundingClientRect();
      const look = (dx: number, dy: number) =>
        document.elementFromPoint(r.left + r.width / 2 + dx, r.top + r.height / 2 + dy)?.closest('.cg-header-menu-btn') !== null;
      return { right: r.width, near: look(-10, 0), up: look(0, -10), far: look(-20, 0) };
    });
    expect(hit.right).toBeGreaterThanOrEqual(19);
    // 44px: 22 each way from the middle
    expect(hit.near).toBe(true);
    expect(hit.up).toBe(true);
    expect(hit.far).toBe(true);
  });
});

test.describe('scrolling while dragging a selection', () => {
  test('a press held on a cell at the bottom edge is a click, and scrolls nothing', async ({ page }) => {
    await openTouch(page);
    await page.waitForFunction(() => performance.getEntriesByType('resource').some((r) => r.name.includes('gestures/touch')));
    await page.waitForTimeout(150);
    const box = (await viewport(page).boundingBox())!;
    const c = await centre(cell(page, 1, 1));
    await page.mouse.move(c.x, box.y + box.height - 22);
    await page.mouse.down();
    await page.waitForTimeout(500);
    await page.mouse.up();
    expect(await scrollTop(page)).toBe(0);
    await expect(page.locator('.cg-cell-in-range')).toHaveCount(1);
  });

  test('a mouse drag past the bottom edge scrolls, faster the further it goes', async ({ page }) => {
    await openTouch(page);
    const box = (await viewport(page).boundingBox())!;
    const start = await centre(cell(page, 1, 1));
    const rates: number[] = [];
    for (const beyond of [4, 90]) {
      await viewport(page).evaluate((el) => (el.scrollTop = 0));
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(start.x, box.y + box.height + beyond, { steps: 6 });
      await page.waitForTimeout(500);
      rates.push(await scrollTop(page));
      await page.mouse.up();
    }
    expect(rates[0]).toBeGreaterThan(20);
    expect(rates[1]).toBeGreaterThan(rates[0] * 1.5);
    // The selection followed the scrolling
    await expect.poll(() => page.locator('.cg-cell-in-range').count()).toBeGreaterThan(10);
  });

  test('a drag to the end edge scrolls sideways, whichever way the sheet runs', async ({ page }) => {
    for (const dir of ['ltr', 'rtl']) {
      await openTouch(page, dir === 'rtl' ? '?dir=rtl' : '');
      const box = (await viewport(page).boundingBox())!;
      const start = await centre(cell(page, 1, 1));
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      const edge = dir === 'rtl' ? box.x - 30 : box.x + box.width + 30;
      await page.mouse.move(edge, start.y, { steps: 6 });
      await page.waitForTimeout(500);
      const left = await scrollLeft(page);
      await page.mouse.up();
      if (dir === 'rtl') expect(left).toBeLessThan(-30);
      else expect(left).toBeGreaterThan(30);
    }
  });

  test('a finger on a corner handle scrolls the sheet at the edge', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Needs real touch');
    await openTouch(page);
    const f = await makeFinger(page, browserName);
    const target = cell(page, 1, 1);
    const c = await centre(target);
    await drag(f, page, c, c, 2);
    const end = await centre(page.locator('[data-touch-handle="end"]'));
    const box = (await viewport(page).boundingBox())!;
    await f.down(end);
    await f.move({ x: end.x, y: box.y + box.height - 10 });
    await page.waitForTimeout(40);
    await f.move({ x: end.x, y: box.y + box.height - 3 });
    await page.waitForTimeout(700);
    const top = await scrollTop(page);
    await f.up();
    expect(top).toBeGreaterThan(60);
    // The range reaches rows that were below the edge
    const lastRow = await page
      .locator('.cg-cell-in-range')
      .evaluateAll((els) => Math.max(...els.map((e) => Number(e.closest('[data-ri]')?.getAttribute('data-ri')))));
    expect(lastRow).toBeGreaterThan(14);
  });

  test('a drag at 150% moves at the speed of the sheet, not of the screen', async ({ page }) => {
    const speeds: number[] = [];
    for (const query of ['', '?zoom=1.5']) {
      await openTouch(page, query);
      const box = (await viewport(page).boundingBox())!;
      const start = await centre(cell(page, 1, 1));
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(start.x, box.y + box.height + 40, { steps: 6 });
      await page.waitForTimeout(600);
      speeds.push(await scrollTop(page));
      await page.mouse.up();
    }
    expect(speeds[1]).toBeGreaterThan(speeds[0] * 0.5);
    expect(speeds[1]).toBeLessThan(speeds[0] * 1.6);
  });

  test('a scaled sheet of a million rows scrolls at a sane rate', async ({ page }) => {
    await openTouch(page, '?rows=1000000');
    const box = (await viewport(page).boundingBox())!;
    const start = await centre(cell(page, 1, 1));
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x, box.y + box.height + 40, { steps: 6 });
    await page.waitForTimeout(800);
    await page.mouse.up();
    const last = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('.cg-viewport .cg-body .cg-row[data-ri]'));
      return Math.max(...rows.map((r) => Number(r.getAttribute('data-ri'))));
    });
    // About 2000px a second at this depth is some 55 rows a second; 3.6 times more would be a bug
    expect(last).toBeGreaterThan(40);
    expect(last).toBeLessThan(400);
  });

  test('moving a column by mouse scrolls the header sideways at the edge', async ({ page }) => {
    test.skip(test.info().project.name !== 'chromium', 'HTML5 drag is driven in Chromium only');
    await openTouch(page);
    const box = (await viewport(page).boundingBox())!;
    const from = await centre(header(page, 'region'));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 20, from.y, { steps: 3 });
    await page.mouse.move(box.x + box.width - 6, from.y, { steps: 8 });
    await page.waitForTimeout(900);
    const left = await scrollLeft(page);
    await page.mouse.up();
    expect(left).toBeGreaterThan(20);
  });
});

test.describe('mouse is left alone', () => {
  test('a mouse drag still selects and a mouse resize still resizes', async ({ page }) => {
    await openTouch(page);
    await mouseDrag(page, await centre(cell(page, 1, 1)), await centre(cell(page, 2, 2)));
    await expect(page.locator('.cg-cell-in-range')).toHaveCount(4);
    await expect(page.locator('.cg-touch-handle')).toHaveCount(0);
    const head = header(page, 'name');
    const width = await widthOf(page, 'name');
    const grip = await centre(head.locator('.cg-resize-handle'));
    await mouseDrag(page, grip, { x: grip.x + 50, y: grip.y });
    await expect.poll(async () => Math.abs((await widthOf(page, 'name')) - width - 50)).toBeLessThan(4);
  });
});

test.describe('the grid is named and passes attributes on', () => {
  test('aria-label sits on the grid, data-* on the outer element, and a row header is a rowheader', async ({ page }) => {
    await openTouch(page);
    await expect(viewport(page)).toHaveAttribute('role', 'grid');
    await expect(viewport(page)).toHaveAttribute('aria-label', 'Orders');
    await expect(page.locator('.cg-root').first()).toHaveAttribute('data-testid', 'touch-grid');
    await expect(page.locator('.cg-root').first()).not.toHaveAttribute('aria-label', /.*/);
    const role = await page.locator('.cg-row[data-ri="0"] [data-ci="1"]').getAttribute('role');
    expect(role).toBe('rowheader');
    expect(await page.locator('.cg-row[data-ri="0"] [data-ci="2"]').getAttribute('role')).toBe('gridcell');
  });
});

test.describe('swipe actions from the keyboard', () => {
  test('Shift+F10 lists the swipe actions of the row and choosing one runs it', async ({ page }) => {
    await openTouch(page, '?swipe=1');
    await cell(page, 2, 1).click();
    await page.keyboard.press('Shift+F10');
    const group = page.getByRole('menuitem', { name: 'Row actions' });
    await expect(group).toBeVisible();
    await group.click();
    await expect(page.getByRole('menuitem', { name: 'Star' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { swipes?: unknown[] }).swipes)).toEqual([['del', 3]]);
  });
});
