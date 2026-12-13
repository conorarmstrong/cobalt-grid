import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { useCobaltGrid } from '../hooks/useCobaltGrid.js';
import {
  GridPartsBody,
  GridPartsCell,
  GridPartsHeader,
  GridPartsRoot,
  GridPartsRow,
  useGridParts,
} from '../parts.js';

type Rec = { id: number; name: string; qty: number };

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
const cleanups: Array<() => void> = [];
afterEach(() => cleanups.splice(0).forEach((fn) => fn()));

const columns = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'qty', title: 'Qty', width: 80 },
];
const rows = (n: number): Rec[] => Array.from({ length: n }, (_, i) => ({ id: i, name: `n${n - i}`, qty: i }));

const engineRef: { current: ReturnType<typeof useCobaltGrid<Rec>> | null } = { current: null };

function Basic({ data, custom }: { data: Rec[]; custom?: boolean }) {
  const api = useCobaltGrid<Rec>({ rows: data, columns });
  engineRef.current = api;
  return (
    <GridPartsRoot api={api} rowHeight={20} height={100} data-testid="root">
      <GridPartsHeader />
      {custom ? (
        <GridPartsBody<Rec>>
          {(row, index) => (
            <GridPartsRow key={row.id} row={row} index={index} className="mine">
              <GridPartsCell row={row} column={api.state.visibleColumns[0]}>
                {`#${row.data.name}`}
              </GridPartsCell>
            </GridPartsRow>
          )}
        </GridPartsBody>
      ) : (
        <GridPartsBody />
      )}
    </GridPartsRoot>
  );
}

function mount(node: React.ReactNode): HTMLElement {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(node));
  cleanups.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  return container;
}

describe('grid parts', () => {
  it('draws a header and only the rows near the window', () => {
    const el = mount(<Basic data={rows(1000)} />);
    expect(el.querySelectorAll('[role="columnheader"]').length).toBe(2);
    const drawn = el.querySelectorAll('[role="row"][data-row]').length;
    expect(drawn).toBeGreaterThan(0);
    expect(drawn).toBeLessThan(40);
    expect(el.querySelector('[role="rowgroup"]')?.getAttribute('style')).toContain('height: 20000px');
    expect(el.querySelector('[role="grid"]')?.getAttribute('aria-rowcount')).toBe('1001');
  });

  it('is reachable by keyboard and takes an aria-label', () => {
    const data = rows(3);
    function Labelled({ tabIndex }: { tabIndex?: number }) {
      const api = useCobaltGrid<Rec>({ rows: data, columns });
      return (
        <GridPartsRoot api={api} aria-label="People" {...(tabIndex === undefined ? {} : { tabIndex })}>
          <GridPartsBody />
        </GridPartsRoot>
      );
    }
    const el = mount(<Labelled />);
    expect(el.querySelector('[role="grid"]')?.getAttribute('tabindex')).toBe('0');
    expect(el.querySelector('[role="grid"]')?.getAttribute('aria-label')).toBe('People');
    expect(mount(<Labelled tabIndex={-1} />).querySelector('[role="grid"]')?.getAttribute('tabindex')).toBe('-1');
  });

  it('shows the formatted value in each cell', () => {
    const el = mount(<Basic data={rows(3)} />);
    const first = el.querySelector('[data-row="0"]')!;
    expect(Array.from(first.querySelectorAll('[role="gridcell"]')).map((c) => c.textContent)).toEqual(['n3', '0']);
  });

  it('moves the window when the container scrolls', () => {
    const el = mount(<Basic data={rows(1000)} />);
    const grid = el.querySelector('[role="grid"]') as HTMLElement;
    act(() => {
      grid.scrollTop = 10000;
      grid.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    expect(el.querySelector('[data-row="0"]')).toBeNull();
    expect(el.querySelector('[data-row="500"]')).not.toBeNull();
  });

  it('sorts when a header cell is clicked and marks it', () => {
    const el = mount(<Basic data={rows(5)} />);
    const header = el.querySelector('[role="columnheader"]') as HTMLElement;
    expect(header.getAttribute('aria-sort')).toBe('none');
    act(() => header.click());
    expect(header.getAttribute('aria-sort')).toBe('ascending');
    const firstRow = el.querySelector('[role="row"][data-row]')!;
    expect(firstRow.querySelector('[role="gridcell"]')?.textContent).toBe('n1');
  });

  it('lets children replace rows and cells', () => {
    const el = mount(<Basic data={rows(3)} custom />);
    const row = el.querySelector('.mine')!;
    expect(row.textContent).toBe('#n3');
    expect(row.querySelectorAll('[role="gridcell"]').length).toBe(1);
  });

  it('marks selected rows', () => {
    const el = mount(<Basic data={rows(3)} />);
    act(() => engineRef.current!.engine.toggleRowSelection(1));
    expect(el.querySelector('[data-row="1"]')?.hasAttribute('data-selected')).toBe(true);
    expect(el.querySelector('[data-row="0"]')?.hasAttribute('data-selected')).toBe(false);
  });

  it('follows changes made to the data', () => {
    const el = mount(<Basic data={rows(3)} />);
    act(() => engineRef.current!.engine.updateCell(0, 'name', 'changed'));
    expect(el.querySelector('[data-row="0"] [role="gridcell"]')?.textContent).toBe('changed');
  });

  it('throws when a part is used outside the root', () => {
    function Bad() {
      useGridParts();
      return null;
    }
    const spy = () => mount(<Bad />);
    const log = console.error;
    console.error = () => undefined;
    try {
      expect(spy).toThrow(/GridPartsRoot/);
    } finally {
      console.error = log;
    }
  });
});
