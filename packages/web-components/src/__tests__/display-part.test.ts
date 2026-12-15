import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();

type Row = Record<string, unknown>;

function mount(attrs: Record<string, string> = {}): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  el.columns = [{ key: 'a', title: 'A', width: 100 }, { key: 'b', title: 'B', width: 100 }];
  el.rows = [{ id: 1, a: 'x', b: 'y' }, { id: 2, a: 'p', b: 'q' }];
  return el;
}
const q = (el: Element, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const cssOf = (el: Element) => Array.from(el.shadowRoot!.querySelectorAll('style')).map((s) => s.textContent).join('') + (el.shadowRoot!.adoptedStyleSheets ?? []).map((s) => Array.from(s.cssRules).map((r) => r.cssText).join('')).join('');
const flush = () => new Promise<void>((r) => setTimeout(r, 30));
afterEach(() => document.body.replaceChildren());

describe('always-show-scrollbars', () => {
  it('marks the viewport, and clears the mark when the attribute goes', async () => {
    const el = mount({ 'always-show-scrollbars': '' });
    await vi.waitFor(() => expect(q(el, S.viewport).dataset.cgScrollbars).toBe('always'));
    expect(cssOf(el)).toContain('data-cg-scrollbars');
    el.removeAttribute('always-show-scrollbars');
    await vi.waitFor(() => expect(q(el, S.viewport).dataset.cgScrollbars).toBeUndefined());
  });
});

describe('scroll-axis-lock', () => {
  const wheel = (vp: HTMLElement, dx: number, dy: number) => {
    const e = new WheelEvent('wheel', { deltaX: dx, deltaY: dy, bubbles: true, cancelable: true });
    vp.dispatchEvent(e);
    return e;
  };

  it('keeps a gesture on the direction it started in and frees it after a pause', async () => {
    const el = mount({ 'scroll-axis-lock': '' });
    await flush();
    const vp = q(el, S.viewport);
    vp.scrollTop = 0;
    vp.scrollLeft = 0;
    // Starts downwards: the browser scrolls it, and a sideways drift after it is dropped
    const first = wheel(vp, 0, 40);
    expect(first.defaultPrevented).toBe(false);
    const drift = wheel(vp, 5, 0);
    expect(drift.defaultPrevented).toBe(true);
    expect(vp.scrollLeft).toBe(0);
    await new Promise((r) => setTimeout(r, 200));
    // Free again: this one starts sideways
    const side = wheel(vp, 30, 0);
    expect(side.defaultPrevented).toBe(false);
    const down = wheel(vp, 0, 9);
    expect(down.defaultPrevented).toBe(true);
  });

  it('leaves a pinch zoom alone, and stops when turned off', async () => {
    const el = mount({ 'scroll-axis-lock': '' });
    await flush();
    const vp = q(el, S.viewport);
    const pinch = new WheelEvent('wheel', { deltaX: 4, deltaY: 0, ctrlKey: true, bubbles: true, cancelable: true });
    wheel(vp, 0, 30);
    vp.dispatchEvent(pinch);
    expect(pinch.defaultPrevented).toBe(false);
    el.removeAttribute('scroll-axis-lock');
    await flush();
    await new Promise((r) => setTimeout(r, 200));
    wheel(vp, 0, 30);
    expect(wheel(vp, 8, 0).defaultPrevented).toBe(false);
  });
});

describe('hide-focus-outline, state-marks and renderFocusOutline', () => {
  it('turns the built-in outline off and puts the state marks on', async () => {
    const el = mount({ 'hide-focus-outline': '', 'state-marks': '' });
    await vi.waitFor(() => expect(q(el, '.wrap').classList.contains('cg-no-focus-outline')).toBe(true));
    expect(q(el, '.wrap').classList.contains('cg-state-marks')).toBe(true);
    const css = cssOf(el);
    expect(css).toContain('.cg-state-marks');
    expect(css).toContain('.cg-no-focus-outline');
    el.removeAttribute('state-marks');
    el.removeAttribute('hide-focus-outline');
    await vi.waitFor(() => expect(q(el, '.wrap').classList.contains('cg-state-marks')).toBe(false));
    expect(q(el, '.wrap').classList.contains('cg-no-focus-outline')).toBe(false);
  });

  it('draws no cue for state-marks="false", the stronger set for a bare attribute and by the high-contrast theme', async () => {
    const el = mount({ 'state-marks': 'false' });
    await vi.waitFor(() => expect(q(el, '.wrap').classList.contains('cg-no-cues')).toBe(true));
    expect(q(el, '.wrap').classList.contains('cg-state-marks')).toBe(false);
    el.setAttribute('state-marks', '');
    await vi.waitFor(() => expect(q(el, '.wrap').classList.contains('cg-state-marks')).toBe(true));
    expect(q(el, '.wrap').classList.contains('cg-no-cues')).toBe(false);
    el.removeAttribute('state-marks');
    await vi.waitFor(() => expect(q(el, '.wrap').classList.contains('cg-state-marks')).toBe(false));
    el.setAttribute('theme', 'high-contrast');
    await vi.waitFor(() => expect(q(el, '.wrap').classList.contains('cg-state-marks')).toBe(true));
    el.setAttribute('theme', 'alpine');
    await vi.waitFor(() => expect(q(el, '.wrap').classList.contains('cg-state-marks')).toBe(false));
  });

  it('draws the app outline in the active cell, and moves it with the active cell', async () => {
    const el = mount();
    const seen: Array<Record<string, unknown>> = [];
    (el as unknown as Record<string, unknown>).renderFocusOutline = (p: Record<string, unknown>) => {
      seen.push(p);
      const d = document.createElement('i');
      d.className = 'mine';
      d.textContent = String(p.colIndex);
      return d;
    };
    await flush();
    el.gridEngine.setActiveCell({ rowIndex: 0, colIndex: 1 });
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('.cg-cell-active .cg-focus-draw .mine')?.textContent).toBe('1'));
    // The built-in outline is off while the app draws its own
    expect(q(el, '.wrap').classList.contains('cg-no-focus-outline')).toBe(true);
    expect(el.shadowRoot!.querySelector('.cg-focus-draw')?.getAttribute('aria-hidden')).toBe('true');
    expect(seen.at(-1)).toMatchObject({ rowIndex: 0, colIndex: 1, editing: false });
    expect((seen.at(-1)!.column as { key: string }).key).toBe('b');
    el.gridEngine.setActiveCell({ rowIndex: 1, colIndex: 0 });
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('.cg-cell-active .cg-focus-draw .mine')?.textContent).toBe('0'));
    expect(el.shadowRoot!.querySelectorAll('.cg-focus-draw').length).toBe(1);
    (el as unknown as Record<string, unknown>).renderFocusOutline = undefined;
    await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll('.cg-focus-draw').length).toBe(0));
  });
});

