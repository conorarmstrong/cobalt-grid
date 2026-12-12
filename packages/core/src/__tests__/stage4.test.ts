import { describe, it, expect, vi } from 'vitest';
import { GridEngine, createEnterprisePipelineHook, resolveCellSpans, AuditGovernanceManager, exportToCSV, importFromCSV, exportToJSON, exportToXlsxBytes, fromAgGridOptions, fromAceGridOptions, fromMuiDataGridColumns, type ColumnDef } from '../index';
import { buildPivotTable, ServerSideRowModel } from '../enterprise-engine.js';

interface Sale {
  id: string;
  region: string;
  quarter: string;
  product: string;
  revenue: number;
  units: number;
}

const salesCols: ColumnDef<Sale>[] = [
  { key: 'region', title: 'Region' },
  { key: 'quarter', title: 'Quarter' },
  { key: 'product', title: 'Product' },
  { key: 'revenue', title: 'Revenue', dataType: 'currency', aggFunc: 'sum' },
  { key: 'units', title: 'Units', dataType: 'number', aggFunc: 'sum' },
];

const salesData: Sale[] = [
  { id: '1', region: 'EMEA', quarter: 'Q1', product: 'Cloud', revenue: 120000, units: 12 },
  { id: '2', region: 'EMEA', quarter: 'Q2', product: 'Cloud', revenue: 180000, units: 18 },
  { id: '3', region: 'AMER', quarter: 'Q1', product: 'Cloud', revenue: 250000, units: 25 },
  { id: '4', region: 'AMER', quarter: 'Q2', product: 'AI', revenue: 310000, units: 31 },
];

describe('Stage 4 — Enterprise Data Engine (Grouping, Tree, Pivot, Master-Detail, Span)', () => {
  it('performs multi-level row grouping with sum aggregations & expand/collapse', () => {
    const engine = new GridEngine<Sale>({
      rows: salesData,
      columns: salesCols,
      grouping: { columns: ['region'], defaultExpanded: true },
    });
    engine.registerPipelineHook(createEnterprisePipelineHook<Sale>());

    const rows = engine.getState().visibleRows;
    // 2 group rows + 4 leaf rows = 6
    expect(rows).toHaveLength(6);
    const emeaGroup = rows.find((r) => r.kind === 'group' && r.groupValue === 'EMEA');
    expect(emeaGroup?.data.revenue).toBe(300000);
    expect(emeaGroup?.groupChildCount).toBe(2);

    // Collapse EMEA
    engine.toggleGroupExpanded(emeaGroup!.groupKey!);
    expect(engine.getState().visibleRows).toHaveLength(4);
  });

  it('builds hierarchical tree data via getDataPath and supports collapsing nodes', () => {
    interface NodeRec {
      id: string;
      path: string[];
      size: number;
    }
    const treeRows: NodeRec[] = [
      { id: '1', path: ['src'], size: 0 },
      { id: '2', path: ['src', 'core'], size: 0 },
      { id: '3', path: ['src', 'core', 'engine.ts'], size: 42 },
      { id: '4', path: ['src', 'react', 'Grid.tsx'], size: 88 },
    ];
    const engine = new GridEngine<NodeRec>({
      rows: treeRows,
      columns: [
        { key: 'id', title: 'ID' },
        { key: 'size', title: 'Size' },
      ],
      treeData: {
        enabled: true,
        getDataPath: (d) => d.path,
        defaultExpanded: true,
      },
    });
    engine.registerPipelineHook(createEnterprisePipelineHook<NodeRec>());

    // Includes synthesized intermediate 'src/react' folder node -> 5 rows total
    expect(engine.getState().visibleRows).toHaveLength(5);
    engine.toggleTreeNodeExpanded('1'); // collapse 'src'
    expect(engine.getState().visibleRows).toHaveLength(1);
  });

  it('builds dynamic pivot tables with row totals and grand totals', () => {
    const engine = new GridEngine<Sale>({ rows: salesData, columns: salesCols });
    const pivot = buildPivotTable(engine.getState().rawRows, salesCols, {
      enabled: true,
      rowGroupColumns: ['region'],
      pivotColumns: ['quarter'],
      valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }],
      showRowTotals: true,
      showGrandTotal: true,
    });

    // Columns: region, Q1, Q2, Total Revenue
    expect(pivot.columns).toHaveLength(4);
    // Rows: EMEA, AMER, Grand Total
    expect(pivot.rows).toHaveLength(3);
    const grandTotal = pivot.rows[2].data as Record<string, unknown>;
    expect(grandTotal['pivot::TOTAL::revenue::sum']).toBe(860000);
  });

  it('interleaves master-detail rows when expanded and resolves colSpan/rowSpan', () => {
    const engine = new GridEngine<Sale>({
      rows: salesData,
      columns: [
        { ...salesCols[0], colSpan: (_, idx) => (idx === 0 ? 2 : 1) },
        ...salesCols.slice(1),
      ],
      masterDetail: { enabled: true, detailHeight: 200 },
    });
    engine.registerPipelineHook(createEnterprisePipelineHook<Sale>());

    engine.toggleMasterRowExpanded('1');
    const vis = engine.getState().visibleRows;
    expect(vis[1].kind).toBe('detail');
    expect(vis[1].masterRowId).toBe('1');
    expect(vis[1].height).toBe(200);

    const spans = resolveCellSpans(engine.getState().rawRows, engine.getState().columns);
    expect(spans.get('0:0')).toEqual({ colSpan: 2, rowSpan: 1, covered: false });
    expect(spans.get('0:1')?.covered).toBe(true);
  });

  it('caches blocks with LRU eviction and deduplicates requests in ServerSideRowModel', async () => {
    const getRows = vi.fn(async (req) => ({
      rows: Array.from({ length: req.endRow - req.startRow }, (_, i) => ({
        id: req.startRow + i,
        name: `Row ${req.startRow + i}`,
      })),
      totalRows: 1_000_000,
    }));

    const ssrm = new ServerSideRowModel({ getRows, blockSize: 50, maxCachedBlocks: 2 });
    const query = { sortModel: [], filters: [], quickSearch: '', groupColumns: [] };

    // Parallel requests for same range should deduplicate to 1 call
    await Promise.all([
      ssrm.ensureRangeLoaded(0, 40, query),
      ssrm.ensureRangeLoaded(10, 45, query),
    ]);
    expect(getRows).toHaveBeenCalledTimes(1);
    expect(ssrm.getTotalRows()).toBe(1_000_000);
    expect(ssrm.getRow(25)?.data.name).toBe('Row 25');

    // Load 2 more blocks -> LRU evicts oldest so cache stays at maxCachedBlocks = 2
    await ssrm.ensureRangeLoaded(50, 99, query);
    await ssrm.ensureRangeLoaded(100, 149, query);
    expect(ssrm.getCachedBlockCount()).toBe(2);
  });

  it('supports governed AI proposals with approval, audit log, and one-click rollback', () => {
    const engine = new GridEngine<Sale>({ rows: salesData, columns: salesCols });
    const gov = new AuditGovernanceManager();

    const prop = gov.createAIProposal('Pricing Agent', 'Apply 10% Q2 uplift', [
      { rowId: '2', colKey: 'revenue', before: 180000, after: 198000 },
    ]);
    expect(prop.status).toBe('pending');
    expect(engine.getState().rawRows[1].data.revenue).toBe(180000);

    gov.approveProposal(prop.id, (r, c, v) => engine.updateCell(r, c, v));
    expect(engine.getState().rawRows[1].data.revenue).toBe(198000);

    gov.rollbackProposal(prop.id, (r, c, v) => engine.updateCell(r, c, v));
    expect(engine.getState().rawRows[1].data.revenue).toBe(180000);
    expect(gov.getLog()).toHaveLength(3);
  });
});

