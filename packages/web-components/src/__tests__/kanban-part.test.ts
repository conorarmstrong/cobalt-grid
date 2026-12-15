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
    expect(log).toEqual([['cobalt-card-move', { rowId: 1, lane: 'Done', index: 1, beforeId: null }]]);
  });

  it('moves a card by Alt and an arrow key, and announces it, and does nothing past the last lane', async () => {
    const { el, log } = await mount();
    const card = lane(el, 'In Progress').querySelector<HTMLElement>('.cg-kb-card')!;
    key(card, 'ArrowRight', { altKey: true });
    expect(log).toEqual([['cobalt-card-move', { rowId: 2, lane: 'Done', index: 1, beforeId: null }]]);
    key(card, 'ArrowLeft', { altKey: true });
    expect(log[1]).toEqual(['cobalt-card-move', { rowId: 2, lane: 'Todo', index: 2, beforeId: null }]);
    await until(() => expect(q(el, '.cg-board-live')!.textContent).toBe('Fix bug moved to Todo'));
    const last = lane(el, 'Unassigned').querySelector<HTMLElement>('.cg-kb-card')!;
    key(last, 'ArrowRight', { altKey: true });
    expect(log).toHaveLength(2);
  });

  it('turns the arrows round in right-to-left text', async () => {
    const { el, log } = await mount({}, { dir: 'rtl' });
    const card = lane(el, 'In Progress').querySelector<HTMLElement>('.cg-kb-card')!;
    key(card, 'ArrowRight', { altKey: true });
    expect(log).toEqual([['cobalt-card-move', { rowId: 2, lane: 'Todo', index: 2, beforeId: null }]]);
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

const cell = (el: El, name: string, swim: string) => all(el, '.cg-kb-lane').find((l) => l.dataset.lane === name && l.dataset.swimlane === swim)!;
const idsIn = (node: Element) => [...node.querySelectorAll<HTMLElement>('.cg-kb-card')].map((n) => n.dataset.itemId);
const cardById = (el: El, id: string) => q(el, `[data-item-id="${id}"]`)!;
const rectAt = (node: Element, top: number) => ((node as HTMLElement).getBoundingClientRect = () => ({ top, height: 20, bottom: top + 20, left: 0, right: 100, width: 100, x: 0, y: top, toJSON: () => ({}) }));
const dropOn = (el: El, id: string, target: Element, clientY?: number) => {
  cardById(el, id).dispatchEvent(new Event('dragstart', { bubbles: true }));
  target.dispatchEvent(new Event('dragover', { bubbles: true, cancelable: true }));
  const drop = new Event('drop', { bubbles: true, cancelable: true });
  if (clientY !== undefined) Object.assign(drop, { clientY });
  target.dispatchEvent(drop);
};
const SWIM = { swimlaneField: 'owner', swimlanes: ['Ada Lovelace', 'Linus'] };

describe('kanbanView work in progress limits', () => {
  it('shows count and limit, marks a lane over its limit, and labels it for a screen reader', async () => {
    const { el } = await mount({ wipLimits: { Todo: 1, 'In Progress': 1, Done: 5 } });
    expect(lane(el, 'Todo').querySelector('.cg-kb-count')!.textContent).toBe('2/1');
    expect(lane(el, 'Todo').dataset.overLimit).toBe('true');
    expect(lane(el, 'Todo').getAttribute('aria-label')).toBe('Todo, 2 of 1 cards, over the limit');
    expect(lane(el, 'In Progress').dataset.overLimit).toBeUndefined();
    expect(lane(el, 'In Progress').getAttribute('aria-label')).toBe('In Progress, 1 of 1 cards');
    expect(lane(el, 'Done').querySelector('.cg-kb-count')!.textContent).toBe('1/5');
    expect(lane(el, 'Unassigned').querySelector('.cg-kb-count')!.textContent).toBe('1');
  });

  it('moves into a full lane without wipBlock, and refuses with a message and no event with it', async () => {
    const { el, log } = await mount({ wipLimits: { Done: 1 } });
    key(cardById(el, '2'), 'ArrowRight', { altKey: true });
    expect(log).toHaveLength(1);
    const blocked = await mount({ wipLimits: { Done: 1 }, wipBlock: true });
    key(cardById(blocked.el, '2'), 'ArrowRight', { altKey: true });
    expect(blocked.log).toEqual([]);
    expect(q(blocked.el, '.cg-kb-refused')!.getAttribute('role')).toBe('alert');
    expect(q(blocked.el, '.cg-kb-refused')!.textContent).toBe('Done is full. The limit is 1.');
    await until(() => expect(q(blocked.el, '.cg-board-live')!.textContent).toBe('Done is full. The limit is 1.'));
    dropOn(blocked.el, '1', lane(blocked.el, 'Done'));
    expect(blocked.log).toEqual([]);
  });

  it('does not refuse a move inside a full lane, and clears the message at the next move', async () => {
    const { el, log } = await mount({ wipLimits: { Todo: 1, Done: 1 }, wipBlock: true });
    key(cardById(el, '1'), 'ArrowDown', { altKey: true });
    expect(log).toEqual([['cobalt-card-move', { rowId: 1, lane: 'Todo', index: 1, beforeId: null }]]);
    key(cardById(el, '2'), 'ArrowRight', { altKey: true });
    expect(q(el, '.cg-kb-refused')).not.toBeNull();
    key(cardById(el, '1'), 'ArrowDown', { altKey: true });
    expect(q(el, '.cg-kb-refused')).toBeNull();
  });
});

describe('kanbanView order inside a lane', () => {
  it('reports the place of a card dropped between two others', async () => {
    const { el, log } = await mount();
    const extra = await mount({}, {});
    expect(extra.log).toEqual([]);
    el.rows = [...ROWS, { id: 6, title: 'Third', stage: 'Todo', owner: '', done: 0 }];
    await until(() => expect(cardById(el, '6')).not.toBeNull());
    rectAt(cardById(el, '1'), 0);
    rectAt(cardById(el, '4'), 40);
    rectAt(cardById(el, '6'), 80);
    dropOn(el, '1', lane(el, 'Todo'), 70);
    expect(log).toEqual([['cobalt-card-move', { rowId: 1, lane: 'Todo', index: 1, beforeId: 6 }]]);
  });

  it('does not report a drop where the card already is', async () => {
    const { el, log } = await mount();
    rectAt(cardById(el, '1'), 0);
    rectAt(cardById(el, '4'), 40);
    dropOn(el, '1', lane(el, 'Todo'), 5);
    expect(log).toEqual([]);
  });

  it('moves a card up and down with Alt and the arrows, announces the place, and stops at the ends', async () => {
    const { el, log } = await mount();
    key(cardById(el, '4'), 'ArrowUp', { altKey: true });
    expect(log).toEqual([['cobalt-card-move', { rowId: 4, lane: 'Todo', index: 0, beforeId: 1 }]]);
    // Without an order field the board cannot say the page kept the place
    await new Promise((r) => setTimeout(r, 10));
    expect(q(el, '.cg-board-live')!.textContent).toBe('');
    key(cardById(el, '1'), 'ArrowUp', { altKey: true });
    key(cardById(el, '4'), 'ArrowDown', { altKey: true });
    expect(log).toHaveLength(1);
  });

  it('sorts by the order field and reports a number between the new neighbours', async () => {
    const { el, log } = await mount({ orderField: 'done' });
    expect(cardTitles(el, 'Todo')).toEqual(['Plan', 'Write docs']);
    key(cardById(el, '4'), 'ArrowDown', { altKey: true });
    expect(log).toEqual([['cobalt-card-move', { rowId: 4, lane: 'Todo', index: 1, beforeId: null, order: 11 }]]);
  });

  it('announces the place when an order field keeps it', async () => {
    const { el } = await mount({ orderField: 'done' });
    key(cardById(el, '4'), 'ArrowDown', { altKey: true });
    await until(() => expect(q(el, '.cg-board-live')!.textContent).toBe('Plan is now number 2 of 2 in Todo'));
  });

  it('does not reorder when moving is off', async () => {
    const { el, log } = await mount({ allow: { move: false } });
    key(cardById(el, '4'), 'ArrowUp', { altKey: true });
    expect(log).toEqual([]);
  });
});

describe('kanbanView with a paged grid', () => {
  it('shows every card the filters leave, as the pager is hidden', async () => {
    const { el } = await mount();
    const before = all(el, '[data-item-id]').length;
    el.gridEngine.setPagination({ enabled: true, pageSize: 1 });
    await new Promise((r) => setTimeout(r, 60));
    expect(all(el, '[data-item-id]')).toHaveLength(before);
  });
});

describe('kanbanView swimlanes', () => {
  it('draws a row of lanes for each swimlane in order, with the cards in their cells and a count', async () => {
    const { el } = await mount(SWIM);
    expect(all(el, '.cg-kb-swimlane').map((s) => s.dataset.swimlane)).toEqual(['Ada Lovelace', 'Linus', 'Grace Hopper', 'Unassigned']);
    expect(q(el, '[data-swimlane="Unassigned"]')!.getAttribute('aria-label')).toBe('Unassigned, 2 cards');
    expect(idsIn(cell(el, 'Todo', 'Ada Lovelace'))).toEqual(['1']);
    expect(idsIn(cell(el, 'Todo', 'Linus'))).toEqual(['4']);
    expect(idsIn(cell(el, 'Done', 'Unassigned'))).toEqual(['3']);
    expect(all(el, '.cg-kb-lanehead').map((l) => l.dataset.lane)).toEqual(['Todo', 'In Progress', 'Done', 'Unassigned']);
    expect(q(el, '.cg-kb-lanehead[data-lane="Todo"] .cg-kb-count')!.textContent).toBe('2');
  });

  it('checks a lane limit over every swimlane', async () => {
    const { el } = await mount({ ...SWIM, wipLimits: { Todo: 1 } });
    expect(q(el, '.cg-kb-lanehead[data-lane="Todo"]')!.dataset.overLimit).toBe('true');
  });

  it('moves a card to another swimlane by drop, and says the swimlane', async () => {
    const { el, log } = await mount(SWIM);
    dropOn(el, '1', cell(el, 'Todo', 'Linus'));
    expect(log).toEqual([['cobalt-card-move', { rowId: 1, lane: 'Todo', index: 1, beforeId: null, swimlane: 'Linus' }]]);
    dropOn(el, '1', cell(el, 'Done', 'Linus'));
    expect(log[1]).toEqual(['cobalt-card-move', { rowId: 1, lane: 'Done', index: 0, beforeId: null, swimlane: 'Linus' }]);
  });

  it('moves across swimlanes with Alt, Shift and the up and down arrows, and across lanes inside the swimlane', async () => {
    const { el, log } = await mount(SWIM);
    key(cardById(el, '1'), 'ArrowDown', { altKey: true, shiftKey: true });
    expect(log).toEqual([['cobalt-card-move', { rowId: 1, lane: 'Todo', index: 1, beforeId: null, swimlane: 'Linus' }]]);
    key(cardById(el, '1'), 'ArrowUp', { altKey: true, shiftKey: true });
    expect(log).toHaveLength(1);
    key(cardById(el, '4'), 'ArrowUp', { altKey: true, shiftKey: true });
    expect(log[1]).toEqual(['cobalt-card-move', { rowId: 4, lane: 'Todo', index: 1, beforeId: null, swimlane: 'Ada Lovelace' }]);
    key(cardById(el, '1'), 'ArrowRight', { altKey: true });
    expect(log[2]).toEqual(['cobalt-card-move', { rowId: 1, lane: 'In Progress', index: 0, beforeId: null, swimlane: 'Ada Lovelace' }]);
    await until(() => expect(q(el, '.cg-board-live')!.textContent).toBe('Write docs moved to In Progress'));
  });

  it('adds a card with its lane and swimlane filled in', async () => {
    const { el } = await mount(SWIM);
    (cell(el, 'Done', 'Linus').querySelector('.cg-kb-add') as HTMLElement).click();
    const dlg = q(el, '[role="dialog"]')!;
    expect(dlg.querySelector<HTMLSelectElement>('[name="stage"]')!.value).toBe('Done');
    expect(dlg.querySelector<HTMLSelectElement>('[name="owner"]')!.value).toBe('Linus');
  });

  it('keeps one tab stop, and the side arrows stay inside the swimlane', async () => {
    const { el } = await mount(SWIM);
    expect(all(el, '.cg-kb-card').filter((c) => c.tabIndex === 0)).toHaveLength(1);
    const a = cardById(el, '1');
    a.focus();
    key(a, 'ArrowRight');
    expect(el.shadowRoot!.activeElement).toBe(a);
  });
});

describe('kanbanView folding', () => {
  it('has no fold buttons unless collapsible', async () => {
    const { el } = await mount();
    expect(q(el, '.cg-kb-fold')).toBeNull();
  });

  it('folds a lane away, keeps the count, tells onCollapse, and opens it again', async () => {
    const onCollapse = vi.fn();
    const { el } = await mount({ collapsible: true, onCollapse });
    const btn = q(el, '[data-fold="lane:Todo"]')!;
    expect(btn.getAttribute('aria-label')).toBe('Collapse Todo');
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    btn.click();
    expect(onCollapse).toHaveBeenCalledWith({ lane: 'Todo', collapsed: true });
    expect(lane(el, 'Todo').querySelector('.cg-kb-card')).toBeNull();
    expect(lane(el, 'Todo').dataset.folded).toBe('');
    expect(lane(el, 'Todo').getAttribute('aria-label')).toBe('Todo, 2 cards');
    const open = q(el, '[data-fold="lane:Todo"]')!;
    expect(open.getAttribute('aria-label')).toBe('Expand Todo');
    expect(open.getAttribute('aria-expanded')).toBe('false');
    open.click();
    expect(onCollapse).toHaveBeenLastCalledWith({ lane: 'Todo', collapsed: false });
    expect(cardTitles(el, 'Todo')).toEqual(['Write docs', 'Plan']);
  });

  it('starts with the lanes and swimlanes it is given folded, and starts again from a new list', async () => {
    const { el } = await mount({ ...SWIM, collapsible: true, collapsedLanes: ['Done'], collapsedSwimlanes: ['Linus'] });
    expect(cardById(el, '3')).toBeNull();
    expect(cardById(el, '4')).toBeNull();
    expect(cardById(el, '1')).not.toBeNull();
    el.kanbanView = { ...VIEW, ...SWIM, collapsible: true, collapsedLanes: [], collapsedSwimlanes: ['Linus'] };
    await until(() => expect(cardById(el, '3')).not.toBeNull());
  });

  it('folds a swimlane away and tells onCollapse', async () => {
    const onCollapse = vi.fn();
    const { el } = await mount({ ...SWIM, collapsible: true, onCollapse });
    q(el, '[data-fold="swimlane:Linus"]')!.click();
    expect(onCollapse).toHaveBeenCalledWith({ swimlane: 'Linus', collapsed: true });
    expect(cardById(el, '4')).toBeNull();
    expect(q(el, '[data-swimlane="Linus"]')!.getAttribute('aria-label')).toBe('Linus, 1 cards');
  });

  it('takes no drop on a folded lane, and Alt and a side arrow go past it', async () => {
    const { el, log } = await mount({ collapsible: true, collapsedLanes: ['In Progress'] });
    dropOn(el, '1', lane(el, 'In Progress'));
    expect(log).toEqual([]);
    key(cardById(el, '1'), 'ArrowRight', { altKey: true });
    expect(log).toEqual([['cobalt-card-move', { rowId: 1, lane: 'Done', index: 1, beforeId: null }]]);
  });
});

describe('kanbanView position in lane, by click', () => {
  const place = (el: El, which: 'up' | 'down') => q(el, `[role="dialog"] [data-place="${which}"]`)!;

  it('puts a card one place earlier or later from its box, with the event the Alt arrow keys raise', async () => {
    const { el, log } = await mount();
    key(cardById(el, '1'), 'Enter');
    expect(q(el, '[role="dialog"] [role="group"]')!.getAttribute('aria-label')).toBe('Position in lane');
    expect(place(el, 'up').getAttribute('aria-disabled')).toBe('true');
    place(el, 'down').click();
    expect(log).toEqual([['cobalt-card-move', { rowId: 1, lane: 'Todo', index: 1, beforeId: null }]]);
  });

  it('does not move past either end, and keeps the buttons in step with the lane', async () => {
    const { el, log } = await mount({ orderField: 'done' });
    // Sorted by the order field: Plan, Write docs
    key(cardById(el, '4'), 'Enter');
    place(el, 'up').click();
    expect(log).toEqual([]);
    place(el, 'down').click();
    expect(log).toHaveLength(1);
    // The page writes the order the event reports, and the box follows
    el.rows = ROWS.map((r) => (r.id === 4 ? { ...r, done: (log[0][1] as Rec).order } : r));
    await until(() => expect(place(el, 'down').getAttribute('aria-disabled')).toBe('true'));
    expect(place(el, 'up').hasAttribute('aria-disabled')).toBe(false);
    place(el, 'up').click();
    expect(log).toHaveLength(2);
  });

  it('is left out for a card alone in its lane', async () => {
    const { el } = await mount();
    key(cardById(el, '2'), 'Enter');
    expect(q(el, '[role="dialog"]')).not.toBeNull();
    expect(q(el, '[role="dialog"] [data-place]')).toBeNull();
  });
});
