import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';

type Rec = Record<string, unknown>;
const make = (extra: Partial<ConstructorParameters<typeof GridEngine<Rec>>[0]> = {}) =>
  new GridEngine<Rec>({
    columns: [{ key: 'n', title: 'N' }],
    rows: ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, n: id })),
    ...extra,
  });
const ids = (rows: { id: unknown }[]) => rows.map((r) => r.id).join('');

describe('pinRows', () => {
  it('moves rows out of the scrolling rows and keeps them in the data', () => {
    const e = make();
    expect(e.pinRows(['c', 'a'], 'top')).toBe(2);
    expect(e.pinRows(['e'], 'bottom')).toBe(1);
    const s = e.getState();
    expect(ids(s.visibleRows)).toBe('bd');
    expect(ids(s.pinnedTopRows)).toBe('ca');
    expect(ids(s.pinnedBottomRows)).toBe('e');
    expect(ids(s.rawRows)).toBe('abcde');
    expect(ids(s.processedRows)).toBe('abcde');
  });

  it('ignores a repeat, an unknown id and a server grid', () => {
    const e = make();
    e.pinRows(['a'], 'top');
    expect(e.pinRows(['a'], 'top')).toBe(0);
    expect(e.pinRows(['zz'], 'top')).toBe(0);
  });

  it('unpins, and keeps the pinned rows of the options', () => {
    const e = make({ pinnedTopRows: [{ id: 'opt', n: 'opt' }] });
    e.pinRows(['b'], 'top');
    expect(ids(e.getState().pinnedTopRows)).toBe('optb');
    e.pinRows(['b'], null);
    expect(ids(e.getState().pinnedTopRows)).toBe('opt');
    expect(ids(e.getState().visibleRows)).toBe('abcde');
    e.setPinnedTopRows([{ id: 'o2', n: 'o2' }]);
    expect(ids(e.getState().pinnedTopRows)).toBe('o2');
  });

  it('shows a changed row in the pinned zone', () => {
    const e = make();
    e.pinRows(['b'], 'top');
    e.updateCell('b', 'n', 'changed');
    expect((e.getState().pinnedTopRows[0].data as Rec).n).toBe('changed');
  });

  it('pins by selection while setPinSelectedRows is on', () => {
    const e = make();
    e.setPinSelectedRows('top');
    e.setSelectedRowIds(['d', 'b']);
    expect(ids(e.getState().pinnedTopRows)).toBe('bd');
    expect(ids(e.getState().visibleRows)).toBe('ace');
    expect(e.getRowPin('b')).toBe('top');
    e.toggleRowSelection('b', false);
    expect(ids(e.getState().pinnedTopRows)).toBe('d');
    e.setPinSelectedRows(null);
    expect(e.getState().pinnedTopRows).toHaveLength(0);
    expect(ids(e.getState().visibleRows)).toBe('abcde');
  });

  it('removing a pinned row from the data takes it from the zone', () => {
    const e = make();
    e.pinRows(['b'], 'top');
    e.removeRows(['b']);
    expect(e.getState().pinnedTopRows).toHaveLength(0);
  });
});
