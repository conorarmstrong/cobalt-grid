import { describe, expect, it, vi } from 'vitest';
import { GridEngine } from '@cobalt-grid/core';
import { guardEngine } from '../components/grid/beforeAction.js';

const make = () => new GridEngine({ rows: [{ id: 1, a: 'x' }], columns: [{ key: 'a', title: 'A' }], getRowId: (r: { id: number }) => r.id } as never);

describe('guardEngine bulk calls', () => {
  it('asks for setFilters per changed column and a no refuses it', () => {
    const engine = make();
    const f = { colKey: 'a', type: 'text', op: 'contains', value: 'x' } as never;
    const ask = vi.fn(() => false);
    guardEngine(engine, () => ask).setFilters([f]);
    expect(ask).toHaveBeenCalledWith({ action: 'filter', colKey: 'a', filter: f });
    expect(engine.getState().filters).toHaveLength(0);
    guardEngine(engine, () => () => undefined).setFilters([f]);
    expect(engine.getState().filters).toHaveLength(1);
  });
});
