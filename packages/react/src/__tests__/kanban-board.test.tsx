import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KanbanView } from '../index';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});
function mount(node: React.ReactElement) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(node));
}

const data = [
  { id: 'a', title: 'Alpha', lane: 'Todo', team: 'Red', n: 1 },
  { id: 'b', title: 'Beta', lane: 'Todo', team: 'Red', n: 2 },
  { id: 'c', title: 'Gamma', lane: 'Todo', team: 'Blue', n: 3 },
  { id: 'd', title: 'Delta', lane: 'Done', team: 'Red', n: 4 },
];
const rows = data.map((d) => ({ id: d.id, data: d }));
const base = { rows, titleField: 'title', laneField: 'lane', lanes: ['Todo', 'Doing', 'Done'] };

const item = (id: string) => host.querySelector<HTMLElement>(`[data-item-id="${id}"]`)!;
const lane = (name: string, swim?: string) =>
  [...host.querySelectorAll<HTMLElement>(`[data-lane="${name}"]`)].find((l) => (swim ? l.closest('[data-swimlane]')?.getAttribute('data-swimlane') === swim : true) && l.querySelector('[data-item-id]') !== undefined)!;
const cell = (name: string, swim: string) => host.querySelector<HTMLElement>(`[data-swimlane="${swim}"] [data-lane="${name}"]`)!;
const ids = (el: Element) => [...el.querySelectorAll<HTMLElement>('[data-item-id]')].map((n) => n.dataset.itemId);
const key = (el: Element, init: KeyboardEventInit) => act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })));
const fire = (el: Element, name: string, init: Record<string, unknown> = {}) =>
  act(() => {
    const e = new Event(name, { bubbles: true, cancelable: true });
    Object.assign(e, init);
    el.dispatchEvent(e);
  });
const drag = (id: string, target: Element, clientY?: number) => {
  fire(item(id), 'dragstart');
  fire(target, 'dragover');
  fire(target, 'drop', clientY === undefined ? {} : { clientY });
};
const rect = (el: Element, top: number, height = 20) => (el.getBoundingClientRect = () => ({ top, height, bottom: top + height, left: 0, right: 100, width: 100, x: 0, y: top, toJSON: () => ({}) }));

describe('KanbanView work in progress limits', () => {
  it('shows count and limit, and marks a lane over its limit', () => {
    mount(<KanbanView {...base} wipLimits={{ Todo: 2, Doing: 1, Done: 5 }} />);
    expect(lane('Todo').getAttribute('data-over-limit')).toBe('true');
    expect(lane('Todo').getAttribute('aria-label')).toBe('Todo, 3 of 2 cards, over the limit');
    expect(lane('Todo').textContent).toContain('3/2');
    expect(lane('Doing').getAttribute('data-over-limit')).toBeNull();
    expect(lane('Doing').getAttribute('aria-label')).toBe('Doing, 0 of 1 cards');
    expect(lane('Done').textContent).toContain('1/5');
  });

  it('shows a plain count in a lane without a limit', () => {
    mount(<KanbanView {...base} />);
    expect(lane('Todo').getAttribute('aria-label')).toBe('Todo, 3 cards');
    expect(lane('Todo').textContent).toContain('3');
    expect(lane('Todo').textContent).not.toContain('/');
  });

  it('lets a move into a full lane happen unless wipBlock is on, and then says why not', () => {
    const onMoveCard = vi.fn();
    mount(<KanbanView {...base} wipLimits={{ Done: 1 }} onMoveCard={onMoveCard} />);
    drag('a', lane('Done'));
    expect(onMoveCard).toHaveBeenCalledTimes(1);
    onMoveCard.mockClear();
    act(() => root!.render(<KanbanView {...base} wipLimits={{ Done: 1 }} wipBlock onMoveCard={onMoveCard} />));
    drag('a', lane('Done'));
    expect(onMoveCard).not.toHaveBeenCalled();
    expect(host.querySelector('[role="alert"]')!.textContent).toBe('Done is full. The limit is 1.');
    act(() => root!.render(<KanbanView {...base} lanes={['Todo', 'Done']} wipLimits={{ Done: 1 }} wipBlock onMoveCard={onMoveCard} />));
    key(item('a'), { key: 'ArrowRight', altKey: true });
    expect(onMoveCard).not.toHaveBeenCalled();
  });

  it('never blocks a move inside a full lane, and takes the message away on the next move', () => {
    const onMoveCard = vi.fn();
    mount(<KanbanView {...base} wipLimits={{ Todo: 1, Done: 1 }} wipBlock onMoveCard={onMoveCard} />);
    key(item('a'), { key: 'ArrowDown', altKey: true });
    expect(onMoveCard).toHaveBeenCalledWith('a', 'Todo', { index: 1, beforeId: 'c' });
    key(item('d'), { key: 'ArrowLeft', altKey: true });
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });
});

