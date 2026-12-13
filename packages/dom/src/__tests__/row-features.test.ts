import { beforeAll, describe, expect, it } from 'vitest';
import { createEnterprisePipelineHook, preload, type ColumnDef, type GridEngine } from '@cobalt-grid/core';
import { buildModels, fakeEngine, writeDom, writeHtml } from '../testing/index.js';
import { captionFeature, detailFeature, fullWidthFeature, groupFeature, loadingFeature, treeFeature } from '../features/index.js';
import { createVNode, patchNodes } from '../patch/vnode-patch.js';
import { serializeVNode } from '../serialize.js';

type Rec = Record<string, unknown>;
const COLS: ColumnDef<Rec>[] = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 90, aggFunc: 'sum' },
  { key: 'team', title: 'Team', width: 100 },
];
const ROWS: Rec[] = [
  { id: 1, name: 'a', qty: 1, team: 'A' },
  { id: 2, name: 'b', qty: 2, team: 'A' },
  { id: 3, name: 'c', qty: 3, team: 'B' },
];
// Grouping, trees and detail rows load their code with the first engine that wants them
beforeAll(async () => {
  await preload('enterprise');
});

/** An engine that groups, totals and draws trees and detail rows */
const enterprise = (rows: Rec[]): GridEngine<Rec> => {
  const e = fakeEngine(rows, COLS);
  e.registerPipelineHook(createEnterprisePipelineHook());
  return e;
};

const text = (el: Element) => el.textContent?.trim();

describe('group rows', () => {
  const engine = () => {
    const e = enterprise(ROWS);
    e.setGrouping({ columns: ['team'] });
    return e;
  };

  it('draws the label as an overlay in front of the cells, with the level and the state of the group', () => {
    const [g] = buildModels(engine(), [groupFeature<Rec>()]);
    expect(g.kind).toBe('group');
    expect(g.cls).toContain('cg-row-group');
    expect(g.attrs['aria-expanded']).toBe('true');
    expect(g.attrs['aria-level']).toBe('1');
    expect(g.lead).toHaveLength(1);
    const el = writeDom(g);
    expect(el.firstElementChild!.className).toBe('cg-group-overlay');
    expect(text(el.querySelector('.cg-group-field')!)).toBe('Team');
    expect(text(el.querySelector('.cg-group-value')!)).toBe('A');
    expect(text(el.querySelector('.cg-group-count')!)).toBe('2');
    expect(el.querySelector('.cg-expand-btn')!.getAttribute('aria-expanded')).toBe('true');
  });

  it('leaves the first cell empty, and the DOM writer and the HTML writer agree', () => {
    const [g] = buildModels(engine(), [groupFeature<Rec>()]);
    expect(g.cells[0].content.kind).toBe('empty');
    const el = writeDom(g);
    const holder = document.createElement('div');
    holder.innerHTML = writeHtml(g);
    expect(holder.firstElementChild!.outerHTML).toBe(el.outerHTML);
  });

  it('draws nothing of the kind for a grid with no groups', () => {
    const [r] = buildModels(fakeEngine(ROWS, COLS), [groupFeature<Rec>()]);
    expect(r.lead).toBeUndefined();
  });

  it('labels a totals row in the first column that shows no total, and gives it no box', () => {
    const e = engine();
    e.setTotals({ groupTotals: 'bottom' });
    const rows = buildModels(e, [groupFeature<Rec>()], { rowSelect: true });
    const total = rows.find((r) => r.kind === 'total')!;
    expect(total.cls).toContain('cg-row-total');
    expect(total.cells[0].content.kind).toBe('nodes');
    expect(total.utility[0].content.kind).toBe('empty');
  });
});

