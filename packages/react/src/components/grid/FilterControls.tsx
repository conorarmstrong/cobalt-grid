import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  formatCellValue,
  type ColumnDef,
  type ColumnFilter,
  type FilterControl as FilterControlName,
  type FilterFacets,
  type GridEngine,
  type GridRow,
  type RelativeDate,
} from '@cobalt-grid/core';
import { relativeDateRange } from '@cobalt-grid/core/internal/lazy';
import { dayText, relativeChoices, RELATIVE_LABELS } from './filterParamsUi.js';
import type { Translate } from './locale.js';
import { ClearButton } from './ClearButton.js';

const STUB_ROW = { id: '', data: {} };

export interface FilterControlProps<T> {
  control: FilterControlName;
  column: ColumnDef<T>;
  engine: GridEngine<T>;
  t: Translate;
  locale?: string;
  existing: ColumnFilter | undefined;
  /** The values the column holds, for the autocomplete list */
  distinct: unknown[];
  facets: FilterFacets | null;
}

/** Applies a filter after a short pause, as the condition boxes do. */
function useDelayed(apply: () => void, deps: unknown[]) {
  const first = useRef(true);
  const latest = useRef(apply);
  latest.current = apply;
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const handle = setTimeout(() => latest.current(), 120);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/** The other controls of a column's filter menu: two sliders, a date range, an autocomplete box or a tick box. */
export function FilterControl<T>(props: FilterControlProps<T>) {
  switch (props.control) {
    case 'slider':
      return <RangeSlider {...props} />;
    case 'dateRange':
      return <DateRange {...props} />;
    case 'autocomplete':
      return <Autocomplete {...props} />;
    default:
      return <TickBox {...props} />;
  }
}

function RangeSlider<T>({ column, engine, t, existing, facets }: FilterControlProps<T>) {
  const lo = typeof facets?.min === 'number' ? facets.min : null;
  const hi = typeof facets?.max === 'number' ? facets.max : null;
  const between = existing?.operator === 'between';
  // The bounds stay where they were first read, so dragging a thumb does not move the track
  const bounds = useRef<[number, number] | null>(null);
  if (lo !== null && hi !== null && bounds.current === null) bounds.current = [lo, hi];
  const [min, max] = bounds.current ?? [0, 0];
  const [from, setFrom] = useState<number>(() => (between && Number.isFinite(Number(existing?.value)) ? Number(existing?.value) : min));
  const [to, setTo] = useState<number>(() => (between && Number.isFinite(Number(existing?.valueTo)) ? Number(existing?.valueTo) : max));
  const whole = Number.isInteger(min) && Number.isInteger(max);
  const step = whole ? 1 : (max - min) / 100 || 1;
  const show = (n: number) => formatCellValue(n, STUB_ROW as unknown as GridRow<T>, column);
  const lowId = useId();
  const highId = useId();

  const moved = useRef(false);
  // The range may only be known after the menu opened, when the rows were empty
  useEffect(() => {
    if (moved.current || between || !bounds.current) return;
    setFrom(bounds.current[0]);
    setTo(bounds.current[1]);
  }, [min, max, between]);
  useDelayed(() => {
    // Only what the user moved is applied, so opening the menu never clears a filter
    if (!moved.current) return;
    const open = from <= min && to >= max;
    engine.setColumnFilter(open ? null : { colKey: column.key, operator: 'between', value: from, valueTo: to }, column.key);
  }, [from, to]);

  if (bounds.current === null) return <div className="cg-filter-note">{t('noRows')}</div>;
  return (
    <div className="cg-filter-condition cg-filter-slider">
      <label htmlFor={lowId}>{t('filterRangeLow')}</label>
      <input
        id={lowId}
        type="range"
        className="cg-range"
        min={min}
        max={max}
        step={step}
        value={from}
        aria-valuetext={show(from)}
        onChange={(e) => {
          moved.current = true;
          setFrom(Math.min(Number(e.target.value), to));
        }}
      />
      <label htmlFor={highId}>{t('filterRangeHigh')}</label>
      <input
        id={highId}
        type="range"
        className="cg-range"
        min={min}
        max={max}
        step={step}
        value={to}
        aria-valuetext={show(to)}
        onChange={(e) => {
          moved.current = true;
          setTo(Math.max(Number(e.target.value), from));
        }}
      />
      <div className="cg-filter-note" aria-live="polite">
        {t('filterRangeNote', { min: show(from), max: show(to) })}
      </div>
    </div>
  );
}

function DateRange<T>({ column, engine, t, existing }: FilterControlProps<T>) {
  const params = column.filterParams;
  const minDay = dayText(params?.minDate);
  const maxDay = dayText(params?.maxDate);
  const [from, setFrom] = useState(() => (existing?.operator === 'between' ? String(existing.value ?? '').slice(0, 10) : ''));
  const [to, setTo] = useState(() => (existing?.operator === 'between' ? String(existing.valueTo ?? '').slice(0, 10) : ''));
  const periods = params?.relativeDates ? relativeChoices(params) : [];
  const [period, setPeriod] = useState(() => (existing?.operator === 'relative' ? String(existing.value) : ''));
  const dirty = useRef(false);

  useDelayed(() => {
    if (!dirty.current) return;
    let next: ColumnFilter | null = null;
    if (period) next = { colKey: column.key, operator: 'relative', value: period };
    else if (from && to) next = { colKey: column.key, operator: 'between', value: from <= to ? from : to, valueTo: from <= to ? to : from };
    else if (from) next = { colKey: column.key, operator: 'gte', value: from };
    else if (to) next = { colKey: column.key, operator: 'lte', value: to };
    engine.setColumnFilter(next, column.key);
  }, [from, to, period]);

  const edit = (fn: () => void) => {
    dirty.current = true;
    fn();
  };
  return (
    <div className="cg-filter-condition">
      <label className="cg-filter-label">
        {t('filterFrom')}
        <span className="cg-clearable">
          <input
            className="cg-input"
            type="date"
            value={from}
            min={minDay}
            max={maxDay}
            onChange={(e) => edit(() => (setPeriod(''), setFrom(e.target.value)))}
          />
          <ClearButton show={from !== ''} t={t} onClear={() => edit(() => (setPeriod(''), setFrom('')))} />
        </span>
      </label>
      <label className="cg-filter-label">
        {t('filterTo')}
        <span className="cg-clearable">
          <input
            className="cg-input"
            type="date"
            value={to}
            min={minDay}
            max={maxDay}
            onChange={(e) => edit(() => (setPeriod(''), setTo(e.target.value)))}
          />
          <ClearButton show={to !== ''} t={t} onClear={() => edit(() => (setPeriod(''), setTo('')))} />
        </span>
      </label>
      {periods.length > 0 && (
        <select
          className="cg-input"
          value={period}
          aria-label={t('opRelative')}
          onChange={(e) =>
            edit(() => {
              const name = e.target.value as RelativeDate | '';
              setPeriod(name);
              const range = name ? relativeDateRange(name, new Date(), params?.weekStartsOn) : null;
              setFrom(range ? range[0] : '');
              setTo(range ? range[1] : '');
            })
          }
        >
          <option value="">{t('opRelative')}</option>
          {periods.map((p) => (
            <option key={p} value={p}>
              {t(RELATIVE_LABELS[p])}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

function Autocomplete<T>({ column, engine, t, existing, distinct }: FilterControlProps<T>) {
  const [text, setText] = useState(() => (existing && existing.value != null ? String(existing.value) : ''));
  const listId = useId();
  const dirty = useRef(false);
  const options = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const v of distinct) {
      if (v === null || v === undefined || v === '') continue;
      const label = formatCellValue(v, STUB_ROW as unknown as GridRow<T>, column);
      if (!seen.has(label)) {
        seen.add(label);
        out.push(label);
      }
      if (out.length >= 200) break;
    }
    return out;
  }, [distinct, column]);

  useDelayed(() => {
    if (!dirty.current) return;
    const value = text.trim();
    // A name from the list picks that value, anything else is a search for it
    const operator = options.some((o) => o.toLowerCase() === value.toLowerCase()) ? 'equals' : 'contains';
    engine.setColumnFilter(value ? { colKey: column.key, operator, value } : null, column.key);
  }, [text]);

  return (
    <div className="cg-filter-condition">
      <span className="cg-clearable">
        <input
          className="cg-input"
          type="text"
          role="combobox"
          aria-expanded={false}
          aria-autocomplete="list"
          list={listId}
          value={text}
          autoFocus
          placeholder={t('filterPlaceholder')}
          aria-label={t('filterPlaceholder')}
          onChange={(e) => {
            dirty.current = true;
            setText(e.target.value);
          }}
        />
        <ClearButton
          show={text !== ''}
          t={t}
          onClear={() => {
            dirty.current = true;
            setText('');
          }}
        />
      </span>
      <datalist id={listId}>
        {options.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
    </div>
  );
}

function TickBox<T>({ column, engine, t, existing }: FilterControlProps<T>) {
  // Any, then ticked, then not ticked
  const state = existing?.operator === 'equals' ? (existing.value === false || existing.value === 'false' ? 'no' : 'yes') : 'any';
  const ref = useRef<HTMLInputElement | null>(null);
  const hint = useId();
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === 'any';
  }, [state]);
  const next = () => {
    const n = state === 'any' ? true : state === 'yes' ? false : null;
    engine.setColumnFilter(n === null ? null : { colKey: column.key, operator: 'equals', value: n }, column.key);
  };
  return (
    <label className="cg-check-row">
      <input
        ref={ref}
        type="checkbox"
        className="cg-checkbox"
        checked={state === 'yes'}
        aria-checked={state === 'any' ? 'mixed' : state === 'yes'}
        aria-describedby={hint}
        onChange={next}
      />
      <span className="cg-check-label">{column.title}</span>
      <span id={hint} className="cg-filter-note">
        {t('filterCheckbox')}
      </span>
    </label>
  );
}
