import { describe, it, expect, vi } from 'vitest';
import {
  AIPromptActionRegistry,
  AuditGovernanceManager,
  CellFormatStore,
  GridEngine,
  fromAceGridColumns,
  fromAceGridOptions,
  fromAgGridColumns,
  fromAgGridOptions,
  fromMuiDataGridColumns,
  generateAISchema,
  type ColumnDef,
  type GridRow, PluginManager, applyNaturalLanguageQuery,
} from '../index';

interface Item {
  id: string;
  name: string;
  price: number | null;
  stock: number;
  active: boolean;
  tier: string;
  trend?: number[];
}

const cols: ColumnDef<Item>[] = [
  { key: 'name', title: 'Name', editable: true, description: 'Product name' },
  { key: 'price', title: 'Price', dataType: 'currency' },
  { key: 'stock', title: 'Stock', dataType: 'number', editable: () => true },
  { key: 'active', title: 'Active', dataType: 'boolean' },
  {
    key: 'tier',
    title: 'Tier',
    dataType: 'select',
    options: [{ label: 'Gold', value: 'gold' }, { label: 'Silver', value: 'silver' }],
  },
  { key: 'trend', title: 'Trend', dataType: 'sparkline' },
];

const items: Item[] = Array.from({ length: 8 }, (_, i) => ({
  id: String(i),
  name: `Item ${i}`,
  price: i === 3 ? null : i * 10,
  stock: i,
  active: i % 2 === 0,
  tier: i % 2 ? 'gold' : 'silver',
  trend: [i, i + 1],
}));
const rows: GridRow<Item>[] = items.map((d) => ({ id: d.id, data: d, kind: 'data' }));

describe('generateAISchema', () => {
  it('describes columns with types, enums, descriptions and bounded samples', () => {
    const s = generateAISchema(cols, rows, 3);
    expect(s.schemaVersion).toBe('1.0');
    expect(s.rowCount).toBe(8);
    expect(s.jsonSchema.properties.name).toEqual({ type: 'string', description: 'Product name' });
    expect(s.jsonSchema.properties.price.type).toBe('number');
    expect(s.jsonSchema.properties.stock.type).toBe('number');
    expect(s.jsonSchema.properties.active.type).toBe('boolean');
    expect(s.jsonSchema.properties.trend.type).toBe('array');
    expect(s.jsonSchema.properties.tier).toMatchObject({ type: 'string', enum: ['gold', 'silver'] });
    const name = s.columns.find((c) => c.key === 'name')!;
    expect(name.sampleValues).toEqual(['Item 0', 'Item 1', 'Item 2']);
    expect(name.editable).toBe(true);
    expect(s.columns.find((c) => c.key === 'stock')!.editable).toBe(true);
    expect(s.columns.find((c) => c.key === 'price')!.editable).toBe(false);
    expect(s.columns.find((c) => c.key === 'tier')!.options).toEqual(['gold', 'silver']);
    expect(s.columns.find((c) => c.key === 'price')!.dataType).toBe('currency');
    expect(s.columns.find((c) => c.key === 'name')!.dataType).toBe('text');
  });

  it('omits null samples, counts only data rows, and derives nullability from the data', () => {
    const mixed: GridRow<Item>[] = [{ id: 'g', data: items[0], kind: 'group' }, ...rows];
    const s = generateAISchema(cols, mixed);
    expect(s.rowCount).toBe(8);
    const price = s.columns.find((c) => c.key === 'price')!;
    expect(price.nullable).toBe(true);
    expect(price.sampleValues).toEqual([0, 10, 20, 40]);
    expect(s.columns.find((c) => c.key === 'name')!.nullable).toBe(false);
    expect(s.columns.find((c) => c.key === 'name')!.sampleValues).toHaveLength(5);
  });

  it('handles empty input', () => {
    const s = generateAISchema(cols, []);
    expect(s.rowCount).toBe(0);
    expect(s.columns.every((c) => c.sampleValues.length === 0 && !c.nullable)).toBe(true);
  });

  it('scales to many rows without scanning them all for samples', () => {
    const big: GridRow<Item>[] = Array.from({ length: 200_000 }, (_, i) => ({ id: String(i), data: items[i % 8], kind: 'data' }));
    const t0 = performance.now();
    generateAISchema(cols, big);
    // Loose budget: catches complexity blow-ups without failing on slow CI runners.
    expect(performance.now() - t0).toBeLessThan(5000);
  });
});

