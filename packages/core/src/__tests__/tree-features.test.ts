import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  GridEngine,
  createEnterprisePipelineHook,
  type ColumnDef,
  type GridRow,
  type TreeDataConfig,
  type TreeFilterMode,
} from '../index';
import { buildTreeRows } from '../enterprise-engine.js';

interface OrgNode {
  id: string;
  parent?: string | null;
  path?: string[];
  name: string;
  role: string;
  budget: number;
  children?: OrgNode[];
  subItems?: readonly OrgNode[];
}

const columns: ColumnDef<OrgNode>[] = [
  { key: 'name', title: 'Name', dataType: 'text' },
  { key: 'role', title: 'Role', dataType: 'text' },
  { key: 'budget', title: 'Budget', dataType: 'number', aggFunc: 'sum' },
];

function makeEngine(rows: OrgNode[], treeData: TreeDataConfig<OrgNode>, extra?: Partial<{ groupSelectsChildren: boolean; strictRowKeys: boolean; getRowId: (d: OrgNode, i: number) => string }>) {
  const engine = new GridEngine<OrgNode>({
    rows,
    columns,
    treeData,
    ...extra,
  });
  engine.registerPipelineHook(createEnterprisePipelineHook<OrgNode>());
  return engine;
}

const rowIds = (engine: GridEngine<OrgNode>) => engine.getState().processedRows.map((r) => String(r.id));

// ==================== 7.165: TREE FILTER MODE ====================

