import { useMemo, useState } from 'react';
import { type ColumnDef, type GridEngine } from '@cobalt-grid/core';
import { useEngineState } from '../../hooks/useEngineState.js';
import { filterSummary as summary } from './filterOps.js';
import { FilterExpressionBox, SavedFilters, type SavedFiltersOptions } from './filterTools.js';
import { FilterPanel } from './Menus.js';
import { SearchBox } from './columnPanelParts.js';
import { createTranslator, type LocalePack, type LocaleCode, useLocaleText } from './locale.js';

export interface FiltersPanelProps<T> {
  /** The engine whose filters are shown and edited. */
  engine: GridEngine<T>;
  /** Words for the labels, as the grid's `localeText`. */
  localeText?: LocalePack | LocaleCode;
  /** BCP 47 locale for numbers and dates. */
  locale?: string;
  className?: string;
  /** Shows the list of saved filters above the columns. `true` keeps them in memory. Default off. */
  savedFilters?: boolean | SavedFiltersOptions;
  /** Shows the box for a filter typed as an expression above the columns. Default off. */
  expression?: boolean;
}

const offered = <T,>(c: ColumnDef<T>) => c.filterable !== false && c.dataType !== 'sparkline' && c.dataType !== 'actions';

/**
 * Every filterable column with its filter editor, in one panel. A column's editor opens under its
 * name. Filters that are set show beside the names and can be removed. It is driven by `engine`,
 * so it can sit anywhere, such as in a side bar.
 */
export function FiltersPanel<T>({ engine, localeText, locale, className, savedFilters, expression }: FiltersPanelProps<T>) {
  const pack = useLocaleText(localeText);
  const t = useMemo(() => createTranslator(pack), [pack]);
  const state = useEngineState(engine);
  const [open, setOpen] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const needle = search.trim().toLowerCase();
  const columns = state.columns.filter((c) => offered(c) && (!needle || c.title.toLowerCase().includes(needle)));
  const active = state.filters.length > 0 || (state.compoundFilter?.conditions.length ?? 0) > 0 || state.quickSearch !== '';

  return (
    <div className={`cg-filters-panel${className ? ` ${className}` : ''}`} role="region" aria-label={t('filter')}>
      {savedFilters && <SavedFilters engine={engine} localeText={localeText} {...(savedFilters === true ? {} : savedFilters)} />}
      {expression && <FilterExpressionBox engine={engine} localeText={localeText} />}
      <SearchBox value={state.quickSearch} onChange={(v) => engine.setQuickSearch(v)} label="searchPlaceholder" t={t} />
      <SearchBox value={search} onChange={setSearch} label="searchColumns" t={t} />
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
