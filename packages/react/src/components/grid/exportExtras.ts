import type { ColumnDef, GridRow } from '@cobalt-grid/core';
import type { ExportEventParams, ExportOptions } from './exportSelection.js';

type ExportFormat = ExportEventParams['format'];
import { printTable } from './printGrid.js';

interface Writers {
  shapeExport<T>(rows: GridRow<T>[], columns: ColumnDef<T>[], shape: never, format: ExportFormat): { rows: GridRow<T>[]; columns: ColumnDef<T>[] };
  exportToHTML<T>(rows: GridRow<T>[], columns: ColumnDef<T>[]): string;
}

interface ExportEvents {
  onBeforeExport?: (params: ExportEventParams) => boolean | void;
  onAfterExport?: (params: ExportEventParams) => void;
}

/**
 * The parts of an export that only some apps use, kept out of the grid's first load: `processCell`,
 * `skipRow`, the before and after events, and printing. Loaded when an export starts.
 */
export function startExport<T>(
  format: ExportFormat,
  options: ExportOptions,
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  filename: string,
  writers: Writers,
  events: ExportEvents
): { rows: GridRow<T>[]; columns: ColumnDef<T>[]; finish: (print?: { title: string; rtl: boolean }) => void } | null {
  if (options.processCell || options.skipRow) {
    ({ rows, columns } = writers.shapeExport(rows, columns, options as never, format));
  }
  const event: ExportEventParams = { format, filename, options, rowCount: rows.length, columnCount: columns.length };
  if (events.onBeforeExport?.(event) === false) return null;
  return {
    rows,
    columns,
    finish: (print) => {
      if (print) printTable(writers.exportToHTML(rows, columns), print.title, print.rtl);
      events.onAfterExport?.(event);
    },
  };
}
