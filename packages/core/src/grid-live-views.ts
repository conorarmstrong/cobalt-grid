import { isCellEditable } from './cell-editability.js';
import { GridEngine } from './grid-engine.js';
import { coercePastedValue } from './spreadsheet-coerce.js';

// Kept in a file of its own, with no imports, so the React grids can load it without the rest of this one
export { alignGrids, type AlignGridsOptions } from './internal/align-grids.js';
import type { ColumnDef, ColumnKey, GridOptions, GridRow, RowId } from './types.js';

/** What `createTransposedView` takes. */
export interface TransposedViewOptions {
  /** The column whose values title the record columns. Default: the first visible column. Without a value a record is `Row n`. */
  labelColumn?: ColumnKey;
  /** The title of the column of field names. Default `Field`. */
  fieldTitle?: string;
  /** Width of the column of field names. Default 170. */
  fieldWidth?: number;
  /** Width of each record column. Default 145. */
  recordWidth?: number;
  /** Other options of the new engine, such as `readOnly` or `density`. The rows and columns are the view's own. */
  options?: Omit<GridOptions<Record<string, unknown>>, 'rows' | 'columns'>;
}

/** What `createTransposedView` makes. */
export interface TransposedView {
  /** The engine of the view. Give it to a grid with the `engine` prop. */
  engine: GridEngine<Record<string, unknown>>;
  /** Stops following the source and destroys the engine of the view. The source is left as it is. */
  destroy: () => void;
}

const FIELD_KEY = '__field__';
const SOURCE_KEY = '__key__';
const RECORD = 'rec:';

/**
 * A live sideways view of `source`: each visible record is a column and each visible field is a row, so a record
 * reads down the page. Unlike `transposeGrid` it is not a copy. A change to the source shows in the view, and a
 * change to a cell of the view is written to the source, through its column's `editable`, value setter and the
 * text it reads. The view follows the source's sort, filters and hidden columns. Rows added to or removed from
 * the source add and remove columns of the view. Group, detail and action columns are left out.
 */
export function createTransposedView<T = Record<string, unknown>>(source: GridEngine<T>, options: TransposedViewOptions = {}): TransposedView {
  const { labelColumn, fieldTitle = 'Field', fieldWidth = 170, recordWidth = 145 } = options;
  const fieldsOf = () => source.getState().visibleColumns.filter((c) => c.dataType !== 'actions' && c.dataType !== 'button');
  const recordsOf = () => source.getState().visibleRows.filter((r) => !r.kind || r.kind === 'data');
  const columnId = (id: RowId) => `${RECORD}${String(id)}`;
  let writing = false;

  const titleOf = (row: GridRow<T>, index: number, fields: ColumnDef<T>[]): string => {
    const label = labelColumn ? source.getColumn(labelColumn) : fields[0];
    const v = label ? source.getCellValue(row, label.key) : undefined;
    return v === null || v === undefined || v === '' ? `Row ${index + 1}` : source.formatCellValue(row, label!.key);
  };

  const buildColumns = (): ColumnDef<Record<string, unknown>>[] => {
    const fields = fieldsOf();
    return [
      { key: FIELD_KEY, title: fieldTitle, width: fieldWidth, pinned: 'left', sortable: false },
      ...recordsOf().map((rec, i): ColumnDef<Record<string, unknown>> => {
        const key = columnId(rec.id);
        return {
          key,
          title: titleOf(rec, i, fields),
          width: recordWidth,
          sortable: false,
          editable: (row) => {
            const col = source.getColumn(String(row.data[SOURCE_KEY]));
            const src = source.getRowById(rec.id);
            const state = source.getState();
            return Boolean(col && src && isCellEditable(col, src, state.treeData, state.readOnly));
          },
          valueFormatter: (_v, row) => {
            const src = source.getRowById(rec.id);
            return src ? source.formatCellValue(src, String(row.data[SOURCE_KEY])) : '';
          },
          valueSetter: (row, value) => {
            const fieldKey = String(row.data[SOURCE_KEY]);
            const col = source.getColumn(fieldKey);
            const typed = typeof value === 'string' && col ? coercePastedValue(value, col) : value;
            const before = source.getRowById(rec.id) ? source.getCellValue(source.getRowById(rec.id) as GridRow<T>, fieldKey) : undefined;
            writing = true;
            try {
              source.updateCell(rec.id, fieldKey, typed);
            } finally {
              writing = false;
            }
            // The step is the source's own, so its undo takes it back. The view's history is left empty, and its undo is the source's.
            const after = source.getRowById(rec.id) ? source.getCellValue(source.getRowById(rec.id) as GridRow<T>, fieldKey) : undefined;
            if (!Object.is(before, after)) source.getHistory().push('Edit', [{ rowId: rec.id, colKey: fieldKey, before, after }]);
            queueMicrotask(() => view.getHistory().clear());
            // The edit may have changed other cells, such as a total. They catch up once this write is done.
            queueMicrotask(sync);
            const src = source.getRowById(rec.id);
            return { ...row.data, [key]: src ? source.getCellValue(src, fieldKey) : row.data[key] };
          },
        };
      }),
    ];
  };

  const buildRows = (): GridRow<Record<string, unknown>>[] => {
    const records = recordsOf();
    return fieldsOf().map((col) => {
      const data: Record<string, unknown> = { [FIELD_KEY]: col.title, [SOURCE_KEY]: col.key };
      for (const rec of records) data[columnId(rec.id)] = source.getCellValue(rec, col.key);
      return { id: `field:${col.key}`, data, kind: 'data' as const };
    });
  };

  const view = new GridEngine<Record<string, unknown>>({
    ...options.options,
    readOnly: options.options?.readOnly ?? source.getState().readOnly,
    columns: buildColumns(),
    rows: buildRows(),
  });
  view.canUndo = () => source.canUndo();
  view.canRedo = () => source.canRedo();
  view.undo = (isStale) => source.undo(isStale);
  view.redo = (isStale) => source.redo(isStale);
  view.historySource = source;
  const shape = () => JSON.stringify([fieldsOf().map((c) => c.key), recordsOf().map((r, i) => [r.id, titleOf(r, i, fieldsOf())])]);
  let lastShape = shape();
  let lastRows = source.getState().rawRows;
  let lastVisible = source.getState().visibleRows;
  let lastColumns = source.getState().visibleColumns;
  const sync = () => {
    const s = source.getState();
    if (s.rawRows === lastRows && s.visibleRows === lastVisible && s.visibleColumns === lastColumns) return;
    lastRows = s.rawRows;
    lastVisible = s.visibleRows;
    lastColumns = s.visibleColumns;
    const next = shape();
    view.batch(() => {
      if (next !== lastShape) {
        lastShape = next;
        view.setColumns(buildColumns());
      }
      view.setRows(buildRows());
    });
  };
  const stop = source.subscribe(() => {
    if (!writing) sync();
  });
  return {
    engine: view,
    destroy() {
      stop();
      view.destroy();
    },
  };
}