describe('7.165: tree filterMode (parentIdField)', () => {
  const flatTree: OrgNode[] = [
    { id: 'corp', parent: null, name: 'Corp', role: 'org', budget: 1000 },
    { id: 'eng', parent: 'corp', name: 'Engineering', role: 'dept', budget: 500 },
    { id: 'fe', parent: 'eng', name: 'Frontend', role: 'team', budget: 200 },
    { id: 'alice', parent: 'fe', name: 'Alice', role: 'ic', budget: 100 },
    { id: 'bob', parent: 'fe', name: 'Bob', role: 'ic', budget: 100 },
    { id: 'be', parent: 'eng', name: 'Backend', role: 'team', budget: 300 },
    { id: 'sales', parent: 'corp', name: 'Sales', role: 'dept', budget: 400 },
    { id: 'carol', parent: 'sales', name: 'Carol', role: 'ic', budget: 150 },
  ];

  it('defaults to strict when filterMode is unset (backward compatible)', () => {
    const engine = makeEngine(flatTree, { enabled: true, idField: 'id', parentIdField: 'parent' });
    engine.setColumnFilter({ colKey: 'name', operator: 'equals', value: 'Frontend' });
    expect(rowIds(engine)).toEqual(['fe']);
    expect(engine.getState().processedRows[0].depth).toBe(0);
    expect(engine.getState().processedRows[0].hasChildren).toBe(false);
  });

  it('strict keeps only directly matching rows', () => {
    const engine = makeEngine(flatTree, { enabled: true, idField: 'id', parentIdField: 'parent', filterMode: 'strict' });
    engine.setColumnFilter({ colKey: 'name', operator: 'equals', value: 'Alice' });
    expect(rowIds(engine)).toEqual(['alice']);
  });

  it('includeParents keeps matching rows and all ancestors up to the root', () => {
    const engine = makeEngine(flatTree, { enabled: true, idField: 'id', parentIdField: 'parent', filterMode: 'includeParents' });
    engine.setColumnFilter({ colKey: 'name', operator: 'equals', value: 'Alice' });
    expect(rowIds(engine)).toEqual(['corp', 'eng', 'fe', 'alice']);
    const depths = engine.getState().processedRows.map((r) => [r.id, r.depth, r.hasChildren]);
    expect(depths).toEqual([
      ['corp', 0, true],
      ['eng', 1, true],
      ['fe', 2, true],
      ['alice', 3, false],
    ]);
  });

  it('includeChildren keeps matching rows and all descendants', () => {
    const engine = makeEngine(flatTree, { enabled: true, idField: 'id', parentIdField: 'parent', filterMode: 'includeChildren' });
    engine.setColumnFilter({ colKey: 'name', operator: 'equals', value: 'Engineering' });
    expect(rowIds(engine)).toEqual(['eng', 'fe', 'alice', 'bob', 'be']);
    const depths = engine.getState().processedRows.map((r) => [r.id, r.depth]);
    expect(depths).toEqual([
      ['eng', 0],
      ['fe', 1],
      ['alice', 2],
      ['bob', 2],
      ['be', 1],
    ]);
  });

  it('includeBoth keeps matching rows, all ancestors, and all descendants', () => {
    const engine = makeEngine(flatTree, { enabled: true, idField: 'id', parentIdField: 'parent', filterMode: 'includeBoth' });
    engine.setColumnFilter({ colKey: 'name', operator: 'equals', value: 'Frontend' });
    expect(rowIds(engine)).toEqual(['corp', 'eng', 'fe', 'alice', 'bob']);
    const depths = engine.getState().processedRows.map((r) => [r.id, r.depth]);
    expect(depths).toEqual([
      ['corp', 0],
      ['eng', 1],
      ['fe', 2],
      ['alice', 3],
      ['bob', 3],
    ]);
  });

  it('works with quickSearch and compoundFilter', () => {
    const engine = makeEngine(flatTree, { enabled: true, idField: 'id', parentIdField: 'parent', filterMode: 'includeParents' });
    engine.setQuickSearch('Carol');
    expect(rowIds(engine)).toEqual(['corp', 'sales', 'carol']);

    engine.setQuickSearch('');
    engine.setCompoundFilter({
      logic: 'or',
      conditions: [
        { colKey: 'name', operator: 'equals', value: 'Alice' },
        { colKey: 'name', operator: 'equals', value: 'Carol' },
      ],
    });
    expect(rowIds(engine)).toEqual(['corp', 'eng', 'fe', 'alice', 'sales', 'carol']);
  });

  it('dynamically updates when filterMode changes via setTreeData', () => {
    const engine = makeEngine(flatTree, { enabled: true, idField: 'id', parentIdField: 'parent', filterMode: 'strict' });
    engine.setColumnFilter({ colKey: 'name', operator: 'equals', value: 'Frontend' });
    expect(rowIds(engine)).toEqual(['fe']);

    const modes: Array<[TreeFilterMode, string[]]> = [
      ['includeParents', ['corp', 'eng', 'fe']],
      ['includeChildren', ['fe', 'alice', 'bob']],
      ['includeBoth', ['corp', 'eng', 'fe', 'alice', 'bob']],
      ['strict', ['fe']],
    ];
    for (const [filterMode, expected] of modes) {
      engine.setTreeData({ filterMode });
      expect(rowIds(engine)).toEqual(expected);
    }
  });

  it('returns empty when no rows match and all rows when filter is cleared', () => {
    const engine = makeEngine(flatTree, { enabled: true, idField: 'id', parentIdField: 'parent', filterMode: 'includeBoth' });
    engine.setColumnFilter({ colKey: 'name', operator: 'equals', value: 'Nonexistent' });
    expect(rowIds(engine)).toEqual([]);

    engine.clearFilters();
    expect(rowIds(engine)).toHaveLength(flatTree.length);
  });

  it('terminates cleanly on parentId cycles', () => {
    const cyclic: OrgNode[] = [
      { id: 'a', parent: 'b', name: 'Alpha', role: 'dept', budget: 10 },
      { id: 'b', parent: 'a', name: 'Beta', role: 'dept', budget: 20 },
      { id: 'c', parent: 'b', name: 'Gamma', role: 'ic', budget: 30 },
    ];
    const engine = makeEngine(cyclic, { enabled: true, idField: 'id', parentIdField: 'parent', filterMode: 'includeBoth' });
    engine.setColumnFilter({ colKey: 'name', operator: 'equals', value: 'Alpha' });
    expect(rowIds(engine).sort()).toEqual(['a', 'b', 'c']);
  });

  it('interacts cleanly with tree aggregation and sorting', () => {
    const engine = makeEngine(flatTree, {
      enabled: true,
      idField: 'id',
      parentIdField: 'parent',
      filterMode: 'includeParents',
      aggregate: true,
    });
    engine.setColumnFilter({ colKey: 'name', operator: 'equals', value: 'Alice' });
    const rows = engine.getState().processedRows;
    expect(rows.map((r) => r.id)).toEqual(['corp', 'eng', 'fe', 'alice']);
    // Only Alice survived, so every ancestor rolls up 100
    expect(rows.find((r) => r.id === 'corp')!.data.budget).toBe(100);
    expect(rows.find((r) => r.id === 'fe')!.data.budget).toBe(100);

    // Switch to includeBoth on Frontend: Alice (100) + Bob (100) = 200
    engine.setColumnFilter({ colKey: 'name', operator: 'equals', value: 'Frontend' });
    engine.setTreeData({ filterMode: 'includeBoth' });
    engine.setSortModel([{ colKey: 'name', direction: 'desc' }]);
    const bothRows = engine.getState().processedRows;
    expect(bothRows.map((r) => r.id)).toEqual(['corp', 'eng', 'fe', 'bob', 'alice']);
    expect(bothRows.find((r) => r.id === 'corp')!.data.budget).toBe(200);
  });
});

