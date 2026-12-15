/* eslint-disable @typescript-eslint/no-explicit-any -- the element is driven through properties its type does not carry in these tests */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';

defineCobaltGridElement();
vi.setConfig({ testTimeout: 30_000 });
const until = <R>(fn: () => R | Promise<R>) => vi.waitFor(fn, { timeout: 8000 });

type El = CobaltGridElement<Record<string, unknown>> & Record<string, any>;
type Rec = Record<string, unknown>;

const COLUMNS = [
  { key: 'title', title: 'Title', width: 120 },
  { key: 'stage', title: 'Stage', width: 100 },
  { key: 'owner', title: 'Owner', width: 100 },
  { key: 'done', title: 'Done', width: 60, dataType: 'number' as const },
];
const ROWS = [
  { id: 1, title: 'Write docs', stage: 'Todo', owner: 'Ada Lovelace', done: 10 },
  { id: 2, title: 'Fix bug', stage: 'In Progress', owner: 'Grace Hopper', done: 50 },
  { id: 3, title: 'Ship it', stage: 'Done', owner: '', done: 100 },
  { id: 4, title: 'Plan', stage: 'Todo', owner: 'Linus', done: 0 },
  { id: 5, title: 'Loose', stage: null, owner: '', done: 0 },
];
const VIEW = { laneField: 'stage', titleField: 'title', subtitleField: 'owner', progressField: 'done', lanes: ['Todo', 'In Progress', 'Done'] };

const q = (el: Element, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement | null;
const all = (el: Element, sel: string) => [...el.shadowRoot!.querySelectorAll<HTMLElement>(sel)];
const lane = (el: El, name: string) => all(el, '.cg-kb-lane').find((l) => l.dataset.lane === name)!;
const cardTitles = (el: El, name: string) => [...lane(el, name).querySelectorAll('.cg-kb-title')].map((n) => n.textContent);
const key = (node: Element, k: string, init: KeyboardEventInit = {}) => node.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));
afterEach(() => document.body.replaceChildren());

async function mount(extra: Rec | null = {}, attrs: Record<string, string> = {}): Promise<{ el: El; log: Array<[string, Rec]> }> {
  const el = document.createElement('cobalt-grid') as El;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  el.columns = COLUMNS;
  el.rows = ROWS;
  const log: Array<[string, Rec]> = [];
  for (const n of ['cobalt-card-move', 'cobalt-item-edit', 'cobalt-item-create', 'cobalt-item-delete']) el.addEventListener(n, (e) => log.push([n, (e as CustomEvent).detail]));
  if (extra) el.kanbanView = { ...VIEW, ...extra };
  if (extra) await until(() => expect(q(el, '.cg-kb')).not.toBeNull());
  return { el, log };
}