describe('AIPromptActionRegistry', () => {
  const action = {
    id: 'discount',
    label: 'Discount',
    description: 'Apply 10% off',
    run: ({ rows: r, schema }: { rows: GridRow<Item>[]; schema: { rowCount: number } }) => ({
      summary: `Discount on ${schema.rowCount} rows`,
      changes: r.slice(0, 2).map((row) => ({ rowId: row.id, colKey: 'price', before: row.data.price, after: 1 })),
      outputText: 'ok',
    }),
  };
  const ctx = { prompt: 'p', rows, columns: cols, selectedRowIds: new Set<string | number>() };

  it('registers, lists and runs actions with a schema', async () => {
    const reg = new AIPromptActionRegistry<Item>();
    reg.register(action);
    expect(reg.list().map((a) => a.id)).toEqual(['discount']);
    const { result, proposal } = await reg.execute('discount', ctx);
    expect(result.summary).toBe('Discount on 8 rows');
    expect(proposal).toBeUndefined();
  });

  it('routes mutations through governance as a reviewable proposal', async () => {
    const reg = new AIPromptActionRegistry<Item>();
    reg.register(action);
    const gov = new AuditGovernanceManager();
    const { proposal } = await reg.execute('discount', ctx, gov);
    expect(proposal?.status).toBe('pending');
    expect(proposal?.changes).toHaveLength(2);
    expect(gov.getProposals()).toHaveLength(1);
  });

  it('creates no proposal when an action makes no changes, even if changes is missing', async () => {
    const reg = new AIPromptActionRegistry<Item>();
    reg.register({ id: 'noop', label: 'N', description: '', run: () => ({ summary: 's', changes: [] }) });
    reg.register({ id: 'sloppy', label: 'S', description: '', run: () => ({ summary: 's' }) as never });
    const gov = new AuditGovernanceManager();
    expect((await reg.execute('noop', ctx, gov)).proposal).toBeUndefined();
    expect((await reg.execute('sloppy', ctx, gov)).proposal).toBeUndefined();
    expect(gov.getProposals()).toHaveLength(0);
  });

  it('supports async actions, throws for unknown ids and propagates action errors', async () => {
    const reg = new AIPromptActionRegistry<Item>();
    reg.register({ id: 'slow', label: 'S', description: '', run: async () => ({ summary: 'done', changes: [] }) });
    reg.register({ id: 'bad', label: 'B', description: '', run: () => { throw new Error('model failed'); } });
    expect((await reg.execute('slow', ctx)).result.summary).toBe('done');
    await expect(reg.execute('missing', ctx)).rejects.toThrow('Unknown AI Prompt Action: missing');
    await expect(reg.execute('bad', ctx)).rejects.toThrow('model failed');
  });

  it('re-registering an id replaces the action', async () => {
    const reg = new AIPromptActionRegistry<Item>();
    reg.register({ ...action, label: 'one' });
    reg.register({ ...action, label: 'two' });
    expect(reg.list()).toHaveLength(1);
    expect(reg.list()[0].label).toBe('two');
  });
});

