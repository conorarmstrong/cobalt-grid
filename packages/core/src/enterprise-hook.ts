import type { EnterpriseLabels, createEnterprisePipelineHook } from './enterprise-engine.js';
import type { RowPipelineHook } from './grid-engine.js';
import { enterprisePart, pipelinePart } from './internal/lazy-parts.js';
import type { GridState } from './types.js';

type RealHook<T> = ReturnType<typeof createEnterprisePipelineHook<T>>;

/**
 * The pipeline hook for grouping, tree data, pivot, master-detail and grand totals. It does nothing
 * until one of them is on. Then it loads the code that does the work, and the rows are laid out again
 * when that has arrived.
 */
export function createLazyEnterpriseHook<T = Record<string, unknown>>(options: { labels?: EnterpriseLabels } = {}): RowPipelineHook<T> & {
  setLabels(labels: EnterpriseLabels | undefined): void;
  getLabels(): EnterpriseLabels | undefined;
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
  const needed = (s: GridState<T>): boolean => pivotOn(s) || s.treeData.enabled || s.grouping.columns.length > 0 || s.masterDetail.enabled;
  // Once the page is quiet, so a grid that turns one of these on later has it at once. The filter and sort code is the same.
  if (typeof window !== 'undefined') {
    const idle = (): void => {
      enterprisePart.request();
      pipelinePart.request();
    };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(idle, { timeout: 3000 });
    else setTimeout(idle, 500);
  }
  return {
    getLabels: () => labels,
    setLabels(next) {
      labels = next;
      real?.setLabels(next);
    },
    onReady(notify) {
      return enterprisePart.subscribe(() => {
        if (enterprisePart.status() === 'ready') notify();
      });
    },
    get treeFilter() {
      return enterprisePart.get() ? take()?.treeFilter : undefined;
    },
    get treeOps() {
      return enterprisePart.get() ? take()?.treeOps : undefined;
    },
    sortRows(rows, state, options, refresh) {
      const mod = enterprisePart.get();
      if (mod) return mod.sortWithExtras(rows, state, options, refresh);
      // Named sort types, ranking and `postSort` need the part. Rows sort the plain way until it arrives.
      if (options.sortTypes || options.postSort || options.sortWorker || state.filterOptions?.search?.rank || state.columns.some((c) => c.sortType)) enterprisePart.request();
      return undefined;
    },
    // Rows filter the plain way until the part arrives, which `sortRows` has asked for
    filterRows: (...args) => (enterprisePart.get() ? take()?.filterRows?.(...args) : undefined),
    // With the part loaded, the hook filters and sorts the rows it lays out, so they do not wait for the filter and sort part
    handlesFilterSort: (state) => needed(state) && !!enterprisePart.get(),
    pending: (state) => needed(state) && !enterprisePart.get(),
    transformRows(rows, state, options, refresh) {
      if (!needed(state)) return rows;
      // Until the code has loaded the rows would be the raw records, which are not what was asked for
      return take()?.transformRows?.(rows, state, options, refresh) ?? [];
    },
    grandTotal(rows, state) {
      if (!state.totals?.grandTotal) return null;
      return take()?.grandTotal?.(rows, state) ?? null;
    },
    serverGrandTotal(values, state) {
      if (!state.totals?.grandTotal && !pivotOn(state)) return null;
      return take()?.serverGrandTotal?.(values, state) ?? null;
    },
    transformColumns(columns, state) {
      if (!pivotOn(state)) return columns;
      return take()?.transformColumns?.(columns, state) ?? columns;
    },
  };
}
