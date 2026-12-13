import { describe, expect, it, vi } from 'vitest';
import {
  AuditGovernanceManager,
  GridEngine,
  applyNaturalLanguageFilter,
  createGridTools,
  validateFilterModel,
  type ColumnDef,
  type GridRow,
} from '../index';

interface Item {
  id: string;
  name: string;
  price: number;
  stock: number;
  region: string;
  born: string;
}

const cols: ColumnDef<Item>[] = [
  { key: 'name', title: 'Name' },
  { key: 'price', title: 'Price', dataType: 'number' },
  { key: 'stock', title: 'Stock', dataType: 'number' },
  { key: 'region', title: 'Region' },
  { key: 'born', title: 'Born', dataType: 'date' },
  { key: 'locked', title: 'Locked', sortable: false },
];
const data: Item[] = Array.from({ length: 10 }, (_, i) => ({
  id: String(i),
  name: `Item ${i}`,
  price: i * 10,
  stock: i % 4,
  region: i % 2 ? 'EMEA' : 'APAC',
  born: `2024-0${(i % 9) + 1}-01`,
}));
const make = () => new GridEngine<Item>({ rows: data.map((d) => ({ id: d.id, data: d, kind: 'data' }) as GridRow<Item>), columns: cols });
const shown = (e: GridEngine<Item>) => e.getState().visibleRows.map((r) => r.id);

describe('validateFilterModel', () => {
  it('accepts a good model and rebuilds each filter from known fields', () => {
    const r = validateFilterModel(
      [{ colKey: 'price', operator: 'gt', value: 30, evil: '__proto__', extraConditions: [{ operator: 'lt', value: '80', junk: 1 }], extraLogic: 'AND' }],
      cols
    );
    expect(r.rejected).toEqual([]);
    expect(r.filters).toEqual([{ colKey: 'price', operator: 'gt', value: 30, extraConditions: [{ operator: 'lt', value: '80' }], extraLogic: 'AND' }]);
  });

  it('refuses things the columns cannot read', () => {
    const bad: unknown[] = [
      { colKey: 'nope', operator: 'equals', value: 1 },
      { colKey: 'price', operator: 'wobble', value: 1 },
      { colKey: 'price', operator: 'gt', value: 'lots' },
      { colKey: 'born', operator: 'gt', value: 'yesterday-ish' },
      { colKey: 'name', operator: 'regex', value: '(' },
      { colKey: 'name', operator: 'regex', value: '(a+)+$' },
      { colKey: 'name', operator: 'in', value: 'a' },
      { colKey: 'name', operator: 'in', value: [] },
      { colKey: 'name', operator: 'contains', value: { a: 1 } },
      { colKey: 'price', operator: 'between', value: 1 },
      { colKey: 'name', operator: 'contains', value: 'x', extraLogic: 'XOR', extraConditions: [] },
      { colKey: 'name', operator: 'contains', value: 'x'.repeat(501) },
      'text',
      null,
    ];
    for (const b of bad) {
      const r = validateFilterModel([b], cols);
      expect(r.filters, JSON.stringify(b)).toEqual([]);
      expect(r.rejected, JSON.stringify(b)).toHaveLength(1);
    }
  });

  it('refuses a model that is not a list, or is too long', () => {
    expect(validateFilterModel({ colKey: 'name' }, cols).rejected).toHaveLength(1);
    expect(validateFilterModel(Array.from({ length: 21 }, () => ({ colKey: 'name', operator: 'isEmpty' })), cols).rejected).toHaveLength(1);
  });

  it('takes valueless operators and a relative date', () => {
    const r = validateFilterModel([{ colKey: 'name', operator: 'isEmpty' }, { colKey: 'born', operator: 'relative', value: 'thisMonth' }], cols);
    expect(r.filters).toHaveLength(2);
  });
});

