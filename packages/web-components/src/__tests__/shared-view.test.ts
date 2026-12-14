import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';
import { drainParts } from './drain-parts';

// Each test loads the parts again, which is slow while other test files run
vi.setConfig({ testTimeout: 30_000 });
/** A part downloads on its own schedule, which is slower while other tests run */
const until = <R>(fn: () => R | Promise<R>) => vi.waitFor(fn, { timeout: 8000 });

type Row = Record<string, unknown>;
let tag = 0;

let lastParts: object | null = null;

/** New modules, so the parts of the shared view have not loaded, as on a page's first load. */
async function fresh(withParts: boolean) {
  vi.resetModules();
  await (await import('@cobalt-grid/core')).preload();
  const lib = await import('../index');
  lastParts = await import('../parts');
  if (withParts) {
    await import('@cobalt-grid/dom/late-all');
    const parts = lastParts as typeof import('../parts');
    await parts.rowFeaturesPart.load();
    await parts.cellFeaturesPart.load();
    await parts.selectionPart.load();
  }
  const name = `shared-view-${tag++}`;
  customElements.define(name, class extends lib.CobaltGridElement {});
  const el = document.createElement(name) as CobaltGridElement<Row>;
  document.body.appendChild(el);
  return el;
}
const q = (el: CobaltGridElement, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement | null;
const rows: Row[] = [
  { id: 1, team: 'A', name: 'one', done: false },
  { id: 2, team: 'B', name: 'two', done: true },
];

afterEach(async () => {
  document.body.replaceChildren();
  await drainParts(lastParts);
});

describe('the element drawn by the shared view', () => {
  it('draws a plain grid with the shared markup and puts the grid role on the viewport', async () => {
    const el = await fresh(true);
    el.columns = [{ key: 'name', title: 'Name' }];
    el.rows = rows;
    expect(q(el, `${S.body} ${S.row}[data-ri="0"] ${S.cell}`)?.textContent).toBe('one');
    expect(q(el, S.viewport)?.getAttribute('role')).toBe('grid');
    expect(q(el, '.grid')?.getAttribute('role')).toBe('presentation');
  });

  it('draws group rows with the same view, and plain rows again when the grouping goes', async () => {
    const el = await fresh(true);
    el.columns = [{ key: 'team', title: 'Team' }, { key: 'name', title: 'Name' }];
    el.rows = rows;
    expect(q(el, S.body)).not.toBeNull();
    el.gridEngine.setGrouping({ columns: ['team'], defaultExpanded: true });
    expect(q(el, `${S.body} ${S.row}${S.groupRow}`)).not.toBeNull();
    // A grouped grid is a tree grid, as in the React grid
    expect(q(el, S.viewport)?.getAttribute('role')).toBe('treegrid');
    el.gridEngine.setGrouping({ columns: [], defaultExpanded: true });
    expect(q(el, `${S.body} ${S.row}${S.groupRow}`)).toBeNull();
    expect(q(el, `${S.body} ${S.row}[data-ri="0"]`)).not.toBeNull();
  });

  it('loads the code of a feature when a grid first uses it, and draws the grid once it is in', async () => {
    const el = await fresh(false);
    el.columns = [{ key: 'team', title: 'Team' }, { key: 'name', title: 'Name' }];
    el.rows = rows;
    expect(q(el, `${S.row}[data-ri="0"]`)).not.toBeNull();
    el.gridEngine.setGrouping({ columns: ['team'], defaultExpanded: true });
    await until(() => expect(q(el, `${S.row}${S.groupRow}`)).not.toBeNull());
    // No data row was drawn as a group in the meantime: a group row has the group's label
    await until(() => expect(q(el, `${S.row}${S.groupRow} ${S.groupOverlay}`)?.textContent).toContain('A'));
  });

  it('draws plain text in the turn it is asked for, with no part of the view loaded, and boxes when the model path is in', async () => {
    const el = await fresh(false);
    el.columns = [{ key: 'name', title: 'Name' }, { key: 'done', title: 'Done', dataType: 'boolean' }];
    el.rows = rows;
    expect(q(el, `${S.row}[data-ri="0"] ${S.cell}[data-ci="0"]`)?.textContent).toBe('one');
    await until(() => expect(q(el, `${S.row}[data-ri="1"] input.cg-checkbox`)).not.toBeNull());
    expect((q(el, `${S.row}[data-ri="1"] input.cg-checkbox`) as HTMLInputElement).checked).toBe(true);
  });

  it('edits a cell in place with the element editor', async () => {
    const el = await fresh(true);
    el.setAttribute('editable', '');
    el.columns = [{ key: 'name', title: 'Name' }];
    el.rows = rows;
    q(el, `${S.row}[data-ri="0"] ${S.cell}`)!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const input = q(el, `${S.row}[data-ri="0"] input${S.cellInput}`) as HTMLInputElement;
    expect(input.value).toBe('one');
    input.value = 'uno';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(el.gridEngine.getRowById(1)?.data.name).toBe('uno');
    expect(q(el, `${S.row}[data-ri="0"] ${S.cell}`)?.textContent).toBe('uno');
  });
});
