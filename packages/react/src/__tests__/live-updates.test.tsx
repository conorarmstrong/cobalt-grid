import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GridEngine } from '@cobalt-grid/core';
import { CobaltGrid } from '../index';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  vi.useRealTimers();
});

type Rec = { id: number; n: number };
const cols = [{ key: 'n', title: 'N', dataType: 'number' as const }];
const mount = (node: React.ReactElement) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(node));
};
const waitForPart = async () => {
  for (let i = 0; i < 20; i++) await act(async () => void (await new Promise((r) => setTimeout(r, 5))));
};
const live = () => [...host.querySelectorAll<HTMLButtonElement>('.cg-toolbar button')].find((b) => /live updates/i.test(b.textContent ?? ''));
const waiting = () => host.querySelector('[data-cg-live-waiting]')?.textContent;

describe('live updates control', () => {
  it('has no button unless liveUpdatesControl is set', async () => {
    const engine = new GridEngine<Rec>({ columns: cols, rows: [{ id: 1, n: 1 }], getRowId: (r) => r.id });
    mount(<CobaltGrid engine={engine} columns={cols} />);
    await waitForPart();
    expect(live()).toBeUndefined();
    expect(host.querySelector('.cg-toolbar')).not.toBeNull();
  });

  it('applies what was held when the control is taken away, so the grid is not left paused', async () => {
    const engine = new GridEngine<Rec>({ columns: cols, rows: [{ id: 1, n: 1 }], getRowId: (r) => r.id });
    mount(<CobaltGrid engine={engine} columns={cols} liveUpdatesControl />);
    await waitForPart();
    act(() => live()!.click());
    engine.applyTransaction({ update: [{ id: 1, n: 8 }], live: true });
    act(() => root!.render(<CobaltGrid engine={engine} columns={cols} />));
    expect(live()).toBeUndefined();
    expect(engine.getLiveUpdates().paused).toBe(false);
    expect(engine.getRowById(1)!.data.n).toBe(8);
  });

  it('pauses, counts what waits, resumes in order and announces both', async () => {
    const engine = new GridEngine<Rec>({ columns: cols, rows: [{ id: 1, n: 1 }], getRowId: (r) => r.id });
    mount(<CobaltGrid engine={engine} columns={cols} liveUpdatesControl />);
    await waitForPart();
    expect(live()!.textContent).toBe('Pause live updates');
    act(() => live()!.click());
    expect(engine.getLiveUpdates().paused).toBe(true);
    expect(live()!.textContent).toBe('Resume live updates');
    expect(host.querySelector('[role="status"], [aria-live]')).not.toBeNull();
    expect(host.textContent).toContain('Live updates paused.');
    act(() => {
      engine.applyTransaction({ update: [{ id: 1, n: 5 }], live: true });
      engine.applyTransaction({ update: [{ id: 1, n: 9 }], live: true });
    });
    await act(async () => void (await new Promise((r) => setTimeout(r, 600))));
    expect(waiting()).toBe('Updates waiting: 2');
    expect(engine.getRowById(1)!.data.n).toBe(1);
    // The user's own edit still works while paused
    act(() => void engine.updateCell(1, 'n', 3));
    expect(engine.getRowById(1)!.data.n).toBe(3);
    act(() => live()!.click());
    expect(engine.getRowById(1)!.data.n).toBe(9);
    expect(host.textContent).toContain('Live updates resumed. Updates applied: 2.');
    expect(waiting()).toBeUndefined();
    expect(live()!.textContent).toBe('Pause live updates');
  });

  it('draws the button where "live" sits in toolbarItems', async () => {
    const engine = new GridEngine<Rec>({ columns: cols, rows: [{ id: 1, n: 1 }], getRowId: (r) => r.id });
    mount(<CobaltGrid engine={engine} columns={cols} toolbarItems={['live', 'fill', 'extras']} />);
    await waitForPart();
    expect(live()).toBeDefined();
  });
});