describe('7.165: tree filterMode (getDataPath)', () => {
  const pathTree: OrgNode[] = [
    { id: 'corp', path: ['Corp'], name: 'Corp', role: 'org', budget: 1000 },
    { id: 'eng', path: ['Corp', 'Eng'], name: 'Engineering', role: 'dept', budget: 500 },
    { id: 'alice', path: ['Corp', 'Eng', 'Alice'], name: 'Alice', role: 'ic', budget: 100 },
    { id: 'bob', path: ['Corp', 'Eng', 'Bob'], name: 'Bob', role: 'ic', budget: 150 },
    { id: 'sales', path: ['Corp', 'Sales'], name: 'Sales', role: 'dept', budget: 400 },
    { id: 'lone', path: [], name: 'Lone', role: 'ic', budget: 50 },
  ];

  it('includeParents keeps real ancestor data rows instead of synthetic group fillers', () => {
    const engine = makeEngine(pathTree, {
      enabled: true,
      getDataPath: (d) => d.path ?? [],
      filterMode: 'includeParents',
    });
    engine.setColumnFilter({ colKey: 'name', operator: 'equals', value: 'Alice' });
    const rows = engine.getState().processedRows;
    expect(rows.map((r) => r.id)).toEqual(['corp', 'eng', 'alice']);
    expect(rows.every((r) => r.kind === 'data')).toBe(true);
  });

  it('includeChildren keeps descendant path rows', () => {
    const engine = makeEngine(pathTree, {
      enabled: true,
      getDataPath: (d) => d.path ?? [],
      filterMode: 'includeChildren',
    });
    engine.setColumnFilter({ colKey: 'name', operator: 'equals', value: 'Engineering' });
    const rows = engine.getState().processedRows;
    // Corp is synthesized as a group filler because only eng + children survived
    expect(rows.map((r) => r.id)).toEqual(['tree::Corp', 'eng', 'alice', 'bob']);
    expect(rows[0].kind).toBe('group');
    expect(rows.slice(1).every((r) => r.kind === 'data')).toBe(true);
  });

  it('includeBoth keeps both real ancestors and descendants', () => {
    const engine = makeEngine(pathTree, {
      enabled: true,
      getDataPath: (d) => d.path ?? [],
      filterMode: 'includeBoth',
    });
    engine.setColumnFilter({ colKey: 'name', operator: 'equals', value: 'Engineering' });
    const rows = engine.getState().processedRows;
    expect(rows.map((r) => r.id)).toEqual(['corp', 'eng', 'alice', 'bob']);
    expect(rows.every((r) => r.kind === 'data')).toBe(true);
  });

  it('keeps pathless rows only when they match directly', () => {
    const engine = makeEngine(pathTree, {
      enabled: true,
      getDataPath: (d) => d.path ?? [],
      filterMode: 'includeBoth',
    });
    engine.setColumnFilter({ colKey: 'name', operator: 'equals', value: 'Lone' });
    expect(rowIds(engine)).toEqual(['lone']);
  });
});

// ==================== 7.208: TREE DATA FROM NESTED LISTS ====================

