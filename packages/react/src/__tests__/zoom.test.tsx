import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../index';
import { clampZoom, drawnScale, wheelZoom } from '@cobalt-grid/core/internal';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

function mount(props: Partial<CobaltGridProps>) {
  if (!root) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  act(() => root!.render(<CobaltGrid rows={[{ id: 1, a: 2 }]} columns={[{ key: 'a', title: 'A' }]} {...props} />));
}
const button = () => host.querySelector<HTMLButtonElement>('.cg-zoom button');
const wheel = (init: WheelEventInit) => {
  const e = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
  act(() => void host.querySelector('.cg-viewport')!.dispatchEvent(e));
  return e;
};

describe('zoom', () => {
  it('has no control and leaves the wheel alone unless enabled', () => {
    mount({ zoom: 1.5 });
    expect(button()).toBeNull();
    expect(wheel({ ctrlKey: true, deltaY: -100 }).defaultPrevented).toBe(false);
  });

  it('ctrl and the wheel zoom, and the button goes back to 100%', () => {
    const onZoomChange = vi.fn();
    mount({ enableZoom: true, onZoomChange });
    expect(button()!.textContent).toBe('100%');
    expect(wheel({ deltaY: -100 }).defaultPrevented).toBe(false);
    expect(wheel({ ctrlKey: true, deltaY: -100 }).defaultPrevented).toBe(true);
    expect(onZoomChange).toHaveBeenLastCalledWith(1.11);
    expect(button()!.textContent).toBe('111%');
    act(() => button()!.click());
    expect(button()!.textContent).toBe('100%');
  });

  it('a zoom prop decides, and changes are only reported', () => {
    const onZoomChange = vi.fn();
    const apiRef = { current: null as CobaltGridApi | null };
    mount({ enableZoom: true, zoom: 1.25, onZoomChange, apiRef });
    act(() => apiRef.current!.setZoom(9));
    expect(onZoomChange).toHaveBeenLastCalledWith(2);
    expect(button()!.textContent).toBe('125%');
    mount({ enableZoom: true, zoom: 0.75 });
    expect(button()!.textContent).toBe('75%');
  });

  it('starts at zoom, and the slider moves it', () => {
    mount({ enableZoom: true, zoom: 0.8 });
    const slider = host.querySelector<HTMLInputElement>('.cg-zoom input')!;
    expect(slider.value).toBe('80');
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider, '150');
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(button()!.textContent).toBe('150%');
  });
});

describe('zoom value without a callback', () => {
  it('is applied again when it changes, and the slider is free between', () => {
    mount({ enableZoom: true, zoom: 0.8 });
    const slider = () => host.querySelector<HTMLInputElement>('.cg-zoom input')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider(), '150');
      slider().dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(button()!.textContent).toBe('150%');
    mount({ enableZoom: true, zoom: 0.8 });
    expect(button()!.textContent).toBe('150%');
    mount({ enableZoom: true, zoom: 1.2 });
    expect(button()!.textContent).toBe('120%');
  });
});

describe('zoom arithmetic', () => {
  it('stays within the limits', () => {
    expect([clampZoom(0), clampZoom(3), clampZoom(NaN), clampZoom(1.234)]).toEqual([0.5, 2, 1, 1.23]);
  });

  it('a small pinch still moves, and the ends hold', () => {
    expect(wheelZoom(1, { deltaY: -1, deltaMode: 0 })).toBe(1.01);
    expect(wheelZoom(1, { deltaY: 1, deltaMode: 0 })).toBe(0.99);
    expect(wheelZoom(1, { deltaY: 0, deltaMode: 0 })).toBe(1);
    expect(wheelZoom(2, { deltaY: -100, deltaMode: 0 })).toBe(2);
  });

  it('reads how large an element is drawn', () => {
    const el = document.createElement('div');
    expect(drawnScale(el)).toBe(1);
    Object.defineProperty(el, 'offsetWidth', { value: 200 });
    el.getBoundingClientRect = () => ({ width: 300 }) as DOMRect;
    expect(drawnScale(el)).toBe(1.5);
  });
});
