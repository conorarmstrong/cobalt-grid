import React, { useId, useRef, useState } from 'react';
import {
  compileExpression,
  getCellValue,
  type CalculatedColumn,
  type ColumnDef,
  type ExpressionProblem,
  type GridRow,
} from '@cobalt-grid/core';
import type { Translate } from './locale.js';

// The part of the grid that reads expressions and draws the panel for adding calculated columns.
// It loads when a column has an `expression`, or when the panel is opened.

/** Why a calculated column was refused. */
export type CalculatedColumnProblem = ExpressionProblem | { code: 'duplicateKey' | 'noTitle' | 'cycle' };

const ERROR_TEXT = '#CYCLE!';

/** The key of the column a `{reference}` names: by key first, then by title, ignoring case. */
function resolver<T>(columns: ColumnDef<T>[], self?: string): (name: string) => string | undefined {
  const byKey = new Map<string, string>();
  const byTitle = new Map<string, string>();
  for (const c of columns) {
    if (c.key === self) continue;
    byKey.set(c.key.toLowerCase(), c.key);
    if (!byTitle.has(c.title.toLowerCase())) byTitle.set(c.title.toLowerCase(), c.key);
  }
  return (name) => byKey.get(name.toLowerCase()) ?? byTitle.get(name.toLowerCase());
}

const truthy = (v: unknown): boolean => v === true || (typeof v === 'number' && v !== 0);

/** Gives a column's `cellClassRules` and `editableWhen` expressions their functions. */
function withRules<T>(col: ColumnDef<T>, all: ColumnDef<T>[], read: (row: GridRow<T>, key: string) => unknown): ColumnDef<T> {
  if (!col.cellClassRules && col.editableWhen === undefined) return col;
  const byName = resolver(all);
  // In a rule, `{value}` is the cell's own value unless a column has that name
  const resolve = (name: string) => byName(name) ?? (name.toLowerCase() === 'value' ? col.key : undefined);
  const test = (source: string): ((row: GridRow<T>) => boolean) => {
    const compiled = compileExpression(source, resolve);
    return compiled.ok ? (row) => truthy(compiled.evaluate((k) => read(row, k))) : () => false;
  };
  const out: ColumnDef<T> = { ...col };
  if (col.cellClassRules) {
    // Each expression is read once, not once per cell
    const rules = Object.entries(col.cellClassRules).map(([name, rule]) => {
      if (typeof rule !== 'string') return { name, pass: rule };
      const run = test(rule);
      return { name, pass: (_v: unknown, row: GridRow<T>) => run(row) };
    });
    const own = col.cellClass;
    out.cellClass = (value, row, ctx) => {
      const names: string[] = [];
      const base = typeof own === 'function' ? own(value, row, ctx) : own;
      if (base) names.push(base);
      for (const r of rules) {
        try {
          if (r.pass(value, row, ctx)) names.push(r.name);
        } catch {
          // A rule that throws does not apply
        }
      }
      return names.join(' ');
    };
  }
  if (col.editableWhen !== undefined) {
    const allowed = test(col.editableWhen);
    const own = col.editable;
    out.editable = (row, ctx) => (typeof own === 'function' ? own(row, ctx) : own !== false) && allowed(row);
  }
  return out;
}

