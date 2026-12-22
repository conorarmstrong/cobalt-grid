import { warnOnce } from './internal/dev.js';
import type { ColumnDef, GridRow, GridState } from './types.js';

// Loaded on demand and only in development, so a production build never runs any of this.
const MAX_ROWS_CHECKED = 50000;

export interface DevCheckInput<T> {
  state: GridState<T>;
  hasGetRowId: boolean;
  /** Which parts to check, so a change to one setting does not run them all */
  parts: Array<'columns' | 'rows' | 'tree' | 'grouping' | 'sort'>;
}

function columnProblems<T>(columns: ColumnDef<T>[]): void {
  const seen = new Set<string>();
  for (const c of columns) {
    if (typeof c.key !== 'string' || c.key === '') {
      warnOnce('col-no-key', 'A column has no key. Every column needs a non-empty `key`.');
      continue;
    }
    if (seen.has(c.key)) {
      warnOnce(`col-dup:${c.key}`, `Two columns share the key "${c.key}". Column keys must be unique, or settings and edits land on the wrong column.`);
    }
    seen.add(c.key);
  }
}

function rowProblems<T>(rows: GridRow<T>[], hasGetRowId: boolean): void {
  const n = Math.min(rows.length, MAX_ROWS_CHECKED);
  const ids = new Set<unknown>();
  let positional = 0;
  let duplicated = false;
  for (let i = 0; i < n; i++) {
    const r = rows[i];
    if (!duplicated && ids.has(r.id)) {
      duplicated = true;
      warnOnce('row-dup', `Two rows share the key ${JSON.stringify(String(r.id))}. Selection, edits and undo go by row key, so they will land on the wrong row. Set \`getRowId\`, or turn on \`strictRowKeys\` to refuse repeats.`);
    }
    ids.add(r.id);
    if (i < 100 && !hasGetRowId && r.kind === 'data' && String(r.id).startsWith('row-')) {
      const d = r.data as unknown as Record<string, unknown> | null;
      if (d && typeof d === 'object' && (d.id === undefined || d.id === null || d.id === '')) positional++;
    }
  }
  if (positional > 0) {
    warnOnce('row-positional', 'Rows have no `id` and there is no `getRowId`, so each key is its position (row-0, row-1). A sort, filter or insert will move keys between records. Give each row an `id` or set `getRowId`.');
  }
}

export function checkDevelopment<T>({ state, hasGetRowId, parts }: DevCheckInput<T>): void {
  try {
    const keys = new Set(state.columns.map((c) => c.key));
    for (const part of parts) {
      if (part === 'columns') columnProblems(state.columns);
      else if (part === 'rows') rowProblems(state.rawRows, hasGetRowId);
      else if (part === 'tree') {
        const t = state.treeData;
        if (t.enabled && !t.getDataPath && !t.parentIdField && !t.childrenField && !t.getSubRows) {
          warnOnce('tree-config', '`treeData` is on, but none of `getDataPath`, `parentIdField`, `childrenField`, or `getSubRows` is set, so every row is a top-level row.');
        }
      } else if (part === 'grouping') {
        for (const k of state.grouping.columns) {
          if (!keys.has(k)) warnOnce(`group-col:${k}`, `Grouping uses the column "${k}", which does not exist. It is ignored.`);
        }
      } else if (part === 'sort') {
        for (const s of state.sortModel) {
          if (!keys.has(s.colKey)) warnOnce(`sort-col:${s.colKey}`, `The sort uses the column "${s.colKey}", which does not exist. It is ignored.`);
        }
      }
    }
  } catch {
    // A warning must never break the grid
  }
}
