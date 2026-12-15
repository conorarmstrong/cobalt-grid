import { afterEach, describe, expect, it, vi } from 'vitest';
import { GridEngine, applyNaturalLanguageFilter, type ColumnDef, type GridRow } from '../index';

interface Item {
  id: string;
  name: string;
  price: number;
  region: string;
  born: string;
}

const cols: ColumnDef<Item>[] = [
  { key: 'name', title: 'Name' },
  { key: 'price', title: 'Price', dataType: 'number' },
  { key: 'region', title: 'Region' },
  { key: 'born', title: 'Born', dataType: 'date' },
];
const data: Item[] = Array.from({ length: 10 }, (_, i) => ({
  id: String(i),
  name: `Secret ${i}`,
  price: i * 10,
  region: i % 2 ? 'EMEA' : 'APAC',
  born: `2024-0${(i % 9) + 1}-01`,
}));
const make = () => new GridEngine<Item>({ rows: data.map((d) => ({ id: d.id, data: d, kind: 'data' }) as GridRow<Item>), columns: cols });
const shown = (e: GridEngine<Item>) => e.getState().visibleRows.map((r) => r.id);

afterEach(() => vi.useRealTimers());

describe('what the model is sent', () => {
  it('is the phrase and the column schema, with no row data, unless the app opts in', async () => {
    const e = make();
    const ask = vi.fn(async () => []);
    await applyNaturalLanguageFilter(e, 'cheap ones', { ask });
    const [text, schema] = ask.mock.calls[0] as unknown as [string, { rowCount: number; columns: Array<{ key: string; sampleValues: unknown[] }> }];
    expect(text).toBe('cheap ones');
    expect(schema.columns.map((c) => c.key)).toEqual(['name', 'price', 'region', 'born']);
    expect(schema.columns.every((c) => c.sampleValues.length === 0)).toBe(true);
    expect(JSON.stringify(schema)).not.toContain('Secret');
    expect(JSON.stringify(schema)).not.toContain('EMEA');
  });

  it('adds sample values only when sampleRows is set', async () => {
    const e = make();
    const ask = vi.fn(async () => []);
    await applyNaturalLanguageFilter(e, 'cheap ones', { ask, sampleRows: 2 });
    const schema = (ask.mock.calls[0] as unknown as [string, { columns: Array<{ key: string; sampleValues: unknown[] }> }])[1];
    expect(schema.columns.find((c) => c.key === 'name')!.sampleValues).toEqual(['Secret 0', 'Secret 1']);
  });

  it('gets an abort signal as a third argument', async () => {
    const ask = vi.fn(async () => []);
    await applyNaturalLanguageFilter(make(), 'x', { ask });
    const info = (ask.mock.calls[0] as unknown[])[2] as { signal: AbortSignal };
    expect(info.signal).toBeInstanceOf(AbortSignal);
    expect(info.signal.aborted).toBe(false);
  });
});

describe('a model that is slow', () => {
  it('falls back to the reader when the answer takes longer than timeoutMs, and aborts the call', async () => {
    vi.useFakeTimers();
    const e = make();
    let signal: AbortSignal | undefined;
    const ask = vi.fn(
      (_t: string, _s: unknown, info?: { signal: AbortSignal }) =>
        new Promise<never[]>(() => {
          signal = info?.signal;
        })
    );
    const pending = applyNaturalLanguageFilter(e, 'price > 50', { ask, timeoutMs: 500 });
    await vi.advanceTimersByTimeAsync(500);
    const r = await pending;
    expect(r).toMatchObject({ ok: true, source: 'parser' });
    expect(r.error).toMatch(/timed out/i);
    expect(signal?.aborted).toBe(true);
    expect(shown(e)).toEqual(['6', '7', '8', '9']);
  });

  it('ignores an answer that arrives after the timeout', async () => {
    vi.useFakeTimers();
    const e = make();
    const late = new Promise<Array<{ colKey: string; operator: string; value: string }>>((resolve) => setTimeout(() => resolve([{ colKey: 'region', operator: 'equals', value: 'APAC' }]), 2000));
    const pending = applyNaturalLanguageFilter(e, 'price > 50', { ask: () => late, timeoutMs: 100 });
    await vi.advanceTimersByTimeAsync(3000);
    await pending;
    expect(e.getState().filters.map((f) => f.colKey)).toEqual(['price']);
  });

  it('reports a timeout when there is no fallback', async () => {
    vi.useFakeTimers();
    const pending = applyNaturalLanguageFilter(make(), 'x', { ask: () => new Promise(() => undefined), timeoutMs: 50, fallback: false });
    await vi.advanceTimersByTimeAsync(50);
    expect(await pending).toMatchObject({ ok: false, source: 'none' });
  });

  it('waits as long as it must when timeoutMs is 0', async () => {
    vi.useFakeTimers();
    const e = make();
    const pending = applyNaturalLanguageFilter(e, 'x', {
      ask: () => new Promise((resolve) => setTimeout(() => resolve([{ colKey: 'region', operator: 'equals', value: 'EMEA' }]), 60_000)),
      timeoutMs: 0,
    });
    await vi.advanceTimersByTimeAsync(60_000);
    expect((await pending).source).toBe('model');
  });
});

