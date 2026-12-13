import React from 'react';
import { canGroupColumn } from '@cobalt-grid/core/internal';
import type { GridEngine, GridState } from '@cobalt-grid/core';
import { Icon } from './icons.js';
import type { Translate } from './locale.js';

/** The Row groups panel of the side bar: the grouped columns in order, each with a way to remove it, and a list to add one. */
export function GroupsPanel<T>({ engine, state, t }: { engine: GridEngine<T>; state: GridState<T>; t: Translate }) {
  const grouped = state.grouping.columns;
  const columns = grouped.map((k) => state.columns.find((c) => c.key === k)).filter((c) => c !== undefined);
  const addable = state.columns.filter((c) => !grouped.includes(c.key) && canGroupColumn(c));
  return (
    <div className="cg-groups-panel">
      {columns.length === 0 ? (
        <span className="cg-muted">{t('groupPanelHint')}</span>
      ) : (
        <ol className="cg-groups-list">
          {columns.map((col, i) => (
            <li key={col.key} className="cg-groups-item">
              <span className="cg-chip">
                {col.title}
                <button
                  type="button"
                  className="cg-chip-remove"
                  aria-label={`${t('ungroup')}: ${col.title}`}
                  onClick={() => engine.setGrouping({ columns: grouped.filter((k) => k !== col.key) })}
                >
                  <Icon name="close" size={10} />
                </button>
              </span>
              {i < columns.length - 1 && <Icon name="chevronDown" size={11} className="cg-muted" />}
            </li>
          ))}
        </ol>
      )}
      {addable.length > 0 && (
        <select
          className="cg-input"
          aria-label={t('groupsAddColumn')}
          value=""
          onChange={(e) => {
            if (e.target.value) engine.setGrouping({ columns: [...grouped, e.target.value] });
          }}
        >
          <option value="">{t('groupsAddColumn')}</option>
          {addable.map((c) => (
            <option key={c.key} value={c.key}>
              {c.title}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