describe('kanbanView', () => {
  it('draws a lane for each name, in order, and appends the lanes the data adds, with each card in its lane', async () => {
    const { el } = await mount();
    expect(all(el, '.cg-kb-lane').map((l) => l.dataset.lane)).toEqual(['Todo', 'In Progress', 'Done', 'Unassigned']);
    expect(cardTitles(el, 'Todo')).toEqual(['Write docs', 'Plan']);
    expect(cardTitles(el, 'Unassigned')).toEqual(['Loose']);
    expect(q(el, '.wrap')!.classList.contains('cg-board-mode')).toBe(true);
    expect(lane(el, 'Todo').querySelector('.cg-kb-count')!.textContent).toBe('2');
    expect(lane(el, 'Unassigned').querySelector('.cg-kb-name')!.textContent).toBe('Unassigned');
  });

  it('shows the progress bar, the owner and its initials', async () => {
    const { el } = await mount();
    const card = lane(el, 'In Progress').querySelector<HTMLElement>('.cg-kb-card')!;
    expect(card.querySelector<HTMLElement>('.cg-kb-fill')!.style.width).toBe('50%');
    expect(card.querySelector('.cg-kb-avatar')!.textContent).toBe('GH');
    expect(card.querySelector('.cg-kb-owner')!.textContent).toContain('Grace Hopper');
  });

  it('follows the grid: the rows its search leaves are the cards', async () => {
    const { el } = await mount();
    el.gridEngine.setQuickSearch?.('docs');
    await until(() => expect(all(el, '.cg-kb-card')).toHaveLength(1));
    expect(cardTitles(el, 'Todo')).toEqual(['Write docs']);
  });

  it('raises cobalt-card-move when a card is dropped on another lane', async () => {
    const { el, log } = await mount();
    const card = lane(el, 'Todo').querySelector<HTMLElement>('.cg-kb-card')!;
    card.dispatchEvent(new Event('dragstart', { bubbles: true }));
    const target = lane(el, 'Done');
    target.dispatchEvent(new Event('dragover', { bubbles: true, cancelable: true }));
    expect(target.classList.contains('cg-over')).toBe(true);
    target.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
    expect(log).toEqual([['cobalt-card-move', { rowId: 1, lane: 'Done' }]]);
  });

  it('moves a card by Alt and an arrow key, and announces it, and does nothing past the last lane', async () => {
    const { el, log } = await mount();
    const card = lane(el, 'In Progress').querySelector<HTMLElement>('.cg-kb-card')!;
    key(card, 'ArrowRight', { altKey: true });
    expect(log).toEqual([['cobalt-card-move', { rowId: 2, lane: 'Done' }]]);
    key(card, 'ArrowLeft', { altKey: true });
    expect(log[1]).toEqual(['cobalt-card-move', { rowId: 2, lane: 'Todo' }]);
    await until(() => expect(q(el, '.cg-board-live')!.textContent).toBe('Fix bug moved to Todo'));
    const last = lane(el, 'Unassigned').querySelector<HTMLElement>('.cg-kb-card')!;
    key(last, 'ArrowRight', { altKey: true });
    expect(log).toHaveLength(2);
  });

  it('turns the arrows round in right-to-left text', async () => {
    const { el, log } = await mount({}, { dir: 'rtl' });
    const card = lane(el, 'In Progress').querySelector<HTMLElement>('.cg-kb-card')!;
    key(card, 'ArrowRight', { altKey: true });
    expect(log).toEqual([['cobalt-card-move', { rowId: 2, lane: 'Todo' }]]);
  });

  it('moves focus between cards with the arrow keys, from one tab stop', async () => {
    const { el } = await mount();
    const cards = all(el, '.cg-kb-card');
    expect(cards.filter((c) => c.tabIndex === 0)).toHaveLength(1);
    const a = lane(el, 'Todo').querySelectorAll<HTMLElement>('.cg-kb-card');
    a[0].focus();
    key(a[0], 'ArrowDown');
    expect(el.shadowRoot!.activeElement).toBe(a[1]);
    key(a[1], 'ArrowRight');
    expect(el.shadowRoot!.activeElement!.getAttribute('data-item-id')).toBe('2');
  });

  it('opens the box on Enter, checks it, and raises the changes, with the lane as the data holds it', async () => {
    const { el, log } = await mount();
    const card = lane(el, 'Todo').querySelector<HTMLElement>('.cg-kb-card')!;
    key(card, 'Enter');
    const dlg = q(el, '[role="dialog"]')!;
    expect(dlg.getAttribute('aria-modal')).toBe('true');
    expect(dlg.querySelector('.cg-dlg-h')!.textContent).toBe('Edit item');
    const title = dlg.querySelector<HTMLInputElement>('[name="title"]')!;
    title.value = '';
    title.dispatchEvent(new Event('input'));
    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(dlg.querySelector('.cg-dlg-err')!.textContent).toBe('Title is needed');
    expect(log).toEqual([]);
    title.value = 'Write the docs';
    title.dispatchEvent(new Event('input'));
    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(log).toEqual([['cobalt-item-edit', { rowId: 1, changes: { title: 'Write the docs' } }]]);
    expect(q(el, '[role="dialog"]')).toBeNull();
  });

  it('adds a card from a lane with a plus button, and deletes with a confirm', async () => {
    const { el, log } = await mount();
    (lane(el, 'Done').querySelector('.cg-kb-add') as HTMLElement).click();
    const dlg = q(el, '[role="dialog"]')!;
    expect(dlg.querySelector<HTMLSelectElement>('[name="stage"]')!.value).toBe('Done');
    const title = dlg.querySelector<HTMLInputElement>('[name="title"]')!;
    title.value = 'New one';
    title.dispatchEvent(new Event('input'));
    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(log.at(-1)).toEqual(['cobalt-item-create', { values: { title: 'New one', stage: 'Done' } }]);
    key(lane(el, 'Todo').querySelector('.cg-kb-card')!, 'Enter');
    const del = q(el, '.cg-dlg-del')!;
    del.click();
    expect(log.some(([n]) => n === 'cobalt-item-delete')).toBe(false);
    expect(del.textContent).toBe('Confirm delete');
    del.click();
    expect(log.at(-1)).toEqual(['cobalt-item-delete', { rowId: 1 }]);
  });

  it('keeps the box modal: Tab stays inside, Escape closes it and gives focus back', async () => {
    const { el } = await mount();
    const card = lane(el, 'Todo').querySelector<HTMLElement>('.cg-kb-card')!;
    card.focus();
    key(card, 'Enter');
    const dlg = q(el, '[role="dialog"]')!;
    const stops = dlg.querySelectorAll<HTMLElement>('input:enabled, select:enabled, button');
    stops[stops.length - 1].focus();
    key(stops[stops.length - 1], 'Tab');
    expect(el.shadowRoot!.activeElement).toBe(stops[0]);
    key(stops[0], 'Escape');
    expect(q(el, '[role="dialog"]')).toBeNull();
    expect(el.shadowRoot!.activeElement).toBe(card);
  });

  it('offers only what allow and read-only leave on', async () => {
    const { el, log } = await mount({ allow: { move: false, create: false, delete: false } });
    expect(q(el, '.cg-kb-add')).toBeNull();
    const card = lane(el, 'In Progress').querySelector<HTMLElement>('.cg-kb-card')!;
    expect(card.draggable).toBe(false);
    key(card, 'ArrowRight', { altKey: true });
    expect(log).toEqual([]);
    key(card, 'Enter');
    expect(q(el, '.cg-dlg-del')).toBeNull();
    const ro = await mount({}, { 'read-only': '' });
    expect(q(ro.el, '.cg-kb-add')).toBeNull();
    key(lane(ro.el, 'Todo').querySelector('.cg-kb-card')!, 'Enter');
    expect(q(ro.el, '[role="dialog"]')).toBeNull();
  });

  it('draws a card of your own with renderCard, and cleans up', async () => {
    const done = vi.fn();
    const { el } = await mount({ renderCard: ({ title, lane: l }: Rec, host: HTMLElement) => { host.append(`${title} in ${l}`); return done; } });
    expect(lane(el, 'Todo').querySelector('.cg-kb-card')!.textContent).toBe('Write docs in Todo');
    el.gridEngine.setQuickSearch?.('docs');
    await until(() => expect(done).toHaveBeenCalled());
  });

  it('goes back to the table when the property is cleared', async () => {
    const { el } = await mount();
    el.kanbanView = undefined;
    await until(() => expect(q(el, '.cg-kb')).toBeNull());
    expect(q(el, '.wrap')!.classList.contains('cg-board-mode')).toBe(false);
  });

  it('leaves the board code unloaded while the property is unset', async () => {
    const { el } = await mount(null);
    expect(q(el, '.cg-board')).toBeNull();
  });
});