describe('CellFormatStore', () => {
  it('stores, merges and clears cell styles', () => {
    const s = new CellFormatStore();
    s.setCellStyle('r1', 'a', { background: '#fff' });
    s.setCellStyle('r1', 'a', { color: 'red' });
    expect(s.getCellStyle('r1', 'a')).toEqual({ background: '#fff', color: 'red' });
    expect(s.getCellStyle('r1', 'b')).toBeUndefined();
    s.clearCellStyle('r1', 'a');
    expect(s.getCellStyle('r1', 'a')).toBeUndefined();
  });

  it('keeps ids and column keys with separators apart, and returns copies', () => {
    const s = new CellFormatStore();
    s.setCellStyle('a::b', 'c', { color: 'red' });
    s.setCellStyle('a', 'b::c', { color: 'blue' });
    expect(s.getCellStyle('a::b', 'c')?.color).toBe('red');
    expect(s.getCellStyle('a', 'b::c')?.color).toBe('blue');
    const got = s.getCellStyle('a', 'b::c')!;
    got.color = 'green';
    expect(s.getCellStyle('a', 'b::c')?.color).toBe('blue');
    s.setCellStyle(1, 'x', { fontWeight: 'bold' });
    expect(s.getCellStyle(1, 'x')?.fontWeight).toBe('bold');
  });

  it('manages merges with sanitised spans', () => {
    const s = new CellFormatStore();
    s.mergeCells(1, 1, 2, 3);
    expect(s.getMerge(1, 1)).toEqual({ rowSpan: 2, colSpan: 3 });
    s.mergeCells(1, 1, 0, Number.NaN);
    expect(s.getMerge(1, 1)).toBeUndefined();
    s.mergeCells(0, 0, 2.9, 1);
    expect(s.getMerge(0, 0)).toEqual({ rowSpan: 2, colSpan: 1 });
    s.getMerge(0, 0)!.rowSpan = 99;
    expect(s.getMerge(0, 0)?.rowSpan).toBe(2);
    s.unmergeCells(0, 0);
    expect(s.getMerge(0, 0)).toBeUndefined();
  });
});

