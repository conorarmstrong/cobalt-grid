import { expect, test, type Page } from '@playwright/test';
import { header, mouseDrag, renderedRows, scrollGrid, viewport } from './helpers';

const ROW = '.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri]';

async function openWrap(page: Page, rows?: number): Promise<void> {
  await page.goto(rows ? `/?rows=${rows}#/wrap` : '/#/wrap');
  await page.locator(ROW).first().waitFor({ timeout: 90_000 });
}

/** Wait until the grid has stopped changing: two quiet frames in a row. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const sig = () => document.querySelector('.cg-viewport')?.scrollHeight + '|' + document.querySelectorAll('.cg-body .cg-row').length;
        let last = sig();
        let quiet = 0;
        const tick = () => {
          const now = sig();
          quiet = now === last ? quiet + 1 : 0;
          last = now;
          if (quiet >= 4) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      })
  );
}

interface RowBox {
  ri: number;
  top: number;
  height: number;
  /** Height the wrapped note needs: its text, the cell padding and the row border */
  need: number;
}

async function rowBoxes(page: Page): Promise<RowBox[]> {
  return page.locator(ROW).evaluateAll((els) =>
    els
      .map((el) => {
        const row = el.getBoundingClientRect();
        const text = el.querySelector('[data-ck="note"] .cg-cell-text');
        const cell = el.querySelector('[data-ck="note"]');
        const pad = cell
          ? parseFloat(getComputedStyle(cell).paddingTop) + parseFloat(getComputedStyle(cell).paddingBottom)
          : 0;
        return {
          ri: Number(el.getAttribute('data-ri')),
          top: row.top,
          height: row.height,
          need: (text?.getBoundingClientRect().height ?? 0) + pad,
        };
      })
      .sort((a, b) => a.ri - b.ri)
  );
}

