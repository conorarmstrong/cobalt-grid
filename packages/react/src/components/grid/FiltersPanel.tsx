import { useMemo, useState } from 'react';
import { filterConditions, type ColumnDef, type ColumnFilter, type GridEngine } from '@cobalt-grid/core';
import { filterToText } from '@cobalt-grid/core/internal';
import { useEngineState } from '../../hooks/useEngineState.js';
import { FilterPanel } from './Menus.js';
import { ClearButton } from './ClearButton.js';
import { createTranslator, type LocaleText } from './locale.js';

export interface FiltersPanelProps<T> {
  /** The engine whose filters are shown and edited. */
  engine: GridEngine<T>;
  /** Words for the labels, as the grid's `localeText`. */
  localeText?: Partial<LocaleText>;
  /** BCP 47 locale for numbers and dates. */
  locale?: string;
  className?: string;
}

const offered = <T,>(c: ColumnDef<T>) => c.filterable !== false && c.dataType !== 'sparkline' && c.dataType !== 'actions';

/** One line that says what a column's filter does. */
function summary<T>(filters: ColumnFilter[], col: ColumnDef<T>): string {
  return filters
    .map((f) => {
      if (f.operator === 'in' || f.operator === 'notIn') {
        const n = Array.isArray(f.value) ? f.value.length : 1;
        return `${f.operator === 'in' ? '' : '≠ '}${n}`;
      }
      return (filterConditions(f) ?? [f]).map((c) => filterToText({ ...c, colKey: f.colKey }, col) || String(c.operator)).join(f.extraLogic === 'OR' ? ' | ' : ' & ');
    })
    .join(' & ');
}

/**
 * Every filterable column with its filter editor, in one panel. A column's editor opens under its
 * name. Filters that are set show beside the names and can be removed. It is driven by `engine`,
 * so it can sit anywhere, such as in a side bar.
 */
export function FiltersPanel<T>({ engine, localeText, locale, className }: FiltersPanelProps<T>) {
  const t = useMemo(() => createTranslator(localeText), [localeText]);
  const state = useEngineState(engine);
  const [open, setOpen] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const needle = search.trim().toLowerCase();
  const columns = state.columns.filter((c) => offered(c) && (!needle || c.title.toLowerCase().includes(needle)));
  const active = state.filters.length > 0 || (state.compoundFilter?.conditions.length ?? 0) > 0 || state.quickSearch !== '';

  return (
    <div className={`cg-filters-panel${className ? ` ${className}` : ''}`} role="region" aria-label={t('filter')}>
      <span className="cg-clearable">
        <input
          className="cg-input"
          type="search"
          value={state.quickSearch}
          placeholder={t('searchPlaceholder')}
          aria-label={t('searchPlaceholder')}
          onChange={(e) => engine.setQuickSearch(e.target.value)}
        />
        <ClearButton show={state.quickSearch !== ''} t={t} onClear={() => engine.setQuickSearch('')} />
      </span>
      <span className="cg-clearable">
        <input
          className="cg-input"
          type="search"
          value={search}
          placeholder={t('searchColumns')}
          aria-label={t('searchColumns')}
          onChange={(e) => setSearch(e.target.value)}
        />
        <ClearButton show={search !== ''} t={t} onClear={() => setSearch('')} />
      </span>
      <div className="cg-filters-list">
        {columns.map((col) => {
          const mine = state.filters.filter((f) => f.colKey === col.key);
          const isOpen = open === col.key;
          const panelId = `cg-filters-${col.key.replace(/[^A-Za-z0-9_-]/g, '_')}`;
          return (
            <div key={col.key} className="cg-filters-item">
              <div className="cg-filters-row">
                <button
                  type="button"
                  className="cg-filters-toggle"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => setOpen(isOpen ? null : col.key)}
                >
                  <span className="cg-filters-caret" aria-hidden="true">
                    {isOpen ? '▾' : '▸'}
                  </span>
                  <span className="cg-filters-title">{col.title}</span>
                  {mine.length > 0 && <span className="cg-filters-summary cg-muted">{summary(mine, col)}</span>}
                </button>
                {mine.length > 0 && (
                  <button
                    type="button"
                    className="cg-btn cg-btn-ghost"
                    aria-label={t('filterRemove', { column: col.title })}
                    title={t('filterRemove', { column: col.title })}
                    onClick={() => engine.setColumnFilter(null, col.key)}
                  >
                    ×
                  </button>
                )}
              </div>
              {isOpen && (
                <div id={panelId} className="cg-filters-body">
                  <FilterPanel column={col} engine={engine} state={state} t={t} locale={locale} onClose={() => setOpen(null)} />
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="cg-filter-actions" aria-live="polite">
        {!active && <span className="cg-filter-note">{t('filtersPanelNone')}</span>}
        <button type="button" className="cg-btn" disabled={!active} onClick={() => engine.clearFilters()}>
          {t('clearFilters')}
        </button>
      </div>
    </div>
  );
}
