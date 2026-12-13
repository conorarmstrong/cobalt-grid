import { describe, expect, it, vi } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import type { KeyHandler } from '../contracts/view.js';
import { classifyEvent, createDispatcher, hitFromTarget, keyTargetOf, type DispatchDeps } from '../events.js';
import { fakeEngine, fakeView } from '../testing/index.js';

type Rec = Record<string, unknown>;
const COLS: ColumnDef<Rec>[] = [{ key: 'a', title: 'A', width: 100 }, { key: 'b', title: 'B', width: 100 }];
const engine = () => fakeEngine([{ id: 7, a: 1, b: 2 }, { id: 8, a: 3, b: 4 }], COLS);
const resolve = { rowId: (_z: string, ri: number) => (ri === 0 ? 7 : ri === 1 ? 8 : undefined), colKey: (ci: number) => COLS[ci]?.key ?? null };

function grid() {
  const root = document.createElement('div');
  root.innerHTML = `
    <div class="cg-header"><div class="cg-header-cell" tabindex="0"></div></div>
    <div class="cg-body"><div class="cg-row" data-ri="0">
      <div class="cg-cell" data-ci="0"><span id="text">1</span><button id="tree" data-cg-part="expand" data-cg-action="toggle-tree"></button></div>
      <div class="cg-cell" data-ci="1" data-cg-slot=""><b id="custom">x</b><button id="stops" data-cg-part="slotContent"></button></div>
      <div class="cg-cell cg-cell-editing" data-ci="2"><input id="editor"></div>
    </div>
    <div class="cg-row cg-row-pinned-top" data-ri="0"><div class="cg-cell" data-ci="0" id="pinnedCell"></div></div>
    <div class="cg-row" data-ri="9"><div class="cg-cell" data-ci="0" id="missing"></div></div>
    <div data-cg-nested=""><div class="cg-row" data-ri="0"><div class="cg-cell" data-ci="0" id="inner"></div></div></div></div>`;
  document.body.append(root);
  return { root, q: (id: string) => root.querySelector<HTMLElement>(`#${id}`)! };
}

describe('hit classification', () => {
  it('reads the cell, row and part from the attributes', () => {
    const { root, q } = grid();
    expect(hitFromTarget(q('text'), root, resolve)).toMatchObject({ ri: 0, ci: 0, rowId: 7, colKey: 'a', part: 'cell', zone: 'body' });
    expect(hitFromTarget(q('tree'), root, resolve)?.part).toBe('expand');
    expect(hitFromTarget(q('custom'), root, resolve)?.part).toBe('slotContent');
    expect(hitFromTarget(q('editor'), root, resolve)).toMatchObject({ part: 'editor', ci: 2 });
    expect(hitFromTarget(q('pinnedCell'), root, resolve)?.zone).toBe('pinnedTop');
    root.remove();
  });

  it('has no hit for a row the engine does not know, a node outside the grid or a nested grid', () => {
    const { root, q } = grid();
    expect(hitFromTarget(q('missing'), root, resolve)).toBeNull();
    expect(hitFromTarget(document.body, root, resolve)).toBeNull();
    expect(hitFromTarget(q('inner'), root, resolve)).toBeNull();
    expect(classifyEvent(q('inner'), root, resolve).nested).toBe(true);
    root.remove();
  });

  it('finds the action of the nearest marked node', () => {
    const { root, q } = grid();
    expect(classifyEvent(q('tree'), root, resolve)).toMatchObject({ action: 'toggle-tree', nested: false });
    expect(classifyEvent(q('text'), root, resolve).action).toBeNull();
    root.remove();
  });

  it('names the target of a key', () => {
    const { root, q } = grid();
    expect(keyTargetOf(q('text'), root, false)).toBe('body');
    expect(keyTargetOf(q('editor'), root, false)).toBe('editor');
    expect(keyTargetOf(q('custom'), root, false)).toBe('slotContent');
    expect(keyTargetOf(root.querySelector('.cg-header-cell'), root, false)).toBe('header');
    expect(keyTargetOf(q('text'), root, true)).toBe('header');
    expect(keyTargetOf(document.body, root, false)).toBe('other');
    root.remove();
  });
});

