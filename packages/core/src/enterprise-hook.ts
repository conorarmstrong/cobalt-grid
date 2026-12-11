import type { EnterpriseLabels, createEnterprisePipelineHook } from './enterprise-engine.js';
import type { RowPipelineHook } from './grid-engine.js';
import { enterprisePart } from './lazy.js';
import type { GridState } from './types.js';

type RealHook<T> = ReturnType<typeof createEnterprisePipelineHook<T>>;

/**
 * The pipeline hook for grouping, tree data, pivot, master-detail and grand totals. It does nothing
 * until one of them is on. Then it loads the code that does the work, and the rows are laid out again
 * when that has arrived.
 */
export function createLazyEnterpriseHook<T = Record<string, unknown>>(options: { labels?: EnterpriseLabels } = {}): RowPipelineHook<T> & {
  setLabels(labels: EnterpriseLabels | undefined): void;
} {
  let labels = options.labels;
  let real: RealHook<T> | null = null;
  const take = (): RealHook<T> | null => {
    const mod = enterprisePart.get();
    if (!mod) {
      enterprisePart.request();
      return null;
    }
    return (real ??= mod.createEnterprisePipelineHook<T>({ labels }));
  };
  const pivotOn = (s: GridState<T>): boolean => s.pivot.enabled && s.pivot.valueColumns.length > 0;
  return {
    setLabels(next) {
      labels = next;
      real?.setLabels(next);
    },
    onReady(notify) {
      return enterprisePart.subscribe(() => {
        if (enterprisePart.status() === 'ready') notify();
      });
    },
    transformRows(rows, state) {
      if (!pivotOn(state) && !state.treeData.enabled && state.grouping.columns.length === 0 && !state.masterDetail.enabled) return rows;
      return take()?.transformRows?.(rows, state) ?? rows;
    },
    grandTotal(rows, state) {
      if (!state.totals?.grandTotal) return null;
      return take()?.grandTotal?.(rows, state) ?? null;
    },
    serverGrandTotal(values, state) {
      if (!state.totals?.grandTotal) return null;
      return take()?.serverGrandTotal?.(values, state) ?? null;
    },
    transformColumns(columns, state) {
      if (!pivotOn(state)) return columns;
      return take()?.transformColumns?.(columns, state) ?? columns;
    },
  };
}
