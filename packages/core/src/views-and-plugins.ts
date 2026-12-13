import { formatCellValue, getCellValue } from './data-pipeline.js';
import type { GridEngine, RowPipelineHook } from './grid-engine.js';
import type { ColumnDef, ColumnKey, GridRow, GridState } from './types.js';

// ==================== PLUGIN ARCHITECTURE ====================

export interface CobaltGridPlugin<T = Record<string, unknown>> {
  readonly name: string;
  readonly version?: string;
  pipelineHook?: RowPipelineHook<T>;
  onInit?: (engine: GridEngine<T>) => void;
  onStateChange?: (state: GridState<T>, engine: GridEngine<T>) => void;
  onDestroy?: () => void;
}

export class PluginManager<T = Record<string, unknown>> {
  #plugins = new Map<
    string,
    { plugin: CobaltGridPlugin<T>; unsubState?: () => void; unsubHook?: () => void }
  >();

  #engine: GridEngine<T>;

  constructor(engine: GridEngine<T>) {
    this.#engine = engine;
  }

  public register(plugin: CobaltGridPlugin<T>): void {
    if (this.#plugins.has(plugin.name)) {
      this.unregister(plugin.name);
    }
    const unsubHook = plugin.pipelineHook
      ? this.#engine.registerPipelineHook(plugin.pipelineHook)
      : undefined;
    const unsubState = plugin.onStateChange
      ? this.#engine.subscribe((s) => plugin.onStateChange!(s, this.#engine))
      : undefined;

    this.#plugins.set(plugin.name, { plugin, unsubHook, unsubState });
    try {
      plugin.onInit?.(this.#engine);
    } catch (err) {
      // A plugin that fails to initialise must not stay half-registered.
      this.unregister(plugin.name);
      throw err;
    }
  }

  public unregister(name: string): boolean {
    const entry = this.#plugins.get(name);
    if (!entry) return false;
    this.#plugins.delete(name);
    entry.unsubHook?.();
    entry.unsubState?.();
    entry.plugin.onDestroy?.();
    return true;
  }

  public list(): string[] {
    return Array.from(this.#plugins.keys());
  }

  public destroyAll(): void {
    let firstError: unknown;
    for (const name of Array.from(this.#plugins.keys())) {
      try {
        this.unregister(name);
      } catch (err) {
        firstError ??= err;
      }
    }
    if (firstError !== undefined) throw firstError;
  }
}

// ==================== ROW TRANSPOSITION ====================

export interface TransposedResult {
  columns: ColumnDef<Record<string, unknown>>[];
  rows: GridRow<Record<string, unknown>>[];
}

/**
 * Dynamically transposes rows and columns so each original column becomes a row
 * and each original row becomes a column.
 */
export function transposeGrid<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  labelColumnKey?: ColumnKey
): TransposedResult {
  const dataRows = rows.filter((r) => !r.kind || r.kind === 'data');
  const labelCol = labelColumnKey
    ? columns.find((c) => c.key === labelColumnKey)
    : columns[0];

  const outCols: ColumnDef<Record<string, unknown>>[] = [
    {
      key: '__field__',
      title: 'Field',
      width: 170,
      pinned: 'left',
      sortable: true,
    },
    ...dataRows.map((row, idx) => {
      const headerLabel = labelCol
        ? String(getCellValue(row, labelCol) ?? `Row ${idx + 1}`)
        : `Row ${idx + 1}`;
      return {
        key: `row_${idx}`,
        title: headerLabel,
        width: 145,
        sortable: true,
      };
    }),
  ];

  const outRows: GridRow<Record<string, unknown>>[] = columns.map((col) => {
    const rec: Record<string, unknown> = { __field__: col.title };
    dataRows.forEach((row, idx) => {
      rec[`row_${idx}`] = formatCellValue(getCellValue(row, col), row, col);
    });
    return {
      id: `transposed::${col.key}`,
      data: rec,
      kind: 'data',
    };
  });

  return { columns: outCols, rows: outRows };
}

// ==================== AUTO-MERGE IDENTICAL ADJACENT CELLS ====================

export interface AutoMergeSpan {
  rowSpan: number;
  covered: boolean;
}

function mergeComparable(v: unknown): unknown {
  return v instanceof Date ? v.getTime() : v;
}

/**
 * Automatically merges vertically adjacent cells with identical values
 * in the specified columns (like Excel report tables / RevoGrid Auto-Merge).
 * Empty cells are never merged, Dates compare by time, and group/detail rows
 * neither start nor join a merged block.
 */
export function computeAutoMergeSpans<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  autoMergeColumns: ColumnKey[]
): Map<string, AutoMergeSpan> {
  const map = new Map<string, AutoMergeSpan>();
  if (autoMergeColumns.length === 0 || rows.length === 0) return map;

  const isStructural = (row: GridRow<T>) => row.kind === 'group' || row.kind === 'detail';
  const targetSet = new Set(autoMergeColumns);
  columns.forEach((col, colIdx) => {
    if (!targetSet.has(col.key)) return;

    let r = 0;
    while (r < rows.length) {
      if (isStructural(rows[r])) {
        r++;
        continue;
      }
      const baseVal = mergeComparable(getCellValue(rows[r], col));
      if (baseVal === null || baseVal === undefined || baseVal === '') {
        r++;
        continue;
      }
      let span = 1;
      while (
        r + span < rows.length &&
        !isStructural(rows[r + span]) &&
        mergeComparable(getCellValue(rows[r + span], col)) === baseVal
      ) {
        span++;
      }
      if (span > 1) {
        map.set(`${r}:${colIdx}`, { rowSpan: span, covered: false });
        for (let k = 1; k < span; k++) {
          map.set(`${r + k}:${colIdx}`, { rowSpan: 1, covered: true });
        }
      }
      r += span;
    }
  });

  return map;
}

