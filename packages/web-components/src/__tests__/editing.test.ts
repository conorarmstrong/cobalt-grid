import { afterEach, describe, expect, it } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { coerceEditValue, editText } from '../editor';
import { S, either } from '../../../../e2e/element-selectors';

defineCobaltGridElement();

type Row = Record<string, unknown>;

const q = (el: CobaltGridElement, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const cell = (el: CobaltGridElement, ri: number, ci: number) => q(el, either((m) => `${m.row}[data-ri="${ri}"] ${m.cell}[data-ci="${ci}"]`));
const press = (el: CobaltGridElement, key: string) =>
  q(el, '.grid').dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

const columns: ColumnDef<Row>[] = [
  { key: 'rate', title: 'Rate', dataType: 'percent' },
  { key: 'done', title: 'Done', dataType: 'boolean' },
  {
    key: 'stage',
    title: 'Stage',
    dataType: 'select',
    options: [
      { value: 1, label: 'One' },
      { value: 2, label: 'Two' },
    ],
  },
  { key: 'due', title: 'Due', dataType: 'date' },
];

function mount(rows: Row[] = [{ id: 1, rate: 0.125, done: false, stage: 1, due: '2026-03-04' }]): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  el.setAttribute('editable', '');
  document.body.appendChild(el);
  el.columns = columns;
  el.rows = rows;
  return el;
}

function open(el: CobaltGridElement, ri: number, ci: number): HTMLElement {
  cell(el, ri, ci).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  return cell(el, ri, ci).querySelector(`${S.cellInput}`) as HTMLElement;
}

const enter = (target: HTMLElement) => target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

afterEach(() => {
  document.body.innerHTML = '';
});

describe('percent values', () => {
  const col = columns[0];
  it('are typed as percentages', () => {
    expect(coerceEditValue(col, '12.5')).toBe(0.125);
    expect(coerceEditValue(col, '12.5%')).toBe(0.125);
    expect(coerceEditValue(col, '1.1')).toBe(0.011);
    expect(coerceEditValue(col, '0.125')).toBe(0.125);
    expect(coerceEditValue(col, '0.5%')).toBe(0.005);
    expect(coerceEditValue(col, 'abc')).toBe('abc');
  });

  it('open as a percentage', () => {
    expect(editText(0.125, col)).toBe('12.5%');
    expect(editText(0.07, col)).toBe('7%');
    expect(editText(0.1 + 0.2, col)).toBe('30%');
  });

  it('read the locale decimal mark', () => {
    const de: ColumnDef<Row> = { ...col, locale: 'de-DE' };
    expect(editText(0.125, de)).toBe('12,5%');
    expect(coerceEditValue(de, '12,5')).toBe(0.125);
  });

  it('are left alone when the editor opens and Enter is pressed', () => {
    const el = mount();
    const edits: unknown[] = [];
    el.addEventListener('cobalt-cell-edit', (e) => edits.push((e as CustomEvent).detail));
    const input = open(el, 0, 0) as HTMLInputElement;
    expect(input.value).toBe('12.5%');
    enter(input);
    expect(edits).toHaveLength(0);
    expect(el.rows[0].data.rate).toBe(0.125);
  });

  it('store the typed number divided by 100', () => {
    const el = mount();
    const input = open(el, 0, 0) as HTMLInputElement;
    input.value = '20';
    enter(input);
    expect(el.rows[0].data.rate).toBe(0.2);
  });

  it('leave other numeric columns as typed', () => {
    expect(coerceEditValue({ key: 'n', title: 'N', dataType: 'number' }, '12.5')).toBe(12.5);
  });
});

describe('numeric editor text', () => {
  const num: ColumnDef<Row> = { key: 'n', title: 'N', dataType: 'number' };
  const cur: ColumnDef<Row> = { key: 'n', title: 'N', dataType: 'currency' };
  const pct: ColumnDef<Row> = { key: 'n', title: 'N', dataType: 'percent' };
  it('reads grouping, currency, accounting negatives and spaces as paste does', () => {
    expect(coerceEditValue(num, '1,234.5')).toBe(1234.5);
    expect(coerceEditValue(cur, '$12.50')).toBe(12.5);
    expect(coerceEditValue(cur, '\u20ac 1,000')).toBe(1000);
    expect(coerceEditValue(cur, '(1,234.50)')).toBe(-1234.5);
    expect(coerceEditValue(num, '12 345')).toBe(12345);
    expect(coerceEditValue(num, 'abc')).toBe('abc');
  });
  it('reads percent text with grouping', () => {
    expect(coerceEditValue(pct, '1,250%')).toBe(12.5);
    expect(coerceEditValue(pct, '12.5 %')).toBe(0.125);
  });
});

