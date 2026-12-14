import React, { useMemo, useState } from 'react';
import type { ColumnDef, GridEngine, GridState } from '@cobalt-grid/core';
import { canHideColumn } from '@cobalt-grid/core/internal';
import { orderedColumns, searchColumns } from '@cobalt-grid/core/internal/side-bar';
import { ClearButton } from './ClearButton.js';
import type { LocaleKey, Translate } from './locale.js';

/** The search box that panels put above a list, with a button that empties it. */
export function SearchBox({ value, onChange, label, t }: { value: string; onChange: (v: string) => void; label: LocaleKey; t: Translate }) {
  return (
    <span className="cg-clearable">
      <input
        className="cg-input"
        type="search"
        value={value}
        placeholder={t(label)}
        aria-label={t(label)}
        onChange={(e) => onChange(e.target.value)}
      />
      <ClearButton show={value !== ''} t={t} onClear={() => onChange('')} />
    </span>
  );
}

/** The columns in their shown order, and the ones whose title has the search text. */
export function useColumnSearch<T>(state: GridState<T>) {
  const [search, setSearch] = useState('');
  const ordered = useMemo(() => orderedColumns(state.columns, state.columnOrder), [state.columns, state.columnOrder]);
  return { search, setSearch, shown: searchColumns(ordered, search) };
}

/** The buttons that show or hide every column in the list. The first column always stays. */
export function ShowHideAll<T>({ engine, shown, t }: { engine: GridEngine<T>; shown: ColumnDef<T>[]; t: Translate }) {
  return (
    <div className="cg-columns-actions">
      <button type="button" className="cg-btn cg-btn-ghost" onClick={() => engine.setColumnsHidden(shown.filter(canHideColumn).map((c) => c.key), false)}>
        {t('showAll')}
      </button>
      <button type="button" className="cg-btn cg-btn-ghost" onClick={() => engine.setColumnsHidden(shown.slice(1).filter(canHideColumn).map((c) => c.key), true)}>
        {t('hideAll')}
      </button>
    </div>
  );
}