describe('fromAgGridColumns', () => {
  it('maps the common AG Grid column properties', () => {
    const [c] = fromAgGridColumns<Item>([
      {
        field: 'price',
        headerName: 'Unit Price',
        width: 120,
        minWidth: 80,
        maxWidth: 300,
        flex: 2,
        pinned: 'right',
        hide: true,
        sortable: false,
        filter: false,
        editable: true,
        resizable: false,
        aggFunc: 'avg',
        headerTooltip: 'tip',
        suppressMovable: true,
      },
    ]);
    expect(c).toMatchObject({
      key: 'price',
      field: 'price',
      title: 'Unit Price',
      width: 120,
      minWidth: 80,
      maxWidth: 300,
      flex: 2,
      pinned: 'right',
      hidden: true,
      sortable: false,
      filterable: false,
      editable: true,
      resizable: false,
      aggFunc: 'avg',
      description: 'tip',
      reorderable: false,
    });
  });

  it('applies the defaults and pinned variants', () => {
    const out = fromAgGridColumns([
      { field: 'a' },
      { colId: 'cid', field: 'b', pinned: true },
      { field: 'c', pinned: 'left' },
      { field: 'd', pinned: null },
      { headerName: 'No field' },
    ]);
    expect(out[0]).toMatchObject({ key: 'a', title: 'a', pinned: null, hidden: false, sortable: true, filterable: true, editable: false, resizable: true });
    expect(out[1]).toMatchObject({ key: 'cid', field: 'b', pinned: 'left' });
    expect(out[2].pinned).toBe('left');
    expect(out[3].pinned).toBeNull();
    expect(out[4]).toMatchObject({ key: 'col_4', title: 'No field' });
  });

  it('treats string filters as enabled and maps unknown aggregate names away', () => {
    const [a, b, c] = fromAgGridColumns([
      { field: 'a', filter: 'agTextColumnFilter' },
      { field: 'b', aggFunc: 'median' },
      { field: 'c', aggFunc: 'distinctCount' },
    ]);
    expect(a.filterable).toBe(true);
    expect(b.aggFunc).toBeUndefined();
    expect(c.aggFunc).toBe('distinctCount');
  });

  it('maps cellDataType and numericColumn types', () => {
    const out = fromAgGridColumns([
      { field: 'a', cellDataType: 'number' },
      { field: 'b', type: 'numericColumn' },
      { field: 'c', type: ['rightAligned'], cellDataType: 'date' },
      { field: 'd', cellDataType: true },
      { field: 'e', cellDataType: 'boolean' },
    ]);
    expect(out.map((c) => c.dataType)).toEqual(['number', 'number', 'date', undefined, 'boolean']);
    expect(out[1].align).toBe('right');
    expect(out[2].align).toBe('right');
    expect(out[0].align).toBeUndefined();
  });

  it('adapts valueGetter, valueFormatter and comparator to the row model', () => {
    const [c] = fromAgGridColumns<Item>([
      {
        colId: 'label',
        valueGetter: ({ data, node }) => `${(data as Item).name}#${node?.id}`,
        valueFormatter: ({ value, data }) => `${String(value)}|${(data as Item).stock}`,
        comparator: (a, b, na, nb) => (na?.id === 'x' ? -1 : nb?.id === 'x' ? 1 : Number(a) - Number(b)),
      },
    ]);
    const row: GridRow<Item> = { id: 'r7', data: items[2], kind: 'data' };
    expect(c.valueGetter!(row)).toBe('Item 2#r7');
    expect(c.valueFormatter!('v', row, c)).toBe('v|2');
    expect(c.comparator!(1, 2, row, row)).toBe(-1);
    expect(c.comparator!(1, 2, { ...row, id: 'x' }, row)).toBe(-1);
  });

  it('coerces formatter results to strings and wraps custom aggregation functions', () => {
    const [c] = fromAgGridColumns<Item>([
      { field: 'stock', aggFunc: ({ values }) => values.length, valueFormatter: (() => 42) as never },
    ]);
    const row: GridRow<Item> = { id: 'r', data: items[0], kind: 'data' };
    expect(c.valueFormatter!(1, row, c)).toBe('42');
    expect(typeof c.aggFunc).toBe('function');
    expect((c.aggFunc as (v: unknown[], r: GridRow<Item>[]) => unknown)([1, 2, 3], [])).toBe(3);
  });

  it('flattens column groups into groupHeader, including nested groups', () => {
    const out = fromAgGridColumns([
      { field: 'id' },
      {
        headerName: 'Athlete',
        children: [
          { field: 'name' },
          { headerName: 'Details', children: [{ field: 'age' }, { field: 'country' }] },
        ],
      },
      { children: [{ field: 'orphan' }] },
    ]);
    expect(out.map((c) => c.key)).toEqual(['id', 'name', 'age', 'country', 'orphan']);
    expect(out.map((c) => c.groupHeader)).toEqual([undefined, 'Athlete', 'Athlete / Details', 'Athlete / Details', undefined]);
  });

  it('merges defaultColDef underneath each column', () => {
    const out = fromAgGridColumns([{ field: 'a', width: 50 }, { field: 'b', sortable: true }], { sortable: false, width: 200, editable: true });
    expect(out[0]).toMatchObject({ width: 50, sortable: false, editable: true });
    expect(out[1]).toMatchObject({ width: 200, sortable: true });
  });

  it('does not mutate its input', () => {
    const defs = [{ field: 'a', children: undefined, pinned: true as const }];
    const snap = JSON.stringify(defs);
    fromAgGridColumns(defs);
    expect(JSON.stringify(defs)).toBe(snap);
  });

  it('produces columns a GridEngine can sort and filter with', () => {
    const engine = new GridEngine<Item>({
      rows: items,
      columns: fromAgGridColumns<Item>([
        { field: 'name' },
        { colId: 'double', valueGetter: ({ data }) => (data as Item).stock * 2 },
      ]),
    });
    engine.setSortModel([{ colKey: 'double', direction: 'desc' }]);
    expect(engine.getState().visibleRows[0].data.stock).toBe(7);
    engine.setFilters([{ colKey: 'double', operator: 'gt', value: 10 }]);
    expect(engine.getState().visibleRows).toHaveLength(2);
  });
});

describe('fromAgGridOptions', () => {
  it('converts rows, pagination, row height, getRowId and defaultColDef', () => {
    const opts = fromAgGridOptions<Item>({
      columnDefs: [{ field: 'name' }],
      defaultColDef: { width: 111 },
      rowData: items,
      rowHeight: 44,
      pagination: true,
      paginationPageSize: 25,
      getRowId: ({ data }) => `id-${data.id}`,
    });
    expect(opts.columns[0].width).toBe(111);
    expect(opts.rows).toBe(items);
    expect(opts.defaultRowHeight).toBe(44);
    expect(opts.pagination).toEqual({ enabled: true, pageSize: 25, pageIndex: 0 });
    expect(opts.getRowId!(items[1], 1)).toBe('id-1');
  });

  it('defaults sensibly', () => {
    const opts = fromAgGridOptions({ columnDefs: [{ field: 'a' }] });
    expect(opts.rows).toEqual([]);
    expect(opts.pagination).toBeUndefined();
    expect(opts.getRowId).toBeUndefined();
    expect(fromAgGridOptions({ columnDefs: [], pagination: true }).pagination?.pageSize).toBe(50);
  });

  it('creates an engine whose row ids come from getRowId', () => {
    const engine = new GridEngine<Item>(
      fromAgGridOptions<Item>({ columnDefs: [{ field: 'name' }], rowData: items, getRowId: ({ data }) => `x-${data.id}` })
    );
    expect(engine.getState().rawRows[3].id).toBe('x-3');
  });
});