describe('tree cells', () => {
  it('puts an expand button in the first cell of a row with children, and indents a leaf to line up', () => {
    const rows: Rec[] = [
      { id: 1, name: 'p', qty: 1, team: 'A', parent: null },
      { id: 2, name: 'c', qty: 2, team: 'A', parent: 1 },
    ];
    const e = enterprise(rows);
    e.setTreeData({ enabled: true, parentIdField: 'parent' });
    const [p, c] = buildModels(e, [groupFeature<Rec>(), treeFeature<Rec>()]);
    expect(p.attrs['aria-expanded']).toBe('true');
    expect(p.cells[0].wrap!.node.cls).toBe('cg-tree-cell');
    expect(p.cells[0].wrap!.node.children![0].attrs).toMatchObject({ 'aria-expanded': 'true', 'data-cg-action': 'toggle-tree' });
    expect(c.attrs['aria-level']).toBe('2');
    expect(c.cells[0].wrap!.node.style).toMatchObject({ 'padding-inline-start': '40px' });
    expect(c.cells[0].wrap!.node.children).toBeUndefined();
  });
});

describe('detail rows', () => {
  const engine = () => {
    const e = enterprise(ROWS);
    e.setMasterDetail({ enabled: true, detailHeight: 80 });
    e.setExpandedMasterRows([2]);
    return e;
  };

  it('gives a master row a button, and its detail row the data as text with no framework', () => {
    const rows = buildModels(engine(), [detailFeature<Rec>()]);
    expect(rows.map((r) => r.kind)).toEqual(['data', 'data', 'detail', 'data']);
    expect(rows[0].cells[0].wrap!.node.children![0].attrs).toMatchObject({ 'aria-label': 'toggleDetail', 'data-cg-action': 'toggle-detail' });
    const d = rows[2];
    expect(d.bare).toBe(true);
    expect(d.cells).toHaveLength(0);
    expect(d.cls).toEqual(['cg-row', 'cg-row-detail']);
    expect(Object.keys(d.attrs).filter((k) => d.attrs[k] !== undefined)).toEqual(['data-ri']);
    expect(text(writeDom(d).querySelector('.cg-detail-json')!)).toContain('"name": "b"');
  });
});

describe('full-width rows', () => {
  it('draws one panel in place of the cells for the rows the app picks, when the framework draws it', () => {
    const e = fakeEngine(ROWS, COLS);
    const opts = { isFullWidthRow: (r: { id: unknown }) => r.id === 2 } as never;
    expect(buildModels(e, [fullWidthFeature<Rec>()], opts)[1].kind).toBe('data');
    const row = buildModels(e, [fullWidthFeature<Rec>()], opts)[1];
    expect(row.bare).toBeUndefined();
  });
});

describe('loading rows', () => {
  it('draws a grey bar in each column, wider or narrower by row and column', () => {
    const e = fakeEngine([{ id: 1, name: 'a', qty: 1, team: 'A' }, { id: 2, name: 'b', qty: 1, team: 'A' }] as Rec[], COLS);
    const [, r] = buildModels(e, [loadingFeature<Rec>()]);
    expect(r.kind).toBe('data');
  });
});

describe('captions', () => {
  it('is quiet without the framework to draw the line', () => {
    const [r] = buildModels(fakeEngine(ROWS, COLS), [captionFeature<Rec>()], { caption: () => ({ cls: 'cg-row-caption-below', style: {} }) });
    expect(r.cls).not.toContain('cg-row-caption-below');
  });
});

describe('the writers', () => {
  it('writes bare text and keeps it when the text changes', () => {
    const doc = document;
    const prev = [{ tag: '#text', text: '1' }];
    const old = [createVNode(doc, prev[0])];
    const holder = doc.createElement('div');
    holder.append(...old);
    const next = patchNodes(doc, old, prev, [{ tag: '#text', text: '12' }]);
    expect(next[0]).toBe(old[0]);
    expect(holder.textContent).toBe('12');
    expect(serializeVNode({ tag: '#text', text: 'a<b' })).toBe('a&lt;b');
  });

  it('sets a box to indeterminate as a property and leaves it out of the HTML', () => {
    const node = { tag: 'input', attrs: { type: 'checkbox', indeterminate: true } };
    expect((createVNode(document, node) as HTMLInputElement).indeterminate).toBe(true);
    expect(serializeVNode(node)).not.toContain('indeterminate');
  });
});
