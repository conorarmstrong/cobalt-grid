'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { PIVOT_DATE_PARTS, pivotDateKey, type AggregationFnName, type ColumnDef, type GridEngine, type PivotConfig, type PivotDatePart } from '@cobalt-grid/core';
import { themeClassFor, type CobaltGridThemeSetting } from './autoTheme.js';
import { Icon } from './grid/icons.js';
import { createTranslator, type LocaleKey, type LocalePack, type LocaleCode, useLocaleText } from './grid/locale.js';
import { PivotExportButton, PivotFilterValues, PivotLayouts, PivotOptions } from './PivotPanelParts.js';

export { PivotRecordsDialogView, type PivotRecordsDialogProps } from './PivotRecordsDialogView.js';
export { PivotTreeMapView, type PivotTreeMapProps } from './PivotTreeMapView.js';

export interface PivotPanelProps<T = Record<string, unknown>> {
  /** The engine of the grid, from `onGridReady` or `apiRef.current.engine` */
  engine: GridEngine<T>;
  /** Reword or translate the panel. The same object the grid takes. */
  localeText?: LocalePack | LocaleCode;
  /** The theme of the grid. Default `'obsidian'`, as the grid. */
  theme?: CobaltGridThemeSetting;
  /** Text direction. Default is that of the page. */
  dir?: 'ltr' | 'rtl';
  className?: string;
  style?: React.CSSProperties;
}

type Area = 'rows' | 'columns' | 'values' | 'filters';
const AREAS: Area[] = ['rows', 'columns', 'values', 'filters'];
const AREA_TITLE: Record<Area, LocaleKey> = { rows: 'pivotRowGroups', columns: 'pivotColumnLabels', values: 'pivotValues', filters: 'pivotFilters' };
const DATE_TYPES = new Set(['date', 'datetime']);
const partTitle = (part: PivotDatePart): string => part[0].toUpperCase() + part.slice(1);
const AGGS: Array<[AggregationFnName, LocaleKey]> = [
  ['sum', 'sum'],
  ['avg', 'avg'],
  ['min', 'min'],
  ['max', 'max'],
  ['count', 'count'],
  ['first', 'pivotAggFirst'],
  ['last', 'pivotAggLast'],
  ['distinctCount', 'pivotAggDistinct'],
];
const NUMERIC = new Set(['number', 'currency', 'percent', 'progress', 'rating']);
const DRAG_TYPE = 'application/x-cobalt-pivot-field';

function areaOf(pivot: PivotConfig, key: string): Area | null {
  if (pivot.rowGroupColumns.includes(key)) return 'rows';
  if (pivot.pivotColumns.includes(key)) return 'columns';
  if (pivot.valueColumns.some((v) => v.colKey === key)) return 'values';
  if (pivot.filterColumns?.includes(key)) return 'filters';
  return null;
}

/**
 * Chooses which fields make a pivot: a switch for the pivot view, a list of every field with an
 * area to put it in, and the three areas with their order and the function of each value. Fields
 * can be dragged between areas, or moved with the lists and buttons.
 */
