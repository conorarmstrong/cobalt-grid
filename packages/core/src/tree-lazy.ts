import type { GridEngine, TreeOps } from './grid-engine.js';
import { getNestedChildren, hasNestedTreeSource } from './internal/tree-helpers.js';
import type { GridRow, RowId } from './types.js';

/** What one engine has asked for. Kept here, not in the engine, so a grid that never loads children never carries it. */
interface Book {
  /** The ask in progress for each node. A stale answer is told apart by its token. */
  runs: Map<string, { token: object; promise: Promise<void> }>;
  /** The rows each node's children added, to take out again on a refresh */
  kids: Map<string, RowId[]>;
  errors: Map<string, unknown>;
}

type RowIdFn<T> = (data: T, index: number) => RowId;

const books = new WeakMap<object, Book>();
const bookOf = (engine: object): Book => {
  let b = books.get(engine);
  if (!b) books.set(engine, (b = { runs: new Map(), kids: new Map(), errors: new Map() }));
  return b;
};

/** The key a node goes by in `expandedIds` and `loadState`: the row id, or its `idField` with `parentIdField` */
function keyOf<T>(engine: GridEngine<T>, row: GridRow<T>): string {
  const t = engine.getState().treeData;
  return t.parentIdField && t.idField && !t.getDataPath ? String((row.data as Record<string, unknown>)[t.idField]) : String(row.id);
}

function setLoadState<T>(engine: GridEngine<T>, nodeId: string, status: 'loading' | 'loaded' | 'error' | null): void {
  const loadState = { ...engine.getState().treeData.loadState };
  if (status) loadState[nodeId] = status;
  else delete loadState[nodeId];
  engine.setTreeData({ loadState });
}

function load<T>(engine: GridEngine<T>, nodeId: string, getRowId?: RowIdFn<T>): Promise<void> {
  const t = engine.getState().treeData;
  const getChildren = t.getChildren;
  if (!getChildren || !t.enabled || t.getDataPath) return Promise.resolve();
  const book = bookOf(engine);
  const running = book.runs.get(nodeId);
  // A run whose state was wiped (rows were replaced) is stale, and gives way to a new one
  if (running && t.loadState?.[nodeId] === 'loading') return running.promise;
  if (t.loadState?.[nodeId] === 'loaded') return Promise.resolve();
  const parent = engine.getState().rawRows.find((r) => keyOf(engine, r) === nodeId);
  if (!parent) return Promise.resolve();
  book.errors.delete(nodeId);
  book.kids.delete(nodeId);
  const token = {};
  book.runs.set(nodeId, { token, promise: Promise.resolve() });
  const promise: Promise<void> = (async () => {
    setLoadState(engine, nodeId, 'loading');
    let items: readonly unknown[];
    try {
      items = await Promise.resolve().then(() => getChildren(parent));
    } catch (err) {
      if (book.runs.get(nodeId)?.token !== token) return;
      book.errors.set(nodeId, err);
      setLoadState(engine, nodeId, 'error');
      return;
    }
    // Rows were replaced or refreshed while this was on its way
    if (book.runs.get(nodeId)?.token !== token) return;
    engine.batch(() => {
      add(engine, nodeId, parent, Array.isArray(items) ? (items as readonly T[]) : [], getRowId);
      setLoadState(engine, nodeId, 'loaded');
    });
  })().finally(() => {
    if (book.runs.get(nodeId)?.token === token) book.runs.delete(nodeId);
  });
  book.runs.set(nodeId, { token, promise });
  return promise;
}

