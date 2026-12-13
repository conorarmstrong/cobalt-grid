import { setFieldValue } from '../field-path.js';
import { isUnreadableEntry } from '../spreadsheet-coerce.js';
import { validateCellValue } from '../spreadsheet-engine.js';
import type { CellChangeSource, ColumnDef, GridRow } from '../types.js';

export interface BeforeCellChangeParams<T = Record<string, unknown>> {
  row: GridRow<T>;
  column: ColumnDef<T>;
  /** What the cell holds now. A formula shows as A1 text. */
  before: unknown;
  /** What it is about to hold, after `valueParser` and the built-in parsing. */
  after: unknown;
  source: CellChangeSource;
}

/**
 * Return `false` to refuse the change, or `{ value }` to store another value. Anything else lets it through.
 * It must answer at once: a promise is treated as `undefined`.
 */
export type BeforeCellChangeResult = false | { value: unknown } | true | void | undefined | null;

/** What to do with a typed or pasted value that a validator or the unreadable-entry check rejects. */
export type InvalidEdits = 'keep' | 'block' | 'revert';

/** Sources the invalid-edit modes apply to: what a person types, pastes or fills in. */
const CHECKED_SOURCES: ReadonlySet<CellChangeSource> = new Set(['edit', 'formulaBar', 'paste', 'fill', 'rowEdit', 'api', 'cascade', 'spread']);

/** One change waiting to be written. `value` is the typed value, before formulas are bound. */
export interface PendingCellEdit<T = Record<string, unknown>> {
  row: GridRow<T>;
  col: ColumnDef<T>;
  /** The stored value now */
  before: unknown;
  value: unknown;
}

export interface GateResult<E> {
  /** Changes that may be written, with any replacement value applied */
  accepted: E[];
  /** Changes `onBeforeCellChange` refused */
  refused: E[];
  /** Changes the invalid-edit mode held back, with the message to show */
  invalid: { edit: E; message: string }[];
}

/** The row as it would be with these values written, so validators that read other fields see them. */
export function candidateRow<T>(row: GridRow<T>, edits: PendingCellEdit<T>[]): GridRow<T> {
  let data = row.data;
  for (const e of edits) {
    try {
      if (e.col.valueSetter) data = e.col.valueSetter({ ...row, data } as GridRow<T>, e.value);
      else data = setFieldValue(data, e.col.field ?? e.col.key, e.value);
    } catch {
      // A setter that cannot run on a copy leaves the row as it was
    }
  }
  return data === row.data ? row : { ...row, data };
}

/** A message when a validator or the unreadable-entry check rejects the value, otherwise null. Warnings pass. */
export function invalidEntryMessage<T>(
  value: unknown,
  row: GridRow<T>,
  col: ColumnDef<T>,
  unreadable: (col: ColumnDef<T>) => string,
  formula?: (text: string, row: GridRow<T>, col: ColumnDef<T>) => string | null
): string | null {
  if (isUnreadableEntry(value, col)) return unreadable(col);
  // A formula that cannot be read, or that the app refuses, is invalid whatever the column's validators say
  if (formula && typeof value === 'string' && value.startsWith('=')) {
    const problem = formula(value, row, col);
    if (problem !== null) return problem;
  }
  const res = validateCellValue(value, row, col);
  return !res.valid && res.severity !== 'warning' ? (res.message ?? '') || unreadable(col) : null;
}

/**
 * The checks every user change passes through: `onBeforeCellChange` first, then the `invalidEdits`
 * mode. Pure, so the engine hook and the tests share it.
 *
 * A `readOnly` grid refuses every change but undo, redo and revert, whatever path it came by.
 * `replace` is off for undo, redo and revert, which restore a value that was already stored.
 */
export function applyChangeGate<T, E extends PendingCellEdit<T>>(
  edits: E[],
  source: CellChangeSource,
  opts: {
    before?: (params: BeforeCellChangeParams<T>) => BeforeCellChangeResult;
    mode?: InvalidEdits;
    /** Refuses every change but undo and redo */
    readOnly?: boolean;
    unreadable: (col: ColumnDef<T>) => string;
    /** A message when typed formula text cannot be read or is refused, otherwise null */
    formula?: (text: string, row: GridRow<T>, col: ColumnDef<T>) => string | null;
    shown: (row: GridRow<T>, col: ColumnDef<T>, stored: unknown) => unknown;
  }
): GateResult<E> {
  const out: GateResult<E> = { accepted: [], refused: [], invalid: [] };
  const replace = source !== 'undo' && source !== 'redo' && source !== 'revert';
  if (opts.readOnly && replace) return { accepted: [], refused: [...edits], invalid: [] };
  const passed: E[] = [];
  for (const original of edits) {
    let e = original;
    if (opts.before) {
      let res: BeforeCellChangeResult;
      try {
        res = opts.before({
          row: e.row,
          column: e.col,
          before: opts.shown(e.row, e.col, e.before),
          after: e.value,
          source,
        });
      } catch {
        // A callback that throws cannot be trusted to have allowed this
        res = false;
      }
      if (res === false) {
        out.refused.push(e);
        continue;
      }
      if (replace && res && typeof res === 'object' && 'value' in res) e = { ...e, value: res.value };
    }
    passed.push(e);
  }
  const mode = opts.mode ?? 'keep';
  if (mode === 'keep' || !CHECKED_SOURCES.has(source)) {
    out.accepted = passed;
    return out;
  }
  // Rows a paste is about to add have no key yet
  const rowOf = (e: E): unknown => (e.row.id === '' ? e.row : e.row.id);
  const byRow = new Map<unknown, E[]>();
  for (const e of passed) {
    const list = byRow.get(rowOf(e));
    if (list) list.push(e);
    else byRow.set(rowOf(e), [e]);
  }
  for (const e of passed) {
    const group = byRow.get(rowOf(e)) as E[];
    const message = invalidEntryMessage(e.value, candidateRow(e.row, group), e.col, opts.unreadable, opts.formula);
    if (message === null) out.accepted.push(e);
    else out.invalid.push({ edit: e, message });
  }
  return out;
}

/**
 * Turns text a person typed, pasted or put in the formula bar into a value. A column's `valueParser`
 * goes first. A value it returns that is not text is stored as it is. Text it returns, or `undefined`,
 * carries on to `fallback`, the built-in parsing. Text that starts with `=` is a formula when formulas
 * are on, and the parser never sees it.
 */
export function parseEntryText<T>(
  text: string,
  row: GridRow<T>,
  col: ColumnDef<T>,
  formulas: boolean,
  fallback: (text: string) => unknown
): unknown {
  const parse = col.valueParser;
  if (!parse || (formulas && text.startsWith('='))) return fallback(text);
  let parsed: unknown;
  try {
    parsed = parse(text, row, col);
  } catch {
    // A parser that throws leaves the text for the built-in parsing
    return fallback(text);
  }
  return typeof parsed === 'string' ? fallback(parsed) : parsed === undefined ? fallback(text) : parsed;
}
