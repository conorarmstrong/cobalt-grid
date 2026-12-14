import { afterEach, describe, expect, it, vi } from 'vitest';
import { canGroupColumn as coreCanGroup, canHideColumn as coreCanHide, canPinColumn as coreCanPin, columnStepForKey as coreStep, resolveFilterType as coreType } from '@cobalt-grid/core/internal';
import { TEXT_OPS, NUMBER_OPS, DATE_OPS } from '@cobalt-grid/core/internal/lazy';
import type { ColumnDef } from '@cobalt-grid/core';
import type { CobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';
import { drainParts } from './drain-parts';

// Each test loads the parts again, which is slow while other test files run
vi.setConfig({ testTimeout: 30_000 });
/** A part downloads on its own schedule, which is slower while other tests run */
const until = <R>(fn: () => R | Promise<R>) => vi.waitFor(fn, { timeout: 8000 });

type Row = Record<string, unknown>;
let tag = 0;

let lastParts: object | null = null;

/** New modules, so the menu, the pagination bar and the selection have not loaded, as on a page's first load. */
async function fresh(attrs: Record<string, string> = {}) {
  vi.resetModules();
  const lib = await import('../index');
  const parts = await import('../parts');
  lastParts = parts;
  await import('@cobalt-grid/dom/late-all');
  const name = `lazy-ui-${tag++}`;
  customElements.define(name, class extends lib.CobaltGridElement {});
  const el = document.createElement(name) as CobaltGridElement<Row>;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  el.columns = [{ key: 'a', title: 'A', width: 100 }, { key: 'b', title: 'B', width: 100 }];
  el.rows = Array.from({ length: 60 }, (_, i) => ({ id: i, a: i, b: `r${i}` }));
  const vp = el.shadowRoot!.querySelector(S.viewport) as HTMLElement;
  Object.defineProperty(vp, 'clientWidth', { configurable: true, get: () => 800 });
  Object.defineProperty(vp, 'clientHeight', { configurable: true, get: () => 300 });
  vp.dispatchEvent(new Event('scroll'));
  return { el, parts };
}

afterEach(async () => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  await drainParts(lastParts);
});

describe('the menus, the pagination bar and the selection load when needed', () => {
  it('opens the column menu once its module has loaded, on the first use', async () => {
    const { el, parts } = await fresh();
    expect(parts.menuPart.get()).toBeFalsy();
    expect(el.shadowRoot!.querySelector('.popover')).toBeNull();
    el.openColumnMenu('a');
    // The module loads and the menu opens when it is in
    await until(() => expect(el.shadowRoot!.querySelector('.popover')).not.toBeNull());
    expect(parts.menuPart.get()).toBeTruthy();
    // The rules for the menu came with the module
    const css = (el.shadowRoot!.adoptedStyleSheets ?? []).map((s) => Array.from(s.cssRules).map((r) => r.cssText).join('')).join('') + el.shadowRoot!.innerHTML;
    expect(css).toContain('.popover');
    el.closeMenu();
    expect(el.shadowRoot!.querySelector('.popover')).toBeNull();
    // A second open is at once
    el.openColumnMenu('b');
    expect(el.shadowRoot!.querySelector('.popover')).not.toBeNull();
  });

  it('does not ask for the menu until a menu is wanted', async () => {
    const { el, parts } = await fresh();
    el.closeMenu();
    expect(parts.menuPart.get()).toBeFalsy();
  });

  it('keeps the pagination bar empty and hidden until pagination is on, then loads it', async () => {
    const { el, parts } = await fresh();
    const pager = el.shadowRoot!.querySelector<HTMLElement>('.pager')!;
    expect(pager.hidden).toBe(true);
    expect(pager.childElementCount).toBe(0);
    expect(parts.pagerPart.get()).toBeFalsy();
    el.setAttribute('pagination', '');
    el.setAttribute('page-size', '25');
    await until(() => expect(pager.textContent).toContain('Page 1 of 3'));
    expect(pager.hidden).toBe(false);
    expect(el.shadowRoot!.querySelector('.pager')).toBe(pager);
    el.removeAttribute('pagination');
    expect(pager.hidden).toBe(true);
  });

  it('answers copySelection at once, before the selection module has loaded', async () => {
    const { el, parts } = await fresh();
    expect(parts.selectionPart.get()).toBeFalsy();
    el.gridEngine.setSelectionRanges([{ start: { rowIndex: 1, colIndex: 0 }, end: { rowIndex: 1, colIndex: 1 } }]);
    expect(el.copySelection()).toBe('1\tr1');
  });

  it('takes a mouse selection once the selection module is in', async () => {
    const { el, parts } = await fresh();
    await parts.selectionPart.load();
    await until(() => expect(parts.selectionPart.get()).toBeTruthy());
    const cell = el.shadowRoot!.querySelector<HTMLElement>(`${S.row}[data-ri="2"] ${S.cell}[data-ci="1"]`)!;
    cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    expect(el.gridEngine.getState().activeCell).toMatchObject({ rowIndex: 2, colIndex: 1 });
  });

  it('runs a click that came before the selection module as soon as it has loaded', async () => {
    const { el } = await fresh();
    const cell = el.shadowRoot!.querySelector<HTMLElement>(`${S.row}[data-ri="3"] ${S.cell}[data-ci="0"]`)!;
    cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    await until(() => expect(el.gridEngine.getState().activeCell).toMatchObject({ rowIndex: 3, colIndex: 0 }));
  });
});

