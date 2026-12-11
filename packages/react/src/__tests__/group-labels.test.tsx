import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { EnterpriseLabels } from '@cobalt-grid/core';
import { useCobaltGrid, type UseCobaltGridResult } from '../hooks/useCobaltGrid.js';

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const cleanups: Array<() => void> = [];
afterEach(() => cleanups.splice(0).forEach((fn) => fn()));

const rows: Rec[] = [{ team: 'red' }, { team: null }];
const columns = [{ key: 'team', title: 'Team' }];
const de: EnterpriseLabels = { blank: '(Leer)' };

function mount(initial: EnterpriseLabels | undefined) {
  const result = { current: undefined as unknown as UseCobaltGridResult<Rec>, setLabels: (_l: EnterpriseLabels | undefined) => {} };
  function Probe() {
    const [labels, setLabels] = React.useState(initial);
    result.setLabels = setLabels;
    result.current = useCobaltGrid<Rec>({
      rows,
      columns,
      labels,
      grouping: { columns: ['team'], expandedGroups: {}, defaultExpanded: true },
    });
    return null;
  }
  const el = document.createElement('div');
  const root = createRoot(el);
  act(() => root.render(<Probe />));
  cleanups.push(() => act(() => root.unmount()));
  return result;
}

const groups = (r: { current: UseCobaltGridResult<Rec> }) =>
  r.current.engine
    .getState()
    .processedRows.filter((x) => x.kind === 'group')
    .map((x) => [x.groupKey, x.groupValue]);

describe('useCobaltGrid locale and formulas', () => {
  it('reads numeric dates in formulas by the grid locale', () => {
    const read = (locale?: string) => {
      const result = { current: undefined as unknown as UseCobaltGridResult<Rec> };
      function Probe() {
        result.current = useCobaltGrid<Rec>({
          rows: [{ id: 1, data: { a: 0 }, formulas: { a: '=DATEVALUE("3/5/2024")' } }] as never,
          columns: [{ key: 'a', title: 'A', dataType: 'number' }],
          locale,
        });
        return null;
      }
      const root = createRoot(document.createElement('div'));
      act(() => root.render(<Probe />));
      cleanups.push(() => act(() => root.unmount()));
      return result.current.getEvaluatedValue(0, 0);
    };
    const may3 = Date.UTC(2024, 4, 3) / 86400000 + 25569;
    const mar5 = Date.UTC(2024, 2, 5) / 86400000 + 25569;
    expect(read(undefined)).toBe(mar5);
    expect(read('de-DE')).toBe(may3);
  });
});

describe('useCobaltGrid labels', () => {
  it('shows translated blank groups with the same keys', () => {
    expect(groups(mount(undefined))).toEqual([['team=red', 'red'], ['team=(Blank)', '(Blank)']]);
    expect(groups(mount(de))).toEqual([['team=red', 'red'], ['team=(Blank)', '(Leer)']]);
  });

  it('follows a change of labels', () => {
    const r = mount(undefined);
    act(() => r.setLabels(de));
    expect(groups(r)[1]).toEqual(['team=(Blank)', '(Leer)']);
  });
});