export function PivotPanelView<T = Record<string, unknown>>({
  engine,
  localeText,
  theme = 'obsidian',
  dir,
  className,
  style,
}: PivotPanelProps<T>) {
  const pack = useLocaleText(localeText);
  const t = useMemo(() => createTranslator(pack), [pack]);
  const [state, setState] = useState(() => engine.getState());
  useEffect(() => {
    setState((prev) => (prev === engine.getState() ? prev : engine.getState()));
    return engine.subscribe((next) => setState(next));
  }, [engine]);
  const uid = useId();
  const [announcement, setAnnouncement] = useState('');
  const [overArea, setOverArea] = useState<Area | null>(null);
  const dragKey = useRef<string | null>(null);

  const pivot = state.pivot;
  // The fields: every column that may be pivoted, and the parts of each date column
  const columns = useMemo(() => {
    const out: ColumnDef<T>[] = [];
    for (const c of state.columns) {
      if (c.pivotable === false) continue;
      out.push(c);
      if (DATE_TYPES.has(c.dataType ?? '')) {
        for (const part of PIVOT_DATE_PARTS) out.push({ key: pivotDateKey(c.key, part), title: `${c.title} (${partTitle(part)})` });
      }
    }
    return out;
  }, [state.columns]);
  const byKey = useMemo(() => new Map(columns.map((c) => [c.key, c] as const)), [columns]);
  const titleOf = (key: string): string => byKey.get(key)?.title ?? key;
  const areaName = (area: Area): string => t(AREA_TITLE[area]);

  const keysOf = (area: Area): string[] =>
    area === 'rows'
      ? pivot.rowGroupColumns
      : area === 'columns'
        ? pivot.pivotColumns
        : area === 'filters'
          ? (pivot.filterColumns ?? [])
          : pivot.valueColumns.map((v) => v.colKey);

  const defaultAgg = (col: ColumnDef<T> | undefined): AggregationFnName =>
    col?.dataType && NUMERIC.has(col.dataType) ? 'sum' : 'count';

  /** Put a field in an area, at `index` or last, leaving every other area. Null takes it out. */
  const move = (key: string, to: Area | null, index?: number): void => {
    const current = engine.getState().pivot;
    const rowGroupColumns = current.rowGroupColumns.filter((k) => k !== key);
    const pivotColumns = current.pivotColumns.filter((k) => k !== key);
    const kept = current.valueColumns.find((v) => v.colKey === key);
    const valueColumns = current.valueColumns.filter((v) => v.colKey !== key);
    const insert = <V,>(list: V[], item: V): void => {
      list.splice(index === undefined ? list.length : Math.max(0, Math.min(index, list.length)), 0, item);
    };
    const filterColumns = (current.filterColumns ?? []).filter((k) => k !== key);
    if (to === 'rows') insert(rowGroupColumns, key);
    else if (to === 'columns') insert(pivotColumns, key);
    else if (to === 'values') insert(valueColumns, kept ?? { colKey: key, aggFunc: defaultAgg(byKey.get(key)) });
    else if (to === 'filters') insert(filterColumns, key);
    // A filter on a field that is not used any more would only confuse a later pivot
    const filters = to === null && current.filters ? current.filters.filter((f) => f.colKey !== key) : current.filters;
    engine.setPivot({ rowGroupColumns, pivotColumns, valueColumns, filterColumns: filterColumns.length > 0 ? filterColumns : undefined, filters });
    setAnnouncement(to ? t('announcePivotMoved', { field: titleOf(key), area: areaName(to) }) : '');
  };

  const shift = (area: Area, key: string, by: -1 | 1): void => {
    const at = keysOf(area).indexOf(key);
    const to = at + by;
    if (at < 0 || to < 0 || to >= keysOf(area).length) return;
    move(key, area, to);
    // The button stays where the field went, so a keyboard user can keep moving it
    requestAnimationFrame(() => document.getElementById(`${uid}-${area}-${key}-${by === -1 ? 'up' : 'down'}`)?.focus());
  };

  const setAgg = (key: string, aggFunc: AggregationFnName): void => {
    const current = engine.getState().pivot;
    engine.setPivot({ valueColumns: current.valueColumns.map((v) => (v.colKey === key ? { ...v, aggFunc } : v)) });
  };

  const onDrop = (area: Area, index?: number) => (e: React.DragEvent) => {
    const key = dragKey.current ?? e.dataTransfer.getData(DRAG_TYPE);
    dragKey.current = null;
    setOverArea(null);
    if (!key || !byKey.has(key)) return;
    e.preventDefault();
    e.stopPropagation();
    move(key, area, index);
  };
  const dragProps = (key: string) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      dragKey.current = key;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData(DRAG_TYPE, key);
      e.dataTransfer.setData('text/plain', titleOf(key));
    },
    onDragEnd: () => {
      dragKey.current = null;
      setOverArea(null);
    },
  });

  const themeClass = themeClassFor(theme);
  return (
    <section
      className={`cg-vars cg-pivot-panel ${themeClass}${className ? ` ${className}` : ''}`}
      style={style}
      dir={dir}
      aria-label={t('pivotPanelLabel')}
      data-theme={typeof theme === 'string' && theme !== 'auto' ? theme : 'auto'}
    >
      <label className="cg-pivot-switch">
        <input
          type="checkbox"
          role="switch"
          checked={pivot.enabled}
          onChange={(e) => engine.setPivot({ enabled: e.target.checked })}
        />
        <span>{t('pivot')}</span>
      </label>
      {pivot.valueColumns.length === 0 && <p className="cg-pivot-hint">{t('pivotNeedsValue')}</p>}
      <PivotOptions engine={engine} state={state} t={t} />

      <h3 className="cg-pivot-title" id={`${uid}-fields`}>
        {t('pivotFields')}
      </h3>
      <ul className="cg-pivot-list" aria-labelledby={`${uid}-fields`}>
        {columns.map((col) => (
          <li key={col.key} className="cg-pivot-field" {...dragProps(col.key)}>
            <span className="cg-pivot-grip" aria-hidden="true">
              <Icon name="grip" size={12} />
            </span>
            <span className="cg-pivot-name">{col.title}</span>
            <select
              className="cg-pivot-select"
              aria-label={t('pivotAreaFor', { field: col.title })}
              value={areaOf(pivot, col.key) ?? ''}
              onChange={(e) => move(col.key, (e.target.value || null) as Area | null)}
            >
              <option value="">{t('pivotAreaNone')}</option>
              {AREAS.map((a) => (
                <option key={a} value={a}>
                  {areaName(a)}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>

      {AREAS.map((area) => {
        const keys = keysOf(area);
        return (
          <div
            key={area}
            className={`cg-pivot-area${overArea === area ? ' cg-pivot-area-over' : ''}`}
            role="group"
            aria-labelledby={`${uid}-${area}`}
            onDragOver={(e) => {
              if (!dragKey.current) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (overArea !== area) setOverArea(area);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOverArea((a) => (a === area ? null : a));
            }}
            onDrop={onDrop(area)}
          >
            <h3 className="cg-pivot-title" id={`${uid}-${area}`}>
              {areaName(area)}
            </h3>
            {keys.length === 0 ? (
              <p className="cg-pivot-empty">{t('pivotEmptyArea')}</p>
            ) : (
              <ul className="cg-pivot-list">
                {keys.map((key, i) => (
                  <li key={key} className="cg-pivot-field" style={area === 'filters' ? { flexWrap: 'wrap' } : undefined} {...dragProps(key)} onDrop={onDrop(area, i)}>
                    <span className="cg-pivot-grip" aria-hidden="true">
                      <Icon name="grip" size={12} />
                    </span>
                    <span className="cg-pivot-name">{titleOf(key)}</span>
                    {area === 'filters' && <PivotFilterValues engine={engine} state={state} fieldKey={key} title={titleOf(key)} t={t} />}
                    {area === 'values' && (
                      <select
                        className="cg-pivot-select"
                        aria-label={t('pivotFunctionFor', { field: titleOf(key) })}
                        value={pivot.valueColumns.find((v) => v.colKey === key)?.aggFunc}
                        onChange={(e) => setAgg(key, e.target.value as AggregationFnName)}
                      >
                        {AGGS.map(([fn, label]) => (
                          <option key={fn} value={fn}>
                            {t(label)}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="button"
                      id={`${uid}-${area}-${key}-up`}
                      className="cg-btn cg-btn-icon"
                      disabled={i === 0}
                      aria-label={t('pivotMoveUp', { field: titleOf(key) })}
                      title={t('pivotMoveUp', { field: titleOf(key) })}
                      onClick={() => shift(area, key, -1)}
                    >
                      <Icon name="sortAsc" size={12} />
                    </button>
                    <button
                      type="button"
                      id={`${uid}-${area}-${key}-down`}
                      className="cg-btn cg-btn-icon"
                      disabled={i === keys.length - 1}
                      aria-label={t('pivotMoveDown', { field: titleOf(key) })}
                      title={t('pivotMoveDown', { field: titleOf(key) })}
                      onClick={() => shift(area, key, 1)}
                    >
                      <Icon name="sortDesc" size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
      <PivotLayouts engine={engine} t={t} onMessage={setAnnouncement} />
      <PivotExportButton engine={engine} t={t} onMessage={setAnnouncement} />
      <div className="cg-sr-only" role="status" aria-live="polite">
        {announcement}
      </div>
    </section>
  );
}
