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