describe('applyNaturalLanguageFilter', () => {
  it('applies a valid model answer and passes the schema to the hook', async () => {
    const e = make();
    const ask = vi.fn(async () => [{ colKey: 'region', operator: 'equals', value: 'EMEA' }]);
    const r = await applyNaturalLanguageFilter(e, 'only EMEA', { ask, sampleRows: 2 });
    expect(r).toMatchObject({ ok: true, source: 'model' });
    expect(shown(e)).toEqual(['1', '3', '5', '7', '9']);
    const [text, schema] = ask.mock.calls[0] as unknown as [string, { columns: { key: string; sampleValues: unknown[] }[] }];
    expect(text).toBe('only EMEA');
    expect(schema.columns.find((c) => c.key === 'name')!.sampleValues).toHaveLength(2);
  });

  it('sends no sample values with sampleRows 0', async () => {
    const e = make();
    const ask = vi.fn(async () => []);
    await applyNaturalLanguageFilter(e, 'all', { ask, sampleRows: 0 });
    const schema = (ask.mock.calls[0] as unknown as [string, { columns: { sampleValues: unknown[] }[] }])[1];
    expect(schema.columns.every((c) => c.sampleValues.length === 0)).toBe(true);
  });

  it('applies nothing from a refused answer and falls back to the English parser', async () => {
    const e = make();
    const r = await applyNaturalLanguageFilter(e, 'price > 50', { ask: async () => [{ colKey: 'ghost', operator: 'equals', value: 1 }] });
    expect(r.source).toBe('parser');
    expect(r.rejected).toHaveLength(1);
    expect(shown(e)).toEqual(['6', '7', '8', '9']);
  });

  it('falls back when the model throws, and reports the error without a fallback', async () => {
    const boom = async () => {
      throw new Error('offline');
    };
    const a = make();
    const first = await applyNaturalLanguageFilter(a, 'region is EMEA', { ask: boom });
    expect(first).toMatchObject({ ok: true, source: 'parser', error: 'offline' });
    const b = make();
    const second = await applyNaturalLanguageFilter(b, 'region is EMEA', { ask: boom, fallback: false });
    expect(second).toMatchObject({ ok: false, source: 'none', error: 'offline' });
    expect(shown(b)).toHaveLength(10);
  });

  it('refuses a refused answer without a fallback, leaving the grid alone', async () => {
    const e = make();
    const r = await applyNaturalLanguageFilter(e, 'x', { ask: async () => [{ colKey: 'price', operator: 'gt', value: 'many' }], fallback: false });
    expect(r.ok).toBe(false);
    expect(r.summary).toMatch(/refused/);
    expect(shown(e)).toHaveLength(10);
  });

  it('runs only the parser with no hook, and undo restores the earlier state', async () => {
    const e = make();
    e.setQuickSearch('Item');
    const r = await applyNaturalLanguageFilter(e, 'price > 50');
    expect(r.source).toBe('parser');
    expect(shown(e)).toHaveLength(4);
    r.undo();
    expect(shown(e)).toHaveLength(10);
    expect(e.getState().quickSearch).toBe('Item');
  });

  it('does nothing for empty text', async () => {
    const r = await applyNaturalLanguageFilter(make(), '   ');
    expect(r.ok).toBe(false);
  });
});

