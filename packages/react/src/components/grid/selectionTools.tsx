import React, { useEffect, useLayoutEffect, useRef } from 'react';
import type { GridRow, GridState, RowId } from '@cobalt-grid/core';
import type { SelectionStore } from '@cobalt-grid/dom/selection-tools';
import type { CobaltGridApi } from '../CobaltGrid.js';
import type { Translate } from './locale.js';
import type { BulkAction, BulkActionName, PendingPreview } from './selectionExtras.js';

// What `selectionToolsPart` in `lazyParts.ts` loads, the first time one of the opt-in selection features is used:
// range highlights, the copy outline, the paste preview, the bulk bar and the paste modes.

export { buildMarks, createStore, matchRows, transpose } from '@cobalt-grid/dom/selection-tools';
export type { Mark, PasteHost, SelectionStore } from '@cobalt-grid/dom/selection-tools';

const SHOWN_CHANGES = 8;

function show(v: unknown): string {
  const text = v === undefined || v === null ? '' : v instanceof Date ? v.toISOString() : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return text.length > 40 ? `${text.slice(0, 39)}...` : text;
}

/** Lists the cells a paste or fill would change, and waits for Enter or Escape. */
export function ChangePreview({
  preview,
  titles,
  rowCount,
  t,
  onDone,
}: {
  preview: PendingPreview;
  /** Rows on show. A change past them is in a row the paste adds. */
  rowCount: number;
  /** Column titles by key */
  titles: ReadonlyMap<string, string>;
  t: Translate;
  /** Called when the user has chosen, with whether to apply */
  onDone: (apply: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  const { changes } = preview;
  return (
    <div
      ref={ref}
      className="cg-preview"
      role="dialog"
      aria-label={t('previewTitle', { count: changes.length })}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onDone(false);
        } else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
          e.preventDefault();
          e.stopPropagation();
          onDone(true);
        } else if (e.key === 'Tab') {
          // Focus stays in the panel until the user has chosen
          const stops: HTMLElement[] = [e.currentTarget, ...Array.from(e.currentTarget.querySelectorAll('button'))];
          const at = stops.indexOf(e.target as HTMLElement);
          e.preventDefault();
          stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
        }
      }}
    >
      <div className="cg-preview-head">
        <strong>{t('previewTitle', { count: changes.length })}</strong>
        <span className="cg-preview-hint">{t('previewHint')}</span>
      </div>
      <table className="cg-preview-table">
        <thead>
          <tr>
            <th scope="col">{t('previewRow')}</th>
            <th scope="col">{t('previewColumn')}</th>
            <th scope="col">{t('previewFrom')}</th>
            <th scope="col">{t('previewTo')}</th>
          </tr>
        </thead>
        <tbody>
          {changes.slice(0, SHOWN_CHANGES).map((c, i) => (
            <tr key={i}>
              <td>{c.rowIndex >= rowCount ? '+' : c.rowIndex + 1}</td>
              <td>{titles.get(c.colKey) ?? c.colKey}</td>
              <td>{show(c.before)}</td>
              <td>{show(c.after)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {changes.length > SHOWN_CHANGES && <div className="cg-preview-more">{t('previewMore', { count: changes.length - SHOWN_CHANGES })}</div>}
      <div className="cg-preview-actions">
        <button type="button" className="cg-btn" onClick={() => onDone(true)}>
          {t('previewApply')}
        </button>
        <button type="button" className="cg-btn" onClick={() => onDone(false)}>
          {t('previewCancel')}
        </button>
      </div>
    </div>
  );
}

/** The bar that shows while rows are selected, with buttons that act on them. */
export function BulkBar<T>({
  actions,
  rowIds,
  api,
  readOnly,
  focus,
  t,
}: {
  actions: true | readonly (BulkActionName | BulkAction<T>)[];
  rowIds: ReadonlySet<RowId>;
  api: CobaltGridApi<T>;
  readOnly: boolean;
  /** Gives focus back to the grid */
  focus: () => void;
  t: Translate;
}) {
  const list = actions === true ? (['export', 'delete'] as const) : actions;
  // The bar goes when the selection empties. Focus on it would be lost, so it goes back to the grid first.
  const barRef = useRef<HTMLDivElement>(null);
  const refocus = useRef(focus);
  refocus.current = focus;
  useLayoutEffect(() => {
    const bar = barRef.current;
    return () => {
      if (bar?.contains(document.activeElement)) refocus.current();
    };
  }, []);
  const ids = Array.from(rowIds);
  const rows = (): GridRow<T>[] => ids.map((id) => api.engine.getRowById(id)).filter((r): r is GridRow<T> => r !== undefined);
  const buttons: BulkAction<T>[] = [];
  for (const a of list) {
    if (a === 'export') buttons.push({ key: 'export', label: t('bulkExport'), onSelect: () => void api.exportAs('csv', { rows: 'selected' }) });
    else if (a === 'delete') {
      if (!readOnly) buttons.push({ key: 'delete', label: t('bulkDelete'), danger: true, onSelect: () => api.deleteRows(ids) });
    } else buttons.push(a);
  }
  return (
    <div
      ref={barRef}
      className="cg-bulk-bar"
      role="toolbar"
      aria-label={t('bulkLabel')}
      onKeyDown={(e) => {
        // Arrow keys, Home and End move between the buttons, and Escape or F6 gives focus back to the grid
        if (e.key === 'Escape' || e.key === 'F6') {
          e.preventDefault();
          e.stopPropagation();
          focus();
          return;
        }
        const rtl = e.currentTarget.closest('[dir]')?.getAttribute('dir') === 'rtl';
        const way = e.key === 'ArrowRight' ? (rtl ? -1 : 1) : e.key === 'ArrowLeft' ? (rtl ? 1 : -1) : 0;
        const stops = Array.from(e.currentTarget.querySelectorAll('button'));
        const at = stops.indexOf(e.target as HTMLButtonElement);
        if (at < 0 || (way === 0 && e.key !== 'Home' && e.key !== 'End')) return;
        e.preventDefault();
        e.stopPropagation();
        stops[e.key === 'Home' ? 0 : e.key === 'End' ? stops.length - 1 : (at + way + stops.length) % stops.length].focus();
      }}
    >
      <span className="cg-bulk-count" role="status">
        {t('bulkSelected', { count: ids.length })}
      </span>
      {buttons.map((b) => (
        <button key={b.key} type="button" className={b.danger ? 'cg-btn cg-btn-danger' : 'cg-btn'} onClick={() => b.onSelect({ rows: rows(), rowIds: ids, api })}>
          {b.label}
        </button>
      ))}
      <button type="button" className="cg-btn" onClick={() => api.engine.setSelectedRowIds([])}>
        {t('bulkClear')}
      </button>
    </div>
  );
}

/** The paste preview and the bulk bar. One element for the grid to render, so its own code stays small. */
export function Overlays<T>({
  store,
  state,
  api,
  bulkActions,
  focus,
  t,
}: {
  store: SelectionStore<T>;
  state: GridState<T>;
  api: CobaltGridApi<T>;
  bulkActions: boolean | readonly (BulkActionName | BulkAction<T>)[] | undefined;
  focus: () => void;
  t: Translate;
}) {
  const pending = store.preview;
  // The outline goes when the rows change, which a paste, an edit, a sort and a filter all do
  useEffect(() => store.clearCopy(), [store, state.visibleRows, state.dataVersion]);
  return (
    <>
      {pending && (
        <ChangePreview
          preview={pending}
          titles={new Map(state.visibleColumns.map((c) => [c.key, c.title]))}
          rowCount={state.visibleRows.length}
          t={t}
          onDone={(apply) => {
            focus();
            store.done(apply);
          }}
        />
      )}
      {bulkActions && state.selectedRowIds.size > 0 && <BulkBar<T> actions={bulkActions} rowIds={state.selectedRowIds} api={api} readOnly={state.readOnly} focus={focus} t={t} />}
    </>
  );
}
