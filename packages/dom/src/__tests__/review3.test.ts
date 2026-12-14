import { afterEach, describe, expect, it } from 'vitest';
import { GridEngine } from '@cobalt-grid/core';
import { attachColumnDragActions } from '../gestures/column-drag-actions.js';

type Rec = Record<string, unknown>;

const stops: Array<() => void> = [];
afterEach(() => {
  for (const s of stops.splice(0)) s();
  document.body.innerHTML = '';
});

function drag(escape: boolean) {
  const engine = new GridEngine<Rec>({
    columns: [
      { key: 'a', title: 'A' },
      { key: 'b', title: 'B' },
    ],
    rows: [{ id: 1, a: 1, b: 2 }],
  });
  const root = document.createElement('div');
  root.innerHTML = '<div class="cg-viewport"><div class="cg-header-cell" data-col-key="b"></div></div>';
  document.body.appendChild(root);
  root.getBoundingClientRect = () => new DOMRect(0, 0, 400, 300);
  stops.push(attachColumnDragActions({ root, engine, dragToPin: false, dragToHide: true, rtl: false }));
  const head = root.querySelector('.cg-header-cell')!;
  const fire = (target: EventTarget, type: string, init: Record<string, unknown> = {}) => {
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(e, { dataTransfer: { dropEffect: 'none' }, clientX: 900, clientY: 900, ...init });
    target.dispatchEvent(e);
  };
  fire(head, 'dragstart');
  if (escape) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  fire(head, 'dragend');
  return engine.getState().hiddenColumns.has('b');
}

describe('dragging a header out of the grid', () => {
  it('hides the column when it is dropped outside', () => {
    expect(drag(false)).toBe(true);
  });

  it('keeps the column when the drag was cancelled with Escape', () => {
    expect(drag(true)).toBe(false);
  });
});