/** Puts loaded children in the grid under `parent`, with their own nested rows if the tree reads them */
function add<T>(engine: GridEngine<T>, nodeId: string, parent: GridRow<T>, items: readonly T[], getRowId?: RowIdFn<T>): void {
  const t = engine.getState().treeData;
  const field = t.parentIdField && !t.getDataPath ? t.parentIdField : undefined;
  const link = field ? (t.idField ? (parent.data as Record<string, unknown>)[t.idField] : parent.id) : undefined;
  const nested = hasNestedTreeSource(t);
  const made: GridRow<T>[] = [];
  const seen = new Set<RowId>();
  const walk = (list: readonly T[], parentId: RowId, top: boolean): void => {
    list.forEach((item, i) => {
      const record = item as Record<string, unknown>;
      const data = field && top ? ({ ...record, [field]: link } as T) : item;
      // The grid's `getRowId`, else `idField`, else `id`, else the place under the parent
      const given = (getRowId ? getRowId(data, i) : undefined) ?? (t.idField ? record[t.idField] : undefined) ?? record.id;
      const id = (given ?? `${nodeId}/${top ? '' : `${String(parentId)}/`}${i}`) as RowId;
      if (seen.has(id) || engine.getRowById(id)) return;
      seen.add(id);
      made.push({ id, data, kind: 'data', parentId });
      const kids = nested ? getNestedChildren(data, t) : null;
      if (kids) walk(kids, id, false);
    });
  };
  walk(items, parent.id, true);
  if (made.length === 0) return;
  const at = engine.getState().rawRows.length;
  engine.insertRows(made.map((row, i) => ({ row, index: at + i })), 'tree');
  bookOf(engine).kids.set(nodeId, made.map((r) => r.id));
}

function refresh<T>(engine: GridEngine<T>, nodeId?: string): void {
  const book = bookOf(engine);
  const state = engine.getState().treeData.loadState ?? {};
  const gone: string[] = [];
  const rows: RowId[] = [];
  const take = (id: string): void => {
    gone.push(id);
    // Only what a load that finished put there: after new rows replaced everything these ids may mean other rows
    if (state[id] !== 'loaded') return;
    for (const child of book.kids.get(id) ?? []) {
      rows.push(child);
      const row = engine.getRowById(child);
      if (row) take(keyOf(engine, row));
    }
  };
  if (nodeId === undefined) for (const id of Array.from(book.kids.keys())) take(id);
  else take(nodeId);
  for (const id of gone) {
    book.runs.delete(id);
    book.errors.delete(id);
    book.kids.delete(id);
  }
  engine.batch(() => {
    if (rows.length > 0) engine.removeRows(rows, 'tree');
    const loadState = { ...engine.getState().treeData.loadState };
    for (const id of nodeId === undefined ? Object.keys(loadState) : gone) delete loadState[id];
    const expandedIds = { ...engine.getState().treeData.expandedIds };
    for (const id of nodeId === undefined ? [] : gone.filter((g) => g !== nodeId)) delete expandedIds[id];
    engine.setTreeData({ loadState, expandedIds });
  });
}

export function createTreeOps<T>(): TreeOps<T> {
  return {
    siblings(rows, nodeId) {
      const row = rows.find((r) => String(r.id) === nodeId);
      if (!row || row.depth === undefined) return [];
      const parentOf = (r: GridRow<T>): string => (r.treePath ? r.treePath.slice(0, -1).join('\u0000') : String(r.parentId ?? ''));
      const mine = parentOf(row);
      return rows.filter((r) => r !== row && r.depth === row.depth && r.hasChildren && r.isExpanded === true && parentOf(r) === mine).map((r) => String(r.id));
    },
    load,
    refresh,
    kick(engine, getRowId) {
      const { processedRows, treeData } = engine.getState();
      for (const r of processedRows) {
        if (!r.loadingChildren) continue;
        const id = keyOf(engine, r);
        if (treeData.loadState?.[id] === undefined) void load(engine, id, getRowId);
      }
    },
    opened(engine, nodeId, getRowId) {
      const row = engine.getState().processedRows.find((r) => String(r.id) === nodeId);
      if (row?.childrenError) void load(engine, keyOf(engine, row), getRowId);
    },
    stateOf(engine, nodeId) {
      const status = engine.getState().treeData.loadState?.[nodeId] ?? 'idle';
      return status === 'error' ? { status, error: bookOf(engine).errors.get(nodeId) } : { status };
    },
  };
}
