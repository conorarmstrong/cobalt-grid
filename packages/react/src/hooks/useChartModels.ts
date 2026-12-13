import { useRef, useState } from 'react';
import type { ChartModel } from '../components/IntegratedChart.js';

/** What changed in the list of chart models. */
export interface ChartModelsChange {
  type: 'created' | 'updated' | 'removed' | 'restored';
  /** The chart that was created, updated or removed */
  id?: string;
}

let seq = 0;
const give = (m: ChartModel): ChartModel => ({ ...m, id: m.id ?? `chart-${++seq}` });

/** The charts made from models: the list, the open chart builder, and the methods behind `api.createChart` and its kin. */
export function useChartModels(
  initial: ChartModel[] | undefined,
  onChange: ((models: ChartModel[], change: ChartModelsChange) => void) | undefined
) {
  const [models, setModels] = useState<ChartModel[]>(() => (initial ?? []).map(give));
  /** `'new'` for a chart being made, an id for a chart being changed */
  const [builder, setBuilder] = useState<string | null>(null);
  const ref = useRef(models);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const commit = (next: ChartModel[], change: ChartModelsChange) => {
    setModels((ref.current = next));
    onChangeRef.current?.(next, change);
  };
  // Every method reads the list through a ref, so the ones made on the first render stay right
  const edit = (id: string, type: 'updated' | 'removed', map: (m: ChartModel) => ChartModel[]): boolean =>
    ref.current.some((m) => m.id === id) && (commit(ref.current.flatMap((m) => (m.id === id ? map(m) : [m])), { type, id }), true);
  const api = {
    createChart: (model: ChartModel): ChartModel => {
      const made = give(model);
      commit([...ref.current.filter((m) => m.id !== made.id), made], { type: 'created', id: made.id });
      return made;
    },
    updateChart: (id: string, changes: Partial<ChartModel>): boolean => edit(id, 'updated', (m) => [{ ...m, ...changes, id }]),
    removeChart: (id: string): boolean => edit(id, 'removed', () => []),
    getChartModels: (): ChartModel[] => ref.current,
    setChartModels: (list: ChartModel[]) => commit(list.map(give), { type: 'restored' }),
    openChartBuilder: (id?: string) => setBuilder(id ?? 'new'),
  };

  return { models, builder, setBuilder, api, active: models.length > 0 || builder !== null };
}

/** The type of what the hook returns */
export type ChartModelsHook = ReturnType<typeof useChartModels>;