describe('sizing columns and the selection status load when needed', () => {
  it('loads the sizing code on the first autosize and sets widths', async () => {
    const { el, parts } = await fresh();
    expect(parts.toolsPart.get()).toBeFalsy();
    el.autosizeColumns(['b']);
    await until(() => expect(parts.toolsPart.get()).toBeTruthy());
    await until(() => expect(el.gridEngine.getState().columnWidths.b).toBeGreaterThan(0));
    // The next call runs at once
    el.autosizeColumns(['a']);
    expect(el.gridEngine.getState().columnWidths.a).toBeGreaterThan(0);
  });

  it('shows the status of a selected range once the selection module is in', async () => {
    const { el } = await fresh();
    el.gridEngine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 3, colIndex: 0 } }]);
    await until(() => expect(el.shadowRoot!.querySelector('.status')!.textContent).toContain('Selected: 4'));
    expect(el.shadowRoot!.querySelector('.status')!.textContent).toContain('Sum: 6');
  });
});

describe('the element keeps its own copy of small rules that core has', () => {
  const cols: Array<Partial<ColumnDef<Row>>> = [
    {},
    { lockPinned: true },
    { pinnable: false },
    { lockVisible: true },
    { hideable: false },
    { groupable: false },
    { filterType: 'date' },
    ...(['text', 'number', 'currency', 'percent', 'date', 'datetime', 'time', 'bigint', 'badge', 'select', 'boolean', 'rating', 'progress', 'sparkline'] as const).map((dataType) => ({ dataType })),
  ];

  it('agree with core on the locks, the arrow keys and the filter type', async () => {
    const rules = await import('../column-rules');
    for (const partial of cols) {
      const col = { key: 'k', title: 'K', ...partial } as ColumnDef<Row>;
      expect(rules.canPinColumn(col)).toBe(coreCanPin(col));
      expect(rules.canHideColumn(col)).toBe(coreCanHide(col));
      expect(rules.canGroupColumn(col)).toBe(coreCanGroup(col));
      expect(rules.resolveFilterType(col)).toBe(coreType(col));
    }
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'a'])
      for (const rtl of [false, true]) expect(rules.columnStepForKey(key, rtl)).toBe(coreStep(key, rtl));
  });

  it('agree with core on the filter conditions', async () => {
    const f = await import('../filters');
    expect(f.TEXT_OPS).toEqual(TEXT_OPS);
    expect(f.NUMBER_OPS).toEqual(NUMBER_OPS);
    expect(f.DATE_OPS).toEqual(DATE_OPS);
  });
});
