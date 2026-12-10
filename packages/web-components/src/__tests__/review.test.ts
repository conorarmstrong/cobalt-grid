import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
defineCobaltGridElement();
type Row = Record<string, unknown>;
function sizeViewport(el: CobaltGridElement, width: number, height: number, headerH: () => number = () => 38) {
  const vp = el.shadowRoot!.querySelector('.viewport') as HTMLElement;
  let top = 0, left = 0;
  Object.defineProperty(vp, 'clientWidth', { configurable: true, get: () => width });
  Object.defineProperty(vp, 'clientHeight', { configurable: true, get: () => height });
  Object.defineProperty(vp, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => (top = v) });
  Object.defineProperty(vp, 'scrollLeft', { configurable: true, get: () => left, set: (v: number) => (left = v) });
  const header = el.shadowRoot!.querySelector('.header') as HTMLElement;
  Object.defineProperty(header, 'offsetHeight', { configurable: true, get: headerH });
  vp.dispatchEvent(new Event('scroll'));
  return { vp, scrollTo(t: number) { top = t; vp.dispatchEvent(new Event('scroll')); } };
}
const cols = (n: number): ColumnDef<Row>[] => Array.from({ length: n }, (_, i) => ({ key: `c${i}`, title: `Col ${i}`, width: 100 }));
const q = (el: CobaltGridElement, s: string) => el.shadowRoot!.querySelector(s) as HTMLElement;
const qa = (el: CobaltGridElement, s: string) => Array.from(el.shadowRoot!.querySelectorAll(s)) as HTMLElement[];
const press = (el: CobaltGridElement, key: string, init: KeyboardEventInit = {}) =>
  q(el, '.grid').dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
beforeEach(() => { vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null); });
afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });

describe('review fixes', () => {
  it('sizes the body from the header height after a filter row appears', () => {
    let h = 38;
    const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
    el.setAttribute('height', '400px');
    document.body.appendChild(el);
    el.columns = cols(2);
    el.rows = Array.from({ length: 1000 }, (_, i) => ({ id: i, c0: i, c1: 'x' }));
    sizeViewport(el, 600, 400, () => (el.shadowRoot!.querySelector('.frow') ? 300 : 38));
    el.setAttribute('floating-filters', '');
    const n1 = qa(el, '.body .row').length;
    q(el, '.viewport').dispatchEvent(new Event('scroll'));
    const n2 = qa(el, '.body .row').length;
    expect(n1).toBe(n2);
  });
  it('leaves no floating filter on a column with filterable false', () => {
    const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
    el.setAttribute('floating-filters', '');
    document.body.appendChild(el);
    el.columns = [{ key: 'a', title: 'A', filterable: false }, { key: 'b', title: 'B' }];
    el.rows = [{ id: 1, a: 'x', b: 'y' }];
    sizeViewport(el, 600, 300);
    expect(qa(el, '.frow .fc input, .frow .fc select').length).toBe(1);
    expect(qa(el, '.frow .fc').length).toBe(2);
  });
});

describe('editing and scrolling', () => {
  it('does not stay stuck in edit mode when the edited row is scrolled out of view', () => {
    const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
    el.setAttribute('editable', '');
    document.body.appendChild(el);
    el.columns = cols(2);
    el.rows = Array.from({ length: 5000 }, (_, i) => ({ id: i, c0: `a${i}`, c1: 'x' }));
    const view = sizeViewport(el, 600, 300);
    const c = q(el, '.row[data-ri="0"] .cell[data-ci="0"]');
    c.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    c.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(q(el, 'input.cell-input')).toBeTruthy();
    view.scrollTo(36 * 3000);
    expect(el.shadowRoot!.querySelector('input.cell-input')).toBeNull();
    press(el, 'ArrowDown');
    expect(el.gridEngine.getState().activeCell?.rowIndex).toBe(1);
  });
});

describe('group toggle focus', () => {
  it('returns focus to the grid after a toggle button is clicked and redrawn', () => {
    const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
    document.body.appendChild(el);
    el.columns = [{ key: 'team', title: 'Team', width: 120 }, { key: 'n', title: 'N', width: 80, dataType: 'number' }];
    el.rows = [{ id: 1, team: 'A', n: 1 }, { id: 2, team: 'A', n: 2 }, { id: 3, team: 'B', n: 3 }];
    sizeViewport(el, 800, 300);
    el.gridEngine.setGrouping({ columns: ['team'], defaultExpanded: true });
    const tog = q(el, '.row.group .tog');
    tog.focus();
    expect(el.shadowRoot!.activeElement).toBe(tog);
    tog.click();
    expect(el.shadowRoot!.activeElement).toBe(q(el, '.grid'));
  });
});
