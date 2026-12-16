/* eslint-disable @typescript-eslint/no-explicit-any -- the element is driven through properties its type does not carry in these tests */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';

vi.setConfig({ testTimeout: 30_000 });
const until = <R>(fn: () => R | Promise<R>) => vi.waitFor(fn, { timeout: 8000 });

defineCobaltGridElement();

type El = CobaltGridElement<Record<string, unknown>> & Record<string, any>;

function mount(attrs: Record<string, string> = {}): El {
  const el = document.createElement('cobalt-grid') as El;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  el.columns = [
    { key: 'region', title: 'Region', width: 100 },
    { key: 'amount', title: 'Amount', width: 100, dataType: 'number' },
  ];
  el.rows = [
    { id: 1, region: 'North', amount: 10 },
    { id: 2, region: 'South', amount: 20 },
    { id: 3, region: 'East', amount: 30 },
  ];
  return el;
}
const cell = (el: Element, ri: number, ci: number) => el.shadowRoot!.querySelector(`${S.body} ${S.row}[data-ri="${ri}"] ${S.cell}[data-ci="${ci}"]`) as HTMLElement;
const events = (el: El, name: string): any[] => {
  const seen: any[] = [];
  el.addEventListener(name, (e) => seen.push((e as CustomEvent).detail));
  return seen;
};
/** The part has loaded once the property is read by it: a first menu action then works */
const settle = () => new Promise<void>((r) => setTimeout(r, 80));

afterEach(() => document.body.replaceChildren());

describe('cellNotes', () => {
  const type = async (el: El, text: string) => {
    el.gridEngine.setActiveCell({ rowIndex: 0, colIndex: 1 });
    await settle();
    const area = await until(() => {
      // The key does nothing until the part has loaded, which can take longer than the pause above, so it is pressed again until the editor shows
      if (!el.shadowRoot!.querySelector('.cg-pop textarea'))
        el.shadowRoot!.querySelector(S.viewport)!.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', shiftKey: true, bubbles: true, cancelable: true, composed: true }));
      const a = el.shadowRoot!.querySelector<HTMLTextAreaElement>('.cg-pop textarea');
      expect(a).not.toBeNull();
      return a!;
    });
    area.value = text;
    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
  };
  const proposal = [{ rowId: 1, colKey: 'amount', text: 'low' }];

  it('applies a user edit when it is not controlled', async () => {
    const el = mount({ 'enable-cell-notes': '' });
    el.cellNotes = [];
    const seen = events(el, 'cobalt-cell-notes-change');
    await settle();
    await type(el, 'low');
    expect(seen[0].notes).toEqual(proposal);
    expect(el.cellNotes).toEqual(proposal);
    await until(() => expect(cell(el, 0, 1).title).toBe('low'));
  });

  it('only proposes an edit when controlled, and a refusal leaves the grid as it was', async () => {
    const el = mount({ 'enable-cell-notes': '', 'controlled-cell-notes': '' });
    const before: any[] = [];
    el.cellNotes = before;
    const seen = events(el, 'cobalt-cell-notes-change');
    await settle();
    await type(el, 'low');
    expect(seen).toHaveLength(1);
    expect(seen[0].notes).toEqual(proposal);
    expect(el.cellNotes).toBe(before);
    await settle();
    expect(cell(el, 0, 1).title).toBe('');
    expect(cell(el, 0, 1).classList.contains('cg-cell-note')).toBe(false);
  });

  it('draws the note when the app accepts it by setting the property', async () => {
    const el = mount({ 'enable-cell-notes': '', 'controlled-cell-notes': '' });
    el.cellNotes = [];
    const seen = events(el, 'cobalt-cell-notes-change');
    await settle();
    await type(el, 'low');
    el.cellNotes = seen[0].notes;
    await until(() => expect(cell(el, 0, 1).title).toBe('low'));
  });
});

describe('undo in controlled mode', () => {
  const typeNote = async (el: El, text: string) => {
    el.gridEngine.setActiveCell({ rowIndex: 0, colIndex: 1 });
    await settle();
    const area = await until(() => {
      // The key does nothing until the part has loaded, which can take longer than the pause above, so it is pressed again until the editor shows
      if (!el.shadowRoot!.querySelector('.cg-pop textarea'))
        el.shadowRoot!.querySelector(S.viewport)!.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', shiftKey: true, bubbles: true, cancelable: true, composed: true }));
      const a = el.shadowRoot!.querySelector<HTMLTextAreaElement>('.cg-pop textarea');
      expect(a).not.toBeNull();
      return a!;
    });
    area.value = text;
    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
  };
  const mergeMenu = async (el: El) => {
    el.setAttribute('context-menu', '');
    await settle();
    el.gridEngine.setSelectionRanges?.([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 1, colIndex: 0 } }]);
    cell(el, 0, 0).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10, composed: true }));
    const item = await until(() => {
      const i = Array.from(el.shadowRoot!.querySelectorAll<HTMLElement>('.mi')).find((b) => b.textContent === 'Merge cells');
      expect(i).toBeTruthy();
      return i!;
    });
    item.click();
  };

  it('adds no undo step for a note the app ignored, and one once the app applies it', async () => {
    const el = mount({ 'enable-cell-notes': '', 'controlled-cell-notes': '', 'context-menu': '' });
    el.cellNotes = [];
    const seen = events(el, 'cobalt-cell-notes-change');
    await until(() => expect(el.edit).toBeTruthy());
    await settle();
    await typeNote(el, 'low');
    expect(seen).toHaveLength(1);
    el.undo();
    await settle();
    expect(seen).toHaveLength(1);
    // The app applies the next one
    await typeNote(el, 'high');
    expect(seen).toHaveLength(2);
    el.cellNotes = seen[1].notes;
    await settle();
    el.undo();
    expect(seen).toHaveLength(3);
    expect(seen[2].notes).toEqual([]);
  });

  it('adds no undo step for a merge the app ignored, and undoes one the app applied without losing newer merges', async () => {
    const el = mount({ 'enable-merge-cells': '', 'controlled-cell-merges': '', 'context-menu': '' });
    el.cellMerges = [];
    const seen = events(el, 'cobalt-merge-change');
    await until(() => expect(el.edit).toBeTruthy());
    await settle();
    await mergeMenu(el);
    expect(seen).toHaveLength(1);
    el.undo();
    await settle();
    expect(seen).toHaveLength(1);
    await mergeMenu(el);
    expect(seen).toHaveLength(2);
    const newer = { rowId: 3, colKey: 'region', rowSpan: 1, colSpan: 2 };
    el.cellMerges = [...seen[1].merges, newer];
    await settle();
    el.undo();
    expect(seen).toHaveLength(3);
    expect(seen[2].merges).toEqual([newer]);
  });
});