function setup(over: Partial<DispatchDeps<Rec>> = {}) {
  const { root, q } = grid();
  const e = engine();
  const view = fakeView(e, { rowHeight: 36, widths: [100, 100], width: 200, height: 100 });
  const flush = vi.fn();
  const deps: DispatchDeps<Rec> = {
    root,
    engine: e,
    view: () => view,
    resolve,
    isMac: false,
    rtl: () => false,
    headerFocused: () => false,
    editing: () => false,
    hooks: () => [],
    keyStages: () => ({}),
    actions: {},
    callbacks: () => ({ editDeps: () => ({}) as never, clipboard: () => ({}) as never }),
    flush,
    ...over,
  };
  return { root, q, deps, dispatch: createDispatcher(deps), flush };
}
const key = (target: Element, init: KeyboardEventInit) => {
  const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  Object.defineProperty(e, 'target', { value: target });
  return e;
};
const click = (target: Element) => {
  const e = new MouseEvent('click', { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'target', { value: target });
  return e;
};

describe('dispatch', () => {
  it('runs an action before any cell click, and does not call the cell callbacks', () => {
    const onCellClicked = vi.fn();
    const toggle = vi.fn();
    const { dispatch, q, root } = setup({ actions: { 'toggle-tree': toggle }, callbacks: () => ({ onCellClicked, editDeps: () => ({}) as never, clipboard: () => ({}) as never }) });
    expect(dispatch('click', click(q('tree')))).toBe(true);
    expect(toggle).toHaveBeenCalledWith(expect.objectContaining({ rowId: 7, part: 'expand' }), expect.anything());
    expect(onCellClicked).not.toHaveBeenCalled();
    expect(dispatch('click', click(q('text')))).toBe(false);
    expect(onCellClicked).toHaveBeenCalledWith(expect.objectContaining({ rowIndex: 0, colIndex: 0, value: 1 }));
    root.remove();
  });

  it('lets a feature action win over the view action of the same name', () => {
    const own = vi.fn();
    const mine = vi.fn();
    const { dispatch, q, root } = setup({ actions: { 'toggle-tree': own }, hooks: () => [{ actions: { 'toggle-tree': mine } }] });
    dispatch('click', click(q('tree')));
    expect(mine).toHaveBeenCalled();
    expect(own).not.toHaveBeenCalled();
    root.remove();
  });

  it('ignores events from a nested grid', () => {
    const own = vi.fn();
    const { dispatch, q, root } = setup({ hooks: () => [{ event: own }] });
    expect(dispatch('click', click(q('inner')))).toBe(false);
    expect(own).not.toHaveBeenCalled();
    root.remove();
  });

  it('stops at the first feature event hook that returns true', () => {
    const after = vi.fn();
    const { dispatch, q, root } = setup({ hooks: () => [{ event: () => true }, { event: after }] });
    expect(dispatch('click', click(q('text')))).toBe(true);
    expect(after).not.toHaveBeenCalled();
    root.remove();
  });

  it('runs the key stages in order, prevents default when one handles, and adds the feature keys', () => {
    const order: string[] = [];
    const h = (id: string, result: 'handled' | 'pass'): KeyHandler<Rec> => ({ id, key: () => (order.push(id), result) });
    const { dispatch, q, root } = setup({
      keyStages: () => ({ adapter: [h('adapter', 'pass')], editor: [h('editor', 'pass')], view: [h('view', 'handled')], editStart: [h('start', 'pass')] }),
      hooks: () => [{ keys: h('feature', 'pass') }],
    });
    const e = key(q('text'), { key: 'ArrowDown' });
    expect(dispatch('keydown', e)).toBe(true);
    expect(order).toEqual(['adapter', 'editor', 'feature', 'view']);
    expect(e.defaultPrevented).toBe(true);
    const passed = key(q('text'), { key: 'x' });
    order.length = 0;
    const { dispatch: d2 } = setup({ keyStages: () => ({ adapter: [h('adapter', 'pass')] }) });
    expect(d2('keydown', passed)).toBe(false);
    expect(passed.defaultPrevented).toBe(false);
    root.remove();
  });

  it('gives a key from framework content only the adapter and clipboard stages', () => {
    const order: string[] = [];
    const h = (id: string): KeyHandler<Rec> => ({ id, key: () => (order.push(id), 'pass') });
    const { dispatch, q, root } = setup({ keyStages: () => ({ adapter: [h('adapter')], view: [h('view')], clipboard: [h('clipboard')] }) });
    dispatch('keydown', key(q('custom'), { key: 'c', ctrlKey: true }));
    expect(order).toEqual(['adapter', 'clipboard']);
    root.remove();
  });

  it('lets a gesture take a pointerdown on a cell, and never a press on a grid part', () => {
    const gesture = vi.fn(() => true);
    const { dispatch, q, root } = setup({ gesture });
    const down = (el: Element) => {
      const e = new MouseEvent('pointerdown', { bubbles: true });
      Object.defineProperty(e, 'target', { value: el });
      return e as unknown as PointerEvent;
    };
    expect(dispatch('pointerdown', down(q('text')))).toBe(true);
    expect(gesture).toHaveBeenCalledTimes(1);
    expect(dispatch('pointerdown', down(q('tree')))).toBe(false);
    expect(gesture).toHaveBeenCalledTimes(1);
    root.remove();
  });

  it('flushes once when the outermost dispatch returns', () => {
    const { deps, q, root, flush } = setup();
    let nested = false;
    const dispatch = createDispatcher({
      ...deps,
      hooks: () => [
        {
          event: () => {
            if (!nested) {
              nested = true;
              dispatch('mouseover', click(q('text')));
            }
            return false;
          },
        },
      ],
    });
    dispatch('click', click(q('text')));
    expect(flush).toHaveBeenCalledTimes(1);
    root.remove();
  });
});
