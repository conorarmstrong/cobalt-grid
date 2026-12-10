import { describe, expect, it } from 'vitest';
import { HistoryManager } from '@cobalt-grid/core';

describe('undo of a step with row changes and stale cells', () => {
  it('keeps the row change, and offers it for redo, when every cell edit in the step is stale', () => {
    const h = new HistoryManager();
    h.pushRows('Add', [{ kind: 'add', row: { id: 'x', data: {} }, index: 0 }], [
      { rowId: 'x', colKey: 'a', before: 1, after: 2 },
    ]);
    const entry = h.undo(() => true);
    expect(entry?.mutations).toEqual([]);
    expect(entry?.dropped).toHaveLength(1);
    expect(entry?.rowChanges).toHaveLength(1);
    expect(h.canRedo()).toBe(true);
  });
});