test.describe('automatic row height', () => {
  test('rows with long wrapped text grow, short ones keep the default height', async ({ page }) => {
    await openWrap(page);
    await settle(page);
    const boxes = await rowBoxes(page);
    expect(boxes.length).toBeGreaterThan(5);
    const heights = new Set(boxes.map((b) => Math.round(b.height)));
    expect(heights.size).toBeGreaterThan(2);
    expect(Math.min(...boxes.map((b) => b.height))).toBeGreaterThanOrEqual(36);
    expect(Math.max(...boxes.map((b) => b.height))).toBeGreaterThan(60);
    for (const b of boxes) expect(b.height + 1).toBeGreaterThanOrEqual(b.need);
  });

  test('rows stack with no gaps or overlap', async ({ page }) => {
    await openWrap(page);
    await settle(page);
    const boxes = await rowBoxes(page);
    for (let i = 1; i < boxes.length; i++) {
      expect(Math.abs(boxes[i].top - (boxes[i - 1].top + boxes[i - 1].height))).toBeLessThanOrEqual(1);
    }
  });

  test('a pinned column follows the row height', async ({ page }) => {
    await openWrap(page);
    await settle(page);
    const diffs = await page.locator(ROW).evaluateAll((els) =>
      els.map((el) => {
        const pinned = el.querySelector('[data-ci="0"]');
        return Math.abs((pinned?.getBoundingClientRect().height ?? 0) - el.getBoundingClientRect().height);
      })
    );
    expect(Math.max(...diffs)).toBeLessThanOrEqual(1);
  });

  test('rows measured after scrolling fit their content, recycled slots included', async ({ page }) => {
    await openWrap(page);
    for (const top of [4000, 12000, 700, 30000]) {
      await scrollGrid(page, { top });
      await settle(page);
      const boxes = await rowBoxes(page);
      expect(boxes.length).toBeGreaterThan(3);
      for (const b of boxes) expect(b.height + 1).toBeGreaterThanOrEqual(b.need);
      for (let i = 1; i < boxes.length; i++) {
        expect(Math.abs(boxes[i].top - (boxes[i - 1].top + boxes[i - 1].height))).toBeLessThanOrEqual(1);
      }
    }
  });

  test('the total height follows the measured rows', async ({ page }) => {
    await openWrap(page);
    await settle(page);
    const first = await viewport(page).evaluate((el) => el.scrollHeight);
    // 3,000 rows at the default 36px would be 108,000px; wrapped rows are taller on average
    expect(first).toBeGreaterThan(3000 * 36);
  });

  test('narrowing the column makes rows taller', async ({ page }) => {
    await openWrap(page);
    await settle(page);
    const before = (await rowBoxes(page)).map((b) => b.height);
    const h = header(page, 'note');
    const box = (await h.boundingBox())!;
    const edge = { x: box.x + box.width - 2, y: box.y + box.height / 2 };
    await h.hover();
    await mouseDrag(page, edge, { x: edge.x - 120, y: edge.y });
    await settle(page);
    const after = await rowBoxes(page);
    expect(after.reduce((a, b) => a + b.height, 0)).toBeGreaterThan(before.reduce((a, b) => a + b, 0));
    for (const b of after) expect(b.height + 1).toBeGreaterThanOrEqual(b.need);
  });

  test('scrolling up over unmeasured rows does not move the first visible row', async ({ page }) => {
    await openWrap(page);
    await scrollGrid(page, { top: 40000 });
    await settle(page);
    // Walk upward in small steps. Rows above the viewport are measured for the first time on the way.
    // Whenever the same row stays first in view, it must have moved by exactly what we scrolled.
    const result = await page.evaluate(async () => {
      const el = document.querySelector('.cg-viewport') as HTMLElement;
      const frame = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      const first = () => {
        const vt = el.getBoundingClientRect().top + (document.querySelector('.cg-header') as HTMLElement | null)!.getBoundingClientRect().height;
        let best: { ri: number; top: number } | null = null;
        for (const row of Array.from(el.querySelectorAll('.cg-body .cg-row[data-ri]'))) {
          const r = row.getBoundingClientRect();
          if (r.bottom > vt + 1 && (!best || r.top < best.top)) best = { ri: Number(row.getAttribute('data-ri')), top: r.top - vt };
        }
        return best;
      };
      let prev = first();
      let compared = 0;
      let worst = 0;
      for (let i = 0; i < 60; i++) {
        const before = el.scrollTop;
        el.scrollTop = before - 25;
        const moved = before - el.scrollTop;
        await frame();
        await frame();
        const now = first();
        if (prev && now && now.ri === prev.ri) {
          compared++;
          worst = Math.max(worst, Math.abs(now.top - (prev.top + moved)));
        }
        prev = now;
      }
      return { compared, worst };
    });
    expect(result.compared).toBeGreaterThan(8);
    expect(result.worst).toBeLessThanOrEqual(2);
  });
});

test.describe('automatic row height on a very tall grid', () => {
  test('stays correct with scroll scaling', async ({ page }) => {
    await openWrap(page, 600_000);
    await settle(page);
    // 600,000 rows at 36px is 21.6M px, past the 10M px canvas cap, so the grid is scaled
    const scrollHeight = await viewport(page).evaluate((el) => el.scrollHeight);
    expect(scrollHeight).toBeLessThan(33_000_000);

    for (const top of [2_000_000, 5_000_000]) {
      await scrollGrid(page, { top });
      await settle(page);
      const boxes = await rowBoxes(page);
      expect(boxes.length).toBeGreaterThan(3);
      for (const b of boxes) expect(b.height + 1).toBeGreaterThanOrEqual(b.need);
      for (let i = 1; i < boxes.length; i++) {
        expect(Math.abs(boxes[i].top - (boxes[i - 1].top + boxes[i - 1].height))).toBeLessThanOrEqual(1);
      }
    }
  });

  test('reaches the last row', async ({ page }) => {
    await openWrap(page, 600_000);
    await scrollGrid(page, { top: 1e10 });
    await settle(page);
    await scrollGrid(page, { top: 1e10 });
    await settle(page);
    await expect.poll(async () => (await renderedRows(page)).at(-1)).toBe(599_999);
  });
});
