import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MutableRefObject } from 'react';
import { type RelativeDate, type ColumnDef, type ColumnFilter, type GridEngine, type GridState } from '@cobalt-grid/core';
import { DateTimeBox } from './DateTimeBox.js';
import { ClearButton } from './ClearButton.js';
import { filterProblemText } from './filterProblem.js';
import type { OperatorChoice } from './filterOps.js';
import { charFilter, dayText, relativeChoices, RELATIVE_LABELS } from './filterParamsUi.js';
import type { Translate } from './locale.js';
import { filterConditions, percentBoxText, percentFilterValue } from '@cobalt-grid/core/internal';

export interface Row {
  id: number;
  op: string;
  v1: string;
  v2: string;
}

export interface ConditionEditorProps<T> {
  column: ColumnDef<T>;
  engine: GridEngine<T>;
  state: GridState<T>;
  t: Translate;
  choices: OperatorChoice[];
  inputType: 'text' | 'number' | 'date' | 'time';
  isPercent: boolean;
  /** The column's filter now, as the menu shows it. Set-style filters are not shown here. */
  existing: ColumnFilter | undefined;
  /** Conditions apply when `apiRef.current.apply()` is called, and not as they are typed. */
  manual?: boolean;
  /** Filled with what the buttons under the editor call. */
  apiRef?: MutableRefObject<ConditionApi | null>;
  /** Takes the filter in place of `engine.setColumnFilter`. Used when a value list shares the column. */
  onSet?: (filter: ColumnFilter | null) => void;
}

/** What the Apply and Clear buttons of the filter menu call. */
export interface ConditionApi {
  /** Sets the column's filter from the boxes. */
  apply: () => void;
  /** Empties the boxes. It does not change the filter. */
  clear: () => void;
}

let nextId = 1;

function rowsFrom(existing: ColumnFilter | undefined, choices: OperatorChoice[], isPercent: boolean, startOp?: string): Row[] {
  const parts = existing && existing.operator !== 'in' && existing.operator !== 'notIn' ? filterConditions(existing) : null;
  const text = (x: unknown) => (x == null ? '' : isPercent && typeof x === 'number' ? percentBoxText(x) : String(x));
  const rows = (parts ?? []).map((p) => ({ id: nextId++, op: String(p.operator), v1: text(p.value), v2: text(p.valueTo) }));
  return rows.length > 0 ? rows : [blankRow(choices, startOp)];
}

function blankRow(choices: OperatorChoice[], startOp?: string): Row {
  const op = startOp && choices.some((c) => c.key === startOp) ? startOp : (choices[0]?.key ?? 'contains');
  return { id: nextId++, op, v1: '', v2: '' };
}

/** Builds the filter for the rows that are filled in, or null when none is. */
export function buildFilter(
  colKey: string,
  rows: Row[],
  choices: OperatorChoice[],
  logic: 'AND' | 'OR',
  isPercent: boolean,
  match?: { trim?: boolean; caseSensitive?: boolean; minDay?: string; maxDay?: string }
): ColumnFilter | null {
  const stored = (x: string) => (isPercent ? percentFilterValue(x, undefined) : match?.trim ? x.trim() : x);
  const parts: Array<Omit<ColumnFilter, 'colKey'>> = [];
  for (const r of rows) {
    const c = choices.find((x) => x.key === r.op);
    const valueless = c?.valueless === true;
    const outOfRange = (x: string) => x !== '' && ((match?.minDay !== undefined && x < match.minDay) || (match?.maxDay !== undefined && x > match.maxDay));
    const limited = !valueless && !c?.relative && (match?.minDay !== undefined || match?.maxDay !== undefined) && (outOfRange(r.v1) || (c?.between === true && outOfRange(r.v2)));
    const incomplete = limited || (valueless ? false : c?.between ? stored(r.v1) === '' || stored(r.v2) === '' : stored(r.v1) === '');
    if (incomplete) continue;
    const part: Omit<ColumnFilter, 'colKey'> = { operator: r.op };
    if (!valueless) part.value = stored(r.v1);
    if (match?.caseSensitive) part.caseSensitive = true;
    if (c?.between) part.valueTo = stored(r.v2);
    parts.push(part);
  }
  if (parts.length === 0) return null;
  const [first, ...rest] = parts;
  return rest.length > 0 ? { colKey, ...first, extraLogic: logic, extraConditions: rest } : { colKey, ...first };
}

