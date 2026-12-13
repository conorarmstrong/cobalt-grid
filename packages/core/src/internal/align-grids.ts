import type { GridEngine } from '../grid-engine.js';
import type { ColumnKey } from '../types.js';

/** What `alignGrids` keeps the same in every grid. Each is on unless set to `false`. */
export interface AlignGridsOptions {
  /** Column widths */
  widths?: boolean;
  /** Column order */
  order?: boolean;
  /** Which columns are hidden */
  visibility?: boolean;
  /** Which columns are pinned, and to which side */
  pinning?: boolean;
}

// The engines are of different row types, and only their columns are read
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyEngine = GridEngine<any>;

function alignFrom(from: AnyEngine, to: AnyEngine, o: AlignGridsOptions): void {
  const a = from.getState();
  const b = to.getState();
  const common = new Set<ColumnKey>(b.columns.map((c) => c.key));
  if (o.widths !== false) {
    for (const [key, width] of Object.entries(a.columnWidths)) {
      if (common.has(key) && b.columnWidths[key] !== width) to.setColumnWidth(key, width);
    }
  }
  if (o.pinning !== false) {
    for (const [key, pin] of Object.entries(a.pinnedColumns)) {
      if (common.has(key) && (b.pinnedColumns[key] ?? null) !== pin) to.setColumnPinned(key, pin);
    }
  }
  if (o.visibility !== false) {
    for (const key of common) {
      const hide = a.hiddenColumns.has(key);
      if (a.columns.some((c) => c.key === key) && b.hiddenColumns.has(key) !== hide) to.setColumnHidden(key, hide);
    }
  }
  if (o.order !== false) {
    const own = new Set(a.columnOrder);
    const want = a.columnOrder.filter((k) => common.has(k));
    const have = b.columnOrder.filter((k) => own.has(k));
    if (want.length > 1 && want.join('\0') !== have.join('\0')) {
      for (let i = 1; i < want.length; i++) to.moveColumn(want[i], want[i - 1], 'after');
    }
  }
}

/**
 * Keeps the column layout of several grids the same, in step: a width, a move, a hide or a pin in one is made in
 * all of them. Only columns with the same key are matched, so a summary grid may have fewer columns. The first
 * engine sets the starting layout. Horizontal scrolling is not an engine matter, so for that give each React
 * grid `alignedGrids`, which uses this too. Returns a function that ends the link.
 */
export function alignGrids(engines: ReadonlyArray<AnyEngine>, options: AlignGridsOptions = {}): () => void {
  let busy = false;
  const stops = engines.map((source) =>
    source.subscribe(() => {
      if (busy) return;
      busy = true;
      try {
        for (const target of engines) if (target !== source) alignFrom(source, target, options);
      } finally {
        busy = false;
      }
    })
  );
  busy = true;
  try {
    for (const target of engines.slice(1)) alignFrom(engines[0], target, options);
  } finally {
    busy = false;
  }
  return () => stops.forEach((stop) => stop());
}
