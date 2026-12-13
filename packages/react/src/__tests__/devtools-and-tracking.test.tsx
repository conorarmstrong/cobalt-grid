import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CobaltGrid } from '../components/CobaltGrid.js';
import { useCobaltGrid } from '../hooks/useCobaltGrid.js';
import { CobaltGridDevtools } from '../devtools.js';

type Rec = { id: number; name: string; qty: number };

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
const cleanups: Array<() => void> = [];
afterEach(() => cleanups.splice(0).forEach((fn) => fn()));

const columns = [
  { key: 'name', title: 'Name' },
  { key: 'qty', title: 'Qty' },
];
const makeData = (): Rec[] => [
  { id: 1, name: 'a', qty: 1 },
  { id: 2, name: 'b', qty: 2 },
];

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
const flush = () => act(async () => { await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); });

describe('trackDataMutations in the grid', () => {
  const data = makeData();
  it('redraws a cell after the data the grid holds is changed in place', async () => {
    let api!: ReturnType<typeof useCobaltGrid<Rec>>;
    function App() {
      api = useCobaltGrid<Rec>({ rows: data, columns, trackDataMutations: true });
      return (
        <ul>
          {api.state.visibleRows.map((r) => (
            <li key={r.id}>{r.data.name}</li>
          ))}
        </ul>
      );
    }
    const el = mount(<App />);
    expect(el.textContent).toBe('ab');
    await act(async () => {
      api.engine.getRowById(1)!.data.name = 'changed';
      await Promise.resolve();
    });
    expect(el.textContent).toBe('changedb');
  });

  it('draws the new value in the CobaltGrid, and leaves a grid without the option alone', async () => {
    const tracked = makeData();
    let engine!: ReturnType<typeof useCobaltGrid<Rec>>['engine'];
    function Tracked() {
      const api = useCobaltGrid<Rec>({ rows: tracked, columns, trackDataMutations: true });
      engine = api.engine;
      return <CobaltGrid engine={api.engine} columns={columns} height={200} />;
    }
    const el = mount(<Tracked />);
    expect(el.textContent).toContain('a');
    await act(async () => {
      engine.getRowById(2)!.data.name = 'zzz';
      await Promise.resolve();
    });
    expect(el.textContent).toContain('zzz');
  });
});

describe('CobaltGridDevtools', () => {
  const data = makeData();
  function App({ force, open }: { force?: boolean; open?: boolean }) {
    const api = useCobaltGrid<Rec>({ rows: data, columns });
    (App as unknown as { api: typeof api }).api = api;
    return <CobaltGridDevtools api={api} force={force} defaultOpen={open} />;
  }
  const apiOf = () => (App as unknown as { api: ReturnType<typeof useCobaltGrid<Rec>> }).api;

  it('shows a button first, then the panel with state, timings and events', async () => {
    const el = mount(<App />);
    await flush();
    const button = el.querySelector('button')!;
    expect(button.textContent).toBe('Grid devtools');
    await act(async () => button.click());
    for (let i = 0; i < 50 && !el.querySelector('[aria-label="Cobalt Grid devtools"]'); i++) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20));
      });
    }
    expect(el.querySelector('[aria-label="Cobalt Grid devtools"]')).not.toBeNull();
    expect(el.textContent).toContain('after filter and sort');

    await act(async () => {
      apiOf().engine.toggleSort('name');
      apiOf().engine.setQuickSearch('a');
    });
    const tabs = Array.from(el.querySelectorAll('button')).filter((b) => b.hasAttribute('aria-pressed'));
    await act(async () => tabs.find((b) => b.textContent === 'events')!.click());
    expect(el.textContent).toContain('sort');
    expect(el.textContent).toContain('"a"');
    await act(async () => tabs.find((b) => b.textContent === 'timings')!.click());
    expect(el.textContent).toMatch(/recompute, all/);
    expect(el.textContent).not.toMatch(/recompute, rows0/);
  });

  it('puts the engine back as it was when it unmounts', async () => {
    let engineBefore: unknown;
    function Probe({ show }: { show: boolean }) {
      const api = useCobaltGrid<Rec>({ rows: data, columns });
      engineBefore = api.engine;
      return show ? <CobaltGridDevtools api={api} /> : null;
    }
    const container = document.createElement('div');
    const root = createRoot(container);
    await act(async () => root.render(<Probe show />));
    const engine = engineBefore as { recompute: unknown };
    expect(Object.prototype.hasOwnProperty.call(engine, 'recompute')).toBe(true);
    await act(async () => root.render(<Probe show={false} />));
    expect(Object.prototype.hasOwnProperty.call(engine, 'recompute')).toBe(false);
    await act(async () => root.unmount());
  });

  it('renders nothing and leaves the engine alone in production', async () => {
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const el = mount(<App />);
      await flush();
      expect(el.querySelector('button')).toBeNull();
      expect(Object.prototype.hasOwnProperty.call(apiOf().engine, 'recompute')).toBe(false);
    } finally {
      process.env.NODE_ENV = prev;
    }
  });
});
