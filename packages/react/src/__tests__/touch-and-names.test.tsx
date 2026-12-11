import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridProps } from '../index';
import { EDGE_ZONE, MAX_SPEED, edgeDepth, edgeSpeed, signedSpeed } from '../components/grid/autoScroll';
import { splitPassThrough } from '../components/grid/passThrough';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

function mount(props: Partial<CobaltGridProps>) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <CobaltGrid
        rows={[{ id: 1, a: 'one', b: 'two' }]}
        columns={[
          { key: 'a', title: 'A', rowHeader: true },
          { key: 'b', title: 'B' },
        ]}
        {...props}
      />
    )
  );
}

describe('edge scrolling speed', () => {
  it('is nothing clear of the edge and rises with the distance', () => {
    expect(edgeSpeed(0)).toBe(0);
    expect(edgeSpeed(-5)).toBe(0);
    expect(edgeSpeed(4)).toBeGreaterThan(0);
    expect(edgeSpeed(20)).toBeGreaterThan(edgeSpeed(4));
    expect(edgeSpeed(90)).toBeGreaterThan(edgeSpeed(20));
    expect(edgeSpeed(100000)).toBe(MAX_SPEED);
  });

  it('knows which edge a point is at, and the way to go', () => {
    expect(edgeDepth(500, 0, 1000)).toBe(0);
    expect(edgeDepth(1000 - EDGE_ZONE + 10, 0, 1000)).toBe(10);
    expect(edgeDepth(1040, 0, 1000)).toBe(EDGE_ZONE + 40);
    expect(edgeDepth(EDGE_ZONE - 10, 0, 1000)).toBe(-10);
    expect(edgeDepth(-40, 0, 1000)).toBe(-(EDGE_ZONE + 40));
    expect(signedSpeed(-10)).toBe(-edgeSpeed(10));
    expect(signedSpeed(10)).toBe(edgeSpeed(10));
  });
});

describe('attributes passed through', () => {
  it('keeps id, data and aria attributes away from the engine options', () => {
    const { options, root: r, grid } = splitPassThrough({
      rows: [],
      id: 'orders',
      'data-testid': 'x',
      'aria-label': 'Orders',
      rootProps: { title: 't' },
    });
    expect(options).toEqual({ rows: [] });
    expect(r).toEqual({ id: 'orders', 'data-testid': 'x' });
    expect(grid).toEqual({ 'aria-label': 'Orders' });
  });

  it('names the grid element, not the outer one', () => {
    mount({ 'aria-label': 'Orders', 'aria-describedby': 'help' });
    const grid = host.querySelector('[role="grid"]')!;
    expect(grid.getAttribute('aria-label')).toBe('Orders');
    expect(grid.getAttribute('aria-describedby')).toBe('help');
    expect(host.querySelector('.cg-root')!.hasAttribute('aria-label')).toBe(false);
  });

  it('puts id and data attributes on the outer element', () => {
    mount({ id: 'orders', 'data-testid': 'grid-1' });
    const outer = host.querySelector('.cg-root')!;
    expect(outer.id).toBe('orders');
    expect(outer.getAttribute('data-testid')).toBe('grid-1');
  });

  it('merges rootProps and lets the grid keep its own class, style and direction', () => {
    const onClick = vi.fn();
    mount({
      className: 'mine',
      style: { color: 'red' },
      dir: 'rtl',
      rootProps: { className: 'extra', style: { margin: '3px' }, onClick, title: 'Orders', 'data-x': '1' },
    });
    const outer = host.querySelector<HTMLElement>('.cg-root')!;
    expect(outer.classList.contains('cg-root')).toBe(true);
    expect(outer.classList.contains('mine')).toBe(true);
    expect(outer.classList.contains('extra')).toBe(true);
    expect(outer.style.color).toBe('red');
    expect(outer.style.margin).toBe('3px');
    expect(outer.getAttribute('dir')).toBe('rtl');
    expect(outer.title).toBe('Orders');
    expect(outer.getAttribute('data-x')).toBe('1');
    act(() => outer.click());
    expect(onClick).toHaveBeenCalled();
  });
});

describe('row header cells', () => {
  it('reads a rowHeader column as rowheader and the rest as gridcell', () => {
    mount({});
    const row = host.querySelector('.cg-body .cg-row[data-ri="0"]')!;
    expect(row.querySelector('[data-ci="0"]')!.getAttribute('role')).toBe('rowheader');
    expect(row.querySelector('[data-ci="1"]')!.getAttribute('role')).toBe('gridcell');
  });
});

describe('touch mode', () => {
  it('starts off, and turns on for a finger and off for a mouse', () => {
    mount({});
    const outer = host.querySelector('.cg-root')!;
    const press = (pointerType: string) => {
      const e = new Event('pointerdown', { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'pointerType', { value: pointerType });
      act(() => void host.querySelector('.cg-viewport')!.dispatchEvent(e));
    };
    expect(outer.classList.contains('cg-touch')).toBe(false);
    press('touch');
    expect(outer.classList.contains('cg-touch')).toBe(true);
    press('pen');
    expect(outer.classList.contains('cg-touch')).toBe(true);
    press('mouse');
    expect(outer.classList.contains('cg-touch')).toBe(false);
  });
});
