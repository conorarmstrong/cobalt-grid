import { describe, it, expect, vi } from 'vitest';
import { GridEngine, preload, createEnterprisePipelineHook, savePivotLayout, getPivotLayoutNames, onPivotChanged, type ColumnDef, type SerializedGridState } from '../index';

interface Sale {
  id: string;
  region: string;
  country: string;
  product: string;
  revenue: number;
}
const data: Sale[] = [
  { id: '1', region: 'EMEA', country: 'UK', product: 'A', revenue: 100 },
  { id: '2', region: 'AMER', country: 'US', product: 'B', revenue: 40 },
];
const cols: ColumnDef<Sale>[] = [
  { key: 'region', title: 'Region' },
  { key: 'country', title: 'Country' },
  { key: 'product', title: 'Product', pivotable: false },
  { key: 'revenue', title: 'Revenue', dataType: 'number', aggFunc: 'sum' },
];
const make = () => {
  const engine = new GridEngine<Sale>({ rows: data, columns: cols });
  engine.registerPipelineHook(createEnterprisePipelineHook<Sale>());
  return engine;
};
const pv = (extra: Record<string, unknown>) =>
  ({ pivot: { enabled: true, rowGroupColumns: ['region'], pivotColumns: ['country'], valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }], ...extra } }) as unknown as Partial<SerializedGridState>;

describe('restoreState pivot settings', () => {
  it('drops a date part key that is not a part', () => {
    const engine = make();
    const report = engine.restoreState(pv({ rowGroupColumns: ['region', 'region::year', 'region::bogus', 'ghost::year'] }));
    expect(report.dropped.map((d) => d.path)).toEqual(['pivot.rowGroupColumns']);
    expect(engine.getState().pivot.rowGroupColumns).toEqual(['region', 'region::year']);
  });
  it('drops a layout, grand total places, filterColumns and heatMap that are not valid', () => {
    const engine = make();
    const report = engine.restoreState(
      pv({ layout: 'wide', grandTotalRow: 'middle', grandTotalColumn: 3, filterColumns: ['ghost', 'country', 'product'], heatMap: { colours: ['red'], scope: 'table' } })
    );
    const paths = report.dropped.map((d) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['pivot.layout', 'pivot.grandTotalRow', 'pivot.grandTotalColumn', 'pivot.filterColumns', 'pivot.heatMap']));
    const p = engine.getState().pivot;
    expect(p.layout).toBeUndefined();
    expect(p.grandTotalRow).toBeUndefined();
    expect(p.grandTotalColumn).toBeUndefined();
    expect(p.filterColumns).toEqual(['country']);
    expect(p.heatMap).toBeUndefined();
    expect(p.enabled).toBe(true);
  });

  it('keeps valid ones', () => {
    const engine = make();
    const report = engine.restoreState(pv({ layout: 'compact', grandTotalRow: 'top', grandTotalColumn: 'left', filterColumns: ['country'], heatMap: { colours: ['#fff', '#000000'], scope: 'column' } }));
    expect(report.dropped).toEqual([]);
    const p = engine.getState().pivot;
    expect([p.layout, p.grandTotalRow, p.grandTotalColumn, p.filterColumns]).toEqual(['compact', 'top', 'left', ['country']]);
    expect(p.heatMap).toEqual({ colours: ['#fff', '#000000'], scope: 'column' });
    expect(engine.restoreState(pv({ heatMap: true })).dropped).toEqual([]);
    expect(engine.getState().pivot.heatMap).toBe(true);
    expect(engine.restoreState(pv({ heatMap: 'hot' })).dropped.map((d) => d.path)).toEqual(['pivot.heatMap']);
  });

  it('drops pivotable false columns', () => {
    const engine = make();
    const report = engine.restoreState(pv({ rowGroupColumns: ['product', 'region'] }));
    expect(report.dropped.length).toBeGreaterThan(0);
    expect(engine.getState().pivot.rowGroupColumns).toEqual(['region']);
  });

  it('rolls back when the new pivot throws while computing', () => {
    const engine = make();
    engine.restoreState(pv({ layout: 'outline' }));
    const before = engine.getState().pivot;
    const spy = vi.spyOn(engine, 'recompute').mockImplementationOnce(() => {
      throw new Error('boom');
    });
    const report = engine.restoreState(pv({ layout: 'compact' }));
    spy.mockRestore();
    expect(report.dropped.some((d) => d.path === 'state')).toBe(true);
    expect(engine.getState().pivot).toEqual(before);
  });
});

describe('setPivot and pivotable false', () => {
  it('leaves the column out, with a warning', async () => {
    await preload('enterprise');
    const engine = make();
    vi.stubEnv('NODE_ENV', 'development');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    engine.setPivot({ enabled: true, rowGroupColumns: ['product', 'region'], filterColumns: ['product'], valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }] });
    const p = engine.getState().pivot;
    expect(p.rowGroupColumns).toEqual(['region']);
    expect(p.filterColumns).toEqual([]);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
    vi.unstubAllEnvs();
  });
});

describe('saved pivot layouts in serializeState', () => {
  it('are absent with none, saved with some, and restored', () => {
    const a = make();
    expect(a.serializeState().pivotLayouts).toBeUndefined();
    a.setPivot({ enabled: true, rowGroupColumns: ['region'], valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }] });
    savePivotLayout(a, 'one');
    const saved = JSON.parse(JSON.stringify(a.serializeState())) as SerializedGridState;
    expect(Object.keys(saved.pivotLayouts ?? {})).toEqual(['one']);
    const b = make();
    // Restored before the layouts part is used: kept, and handed over once it is
    b.restoreState(saved);
    expect(Object.keys(b.serializeState().pivotLayouts ?? {})).toEqual(['one']);
    expect(getPivotLayoutNames(b)).toEqual(['one']);
  });

  it('ignores a layout that is not an object when read', () => {
    const b = make();
    expect(b.restoreState({ pivotLayouts: { ok: {}, bad: 3 } } as unknown as Partial<SerializedGridState>).dropped).toEqual([]);
    expect(getPivotLayoutNames(b)).toEqual(['ok']);
  });

  it('tells onPivotChanged when a restore brings layouts', () => {
    const b = make();
    const seen: string[] = [];
    onPivotChanged(b, (e) => seen.push(e.type + ':' + e.layouts.join()));
    b.restoreState({ pivotLayouts: { one: {} } } as unknown as Partial<SerializedGridState>);
    expect(seen).toEqual(['layouts:one']);
  });
});
