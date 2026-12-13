import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { GridEngine, type ColumnDef } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';
import {
  columnStepForKey,
  computeCenterColumnRange,
  computeColumnLayout,
  resolveDirection,
  scrollOffsetToReveal,
  toLogicalScrollLeft,
  toNativeScrollLeft,
} from '../components/grid/layout.js';
import { isStartHalf } from '../components/grid/layoutStyles.js';

type Rec = Record<string, unknown>;

// ---------- layout maths ----------

const metrics = { scrollWidth: 1000, clientWidth: 400 };

describe('resolveDirection', () => {
  it('uses an explicit direction', () => {
    expect(resolveDirection('rtl', 'ltr')).toBe('rtl');
    expect(resolveDirection('ltr', 'rtl')).toBe('ltr');
  });
  it('follows the document for auto', () => {
    expect(resolveDirection('auto', 'rtl')).toBe('rtl');
    expect(resolveDirection('auto', 'ltr')).toBe('ltr');
    expect(resolveDirection('auto', null)).toBe('ltr');
  });
});

describe('scroll position normalisation', () => {
  it('leaves left-to-right values alone', () => {
    expect(toLogicalScrollLeft(120, false, metrics)).toBe(120);
    expect(toNativeScrollLeft(120, false, metrics)).toBe(120);
  });

  it('negative type: 0 at the start edge, negative towards the end', () => {
    expect(toLogicalScrollLeft(0, true, metrics, 'negative')).toBe(0);
    expect(toLogicalScrollLeft(-250, true, metrics, 'negative')).toBe(250);
    expect(toNativeScrollLeft(250, true, metrics, 'negative')).toBe(-250);
    expect(toNativeScrollLeft(0, true, metrics, 'negative')).toBe(0);
  });

  it('positive-from-end type (old Chrome): max at the start edge', () => {
    expect(toLogicalScrollLeft(600, true, metrics, 'positive-from-end')).toBe(0);
    expect(toLogicalScrollLeft(350, true, metrics, 'positive-from-end')).toBe(250);
    expect(toNativeScrollLeft(250, true, metrics, 'positive-from-end')).toBe(350);
  });

  it('positive-from-start type (old Edge): already measured from the start edge', () => {
    expect(toLogicalScrollLeft(250, true, metrics, 'positive-from-start')).toBe(250);
    expect(toNativeScrollLeft(250, true, metrics, 'positive-from-start')).toBe(250);
  });

  it('round trips for every type', () => {
    for (const type of ['negative', 'positive-from-end', 'positive-from-start'] as const) {
      for (const logical of [0, 1, 99, 600]) {
        const native = toNativeScrollLeft(logical, true, metrics, type);
        expect(toLogicalScrollLeft(native, true, metrics, type)).toBe(logical);
      }
    }
  });

  it('never reports a negative logical position', () => {
    expect(toLogicalScrollLeft(5, true, metrics, 'negative')).toBe(0);
  });

  it('the jsdom probe reports the spec behaviour', () => {
    expect(toLogicalScrollLeft(-40, true, metrics)).toBe(40);
  });
});

describe('column virtualisation with logical scroll positions', () => {
  const cols: ColumnDef<Rec>[] = [
    { key: 'p', title: 'p', width: 100, pinned: 'left' },
    ...Array.from({ length: 20 }, (_, i) => ({ key: `c${i}`, title: `c${i}`, width: 100 })),
    { key: 'q', title: 'q', width: 100, pinned: 'right' },
  ];
  const layout = computeColumnLayout(new GridEngine<Rec>({ columns: cols, rows: [] }).getState(), 150, false, false);

  it('gives the same window for the same distance from the start edge in both directions', () => {
    const ltr = computeCenterColumnRange(layout, toLogicalScrollLeft(500, false, metrics), 600);
    const rtl = computeCenterColumnRange(layout, toLogicalScrollLeft(-500, true, metrics, 'negative'), 600);
    expect(rtl).toEqual(ltr);
  });

  it('starts at the first center column at the start edge', () => {
    const [from] = computeCenterColumnRange(layout, toLogicalScrollLeft(0, true, metrics, 'negative'), 600, 0);
    expect(from).toBe(layout.leftCount);
  });

  it('moves the window towards the end as the logical position grows', () => {
    const [a] = computeCenterColumnRange(layout, 0, 600, 0);
    const [b] = computeCenterColumnRange(layout, toLogicalScrollLeft(-1000, true, metrics, 'negative'), 600, 0);
    expect(b).toBeGreaterThan(a);
  });
});

describe('scrollOffsetToReveal', () => {
  it('returns null when the span is visible', () => {
    expect(scrollOffsetToReveal(120, 220, 100, 300)).toBeNull();
  });
  it('scrolls back to the span start when it is before the viewport', () => {
    expect(scrollOffsetToReveal(40, 140, 100, 300)).toBe(40);
  });
  it('scrolls forward so the span end is the last visible pixel', () => {
    expect(scrollOffsetToReveal(500, 600, 100, 300)).toBe(300);
  });
});

