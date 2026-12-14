import { beforeEach, describe, expect, it, vi } from 'vitest';

type Rec = Record<string, unknown>;

const columns = [
  { key: 'name', title: 'Name', editable: true },
  { key: 'n', title: 'N', dataType: 'number' as const, editable: true },
];
const data = [
  { name: 'c', n: 3 },
  { name: 'a', n: 1 },
  { name: 'b', n: 2 },
];

// Each test gets its own copy of the modules, so the code that holds rows has not loaded yet
beforeEach(() => vi.resetModules());

async function fresh() {
  const { GridEngine } = await import('../grid-engine.js');
  const { orderPart, pipelinePart } = await import('../internal/lazy-parts.js');
  await pipelinePart.load();
  const names = (e: InstanceType<typeof GridEngine<Rec>>) => e.getState().visibleRows.map((r) => (r.data as Rec).name);
  const idOf = (e: InstanceType<typeof GridEngine<Rec>>, name: string) => e.getState().rawRows.find((r) => (r.data as Rec).name === name)!.id;
  return { GridEngine, orderPart, names, idOf };
}

describe('the code that holds rows in place', () => {
  it('is not loaded by a grid that nobody edits', async () => {
    const { GridEngine, orderPart } = await fresh();
    new GridEngine<Rec>({ columns, rows: data, sortModel: [{ colKey: 'n', direction: 'asc' }] });
    await new Promise((r) => setTimeout(r, 0));
    expect(orderPart.status()).toBe('idle');
  });

  it('loads when an edit starts, and then holds the edited row where it was', async () => {
    const { GridEngine, orderPart, names, idOf } = await fresh();
    const e = new GridEngine<Rec>({ columns, rows: data, sortModel: [{ colKey: 'n', direction: 'asc' }] });
    const a = idOf(e, 'a');
    e.setEditingCell({ rowId: a, colKey: 'n' });
    await vi.waitFor(() => expect(orderPart.status()).toBe('ready'));
    e.updateCell(a, 'n', 9);
    expect(names(e)).toEqual(['a', 'b', 'c']);
    e.setEditingCell(null);
    expect(names(e)).toEqual(['b', 'c', 'a']);
  });

  it('does not hold a change made before the code has arrived, and sorts it at once', async () => {
    const { GridEngine, orderPart, names, idOf } = await fresh();
    const e = new GridEngine<Rec>({ columns, rows: data, sortModel: [{ colKey: 'n', direction: 'asc' }] });
    const a = idOf(e, 'a');
    e.setEditingCell({ rowId: a, colKey: 'n' });
    expect(orderPart.get()).toBeUndefined();
    e.updateCell(a, 'n', 9);
    expect(names(e)).toEqual(['b', 'c', 'a']);
    expect(e.getState().reorderHeld).toBe(false);
  });

  it('loads at once for deferReordering, and holds rows until refreshOrder', async () => {
    const { GridEngine, orderPart, names, idOf } = await fresh();
    const e = new GridEngine<Rec>({ columns, rows: data, sortModel: [{ colKey: 'n', direction: 'asc' }], deferReordering: true });
    await vi.waitFor(() => expect(orderPart.status()).toBe('ready'));
    e.updateCell(idOf(e, 'a'), 'n', 9);
    expect(names(e)).toEqual(['a', 'b', 'c']);
    expect(e.getState().reorderHeld).toBe(true);
    e.refreshOrder();
    expect(names(e)).toEqual(['b', 'c', 'a']);
  });

  it('loads when deferReordering is turned on later', async () => {
    const { GridEngine, orderPart } = await fresh();
    const e = new GridEngine<Rec>({ columns, rows: data });
    e.setDeferReordering(true);
    await vi.waitFor(() => expect(orderPart.status()).toBe('ready'));
  });
});
