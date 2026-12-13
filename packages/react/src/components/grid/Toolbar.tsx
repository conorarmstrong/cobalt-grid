import React from 'react';
import type { CobaltGridApi } from '../CobaltGrid.js';
import { Icon } from './icons.js';
import { ClearButton } from './ClearButton.js';
import type { Translate } from './locale.js';

/** The built-in parts of the toolbar. `fill` is the gap that pushes what follows it to the far end. */
export type ToolbarKey =
  | 'search'
  | 'ask'
  | 'clearFilters'
  | 'fill'
  | 'undo'
  | 'redo'
  | 'pivot'
  | 'chart'
  | 'calc'
  | 'density'
  | 'columns'
  | 'export'
  | 'fullScreen'
  | 'extras';

/** The built-in parts of the status bar. */
export type StatusBarKey = 'rows' | 'stats' | 'pager' | 'zoom';

/** What a custom toolbar or status bar item is told when it draws. */
export interface BarItemParams<T = Record<string, unknown>> {
  api: CobaltGridApi<T>;
}

/** An item of your own, drawn where it sits in the list. */
export interface CustomBarItem<T = Record<string, unknown>> {
  key: string;
  render: (params: BarItemParams<T>) => React.ReactNode;
}

export type ToolbarItem<T = Record<string, unknown>> = ToolbarKey | CustomBarItem<T>;
export type StatusBarItem<T = Record<string, unknown>> = StatusBarKey | CustomBarItem<T>;

/** The toolbar as it was before `toolbarItems`. Full screen is added only when `enableFullScreen` is on. */
export function defaultToolbarItems(fullScreen: boolean, ask = false): ToolbarKey[] {
  const items: ToolbarKey[] = ['search', ...(ask ? (['ask'] as const) : []), 'clearFilters', 'fill', 'undo', 'redo', 'pivot', 'chart', 'calc', 'density', 'columns', 'export'];
  if (fullScreen) items.push('fullScreen');
  items.push('extras');
  return items;
}

export const DEFAULT_STATUS_BAR_ITEMS: StatusBarKey[] = ['rows', 'stats', 'pager', 'zoom'];

export interface ToolbarProps<T> {
  items: ToolbarItem<T>[];
  api: CobaltGridApi<T>;
  t: Translate;
  searchText: string;
  onSearch: (text: string) => void;
  filterCount: number;
  /** Clears the filters through the grid's own controls, so `onBeforeAction` is asked. Falls back to the engine. */
  onClearFilters?: () => void;
  /** The switch between the pivot and the normal view, or `null` without `enablePivotSwitch` or a value column */
  pivot?: { on: boolean; toggle: () => void } | null;
  /** Opens the form that adds a calculated column, or `null` without `enableCalculatedColumns` */
  calc?: ((button: HTMLElement) => void) | null;
  /** The density button, or `null` without `showDensityToggle` */
  density?: { label: string; next: () => void } | null;
  /** The chart button, or `null` without `enableCharts` */
  chart: { open: boolean; toggle: () => void } | null;
  openMenu: (kind: 'columns' | 'export', button: HTMLElement) => void;
  fullScreen: { on: boolean; toggle: () => void } | null;
  extras: React.ReactNode;
  /** The plain-language filter box, from the lazy `ai` part. Null until it has loaded. */
  ask?: React.ReactNode;
  /** The microphone in the search box, from the lazy `ai` part */
  searchVoice?: React.ReactNode;
}

/**
 * The bar above the grid. The items before `fill` sit in the first group and the rest in the second, which
 * is the layout the grid has always had. Without `fill` all the items share one group.
 */