describe('7.208: nested-list tree data (childrenField & getSubRows)', () => {
  const nestedRows: OrgNode[] = [
    {
      id: 'corp',
      name: 'Corp',
      role: 'org',
      budget: 1000,
      children: [
        {
          id: 'eng',
          name: 'Engineering',
          role: 'dept',
          budget: 500,
          children: [
            { id: 'fe', name: 'Frontend', role: 'team', budget: 200 },
            {
              id: 'be',
              name: 'Backend',
              role: 'team',
              budget: 300,
              children: [{ id: 'db', name: 'Database', role: 'ic', budget: 150 }],
            },
          ],
        },
        {
          id: 'sales',
          name: 'Sales',
          role: 'dept',
          budget: 400,
          children: [],
        },
      ],
    },
    {
      id: 'ops',
      name: 'Operations',
      role: 'dept',
      budget: 250,
    },
  ];

  it('flattens nested childrenField into a full tree with depths, parentIds, and hasChildren', () => {
    const engine = makeEngine(nestedRows, { enabled: true, childrenField: 'children' });
    const rows = engine.getState().processedRows;
    expect(rows.map((r) => [r.id, r.depth, r.parentId, r.hasChildren])).toEqual([
      ['corp', 0, null, true],
      ['eng', 1, 'corp', true],
      ['fe', 2, 'eng', false],
      ['be', 2, 'eng', true],
      ['db', 3, 'be', false],
      ['sales', 1, 'corp', false],
      ['ops', 0, null, false],
    ]);
    expect(engine.getState().totalRowCount).toBe(7);
  });

  it('supports getSubRows callback and gives it precedence over childrenField', () => {
    const customNested: OrgNode[] = [
      {
        id: 'root',
        name: 'Root',
        role: 'org',
        budget: 100,
        children: [{ id: 'ignored', name: 'Ignored', role: 'ic', budget: 1 }],
        subItems: [
          { id: 'c1', name: 'Child 1', role: 'team', budget: 40 },
          { id: 'c2', name: 'Child 2', role: 'team', budget: 60 },
        ],
      },
    ];
    const engine = makeEngine(customNested, {
      enabled: true,
      childrenField: 'children',
      getSubRows: (d) => d.subItems,
    });
    expect(rowIds(engine)).toEqual(['root', 'c1', 'c2']);
    expect(engine.getState().processedRows.map((r) => r.depth)).toEqual([0, 1, 1]);
  });

  it('supports sorting siblings at every depth', () => {
    const engine = makeEngine(nestedRows, { enabled: true, childrenField: 'children' });
    engine.setSortModel([{ colKey: 'name', direction: 'desc' }]);
    // Top-level: Operations > Corp
    // Under Corp: Sales > Engineering
    // Under Engineering: Frontend > Backend
    expect(rowIds(engine)).toEqual(['ops', 'corp', 'sales', 'eng', 'fe', 'be', 'db']);
  });

  it('supports expand/collapse, expandToLevel, expandAll, collapseAll, and defaultExpanded', () => {
    const engine = makeEngine(nestedRows, { enabled: true, childrenField: 'children', defaultExpanded: false });
    expect(rowIds(engine)).toEqual(['corp', 'ops']);

    engine.toggleTreeNodeExpanded('corp');
    expect(rowIds(engine)).toEqual(['corp', 'eng', 'sales', 'ops']);

    engine.expandAll();
    expect(rowIds(engine)).toEqual(['corp', 'eng', 'fe', 'be', 'db', 'sales', 'ops']);

    engine.expandToLevel(2);
    // depth 0 (corp) open, depth 1 (eng) open, depth 2 (be) closed -> db hidden
    expect(rowIds(engine)).toEqual(['corp', 'eng', 'fe', 'be', 'sales', 'ops']);

    engine.collapseAll();
    expect(rowIds(engine)).toEqual(['corp', 'ops']);
  });

  it('supports filtering with all TreeFilterMode values on nested-list trees', () => {
    const engine = makeEngine(nestedRows, { enabled: true, childrenField: 'children', filterMode: 'strict' });
    engine.setColumnFilter({ colKey: 'name', operator: 'equals', value: 'Backend' });
    expect(rowIds(engine)).toEqual(['be']);

    engine.setTreeData({ filterMode: 'includeParents' });
    expect(rowIds(engine)).toEqual(['corp', 'eng', 'be']);

    engine.setTreeData({ filterMode: 'includeChildren' });
    expect(rowIds(engine)).toEqual(['be', 'db']);

    engine.setTreeData({ filterMode: 'includeBoth' });
    expect(rowIds(engine)).toEqual(['corp', 'eng', 'be', 'db']);
  });

  it('supports row selection and groupSelectsChildren on nested-list trees', () => {
    const engine = makeEngine(
      nestedRows,
      { enabled: true, childrenField: 'children' },
      { groupSelectsChildren: true }
    );
    engine.collapseAll();
    const corp = engine.getState().processedRows[0];
    expect(engine.toggleGroupSelection(corp)).toBe(true);
    expect([...engine.getState().selectedRowIds].sort()).toEqual(['be', 'corp', 'db', 'eng', 'fe', 'sales']);
    expect(engine.getGroupSelection(corp)).toBe('all');

    engine.toggleRowSelection('db', false);
    expect(engine.getGroupSelection(corp)).toBe('some');

    engine.expandAll();
    const be = engine.getState().processedRows.find((r) => r.id === 'be')!;
    expect(engine.getGroupSelection(be)).toBe('some');
  });

  it('supports tree aggregation up nested-list trees', () => {
    const engine = makeEngine(nestedRows, {
      enabled: true,
      childrenField: 'children',
      aggregate: true,
    });
    const byId = new Map(engine.getState().processedRows.map((r) => [r.id, r.data.budget]));
    // Leaves under corp: fe (200) + db (150) + sales (400) = 750
    // Leaves under eng: fe (200) + db (150) = 350
    // Leaves under be: db (150) = 150
    expect(byId.get('be')).toBe(150);
    expect(byId.get('eng')).toBe(350);
    expect(byId.get('corp')).toBe(750);
    expect(byId.get('ops')).toBe(250);
    // Input data is never mutated
    expect(nestedRows[0].budget).toBe(1000);
  });

  it('supports idField, getRowId, auto IDs, and strictRowKeys', () => {
    interface CustomKeyNode {
      code: string;
      label: string;
      kids?: CustomKeyNode[];
    }
    const cols: ColumnDef<CustomKeyNode>[] = [{ key: 'label', title: 'Label' }];
    const items: CustomKeyNode[] = [
      { code: 'A', label: 'Node A', kids: [{ code: 'A1', label: 'Node A1' }] },
    ];
    const engine = new GridEngine<CustomKeyNode>({
      rows: items,
      columns: cols,
      strictRowKeys: true,
      treeData: { enabled: true, idField: 'code', childrenField: 'kids' },
    });
    engine.registerPipelineHook(createEnterprisePipelineHook<CustomKeyNode>());
    expect(engine.getState().processedRows.map((r) => [r.id, r.parentId, r.depth])).toEqual([
      ['A', null, 0],
      ['A1', 'A', 1],
    ]);
  });

  it('supports setRows, addRow, and late setTreeData enabling childrenField', () => {
    const engine = new GridEngine<OrgNode>({ rows: nestedRows, columns });
    engine.registerPipelineHook(createEnterprisePipelineHook<OrgNode>());
    // Before treeData is enabled, only top-level rows exist
    expect(engine.getState().rawRows).toHaveLength(2);

    // Enabling childrenField expands existing nested rows without duplicates
    engine.setTreeData({ enabled: true, childrenField: 'children' });
    expect(rowIds(engine)).toEqual(['corp', 'eng', 'fe', 'be', 'db', 'sales', 'ops']);

    // Calling setTreeData again (e.g. changing defaultExpanded) does not duplicate rows
    engine.setTreeData({ defaultExpanded: false });
    expect(engine.getState().totalRowCount).toBe(7);

    // Adding a row with nested children flattens it too
    engine.expandAll();
    engine.addRow({
      id: 'hr',
      name: 'HR',
      role: 'dept',
      budget: 120,
      children: [{ id: 'recruiting', name: 'Recruiting', role: 'team', budget: 60 }],
    });
    expect(rowIds(engine)).toContain('hr');
    expect(rowIds(engine)).toContain('recruiting');
    expect(engine.getState().processedRows.find((r) => r.id === 'recruiting')!.depth).toBe(1);
  });

  it('works when buildTreeRows is called directly with unflattened nested GridRows', () => {
    const unflattened: GridRow<OrgNode>[] = nestedRows.map((data) => ({ id: data.id, data, kind: 'data' }));
    const out = buildTreeRows(unflattened, { enabled: true, childrenField: 'children', aggregate: true }, columns);
    expect(out.map((r) => [r.id, r.depth, r.hasChildren])).toEqual([
      ['corp', 0, true],
      ['eng', 1, true],
      ['fe', 2, false],
      ['be', 2, true],
      ['db', 3, false],
      ['sales', 1, false],
      ['ops', 0, false],
    ]);
    expect(out.find((r) => r.id === 'corp')!.data.budget).toBe(750);
  });

  it('terminates cleanly on cyclic nested child references', () => {
    const a: OrgNode = { id: 'a', name: 'A', role: 'dept', budget: 10 };
    const b: OrgNode = { id: 'b', name: 'B', role: 'team', budget: 20, children: [a] };
    a.children = [b];

    const engine = makeEngine([a], { enabled: true, childrenField: 'children' });
    expect(rowIds(engine)).toEqual(['a', 'b']);

    const direct = buildTreeRows([{ id: 'a', data: a, kind: 'data' }], { enabled: true, childrenField: 'children' });
    expect(direct.map((r) => r.id)).toEqual(['a', 'b']);
  });
});