describe('KanbanView reordering inside a lane', () => {
  it('reports the place of a card dropped between two others', () => {
    const onMoveCard = vi.fn();
    mount(<KanbanView {...base} onMoveCard={onMoveCard} />);
    rect(item('a'), 0);
    rect(item('b'), 40);
    rect(item('c'), 80);
    drag('a', lane('Todo'), 70);
    expect(onMoveCard).toHaveBeenCalledWith('a', 'Todo', { index: 1, beforeId: 'c' });
  });

  it('does not report a drop where the card already is', () => {
    const onMoveCard = vi.fn();
    mount(<KanbanView {...base} onMoveCard={onMoveCard} />);
    rect(item('a'), 0);
    rect(item('b'), 40);
    rect(item('c'), 80);
    drag('a', lane('Todo'), 5);
    expect(onMoveCard).not.toHaveBeenCalled();
  });

  it('puts a card last in another lane when the sizes are unknown, and reports it', () => {
    const onMoveCard = vi.fn();
    mount(<KanbanView {...base} onMoveCard={onMoveCard} />);
    drag('a', lane('Done'));
    expect(onMoveCard).toHaveBeenCalledWith('a', 'Done', { index: 1, beforeId: null });
  });

  it('moves a card up and down with Alt and the arrows, and stops at the ends', () => {
    const onMoveCard = vi.fn();
    mount(<KanbanView {...base} onMoveCard={onMoveCard} />);
    key(item('b'), { key: 'ArrowUp', altKey: true });
    expect(onMoveCard).toHaveBeenLastCalledWith('b', 'Todo', { index: 0, beforeId: 'a' });
    key(item('a'), { key: 'ArrowUp', altKey: true });
    key(item('c'), { key: 'ArrowDown', altKey: true });
    expect(onMoveCard).toHaveBeenCalledTimes(1);
    key(item('a'), { key: 'ArrowDown', altKey: true });
    expect(onMoveCard).toHaveBeenLastCalledWith('a', 'Todo', { index: 1, beforeId: 'c' });
  });

  it('sorts by the order field and reports a number between the new neighbours', () => {
    const onMoveCard = vi.fn();
    const shuffled = [rows[2], rows[0], rows[1], rows[3]];
    mount(<KanbanView {...base} rows={shuffled} orderField="n" onMoveCard={onMoveCard} />);
    expect(ids(lane('Todo'))).toEqual(['a', 'b', 'c']);
    key(item('a'), { key: 'ArrowDown', altKey: true });
    expect(onMoveCard).toHaveBeenCalledWith('a', 'Todo', { index: 1, beforeId: 'c', order: 2.5 });
  });

  it('says the new place to a screen reader when an order field keeps it', () => {
    mount(<KanbanView {...base} orderField="n" onMoveCard={vi.fn()} />);
    key(item('a'), { key: 'ArrowDown', altKey: true });
    expect(host.querySelector('[role="status"]')!.textContent).toBe('Alpha is now number 2 of 3 in Todo');
  });

  it('does not say a new place in a lane that the board cannot keep without an order field', () => {
    const onMoveCard = vi.fn();
    mount(<KanbanView {...base} onMoveCard={onMoveCard} />);
    key(item('a'), { key: 'ArrowDown', altKey: true });
    expect(onMoveCard).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[role="status"]')!.textContent).toBe('');
  });

  it('puts a card among cards that have no order without sending it to the top', () => {
    const onMoveCard = vi.fn();
    const mixed = [{ id: 'a', data: { title: 'A', lane: 'Todo', n: 1 } }, { id: 'b', data: { title: 'B', lane: 'Todo' } }, { id: 'c', data: { title: 'C', lane: 'Todo' } }];
    mount(<KanbanView {...base} rows={mixed} orderField="n" onMoveCard={onMoveCard} />);
    key(item('a'), { key: 'ArrowDown', altKey: true });
    const move = onMoveCard.mock.calls.at(-1)![2];
    expect(move.order).toBe(2);
    expect(move.renumber).toEqual([{ id: 'b', order: 1 }, { id: 'c', order: 3 }]);
  });

  it('keeps the folding the user made when the parent lists the folded lanes in another order', () => {
    const render = (lanes: string[]) => act(() => root!.render(<KanbanView {...base} collapsible collapsedLanes={lanes} />));
    mount(<KanbanView {...base} collapsible collapsedLanes={['Todo', 'Done']} />);
    const toggle = () => [...host.querySelectorAll<HTMLElement>('button[aria-expanded]')].find((b) => b.getAttribute('aria-label')?.includes('Todo'))!;
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    act(() => toggle().click());
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    render(['Done', 'Todo']);
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
  });

  it('gives a card a tab stop and the keys when the page only moves cards', () => {
    mount(<KanbanView {...base} onMoveCard={vi.fn()} />);
    expect(item('a').tabIndex).toBe(0);
  });
});

