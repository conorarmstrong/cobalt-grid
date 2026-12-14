import { afterEach, describe, expect, it } from 'vitest';
import type { ColumnDef, GridRow } from '../types.js';
import { buildChartData, type ChartModel } from '../internal/chart-data.js';
import { buildDomain } from '../internal/chart-math.js';
import { propertyDateText } from '../internal/property-grid.js';
import { pivotRecordText } from '../internal/pivot-panel.js';

type Rec = Record<string, unknown>;
const t = (_k: 'rowLabel', v?: Record<string, string | number>) => `Row ${v?.n}`;
const cols: ColumnDef<Rec>[] = [
  { key: 'team', title: 'Team' },
  { key: 'qty', title: 'Qty', dataType: 'number' },
  { key: 'day', title: 'Day', dataType: 'date' },
];
const rowsOf = (data: Rec[]): GridRow<Rec>[] => data.map((d, i) => ({ id: i, data: d, kind: 'data' }) as unknown as GridRow<Rec>);
const build = (model: ChartModel, data: Rec[]) => {
  const rows = rowsOf(data);
  return buildChartData(model, rows, cols, (r, c) => rows[r].data[cols[c].key], t);
};

const zone = process.env.TZ;
afterEach(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

describe('chart data', () => {
  it('leaves blanks out of an aggregate instead of counting them as zero', () => {
    const data = [
      { team: 'a', qty: 4 },
      { team: 'a', qty: null },
      { team: 'a', qty: '' },
      { team: 'a', qty: undefined },
      { team: 'a', qty: 8 },
    ];
    for (const [aggregation, want] of [['avg', 6], ['min', 4], ['count', 2], ['sum', 12]] as const) {
      expect(build({ type: 'bar', category: 'team', series: ['qty'], aggregation }, data).data[0].value).toBe(want);
    }
  });

  it('aggregates every row, and says when it drew fewer points than there were', () => {
    const data = Array.from({ length: 6000 }, (_, i) => ({ team: i < 5500 ? 'a' : 'b', qty: 1 }));
    const sum = build({ type: 'bar', category: 'team', series: ['qty'], aggregation: 'sum' }, data);
    expect(sum.data.map((d) => d.value)).toEqual([5500, 500]);
    expect(sum.truncated).toBeFalsy();
    const plain = build({ type: 'bar', category: 'team', series: ['qty'] }, data);
    expect(plain.data).toHaveLength(5000);
    expect(plain.truncated).toBe(true);
    const unique = Array.from({ length: 6000 }, (_, i) => ({ team: `t${i}`, qty: 1 }));
    const many = build({ type: 'bar', category: 'team', series: ['qty'], aggregation: 'sum' }, unique);
    expect(many.data).toHaveLength(5000);
    expect(many.truncated).toBe(true);
  });

  it('labels a date by the day it shows, in a zone east of UTC, and survives an invalid one', () => {
    process.env.TZ = 'Europe/Helsinki';
    const out = build({ type: 'line', category: 'day', series: ['qty'], timeAxis: true }, [
      { day: new Date(2026, 6, 1), qty: 1 },
      { day: new Date(NaN), qty: 2 },
    ]);
    expect(out.data.map((d) => d.label)).toEqual(['2026-07-01']);
    const labelled = build({ type: 'bar', category: 'day', series: ['qty'] }, [
      { day: new Date(2026, 6, 1), qty: 1 },
      { day: new Date(NaN), qty: 2 },
    ]);
    expect(labelled.data[0].label).toBe('2026-07-01');
    expect(() => labelled.data[1].label).not.toThrow();
  });

  it('places a time axis point at the wall clock day', () => {
    process.env.TZ = 'Europe/Helsinki';
    const out = build({ type: 'line', category: 'day', series: ['qty'], timeAxis: true }, [{ day: new Date(2026, 6, 1), qty: 1 }]);
    expect(out.data[0].x).toBe(Date.UTC(2026, 6, 1));
  });

  it('shows a property date and a drill-down date by their day, and does not throw on an invalid one', () => {
    process.env.TZ = 'Europe/Helsinki';
    expect(propertyDateText(new Date(2026, 6, 1))).toBe('2026-07-01');
    expect(pivotRecordText(new Date(2026, 6, 1))).toBe('2026-07-01');
    expect(() => pivotRecordText(new Date(NaN))).not.toThrow();
  });

  it('builds a domain for values far below one', () => {
    const d = buildDomain([1e-120]);
    expect(Number.isFinite(d.max)).toBe(true);
  });
});
