import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CobaltGrid, type CobaltGridProps } from '../components/CobaltGrid.js';

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

const ROWS: Rec[] = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, team: i % 2 ? 'a' : 'b', qty: i * 10 }));

function mount(props: Partial<CobaltGridProps<Rec>>) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={ROWS}
        columns={[
          { key: 'team', title: 'Team', width: 100 },
          {
            key: 'qty',
            title: 'Qty',
            dataType: 'number',
            width: 100,
            aggFunc: 'sum',
            groupCellRenderer: ({ value }) => <b className="mine-cell">{`sum ${String(value)}`}</b>,
          },
        ]}
        getRowId={(d) => d.id as number}
        rowHeight={30}
        grouping={{ columns: ['team'], expandedGroups: {}, defaultExpanded: false }}
        {...props}
      />
    )
  );
  live.push({ root, container });
  return container;
}

describe('draw group rows yourself', () => {
  it('uses the built-in label without a renderer', () => {
    const c = mount({});
    expect(c.querySelector('.cg-group-label')).not.toBeNull();
  });

  it('draws the label with groupRowRenderer, and toggles from it', () => {
    const c = mount({
      groupRowRenderer: ({ value, count, field, title, depth, expanded, toggle }) => (
        <button type="button" className="mine-label" data-info={`${String(field)}|${title}|${depth}|${String(expanded)}`} onClick={(e) => { e.stopPropagation(); toggle(); }}>
          {`${String(value)} (${count})`}
        </button>
      ),
    });
    expect(c.querySelector('.cg-group-label')).toBeNull();
    const labels = Array.from(c.querySelectorAll<HTMLElement>('.mine-label'));
    expect(labels.map((l) => l.textContent)).toEqual(['b (3)', 'a (3)']);
    expect(labels[0].dataset.info).toBe('team|Team|0|false');
    act(() => labels[0].click());
    expect(c.querySelectorAll('.cg-row').length).toBeGreaterThan(2);
  });

  it('draws aggregate cells of group rows with groupCellRenderer', () => {
    const c = mount({});
    expect(Array.from(c.querySelectorAll('.mine-cell')).map((e) => e.textContent)).toEqual(['sum 60', 'sum 90']);
  });
});
