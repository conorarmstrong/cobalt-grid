import { describe, expect, it } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import { buildModels, fakeEngine, modelEnv, normalise, writeDom, writeHtml } from '../testing/index.js';
import { createModelEnv } from '../model/cell-model.js';
import { buildRowModels } from '../model/row-model.js';
import { findHighlight } from '../features/find-highlight.js';
import { richContent } from '../features/rich-content.js';
import { createVNode, patchVNode } from '../patch/vnode-patch.js';
import { serializeVNode } from '../serialize.js';

type Rec = Record<string, unknown>;
const COLS: ColumnDef<Rec>[] = [
  { key: 'name', title: 'Name', width: 100 },
  { key: 'tag', title: 'Tag', width: 100, dataType: 'badge', options: [{ label: 'Needle tag', value: 't' }] },
  { key: 'kind', title: 'Kind', width: 100, dataType: 'select', options: [{ label: 'Needle kind', value: 'k' }] },
  { key: 'qty', title: 'Qty', width: 100, dataType: 'number' },
];
const ROWS: Rec[] = [{ id: 1, name: 'a needle in a Needle', tag: 't', kind: 'k', qty: 5 }, { id: 2, name: 'hay', tag: 't', kind: 'k', qty: 6 }];
const find = (current: { rowId: number; colKey: string } | null = null) => ({ find: { re: /needle/giu, current } });
const rows = (opts: Record<string, unknown> = find()) => buildModels(fakeEngine(ROWS, COLS), [richContent as never, findHighlight as never], opts as never);
const html = (c: { content: unknown }) => {
  const el = document.createElement('div');
  const nodes = (c.content as { nodes: Parameters<typeof createVNode>[1][] }).nodes;
  for (const n of nodes) el.append(createVNode(document, n));
  return el.innerHTML;
};

describe('findHighlight', () => {
  it('is needed only while a find has a pattern', () => {
    const state = fakeEngine(ROWS, COLS).getState() as never;
    expect(findHighlight.needed({} as never, state)).toBe(false);
    expect(findHighlight.needed({ find: null } as never, state)).toBe(false);
    expect(findHighlight.needed(find() as never, state)).toBe(true);
  });

  it('tints a cell that holds a hit and marks the hits in its text', () => {
    const [r1, r2] = rows();
    const name = r1.cells[0];
    expect(name.cls).toContain('cg-find-match');
    expect(html(name)).toBe('<span class="cg-cell-text">a <mark class="cg-find-hit">needle</mark> in a <mark class="cg-find-hit">Needle</mark></span>');
    expect(r2.cells[0].cls).not.toContain('cg-find-match');
    expect(r2.cells[0].content).toEqual({ kind: 'text', text: 'hay' });
  });

  it('marks the hit in a badge and in a select, from the label', () => {
    const [r1] = rows();
    expect(html(r1.cells[1])).toBe('<span class="cg-badge"><mark class="cg-find-hit">Needle</mark> tag</span>');
    expect(html(r1.cells[2])).toBe('<span class="cg-cell-text"><mark class="cg-find-hit">Needle</mark> kind</span>');
  });

  it('marks the current hit apart from the others', () => {
    const [r1] = rows(find({ rowId: 1, colKey: 'name' }));
    expect(r1.cells[0].cls).toContain('cg-find-match-current');
    expect(html(r1.cells[0])).toContain('cg-find-hit cg-find-current');
    expect(r1.cells[1].cls).not.toContain('cg-find-match-current');
  });

  it('leaves a cell alone when the hit is not in what it shows', () => {
    const [r1] = buildModels(fakeEngine([{ id: 1, name: 'x', qty: 5 }], COLS), [findHighlight as never], { find: { re: /nomatch/giu } } as never);
    expect(r1.cells[0].cls).not.toContain('cg-find-match');
    expect(r1.cells[0].content).toEqual({ kind: 'text', text: 'x' });
  });

  it('tints a cell the framework draws and does not mark its text', () => {
    const e = fakeEngine(ROWS, COLS);
    const env = modelEnv(e, [findHighlight as never], find() as never);
    const slots = { wantsCell: () => true, wantsEditor: () => false, wantsRow: () => false };
    const [r1] = buildRowModels(createModelEnv({ engine: e, options: env.options, layout: env.layout, scale: env.scale, colStart: env.colStart, colEnd: env.colEnd, hooks: env.hooks, slots }), 0, 0);
    expect(r1.cells[0].cls).toContain('cg-find-match');
    expect(r1.cells[0].content.kind).toBe('slot');
  });

  it('gives a cell with another pattern another key', () => {
    const a = rows(find())[0].cells[0].key;
    const b = rows({ find: { re: /hay|a/giu } })[0].cells[0].key;
    expect(a).not.toBe(b);
    expect(rows(find())[0].cells[0].key).not.toBe(buildModels(fakeEngine(ROWS, COLS), [], {})[0].cells[0].key);
  });

  it('writes the same markup in the DOM and in HTML', () => {
    const m = rows(find({ rowId: 1, colKey: 'name' }))[0];
    const holder = document.createElement('div');
    holder.innerHTML = writeHtml(m);
    expect(normalise(writeDom(m))).toBe(normalise(holder.firstElementChild!));
  });
});

describe('text nodes in a node tree', () => {
  it('draws, escapes and patches a #text node between elements', () => {
    const tree = { tag: 'p', children: [{ tag: '#text', text: 'a<b' }, { tag: 'b', text: 'x' }, { tag: '#text', text: 'c' }] };
    expect(serializeVNode(tree)).toBe('<p>a&lt;b<b>x</b>c</p>');
    const el = createVNode(document, tree) as HTMLElement;
    expect(el.innerHTML).toBe('a&lt;b<b>x</b>c');
    const keep = el.childNodes[0];
    patchVNode(el, tree.children, [{ tag: '#text', text: 'z' }, tree.children[1], tree.children[2]]);
    expect(el.childNodes[0]).toBe(keep);
    expect(el.innerHTML).toBe('z<b>x</b>c');
    patchVNode(el, [{ tag: '#text', text: 'z' }, tree.children[1], tree.children[2]], [tree.children[1]]);
    expect(el.innerHTML).toBe('<b>x</b>');
  });
});
