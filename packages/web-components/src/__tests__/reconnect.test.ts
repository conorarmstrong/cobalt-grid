import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();

type Row = Record<string, unknown>;

const q = (el: CobaltGridElement, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const cell = (el: CobaltGridElement, ri: number, ci: number) => q(el, `${S.row}[data-ri="${ri}"] ${S.cell}[data-ci="${ci}"]`);

function edit(el: CobaltGridElement, ri: number, ci: number, text: string): void {
  cell(el, ri, ci).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  const input = cell(el, ri, ci).querySelector(`${S.cellInput}`) as HTMLInputElement;
  input.value = text;
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('<cobalt-grid> moved in the page', () => {
  it('keeps editing working after a disconnect and reconnect', async () => {
    const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
    el.setAttribute('editable', '');
    document.body.appendChild(el);
    el.columns = [{ key: 'a', title: 'A' }];
    el.rows = [{ id: 1, a: 'x' }, { id: 2, a: 'y' }];
    await vi.waitFor(() => expect((el as unknown as { edit: unknown }).edit).toBeTruthy());
    const edits: unknown[] = [];
    el.addEventListener('cobalt-cell-edit', (e) => edits.push((e as CustomEvent).detail));
    edit(el, 0, 0, 'first');

    const host = document.createElement('div');
    document.body.appendChild(host);
    host.appendChild(el);
    edit(el, 1, 0, 'second');

    expect(edits).toHaveLength(2);
    expect(el.rows.map((r) => r.data.a)).toEqual(['first', 'second']);
    el.undo();
    expect(el.rows.map((r) => r.data.a)).toEqual(['first', 'y']);
  });

  it('does not read the inline JSON again, so edits survive the move', async () => {
    const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
    el.setAttribute('editable', '');
    el.innerHTML = '<script type="application/json">{"columns":[{"key":"a","title":"A"}],"rows":[{"id":1,"a":"x"}]}</script>';
    document.body.appendChild(el);
    await vi.waitFor(() => expect((el as unknown as { edit: unknown }).edit).toBeTruthy());
    edit(el, 0, 0, 'changed');
    const host = document.createElement('div');
    document.body.appendChild(host);
    host.appendChild(el);
    expect(el.rows[0].data.a).toBe('changed');
  });
});

describe('<cobalt-grid> properties set before the tag is defined', () => {
  it('are applied on upgrade, columns before rows', async () => {
    const el = document.createElement('cobalt-grid-early') as unknown as CobaltGridElement<Row>;
    el.rows = [{ id: 1, a: 'x' }];
    el.columns = [{ key: 'a', title: 'A' }];
    el.zoom = 1.5;
    el.localeText = { undo: 'Zurueck' };
    document.body.appendChild(el);
    customElements.define('cobalt-grid-early', class extends CobaltGridElement<Row> {});
    expect(el.columns.map((c) => c.key)).toEqual(['a']);
    expect(el.rows).toHaveLength(1);
    expect(el.zoom).toBe(1.5);
    expect(el.localeText).toEqual({ undo: 'Zurueck' });
    await vi.waitFor(() => expect(cell(el, 0, 0).textContent).toBe('x'));
  });

  it('reach the accessors of the lazy parts, the touch code and the export hooks', () => {
    const el = document.createElement('cobalt-grid-early-parts') as unknown as CobaltGridElement<Row> & Record<string, unknown>;
    const notes = [{ rowId: 1, colKey: 'a', text: 'n' }];
    const swipeActions = { left: [] };
    const onRefresh = () => undefined;
    const onBeforeExport = () => false;
    el.cellNotes = notes;
    el.swipeActions = swipeActions;
    el.onRefresh = onRefresh;
    el.onBeforeExport = onBeforeExport;
    el.fileImport = true;
    document.body.appendChild(el);
    customElements.define('cobalt-grid-early-parts', class extends CobaltGridElement<Row> {});
    for (const k of ['cellNotes', 'swipeActions', 'onRefresh', 'fileImport']) expect(Object.prototype.hasOwnProperty.call(el, k), k).toBe(false);
    expect(el.cellNotes).toBe(notes);
    expect(el.swipeActions).toBe(swipeActions);
    expect(el.onRefresh).toBe(onRefresh);
    expect(el.fileImport).toBe(true);
    expect(el.onBeforeExport).toBe(onBeforeExport);
  });

  it('win over inline JSON', async () => {
    const el = document.createElement('cobalt-grid-early-json') as unknown as CobaltGridElement<Row>;
    el.columns = [{ key: 'a', title: 'A' }];
    el.rows = [{ id: 1, a: 'set early' }];
    const script = document.createElement('script');
    script.type = 'application/json';
    script.textContent = JSON.stringify({ columns: [{ key: 'b', title: 'B' }], rows: [{ id: 9, b: 'inline' }] });
    el.appendChild(script);
    document.body.appendChild(el);
    customElements.define('cobalt-grid-early-json', class extends CobaltGridElement<Row> {});
    expect(el.columns.map((c) => c.key)).toEqual(['a']);
    expect(el.rows[0].data.a).toBe('set early');
  });
});

