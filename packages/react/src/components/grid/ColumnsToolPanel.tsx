import React, { useMemo, useRef, useState } from 'react';
import type { AggregationFnName, ColumnDef, ColumnKey } from '@cobalt-grid/core';
import { canGroupColumn, canHideColumn } from '@cobalt-grid/core/internal';
import { COLUMN_DRAG_MIME } from './Header.js';
import { Icon } from './icons.js';
import type { LocaleKey } from './locale.js';
import { ClearButton } from './ClearButton.js';
import type { SideBarPanelParams } from './panelTypes.js';

const AGG_NAMES: Array<[AggregationFnName, LocaleKey]> = [
  ['sum', 'sum'],
  ['avg', 'avg'],
  ['min', 'min'],
  ['max', 'max'],
  ['count', 'count'],
  ['first', 'panelAggFirst'],
  ['last', 'panelAggLast'],
  ['distinctCount', 'panelAggDistinctCount'],
];

const NUMERIC = new Set(['number', 'currency', 'percent', 'bigint']);

interface AreaProps {
  title: string;
  hint: string;
  keys: ColumnKey[];
  titleOf: (key: ColumnKey) => string;
  removeLabel: string;
  onRemove: (key: ColumnKey) => void;
  onDropKey: (key: ColumnKey) => void;
  extra?: (key: ColumnKey) => React.ReactNode;
}