describe('an answer that is not trusted', () => {
  it.each([
    ['an unknown column', [{ colKey: 'ghost', operator: 'equals', value: 1 }]],
    ['an unknown operator', [{ colKey: 'price', operator: 'drop table', value: 1 }]],
    ['a function as a value', [{ colKey: 'price', operator: 'gt', value: () => 1 }]],
    ['an object as a value', [{ colKey: 'name', operator: 'contains', value: { toString: () => 'x' } }]],
    ['text for a number column', [{ colKey: 'price', operator: 'gt', value: 'lots' }]],
    ['an unsafe regex', [{ colKey: 'name', operator: 'regex', value: '(a+)+$' }]],
    ['something that is not a list', { colKey: 'price', operator: 'gt', value: 1 }],
    ['text', 'region = EMEA'],
  ])('falls back to the reader for %s and applies nothing from it', async (_n, answer) => {
    const e = make();
    const r = await applyNaturalLanguageFilter(e, 'price > 50', { ask: async () => answer as never });
    expect(r.source).toBe('parser');
    expect(r.rejected.length).toBeGreaterThan(0);
    expect(e.getState().filters.map((f) => f.colKey)).toEqual(['price']);
  });

  it('never calls anything a reply holds', async () => {
    const e = make();
    const spy = vi.fn();
    const evil = { colKey: 'price', operator: 'gt', value: 5, run: spy, toString: spy, toJSON: spy };
    const r = await applyNaturalLanguageFilter(e, 'x', { ask: async () => [evil] as never });
    expect(r.source).toBe('model');
    expect(spy).not.toHaveBeenCalled();
    expect(e.getState().filters[0]).toEqual({ colKey: 'price', operator: 'gt', value: 5 });
  });
});