describe('KanbanView swimlanes', () => {
  const swim = { ...base, swimlaneField: 'team', swimlanes: ['Blue', 'Red'] };

  it('draws a row of lanes for each swimlane, in order, with its count', () => {
    mount(<KanbanView {...swim} />);
    const names = [...host.querySelectorAll('[data-swimlane]')].map((s) => s.getAttribute('data-swimlane'));
    expect(names).toEqual(['Blue', 'Red']);
    expect(host.querySelector('[data-swimlane="Red"]')!.getAttribute('aria-label')).toBe('Red, 3 cards');
    expect(ids(cell('Todo', 'Red'))).toEqual(['a', 'b']);
    expect(ids(cell('Todo', 'Blue'))).toEqual(['c']);
    expect(ids(cell('Done', 'Red'))).toEqual(['d']);
  });

  it('keeps the count of a lane over every swimlane, with its limit', () => {
    mount(<KanbanView {...swim} wipLimits={{ Todo: 2 }} />);
    const head = host.querySelector('[data-lane="Todo"]')!;
    expect(head.getAttribute('aria-label')).toBe('Todo, 3 of 2 cards, over the limit');
  });

  it('moves a card to another swimlane by drop and says which swimlane', () => {
    const onMoveCard = vi.fn();
    mount(<KanbanView {...swim} onMoveCard={onMoveCard} />);
    drag('a', cell('Todo', 'Blue'));
    expect(onMoveCard).toHaveBeenCalledWith('a', 'Todo', { index: 1, beforeId: null, swimlane: 'Blue' });
    drag('a', cell('Done', 'Blue'));
    expect(onMoveCard).toHaveBeenLastCalledWith('a', 'Done', { index: 0, beforeId: null, swimlane: 'Blue' });
  });

  it('moves a card across swimlanes with Alt, Shift and the up and down arrows', () => {
    const onMoveCard = vi.fn();
    mount(<KanbanView {...swim} onMoveCard={onMoveCard} />);
    key(item('a'), { key: 'ArrowUp', altKey: true, shiftKey: true });
    expect(onMoveCard).toHaveBeenLastCalledWith('a', 'Todo', { index: 1, beforeId: null, swimlane: 'Blue' });
    key(item('c'), { key: 'ArrowUp', altKey: true, shiftKey: true });
    expect(onMoveCard).toHaveBeenCalledTimes(1);
    key(item('c'), { key: 'ArrowDown', altKey: true, shiftKey: true });
    expect(onMoveCard).toHaveBeenLastCalledWith('c', 'Todo', { index: 2, beforeId: null, swimlane: 'Red' });
  });

  it('adds a card with the lane and the swimlane filled in', () => {
    const onCreateItem = vi.fn();
    mount(<KanbanView {...swim} onCreateItem={onCreateItem} />);
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="Add item: Doing, Blue"]')!.click());
    const form = document.body.querySelector<HTMLElement>('[role="dialog"]')!;
    expect((form.querySelector('[name="lane"]') as HTMLSelectElement).value).toBe('Doing');
    expect((form.querySelector('[name="team"]') as HTMLSelectElement).value).toBe('Blue');
  });
});