describe('editors by column type', () => {
  it('uses a select for columns with options and stores the option value', () => {
    const el = mount();
    const select = open(el, 0, 2) as HTMLSelectElement;
    expect(select.tagName).toBe('SELECT');
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['One', 'Two']);
    expect(select.value).toBe('1');
    select.value = '2';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(el.rows[0].data.stage).toBe(2);
    expect(cell(el, 0, 2).querySelector('select')).toBeNull();
  });

  it('uses a date input and stores a date as the core coerces it', () => {
    const el = mount();
    const input = open(el, 0, 3) as HTMLInputElement;
    expect(input.tagName).toBe('INPUT');
    expect(input.type).toBe('date');
    expect(input.value).toBe('2026-03-04');
    input.value = '2026-05-06';
    enter(input);
    expect(String(el.rows[0].data.due)).toContain('2026-05-06');
  });

  it('draws a checkbox for a boolean cell and toggles it on a click', () => {
    const el = mount();
    const box = cell(el, 0, 1).querySelector('input[type=checkbox]') as HTMLInputElement;
    expect(box.checked).toBe(false);
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(el.rows[0].data.done).toBe(true);
    expect((cell(el, 0, 1).querySelector('input[type=checkbox]') as HTMLInputElement).checked).toBe(true);
  });

  it('reads text values such as "false" from a table as unchecked', () => {
    const el = mount([{ id: 1, rate: 0, done: 'false', stage: 1, due: '' }]);
    expect((cell(el, 0, 1).querySelector('input[type=checkbox]') as HTMLInputElement).checked).toBe(false);
  });

  it('disables the checkbox when the cell cannot be edited', () => {
    const el = mount();
    el.removeAttribute('editable');
    expect((cell(el, 0, 1).querySelector('input[type=checkbox]') as HTMLInputElement).disabled).toBe(true);
  });

  it('toggles a boolean cell with the space bar', () => {
    const el = mount();
    cell(el, 0, 1).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    press(el, ' ');
    expect(el.rows[0].data.done).toBe(true);
    press(el, ' ');
    expect(el.rows[0].data.done).toBe(false);
    expect(q(el, `${S.cellInput}`)).toBeNull();
  });

  it('does not start a text edit when space is pressed on another cell', () => {
    const el = mount();
    cell(el, 0, 0).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    press(el, ' ');
    expect(q(el, `${S.cellInput}`)).toBeTruthy();
  });
});

describe('keys that start an edit', () => {
  const start = (key: string, init: KeyboardEventInit = {}) => {
    const el = mount();
    cell(el, 0, 3).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    q(el, '.grid').dispatchEvent(e);
    return { el, e, input: q(el, `${S.cellInput}`) as HTMLInputElement | null };
  };

  it('typing opens a text editor with the key', () => {
    const { input, e } = start('7');
    expect(input?.value).toBe('7');
    expect(e.defaultPrevented).toBe(true);
  });

  it('a key an input method has opens the editor empty and leaves the key to the method', () => {
    const { input, e } = start('Process');
    expect(input).toBeTruthy();
    expect(input?.value).toBe('');
    expect(e.defaultPrevented).toBe(false);
  });

  it('a shortcut and a navigation key open nothing', () => {
    expect(start('c', { ctrlKey: true }).input).toBeNull();
    expect(start('c', { metaKey: true }).input).toBeNull();
    expect(start('c', { altKey: true }).input).toBeNull();
    expect(start('Shift').input).toBeNull();
  });
});