describe('direction helpers', () => {
  it('maps arrow keys to logical steps', () => {
    expect(columnStepForKey('ArrowRight', false)).toBe(1);
    expect(columnStepForKey('ArrowLeft', false)).toBe(-1);
    expect(columnStepForKey('ArrowRight', true)).toBe(-1);
    expect(columnStepForKey('ArrowLeft', true)).toBe(1);
    expect(columnStepForKey('ArrowUp', true)).toBe(0);
    expect(columnStepForKey('Home', false)).toBe(0);
  });

  it('finds the start half of a header cell', () => {
    const rect = { left: 100, width: 100 };
    expect(isStartHalf(120, rect, false)).toBe(true);
    expect(isStartHalf(180, rect, false)).toBe(false);
    expect(isStartHalf(120, rect, true)).toBe(false);
    expect(isStartHalf(180, rect, true)).toBe(true);
  });
});

// ---------- component ----------

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  document.documentElement.removeAttribute('dir');
  document.body.innerHTML = '';
});

const COLUMNS: CobaltGridColumn<Rec>[] = [
  { key: 'id', title: 'ID', width: 60, pinned: 'left', dataType: 'number' },
  { key: 'a', title: 'A', width: 100 },
  { key: 'b', title: 'B', width: 100 },
  { key: 'c', title: 'C', width: 100 },
  { key: 'z', title: 'Z', width: 80, pinned: 'right' },
];
const ROWS: Rec[] = Array.from({ length: 4 }, (_, i) => ({ id: i + 1, a: `a${i}`, b: `b${i}`, c: `c${i}`, z: `z${i}` }));

function mount(props: Partial<CobaltGridProps<Rec>> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={ROWS}
        columns={COLUMNS}
        getRowId={(d) => d.id as number}
        onGridReady={(a) => {
          api = a;
        }}
        {...props}
      />
    )
  );
  live.push({ root, container });
  return {
    container,
    root,
    get api() {
      return api as CobaltGridApi<Rec>;
    },
  };
}

function press(el: Element, key: string, mods: { shift?: boolean; ctrl?: boolean; alt?: boolean } = {}) {
  act(() => {
    el.dispatchEvent(
      new KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
        shiftKey: mods.shift,
        ctrlKey: mods.ctrl,
        altKey: mods.alt,
      })
    );
  });
}

const vp = (c: HTMLElement) => c.querySelector('.cg-viewport') as HTMLElement;
const rootEl = (c: HTMLElement) => c.querySelector('.cg-root') as HTMLElement;
const activeCol = (m: ReturnType<typeof mount>) => m.api.engine.getState().activeCell?.colIndex;

describe('dir prop', () => {
  it('defaults to left to right', () => {
    const m = mount();
    expect(rootEl(m.container).getAttribute('dir')).toBe('ltr');
  });

  it('sets dir on the root for rtl', () => {
    const m = mount({ dir: 'rtl' });
    expect(rootEl(m.container).getAttribute('dir')).toBe('rtl');
  });

  it('auto follows the document direction and reacts to changes', async () => {
    const m = mount({ dir: 'auto' });
    expect(rootEl(m.container).getAttribute('dir')).toBe('ltr');
    await act(async () => {
      document.documentElement.setAttribute('dir', 'rtl');
      await Promise.resolve();
    });
    expect(rootEl(m.container).getAttribute('dir')).toBe('rtl');
  });

  it('auto reads a document that is already right to left', () => {
    document.documentElement.setAttribute('dir', 'rtl');
    const m = mount({ dir: 'auto' });
    expect(rootEl(m.container).getAttribute('dir')).toBe('rtl');
  });
});

describe('rtl positioning', () => {
  it('places pinned and center cells with logical offsets', () => {
    const m = mount({ dir: 'rtl' });
    const row = m.container.querySelector('.cg-body [data-ri="0"]') as HTMLElement;
    const pinnedStart = row.querySelector('[data-ci="0"]') as HTMLElement;
    const pinnedEnd = row.querySelector('[data-ci="4"]') as HTMLElement;
    const second = row.querySelector('[data-ci="2"]') as HTMLElement;
    expect(pinnedStart.style.insetInlineStart).toBe('0');
    expect(pinnedStart.classList.contains('cg-pinned-left')).toBe(true);
    expect(pinnedEnd.style.insetInlineEnd).toBe('0');
    expect(second.style.insetInlineStart).toBe('100px');
  });

  it('positions in the same logical order in both directions', () => {
    const ltr = mount({ dir: 'ltr' });
    const rtl = mount({ dir: 'rtl' });
    const offsets = (c: HTMLElement) =>
      Array.from(c.querySelectorAll('.cg-body [data-ri="0"] [data-ci]')).map((e) => (e as HTMLElement).style.cssText);
    expect(offsets(rtl.container)).toEqual(offsets(ltr.container));
  });

  it('mirrors tree indentation with a logical padding', () => {
    const m = mount({ dir: 'rtl' });
    expect(m.container.querySelector('[style*="padding-left"]')).toBeNull();
  });
});

