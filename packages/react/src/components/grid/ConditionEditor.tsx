import { useEffect, useRef, useState } from 'react';
import { filterConditions, type ColumnDef, type ColumnFilter, type GridEngine, type GridState } from '@cobalt-grid/core';
import { DateTimeBox } from './DateTimeBox.js';
import { filterProblemText } from './filterProblem.js';
import type { OperatorChoice } from './filterOps.js';
import type { Translate } from './locale.js';
import { percentBoxText, percentFilterValue } from '@cobalt-grid/core/internal';

interface Row {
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
}

let nextId = 1;

function rowsFrom(existing: ColumnFilter | undefined, choices: OperatorChoice[], isPercent: boolean): Row[] {
  const parts = existing && existing.operator !== 'in' && existing.operator !== 'notIn' ? filterConditions(existing) : null;
  const text = (x: unknown) => (x == null ? '' : isPercent && typeof x === 'number' ? percentBoxText(x) : String(x));
  const rows = (parts ?? []).map((p) => ({ id: nextId++, op: String(p.operator), v1: text(p.value), v2: text(p.valueTo) }));
  return rows.length > 0 ? rows : [{ id: nextId++, op: choices[0]?.key ?? 'contains', v1: '', v2: '' }];
}

/** Builds the filter for the rows that are filled in, or null when none is. */
function buildFilter(
  colKey: string,
  rows: Row[],
  choices: OperatorChoice[],
  logic: 'AND' | 'OR',
  isPercent: boolean
): ColumnFilter | null {
  const stored = (x: string) => (isPercent ? percentFilterValue(x, undefined) : x);
  const parts: Array<Omit<ColumnFilter, 'colKey'>> = [];
  for (const r of rows) {
    const c = choices.find((x) => x.key === r.op);
    const valueless = c?.valueless === true;
    const incomplete = valueless ? false : c?.between ? r.v1 === '' || r.v2 === '' : r.v1 === '';
    if (incomplete) continue;
    const part: Omit<ColumnFilter, 'colKey'> = { operator: r.op };
    if (!valueless) part.value = stored(r.v1);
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
export function ConditionEditor<T>({ column, engine, state, t, choices, inputType, isPercent, existing }: ConditionEditorProps<T>) {
  const [rows, setRows] = useState<Row[]>(() => rowsFrom(existing, choices, isPercent));
  const [logic, setLogic] = useState<'AND' | 'OR'>(() => (existing?.extraLogic === 'OR' ? 'OR' : 'AND'));
  const dirty = useRef(false);
  const isDateTime = column.dataType === 'datetime';
  const inputMode = column.dataType === 'bigint' ? ('numeric' as const) : undefined;

  useEffect(() => {
    if (!dirty.current) return;
    const handle = setTimeout(() => {
      engine.setColumnFilter(buildFilter(column.key, rows, choices, logic, isPercent), column.key);
    }, 160);
    return () => clearTimeout(handle);
  }, [rows, logic, engine, column.key, choices, isPercent]);

  const edit = (id: number, patch: Partial<Row>) => {
    dirty.current = true;
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  return (
    <div className="cg-filter-condition">
      {rows.map((r, i) => {
        const c = choices.find((x) => x.key === r.op);
        const valueless = c?.valueless === true;
        const between = c?.between === true;
        const draft = buildFilter(column.key, [r], choices, 'AND', isPercent);
        const problem = draft ? filterProblemText(draft, state.columns, t) : null;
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
              onChange={(e) => edit(r.id, { op: e.target.value })}
            >
              {/* One set from code that the column does not offer */}
              {!c && <option value={r.op}>{r.op}</option>}
              {choices.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
            {!valueless && isDateTime && (
              <DateTimeBox
                value={r.v1}
                invalid={Boolean(problem)}
                label={t('filterPlaceholder')}
                t={t}
                autoFocus={i === 0}
                onChange={(v1) => edit(r.id, { v1 })}
              />
            )}
            {!valueless && !isDateTime && (
              <input
                className={`cg-input${problem ? ' cg-invalid' : ''}`}
                type={inputType}
                inputMode={inputMode}
                value={r.v1}
                aria-invalid={problem ? true : undefined}
                autoFocus={i === 0}
                placeholder={t('filterPlaceholder')}
                aria-label={t('filterPlaceholder')}
                onChange={(e) => edit(r.id, { v1: e.target.value })}
              />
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
                    aria-invalid={problem ? true : undefined}
                    aria-label={t('opBetween')}
                    onChange={(e) => edit(r.id, { v2: e.target.value })}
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
          setRows((rs) => [...rs, { id: nextId++, op: choices[0]?.key ?? 'contains', v1: '', v2: '' }]);
        }}
      >
        {t('filterAddCondition')}
      </button>
    </div>
  );
}
