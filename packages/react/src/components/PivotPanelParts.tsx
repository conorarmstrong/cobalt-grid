'use client';

import React, { useEffect, useId, useMemo, useState } from 'react';
import { exportPart } from '@cobalt-grid/core/internal';
import { deletePivotLayout, getPivotLayoutNames, loadPivotLayout, onPivotChanged, pivotFieldLabels, pivotHeatMap, savePivotLayout, type GridEngine, type GridState, type PivotChangedEvent, type PivotConfig, type PivotLayoutMode } from '@cobalt-grid/core';
import { ColourScaleLegend } from './ColourScaleLegend.js';
import type { LocaleKey, Translate } from './grid/locale.js';

// The parts of the pivot panel beyond choosing fields: the layout and totals, heat map, report
// filter values, saved layouts and the Excel export.

type Pos = 'off' | 'top' | 'bottom' | 'left' | 'right';

const POS_KEY: Record<Pos, LocaleKey> = {
  off: 'pivotPosOff',
  top: 'pivotPosTop',
  bottom: 'pivotPosBottom',
  left: 'pivotPosLeft',
  right: 'pivotPosRight',
};

function PosSelect({ id, value, options, t, onChange }: { id: string; value: Pos; options: Pos[]; t: Translate; onChange: (v: Pos) => void }) {
  return (
    <select id={id} className="cg-pivot-select" value={value} onChange={(e) => onChange(e.target.value as Pos)}>
      {options.map((o) => (
        <option key={o} value={o}>
          {t(POS_KEY[o])}
        </option>
      ))}
    </select>
  );
}

/** Layout of the row labels, where the grand totals go, and the heat map with its key */
export function PivotOptions<T>({ engine, state, t }: { engine: GridEngine<T>; state: GridState<T>; t: Translate }) {
  const uid = useId();
  const pivot = state.pivot;
  const heat = useMemo(
    () => (pivot.heatMap ? pivotHeatMap(pivot, state.visibleColumns, state.processedRows) : null),
    [pivot, state.visibleColumns, state.processedRows]
  );
  return (
    <div className="cg-pivot-options">
      <label htmlFor={`${uid}-layout`}>{t('pivotLayoutLabel')}</label>
      <select
        id={`${uid}-layout`}
        className="cg-pivot-select"
        value={pivot.layout ?? 'tabular'}
        onChange={(e) => engine.setPivot({ layout: e.target.value as PivotLayoutMode })}
      >
        <option value="compact">{t('pivotLayoutCompact')}</option>
        <option value="outline">{t('pivotLayoutOutline')}</option>
        <option value="tabular">{t('pivotLayoutTabular')}</option>
      </select>
      <label htmlFor={`${uid}-grow`}>{t('pivotGrandRowLabel')}</label>
      <PosSelect
        id={`${uid}-grow`}
        t={t}
        options={['off', 'top', 'bottom']}
        value={pivot.showGrandTotal === false ? 'off' : (pivot.grandTotalRow ?? 'bottom')}
        onChange={(v) => engine.setPivot(v === 'off' ? { showGrandTotal: false } : { showGrandTotal: true, grandTotalRow: v as 'top' | 'bottom' })}
      />
      <label htmlFor={`${uid}-gcol`}>{t('pivotGrandColumnLabel')}</label>
      <PosSelect
        id={`${uid}-gcol`}
        t={t}
        options={['off', 'left', 'right']}
        value={pivot.showRowTotals === false ? 'off' : (pivot.grandTotalColumn ?? 'right')}
        onChange={(v) => engine.setPivot(v === 'off' ? { showRowTotals: false } : { showRowTotals: true, grandTotalColumn: v as 'left' | 'right' })}
      />
      <label className="cg-pivot-check">
        <input
          type="checkbox"
          checked={Boolean(pivot.heatMap)}
          onChange={(e) => engine.setPivot({ heatMap: e.target.checked ? true : undefined })}
        />
        <span>{t('pivotHeatMap')}</span>
      </label>
      {heat && (
        <ColourScaleLegend
          scale={heat.scale}
          domain={heat.domain}
          label={t('pivotHeatLegend')}
          className="cg-pivot-heat-legend"
          style={{ gridColumn: '1 / -1' }}
        />
      )}
    </div>
  );
}

const MAX_LABELS = 500;