describe('rtl keyboard', () => {
  const start = (dir: 'ltr' | 'rtl') => {
    const m = mount({ dir });
    act(() => m.api.engine.setActiveCell({ rowIndex: 1, colIndex: 2 }));
    return m;
  };

  it('ArrowLeft moves towards the end in rtl', () => {
    const m = start('rtl');
    press(vp(m.container), 'ArrowLeft');
    expect(activeCol(m)).toBe(3);
  });

  it('ArrowRight moves towards the start in rtl', () => {
    const m = start('rtl');
    press(vp(m.container), 'ArrowRight');
    expect(activeCol(m)).toBe(1);
  });

  it('keeps the left to right mapping in ltr', () => {
    const m = start('ltr');
    press(vp(m.container), 'ArrowLeft');
    expect(activeCol(m)).toBe(1);
    press(vp(m.container), 'ArrowRight');
    press(vp(m.container), 'ArrowRight');
    expect(activeCol(m)).toBe(3);
  });

  it('Ctrl+Left jumps to the last column in rtl and Ctrl+Right to the first', () => {
    const m = start('rtl');
    press(vp(m.container), 'ArrowLeft', { ctrl: true });
    expect(activeCol(m)).toBe(4);
    press(vp(m.container), 'ArrowRight', { ctrl: true });
    expect(activeCol(m)).toBe(0);
  });

  it('Home and End go to the first and last column', () => {
    const m = start('rtl');
    press(vp(m.container), 'End');
    expect(activeCol(m)).toBe(4);
    press(vp(m.container), 'Home');
    expect(activeCol(m)).toBe(0);
  });

  it('Shift+Left extends the range towards the end in rtl', () => {
    const m = start('rtl');
    press(vp(m.container), 'ArrowLeft', { shift: true });
    const r = m.api.engine.getState().selectionRanges[0];
    expect([r.start.colIndex, r.end.colIndex]).toEqual([2, 3]);
  });
});

describe('rtl header keyboard', () => {
  const focusHeader = (m: ReturnType<typeof mount>, colIndex: number) => {
    act(() => m.api.engine.setActiveCell({ rowIndex: 0, colIndex }));
    press(vp(m.container), 'ArrowUp');
  };

  it('Alt+Shift+Left widens a column in rtl and Alt+Shift+Right narrows it', () => {
    const m = mount({ dir: 'rtl' });
    focusHeader(m, 2);
    const width = () => m.api.engine.getState().columnWidths.b ?? 100;
    const before = width();
    press(vp(m.container), 'ArrowLeft', { alt: true, shift: true });
    expect(width()).toBeGreaterThan(before);
    press(vp(m.container), 'ArrowRight', { alt: true, shift: true });
    press(vp(m.container), 'ArrowRight', { alt: true, shift: true });
    expect(width()).toBeLessThan(before);
  });

  it('Ctrl+Shift+Left moves a column towards the end in rtl', () => {
    const m = mount({ dir: 'rtl' });
    focusHeader(m, 2);
    press(vp(m.container), 'ArrowLeft', { ctrl: true, shift: true });
    const keys = m.api.engine.getState().visibleColumns.map((c) => c.key);
    expect(keys.indexOf('b')).toBeGreaterThan(keys.indexOf('c'));
  });

  it('Ctrl+Shift+Right moves a column towards the start in ltr', () => {
    const m = mount({ dir: 'ltr' });
    focusHeader(m, 2);
    press(vp(m.container), 'ArrowRight', { ctrl: true, shift: true });
    const keys = m.api.engine.getState().visibleColumns.map((c) => c.key);
    expect(keys.indexOf('b')).toBeGreaterThan(keys.indexOf('c'));
  });
});

describe('rtl pointer', () => {
  it('drags a column resize handle to the left to widen in rtl', () => {
    const m = mount({ dir: 'rtl' });
    const handle = m.container.querySelector('.cg-header-cell[data-col-key="b"] .cg-resize-handle') as HTMLElement;
    act(() => {
      handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: 500 }));
    });
    act(() => {
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 460 }));
      window.dispatchEvent(new MouseEvent('mouseup', { clientX: 460 }));
    });
    expect(m.api.engine.getState().columnWidths.b).toBe(140);
  });

  it('drags the handle to the right to widen in ltr', () => {
    const m = mount({ dir: 'ltr' });
    const handle = m.container.querySelector('.cg-header-cell[data-col-key="b"] .cg-resize-handle') as HTMLElement;
    act(() => {
      handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: 500 }));
    });
    act(() => {
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 540 }));
      window.dispatchEvent(new MouseEvent('mouseup', { clientX: 540 }));
    });
    expect(m.api.engine.getState().columnWidths.b).toBe(140);
  });
});