describe('limits on a reply', () => {
  const run = (answer: unknown, e = make()) => applyNaturalLanguageFilter(e, 'price > 50', { ask: async () => answer as never }).then((r) => ({ r, e }));
  const colsOf = (e: GridEngine<Item>) => e.getState().filters.map((f) => f.colKey);

  it.each([
    ['an in list of long strings', [{ colKey: 'name', operator: 'in', value: ['x'.repeat(501)] }]],
    ['an in list that is too big in all', [{ colKey: 'name', operator: 'in', value: Array.from({ length: 100 }, () => 'x'.repeat(400)) }]],
    ['a valueTo that is an object', [{ colKey: 'price', operator: 'equals', value: 1, valueTo: { a: 1 } }]],
    ['a valueTo that is long', [{ colKey: 'name', operator: 'equals', value: 'a', valueTo: 'y'.repeat(501) }]],
    ['between with a valueTo that is not a number', [{ colKey: 'price', operator: 'between', value: 1, valueTo: 'lots' }]],
    ['a relative value that is an object', [{ colKey: 'born', operator: 'relative', value: { a: 1 } }]],
    ['a relative value that is not a known name', [{ colKey: 'born', operator: 'relative', value: 'someday' }]],
    ['a relative value that is huge', [{ colKey: 'born', operator: 'relative', value: 'y'.repeat(9000) }]],
  ])('falls back to the reader for %s', async (_n, answer) => {
    const { r, e } = await run(answer);
    expect(r.source).toBe('parser');
    expect(r.rejected.length).toBeGreaterThan(0);
    expect(colsOf(e)).toEqual(['price']);
  });

  it('does not clear the filters on an empty reply, the reader answers', async () => {
    const e = make();
    e.setFilters([{ colKey: 'region', operator: 'equals', value: 'EMEA' }]);
    const { r } = await run([], e);
    expect(r.source).toBe('parser');
    expect(colsOf(e)).toEqual(['region', 'price']);
    const none = await applyNaturalLanguageFilter(e, 'qwertyuiop', { ask: async () => [], fallback: false });
    expect(none.ok).toBe(false);
    expect(colsOf(e)).toEqual(['region', 'price']);
  });

  it('replaces an older compound filter with the filters of the reply', async () => {
    const e = make();
    await applyNaturalLanguageFilter(e, 'region is EMEA or price > 70');
    expect(e.getState().compoundFilter).not.toBeNull();
    await run([{ colKey: 'price', operator: 'gt', value: 5 }], e);
    expect(e.getState().compoundFilter).toBeNull();
  });

  it.each([Infinity, Number.NaN, 2 ** 31, 1e12])('timeoutMs %s does not make the model time out at once', async (ms) => {
    vi.useFakeTimers();
    const e = make();
    const pending = applyNaturalLanguageFilter(e, 'x', {
      ask: () => new Promise((resolve) => setTimeout(() => resolve([{ colKey: 'region', operator: 'equals', value: 'EMEA' }]), 5000)),
      timeoutMs: ms,
    });
    await vi.advanceTimersByTimeAsync(5000);
    expect((await pending).source).toBe('model');
  });
});

describe('showing what was applied', () => {
  it('lists the filters of a model answer as chips', async () => {
    const e = make();
    const r = await applyNaturalLanguageFilter(e, 'x', {
      ask: async () => [
        { colKey: 'price', operator: 'between', value: 20, valueTo: 60 },
        { colKey: 'region', operator: 'in', value: ['EMEA', 'APAC'] },
        { colKey: 'name', operator: 'isNotEmpty' },
        { colKey: 'born', operator: 'relative', value: 'lastWeek' },
        { colKey: 'name', operator: 'notContains', value: 'zz' },
        { colKey: 'price', operator: 'lt', value: 10, extraConditions: [{ operator: 'gt', value: 80 }], extraLogic: 'OR' },
      ],
    });
    expect(r.source).toBe('model');
    expect(r.chips).toEqual([
      'Price between 20 and 60',
      'Region in EMEA, APAC',
      'Name is not empty',
      'Born is last week',
      'Name does not contain zz',
      'Price < 10 or > 80',
    ]);
  });

  it('lists what the reader did as chips', async () => {
    const r = await applyNaturalLanguageFilter(make(), 'price > 50 and region is EMEA');
    expect(r.source).toBe('parser');
    expect(r.chips).toEqual(['Price > 50', 'Region is EMEA']);
  });

  it('has no chips when nothing was applied', async () => {
    const r = await applyNaturalLanguageFilter(make(), 'filter nonsense > 5');
    expect(r).toMatchObject({ ok: false, chips: [] });
  });

  it('undoes a model answer, a compound filter and a search', async () => {
    const e = make();
    e.setQuickSearch('Secret');
    const r = await applyNaturalLanguageFilter(e, 'x', { ask: async () => [{ colKey: 'price', operator: 'gt', value: 50 }] });
    expect(shown(e)).toEqual(['6', '7', '8', '9']);
    r.undo();
    expect(shown(e)).toHaveLength(10);
    expect(e.getState().quickSearch).toBe('Secret');
    const o = await applyNaturalLanguageFilter(e, 'region is EMEA or price > 70');
    expect(e.getState().compoundFilter).not.toBeNull();
    o.undo();
    expect(e.getState().compoundFilter).toBeNull();
  });
});
