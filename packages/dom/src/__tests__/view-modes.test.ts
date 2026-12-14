import { describe, expect, it, vi } from 'vitest';
import { GridEngine } from '@cobalt-grid/core';
import { CARD_OVERSCAN, attachViewModes, cardModel, cardRange, cardScrollTop } from '../view-modes';

type Rec = Record<string, unknown>;
const engine = (columns = 2) =>
  new GridEngine<Rec>({
    columns: [
      { key: 'name', title: 'Name', width: 100 },
      { key: 'qty', title: 'Qty', width: 100, dataType: 'number' as const },
      { key: 'go', title: 'Go', width: 60, dataType: 'button' as const },
    ].slice(0, columns + 1),
    rows: Array.from({ length: 50 }, (_, i) => ({ id: i + 1, name: `n${i}`, qty: i })),
  });

describe('cardModel', () => {
  it('takes the first shown column as the title and the rest as fields, leaving out button columns', () => {
    const m = cardModel(engine().getState(), {});
    expect(m.titleCol?.key).toBe('name');
    expect(m.fieldCols.map((c) => c.key)).toEqual(['qty']);
    expect(m.sortable.map((c) => c.key)).toEqual(['name', 'qty']);
    expect(m.rows).toHaveLength(50);
  });

  it('follows titleColumn and fields, and drops keys that are not columns', () => {
    const m = cardModel(engine().getState(), { titleColumn: 'qty', fields: ['name', 'ghost'] });
    expect(m.titleCol?.key).toBe('qty');
    expect(m.fieldCols.map((c) => c.key)).toEqual(['name']);
  });
});

describe('cardRange and cardScrollTop', () => {
  it('draws the cards in view with some beyond each side', () => {
    expect(cardRange(100, 0, 520, 104)).toEqual({ first: 0, last: Math.ceil(520 / 104) + 1 + CARD_OVERSCAN * 2 });
    const mid = cardRange(100, 5200, 520, 104);
    expect(mid.first).toBe(50 - CARD_OVERSCAN);
    expect(mid.last).toBeLessThanOrEqual(100);
    expect(cardRange(3, 0, 520, 104).last).toBe(3);
    expect(cardRange(0, 0, 0, 104)).toEqual({ first: 0, last: 0 });
  });

  it('scrolls only as far as a card needs', () => {
    expect(cardScrollTop(2, 100, 0, 500)).toBe(0);
    expect(cardScrollTop(6, 100, 0, 500)).toBe(200);
    expect(cardScrollTop(1, 100, 300, 500)).toBe(100);
  });
});

describe('attachViewModes', () => {
  it('tells the grid when it is narrower than the breakpoint, and stops when cards go', () => {
    const root = document.createElement('div');
    Object.defineProperty(root, 'clientWidth', { configurable: true, value: 400 });
    const setCards = vi.fn();
    const h = attachViewModes({ root, viewport: null, header: () => null, bottom: () => null, engine: engine(), setCards }, { cardBreakpoint: 500 });
    expect(setCards).toHaveBeenLastCalledWith(true);
    h.update({ cardBreakpoint: 300 });
    expect(setCards).toHaveBeenLastCalledWith(false);
    h.update({ cardBreakpoint: 500 });
    expect(setCards).toHaveBeenLastCalledWith(true);
    h.update({});
    expect(setCards).toHaveBeenLastCalledWith(false);
    h.dispose();
  });

  it('keeps the columns of the engines in step while grids are aligned, and lets go on dispose', () => {
    const a = engine();
    const b = engine();
    const viewport = document.createElement('div');
    const moved: number[] = [];
    const h = attachViewModes({ root: null, viewport, header: () => null, bottom: () => null, engine: a, setCards: () => undefined }, { alignedGrids: [null, { engine: b, getScrollPosition: () => ({ left: 0 }), scrollTo: ({ left }) => moved.push(left) }] });
    a.setColumnWidth('qty', 333);
    expect(b.getState().columnWidths.qty).toBe(333);
    viewport.scrollLeft = 25;
    viewport.dispatchEvent(new Event('scroll'));
    expect(moved).toEqual([25]);
    h.dispose();
    a.setColumnWidth('qty', 111);
    expect(b.getState().columnWidths.qty).toBe(333);
  });
});
