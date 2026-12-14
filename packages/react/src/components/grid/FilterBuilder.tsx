import { useEffect, useMemo, useRef, useState } from 'react';
import type { ColumnDef, CompoundFilter, GridEngine } from '@cobalt-grid/core';
import { percentBoxText } from '@cobalt-grid/core/internal';
import { DATE_OPS, NUMBER_OPS, TEXT_OPS } from '@cobalt-grid/core/internal/lazy';
import { useEngineState } from '../../hooks/useEngineState.js';
import { buildFilter } from './ConditionEditor.js';
import { operatorChoices, type OperatorChoice } from './filterOps.js';
import { relativeChoices, RELATIVE_LABELS } from './filterParamsUi.js';
import {
  compoundFromTree,
  emptyGroup,
  newId,
  treeFromCompound,
  updateNode,
  type BuilderCondition,
  type BuilderGroup,
  type BuilderNode,
} from './filterTree.js';
import { resolveFilterType } from './layout.js';
import { createTranslator, type LocalePack, type LocaleCode, useLocaleText } from './locale.js';
import { filterToText } from '@cobalt-grid/core/internal/lazy';
import { ClearButton } from './ClearButton.js';

export interface FilterBuilderProps<T> {
  /** The engine whose compound filter is edited. */
  engine: GridEngine<T>;
  /** Words for the labels, as the grid's `localeText`. */
  localeText?: LocalePack | LocaleCode;
  /** BCP 47 locale for numbers and dates. */
  locale?: string;
  className?: string;
}

const offered = <T,>(c: ColumnDef<T>) => c.filterable !== false && c.dataType !== 'sparkline' && c.dataType !== 'actions';

/**
 * Builds the compound filter with nested AND and OR groups. It reads `engine.getState().compoundFilter`
 * and writes it with `engine.setCompoundFilter` as conditions are filled in. Conditions not yet filled in
 * are kept in the form and left out of the filter. A condition it cannot edit, such as a value list, is shown as text and kept.
 */
