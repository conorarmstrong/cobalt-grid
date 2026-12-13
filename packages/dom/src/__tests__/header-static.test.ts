import { afterEach, describe, expect, it } from 'vitest';
import { columnsInGroup, GridEngine, type ColumnDef } from '@cobalt-grid/core';
import { createHeaderView, type HeaderHooks } from '../header.js';
import { drawStaticHeader } from '../header-static.js';
import { computeColumnLayout } from '../layout.js';

type Rec = Record<string, unknown>;
const t = (key: string) => key;

const cols = (): ColumnDef<Rec>[] => [
  { key: 'a', title: 'A', width: 100, pinned: 'left' },
  { key: 'b', title: 'B', width: 120, dataType: 'number', groupHeader: 'G' } as ColumnDef<Rec>,
  { key: 'c', title: 'C', width: 80, groupHeader: 'G', sortable: false, resizable: false } as ColumnDef<Rec>,
  { key: 'd', title: 'D', width: 60, pinned: 'right', headerClass: 'mine', headerTooltip: 'Tip D' } as ColumnDef<Rec>,
];

/** The same markup in one form: attributes sorted, so the order a writer set them in does not matter */
function canon(node: Node): string {
  if (node.nodeType === 3) return node.textContent ?? '';
  const el = node as Element;
  const attrs = [...el.attributes].map((a) => `${a.name}=${JSON.stringify(a.value)}`).sort().join(' ');
  const kids = [...el.childNodes].map(canon).join('');
  return `<${el.localName} ${attrs}>${kids}</${el.localName}>`;
}
const dump = (host: HTMLElement) => [...host.children].map(canon).join('\n');

interface Case {
  name: string;
  columns?: ColumnDef<Rec>[];
  prepare?: (engine: GridEngine<Rec>) => void;
  select?: boolean;
  rowNumbers?: number;
  floating?: boolean;
  collapsed?: Record<string, boolean>;
  menu?: boolean;
}

const cases: Case[] = [
  { name: 'plain columns' },
  { name: 'one sort', prepare: (e) => e.setSortModel([{ colKey: 'b', direction: 'desc' }]) },
  { name: 'a multi sort', prepare: (e) => e.setSortModel([{ colKey: 'b', direction: 'asc' }, { colKey: 'a', direction: 'desc' }]) },
  { name: 'a filtered column', prepare: (e) => e.setColumnFilter({ colKey: 'a', operator: 'contains', value: 'x' }, 'a') },
  { name: 'a closed group', collapsed: { G: true } },
  { name: 'checkbox and row number columns', select: true, rowNumbers: 40 },
  { name: 'a floating filter row', floating: true },
  { name: 'no column menu', menu: false },
  { name: 'no groups', columns: cols().map((c) => ({ ...c, groupHeader: undefined }) as ColumnDef<Rec>) },
];

let host: HTMLElement | null = null;
afterEach(() => {
  host?.remove();
  host = null;
});

describe('the static header', () => {
  for (const c of cases) {
    it(`draws the markup of the interactive header for ${c.name}`, () => {
      const engine = new GridEngine<Rec>({ columns: c.columns ?? cols(), rows: [{ id: 1, a: 'x', b: 2, c: 3, d: 4 }] });
      c.prepare?.(engine);
      const state = engine.getState();
      const layout = computeColumnLayout(state, 150, false, Boolean(c.select), c.rowNumbers ?? 0);
      const input = {
        state,
        layout,
        colStart: layout.leftCount,
        colEnd: layout.centerEnd,
        gridId: 'g',
        t,
        showFloatingFilters: Boolean(c.floating),
        enableColumnMenu: c.menu !== false,
        collapsedGroups: c.collapsed ?? {},
        focus: null,
        groupKeys: (key: string, level: number) => columnsInGroup(state.columns as Array<ColumnDef<Rec> & { key: string }>, key, level),
      };
      const select = layout.hasRowSelect ? { checked: false, indeterminate: false, single: false } : null;

      const live = document.createElement('div');
      const drawn = document.createElement('div');
      host = live;
      document.body.append(live, drawn);
      const hooks: HeaderHooks<Rec> = { openMenu: () => undefined, startResize: () => undefined, autoSize: () => undefined, toggleGroupBand: () => undefined, draggingColumn: { current: null } };
      const view = createHeaderView<Rec>(live);
      view.update({ ...input, engine, rtl: false, hooks });
      drawStaticHeader<Rec>(drawn, { ...input, select });
      expect(dump(drawn)).toBe(dump(live));
      expect(drawn.children.length).toBeGreaterThan(0);
      view.destroy();
      drawn.remove();
    });
  }

  it('is replaced by the interactive header without leaving a row behind', () => {
    const engine = new GridEngine<Rec>({ columns: cols(), rows: [] });
    const state = engine.getState();
    const layout = computeColumnLayout(state, 150, false, false);
    const input = { state, layout, colStart: layout.leftCount, colEnd: layout.centerEnd, gridId: 'g', t, showFloatingFilters: false, enableColumnMenu: true, collapsedGroups: {}, focus: null, groupKeys: () => ['b', 'c'] };
    host = document.createElement('div');
    document.body.append(host);
    drawStaticHeader<Rec>(host, { ...input, select: null });
    const before = host.children.length;
    const hooks: HeaderHooks<Rec> = { openMenu: () => undefined, startResize: () => undefined, autoSize: () => undefined, toggleGroupBand: () => undefined, draggingColumn: { current: null } };
    createHeaderView<Rec>(host).update({ ...input, engine, rtl: false, hooks });
    expect(host.children.length).toBe(before);
    expect(host.querySelectorAll('[data-col-key]').length).toBe(4);
  });
});
