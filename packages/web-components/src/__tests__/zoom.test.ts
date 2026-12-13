import { afterEach, expect, it, vi } from 'vitest';
import { defineCobaltGridElement, type CobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();
afterEach(() => (document.body.innerHTML = ''));

function mount(html: string): CobaltGridElement {
  document.body.innerHTML = html;
  return document.querySelector('cobalt-grid') as CobaltGridElement;
}
const box = (el: CobaltGridElement) => el.shadowRoot!.querySelector('.zoom') as HTMLElement;

it('takes its zoom from the attribute or the property, with no control', () => {
  const el = mount('<cobalt-grid zoom="1.5"></cobalt-grid>');
  expect(el.zoom).toBe(1.5);
  expect(box(el).hidden).toBe(true);
  el.zoom = 0.1;
  expect(el.zoom).toBe(0.5);
  el.setAttribute('zoom', '1.2');
  expect(el.zoom).toBe(1.2);
  el.removeAttribute('zoom');
  expect(el.zoom).toBe(1);
});

it('zoom-control lets the user zoom, and reports it', () => {
  const el = mount('<cobalt-grid zoom-control></cobalt-grid>');
  const seen = vi.fn();
  el.addEventListener('cobalt-zoom-change', (e) => seen((e as CustomEvent).detail.zoom));
  expect(box(el).hidden).toBe(false);
  const e = new WheelEvent('wheel', { ctrlKey: true, deltaY: -100, cancelable: true });
  el.shadowRoot!.querySelector(`${S.viewport}`)!.dispatchEvent(e);
  expect(e.defaultPrevented).toBe(true);
  expect(el.zoom).toBe(1.11);
  // Another attribute changing does not undo it
  el.setAttribute('theme', 'alpine');
  expect(el.zoom).toBe(1.11);
  const btn = box(el).querySelector('button')!;
  expect(btn.textContent).toBe('111%');
  btn.click();
  expect(seen.mock.calls.flat()).toEqual([1.11, 1]);
});

it('reports a zoom set from code, once per real change', () => {
  const el = mount('<cobalt-grid></cobalt-grid>');
  const seen = vi.fn();
  el.addEventListener('cobalt-zoom-change', (e) => seen((e as CustomEvent).detail.zoom));
  el.zoom = 1.5;
  el.zoom = 1.5;
  el.zoom = 9;
  el.zoom = 2;
  expect(seen.mock.calls.flat()).toEqual([1.5, 2]);
});