/** The columns list with each `expression` column given a `valueGetter`, and `extra` columns added at the end. */
export function withExpressionColumns<T>(columns: ColumnDef<T>[], extra: CalculatedColumn[]): ColumnDef<T>[] {
  const added: ColumnDef<T>[] = extra
    .filter((x) => !columns.some((c) => c.key === x.key))
    .map((x) => ({ key: x.key, title: x.title, expression: x.expression, dataType: x.dataType ?? 'number', editable: false }));
  const all = added.length > 0 ? [...columns, ...added] : columns;
  const active = new Set<string>();
  // The finished columns, so that a column can read another calculated column's value
  const done = new Map<string, ColumnDef<T>>();
  const memo = new Map<string, unknown>();
  const read = (row: GridRow<T>, key: string): unknown => {
    const col = done.get(key);
    return col ? getCellValue(row, col) : undefined;
  };
  const out = all.map((col) => {
    if (!col.expression || col.valueGetter) return withRules(col, all, read);
    const compiled = compileExpression(col.expression, resolver(all, col.key));
    // A column whose expression cannot be read shows an error in every cell
    if (!compiled.ok) return withRules({ ...col, editable: false, valueGetter: () => '#NAME?' }, all, read);
    const key = col.key;
    return withRules({
      ...col,
      editable: false,
      valueGetter: (row: GridRow<T>) => {
        // A column that reads itself, however far round, is an error, not a hang
        if (active.has(key)) return ERROR_TEXT;
        // Within one cell each column is worked out once, so columns that read each other twice stay cheap
        if (active.size === 0) memo.clear();
        else if (memo.has(key)) return memo.get(key);
        active.add(key);
        try {
          const value = compiled.evaluate((k) => read(row, k));
          memo.set(key, value);
          return value;
        } finally {
          active.delete(key);
        }
      },
    }, all, read);
  });
  for (const c of out) done.set(c.key, c);
  return out;
}

/** Null when `spec` can be added next to `columns` and `existing`, else the first thing wrong with it. */
export function checkCalculatedColumn<T>(
  spec: CalculatedColumn,
  columns: ColumnDef<T>[],
  existing: CalculatedColumn[]
): CalculatedColumnProblem | null {
  if (!spec.key || columns.some((c) => c.key === spec.key) || existing.some((x) => x.key === spec.key)) return { code: 'duplicateKey' };
  if (!spec.title.trim()) return { code: 'noTitle' };
  const all = withExpressionColumns(columns, existing);
  const placeholder: ColumnDef<T> = { key: spec.key, title: spec.title };
  const compiled = compileExpression(spec.expression, resolver([...all, placeholder], spec.key));
  if (!compiled.ok) return compiled.problem;
  // Follow the columns it reads. Reaching the new one cannot happen, since it does not exist yet,
  // but a loop among the others is still caught: the new column would then read a loop.
  const exprOf = new Map(all.filter((c) => c.expression).map((c) => [c.key, c.expression as string] as const));
  // A column reached twice by two routes is fine. Only one reached again on its own path is a loop.
  const done = new Set<string>();
  const path = new Set<string>();
  const visit = (key: string): boolean => {
    if (path.has(key)) return false;
    if (done.has(key)) return true;
    const text = exprOf.get(key);
    if (!text) return true;
    path.add(key);
    const c = compileExpression(text, resolver(all, key));
    const ok = !c.ok || c.refs.every((r) => r !== key && visit(r));
    path.delete(key);
    done.add(key);
    return ok;
  };
  return compiled.refs.every(visit) ? null : { code: 'cycle' };
}

function problemText(p: CalculatedColumnProblem, t: Translate): string {
  switch (p.code) {
    case 'empty':
      return t('calcErrEmpty');
    case 'unknownColumn':
      return t('calcErrColumn', { name: p.name ?? '' });
    case 'unknownFunction':
      return t('calcErrFunction', { name: p.name ?? '' });
    case 'cycle':
      return t('calcErrCycle');
    case 'duplicateKey':
    case 'noTitle':
      return t('calcErrKey');
    case 'tooLong':
    case 'tooDeep':
      return t('calcErrLong');
    default:
      return t('calcErrSyntax');
  }
}

/** A key for a new column from its title: letters and digits, made unique among `taken`. */
export function keyFromTitle(title: string, taken: (key: string) => boolean): string {
  const base = `calc_${title.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '') || 'column'}`;
  let key = base;
  for (let i = 2; taken(key); i++) key = `${base}_${i}`;
  return key;
}

