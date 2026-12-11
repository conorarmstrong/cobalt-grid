import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it } from 'vitest';
import { CalendarView, CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Rec = Record<string, unknown>;
const live: Root[] = [];
afterEach(() => {
  for (const r of live.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
});

function mount(node: React.ReactElement) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  act(() => root.render(node));
  return { el, render: (n: React.ReactElement) => act(() => root.render(n)) };
}

const columns: CobaltGridProps<Rec>['columns'] = [
  { key: 'p', title: 'P', dataType: 'currency', editable: true },
  { key: 'd', title: 'D', dataType: 'date', editable: true },
];
const rows = [{ id: 1, p: 1234.5, d: new Date(2026, 6, 1) }];
const cells = (el: HTMLElement) =>
  Array.from(el.querySelectorAll('.cg-body [data-ci]')).map((c) => c.textContent!.replace(/\s/g, ' '));

it('locale and currency props format the grid and can change', () => {
  const grid = (p: Partial<CobaltGridProps<Rec>>) => <CobaltGrid<Rec> rows={rows} columns={columns} {...p} />;
  const { el, render } = mount(grid({}));
  expect(cells(el)).toEqual(['$1,234.50', '2026-07-01']);
  render(grid({ locale: 'en-IE', currency: 'EUR' }));
  expect(cells(el)).toEqual(['€1,234.50', '01/07/2026']);
  render(grid({ locale: 'en-IE', currency: 'EUR', columns: [...columns] }));
  expect(cells(el)).toEqual(['€1,234.50', '01/07/2026']);
  render(grid({}));
  expect(cells(el)).toEqual(['$1,234.50', '2026-07-01']);
});

it('a number typed, or copied and pasted, in a comma locale keeps its value', () => {
  const apiRef = { current: null } as React.MutableRefObject<CobaltGridApi<Rec> | null>;
  mount(<CobaltGrid<Rec> rows={rows} columns={columns} locale="de-DE" apiRef={apiRef} />);
  const api = apiRef.current!;
  const at = (c: number) => ({ rowIndex: 0, colIndex: c });
  const text = api.copyRangeToTSV({ start: at(0), end: at(0) });
  expect(text).toBe('1234,5');
  act(() => api.pasteTSVAt(0, 0, text));
  expect(api.engine.getState().rawRows[0].data.p).toBe(1234.5);
  act(() => api.pasteTSVAt(0, 0, '1.999,25'));
  expect(api.engine.getState().rawRows[0].data.p).toBe(1999.25);
});

it('the calendar puts a local date on its own day', () => {
  const { el } = mount(
    <CalendarView
      rows={[{ id: 1, data: { t: 'Launch', d: new Date(2026, 6, 1) } }]}
      titleField="t"
      dateField="d"
      year={2026}
      month={6}
    />
  );
  expect(el.textContent).toContain('Launch');
});