describe('fromAceGridColumns / Options', () => {
  it('maps the Ace Grid column shape', () => {
    const [a, b] = fromAceGridColumns<Item>([
      { key: 'name', title: 'Item', width: 90, editable: true, sortable: false, filterable: false, pinned: 'left', hidden: true, align: 'center' },
      { key: 'stock' },
    ]);
    expect(a).toMatchObject({
      key: 'name',
      field: 'name',
      title: 'Item',
      width: 90,
      editable: true,
      sortable: false,
      filterable: false,
      pinned: 'left',
      hidden: true,
      align: 'center',
    });
    expect(b).toMatchObject({ key: 'stock', title: 'stock', editable: false, sortable: true, filterable: true, pinned: null, hidden: false });
  });

  it('passes through sizing, data type and group header when present', () => {
    const [c] = fromAceGridColumns([{ key: 'p', minWidth: 10, maxWidth: 20, flex: 1, dataType: 'currency', groupHeader: 'Money' }]);
    expect(c).toMatchObject({ minWidth: 10, maxWidth: 20, flex: 1, dataType: 'currency', groupHeader: 'Money' });
  });

  it('converts options with and without paging', () => {
    expect(fromAceGridOptions({ columns: [{ key: 'a' }], rows: [{ a: 1 }], pageSize: 20 }).pagination).toEqual({
      enabled: true,
      pageSize: 20,
      pageIndex: 0,
    });
    const plain = fromAceGridOptions({ columns: [{ key: 'a' }] });
    expect(plain.rows).toEqual([]);
    expect(plain.pagination).toBeUndefined();
  });
});

describe('fromMuiDataGridColumns', () => {
  it('maps common properties and data types', () => {
    const out = fromMuiDataGridColumns<Item>([
      { field: 'name', headerName: 'Name', width: 150, flex: 1, minWidth: 50, maxWidth: 400, sortable: false, filterable: false, editable: true, resizable: false, description: 'd' },
      { field: 'stock', type: 'number' },
      { field: 'a', type: 'date' },
      { field: 'b', type: 'dateTime' },
      { field: 'c', type: 'boolean', align: 'center' },
      { field: 'd', type: 'singleSelect' },
      { field: 'e' },
    ]);
    expect(out[0]).toMatchObject({
      key: 'name',
      title: 'Name',
      width: 150,
      flex: 1,
      minWidth: 50,
      maxWidth: 400,
      sortable: false,
      filterable: false,
      editable: true,
      resizable: false,
      description: 'd',
      dataType: 'text',
    });
    expect(out.map((c) => c.dataType)).toEqual(['text', 'number', 'date', 'date', 'boolean', 'select', 'text']);
    expect(out[1].align).toBe('right');
    expect(out[4].align).toBe('center');
    expect(out[6]).toMatchObject({ title: 'e', hidden: false, sortable: true, filterable: true, editable: false, resizable: true });
  });

  it('honours hide, columnVisibilityModel and pinnedColumns', () => {
    const out = fromMuiDataGridColumns(
      [{ field: 'a', hide: true }, { field: 'b' }, { field: 'c' }, { field: 'd' }],
      { columnVisibilityModel: { b: false, c: true }, pinnedColumns: { left: ['d'], right: ['c'] } }
    );
    expect(out.map((c) => c.hidden)).toEqual([true, true, false, false]);
    expect(out.map((c) => c.pinned)).toEqual([null, null, 'right', 'left']);
  });

  it('converts valueOptions of both shapes', () => {
    const [c] = fromMuiDataGridColumns([
      { field: 's', type: 'singleSelect', valueOptions: ['a', 2, { value: 'x', label: 'Ex' }] },
    ]);
    expect(c.options).toEqual([
      { value: 'a', label: 'a' },
      { value: 2, label: '2' },
      { value: 'x', label: 'Ex' },
    ]);
  });

  it('adapts valueGetter, valueFormatter and sortComparator', () => {
    const [c] = fromMuiDataGridColumns<Item>([
      {
        field: 'stock',
        valueGetter: (value, row) => Number(value) + (row as Item).price!,
        valueFormatter: (value) => `#${String(value)}`,
        sortComparator: (a, b) => Number(b) - Number(a),
      },
    ]);
    const row: GridRow<Item> = { id: '1', data: items[2], kind: 'data' };
    expect(c.valueGetter!(row)).toBe(22);
    expect(c.valueFormatter!(5, row, c)).toBe('#5');
    expect(c.comparator!(1, 2, row, row)).toBe(1);
  });

  it('works end to end inside a GridEngine', () => {
    const engine = new GridEngine<Item>({
      rows: items,
      columns: fromMuiDataGridColumns<Item>([{ field: 'name' }, { field: 'stock', type: 'number', hide: true }]),
    });
    expect(engine.getState().visibleColumns.map((c) => c.key)).toEqual(['name']);
    const spy = vi.fn();
    engine.subscribe(spy);
    engine.setColumnHidden('stock', false);
    expect(engine.getState().visibleColumns.map((c) => c.key)).toEqual(['name', 'stock']);
    expect(spy).toHaveBeenCalled();
  });
});

