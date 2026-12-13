import { afterEach, describe, expect, it } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { columnStepForKey } from '../column-rules';
import { resolveDirection, toLogicalScrollLeft, toNativeScrollLeft } from '../layout';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();

type Row = Record<string, unknown>;

const tick = () => new Promise((r) => setTimeout(r, 5));
const q = (el: CobaltGridElement, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const qa = (el: CobaltGridElement, sel: string) => Array.from(el.shadowRoot!.querySelectorAll(sel)) as HTMLElement[];
const press = (el: CobaltGridElement, key: string) =>
  q(el, '.grid').dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

function mount(attrs: Record<string, string> = {}, parent: HTMLElement = document.body, n = 40): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  parent.appendChild(el);
  const cols: ColumnDef<Row>[] = Array.from({ length: n }, (_, i) => ({ key: `c${i}`, title: `C${i}`, width: 100 }));
  el.columns = cols;
  el.rows = Array.from({ length: 5 }, (_, r) => ({ id: r, ...Object.fromEntries(cols.map((c) => [c.key, `${r}-${c.key}`])) }));
  return el;
}

function sizeViewport(el: CobaltGridElement, width: number, height: number) {
  const vp = q(el, `${S.viewport}`);
  let left = 0;
  Object.defineProperty(vp, 'clientWidth', { configurable: true, get: () => width });
  Object.defineProperty(vp, 'clientHeight', { configurable: true, get: () => height });
  Object.defineProperty(vp, 'scrollLeft', { configurable: true, get: () => left, set: (v: number) => (left = v) });
  Object.defineProperty(q(el, S.header), 'offsetHeight', { configurable: true, get: () => 38 });
  return {
    scrollTo(l: number) {
      left = l;
      vp.dispatchEvent(new Event('scroll'));
    },
    get left() {
      return left;
    },
  };
}

const headerKeys = (el: CobaltGridElement) => qa(el, `${S.headerRow}:not(${S.filterRow}) ${S.headerPinCentre} ${S.headerCell}`).map((h) => h.dataset.colKey);

afterEach(() => {
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('dir');
});

describe('direction', () => {
  it('follows the dir attribute, an ancestor, and auto', async () => {
    expect(q(mount(), '.wrap').getAttribute('dir')).toBe('ltr');
    document.body.innerHTML = '';
    expect(q(mount({ dir: 'rtl' }), '.wrap').getAttribute('dir')).toBe('rtl');
    document.body.innerHTML = '';
    const host = document.createElement('div');
    host.setAttribute('dir', 'rtl');
    document.body.appendChild(host);
    expect(q(mount({}, host), '.wrap').getAttribute('dir')).toBe('rtl');
    document.body.innerHTML = '';
    document.documentElement.setAttribute('dir', 'rtl');
    const auto = mount({ dir: 'auto' });
    expect(q(auto, '.wrap').getAttribute('dir')).toBe('rtl');
    document.documentElement.setAttribute('dir', 'ltr');
    await tick();
    expect(q(auto, '.wrap').getAttribute('dir')).toBe('ltr');
  });

  it('changes when the dir attribute changes', () => {
    const el = mount({ dir: 'rtl' });
    el.setAttribute('dir', 'ltr');
    expect(q(el, '.wrap').getAttribute('dir')).toBe('ltr');
  });
});

describe('pure maths', () => {
  const m = { scrollWidth: 1000, clientWidth: 400 };
  it('converts scroll positions', () => {
    expect(toLogicalScrollLeft(-300, true, m, 'negative')).toBe(300);
    expect(toLogicalScrollLeft(100, true, m, 'positive-from-end')).toBe(500);
    expect(toLogicalScrollLeft(-5, false, m, 'negative')).toBe(-5);
    expect(toNativeScrollLeft(300, true, m, 'negative')).toBe(-300);
    expect(toNativeScrollLeft(0, true, m, 'negative')).toBe(0);
    expect(toNativeScrollLeft(500, true, m, 'positive-from-end')).toBe(100);
  });
  it('mirrors arrow keys and resolves direction', () => {
    expect(columnStepForKey('ArrowRight', false)).toBe(1);
    expect(columnStepForKey('ArrowRight', true)).toBe(-1);
    expect(columnStepForKey('ArrowLeft', true)).toBe(1);
    expect(columnStepForKey('ArrowUp', true)).toBe(0);
    expect(resolveDirection('auto', 'rtl')).toBe('rtl');
    expect(resolveDirection('ltr', 'rtl')).toBe('ltr');
  });
});

describe('right to left', () => {
  it('draws columns from the start edge as the browser reports a negative scrollLeft', () => {
    const el = mount({ dir: 'rtl' });
    const vp = sizeViewport(el, 500, 300);
    vp.scrollTo(0);
    expect(headerKeys(el)).toContain('c0');
    expect(headerKeys(el)).not.toContain('c30');
    vp.scrollTo(-3000);
    expect(headerKeys(el)).toContain('c30');
    expect(headerKeys(el)).not.toContain('c0');
  });

  it('keeps left-to-right scrolling as it was', () => {
    const el = mount();
    const vp = sizeViewport(el, 500, 300);
    vp.scrollTo(3000);
    expect(headerKeys(el)).toContain('c30');
    expect(headerKeys(el)).not.toContain('c0');
  });

  it('mirrors the arrow keys', () => {
    const el = mount({ dir: 'rtl' });
    sizeViewport(el, 500, 300);
    q(el, `${S.row}[data-ri="0"] ${S.cell}[data-ci="2"]`).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    press(el, 'ArrowRight');
    expect(el.gridEngine.getState().activeCell?.colIndex).toBe(1);
    press(el, 'ArrowLeft');
    press(el, 'ArrowLeft');
    expect(el.gridEngine.getState().activeCell?.colIndex).toBe(3);
  });

  it('keeps the arrow keys in left-to-right', () => {
    const el = mount();
    sizeViewport(el, 500, 300);
    q(el, `${S.row}[data-ri="0"] ${S.cell}[data-ci="2"]`).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    press(el, 'ArrowRight');
    expect(el.gridEngine.getState().activeCell?.colIndex).toBe(3);
  });

  it('widens a column by dragging towards the end, which is leftwards', () => {
    const rtl = mount({ dir: 'rtl' });
    const grab = (el: CobaltGridElement, from: number, to: number) => {
      q(el, `${S.headerCell}[data-col-key="c0"] ${S.resizer}`).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: from }));
      document.dispatchEvent(new MouseEvent('mousemove', { clientX: to }));
      document.dispatchEvent(new MouseEvent('mouseup'));
    };
    grab(rtl, 500, 450);
    expect(rtl.gridEngine.getState().columnWidths.c0).toBe(150);
    document.body.innerHTML = '';
    const ltr = mount();
    grab(ltr, 500, 550);
    expect(ltr.gridEngine.getState().columnWidths.c0).toBe(150);
  });
});