describe('createGridTools', () => {
  it('describes the tools, and leaves out createChart without a handler', () => {
    const t = createGridTools(make());
    expect(t.definitions.map((d) => d.name)).toEqual(['filter', 'sort', 'group', 'select', 'summarise']);
    const withChart = createGridTools(make(), { createChart: () => undefined });
    expect(withChart.definitions.map((d) => d.name)).toContain('createChart');
    expect(createGridTools(make(), { allow: ['sort'] }).definitions.map((d) => d.name)).toEqual(['sort']);
    expect(t.definitions.every((d) => d.parameters.type === 'object')).toBe(true);
    expect(t.schema().columns.map((c) => c.key)).toContain('price');
  });

  it('filters, adds to filters, and undoes', () => {
    const e = make();
    const t = createGridTools(e);
    const a = t.run({ name: 'filter', arguments: { filters: [{ colKey: 'region', operator: 'equals', value: 'EMEA' }] } });
    expect(a.ok).toBe(true);
    expect(shown(e)).toHaveLength(5);
    const b = t.run({ name: 'filter', arguments: JSON.stringify({ mode: 'add', filters: [{ colKey: 'price', operator: 'gt', value: 50 }] }) });
    expect(b.ok).toBe(true);
    expect(shown(e)).toEqual(['7', '9']);
    b.undo!();
    expect(shown(e)).toHaveLength(5);
    a.undo!();
    expect(shown(e)).toHaveLength(10);
  });

  it('refuses bad filters and changes nothing', () => {
    const e = make();
    const t = createGridTools(e);
    const r = t.run({ name: 'filter', arguments: { filters: [{ colKey: 'zip', operator: 'equals', value: 1 }] } });
    expect(r).toMatchObject({ ok: false });
    expect(r.undo).toBeUndefined();
    expect(e.getState().filters).toEqual([]);
  });

  it('sorts, refuses unsortable, unknown and repeated columns, and clears', () => {
    const e = make();
    const t = createGridTools(e);
    const ok = t.run({ name: 'sort', arguments: { sort: [{ colKey: 'price', direction: 'desc' }] } });
    expect(ok.ok).toBe(true);
    expect(shown(e)[0]).toBe('9');
    expect(t.run({ name: 'sort', arguments: { sort: [{ colKey: 'locked', direction: 'asc' }] } }).ok).toBe(false);
    expect(t.run({ name: 'sort', arguments: { sort: [{ colKey: 'zip', direction: 'asc' }] } }).ok).toBe(false);
    expect(t.run({ name: 'sort', arguments: { sort: [{ colKey: 'price', direction: 'up' }] } }).ok).toBe(false);
    expect(t.run({ name: 'sort', arguments: { sort: [{ colKey: 'price', direction: 'asc' }, { colKey: 'price', direction: 'desc' }] } }).ok).toBe(false);
    expect(e.getState().sortModel).toEqual([{ colKey: 'price', direction: 'desc' }]);
    ok.undo!();
    expect(e.getState().sortModel).toEqual([]);
  });

  it('groups and ungroups', () => {
    const e = make();
    const t = createGridTools(e);
    const g = t.run({ name: 'group', arguments: { columns: ['region'] } });
    expect(g.ok).toBe(true);
    expect(e.getState().grouping.columns).toEqual(['region']);
    expect(t.run({ name: 'group', arguments: { columns: ['ghost'] } }).ok).toBe(false);
    g.undo!();
    expect(e.getState().grouping.columns).toEqual([]);
  });

  it('selects by condition or by id, refuses unknown ids and too many rows, and clears', () => {
    const e = make();
    const t = createGridTools(e, { maxSelect: 4 });
    const w = t.run({ name: 'select', arguments: { where: [{ colKey: 'price', operator: 'gte', value: 70 }] } });
    expect(w.ok).toBe(true);
    expect([...e.getState().selectedRowIds].sort()).toEqual(['7', '8', '9']);
    expect(t.run({ name: 'select', arguments: { where: [{ colKey: 'price', operator: 'gte', value: 10 }] } }).ok).toBe(false);
    expect(t.run({ name: 'select', arguments: { rowIds: ['nope'] } }).ok).toBe(false);
    expect(t.run({ name: 'select', arguments: { rowIds: ['1', '2'] } }).ok).toBe(true);
    expect([...e.getState().selectedRowIds].sort()).toEqual(['1', '2']);
    expect(t.run({ name: 'select', arguments: { clear: true } }).ok).toBe(true);
    expect(e.getState().selectedRowIds.size).toBe(0);
    expect(t.run({ name: 'select', arguments: {} }).ok).toBe(false);
    w.undo!();
    expect(e.getState().selectedRowIds.size).toBe(0);
  });

  it('summarises the rows now shown, and by another column', () => {
    const e = make();
    const t = createGridTools(e);
    t.run({ name: 'filter', arguments: { filters: [{ colKey: 'region', operator: 'equals', value: 'EMEA' }] } });
    const sum = t.run({ name: 'summarise', arguments: { colKey: 'price', fn: 'sum' } });
    expect(sum.data).toEqual({ value: 250, rows: 5 });
    expect(sum.undo).toBeUndefined();
    t.run({ name: 'filter', arguments: { filters: [] } });
    const by = t.run({ name: 'summarise', arguments: { colKey: 'price', fn: 'max', groupBy: 'region' } });
    expect(by.data).toEqual({
      groups: [
        { key: 'APAC', value: 80, rows: 5 },
        { key: 'EMEA', value: 90, rows: 5 },
      ],
    });
    expect(t.run({ name: 'summarise', arguments: { colKey: 'price', fn: 'median' } }).ok).toBe(false);
    expect(t.run({ name: 'summarise', arguments: { colKey: 'ghost', fn: 'sum' } }).ok).toBe(false);
  });

  it('checks chart specs, hands them to your code, and undoes through the function it returns', () => {
    const e = make();
    const removed = vi.fn();
    const made = vi.fn(() => removed);
    const t = createGridTools(e, { createChart: made });
    const ok = t.run({ name: 'createChart', arguments: { type: 'bar', category: 'region', series: ['price'], aggregation: 'sum', title: 'Price' } });
    expect(ok.ok).toBe(true);
    expect(made).toHaveBeenCalledWith({ type: 'bar', category: 'region', series: ['price'], aggregation: 'sum', title: 'Price' });
    ok.undo!();
    expect(removed).toHaveBeenCalled();
    expect(t.run({ name: 'createChart', arguments: { type: 'spiral' } }).ok).toBe(false);
    expect(t.run({ name: 'createChart', arguments: { type: 'bar', series: ['ghost'] } }).ok).toBe(false);
    expect(t.run({ name: 'createChart', arguments: { type: 'bar', series: Array(9).fill('price') } }).ok).toBe(false);
    expect(made).toHaveBeenCalledTimes(1);
  });

  it('refuses unknown tools, tools not allowed, bad JSON and non-object arguments, without throwing', () => {
    const t = createGridTools(make(), { allow: ['sort'] });
    expect(t.run({ name: 'deleteEverything', arguments: {} }).ok).toBe(false);
    expect(t.run({ name: 'filter', arguments: { filters: [] } }).ok).toBe(false);
    expect(t.run({ name: 'sort', arguments: '{nope' }).ok).toBe(false);
    expect(t.run({ name: 'sort', arguments: [1] }).ok).toBe(false);
    expect(t.run({ name: 'sort', arguments: 5 }).ok).toBe(false);
    expect(t.run(null as never).ok).toBe(false);
    expect(t.run({ name: '__proto__', arguments: {} }).ok).toBe(false);
  });

  it('logs every call, applied or refused, in the audit log', () => {
    const audit = new AuditGovernanceManager();
    const e = make();
    const t = createGridTools(e, { audit, actorLabel: 'helper' });
    t.run({ name: 'sort', arguments: { sort: [{ colKey: 'price', direction: 'asc' }] } });
    t.run({ name: 'sort', arguments: { sort: [{ colKey: 'ghost', direction: 'asc' }] } });
    t.run({ name: 'nothing' });
    const log = audit.getLog();
    expect(log.map((l) => [l.actor, l.actorLabel, l.action, l.approved])).toEqual([
      ['ai', 'helper', 'ai-tool', true],
      ['ai', 'helper', 'ai-tool', false],
      ['ai', 'helper', 'ai-tool', false],
    ]);
    expect(log[0]!.summary).toMatch(/^sort: Sorted by price asc/);
    expect(log[1]!.summary).toMatch(/Refused/);
  });

  it('refuses row matching and summaries on server rows', () => {
    const e = make();
    vi.spyOn(e, 'isServerSide').mockReturnValue(true);
    const t = createGridTools(e);
    expect(t.run({ name: 'summarise', arguments: { colKey: 'price', fn: 'sum' } }).ok).toBe(false);
    expect(t.run({ name: 'select', arguments: { clear: true } }).ok).toBe(false);
  });
});