describe('tab-behavior', () => {
  const tab = (target: Element, init: KeyboardEventInit = {}) => {
    const e = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true, composed: true, ...init });
    target.dispatchEvent(e);
    return e;
  };

  it('moves to the next cell by default, and lets focus leave with "leave"', async () => {
    const el = mount({ 'tab-behavior': 'leave' });
    await flush();
    el.gridEngine.setActiveCell({ rowIndex: 0, colIndex: 0 });
    const e = tab(q(el, S.viewport));
    // The browser's own Tab is kept, and the grid did not move
    expect(e.defaultPrevented).toBe(false);
    await flush();
    expect(el.gridEngine.getState().activeCell).toMatchObject({ rowIndex: 0, colIndex: 0 });
    // Arrow keys still move
    q(el, S.viewport).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true, composed: true }));
    await vi.waitFor(() => expect(el.gridEngine.getState().activeCell).toMatchObject({ rowIndex: 0, colIndex: 1 }));
    el.setAttribute('tab-behavior', 'cells');
    const moved = tab(q(el, S.viewport));
    expect(moved.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(el.gridEngine.getState().activeCell).toMatchObject({ rowIndex: 1, colIndex: 0 }));
  });

  it('keeps Tab in a field', async () => {
    const el = mount({ 'tab-behavior': 'leave' });
    await flush();
    const input = document.createElement('input');
    q(el, '.wrap').append(input);
    const e = tab(input);
    expect(e.defaultPrevented).toBe(false);
    input.remove();
  });
});