export function FilterBuilder<T>({ engine, localeText, className }: FilterBuilderProps<T>) {
  const pack = useLocaleText(localeText);
  const t = useMemo(() => createTranslator(pack), [pack]);
  const state = useEngineState(engine);
  const columns = useMemo(() => state.columns.filter(offered), [state.columns]);
  const byKey = useMemo(() => new Map(state.columns.map((c) => [c.key, c] as const)), [state.columns]);

  const choicesFor = (col: ColumnDef<T>): OperatorChoice[] => {
    const type = resolveFilterType(col);
    return operatorChoices(col, type === 'number' || type === 'bigint' ? NUMBER_OPS : type === 'date' ? DATE_OPS : TEXT_OPS, t);
  };
  const isPercentCol = (col: ColumnDef<T> | undefined) => col?.dataType === 'percent' && resolveFilterType(col) === 'number';
  const textOf = (colKey: string, v: unknown) => (isPercentCol(byKey.get(colKey)) && typeof v === 'number' ? percentBoxText(v) : String(v));

  const [tree, setTree] = useState<BuilderGroup>(() => treeFromCompound(state.compoundFilter, textOf));
  const applied = useRef<CompoundFilter | null>(state.compoundFilter);
  const dirty = useRef(false);

  const toFilter = (c: BuilderCondition) => {
    const col = byKey.get(c.colKey);
    if (!col) return null;
    const choices = choicesFor(col);
    const text = col.filterParams;
    return buildFilter(
      c.colKey,
      [{ id: c.id, op: c.op, v1: c.v1, v2: c.v2 }],
      choices,
      'AND',
      isPercentCol(col),
      { trim: text?.trimInput === true, caseSensitive: text?.caseSensitive === true && resolveFilterType(col) === 'text' }
    );
  };

  // Apply after a short pause once something was edited here
  useEffect(() => {
    if (!dirty.current) return;
    const handle = setTimeout(() => {
      dirty.current = false;
      const next = compoundFromTree(tree, toFilter);
      applied.current = next;
      engine.setCompoundFilter(next);
    }, 160);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree, engine]);

  // An edit still waiting when the builder closes is applied, not lost
  const latestTree = useRef(tree);
  latestTree.current = tree;
  const toFilterRef = useRef(toFilter);
  toFilterRef.current = toFilter;
  useEffect(
    () => () => {
      if (!dirty.current) return;
      dirty.current = false;
      engine.setCompoundFilter(compoundFromTree(latestTree.current, toFilterRef.current));
    },
    [engine]
  );

  // A change made elsewhere, such as clear filters, replaces what is shown
  useEffect(() => {
    if (state.compoundFilter === applied.current || dirty.current) return;
    applied.current = state.compoundFilter;
    setTree(treeFromCompound(state.compoundFilter, textOf));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.compoundFilter]);

  const edit = (next: BuilderGroup) => {
    dirty.current = true;
    setTree(next);
  };
  const patch = (id: number, change: Partial<BuilderCondition> | Partial<BuilderGroup>) =>
    edit(updateNode(tree, id, (n) => ({ ...n, ...change }) as BuilderNode));

  const newCondition = (): BuilderCondition => {
    const col = columns[0];
    const choices = col ? choicesFor(col) : [];
    const wanted = col?.filterParams?.defaultOperator;
    return { id: newId(), kind: 'cond', colKey: col?.key ?? '', op: wanted && choices.some((c) => c.key === wanted) ? wanted : (choices[0]?.key ?? 'contains'), v1: '', v2: '' };
  };

  const renderValue = (c: BuilderCondition, col: ColumnDef<T> | undefined, choice: OperatorChoice | undefined) => {
    if (choice?.valueless) return null;
    const type = col ? resolveFilterType(col) : 'text';
    const inputType = col?.dataType === 'time' ? 'time' : type === 'bigint' ? 'text' : type === 'number' ? 'number' : type === 'date' ? 'date' : 'text';
    const label = col ? `${t('filter')} ${col.title}` : t('filter');
    if (choice?.relative) {
      return (
        <select className="cg-input" value={c.v1} aria-label={t('opRelative')} onChange={(e) => patch(c.id, { v1: e.target.value })}>
          <option value="" />
          {relativeChoices(col?.filterParams).map((p) => (
            <option key={p} value={p}>
              {t(RELATIVE_LABELS[p])}
            </option>
          ))}
        </select>
      );
    }
    return (
      <>
        <span className="cg-clearable">
          <input className="cg-input" type={inputType} value={c.v1} aria-label={label} placeholder={t('filterPlaceholder')} onChange={(e) => patch(c.id, { v1: e.target.value })} />
          <ClearButton show={c.v1 !== ''} t={t} onClear={() => patch(c.id, { v1: '' })} />
        </span>
        {choice?.between && (
          <>
            <span className="cg-filter-and">{t('and')}</span>
            <span className="cg-clearable">
              <input className="cg-input" type={inputType} value={c.v2} aria-label={t('opBetween')} onChange={(e) => patch(c.id, { v2: e.target.value })} />
              <ClearButton show={c.v2 !== ''} t={t} onClear={() => patch(c.id, { v2: '' })} />
            </span>
          </>
        )}
      </>
    );
  };

  const renderNode = (n: BuilderNode, parent: BuilderGroup, depth: number): React.ReactNode => {
    if (n.kind === 'raw') {
      const col = byKey.get(n.filter.colKey);
      return (
        <div key={n.id} className="cg-builder-row">
          <span className="cg-builder-fixed">
            {col?.title ?? n.filter.colKey} {String(n.filter.operator === 'notIn' ? t('opNotEquals') : t('opEquals'))}{' '}
            {Array.isArray(n.filter.value) ? n.filter.value.map((v) => String(v)).join(', ') : filterToText(n.filter, col)}
          </span>
          <RemoveButton label={t('filterRemoveCondition')} onClick={() => edit(updateNode(tree, n.id, () => null))} />
        </div>
      );
    }
    if (n.kind === 'group') return renderGroup(n, depth, parent);
    const col = byKey.get(n.colKey);
    const choices = col ? choicesFor(col) : [];
    const choice = choices.find((x) => x.key === n.op);
    return (
      <div key={n.id} className="cg-builder-row" role="group" aria-label={t('filterCondition')}>
        <select
          className="cg-input"
          value={n.colKey}
          aria-label={t('builderColumn')}
          onChange={(e) => {
            const next = byKey.get(e.target.value);
            const first = next ? choicesFor(next)[0]?.key : undefined;
            patch(n.id, { colKey: e.target.value, op: first ?? 'contains', v1: '', v2: '' });
          }}
        >
          {!col && <option value={n.colKey}>{n.colKey}</option>}
          {columns.map((c) => (
            <option key={c.key} value={c.key}>
              {c.title}
            </option>
          ))}
        </select>
        <select
          className="cg-input"
          value={n.op}
          aria-label={t('filterCondition')}
          onChange={(e) => {
            const picked = choices.find((x) => x.key === e.target.value);
            patch(n.id, { op: e.target.value, v1: picked?.relative ? (relativeChoices(col?.filterParams)[0] ?? '') : n.v1, v2: '' });
          }}
        >
          {!choice && <option value={n.op}>{n.op}</option>}
          {choices.map((o) => (
            <option key={o.key} value={o.key}>
              {o.label}
            </option>
          ))}
        </select>
        {renderValue(n, col, choice)}
        <RemoveButton label={t('filterRemoveCondition')} onClick={() => edit(updateNode(tree, n.id, () => null))} />
      </div>
    );
  };

  const renderGroup = (g: BuilderGroup, depth: number, parent: BuilderGroup | null): React.ReactNode => (
    <div key={g.id} className={`cg-builder-group${depth > 0 ? ' cg-builder-nested' : ''}`} role="group" aria-label={`${t('builderGroup')} ${depth + 1}`}>
      <div className="cg-builder-head">
        <select
          className="cg-input cg-filter-join"
          value={g.logic}
          aria-label={t('filterJoin')}
          onChange={(e) => patch(g.id, { logic: e.target.value === 'OR' ? 'OR' : 'AND' })}
        >
          <option value="AND">{t('and')}</option>
          <option value="OR">{t('or')}</option>
        </select>
        <button
          type="button"
          className="cg-btn"
          disabled={columns.length === 0}
          onClick={() => edit(updateNode(tree, g.id, (n) => ({ ...(n as BuilderGroup), children: [...(n as BuilderGroup).children, newCondition()] })))}
        >
          {t('filterAddCondition')}
        </button>
        <button
          type="button"
          className="cg-btn"
          onClick={() => edit(updateNode(tree, g.id, (n) => ({ ...(n as BuilderGroup), children: [...(n as BuilderGroup).children, emptyGroup(g.logic === 'AND' ? 'OR' : 'AND')] })))}
        >
          {t('builderAddGroup')}
        </button>
        {parent && <RemoveButton label={t('builderRemoveGroup')} onClick={() => edit(updateNode(tree, g.id, () => null))} />}
      </div>
      {g.children.length === 0 && <div className="cg-filter-note">{t('builderEmpty')}</div>}
      {g.children.map((c) => renderNode(c, g, depth + 1))}
    </div>
  );

  return <div className={`cg-filter-builder${className ? ` ${className}` : ''}`}>{renderGroup(tree, 0, null)}</div>;
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="cg-btn cg-btn-ghost" aria-label={label} title={label} onClick={onClick}>
      ×
    </button>
  );
}
