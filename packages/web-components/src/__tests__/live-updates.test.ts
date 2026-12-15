import { afterEach, expect, it } from 'vitest';
import { defineCobaltGridElement, type CobaltGridElement } from '../index';

defineCobaltGridElement();
afterEach(() => (document.body.innerHTML = ''));

const settle = () => new Promise((r) => setTimeout(r, 20));
const root = (el: CobaltGridElement) => el.shadowRoot!;
const btn = (el: CobaltGridElement) => root(el).querySelector<HTMLButtonElement>('button[data-paused]');
const waiting = (el: CobaltGridElement) => root(el).querySelector<HTMLElement>('[data-cg-live-waiting]')!;
const mount = (html: string) => {
  document.body.innerHTML = html;
  return document.querySelector('cobalt-grid') as CobaltGridElement;
};

it('has no button without live-updates-control, and adds and removes it with the attribute', async () => {
  const el = mount('<cobalt-grid></cobalt-grid>');
  await settle();
  expect(btn(el)).toBeNull();
  el.setAttribute('live-updates-control', '');
  await settle();
  expect(btn(el)).not.toBeNull();
  el.removeAttribute('live-updates-control');
  expect(btn(el)!.parentElement!.style.display).toBe('none');
});

it('applies what was held when the attribute goes, so the grid is not left paused', async () => {
  const el = mount('<cobalt-grid live-updates-control></cobalt-grid>');
  el.columns = [{ key: 'n', title: 'N', dataType: 'number' }];
  el.rows = [{ id: 1, n: 1 }];
  await settle();
  btn(el)!.click();
  el.engine!.applyTransaction({ update: [{ id: 1, n: 8 }], live: true });
  el.removeAttribute('live-updates-control');
  expect(el.engine!.getLiveUpdates().paused).toBe(false);
  expect(el.engine!.getRowById(1)!.data.n).toBe(8);
});

it('pauses, counts what waits, resumes in order and announces both', async () => {
  const el = mount('<cobalt-grid live-updates-control></cobalt-grid>');
  el.columns = [{ key: 'n', title: 'N', dataType: 'number' }];
  el.rows = [{ id: 1, n: 1 }];
  await settle();
  const engine = el.engine!;
  const live = root(el).querySelector('[aria-live]')!;
  expect(btn(el)!.textContent).toBe('Pause live updates');
  expect(waiting(el).hidden).toBe(true);
  btn(el)!.click();
  expect(engine.getLiveUpdates().paused).toBe(true);
  expect(live.textContent).toBe('Live updates paused.');
  expect(btn(el)!.textContent).toBe('Resume live updates');
  engine.applyTransaction({ update: [{ id: 1, n: 5 }], live: true });
  engine.applyTransaction({ update: [{ id: 1, n: 9 }], live: true });
  await new Promise((r) => setTimeout(r, 600));
  expect(waiting(el).hidden).toBe(false);
  expect(waiting(el).textContent).toBe('Updates waiting: 2');
  expect(engine.getRowById(1)!.data.n).toBe(1);
  btn(el)!.click();
  expect(engine.getRowById(1)!.data.n).toBe(9);
  expect(live.textContent).toBe('Live updates resumed. Updates applied: 2.');
  expect(btn(el)!.textContent).toBe('Pause live updates');
  expect(waiting(el).hidden).toBe(true);
});
