import { useEffect, useMemo, useRef, useState } from 'react';
import type { ColumnDef, ColumnFilter, GridEngine, RelativeDate } from '@cobalt-grid/core';
import { DATE_OPS, NUMBER_OPS, TEXT_OPS } from '@cobalt-grid/core/internal/lazy';
import { floatingFilterValueText, floatingFilterWithOperator } from '@cobalt-grid/core/internal/lazy';
import { filterProblemText } from './filterProblem.js';
import { operatorChoices } from './filterOps.js';
import { relativeChoices, RELATIVE_LABELS } from './filterParamsUi.js';
import { resolveFilterType } from './layout.js';
import type { Translate } from './locale.js';
import { ClearButton } from './ClearButton.js';

/**
 * A floating filter with a condition picker beside the box. The box holds only the value, so
 * `>` and `..` are not read as conditions. `between` takes `5..10`.
 */
export function FloatingOperatorFilter<T>({
  col,
  filter,
  engine,
  t,
}: {
  col: ColumnDef<T>;
  filter: ColumnFilter | undefined;
  engine: GridEngine<T>;
  t: Translate;
}) {
  const type = resolveFilterType(col);
  const choices = useMemo(
    () => operatorChoices(col, type === 'number' || type === 'bigint' ? NUMBER_OPS : type === 'date' ? DATE_OPS : TEXT_OPS, t),
    [col, type, t]
  );
  const startOp = () => {
    const wanted = col.filterParams?.defaultOperator;
    return wanted && choices.some((c) => c.key === wanted) ? wanted : (choices[0]?.key ?? 'contains');
  };
  const [op, setOp] = useState<string>(() => (filter ? String(filter.operator) : startOp()));
  const [text, setText] = useState(() => floatingFilterValueText(filter, col));
  const signature = (f: ColumnFilter | null | undefined) =>
    JSON.stringify(f ?? null, (_k, v: unknown) => (typeof v === 'bigint' ? `${v}n` : v));
  const lastApplied = useRef(signature(filter));

  // Follow a change made elsewhere, such as the menu or clear filters, without fighting the typing
  useEffect(() => {
    const now = signature(filter);
    if (now === lastApplied.current) return;
    lastApplied.current = now;
    setOp(filter ? String(filter.operator) : startOp());
    setText(floatingFilterValueText(filter, col));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);

  const choice = choices.find((c) => c.key === op);
  const apply = (nextOp: string, nextText: string) => {
    const c = choices.find((x) => x.key === nextOp);
    const next = floatingFilterWithOperator(nextText, nextOp, col, c?.valueless === true);
    lastApplied.current = signature(next);
    engine.setColumnFilter(next, col.key);
  };
  const problem = filterProblemText(filter, engine.getState().columns, t);
  const label = `${t('filter')} ${col.title}`;
  const periods = relativeChoices(col.filterParams);

  return (
    <div className="cg-floating-operator">
      <select
        className="cg-floating-filter-input cg-floating-operator-select"
        value={op}
        aria-label={`${t('filterCondition')} ${col.title}`}
        onChange={(e) => {
          const nextOp = e.target.value;
          setOp(nextOp);
          const keepText = nextOp === 'relative' ? '' : text;
          if (nextOp === 'relative') setText('');
          apply(nextOp, keepText);
        }}
      >
        {!choice && <option value={op}>{op}</option>}
        {choices.map((c) => (
          <option key={c.key} value={c.key}>
            {c.label}
          </option>
        ))}
      </select>
      {choice?.valueless ? null : choice?.relative ? (
        <select
          className="cg-floating-filter-input"
          value={text}
          aria-label={label}
          onChange={(e) => {
            setText(e.target.value);
            apply(op, e.target.value);
          }}
        >
          <option value="" />
          {periods.map((p: RelativeDate) => (
            <option key={p} value={p}>
              {t(RELATIVE_LABELS[p])}
            </option>
          ))}
        </select>
      ) : (
        <span className="cg-clearable">
          <input
            className={`cg-floating-filter-input${problem ? ' cg-invalid' : ''}`}
            aria-invalid={problem ? true : undefined}
            title={problem ?? undefined}
            value={text}
            spellCheck={false}
            aria-label={label}
            onChange={(e) => {
              setText(e.target.value);
              apply(op, e.target.value);
            }}
          />
          <ClearButton
            show={text !== ''}
            t={t}
            onClear={() => {
              setText('');
              apply(op, '');
            }}
          />
        </span>
      )}
    </div>
  );
}