/** The labels of a report filter field, as checkboxes. Everything ticked is no filter. */
export function PivotFilterValues<T>({ engine, state, fieldKey, title, t }: { engine: GridEngine<T>; state: GridState<T>; fieldKey: string; title: string; t: Translate }) {
  const labels = useMemo(() => pivotFieldLabels(state.rawRows, state.columns, fieldKey).slice(0, MAX_LABELS), [state.rawRows, state.columns, fieldKey]);
  const current = state.pivot.filters?.find((f) => f.colKey === fieldKey)?.values;
  const chosen = new Set(current ?? labels);
  const set = (values: string[] | undefined): void => {
    const rest = (engine.getState().pivot.filters ?? []).filter((f) => f.colKey !== fieldKey || f.label || f.total || f.top);
    const own = (engine.getState().pivot.filters ?? []).find((f) => f.colKey === fieldKey);
    const kept = own ? rest.map((f) => (f === own || f.colKey === fieldKey ? { ...f, values } : f)) : rest;
    if (!own && values) kept.push({ colKey: fieldKey, values });
    engine.setPivot({ filters: kept.filter((f) => f.values || f.label || f.total || f.top) });
  };
  const toggle = (label: string, on: boolean): void => {
    const next = new Set(chosen);
    if (on) next.add(label);
    else next.delete(label);
    set(next.size === labels.length ? undefined : labels.filter((l) => next.has(l)));
  };
  return (
    <ul className="cg-pivot-filter-values" aria-label={t('pivotFilterValuesFor', { field: title })}>
      <li>
        <label>
          <input type="checkbox" checked={chosen.size === labels.length} onChange={(e) => set(e.target.checked ? undefined : [])} />
          <span>{t('pivotFilterAll')}</span>
        </label>
      </li>
      {labels.map((label) => (
        <li key={label}>
          <label>
            <input type="checkbox" checked={chosen.has(label)} onChange={(e) => toggle(label, e.target.checked)} />
            <span>{label}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}

/** Named layouts: save the pivot under a name, load one back, delete one */
export function PivotLayouts<T>({ engine, t, onMessage }: { engine: GridEngine<T>; t: Translate; onMessage: (text: string) => void }) {
  const uid = useId();
  const [names, setNames] = useState(() => getPivotLayoutNames(engine));
  const [name, setName] = useState('');
  const [picked, setPicked] = useState('');
  useEffect(() => {
    setNames(getPivotLayoutNames(engine));
    return onPivotChanged(engine, (e: PivotChangedEvent) => setNames(e.layouts));
  }, [engine]);
  const chosen = names.includes(picked) ? picked : '';
  return (
    <div className="cg-pivot-layouts" role="group" aria-labelledby={`${uid}-h`}>
      <h3 className="cg-pivot-title" id={`${uid}-h`}>
        {t('pivotSavedLayouts')}
      </h3>
      <div className="cg-pivot-row">
        <input
          className="cg-pivot-input"
          value={name}
          aria-label={t('pivotLayoutName')}
          placeholder={t('pivotLayoutName')}
          onChange={(e) => setName(e.target.value)}
        />
        <button
          type="button"
          className="cg-btn"
          disabled={name.trim() === ''}
          onClick={() => {
            savePivotLayout(engine, name.trim());
            setPicked(name.trim());
            setName('');
          }}
        >
          {t('pivotLayoutSave')}
        </button>
      </div>
      <div className="cg-pivot-row">
        <select className="cg-pivot-select" value={chosen} aria-label={t('pivotSavedLayouts')} onChange={(e) => setPicked(e.target.value)}>
          <option value="">{t('pivotLayoutChoose')}</option>
          {names.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="cg-btn"
          disabled={!chosen}
          onClick={() => {
            loadPivotLayout(engine, chosen);
            onMessage(chosen);
          }}
        >
          {t('pivotLayoutLoad')}
        </button>
        <button type="button" className="cg-btn" disabled={!chosen} onClick={() => deletePivotLayout(engine, chosen)}>
          {t('pivotLayoutDelete')}
        </button>
      </div>
    </div>
  );
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Writes the pivot as an Excel pivot table. The writer loads on the click. */
export function PivotExportButton<T>({ engine, t, onMessage }: { engine: GridEngine<T>; t: Translate; onMessage: (text: string) => void }) {
  const [busy, setBusy] = useState(false);
  const ready = engine.getState().pivot.valueColumns.length > 0;
  return (
    <button
      type="button"
      className="cg-btn"
      disabled={!ready || busy}
      onClick={async () => {
        setBusy(true);
        try {
          const part = exportPart.get() ?? (await exportPart.load());
          const s = engine.getState();
          const { bytes } = part.exportPivotToXlsx(
            engine.getSelectAllRows() as never,
            s.columns as never,
            s.pivot,
            s.pivot.enabled ? { table: { columns: engine.getPivotColumns() as never, rows: s.processedRows as never } } : {}
          );
          downloadBlob(new Blob([bytes.buffer as ArrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'pivot.xlsx');
        } catch (e) {
          onMessage(e instanceof Error ? e.message : String(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      {t('pivotExportXlsx')}
    </button>
  );
}

export type { PivotConfig };