describe('dev warnings for nested-list treeData', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('does not emit tree-config warning when childrenField or getSubRows is set', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const engine = new GridEngine<OrgNode>({
      columns,
      rows: [{ id: 'a', name: 'A', role: 'org', budget: 1, children: [] }],
      treeData: { enabled: true, childrenField: 'children' },
    });
    engine.setTreeData({ enabled: true, childrenField: undefined, getSubRows: (d) => d.children });
    await new Promise((r) => setTimeout(r, 150));
    const joined = warn.mock.calls.map((c) => String(c[0])).join('\n');
    expect(joined).not.toContain('`treeData` is on');
  });
});

describe('single cell edit with a tree filter', () => {
  const rows: OrgNode[] = [
    { id: 'p', parent: null, name: 'Keep', role: 'a', budget: 1 },
    { id: 'o', parent: null, name: 'Other', role: 'a', budget: 1 },
    { id: 'c', parent: 'p', name: 'Child', role: 'a', budget: 1 },
  ];
  const cols: ColumnDef<OrgNode>[] = [...columns, { key: 'parent', title: 'Parent', dataType: 'text' }];

  it('re-runs the tree filter when the parent field is edited', () => {
    const engine = new GridEngine<OrgNode>({
      rows,
      columns: cols,
      treeData: { enabled: true, idField: 'id', parentIdField: 'parent', filterMode: 'includeChildren' },
    });
    engine.registerPipelineHook(createEnterprisePipelineHook<OrgNode>());
    engine.setColumnFilter({ colKey: 'name', operator: 'equals', value: 'Keep' });
    expect(rowIds(engine)).toEqual(['p', 'c']);
    engine.updateCell('c', 'parent', 'o');
    expect(rowIds(engine)).toEqual(['p']);
  });

  it('re-runs a custom filter test that reads another column of the row', () => {
    const engine = new GridEngine<OrgNode>({
      rows,
      columns: [
        { key: 'name', title: 'Name', dataType: 'text', filterOperators: [{ key: 'byRole', label: 'By role', test: (_v, arg, row) => row.data.role === arg }] },
        ...cols.slice(1),
      ],
    });
    engine.setColumnFilter({ colKey: 'name', operator: 'byRole', value: 'a' });
    expect(engine.getState().visibleRows.length).toBe(3);
    engine.updateCell('c', 'role', 'b');
    expect(engine.getState().visibleRows.map((r) => r.id)).toEqual(['p', 'o']);
  });
});
