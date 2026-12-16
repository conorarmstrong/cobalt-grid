import { createContext, useContext, useEffect, useState, StrictMode, act, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { CobaltGridLite, type CobaltGridLiteColumn } from '@cobalt-grid/react/lite';
import { grid, mount, ready, rows } from './lite-support';

const Theme = createContext('plain');
const mounts = vi.fn();
const unmounts = vi.fn();

/** A cell with state and an effect, to show it is kept and not made again */
function Counter({ label }: { label: string }): ReactNode {
  const theme = useContext(Theme);
  const [clicks, setClicks] = useState(0);
  useEffect(() => {
    mounts(label);
    return () => unmounts(label);
    // Once, so the cleanup closes over the first label
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <button className="lite-cell" data-theme={theme} onClick={() => setClicks((n) => n + 1)}>
      {label}:{theme}:{clicks}
    </button>
  );
}

const columns: CobaltGridLiteColumn[] = [
  { key: 'name', title: 'Name', width: 140, cellRenderer: ({ value }) => <Counter label={String(value)} /> },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 100 },
];

const cells = (target: HTMLElement) => [...(grid(target).shadowRoot?.querySelectorAll('button.lite-cell') ?? [])] as HTMLButtonElement[];
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));

describe('CobaltGridLite cells', () => {
  it('draws a React cell with hooks and the context of the app', async () => {
    mounts.mockClear();
    const { target } = mount(
      <Theme.Provider value="dark">
        <CobaltGridLite columns={columns} rows={rows} />
      </Theme.Provider>,
    );
    await ready();
    const found = cells(target);
    expect(found.map((b) => b.textContent)).toEqual(['Widgets:dark:0', 'Gadgets:dark:0']);
    expect(mounts).toHaveBeenCalledTimes(2);
  });

  it('keeps the state of a cell across a render of the app', async () => {
    mounts.mockClear();
    unmounts.mockClear();
    const view = mount(
      <Theme.Provider value="dark">
        <CobaltGridLite columns={columns} rows={rows} />
      </Theme.Provider>,
    );
    await ready();
    act(() => cells(view.target)[0]!.click());
    act(() => cells(view.target)[0]!.click());
    expect(cells(view.target)[0]!.textContent).toBe('Widgets:dark:2');
    // The app renders again with the same columns, and with a new theme: the cell is updated, not made again
    view.render(
      <Theme.Provider value="light">
        <CobaltGridLite columns={columns} rows={rows} />
      </Theme.Provider>,
    );
    await settle();
    expect(cells(view.target)[0]!.textContent).toBe('Widgets:light:2');
    expect(mounts).toHaveBeenCalledTimes(2);
    expect(unmounts).not.toHaveBeenCalled();
  });

  it('reads a changed renderer, and keeps state while the cell keeps its column', async () => {
    const view = mount(<CobaltGridLite columns={columns} rows={rows} />);
    await ready();
    act(() => cells(view.target)[1]!.click());
    const next: CobaltGridLiteColumn[] = [{ ...columns[0]!, cellRenderer: ({ value }) => <Counter label={`${String(value)}!`} /> }, columns[1]!];
    view.render(<CobaltGridLite columns={next} rows={rows} />);
    await settle();
    expect(cells(view.target).map((b) => b.textContent)).toEqual(['Widgets!:plain:0', 'Gadgets!:plain:0']);
  });

  it('keeps one component per cell host when the element recycles it for other data', async () => {
    mounts.mockClear();
    unmounts.mockClear();
    const view = mount(<CobaltGridLite columns={columns} rows={rows} />);
    await ready();
    const col = (grid(view.target).columns as Array<{ key: string; mountCell?: (h: HTMLElement, p: unknown) => void; unmountCell?: (h: HTMLElement) => void }>)[0]!;
    const host = document.createElement('span');
    const params = (name: string) => ({ value: name, formattedValue: name, row: { id: 1, data: {} }, column: col, rowIndex: 0, colIndex: 0 });
    const container = grid(view.target).shadowRoot!.querySelector('.lite-cell')!.parentElement!.parentElement!;
    container.append(host);
    act(() => col.mountCell!(host, params('One')));
    const button = host.querySelector('button')!;
    act(() => button.click());
    expect(button.textContent).toBe('One:plain:1');
    // Scrolling gives the same host other data: the same button stays, with its count
    act(() => col.mountCell!(host, params('Two')));
    expect(host.querySelector('button')).toBe(button);
    expect(button.textContent).toBe('Two:plain:1');
    expect(unmounts).not.toHaveBeenCalled();
    // The element empties the host when the cell goes away, then React removes its nodes without an error
    act(() => col.unmountCell!(host));
    host.replaceChildren();
    await settle();
    expect(host.querySelector('button')).toBeNull();
    // The effect closed over the first label, since the component was made once
    expect(unmounts).toHaveBeenCalledWith('One');
    host.remove();
  });

  it('removes its portals when the grid unmounts', async () => {
    unmounts.mockClear();
    const view = mount(<CobaltGridLite columns={columns} rows={rows} />);
    await ready();
    const el = grid(view.target);
    expect(cells(view.target)).toHaveLength(2);
    view.unmount();
    expect(unmounts).toHaveBeenCalledTimes(2);
    expect(el.shadowRoot?.querySelectorAll('button.lite-cell').length ?? 0).toBe(0);
    expect(document.querySelector('cobalt-grid')).toBeNull();
  });

  it('removes a cell component when its renderer is taken away', async () => {
    unmounts.mockClear();
    const view = mount(<CobaltGridLite columns={columns} rows={rows} />);
    await ready();
    view.render(<CobaltGridLite columns={[{ key: 'name', title: 'Name', width: 140 }, columns[1]!]} rows={rows} />);
    await settle();
    expect(cells(view.target)).toHaveLength(0);
    expect(unmounts).toHaveBeenCalledTimes(2);
    expect(grid(view.target).shadowRoot?.textContent).toContain('Widgets');
  });

  it('works in StrictMode', async () => {
    const { target } = mount(
      <StrictMode>
        <Theme.Provider value="dark">
          <CobaltGridLite columns={columns} rows={rows} />
        </Theme.Provider>
      </StrictMode>,
    );
    await ready();
    expect(cells(target).map((b) => b.textContent)).toEqual(['Widgets:dark:0', 'Gadgets:dark:0']);
  });

  it('draws the detail panel with React, with the context of the app', async () => {
    const Panel = ({ name }: { name: unknown }) => <aside className="lite-detail">{String(name)}:{useContext(Theme)}</aside>;
    const { target } = mount(
      <Theme.Provider value="dark">
        <CobaltGridLite columns={[{ key: 'name', title: 'Name', width: 140 }]} rows={rows} masterDetail={{ enabled: true }} renderDetailRow={(row) => <Panel name={row.data.name} />} />
      </Theme.Provider>,
    );
    await ready();
    const el = grid(target);
    act(() => (el.gridEngine as unknown as { toggleMasterRowExpanded(id: unknown, on?: boolean): void }).toggleMasterRowExpanded(1, true));
    await settle();
    const panels = [...(el.shadowRoot?.querySelectorAll('aside.lite-detail') ?? [])];
    expect(panels.map((p) => p.textContent)).toEqual(['Widgets:dark']);
  });
});
