import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { CalculatedColumn, ColumnDef } from '@cobalt-grid/core';
import { expressionPart } from '../components/lazyParts.js';
import type { CalculatedColumnProblem } from '../components/grid/calculatedColumns.js';

const idle = () => 'idle' as const;

export type { CalculatedColumnProblem };

/** What `api.addCalculatedColumn` resolves with. */
export type AddCalculatedColumnResult = { ok: true } | { ok: false; problem: CalculatedColumnProblem };

interface Options {
  initial: CalculatedColumn[] | undefined;
  onChange: ((columns: CalculatedColumn[]) => void) | undefined;
}

/**
 * Gives every column with an `expression`, and every column a user added, a `valueGetter` that
 * works the expression out. It also reads `cellClassRules` and `editableWhen`. The expression reader is a lazy part, so until it loads those columns
 * are empty. Without any expression column the columns come back as they went in.
 */
export function useCalculatedColumns<T, C extends ColumnDef<T>>(columns: C[], { initial, onChange }: Options) {
  const [specs, setSpecs] = useState<CalculatedColumn[]>(() => initial ?? []);
  const specsRef = useRef(specs);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  useSyncExternalStore(expressionPart.subscribe, expressionPart.status, idle);
  const mod = expressionPart.get();
  const needs = specs.length > 0 || columns.some((c) => c.expression !== undefined || c.cellClassRules !== undefined || c.editableWhen !== undefined);

  useEffect(() => {
    if (needs) expressionPart.request();
  }, [needs]);

  const withCalculated = useMemo<C[]>(() => {
    if (!needs) return columns;
    if (mod) return mod.withExpressionColumns(columns, specs) as C[];
    // Until the reader has loaded the columns are there and empty
    const added = specs
      .filter((x) => !columns.some((c) => c.key === x.key))
      .map((x) => ({ key: x.key, title: x.title, dataType: x.dataType ?? 'number', editable: false, expression: x.expression }) as unknown as C);
    return [...columns, ...added].map((c) => {
      const open = c.expression !== undefined && !c.valueGetter ? { ...c, editable: false, valueGetter: () => undefined } : c;
      return open.editableWhen !== undefined ? { ...open, editable: false } : open;
    });
  }, [columns, specs, mod, needs]);

  const add = useCallback(
    (spec: CalculatedColumn): CalculatedColumnProblem | null => {
      const part = expressionPart.get();
      if (!part) return { code: 'syntax' };
      const problem = part.checkCalculatedColumn(spec, columns, specsRef.current);
      if (problem) return problem;
      const next = [...specsRef.current, spec];
      specsRef.current = next;
      setSpecs(next);
      onChangeRef.current?.(next);
      return null;
    },
    [columns]
  );

  const addAsync = useCallback(
    async (spec: CalculatedColumn): Promise<AddCalculatedColumnResult> => {
      try {
        await expressionPart.load();
      } catch {
        // The reader could not be fetched. Asking again later may work.
        return { ok: false, problem: { code: 'syntax' } };
      }
      const problem = add(spec);
      return problem ? { ok: false, problem } : { ok: true };
    },
    [add]
  );

  const remove = useCallback((key: string) => {
    if (!specsRef.current.some((x) => x.key === key)) return;
    const next = specsRef.current.filter((x) => x.key !== key);
    specsRef.current = next;
    setSpecs(next);
    onChangeRef.current?.(next);
  }, []);

  return { columns: withCalculated, specs, add, addAsync, remove, part: mod };
}
