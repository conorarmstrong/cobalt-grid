import { describe, expect, it } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import type { RenderFeature } from '../contracts/feature.js';
import type { CellModel } from '../contracts/model.js';
import { createCellRec, patchCell } from '../patch/cell-patch.js';
import { serializeCell } from '../serialize-cells.js';
import { buildModels, fakeEngine, normalise, writeDom, writeHtml } from '../testing/index.js';

type Rec = Record<string, unknown>;
const COLS: ColumnDef<Rec>[] = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 90 },
  { key: 'done', title: 'Done', dataType: 'boolean', width: 80, pinned: 'right' },
  { key: 'team', title: 'Team', width: 100, pinned: 'left' },
];
const ROWS: Rec[] = Array.from({ length: 4 }, (_, i) => ({ id: i + 1, name: `n${i} <b>`, qty: i * 10, done: i % 2 === 1, team: 'A' }));
const engine = () => fakeEngine(ROWS, COLS);

/** A feature that decorates every cell the way flash, notes and the tree toggle will */
const decor: RenderFeature<Rec> = {
  id: 'decor',
  part: 'decor',
  cssParts: [],
  needed: () => true,
  deps: 1,
  install: () => ({
    cellModel(m, p) {
      if (m.colKey !== 'name') return '';
      m.before.push({ tag: 'span', key: 'f1', cls: 'cg-flash cg-flash-up', attrs: { 'aria-hidden': 'true' } });
      m.wrap = { node: { tag: 'span', cls: 'cg-tree-cell', style: { 'padding-inline-start': 18, '--cg-d': 1 }, children: [{ tag: 'button', cls: 'cg-expand-btn', attrs: { type: 'button', tabindex: -1, 'data-cg-part': 'expand', 'data-cg-action': 'toggle-tree' }, text: '>' }] }, contentAt: [] };
      m.after.push({ tag: 'button', cls: 'cg-copy-btn', attrs: { type: 'button', 'data-cg-action': 'copy-cell' }, text: 'c' });
      return `d:${String(p.value)}`;
    },
  }),
};

describe('the two writers of one model', () => {
  const sets: Array<[string, () => ReturnType<typeof buildModels<Rec>>]> = [
    ['a plain grid', () => buildModels(engine())],
    ['pinned columns, a selection and the checkbox column', () => {
      const e = engine();
      e.setActiveCell({ rowIndex: 1, colIndex: 1 });
      e.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 1 }, end: { rowIndex: 2, colIndex: 2 } }]);
      return buildModels(e, [], { rowSelect: true, rowNumbers: true });
    }],
    ['decor before, around and after the content', () => buildModels(engine(), [decor])],
    ['an editing cell and a loading row', () => {
      const e = engine();
      e.setEditingCell({ rowIndex: 0, colIndex: 1 });
      return buildModels(e);
    }],
  ];
  for (const [name, make] of sets) {
    it(`give the same markup for ${name}`, () => {
      for (const m of make()) expect(normalise(writeDom(m))).toBe(normalise(writeHtml(m)));
    });
  }

  it('write the nodes in the order before, wrap with content, after', () => {
    const [m] = buildModels(engine(), [decor], {}, [0, 0]);
    const cell = writeDom(m).querySelector('[data-col-key="name"], [data-ci="1"]')!;
    expect(Array.from(cell.children).map((c) => c.className)).toEqual(['cg-flash cg-flash-up', 'cg-tree-cell', 'cg-copy-btn']);
    expect(cell.querySelector('.cg-tree-cell')!.lastElementChild!.className).toBe('cg-cell-text');
    expect(cell.querySelector('.cg-cell-text')!.textContent).toBe('n0 <b>');
    expect(cell.querySelector('b')).toBeNull();
  });

  it('write a dom cell, inside the wrap when there is one', () => {
    const [m] = buildModels(engine(), [decor], {}, [0, 0]);
    const cell = m.cells.find((c) => c.colKey === 'name')!;
    const withDom: CellModel = { ...cell, content: { kind: 'dom', render: () => Object.assign(document.createElement('em'), { textContent: 'x' }) } };
    const rec = createCellRec(document);
    patchCell(rec, withDom);
    expect(rec.el.querySelector('.cg-tree-cell > em')!.textContent).toBe('x');
    expect(normalise(rec.el)).toBe(normalise(serializeCell(withDom)));
    const withString: CellModel = { ...withDom, key: 'k2', content: { kind: 'dom', render: () => 'plain' } };
    patchCell(rec, withString);
    expect(rec.el.querySelector('em')).toBeNull();
    expect(rec.el.querySelector('.cg-tree-cell')!.lastChild!.textContent).toBe('plain');
  });
});

