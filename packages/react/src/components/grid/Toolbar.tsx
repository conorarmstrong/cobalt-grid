import React from 'react';
import type { CobaltGridApi } from '../CobaltGrid.js';
import { Icon } from './icons.js';
import type { Translate } from './locale.js';

/** The built-in parts of the toolbar. `fill` is the gap that pushes what follows it to the far end. */
export type ToolbarKey =
  | 'search'
  | 'clearFilters'
  | 'fill'
  | 'undo'
  | 'redo'
  | 'chart'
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
export function defaultToolbarItems(fullScreen: boolean): ToolbarKey[] {
  const items: ToolbarKey[] = ['search', 'clearFilters', 'fill', 'undo', 'redo', 'chart', 'columns', 'export'];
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
  onClearFilters: () => void;
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
  enableCharts: boolean;
  chartOpen: boolean;
  onToggleChart: () => void;
  columnCount: { shown: number; total: number };
  openMenu: (kind: 'columns' | 'export', button: HTMLElement) => void;
  fullScreen: { on: boolean; toggle: () => void } | null;
  extras: React.ReactNode;
}

/**
 * The bar above the grid. The items before `fill` sit in the first group and the rest in the second, which
 * is the layout the grid has always had. Without `fill` all the items share one group.
 */
export function Toolbar<T>(p: ToolbarProps<T>) {
  const { t } = p;
  const draw = (item: ToolbarItem<T>): React.ReactNode => {
    if (typeof item === 'object') return <React.Fragment key={item.key}>{item.render({ api: p.api })}</React.Fragment>;
    switch (item) {
      case 'search':
        return (
          <label key={item} className="cg-search">
            <Icon name="search" />
            <input
              type="search"
              className="cg-search-input"
              placeholder={t('searchPlaceholder')}
              aria-label={t('searchPlaceholder')}
              value={p.searchText}
              onChange={(e) => p.onSearch(e.target.value)}
            />
          </label>
        );
      case 'clearFilters':
        return (
          p.filterCount > 0 && (
            <button key={item} type="button" className="cg-btn cg-btn-chip" onClick={p.onClearFilters}>
              <Icon name="filter" size={12} />
              {t('clearFilters')}
              <span className="cg-count">{p.filterCount}</span>
            </button>
          )
        );
      case 'undo':
        return (
          <button key={item} type="button" className="cg-btn cg-btn-icon" disabled={!p.canUndo} onClick={p.undo} title={t('undo')} aria-label={t('undo')}>
            <Icon name="undo" />
          </button>
        );
      case 'redo':
        return (
          <button key={item} type="button" className="cg-btn cg-btn-icon" disabled={!p.canRedo} onClick={p.redo} title={t('redo')} aria-label={t('redo')}>
            <Icon name="redo" />
          </button>
        );
      case 'chart':
        return (
          p.enableCharts && (
            <button key={item} type="button" className={`cg-btn${p.chartOpen ? ' cg-btn-primary' : ''}`} aria-pressed={p.chartOpen} onClick={p.onToggleChart}>
              <Icon name="chart" />
              {t('chart')}
            </button>
          )
        );
      case 'columns':
        return (
          <button key={item} type="button" className="cg-btn" aria-haspopup="dialog" onClick={(e) => p.openMenu('columns', e.currentTarget)}>
            <Icon name="columns" />
            {t('columns')}
            <span className="cg-count">
              {p.columnCount.shown}/{p.columnCount.total}
            </span>
          </button>
        );
      case 'export':
        return (
          <button key={item} type="button" className="cg-btn" aria-haspopup="menu" onClick={(e) => p.openMenu('export', e.currentTarget)}>
            <Icon name="download" />
            {t('export')}
          </button>
        );
      case 'fullScreen':
        return (
          p.fullScreen && (
            <button
              key={item}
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
        return <React.Fragment key={item}>{p.extras}</React.Fragment>;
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
          {group.map(draw)}
        </div>
      ))}
    </div>
  );
}