describe('Stage 4 — I/O Engine (CSV, JSON, Native .xlsx) & Migration Adapters', () => {
  it('round-trips RFC 4180 CSV with quotes and commas, exports JSON and valid .xlsx ZIP', () => {
    const engine = new GridEngine<Sale>({
      rows: [
        { id: '1', region: 'EMEA, UK', quarter: 'Q1', product: 'Cloud "Pro"', revenue: 1200, units: 5 },
      ],
      columns: salesCols,
    });

    const csv = exportToCSV(engine.getState().visibleRows, salesCols);
    const parsed = importFromCSV(csv);
    expect(parsed.headers).toEqual(['Region', 'Quarter', 'Product', 'Revenue', 'Units']);
    expect(parsed.records[0].Region).toBe('EMEA, UK');
    expect(parsed.records[0].Product).toBe('Cloud "Pro"');

    const json = JSON.parse(exportToJSON(engine.getState().visibleRows, salesCols));
    expect(json[0].revenue).toBe(1200);

    const xlsx = exportToXlsxBytes(engine.getState().visibleRows, salesCols, { sheetName: 'Sales' });
    // ZIP magic header: PK\x03\x04
    expect(xlsx[0]).toBe(0x50);
    expect(xlsx[1]).toBe(0x4b);
    expect(xlsx[2]).toBe(0x03);
    expect(xlsx[3]).toBe(0x04);
    expect(xlsx.length).toBeGreaterThan(500);
  });

  it('converts AG Grid, Ace Grid, and MUI DataGrid configs seamlessly', () => {
    const ag = fromAgGridOptions({
      columnDefs: [
        { field: 'company', headerName: 'Company', pinned: 'left', sortable: true },
        { field: 'arr', headerName: 'ARR', aggFunc: 'sum' },
      ],
      rowData: [{ company: 'Acme', arr: 500000 }],
      pagination: true,
      paginationPageSize: 25,
    });
    expect(ag.columns[0].pinned).toBe('left');
    expect(ag.pagination?.pageSize).toBe(25);

    const ace = fromAceGridOptions({
      columns: [{ key: 'company', title: 'Company', editable: true }],
      rows: [{ company: 'HelioBank' }],
    });
    expect(ace.columns[0].editable).toBe(true);

    const mui = fromMuiDataGridColumns([
      { field: 'revenue', headerName: 'Revenue', type: 'number', width: 140 },
    ]);
    expect(mui[0].dataType).toBe('number');
    expect(mui[0].title).toBe('Revenue');
  });
});
