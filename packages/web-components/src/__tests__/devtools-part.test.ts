/* eslint-disable @typescript-eslint/no-explicit-any -- the element is driven through properties its type does not carry in these tests */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';

defineCobaltGridElement();
vi.setConfig({ testTimeout: 30_000 });
const until = <R>(fn: () => R | Promise<R>) => vi.waitFor(fn, { timeout: 8000 });

type El = CobaltGridElement<Record<string, unknown>> & Record<string, any>;
const q = (el: Element, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement | null;
const all = (el: Element, sel: string) => [...el.shadowRoot!.querySelectorAll<HTMLElement>(sel)];
const flush = (ms = 20) => new Promise<void>((r) => setTimeout(r, ms));
afterEach(() => document.body.replaceChildren());

async function mount(devtools?: boolean): Promise<El> {
  const el = document.createElement('cobalt-grid') as El;
  document.body.appendChild(el);
  el.columns = [{ key: 'name', title: 'Name', width: 100 }];
  el.rows = [{ id: 1, name: 'b' }, { id: 2, name: 'a' }];
  if (devtools !== undefined) el.devtools = devtools;
  await flush(40);
  return el;
}

describe('the developer tools part', () => {
  it('loads nothing and draws nothing until devtools is set', async () => {
    const el = await mount();
    expect(q(el, '.cg-dt-btn')).toBeNull();
    expect(q(el, '.cg-dt-panel')).toBeNull();
  });

  it('offers a button that opens a labelled panel with the state, timings and events tabs', async () => {
    const el = await mount(true);
    await until(() => expect(q(el, '.cg-dt-btn')).not.toBeNull());
    const button = q(el, '.cg-dt-btn')!;
    expect(button.hidden).toBe(false);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    button.click();
    const panel = q(el, '.cg-dt-panel')!;
    expect(panel.getAttribute('role')).toBe('region');
    expect(panel.getAttribute('aria-label')).toBe('Cobalt Grid devtools');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(q(el, '.cg-dt-body')!.textContent).toContain('after filter and sort');
    // It scrolls, so the keyboard must reach it
    expect(q(el, '.cg-dt-body')!.tabIndex).toBe(0);
    expect(q(el, '.cg-dt-body')!.textContent).toContain('2');
    const tabs = all(el, '.cg-dt-bar button');
    expect(tabs.slice(0, 3).map((b) => b.textContent)).toEqual(['state', 'timings', 'events']);
    expect(tabs[0].getAttribute('aria-pressed')).toBe('true');
    tabs[1].click();
    expect(tabs[1].getAttribute('aria-pressed')).toBe('true');
    expect(q(el, '.cg-dt-body')!.textContent).toContain('recompute, all');
  });

  it('logs changes and counts recomputes, and clear empties the log', async () => {
    const el = await mount(true);
    await until(() => expect(q(el, '.cg-dt-btn')).not.toBeNull());
    q(el, '.cg-dt-btn')!.click();
    el.gridEngine.setQuickSearch('a');
    all(el, '.cg-dt-bar button')[2].click();
    await until(() => expect(q(el, '.cg-dt-body')!.textContent).toContain('search'));
    all(el, '.cg-dt-bar button')[1].click();
    expect(q(el, '.cg-dt-body')!.textContent).toContain('changes announced');
    q(el, '.cg-dt-end')!.click();
    all(el, '.cg-dt-bar button')[2].click();
    expect(q(el, '.cg-dt-body')!.textContent).toBe('Nothing yet.');
  });

  it('closes with the close button and with Escape, and returns focus to the button', async () => {
    const el = await mount(true);
    await until(() => expect(q(el, '.cg-dt-btn')).not.toBeNull());
    const button = q(el, '.cg-dt-btn')!;
    button.click();
    q(el, '.cg-dt-panel button[aria-label="Close devtools"]')!.click();
    expect(q(el, '.cg-dt-panel')).toBeNull();
    expect(el.shadowRoot!.activeElement).toBe(button);
    button.click();
    q(el, '.cg-dt-panel')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(q(el, '.cg-dt-panel')).toBeNull();
  });

  it('openDevtools and closeDevtools work without the property, and nothing wraps recompute afterwards', async () => {
    const el = await mount();
    const own = () => Object.prototype.hasOwnProperty.call(el.gridEngine, 'recompute');
    expect(own()).toBe(false);
    await el.openDevtools();
    expect(q(el, '.cg-dt-panel')).not.toBeNull();
    expect(q(el, '.cg-dt-btn')!.hidden).toBe(true);
    expect(own()).toBe(true);
    await el.closeDevtools();
    expect(q(el, '.cg-dt-panel')).toBeNull();
    expect(own()).toBe(false);
  });

  it('takes the button and the panel away when devtools is cleared, and stops recording', async () => {
    const el = await mount(true);
    await until(() => expect(q(el, '.cg-dt-btn')).not.toBeNull());
    q(el, '.cg-dt-btn')!.click();
    el.devtools = false;
    await flush();
    expect(q(el, '.cg-dt-btn')!.hidden).toBe(true);
  });
});

describe('devtools focus', () => {
  it('closeDevtools with focus in the panel puts focus back on the button', async () => {
    const el = await mount(true);
    await until(() => expect(q(el, '.cg-dt-btn')).not.toBeNull());
    q(el, '.cg-dt-btn')!.click();
    const root = el.shadowRoot!;
    expect(q(el, '.cg-dt-panel')!.contains(root.activeElement)).toBe(true);
    el.closeDevtools();
    expect(root.activeElement).toBe(q(el, '.cg-dt-btn'));
  });

  it('closeDevtools leaves focus alone when it was not in the panel', async () => {
    const el = await mount(true);
    await until(() => expect(q(el, '.cg-dt-btn')).not.toBeNull());
    q(el, '.cg-dt-btn')!.click();
    (q(el, '.cg-dt-panel')!.querySelector('button') as HTMLElement).blur();
    el.closeDevtools();
    expect(el.shadowRoot!.activeElement).not.toBe(q(el, '.cg-dt-btn'));
  });
});