describe('natural language filters and plugin failures', () => {
  interface R {
    id: string;
    rank: number;
    group: string;
    orderDate: number;
  }

  const cols: ColumnDef<R>[] = [
    { key: 'rank', title: 'Rank', dataType: 'number' },
    { key: 'group', title: 'Group' },
    { key: 'orderDate', title: 'Order Date', dataType: 'number' },
  ];
  const rows: R[] = [1, 3, 6, 8].map((n) => ({ id: String(n), rank: n, group: 'g' + n, orderDate: n }));
  const make = () => new GridEngine<R>({ rows, columns: cols });

  describe('audit: natural language filters on command-word columns', () => {
    it('filters Rank > 5', () => {
      const e = make();
      const r = applyNaturalLanguageQuery(e, 'Rank > 5');
      expect(r.type).toBe('filter');
      expect(e.getState().visibleRows.length).toBe(2);
    });
    it('filters Order Date > 6', () => {
      const e = make();
      const r = applyNaturalLanguageQuery(e, 'Order Date > 6');
      expect(r.type).toBe('filter');
      expect(e.getState().visibleRows.length).toBe(1);
    });
    it('filters on a Group column', () => {
      const e = make();
      const r = applyNaturalLanguageQuery(e, 'Group = g3');
      expect(r.type).toBe('filter');
      expect(e.getState().visibleRows.length).toBe(1);
    });
    it('still sorts by rank', () => {
      const e = make();
      const r = applyNaturalLanguageQuery(e, 'sort by rank desc');
      expect(r.type).toBe('sort');
    });
  });

  describe('audit: PluginManager hook failure', () => {
    it('does not leak a throwing pipeline hook', () => {
      const e = make();
      const pm = new PluginManager(e);
      expect(() =>
        pm.register({
          name: 'bad',
          pipelineHook: {
            transformRows: () => {
              throw new Error('boom');
            },
          },
        })
      ).toThrow('boom');
      expect(pm.list()).toEqual([]);
      expect(() => e.setQuickSearch('x')).not.toThrow();
    });
  });

  describe('audit: NL clear limit', () => {
    it('leaves user pagination alone when no NL limit was applied', () => {
      const e = new GridEngine<R>({
        rows,
        columns: cols,
        pagination: { enabled: true, pageSize: 2, pageIndex: 1 },
      } as never);
      applyNaturalLanguageQuery(e, 'clear limit');
      expect(e.getState().pagination).toMatchObject({ enabled: true, pageSize: 2, pageIndex: 1 });
    });
  });
});