export function Toolbar<T>(p: ToolbarProps<T>) {
  const { t } = p;
  const draw = (item: ToolbarItem<T>): React.ReactNode => {
    if (typeof item === 'object') return item.render({ api: p.api });
    switch (item) {
      case 'search':
        return (
          <label className="cg-search">
            <Icon name="search" />
            <input
              type="search"
              className="cg-search-input"
              placeholder={t('searchPlaceholder')}
              aria-label={t('searchPlaceholder')}
              value={p.searchText}
              onChange={(e) => p.onSearch(e.target.value)}
            />
            <ClearButton show={p.searchText !== ''} t={t} onClear={() => p.onSearch('')} />
            {p.searchVoice}
          </label>
        );
      case 'ask':
        return p.ask ?? null;
      case 'clearFilters':
        return (
          p.filterCount > 0 && (
            <button type="button" className="cg-btn cg-btn-chip" onClick={() => (p.onClearFilters ?? (() => p.api.engine.clearFilters()))()}>
              <Icon name="filter" size={12} />
              {t('clearFilters')}
              <span className="cg-count">{p.filterCount}</span>
            </button>
          )
        );
      case 'undo':
      case 'redo': {
        const undo = item === 'undo';
        return (
          <button type="button" className="cg-btn cg-btn-icon" disabled={!p.api[undo ? 'canUndo' : 'canRedo']} onClick={p.api[undo ? 'undo' : 'redo']} title={t(item)} aria-label={t(item)}>
            <Icon name={item} />
          </button>
        );
      }
      case 'pivot':
        return (
          p.pivot && (
            <button type="button" className={`cg-btn${p.pivot.on ? ' cg-btn-primary' : ''}`} aria-pressed={p.pivot.on} onClick={p.pivot.toggle}>
              {t('pivot')}
            </button>
          )
        );
      case 'calc': {
        const open = p.calc;
        return (
          open && (
            <button type="button" className="cg-btn" aria-haspopup="dialog" onClick={(e) => open(e.currentTarget)}>
              <Icon name="plus" />
              {t('calcColumnAdd')}
            </button>
          )
        );
      }
      case 'density':
        return (
          p.density && (
            <button type="button" className="cg-btn" title={t('density')} onClick={p.density.next}>
              {p.density.label}
            </button>
          )
        );
      case 'chart':
        return (
          p.chart && (
            <button type="button" className={`cg-btn${p.chart.open ? ' cg-btn-primary' : ''}`} aria-pressed={p.chart.open} onClick={p.chart.toggle}>
              <Icon name="chart" />
              {t('chart')}
            </button>
          )
        );
      case 'columns':
        return (
          <button type="button" className="cg-btn" aria-haspopup="dialog" onClick={(e) => p.openMenu('columns', e.currentTarget)}>
            <Icon name="columns" />
            {t('columns')}
            <span className="cg-count">
              {p.api.state.visibleColumns.length}/{p.api.state.columns.length}
            </span>
          </button>
        );
      case 'export':
        return (
          <button type="button" className="cg-btn" aria-haspopup="menu" onClick={(e) => p.openMenu('export', e.currentTarget)}>
            <Icon name="download" />
            {t('export')}
          </button>
        );
      case 'fullScreen':
        return (
          p.fullScreen && (
            <button
             
              type="button"
              className="cg-btn cg-btn-icon"
              aria-pressed={p.fullScreen.on}
              onClick={p.fullScreen.toggle}
              title={p.fullScreen.on ? t('exitFullScreen') : t('fullScreen')}
              aria-label={p.fullScreen.on ? t('exitFullScreen') : t('fullScreen')}
            >
              <Icon name={p.fullScreen.on ? 'collapse' : 'expand'} />
            </button>
          )
        );
      case 'extras':
        return p.extras;
      default:
        return null;
    }
  };

  const fillAt = p.items.indexOf('fill');
  const groups = fillAt < 0 ? [p.items] : [p.items.slice(0, fillAt), p.items.slice(fillAt + 1)];
  return (
    <div className="cg-toolbar" role="toolbar" aria-label={t('toolbarLabel')}>
      {groups.map((group, i) => (
        <div key={i} className="cg-toolbar-group">
          {group.map((item) => (
            <React.Fragment key={typeof item === 'object' ? item.key : item}>{draw(item)}</React.Fragment>
          ))}
        </div>
      ))}
    </div>
  );
}
