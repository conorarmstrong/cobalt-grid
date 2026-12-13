import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import type { CellModel, RenderFeature, VNode } from '@cobalt-grid/dom/internal';
import { buildModels, fakeEngine, normalise, writeCell } from '../../../dom/src/testing/index.js';
import { CellShell, VNodeView } from '../components/grid/CellShell.js';

type Rec = Record<string, unknown>;
const COLS: ColumnDef<Rec>[] = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 90 },
  { key: 'done', title: 'Done', dataType: 'boolean', width: 80, pinned: 'right' },
  { key: 'team', title: 'Team', width: 100, pinned: 'left' },
];
const ROWS: Rec[] = Array.from({ length: 3 }, (_, i) => ({ id: i + 1, name: `n${i} <b>`, qty: i * 10, done: i % 2 === 1, team: 'A' }));

const decor: RenderFeature<Rec> = {
  id: 'decor',
  part: 'decor',
  cssParts: [],
  needed: () => true,
  deps: 1,
  install: () => ({
    cellModel(m) {
      if (m.colKey !== 'name') return '';
      m.before.push({ tag: 'span', key: 'f1', cls: 'cg-flash cg-flash-up', attrs: { 'aria-hidden': 'true' } });
      m.wrap = {
        node: { tag: 'span', cls: 'cg-tree-cell', style: { 'padding-inline-start': 18, '--cg-d': 1 }, children: [{ tag: 'button', cls: 'cg-expand-btn', attrs: { type: 'button', tabindex: -1, 'data-cg-part': 'expand', 'data-cg-action': 'toggle-tree', 'aria-expanded': true }, text: '>' }] },
        contentAt: [],
      };
      m.after.push({ tag: 'button', cls: 'cg-copy-btn', attrs: { type: 'button', 'data-cg-action': 'copy-cell' }, text: 'c' });
      return 'd';
    },
  }),
};

const shellHtml = (m: CellModel, children?: React.ReactNode) => renderToString(<CellShell model={m}>{children}</CellShell>);

describe('the React shell of a cell model', () => {
  it('draws the markup the DOM writer draws, for plain, pinned, selected and decorated cells', () => {
    const e = fakeEngine(ROWS, COLS);
    e.setActiveCell({ rowIndex: 1, colIndex: 1 });
    e.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 1 }, end: { rowIndex: 1, colIndex: 2 } }]);
    for (const features of [[], [decor]]) {
      const cells = buildModels(e, features, { rowSelect: true, rowNumbers: true }).flatMap((r) => [...r.utility, ...r.cells]);
      expect(cells.length).toBeGreaterThan(10);
      for (const m of cells) expect(normalise(shellHtml(m))).toBe(normalise(writeCell(document, m)));
    }
  });

  it('draws the content a framework hands it, in the wrap when there is one', () => {
    const [row] = buildModels(fakeEngine(ROWS, COLS), [decor], {}, [0, 0]);
    const name = row.cells.find((c) => c.colKey === 'name')!;
    const slot: CellModel = { ...name, content: { kind: 'slot', slotKind: 'cell' }, attrs: { ...name.attrs, 'data-cg-slot': '' } };
    const html = shellHtml(slot, <i className="mine">custom</i>);
    const dom = writeCell(document, slot);
    dom.querySelector('.cg-tree-cell')!.append(Object.assign(document.createElement('i'), { className: 'mine', textContent: 'custom' }));
    expect(normalise(html)).toBe(normalise(dom));
    expect(html).toContain('data-cg-slot=""');
  });

  it('draws a VNode tree with React property names, svg and boolean attributes included', () => {
    const tree: VNode = {
      tag: 'div',
      cls: 'a',
      attrs: { 'data-cg-part': 'expand', hidden: true, tabindex: -1, 'aria-label': 'x' },
      style: { 'inset-inline-start': 4, order: 2, '--cg-d': 1 },
      children: [
        { tag: 'svg', ns: 'svg', attrs: { viewBox: '0 0 16 16', 'stroke-width': '1.5', fill: 'none' }, children: [{ tag: 'path', attrs: { d: 'M0 0' } }] },
        { tag: 'input', attrs: { type: 'checkbox', checked: true, disabled: true } },
      ],
    };
    const html = renderToString(<VNodeView node={tree} />);
    expect(html).toContain('stroke-width="1.5"');
    expect(html).toContain('style="inset-inline-start:4px;order:2;--cg-d:1"');
    expect(html).toContain('hidden=""');
    expect(html).toContain('tabindex="-1"');
    expect(html).toMatch(/<input[^>]*checked=""/);
  });

  it('draws a #text node between elements, and the referrer policy of an image', () => {
    const tree: VNode = { tag: 'span', children: [{ tag: '#text', text: 'a<b ' }, { tag: 'mark', cls: 'hit', text: 'x' }, { tag: 'img', attrs: { src: '/a.png', referrerpolicy: 'no-referrer' } }] };
    const html = renderToString(<VNodeView node={tree} />);
    expect(html).toContain('a&lt;b ');
    expect(html).toContain('<mark class="hit">x</mark>');
    expect(html).toContain('referrerPolicy="no-referrer"');
  });
});
