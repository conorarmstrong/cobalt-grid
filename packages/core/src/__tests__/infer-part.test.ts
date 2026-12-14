import { beforeEach, describe, expect, it, vi } from 'vitest';

type Rec = Record<string, unknown>;

const data = [
  { name: 'a', n: 1 },
  { name: 'b', n: 2 },
];

// Each test gets its own copy of the modules, so the code that reads columns has not loaded yet
beforeEach(() => vi.resetModules());

async function fresh() {
  const { GridEngine } = await import('../grid-engine.js');
  const { inferPart } = await import('../internal/lazy-parts.js');
  const { preload } = await import('../lazy.js');
  const keys = (e: InstanceType<typeof GridEngine<Rec>>) => e.getState().columns.map((c) => c.key);
  const arrived = async () => {
    await inferPart.load();
    await Promise.resolve();
  };
  return { GridEngine, inferPart, preload, keys, arrived };
}

describe('the column inference part', () => {
  it('is not loaded by a grid that has columns', async () => {
    const { GridEngine, inferPart } = await fresh();
    const e = new GridEngine<Rec>({ columns: [{ key: 'name', title: 'Name' }], rows: data });
    expect(e.getState().columns).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 0));
    expect(inferPart.status()).toBe('idle');
  });

  it('has no columns at first when none were given, then reads them from the rows once it has loaded', async () => {
    const { GridEngine, keys, arrived } = await fresh();
    const e = new GridEngine<Rec>({ rows: data });
    const seen: number[] = [];
    e.subscribe((s) => seen.push(s.columns.length));
    expect(keys(e)).toEqual([]);
    await arrived();
    expect(keys(e)).toEqual(['name', 'n']);
    expect(e.getState().visibleColumns).toHaveLength(2);
    expect(seen[seen.length - 1]).toBe(2);
  });

  it('has the columns at once when the part was preloaded, as a server render needs', async () => {
    const { GridEngine, preload, keys } = await fresh();
    await preload('infer');
    const e = new GridEngine<Rec>({ rows: data });
    expect(keys(e)).toEqual(['name', 'n']);
  });

  it('reads the rows as they are when the part arrives, not as they were when it was asked for', async () => {
    const { GridEngine, keys, arrived } = await fresh();
    const e = new GridEngine<Rec>({ rows: data });
    e.setRows([{ other: 1, more: 2 }]);
    await arrived();
    expect(keys(e)).toEqual(['other', 'more']);
  });

  it('reads columns for rows set on a grid that started empty', async () => {
    const { GridEngine, keys, arrived } = await fresh();
    const e = new GridEngine<Rec>({});
    e.setRows(data);
    expect(keys(e)).toEqual([]);
    await arrived();
    expect(keys(e)).toEqual(['name', 'n']);
  });

  it('leaves columns that were set while it loaded alone', async () => {
    const { GridEngine, keys, arrived } = await fresh();
    const e = new GridEngine<Rec>({ rows: data });
    e.setColumns([{ key: 'name', title: 'Name' }]);
    await arrived();
    expect(keys(e)).toEqual(['name']);
  });

  it('drops explicit columns for an empty list and reads them again when the part has loaded', async () => {
    const { GridEngine, keys, arrived } = await fresh();
    const e = new GridEngine<Rec>({ columns: [{ key: 'name', title: 'Name' }], rows: data });
    e.setColumns([]);
    expect(keys(e)).toEqual([]);
    await arrived();
    expect(keys(e)).toEqual(['name', 'n']);
  });
});