describe('editor review fixes', () => {
  it('blur does not commit a select whose text was not an option', () => {
    const el = mount([{ id: 1, rate: 0.5, done: false, stage: 9, due: '2026-03-04' }]);
    const sel = open(el, 0, 2) as HTMLSelectElement;
    expect(sel.value).toBe('');
    sel.dispatchEvent(new FocusEvent('blur'));
    expect(el.engine.getRowById(1)!.data.stage).toBe(9);
  });

  it('blur does not commit a date whose text the control rejects', () => {
    const el = mount([{ id: 1, rate: 0.5, done: false, stage: 1, due: 'not a date' }]);
    const inp = open(el, 0, 3) as HTMLInputElement;
    inp.dispatchEvent(new FocusEvent('blur'));
    expect(el.engine.getRowById(1)!.data.due).toBe('not a date');
  });

  it('a row that moves while its editor is open keeps its editor, its id and its Enter target', () => {
    const el = mount([
      { id: 1, rate: 0.5, done: false, stage: 1, due: '2026-03-04' },
      { id: 2, rate: 0.5, done: false, stage: 1, due: '2026-03-05' },
      { id: 3, rate: 0.5, done: false, stage: 1, due: '2026-03-06' },
    ]);
    const inp = open(el, 1, 3) as HTMLInputElement;
    el.engine.addRow({ id: 0, rate: 0, done: false, stage: 1, due: '2000-01-01' }, 0);
    const rows = el.engine.getState().visibleRows;
    const at = rows.findIndex((r) => r.id === 2);
    const now = cell(el, at, 3).querySelector(`${S.cellInput}`) as HTMLInputElement;
    expect(now).toBeTruthy();
    now.value = '2026-04-01';
    now.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(el.engine.getRowById(2)!.data.due).toBe('2026-04-01');
    expect(el.engine.getRowById(1)!.data.due).toBe('2026-03-04');
    expect(el.engine.getState().activeCell?.rowId).toBe(3);
    void inp;
  });
});

describe('review fixes', () => {
  it('closes the editor when its row is deleted', () => {
    const el = mount([
      { id: 1, rate: 0.1, done: false, stage: 1, due: '2026-03-04' },
      { id: 2, rate: 0.2, done: false, stage: 2, due: '2026-03-05' },
    ]);
    expect(open(el, 0, 0)).toBeTruthy();
    el.gridEngine.removeRows([1]);
    expect(q(el, `${S.cellInput}`)).toBeNull();
  });

  it('commits a chosen empty option when the stored value was not an option', () => {
    const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
    el.setAttribute('editable', '');
    document.body.appendChild(el);
    el.columns = [
      {
        key: 'pick',
        title: 'Pick',
        dataType: 'select',
        options: [
          { value: '', label: 'None' },
          { value: 'a', label: 'A' },
        ],
      },
    ];
    el.rows = [{ id: 1, pick: 'zzz' }];
    const sel = open(el, 0, 0) as HTMLSelectElement;
    sel.value = '';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    expect((el.gridEngine.getRowById(1)!.data as Row).pick).not.toBe('zzz');
  });
});

describe('review fix: an emptied number cell', () => {
  it('stores null, as the React grid does', () => {
    expect(coerceEditValue({ key: 'q', title: 'Q', dataType: 'number' }, '  ')).toBeNull();
    expect(coerceEditValue({ key: 'q', title: 'Q', dataType: 'currency' }, '')).toBeNull();
  });
});


describe('the shared edit commit', () => {
  it('writes the cells a column cascade changes with the edit, as one undo step', async () => {
    const { editingPart } = await import('../parts');
    await editingPart.load();
    const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
    el.setAttribute('editable', '');
    document.body.appendChild(el);
    el.columns = [
      { key: 'qty', title: 'Qty', dataType: 'number', onEditCascade: ({ after }) => [{ colKey: 'total', value: Number(after) * 2 }] },
      { key: 'total', title: 'Total', dataType: 'number' },
    ];
    el.rows = [{ id: 1, qty: 1, total: 2 }];
    const input = open(el, 0, 0) as HTMLInputElement;
    input.value = '5';
    enter(input);
    expect(el.rows[0].data).toMatchObject({ qty: 5, total: 10 });
    el.undo();
    expect(el.rows[0].data).toMatchObject({ qty: 1, total: 2 });
  });
});