describe('KanbanView folding', () => {
  it('has no fold buttons unless collapsible', () => {
    mount(<KanbanView {...base} />);
    expect(host.querySelector('[aria-expanded]')).toBeNull();
  });

  it('folds a lane away, keeps its count, and tells the page', () => {
    const onCollapse = vi.fn();
    mount(<KanbanView {...base} collapsible onCollapse={onCollapse} />);
    const btn = host.querySelector<HTMLButtonElement>('[aria-label="Collapse Todo"]')!;
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    act(() => btn.click());
    expect(onCollapse).toHaveBeenCalledWith({ lane: 'Todo', collapsed: true });
    expect(item('a')).toBeNull();
    expect(lane('Todo').getAttribute('aria-label')).toBe('Todo, 3 cards');
    const open = host.querySelector<HTMLButtonElement>('[aria-label="Expand Todo"]')!;
    expect(open.getAttribute('aria-expanded')).toBe('false');
    act(() => open.click());
    expect(onCollapse).toHaveBeenLastCalledWith({ lane: 'Todo', collapsed: false });
    expect(item('a')).not.toBeNull();
  });

  it('starts with the lanes and swimlanes it is given folded', () => {
    mount(<KanbanView {...base} swimlaneField="team" collapsible collapsedLanes={['Done']} collapsedSwimlanes={['Blue']} />);
    expect(item('c')).toBeNull();
    expect(item('d')).toBeNull();
    expect(item('a')).not.toBeNull();
    act(() => root!.render(<KanbanView {...base} swimlaneField="team" collapsible collapsedLanes={[]} collapsedSwimlanes={['Blue']} />));
    expect(item('d')).not.toBeNull();
  });

  it('folds a swimlane and tells the page', () => {
    const onCollapse = vi.fn();
    mount(<KanbanView {...base} swimlaneField="team" collapsible onCollapse={onCollapse} />);
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="Collapse Red"]')!.click());
    expect(onCollapse).toHaveBeenCalledWith({ swimlane: 'Red', collapsed: true });
    expect(item('a')).toBeNull();
    expect(item('c')).not.toBeNull();
  });

  it('takes no drop on a folded lane and moves by keyboard past it', () => {
    const onMoveCard = vi.fn();
    mount(<KanbanView {...base} collapsible collapsedLanes={['Doing']} onMoveCard={onMoveCard} />);
    drag('a', lane('Doing'));
    expect(onMoveCard).not.toHaveBeenCalled();
    key(item('a'), { key: 'ArrowRight', altKey: true });
    expect(onMoveCard).toHaveBeenCalledWith('a', 'Done', { index: 1, beforeId: null });
  });
});

describe('KanbanView in right-to-left text', () => {
  it('turns Alt and the side arrows round', () => {
    const onMoveCard = vi.fn();
    mount(<KanbanView {...base} onMoveCard={onMoveCard} />);
    item('d').style.direction = 'rtl';
    key(item('d'), { key: 'ArrowRight', altKey: true });
    expect(onMoveCard).toHaveBeenCalledWith('d', 'Doing', expect.anything());
  });
});

describe('KanbanView position in lane, by click', () => {
  const place = (which: 'up' | 'down') => host.querySelector<HTMLElement>(`[role="dialog"] [data-place="${which}"]`)!;
  const open = (id: string) => act(() => void item(id).click());
  const ok = vi.fn();

  it('puts a card one place earlier or later from its box, with the call the Alt arrow keys make', () => {
    const onMoveCard = vi.fn();
    mount(<KanbanView {...base} onMoveCard={onMoveCard} onEditItem={ok} />);
    open('a');
    expect(host.querySelector('[role="dialog"] [role="group"]')!.getAttribute('aria-label')).toBe('Position in lane');
    expect(place('up').getAttribute('aria-disabled')).toBe('true');
    act(() => place('up').click());
    expect(onMoveCard).not.toHaveBeenCalled();
    act(() => place('down').click());
    expect(onMoveCard).toHaveBeenCalledWith('a', 'Todo', { index: 1, beforeId: 'c' });
  });

  it('says the new place when an order field keeps it, and follows the card as the page moves it', () => {
    const onMoveCard = vi.fn();
    const withOrder = (n: Record<string, number>) => data.map((d) => ({ id: d.id, data: { ...d, n: n[d.id] ?? d.n } }));
    mount(<KanbanView {...base} rows={withOrder({})} orderField="n" onMoveCard={onMoveCard} onEditItem={ok} />);
    open('b');
    act(() => place('down').click());
    expect(onMoveCard).toHaveBeenCalledWith('b', 'Todo', expect.objectContaining({ index: 2 }));
    expect(host.querySelector('[role="status"]')!.textContent).toBe('Beta is now number 3 of 3 in Todo');
    act(() => root!.render(<KanbanView {...base} rows={withOrder({ b: 4 })} orderField="n" onMoveCard={onMoveCard} onEditItem={ok} />));
    expect(place('down').getAttribute('aria-disabled')).toBe('true');
    expect(place('up').hasAttribute('aria-disabled')).toBe(false);
  });

  it('keeps a card in its swimlane', () => {
    const onMoveCard = vi.fn();
    mount(<KanbanView {...base} swimlaneField="team" onMoveCard={onMoveCard} onEditItem={ok} />);
    open('a');
    act(() => place('down').click());
    expect(onMoveCard).toHaveBeenCalledWith('a', 'Todo', expect.objectContaining({ index: 1, swimlane: 'Red' }));
  });

  it('is left out for a card alone in its lane, and without onMoveCard', () => {
    mount(<KanbanView {...base} onMoveCard={vi.fn()} onEditItem={ok} />);
    open('d');
    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
    expect(host.querySelector('[data-place]')).toBeNull();
    act(() => root!.render(<KanbanView {...base} onEditItem={ok} />));
    open('a');
    expect(host.querySelector('[data-place]')).toBeNull();
  });
});