describe('cellMerges', () => {
  const merge = async (el: El) => {
    el.setAttribute('context-menu', '');
    await settle();
    el.gridEngine.setSelectionRanges?.([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 1, colIndex: 0 } }]);
    cell(el, 0, 0).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10, composed: true }));
    const item = await until(() => {
      const i = Array.from(el.shadowRoot!.querySelectorAll<HTMLElement>('.mi')).find((b) => b.textContent === 'Merge cells');
      expect(i).toBeTruthy();
      return i!;
    });
    item.click();
  };
  const proposal = [{ rowId: 1, colKey: 'region', rowSpan: 2, colSpan: 1 }];
  const covered = (el: El) => el.shadowRoot!.querySelector('[data-ri="1"] [data-ci="0"]');

  it('applies a user merge when it is not controlled', async () => {
    const el = mount({ 'enable-merge-cells': '' });
    el.cellMerges = [];
    const seen = events(el, 'cobalt-merge-change');
    await settle();
    await merge(el);
    expect(seen[0].merges).toEqual(proposal);
    expect(el.cellMerges).toEqual(proposal);
    await until(() => expect(covered(el)).toBeNull());
  });

  it('only proposes a merge when controlled, and accepting applies it', async () => {
    const el = mount({ 'enable-merge-cells': '', 'controlled-cell-merges': '' });
    const before: any[] = [];
    el.cellMerges = before;
    const seen = events(el, 'cobalt-merge-change');
    await settle();
    await merge(el);
    expect(seen[0].merges).toEqual(proposal);
    expect(el.cellMerges).toBe(before);
    await settle();
    expect(covered(el)).not.toBeNull();
    el.cellMerges = seen[0].merges;
    await until(() => expect(covered(el)).toBeNull());
  });
});

describe('chartModels', () => {
  const spec = { type: 'bar', category: 'region', series: ['amount'], aggregation: 'sum' } as const;

  it('applies a made chart when it is not controlled', async () => {
    const el = mount({ 'enable-charts': '' });
    el.chartModels = [];
    const seen = events(el, 'cobalt-chart-change');
    const made = await el.createChart(spec);
    expect(el.chartModels).toEqual([made]);
    expect(seen[0].change).toEqual({ type: 'created', id: made.id });
    await until(() => expect(el.shadowRoot!.querySelector('.cg-chart-drawer')).not.toBeNull());
  });

  it('only proposes a chart when controlled, and a refusal draws nothing', async () => {
    const el = mount({ 'enable-charts': '', 'controlled-chart-models': '' });
    const before: any[] = [];
    el.chartModels = before;
    const seen = events(el, 'cobalt-chart-change');
    const made = await el.createChart(spec);
    expect(seen).toHaveLength(1);
    expect(seen[0].models).toEqual([made]);
    expect(el.chartModels).toBe(before);
    await settle();
    expect(el.shadowRoot!.querySelector('.cg-chart-drawer')).toBeNull();
  });

  it('draws the chart when the app accepts it, and proposes a removal too', async () => {
    const el = mount({ 'enable-charts': '', 'controlled-chart-models': '' });
    el.chartModels = [];
    const seen = events(el, 'cobalt-chart-change');
    const made = await el.createChart(spec);
    el.chartModels = seen[0].models;
    await until(() => expect(el.shadowRoot!.querySelector('.cg-chart-drawer')).not.toBeNull());
    expect(await el.removeChart(made.id)).toBe(true);
    expect(seen[1].models).toEqual([]);
    expect(seen[1].change).toEqual({ type: 'removed', id: made.id });
    expect(el.chartModels).toHaveLength(1);
    expect(el.shadowRoot!.querySelector('.cg-chart-drawer')).not.toBeNull();
  });

  it('builds from the charts it has proposed until the app sets the property, so two in a row both stay', async () => {
    const el = mount({ 'enable-charts': '', 'controlled-chart-models': '' });
    el.chartModels = [];
    const seen = events(el, 'cobalt-chart-change');
    const a = await el.createChart(spec);
    const b = await el.createChart({ ...spec, type: 'line' });
    expect(seen[1].models.map((m: any) => m.id)).toEqual([a.id, b.id]);
    expect(await el.updateChart(a.id, { title: 'Totals' })).toBe(true);
    expect(seen[2].models.find((m: any) => m.id === a.id).title).toBe('Totals');
    // The app has the last word: a property it sets replaces what was proposed
    el.chartModels = [];
    const c = await el.createChart(spec);
    expect(seen[3].models.map((m: any) => m.id)).toEqual([c.id]);
  });
});