/**
 * The condition tab of the filter menu: one or more conditions on a column, joined by AND or OR.
 * Each row applies after a short pause once it is filled in, as the single box always did.
 */
export function ConditionEditor<T>({ column, engine, state, t, choices, inputType, isPercent, existing, manual, apiRef, onSet }: ConditionEditorProps<T>) {
  const putNow = (f: ColumnFilter | null) => (onSet ? onSet(f) : engine.setColumnFilter(f, column.key));
  // Read when it runs, so a new `onSet` on every render does not restart the pause
  const putRef = useRef(putNow);
  putRef.current = putNow;
  const put = (f: ColumnFilter | null) => putRef.current(f);
  const params = column.filterParams;
  const minDay = inputType === 'date' ? dayText(params?.minDate) : undefined;
  const maxDay = inputType === 'date' ? dayText(params?.maxDate) : undefined;
  const match = useMemo(
    () => ({ trim: params?.trimInput === true, caseSensitive: params?.caseSensitive === true && inputType === 'text', minDay, maxDay }),
    [params?.trimInput, params?.caseSensitive, inputType, minDay, maxDay]
  );
  const allowed = useMemo(() => charFilter(params?.allowedChars), [params?.allowedChars]);
  const periods = relativeChoices(params);
  const [rows, setRows] = useState<Row[]>(() => rowsFrom(existing, choices, isPercent, params?.defaultOperator));
  const [logic, setLogic] = useState<'AND' | 'OR'>(() => (existing?.extraLogic === 'OR' ? 'OR' : 'AND'));
  const dirty = useRef(false);
  const isDateTime = column.dataType === 'datetime';
  const inputMode = column.dataType === 'bigint' || column.filterType === 'bigint' ? ('numeric' as const) : undefined;

  useEffect(() => {
    if (!dirty.current || manual) return;
    const handle = setTimeout(() => {
      put(buildFilter(column.key, rows, choices, logic, isPercent, match));
    }, 160);
    return () => clearTimeout(handle);
  }, [rows, logic, engine, column.key, choices, isPercent, match, manual]);

  const latest = useRef({ rows, logic });
  latest.current = { rows, logic };
  useEffect(() => {
    if (!apiRef) return;
    apiRef.current = {
      apply: () => put(buildFilter(column.key, latest.current.rows, choices, latest.current.logic, isPercent, match)),
      clear: () => {
        dirty.current = true;
        setRows([blankRow(choices, params?.defaultOperator)]);
        setLogic('AND');
      },
    };
    return () => {
      apiRef.current = null;
    };
  }, [apiRef, engine, column.key, choices, isPercent, match, params?.defaultOperator]);

  const edit = (id: number, patch: Partial<Row>) => {
    dirty.current = true;
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const text = (v: string) => (allowed ? allowed(v) : v);
  const applyOnEnter = manual
    ? (e: KeyboardEvent) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          apiRef?.current?.apply();
        }
      }
    : undefined;

  return (
    <div className="cg-filter-condition" onKeyDown={applyOnEnter}>
      {rows.map((r, i) => {
        const c = choices.find((x) => x.key === r.op);
        const valueless = c?.valueless === true;
        const between = c?.between === true;
        const draft = buildFilter(column.key, [r], choices, 'AND', isPercent, match);
        const problem = draft ? filterProblemText(draft, state.columns, t) : null;
        const relative = c?.relative === true;
        const outside = (v: string) => v !== '' && ((minDay !== undefined && v < minDay) || (maxDay !== undefined && v > maxDay));
        return (
          <div key={r.id} className="cg-filter-row" role="group" aria-label={`${t('filterCondition')} ${i + 1}`}>
            {i > 0 && i === 1 && (
              <select
                className="cg-input cg-filter-join"
                value={logic}
                aria-label={t('filterJoin')}
                onChange={(e) => {
                  dirty.current = true;
                  setLogic(e.target.value === 'OR' ? 'OR' : 'AND');
                }}
              >
                <option value="AND">{t('and')}</option>
                <option value="OR">{t('or')}</option>
              </select>
            )}
            {i > 1 && <span className="cg-filter-and">{logic === 'OR' ? t('or') : t('and')}</span>}
            <select
              className="cg-input"
              value={r.op}
              aria-label={t('filterCondition')}
              onChange={(e) => {
                const op = e.target.value;
                // A named range needs a name, so start on the first one
                edit(r.id, op === 'relative' ? { op, v1: periods.includes(r.v1 as RelativeDate) ? r.v1 : periods[0], v2: '' } : { op });
              }}
            >
              {/* One set from code that the column does not offer */}
              {!c && <option value={r.op}>{r.op}</option>}
              {choices.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
            {!valueless && relative && (
              <select
                className="cg-input"
                value={r.v1}
                aria-label={t('opRelative')}
                onChange={(e) => edit(r.id, { v1: e.target.value })}
              >
                {!periods.includes(r.v1 as RelativeDate) && <option value={r.v1}>{r.v1}</option>}
                {periods.map((p) => (
                  <option key={p} value={p}>
                    {t(RELATIVE_LABELS[p])}
                  </option>
                ))}
              </select>
            )}
            {!valueless && !relative && isDateTime && (
              <DateTimeBox
                value={r.v1}
                invalid={Boolean(problem)}
                label={t('filterPlaceholder')}
                t={t}
                autoFocus={i === 0}
                onChange={(v1) => edit(r.id, { v1 })}
              />
            )}
            {!valueless && !relative && !isDateTime && (
              <span className="cg-clearable">
              <input
                className={`cg-input${problem || (inputType === 'date' && outside(r.v1)) ? ' cg-invalid' : ''}`}
                type={inputType}
                inputMode={inputMode}
                value={r.v1}
                min={inputType === 'date' ? minDay : undefined}
                max={inputType === 'date' ? maxDay : undefined}
                aria-invalid={problem || (inputType === 'date' && outside(r.v1)) ? true : undefined}
                autoFocus={i === 0}
                placeholder={t('filterPlaceholder')}
                aria-label={t('filterPlaceholder')}
                onChange={(e) => edit(r.id, { v1: text(e.target.value) })}
              />
              <ClearButton show={r.v1 !== ''} t={t} onClear={() => edit(r.id, { v1: '' })} />
              </span>
            )}
            {between && (
              <>
                <span className="cg-filter-and">{t('and')}</span>
                {isDateTime ? (
                  <DateTimeBox value={r.v2} invalid={Boolean(problem)} label={t('opBetween')} t={t} onChange={(v2) => edit(r.id, { v2 })} />
                ) : (
                  <input
                    className={`cg-input${problem ? ' cg-invalid' : ''}`}
                    type={inputType}
                    inputMode={inputMode}
                    value={r.v2}
                    min={inputType === 'date' ? minDay : undefined}
                    max={inputType === 'date' ? maxDay : undefined}
                    aria-invalid={problem || (inputType === 'date' && outside(r.v2)) ? true : undefined}
                    aria-label={t('opBetween')}
                    onChange={(e) => edit(r.id, { v2: text(e.target.value) })}
                  />
                )}
              </>
            )}
            {rows.length > 1 && (
              <button
                type="button"
                className="cg-btn cg-btn-ghost"
                aria-label={`${t('filterRemoveCondition')} ${i + 1}`}
                title={t('filterRemoveCondition')}
                onClick={() => {
                  dirty.current = true;
                  setRows((rs) => rs.filter((x) => x.id !== r.id));
                }}
              >
                ×
              </button>
            )}
            {problem && (
              <div className="cg-filter-error" role="alert">
                {problem}
              </div>
            )}
          </div>
        );
      })}
      <button
        type="button"
        className="cg-btn cg-btn-ghost"
        onClick={() => {
          dirty.current = true;
          setRows((rs) => [...rs, blankRow(choices, params?.defaultOperator)]);
        }}
      >
        {t('filterAddCondition')}
      </button>
    </div>
  );
}
