// Starting an export, apart from `export-shaping.ts` so a first load that only shapes rows leaves it out.
import { shapeExport, type ExportEvent, type ExportKind, type ExportShape } from './export-shaping.js';
import { formatCellValue, getCellValue, valueLabelOf } from './data-pipeline.js';
import type { ColumnDef, GridRow } from './types.js';

/** Columns with `valueLabels` write their labels, or with `exportLabels: false` their codes. */
function withExportLabels<T>(columns: ColumnDef<T>[]): ColumnDef<T>[] {
  if (!columns.some((c) => c.valueLabels)) return columns;
  return columns.map((c) => {
    if (!c.valueLabels) return c;
    const copy: ColumnDef<T> = { ...c, valueLabels: undefined };
    if (c.exportLabels !== false) {
      // A label is text: the column's own format must not run on it, and a label that looks like a number stays text.
      // A value with no label keeps the column's formatter.
      const plain: ColumnDef<T> = { ...c, valueLabels: undefined };
      copy.valueGetter = (row) => {
        const value = getCellValue(row, c);
        return value === null || value === undefined ? value : (valueLabelOf(c, value) ?? value);
      };
      copy.dataType = 'text';
      copy.valueFormatter = (value, row) => {
        if (value === null || value === undefined) return '';
        const label = valueLabelOf(c, getCellValue(row, c));
        if (label !== undefined) return label;
        return formatCellValue(value, row, plain);
      };
    }
    return copy;
  });
}

/**
 * Runs `skipRow` and `processCell`, then tells `onBeforeExport`. `shape` stands in for the two callbacks of `options`. Returns `null` when it returned `false`.
 * Otherwise returns the rows and columns to write, and `finish`, which tells `onAfterExport`.
 */
export function startExport<T, O extends object>(
  format: ExportKind,
  options: O,
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  filename: string,
  events: { onBeforeExport?: (event: ExportEvent<O>) => boolean | void; onAfterExport?: (event: ExportEvent<O>) => void },
  shape?: ExportShape<T>
): { rows: GridRow<T>[]; columns: ColumnDef<T>[]; finish: () => void } | null {
  ({ rows, columns } = shapeExport(rows, withExportLabels(columns), shape ?? (options as unknown as ExportShape<T>), format));
  const event: ExportEvent<O> = { format, filename, options, rowCount: rows.length, columnCount: columns.length };
  if (events.onBeforeExport?.(event) === false) return null;
  return { rows, columns, finish: () => events.onAfterExport?.(event) };
}