export interface CalculatedColumnPanelProps<T> {
  /** Every column of the grid, calculated ones included */
  columns: ColumnDef<T>[];
  calculated: CalculatedColumn[];
  onAdd: (spec: CalculatedColumn) => CalculatedColumnProblem | null;
  onRemove: (key: string) => void;
  t: Translate;
}

/** The form in the Calculated columns popover. */
export function CalculatedColumnPanel<T>({ columns, calculated, onAdd, onRemove, t }: CalculatedColumnPanelProps<T>) {
  const id = useId();
  const [title, setTitle] = useState('');
  const [expression, setExpression] = useState('');
  const [text, setText] = useState(false);
  const [problem, setProblem] = useState<CalculatedColumnProblem | null>(null);
  const expressionRef = useRef<HTMLInputElement>(null);

  const submit = () => {
    const key = keyFromTitle(title, (k) => columns.some((c) => c.key === k));
    const found = onAdd({ key, title: title.trim(), expression: expression.trim(), dataType: text ? 'text' : 'number' });
    setProblem(found);
    if (!found) {
      setTitle('');
      setExpression('');
    }
  };

  const insert = (col: ColumnDef<T>) => {
    const el = expressionRef.current;
    const piece = `{${col.title}}`;
    const at = el?.selectionStart ?? expression.length;
    const end = el?.selectionEnd ?? at;
    setExpression(expression.slice(0, at) + piece + expression.slice(end));
    el?.focus();
  };

  const shown = columns.filter((c) => c.dataType !== 'actions' && c.dataType !== 'button');
  const example = shown.length > 1 ? `{${shown[0].title}} * {${shown[1].title}}` : `{${shown[0]?.title ?? 'Price'}} * 2`;

  return (
    <form
      className="cg-calc-panel"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <label className="cg-calc-field" htmlFor={`${id}-name`}>
        {t('calcColumnName')}
      </label>
      <input id={`${id}-name`} className="cg-input" value={title} autoFocus onChange={(e) => setTitle(e.target.value)} autoComplete="off" />
      <label className="cg-calc-field" htmlFor={`${id}-expr`}>
        {t('calcColumnExpression')}
      </label>
      <input
        id={`${id}-expr`}
        ref={expressionRef}
        className={`cg-input${problem ? ' cg-invalid' : ''}`}
        value={expression}
        spellCheck={false}
        autoComplete="off"
        aria-invalid={problem ? true : undefined}
        aria-describedby={`${id}-help${problem ? ` ${id}-error` : ''}`}
        onChange={(e) => setExpression(e.target.value)}
      />
      <p id={`${id}-help`} className="cg-calc-help">
        {t('calcColumnHelp', { example })}
      </p>
      <div className="cg-calc-chips" role="group" aria-label={t('calcColumnInsert')}>
        {shown.map((c) => (
          <button key={c.key} type="button" className="cg-btn cg-btn-ghost cg-calc-chip" onClick={() => insert(c)}>
            {c.title}
          </button>
        ))}
      </div>
      <label className="cg-check-row">
        <input type="checkbox" className="cg-checkbox" checked={text} onChange={(e) => setText(e.target.checked)} />
        <span>{t('calcColumnText')}</span>
      </label>
      {problem && (
        <p id={`${id}-error`} className="cg-calc-error" role="alert">
          {problemText(problem, t)}
        </p>
      )}
      <button type="submit" className="cg-btn">
        {t('calcColumnSubmit')}
      </button>
      {calculated.length > 0 && (
        <ul className="cg-calc-list" aria-label={t('calcColumnList')}>
          {calculated.map((x) => (
            <li key={x.key}>
              <span className="cg-calc-name">{x.title}</span>
              <code className="cg-calc-expr">{x.expression}</code>
              <button type="button" className="cg-btn cg-btn-ghost" aria-label={t('calcColumnRemove', { title: x.title })} onClick={() => onRemove(x.key)}>
                {'×'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}