/** A place columns are dropped into, as chips. Each chip has a button, so the mouse is not required. */
function Area({ title, hint, keys, titleOf, removeLabel, onRemove, onDropKey, extra }: AreaProps) {
  const [over, setOver] = useState(false);
  return (
    <div
      className={`cg-area${over ? ' cg-area-over' : ''}`}
      role="group"
      aria-label={title}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(COLUMN_DRAG_MIME)) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const key = e.dataTransfer.getData(COLUMN_DRAG_MIME);
        if (key) onDropKey(key);
      }}
    >
      <div className="cg-area-title">{title}</div>
      {keys.length === 0 ? (
        <span className="cg-muted cg-area-hint">{hint}</span>
      ) : (
        <ul className="cg-area-list">
          {keys.map((key) => (
            <li key={key} className="cg-chip">
              {titleOf(key)}
              {extra?.(key)}
              <button type="button" className="cg-chip-remove" aria-label={`${removeLabel}: ${titleOf(key)}`} onClick={() => onRemove(key)}>
                <Icon name="close" size={10} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * The columns panel of the side bar: a list to show, hide and reorder columns, and areas to group rows and, in
 * pivot mode, to choose values and column labels.
 */
export function ColumnsToolPanel<T>({ engine, state, t }: SideBarPanelParams<T>) {
  const [search, setSearch] = useState('');
  const [over, setOver] = useState<{ key: ColumnKey; side: 'before' | 'after' } | null>(null);
  const dragging = useRef<ColumnKey | null>(null);
  const pivotOn = state.pivot.enabled;

  const ordered = useMemo(() => {
    const byKey = new Map(state.columns.map((c) => [c.key, c] as const));
    const out: ColumnDef<T>[] = [];
    for (const key of state.columnOrder) {
      const col = byKey.get(key);
      if (col) {
        out.push(col);
        byKey.delete(key);
      }
    }
    for (const col of byKey.values()) out.push(col);
    return out;
  }, [state.columns, state.columnOrder]);
  const titles = useMemo(() => new Map(state.columns.map((c) => [c.key, c.title] as const)), [state.columns]);
  const titleOf = (key: ColumnKey) => titles.get(key) ?? key;

  const needle = search.trim().toLowerCase();
  const shown = needle ? ordered.filter((c) => c.title.toLowerCase().includes(needle)) : ordered;
  const keys = shown.map((c) => c.key);

  const groupKeys = pivotOn ? state.pivot.rowGroupColumns : state.grouping.columns;
  const setGroupKeys = (next: ColumnKey[]) =>
    pivotOn ? engine.setPivot({ rowGroupColumns: next }) : engine.setGrouping({ columns: next });
  const addGroup = (key: ColumnKey) => {
    const col = state.columns.find((c) => c.key === key);
    if (col && canGroupColumn(col) && !groupKeys.includes(key)) setGroupKeys([...groupKeys, key]);
  };
  const labelKeys = state.pivot.pivotColumns;
  const addLabel = (key: ColumnKey) => {
    if (titles.has(key) && !labelKeys.includes(key)) engine.setPivot({ pivotColumns: [...labelKeys, key] });
  };
  const values = state.pivot.valueColumns;
  const addValue = (key: ColumnKey) => {
    const col = state.columns.find((c) => c.key === key);
    if (!col || values.some((v) => v.colKey === key)) return;
    const aggFunc: AggregationFnName = NUMERIC.has(col.dataType ?? '') ? 'sum' : 'count';
    engine.setPivot({ valueColumns: [...values, { colKey: key, aggFunc }] });
  };
  const toggle = (on: boolean, add: (k: ColumnKey) => void, remove: (k: ColumnKey) => void, key: ColumnKey) => (on ? remove(key) : add(key));
  const removeGroup = (key: ColumnKey) => setGroupKeys(groupKeys.filter((k) => k !== key));
  const removeLabel = (key: ColumnKey) => engine.setPivot({ pivotColumns: labelKeys.filter((k) => k !== key) });
  const removeValue = (key: ColumnKey) => engine.setPivot({ valueColumns: values.filter((v) => v.colKey !== key) });

  const move = (key: ColumnKey, step: -1 | 1) => {
    const at = keys.indexOf(key);
    const neighbour = keys[at + step];
    if (neighbour && engine.canMoveColumn(key, neighbour, step < 0 ? 'before' : 'after')) engine.moveColumn(key, neighbour, step < 0 ? 'before' : 'after');
  };

  return (
    <div className="cg-columns-tool">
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
      <label className="cg-check-row">
        <input type="checkbox" className="cg-checkbox" checked={pivotOn} onChange={(e) => engine.setPivot({ enabled: e.target.checked })} />
        <span className="cg-check-label">{t('panelPivotMode')}</span>
      </label>
      <div className="cg-columns-actions">
        <button type="button" className="cg-btn cg-btn-ghost" onClick={() => engine.setColumnsHidden(shown.filter(canHideColumn).map((c) => c.key), false)}>
          {t('showAll')}
        </button>
        <button type="button" className="cg-btn cg-btn-ghost" onClick={() => engine.setColumnsHidden(shown.slice(1).filter(canHideColumn).map((c) => c.key), true)}>
          {t('hideAll')}
        </button>
      </div>
      <ul className="cg-check-list cg-tool-list">
        {shown.map((col, i) => {
          const isGroup = groupKeys.includes(col.key);
          const isValue = values.some((v) => v.colKey === col.key);
          const isLabel = labelKeys.includes(col.key);
          return (
            <li
              key={col.key}
              className={`cg-check-row cg-tool-row${over?.key === col.key ? ` cg-tool-row-${over.side}` : ''}`}
              draggable
              onDragStart={(e) => {
                dragging.current = col.key;
                e.dataTransfer.effectAllowed = 'copyMove';
                e.dataTransfer.setData(COLUMN_DRAG_MIME, col.key);
                e.dataTransfer.setData('text/plain', col.title);
              }}
              onDragEnd={() => {
                dragging.current = null;
                setOver(null);
              }}
              onDragOver={(e) => {
                const from = dragging.current;
                if (!from || from === col.key) return;
                e.preventDefault();
                const r = e.currentTarget.getBoundingClientRect();
                const side = e.clientY < r.top + r.height / 2 ? 'before' : 'after';
                if (over?.key !== col.key || over.side !== side) setOver({ key: col.key, side });
              }}
              onDragLeave={() => setOver((o) => (o?.key === col.key ? null : o))}
              onDrop={(e) => {
                const from = dragging.current;
                if (!from || from === col.key) return;
                e.preventDefault();
                e.stopPropagation();
                const side = over?.key === col.key ? over.side : 'before';
                if (engine.canMoveColumn(from, col.key, side)) engine.moveColumn(from, col.key, side);
                dragging.current = null;
                setOver(null);
              }}
            >
              <span className="cg-tool-grip cg-muted" aria-hidden="true">
                <Icon name="grip" size={12} />
              </span>
              <input
                type="checkbox"
                className="cg-checkbox"
                aria-label={col.title}
                checked={!state.hiddenColumns.has(col.key)}
                disabled={!canHideColumn(col)}
                onChange={(e) => engine.setColumnHidden(col.key, !e.target.checked)}
              />
              <span className="cg-check-label">{col.title}</span>
              <span className="cg-tool-actions">
                <button type="button" className="cg-btn cg-btn-icon cg-btn-sm" disabled={i === 0 || !engine.canMoveColumn(col.key, shown[i - 1]!.key, 'before')} title={t('panelMoveUp')} aria-label={`${t('panelMoveUp')}: ${col.title}`} onClick={() => move(col.key, -1)}>
                  <Icon name="chevronDown" size={12} className="cg-flip" />
                </button>
                <button type="button" className="cg-btn cg-btn-icon cg-btn-sm" disabled={i === shown.length - 1 || !engine.canMoveColumn(col.key, shown[i + 1]!.key, 'after')} title={t('panelMoveDown')} aria-label={`${t('panelMoveDown')}: ${col.title}`} onClick={() => move(col.key, 1)}>
                  <Icon name="chevronDown" size={12} />
                </button>
                <button type="button" className="cg-btn cg-btn-icon cg-btn-sm" aria-pressed={isGroup} disabled={!isGroup && !canGroupColumn(col)} title={t('groupBy')} aria-label={`${t('groupBy')}: ${col.title}`} onClick={() => toggle(isGroup, addGroup, removeGroup, col.key)}>
                  <Icon name="group" size={12} />
                </button>
                {pivotOn && (
                  <>
                    <button type="button" className="cg-btn cg-btn-icon cg-btn-sm" aria-pressed={isValue} title={t('panelAsValue')} aria-label={`${t('panelAsValue')}: ${col.title}`} onClick={() => toggle(isValue, addValue, removeValue, col.key)}>
                      <Icon name="sigma" size={12} />
                    </button>
                    <button type="button" className="cg-btn cg-btn-icon cg-btn-sm" aria-pressed={isLabel} title={t('panelAsLabel')} aria-label={`${t('panelAsLabel')}: ${col.title}`} onClick={() => toggle(isLabel, addLabel, removeLabel, col.key)}>
                      <Icon name="pivot" size={12} />
                    </button>
                  </>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      <Area
        title={t('panelRowGroups')}
        hint={t('panelDropHere')}
        keys={groupKeys}
        titleOf={titleOf}
        removeLabel={t('panelRemove')}
        onRemove={removeGroup}
        onDropKey={addGroup}
      />
      {pivotOn && (
        <>
          <Area
            title={t('panelValues')}
            hint={t('panelDropHere')}
            keys={values.map((v) => v.colKey)}
            titleOf={titleOf}
            removeLabel={t('panelRemove')}
            onRemove={removeValue}
            onDropKey={addValue}
            extra={(key) => {
              const current = values.find((v) => v.colKey === key);
              return (
                <select
                  className="cg-input cg-area-select"
                  value={current?.aggFunc ?? 'sum'}
                  aria-label={`${t('panelAggregation')}: ${titleOf(key)}`}
                  onChange={(e) =>
                    engine.setPivot({
                      valueColumns: values.map((v) => (v.colKey === key ? { ...v, aggFunc: e.target.value as AggregationFnName } : v)),
                    })
                  }
                >
                  {AGG_NAMES.map(([name, label]) => (
                    <option key={name} value={name}>
                      {t(label)}
                    </option>
                  ))}
                </select>
              );
            }}
          />
          <Area
            title={t('panelColumnLabels')}
            hint={t('panelDropHere')}
            keys={labelKeys}
            titleOf={titleOf}
            removeLabel={t('panelRemove')}
            onRemove={removeLabel}
            onDropKey={addLabel}
          />
        </>
      )}
    </div>
  );
}
