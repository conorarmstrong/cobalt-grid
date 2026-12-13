'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { getCellValue, isCellEditable, type ColumnDef, type GridEngine, type GridRow } from '@cobalt-grid/core';
import { themeClassFor, type CobaltGridThemeSetting } from './autoTheme.js';
import { createTranslator, useLocaleText, type LocalePack, type LocaleCode } from './grid/locale.js';

export interface PivotRecordsDialogProps<T = Record<string, unknown>> {
  /** The engine of the grid */
  engine: GridEngine<T>;
  /** The records behind a pivot cell: `records` of `PivotDrillParams`, or `getPivotRecords(row, column)` */
  records: GridRow<T>[];
  /** Name of the dialog. Default is the text of `pivotDrillTitle`. */
  title?: string;
  /** Called when the Close button is pressed or Escape is pressed inside the dialog */
  onClose?: () => void;
  localeText?: LocalePack | LocaleCode;
  theme?: CobaltGridThemeSetting;
  dir?: 'ltr' | 'rtl';
  className?: string;
  style?: React.CSSProperties;
}

const NUMERIC = new Set(['number', 'currency', 'percent', 'progress', 'rating']);

function show(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value);
}

/** The value an edit gives: null when the text is empty, a number for a number column, else the text. Undefined when it cannot be read. */
function read<T>(col: ColumnDef<T>, text: string): unknown {
  if (text.trim() === '') return null;
  if (col.dataType && NUMERIC.has(col.dataType)) {
    const n = Number(text);
    return Number.isFinite(n) ? n : undefined;
  }
  return text;
}

/**
 * The records behind a pivot cell in a table. A cell of an editable column can be changed, and the
 * change goes to the grid's data, so the pivot builds again with it. The records stay listed after
 * an edit even if the new value moves one out of the cell it came from.
 */
export function PivotRecordsDialogView<T = Record<string, unknown>>({
  engine,
  records,
  title,
  onClose,
  localeText,
  theme = 'obsidian',
  dir,
  className,
  style,
}: PivotRecordsDialogProps<T>) {
  const pack = useLocaleText(localeText);
  const t = useMemo(() => createTranslator(pack), [pack]);
  const uid = useId();
  const [state, setState] = useState(() => engine.getState());
  useEffect(() => {
    setState((prev) => (prev === engine.getState() ? prev : engine.getState()));
    return engine.subscribe((next) => setState(next));
  }, [engine]);
  // The records are kept by id, so a record that the pivot rebuilt is still the same record
  const ids = useMemo(() => records.map((r) => r.id), [records]);
  // Read again on every render, which follows each change of the engine
  const rows = ids.map((id) => engine.getRowById(id)).filter((r): r is GridRow<T> => r !== undefined);
  const columns = useMemo(() => state.columns.filter((c) => !c.hidden), [state.columns]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [bad, setBad] = useState<Record<string, boolean>>({});
  const first = useRef<HTMLButtonElement | null>(null);
  useEffect(() => first.current?.focus(), []);
  const name = title ?? t('pivotDrillTitle');
  const cellKey = (id: unknown, key: string): string => `${String(id)}\u0001${key}`;

  const commit = (row: GridRow<T>, col: ColumnDef<T>): void => {
    const k = cellKey(row.id, col.key);
    const draft = drafts[k];
    if (draft === undefined) return;
    const next = read(col, draft);
    if (next === undefined) {
      setBad((b) => ({ ...b, [k]: true }));
      return;
    }
    setBad((b) => (b[k] ? { ...b, [k]: false } : b));
    setDrafts((d) => {
      const { [k]: _gone, ...rest } = d;
      return rest;
    });
    if (show(next) !== show(getCellValue(row, col))) engine.updateCell(row.id, col.key, next);
  };

  return (
    <section
      className={`cg-vars cg-pivot-drill ${themeClassFor(theme)}${className ? ` ${className}` : ''}`}
      style={style}
      dir={dir}
      role="dialog"
      aria-labelledby={`${uid}-title`}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose?.();
        }
      }}
    >
      <div className="cg-pivot-drill-head">
        <h3 className="cg-pivot-title" id={`${uid}-title`}>
          {name} <span className="cg-pivot-hint">{t('pivotDrillCount', { count: rows.length })}</span>
        </h3>
        {onClose && (
          <button type="button" className="cg-btn" ref={first} onClick={onClose}>
            {t('pivotDrillClose')}
          </button>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="cg-pivot-empty">{t('pivotDrillEmpty')}</p>
      ) : (
        <div className="cg-pivot-drill-scroll">
          <table>
            <thead>
              <tr>
                {columns.map((c) => (
                  <th key={c.key} scope="col">
                    {c.title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={String(row.id)}>
                  {columns.map((c) => {
                    const k = cellKey(row.id, c.key);
                    const value = show(getCellValue(row, c));
                    if (!isCellEditable(c, row, undefined, state.readOnly)) return <td key={c.key}>{value}</td>;
                    return (
                      <td key={c.key}>
                        <input
                          value={drafts[k] ?? value}
                          aria-label={t('pivotDrillEditCell', { column: c.title, id: String(row.id) })}
                          aria-invalid={bad[k] ? true : undefined}
                          onChange={(e) => setDrafts((d) => ({ ...d, [k]: e.target.value }))}
                          onBlur={() => commit(row, c)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commit(row, c);
                            else if (e.key === 'Escape' && drafts[k] !== undefined) {
                              e.stopPropagation();
                              setDrafts((d) => {
                                const { [k]: _gone, ...rest } = d;
                                return rest;
                              });
                              setBad((b) => ({ ...b, [k]: false }));
                            }
                          }}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