describe('patching a cell', () => {
  const cellOf = (e = engine()) => buildModels(e, [], {}, [0, 0])[0].cells.find((c) => c.colKey === 'name')!;

  it('writes nothing for a model with the same key', () => {
    const rec = createCellRec(document);
    const m = cellOf();
    patchCell(rec, m);
    const writes: string[] = [];
    new MutationObserver((list) => list.forEach((r) => writes.push(r.type))).observe(rec.el, { attributes: true, childList: true, subtree: true, characterData: true });
    patchCell(rec, { ...m });
    expect(rec.model).not.toBe(m);
    return Promise.resolve().then(() => expect(writes).toEqual([]));
  });

  it('changes only the differences and keeps the nodes', () => {
    const e = engine();
    const rec = createCellRec(document);
    patchCell(rec, cellOf(e));
    const text = rec.el.querySelector('.cg-cell-text')!;
    const textNode = text.firstChild;
    e.setActiveCell({ rowIndex: 0, colIndex: 1 });
    const next = buildModels(e, [], { gridId: 'g' }, [0, 0])[0].cells.find((c) => c.colKey === 'name')!;
    patchCell(rec, next);
    expect(rec.el.classList.contains('cg-cell-active')).toBe(true);
    expect(rec.el.id).toBe('g-active');
    expect(rec.el.querySelector('.cg-cell-text')).toBe(text);
    expect(text.firstChild).toBe(textNode);
    e.setActiveCell(null);
    patchCell(rec, cellOf(e));
    expect(rec.el.hasAttribute('id')).toBe(false);
    expect(rec.el.classList.contains('cg-cell-active')).toBe(false);
  });

  it('updates the text node and moves from text to nodes', () => {
    const rec = createCellRec(document);
    const m = cellOf();
    patchCell(rec, m);
    const node = rec.el.querySelector('.cg-cell-text')!.firstChild!;
    patchCell(rec, { ...m, key: 'a', content: { kind: 'text', text: 'new' } });
    expect(rec.el.querySelector('.cg-cell-text')!.firstChild).toBe(node);
    expect(rec.el.textContent).toBe('new');
    patchCell(rec, { ...m, key: 'b', content: { kind: 'nodes', nodes: [{ tag: 'b', text: 'bold' }] } });
    expect(rec.el.innerHTML).toBe('<b>bold</b>');
    patchCell(rec, { ...m, key: 'c', content: { kind: 'empty' }, before: [{ tag: 'i', key: 1 }] });
    expect(rec.el.innerHTML).toBe('<i></i>');
  });

  it('leaves what the framework drew in a slot cell, and writes the decor around it', () => {
    const rec = createCellRec(document);
    const m = cellOf();
    const slot: CellModel = { ...m, key: 's1', content: { kind: 'slot', slotKind: 'cell' }, after: [{ tag: 'i', key: 'a' }] };
    patchCell(rec, slot);
    const mine = document.createElement('u');
    rec.el.insertBefore(mine, rec.el.firstChild);
    patchCell(rec, { ...slot, key: 's2', before: [{ tag: 'b', key: 'b' }], after: [{ tag: 'i', key: 'a', cls: 'x' }, { tag: 'i', key: 'c' }] });
    expect(Array.from(rec.el.childNodes).map((n) => (n as Element).localName)).toEqual(['b', 'u', 'i', 'i']);
    expect(rec.el.querySelector('i')!.className).toBe('x');
  });
});
